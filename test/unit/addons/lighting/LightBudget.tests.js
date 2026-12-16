import { Vector3 } from 'three/webgpu';
import { LightBudget } from '../../../../examples/jsm/lighting/LightBudget.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'Lighting', () => {

		QUnit.module( 'LightBudget', () => {

			QUnit.test( 'Static tree and moving prefix match exhaustive selection after camera cuts', assert => {

				const positions = new Float32Array( 1000 * 4 );
				const camera = new Vector3();
				const indices = [];
				for ( let i = 0; i < 1000; i ++ ) {

					positions.set( [ i % 10, Math.floor( i / 10 ) % 10, Math.floor( i / 100 ), i ], i * 4 );
					indices.push( i );

				}

				const pool = new LightBudget( { positions, dynamicCount: 10, maxLights: 23, maxShadows: 2, distance: 4, shadowDistance: 2 } );
				const d2 = i => camera.distanceToSquared( new Vector3().fromArray( positions, 4 * i ) );

				for ( const x of [ 0, 9, 3, 11, 19 ] ) {

					camera.set( x, 5, 5 );
					positions.set( [ x, 5, 5, 0 ] );
					const nearest = indices.filter( i => d2( i ) < 16 ).sort( ( a, b ) => d2( a ) - d2( b ) || a - b );
					const entries = pool.update( camera, 0 );
					assert.deepEqual( entries.map( e => e.index ), nearest.slice( 0, 23 ) );
					assert.deepEqual( entries.filter( e => e.shadow ).map( e => e.index ), nearest.filter( i => d2( i ) < 4 ).slice( 0, 2 ) );
					assert.ok( entries.every( e => e.weight === 1 ) );

				}

			} );

			QUnit.test( 'Rank crossings retain incumbents, then fade with no duplicate owners', assert => {

				const positions = new Float32Array( [ - 1, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0 ] );
				const pool = new LightBudget( { positions, maxLights: 2, maxShadows: 1 } );
				const camera = new Vector3( - 0.1, 0, 0 );
				const entries = pool.update( camera, 0 );
				camera.x = 0.01;
				pool.update( camera, 0.02 );
				assert.strictEqual( entries.find( e => e.shadow ).index, 0 );
				assert.ok( entries.every( e => e.weight === 1 ) );

				camera.x = 1;
				pool.update( camera, 0.075 );
				assert.strictEqual( entries[ 0 ].weight, 0.5 );

				for ( let i = 0; i < 20; i ++ ) {

					pool.update( camera, 0.02 );
					assert.ok( entries.length <= 2 && entries.filter( e => e.shadow ).length <= 1 );
					assert.strictEqual( new Set( entries.map( e => e.index ) ).size, entries.length );
					assert.ok( entries.every( e => e.weight >= 0 && e.weight <= 1 ) );

				}

				assert.strictEqual( entries.find( e => e.shadow ).index, 1 );
				assert.strictEqual( entries.find( e => ! e.shadow ).index, 2 );
				assert.ok( entries.every( e => e.weight === 1 ) );

			} );

			QUnit.test( 'A visible subject can outrank a nearer light behind the camera for shadows', assert => {

				const positions = new Float32Array( [ 0, 0, 1, 0, 0, 0, - 6, 0, 0, 0, - 9, 0 ] );
				const pool = new LightBudget( { positions, maxLights: 2, maxShadows: 1 } );
				const entries = pool.update( new Vector3(), 0, new Vector3( 0, 0, - 9 ) );
				assert.strictEqual( entries.find( e => e.shadow ).index, 1, 'Prefer the forward source among the two nearest lights' );
				assert.strictEqual( entries.find( e => ! e.shadow ).index, 0, 'Retain the nearby source for individual lighting' );

			} );

			QUnit.test( 'Prefer contributing lights and cross-fade when power changes', assert => {

				const positions = new Float32Array( [ 1, 0, 0, 0, 3, 0, 0, 0, 6, 0, 0, 0 ] );
				const powers = [ 1, 25, 10000 ];
				const shadowPriority = ( index, d2 ) => powers[ index ] / ( 1 + d2 );
				const pool = new LightBudget( { positions, maxShadows: 1, shadowDistance: 5, shadowPriority } );
				const camera = new Vector3();
				const entries = pool.update( camera, 0 );
				assert.strictEqual( entries.find( e => e.shadow ).index, 1, 'A brighter source wins within range' );
				powers[ 1 ] = 0;
				pool.update( camera, 0.075 );
				assert.strictEqual( entries.find( e => e.shadow ).weight, 0.5 );
				for ( let i = 0; i < 5; i ++ ) pool.update( camera, 0.075 );
				assert.strictEqual( entries.find( e => e.shadow ).index, 0 );
				powers[ 0 ] = 0;
				pool.update( camera, 0.2 );
				assert.notOk( entries.some( e => e.shadow ), 'Exclude unlit and out-of-range lights' );

			} );

			QUnit.test( 'Support empty and disabled budgets and reject invalid bounds', assert => {

				const positions = new Float32Array( 4 );
				const camera = new Vector3();
				assert.deepEqual( new LightBudget( { positions, maxLights: 0 } ).update( camera, 0 ), [] );
				assert.deepEqual( new LightBudget( { positions: new Float32Array() } ).update( camera, 0 ), [] );
				assert.notOk( new LightBudget( { positions, maxShadows: 0 } ).update( camera, 0 )[ 0 ].shadow );
				assert.throws( () => new LightBudget( { positions, dynamicCount: 2 } ), /prefix/ );
				assert.throws( () => new LightBudget( { positions, distance: 0 } ), /radius/ );

			} );

		} );

	} );

} );
