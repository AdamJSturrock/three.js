import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const files = process.argv.slice( 2 );
assert.ok( files.length, 'Pass a city JSONL result file' );
const table = [];
for ( const file of files ) {

	const [ metadata, ...runs ] = readFileSync( file, 'utf8' ).trim().split( /\r?\n/ ).map( line => JSON.parse( line ) );
	const pair = [ 'base', 'patch' ];
	const sequence = [ ...pair, 'patch', 'base' ];
	assert.deepEqual( runs.map( row => row.revision ), metadata.smoke ? pair : metadata.brief ? sequence : sequence.concat( sequence ) );
	for ( const revision of pair ) {

		const rows = runs.filter( r => r.revision === revision );
		const mean = key => rows.reduce( ( sum, r ) => sum + r[ key ], 0 ) / rows.length;
		for ( const row of rows ) {

			assert.ok( row.frames === row.samples.length && row.clusters > 0 && row.elapsed > 0 );
			assert.ok( Math.abs( row.fps - row.frames * 1000 / row.elapsed ) < 1e-6 );

		}
		table.push( {
			file, revision, runs: rows.length,
			'draw ms': mean( 'ms' ).toFixed( 3 ), 'offscreen frames/s': mean( 'fps' ).toFixed( 2 ),
			'max different pixels': Math.max( ...rows.flatMap( r => r.differences.map( d => d.changed ) ) )
		} );

	}

}
console.table( table );
