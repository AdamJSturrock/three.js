import * as THREE from 'three/webgpu';
import { ImprovedNoise } from '../math/ImprovedNoise.js';

// Sample the same planet-fixed field for the atlas and a landing. Keep
// just the lattice and planet parameters alive, never the paint canvas.
export function createSurfaceNoise( lattice ) {

	function sample( i, t ) {

		return lattice[ i & 8191 ] * ( 1 - t ) + lattice[ i + 1 & 8191 ] * t;

	}

	function noise( x, y, z ) {

		const a = Math.floor( x ), b = Math.floor( y ), c = Math.floor( z );
		x -= a; y -= b; z -= c;
		x *= x * ( 3 - 2 * x );
		y *= y * ( 3 - 2 * y );
		z *= z * ( 3 - 2 * z );
		const i = a + 53 * b + 487 * c;
		return ( sample( i, x ) * ( 1 - y ) + sample( i + 53, x ) * y ) * ( 1 - z ) +
			( sample( i + 487, x ) * ( 1 - y ) + sample( i + 540, x ) * y ) * z;

	}

	return noise;

}

export function createSurfaceField( noise, kind, frequency, seaLevel ) {

	const water = kind === 'earth' || kind === 'ocean';
	const fractured = kind === 'ice' || kind === 'lava';
	const gas = kind === 'gas' || kind === 'neptune';

	// The baker reuses one record for colouring. Collision needs only metres.
	return function sample( x, y, z, paint ) {

		const a = noise( x * frequency, y * frequency, z * frequency );
		const b = noise( z * 4 - y, x * 4 + a, y * 4 + z );
		const p = x + ( b - 0.5 ) * 0.21, q = y + ( a - 0.5 ) * 0.29;
		const c = noise( p * 9, q * 9, z * 9 );
		const d = noise( ( q - z ) * 17, p * 26 + c, ( q + z ) * 17 );
		const grit = noise( x * 73 + d, y * 73, z * 73 ) - 0.5;
		const terrain = a * 0.47 + b * 0.25 + c * 0.17 + d * 0.11 + grit * 0.051;
		if ( paint ) {

			paint.a = a;
			paint.b = b;
			paint.c = c;
			paint.d = d;
			paint.grit = grit;
			paint.terrain = terrain;

		}

		if ( gas ) return 0;
		const ridge = 1 - Math.abs( 2 * noise( p * 14 + d, q * 14, z * 14 ) - 1 );
		const peaks = ridge * ridge * ridge * ( 0.66 + 0.34 * d );
		const height = terrain + 0.044 * peaks;
		if ( paint ) {

			paint.height = height;
			paint.peaks = peaks;

		}

		if ( water ) {

			// Grow coastal ridges inland. The first metre above the waterline
			// must never jump straight to the full height of a mountain.
			const above = height - seaLevel;
			if ( above <= 0 ) return above * 23500;
			return above * 12300 + peaks * 1650 * THREE.MathUtils.smoothstep( above, 0, 0.065 );

		}

		let relief = height + peaks * 0.12 + grit * 0.05;
		if ( fractured ) {

			const joins = Math.abs( b * 0.59 + c * 0.28 + d * 0.13 + grit * 0.026 - 0.5 );
			if ( paint ) paint.joins = joins;
			relief *= 1 - Math.max( 0, 1 - joins * 14 ) * 0.23;

		}

		return 120 + relief * 5250;

	};

}

// Invert the *rebased* globe orientation, including orbital spin and tilt.
// Tangent coordinates are metres on the same curved surface used for contact.
export function createGeography( { planet, radius, globe, albedo } ) {

	const inverse = globe.quaternion.clone().invert();
	const normal = new THREE.Vector3();
	const uv = new THREE.Vector2();
	const atlas = albedo.userData.geography;
	// The orbital material may gain resolution after flight starts. The
	// landing site always uses the same source field for contact and tint.
	const preview = atlas?.reference || albedo.userData.oceanMask.image;
	const relief = atlas?.elevation;
	const ground = atlas?.ground?.pixels ? atlas.ground : preview;
	const { width, height } = preview;
	const mask = preview.mask || preview.data;
	const surface = preview.surface || atlas?.surface;
	const pixels = ground.pixels || atlas?.pixels;
	const tintColor = new THREE.Color( planet.color );
	const { clamp, lerp } = THREE.MathUtils;

	function uvAt( x, z, target ) {

		normal.set( x, Math.sqrt( Math.max( 0, radius * radius - x * x - z * z ) ), z ).normalize().applyQuaternion( inverse );
		// SphereGeometry starts at -X. U grows from +Z towards +X, V towards +Y.
		const u = 0.5 - Math.atan2( normal.z, normal.x ) / ( 2 * Math.PI );
		return target.set( u - Math.floor( u ), 0.5 + Math.atan2( normal.y, Math.sqrt( normal.x * normal.x + normal.z * normal.z ) ) / Math.PI );

	}

	uvAt( 0, 0, uv );
	const latitude = ( uv.y - 0.5 ) * 180;
	const longitude = ( uv.x - 0.5 ) * 360;

	// Quantise the planet-fixed unit vector, not the camera attitude or atlas
	// resolution. A detail promotion, camera roll or seam crossing keeps the site.
	const seed = ( planet.seed ^ Math.imul( Math.round( normal.x * 48 ), 73856093 ) ^
		Math.imul( Math.round( normal.y * 48 ), 19349663 ) ^ Math.imul( Math.round( normal.z * 48 ), 83492791 ) ) >>> 0;

	// Only ocean worlds have synthetic bathymetry. Sample a seeded 3D
	// field on the sphere so a shelf survives re-entry, spin and map seams.
	const ocean = planet.surface === 'ocean' && ! relief;
	const floor = new THREE.Vector3();
	const fieldPoint = new THREE.Vector3();
	const ridges = ocean ? new ImprovedNoise() : null;
	const ox = ( planet.seed & 1023 ) / 4;
	const oy = ( planet.seed >>> 10 & 1023 ) / 4;
	const oz = ( planet.seed >>> 20 ) / 16;

	function field( scale ) {

		return ridges.noise( floor.x / scale + ox, floor.y / scale + oy, floor.z / scale + oz );

	}

	function bathymetry( depth ) {

		const { smoothstep } = THREE.MathUtils;
		const fold = field( 1760 );
		const plates = field( 18500 ) + 0.13 * field( 4800 );
		const edge = smoothstep( plates, - 0.16, 0.23 );
		const fault = Math.abs( field( 9260 ) + fold * 0.045 );
		const trench = 1 - smoothstep( fault, 0.012, 0.175 );
		const ridge = 1 - smoothstep( Math.abs( fold ), 0.03, 0.32 );
		const shelf = 222 + 154 * fold - 82 * ridge;
		const abyss = 370 + 4700 * depth / ( depth + 2800 );
		const basin = abyss * ( 1 - 0.19 * ridge ) + 2480 * trench;
		// Retain the original waterline and tidal shallows. Continental
		// shelves descend into basins crossed by ridges and fault trenches.
		return lerp( depth, lerp( shelf, basin, edge ), smoothstep( depth, 36, 510 ) );

	}

	// Both geography arrays start at the north pole. Match linear texture
	// filtering at texel centres, wrapping only in longitude.
	let a, b, c, d, fx, fy, cap;
	let lastX = NaN, lastZ = NaN, lastWidth = 0, lastHeight = 0;

	function locate( x, z, grid ) {

		const { width, height } = grid;
		if ( x !== lastX || z !== lastZ ) {

			lastX = x;
			lastZ = z;
			uvAt( x, z, uv );
			if ( ocean ) floor.copy( normal ).multiplyScalar( radius );
			if ( preview.sampleSurface ) fieldPoint.copy( normal );

		} else if ( width === lastWidth && height === lastHeight ) return;
		lastWidth = width;
		lastHeight = height;
		// All meridians meet at one point. Blend the outer half texel
		// into a single value instead of pinching a whole row to a cliff.
		cap = 1 - THREE.MathUtils.smoothstep( Math.min( uv.y, 1 - uv.y ) * height, 0, 0.5 );
		const px = uv.x * width - 0.5;
		const py = clamp( ( 1 - uv.y ) * height - 0.5, 0, height - 1 );
		const i = Math.floor( px ), j = Math.floor( py );
		const left = i < 0 ? width - 1 : i, right = left + 1 === width ? 0 : left + 1;
		const row = j * width, next = Math.min( j + 1, height - 1 ) * width;
		a = row + left;
		b = row + right;
		c = next + left;
		d = next + right;
		fx = px - i;
		fy = py - j;

	}

	function interpolate( tl, tr, bl, br ) {

		return lerp( lerp( tl, tr, fx ), lerp( bl, br, fx ), fy );

	}

	// The packed mask is a DataTexture, stored south row first.
	function maskOffset( i ) {

		return ( ( height - 1 - Math.floor( i / width ) ) * width + i % width ) * 4;

	}

	function elevation( i ) {

		if ( surface ) return surface[ i ];
		const m = maskOffset( i );
		return ( mask[ m + 3 ] * 1800 - mask[ m ] * 450 ) / Math.max( 1, 255 - mask[ m + 2 ] );

	}

	// A regional grid includes both endpoints. Fade inside its border
	// so a coarse triangle and a fine triangle sample the same surface.
	const patch = relief?.patch;
	function regionalHeight( base ) {

		const { west, north, width, height, samplesPerDegree, data } = patch;
		const x = ( uv.x * 360 - 180 - west ) * samplesPerDegree;
		const y = ( north + 90 - uv.y * 180 ) * samplesPerDegree;
		const margin = Math.min( x, y, width - 1 - x, height - 1 - y );
		if ( margin <= 0 ) return base;
		const i = Math.floor( x ), j = Math.floor( y ), k = j * width + i;
		const first = lerp( data[ k ], data[ k + 1 ], x - i );
		const last = lerp( data[ k + width ], data[ k + width + 1 ], x - i );
		return lerp( base, lerp( first, last, y - j ), THREE.MathUtils.smoothstep( margin, 0, 0.14 * samplesPerDegree ) );

	}

	const poles = [];
	function polarHeight( h, grid, data ) {

		if ( cap === 0 ) return h;
		const row = uv.y > 0.5 ? 0 : grid.height - 1;
		// The reference atlas and Earth relief are fixed for this frame.
		// Legacy callers supplying a live surface may edit it in place.
		if ( poles[ row ] === undefined || ( ! data && ! atlas?.reference ) ) {

			let total = 0;
			const start = row * grid.width;
			for ( let i = start; i < start + grid.width; i ++ ) total += data ? data[ i ] : elevation( i );
			poles[ row ] = total / grid.width;

		}

		return lerp( h, poles[ row ], cap );

	}

	function heightAt( x, z ) {

		if ( relief?.data ) {

			locate( x, z, relief );
			const h = relief.data;
			const height = polarHeight( interpolate( h[ a ], h[ b ], h[ c ], h[ d ] ), relief, h );
			return patch?.data ? regionalHeight( height ) : height;

		}

		locate( x, z, preview );
		// On a generated world we know the continuous function between
		// texels. Landing on a small island must work at any atlas resolution.
		const h = preview.sampleSurface ? preview.sampleSurface( fieldPoint.x, fieldPoint.y, fieldPoint.z ) :
			polarHeight( interpolate( elevation( a ), elevation( b ), elevation( c ), elevation( d ) ), preview );
		return ocean && h < - 36 ? - bathymetry( - h ) : h;

	}

	// Recover surface colour before blending texels in linear light. Cache
	// adjacent samples across a scanline instead of decoding a full 2K map.
	const slots = ground.width * 2;
	const keys = new Int32Array( slots ).fill( - 1 );
	const rgb = new Float32Array( slots * 3 );

	function decode( i ) {

		const slot = i % slots;
		const offset = slot * 3;
		if ( keys[ slot ] !== i ) {

			const cloud = ground === preview && planet.surface !== 'earth' && planet.surface !== 'ocean' ? Math.min( 0.93, mask[ maskOffset( i ) + 2 ] / 255 ) : 0;
			const gain = 1 / ( 255 * ( 1 - cloud ) );
			tintColor.setRGB(
				clamp( ( pixels[ i * 4 ] - cloud * 244 ) * gain, 0, 1 ),
				clamp( ( pixels[ i * 4 + 1 ] - cloud * 249 ) * gain, 0, 1 ),
				clamp( ( pixels[ i * 4 + 2 ] - cloud * 255 ) * gain, 0, 1 ),
				THREE.SRGBColorSpace
			);
			tintColor.toArray( rgb, offset );
			keys[ slot ] = i;

		}

		return offset;

	}

	const caps = [];
	function polarTint( row ) {

		if ( caps[ row ] ) return caps[ row ];
		const sum = new THREE.Color( 0 );
		const start = row * ground.width;
		for ( let i = start; i < start + ground.width; i ++ ) {

			const offset = decode( i );
			sum.r += rgb[ offset ];
			sum.g += rgb[ offset + 1 ];
			sum.b += rgb[ offset + 2 ];

		}

		caps[ row ] = sum.multiplyScalar( 1 / ground.width );
		return caps[ row ];

	}

	function tint( x, z, color, amount = 1 ) {

		if ( amount <= 0 ) return color;
		if ( pixels ) {

			locate( x, z, ground );
			const pole = cap > 0 ? polarTint( uv.y > 0.5 ? 0 : ground.height - 1 ) : null;
			const tl = decode( a ), tr = decode( b ), bl = decode( c ), br = decode( d );
			tintColor.setRGB(
				interpolate( rgb[ tl ], rgb[ tr ], rgb[ bl ], rgb[ br ] ),
				interpolate( rgb[ tl + 1 ], rgb[ tr + 1 ], rgb[ bl + 1 ], rgb[ br + 1 ] ),
				interpolate( rgb[ tl + 2 ], rgb[ tr + 2 ], rgb[ bl + 2 ], rgb[ br + 2 ] )
			);
			if ( pole ) tintColor.lerp( pole, cap );

		}

		return color.lerp( tintColor, amount );

	}

	return { seed, latitude, longitude, uvAt, heightAt, tint };

}
