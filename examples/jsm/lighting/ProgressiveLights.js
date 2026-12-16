import { IndirectStorageBufferAttribute, Matrix4, Vector2 } from 'three/webgpu';
import {
	Fn, If, Loop, atomicAdd, atomicStore, attributeArray, float, instanceIndex,
	smoothstep, storage, storageStruct, struct, uint, uniform, uvec2, uvec4, vec4
} from 'three/tsl';

/**
 * Progressive additive sprites for a population in stable random order.
 * Each source has a fixed rank. An increasing screen footprint fades more
 * ranks in at their real positions. Never pull a star away from its orbit.
 * This affects only the visible sprites, independently of the light field.
 *
 * @three_import import { ProgressiveLights } from 'three/addons/lighting/ProgressiveLights.js';
 */
class ProgressiveLights {

	/**
	 * @param {Object} options - Draw settings for a perspective camera.
	 * @param {number} options.count - Number of sources.
	 * @param {Function} options.emitter - TSL callback returning world position and linear RGB intensity for an ID.
	 * @param {number} [options.budget=count] - Expected number of distant sources before view culling. Nearby points resolve fully.
	 * @param {number} [options.members=1] - Persistent member IDs per seed, including the anchor.
	 * @param {Function} [options.member] - Resolves (seed ID, member ID, seed source) to a sprite. Member 0 anchors the group.
	 * @param {number} [options.leaves=1] - Stars inside each member, using a separate integer ID.
	 * @param {Function} [options.leaf] - Resolves (seed ID, member ID, leaf ID, group source) to a star.
	 * @param {number} [options.leafDetail=0.01] - World spacing that begins resolving leaves at one projected pixel.
	 * @param {number} [options.radius=0] - Conservative world-space radius of a procedural group.
	 * @param {number} [options.detail=1] - World spacing that begins resolving members at one projected pixel.
	 * @param {number} [options.spacing=1] - World distance subtending one pixel at the reference depth.
	 */
	constructor( { count, emitter, spacing = 1, budget = count, members = 1, member, detail = 1, radius = 0,
		leaves = 1, leaf, leafDetail = 0.01 } ) {

		if ( ! Number.isSafeInteger( count ) || count < 1 || count > 0x1000000 ||
			! Number.isFinite( budget ) || budget < 1 || budget > count ||
			! Number.isSafeInteger( members ) || members < 1 || members > 1024 || count * members > 0xffffffff ||
			( members > 1 && ( typeof member !== 'function' || count > 0x800000 ) ) ||
			! Number.isSafeInteger( leaves ) || leaves < 1 || leaves > 1000 ||
			( leaves > 1 && ( members === 1 || typeof leaf !== 'function' || count * ( members + 2 * leaves ) > 0xffffffff ) ) ||
			! Number.isFinite( leafDetail ) || leafDetail <= 0 || ! Number.isFinite( radius ) || radius < 0 ||
			! Number.isFinite( detail ) || detail <= 0 || typeof emitter !== 'function' || ! Number.isFinite( spacing ) || spacing <= 0 ) {

			throw new RangeError( 'ProgressiveLights: Invalid count, emitter or spacing.' );

		}

		const projection = uniform( new Matrix4() );
		const margin = uniform( new Vector2() );
		const padding = uniform( new Vector2() );
		const scale = uniform( 1 );
		const density = uniform( 1 );
		const resolving = members > 1;
		const footprint = uniform( 1 );
		const deep = leaves > 1;
		const fine = uniform( 1 );
		const format = deep ? 'uvec4' : 'uvec2';
		const extraSlots = resolving ? attributeArray( 1, 'uint' ).toAtomic() : null;
		const list = attributeArray( resolving ? count * 2 : count, format );
		const draw = new IndirectStorageBufferAttribute( new Uint32Array( [ 3, 0, 0, 0 ] ), 4 );
		const args = storageStruct( draw, struct( {
			vertexCount: 'uint',
			instanceCount: { type: 'uint', atomic: true },
			firstVertex: 'uint',
			firstInstance: 'uint'
		}, 'ProgressiveDraw' ) );
		const reset = Fn( () => {

			atomicStore( args.get( 'instanceCount' ), uint( 0 ) );
			if ( resolving ) atomicStore( extraSlots.element( 0 ), uint( 0 ) );

		} )().compute( 1 );

		const select = Fn( () => {

			const i = instanceIndex;
			const clip = projection.mul( vec4( emitter( i ).position, 1 ) ).toVar();
			const visible = clip.xy.abs().lessThan( margin.mul( clip.w ).add( padding ) ).all()
				.and( clip.z.greaterThanEqual( - radius ) ).and( clip.z.lessThanEqual( clip.w ) );

			If( visible, () => {

				// Integrate the smooth rank cutoff over [0,1]. Its symmetric
				// transition keeps expected flux constant, including at full detail.
				const projected = scale.div( clip.w.max( 0.001 ) );
				const extra = smoothstep( 0.6, 1.6, projected ).mul( density.oneMinus() );
				const fraction = projected.min( extra.add( density ) ).max( 1 / Math.min( count, 65535 ) ).toVar();
				const width = fraction.min( fraction.oneMinus() ).mul( 0.36 ).max( 0.000001 );
				const rank = float( i ).add( 0.5 ).div( count );
				const fade = fraction.equal( 1 ).select( 1, smoothstep( fraction.sub( width ), fraction.add( width ), rank ).oneMinus() );

				If( fade.greaterThan( 0 ), () => {

					const gain = fade.div( fraction );
					const reserve = n => atomicAdd( args.get( 'instanceCount' ), n ).toVar();
					const write = ( slot, id, weight ) => {

						const power = uint( weight.mul( 65536 ).round() ).toVar();
						if ( ! deep ) {

							list.element( slot ).assign( uvec2( id, power ) );
							return;

						}

						// Never flatten all three IDs into a float or a 32-bit integer.
						// The high word identifies the subgroup. The low word is the
						// stable star ID inside that subgroup, even as the draw compacts.
						const entry = list.element( slot );
						entry.assign( uvec4( id, power, 0, 65536 ) );
						If( clip.w.lessThan( fine.add( radius ) ), () => {

							const group = member( i, id.mod( uint( members ) ), emitter( i ) );
							const sub = projection.mul( vec4( group.position, 1 ) ).toVar();
							const depth = sub.w.max( 0.001 );
							const inView = sub.xy.abs().lessThan( margin.mul( depth ).add( padding.mul( 0.16 ) ) ).all();
							If( inView.and( sub.w.greaterThan( 0 ) ).and( sub.w.lessThan( fine ) ), () => {

								const area = fine.div( depth ).pow2().min( leaves ).max( 1 );
								const n = uint( area.ceil() ).sub( 1 ).toVar();
								const offset = atomicAdd( extraSlots.element( 0 ), n ).toVar();
								If( n.greaterThan( 0 ).and( offset.add( n ).lessThanEqual( uint( count ) ) ), () => {

									const start = reserve( n );
									const blend = smoothstep( 0, 1, area.sub( float( n ) ) );
									const share = float( 65536 ).div( float( n ).add( blend ) ).toVar();
									entry.assign( uvec4( id, power, 0, uint( share.round() ) ) );
									Loop( { start: uint( 1 ), end: n, type: 'uint' }, ( { i: k } ) => {

										list.element( start.add( k ).sub( 1 ) ).assign( uvec4( id, power, k, uint( share.round() ) ) );

									} );
									list.element( start.add( n ).sub( 1 ) ).assign( uvec4( id, power, n, uint( share.mul( blend ).round() ) ) );

								} );

							} );

						} );

					};

					if ( resolving ) {

						// Keep an anchor per visible group, even if an overloaded view
						// exhausts the second half of the draw buffer. One atomic per
						// group reserves a contiguous range for the new members.
						const area = footprint.div( clip.w.max( 0.001 ) ).pow2().clamp( 1, members ).toVar();
						const n = uint( area.ceil() ).sub( 1 ).toVar();
						const first = i.mul( uint( members ) );
						If( n.greaterThan( 0 ), () => {

							const offset = atomicAdd( extraSlots.element( 0 ), n ).toVar();
							If( offset.add( n ).lessThanEqual( uint( count ) ), () => {

								const start = reserve( n.add( 1 ) );
								const blend = smoothstep( 0, 1, area.sub( float( n ) ) );
								const weight = gain.div( float( n ).add( blend ) ).toVar();
								Loop( { start: uint( 0 ), end: n, type: 'uint' }, ( { i: j } ) => {

									write( start.add( j ), first.add( j ), weight );

								} );
								write( start.add( n ), first.add( n ), weight.mul( blend ) );

							} ).Else( () => {

								write( reserve( uint( 1 ) ), first, gain );

							} );

						} ).Else( () => {

							write( reserve( uint( 1 ) ), first, gain );

						} );

					} else {

						write( reserve( uint( 1 ) ), i, gain );

					}

				} );

			} );

		} )().compute( count ).setName( 'ProgressiveLights / Select' );
		const selected = storage( list.value, format ).toReadOnly();
		this.catalogueSize = count * members * leaves;
		this._leafDetail = leafDetail;
		this._fine = fine;
		this.indirect = draw;
		this._detail = detail;
		this._footprint = footprint;
		this._projection = projection;
		this._margin = margin;
		this._padding = padding;
		this._radius = radius;
		this._scale = scale;
		this._density = density;
		this._fraction = budget / count;
		this._spacing = spacing;
		this._passes = [ reset, select ];
		this._buffers = [ list.value, draw ];
		if ( resolving ) this._buffers.push( extraSlots.value );
		this.emitter = i => {

			const pair = selected.element( i );
			const id = resolving ? pair.x.div( uint( members ) ) : pair.x;
			const child = resolving ? pair.x.mod( uint( members ) ) : uint( 0 );
			const group = resolving ? member( id, child, emitter( id ) ) : emitter( id );
			const source = deep ? leaf( id, child, pair.z, group ) : group;
			const share = deep ? float( pair.w ).div( 65536 ) : float( 1 );
			return {
				id, child, leaf: deep ? pair.z : uint( 0 ), share, position: source.position,
				intensity: source.intensity.mul( float( pair.y ).div( 65536 ) ).mul( share )
			};

		};

	}

	/**
	 * @param {WebGPURenderer} renderer - Native WebGPU renderer.
	 * @param {PerspectiveCamera} camera - Viewing camera.
	 * @param {number} height - Viewport height in pixels.
	 * @param {number} [quality=1] - Positive relative density of visible points.
	 */
	update( renderer, camera, height, quality = 1 ) {

		camera.updateWorldMatrix( true, false );
		this._projection.value.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse );
		this._margin.value.set( 1 + 84 / ( height * camera.aspect ), 1 + 84 / height );
		const m = camera.projectionMatrix.elements;
		this._padding.value.set( Math.hypot( m[ 0 ], this._margin.value.x ), Math.hypot( m[ 5 ], this._margin.value.y ) ).multiplyScalar( this._radius );
		this._density.value = Math.min( 1, this._fraction * quality );
		this._fine.value = height * camera.projectionMatrix.elements[ 5 ] * 0.5 * this._leafDetail * quality;
		this._footprint.value = height * camera.projectionMatrix.elements[ 5 ] * 0.5 * this._detail * quality;
		this._scale.value = height * camera.projectionMatrix.elements[ 5 ] * 0.5 * this._spacing * quality;
		renderer.compute( this._passes );

	}

	/** Releases internal storage and compute passes. */
	dispose() {

		for ( const pass of this._passes ) pass.dispose();
		for ( const buffer of this._buffers ) buffer.dispose();

	}

}

export { ProgressiveLights };
