// CPU regression checks. Run with node test/e2e/asteria-terrain.js.
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { createGeography } from '../../examples/jsm/asteria/AsteriaGeography.js';
import { createTerrain } from '../../examples/jsm/asteria/AsteriaTerrain.js';

const planet = { surface: 'earth', seed: 876, color: 0x688748 };
const radius = 6371000;
const surface = new Float32Array( 16 * 8 ).fill( 800 );
const albedo = { userData: {
	geography: { surface, pixels: new Uint8Array( surface.length * 4 ).fill( 180 ) },
	oceanMask: { image: { width: 16, height: 8, data: new Uint8Array( surface.length * 4 ) } }
} };

function frame( quaternion, natural = true ) {

	const scene = new THREE.Scene();
	const geography = createGeography( { planet, radius, globe: { quaternion }, albedo } );
	const terrain = createTerrain( { planet, scene, radius, seed: planet.seed, geography, natural } );
	const grids = scene.getObjectByName( 'Planet terrain' ).children;
	return { terrain, geography, grids };

}

function seaHeight( terrain, x, z ) {

	const d = x * x + z * z;
	return terrain.heightAt( x, z ) + d / ( radius + Math.sqrt( radius * radius - d ) );

}

// Same site viewed from another heading. Include the north pole, where
// longitude is undefined, and two points straddling the map wrap.
const up = new THREE.Vector3( 0, 1, 0 );
const a = frame( new THREE.Quaternion() );
const b = frame( new THREE.Quaternion().setFromAxisAngle( up, Math.PI / 2 ) );
for ( const [ x, z ] of [[ 0, 0 ], [ 8, 3 ], [ 0, - 520 ], [ - 1200, 0.001 ], [ - 1200, - 0.001 ], [ 4000, 7200 ], [ 1900000, 4000 ]] ) {

	const h = seaHeight( a.terrain, x, z );
	assert( Math.abs( h - 800 ) <= 82, 'No artificial beach, channel, shelf or flattening at range' );
	assert( Math.abs( h - seaHeight( b.terrain, z, - x ) ) < 1e-5, 'Relief rotated with the camera' );

}

assert.equal( a.terrain.landingMargin( 0, 0 ), Infinity );
assert( Math.abs( a.terrain.heightAt( - 1200, 0.001 ) - a.terrain.heightAt( - 1200, - 0.001 ) ) < 0.005 );
assert( Math.abs( a.terrain.heightAt( 0, 0 ) - a.terrain.heightAt( 40, 32 ) ) > 0.1, 'Missing local relief' );
b.terrain.dispose();

// Re-enter at a new tangent origin. The site seed changes but the planet
// seed and every metre of relief at the shared location must survive.
const target = new THREE.Vector3( 154321, 0, - 29342 );
target.y = Math.sqrt( radius * radius - target.lengthSq() );
const centred = frame( new THREE.Quaternion().setFromUnitVectors( target.clone().normalize(), up ) );
assert.notEqual( centred.geography.seed, a.geography.seed );
assert( Math.abs( centred.terrain.heightAt( 0, 0 ) - seaHeight( a.terrain, target.x, target.z ) ) < 1e-5 );
centred.terrain.dispose();

for ( const height of [ - 1000, - 0.01, 0, 0.01, 170 ] ) {

	surface.fill( height );
	assert.equal( Math.sign( a.terrain.heightAt( 0, 0 ) ), Math.sign( height ), 'Coastline shifted' );

}

surface.fill( 800 );
const spacing = g => g.attributes.position.getX( 1 ) - g.attributes.position.getX( 0 );
function checkSeams( x, z, altitude ) {

	a.terrain.update( x, z, altitude );
	const grids = a.grids.filter( mesh => mesh.visible ).map( mesh => mesh.geometry ).sort( ( l, r ) => spacing( l ) - spacing( r ) );
	assert( grids.length > 1 );
	for ( let i = 1; i < grids.length; i ++ ) {

		const child = grids[ i - 1 ], parent = grids[ i ];
		const p = child.attributes.position, q = parent.attributes.position;
		const row = Math.sqrt( p.count );
		const step = spacing( parent );
		assert.equal( step, 2 * spacing( child ) );
		for ( let j = 0; j < row; j += 2 ) {

			for ( const k of [ j, row * j, row * j + row - 1, row * ( row - 1 ) + j ] ) {

				const index = ( p.getX( k ) - q.getX( 0 ) ) / step + row * ( p.getZ( k ) - q.getZ( 0 ) ) / step;
				for ( const name of [ 'position', 'normal', 'color', 'uv', 'elevation' ] ) {

					const fine = child.attributes[ name ], coarse = parent.attributes[ name ];
					for ( let n = 0; n < fine.itemSize; n ++ ) {

						assert.equal( fine.array[ k * fine.itemSize + n ], coarse.array[ index * fine.itemSize + n ], name + ' seam' );

					}

				}

			}

		}

	}

	return spacing( grids[ 0 ] );

}

let tintAtOrigin = 0;
const tint = a.geography.tint;
a.geography.tint = ( x, z, color, amount ) => {

	if ( x === 0 && z === 0 ) tintAtOrigin = amount;
	return tint( x, z, color, amount );

};

checkSeams( 0, 0, 80000 );
assert( tintAtOrigin > 0.7, 'Missing orbital albedo at the landing point' );
checkSeams( 184.5, - 333.8, 901 );
checkSeams( 36000, 52000, 1600 );

// Compare a real mesh intersection on either side of a level retiring.
// Odd half-grid vertices must already lie on the coarser triangle.
function sample( meshes, x, z ) {

	const ray = new THREE.Raycaster( new THREE.Vector3( x, 10000, z ), new THREE.Vector3( 0, - 1, 0 ) );
	const hits = ray.intersectObjects( meshes.filter( mesh => mesh.visible ), false );
	assert( hits.length > 0, 'Hole in terrain mesh' );
	return hits[ 0 ].point.y;

}

const threshold = a.terrain.heightAt( 0, 0 ) + 64;
assert.equal( checkSeams( 0, 0, threshold - 0.001 ), 0.5 );
const before = sample( a.grids, 0.5, 0.5 );
assert.equal( checkSeams( 0, 0, threshold + 0.001 ), 1 );
assert( Math.abs( before - sample( a.grids, 0.5, 0.5 ) ) < 1e-4 );
a.terrain.dispose();

// A two-millimetre crossing formerly moved this ridge by 118 metres.
const guided = frame( new THREE.Quaternion(), false );
guided.terrain.update( 255.999, 800, 12 );
const ridge = sample( guided.grids, - 2176, 2496 );
guided.terrain.update( 256.001, 800, 12 );
assert( Math.abs( ridge - sample( guided.grids, - 2176, 2496 ) ) < 0.01 );
assert( guided.terrain.heightAt( 0, 0 ) > 0 && guided.terrain.heightAt( 0, - 520 ) < - 155 );
guided.terrain.dispose();

console.log( 'Asteria terrain: planet-fixed relief, coastlines, guided landing and LOD seams passed.' );
