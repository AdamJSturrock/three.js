import { AdditiveBlending, Sprite, SpriteNodeMaterial, Vector4 } from 'three/webgpu';
import { Fn, If, Loop, color, float, hash, instanceIndex, instancedArray, uint, uniform, uniformArray, uv, vec3, vec4 } from 'three/tsl';

const frequency = 60;
const maxSteps = 8;

function randomVector( seed ) {

	return vec3( hash( seed ), hash( seed.add( uint( 0x1000000 ) ) ), hash( seed.add( uint( 0x2000000 ) ) ) );

}

function origin() {

	return vec3( 0 );

}

function rise( id, time, random ) {

	return random.mul( vec3( 0.9, 1.4, 0.9 ) ).add( vec3( - 0.45, 0.6, - 0.45 ) );

}

function drift( position, velocity, age, time, random ) {

	const phase = time.mul( 3 ).add( random.x.mul( Math.PI * 2 ) ).add( position.y );
	return vec3( phase.sin().add( 0.32 ), - 0.17, phase.cos().mul( 0.5 ) ).sub( velocity.mul( 0.25 ) );

}

/**
 * A fixed-size ring of GPU particles. Emission, forces and integration run in
 * one compute dispatch per update, even when a frame spans several ticks.
 * New births replace the oldest particles when the ring is full.
 *
 * Add `object` to the scene and call `update( renderer, deltaSeconds )` before
 * drawing. Callbacks build TSL expressions in object space. By default the
 * particles look like sparks drifting up from a fire.
 *
 * @three_import import { GPUParticleSystem } from 'three/addons/objects/GPUParticleSystem.js';
 */
class GPUParticleSystem {

	/**
	 * @param {Object} [options] - Particle settings.
	 * @param {number} [options.capacity=4096] - Slots, each using 32 bytes of simulation storage.
	 * @param {number} [options.rate=900] - Continuous births per second.
	 * @param {number} [options.lifetime=2.5] - Lifetime in seconds, rounded up to a 60 Hz tick.
	 * @param {number} [options.size=0.055] - Sprite width in world units.
	 * @param {ColorRepresentation} [options.color=0xff8a28] - Glow tint.
	 * @param {Function} [options.emitter] - (uint id, float seconds, vec3 random) => vec3 position.
	 * @param {Function} [options.velocity] - (uint id, float seconds, vec3 random) => vec3 initial velocity.
	 * @param {Function} [options.force] - (vec3 position, vec3 velocity, float ageSeconds, float seconds, vec3 random) => vec3 acceleration.
	 */
	constructor( { capacity = 4096, rate = 900, lifetime = 2.5, size = 0.055, color: tint = 0xff8a28, emitter = origin, velocity = rise, force = drift } = {} ) {

		const ticks = Math.ceil( lifetime * frequency );

		if ( ! Number.isSafeInteger( capacity ) || capacity < 1 || capacity > 0x800000 ) throw new RangeError( 'GPUParticleSystem: Invalid capacity.' );
		if ( ! Number.isFinite( rate ) || rate < 0 ) throw new RangeError( 'GPUParticleSystem: Invalid rate.' );
		if ( ! Number.isFinite( ticks ) || ticks < 1 || ticks > 0x1000000 ) throw new RangeError( 'GPUParticleSystem: Invalid lifetime.' );

		this._capacity = capacity;
		this._rate = Math.min( rate, capacity * frequency );
		this._fraction = 0;
		this._cursor = 0;
		this._sequence = 0;
		this._tick = 0;
		this._burst = 0;
		this._disposed = false;

		// Each schedule row is (first slot, birth count, first id, simulation tick).
		const schedule = uniformArray( Array.from( { length: maxSteps }, () => new Vector4() ), 'uvec4' );
		const steps = uniform( 0, 'uint' );
		this._schedule = schedule.array;
		this._steps = steps;

		// Zero-filled buffers start with all slots dead. The fourth components
		// store integer ticks remaining and a random seed exactly representable in f32.
		const positions = instancedArray( capacity, 'vec4' );
		const velocities = instancedArray( capacity, 'vec4' );
		this._positions = positions.value;
		this._velocities = velocities.value;

		this._compute = Fn( () => {

			const p = positions.element( instanceIndex ).toVar();
			const v = velocities.element( instanceIndex ).toVar();

			Loop( { start: uint( 0 ), end: steps, type: 'uint', condition: '<' }, ( { i } ) => {

				const row = schedule.element( i ).toVar();
				const offset = instanceIndex.add( uint( capacity ) ).sub( row.x ).mod( uint( capacity ) );
				const time = float( row.w ).div( frequency );

				If( offset.lessThan( row.y ), () => {

					const id = row.z.add( offset );
					const seed = id.bitAnd( uint( 0xffffff ) );
					const random = randomVector( seed );
					p.assign( vec4( emitter( id, time, random ), ticks ) );
					v.assign( vec4( velocity( id, time, random ), float( seed ) ) );

				} ).ElseIf( p.w.greaterThan( 0 ), () => {

					const age = float( ticks ).sub( p.w ).div( frequency );
					const acceleration = force( p.xyz, v.xyz, age, time, randomVector( uint( v.w ) ) );
					v.assign( vec4( v.xyz.add( acceleration.div( frequency ) ), v.w ) );
					p.assign( vec4( p.xyz.add( v.xyz.div( frequency ) ), p.w.sub( 1 ) ) );

				} );

			} );

			positions.element( instanceIndex ).assign( p );
			velocities.element( instanceIndex ).assign( v );

		} )().compute( capacity ).setName( 'Particle simulation' );

		const attr = positions.toAttribute();
		const life = attr.w.div( ticks );
		const radius = uv().sub( 0.5 ).mul( 2 );
		const glow = radius.dot( radius ).oneMinus().max( 0 );
		const material = new SpriteNodeMaterial( { blending: AdditiveBlending, depthWrite: false } );
		material.positionNode = attr.xyz;
		material.scaleNode = life.sqrt().mul( size );
		material.colorNode = color( tint ).mul( life.mul( 4 ).add( 1 ) );
		material.opacityNode = glow.pow( 3 ).mul( life );

		/**
		 * The instanced sprite, drawn in one call.
		 *
		 * @type {Sprite}
		 */
		this.object = new Sprite( material );
		this.object.count = capacity;
		this.object.frustumCulled = false;

	}

	/**
	 * Queues additional births for the next simulation tick.
	 *
	 * @param {number} count - Number of particles.
	 */
	burst( count ) {

		if ( ! Number.isSafeInteger( count ) || count < 0 ) throw new RangeError( 'GPUParticleSystem: Invalid burst count.' );
		this._burst = Math.min( this._burst + count, this._capacity );

	}

	/**
	 * Advances in fixed ticks, discarding time beyond eight ticks per frame.
	 *
	 * @param {WebGPURenderer} renderer - An initialized WebGPU renderer.
	 * @param {number} delta - Elapsed seconds.
	 */
	update( renderer, delta ) {

		if ( this._disposed ) return;
		if ( ! Number.isFinite( delta ) || delta < 0 ) throw new RangeError( 'GPUParticleSystem: Invalid delta.' );

		this._fraction += Math.min( delta * frequency, maxSteps );
		const steps = Math.floor( this._fraction + 1e-10 );
		if ( steps === 0 ) return;

		this._fraction = Math.max( 0, this._fraction - steps );

		for ( let i = 0; i < steps; i ++ ) {

			const tick = ++ this._tick;
			const births = Math.floor( tick * this._rate / frequency ) - Math.floor( ( tick - 1 ) * this._rate / frequency );
			const count = Math.min( births + this._burst, this._capacity );
			this._schedule[ i ].set( this._cursor, count, this._sequence, tick );
			this._cursor = ( this._cursor + count ) % this._capacity;
			this._sequence = ( this._sequence + count ) >>> 0;
			this._burst = 0;

		}

		this._steps.value = steps;
		renderer.compute( this._compute );

	}

	/**
	 * Detaches the sprite and frees its material, compute pipeline and buffers.
	 */
	dispose() {

		if ( this._disposed ) return;
		this._disposed = true;
		this.object.removeFromParent();
		this.object.material.dispose();
		this._compute.dispose();
		this._positions.dispose();
		this._velocities.dispose();

	}

}

export { GPUParticleSystem };
