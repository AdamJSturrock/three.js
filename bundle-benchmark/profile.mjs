// CPU-profiles one benchmark case (recapture or unbundled) for the base and the patch,
// four fresh pages in alternating order, and prints the functions whose self time changed most.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import puppeteer from 'puppeteer-core';
import { base, patch, pipeline, files, versions } from './revisions.mjs';

const mode = process.argv[ 2 ] ?? 'recapture';
const frames = Number( process.argv[ 3 ] ?? 600 );
const scene = readFileSync( new URL( './scene.html', import.meta.url ), 'utf8' );

const server = createServer( ( req, res ) => {

	const html = req.url === '/';
	const data = html ? scene : files.get( req.url );
	if ( data === undefined ) return res.writeHead( 404 ).end();
	res.writeHead( 200, { 'Content-Type': html ? 'text/html' : 'text/javascript', 'Cache-Control': 'no-store' } ).end( data );

} );

server.listen( 0, '127.0.0.1' );
await once( server, 'listening' );
const browser = await puppeteer.launch( { channel: 'chrome', headless: true, args: [ '--enable-unsafe-webgpu', '--use-angle=metal' ] } );
const totals = { [ base ]: new Map(), [ patch ]: new Map() };
const fps = { [ base ]: [], [ patch ]: [] };

async function run( revision ) {

	files.set( pipeline, versions.get( revision ) );
	const page = await browser.newPage();

	try {

		await page.setViewport( { width: 800, height: 800, deviceScaleFactor: 1 } );
		await page.evaluateOnNewDocument( only => { window.options = { offscreen: true, views: 1, blocks: false, batch: 8, only: [ only ] }; }, mode );
		await page.goto( 'http://127.0.0.1:' + server.address().port );
		await page.waitForFunction( () => !! window.measure, { timeout: 60000 } );
		await page.evaluate( () => window.measure( 48, 120 ) ); // warm the JIT before profiling

		const client = await page.createCDPSession();
		await client.send( 'Profiler.enable' );
		await client.send( 'Profiler.setSamplingInterval', { interval: 100 } );
		await client.send( 'Profiler.start' );
		const data = await page.evaluate( n => window.measure( 48, n ), frames );
		const { profile } = await client.send( 'Profiler.stop' );
		fps[ revision ].push( data.results[ 0 ].fps );

		const byId = new Map( profile.nodes.map( n => [ n.id, n ] ) );
		const map = totals[ revision ];
		profile.samples.forEach( ( id, i ) => {

			const { functionName, url, lineNumber } = byId.get( id ).callFrame;
			const key = `${ functionName || '(anonymous)' } @ ${ url.split( '/' ).pop() || '-' }:${ lineNumber + 1 }`;
			map.set( key, ( map.get( key ) || 0 ) + profile.timeDeltas[ i ] / 1000 );

		} );

	} finally {

		await page.close();

	}

}

try {

	for ( const revision of [ base, patch, patch, base ] ) await run( revision );

	const keys = new Set( [ ...totals[ base ].keys(), ...totals[ patch ].keys() ] );
	const rows = [ ...keys ].map( key => {

		const b = ( totals[ base ].get( key ) || 0 ) / 2, p = ( totals[ patch ].get( key ) || 0 ) / 2;
		return { function: key.slice( 0, 90 ), 'base ms': b.toFixed( 1 ), 'patch ms': p.toFixed( 1 ), 'delta ms': ( p - b ).toFixed( 1 ), d: p - b };

	} ).filter( r => r.function.includes( 'MeshletDrawingPipeline' ) || Math.abs( r.d ) > 2 ).sort( ( x, y ) => Math.abs( y.d ) - Math.abs( x.d ) ).slice( 0, 25 );

	const mean = a => a.reduce( ( s, v ) => s + v, 0 ) / a.length;
	console.log( `${ mode }: ${ frames } frames per page, offscreen frames/s base ${ mean( fps[ base ] ).toFixed( 0 ) } vs patch ${ mean( fps[ patch ] ).toFixed( 0 ) }` );
	console.table( rows.map( ( { d, ...r } ) => r ) );

} finally {

	await browser.close();
	server.close();

}
