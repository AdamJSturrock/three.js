import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const input = process.argv[ 2 ] ?? new URL( './quiet.jsonl', import.meta.url );
const [ metadata, ...runs ] = readFileSync( input, 'utf8' ).trim().split( /\r?\n/ ).map( line => JSON.parse( line ) );
const [ base, patch ] = metadata.checks.map( check => check.revision );
assert.deepEqual( runs.map( run => run.revision ), [ base, patch, patch, base, base, patch, patch, base ] );

const mean = values => values.reduce( ( a, b ) => a + b, 0 ) / values.length;
const rows = [];

for ( const mode of [ 'static', 'recapture', 'unbundled' ] ) {

	for ( const revision of [ base, patch ] ) {

		const items = runs.filter( run => run.revision === revision ).map( run => run.results.find( r => r.mode === mode ) );
		for ( const item of items ) {

			assert.equal( item.samples.length, metadata.frames );
			assert.ok( item.samples.every( Number.isFinite ) && item.fps > 0 && item.clusters > 0 );

		}

		const means = items.map( item => mean( item.samples ) );
		rows.push( {
			mode,
			revision: revision.slice( 0, 10 ),
			'run means (ms)': means.map( value => value.toFixed( 3 ) ).join( ', ' ),
			'mean (ms)': mean( means ).toFixed( 3 ),
			[ metadata.offscreen ? 'frames/s offscreen' : 'mean FPS' ]: mean( items.map( item => item.fps ) ).toFixed( 2 )
		} );

	}

}

console.table( rows );
