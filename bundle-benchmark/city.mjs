import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import puppeteer from 'puppeteer-core';
import { base, patch, pipeline, files, versions } from './revisions.mjs';

const args = process.argv.slice( 2 );
const serve = args.includes( '--serve' );
const smoke = args.includes( '--smoke' );
const name = args.find( a => ! a.startsWith( '--' ) ) || 'compact';
const cpu = args.includes( '--slow-cpu' ) ? 4 : 1;
const site = new Map( files );
for ( const file of [ 'city.html', 'buildings.js', 'crowd.js' ] ) {

	site.set( '/' + file, readFileSync( new URL( './' + file, import.meta.url ) ) );

}
if ( process.env.LOTS_MODULE ) site.set( '/lots.js', readFileSync( process.env.LOTS_MODULE ) );

const server = createServer( ( req, res ) => {

	const parts = new URL( req.url, 'http://localhost' ).pathname.match( /^\/(base|patch)(\/.*)$/ );
	if ( ! parts ) return res.writeHead( 404 ).end();
	const [ , revision, path ] = parts;
	const data = path === pipeline ? versions.get( revision === 'base' ? base : patch ) : site.get( path === '/' ? '/city.html' : path );
	if ( ! data ) return res.writeHead( 404 ).end();
	res.writeHead( 200, { 'Cache-Control': 'no-store', 'Content-Type': path === '/' ? 'text/html; charset=utf-8' : 'text/javascript' } );
	res.end( data );

} );

server.listen( serve ? 8080 : 0, '127.0.0.1' );
await once( server, 'listening' );
const url = 'http://127.0.0.1:' + server.address().port;

async function run( browser, revision, capture ) {

	const page = await browser.newPage();
	const errors = [];
	page.on( 'pageerror', e => errors.push( e.message ) );
	page.on( 'console', m => {

		if ( m.type() === 'error' || /validation error|invalid shader|device lost/i.test( m.text() ) ) errors.push( m.text() );

	} );
	try {

		await page.setViewport( { width: 1000, height: 760, deviceScaleFactor: 1 } );
		await page.goto( url + '/' + revision + '/?case=' + encodeURIComponent( name ) );
		await page.waitForFunction( () => window.measure || ! document.querySelector( '#status' ).textContent.startsWith( 'Preparing' ), { timeout: 90000 } );
		if ( ! await page.evaluate( () => !! window.measure ) ) throw Error( await page.$eval( '#status', e => e.textContent ) );
		if ( cpu > 1 ) await page.emulateCPUThrottling( cpu );
		const result = await page.evaluate( quick => quick ? window.measure( 8, 8 ) : window.measure(), smoke );
		assert.ok( result.clusters > 0 && result.elapsed > 0 && result.count > 0 );
		assert.equal( result.shadow, [ 'district', 'metro' ].includes( name ) );
		if ( result.people ) assert.notEqual( result.before[ 0 ], result.after[ 0 ] );
		if ( capture && process.env.CAPTURE ) {

			const image = await page.evaluate( () => window.preview() );
			writeFileSync( process.env.CAPTURE, Buffer.from( image.split( ',' )[ 1 ], 'base64' ) );

		}
		assert.deepEqual( errors, [] );
		return { revision, ...result };

	} finally {

		if ( errors.length ) console.error( errors.slice( 0, 3 ) );
		await page.close();

	}

}

if ( serve ) {

	console.log( url + '/base/ and ' + url + '/patch/' );

} else {

	let browser;
	try {

		const flags = [ '--enable-unsafe-webgpu' ];
		if ( process.platform === 'darwin' ) flags.push( '--use-angle=metal' );
		browser = await puppeteer.launch( { channel: 'chrome', headless: true, args: flags } );
		console.log( JSON.stringify( { base, patch, browser: await browser.version(), name, cpu, smoke } ) );
		const order = smoke ? [ 'base', 'patch' ] : [ 'base', 'patch', 'patch', 'base', 'base', 'patch', 'patch', 'base' ];
		let reference;
		for ( const revision of order ) {

			const row = await run( browser, revision, ! reference );
			console.log( JSON.stringify( row ) );
			reference ??= row;
			assert.deepEqual( row.before, reference.before );
			assert.deepEqual( row.after, reference.after );

		}

	} finally {

		await browser?.close();
		server.close();

	}

}
