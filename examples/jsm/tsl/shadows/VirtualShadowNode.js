import {
	BasicShadowMap, Box3, DepthTexture, GreaterEqualCompare, LessEqualCompare,
	Matrix4, ShadowNode, Vector2, Vector3
} from 'three/webgpu';
import { int, uniform, vec2, vec3 } from 'three/tsl';

const _bounds = /*@__PURE__*/ new Box3();
const _center = /*@__PURE__*/ new Vector3();

/**
 * A two-level virtual shadow map for a directional light. Layer zero always
 * covers the entire light frustum. A sliding window of fine pages covers
 * the visible region around a world-space focus, e.g. the orbit target.
 *
 * Use BasicShadowMap with opaque casters and an uncropped shadow camera.
 * The light's mapSize sets the resolution of one page. Call invalidate()
 * with both the old and new bounds of any moving or changing caster.
 *
 * Optionally reserve an exclusive camera layer for dynamic casters. Put
 * those meshes on that layer alone and enable the layer on the view camera.
 * Call invalidateDynamic() with their old and new bounds to reuse static
 * shadows. This adds one comparison per fragment. Fine dynamic tiles double
 * page storage. Disable them for a single moving layer at mapSize resolution.
 *
 * @augments ShadowNode
 * @three_import import { VirtualShadowNode } from 'three/addons/tsl/shadows/VirtualShadowNode.js';
 */
class VirtualShadowNode extends ShadowNode {

	static get type() {

		return 'VirtualShadowNode';

	}

	/**
	 * @param {DirectionalLight} light - The shadow casting light.
	 * @param {Object} [options] - Paging options.
	 * @param {number} [options.grid=16] - Number of virtual pages per side.
	 * @param {number} [options.windowSize=4] - Number of resident fine pages per side.
	 * @param {?number} [options.dynamicLayer=null] - Dedicated caster layer, from 1 to 31.
	 * @param {boolean} [options.dynamicTiles=true] - Give moving casters fine pages in addition to the coarse layer.
	 */
	constructor( light, { grid = 16, windowSize = 4, dynamicLayer = null, dynamicTiles = true } = {} ) {

		super( light );

		if ( light.isDirectionalLight !== true ) throw new TypeError( 'VirtualShadowNode: Expected a directional light.' );
		if ( dynamicLayer !== null && ( ! Number.isInteger( dynamicLayer ) || dynamicLayer < 1 || dynamicLayer > 31 ) ) {

			throw new RangeError( 'VirtualShadowNode: Expected a dynamic layer from 1 to 31.' );

		}

		// Allow for the coarse layers within WebGPU's minimum 256 array layers.
		const maxSide = dynamicLayer === null || ! dynamicTiles ? 15 : 11;
		if ( ! Number.isInteger( grid ) || ! Number.isInteger( windowSize ) || windowSize < 1 || windowSize > maxSide || grid < windowSize || grid > 32768 ) {

			throw new RangeError( `VirtualShadowNode: Expected 1 to ${ maxSide } resident pages per side within a grid of at most 32768.` );

		}

		/**
		 * World-space position to keep in the fine shadow window.
		 *
		 * @type {Vector3}
		 */
		this.focus = new Vector3();

		/**
		 * Number of layers rendered or reused on the latest shadow update.
		 * The first pair counts the main cache, the second the optional dynamic
		 * cache. Each includes its own coarse layer.
		 *
		 * @type {{rendered:number,reused:number,dynamicRendered:number,dynamicReused:number}}
		 * @readonly
		 */
		this.stats = { rendered: 0, reused: 0, dynamicRendered: 0, dynamicReused: 0 };

		this._grid = grid;
		this._windowSize = windowSize;
		this._origin = uniform( new Vector2() );
		this._matrix = new Matrix4();
		this._layersMask = 0;
		this._sceneId = - 1;
		this._pages = new Int32Array( 1 + windowSize * windowSize ).fill( - 1 );
		this._dynamicMask = dynamicLayer === null ? 0 : 1 << dynamicLayer;
		this._dynamicPages = dynamicLayer === null ? null : new Int32Array( dynamicTiles ? this._pages.length : 1 ).fill( - 1 );
		this._depth = this._pages.length + ( this._dynamicPages === null ? 0 : this._dynamicPages.length );

	}

	/**
	 * Marks resident pages intersecting the caster for a redraw. Omitting
	 * the bounds invalidates every page, e.g. after replacing the casters.
	 *
	 * @param {Box3} [bounds] - World bounds, including any vertex displacement.
	 */
	invalidate( bounds ) {

		this._invalidatePages( this._pages, bounds );
		if ( this._dynamicPages !== null ) this._invalidatePages( this._dynamicPages, bounds );

	}

	/**
	 * Marks only dynamic pages for a redraw. With no dedicated layer, this
	 * invalidates the shared cache instead.
	 *
	 * @param {Box3} [bounds] - World bounds, including any vertex displacement.
	 */
	invalidateDynamic( bounds ) {

		this._invalidatePages( this._dynamicPages || this._pages, bounds );

	}

	_invalidatePages( pages, bounds ) {

		if ( bounds === undefined ) {

			pages.fill( - 1 );
			return;

		}

		if ( bounds.isEmpty() ) return;

		const grid = this._grid;
		const { min, max } = _bounds.copy( bounds ).applyMatrix4( this._matrix );

		if ( min.x > 1 || max.x < 0 || min.y > 1 || max.y < 0 ) return;

		pages[ 0 ] = - 1;

		for ( let i = 1; i < pages.length; i ++ ) {

			const x = pages[ i ] % grid;
			const y = Math.floor( pages[ i ] / grid );

			if ( x <= max.x * grid && x + 1 >= min.x * grid && y <= ( 1 - min.y ) * grid && y + 1 >= ( 1 - max.y ) * grid ) {

				pages[ i ] = - 1;

			}

		}

	}

	setupRenderTarget( shadow, builder ) {

		const { renderer } = builder;
		if ( shadow.camera.view?.enabled ) throw new Error( 'VirtualShadowNode: Expected an uncropped shadow camera.' );

		if ( renderer.shadowMap.type !== BasicShadowMap || renderer.shadowMap.transmitted || shadow.filterNode ) {

			throw new Error( 'VirtualShadowNode: Use BasicShadowMap without transmission or custom filtering.' );

		}

		const { width, height } = shadow.mapSize;
		const depth = this._depth;
		const shadowMap = builder.createRenderTarget( width, height, { count: 0, depth, useArrayDepthTexture: true } );
		const depthTexture = new DepthTexture( width, height, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, depth );
		depthTexture.compareFunction = renderer.reversedDepthBuffer ? GreaterEqualCompare : LessEqualCompare;
		shadowMap.depthTexture = depthTexture;
		this.invalidate();

		return { shadowMap, depthTexture };

	}

	setupShadowFilter( builder, inputs ) {

		const { shadowCoord } = inputs;
		const size = this._windowSize;
		const coord = shadowCoord.xy.mul( this._grid );
		const tile = coord.floor().clamp( vec2( 0 ), vec2( this._grid - 1 ) );
		const local = tile.sub( this._origin );
		const fine = local.greaterThanEqual( vec2( 0 ) ).all().and( local.lessThan( vec2( size ) ).all() );

		// Each tile in the window has a unique slot. Sliding by one page
		// preserves the slots of all overlapping tiles without a table upload.
		const slot = tile.mod( vec2( size ) );
		const layer = fine.select( int( slot.y.mul( size ).add( slot.x ).add( 1 ) ), int( 0 ) );
		const uv = fine.select( coord.sub( tile ), shadowCoord.xy );

		const sample = { ...inputs, shadowCoord: vec3( uv, shadowCoord.z ), depthLayer: layer };
		const visibility = super.setupShadowFilter( builder, sample );

		if ( this._dynamicPages === null ) return visibility;

		// Combine the two visibility tests, independent of depth direction.
		if ( this._dynamicPages.length === 1 ) {

			// The dynamic layer covers the whole light view, even within a fine static tile.
			return visibility.min( super.setupShadowFilter( builder, { ...inputs, depthLayer: int( this._pages.length ) } ) );

		}

		const dynamicLayer = layer.add( int( this._pages.length ) );
		return visibility.min( super.setupShadowFilter( builder, { ...sample, depthLayer: dynamicLayer } ) );

	}

	renderShadow( { renderer, scene } ) {

		const { shadow, shadowMap, stats } = this;
		const { camera, mapSize } = shadow;
		const pages = this._pages;
		const size = this._windowSize;
		const grid = this._grid;

		camera.updateProjectionMatrix();
		shadow.updateMatrices( this.light );

		if ( shadow.needsUpdate || this._sceneId !== scene.id || this._layersMask !== camera.layers.mask ||
			! this._matrix.equals( shadow.matrix ) || shadowMap.width !== mapSize.width || shadowMap.height !== mapSize.height ) {

			this._matrix.copy( shadow.matrix );
			this._sceneId = scene.id;
			this._layersMask = camera.layers.mask;
			shadowMap.setSize( mapSize.width, mapSize.height, this._depth );
			this.invalidate();

		}

		const center = _center.copy( this.focus ).applyMatrix4( shadow.matrix );
		const origin = this._origin.value;
		origin.set( center.x, 1 - center.y ).multiplyScalar( grid ).subScalar( size / 2 ).round().clampScalar( 0, grid - size );

		// ShadowNode has resolved the effective camera layers. Preserve those
		// restrictions even if the view excludes one group of casters.
		const mask = camera.layers.mask;

		try {

			camera.layers.mask = mask & ~ this._dynamicMask;
			stats.rendered = this._renderPages( renderer, scene, pages, 0 );
			stats.reused = pages.length - stats.rendered;

			if ( this._dynamicPages !== null ) {

				camera.layers.mask = mask & this._dynamicMask;
				stats.dynamicRendered = this._renderPages( renderer, scene, this._dynamicPages, pages.length );
				stats.dynamicReused = this._dynamicPages.length - stats.dynamicRendered;

			}

		} finally {

			camera.layers.mask = mask;

		}

	}

	_renderPages( renderer, scene, pages, offset ) {

		const { shadowMap } = this;
		const camera = this.shadow.camera;
		const origin = this._origin.value;
		const size = this._windowSize;
		const grid = this._grid;
		let rendered = 0;

		if ( pages[ 0 ] === - 1 ) {

			renderer.setRenderTarget( shadowMap, offset );
			renderer.render( scene, camera );
			pages[ 0 ] = 0;
			rendered ++;

		}

		if ( pages.length === 1 ) return rendered;

		try {

			for ( let y = origin.y; y < origin.y + size; y ++ ) {

				for ( let x = origin.x; x < origin.x + size; x ++ ) {

					const slot = 1 + ( y % size ) * size + x % size;
					const page = y * grid + x;

					if ( pages[ slot ] === page ) continue;

					// A failed draw can already have cleared the previous tile.
					pages[ slot ] = - 1;
					camera.setViewOffset( grid, grid, x, y, 1, 1 );
					renderer.setRenderTarget( shadowMap, offset + slot );
					renderer.render( scene, camera );
					pages[ slot ] = page;
					rendered ++;

				}

			}

		} finally {

			camera.clearViewOffset();

		}

		return rendered;

	}

}

export { VirtualShadowNode };
