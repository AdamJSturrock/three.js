import { BufferGeometry, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry } from 'three/webgpu';
import { createMeshlets } from '../../../../examples/jsm/utils/MeshletGeometryUtils.js';
import { MeshletHierarchy, createMeshletHierarchy } from '../../../../examples/jsm/utils/MeshletHierarchy.js';

function terrain() {

	const geometry = new PlaneGeometry( 2, 2, 32, 32 );
	const p = geometry.attributes.position;

	for ( let i = 0; i < p.count; i ++ ) p.setZ( i, Math.cos( p.getX( i ) * 4 ) * Math.sin( p.getY( i ) * 5 ) * 0.15 );

	geometry.computeVertexNormals();
	return geometry;

}

// Cancel opposite directed edges. A missing triangle, crack or T-junction
// leaves an unmatched edge somewhere inside the original square.

function countInteriorEdges( meshes ) {

	const edges = new Set();

	for ( const { geometry } of meshes ) {

		const p = geometry.attributes.position;
		const indices = geometry.index.array;

		for ( let i = 0; i < indices.length; i ++ ) {

			const a = indices[ i ], b = indices[ i % 3 === 2 ? i - 2 : i + 1 ];

			if ( p.getX( a ) === p.getX( b ) && Math.abs( p.getX( a ) ) === 1 ) continue;
			if ( p.getY( a ) === p.getY( b ) && Math.abs( p.getY( a ) ) === 1 ) continue;

			const left = p.getX( a ) + ',' + p.getY( a ) + ',' + p.getZ( a );
			const right = p.getX( b ) + ',' + p.getY( b ) + ',' + p.getZ( b );

			if ( ! edges.delete( right + ':' + left ) ) edges.add( left + ':' + right );

		}

	}

	return edges.size;

}

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'Utils', () => {

		QUnit.module( 'MeshletHierarchy', () => {

			QUnit.test( 'Incremental loading, mixed detail and eviction', async ( assert ) => {

				const source = terrain();
				const { root, pages } = await createMeshletHierarchy( source, 4 );
				const hierarchy = new MeshletHierarchy( root, pages[ root.id ], new MeshBasicMaterial() );
				const camera = new PerspectiveCamera( 60, 1, 0.1, 100 );
				camera.position.z = 5;

				assert.ok( pages[ root.id ].index.count < source.index.count, 'Root simplifies the source' );
				assert.strictEqual( createMeshlets( pages[ root.id ] ).lodCount, 1, 'No further simplification of the boundaries' );
				assert.ok( createMeshlets( source ).lodCount > 1, 'Ordinary geometries retain the LOD chain' );
				assert.throws( () => hierarchy.setPage( root.id, null ), /root/ );

				const [ left, right ] = root.children;
				const update = () => hierarchy.update( camera, 512, 0 );
				assert.deepEqual( update(), [ left.id, right.id ] );

				hierarchy.setPage( left.id, pages[ left.id ] );
				assert.deepEqual( update(), [ right.id ] );
				assert.strictEqual( hierarchy.children[ 0 ].geometry, pages[ root.id ], 'Partial replacement keeps the parent' );

				hierarchy.setPage( right.id, pages[ right.id ] );
				for ( const child of left.children ) hierarchy.setPage( child.id, pages[ child.id ] );
				update();

				assert.strictEqual( hierarchy.children.length, 3, 'Only the complete side refines' );
				assert.strictEqual( countInteriorEdges( hierarchy.children ), 0, 'No cracks across the mixed cut' );

				pages.forEach( ( page, id ) => hierarchy.setPage( id, page ) );
				assert.deepEqual( update(), [] );
				assert.strictEqual( hierarchy.children.reduce( ( count, mesh ) => count + mesh.geometry.index.count, 0 ), source.index.count, 'Exact source triangle count' );

				hierarchy.setPage( left.id, null );
				assert.deepEqual( update(), [ left.id ] );
				assert.strictEqual( hierarchy.children.length, 1, 'Parent covers an evicted child' );

			} );

			QUnit.test( 'failed page decodes keep the last complete surface', async ( assert ) => {

				const { root, pages } = await createMeshletHierarchy( terrain(), 4 );
				const hierarchy = new MeshletHierarchy( root, pages[ root.id ], new MeshBasicMaterial() );
				const camera = new PerspectiveCamera();
				camera.position.z = 5;

				const [ left, right ] = hierarchy.update( camera, 512, 0 );
				hierarchy.setPage( left, pages[ left ] );
				assert.throws( () => hierarchy.setPage( right, new BufferGeometry() ), /static indexed/ );
				assert.deepEqual( hierarchy.update( camera, 512, 0 ), [ right ] );
				assert.strictEqual( hierarchy.children[ 0 ].geometry, pages[ root.id ] );

				hierarchy.setPage( right, pages[ right ] );
				hierarchy.update( camera, 512, 0 );
				const broken = pages[ left ].clone();
				broken.index.array[ 0 ] = broken.attributes.position.count;
				assert.throws( () => hierarchy.setPage( left, broken ), /indices/ );
				broken.index.array[ 0 ] = 0;
				broken.attributes.position.setX( 0, NaN );
				assert.throws( () => hierarchy.setPage( left, broken ), /positions/ );
				hierarchy.update( camera, 512, 0 );
				assert.ok( hierarchy.children.some( mesh => mesh.geometry === pages[ left ] ), 'resident page retained' );
				assert.strictEqual( countInteriorEdges( hierarchy.children ), 0 );

			} );

			QUnit.test( 'Perspective, orthographic and world scale', async ( assert ) => {

				const { root, pages } = await createMeshletHierarchy( terrain(), 4 );
				const hierarchy = new MeshletHierarchy( root, pages[ root.id ], new MeshBasicMaterial() );
				const perspective = new PerspectiveCamera( 90, 1, 0.1, 500 );
				const orthographic = new OrthographicCamera( - 10, 10, 10, - 10, 0.1, 500 );

				for ( const camera of [ perspective, orthographic ] ) {

					camera.position.z = 100;
					assert.strictEqual( hierarchy.update( camera, 100, root.error * 2 ).length, camera === perspective ? 0 : 2 );
					camera.position.z = 10;
					assert.strictEqual( hierarchy.update( camera, 100, root.error * 2 ).length, 2 );

				}

				hierarchy.scale.setScalar( 0.1 );
				assert.strictEqual( hierarchy.update( perspective, 100, root.error * 2 ).length, 0 );
				assert.strictEqual( hierarchy.update( perspective, 1000, root.error * 2 ).length, 2 );
				hierarchy.position.x = 100;
				assert.strictEqual( hierarchy.update( perspective, 1000, 0 ).length, 0, 'Offscreen regions do not request detail' );

			} );

			QUnit.test( 'Reject unsupported input', async ( assert ) => {

				const geometry = terrain();
				await assert.rejects( createMeshletHierarchy( geometry, 0 ), /page size/ );
				await assert.rejects( createMeshletHierarchy( geometry.toNonIndexed() ), /static indexed/ );
				geometry.index.array[ 0 ] = 5000;
				await assert.rejects( createMeshletHierarchy( geometry ), /indices/ );

			} );

		} );

	} );

} );
