import { BufferAttribute, BufferGeometry, Frustum, Group, Matrix4, Mesh, Sphere } from 'three/webgpu';

import { MeshoptClusterizer } from '../libs/meshopt_clusterizer.module.js';
import { MeshoptSimplifier } from '../libs/meshopt_simplifier.module.js';
import { MESHLET_SIZE, ready } from './MeshletGeometryUtils.js';

const _view = new Matrix4();
const _projection = new Matrix4();
const _frustum = new Frustum();
const _sphere = new Sphere();

// Give each page its own compact vertex data so it can be uploaded and released independently.

function createPage( source, indices, vertices ) {

	const page = new BufferGeometry();
	page.isMeshletPageGeometry = true;

	const remap = new Map();
	const local = [];

	for ( const index of indices ) {

		if ( ! remap.has( index ) ) remap.set( index, remap.size );
		local.push( remap.get( index ) );

	}

	page.setIndex( local );

	for ( const [ name, attribute ] of Object.entries( source.attributes ) ) {

		const size = attribute.itemSize;
		const values = new Float32Array( remap.size * size );

		for ( const [ index, localIndex ] of remap ) {

			for ( let j = 0; j < size; j ++ ) values[ localIndex * size + j ] = attribute.getComponent( vertices[ index ], j );

		}

		page.setAttribute( name, new BufferAttribute( values, size ) );

	}

	return page;

}

// Validate decoded data before replacing a resident page or hiding its parent.
function validateSurface( geometry ) {

	const { index, attributes, drawRange } = geometry;
	const { position, normal } = attributes;

	if ( ! index || index.itemSize !== 1 || ! index.count || index.count % 3 !== 0 || position?.itemSize !== 3 || normal?.itemSize !== 3 ||
		geometry.groups.length || drawRange.start !== 0 || drawRange.count < index.count ||
		attributes.skinIndex || attributes.skinWeight || Object.keys( geometry.morphAttributes ).length ||
		Object.values( attributes ).some( a => a.isInstancedBufferAttribute || a.count !== position.count || a.itemSize > 4 ) ) {

		throw new Error( 'MeshletHierarchy: Expected a single static indexed surface with normals.' );

	}

	if ( index.array.some( i => i >= position.count || i < 0 || ! Number.isInteger( i ) ) ) {

		throw new Error( 'MeshletHierarchy: Invalid indices.' );

	}

	for ( let i = 0; i < position.count; i ++ ) {

		if ( ! Number.isFinite( position.getX( i ) ) || ! Number.isFinite( position.getY( i ) ) || ! Number.isFinite( position.getZ( i ) ) ) {

			throw new Error( 'MeshletHierarchy: Invalid positions.' );

		}

	}

}

/**
 * Partitions one static, indexed surface into spatial meshlet pages. Run this once at
 * asset preparation time. The root and its descendants store only bounds, error and
 * page IDs. An application can store each returned geometry separately.
 *
 * This measures positional error only. Page boundaries are locked during simplification,
 * so adjacent regions can refine independently even when the target size is exceeded.
 *
 * @param {BufferGeometry} geometry - A single indexed surface with position and normal attributes.
 * @param {number} [pageSize=16] - Target number of 64-triangle meshlets per page.
 * @return {Promise<Object>} The root node and the array of page geometries.
 */
async function createMeshletHierarchy( geometry, pageSize = 16 ) {

	await ready;

	if ( ! Number.isSafeInteger( pageSize ) || pageSize < 1 ) throw new RangeError( 'MeshletHierarchy: Invalid page size.' );

	validateSurface( geometry );

	const { index } = geometry;
	const { position } = geometry.attributes;
	const positions = new Float32Array( position.count * 3 );

	for ( let i = 0; i < positions.length; i ++ ) positions[ i ] = position.getComponent( Math.floor( i / 3 ), i % 3 );

	// Meshoptimizer emits spatial clusters in tree order. Split ranges of whole
	// clusters, retaining the original triangles at the leaves.

	const clusters = MeshoptClusterizer.buildMeshletsSpatial( index.array, positions, 3, MESHLET_SIZE * 3, MESHLET_SIZE / 2, MESHLET_SIZE, 0.5 );
	const offsets = new Uint32Array( clusters.meshletCount + 1 );
	const order = new Uint32Array( index.count );

	for ( let i = 0, cursor = 0; i < clusters.meshletCount; i ++ ) {

		const cluster = MeshoptClusterizer.extractMeshlet( clusters, i );
		for ( const corner of cluster.triangles ) order[ cursor ++ ] = cluster.vertices[ corner ];
		offsets[ i + 1 ] = cursor;

	}

	const pages = [];

	function build( start, end ) {

		const children = [];
		const vertices = new Map();
		const indices = [];
		const xyz = [];

		// Only pass this region's positions to WASM. Passing the full model at
		// every node would copy the entire vertex buffer once per page.

		for ( let i = offsets[ start ]; i < offsets[ end ]; i ++ ) {

			const v = order[ i ];

			if ( ! vertices.has( v ) ) {

				vertices.set( v, vertices.size );
				xyz.push( positions[ v * 3 ], positions[ v * 3 + 1 ], positions[ v * 3 + 2 ] );

			}

			indices.push( vertices.get( v ) );

		}

		const points = new Float32Array( xyz );
		const sphere = new Sphere();
		const bounds = MeshoptClusterizer.computeSphereBounds( points, 3 );
		sphere.center.set( bounds.centerX, bounds.centerY, bounds.centerZ );
		sphere.radius = bounds.radius;

		let error = 0;
		let triangles = new Uint32Array( indices );

		if ( end - start > pageSize ) {

			const middle = Math.floor( ( start + end ) / 2 );
			children.push( build( start, middle ), build( middle, end ) );

			const target = Math.min( triangles.length, pageSize * MESHLET_SIZE * 3 );
			const [ reduced, deviation ] = MeshoptSimplifier.simplify( triangles, points, 3, target, Infinity, [ 'LockBorder', 'ErrorAbsolute' ] );

			if ( reduced.length > 0 ) {

				triangles = reduced;
				error = Math.max( deviation, children[ 0 ].error, children[ 1 ].error );

			}

		}

		const id = pages.length;
		pages.push( createPage( geometry, triangles, Array.from( vertices.keys() ) ) );

		return { id, sphere, error, children };

	}

	const root = build( 0, clusters.meshletCount );
	return { root, pages };

}

/**
 * Selects meshlet pages by projected geometric error. The root stays resident.
 * Call update() before rendering and supply requested pages as they arrive.
 * Each page uses one level in MeshletDrawingPipeline, which handles culling
 * individual clusters after this group selects regions on the CPU.
 *
 * @augments Group
 * @three_import import { MeshletHierarchy, createMeshletHierarchy } from 'three/addons/utils/MeshletHierarchy.js';
 */
class MeshletHierarchy extends Group {

	/**
	 * @param {Object} root - The root returned by createMeshletHierarchy().
	 * @param {BufferGeometry} geometry - The root page.
	 * @param {Material} material - The material shared by all pages.
	 */
	constructor( root, geometry, material ) {

		super();

		this.root = root;
		this.material = material;
		this._pages = new Map();
		this._requests = [];
		this._frame = 0;
		this._scale = 0;
		this._perspective = true;

		this.setPage( root.id, geometry );

	}

	/**
	 * Adds a resident page or releases it with null. The caller owns the
	 * geometry and may dispose it after removal. Update before rendering.
	 *
	 * @param {number} id - The requested page ID.
	 * @param {?BufferGeometry} geometry - The page, or null to evict it.
	 */
	setPage( id, geometry ) {

		if ( geometry === null && id === this.root.id ) throw new Error( 'MeshletHierarchy: The root must remain resident.' );

		if ( geometry !== null ) validateSurface( geometry );

		const previous = this._pages.get( id );
		if ( previous ) this.remove( previous );

		if ( geometry === null ) {

			this._pages.delete( id );

		} else {

			// Also mark pages decoded from a file, which may lose custom flags.
			geometry.isMeshletPageGeometry = true;
			const mesh = new Mesh( geometry, this.material );
			mesh._pageFrame = - 1;
			this._pages.set( id, mesh );

		}

	}

	/**
	 * Updates the active cut and returns missing pages in a reused array. A
	 * missing sibling keeps the parent visible over the entire region.
	 *
	 * @param {Camera} camera - The view to refine for.
	 * @param {number} height - The viewport height in physical pixels.
	 * @param {number} [threshold=1] - Allowed pixel error, or zero for full detail.
	 * @return {Array<number>} Missing page IDs.
	 */
	update( camera, height, threshold = 1 ) {

		this.updateWorldMatrix( true, false );
		camera.updateWorldMatrix( true, false );

		_view.multiplyMatrices( camera.matrixWorldInverse, this.matrixWorld );
		_projection.multiplyMatrices( camera.projectionMatrix, _view );
		_frustum.setFromProjectionMatrix( _projection, camera.coordinateSystem, camera.reversedDepth );

		this._scale = height * Math.abs( camera.projectionMatrix.elements[ 5 ] ) * 0.5 * _view.getMaxScaleOnAxis();
		this._perspective = camera.isPerspectiveCamera === true;
		this._requests.length = 0;
		this._frame ++;
		this._visit( this.root, threshold );

		for ( let i = this.children.length - 1; i >= 0; i -- ) {

			const mesh = this.children[ i ];
			if ( mesh._pageFrame !== this._frame ) this.remove( mesh );

		}

		return this._requests;

	}

	_visit( node, threshold ) {

		_sphere.copy( node.sphere ).applyMatrix4( _view );

		const depth = this._perspective ? Math.max( 0, - _sphere.center.z - _sphere.radius ) : 1;

		if ( node.children.length && _frustum.intersectsSphere( node.sphere ) && ( threshold === 0 || this._scale * node.error > threshold * depth ) ) {

			const count = this._requests.length;

			for ( const child of node.children ) {

				if ( ! this._pages.has( child.id ) ) this._requests.push( child.id );

			}

			if ( this._requests.length === count ) {

				for ( const child of node.children ) this._visit( child, threshold );
				return;

			}

		}

		const mesh = this._pages.get( node.id );
		mesh._pageFrame = this._frame;
		if ( mesh.parent !== this ) this.add( mesh );

	}

}

export { MeshletHierarchy, createMeshletHierarchy };
