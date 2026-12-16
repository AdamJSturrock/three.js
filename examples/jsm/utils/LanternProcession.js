import * as THREE from 'three/webgpu';
import { smoothstep, uv } from 'three/tsl';
import { AnimationPalette } from '../animation/AnimationPalette.js';
import { GLTFLoader } from '../loaders/GLTFLoader.js';
import { MeshoptSimplifier } from '../libs/meshopt_simplifier.module.js';
import { mergeGeometries } from './BufferGeometryUtils.js';

// The body and visor use the same atlas. Simplify once in the rest pose,
// then bake a single indexed mesh for each step of the shared walk cycle.
function bakePart( mesh ) {

	const { index, attributes } = mesh.geometry;
	const [ indices ] = MeshoptSimplifier.simplify( index.array, attributes.position.array, 3, Math.min( 9000, index.count ), 0.015 );
	const [ remap, count ] = MeshoptSimplifier.compactMesh( indices );
	const source = new Uint32Array( count );
	const uv = new THREE.BufferAttribute( new Float32Array( count * 2 ), 2 );

	for ( let i = 0; i < remap.length; i ++ ) {

		const j = remap[ i ];
		if ( j >= count ) continue;
		source[ j ] = i;
		uv.copyAt( j, attributes.uv, i );

	}

	const point = new THREE.Vector3();
	const geometry = new THREE.BufferGeometry();
	geometry.setIndex( new THREE.BufferAttribute( indices, 1 ) );
	geometry.setAttribute( 'uv', uv );
	const position = new THREE.BufferAttribute( new Float32Array( count * 3 ), 3 );
	geometry.setAttribute( 'position', position );

	return () => {

		for ( let j = 0; j < count; j ++ ) {

			const i = source[ j ];
			point.fromBufferAttribute( attributes.position, i );
			mesh.applyBoneTransform( i, point ).applyMatrix4( mesh.matrixWorld );
			position.setXYZ( j, - point.x, point.y, - point.z );

		}

		return geometry;

	};

}

/**
 * March a torchlit column along the avenue, sharing one draw per pose.
 *
 * @param {Scene} scene - Destination scene.
 * @param {Function} lightSurface - Applies the scene's local lighting.
 * @param {Function} addLight - Registers an emitter and returns its updater.
 * @param {UniformNode} contacts - Foot contact shadow strength.
 * @return {Promise<Object>} Update function and packed XZ positions.
 */
export async function createLanternProcession( scene, lightSurface, addLight, contacts ) {

	const { scene: model, animations } = await new GLTFLoader().loadAsync( 'models/gltf/Soldier.glb' );
	await MeshoptSimplifier.ready;

	const rows = 78;
	const files = 8;
	const poses = 26;
	const clip = THREE.AnimationClip.findByName( animations, 'Walk' );
	const palette = new AnimationPalette( model, clip, poses / clip.duration );
	const person = palette.createInstance();
	const body = person.children[ 0 ];
	const armor = lightSurface( new THREE.MeshStandardNodeMaterial( {
		map: body.material.map, color: 0xc3b8ad, roughness: 0.54, metalness: 0.24
	} ) );

	function batch( geometry, material, count, casts = true ) {

		const mesh = new THREE.InstancedMesh( geometry, material, count );
		mesh.castShadow = mesh.receiveShadow = casts;
		mesh.frustumCulled = false;
		mesh.instanceMatrix.setUsage( THREE.DynamicDrawUsage );
		scene.add( mesh );
		return mesh;

	}

	const parts = person.children.map( bakePart );
	const soldiers = [];
	const hands = [];
	const steps = [];
	const feet = [ 'mixamorigLeftFoot', 'mixamorigRightFoot' ].map( name => body.skeleton.bones.findIndex( bone => bone.name === name ) );
	const handIndex = body.skeleton.bones.findIndex( bone => bone.name === 'mixamorigLeftHand' );

	for ( let i = 0; i < poses; i ++ ) {

		palette.setTime( person, i * clip.duration / poses );
		person.updateMatrixWorld( true );
		const geometry = mergeGeometries( parts.map( bake => bake() ) );
		geometry.computeVertexNormals();
		soldiers.push( batch( geometry, armor, rows * files / poses ) );
		const hand = new THREE.Vector3().setFromMatrixPosition( body.skeleton.bones[ handIndex ].matrixWorld );
		steps.push( feet.map( index => new THREE.Vector3().setFromMatrixPosition( body.skeleton.bones[ index ].matrixWorld ) ) );
		hands.push( hand.multiply( new THREE.Vector3( - 1, 1, - 1 ) ) );

	}

	// The moon covers the whole city. Preserve the small occlusion directly
	// under each boot even when the foot is smaller than a shadow texel.
	const shade = new THREE.MeshBasicNodeMaterial( { color: 0x030414, transparent: true, depthWrite: false } );
	shade.opacityNode = smoothstep( 0, 0.5, uv().sub( 0.5 ).length() ).oneMinus().mul( 0.75 ).mul( contacts );
	const footprints = batch( new THREE.PlaneGeometry( 0.78, 1.06 ).rotateX( - Math.PI / 2 ), shade, rows * files * 2, false );
	const wood = lightSurface( new THREE.MeshStandardNodeMaterial( { color: 0x603320 } ) );
	const brass = lightSurface( new THREE.MeshStandardNodeMaterial( { color: 0xdd943b, metalness: 0.42, roughness: 0.31 } ) );
	const poles = batch( new THREE.CylinderGeometry( 0.032, 0.023, 1.72, 7 ).translate( 0, 0.29, 0 ), wood, rows * 2 );
	const cups = batch( new THREE.CylinderGeometry( 0.14, 0.063, 0.21, 8 ).translate( 0, 1.08, 0 ), brass, rows * 2 );
	// A small cup directly under its own point source projects a huge disc.
	// Keep the visible, shaded fitting and let the actual carrier cast.
	cups.castShadow = poles.castShadow = false;
	const fire = new THREE.MeshBasicNodeMaterial( { color: new THREE.Color( 7, 1.36, 0.08 ) } );
	const flames = batch( new THREE.ConeGeometry( 0.11, 0.43, 7 ).translate( 0, 0.215, 0 ), fire, rows * 2, false );
	const lights = [];

	for ( let i = 0; i < rows * 2; i ++ ) {

		lights.push( addLight( 0, 0, 0, 0xff942f, 17 ) );

	}

	// Gold-edged, fork-tailed standards with the cloth trailing behind the march.
	const masts = batch( new THREE.CylinderGeometry( 0.034, 0.025, 3.6, 7 ).translate( 0, 1.15, 0 ), brass, rows / 3 );
	const banner = new THREE.PlaneGeometry( 1.9, 1.22, 18, 12 );
	const cloth = banner.attributes.position;
	const colors = new THREE.BufferAttribute( new Float32Array( cloth.count * 3 ), 3 );
	const gold = new THREE.Color( 0xfec357 );
	const red = new THREE.Color( 0xb41126 );

	for ( let i = 0; i < cloth.count; i ++ ) {

		const u = banner.attributes.uv.getX( i ), v = banner.attributes.uv.getY( i );
		const y = Math.abs( v - 0.5 );
		cloth.setXYZ( i, u * ( 0.43 + 0.22 * Math.sin( u * 10 - v ) ), 2.79 - v * 1.22 - u * 0.18, - u * 1.9 + u ** 4 * ( 0.5 - y ) );
		const tint = y > 0.44 || Math.abs( Math.abs( u - 0.35 ) + y * 0.65 - 0.16 ) < 0.04 ? gold : red;
		colors.setXYZ( i, tint.r, tint.g, tint.b );

	}

	banner.setAttribute( 'color', colors );
	banner.computeVertexNormals();
	const flags = batch( banner, lightSurface( new THREE.MeshStandardNodeMaterial( { side: THREE.DoubleSide, vertexColors: true } ) ), rows / 3 );

	const matrix = new THREE.Matrix4();
	const written = new Uint16Array( poses );
	const roots = new Float32Array( rows * files * 2 );
	const props = [ footprints, poles, cups, flames, masts, flags ];

	function update( seconds, strength = 1 ) {

		flames.visible = strength > 0;
		fire.color.setRGB( 7, 1.36, 0.08 ).multiplyScalar( strength );

		const tick = Math.round( seconds * poses / clip.duration );
		written.fill( 0 );

		for ( let row = 0; row < rows; row ++ ) {

			const z = THREE.MathUtils.euclideanModulo( row * 4 + seconds * 1.65, 312 ) - 156;

			for ( let file = 0; file < files; file ++ ) {

				const id = row * files + file;
				const pose = THREE.MathUtils.euclideanModulo( tick + id * 7, poses );
				const x = ( file - 3.5 ) * 1.5;
				const depth = z + 0.12 * Math.sin( id * 3.8 );
				roots[ id * 2 ] = x;
				roots[ id * 2 + 1 ] = depth;
				matrix.makeTranslation( x, 0, depth );
				soldiers[ pose ].setMatrixAt( written[ pose ] ++, matrix );

				for ( let k = 0; k < 2; k ++ ) {

					const foot = steps[ pose ][ k ];
					const size = Math.max( 0.2, 1.2 - foot.y * 1.35 );
					matrix.makeScale( size, 1, size ).setPosition( x - foot.x, 0.009, depth - foot.z + 0.065 );
					footprints.setMatrixAt( id * 2 + k, matrix );

				}

				const torch = file === 0 || file === files - 1;
				if ( ! torch && ( row % 3 !== 0 || file !== 3 + row % 2 ) ) continue;
				const hand = hands[ pose ];
				const hx = x + hand.x, hz = depth + hand.z;
				matrix.makeTranslation( hx, hand.y, hz );

				if ( torch ) {

					const i = row * 2 + ( file === 0 ? 0 : 1 );
					poles.setMatrixAt( i, matrix );
					cups.setMatrixAt( i, matrix );
					const pulse = Math.sin( seconds * 14 + i * 4.2 ) + 0.54 * Math.sin( seconds * 28.3 + i );
					const height = hand.y + 1.17;
					matrix.makeScale( 1, 1 + 0.24 * pulse, 1 );
					matrix.elements[ 6 ] = - 0.4 + 0.23 * pulse;
					matrix.setPosition( hx, height, hz );
					flames.setMatrixAt( i, matrix );
					lights[ i ]( hx, height + 0.10, hz - 0.04, ( 17 + 2.3 * pulse ) * strength );

				} else {

					masts.setMatrixAt( row / 3, matrix );
					matrix.makeRotationY( 0.12 * Math.sin( seconds * 3 + row ) ).setPosition( hx, hand.y, hz );
					flags.setMatrixAt( row / 3, matrix );

				}

			}

		}

		for ( const mesh of soldiers ) mesh.instanceMatrix.needsUpdate = true;
		for ( const mesh of props ) mesh.instanceMatrix.needsUpdate = true;

	}

	update( 0 );
	return { update, roots };

}
