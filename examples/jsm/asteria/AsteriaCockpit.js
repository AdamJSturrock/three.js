import * as THREE from 'three/webgpu';

// Camera-local flight deck. The canopy is one vertex-coloured mesh and the
// instrument cluster is one backlit display. No extra lights or render passes.
export function createCockpit( camera ) {

	const cabin = new THREE.Group();
	cabin.name = 'Asteria · Flight deck';
	cabin.visible = false;
	camera.add( cabin );

	const trim = new THREE.MeshBasicMaterial( { vertexColors: true, side: THREE.DoubleSide, toneMapped: false, fog: false } );
	const frame = new THREE.Mesh( new THREE.BufferGeometry(), trim );
	const canvas = document.createElement( 'canvas' );
	canvas.width = 768;
	canvas.height = 192;
	const ctx = canvas.getContext( '2d' );
	const map = new THREE.CanvasTexture( canvas );
	map.colorSpace = THREE.SRGBColorSpace;
	map.generateMipmaps = false;
	map.minFilter = THREE.LinearFilter;
	const display = new THREE.Mesh( new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial( {
		map, toneMapped: false, fog: false
	} ) );
	frame.name = 'Canopy, console and switchgear';
	display.name = 'Flight instruments';
	cabin.add( frame, display );

	let aspect = 0, refresh = 0;
	const black = 0x060a11, graphite = 0x101b25, steel = 0x344658, satin = 0x597384;
	const teal = 0x1b5963, cyan = 0x83fff3, amber = 0xffaa53;

	// Projected coordinates use the half-height as their unit. Each rail has
	// an actual depth profile, so highlights and inset controls stay aligned.
	function build( width ) {

		const xyz = [], colors = [];
		const col = new THREE.Color();
		function face( color, ...points ) {

			col.set( color );
			for ( let i = 2; i < points.length; i ++ ) {

				for ( const [ x, y, d ] of [ points[ 0 ], points[ i - 1 ], points[ i ] ] ) {

					xyz.push( x * d, y * d, - d );
					colors.push( col.r, col.g, col.b );

				}

			}

		}

		function bar( x, y, w, h, d, tint ) {

			face( tint, [ x - w, y + h, d ], [ x + w, y + h, d ], [ x + w, y - h, d ], [ x - w, y - h, d ] );

		}

		function dial( x, y, r, d ) {

			const pt = ( i, size, depth ) => [ x + r * size * Math.sin( i * Math.PI / 12 ), y + r * size * Math.cos( i * Math.PI / 12 ), depth ];
			for ( let i = 0; i < 24; i ++ ) {

				face( i % 2 ? steel : satin, pt( i, 1, d ), pt( i + 1, 1, d ), pt( i + 1, .76, d - .014 ), pt( i, .76, d - .014 ) );
				face( graphite, pt( i, .76, d - .014 ), pt( i + 1, .76, d - .014 ), [ x, y, d - .014 ] );

			}

			bar( x, y + r * .35, r * .08, r * .28, d - .015, 0xc2dadf );

		}

		const w = Math.min( .52, width * .77 );
		const h = w / 4, y = - .963 + h;
		const edge = Math.min( .12, width * .129 );
		const d = .69;
		display.position.set( 0, y * d, - d );
		display.scale.set( w * 2 * d, h * 2 * d, 1 );

		for ( const s of [ - 1, 1 ] ) {

			function panel( tint, ...points ) {

				face( tint, ...points.map( ( [ x, y, d ] ) => [ x * s, y, d ] ) );

			}

			// Laminated canopy arch with a recessed seal and a pair of light pipes.
			const path = [
				[ width + edge * .38, - .98, .69 ], [ width * .91, - .49, .83 ],
				[ width * .978, .36, .95 ], [ width * .83, .77, 1.09 ],
				[ width * .51, .988, 1.16 ], [ width * .34, 1.22, 1.22 ]
			];
			const rib = ( start, end, tint, inset ) => {

				for ( let i = 1; i < path.length; i ++ ) {

					const offset = ( j, t ) => {

						const [ x, y, z ] = path[ j ];
						return [ x + t * edge, y + t * edge * Math.max( 0, j - 2 ) * .64, z + inset ];

					};

					panel( tint, offset( i - 1, start ), offset( i - 1, end ), offset( i, end ), offset( i, start ) );

				}

			};

			rib( - .65, 1.7, black, .025 );
			rib( - .59, - .51, satin, .009 );
			rib( - .48, .52, steel, 0 );
			rib( - .42, .32, graphite, - .015 );
			rib( - .32, - .25, teal, - .017 );
			rib( - .29, - .269, cyan, - .02 );
			rib( .35, .46, black, - .02 );
			for ( let j = 1; j < 5; j ++ ) {

				const [ x, y, z ] = path[ j ];
				bar( x * s, y, edge * .56, .036, z - .032, black );
				bar( x * s, y + .006, edge * .48, .022, z - .045, steel );
				dial( x * s, y + .006, edge * .144, z - .046 );

			}

			// Sloped instrument binnacle and its anti-glare lip.
			const top = y + h + .049;
			const outer = w + Math.min( .09, width * .1 );
			panel( graphite, [ 0, - 1.2, .64 ], [ 0, top, .79 ], [ outer, top, .79 ], [ outer + .18, - 1.2, .65 ] );
			panel( steel, [ 0, top, .79 ], [ 0, top + .024, .97 ], [ outer - .018, top + .024, .97 ], [ outer, top, .79 ] );
			panel( black, [ 0, top - .019, .735 ], [ 0, top, .73 ], [ outer, top, .73 ], [ outer, top - .019, .73 ] );
			panel( black, [ outer - .03, top, .81 ], [ width + .1, - .57, .94 ], [ width + .1, - 1.2, .8 ], [ outer - .03, - 1.2, .8 ] );
			const span = width - outer;
			if ( span > .16 ) {

				panel( steel, [ outer, top - .04, .79 ], [ width, - .55, .89 ], [ width, - .58, .83 ], [ outer, top - .069, .77 ] );
				panel( graphite, [ outer + .018, top - .085, .77 ], [ width, - .608, .82 ], [ width, - 1.1, .69 ], [ outer + .19, - 1.1, .69 ] );
				for ( let i = 0; i < Math.floor( span * 10 ) - 1; i ++ ) {

					const x = ( outer + .14 + i * .099 ) * s;
					bar( x, - .783, .044, .068, .684, black );
					bar( x, - .78, .032, .051, .67, steel );
					bar( x, - .782, .032, .034, .661, graphite );
					bar( x, - .798, .021, .004, .65, i % 4 === 1 ? amber : cyan );
					for ( let j = 0; j < 4; j ++ ) bar( x, - .892 - .027 * j, .041, .007, .64, steel );

				}

			}

			const knob = Math.min( .039, width * .04 );
			dial( s * ( w + knob * 1.36 ), y, knob, .652 );
			for ( let i = 0; i < 3; i ++ ) bar( s * ( w + knob * 1.36 ), y + knob * ( 1.35 + i * .4 ), knob * .51, knob * .095, .64, i ? steel : amber );

		}

		frame.geometry.dispose();
		frame.geometry = new THREE.BufferGeometry();
		frame.geometry.setAttribute( 'position', new THREE.Float32BufferAttribute( xyz, 3 ) );
		frame.geometry.setAttribute( 'color', new THREE.Float32BufferAttribute( colors, 3 ) );

	}

	function reading( value, rate ) {

		const n = Math.abs( value );
		const i = Math.min( 4, Math.max( 0, Math.floor( Math.log10( n || 1 ) / 3 ) ) );
		const size = Number( ( value / 1000 ** i ).toPrecision( 3 ) );
		return size + ' ' + [ 'm', 'km', 'Mm', 'Gm', 'Tm' ][ i ] + ( rate ? '/s' : '' );

	}

	function draw( speed, altitude, thrust, heat ) {

		const aqua = '#8cfff0', gold = '#ffb35d';
		ctx.fillStyle = '#030b13';
		ctx.fillRect( 0, 0, 768, 192 );
		ctx.fillStyle = '#0a202c';
		for ( let x = 0; x < 768; x += 16 ) ctx.fillRect( x, 0, 1, 192 );
		for ( let y = 0; y < 192; y += 16 ) ctx.fillRect( 0, y, 768, 1 );
		ctx.textAlign = 'center';
		for ( const left of [ true, false ] ) {

			const x = left ? 151 : 617;
			ctx.font = '500 21px monospace';
			ctx.fillStyle = '#95c4d2';
			ctx.fillText( left ? 'VELOCITY' : 'ALTITUDE', x, 36 );
			ctx.fillStyle = '#efffff';
			ctx.font = 'bold 42px monospace';
			ctx.fillText( reading( left ? speed : altitude, left ), x, 90, 277 );
			ctx.fillStyle = left ? aqua : gold;
			ctx.font = '500 20px monospace';
			ctx.fillText( left ? 'THRUST' : 'HEAT', x, 132 );
			for ( let k = 0; k < 22; k ++ ) {

				ctx.fillStyle = k < Math.round( 22 * ( left ? thrust : heat ) ) ? ( left ? aqua : gold ) : '#213444';
				ctx.fillRect( x - 130 + k * 12, 147, 9, 23 );

			}

		}

		ctx.save();
		ctx.translate( 384, 95 );
		for ( let i = 0; i < 48; i ++ ) {

			ctx.fillStyle = i % 4 ? '#427481' : aqua;
			ctx.fillRect( - 1, - 77, 2, i % 4 ? 5 : 10 );
			ctx.rotate( Math.PI / 24 );

		}

		ctx.strokeStyle = aqua;
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.moveTo( 0, - 41 );
		ctx.lineTo( 42, 27 );
		ctx.lineTo( 0, 13 );
		ctx.lineTo( - 42, 27 );
		ctx.closePath();
		ctx.stroke();
		ctx.fillStyle = heat > .8 ? gold : aqua;
		ctx.fillRect( - 3, 25, 6, 4 + 28 * thrust );
		ctx.restore();
		map.needsUpdate = true;

	}

	function update( dt, { active, heat = 0, thrust = 0, speed = 0, altitude = 0 } ) {

		if ( ! active ) {

			cabin.visible = false;
			refresh = 0;
			return;

		}

		cabin.visible = true;
		const factor = Math.tan( camera.getEffectiveFOV() * Math.PI / 360 );
		if ( camera.aspect !== aspect ) {

			aspect = camera.aspect;
			build( aspect );

		}

		cabin.scale.set( factor, factor, 1 );
		refresh -= dt;
		if ( refresh <= 0 ) {

			draw( speed, altitude, thrust, heat );
			refresh = 1 / 15;

		}

	}

	function dispose() {

		cabin.removeFromParent();
		frame.geometry.dispose();
		trim.dispose();
		display.geometry.dispose();
		display.material.dispose();
		map.dispose();

	}

	return { update, dispose };

}
