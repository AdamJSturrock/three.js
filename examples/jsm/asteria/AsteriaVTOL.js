import * as THREE from 'three/webgpu';
import { cos, normalView, positionViewDirection, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';

// Local metres, relative to the landing skids. Each engine pod carries
// two lift fans, clear of the retracting rear struts at Z = 3.14.
export function createVTOL( group ) {

	const mounts = [[ - 2.39, 0.16 ], [ 2.39, 0.16 ], [ - 2.39, 4.92 ], [ 2.39, 4.92 ]];
	const root = new THREE.Group();
	root.name = 'Vertical lift';
	group.add( root );

	const frame = new THREE.Object3D();
	function batch( name, geometry, material, count = 4 ) {

		const mesh = new THREE.InstancedMesh( geometry, material, count );
		mesh.name = name;
		mesh.frustumCulled = false;
		root.add( mesh );
		return mesh;

	}

	// Recessed throat, ceramic lip, cooling fins and the pod fairing.
	const profile = [
		[ 0, 0.615, 0x0c1621 ], [ 0.28, 0.615, 0x273641 ],
		[ 0.33, 0.49, 0xb1c3cc ], [ 0.393, 0.49, 0x657d8e ],
		[ 0.405, 0.55, 0x101b27 ], [ 0.39, 0.59, 0x137a83 ],
		[ 0.40, 0.635, 0x273641 ], [ 0.444, 0.67, 0x657d8e ],
		[ 0.45, 0.71, 0x101b27 ], [ 0.43, 0.75, 0x657d8e ],
		[ 0.47, 0.79, 0x273641 ], [ 0.54, 1.19, 0x273641 ]
	];
	const positions = [], colors = [];
	const color = new THREE.Color();
	for ( let j = 0; j < profile.length - 1; j ++ ) {

		const [ inner, low, tint ] = profile[ j ];
		const [ outer, high ] = profile[ j + 1 ];
		color.set( tint );

		for ( let i = 0; i < 24; i ++ ) {

			const a = i * Math.PI / 12, b = ( i + 1 ) * Math.PI / 12;
			const p = [ inner * Math.cos( a ), low, inner * Math.sin( a ) ];
			const q = [ outer * Math.cos( a ), high, outer * Math.sin( a ) ];
			const r = [ outer * Math.cos( b ), high, outer * Math.sin( b ) ];
			const s = [ inner * Math.cos( b ), low, inner * Math.sin( b ) ];
			positions.push( ...p, ...q, ...r, ...p, ...r, ...s );
			for ( let k = 0; k < 6; k ++ ) colors.push( color.r, color.g, color.b );

		}

	}

	const shell = new THREE.BufferGeometry();
	shell.setAttribute( 'position', new THREE.Float32BufferAttribute( positions, 3 ) );
	shell.setAttribute( 'color', new THREE.Float32BufferAttribute( colors, 3 ) );
	shell.computeVertexNormals();
	const housing = batch( 'Lift nozzles', shell, new THREE.MeshStandardMaterial( {
		vertexColors: true, roughness: 0.41, metalness: 0.54
	} ) );
	housing.castShadow = housing.receiveShadow = true;

	const glow = batch( 'Lift cores', new THREE.CircleGeometry( 0.296, 24 ).rotateX( Math.PI / 2 ),
		new THREE.MeshBasicMaterial( { color: 0x92faff } ) );

	for ( let i = 0; i < mounts.length; i ++ ) {

		const [ x, z ] = mounts[ i ];
		housing.setMatrixAt( i, frame.matrix.makeTranslation( x, 0, z ) );
		glow.setMatrixAt( i, frame.matrix.makeTranslation( x, 0.55, z ) );

	}

	const clock = uniform( 0 );
	const intensity = uniform( 0 );
	const plasma = new THREE.MeshBasicNodeMaterial( {
		transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
	} );
	const t = uv().y.oneMinus();
	const angle = uv().x.mul( 2 * Math.PI );
	const edge = normalView.dot( positionViewDirection ).abs();
	const face = smoothstep( 0.08, 0.98, edge );
	const streak = sin( angle.mul( 7 ).add( t.mul( 9 ) ).sub( clock.mul( 16 ) ) );
	const pulse = cos( t.mul( 21 ).sub( clock.mul( 24 ) ).add( streak ) ).mul( 0.14 ).add( 1 );
	const feather = smoothstep( 0.03, 1, t.add( streak.mul( 0.055 ) ) ).oneMinus();
	const core = face.pow( 4 ).mul( smoothstep( 0, 0.51, t ).oneMinus() );
	const blue = vec3( 0.026, 0.32, 1.18 ).mul( face ).mul( pulse );
	const cyan = vec3( 0.18, 1.3, 1.74 ).mul( face.pow( 2 ) ).mul( feather );
	plasma.colorNode = blue.add( cyan ).add( vec3( 3.4, 3.3, 3 ).mul( core ) ).mul( feather ).mul( intensity );
	const cone = new THREE.CylinderGeometry( 0.38, 0.025, 1, 28, 1, true ).translate( 0, - 0.5, 0 );
	const jets = batch( 'Lift plumes', cone, plasma );

	// Each rotor sends a train of low, tumbling puffs outwards. Their
	// footprints break up near the rim and fade before the phase wraps.
	const mist = new THREE.MeshBasicNodeMaterial( {
		transparent: true, depthWrite: false, side: THREE.DoubleSide
	} );
	mist.forceSinglePass = true;
	const p = uv().sub( 0.5 ).mul( 2 );
	const curl = sin( p.x.mul( 9 ).add( clock.mul( 2 ) ) ).mul( cos( p.y.mul( 11 ).sub( clock.mul( 3 ) ) ) );
	const radius = p.length().add( curl.mul( 0.122 ) );
	const opacity = uniform( 0 );
	mist.opacityNode = opacity.mul( smoothstep( 0.02, 0.94, radius ).oneMinus() );
	const wash = batch( 'Ground wash', new THREE.PlaneGeometry( 2, 2 ), mist, 36 );
	const sand = new THREE.Color( 0xdab58c ), spray = new THREE.Color( 0xc2ecfa );
	const ground = new THREE.Quaternion();
	const forward = new THREE.Vector3();
	const up = new THREE.Vector3( 0, 1, 0 );
	let level = 0, haze = 0;
	jets.visible = glow.visible = wash.visible = false;

	function update( dt, { time, altitude, power, wet } ) {

		const throttle = THREE.MathUtils.clamp( power, 0, 1 ) * THREE.MathUtils.smoothstep( altitude, 0, 0.16 );
		level = THREE.MathUtils.damp( level, throttle, 12, dt );
		const contact = 1 - THREE.MathUtils.smoothstep( altitude, 1, 8 );
		haze = THREE.MathUtils.damp( haze, contact * level, 6, dt );
		glow.visible = jets.visible = level > 0.004;
		wash.visible = haze > 0.008 && contact > 0;
		if ( ! jets.visible && ! wash.visible ) return;

		clock.value = time;
		intensity.value = level;
		glow.material.color.setRGB( 2.3 * level, 4.6 * level, 5.3 * level );

		if ( jets.visible ) {

			for ( let i = 0; i < mounts.length; i ++ ) {

				const [ x, z ] = mounts[ i ];
				const pulse = 1 + 0.062 * Math.sin( 24 * time + i ) + 0.039 * Math.cos( 41 * time + 4 * i );
				const length = Math.min( ( 0.38 + level * 3.75 ) * pulse, Math.max( 0.2, altitude + 0.68 ) );
				const width = 0.55 + 0.82 * level * pulse;
				frame.matrix.makeScale( width, length, width ).setPosition( x, 0.50, z );
				jets.setMatrixAt( i, frame.matrix );

			}

			jets.instanceMatrix.needsUpdate = true;

		}

		if ( ! wash.visible ) return;

		// Keep the ground effect level even when the pilot banks.
		group.getWorldQuaternion( ground );
		forward.set( 0, 0, 1 ).applyQuaternion( ground );
		ground.invert();
		wash.quaternion.setFromAxisAngle( up, Math.atan2( forward.x, forward.z ) ).premultiply( ground );
		wash.position.set( 0, - altitude, 0 ).applyQuaternion( ground );
		mist.color.copy( wet ? spray : sand );
		opacity.value = haze * contact * ( wet ? 0.38 : 0.23 );

		for ( let i = 0; i < wash.count; i ++ ) {

			const [ x, z ] = mounts[ i % 4 ];
			const age = THREE.MathUtils.euclideanModulo( time * ( 0.89 + 0.071 * ( i % 5 ) ) + i * 0.618, 1 );
			const a = i * 2.399 + 0.24 * time;
			const r = 0.28 + age * ( 2.5 + altitude * 0.24 );
			const size = 0.001 + ( 0.52 + age * 1.45 ) * Math.sin( age * Math.PI );
			frame.position.set( x + Math.sin( a ) * r, 0.12 + age * age * 0.52, z + Math.cos( a ) * r );
			frame.rotation.set( - 1.2 + age * 0.66, a, Math.sin( i ) * 0.22, 'YXZ' );
			frame.scale.set( size, size * 0.55, 1 );
			frame.updateMatrix();
			wash.setMatrixAt( i, frame.matrix );

		}

		wash.instanceMatrix.needsUpdate = true;

	}

	function dispose() {

		root.removeFromParent();
		for ( const mesh of root.children ) {

			mesh.geometry.dispose();
			mesh.material.dispose();
			mesh.dispose();

		}

	}

	return { update, dispose };

}
