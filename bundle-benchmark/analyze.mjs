// Per trial: % change patch vs base for main-thread ms and offscreen frames/s, and pairs where the patch did better.
import { readFileSync } from 'node:fs';
const mean = a => a.reduce( ( x, y ) => x + y, 0 ) / a.length;
for ( const file of process.argv.slice( 2 ) ) {
	const [ meta, ...runs ] = readFileSync( file, 'utf8' ).trim().split( '\n' ).map( l => JSON.parse( l ) );
	const base = meta.checks[ 0 ].revision;
	const out = [];
	for ( const mode of [ 'static', 'recapture', 'unbundled' ] ) {
		const get = r => r.results.find( x => x.mode === mode );
		const b = runs.filter( r => r.revision === base ).map( get ), p = runs.filter( r => r.revision !== base ).map( get );
		const bms = mean( b.map( x => mean( x.samples ) ) ), pms = mean( p.map( x => mean( x.samples ) ) );
		const bf = mean( b.map( x => x.fps ) ), pf = mean( p.map( x => x.fps ) );
		let wins = 0;
		for ( let i = 0; i < 8; i += 2 ) {
			const pair = [ runs[ i ], runs[ i + 1 ] ];
			const pb = get( pair.find( r => r.revision === base ) ), pp = get( pair.find( r => r.revision !== base ) );
			if ( pp.fps > pb.fps ) wins ++;
		}
		out.push( `${mode.padEnd( 9 )} ms ${bms.toFixed( 3 )}→${pms.toFixed( 3 )} (${( 100 * ( pms / bms - 1 ) ).toFixed( 1 ).padStart( 5 )}%)  fps ${bf.toFixed( 0 )}→${pf.toFixed( 0 )} (${( 100 * ( pf / bf - 1 ) ).toFixed( 1 ).padStart( 5 )}%)  patch faster ${wins}/4` );
	}
	console.log( file.split( '/' ).slice( -1 )[ 0 ] + '\n  ' + out.join( '\n  ' ) );
}
