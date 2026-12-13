// Run from the evidence branch with a local Chrome installation and puppeteer-core.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import puppeteer from 'puppeteer-core';

const base = '6574ba78797f754e9527e05b3dbe8e20a6e63edd';
const patch = 'ba1924747bcbd4dd16c5f3790dbcc215acf46ef0';
const pipeline = '/examples/jsm/pipelines/MeshletDrawingPipeline.js';
const side = process.argv.includes( '--large' ) ? 128 : 64;
const count = side * side;
const offscreen = process.argv.includes( '--offscreen' );
const views = process.argv.includes( '--two-views' ) ? 2 : 1;
const blocks = process.argv.includes( '--blocks' );
assert.ok( offscreen || ( views === 1 && ! blocks ), 'Use --offscreen with --two-views or --blocks' );
const batch = offscreen ? 8 : 1;
const scene = readFileSync( new URL( './scene.html', import.meta.url ), 'utf8' ).replace( 'const side = 64;', 'const side = ' + side + ';' );

function source( revision, path ) {

	return execFileSync( 'git', [ 'show', revision + ':' + path.slice( 1 ) ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 } );

}

const files = new Map();

for ( const path of [
	'/build/three.core.js', '/build/three.webgpu.js', '/build/three.nodes.js', '/build/three.tsl.js',
	'/examples/jsm/utils/MeshletGeometryUtils.js', '/examples/jsm/libs/meshopt_clusterizer.module.js',
	'/examples/jsm/libs/meshopt_simplifier.module.js'
] ) {

	const contents = source( base, path );
	assert.ok( contents === source( patch, path ), 'Shared dependency changed: ' + path );
	files.set( path, contents );

}

const versions = new Map( [ base, patch ].map( sha => [ sha, source( sha, pipeline ) ] ) );

function countWork( code ) {

	// One slot check per object in writeGeometries. The test scene has no instancing.
	return code.replace( 'getGeometry( clusters ) {', '$& window.lookups ++;' )
		.replace( 'writeGeometries( objects, geometries ) {', '$& window.slots += objects.length;' );

}

const server = createServer( ( req, res ) => {

	const html = req.url === '/';
	const data = html ? scene : files.get( req.url );
	if ( data === undefined ) return res.writeHead( 404 ).end();

	res.writeHead( 200, { 'Content-Type': html ? 'text/html' : 'text/javascript', 'Cache-Control': 'no-store' } );
	res.end( data );

} );

const args = [ '--enable-unsafe-webgpu' ];
if ( process.platform === 'darwin' ) args.push( '--use-angle=metal' );

const browser = await puppeteer.launch( { channel: 'chrome', headless: true, args } );
const warmup = offscreen ? 48 : 45, frames = 120;

async function run( revision, instrumented ) {

	const code = versions.get( revision );
	files.set( pipeline, instrumented ? countWork( code ) : code );

	const page = await browser.newPage();
	const errors = [];
	page.on( 'pageerror', e => errors.push( e.message ) );
	page.on( 'console', m => {

		if ( m.type() === 'error' || /validation error|device lost|invalid shader/i.test( m.text() ) ) errors.push( m.text() );

	} );

	try {

		await page.setViewport( { width: 800, height: 800, deviceScaleFactor: 1 } );
		await page.evaluateOnNewDocument( options => { window.options = options; }, { offscreen, views, blocks, batch } );
		await page.goto( 'http://127.0.0.1:' + server.address().port );
		await page.waitForFunction( () => !! window.measure, { timeout: 60000 } );

		if ( ! instrumented ) {

			const data = await page.evaluate( ( w, n ) => window.measure( w, n ), warmup, frames );
			assert.deepEqual( errors, [] );
			for ( const item of data.results ) assert.ok( item.clusters > 0 );
			return { revision, ...data };

		}

		const hash = async () => offscreen ? page.evaluate( () => window.hashTargets() ) :
			createHash( 'sha256' ).update( await page.screenshot() ).digest( 'hex' );
		const before = await page.evaluate( async () => {

			for ( let i = 0; i < 12; i ++ ) await window.check( false );
			return window.check( false );

		} );
		const first = await hash();
		const moved = await page.evaluate( () => window.check( true ) );
		const second = await hash();
		const reused = await page.evaluate( () => window.check( false ) );
		assert.deepEqual( await hash(), second );
		if ( offscreen ) {

			assert.equal( new Set( first ).size, views );
			for ( let i = 0; i < views; i ++ ) assert.notEqual( first[ i ], second[ i ] );

		} else {

			assert.notEqual( first, second );

		}
		assert.deepEqual( errors, [] );

		const expected = revision === base ? [ 2 * count * views, count * views ] : [ 0, 0 ];
		assert.deepEqual( [ before.lookups, before.slots ], expected );
		assert.deepEqual( [ moved.lookups, moved.slots ], [ 2 * count * views, count * views ] );
		assert.deepEqual( reused, before );

		return { revision, before, moved, reused, first, second };

	} finally {

		await page.close();

	}

}

try {

	server.listen( 0, '127.0.0.1' );
	await once( server, 'listening' );

	const checks = [ await run( base, true ), await run( patch, true ) ];
	for ( const key of [ 'first', 'second' ] ) assert.deepEqual( checks[ 0 ][ key ], checks[ 1 ][ key ] );

	console.log( JSON.stringify( { browser: await browser.version(), node: process.version, count, warmup, frames, offscreen, views, blocks, batch, checks } ) );

	// Four pairs in alternating order. Each page starts from the same scene.
	for ( const revision of [ base, patch, patch, base, base, patch, patch, base ] ) {

		console.log( JSON.stringify( await run( revision, false ) ) );

	}

} finally {

	await browser.close();
	server.close();

}
