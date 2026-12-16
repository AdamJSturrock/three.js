import { DataArrayTexture, DataTexture, LinearFilter, RGFormat } from 'three/webgpu';
import { texture, uv } from 'three/tsl';

/**
 * Streams a square RGBA8 image into a fixed number of texture array layers.
 * Level zero covers the full image. Level n has 2^n pages along each axis.
 * Every page includes one texel of its neighbours on each side for filtering.
 *
 * The application supplies the visible UV rectangle and desired level. The
 * root stays resident while finer pages arrive, including after evictions.
 * Use one renderer per cache since dirty array layers are consumed on upload.
 *
 * @three_import import { VirtualTexture } from 'three/addons/textures/VirtualTexture.js';
 */
class VirtualTexture {

	/**
	 * @param {number} pageSize - Width of a page, excluding its one-texel border.
	 * @param {number} maxLevel - Finest level, from 1 to 8.
	 * @param {number} capacity - Physical page count, including the root, from 2 to 256.
	 * @param {Uint8Array} root - Bordered RGBA8 data covering the whole image.
	 * @param {Function} loadPage - Returns bordered RGBA8 data or a promise for it, given level, x, y and an AbortSignal.
	 * Honour the signal to stop obsolete requests when the view changes or the cache is disposed.
	 */
	constructor( pageSize, maxLevel, capacity, root, loadPage ) {

		const stride = pageSize + 2;
		const bytes = stride * stride * 4;

		if ( ! Number.isInteger( pageSize ) || pageSize < 1 || ! Number.isInteger( maxLevel ) || maxLevel < 1 || maxLevel > 8 ||
			! Number.isInteger( capacity ) || capacity < 2 || capacity > 256 || typeof loadPage !== 'function' ) {

			throw new Error( 'VirtualTexture: Invalid page configuration.' );

		}

		validatePage( root, bytes );

		const data = new Uint8Array( bytes * capacity );
		data.set( root );

		const pages = new DataArrayTexture( data, stride, stride, capacity );
		pages.minFilter = pages.magFilter = LinearFilter;
		pages.addLayerUpdate( 0 );
		pages.needsUpdate = true;

		const size = 2 ** maxLevel;
		const table = new DataTexture( new Uint8Array( size * size * 2 ), size, size, RGFormat );
		table.needsUpdate = true;

		this.pages = pages;
		this.table = table;
		this.level = 0;

		this._maxLevel = maxLevel;
		this._loadPage = loadPage;
		this._bytes = bytes;
		this._resident = new Map();
		this._wanted = new Map();
		this._pending = null;
		this._pendingId = - 1;
		this._disposed = false;
		this._left = this._right = this._bottom = this._top = - 1;

	}

	/**
	 * Samples the finest available ancestor of each requested page.
	 *
	 * @param {Node<vec2>} [coords=uv()] - UV coordinates, clamped to the image.
	 * @return {Node<vec4>} Filtered page colour.
	 */
	sample( coords = uv() ) {

		const point = coords.clamp( 0, 1 - 1 / 16777216 );
		const entry = texture( this.table, point ).rg.mul( 255 ).round();
		const local = point.mul( entry.y.exp2() ).fract();
		const stride = this.pages.image.width;
		const bordered = local.mul( stride - 2 ).add( 1 ).div( stride );

		return texture( this.pages, bordered ).depth( entry.x );

	}

	/**
	 * Requests a visible rectangle. Coarsens the level until all visible
	 * pages fit, so panning cannot evict another page needed by this view.
	 *
	 * @param {number} level - Desired detail level.
	 * @param {Vector2} min - Lower UV bound.
	 * @param {Vector2} max - Upper UV bound.
	 */
	setView( level, min, max ) {

		if ( ! Number.isInteger( level ) || level < 0 || level > this._maxLevel ||
			! ( 0 <= min.x && min.x < max.x && max.x <= 1 && 0 <= min.y && min.y < max.y && max.y <= 1 ) ) {

			throw new Error( 'VirtualTexture: Invalid view.' );

		}

		let left, right, bottom, top;

		for ( ; level >= 0; level -- ) {

			const scale = 2 ** level;
			left = Math.floor( min.x * scale );
			right = Math.ceil( max.x * scale );
			bottom = Math.floor( min.y * scale );
			top = Math.ceil( max.y * scale );

			if ( ( right - left ) * ( top - bottom ) < this.pages.image.depth ) break;

		}

		if ( this.level === level && this._left === left && this._right === right && this._bottom === bottom && this._top === top ) return;

		this._left = left;
		this._right = right;
		this._bottom = bottom;
		this._top = top;

		// Preserve retry order for pages that remain visible during a pan.
		for ( const [ id, page ] of this._wanted ) {

			if ( page.level !== level || page.x < left || page.x >= right || page.y < bottom || page.y >= top ) this._wanted.delete( id );

		}

		if ( level > 0 ) {

			for ( let y = bottom; y < top; y ++ ) {

				for ( let x = left; x < right; x ++ ) {

					const id = ( level << 16 ) | ( y << 8 ) | x;
					const page = this._resident.get( id );

					if ( page ) {

						// Keep the least recently viewed page first in insertion order.
						this._resident.delete( id );
						this._resident.set( id, page );

					} else if ( ! this._wanted.has( id ) ) {

						this._wanted.set( id, { level, x, y, layer: - 1 } );

					}

				}

			}

		}

		if ( this._pending && ! this._wanted.has( this._pendingId ) ) this._pending.abort();

		if ( this.level !== level ) {

			this.level = level;
			this._updateTable();

		}

	}

	/**
	 * Whether another page request can start.
	 *
	 * @type {boolean}
	 * @readonly
	 */
	get needsUpdate() {

		return this._wanted.size > 0 && ! this._pending && ! this._disposed;

	}

	/**
	 * Starts at most one request. Call each frame. A failed request rejects
	 * without evicting anything and is retried after other visible pages.
	 * A cancelled request resolves to false once the loader settles.
	 *
	 * @return {Promise<boolean>} Whether a new page became resident.
	 */
	async update() {

		if ( ! this.needsUpdate ) return false;

		const [ id, page ] = this._wanted.entries().next().value;
		this._pendingId = id;
		this._pending = new AbortController();
		const { signal } = this._pending;

		try {

			const data = await this._loadPage( page.level, page.x, page.y, signal );

			if ( signal.aborted ) return false;

			validatePage( data, this._bytes );

			if ( this._resident.size + 1 === this.pages.image.depth ) {

				const oldest = this._resident.keys().next().value;
				page.layer = this._resident.get( oldest ).layer;
				this._resident.delete( oldest );

			} else {

				page.layer = this._resident.size + 1;

			}

			this.pages.image.data.set( data, page.layer * this._bytes );
			this.pages.addLayerUpdate( page.layer );
			this.pages.needsUpdate = true;
			this._resident.set( id, page );
			this._wanted.delete( id );
			this._updateTable();

			return true;

		} catch ( error ) {

			if ( signal.aborted ) return false;

			// A failed page must not starve every other request for this view.
			this._wanted.delete( id );
			this._wanted.set( id, page );
			throw error;

		} finally {

			this._pending = null;
			this._pendingId = - 1;

		}

	}

	/**
	 * Rebuild the small RG8 indirection texture. Each texel starts at the
	 * root (layer 0, level 0). Finer residents override their ancestors.
	 *
	 * @private
	 */
	_updateTable() {

		const { width, data } = this.table.image;
		data.fill( 0 );

		for ( const page of this._resident.values() ) {

			if ( page.level > this.level ) continue;

			const span = width >> page.level;

			for ( let y = page.y * span; y < ( page.y + 1 ) * span; y ++ ) {

				let i = 2 * ( y * width + page.x * span );

				for ( let x = 0; x < span; x ++, i += 2 ) {

					if ( page.level > data[ i + 1 ] ) {

						data[ i ] = page.layer;
						data[ i + 1 ] = page.level;

					}

				}

			}

		}

		this.table.needsUpdate = true;

	}

	/**
	 * Releases the cache. Pending loads cannot repopulate a disposed texture.
	 */
	dispose() {

		this._disposed = true;
		this._pending?.abort();
		this._resident.clear();
		this._wanted.clear();
		this.pages.dispose();
		this.table.dispose();

	}

}

function validatePage( data, bytes ) {

	if ( ! ( data instanceof Uint8Array ) || data.length !== bytes ) {

		throw new Error( 'VirtualTexture: Expected a bordered RGBA8 page.' );

	}

}

export { VirtualTexture };
