import { DataTexture, LinearFilter, MathUtils, Mesh, MeshStandardNodeMaterial, PlaneGeometry, Vector2 } from 'three/webgpu';
import { texture } from 'three/tsl';
import { ImprovedNoise } from '../math/ImprovedNoise.js';
import { VirtualTexture } from '../textures/VirtualTexture.js';
import { MeshletHierarchy, createMeshletHierarchy } from './MeshletHierarchy.js';

const noise = new ImprovedNoise();
const size = 256;
const pageSize = 64;

// Evaluate in world space so adjacent tiles agree along their borders.
function makePage( level, x, y ) {

	const scale = size / ( pageSize * 2 ** level );
	const pixels = new Uint8Array( ( pageSize + 2 ) ** 2 * 4 );
	let i = 0;

	for ( let row = - 1; row <= pageSize; row ++ ) {

		const v = ( y * pageSize + row + 0.5 ) * scale;

		for ( let col = - 1; col <= pageSize; col ++ ) {

			const u = ( x * pageSize + col + 0.5 ) * scale;
			const grass = noise.noise( u / 5, v / 5, 0.3 );
			const grain = noise.noise( u * 4, v * 4, 1.3 ) * 19;
			const rock = MathUtils.smoothstep( Math.max( Math.abs( u - 128 ), Math.abs( v - 128 ) ), 50, 86 );
			pixels[ i ++ ] = 43 + grass * 24 + grain + rock * 20;
			pixels[ i ++ ] = 41 + grass * 12 + grain + rock * 8;
			pixels[ i ++ ] = 17 + grass * 8 + grain * 0.5 + rock * 23;
			pixels[ i ++ ] = 255;

		}

	}

	return pixels;

}

async function createGround( scene, baseline ) {

	const geometry = new PlaneGeometry( size, size, 128, 128 ).rotateX( - Math.PI / 2 );
	const position = geometry.attributes.position;

	for ( let i = 0; i < position.count; i ++ ) {

		const x = position.getX( i ), z = position.getZ( i );
		const edge = MathUtils.smoothstep( Math.max( Math.abs( x ), Math.abs( z ) ), 52, 100 );
		const ridge = Math.abs( noise.noise( x / 36, z / 36, 0.5 ) );
		position.setY( i, edge * ( 8 + ridge * 30 + noise.noise( x / 6, z / 6, 1.1 ) * 4 ) );

	}

	geometry.computeVertexNormals();
	const material = new MeshStandardNodeMaterial();

	if ( baseline ) {

		// Use the same height field and colour function at full resolution.
		const resolution = 16 * pageSize;
		const pixels = new Uint8Array( resolution * resolution * 4 );

		for ( let y = 0; y < 16; y ++ ) {

			for ( let x = 0; x < 16; x ++ ) {

				const data = makePage( 4, x, y );

				for ( let row = 0; row < pageSize; row ++ ) {

					const start = ( ( row + 1 ) * ( pageSize + 2 ) + 1 ) * 4;
					pixels.set( data.subarray( start, start + pageSize * 4 ), ( ( y * pageSize + row ) * resolution + x * pageSize ) * 4 );

				}

			}

		}

		const map = new DataTexture( pixels, resolution, resolution );
		map.magFilter = map.minFilter = LinearFilter;
		map.needsUpdate = true;
		material.colorNode = texture( map );
		const ground = new Mesh( geometry, material );
		ground.receiveShadow = true;
		scene.add( ground );
		return { update() {}, stats: { terrainPages: 0, textureTiles: 0 } };

	}

	const { root, pages } = await createMeshletHierarchy( geometry );
	const cache = new VirtualTexture( pageSize, 6, 65, makePage( 0, 0, 0 ), makePage );
	material.colorNode = cache.sample();
	const terrain = new MeshletHierarchy( root, pages[ root.id ], material );
	scene.add( terrain );

	const min = new Vector2(), max = new Vector2();
	const stats = { terrainPages: 0, textureTiles: 0 };

	function update( camera, height ) {

		const requests = terrain.update( camera, height, 2 );
		for ( const id of requests ) terrain.setPage( id, pages[ id ] );
		for ( const patch of terrain.children ) patch.receiveShadow = true;
		stats.terrainPages = terrain.children.length;

		// Keep a patch of fine texture near the camera. The rest uses the root.
		const u = MathUtils.clamp( 0.5 + camera.position.x / size, 0, 1 );
		const v = MathUtils.clamp( 0.5 - camera.position.z / size, 0, 1 );
		min.set( Math.max( 0, u - 0.2 ), Math.max( 0, v - 0.2 ) );
		max.set( Math.min( 1, u + 0.2 ), Math.min( 1, v + 0.2 ) );
		cache.setView( 4, min, max );
		if ( cache.needsUpdate ) cache.update().then( loaded => {

			if ( loaded ) stats.textureTiles ++;

		} );

	}

	return { update, stats };

}

export { createGround };
