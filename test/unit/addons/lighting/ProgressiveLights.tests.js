import { PerspectiveCamera } from 'three/webgpu';
import { Fn, If, attributeArray, float, instanceIndex, uniform, uvec2, uvec4, vec3, vec4 } from 'three/tsl';
import { ProgressiveLights } from '../../../../examples/jsm/lighting/ProgressiveLights.js';
import { rawComputeTest } from '../../src/nodes/tsl/gpu-raw-test-utils.js';

const options = {
	count: 9,
	emitter: i => ( { position: vec3( float( i ), 0, 0 ), intensity: vec3( 1 ) } )
};

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'ProgressiveLights', () => {

		QUnit.test( 'rejects invalid source counts, emitters and spacing', assert => {

			for ( const params of [ { count: 0 }, { count: - 1 }, { count: 1.5 }, { count: 0x1000001 },
				{ emitter: null }, { budget: 0 }, { budget: 10 }, { budget: NaN }, { spacing: 0 }, { spacing: - 1 }, { spacing: Infinity }, { spacing: NaN } ] ) {

				assert.throws( () => new ProgressiveLights( { ...options, ...params } ), RangeError );

			}

		} );

		QUnit.test( 'resizes the culling bounds and detail thresholds together', assert => {

			const lod = new ProgressiveLights( { ...options, radius: 1, detail: 2, leafDetail: 0.1 } );
			const camera = new PerspectiveCamera();
			const renderer = { compute() {} };
			lod.update( renderer, camera, 720 );
			const padding = lod._padding.value.clone();
			const footprint = lod._footprint.value;
			const fine = lod._fine.value;
			const passes = lod._passes;
			lod.setGroupSize( 2, 4, 0.2 );
			lod.update( renderer, camera, 720 );
			assert.strictEqual( lod._passes, passes );
			assert.ok( lod._padding.value.equals( padding.multiplyScalar( 2 ) ) );
			assert.strictEqual( lod._footprint.value, 2 * footprint );
			assert.strictEqual( lod._fine.value, 2 * fine );
			assert.throws( () => lod.setGroupSize( - 1 ), RangeError );
			assert.throws( () => lod.setGroupSize( 1, Infinity ), RangeError );
			assert.throws( () => lod.setGroupSize( 1, 1, 0 ), RangeError );
			lod.dispose();

		} );

		QUnit.test( 'reuses reset and selection passes and disposes both buffers', assert => {

			const lod = new ProgressiveLights( options );
			const camera = new PerspectiveCamera();
			const jobs = [];
			const renderer = { compute: passes => jobs.push( passes ) };
			lod.update( renderer, camera, 720 );
			lod.update( renderer, camera, 720, 0.5 );
			assert.strictEqual( jobs.length, 2 );
			assert.strictEqual( jobs[ 0 ], jobs[ 1 ] );
			assert.deepEqual( jobs[ 0 ].map( pass => pass.count ), [ 1, options.count ] );
			assert.deepEqual( Array.from( lod.indirect.array ), [ 3, 0, 0, 0 ] );

			let released = 0;
			for ( const resource of [ ...lod._passes, ...lod._buffers ] ) {

				resource.addEventListener( 'dispose', () => released ++ );

			}

			lod.dispose();
			assert.strictEqual( released, 4 );

		} );

		rawComputeTest( 'culls offscreen sources and restores stable ranks and flux across a zoom', {}, async ( { assert, renderer } ) => {

			if ( ! renderer.backend.isWebGPUBackend ) {

				assert.ok( true, 'WebGPU required for indirect draws' );
				return;

			}

			const camera = new PerspectiveCamera( 90, 1, 0.1, 1000 );
			const offset = uniform( 100 );
			const lod = new ProgressiveLights( {
				count: options.count,
				emitter: i => ( {
					position: vec3( float( i ).add( i.equal( 1 ).select( offset, 0 ) ), 0, i.equal( 0 ).select( offset, 0 ) ),
					intensity: vec3( 1, 2, 3 )
				} )
			} );
			const live = uniform( 0, 'uint' );
			const values = attributeArray( options.count, 'vec4' );
			const sample = Fn( () => {

				If( instanceIndex.lessThan( live ), () => {

					const light = lod.emitter( instanceIndex );
					values.element( instanceIndex ).assign( vec4( float( light.id ), light.intensity ) );

				} );

			} )().compute( options.count );

			async function read( distance, expected ) {

				camera.position.z = distance;
				lod.update( renderer, camera, 100 );
				const draw = new Uint32Array( await renderer.getArrayBufferAsync( lod.indirect ) );
				assert.deepEqual( Array.from( draw ), [ 3, expected.length, 0, 0 ], 'indirect draw at ' + distance );
				live.value = Math.min( draw[ 1 ], options.count );
				renderer.compute( sample );

				const data = new Float32Array( await renderer.getArrayBufferAsync( values.value ) );
				const lights = [];
				for ( let i = 0; i < live.value; i ++ ) {

					lights.push( Array.from( data.subarray( 4 * i, 4 * i + 4 ) ) );

				}

				// The append order of atomic writes can vary between dispatches.
				lights.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
				assert.deepEqual( lights.map( light => light[ 0 ] ), expected, 'source IDs at ' + distance );
				for ( let channel = 1; channel <= 3; channel ++ ) {

					const total = lights.reduce( ( sum, light ) => sum + light[ channel ], 0 );
					assert.ok( Math.abs( total - channel * ( offset.value ? 7 : 9 ) ) < 0.05, 'preserves visible flux' );

				}

				return lights;

			}

			try {

				// ID 0 is behind the camera and ID 1 is beyond the padded right edge.
				await read( 25, [ 2, 3, 4, 5, 6, 7, 8 ] );
				offset.value = 0;
				const all = [ 0, 1, 2, 3, 4, 5, 6, 7, 8 ];
				const near = await read( 25, all );
				const half = await read( 100, [ 0, 1, 2, 3, 4, 5 ] );
				// At 50% density the middle rank fades to half of the full 2x gain.
				assert.deepEqual( half[ 4 ], [ 4, 1, 2, 3 ] );
				const far = await read( 600, [ 0 ] );
				assert.deepEqual( far[ 0 ], [ 0, 9, 18, 27 ] );
				assert.deepEqual( await read( 25, all ), near );

			} finally {

				sample.dispose();
				values.value.dispose();
				lod.dispose();

			}

		} );

		rawComputeTest( 'resolves the last thousand IDs of a billion-source catalogue and conserves flux', {}, async ( { assert, renderer } ) => {

			if ( ! renderer.backend.isWebGPUBackend ) {

				assert.ok( true, 'WebGPU required for indirect draws' );
				return;

			}

			const camera = new PerspectiveCamera( 90, 1, 0.01, 1000 );
			const members = 1000;
			const lod = new ProgressiveLights( {
				count: 1000000, members, spacing: 2, detail: 1,
				emitter: i => ( {
					position: vec3( 0, 0, i.equal( 999999 ).select( - 0.25, 800 ) ),
					intensity: vec3( 1 )
				} ),
				member: ( id, child, parent ) => ( {
					position: parent.position.add( vec3( float( child ).mul( 0.00001 ), 0, 0 ) ),
					intensity: parent.intensity
				} )
			} );

			const live = uniform( 0, 'uint' );
			const ids = attributeArray( members, 'uvec2' );
			const flux = attributeArray( members, 'float' );
			const sample = Fn( () => {

				If( instanceIndex.lessThan( live ), () => {

					const light = lod.emitter( instanceIndex );
					ids.element( instanceIndex ).assign( uvec2( light.id, light.child ) );
					flux.element( instanceIndex ).assign( light.intensity.x );

				} );

			} )().compute( members );

			async function read( distance, expected ) {

				camera.position.z = distance;
				lod.update( renderer, camera, 1000 );
				const draw = new Uint32Array( await renderer.getArrayBufferAsync( lod.indirect ) );
				assert.deepEqual( Array.from( draw ), [ 3, expected, 0, 0 ] );
				live.value = Math.min( draw[ 1 ], members );
				renderer.compute( sample );

				// Keep IDs as integers. Adjacent catalogue entries alias in a float32.
				const pairs = new Uint32Array( await renderer.getArrayBufferAsync( ids.value ) );
				const powers = new Float32Array( await renderer.getArrayBufferAsync( flux.value ) );
				const catalogue = new Set();
				let valid = true;
				let total = 0;
				for ( let j = 0; j < live.value; j ++ ) {

					const parent = pairs[ 2 * j ];
					const child = pairs[ 2 * j + 1 ];
					if ( parent !== 999999 || child >= members ) valid = false;
					catalogue.add( parent * members + child );
					total += powers[ j ];

				}

				assert.ok( Math.abs( total - 1 ) < 0.00001, 'one parent worth of flux at ' + distance );
				assert.strictEqual( catalogue.size, expected );
				assert.ok( valid, 'IDs in final parent' );
				if ( expected === members ) assert.ok( catalogue.has( 999999999 ), 'final catalogue ID' );

			}

			try {

				assert.strictEqual( lod.catalogueSize, 1000000000 );
				await read( 0, members );
				await read( 700, 1 );
				await read( 0, members );

			} finally {

				sample.dispose();
				ids.value.dispose();
				flux.value.dispose();
				lod.dispose();

			}

		} );

		QUnit.test( 'rejects oversized leaf groups and missing leaf emitters', assert => {

			const nested = { ...options, members: 2, member: options.emitter };
			assert.throws( () => new ProgressiveLights( { ...nested, leaves: 250001, leaf: options.emitter } ), RangeError );
			assert.throws( () => new ProgressiveLights( { ...nested, leaves: 1000 } ), RangeError );

		} );

		QUnit.test( 'changes population without rebuilding the hierarchy or exceeding storage limits', assert => {

			const nested = { ...options, members: 400, member: options.emitter, leaves: 250000, leaf: options.emitter };
			assert.throws( () => new ProgressiveLights( { ...nested, count: 0x400001 } ), RangeError );
			const lod = new ProgressiveLights( { ...nested, count: 1000000 } );

			try {

				const passes = lod._passes.slice();
				const buffers = lod._buffers.slice();
				assert.strictEqual( lod.catalogueSize, 100000000000000 );
				assert.strictEqual( buffers[ 0 ].count, 2000000 );
				assert.strictEqual( passes[ 1 ].count, 1000000 );
				assert.ok( passes[ 2 ].dispatchSize.isIndirectStorageBufferAttribute );

				for ( const [ members, leaves ] of [[ 1, 1 ], [ 1, 250000 ], [ 400, 1 ], [ 17, 11341 ], [ 400, 250000 ]] ) {

					lod.setPopulation( members, leaves );
					assert.strictEqual( lod.catalogueSize, members * leaves * 1000000 );
					assert.strictEqual( lod._activeMembers.value, members );
					assert.strictEqual( lod._activeLeaves.value, leaves );
					assert.ok( passes.every( ( pass, i ) => pass === lod._passes[ i ] ) );
					assert.ok( buffers.every( ( buffer, i ) => buffer === lod._buffers[ i ] ) );

				}

				for ( const [ members, leaves ] of [[ 0, 1 ], [ 401, 1 ], [ 1.5, 1 ], [ 1, 0 ], [ 1, 250001 ], [ 1, NaN ]] ) {

					assert.throws( () => lod.setPopulation( members, leaves ), RangeError );
					assert.strictEqual( lod.catalogueSize, 100000000000000 );

				}

			} finally {

				lod.dispose();

			}

		} );

		rawComputeTest( 'retains every anchor when requested leaves exceed a uint counter', {}, async ( { assert, renderer } ) => {

			if ( ! renderer.backend.isWebGPUBackend ) {

				assert.ok( true, 'WebGPU required for indirect draws' );
				return;

			}

			const count = 20000;
			const camera = new PerspectiveCamera( 90, 1, 0.01, 1000 );
			const lod = new ProgressiveLights( {
				count, members: 400, leaves: 250000, leafDetail: 1,
				emitter: () => ( { position: vec3( 0, 0, - 0.25 ), intensity: vec3( 1 ) } ),
				member: ( id, child, parent ) => parent,
				leaf: ( id, child, leaf, group ) => group
			} );

			try {

				// Each request exceeds the entire extra budget. Even the final
				// append must fail safely after almost five billion requested slots.
				lod.setPopulation( 1, 250000 );
				lod.update( renderer, camera, 1000 );
				const draw = new Uint32Array( await renderer.getArrayBufferAsync( lod.indirect ) );
				assert.deepEqual( Array.from( draw ), [ 3, count, 0, 0 ] );
				const entries = new Uint32Array( await renderer.getArrayBufferAsync( lod._buffers[ 0 ] ) );
				const ids = new Set();
				for ( let i = 0; i < count; i ++ ) ids.add( entries[ i * 4 ] / 400 );
				assert.strictEqual( ids.size, count, 'one unique seed per anchor' );
				assert.ok( ids.has( count - 1 ), 'fixed member stride' );

			} finally {

				lod.dispose();

			}

		} );

		rawComputeTest( 'splits just the closest subgroup up to the final star of a 100 trillion-source catalogue', {}, async ( { assert, renderer } ) => {

			if ( ! renderer.backend.isWebGPUBackend ) {

				assert.ok( true, 'WebGPU required for indirect draws' );
				return;

			}

			const camera = new PerspectiveCamera( 90, 1, 0.01, 1000 );
			const members = 400;
			const leaves = 250000;
			const capacity = members - 1 + leaves;
			const lod = new ProgressiveLights( {
				count: 1000000, members, leaves, detail: 1, leafDetail: 0.11, spacing: 2,
				emitter: i => ( {
					position: vec3( 0, 0, i.equal( 999999 ).select( - 0.1, 800 ) ),
					intensity: vec3( 1 )
				} ),
				member: ( id, child, parent ) => ( {
					position: vec3( 0, 0, child.equal( 399 ).select( - 0.1, - 100 ) ),
					intensity: parent.intensity
				} ),
				leaf: ( id, child, leaf, group ) => ( { position: group.position, intensity: group.intensity } )
			} );

			const live = uniform( 0, 'uint' );
			const ids = attributeArray( capacity, 'uvec4' );
			const flux = attributeArray( capacity, 'float' );
			const sample = Fn( () => {

				If( instanceIndex.lessThan( live ), () => {

					const light = lod.emitter( instanceIndex );
					ids.element( instanceIndex ).assign( uvec4( light.id, light.child, light.leaf, 0 ) );
					flux.element( instanceIndex ).assign( light.intensity.x );

				} );

			} )().compute( capacity );

			async function read( distance, expected ) {

				camera.position.z = distance;
				lod.update( renderer, camera, 1000 );
				const draw = new Uint32Array( await renderer.getArrayBufferAsync( lod.indirect ) );
				assert.deepEqual( Array.from( draw ), [ 3, expected, 0, 0 ] );
				live.value = Math.min( draw[ 1 ], capacity );
				renderer.compute( sample );

				const data = new Uint32Array( await renderer.getArrayBufferAsync( ids.value ) );
				const powers = new Float32Array( await renderer.getArrayBufferAsync( flux.value ) );
				const catalogue = new Set();
				let valid = true;
				let total = 0;
				for ( let j = 0; j < live.value; j ++ ) {

					const parent = data[ 4 * j ];
					const child = data[ 4 * j + 1 ];
					const leaf = data[ 4 * j + 2 ];
					if ( parent !== 999999 || child >= members || leaf >= leaves ) valid = false;
					if ( child !== 399 && leaf !== 0 ) valid = false;
					// Compose in JS since the catalogue ID exceeds a GPU uint.
					catalogue.add( ( parent * members + child ) * leaves + leaf );
					total += powers[ j ];

				}

				assert.ok( valid, 'only the closest subgroup can expand' );
				assert.strictEqual( catalogue.size, expected );
				assert.ok( catalogue.has( 999999 * members * leaves ), 'anchor of the final parent' );
				if ( expected > members ) {

					assert.ok( catalogue.has( ( 1000000 * members - 1 ) * leaves + expected - members ), 'final active leaf' );
					assert.ok( powers.slice( 0, live.value ).every( x => x > 0 ), 'positive shares below 1 / 65536 survive' );

				}

				assert.ok( Math.abs( total - 1 ) < 0.00001, 'one parent worth of flux at ' + distance );

			}

			try {

				assert.strictEqual( lod.catalogueSize, 100000000000000 );
				await read( 0, capacity );
				await read( 700, 1 );
				lod.setPopulation( 1, 1 );
				await read( 0, 1 );
				lod.setPopulation( 17, 1 );
				await read( 0, 17 );
				lod.setPopulation( members, 127 );
				await read( 0, members + 126 );
				lod.setPopulation( members, 1000 );
				await read( 0, members + 999 );
				lod.setPopulation( members, leaves );
				await read( 0, capacity );

			} finally {

				sample.dispose();
				ids.value.dispose();
				flux.value.dispose();
				lod.dispose();

			}

		} );

	} );

} );
