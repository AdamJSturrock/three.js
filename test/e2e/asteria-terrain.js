// CPU regression checks. Run with node test/e2e/asteria-terrain.js.
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { createGeography, createSurfaceNoise, createSurfaceField } from '../../examples/jsm/asteria/AsteriaGeography.js';
import { createTerrain } from '../../examples/jsm/asteria/AsteriaTerrain.js';
import { createWater } from '../../examples/jsm/asteria/AsteriaWater.js';

const planet = { surface: 'earth', seed: 876, color: 0x688748 };
const radius = 6371000;
const surface = new Float32Array( 16 * 8 ).fill( 800 );
const albedo = { userData: {
	geography: { surface, pixels: new Uint8Array( surface.length * 4 ).fill( 180 ) },
	oceanMask: { image: { width: 16, height: 8, data: new Uint8Array( surface.length * 4 ) } }
} };

function frame( quaternion, natural = true, body = planet ) {

	const scene = new THREE.Scene();
	const geography = createGeography( { planet: body, radius, globe: { quaternion }, albedo } );
	const terrain = createTerrain( { planet: body, scene, radius, seed: body.seed, geography, natural } );
	const grids = scene.getObjectByName( 'Planet terrain' ).children;
	return { scene, terrain, geography, grids };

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

// Compare the continuous planetary field with the samples that drive
// the atlas. No elevation lookup may depend on the preview resolution.
let rng = 189;
const noise = createSurfaceNoise( Float32Array.from( { length: 8192 }, () => ( rng = ( Math.imul( rng, 1664525 ) + 1013904223 ) >>> 0 ) / 4294967296 ) );
const paint = {};
const point = new THREE.Vector3( 0.75, 0.23, 0.31 ).normalize();
for ( const kind of [ 'earth', 'ocean', 'rock', 'desert', 'cloud', 'ice', 'lava', 'gas', 'neptune' ] ) {

	const sample = createSurfaceField( noise, kind, 1.73, 0.5 );
	const expected = sample( point.x, point.y, point.z, paint );
	assert( Number.isFinite( expected ) );
	assert.equal( expected, sample( point.x, point.y, point.z ) );
	if ( kind === 'gas' || kind === 'neptune' ) {

		assert.equal( expected, 0 );
		continue;

	}

	const body = { ...planet, surface: kind };
	const quaternion = new THREE.Quaternion().setFromUnitVectors( point, up );
	for ( const width of [ 16, 512 ] ) {

		const reference = { width, height: width / 2, sampleSurface: sample, mask: new Uint8Array( width * width * 2 ) };
		const geography = createGeography( { planet: body, radius, globe: { quaternion }, albedo: { userData: { geography: { reference } } } } );
		const first = geography.heightAt( 0, 0 );
		geography.uvAt( 30000, 15000, new THREE.Vector2() );
		assert.equal( first, geography.heightAt( 0, 0 ) );
		if ( kind === 'ocean' && expected < - 36 ) assert( first < 0 );
		else assert( Math.abs( first - expected ) < 1e-6, 'Surface diverged from orbit on ' + kind );

	}

}

// An infinitesimal change at the waterline must not create a cliff.
createSurfaceField( noise, 'earth', 1.73, 0.5 )( point.x, point.y, point.z, paint );
for ( const delta of [ - 1e-8, 0, 1e-8 ] ) {

	const sample = createSurfaceField( noise, 'earth', 1.73, paint.height - delta );
	const h = sample( point.x, point.y, point.z );
	assert( Math.sign( h ) === Math.sign( delta ) && Math.abs( h ) < 0.001 );

}

// The landform changes with the class of planet. It stays fixed when the
// same site is approached from a different compass heading.
const profiles = new Set();
for ( const kind of [ 'rock', 'ice', 'lava', 'earth', 'desert' ] ) {

	const body = { ...planet, surface: kind };
	const first = frame( new THREE.Quaternion(), true, body );
	const turned = frame( new THREE.Quaternion().setFromAxisAngle( up, Math.PI / 2 ), true, body );
	const heights = [];
	for ( let i = 0; i < 40; i ++ ) {

		const x = 1250 * i, z = 73 * i;
		const h = seaHeight( first.terrain, x, z );
		assert( Math.abs( h - seaHeight( turned.terrain, z, - x ) ) < 1e-5 );
		const biome = first.terrain.biomeAt( x, z );
		assert( biome && biome === first.terrain.biomeAt( x, z ) );
		heights.push( Math.round( h ) );

	}

	assert( Math.max( ...heights ) - Math.min( ...heights ) > 20, 'Flat relief on ' + kind );
	profiles.add( heights.join() );
	first.terrain.dispose();
	turned.terrain.dispose();

}

assert.equal( profiles.size, 5, 'Landforms differ only by colour' );

// Opposite meridians once formed a 160 m cliff across a 4 cm step.
// Vary both polar rows so a constant test map cannot mask the discontinuity.
const polar = {
	width: 4, height: 2, surface: Int16Array.of( 880, 720, 720, 880, 720, 880, 880, 720 ),
	pixels: new Uint8Array( 32 ), mask: new Uint8Array( 32 )
};
for ( let i = 0; i < polar.surface.length; i ++ ) polar.pixels[ i * 4 ] = polar.surface[ i ] - 720;
for ( const angle of [ 0, Math.PI ] ) {

	const quaternion = new THREE.Quaternion().setFromAxisAngle( new THREE.Vector3( 1, 0, 0 ), angle );
	const geography = createGeography( { planet, radius, globe: { quaternion }, albedo: { userData: { geography: { reference: polar } } } } );
	assert( Math.abs( geography.heightAt( 0, 0 ) - 800 ) < 1e-5, 'Incorrect polar mean' );
	assert( Math.abs( geography.heightAt( - 0.02, 0 ) - geography.heightAt( 0.02, 0 ) ) < 1e-5, 'Polar cliff' );
	const tint = x => geography.tint( x, 0, new THREE.Color() ).r;
	assert( Math.abs( tint( - 0.02 ) - tint( 0.02 ) ) < 1e-5, 'Polar colour seam' );

}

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
const activeGrids = () => a.grids.filter( mesh => mesh.visible ).map( mesh => mesh.geometry ).sort( ( l, r ) => spacing( l ) - spacing( r ) );
function checkSeams( x, z, altitude ) {

	a.terrain.update( x, z, altitude );
	const grids = activeGrids();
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

// Reused rows and columns must be identical to an uncached rebuild,
// including the one-sided derivatives on the old and new perimeters.
for ( const [ x, z ] of [[ 36048, 51960 ], [ 36000, 52000 ]] ) {

	checkSeams( x, z, 1600 );
	const fresh = frame( new THREE.Quaternion() );
	fresh.terrain.update( x, z, 1600 );
	const comparison = fresh.grids.filter( grid => grid.visible );
	const grids = activeGrids();
	for ( let i = 0; i < grids.length; i ++ ) {

		for ( const [ name, attribute ] of Object.entries( grids[ i ].attributes ) ) {

			assert.deepEqual( attribute.array, comparison[ i ].geometry.attributes[ name ].array, 'Retained ' + name );

		}

	}

	fresh.terrain.dispose();

}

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

// At a high-altitude retirement, a projected spherical midpoint differs
// measurably from the UV interpolated along the parent's triangle edge.
const retirement = a.terrain.heightAt( 0, 0 ) + 65536;
assert.equal( checkSeams( 0, 0, retirement - 0.001 ), 512 );
const [ child, parent ] = activeGrids();
const fine = child.attributes.uv, coarse = parent.attributes.uv;
const row = Math.sqrt( fine.count );
const offset = ( row - 1 ) / 4;
for ( let j = 0; j < row; j ++ ) {

	for ( let i = 0; i < row; i ++ ) {

		const corner = ( offset + ( j >> 1 ) ) * row + offset + ( i >> 1 );
		const left = corner + ( i & 1 ), right = corner + ( j & 1 ) * row;
		const k = j * row + i;
		assert.equal( fine.getX( k ), Math.fround( ( coarse.getX( left ) + coarse.getX( right ) ) / 2 ), 'U shifted at retirement' );
		assert.equal( fine.getY( k ), Math.fround( ( coarse.getY( left ) + coarse.getY( right ) ) / 2 ), 'V shifted at retirement' );

	}

}

a.terrain.dispose();

// A two-millimetre crossing formerly moved this ridge by 118 metres.
const guided = frame( new THREE.Quaternion(), false );
guided.terrain.update( 255.999, 800, 12 );
const ridge = sample( guided.grids, - 2176, 2496 );
guided.terrain.update( 256.001, 800, 12 );
assert( Math.abs( ridge - sample( guided.grids, - 2176, 2496 ) ) < 0.01 );
assert( guided.terrain.heightAt( 0, 0 ) > 0 && guided.terrain.heightAt( 0, - 520 ) < - 155 );
guided.terrain.dispose();

// Start with an entirely flat ocean. Shelves, trenches and ridges must
// exist away from the scripted landing site and survive a change of frame.
const ocean = { ...planet, surface: 'ocean' };
const sea = frame( new THREE.Quaternion(), true, ocean );
for ( const h of [ - 32, - 0.5, 0, 2, 700 ] ) {

	surface.fill( h );
	assert.equal( sea.geography.heightAt( 0, 0 ), h, 'Ocean relief changed a coastline or island' );

}

surface.fill( - 3700 );
let shallow = Infinity, deep = 0, diveX, diveZ;
for ( let z = - 64000; z <= 64000; z += 2000 ) {

	for ( let x = - 64000; x <= 64000; x += 2000 ) {

		const depth = - seaHeight( sea.terrain, x, z );
		assert( depth > 0, 'Submerged shelf became land' );
		shallow = Math.min( shallow, depth );
		if ( depth > deep && Math.hypot( x, z ) > 18000 ) {

			deep = depth;
			diveX = x;
			diveZ = z;

		}

	}

}

assert( shallow < 180 && deep > 5000, 'Missing offshore shelf or trench' );
for ( const dx of [ - 52, 0, 52 ] ) {

	for ( const dz of [ - 52, 0, 52 ] ) {

		assert( seaHeight( sea.terrain, diveX + dx, diveZ + dz ) < - 155, 'Insufficient dive clearance' );

	}

}

const dive = new THREE.Vector3( diveX, Math.sqrt( radius ** 2 - diveX ** 2 - diveZ ** 2 ), diveZ );
const revisit = frame( new THREE.Quaternion().setFromUnitVectors( dive.normalize(), up ), true, ocean );
assert( Math.abs( revisit.terrain.heightAt( 0, 0 ) + deep ) < 1e-5, 'Trench moved on re-entry' );
// From altitude, only the terrain should draw the distant ocean. Its
// culling bounds must still contain sea level above the deepest trench.
const water = createWater( { scene: revisit.scene, radius, seed: ocean.seed, sun: up, terrain: revisit.terrain } );
const waves = revisit.scene.getObjectByName( 'Ocean waves' );
revisit.terrain.update( 0, 0, 2000 );
water.update( 0, 0, 2000, 0 );
water.setFade( 1 );
assert.equal( waves.visible, false, 'Overlapping ocean meshes at flight altitude' );
const inner = revisit.grids.find( mesh => mesh?.visible );
assert( inner.geometry.boundingSphere.containsPoint( new THREE.Vector3() ), 'Sea surface outside terrain bounds' );

revisit.terrain.update( 0, 0, 0 );
water.update( 0, 0, 0, 0.1 );
water.setFade( 1 );
assert.equal( waves.visible, true, 'Missing waves when returning to the sea' );
assert( Math.abs( sample( revisit.grids, 0, 0 ) + deep ) < 0.001, 'Seabed mesh and collision disagree' );
water.dispose();
const alternate = frame( new THREE.Quaternion(), true, { ...ocean, seed: 1987 } );
assert.notEqual( alternate.geography.heightAt( diveX, diveZ ), sea.geography.heightAt( diveX, diveZ ), 'Planet seed ignored' );
const earth = frame( new THREE.Quaternion() );
assert.equal( earth.geography.heightAt( diveX, diveZ ), - 3700, 'Earth bathymetry was modified' );
for ( const world of [ sea, revisit, alternate, earth ] ) world.terrain.dispose();

console.log( 'Asteria terrain: planet-fixed relief, oceans, coastlines, guided landing and LOD seams passed.' );
