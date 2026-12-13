export function buildCity( THREE, group, side ) {
	const half = side / 2, N = side * side;
	const hash = ( a, b ) => { let h = ( a * 374761393 + b * 668265263 ) >>> 0; h = Math.imul( h ^ ( h >>> 13 ), 1274126177 ); return ( ( h ^ ( h >>> 16 ) ) >>> 0 ) / 4294967296; };
	const M = [ 0xc2623c, 0xd98c5f, 0x9e4a2e, 0xe2c094, 0x5b6874, 0x8794a0, 0x434e59, 0x5e7d3c, 0x9a948b, 0x3a3c40 ]
		.map( c => new THREE.MeshStandardMaterial( { color: c, roughness: 0.85, metalness: 0 } ) );
	const geo = parts => {
		const p = [], n = [], ix = [];
		for ( const [ w, h, d, x, y, z ] of parts ) {
			const b = new THREE.BoxGeometry( w, h, d ).translate( x, y + h / 2, z ), o = p.length / 3;
			p.push( ...b.attributes.position.array ); n.push( ...b.attributes.normal.array );
			for ( const k of b.index.array ) ix.push( k + o );
			b.dispose();
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( p, 3 ) );
		g.setAttribute( 'normal', new THREE.Float32BufferAttribute( n, 3 ) );
		g.setIndex( ix ); g.computeBoundingSphere();
		return g;
	};
	const B = [];
	for ( let h = 1; h <= 7; h ++ ) {
		const hb = h * 0.8 + 0.2;
		B.push( [
			[ [ .84, h, .84, 0, 0, 0 ], [ .88, .06, .88, 0, h - .06, 0 ], [ .22, .16, .22, .2, h, .2 ], [ .1, .12, .1, - .2, h, - .2 ], [ .2, .22, .2, - .2, h + .12, - .2 ] ],
			[ [ .5, h, .84, - .17, 0, 0 ], [ .34, Math.max( .6, h * .55 ), .5, .25, 0, - .17 ], [ .54, .06, .88, - .17, h - .06, 0 ], [ .12, .2, .12, - .17, h, .2 ] ],
			[ [ .84, h * .5, .84, 0, 0, 0 ], [ .64, h * .3, .64, 0, h * .5, 0 ], [ .44, h * .2, .44, 0, h * .8, 0 ], [ .06, .3, .06, 0, h, 0 ] ],
			[ [ .4, h, .84, - .21, 0, 0 ], [ .4, hb, .84, .21, 0, 0 ], [ .28, .12, .84, - .21, h, 0 ], [ .28, .12, .84, .21, hb, 0 ], [ .12, .25, .12, - .3, h, .3 ] ]
		].map( geo ) );
	}
	const L = [ 8, 10, 11.5 ].map( H => geo( [ [ .88, 1.5, .88, 0, 0, 0 ], [ .72, H * .55, .72, 0, 1.5, 0 ], [ .54, H * .25, .54, 0, 1.5 + H * .55, 0 ],
		[ .36, H * .12, .36, 0, 1.5 + H * .8, 0 ], [ .16, H * .08 + .3, .16, 0, 1.5 + H * .92, 0 ], [ .04, .8, .04, 0, 1.8 + H, 0 ] ] ) );
	const P = {
		tree: geo( [ [ .08, .3, .08, 0, 0, 0 ], [ .4, .35, .4, 0, .3, 0 ], [ .26, .2, .26, 0, .65, 0 ] ] ),
		lamp: geo( [ [ .04, .6, .04, .35, 0, .35 ], [ .14, .04, .14, .35, .6, .35 ], [ .06, .06, .06, .35, 0, .35 ] ] ),
		bench: geo( [ [ .44, .05, .16, 0, .12, .3 ], [ .44, .14, .03, 0, .17, .37 ], [ .04, .12, .14, - .18, 0, .3 ], [ .04, .12, .14, .18, 0, .3 ] ] ),
		kiosk: geo( [ [ .4, .35, .4, 0, 0, 0 ], [ .52, .05, .52, 0, .35, 0 ], [ .2, .08, .2, 0, .4, 0 ] ] ),
		water: geo( [ [ .04, .5, .04, - .15, 0, - .15 ], [ .04, .5, .04, .15, 0, - .15 ], [ .04, .5, .04, - .15, 0, .15 ], [ .04, .5, .04, .15, 0, .15 ], [ .4, .4, .4, 0, .5, 0 ], [ .3, .1, .3, 0, .9, 0 ] ] ),
		road: geo( [ [ .98, .02, .98, 0, 0, 0 ] ] ),
		plaza: geo( [ [ .98, .04, .98, 0, 0, 0 ] ] ),
		fountain: geo( [ [ .7, .12, .7, 0, 0, 0 ], [ .5, .04, .5, 0, .12, 0 ], [ .16, .35, .16, 0, .12, 0 ], [ .3, .05, .3, 0, .47, 0 ] ] )
	};
	const D = new Float64Array( N ), order = new Array( N );
	const gc = i => i < half ? half - 1 - i : i - half;
	for ( let k = 0; k < N; k ++ ) { const a = gc( k % side ), b = gc( ( k / side ) | 0 ); D[ k ] = a * a + b * b; order[ k ] = k; }
	order.sort( ( a, b ) => D[ a ] - D[ b ] || a - b );
	for ( const k of order ) {
		const i = k % side, j = ( k / side ) | 0, gx = gc( i ), gz = gc( j );
		const q = ( i < half ? 2 : 0 ) + ( j < half ? 1 : 0 ), lx = gx % 12, lz = gz % 12;
		const dh = hash( Math.floor( gx / 12 ) * 4 + q, Math.floor( gz / 12 ) ), r = hash( i + 7, j * 3 + 1 ), r2 = hash( j + 11, i * 5 + 3 );
		const warm = dh < 0.55;
		let g, m, rot = Math.floor( r2 * 4 ) * Math.PI / 2;
		if ( lx === 11 || lz === 11 ) {
			if ( lx === 11 && lz === 11 ) { g = P.road; m = 9; }
			else if ( r < .25 ) { g = P.tree; m = 7; } else if ( r < .4 ) { g = P.lamp; m = 6; }
			else if ( r < .48 ) { g = P.bench; m = 2; } else if ( r < .52 ) { g = P.kiosk; m = 1; } else { g = P.road; m = 9; }
		} else if ( dh > .15 && dh < .27 && lx > 5 && lz > 5 ) {
			if ( lx === 8 && lz === 8 ) { g = P.fountain; m = 5; }
			else if ( ( lx === 6 || lx === 10 ) && ( lz === 6 || lz === 10 ) ) { g = P.tree; m = 7; }
			else { g = P.plaza; m = 3; }
		} else if ( lx === 5 || lz === 5 ) {
			if ( r < .1 ) { g = P.water; m = 2; } else if ( r < .2 ) { g = P.tree; m = 7; } else if ( r < .26 ) { g = P.bench; m = 6; } else { g = P.road; m = 9; }
		} else if ( ( lx === 2 && lz === 2 && ( ( gx < 12 && gz < 12 ) || dh < .15 ) ) || r < .006 ) {
			g = L[ Math.floor( r2 * 3 ) ]; m = r2 < .5 ? 5 : 3;
		} else {
			const rr = Math.max( gx, gz ) / half, base = 7 - 5 * rr;
			const h = Math.min( 7, Math.max( 1, Math.round( base * ( 0.45 + r ) ) ) );
			g = B[ h - 1 ][ Math.floor( r2 * 4 ) ];
			m = ( warm ? r < .85 : r < .15 ) ? Math.floor( r2 * 7 * 4 ) % 4 : 4 + ( Math.floor( r2 * 12 ) % 3 );
		}
		const mesh = new THREE.Mesh( g, M[ m ] );
		mesh.position.set( i - half + .5 + ( i < half ? - 10 : 10 ), 0, j - half + .5 + ( j < half ? - 10 : 10 ) );
		mesh.rotation.y = rot;
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.matrixAutoUpdate = false; mesh.updateMatrix();
		group.add( mesh );
	}
	return group;
}
