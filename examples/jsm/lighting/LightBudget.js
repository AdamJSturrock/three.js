import { Vector3 } from 'three/webgpu';

// Incumbents get a 10% head start on challengers. The search visits the
// opposite subtree whenever even a discounted distance could make the cut.
const RETENTION = 0.9 * 0.9;

function partition( indices, start, end, axis, comparisons ) {

	if ( end - start <= 1 ) return;

	const mid = ( start + end ) >>> 1;
	indices.subarray( start, end ).sort( comparisons[ axis ] );
	axis = ( axis + 1 ) % 3;
	partition( indices, start, mid, axis, comparisons );
	partition( indices, mid + 1, end, axis, comparisons );

}

/**
 * A fixed-size pool of nearby light assignments. The first dynamicCount
 * entries can move every frame, the rest are indexed in a static k-d tree.
 * Each assignment has an emitter index, a weight between zero and one, and
 * a boolean shadow flag. Multiply the complementary low-detail contribution
 * by 1 - weight so that the same source never lights a receiver twice.
 *
 * For example, keep at most 32 individual lights and two shadow maps active
 * as the camera moves through a much larger field of static lamps.
 *
 * ```js
 * const budget = new LightBudget( { positions, maxLights: 32, maxShadows: 2 } );
 * // Each frame, update the existing pool and disable any unused lights.
 * const active = budget.update( camera.position, deltaSeconds );
 * for ( let i = 0; i < pool.length; i ++ ) {
 *
 *     const light = pool[ i ];
 *     const entry = active[ i ];
 *     light.visible = entry !== undefined;
 *     if ( ! entry ) continue;
 *     light.position.fromArray( positions, entry.index * 4 );
 *     light.intensity = intensities[ entry.index ] * entry.weight;
 *     light.castShadow = entry.shadow;
 *
 * }
 * ```
 *
 * @three_import import { LightBudget } from 'three/addons/lighting/LightBudget.js';
 */
class LightBudget {

	/**
	 * @param {Object} options - Light allocation settings.
	 * @param {Float32Array} options.positions - World x, y, z and a spare value per emitter.
	 * @param {number} [options.dynamicCount=0] - Mutable prefix length in emitters.
	 * @param {number} [options.maxLights=256] - Maximum active lights, including fades.
	 * @param {number} [options.maxShadows=1] - Maximum concurrent shadow casters.
	 * @param {number} [options.distance=52] - Acquisition radius in world units.
	 * @param {number} [options.shadowDistance=15] - Shadow acquisition radius.
	 * @param {Function} [options.shadowPriority] - Positive relative priority by emitter index and squared distance. Zero excludes a source.
	 */
	constructor( { positions, dynamicCount = 0, maxLights = 256, maxShadows = 1, distance = 52, shadowDistance = 15, shadowPriority = null } ) {

		const count = positions.length / 4;
		if ( ! Number.isInteger( count ) || ! Number.isInteger( dynamicCount ) || dynamicCount < 0 || dynamicCount > count ) {

			throw new RangeError( 'LightBudget: Expected four values per source and a valid dynamic prefix.' );

		}

		if ( ! Number.isInteger( maxLights ) || maxLights < 0 || ! Number.isInteger( maxShadows ) || maxShadows < 0 ||
			! Number.isFinite( distance ) || distance <= 0 || ! Number.isFinite( shadowDistance ) || shadowDistance < 0 ) {

			throw new RangeError( 'LightBudget: Invalid capacity or radius.' );

		}

		this._positions = positions;
		this._dynamicCount = dynamicCount;
		this._capacity = Math.min( maxLights, count );
		this._maxShadows = maxShadows;
		this._radiusSq = distance * distance;
		this._shadowPriority = shadowPriority;
		this._shadowRadiusSq = shadowDistance * shadowDistance;
		this._camera = new Vector3();
		this._first = true;

		const indices = new Uint32Array( count - dynamicCount );
		for ( let i = 0; i < indices.length; i ++ ) indices[ i ] = i + dynamicCount;
		partition( indices, 0, indices.length, 0, [ 0, 1, 2 ].map( axis => ( a, b ) => positions[ a * 4 + axis ] - positions[ b * 4 + axis ] ) );
		this._indices = indices;

		this._active = [];
		this._free = [];
		this._owners = new Array( count ).fill( null );
		this._targets = new Uint8Array( count );
		this._heap = [];
		this._scores = new Float64Array( count );
		this._compare = ( a, b ) => this._scores[ a ] - this._scores[ b ] || a - b;

		for ( let i = 0; i < this._capacity; i ++ ) {

			this._free.push( { index: - 1, weight: 0, shadow: false } );

		}

	}

	// A max heap keeps the worst accepted source at the root for pruning.
	_consider( index ) {

		const p = this._positions;
		const camera = this._camera;
		const dx = p[ index * 4 ] - camera.x;
		const dy = p[ index * 4 + 1 ] - camera.y;
		const dz = p[ index * 4 + 2 ] - camera.z;
		const d2 = dx * dx + dy * dy + dz * dz;
		const score = this._owners[ index ] === null ? d2 : d2 * RETENTION;
		if ( ! ( score < this._radiusSq ) ) return;

		const heap = this._heap;
		const compare = this._compare;
		this._scores[ index ] = score;

		if ( heap.length < this._capacity ) {

			let slot = heap.length;
			while ( slot > 0 ) {

				const parent = ( slot - 1 ) >> 1;
				if ( compare( index, heap[ parent ] ) <= 0 ) break;
				heap[ slot ] = heap[ parent ];
				slot = parent;

			}

			heap[ slot ] = index;

		} else if ( compare( index, heap[ 0 ] ) < 0 ) {

			let slot = 0;
			while ( slot * 2 + 1 < heap.length ) {

				let child = slot * 2 + 1;
				if ( child + 1 < heap.length && compare( heap[ child + 1 ], heap[ child ] ) > 0 ) child ++;
				if ( compare( index, heap[ child ] ) >= 0 ) break;
				heap[ slot ] = heap[ child ];
				slot = child;

			}

			heap[ slot ] = index;

		}

	}

	_search( start, end, axis ) {

		if ( start >= end ) return;

		const mid = ( start + end ) >>> 1;
		const index = this._indices[ mid ];
		const delta = this._camera.getComponent( axis ) - this._positions[ index * 4 + axis ];
		const next = ( axis + 1 ) % 3;
		this._consider( index );

		if ( delta < 0 ) this._search( start, mid, next );
		else this._search( mid + 1, end, next );

		const limit = this._heap.length === this._capacity ? this._scores[ this._heap[ 0 ] ] : this._radiusSq;
		if ( delta * delta * RETENTION > limit ) return;

		if ( delta < 0 ) this._search( mid + 1, end, next );
		else this._search( start, mid, next );

	}

	/**
	 * Selects nearby sources. Assignment changes fade through zero over
	 * 0.15 seconds per leg. A jump beyond the light radius resets the pool.
	 *
	 * @param {Vector3} position - Camera world position.
	 * @param {number} dt - Elapsed seconds.
	 * @param {Vector3} [shadowFocus=position] - World point to prioritize for shadow detail.
	 * @return {Array<{index:number,weight:number,shadow:boolean}>} Reused until the next call.
	 */
	update( position, dt, shadowFocus = position ) {

		const active = this._active;
		if ( this._capacity === 0 ) return active;

		const reset = this._first || this._camera.distanceToSquared( position ) > this._radiusSq;
		this._first = false;
		this._camera.copy( position );
		const step = reset ? 1 : Math.max( 0, Math.min( 1, dt / 0.15 ) );
		const owners = this._owners;
		const targets = this._targets;
		const heap = this._heap;

		if ( reset ) {

			while ( active.length ) {

				const entry = active.pop();
				owners[ entry.index ] = null;
				this._free.push( entry );

			}

		}

		heap.length = 0;
		for ( let i = 0; i < this._dynamicCount; i ++ ) this._consider( i );
		this._search( 0, this._indices.length, 0 );

		// Shadows use independent hysteresis within the chosen light set.
		for ( let i = 0; i < heap.length; i ++ ) {

			const index = heap[ i ];
			const owner = owners[ index ];
			const j = index * 4;
			const dx = this._positions[ j ] - shadowFocus.x;
			const dy = this._positions[ j + 1 ] - shadowFocus.y;
			const dz = this._positions[ j + 2 ] - shadowFocus.z;
			const d2 = dx * dx + dy * dy + dz * dz;
			const retained = owner?.shadow ? RETENTION : 1;
			if ( this._shadowPriority ) {

				// Keep the geometric radius independent of power. Map valid
				// priorities inside the threshold used by the existing sort.
				const priority = d2 * retained < this._shadowRadiusSq ? this._shadowPriority( index, d2 ) : 0;
				this._scores[ index ] = priority > 0 ? this._shadowRadiusSq / ( 1 + priority / retained ) : Infinity;

			} else {

				this._scores[ index ] = d2 * retained;

			}

		}

		heap.sort( this._compare );
		for ( let i = 0; i < heap.length; i ++ ) {

			const index = heap[ i ];
			targets[ index ] = i < this._maxShadows && this._scores[ index ] < this._shadowRadiusSq ? 2 : 1;

		}

		let shadows = 0;
		for ( let i = active.length - 1; i >= 0; i -- ) {

			const entry = active[ i ];
			const target = targets[ entry.index ];
			if ( target !== 0 && entry.shadow === ( target === 2 ) ) {

				entry.weight = Math.min( 1, entry.weight + step );

			} else {

				entry.weight = Math.max( 0, entry.weight - step );
				if ( entry.weight === 0 ) {

					owners[ entry.index ] = null;
					this._free.push( entry );
					active[ i ] = active[ active.length - 1 ];
					active.pop();
					continue;

				}

			}

			if ( entry.shadow ) shadows ++;

		}

		for ( let i = 0; i < heap.length; i ++ ) {

			const index = heap[ i ];
			const shadow = targets[ index ] === 2;
			targets[ index ] = 0;
			if ( owners[ index ] !== null || this._free.length === 0 || ( shadow && shadows >= this._maxShadows ) ) continue;

			const entry = this._free.pop();
			entry.index = index;
			entry.weight = step;
			entry.shadow = shadow;
			if ( shadow ) shadows ++;
			owners[ index ] = entry;
			active.push( entry );

		}

		return active;

	}

}

export { LightBudget };
