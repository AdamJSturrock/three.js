import { OrthographicCamera, PerspectiveCamera, Scene } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createProceduralForest } from '../../../../examples/jsm/objects/ProceduralForest.js';
import { rawComputeTest } from '../../src/nodes/tsl/gpu-raw-test-utils.js';

// Integrate the union of projected triangle spans across the crown. Its
// area controls how much background shows through a distant stand.
function silhouetteArea( geometry, elevation, azimuth ) {

	const c = Math.cos( azimuth ), s = Math.sin( azimuth );
	const vertices = geometry.attributes.position;
	const triangles = geometry.index.array;
	const rows = Array.from( { length: 64 }, () => [] );

	for ( let i = 0; i < triangles.length; i += 3 ) {

		const triangle = [];
		for ( let j = i; j < i + 3; j ++ ) {

			const index = triangles[ j ];
			const x = vertices.getX( index ), y = vertices.getY( index ), z = vertices.getZ( index );
			const v = y * Math.cos( elevation ) + ( x * s + z * c ) * Math.sin( elevation );
			triangle.push( { x: x * c - z * s, y: ( v + 0.5 ) * 40 } );

		}

		triangle.sort( ( a, b ) => a.y - b.y );
		const [ top, mid, bottom ] = triangle;
		const at = ( a, b, y ) => a.x + ( b.x - a.x ) * ( y - a.y ) / ( b.y - a.y );

		for ( let y = Math.ceil( top.y ); y < bottom.y; y ++ ) {

			const left = at( top, bottom, y );
			const right = y < mid.y ? at( top, mid, y ) : at( mid, bottom, y );
			rows[ y ].push( [ Math.min( left, right ), Math.max( left, right ) ] );

		}

	}

	let area = 0;

	for ( const row of rows ) {

		let end = - Infinity;
		row.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );

		for ( const [ start, stop ] of row ) {

			area += Math.max( 0, stop - Math.max( start, end ) );
			end = Math.max( end, stop );

		}

	}

	return area;

}

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'ProceduralForest', () => {

		QUnit.test( 'invalid sizes fail before allocating GPU lists', assert => {

			for ( const side of [ 3, 4.5, 1025, Infinity, NaN ] ) assert.throws( () => createProceduralForest( { side } ), RangeError );
			assert.throws( () => createProceduralForest( { spacing: 0 } ), RangeError );
			assert.throws( () => createProceduralForest( { height: - 1 } ), RangeError );
			assert.throws( () => createProceduralForest( { density: 1.1 } ), RangeError );
			assert.throws( () => createProceduralForest( { seed: - 1 } ), RangeError );

		} );

		QUnit.test( 'draw ranges, bounds and storage stay fixed when moving', assert => {

			const scene = new Scene();
			const forest = createProceduralForest( { side: 32 } );
			scene.add( forest.object );
			const draws = forest.object.children;
			const commands = draws[ 0 ].geometry.indirect;
			assert.strictEqual( draws.length, 3 );
			let released = 0;
			commands.addEventListener( 'dispose', () => released ++ );

			for ( const [ i, tree ] of draws.entries() ) {

				const geometry = tree.geometry;
				assert.strictEqual( tree.frustumCulled, false, 'GPU culls individual trees' );
				assert.strictEqual( geometry.indirect, commands );
				assert.strictEqual( geometry.indirectOffset, 20 * i );
				assert.strictEqual( commands.array[ i * 5 ], geometry.index.count );
				assert.strictEqual( commands.array[ i * 5 + 1 ], 0 );
				if ( i > 0 ) assert.ok( geometry.index.count < draws[ i - 1 ].geometry.index.count );
				geometry.computeBoundingBox();
				assert.strictEqual( geometry.boundingBox.max.y, 1, 'crown reaches the same height at each level' );
				assert.ok( geometry.boundingBox.min.y < 0, 'root extends underground' );
				assert.strictEqual( forest.records[ i ].count, 32 * 32 );

				for ( const resource of [ geometry, tree.material, forest.records[ i ] ] ) {

					resource.addEventListener( 'dispose', () => released ++ );

				}

			}

			const dispatches = [];
			const renderer = {
				getDrawingBufferSize: target => target.set( 480, 320 ),
				compute: node => dispatches.push( node )
			};
			const camera = new PerspectiveCamera();
			forest.update( renderer, camera, 0 );
			camera.position.set( - 700, 1000, 250 );
			forest.update( renderer, camera, 3 );
			assert.deepEqual( dispatches.map( n => n.count ), [ 1, 1024, 1, 1024 ] );
			assert.strictEqual( dispatches[ 0 ], dispatches[ 2 ] );
			assert.strictEqual( dispatches[ 1 ], dispatches[ 3 ] );
			forest.dispose();
			assert.strictEqual( released, 10 );
			assert.strictEqual( scene.children.length, 0 );

		} );

		QUnit.test( 'the three levels maintain average projected coverage', assert => {

			const forest = createProceduralForest( { side: 4 } );

			for ( const elevation of [ 0, Math.PI / 4, Math.PI / 2 ] ) {

				const areas = forest.object.children.map( tree => {

					let total = 0;
					for ( let i = 0; i < 6; i ++ ) total += silhouetteArea( tree.geometry, elevation, i * 0.48 );
					return total;

				} );

				for ( const area of areas.slice( 1 ) ) {

					assert.ok( Math.abs( area / areas[ 0 ] - 1 ) < 0.15, 'projected area within 15% of full geometry' );

				}

			}

			forest.dispose();

		} );

		rawComputeTest( 'world cells survive rebasing and level changes without holes or duplicates', {}, async ( { assert, renderer } ) => {

			if ( ! renderer.backend.isWebGPUBackend ) {

				assert.ok( true, 'SKIPPED: indirect drawing requires native WebGPU' );
				return;

			}

			const density = uniform( 1 );
			const forest = createProceduralForest( {
				side: 16, density: 1, spacing: 1, height: 2, castShadow: true,
				densityNode: () => density,
				heightNode: xz => xz.x.mul( 0.5 )
			} );
			const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 1000 );
			const commands = forest.object.children[ 0 ].geometry.indirect;

			async function snapshot( x, zoom ) {

				camera.position.x = x;
				camera.zoom = zoom;
				camera.updateProjectionMatrix();
				forest.update( renderer, camera, x );
				const args = new Uint32Array( await renderer.getArrayBufferAsync( commands ) );
				const cells = new Map();

				for ( let i = 0; i < 3; i ++ ) {

					const count = args[ 5 * i + 1 ];
					if ( count === 0 ) continue;
					const data = new Float32Array( await renderer.getArrayBufferAsync( forest.records[ i ], null, 0, count * 16 ) );

					for ( let j = 0; j < data.length; j += 4 ) {

						const tree = data.slice( j, j + 4 );
						const key = Math.floor( tree[ 0 ] ) + ',' + Math.floor( tree[ 2 ] );
						assert.notOk( cells.has( key ), 'unique root ' + key );
						assert.strictEqual( tree[ 1 ], tree[ 0 ] * 0.5, 'height follows terrain' );
						cells.set( key, tree );

					}

				}

				return { cells, counts: [ args[ 1 ], args[ 6 ], args[ 11 ] ] };

			}

			try {

				const first = await snapshot( 0, 1000 );
				assert.ok( first.cells.size > 60, 'forest populated' );
				assert.deepEqual( first.counts, [ first.cells.size, 0, 0 ], 'close' );
				const next = await snapshot( - 1, 0.001 );
				assert.deepEqual( next.counts, [ 0, 0, next.cells.size ], 'far' );

				for ( let x = - 3; x < 3; x ++ ) {

					for ( let z = - 3; z < 3; z ++ ) {

						const key = x + ',' + z;
						assert.ok( first.cells.has( key ), 'interior cell ' + key );
						assert.deepEqual( first.cells.get( key ), next.cells.get( key ), 'stable across LOD and signed window move' );

					}

				}

				density.value = 0;
				assert.deepEqual( ( await snapshot( 0, 1 ) ).counts, [ 0, 0, 0 ], 'no stale draws' );

			} finally {

				forest.dispose();

			}

		} );

	} );

} );
