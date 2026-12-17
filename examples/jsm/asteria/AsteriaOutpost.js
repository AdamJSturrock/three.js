import * as THREE from 'three/webgpu';

export const OUTPOST = Object.freeze( { x: 85, z: - 42 } );

const _matrix = new THREE.Matrix4();
const _scale = new THREE.Vector3();

export function createOutpost( { scene, planet, seed, sun, terrain, natural } ) {

	if ( natural || planet.name !== 'Earth' && planet.surface !== 'earth' ) {

		return { position: null, heightAt: () => - Infinity, resolve: p => p, update() {}, dispose() {} };

	}

	const { x: east, z: north } = OUTPOST;
	const base = ( x, z ) => terrain.heightAt( east + x, north + z );
	let deck = 1.5;

	for ( let x = - 15; x <= 15; x ++ ) {

		for ( let z = - 11; z <= 11; z ++ ) deck = Math.max( deck, base( x, z ) + 0.5 );

	}

	const group = new THREE.Group();
	group.position.set( east, deck, north );
	const solids = [];
	let state = seed >>> 0;
	// Finishes draw from a separate stream, so the surveyed layout of
	// quarters, towers and doors stays exactly where it was.
	let grain = ( seed ^ 0x2c1b3c6d ) >>> 0;

	function random() {

		state = ( Math.imul( state, 1664525 ) + 1013904223 ) >>> 0;
		return state / 4294967296;

	}

	function detail() {

		grain = ( Math.imul( grain, 1664525 ) + 1013904223 ) >>> 0;
		return grain / 4294967296;

	}

	// Cool steel structure and lights, warm brushed bands and lamps, pale
	// paving and panels, dark joints, drains and glass.
	const steel = 0x314252, trim = 0x182738, shell = 0xe0dfd3;
	const accent = random() > 0.5 ? 0xe07835 : 0x258998;
	const ice = 0x80fff7, amber = 0xffba65;
	const bronze = 0xc9a070, reveal = 0x14191e, paving = 0xc9c4b7, panel = 0xd6d4c7, drain = 0x1b2127, smoked = 0x172630;
	const greens = [ 0x2b6033, 0x3b7739, 0x548d41, 0x6b9f4b, 0x24502b ];
	const blooms = [ 0xf09ab8, 0xf7c8d6, 0xfbf7ef ];
	// Restrained weathering: a few percent of tone drift between parts.
	const tone = ( color, amount = 0.07 ) => new THREE.Color( color ).multiplyScalar( 1 + ( detail() - 0.5 ) * amount );
	const box = new THREE.BoxGeometry();
	const drum = new THREE.CylinderGeometry( 1, 1, 1, 32 );
	const ball = new THREE.SphereGeometry( 1, 14, 10 );
	const petal = new THREE.OctahedronGeometry( 1 );
	// Give the existing batches a fine aggregate, rubbed bevels and
	// anisotropic-looking brush marks. Use a separate stream so changing
	// texture quality never moves an entrance or a planter.
	function finish( brushed ) {

		let state = ( seed ^ 0x3a2cf407 ) >>> 0;
		const noise = () => ( state = ( Math.imul( state, 1664525 ) + 1013904223 ) >>> 0 ) / 4294967296;
		const size = 256, data = new Uint8Array( size * size );
		for ( let y = 0; y < size; y ++ ) {

			const stroke = noise() - 0.5;
			for ( let x = 0; x < size; x ++ ) {

				const edge = Math.min( x, y, size - 1 - x, size - 1 - y );
				const speck = noise();
				const bevel = 0.59 + 0.41 * THREE.MathUtils.smoothstep( edge, 0, 4 );
				const grain = brushed ? 202 + 58 * stroke + 33 * speck : 215 + 36 * speck - 99 * speck ** 12;
				data[ y * size + x ] = Math.min( 255, bevel * grain );

			}

		}

		const map = new THREE.DataTexture( data, size, size, THREE.RedFormat );
		map.generateMipmaps = true;
		map.minFilter = THREE.LinearMipmapLinearFilter;
		map.magFilter = THREE.LinearFilter;
		map.anisotropy = 4;
		map.needsUpdate = true;
		return map;

	}

	const stoneMap = finish( false ), alloyMap = finish( true );
	const metal = new THREE.MeshStandardMaterial( { roughness: 0.68, metalness: 0.13, bumpMap: stoneMap, bumpScale: 0.012 } );
	const brushed = new THREE.MeshStandardMaterial( { roughness: 0.31, metalness: 0.36, bumpMap: alloyMap, bumpScale: 0.0018 } );
	const glass = new THREE.MeshStandardMaterial( { roughness: 0.11, metalness: 0.38, emissive: 0x10232b } );
	const flora = new THREE.MeshStandardMaterial( { roughness: 0.74 } );
	const lamp = new THREE.MeshBasicMaterial();
	const signal = new THREE.MeshBasicMaterial();
	const blink = new THREE.MeshBasicMaterial();
	const batches = [];
	const part = new THREE.Object3D();

	function batch( geometry, material, lod = 'main' ) {

		const items = [];
		batches.push( { geometry, material, items, lod } );
		return ( color, x, y, z, w, h, d, yaw = 0, slope = 0 ) => {

			part.position.set( x, y, z );
			part.rotation.set( 0, yaw, slope );
			part.scale.set( w, h, d );
			part.updateMatrix();
			items.push( [ part.matrix.clone(), new THREE.Color( color ) ] );

		};

	}

	// Each batch is one instanced draw. Fine parts drop out beyond walking
	// range and navigation lights grow to stay legible from the air.
	const slab = batch( box, metal ), band = batch( box, brushed ), pane = batch( box, glass ), glow = batch( box, lamp );
	const cylinder = batch( drum, metal ), core = batch( drum, glass ), ring = batch( drum, lamp );
	const dome = batch( ball, metal ), beacon = batch( ball, signal, 'flare' ), nav = batch( ball, blink, 'flare' );
	const bit = batch( box, metal, 'fine' ), leaf = batch( petal, flora, 'fine' );
	const light = ( color, x, y, z, r ) => nav( color, x, y, z, r, r, r );

	// Level pier: a pale paved field with dark recessed drains, inlaid
	// runway lights and a layered warm fascia, open where the ramp lands.
	slab( steel, 0, - 0.31, 0, 30, 0.54, 22 );
	for ( let x = - 14; x <= 14; x += 2 ) {

		for ( const side of [ - 1, 1 ] ) {

			slab( tone( paving ), x, - 0.04, side * 6.84, 1.97, 0.08, 7.52 );
			glow( ice, x, 0.007, side * 1.84, 1.5, 0.02, 0.075 );

		}

	}

	for ( let x = - 14.5; x <= 14.5; x ++ ) {

		for ( let k = 0; k < 6; k ++ ) {

			const wear = k === 0 || k === 5 ? 0.68 : k === 1 || k === 4 ? 0.86 : 1.04;
			slab( tone( paving, 0.05 ).multiplyScalar( wear ), x, - 0.04, ( k - 2.5 ) * 0.96, 0.96, 0.08, 0.92 );

		}

	}

	for ( const side of [ - 1, 1 ] ) {

		slab( drain, 0, - 0.052, side * 2.98, 30, 0.08, 0.18 );
		slab( drain, 0, - 0.052, side * 10.7, 30, 0.08, 0.2 );
		slab( tone( paving ), 0, - 0.04, side * 10.9, 30, 0.08, 0.2 );
		for ( let x = - 14.875; x < 15; x += 0.25 ) bit( 0x5b666e, x, - 0.008, side * 2.98, 0.03, 0.012, 0.16 );

	}

	for ( const [ y, h, o, color, draw ] of [[ - 0.08, 0.12, 0.03, bronze, band ], [ - 0.175, 0.07, 0.01, reveal, slab ], [ - 0.24, 0.05, 0.022, bronze, band ]] ) {

		for ( const side of [ - 1, 1 ] ) {

			draw( color, 0, y, side * 11, 30 + 2 * o, h, 2 * o );
			draw( color, - 15, y, side * ( 6.5 + o / 2 ), 2 * o, h, 9 + o );

		}

		draw( color, 15, y, 0, 2 * o, h, 22 + 2 * o );

	}

	for ( let x = - 14; x <= 14; x += 7 ) {

		for ( const z of [ - 10, 0, 10 ] ) {

			const h = deck - base( x, z ) + 1;
			cylinder( steel, x, - h / 2, z, 0.52, h, 0.52 );

		}

	}

	const foot = base( - 30, 0 ) - 0.08;
	const rise = deck - foot, angle = Math.atan2( rise, 15 ), length = Math.hypot( rise, 15 );
	slab( steel, - 22.5, - rise / 2 - 0.1 / Math.cos( angle ), 0, length, 0.2, 4, 0, angle );
	// Flush grip strips leave the walking and collision surface continuous.
	for ( let i = 1; i < 30; i ++ ) {

		const t = i / 30;
		bit( trim, - 30 + t * 15, rise * ( t - 1 ) + 0.002, 0, 0.044, 0.008, 3.52, 0, angle );

	}

	for ( const side of [ - 1, 1 ] ) {

		for ( let i = 0; i <= 5; i ++ ) {

			const y = rise * ( i / 5 - 1 );
			slab( steel, - 30 + i * 3, y + 0.5, 1.94 * side, 0.1, 1, 0.1 );
			band( bronze, - 30 + i * 3, y + 0.04, 1.94 * side, 0.16, 0.08, 0.16 );

		}

		slab( accent, - 22.5, 1 - rise / 2, 1.94 * side, length, 0.12, 0.12, 0, angle );
		glow( amber, - 22.5, 1.07 - rise / 2, 1.94 * side, length, 0.03, 0.07, 0, angle );
		light( 0xffa640, - 30, 1.1 - rise, 1.94 * side, 0.07 );

	}

	// Prefabricated quarters face the central promenade: dark glazing
	// between warm sill and head bands, structural mullions, an inset
	// panel field below and a layered cornice above each floor.
	const homes = [];
	function habitat( x, side ) {

		const z = side * ( 6 + random() );
		const floors = random() < 0.4 ? 2 : 1;
		const h = floors * 3.35;
		const out = - side, face = z + out * 2.5;
		homes.push( { x, side } );
		solids.push( { x, z, w: 3.14, d: 2.65, h: h + 1 } );
		slab( shell, x, h / 2, z, 6, h, 5 );
		slab( reveal, x, 0.08, z, 6.04, 0.16, 5.04 );
		band( bronze, x, 0.185, z, 6.07, 0.05, 5.07 );
		for ( let i = 0; i < floors; i ++ ) {

			const y = i * 3.35;
			pane( smoked, x, y + 1.84, z, 6.06, 1.3, 5.06 );
			for ( const v of [ 1.15, 2.53 ] ) band( bronze, x, y + v, z, 6.1, 0.07, 5.1 );
			band( bronze, x, y + 3.27, z, 6.24, 0.18, 5.24 );
			slab( reveal, x, y + 3.14, z, 6.12, 0.08, 5.12 );
			band( bronze, x, y + 3.07, z, 6.18, 0.06, 5.18 );
			for ( const s of [ - 1, 1 ] ) {

				const door = i === 0 && s === out;
				for ( let j = - 2; j <= 2; j ++ ) {

					const color = random() < 0.4 ? amber : ice;
					if ( ( j !== 0 || i > 0 ) && detail() < 0.6 ) glow( color, x + j, y + 1.84, z + s * 2.55, 0.85, 0.94, 0.03 );
					if ( random() > 0.2 && detail() < 0.6 ) glow( color, x + s * 3.05, y + 1.84, z + j * 0.86, 0.03, 0.94, 0.7 );
					if ( ! door || Math.abs( j ) > 1 ) slab( tone( panel, 0.05 ), x + j, y + 0.66, z + s * 2.52, 0.92, 0.8, 0.03 );
					else if ( j ) slab( tone( panel, 0.05 ), x + j * 1.18, y + 0.66, z + s * 2.52, 0.56, 0.8, 0.03 );

				}

				slab( reveal, x, y + 0.66, z + s * 2.505, 5, 0.88, 0.01 );
				for ( let j = - 2.5; j <= 2.5; j ++ ) {

					if ( ! door || Math.abs( j ) > 1 ) slab( steel, x + j, y + 1.84, z + s * 2.56, 0.06, 1.3, 0.08 );

				}

				slab( accent, x + s * 2.8, y + 1.55, z, 0.26, 3.1, 5.22 );

			}

		}

		// Recessed glazed door: warm jambs, a reader, a threshold plate
		// bridging the drain and a canopy with a warm downlight.
		for ( const s of [ - 1, 1 ] ) {

			band( bronze, x + s * 0.8, 1.22, face + out * 0.07, 0.1, 2.44, 0.14 );
			pane( smoked, x + s * 0.375, 1.2, face + out * 0.035, 0.73, 2.38, 0.03 );
			bit( bronze, x + s * 0.09, 1.05, face + out * 0.075, 0.025, 0.55, 0.02 );

		}

		band( bronze, x, 2.49, face + out * 0.07, 1.7, 0.1, 0.14 );
		slab( steel, x, 1.2, face + out * 0.055, 0.04, 2.38, 0.02 );
		glow( ice, x + 0.8, 1.3, face + out * 0.145, 0.05, 0.08, 0.01 );
		slab( steel, x, 0.012, face + out * 0.4, 1.7, 0.024, 0.8 );
		band( bronze, x, 2.76, face + out * 0.42, 2.1, 0.08, 0.84 );
		slab( reveal, x, 2.71, face + out * 0.42, 2, 0.02, 0.76 );
		glow( amber, x, 2.698, face + out * 0.62, 1.5, 0.012, 0.035 );
		slab( steel, x + 1, h + 0.32, z, 2, 0.64, 1.5 );
		for ( let i = 0; i < 6; i ++ ) slab( trim, x + 0.25 + i * 0.3, h + 0.67, z, 0.14, 0.1, 1.32 );
		band( bronze, x - 1.5, h + 0.05, z, 1.8, 0.1, 2.6 );
		pane( smoked, x - 1.5, h + 0.1, z, 1.64, 0.06, 2.44 );
		if ( floors > 1 ) {

			slab( steel, x - 2.6, h + 0.36, z + out * 2.2, 0.05, 0.72, 0.05 );
			light( 0xfff1dc, x - 2.6, h + 0.78, z + out * 2.2, 0.07 );

		}

	}

	for ( const side of [ - 1, 1 ] ) {

		habitat( - 10 + random(), side );
		habitat( - 2 + random(), side );

	}

	// Slatted portico over the promenade. Deep warm slats throw narrow bars
	// of sun across the paving and glow along their undersides after dusk.
	// Columns stand clear of each door on trimmed plinths.
	const x0 = - 12.9, x1 = 1.9, mid = ( x0 + x1 ) / 2, span = x1 - x0;
	for ( const { x, side } of homes ) {

		for ( const s of [ - 1, 1 ] ) {

			const cx = x + s * 2.4, cz = side * 3.3;
			solids.push( { x: cx, z: cz, w: 0.16, d: 0.16, h: 3.4 } );
			band( bronze, cx, 0.05, cz, 0.3, 0.1, 0.3 );
			slab( reveal, cx, 0.12, cz, 0.22, 0.04, 0.22 );
			band( bronze, cx, 0.165, cz, 0.24, 0.05, 0.24 );
			slab( steel, cx, 1.605, cz, 0.16, 2.83, 0.16 );
			band( bronze, cx, 3.04, cz, 0.26, 0.04, 0.26 );

		}

	}

	for ( const side of [ - 1, 1 ] ) {

		const z = side * 3.3;
		band( bronze, mid, 3.09, z, span, 0.06, 0.15 );
		slab( reveal, mid, 3.16, z, span - 0.04, 0.08, 0.11 );
		band( bronze, mid, 3.3, z, span, 0.2, 0.16 );
		glow( amber, mid, 3.25, z - side * 0.085, span - 0.3, 0.025, 0.012 );

	}

	for ( const x of [ x0, x1 ] ) band( bronze, x, 3.3, 0, 0.16, 0.2, 6.76 );
	for ( let k = 0; k < 8; k ++ ) slab( steel, x0 + ( k + 0.5 ) * span / 8, 3.46, 0, 0.09, 0.12, 6.7 );
	for ( let k = 0, n = Math.floor( span / 0.36 ); k <= n; k ++ ) {

		const x = x0 + 0.08 + k * ( span - 0.16 ) / n;
		band( tone( bronze, 0.06 ).multiplyScalar( 0.82 ), x, 3.63, 0, 0.11, 0.22, 6.76 );
		if ( k % 3 === 1 ) glow( amber, x, 3.513, 0, 0.035, 0.012, 6.3 );

	}

	// Contained planters: dark bodies on a shadow gap, warm rims, leafy
	// clumps around a coarse core that carries the colour at distance.
	function shrub( x, z, size ) {

		dome( 0x2b5a30, x, 0.62 + 0.24 * size, z, 0.22 * size, 0.2 * size, 0.22 * size );
		for ( let i = 0; i < 26; i ++ ) {

			const t = detail(), a = detail() * Math.PI * 2;
			const slope = 0.15 + t * 0.95 + ( detail() - 0.5 ) * 0.3;
			const reach = ( 0.17 - t * 0.06 ) * size, lift = 0.64 + t * 0.36 * size;
			const c = Math.cos( slope ) * reach;
			leaf( greens[ Math.floor( detail() * greens.length ) ], x + c * Math.cos( a ), lift + Math.sin( slope ) * reach, z - c * Math.sin( a ), reach, 0.012, reach * 0.42, a, slope );

		}

		for ( let i = 0; i < 9; i ++ ) {

			const a = detail() * Math.PI * 2, e = 0.3 + detail() * 1.1, r = 0.27 * size;
			const bx = x + r * Math.cos( e ) * Math.cos( a ), by = 0.66 + 0.2 * size + r * Math.sin( e ) * 0.9, bz = z - r * Math.cos( e ) * Math.sin( a );
			leaf( blooms[ Math.floor( detail() * blooms.length ) ], bx, by, bz, 0.05, 0.022, 0.05, a, 0.3 );
			leaf( 0xf1d27a, bx, by + 0.016, bz, 0.016, 0.012, 0.016 );

		}

	}

	function planter( x, z, w, d ) {

		solids.push( { x, z, w: w / 2, d: d / 2, h: 0.8 } );
		slab( reveal, x, 0.04, z, w - 0.08, 0.08, d - 0.08 );
		slab( 0x2c3a45, x, 0.34, z, w, 0.52, d );
		slab( 0x2a2119, x, 0.61, z, w - 0.06, 0.02, d - 0.06 );
		for ( const s of [ - 1, 1 ] ) {

			band( bronze, x, 0.645, z + s * d / 2, w + 0.04, 0.05, 0.05 );
			band( bronze, x + s * w / 2, 0.645, z, 0.05, 0.05, d + 0.04 );

		}

		const long = w > d, count = Math.max( 1, Math.round( Math.max( w, d ) / 0.75 ) );
		const size = THREE.MathUtils.clamp( Math.min( w, d ) / 0.7, 0.75, 1.15 );
		for ( let i = 0; i < count; i ++ ) {

			const t = ( i + 0.5 ) / count - 0.5;
			shrub( x + ( long ? t * w : 0 ), z + ( long ? 0 : t * d ), size );

		}

	}

	for ( const side of [ - 1, 1 ] ) {

		const [ a, b ] = homes.filter( home => home.side === side );
		planter( ( a.x + b.x ) / 2, side * 3.32, 0.9, 0.44 );
		planter( - 14, side * 3.6, 1.4, 0.8 );
		planter( 13.6, side * 2.4, 1.5, 0.7 );

	}

	planter( 4.6, 10.1, 2.6, 0.7 );
	planter( 3.4, - 6.8, 0.9, 2.4 );

	function tower( x, z, h, r ) {

		const tube = ( draw, color, y, width, height ) => draw( color, x, y, z, width, height, width );
		solids.push( { x, z, w: r + 0.41, d: r + 0.41, h: h + 5 } );
		tube( core, smoked, h / 2, r, h );
		tube( cylinder, steel, 1, r + 0.38, 2 );
		tube( cylinder, reveal, 0.05, r + 0.44, 0.1 );
		tube( cylinder, bronze, 2.04, r + 0.42, 0.08 );
		tube( cylinder, reveal, 2.11, r + 0.33, 0.06 );
		for ( let y = 3; y < h - 2; y += 3 ) {

			tube( cylinder, shell, y - 0.2, r + 0.12, 1.42 );
			tube( ring, ice, y + 0.55, r + 0.1, 0.08 );
			for ( let j = 0; j < 24; j ++ ) {

				if ( random() < 0.24 ) continue;
				const a = Math.PI * j / 12;
				glow( random() < 0.16 ? amber : ice, x + r * Math.sin( a ), y + 1.34, z + r * Math.cos( a ), r * 0.17, 0.84, 0.07, a );

			}

		}

		for ( let i = 0; i < 6; i ++ ) {

			const a = i * Math.PI / 3;
			slab( steel, x + r * Math.sin( a ), h / 2, z + r * Math.cos( a ), 0.28, h, 0.48, a );

		}

		tube( cylinder, bronze, h - 1.22, r + 0.27, 0.08 );
		tube( cylinder, accent, h - 0.6, r + 0.23, 1.1 );
		tube( ring, ice, h, r + 0.2, 0.18 );
		tube( cylinder, steel, h + 0.64, r * 0.72, 1.1 );
		tube( cylinder, trim, h + 2.85, 0.1, 3.4 );
		beacon( 0xff4222, x, h + 4.7, z, 0.24, 0.24, 0.24 );
		if ( r > 2.5 ) {

			cylinder( bronze, x + r * 0.36, h + 1.27, z - r * 0.2, 0.5, 0.16, 0.5 );
			dome( shell, x + r * 0.36, h + 1.75, z - r * 0.2, 0.62, 0.62, 0.62 );

		}

	}

	tower( 8, - 6, 27 + 3 * Math.floor( random() * 3 ), 3.05 );
	tower( 11, 6, 12, 2 );
	for ( const x of [ - 14, 3 ] ) {

		const bulb = new THREE.PointLight( 0xffdfae, 1, 11 );
		bulb.position.set( x, 3.4, 0 );
		group.add( bulb );
		slab( steel, x, 2, 2.36, 0.12, 4, 0.12 );
		band( bronze, x, 0.05, 2.36, 0.26, 0.1, 0.26 );
		slab( reveal, x, 0.12, 2.36, 0.18, 0.04, 0.18 );
		slab( steel, x, 4, 1.28, 0.32, 0.14, 2.46 );
		glow( amber, x, 3.88, 0.82, 0.25, 0.11, 1.5 );

	}

	// Science court: weather mast, tilted radiometer and a logger cabinet.
	const mx = 3.4, mz = 8.6;
	solids.push( { x: mx, z: mz, w: 0.2, d: 0.2, h: 4.8 }, { x: 5.8, z: 6.2, w: 0.8, d: 0.48, h: 1.3 }, { x: 7.6, z: 9.6, w: 0.62, d: 0.3, h: 1.6 } );
	band( bronze, mx, 0.04, mz, 0.5, 0.08, 0.5 );
	slab( reveal, mx, 0.1, mz, 0.34, 0.04, 0.34 );
	cylinder( steel, mx, 2.42, mz, 0.05, 4.6, 0.05 );
	slab( steel, mx + 0.12, 2.2, mz, 0.24, 0.03, 0.03 );
	for ( let i = 0; i < 6; i ++ ) cylinder( shell, mx + 0.24, 2.1 + i * 0.045, mz, 0.11, 0.022, 0.11 );
	slab( steel, mx, 4.2, mz, 1.3, 0.04, 0.04 );
	cylinder( steel, mx + 0.62, 4.32, mz, 0.012, 0.22, 0.012 );
	for ( let i = 0; i < 3; i ++ ) {

		const a = i * Math.PI * 2 / 3, c = Math.cos( a ), s = Math.sin( a );
		bit( steel, mx + 0.62 + 0.07 * c, 4.43, mz - 0.07 * s, 0.14, 0.01, 0.01, a );
		dome( shell, mx + 0.62 + 0.14 * c, 4.43, mz - 0.14 * s, 0.035, 0.035, 0.035 );

	}

	cylinder( steel, mx - 0.62, 4.3, mz, 0.012, 0.2, 0.012 );
	slab( accent, mx - 0.76, 4.4, mz, 0.24, 0.1, 0.012 );
	slab( steel, mx - 0.56, 4.4, mz, 0.2, 0.014, 0.014 );
	dome( shell, mx + 0.3, 4.25, mz, 0.04, 0.04, 0.04 );
	light( 0xff3b2f, mx, 4.8, mz, 0.07 );
	for ( const sx of [ - 1, 1 ] ) {

		for ( const sz of [ - 1, 1 ] ) slab( steel, 5.8 + sx * 0.7, 0.42, 6.2 + sz * 0.38, 0.05, 0.84, 0.05 );

	}

	band( bronze, 5.8, 0.86, 6.2, 1.56, 0.05, 0.92 );
	pane( smoked, 5.8, 1.08, 6.2, 0.86, 0.035, 1.46, Math.PI / 2, 0.42 );
	glow( amber, 5.8, 0.86, 5.735, 0.3, 0.02, 0.01 );
	slab( reveal, 7.6, 0.05, 9.6, 1.12, 0.1, 0.42 );
	slab( shell, 7.6, 0.8, 9.6, 1.2, 1.4, 0.5 );
	band( bronze, 7.6, 1.53, 9.6, 1.26, 0.06, 0.56 );
	pane( smoked, 7.6, 1.05, 9.34, 0.78, 0.46, 0.03 );
	for ( let i = 0; i < 5; i ++ ) bit( steel, 7.6, 0.32 + i * 0.07, 9.345, 0.9, 0.025, 0.02 );
	for ( let i = 0; i < 3; i ++ ) glow( i ? ice : amber, 7.32 + i * 0.09, 1.38, 9.345, 0.045, 0.045, 0.01 );

	// Corner pylons: red to the west approach, green to the east.
	for ( const sx of [ - 1, 1 ] ) {

		for ( const sz of [ - 1, 1 ] ) {

			const x = sx * 14.72, z = sz * 10.9;
			band( bronze, x, 0.03, z, 0.2, 0.06, 0.2 );
			slab( steel, x, 0.43, z, 0.09, 0.8, 0.09 );
			light( sx < 0 ? 0xff3b2f : 0x3dff7c, x, 0.9, z, 0.09 );

		}

	}

	const fine = [], flares = [];
	for ( const { geometry, material, items, lod } of batches ) {

		const mesh = new THREE.InstancedMesh( geometry, material, items.length );
		items.forEach( ( [ matrix, color ], i ) => {

			mesh.setMatrixAt( i, matrix );
			mesh.setColorAt( i, color );

		} );
		mesh.computeBoundingSphere();
		if ( lod === 'fine' ) fine.push( mesh );
		if ( lod === 'flare' ) {

			// Rescaled in place with range, so the initial bounds go stale.
			mesh.frustumCulled = false;
			flares.push( { mesh, items } );

		}

		group.add( mesh );

	}

	function heightAt( x, z ) {

		x -= east;
		z -= north;
		if ( Math.abs( x ) <= 15 && Math.abs( z ) <= 11 ) return deck;
		if ( x < - 15 && x >= - 30 && Math.abs( z ) <= 2 ) return foot + rise * ( x + 30 ) / 15;
		return - Infinity;

	}

	function resolve( p, clearance = 0.38 ) {

		for ( const s of solids ) {

			if ( p.y >= deck + s.h ) continue;
			const dx = p.x - east - s.x, dz = p.z - north - s.z;
			const u = s.w + clearance - Math.abs( dx ), v = s.d + clearance - Math.abs( dz );
			if ( u <= 0 || v <= 0 ) continue;
			if ( u < v ) p.x += dx < 0 ? - u : u;
			else p.z += dz < 0 ? - v : v;

		}

		return p;

	}

	let close = true, flare = 1;
	function update( x, z, altitude, time ) {

		group.visible = Math.abs( altitude ) < 6000 && Math.hypot( x - east, z - north ) < 6000;
		if ( ! group.visible ) return;
		// Hysteresis keeps the fine level steady at its boundary.
		const range = Math.hypot( x - east, z - north, altitude );
		close = range < ( close ? 190 : 160 );
		for ( const mesh of fine ) mesh.visible = close;
		const grow = THREE.MathUtils.clamp( range / 90, 1, 8 );
		if ( Math.abs( grow - flare ) > flare * 0.01 ) {

			flare = grow;
			_scale.setScalar( grow );
			for ( const { mesh, items } of flares ) {

				for ( let i = 0; i < items.length; i ++ ) mesh.setMatrixAt( i, _matrix.copy( items[ i ][ 0 ] ).scale( _scale ) );
				mesh.instanceMatrix.needsUpdate = true;

			}

		}

		const night = 1 - THREE.MathUtils.smoothstep( sun.y, - 0.12, 0.25 );
		lamp.color.setScalar( 1.12 + night * 0.65 );
		signal.color.setScalar( 0.6 + 7 * Math.pow( Math.max( 0, Math.cos( time * 4 ) ), 12 ) );
		blink.color.setScalar( ( 1.3 + 2.7 * night ) * ( 0.8 + 0.2 * Math.cos( time * 2.4 ) ) );
		for ( const child of group.children ) if ( child.isPointLight ) child.intensity = 23 + 46 * night;

	}

	function dispose() {

		group.removeFromParent();
		for ( const child of group.children ) child.dispose();
		for ( const resource of [ stoneMap, alloyMap, box, drum, ball, petal, metal, brushed, glass, flora, lamp, signal, blink ] ) resource.dispose();

	}

	scene.add( group );
	return { position: group.position, heightAt, resolve, update, dispose };

}
