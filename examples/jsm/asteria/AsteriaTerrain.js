import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { applyDistantWater } from './AsteriaWater.js';

// X and Z are tangent-plane metres. Keep one absolute height function for
// contact, vegetation, shoreline depth and all levels of the terrain mesh.
export function createTerrain( { scene, planet, radius, seed, geography, natural = false } ) {

	const surface = planet.surface;
	const ocean = surface === 'ocean';
	const wet = surface === 'earth' || ocean;
	const icy = surface === 'ice';
	const desert = surface === 'desert' || surface === 'cloud';
	const lava = surface === 'lava';
	const lattice = new Float32Array( 512 * 512 );
	const planetSeed = ( natural ? planet.seed ?? seed : geography?.seed ?? seed ) >>> 0;
	let state = planetSeed;

	for ( let i = 0; i < lattice.length; i ++ ) {

		state = ( Math.imul( state, 1664525 ) + 1013904223 ) >>> 0;
		lattice[ i ] = state / 2147483648 - 1;

	}

	function noise( x, z, mask = 511 ) {

		const i = Math.floor( x ), j = Math.floor( z );
		const a = i & mask, b = ( i + 1 ) & mask;
		const c = ( j & mask ) << 9, d = ( ( j + 1 ) & mask ) << 9;
		x -= i;
		z -= j;
		x *= x * ( 3 - 2 * x );
		z *= z * ( 3 - 2 * z );
		return ( lattice[ c + a ] * ( 1 - x ) + lattice[ c + b ] * x ) * ( 1 - z ) +
			( lattice[ d + a ] * ( 1 - x ) + lattice[ d + b ] * x ) * z;

	}

	const smooth = THREE.MathUtils.smoothstep;
	const valley = ocean ? 1.28 : 1;
	const reach = Math.min( radius * 0.52, 1800000 );

	// Recover the globe's three planet-fixed axes once. Reconstructing the
	// sphere in XYZ avoids a longitude seam and a per-vertex UV round trip.
	const point = new THREE.Vector3();
	const axes = new THREE.Matrix3();
	if ( natural ) {

		const uv = new THREE.Vector2();
		const axis = ( x, z ) => {

			geography.uvAt( x, z, uv );
			const lon = ( 0.5 - uv.x ) * Math.PI * 2, lat = ( uv.y - 0.5 ) * Math.PI;
			return new THREE.Vector3( Math.cos( lat ) * Math.cos( lon ), Math.sin( lat ), Math.cos( lat ) * Math.sin( lon ) );

		};

		axes.setFromMatrix4( new THREE.Matrix4().makeBasis( axis( radius, 0 ), axis( 0, 0 ), axis( 0, radius ) ) );

	}

	function locate( x, z ) {

		point.set( x, Math.sqrt( Math.max( 0, radius * radius - x * x - z * z ) ), z ).applyMatrix3( axes );

	}

	// Squared normal components sum to one. Each projection contributes
	// most where it is tangent to the sphere, including at either pole.
	function planetNoise( period ) {

		const x = point.x / period, y = point.y / period, z = point.z / period;
		return ( x * x * noise( y + 41, z ) + y * y * noise( z + 73, x ) + z * z * noise( x + 17, y ) ) /
			( x * x + y * y + z * z );

	}

	function climate( x, z ) {

		if ( ! natural ) return noise( x / 63 + 2, z / 63 ) + 0.42 * noise( x / 13, z / 13 );
		locate( x, z );
		return planetNoise( 63 ) + 0.42 * planetNoise( 13 );

	}

	// Each natural height sample also leaves its surface feature here for the
	// colour pass and biomes: ridge crest, crater rim, dune crest, crevasse
	// or molten channel, depending on the planet type.
	let feature = 0;

	// At most one crater or cone per cubic cell of a planet-fixed lattice,
	// kept inside its cell so neighbours never need sampling. Centres away
	// from the surface leave smaller, shallower bowls and thin the field.
	function crater( size, salt, cone = false ) {

		const fx = point.x / size, fy = point.y / size, fz = point.z / size;
		const i = Math.floor( fx ), j = Math.floor( fy ), k = Math.floor( fz );
		let h = Math.imul( i, 0x8da6b343 ) ^ Math.imul( j, 0xd8163841 ) ^ Math.imul( k, 0xcb1ab31f ) ^ Math.imul( salt + planetSeed, 0x27d4eb2f );
		h = Math.imul( h ^ ( h >>> 15 ), 0x2c1b3c6d );
		h = Math.imul( h ^ ( h >>> 12 ), 0x297a2d39 );
		h ^= h >>> 15;
		// Centres stay 0.28 cells from every face, beyond the 1.8 r reach.
		const r = 0.06 + 0.095 * ( h >>> 24 ) / 255;
		const dx = fx - i - 0.28 - 0.44 * ( h & 255 ) / 255;
		const dy = fy - j - 0.28 - 0.44 * ( h >>> 8 & 255 ) / 255;
		const dz = fz - k - 0.28 - 0.44 * ( h >>> 16 & 255 ) / 255;
		const s = Math.sqrt( dx * dx + dy * dy + dz * dz ) / r;
		if ( s >= 1.8 ) return 0;
		if ( cone ) {

			// A cinder cone with a summit vent.
			const vent = Math.max( 0, 1 - s / 0.3 );
			feature += vent;
			return ( 0.8 * ( 1 - s / 1.8 ) ** 2 - 0.45 * vent * vent ) * r * size;

		}

		// A flat floor, a sharp raised rim and a fading ejecta blanket.
		// Dark floors and bright rims overprint in order of size.
		feature += s < 1 ? smooth( s, 0.45, 1 ) * 1.5 - 0.5 : 1 - smooth( s, 1, 1.8 );
		return ( s < 1 ? 0.07 - 0.31 * Math.min( 1, ( 1 - s * s ) * 1.5 ) : 0.07 * ( ( 1.8 - s ) / 0.8 ) ** 2 ) * r * size;

	}

	// Transverse dunes across one prevailing wind: a long windward slope and
	// a short slip face. The warp bends the crests.
	const wind = new THREE.Vector3( lattice[ 1 ] + 1.1, lattice[ 2 ] * 0.4, lattice[ 3 ] ).normalize();
	function dune( wavelength, warp ) {

		let s = ( point.x * wind.x + point.y * wind.y + point.z * wind.z ) / wavelength + warp;
		s -= Math.floor( s );
		const t = s < 0.74 ? s / 0.74 : ( 1 - s ) / 0.26;
		return t * t * ( 3 - 2 * t );

	}

	// Folded ranges with sharp crests, flat sediment-filled valleys and
	// rougher ground on the ridges. Bounded by 79 m.
	function folds() {

		const fold = planetNoise( 1250 ) + 0.45 * planetNoise( 3100 );
		const crest = 1 - Math.min( 1, Math.abs( fold ) * 1.5 );
		feature = crest;
		return ( crest * crest - 0.42 ) * 88 + ( 0.35 + 0.65 * crest ) * ( planetNoise( 410 ) * 16 +
			planetNoise( 97 ) * 8 + planetNoise( 23 ) * 2.6 ) + planetNoise( 6.3 ) * 0.7 + planetNoise( 2.1 ) * 0.12;

	}

	// Worn highlands under several generations of impacts.
	function craters() {

		const high = 1 - Math.abs( planetNoise( 6100 ) );
		const fault = Math.abs( planetNoise( 2050 ) + planetNoise( 520 ) * 0.24 );
		const scarp = 1 - smooth( fault, 0.02, 0.26 );
		return scarp * scarp * ( 155 + 90 * high ) + ( high * high - 0.5 ) * 300 + planetNoise( 1300 ) * 34 + planetNoise( 190 ) * 5 + planetNoise( 4.2 ) * 0.3 +
			crater( 3600, 1 ) + crater( 880, 2 ) + crater( 210, 3 ) + crater( 52, 4 ) + crater( 13, 5 );

	}

	// Sand seas fill broad basins between stepped mesas and buttes. Dune
	// crests vary in height along their length and break into segments.
	function sands() {

		const erg = smooth( planetNoise( 23000 ) + 0.12 * planetNoise( 5300 ), - 0.06, 0.24 );
		const layers = planetNoise( 4700 ) * 3.4 + planetNoise( 1150 ) * 0.8;
		const tier = Math.floor( layers );
		const warp = 1.7 * planetNoise( 1900 ) + 0.5 * planetNoise( 430 );
		const crest = dune( 270, warp ) * ( 0.72 + 0.28 * planetNoise( 820 ) );
		feature = erg * crest;
		return ( tier + smooth( layers - tier, 0.84, 0.97 ) ) * 52 * ( 1 - 0.85 * erg ) +
			erg * ( 48 * crest + 4.2 * dune( 38, warp * 3.1 ) ) + planetNoise( 140 ) * 6 + planetNoise( 9 ) * 0.4;

	}

	// Ice domes cut by U-shaped troughs, crevasse fields and wind-carved
	// sastrugi, with sharp horns breaking through the sheet.
	function glaciers() {

		const trough = Math.abs( planetNoise( 2900 ) + 0.35 * planetNoise( 820 ) );
		const horn = smooth( 1 - Math.abs( planetNoise( 1700 ) ), 0.74, 1 );
		const crack = 1 - smooth( Math.abs( planetNoise( 230 ) + 0.18 * planetNoise( 61 ) ), 0, 0.045 );
		feature = crack;
		return planetNoise( 7600 ) * 140 - 160 * ( 1 - smooth( trough, 0, 0.17 ) ) + horn * horn * 300 - 5 * crack +
			0.45 * dune( 16, planetNoise( 120 ) * 2 ) + planetNoise( 37 ) * 1.6;

	}

	// Stacked lobate flows and cinder cones, threaded by molten channels.
	function flows() {

		const flow = planetNoise( 2600 ) * 2.6 + planetNoise( 640 ) * 0.7;
		const lobe = Math.floor( flow );
		const channel = 1 - smooth( Math.abs( planetNoise( 760 ) + 0.22 * planetNoise( 180 ) ), 0, 0.05 );
		const clinker = 1 - Math.abs( planetNoise( 9.5 ) );
		feature = channel;
		const flank = 1 - smooth( Math.abs( planetNoise( 3200 ) + flow * 0.09 ), 0, 0.37 );
		return flank * flank * 280 + planetNoise( 9800 ) * 170 + ( lobe + smooth( flow - lobe, 0.78, 0.98 ) ) * 27 - 8 * channel +
			crater( 2200, 6, true ) + crater( 520, 7, true ) + clinker * clinker * 1.6 + planetNoise( 46 ) * 2.2;

	}

	function mappedElevation( x, z ) {

		const mapped = geography.heightAt( x, z );
		locate( x, z );
		feature = 0;
		// Earth-like detail stays within 82 m up to 1 km, then grows with
		// the uplands to at most 283 m above 3.2 km, except where polar ice
		// sheets bury them.
		const polar = smooth( Math.abs( point.y ) / radius, 0.9, 0.97 );
		let relief = wet ? folds() * ( 1 + 2.6 * smooth( mapped, 1000, 3200 ) * ( 1 - polar ) ) :
			desert ? sands() : icy ? glaciers() : lava ? flows() : craters();
		if ( wet && mapped > 0 ) {

			// Dry basins within a living world form dunes too. Determine the
			// amount continuously from clear-sky colour, before local shading.
			const { r, g, b } = geography.tint( x, z, orbital.setRGB( 0, 0, 0 ), 1 );
			const sand = smooth( r - b, 0.08, 0.31 ) * smooth( r - g, 0.025, 0.12 ) * ( 1 - smooth( mapped, 900, 2100 ) );
			if ( sand > 0 ) {

				const warp = planetNoise( 850 ) * 0.95 + planetNoise( 290 ) * 0.18;
				const crest = dune( 210, warp );
				feature = THREE.MathUtils.lerp( feature, crest, sand );
				relief = THREE.MathUtils.lerp( relief, relief * 0.32 + ( crest - 0.5 ) * 39 + dune( 34, warp * 3 ) * 3, sand );

			}

		}

		// Taper it near the coast so neither shallow water nor low islands
		// ever change sign. Every relief stays below its taper height.
		return mapped + relief * Math.min( 1, Math.abs( mapped ) / ( wet ? 300 : 900 ) );

	}

	function guidedElevation( x, z ) {

		const d = Math.sqrt( x * x + z * z );
		const landing = smooth( d, 6, 105 );
		const warp = noise( x / 140 + 42, z / 140 );
		const rolling = noise( x / 35, z / 35 + 26 );
		const grain = noise( x / 7, z / 7 ) * 0.34 + noise( x / 1.9, z / 1.9 ) * 0.07;
		const meadow = 12 + ( wet ? 0.127 * z : 0.036 * z ) + landing * ( 4 * warp + 2.4 * rolling ) + grain;
		if ( d < 65 ) return meadow;

		// Two unequal headlands frame a fjord. At higher elevations they
		// dissolve into the same folded ridges as the surrounding continent.
		const a = x + 74 * warp + 21 * rolling;
		const b = z + 50 * noise( x / 121, z / 179 );
		const basin = Math.max( 0, - b );
		const shore = Math.abs( a + 0.08 * b ) - valley * ( 102 + basin * 0.44 ) +
			Math.max( 0, b ) * 0.85 + Math.max( 0, basin - 1600 ) * 0.86;
		const large = noise( x / 4200, z / 5100 ) + 0.39 * noise( x / 1450, z / 1730 );
		const inland = smooth( d, 1750, 7800 );
		const continent = wet ? ( large + 0.04 ) * 870 : 260 + large * 230;
		const foundation = ( 1 - inland ) * THREE.MathUtils.clamp( shore * 0.34, - 145, 385 ) + inland * continent;
		const rock = smooth( foundation, - 6, 135 );
		const ridge = 1 - Math.abs( noise( ( a + b * 0.54 ) / 990, ( b - a * 0.4 ) / 740 ) );
		const spine = 1 - Math.abs( noise( x / 87 + warp, z / 97 ) );
		const strata = 1 - Math.abs( noise( ( x - z ) / 26, ( x + z ) / 34 ) );
		const range = smooth( d, 120, 1320 ) * ( 425 + 350 * inland );
		const crags = ( ridge * ridge * ( 0.46 + spine * 0.15 ) + 0.032 * strata ) * range;
		const mound = foundation + rock * ( crags + 29 * warp + rolling * 11 );
		let h = THREE.MathUtils.lerp( meadow, wet ? mound : Math.max( 7, mound + 55 ),
			smooth( d, 65, 285 ) ) + grain * landing;

		if ( wet && d > 130 ) {

			// On ocean worlds, only the highest volcanic ridges break the
			// surface. Preserve the landing island and its sandy perimeter.
			if ( ocean && d > 185 ) {

				const swell = noise( x / 640 + 82, z / 570 ) + 0.42 * large;
				const islands = - 297 + 346 * swell + smooth( swell, 0.39, 0.92 ) *
					( 165 * ridge + 87 * spine + 42 * warp );
				h = THREE.MathUtils.lerp( h, islands, smooth( d, 185, 860 ) );

			}

			// A drowned valley opens out beyond the beach. Its uninterrupted
			// central channel fits the ship even at the narrowest headland.
			const north = - z;
			if ( north > 130 && north < 3400 ) {

				const span = 194 + 48 * warp + 14 * rolling + 85 * smooth( north, 360, 1500 );
				const banks = 1 - smooth( Math.abs( x ), span, span + 165 + 75 * spine );
				const channel = banks * smooth( north, 130, 328 ) * ( 1 - smooth( north, 2300, 3400 ) );
				const floor = - 270 + 27 * warp + 13 * rolling - 66 * ridge - 37 * spine;
				h = THREE.MathUtils.lerp( h, Math.min( h, floor ), channel );

			}

			if ( h < - 2 ) {

				// Low sand waves between fractured shelves and basalt spurs.
				const reef = smooth( rolling + warp * 0.45, 0.24, 0.91 );
				const bedrock = reef * ( 12 + 19 * strata + 6 * grain ) - 9 * ( 1 - strata );
				const sand = Math.sin( x * 0.82 + z * 1.47 + 8 * rolling ) * 0.13;
				h += bedrock * smooth( - h, 12, 90 ) + ( sand + grain ) * smooth( - h, 2, 10 );

			}

		}

		if ( geography && d > 3400 ) {

			// The signed height of the orbital map fixes coastlines and ranges.
			// Add finer folds on land without moving the zero-height contour.
			const mapped = geography.heightAt( x, z );
			const relief = smooth( mapped, 0, 450 ) * ( ( ridge * ridge - 0.5 ) * 115 +
				( spine - 0.5 ) * 23 + ( strata - 0.5 ) * 8 + 17 * warp + 4 * rolling );
			h = THREE.MathUtils.lerp( h, mapped + relief + grain, smooth( d, 3400, 18000 ) );

		}

		return h * ( 1 - smooth( d, reach * 0.72, reach ) );

	}

	// Keep the hull and its landing gear on one shelf. Leave a metre of
	// level ground beyond the hull so the mesh can interpolate at its edge.
	const halfWidth = 56, halfLength = 70;
	// The outpost sits above the highest point beneath its deck. Sample its
	// uphill edge to leave headroom for a rising path under the access ramp.
	const approach = ! natural && surface === 'earth' ? Math.max( guidedElevation( 70, - 31 ),
		guidedElevation( 85, - 31 ), guidedElevation( 100, - 31 ) ) : Infinity;
	const meadow = ! natural && wet ? THREE.MathUtils.clamp( guidedElevation( 55, - 42 ), 6, 9 ) : 12;
	const shelf = Math.min( meadow, approach - 0.7 );

	function landingMargin( x, z ) {

		return natural ? Infinity : Math.max( Math.abs( x ) - halfWidth, Math.abs( z ) - halfLength );

	}

	function elevation( x, z ) {

		if ( natural ) return mappedElevation( x, z );

		const margin = landingMargin( x, z );
		if ( margin >= 45 ) return guidedElevation( x, z );

		// Blend back to the original beach to the north and the outpost
		// deck at x = 70. Let the higher inland banks roll away gradually.
		const width = x > 0 ? 13 + 30 * smooth( Math.abs( z + 42 ), 11, 42 ) : 43;
		const length = wet && z < 0 ? 21 : 43;
		const dx = Math.max( 0, Math.abs( x ) - halfWidth - 1 ) / width;
		const dz = Math.max( 0, Math.abs( z ) - halfLength - 1 ) / length;
		const d2 = dx * dx + dz * dz;
		if ( d2 >= 1 ) return guidedElevation( x, z );

		const level = shelf + 0.012 * noise( x * 1.7, z * 1.7 ) + 0.009 * noise( x / 3, z / 3 );
		if ( d2 === 0 ) return level;
		const h = THREE.MathUtils.lerp( level, guidedElevation( x, z ), smooth( Math.sqrt( d2 ), 0, 1 ) );
		if ( surface === 'earth' && x > 57 && x < 70 && Math.abs( z + 42 ) < 6 ) {

			const path = THREE.MathUtils.lerp( level, approach, ( x - 57 ) / 13 );
			const edge = Math.max( smooth( x, 69, 70 ), smooth( Math.abs( z + 42 ), 2, 6 ) );
			return THREE.MathUtils.lerp( Math.min( h, path ), h, edge );

		}

		return h;

	}

	function heightAt( x, z ) {

		const r2 = x * x + z * z;
		// Rationalized sagitta avoids cancellation near the landing point.
		return elevation( x, z ) - r2 / ( radius + Math.sqrt( Math.max( 0, radius * radius - r2 ) ) );

	}

	// Shared climate of natural wet worlds for land cover, biomes and flora:
	// annual mean temperature in °C and moisture from 0 to 1. Latitude sets
	// the tropical, subtropical, temperate and polar bands, altitude cools by
	// the lapse rate and the orbital albedo pins deserts, forests and ice.
	// Sun-facing slopes are warmer and drier, hollows damper than crests.
	let heat = 0, damp = 0, ash = 0;
	const orbital = new THREE.Color();
	const north = new THREE.Vector3( axes.elements[ 1 ], axes.elements[ 4 ], axes.elements[ 7 ] );

	function climateAt( x, z, h, nx, nz, crest ) {

		const m = climate( x, z );
		const sine = THREE.MathUtils.clamp( point.y / radius, - 1, 1 );
		const lat = Math.abs( Math.asin( sine ) ) * 2 / Math.PI;
		const sun = - ( nx * north.x + nz * north.z ) * THREE.MathUtils.clamp( sine * 4, - 1, 1 );
		const bands = 0.5 + 0.3 * Math.cos( lat * Math.PI * 3 ) + 0.3 * planetNoise( 1300000 ) + 0.18 * planetNoise( 160000 );
		const { r, g, b } = geography.tint( x, z, orbital.setRGB( 0, 0, 0 ), 1 );
		// Red, bright ground is dry. Dark green ground is wet. White is cold.
		const parched = smooth( ( r - g ) / ( r + g + 1e-4 ), - 0.12, 0.22 ) * smooth( r + g + b, 0.12, 0.6 );
		const lush = 0.9 - 0.8 * parched - 0.22 * smooth( r + g + b, 0.1, 0.45 ) * ( 1 - parched );
		heat = 27 - 52 * lat * lat + 4 * planetNoise( 520000 ) + 1.5 * m - 0.0065 * Math.max( 0, h ) + 8 * sun -
			14 * smooth( Math.min( r, g, b ), 0.42, 0.7 );
		const moisture = 0.3 * bands + 0.7 * lush + 0.1 * planetNoise( 2300 ) + 0.07 * m + 0.12 * ( 0.45 - crest ) - 0.1 * sun;
		// A sheltered dune slope must not turn a dry sand sea into grassland.
		damp = moisture * ( 1 - 0.72 * smooth( r - b, 0.08, 0.31 ) * smooth( r - g, 0.025, 0.12 ) );
		// Ocean worlds raise their islands from volcanic hotspots.
		ash = ocean ? smooth( planetNoise( 47000 ), 0.28, 0.42 ) : 0;
		return m;

	}

	function guidedBiome( x, z ) {

		const h = elevation( x, z );
		if ( icy ) return 'Snow';
		if ( lava ) return 'Volcanic';
		if ( desert ) return 'Desert';
		if ( ! wet ) return 'Rock';
		if ( h < 0 ) return 'Ocean';
		if ( h < 3.6 ) return 'Beach';
		if ( h > 660 ) return 'Snow';
		if ( h > 285 ) return 'Rock';
		return climate( x, z ) > 0.23 ? 'Forest' : 'Grassland';

	}

	// Thresholds sit at the midpoints of the colour blends in paint().
	function naturalBiome( x, z ) {

		if ( ! wet && ! lava && ! icy && ! desert ) return 'Rock';
		const h = elevation( x, z );
		const crest = feature;
		if ( wet && h < 0 ) return 'Ocean';
		if ( lava && crest > 0.5 ) return 'Volcanic';
		const gx = ( elevation( x + 1.5, z ) - h ) / 1.5, gz = ( elevation( x, z + 1.5 ) - h ) / 1.5;
		const inv = 1 / Math.sqrt( 1 + gx * gx + gz * gz );
		const slope = 1 - inv;
		if ( ! wet ) return slope > 0.15 ? 'Rock' : lava ? 'Volcanic' : icy ? 'Snow' : 'Desert';
		const m = climateAt( x, z, h, - gx * inv, - gz * inv, crest );
		if ( heat + m * 2.5 < - 6.75 && slope < 0.2 ) return 'Snow';
		if ( slope + m * 0.043 > 0.15 ) return 'Rock';
		if ( h + m * 3 < 3.9 ) return 'Beach';
		if ( ash > 0.5 ) return 'Volcanic';
		if ( heat < - 0.5 ) return 'Tundra';
		if ( damp < 0.215 ) return 'Desert';
		const wooded = damp > 0.535;
		if ( heat < 4.5 ) return wooded ? 'Taiga' : 'Grassland';
		if ( heat < 19 ) return wooded ? 'Forest' : 'Grassland';
		return wooded ? damp > 0.64 ? 'Rainforest' : 'Forest' : 'Savanna';

	}

	// Flora resamples the same jittered sites each time the ship moves a
	// few metres. Remember recent answers in a small direct-mapped table.
	const biomes = [ 'Ocean', 'Beach', 'Snow', 'Rock', 'Tundra', 'Taiga', 'Grassland', 'Forest', 'Rainforest', 'Savanna', 'Desert', 'Volcanic' ];
	const recentX = new Float64Array( 4096 ).fill( NaN ), recentZ = new Float64Array( 4096 ), recent = new Uint8Array( 4096 );

	function biomeAt( x, z ) {

		if ( ! natural ) return guidedBiome( x, z );
		const slot = ( Math.imul( Math.floor( x * 4 ), 0x9e3779b1 ) ^ Math.imul( Math.floor( z * 4 ), 0x85ebca77 ) ) >>> 20;
		if ( recentX[ slot ] === x && recentZ[ slot ] === z ) return biomes[ recent[ slot ] ];
		const biome = naturalBiome( x, z );
		recentX[ slot ] = x;
		recentZ[ slot ] = z;
		recent[ slot ] = biomes.indexOf( biome );
		return biome;

	}

	// A periodic, mipmapped relief tile. Several rotated scales break up
	// repetition while hardware filtering removes subpixel grit at distance.
	const width = 256, pixels = new Uint8Array( width * width * 4 );
	for ( let j = 0; j < width; j ++ ) {

		for ( let i = 0; i < width; i ++ ) {

			const a = noise( i / 32, j / 32, 7 );
			const b = noise( i / 8, j / 8, 31 );
			const c = noise( i / 2, j / 2, 127 );
			const veins = Math.abs( b + a * 0.6 );
			const index = 4 * ( i + j * width );
			const r = Math.max( 0, Math.min( 255, 112 + 38 * a + 26 * b + 38 * c +
				42 * lattice[ j * 512 + i ] + 35 * smooth( veins, 0.03, 0.13 ) ) );
			pixels[ index ] = r;
			pixels[ index + 1 ] = wet ? 127 + a * 127 : r;
			pixels[ index + 2 ] = wet ? 127 + b * 127 : r;
			pixels[ index + 3 ] = 255;

		}

	}

	// Above the individual tree LOD, resolve distant crowns in the free
	// alpha channel. Wrap each shaded crown and its dark footprint at the
	// tile boundary so linear filtering also works on the last mip.
	if ( wet ) {

		for ( let k = 3; k < pixels.length; k += 4 ) pixels[ k ] = 0;
		for ( let i = 0; i < 880; i ++ ) {

			const x = Math.floor( 128 + lattice[ i * 4 ] * 128 );
			const y = Math.floor( 128 + lattice[ i * 4 + 1 ] * 128 );
			const size = 6 + lattice[ i * 4 + 2 ] * 3;
			const tint = 172 + lattice[ i * 4 + 3 ] * 35;
			for ( let v = - 9; v <= 9; v ++ ) {

				for ( let u = - 9; u <= 9; u ++ ) {

					const k = ( ( x + u & 255 ) + ( y + v & 255 ) * width ) * 4;
					const h = 1 - ( u * u + v * v ) / ( size * size );
					if ( h <= 0 ) continue;
					const light = Math.sqrt( h ) * tint + 0.47 * ( pixels[ k ] - 128 );
					pixels[ k + 3 ] = Math.min( 255, Math.max( pixels[ k + 3 ], light ) );

				}

			}

		}

	}

	const tile = new THREE.DataTexture( pixels, width, width );
	tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
	tile.generateMipmaps = true;
	tile.minFilter = THREE.LinearMipmapLinearFilter;
	tile.magFilter = THREE.LinearFilter;
	tile.anisotropy = 4;
	tile.needsUpdate = true;
	const material = new THREE.MeshStandardNodeMaterial( { roughness: 0.91 } );
	const p = TSL.positionLocal;
	// UVs on geographic terrain are anchored in planet coordinates. The
	// shader samples the same material when approaching from another bearing.
	const coord = natural ? TSL.uv().mul( 4 ) : p.xz.add( p.y.mul( TSL.vec2( 0.27, - 0.63 ) ) );
	const fine = TSL.texture( tile, TSL.uv() ).r;
	const gravel = TSL.texture( tile, coord.mul( 0.071 ) ).r;
	const weathering = TSL.texture( tile, coord.yx.mul( 0.0185 ) ).r;
	// Side projections keep strata legible on vertical faces. Their offset
	// follows the weathering field instead of repeating a horizontal stripe.
	const cliff = TSL.smoothstep( 0.18, 0.58, TSL.normalLocal.y.abs().oneMinus() );
	const altitude = natural ? TSL.attribute( 'elevation', 'float' ) : p.y;
	const seam = altitude.mul( 0.13 ).add( weathering.mul( 0.42 ) );
	const cutX = TSL.texture( tile, TSL.vec2( ( natural ? coord.y : p.z ).mul( 0.023 ), seam ) ).r;
	const cutZ = TSL.texture( tile, TSL.vec2( ( natural ? coord.x : p.x ).mul( 0.023 ), seam ) ).r;
	const axis = axes.elements;
	const facing = natural ? TSL.normalLocal.dot( TSL.vec3( axis[ 0 ], axis[ 3 ], axis[ 6 ] ) ) : TSL.normalLocal.x;
	const rock = TSL.mix( cutZ, cutX, facing.abs() );
	const grain = fine.mul( 0.77 ).add( gravel.mul( 0.82 ) ).add( weathering.mul( 0.44 ) ).add( 0.035 );
	const sediment = rock.mul( 1.36 ).add( gravel.mul( 0.64 ) ).add( 0.05 );
	const mineral = TSL.texture( tile, coord.mul( 1 / 512 ) ).r;
	const veins = TSL.texture( tile, coord.yx.mul( 1 / 128 ).add( mineral.mul( 0.23 ) ) ).r;
	const contrast = mineral.sub( 0.5 ).mul( 0.9 ).add( veins.sub( 0.5 ).mul( 1.17 ) );
	const fractures = TSL.smoothstep( 0.01, 0.09, veins.sub( mineral ).abs() );
	const strata = contrast.add( fractures.mul( 0.32 ) ).add( 0.77 ).max( 0.29 );
	const texturing = TSL.mix( grain, sediment, cliff ).mul( TSL.mix( 1, strata, cliff.mul( 0.34 ).add( 0.66 ) ) );
	// Per-vertex land cover. Plants cannot cling to steep faces, so wet
	// worlds expose warm mineral greys there at pixel resolution.
	const ground = TSL.attribute( 'color', 'vec3' );
	const exposed = wet ? TSL.mix( ground, TSL.vec3( TSL.luminance( ground ) ).mul( TSL.vec3( 1.1, 1.02, 0.93 ) ), cliff.mul( 0.5 ) ) : ground;
	// Broad warm and cool drifts with kilometre patches break up the
	// orbital colour in low flight. Both periods divide the UV origin step.
	const tone = TSL.texture( tile, coord.mul( 1 / 6400 ) ).r;
	const patches = TSL.texture( tile, coord.yx.mul( 1 / 1600 ) ).r;
	const variation = TSL.mix( TSL.vec3( 1.08, 1, 0.9 ), TSL.vec3( 0.92, 1, 1.1 ), tone ).mul( patches.mul( 0.32 ).add( 0.84 ) );
	let surfaceColour = exposed.mul( texturing ).mul( variation );
	if ( wet ) {

		// Wet sand darkens and glistens in a narrow band above the waterline.
		const shoreline = TSL.attribute( 'elevation', 'float' );
		const soaked = TSL.smoothstep( 0.2, 1.6, shoreline ).oneMinus().mul( TSL.smoothstep( - 0.8, 0, shoreline ) );
		surfaceColour = surfaceColour.mul( soaked.mul( - 0.32 ).add( 1 ) );
		material.roughnessNode = TSL.mix( 0.91, 0.5, soaked );

		// Blend forest texture through the last ring of instanced trees.
		// Only green, low-slope land receives it. Two scales and a warped
		// domain break up repetition on long approaches.
		const cover = TSL.smoothstep( 0.07, 0.29, ground.g.sub( ground.r ).div( ground.g.add( 0.012 ) ) );
		const range = TSL.positionWorld.sub( TSL.cameraPosition ).length();
		const forest = cover.mul( TSL.smoothstep( 2, 12, shoreline ) ).mul( TSL.smoothstep( 180, 540, range ) ).mul( cliff.oneMinus() );
		const grove = TSL.texture( tile, coord.mul( 1 / 432 ).add( mineral.mul( 0.105 ) ) ).a;
		const crown = TSL.texture( tile, coord.yx.mul( 1 / 212 ).add( patches.mul( 0.36 ) ) ).a;
		const canopy = grove.mul( 0.95 ).add( crown.mul( 1.14 ) ).add( 0.19 );
		surfaceColour = surfaceColour.mul( TSL.mix( 1, canopy, forest ) );

	}

	material.colorNode = surfaceColour;
	material.bumpMap = tile;
	material.bumpScale = 0.22;
	if ( lava ) {

		// Vents and channels are painted molten orange on the vertices.
		// Break cooling crust along the mineral cracks, including where
		// a channel is too narrow to resolve with the current vertex grid.
		const crust = fractures.mul( 0.42 ).add( mineral.mul( 0.24 ) );
		const incandescent = TSL.smoothstep( 0.05, 0.38, ground.r.sub( ground.g.mul( 2.2 ) ).sub( crust.mul( 0.53 ) ) );
		const spots = TSL.smoothstep( 0.68, 0.82, weathering ).mul( natural ? 0.35 : 1 );
		material.emissiveNode = TSL.vec3( 3.1, 0.33, 0.028 ).mul( spots.add( incandescent ) );

	}

	const clock = TSL.uniform( 0 );
	if ( wet ) {

		// Project two moving wave fields onto the seabed. Their narrow
		// crests overlap and separate as sunlight refracts through the swells.
		const depth = TSL.attribute( 'elevation', 'float' ).negate();
		const transmission = TSL.smoothstep( 0, 1.3, depth ).mul( TSL.smoothstep( 0, 155, depth ).oneMinus() );
		const drift = clock.mul( TSL.vec2( 0.017, - 0.012 ) );
		const light = p.xz.add( depth.mul( TSL.vec2( 0.32, 0.47 ) ) );
		const waves = TSL.texture( tile, light.mul( 0.026 ).add( drift ) ).gb;
		const refraction = TSL.texture( tile, light.yx.mul( 0.021 ).sub( drift ).add( waves.mul( 0.036 ) ) ).gb;
		const focus = waves.add( refraction ).sub( 1 ).abs();
		const lines = TSL.smoothstep( TSL.vec2( 0.006 ), TSL.vec2( 0.061 ), focus ).oneMinus();
		// Fade before the distant mip levels collapse to a uniform midtone.
		const visible = TSL.smoothstep( 75, 265, TSL.positionView.length() ).oneMinus();
		const caustics = lines.x.add( lines.y.mul( 0.68 ) ).mul( transmission ).mul( visible );
		material.emissiveNode = TSL.vec3( 0.21, 0.59, 0.56 ).mul( caustics );

	}

	const water = wet ? applyDistantWater( material, radius, seed, clock ) : null;
	// Dissolve the tangent patch into the parent globe well before even
	// the nearest snapped grid edge. Keep the footprint circular and smooth
	// when a power-of-two level is added or retired during ascent.
	const footprint = TSL.uniform( 0 );
	const rim = TSL.uniform( 0 );
	const range = TSL.positionWorld.xz.sub( TSL.cameraPosition.xz ).length();
	const edge = TSL.smoothstep( footprint.mul( 0.58 ), footprint, range );
	material.opacityNode = TSL.materialOpacity.mul( edge.mul( rim ).oneMinus() );
	material.alphaTest = 0.0001;

	const base = new THREE.Color( wet ? 0x879346 : icy ? 0xc6e5f3 : lava ? 0x403532 : planet.color || 0xa28470 );
	const moss = new THREE.Color( wet ? 0x374e24 : icy ? 0x6ea6c6 : lava ? 0x251c24 : desert ? 0x964629 : 0x5f595a );
	const stone = new THREE.Color( wet ? 0x776d62 : icy ? 0x607c96 : lava ? 0x221b20 : desert ? 0x844529 : 0x655a51 );
	const beach = new THREE.Color( 0xd6b984 ), ice = new THREE.Color( 0xf4f6fa );
	const silt = new THREE.Color( 0x73918b ), basalt = new THREE.Color( 0x33464c );
	const shade = new THREE.Color(), cover = new THREE.Color(), outcrop = new THREE.Color();
	const powder = new THREE.Color( 0xe1edfb );
	const grassland = new THREE.Color( 0x7f8f3f ), savanna = new THREE.Color( 0xa89a58 );
	const woodland = new THREE.Color( 0x3e5c27 ), jungle = new THREE.Color( 0x2a4a1d ), boreal = new THREE.Color( 0x34503a );
	const dunes = new THREE.Color( 0xcfa66e ), tundra = new THREE.Color( 0x7f7a5e ), cinder = new THREE.Color( 0x2e2b2c );
	const crevasse = new THREE.Color( 0x2f6f9a ), molten = new THREE.Color( 0xff5a10 );

	// Natural vertex colour. Planet-fixed, so stable across levels and frames.
	function paint( x, z, h, slope, nx, nz, crest ) {

		if ( ! wet || h < 0 ) {

			// Climate also locates the planet-fixed point for the finer flecks.
			const m = climate( x, z );
			const flecks = planetNoise( 6 );
			const crags = smooth( slope + m * 0.043, 0.051, 0.25 );
			shade.copy( base ).lerp( moss, smooth( m, - 0.72, 0.58 ) );
			if ( wet ) {

				// Silt and basalt shelves below the waterline.
				shade.lerp( beach, 1 - smooth( h + m, 2.2, 5.6 ) );
				shade.lerp( silt, smooth( - h, 2, 88 ) * ( 0.74 + m * 0.15 ) );
				shade.lerp( basalt, smooth( - h, 8, 135 ) * smooth( m + slope * 2, - 0.26, 0.76 ) );
				shade.lerp( h < - 5 ? basalt : stone, crags * 0.78 ).multiplyScalar( 0.94 + 0.24 * flecks + 0.11 * m );
				geography.tint( x, z, shade, 0.14 );
				return;

			}

			geography.tint( x, z, shade, 0.72 );
			// Blue crevasses, bright crater rims over dark floors, pale dune
			// crests over darker interdune pavement.
			if ( icy ) shade.lerp( crevasse, crest * 0.8 );
			else if ( ! lava ) shade.multiplyScalar( 1 + 0.28 * THREE.MathUtils.clamp( desert ? crest * 1.4 - 0.4 : crest, - 1, 1 ) );
			// Banded strata in mesa, crater and trough walls.
			outcrop.copy( stone ).lerp( shade, 0.35 ).multiplyScalar( 0.8 + 0.34 * Math.sin( h * 0.23 + m * 2.2 ) );
			shade.lerp( outcrop, crags * 0.8 ).multiplyScalar( 0.94 + 0.24 * flecks + 0.11 * m );
			// The shader makes this colour incandescent.
			if ( lava ) shade.lerp( molten, smooth( crest, 0.25, 0.8 ) );
			return;

		}

		const m = climateAt( x, z, h, nx, nz, crest );
		const flecks = planetNoise( 6 );
		const crags = smooth( slope + m * 0.043, 0.051, 0.25 );
		// Open country warms from meadow to savanna. Woodland follows the
		// moisture, turning boreal in the cold and tropical in the heat.
		const warm = smooth( heat, 14, 24 );
		cover.copy( woodland ).lerp( jungle, warm ).lerp( boreal, 1 - smooth( heat, 1, 8 ) );
		shade.copy( grassland ).lerp( savanna, warm ).lerp( cover, smooth( damp, 0.45, 0.62 ) )
			.lerp( dunes, 1 - smooth( damp, 0.13, 0.3 ) ).lerp( tundra, 1 - smooth( heat, - 3, 2 ) )
			.lerp( cinder, ash ).lerp( beach, 1 - smooth( h + m * 3, 2.2, 5.6 ) );
		// The orbital map keeps its colour from altitude. Local cover adds
		// canopy clumps, clearings and damp hollows from metres to kilometres.
		geography.tint( x, z, shade, 0.12 + 0.6 * smooth( h, 0, 12 ) );
		shade.multiplyScalar( ( 1 + 0.24 * flecks + 0.12 * m ) * ( 0.9 + 0.2 * crest ) * ( 1 + 0.15 * planetNoise( 1840 ) ) );
		// Bare rock on steep faces, then snow wherever it can settle.
		outcrop.copy( stone ).lerp( shade, 0.25 ).multiplyScalar( 0.86 + 0.3 * flecks );
		shade.lerp( outcrop, crags * 0.8 );
		shade.lerp( powder, ( 1 - smooth( heat + m * 2.5, - 9, - 4.5 ) ) * ( 1 - smooth( slope, 0.1, 0.3 ) ) );

	}

	const cells = 80, row = cells + 1, count = row * row;
	// Subtract whole tile cycles before conversion to float32 to keep
	// centimetre-scale texels steady at planet-sized coordinate magnitudes.
	const origin = new THREE.Vector2();
	let uAxis = 'x', vAxis = 'z';
	if ( natural ) {

		locate( 0, 0 );
		// Choose the least distorted pair once for the whole landing, across
		// every grid. A fixed oblique projection smeared rock into long
		// streaks wherever the tangent plane faced away from its axis.
		const dx = Math.abs( point.x ), dy = Math.abs( point.y ), dz = Math.abs( point.z );
		if ( dx > dy && dx >= dz ) uAxis = 'y';
		else if ( dz > dy ) vAxis = 'y';
		origin.set( point[ uAxis ], point[ vAxis ] ).divideScalar( 128000 ).round().multiplyScalar( 128000 );

	}

	const levels = [];
	const group = new THREE.Group();
	group.name = 'Planet terrain';
	scene.add( group );

	function createLevel() {

		const geometry = new THREE.BufferGeometry();
		const attribute = ( name, size ) => geometry.setAttribute( name, new THREE.BufferAttribute( new Float32Array( count * size ), size ) );
		attribute( 'position', 3 );
		attribute( 'color', 3 );
		attribute( 'uv', 2 );
		attribute( 'normal', 3 );
		if ( wet || natural ) attribute( 'elevation', 1 );
		// Unmorphed samples: world Y, sea-relative height, normal and colour.
		const samples = new Float32Array( count * 8 );
		const projected = natural ? new Float32Array( count * 2 ) : null;
		const features = natural ? new Float32Array( count ) : null;
		const weights = new Float32Array( count );
		geometry.setIndex( new THREE.BufferAttribute( new Uint16Array( cells * cells * 6 ), 1 ) );
		const mesh = new THREE.Mesh( geometry, material );
		mesh.receiveShadow = true;
		group.add( mesh );
		return { mesh, samples, projected, features, weights, x: NaN, z: NaN, step: 0, holeX: NaN, holeZ: NaN };

	}

	// Collapse odd boundary vertices to the even vertices shared with the
	// coarser grid. Both grids then draw the exact same edge, even on cliffs.
	function vertex( i, j ) {

		if ( i === 0 || i === cells ) j &= ~ 1;
		if ( j === 0 || j === cells ) i &= ~ 1;
		return j * row + i;

	}

	function updateLevel( level, x, z, step, inner ) {

		const geometry = level.mesh.geometry;
		const { position } = geometry.attributes;
		const holeX = inner ? ( inner.x - x ) / step + cells / 4 : - cells;
		const holeZ = inner ? ( inner.z - z ) / step + cells / 4 : - cells;
		const moved = level.x !== x || level.z !== z || step !== level.step;
		if ( ! moved && holeX === level.holeX && holeZ === level.holeZ ) return;
		// Reuse the overlapping samples as the clipmap follows the ship.
		// A linear shift moves whole rows and columns in one copy. The
		// wrapped ends of rows lie outside the overlap and are repainted.
		const di = ( x - level.x ) / step, dj = ( z - level.z ) / step;
		const left = Math.max( 0, - di ), right = Math.min( cells, cells - di );
		const top = Math.max( 0, - dj ), bottom = Math.min( cells, cells - dj );
		const reuse = natural && step === level.step && left < right && top < bottom;
		if ( moved ) {

			const raw = level.samples;
			if ( reuse ) {

				const shift = dj * row + di;
				const to = Math.max( 0, - shift ), from = Math.max( 0, shift );
				raw.copyWithin( to * 8, from * 8 );
				level.projected.copyWithin( to * 2, from * 2 );
				level.features.copyWithin( to, from );

			}

			let lift = 0;
			level.weights.fill( - 1 );
			for ( let j = 0, k = 0; j <= cells; j ++ ) {

				const wz = z + ( j - cells / 2 ) * step;
				for ( let i = 0; i <= cells; i ++, k ++ ) {

					const wx = x + ( i - cells / 2 ) * step;
					if ( reuse && i >= left && i <= right && j >= top && j <= bottom ) {

						lift = Math.max( lift, - raw[ k * 8 + 1 ] );
						position.setXYZ( k, wx, raw[ k * 8 ], wz );
						continue;

					}

					const r2 = wx * wx + wz * wz;
					const h = elevation( wx, wz );
					if ( wet && - h > lift ) lift = - h;
					const y = h - r2 / ( radius + Math.sqrt( Math.max( 0, radius * radius - r2 ) ) );
					raw[ k * 8 ] = y;
					raw[ k * 8 + 1 ] = h;
					position.setXYZ( k, wx, y, wz );
					if ( natural ) {

						// mappedElevation has already located this point on the globe.
						level.projected[ k * 2 ] = ( point[ uAxis ] + h * 0.27 - origin.x ) / 4;
						level.projected[ k * 2 + 1 ] = ( point[ vAxis ] - h * 0.63 - origin.y ) / 4;
						level.features[ k ] = feature;

					}

				}

			}

			geometry.computeBoundingSphere();
			// The vertex shader can lift a deep seabed to sea level.
			// Keep the water in view even if the bed is below the frustum.
			geometry.boundingSphere.radius += lift;
			level.x = x;
			level.z = z;
			level.step = step;

		}

		if ( holeX !== level.holeX || holeZ !== level.holeZ ) {

			let n = 0;
			const ids = geometry.index.array;
			for ( let j = 0; j < cells; j ++ ) {

				for ( let i = 0; i < cells; i ++ ) {

					if ( i >= holeX && i < holeX + cells / 2 && j >= holeZ && j < holeZ + cells / 2 ) continue;
					const a = vertex( i, j ), b = vertex( i, j + 1 );
					const c = vertex( i + 1, j + 1 ), d = vertex( i + 1, j );
					// At the far corner both collapsed edges meet. Connect the
					// last interior sample to the corner instead of folding a face.
					const corner = i === cells - 1 && j === cells - 1;
					ids[ n ++ ] = a; ids[ n ++ ] = b; ids[ n ++ ] = corner ? c : d;
					ids[ n ++ ] = d; ids[ n ++ ] = corner ? a : b; ids[ n ++ ] = c;

				}

			}

			ids.fill( 0, n );
			geometry.index.needsUpdate = true;
			geometry.setDrawRange( 0, n );
			level.holeX = holeX;
			level.holeZ = holeZ;

		}

		if ( ! moved ) return;

		// A centred derivative belongs to the world lattice. Index-buffer
		// normals would change each time the finer level moves its hole.
		const raw = level.samples;
		for ( let k = 0; k < count; k ++ ) {

			// Centred gradients on the overlap perimeter have new neighbours.
			if ( reuse && k % row > left && k % row < right && k >= ( top + 1 ) * row && k < bottom * row ) continue;
			const n = k * 8;
			const h = raw[ n + 1 ], x = position.getX( k ), z = position.getZ( k );
			const dx = raw[ k % row ? n - 8 : n ] - raw[ k % row < cells ? n + 8 : n ];
			const dz = raw[ k >= row ? n - row * 8 : n ] - raw[ k < count - row ? n + row * 8 : n ];
			const inv = 1 / Math.sqrt( dx * dx + dz * dz + 4 * step * step );
			raw[ n + 2 ] = dx * inv;
			raw[ n + 3 ] = 2 * step * inv;
			raw[ n + 4 ] = dz * inv;
			if ( natural ) {

				paint( x, z, h, 1 - raw[ n + 3 ], raw[ n + 2 ], raw[ n + 4 ], level.features[ k ] );

			} else {

				const m = climate( x, z );
				const flecks = noise( x / 6, z / 6 );
				const slope = 1 - raw[ n + 3 ];
				const crags = smooth( slope + m * 0.043, 0.051, 0.25 );
				shade.copy( base ).lerp( moss, smooth( m, - 0.72, 0.58 ) );
				if ( wet ) {

					shade.lerp( beach, 1 - smooth( h + m, 2.2, 5.6 ) );
					if ( h < 0 ) {

						shade.lerp( silt, smooth( - h, 2, 88 ) * ( 0.74 + m * 0.15 ) );
						shade.lerp( basalt, smooth( - h, 8, 135 ) * smooth( m + slope * 2, - 0.26, 0.76 ) );

					}

					shade.lerp( stone, smooth( h, 160, 490 ) );
					shade.lerp( ice, smooth( h + m * 58, 392, 662 ) );

				}

				shade.lerp( wet && h < - 5 ? basalt : stone, crags * 0.78 ).multiplyScalar( 0.94 + 0.24 * flecks + 0.11 * m );
				if ( geography && ( ! wet || h > 0 ) ) {

					const amount = smooth( Math.sqrt( x * x + z * z ), 3400, 20000 );
					if ( amount > 0 ) geography.tint( x, z, shade, 0.82 * amount * ( wet ? smooth( h, 0, 9 ) : 1 ) );

				}

			}

			raw[ n + 5 ] = shade.r;
			raw[ n + 6 ] = shade.g;
			raw[ n + 7 ] = shade.b;

		}

	}

	// Snap centres in eight-cell increments, but transition using the eye's
	// continuous world coordinates. Every possible edge lies 36–44 cells
	// out, inside the parent's unmodified 23-cell core. Odd vertices sample
	// the actual parent triangle (including its diagonal), not a bilinear quad.
	function morph( level, parent, x, z, clearance ) {

		const { position, color, normal, uv, elevation } = level.mesh.geometry.attributes;
		const { step, samples, weights } = level;
		const coarse = parent ? parent.samples : samples;
		const projected = level.projected;
		const coarseUV = parent ? parent.projected : projected;
		const start = parent ? parent.holeZ * row + parent.holeX : 0;
		const vertical = clearance * ( 34 / 128 );
		let dirty = false;
		for ( let k = 0; k < count; k ++ ) {

			const wx = position.getX( k ), wz = position.getZ( k );
			const distance = Math.max( Math.abs( wx - x ), Math.abs( wz - z ), vertical );
			const f = parent ? Math.fround( smooth( distance, 23 * step, 34 * step ) ) : 0;
			if ( weights[ k ] === f ) continue;
			weights[ k ] = f;
			dirty = true;

			const i = k % row, j = Math.floor( k / row );
			const corner = start + ( j >> 1 ) * row + ( i >> 1 );
			let a = k * 8;
			let b = ( corner + ( i & 1 ) ) * 8, c = ( corner + ( j & 1 ) * row ) * 8;
			const t = 1 - f, w = f * 0.5;
			const y = samples[ a ] * t + ( coarse[ b ] + coarse[ c ] ) * w;
			position.setY( k, y );
			if ( natural ) {

				// Blend the actual parent triangle's UVs. Projecting the
				// midpoint of a spherical arc is not a linear interpolation.
				const l = b / 4, r = c / 4;
				uv.setXY( k, projected[ k * 2 ] * t + ( coarseUV[ l ] + coarseUV[ r ] ) * w,
					projected[ k * 2 + 1 ] * t + ( coarseUV[ l + 1 ] + coarseUV[ r + 1 ] ) * w );

			} else {

				uv.setXY( k, ( wx + y * 0.27 ) * 0.33, ( wz - y * 0.63 ) * 0.33 );

			}

			if ( elevation ) elevation.setX( k, samples[ a + 1 ] * t + ( coarse[ b + 1 ] + coarse[ c + 1 ] ) * w );
			a += 2; b += 2; c += 2;
			normal.setXYZ( k,
				samples[ a ] * t + ( coarse[ b ] + coarse[ c ] ) * w,
				samples[ a + 1 ] * t + ( coarse[ b + 1 ] + coarse[ c + 1 ] ) * w,
				samples[ a + 2 ] * t + ( coarse[ b + 2 ] + coarse[ c + 2 ] ) * w );
			color.setXYZ( k,
				samples[ a + 3 ] * t + ( coarse[ b + 3 ] + coarse[ c + 3 ] ) * w,
				samples[ a + 4 ] * t + ( coarse[ b + 4 ] + coarse[ c + 4 ] ) * w,
				samples[ a + 5 ] * t + ( coarse[ b + 5 ] + coarse[ c + 5 ] ) * w );

		}

		if ( ! dirty ) return;
		position.needsUpdate = uv.needsUpdate = normal.needsUpdate = color.needsUpdate = true;
		if ( elevation ) elevation.needsUpdate = true;

	}

	function setFade( amount ) {

		group.visible = amount > 0;
		material.opacity = amount;

	}

	material.transparent = true;

	function update( x, z, altitude, time = 0 ) {

		clock.value = time;
		// Use ground clearance, not sea altitude, when skimming a mountain.
		// Keep grids keyed by spacing so one altitude change never rebuilds
		// the entire pyramid.
		// Flight reports zero altitude below water. Count from the surface
		// above a trench to avoid a second LOD transition on submersion.
		const clearance = Math.max( 0, altitude - Math.max( 0, elevation( x, z ) ) );
		const first = Math.floor( Math.log2( Math.max( 1, clearance / 32 ) ) );
		let step = 0.5 * 2 ** first;
		let index = first, inner = null;
		for ( let i = 0; i < first; i ++ ) if ( levels[ i ] ) levels[ i ].mesh.visible = false;
		const far = Math.min( reach, Math.max( 110000, 6 * altitude ) );
		footprint.value = far * 0.94;
		rim.value = smooth( altitude, 2500, 5500 );
		if ( water ) water.above.value = smooth( altitude, 0, 0.25 );

		do {

			const snap = step * 8;
			const level = levels[ index ] ??= createLevel();
			updateLevel( level, Math.round( x / snap ) * snap, Math.round( z / snap ) * snap, step, inner );
			level.mesh.visible = true;
			inner = level;
			index ++;
			step *= 2;

		} while ( step * 18 < far );

		for ( let i = first; i < index; i ++ ) {

			morph( levels[ i ], i + 1 < index ? levels[ i + 1 ] : null, x, z, clearance );

		}

		for ( ; index < levels.length; index ++ ) if ( levels[ index ] ) levels[ index ].mesh.visible = false;

	}

	function dispose() {

		group.removeFromParent();
		for ( const level of levels ) level?.mesh.geometry.dispose();
		material.dispose();
		tile.dispose();
		water?.ripples.dispose();

	}

	return { setFade, update, heightAt, biomeAt, landingMargin, water, dispose };

}
