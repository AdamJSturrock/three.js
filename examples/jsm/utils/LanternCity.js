import {
	BoxGeometry, BufferGeometry, Color, ConeGeometry, DoubleSide, Float32BufferAttribute,
	InstancedMesh, MeshBasicNodeMaterial, Object3D, PlaneGeometry
} from 'three/webgpu';

// A steep ridge runs along X, putting the carved gable end on the avenue.
function gable() {

	const geometry = new BufferGeometry();
	const points = [
		- 0.5, 0, - 0.5, - 0.5, 0, 0.5, - 0.5, 1, 0,
		0.5, 0, - 0.5, 0.5, 0, 0.5, 0.5, 1, 0
	];
	const vertices = [];
	for ( const i of [ 0, 1, 2, 3, 5, 4, 0, 2, 5, 0, 5, 3, 1, 4, 5, 1, 5, 2, 0, 3, 4, 0, 4, 1 ] ) {

		vertices.push( points[ 3 * i ], points[ 3 * i + 1 ], points[ 3 * i + 2 ] );

	}

	geometry.setAttribute( 'position', new Float32BufferAttribute( vertices, 3 ) );
	geometry.computeVertexNormals();
	return geometry;

}

/**
 * Populate a 520 by 340 district with gabled houses, market streets and steeples.
 * The main avenue follows X = 0. Leave the plaza around the origin vacant.
 *
 * @param {Scene} scene - Destination scene.
 * @param {Function} surface - Lit material factory, accepting color, roughness and metalness.
 * @param {Function} addLight - Receives (x, y, z, color, intensity) for each emitter.
 * @return {InstancedMesh} All illuminated panes, for independent visibility comparisons.
 */
export function createLanternCity( scene, surface, addLight ) {

	const walls = [ 0xa77759, 0xa49b87, 0x987960, 0x996a54, 0xccac7d, 0xa3a19b, 0x826859 ];
	const slate = [ 0x334660, 0x233453, 0x475472, 0x293b54, 0x36526b ];
	const glass = [ 0xff983d, 0xffbc58, 0xffd777, 0xffab52, 0xffe0a4, 0xffb16c ];
	const stone = 0x796b61;
	const oak = 0x412c28;
	const gilt = 0xd3984e;

	let seed = 3476;
	const random = () => {

		seed = ( Math.imul( seed, 1664525 ) + 1013904223 ) >>> 0;
		return seed / 4294967296;

	};

	const pick = palette => palette[ Math.floor( random() * palette.length ) ];

	// Record compact transforms, then allocate each batch at its exact final size.
	const boxes = [], roofs = [], spires = [], panes = [];
	function box( x, y, z, w, h, d, color, tilt = 0 ) {

		boxes.push( x, y, z, w, h, d, color, tilt, 0 );

	}

	function roof( x, y, z, w, h, d, color ) {

		roofs.push( x, y, z, w, h, d, color, 0, 0 );

	}

	function steeple( x, y, z, size, color ) {

		const h = size * 1.3;
		box( x, y + h / 2, z, size, h, size, stone );
		box( x, y + h, z, size + 0.42, 0.42, size + 0.42, oak );
		spires.push( x, y + h + size, z, size * 1.55, size * 2, size * 1.55, color, 0, Math.PI / 8 );
		box( x, y + h + size * 2, z, 0.12, 1.36, 0.12, gilt );

		for ( const sign of [ - 1, 1 ] ) {

			const top = y + h - 1.22;
			const offset = sign * ( size * 0.5 + 0.02 );
			panes.push( x + offset, top, z, 0.6, 1.5, 1, 0xffd582, 0, sign * Math.PI / 2 );
			panes.push( x, top, z + offset, 0.6, 1.5, 1, 0xffd582, 0, sign === 1 ? 0 : Math.PI );
			addLight( x + offset + sign * 0.65, top, z, 0xffc16a, 8 );
			addLight( x, top, z + offset + sign * 0.65, 0xffc16a, 8 );

		}

	}

	// A wider gap every few blocks breaks sightlines into lanes. Keep the first
	// row just outside the processional route even where balconies overhang.
	for ( const side of [ - 1, 1 ] ) {

		for ( let column = 0; column < 22; column ++ ) {

			for ( let row = - 17; row <= 17; row ++ ) {

				const x = side * ( 18.8 + column * 10.94 + random() * 0.8 );
				const z = row * 9.49 + ( random() - 0.5 ) * 0.62;
				if ( Math.abs( x ) < 46 && Math.abs( z ) < 39 ) continue;

				const w = 8.3 + random() * 1.22 - ( column % 5 === 4 ? 1.8 : 0 );
				const d = 7.4 + random() * 0.82 - ( row % 6 === 3 ? 1.25 : 0 );
				const floors = 3 + Math.floor( random() * 3 );
				const storey = 2.55 + random() * 0.32;
				const h = floors * storey;
				const rise = d * ( 0.41 + random() * 0.31 );
				const wall = pick( walls ), tile = pick( slate );
				const detail = column < 2 || ( Math.abs( x ) < 58 && Math.abs( z ) < 50 );
				const frontage = x - side * w / 2;
				const cyan = random() < 0.043;

				box( x, h / 2, z, w, h, d, wall );
				box( x, 0.37, z, w + 0.24, 0.74, d + 0.24, stone );
				box( x, h, z, w + 0.58, 0.32, d + 0.54, oak );
				roof( x, h, z, w + 0.64, rise, d + 0.65, tile );
				const stackX = x + ( random() - 0.5 ) * w * 0.68;
				const stackZ = z + 0.19 * d;
				const chimney = rise * 0.77 + random() * 1.3;
				box( stackX, h + chimney / 2, stackZ, 0.71, chimney, 0.82, 0x784a3c );
				box( stackX, h + chimney, stackZ, 0.92, 0.27, 1.02, stone );

				if ( random() < 0.12 ) steeple( x, h + rise * 0.35, z, 3.1 + random() * 2.2, tile );

				if ( detail ) {

					// Plaster gable, projecting collar beams, carved roof trim and a half-loft.
					const end = frontage - side * 0.34;
					roof( end, h + 0.02, z, 0.09, rise * 0.92, d, wall );
					box( end - side * 0.06, h + rise * 0.44, z, 0.15, rise * 0.88, 0.15, oak );
					box( end - side * 0.06, h + rise * 0.33, z, 0.16, 0.14, d * 0.64, oak );
					for ( const dir of [ - 1, 1 ] ) {

						box( end - side * 0.07, h + rise / 2, z + dir * ( d + 0.65 ) / 4, 0.2,
							Math.hypot( rise, ( d + 0.65 ) / 2 ), 0.19, oak, - dir * Math.atan2( ( d + 0.65 ) / 2, rise ) );
						const dormerZ = z + dir * d * 0.31;
						box( x, h + 0.23 * rise, dormerZ, 1.65, rise * 0.46, 1.19, wall );
						box( x, h + 0.46 * rise, dormerZ, 1.98, 0.24, 1.55, tile );
						box( x, h + 0.32 * rise, dormerZ + dir * 0.6, 0.72, 0.87, 0.08, oak );

					}

					for ( let post = 0; post <= 5; post ++ ) {

						box( frontage, h / 2, z + d * ( post / 5 - 0.5 ), 0.23, h, 0.15, oak );

					}

				}

				for ( let floor = 0; floor < floors; floor ++ ) {

					const y = ( floor + 0.55 ) * storey;
					const balcony = detail && floor === 1;
					if ( floor > 0 ) box( x, floor * storey, z, w + 0.2, 0.17, d + 0.2, oak );

					if ( balcony ) {

						box( frontage - side * 0.56, storey, z, 1.22, 0.23, d * 0.64, oak );
						box( frontage - side * 1.1, storey + 0.88, z, 0.11, 0.12, d * 0.64, gilt );
						for ( let i = - 6; i <= 6; i ++ ) box( frontage - side * 1.1, storey + 0.42, z + i * d * 0.052, 0.08, 0.88, 0.08, oak );

					}

					for ( const sign of [ - 1, 1 ] ) {

						for ( const alongX of [ false, true ] ) {

							const count = alongX ? 6 : 5;
							const angle = alongX ? ( sign === 1 ? 0 : Math.PI ) : sign * Math.PI / 2;
							const face = ! alongX && sign === - side;

							for ( let i = 0; i < count; i ++ ) {

								const offset = ( i + 0.5 ) / count - 0.5;
								const px = x + ( alongX ? offset * w : sign * ( w / 2 + 0.025 ) );
								const pz = z + ( alongX ? sign * ( d / 2 + 0.025 ) : offset * d );
								const color = cyan && random() < 0.72 ? 0x79e8f0 : pick( glass );
								const door = face && floor === 0 && i === 2;
								if ( door ) {

									box( px, 1.12, pz, 0.27, 2.24, 1.19, oak );
									box( px - side * 0.3, 2.33, pz, 0.87, 0.17, 1.44, tile );
									continue;

								}

								if ( random() < 0.09 ) continue;

								panes.push( px, y, pz, 0.61, 1.08, 1, color, 0, angle );
								addLight( px + ( alongX ? 0 : 0.65 * sign ), y, pz + ( alongX ? 0.65 * sign : 0 ), color, 2.5 + 7 * random() );

								if ( detail && face ) {

									box( px, y - 0.57, pz, 0.36, 0.13, 0.87, stone );
									box( px, y, pz, 0.09, 1.1, 0.057, oak );
									box( px, y + 0.14, pz, 0.09, 0.061, 0.62, oak );

								}

							}

						}

					}

				}

			}

		}

	}

	const transform = new Object3D(), tint = new Color();
	const lit = surface( 0xffffff );
	function batch( name, geometry, material, list ) {

		const mesh = new InstancedMesh( geometry, material, list.length / 9 );
		mesh.name = name;
		mesh.castShadow = mesh.receiveShadow = material === lit;

		for ( let i = 0; i < mesh.count; i ++ ) {

			const j = i * 9;
			transform.position.fromArray( list, j );
			transform.scale.fromArray( list, j + 3 );
			transform.rotation.set( list[ j + 7 ], list[ j + 8 ], 0 );
			transform.updateMatrix();
			mesh.setMatrixAt( i, transform.matrix );
			mesh.setColorAt( i, tint.setHex( list[ j + 6 ] ) );

		}

		scene.add( mesh );
		return mesh;

	}

	batch( 'Lantern City / Facades', new BoxGeometry(), lit, boxes );
	batch( 'Lantern City / Gables', gable(), lit, roofs );
	batch( 'Lantern City / Spires', new ConeGeometry( 0.5, 1, 8 ), lit, spires );
	const glow = new MeshBasicNodeMaterial( { side: DoubleSide, toneMapped: false } );
	glow.color.multiplyScalar( 2.5 );
	return batch( 'Lantern City / Windows', new PlaneGeometry(), glow, panes );

}
