import { CustomBlending, OneMinusSrcColorFactor, ZeroFactor, InstancedBufferAttribute, MathUtils, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { abs, instancedBufferAttribute, mix, positionLocal, smoothstep, uv, varying, vec2, vec3, vec4 } from 'three/tsl';

// A bounded ground-only approximation for the unshadowed part of the
// street lighting. Keep opposed lights in separate lobes: averaging every
// incident direction would erase both shadows between two equal lamps.
function createLanternShadows( scene, count, points, colors, sourceCount, radius, intensityAt ) {

	const capacity = count * 4;
	const axes = new InstancedBufferAttribute( new Float32Array( capacity * 3 ), 3 );
	const masks = new InstancedBufferAttribute( new Float32Array( capacity * 3 ), 3 );
	const origins = new InstancedBufferAttribute( new Float32Array( capacity * 2 ), 2 );
	const axis = instancedBufferAttribute( axes );
	const origin = instancedBufferAttribute( origins );
	const along = positionLocal.y.add( 0.5 );
	const across = vec2( axis.y.negate(), axis.x );
	const ground = origin.add( axis.xy.mul( along.mul( axis.z ).sub( 0.08 ) ) ).add( across.mul( positionLocal.x.mul( 1.52 ) ) );
	// Remove the estimated contribution per colour channel. Blocking a
	// warm torch leaves cool moonlight and the opposite lamps in place.
	const material = new MeshBasicNodeMaterial( {
		transparent: true, depthWrite: false, fog: false, toneMapped: false,
		blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcColorFactor
	} );
	material.positionNode = vec3( ground.x, 0.012, ground.y );

	// The silhouette is narrow near the legs and wider at the shoulders.
	// Increase the penumbra and reduce contrast away from the contact.
	const t = uv().y;
	const waist = smoothstep( 0.06, 0.57, t );
	const width = mix( 0.13, 0.28, waist ).sub( smoothstep( 0.65, 0.92, t ).mul( 0.14 ) );
	const softness = t.mul( 0.285 ).add( 0.06 );
	const side = abs( uv().x.sub( 0.5 ) ).mul( 1.52 );
	const profile = smoothstep( width.sub( softness ), width.add( softness ), side ).oneMinus();
	const fade = smoothstep( 0, 0.09, t ).mul( smoothstep( 0.43, 1, t ).oneMinus() );
	material.colorNode = vec4( varying( instancedBufferAttribute( masks ) ).mul( profile ).mul( fade ), 0 );
	const mesh = new Mesh( new PlaneGeometry(), material );
	mesh.name = 'Lantern City / Directional shadows';
	mesh.frustumCulled = false;
	mesh.renderOrder = 1;
	scene.add( mesh );

	// The avenue is long and narrow. Only search the three adjacent
	// eight-metre strips. Rooftop fireflies and windows never enter the list.
	const heads = new Int32Array( 48 );
	const links = new Int32Array( sourceCount );
	const mapped = new Float32Array( sourceCount );
	const sum = new Float32Array( 28 );
	const energy = new Float32Array( sourceCount );
	const maxSq = radius * radius;

	function add( slot, dx, dz, reach, strength, j ) {

		const w = strength * ( colors[ j ] * 0.2126 + colors[ j + 1 ] * 0.7152 + colors[ j + 2 ] * 0.0722 );

		sum[ slot ] += dx * w;
		sum[ slot + 1 ] += dz * w;
		sum[ slot + 2 ] += reach * w;
		sum[ slot + 3 ] += w;
		sum[ slot + 4 ] += strength * colors[ j ];
		sum[ slot + 5 ] += strength * colors[ j + 1 ];
		sum[ slot + 6 ] += strength * colors[ j + 2 ];

	}

	return function update( camera, soldiers, active, enabled ) {

		mesh.count = 0;
		mesh.visible = false;
		if ( ! enabled || Math.abs( camera.y ) > 56 || Math.abs( camera.x ) > 64 ) return 0;

		heads.fill( - 1 );
		mapped.fill( 0 );
		for ( const light of active ) {

			if ( light.shadow && light.index < sourceCount ) mapped[ light.index ] = light.weight;

		}

		for ( let i = 0; i < sourceCount; i ++ ) {

			const band = 24 + Math.floor( points[ i * 4 + 2 ] / 8 );
			if ( band < 0 || band >= heads.length ) continue;
			energy[ i ] = intensityAt( i );
			links[ i ] = heads[ band ];
			heads[ band ] = i;

		}

		for ( let s = 0; s < soldiers.length; s += 2 ) {

			const x = soldiers[ s ], z = soldiers[ s + 1 ];
			const distanceSq = ( camera.x - x ) ** 2 + camera.y ** 2 + ( camera.z - z ) ** 2;
			if ( distanceSq >= 56 * 56 ) continue;
			const fade = 1 - MathUtils.smoothstep( distanceSq, 20 * 20, 56 * 56 );
			const band = 24 + Math.floor( z / 8 );
			sum.fill( 0 );
			// Estimate the unoccluded sky and moon contribution on paving.
			let red = 0.48, green = 0.68, blue = 1.15;

			for ( let b = band - 1; b <= band + 1; b ++ ) {

				for ( let i = heads[ b ]; i >= 0; i = links[ i ] ) {

					const j = 4 * i;
					const dx = x - points[ j ], dz = z - points[ j + 2 ];
					const d2 = dx * dx + dz * dz;
					const height = points[ j + 1 ];
					const r2 = d2 + height * height;
					if ( r2 >= maxSq || d2 < 0.0001 || height < 0.1 ) continue;
					// Match the point shader's inverse square and smooth range
					// window. Project onto horizontal paving using N dot L.
					const incidence = height / Math.sqrt( r2 );
					const strength = energy[ i ] * incidence * ( 1 - ( r2 / maxSq ) ** 2 ) ** 2 / Math.max( r2, 0.01 );
					red += strength * colors[ j ];
					green += strength * colors[ j + 1 ];
					blue += strength * colors[ j + 2 ];
					// Cross-fade this emitter out as a cubemap takes ownership.
					const weight = strength * ( 1 - mapped[ i ] );
					const d = Math.sqrt( d2 );
					const reach = Math.min( 3.4, Math.sqrt( maxSq - height * height ) - d, 1.68 * d / Math.max( 0.35, height - 1.68 ) );
					const nx = dx / d, nz = dz / d;
					// Squared direction cosines partition energy continuously.
					add( dx > 0 ? 0 : 7, nx, nz, reach, weight * nx * nx, j );
					add( dz > 0 ? 14 : 21, nx, nz, reach, weight * nz * nz, j );

				}

			}

			for ( let k = 0; k < sum.length; k += 7 ) {

				const weight = sum[ k + 3 ];
				if ( weight * fade < 0.002 ) continue;
				const gain = 0.91 * fade;
				masks.setXYZ( mesh.count, gain * sum[ k + 4 ] / red, gain * sum[ k + 5 ] / green, gain * sum[ k + 6 ] / blue );
				const inv = 1 / Math.max( 0.00001, Math.hypot( sum[ k ], sum[ k + 1 ] ) );
				origins.setXY( mesh.count, x, z );
				axes.setXYZ( mesh.count ++, sum[ k ] * inv, sum[ k + 1 ] * inv, Math.max( 0.36, sum[ k + 2 ] / weight ) );

			}

		}

		if ( mesh.count > 0 ) {

			masks.needsUpdate = axes.needsUpdate = origins.needsUpdate = true;
			mesh.visible = true;

		}

		return mesh.count;

	};

}

export { createLanternShadows };
