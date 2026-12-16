import * as THREE from 'three/webgpu';
import { cameraPosition, cos, mix, positionGeometry, positionWorld, sin, smoothstep, texture, uniform, varying, vec2, vec3 } from 'three/tsl';

// Integer wave vectors give a seamless square tile. Store surface derivatives
// alongside the height so distant ripples filter out in the same mip chain.
function createRipples( seed ) {

	const n = 128;
	const data = new Uint8ClampedArray( n * n * 4 );
	const phases = new Float32Array( n * n * 3 );
	const turn = Math.PI * 2;
	for ( let i = 0; i < 18; i ++ ) {

		seed = ( 1664525 * seed + 1013904223 ) >>> 0;
		const angle = ( seed / 4294967296 - 0.5 ) * 2.3;
		const frequency = 3 + 35 * ( i / 17 ) ** 2;
		const kx = Math.round( Math.sin( angle ) * frequency );
		const kz = Math.round( Math.cos( angle ) * frequency );
		const phase = turn * ( seed & 65535 ) / 65536;

		for ( let j = 0; j < n * n; j ++ ) {

			const a = turn / n * ( kx * ( j % n ) + kz * Math.floor( j / n ) ) + phase;
			const slope = Math.cos( a ) / frequency;
			phases[ j * 3 ] += kx * slope;
			phases[ j * 3 + 1 ] += kz * slope;
			phases[ j * 3 + 2 ] += Math.sin( a );

		}

	}

	for ( let i = 0; i < n * n; i ++ ) {

		data[ i * 4 ] = 128 + phases[ i * 3 ] * 20;
		data[ i * 4 + 1 ] = 128 + phases[ i * 3 + 1 ] * 18;
		data[ i * 4 + 2 ] = 128 + phases[ i * 3 + 2 ] * 16;
		data[ i * 4 + 3 ] = 255;

	}

	const map = new THREE.DataTexture( new Uint8Array( data.buffer ), n, n );
	map.wrapS = map.wrapT = THREE.RepeatWrapping;
	map.minFilter = THREE.LinearMipmapLinearFilter;
	map.magFilter = THREE.LinearFilter;
	map.generateMipmaps = true;
	map.needsUpdate = true;
	return map;

}

export function createWater( { scene, planet, radius, seed, sun, terrain } ) {

	if ( planet.name !== 'Earth' && planet.surface !== 'earth' && planet.surface !== 'ocean' ) return { update() {}, dispose() {} };

	const clock = uniform( 0 );
	const centre = uniform( new THREE.Vector2() );
	const light = uniform( sun );
	const ripples = createRipples( seed >>> 0 );

	// A rolling depth map wraps in world space. Walking into the next cell
	// only samples terrain in newly exposed rows and columns.
	const width = 96, spacing = 3;
	const depths = new Uint8ClampedArray( width * width );
	const shore = new THREE.DataTexture( new Uint8Array( depths.buffer ), width, width, THREE.RedFormat );
	shore.wrapS = shore.wrapT = THREE.RepeatWrapping;
	shore.minFilter = shore.magFilter = THREE.LinearFilter;
	let left = Infinity, top = Infinity;

	function updateShore( x, z ) {

		const u = Math.round( x / spacing ) - width / 2;
		const v = Math.round( z / spacing ) - width / 2;
		if ( u === left && v === top ) return;

		for ( let j = v; j < v + width; j ++ ) {

			const row = THREE.MathUtils.euclideanModulo( j, width ) * width;
			const overlap = j >= top && j < top + width;
			const first = overlap && u >= left ? Math.max( u, left + width ) : u;
			const last = overlap && u < left ? Math.min( left, u + width ) : u + width;
			for ( let i = first; i < last; i ++ ) {

				const px = i * spacing, pz = j * spacing;
				const d2 = px * px + pz * pz;
				const sea = - d2 / ( radius + Math.sqrt( Math.max( 0, radius * radius - d2 ) ) );
				const depth = sea - terrain.heightAt( px, pz );
				depths[ row + THREE.MathUtils.euclideanModulo( i, width ) ] = ( depth + 2 ) * 12;

			}

		}

		left = u;
		top = v;
		shore.needsUpdate = true;

	}

	// A dense central grid grades into a distant skirt. Pin the wave phase
	// to world coordinates while the grid follows the observer.
	const geometry = new THREE.PlaneGeometry( 2, 2, 224, 224 ).rotateX( - Math.PI / 2 );
	const pos = geometry.attributes.position;
	for ( let i = 0; i < pos.count; i ++ ) {

		const x = pos.getX( i ), z = pos.getZ( i );
		const r = Math.max( Math.abs( x ), Math.abs( z ) );
		const scale = 184 + 150000 * r ** 20;
		pos.setXYZ( i, x * scale, 0, z * scale );

	}

	const material = new THREE.MeshBasicNodeMaterial();
	const point = positionGeometry.xz.add( centre );
	const d2 = point.dot( point );
	const sea = d2.negate().div( d2.negate().add( radius * radius ).max( 0 ).sqrt().add( radius ) );
	const fade = smoothstep( 78, 122, positionGeometry.xz.length() ).oneMinus();
	const phase = ( seed >>> 0 ) / 4294967296 * Math.PI * 2;

	function wave( dx, dz, wavelength ) {

		const k = 2 * Math.PI / wavelength;
		return point.dot( vec2( dx * k, dz * k ) ).sub( clock.mul( Math.sqrt( 9.81 * k ) ) ).add( phase );

	}

	const a = wave( 0.36, 0.933, 19 );
	const b = wave( - 0.55, 0.835, 10 );
	const c = wave( 0.89, 0.456, 6 );
	const height = sin( a ).mul( 0.19 ).add( sin( b ).mul( 0.079 ) ).add( sin( c ).mul( 0.032 ) );
	const slope = cos( a ).mul( vec2( 0.0226, 0.0586 ) ).add( cos( b ).mul( vec2( - 0.0273, 0.0414 ) ) )
		.add( cos( c ).mul( vec2( 0.0298, 0.0153 ) ) );
	material.positionNode = vec3( point.x, sea.add( height.mul( fade ) ), point.y );

	const p = positionWorld.xz;
	const eye = cameraPosition.sub( positionWorld );
	const view = eye.normalize();
	const coarse = texture( ripples, p.mul( 0.036 ).sub( clock.mul( vec2( 0.009, 0.054 ) ) ) ).rgb.sub( 0.502 );
	const fine = texture( ripples, p.yx.mul( 0.156 ).sub( clock.mul( vec2( 0.049, - 0.023 ) ) ).add( coarse.xy.mul( 0.047 ) ) ).rgb.sub( 0.502 );
	const capillary = texture( ripples, p.mul( 0.57 ).add( clock.mul( vec2( 0.05, - 0.087 ) ) ) ).rg.sub( 0.502 );
	const wind = coarse.xy.mul( 0.35 ).add( fine.yx.mul( 0.24 ) ).add( capillary.mul( 0.14 ) );
	const up = positionWorld.add( vec3( 0, radius, 0 ) ).normalize();
	const tangent = varying( slope.mul( fade ) ).add( wind );
	const normal = up.sub( vec3( tangent.x, 0, tangent.y ) ).normalize();

	// Treat shallow sand and deeper water separately. The sample window
	// fades to open ocean before its wrapped edges enter the image.
	const delta = p.sub( centre ).abs();
	const coast = smoothstep( 110, 140, delta.x.max( delta.y ) ).oneMinus()
		.mul( smoothstep( 450, 850, eye.length() ).oneMinus() );
	const seabed = texture( shore, p.div( width * spacing ).add( 0.5 / width ) ).r.mul( 255 / 12 ).sub( 2 );
	const depth = mix( 20, seabed.add( varying( height.mul( fade ) ) ), coast ).max( 0 );
	const shallows = depth.mul( - 0.23 ).exp();
	const body = mix( vec3( 0.005, 0.047, 0.088 ), vec3( 0.044, 0.36, 0.31 ), shallows );
	const sunUp = smoothstep( - 0.06, 0.21, light.dot( up ) );
	const diffuse = body.mul( normal.dot( light ).max( 0 ).mul( 0.61 ).add( 0.66 ) );

	// The reflected sky is analytic, with a broad aureole and much narrower
	// sun glitter. Mip-filtered gradients keep subpixel waves from sparkling.
	const facing = normal.dot( view ).clamp( 0, 1 );
	const reflection = normal.mul( facing.mul( 2 ) ).sub( view );
	const spec = reflection.dot( light ).clamp( 0, 1 );
	const elevation = reflection.dot( up ).clamp( 0, 1 );
	const horizon = mix( vec3( 0.39, 0.60, 0.77 ), vec3( 1.36, 0.80, 0.43 ), spec.pow( 5 ) );
	const sky = mix( horizon, vec3( 0.045, 0.21, 0.46 ), elevation.sqrt() );
	const fresnel = facing.oneMinus().pow( 5 ).mul( 0.965 ).add( 0.035 );
	const glitter = spec.pow( 1300 ).mul( 10 ).add( spec.pow( 110 ).mul( 0.41 ) );
	const surface = mix( diffuse, sky, fresnel ).add( vec3( 1, 0.78, 0.47 ).mul( glitter ) );

	// Move the breaker towards the beach as time advances. A second
	// irregular strand remains at the waterline when the wave retreats.
	const froth = coarse.z.mul( 0.68 ).add( fine.z.mul( 0.47 ) );
	const breaking = sin( depth.mul( 4.1 ).add( clock.mul( 1.65 ) ).add( froth.mul( 4.4 ) ) );
	const swash = smoothstep( 0.63, 1, breaking ).mul( smoothstep( 0.3, 2.1, depth ).oneMinus() );
	const wash = smoothstep( 0.095, 0.55, depth.add( froth.mul( 0.44 ) ) ).oneMinus();
	const bubbles = smoothstep( - 0.26, 0.11, froth );
	const foam = wash.max( swash.mul( 0.8 ) ).mul( bubbles ).mul( 0.94 );
	material.colorNode = mix( surface, vec3( 0.86, 0.96, 0.95 ), foam ).mul( sunUp.mul( 0.97 ).add( 0.03 ) );

	const ocean = new THREE.Mesh( geometry, material );
	ocean.frustumCulled = false;
	scene.add( ocean );

	function setFade( amount ) {

		ocean.visible = amount > 0;
		material.opacity = amount;

	}

	material.transparent = true;

	function update( x, z, altitude, time ) {

		clock.value = time;
		centre.value.set( x, z );
		if ( altitude < 900 ) updateShore( x, z );

	}

	function dispose() {

		ocean.removeFromParent();
		geometry.dispose();
		material.dispose();
		ripples.dispose();
		shore.dispose();

	}

	return { setFade, update, dispose };

}
