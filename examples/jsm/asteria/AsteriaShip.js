import * as THREE from 'three/webgpu';

// A four-metre repeating sheet, generated once on the CPU. Surface detail
// is in object space and follows the ship even when crossing sector origins.
function skin( geometry, material ) {

	const size = 1024, length = size * size;
	const pigment = new Uint8ClampedArray( length );
	const relief = new Uint8ClampedArray( length );
	const finish = new Uint8ClampedArray( length );
	let state = 71923;
	function random() {

		state = ( Math.imul( state, 1664525 ) + 1013904223 ) >>> 0;
		return state / 4294967296;

	}

	function at( x, y ) {

		return ( y & 1023 ) * size + ( x & 1023 );

	}

	// Recessed seams with a small lip on each side, and slightly different
	// paint ages. Large panels are broken by clipped-corner service covers.
	function panel( x, y, w, h, cover ) {

		const base = 239 + random() * 14;
		const grain = 130 + random() * 70;
		for ( let v = 0; v < h; v ++ ) {

			for ( let u = 0; u < w; u ++ ) {

				const dx = Math.min( u, w - u - 1 );
				const dy = Math.min( v, h - v - 1 );
				const gap = cover ? Math.min( dx, dy, dx + dy - 11 ) : Math.min( dx, dy );
				if ( gap < 0 ) continue;
				const i = at( x + u, y + v );
				const dust = gap < 7 ? 7 - gap : 0;
				const paint = base + 7 * ( random() - .5 ) - dust * 2;
				pigment[ i ] = gap === 0 ? 100 : gap === 1 ? 182 : gap === 3 ? 255 : paint;
				relief[ i ] = gap === 0 ? 36 : gap === 1 ? 78 : gap === 2 ? 135 : 128;
				finish[ i ] = grain + 21 * random() + dust * 5;

			}

		}

		for ( const cx of [ x + 8, x + w - 10 ] ) {

			for ( const cy of [ y + 8, y + h - 10 ] ) {

				for ( let v = - 3; v <= 3; v ++ ) {

					for ( let u = - 3; u <= 3; u ++ ) {

						const r = u * u + v * v;
						if ( r > 9 ) continue;
						const i = at( cx + u, cy + v );
						pigment[ i ] = r > 5 || u === v ? 102 : 195;
						relief[ i ] = r > 5 ? 81 : 119;
						finish[ i ] = 117;

					}

				}

			}

		}

	}

	const seams = [
		[ 0, 198, 507, 764 ], [ 171, 118, 379, 714, 923 ], [ 376, 291, 435, 836 ],
		[ 460, 292, 436, 835 ], [ 742, 221, 719 ], [ 926, 177, 627, 808 ], [ 1024 ]
	];
	for ( let j = 0; j + 1 < seams.length; j ++ ) {

		const [ y, ...edges ] = seams[ j ];
		const h = seams[ j + 1 ][ 0 ] - y;
		let left = 0;
		for ( const right of [ ...edges, size ] ) {

			panel( left, y, right - left, h, false );
			left = right;

		}

	}

	panel( 255, 33, 183, 106, true );
	panel( 485, 527, 236, 137, true );
	panel( 812, 782, 145, 91, true );

	// Flush handles and maintenance markings on the removable covers.
	for ( const [ x, y ] of [[ 277, 73 ], [ 506, 578 ], [ 832, 813 ]] ) {

		for ( let row = 0; row < 3; row ++ ) {

			for ( let j = 0; j < 5; j ++ ) {

				for ( let k = 0; k < ( row === 0 ? 47 : 26 ); k ++ ) {

					const i = at( x + k, y + 9 * row + j );
					pigment[ i ] = row === 0 ? 78 : 173;
					relief[ i ] = row === 0 ? 54 : 128;

				}

			}

		}

	}

	// Directional rain streaks, hairline scratches and small edge chips.
	for ( let i = 0; i < 1850; i ++ ) {

		const x = random() * size, y = random() * size;
		const slope = random() * .5 - .25, n = 3 + 42 * random() ** 3;
		for ( let t = 0; t < n; t ++ ) {

			const k = at( x + t * slope, y + t );
			const mark = random() * ( 1 - t / n );
			if ( relief[ k ] !== 128 ) {

				pigment[ k ] = 247;
				finish[ k ] = 75;

			} else {

				pigment[ k ] -= 30 * mark;
				finish[ k ] -= 75 * mark;
				relief[ k ] -= 12 * mark;

			}

		}

	}

	const paint = new Uint8Array( length * 4 );
	const normals = new Uint8Array( length * 4 );
	// Store the roughness channel at half resolution, retaining the broad
	// variation between panels while filtering the fine scratches.
	const rough = new Uint8Array( length );
	for ( let i = 0; i < length; i ++ ) {

		const x = i % size, y = i >>> 10, offset = 4 * i;
		paint[ offset ] = paint[ offset + 1 ] = paint[ offset + 2 ] = pigment[ i ];
		paint[ offset + 3 ] = 255;
		normals[ offset ] = 128 + relief[ at( x - 1, y ) ] - relief[ at( x + 1, y ) ];
		normals[ offset + 1 ] = 128 + relief[ at( x, y - 1 ) ] - relief[ at( x, y + 1 ) ];
		normals[ offset + 2 ] = normals[ offset + 3 ] = 255;
		if ( ! ( ( x | y ) & 1 ) ) {

			rough[ y * 1024 + x * 2 + 1 ] = ( finish[ i ] + finish[ i + 1 ] + finish[ i + size ] + finish[ i + size + 1 ] ) / 4;

		}

	}

	function texture( pixels, resolution ) {

		const map = new THREE.DataTexture( pixels, resolution, resolution );
		map.wrapS = map.wrapT = THREE.RepeatWrapping;
		map.magFilter = THREE.LinearFilter;
		map.minFilter = THREE.LinearMipmapLinearFilter;
		map.generateMipmaps = true;
		map.anisotropy = 4;
		map.needsUpdate = true;
		return map;

	}

	material.map = texture( paint, size );
	material.map.colorSpace = THREE.SRGBColorSpace;
	material.normalMap = texture( normals, size );
	material.normalScale.setScalar( .58 );
	material.roughnessMap = texture( rough, size / 2 );
	material.roughness = .74;

	const { position, normal } = geometry.attributes;
	const uv = new Float32Array( 2 * position.count );
	for ( let i = 0; i < position.count; i ++ ) {

		const x = position.getX( i ), y = position.getY( i ), z = position.getZ( i );
		const nx = Math.abs( normal.getX( i ) ), ny = Math.abs( normal.getY( i ) ), nz = Math.abs( normal.getZ( i ) );
		uv[ i * 2 ] = ( nx > Math.max( ny, nz ) ? z : x ) * .25 + .073;
		uv[ i * 2 + 1 ] = ( ny > Math.max( nx, nz ) ? z : y ) * .25 + .43;

	}

	geometry.setAttribute( 'uv', new THREE.BufferAttribute( uv, 2 ) );

}

// All dimensions in metres. The skids sit on Y=0 and the bow points down -Z.
export function createShip() {

	const group = new THREE.Group();
	group.name = 'Asteria · Survey skiff';

	// Bake hard edges and panel colours into one buffer per finish.
	const batches = [];
	function batch( name, material ) {

		const positions = [], colors = [];
		const rgb = new THREE.Color();
		const geometry = new THREE.BufferGeometry();
		const mesh = new THREE.Mesh( geometry, material );
		mesh.name = name;
		group.add( mesh );
		batches.push( { mesh, geometry, positions, colors } );

		function face( color, ...points ) {

			rgb.set( color );
			for ( let i = 2; i < points.length; i ++ ) {

				positions.push( ...points[ 0 ], ...points[ i - 1 ], ...points[ i ] );
				for ( let j = 0; j < 3; j ++ ) colors.push( rgb.r, rgb.g, rgb.b );

			}

		}

		// Additive blending turns a fade to black into a soft halo.
		function halo( center, edge ) {

			for ( let i = 0; i < edge.length; i ++ ) {

				positions.push( ...center, ...edge[ i ], ...edge[ ( i + 1 ) % edge.length ] );
				colors.push( .32, 1.25, 2.25, 0, 0, 0, 0, 0, 0 );

			}

		}

		return { face, mesh, halo };

	}

	const shell = () => new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.48, metalness: 0.33 } );
	const lamp = () => new THREE.MeshBasicMaterial( { vertexColors: true } );
	const hull = batch( 'Ceramic armour and titanium frame', shell() );
	const glass = batch( 'Polarised canopy', new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.16, metalness: 0.42, emissive: 0x02212d } ) );
	const gear = batch( 'Landing struts', shell() );
	const lights = batch( 'Navigation and cabin lights', lamp() );
	const drive = batch( 'Ion cores', lamp() );
	const plume = batch( 'Exhaust', new THREE.MeshBasicMaterial( {
		vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
	} ) );

	const white = 0xe0e7e5, pearl = 0xb1c3cc, steel = 0x657d8e, dark = 0x273641, carbon = 0x101b27;
	const teal = 0x137a83, orange = 0xf49632, ice = 0x68eeff, amber = 0xffb34a;

	// Join convex cross sections ordered counterclockwise when seen from aft.
	function loft( target, color, rings, caps = true ) {

		const first = rings[ 0 ];
		if ( caps ) target.face( color, ...first.slice().reverse() );
		for ( let k = 1; k < rings.length; k ++ ) {

			const a = rings[ k - 1 ], b = rings[ k ];
			for ( let i = 0; i < a.length; i ++ ) {

				const j = ( i + 1 ) % a.length;
				target.face( color, a[ i ], a[ j ], b[ j ], b[ i ] );

			}

		}

		if ( caps ) target.face( color, ...rings[ rings.length - 1 ] );

	}

	function body( target, color, x, sections ) {

		const bevel = [[ .7, 1 ], [ - .7, 1 ], [ - 1, .42 ], [ - 1, - .48 ], [ - .66, - 1 ], [ .66, - 1 ], [ 1, - .48 ], [ 1, .42 ]];
		loft( target, color, sections.map( ( [ z, y, width, height ] ) =>
			bevel.map( ( [ u, v ] ) => [ x + width * u, y + height * v, z ] ) ) );

	}

	function ring( x, y, z, radius, count = 24 ) {

		return Array.from( { length: count }, ( _, i ) => {

			const a = i * Math.PI * 2 / count;
			return [ x + Math.cos( a ) * radius, y + Math.sin( a ) * radius, z ];

		} );

	}

	function plate( target, color, path, thickness ) {

		const [ a, b, c ] = path.map( p => new THREE.Vector3( ...p ) );
		const half = new THREE.Vector3( ...thickness ).multiplyScalar( 0.5 );
		if ( b.sub( a ).cross( c.sub( a ) ).dot( half ) < 0 ) path.reverse();
		loft( target, color, [ - 1, 1 ].map( d => path.map( p =>
			new THREE.Vector3( ...p ).addScaledVector( half, d ).toArray() ) ) );

	}

	function box( target, color, x, y, z, w, h, l ) {

		const corners = [[ 1, 1 ], [ - 1, 1 ], [ - 1, - 1 ], [ 1, - 1 ]];
		loft( target, color, [ z - l / 2, z + l / 2 ].map( depth =>
			corners.map( ( [ u, v ] ) => [ x + u * w / 2, y + v * h / 2, depth ] ) ) );

	}

	// Faceted keel, glazed flight deck and transverse canopy seals.
	body( hull, dark, 0, [
		[ - 7, 1.51, .22, .14 ], [ - 4.8, 1.51, .94, .45 ], [ - 1.4, 1.52, 1.32, .78 ],
		[ 2.8, 1.53, 1.46, .84 ], [ 5.42, 1.56, .94, .5 ]
	] );
	body( hull, white, 0, [[ - 6.94, 1.59, .25, .12 ], [ - 5.05, 1.74, .87, .32 ], [ - 4.3, 1.77, .96, .34 ]] );
	body( hull, teal, 0, [[ - 6.64, 1.68, .077, .067 ], [ - 4.74, 2, .18, .1 ]] );
	body( glass, 0x246082, 0, [
		[ - 4.86, 1.98, .66, .12 ], [ - 3.24, 2.32, .8, .59 ],
		[ - 1.87, 2.38, .82, .64 ], [ - .64, 2.28, .97, .43 ]
	] );
	body( hull, carbon, 0, [[ - 3.29, 2.32, .82, .61 ], [ - 3.2, 2.33, .83, .62 ]] );
	body( hull, pearl, 0, [[ - 1.97, 2.38, .85, .66 ], [ - 1.82, 2.38, .86, .66 ]] );
	body( hull, white, 0, [[ - 1.18, 2.17, 1, .72 ], [ .46, 2.1, 1.32, .59 ], [ 3.3, 1.98, 1.44, .55 ], [ 4.95, 1.8, .97, .38 ]] );
	body( hull, dark, 0, [[ - .93, 2.79, .28, .12 ], [ 3.68, 2.49, .51, .18 ]] );
	body( hull, teal, 0, [[ - .72, 2.86, .19, .07 ], [ 1.24, 2.74, .28, .076 ]] );
	for ( let j = 0; j < 8; j ++ ) box( hull, steel, 0, 2.79 - j * .013, 1.49 + j * .24, .61, .08, .12 );

	// Rear service airlock.
	body( hull, steel, 0, [[ 5.37, 1.56, .7, .47 ], [ 5.53, 1.56, .62, .42 ]] );
	box( hull, dark, 0, 1.56, 5.54, .89, .65, .04 );
	box( lights, amber, 0, 1.81, 5.57, .49, .045, .025 );
	for ( let i = 0; i < 3; i ++ ) box( hull, steel, 0, 1.35 + i * .1, 5.57, .72, .034, .025 );

	for ( const side of [ - 1, 1 ] ) {

		const panel = ( color, points, y, thickness ) => plate( hull, color,
			points.map( ( [ x, z ] ) => [ side * x, y + .045 * x, z ] ), [ 0, thickness, 0 ] );
		// The dark structural spar shows through gaps between the top skins.
		panel( dark, [[ .75, - 4 ], [ 5.52, 3 ], [ 5.46, 4.92 ], [ 1, 4.48 ]], 1.5, .25 );
		panel( pearl, [[ .91, - 3.53 ], [ 2.65, - .97 ], [ 2.48, 3.77 ], [ .97, 3.75 ]], 1.65, .085 );
		panel( white, [[ 2.58, - 1.17 ], [ 4.75, 2.04 ], [ 4.75, 4.33 ], [ 2.58, 4.04 ]], 1.63, .09 );
		panel( teal, [[ 4.79, 2.13 ], [ 5.3, 2.86 ], [ 5.29, 4.44 ], [ 4.79, 4.36 ]], 1.63, .088 );
		panel( orange, [[ 4.46, 1.66 ], [ 4.66, 1.96 ], [ 4.66, 4.32 ], [ 4.46, 4.29 ]], 1.687, .024 );
		panel( steel, [[ 3.05, 4.15 ], [ 4.61, 4.37 ], [ 4.61, 4.76 ], [ 3.05, 4.6 ]], 1.62, .07 );
		panel( pearl, [[ 3.16, .23 ], [ 4.21, 1.78 ], [ 4.21, 2.17 ], [ 3.16, 1.07 ]], 1.69, .025 );
		for ( let i = 0; i < 4; i ++ ) box( hull, dark, 3.77 * side, 1.87, 3.15 + i * .17, .82, .051, .083 );
		body( hull, steel, 5.42 * side, [[ 2.98, 1.74, .05, .06 ], [ 4.14, 1.88, .11, .24 ], [ 5.15, 2, .065, .13 ]] );
		box( lights, side > 0 ? ice : amber, 5.42 * side, 2.01, 5.16, .13, .13, .06 );

		// Side rails, cabin windows and access panel seams.
		body( hull, pearl, side * .88, [[ - 4.84, 1.64, .09, .21 ], [ - 1.2, 1.74, .49, .51 ], [ 1, 1.71, .56, .58 ]] );
		body( hull, white, side * .98, [[ - 4.48, 1.88, .08, .075 ], [ - 1.32, 2, .34, .22 ], [ .18, 2.17, .39, .23 ]] );
		box( lights, ice, 1.31 * side, 1.92, - 1.08, .079, .058, 1.04 );
		box( hull, carbon, 1.35 * side, 1.93, 1.62, .25, .5, 3.13 );
		for ( let i = 0; i < 5; i ++ ) box( lights, amber, 1.48 * side, 2.05, .4 + i * .55, .025, .17, .31 );

		// Twin engine pods with canted tail fins and recessed, luminous throats.
		const x = side * 2.39;
		body( hull, dark, x, [[ - 1.66, 1.51, .19, .27 ], [ .31, 1.55, .72, .7 ], [ 4.61, 1.57, .79, .79 ], [ 6.03, 1.57, .7, .68 ]] );
		body( hull, white, x, [[ - 1.5, 1.61, .26, .22 ], [ .53, 1.9, .77, .59 ], [ 1.4, 1.92, .77, .59 ]] );
		body( hull, teal, x, [[ 1.42, 1.91, .77, .59 ], [ 1.92, 1.91, .78, .61 ]] );
		body( hull, orange, x, [[ 1.96, 1.97, .75, .55 ], [ 2.08, 1.97, .75, .55 ]] );
		body( hull, pearl, x, [[ 2.13, 1.92, .79, .59 ], [ 4.84, 1.86, .81, .53 ], [ 5.6, 1.79, .68, .46 ]] );
		const fin = ( tint, path, w ) => plate( hull, tint, path.map( ( [ y, z ] ) =>
			[ side * ( 2.57 + .47 * ( y - 2 ) ), y, z ] ), [ w, 0, 0 ] );
		fin( white, [[ 2.26, 2.13 ], [ 3.81, 5.06 ], [ 3.81, 5.83 ], [ 2.26, 5.22 ]], .12 );
		fin( teal, [[ 2.46, 2.89 ], [ 3.57, 5.03 ], [ 3.57, 5.68 ], [ 2.46, 5.16 ]], .14 );
		fin( orange, [[ 3.59, 4.68 ], [ 3.74, 4.98 ], [ 3.74, 5.76 ], [ 3.59, 5.7 ]], .15 );
		for ( let i = 0; i < 3; i ++ ) fin( white, [[ 2.71, 4.02 + i * .24 ], [ 3, 4.27 + i * .24 ], [ 3, 4.39 + i * .24 ], [ 2.71, 4.14 + i * .24 ]], .16 );
		box( lights, ice, side * 3.42, 3.81, 5.56, .111, .048, .27 );
		for ( let i = 0; i < 5; i ++ ) box( hull, dark, x - .21 * side, 2.54 - i * .014, .78 + i * .23, .39, .06, .11 );

		const nozzle = ( batch, tint, ...sections ) => loft( batch, tint, sections.map( ( [ z, r ] ) => ring( x, 1.57, z, r ) ) );
		nozzle( hull, carbon, [ 5.52, .8 ], [ 6.49, .74 ], [ 6.79, .77 ] );
		for ( let i = 0; i < 4; i ++ ) nozzle( hull, steel, [ 5.66 + i * .18, .822 ], [ 5.74 + i * .18, .812 ] );
		nozzle( lights, ice, [ 6.35, .757 ], [ 6.46, .754 ] );
		nozzle( hull, pearl, [ 6.7, .78 ], [ 6.87, .74 ] );
		nozzle( hull, carbon, [ 6.869, .669 ], [ 6.89, .668 ] );
		nozzle( drive, 0x2679ff, [ 6.89, .57 ], [ 6.91, .56 ] );
		nozzle( drive, ice, [ 6.91, .45 ], [ 6.924, .46 ] );
		nozzle( drive, 0xeaffff, [ 6.924, .29 ], [ 6.93, .32 ] );
		plume.halo( [ x, 1.57, .048 ], ring( x, 1.57, .001, 1.46 ) );
		loft( plume, 0x439bff, [ ring( x, 1.57, 0, .54 ), ring( x, 1.57, .65, .34 ), ring( x, 1.57, 1, .012 ) ], false );

	}

	// Paint the registration on the wing skins. The strokes use the same
	// finish and texture projection as the surrounding ceramic.
	function mark( color, surface, points ) {

		const vertices = points.map( ( [ x, z ] ) => [ x, surface( x, z ), z ] );
		const [ a, b, c ] = points;
		if ( ( b[ 0 ] - a[ 0 ] ) * ( c[ 1 ] - a[ 1 ] ) > ( c[ 0 ] - a[ 0 ] ) * ( b[ 1 ] - a[ 1 ] ) ) vertices.reverse();
		hull.face( color, ...vertices );

	}

	const wing = x => 1.701 + .045 * Math.abs( x );
	const glyphs = {
		A: [[ 0, 6, 1.7, 0, 2.3, 0, 4, 6 ], [ .8, 3.8, 3.2, 3.8 ]],
		S: [[ 4, 0, 0, 0, 0, 3, 4, 3, 4, 6, 0, 6 ]],
		T: [[ 0, 0, 4, 0 ], [ 2, 0, 2, 6 ]],
		E: [[ 4, 0, 0, 0, 0, 6, 4, 6 ], [ 0, 3, 3.4, 3 ]],
		R: [[ 0, 6, 0, 0, 4, 0, 4, 3, 0, 3 ], [ 1.7, 3, 4, 6 ]],
		I: [[ 2, 0, 2, 6 ]],
		0: [[ 1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0 ]],
		7: [[ 0, 0, 4, 0, 1, 6 ]]
	};
	function stencil( text, x, z, unit ) {

		for ( const letter of text ) {

			for ( const path of glyphs[ letter ] ) {

				for ( let i = 2; i < path.length; i += 2 ) {

					const ax = x + unit * path[ i - 2 ], az = z + unit * path[ i - 1 ];
					const bx = x + unit * path[ i ], bz = z + unit * path[ i + 1 ];
					const angle = Math.atan2( bz - az, bx - ax );
					const dx = unit * .46 * Math.sin( angle ), dz = unit * .46 * Math.cos( angle );
					mark( carbon, wing, [[ ax + dx, az - dz ], [ bx + dx, bz - dz ], [ bx - dx, bz + dz ], [ ax - dx, az + dz ]] );

				}

			}

			x += unit * 6;

		}

	}

	stencil( 'ASTERIA', - 4.38, 2.65, .028 );
	stencil( '07', 3.54, 2.39, .082 );
	mark( teal, wing, [[ - 4.39, 2.45 ], [ - 3.48, 2.45 ], [ - 3.58, 2.55 ], [ - 4.39, 2.55 ]] );
	mark( orange, wing, [[ - 3.42, 2.45 ], [ - 3.24, 2.45 ], [ - 3.34, 2.55 ], [ - 3.52, 2.55 ]] );

	// Split chevron insignia on the inclined aft service cover.
	const cover = ( x, z ) => 2.538 - .35 * ( z - 3.3 ) / 1.65;
	for ( const s of [ - 1, 1 ] ) {

		mark( teal, cover, [[ 0, 3.83 ], [ .56 * s, 4.73 ], [ .14 * s, 4.47 ]] );
		mark( orange, cover, [[ .16 * s, 4.55 ], [ .48 * s, 4.75 ], [ .17 * s, 4.71 ]] );
		for ( let i = 0; i < 4; i ++ ) {

			const y = 1.29 + .145 * i;
			const tape = [[ .46 * s, y, 5.537 ], [ .53 * s, y + .045, 5.537 ],
				[ .53 * s, y + .112, 5.537 ], [ .46 * s, y + .067, 5.537 ]];
			if ( s < 0 ) tape.reverse();
			hull.face( orange, ...tape );

		}

	}

	for ( const [ x, z ] of [[ 0, - 3.8 ], [ - 2.39, 3.14 ], [ 2.39, 3.14 ]] ) {

		box( gear, dark, x, .08, z, .7, .16, .99 );
		box( gear, pearl, x, .19, z, .53, .11, .79 );
		box( gear, steel, x, .66, z, .18, .86, .18 );
		box( gear, carbon, x, .94, z, .29, .63, .29 );
		box( gear, orange, x, .65, z, .32, .105, .32 );
		for ( const d of [ - 1, 1 ] ) plate( gear, steel, [
			[ x, .18, z + d * .31 ], [ x, .18, z + d * .47 ], [ x, .8, z + d * .14 ], [ x, .8, z ]
		], [ .1, 0, 0 ] );

	}

	for ( const { mesh, geometry, positions, colors } of batches ) {

		geometry.setAttribute( 'position', new THREE.Float32BufferAttribute( positions, 3 ) );
		geometry.setAttribute( 'color', new THREE.Float32BufferAttribute( colors, 3 ) );
		geometry.computeVertexNormals();
		mesh.castShadow = mesh.receiveShadow = mesh === hull.mesh || mesh === gear.mesh || mesh === glass.mesh;
		positions.length = colors.length = 0;

	}

	skin( hull.mesh.geometry, hull.mesh.material );
	lights.mesh.material.color.setScalar( 2.4 );
	plume.mesh.position.z = 6.93;
	const cool = new THREE.Color( 0xeaffff ), hot = new THREE.Color( 0xff7632 );
	let extension = 0, elapsed = 0;

	function update( dt, { time, thrust = 0, heat = 0, landed = false, gear: deployment = landed } = {} ) {

		elapsed = time ?? elapsed + dt;
		const target = THREE.MathUtils.clamp( Number( deployment ), 0, 1 );
		extension = THREE.MathUtils.damp( extension, target, 7, dt );
		if ( Math.abs( extension - target ) < .001 ) extension = target;
		gear.mesh.visible = extension > .025;
		gear.mesh.scale.y = Math.max( extension, .001 );
		gear.mesh.position.y = 1.24 * ( 1 - extension );

		const power = THREE.MathUtils.clamp( thrust, 0, 1 );
		const pulse = 1 + .05 * Math.sin( 19 * elapsed ) + .032 * Math.sin( 31 * elapsed );
		const brightness = ( landed ? .78 : 2.1 + power * 4 ) * pulse;
		drive.mesh.material.color.copy( cool ).lerp( hot, THREE.MathUtils.clamp( heat, 0, 1 ) ).multiplyScalar( brightness );
		plume.mesh.visible = ! landed;
		plume.mesh.scale.z = ( .25 + 3.4 * power ) * pulse;
		plume.mesh.material.opacity = .08 + power * .35;

	}

	function dispose() {

		group.removeFromParent();
		hull.mesh.material.map.dispose();
		hull.mesh.material.normalMap.dispose();
		hull.mesh.material.roughnessMap.dispose();
		for ( const { mesh, geometry } of batches ) {

			geometry.dispose();
			mesh.material.dispose();

		}

		group.clear();

	}

	update( 0 );
	return { group, update, dispose };

}
