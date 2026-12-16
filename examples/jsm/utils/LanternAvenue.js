import {
	BoxGeometry, ConeGeometry, CylinderGeometry, DataTexture, IcosahedronGeometry,
	InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
	Object3D, PlaneGeometry, RepeatWrapping, SphereGeometry, TorusGeometry
} from 'three/webgpu';

// A tile of staggered, bevelled setts. Bake their tangent normals once, so
// the tiny edges filter away in the distance instead of aliasing at night.
function paving( material ) {

	const side = 512;
	const albedo = new Uint8Array( side * side * 4 );
	const normals = new Uint8Array( side * side * 4 );

	for ( let y = 0; y < side; y ++ ) {

		const row = y >> 5;

		for ( let x = 0; x < side; x ++ ) {

			const col = ( x + ( row % 2 ) * 32 ) % side;
			const u = ( col % 64 ) - 31.5;
			const v = ( y % 32 ) - 15.5;
			const n = Math.sin( ( col >> 6 ) * 83 + row * 317 );
			const grit = Math.sin( ( x + y * 311 ) * 17.3 ) * Math.sin( x * y * 6.23 );
			const dx = Math.max( Math.abs( u ) - 26 + grit, 0 );
			const dy = Math.max( Math.abs( v ) - 10 + grit, 0 );
			const edge = Math.hypot( dx, dy );
			const shade = ( 200 + n * 28 + grit * 22 ) * ( edge > 5 ? 0.28 : 1 - edge * 0.09 );
			const i = ( x + y * side ) * 4;
			albedo[ i ] = shade;
			albedo[ i + 1 ] = shade;
			albedo[ i + 2 ] = shade;
			albedo[ i + 3 ] = 255;

			const k = 125 / Math.sqrt( dx * dx + dy * dy + 8 );
			normals[ i ] = 128 + Math.sign( u ) * dx * k + n * 4;
			normals[ i + 1 ] = 128 + Math.sign( v ) * dy * k + grit * 6;
			normals[ i + 2 ] = 128 + Math.sqrt( 8 ) * k;
			normals[ i + 3 ] = 255;

		}

	}

	function tile( data ) {

		const map = new DataTexture( data, side, side );
		map.repeat.set( 224, 168 );
		map.wrapS = map.wrapT = RepeatWrapping;
		map.minFilter = LinearMipmapLinearFilter;
		map.magFilter = LinearFilter;
		map.generateMipmaps = true;
		map.anisotropy = 4;
		map.needsUpdate = true;
		return map;

	}

	material.map = tile( albedo );
	material.normalMap = tile( normals );

}

/**
 * Build the paved procession route, cathedral and fountain, leaving a
 * sixteen-metre clear corridor through the centre of the district.
 *
 * @param {Scene} scene - Destination scene.
 * @param {Function} surface - Lit material factory accepting color, roughness and metalness.
 * @param {Function} addLight - Receives (x, y, z, color, intensity) for each emitter.
 * @return {DataTexture} Paving normals for wet reflections.
 */
function createLanternAvenue( scene, surface, addLight ) {

	const pi = Math.PI;
	const box = new BoxGeometry();
	const round = new CylinderGeometry( 1, 1, 1, 12 );
	const point = new ConeGeometry( 1, 1, 8 );
	const jewel = new IcosahedronGeometry( 1 );
	const ball = new SphereGeometry( 1, 12, 8 );
	const torus = new TorusGeometry( 1, 0.055, 5, 40 );
	const stone = surface( 0x827a73 );
	const trim = surface( 0xc6afa0 );
	const slate = surface( 0x263041, 0.4 );
	const brass = surface( 0xe3a74c, 0.31, 0.58 );
	const lampBase = surface( 0xe3a74c, 0.31, 0.58 );
	const iron = surface( 0x26242b, 0.43, 0.5 );
	const silk = surface( 0x991524 );
	const pine = surface( 0x113532 );
	const gold = new MeshBasicMaterial( { color: 0xffad45 } );
	gold.color.multiplyScalar( 2.7 );
	const ruby = new MeshBasicMaterial( { color: 0xdf4215 } );
	const azure = new MeshBasicMaterial( { color: 0x5cd8ff } );
	const batches = new Map();
	const stamp = new Object3D();

	function place( geometry, material, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0 ) {

		const key = geometry.id + ':' + material.id;
		if ( ! batches.has( key ) ) batches.set( key, { geometry, material, matrices: [] } );

		stamp.position.set( x, y, z );
		stamp.rotation.set( rx, ry, rz );
		stamp.scale.set( w, h, d );
		stamp.updateMatrix();
		batches.get( key ).matrices.push( stamp.matrix.clone() );

	}

	const road = surface( 0x6b717e, 0.39, 0.06 );
	paving( road );
	const ground = new Mesh( new PlaneGeometry( 1120, 840 ), road );
	ground.rotation.x = - pi / 2;
	ground.receiveShadow = true;
	scene.add( ground );

	// Paired processional lamps, enamelled banners and a diamond of brass.
	for ( const side of [ - 1, 1 ] ) {

		place( box, stone, side * 10, 0.05, 0, 3.8, 0.1, 332 );
		place( box, trim, side * 8.25, 0.1, 0, 0.32, 0.2, 332 );
		place( box, brass, side * 8.56, 0.11, 0, 0.06, 0.03, 332 );

		for ( let z = - 156; z <= 156; z += 12 ) {

			if ( z === 0 ) continue;

			const x = side * 9.8;
			place( box, stone, x, 0.4, z, 0.86, 0.62, 0.86 );
			place( round, iron, x, 0.94, z, 0.32, 0.66, 0.32 );
			place( round, iron, x, 3.2, z, 0.1, 4.6, 0.1 );
			place( round, brass, x, 1.28, z, 0.24, 0.12, 0.24 );
			place( point, brass, x, 5.8, z, 0.16, 0.77, 0.16 );
			place( box, brass, x, 5.22, z, 2.5, 0.09, 0.09 );

			const lampX = x - side;
			place( round, iron, lampX, 4.92, z, 0.032, 0.58, 0.032 );
			place( point, iron, lampX, 4.72, z, 0.46, 0.35, 0.46 );
			place( round, gold, lampX, 4.13, z, 0.28, 0.83, 0.28 );
			place( round, lampBase, lampX, 3.7, z, 0.38, 0.09, 0.38 );
			addLight( lampX, 4.1, z, 0xffab51, 14 );
			addLight( lampX, 2.1, z, 0xff8229, 5 );

			const flagX = x + side * 0.71;
			place( box, silk, flagX, 3.63, z, 1.03, 3.11, 0.045 );
			place( box, silk, flagX, 2.09, z, 0.73, 0.73, 0.04, 0, 0, pi / 4 );
			place( box, brass, flagX, 3.7, z, 0.49, 0.49, 0.058, 0, 0, pi / 4 );
			place( box, ruby, flagX, 3.7, z, 0.29, 0.29, 0.061, 0, 0, pi / 4 );
			place( box, brass, flagX, 3.7, z, 0.045, 2.14, 0.055 );

			// Tiers of evergreen boughs dotted with small festival lights.
			const treeX = side * 10.85;
			for ( let i = 0; i < 4; i ++ ) {

				const r = 1.28 - i * 0.24;
				place( point, pine, treeX, i * 0.79 + 1.47, z + 4, r, 2.6, r );
				for ( let j = 0; j < 6; j ++ ) {

					const a = i + j * pi / 3;
					const bx = treeX + Math.sin( a ) * r * 0.9;
					const bz = z + 4 + Math.cos( a ) * r * 0.9;
					place( jewel, j % 2 ? ruby : gold, bx, i * 0.79 + 0.46, bz, 0.062, 0.062, 0.062 );

				}

			}

			addLight( treeX, 2.6, z + 4, 0xff5733, 6 );

		}

	}

	function lancet( x, y, z, height, width ) {

		place( box, slate, x, y, z, 0.19, height + 0.32, width + 0.27 );
		place( box, gold, x - 0.12, y, z, 0.09, height, width );
		place( box, gold, x - 0.12, y + height / 2, z, 0.09, width * 0.7, width * 0.7, pi / 4 );
		place( box, iron, x - 0.18, y, z, 0.05, height + width, 0.08 );
		place( box, iron, x - 0.18, y, z, 0.05, 0.09, width );

	}

	function spire( x, y, z, r, h ) {

		place( point, slate, x, y + h / 2, z, r, h, r );
		place( round, brass, x, y, z, r, 0.19, r );
		place( ball, brass, x, y + h, z, 0.22, 0.22, 0.22 );
		place( point, brass, x, y + h + 0.5, z, 0.1, 1.52, 0.1 );

	}

	// West-facing cathedral. A rosette of amber panes and twelve ruby petals.
	place( box, stone, 25, 8.9, 0, 22, 17.8, 14 );
	place( box, slate, 25, 17.7, 0, 22.5, 10.4, 10.4, pi / 4 );
	place( box, stone, 14.1, 17.65, 0, 0.58, 10, 10, pi / 4 );
	place( box, brass, 25, 25.06, 0, 22.45, 0.19, 0.19 );
	for ( let i = 0; i < 5; i ++ ) {

		place( box, trim, 14, 0.18 * i + 0.09, 0, 5.6 - i * 0.84, 0.18, 11 - i * 0.35 );

	}

	place( box, iron, 13.8, 3.6, 0, 0.51, 5.4, 5 );
	place( round, iron, 13.8, 6.3, 0, 2.5, 0.51, 2.5, 0, 0, pi / 2 );
	place( torus, brass, 13.49, 6.3, 0, 2.58, 2.58, 2.58, 0, pi / 2 );
	place( box, gold, 13.5, 4.85, 0, 0.11, 7.8, 0.095 );
	place( round, gold, 13.68, 13.65, 0, 3.57, 0.39, 3.57, 0, 0, pi / 2 );
	place( torus, trim, 13.32, 13.65, 0, 3.63, 3.63, 3.63, 0, pi / 2 );
	place( torus, brass, 13.33, 13.65, 0, 1.42, 1.42, 1.42, 0, pi / 2 );

	for ( let i = 0; i < 12; i ++ ) {

		const a = i * pi / 6;
		place( box, iron, 13.38, 13.65 + Math.cos( a ) * 1.8, Math.sin( a ) * 1.8, 0.14, 3.65, 0.165, a );
		place( ball, ruby, 13.44, 13.65 + Math.cos( a + pi / 12 ) * 2.42, Math.sin( a + pi / 12 ) * 2.42, 0.11, 0.88, 0.36, a + pi / 12 );

	}

	addLight( 13, 13.65, 0, 0xff9633, 14 );

	for ( const sign of [ - 1, 1 ] ) {

		const z = sign * 9;

		for ( let j = 0; j < 3; j ++ ) {

			const y = 4.45 + j * 8.9;
			place( box, stone, 17, y, z, 6.1, 8.89, 5.55 );
			place( box, trim, 17, y + 4.35, z, 6.63, 0.53, 6.08 );
			place( box, brass, 17, y + 4.72, z, 6.39, 0.14, 5.93 );
			for ( const offset of [ - 1, 0, 1 ] ) lancet( 13.91, y, z + offset * 1.22, 4.6, 0.64 );
			addLight( 13.3, y, z, 0xffb745, 14 );

			for ( const dx of [ - 1, 1 ] ) {

				place( box, trim, 17 + dx * 2.85, y, z + sign * 2.61, 0.89, 8.89, 0.89 );
				place( box, gold, 17 + dx * 1.1, y, z + sign * 2.78, 0.7, 3.67, 0.17 );

			}

		}

		spire( 17, 26.9, z, 3.94, 14 );
		for ( const sx of [ - 1, 1 ] ) {

			for ( const sz of [ - 1, 1 ] ) {

				spire( 17 + sx * 2.7, 26.9, z + sz * 2.47, 0.87, 5.7 );

			}

		}

		for ( let x = 21; x <= 35; x += 3.5 ) {

			place( box, trim, x, 8.9, sign * 7.35, 0.82, 17.8, 1.34 );
			place( box, gold, x + 1.66, 11, sign * 7, 1.36, 7, 0.21 );
			place( box, iron, x + 1.66, 11, sign * 7.2, 0.13, 7.1, 0.21 );
			place( box, stone, x, 6.5, sign * 10, 0.72, 13, 0.82 );
			place( box, trim, x, 13.1, sign * 8.62, 0.69, 4.4, 0.56, sign * 0.94 );
			spire( x, 13, sign * 10, 0.74, 2.68 );
			addLight( x, 3, sign * 8.8, 0xff9230, 13 );

		}

		for ( const offset of [ 3.65, 5.2 ] ) {

			place( round, trim, 13.35, 5.7, offset * sign, 0.36, 11.4, 0.36 );
			spire( 13.35, 11.4, offset * sign, 0.55, 2.8 );
			addLight( 12.9, 3, offset * sign, 0xff8d32, 13 );

		}

	}

	// A cool, tiered fountain across the square.
	for ( let i = 0; i < 3; i ++ ) {

		const r = 6 - i * 2.25;
		const y = i * 2.6 + 0.42;
		place( round, stone, - 25, y, 0, r, 0.73, r );
		place( round, azure, - 25, y + 0.38, 0, r * 0.95, 0.06, r * 0.95 );
		place( torus, brass, - 25, y + 0.42, 0, r, r, r, pi / 2 );
		place( round, trim, - 25, y + 1.6, 0, r * 0.24, 2.6, r * 0.24 );

		for ( let j = 0; j < 12; j ++ ) {

			const a = j * pi / 6;
			const x = - 25 + Math.sin( a ) * r;
			const z = Math.cos( a ) * r;
			if ( i > 0 ) place( round, azure, x, y - 0.9, z, 0.04, 2.6, 0.04 );
			addLight( x, y + 0.64, z, 0x44bfff, 8 );

		}

	}

	place( jewel, brass, - 25, 9.27, 0, 1.55, 2.8, 1.55 );
	place( torus, azure, - 25, 9.27, 0, 2.36, 2.36, 2.36, 0, pi / 2 );
	addLight( - 25, 9.27, 0, 0x54d8ff, 14 );

	// Layered ridges behind the roofs, with a lower saddle under the moon.
	const rock = surface( 0x273450 );
	for ( let layer = 0; layer < 3; layer ++ ) {

		const ridge = new PlaneGeometry( 1, 1, 768, 12 );
		const vertex = ridge.attributes.position;
		for ( let i = 0; i < vertex.count; i ++ ) {

			const t = ( vertex.getX( i ) + 0.5 ) * 2 * pi;
			const h = 0.5 - vertex.getY( i );
			const phase = t + 5.2 * layer;
			const jagged = 9 * Math.cos( 18 * phase ) + 5 * Math.cos( phase * 45 ) + 3 * Math.sin( 101 * phase ) + 2 * Math.cos( 207 * phase );
			const height = 48 + 24 * layer + 22 * Math.sin( 7 * phase ) + 14 * Math.cos( 13 * phase ) + jagged;
			const slope = Math.cos( 22 * phase + h * 3 ) * 14 + Math.sin( 89 * phase - h * 2 ) * 5;
			const r = 380 + 70 * layer - 80 * ( 1 - h ) + slope;
			vertex.setXYZ( i, Math.sin( t ) * ( r + 80 ), - 15 + height * h, Math.cos( t ) * r );

		}

		ridge.computeVertexNormals();
		scene.add( new Mesh( ridge, rock ) );

	}

	for ( const { geometry, material, matrices } of batches.values() ) {

		const mesh = new InstancedMesh( geometry, material, matrices.length );
		for ( let i = 0; i < matrices.length; i ++ ) mesh.setMatrixAt( i, matrices[ i ] );
		mesh.receiveShadow = ! material.isMeshBasicMaterial;
		mesh.castShadow = mesh.receiveShadow && material !== lampBase;
		scene.add( mesh );

	}

	return road.normalMap;

}

export { createLanternAvenue };
