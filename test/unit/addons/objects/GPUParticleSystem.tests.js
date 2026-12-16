import { Scene, WebGPURenderer } from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { GPUParticleSystem } from '../../../../examples/jsm/objects/GPUParticleSystem.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'Objects', () => {

		QUnit.module( 'GPUParticleSystem', () => {

			QUnit.test( 'Rate and ring order are independent of frame grouping', assert => {

				function collect( frames ) {

					const system = new GPUParticleSystem( { capacity: 5, rate: 17.5 } );
					const events = [];
					const renderer = {
						compute( node ) {

							assert.strictEqual( node.count, 5 );

							for ( let i = 0; i < system._steps.value; i ++ ) {

								events.push( system._schedule[ i ].toArray() );

							}

						}
					};

					for ( let i = 0; i < frames; i ++ ) system.update( renderer, 2 / frames );
					system.dispose();
					return events;

				}

				const events = collect( 24 );
				assert.deepEqual( collect( 144 ), events );
				assert.strictEqual( events.length, 120 );
				assert.deepEqual( events[ 119 ], [ 4, 1, 34, 120 ] );

			} );

			QUnit.test( 'Bursts survive sub-tick frames, saturate and expire after one tick', assert => {

				const system = new GPUParticleSystem( { capacity: 7, rate: 0 } );
				let calls = 0;
				const renderer = { compute: () => calls ++ };
				system.burst( 4 );
				system.update( renderer, 1 / 120 );
				assert.strictEqual( calls, 0 );
				system.burst( 8 );
				system.update( renderer, 1 / 120 );
				assert.deepEqual( system._schedule[ 0 ].toArray(), [ 0, 7, 0, 1 ] );
				system.update( renderer, 10 );
				assert.strictEqual( calls, 2, 'Long stalls cost one dispatch' );
				assert.strictEqual( system._steps.value, 8, 'Catch-up is bounded' );
				assert.deepEqual( system._schedule[ 7 ].toArray(), [ 0, 0, 7, 9 ] );
				system.dispose();

			} );

			QUnit.test( 'Release owned GPU resources once and detach from the scene', assert => {

				const system = new GPUParticleSystem( { capacity: 9 } );
				const scene = new Scene();
				scene.add( system.object );
				const buffers = [ system._positions, system._velocities ];
				assert.strictEqual( buffers[ 0 ].array.byteLength + buffers[ 1 ].array.byteLength, 32 * 9 );

				const resources = [ ...buffers, system.object.material, system._compute ];
				const released = [];
				for ( const resource of resources ) resource.addEventListener( 'dispose', () => released.push( resource ) );

				system.dispose();
				system.dispose();
				system.update( { compute: () => assert.ok( false, 'Dispatch after disposal' ) }, 1 / 60 );
				assert.strictEqual( scene.children.length, 0 );
				assert.strictEqual( released.length, 4 );
				assert.strictEqual( new Set( released ).size, 4 );

			} );

			QUnit.test( 'Invalid settings cannot corrupt the ring', assert => {

				assert.throws( () => new GPUParticleSystem( { capacity: 0 } ), /capacity/ );
				assert.throws( () => new GPUParticleSystem( { lifetime: Infinity } ), /lifetime/ );
				assert.throws( () => new GPUParticleSystem( { rate: - 1 } ), /rate/ );
				const system = new GPUParticleSystem();
				assert.throws( () => system.burst( 1.5 ), /count/ );
				assert.throws( () => system.update( {}, NaN ), /delta/ );
				system.dispose();

			} );

			const gpuTest = typeof navigator !== 'undefined' && navigator.gpu ? QUnit.test : QUnit.skip;

			gpuTest( 'GPU ring wrap, integration and expiration', async assert => {

				const renderer = new WebGPURenderer();
				const system = new GPUParticleSystem( {
					capacity: 3, rate: 0, lifetime: 3 / 60,
					emitter: id => vec3( float( id ), 0, 0 ),
					velocity: () => vec3( 0, 60, 0 ),
					force: () => vec3( 0, 0, 3600 )
				} );

				try {

					await renderer.init();

					if ( ! renderer.backend.isWebGPUBackend ) {

						assert.expect( 0 );
						return;

					}

					system.burst( 2 );
					system.update( renderer, 1 / 60 );
					system.burst( 2 );
					system.update( renderer, 1 / 60 );
					system.update( renderer, 2 / 60 );

					const output = new Float32Array( await renderer.getArrayBufferAsync( system._positions ) );
					const expected = [ 3, 2, 3, 1, 1, 3, 6, 0, 2, 2, 3, 1 ];

					for ( let i = 0; i < expected.length; i ++ ) {

						assert.ok( Math.abs( output[ i ] - expected[ i ] ) < 1e-5, 'Component ' + i + ' was ' + output[ i ] );

					}

				} finally {

					system.dispose();
					await renderer.dispose();

				}

			} );

		} );

	} );

} );
