import * as THREE from 'three/webgpu';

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
		return target.set( u - Math.floor( u ), 0.5 + Math.asin( clamp( normal.y, - 1, 1 ) ) / Math.PI );

	}

	uvAt( 0, 0, uv );
	const latitude = ( uv.y - 0.5 ) * 180;
	const longitude = ( uv.x - 0.5 ) * 360;

	// Quantise the planet-fixed unit vector, not the camera attitude or atlas
	// resolution. A detail promotion, camera roll or seam crossing keeps the site.
	const seed = ( planet.seed ^ Math.imul( Math.round( normal.x * 48 ), 73856093 ) ^
		Math.imul( Math.round( normal.y * 48 ), 19349663 ) ^ Math.imul( Math.round( normal.z * 48 ), 83492791 ) ) >>> 0;

	// Both geography arrays start at the north pole. Match linear texture
	// filtering at texel centres, wrapping only in longitude.
	let a, b, c, d, fx, fy;
	let lastX = NaN, lastZ = NaN, lastWidth = 0;

	function locate( x, z, grid ) {

		const { width, height } = grid;
		if ( x !== lastX || z !== lastZ ) {

			lastX = x;
			lastZ = z;
			uvAt( x, z, uv );

		} else if ( width === lastWidth ) return;
		lastWidth = width;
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

	function heightAt( x, z ) {

		if ( relief?.data ) {

			locate( x, z, relief );
			const h = relief.data;
			const height = interpolate( h[ a ], h[ b ], h[ c ], h[ d ] );
			return patch?.data ? regionalHeight( height ) : height;

		}

		locate( x, z, preview );
		return interpolate( elevation( a ), elevation( b ), elevation( c ), elevation( d ) );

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

			const cloud = ground === preview ? Math.min( 0.93, mask[ maskOffset( i ) + 2 ] / 255 ) : 0;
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

	function tint( x, z, color, amount = 1 ) {

		if ( amount <= 0 ) return color;
		if ( pixels ) {

			locate( x, z, ground );
			const tl = decode( a ), tr = decode( b ), bl = decode( c ), br = decode( d );
			tintColor.setRGB(
				interpolate( rgb[ tl ], rgb[ tr ], rgb[ bl ], rgb[ br ] ),
				interpolate( rgb[ tl + 1 ], rgb[ tr + 1 ], rgb[ bl + 1 ], rgb[ br + 1 ] ),
				interpolate( rgb[ tl + 2 ], rgb[ tr + 2 ], rgb[ bl + 2 ], rgb[ br + 2 ] )
			);

		}

		return color.lerp( tintColor, amount );

	}

	return { seed, latitude, longitude, uvAt, heightAt, tint };

}
