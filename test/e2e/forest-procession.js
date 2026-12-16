// node test/e2e/forest-procession.js --taau=both --count=64 --lights=1024 --screenshot=gate.png
// Frame intervals include browser scheduling and presentation pacing, not isolated GPU times.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer';
import { Image } from './image.js';
import { createServer } from '../../utils/server.js';

const defaults = { width: 1280, height: 720, count: 64, lights: 1024, warmup: 60, frames: 120 };
const options = { taau: { type: 'string', default: '1' }, screenshot: { type: 'string' } };
for ( const name in defaults ) options[ name ] = { type: 'string', default: String( defaults[ name ] ) };

const { values } = parseArgs( { options } );
for ( const name in defaults ) {

	values[ name ] = Number( values[ name ] );
	assert( Number.isSafeInteger( values[ name ] ) && values[ name ] > 0, 'Expected positive integer for --' + name );

}

const { width, height, count, lights, warmup, frames, taau, screenshot } = values;
assert( count <= 288 && lights <= 16384, 'Maximum 288 walkers and 16384 lights' );
assert( [ '0', '1', 'both' ].includes( taau ), 'Expected --taau=0, 1 or both' );

const server = createServer();
let browser;

try {

	server.listen( 0, '127.0.0.1' );
	await once( server, 'listening' );
	browser = await puppeteer.launch( { headless: true, args: [ '--enable-unsafe-webgpu' ] } );
	console.log( JSON.stringify( { browser: await browser.version(), ...values } ) );

	for ( const mode of taau === 'both' ? [ '0', '1' ] : [ taau ] ) {

		const page = await browser.newPage();
		const failure = new Promise( ( resolve, reject ) => {

			page.on( 'pageerror', reject );
			page.on( 'error', reject );
			page.on( 'console', message => {

				if ( message.type() === 'error' || /GPUValidationError|GPUDeviceLost|WGSL parsing error/i.test( message.text() ) ) {

					reject( new Error( message.text() ) );

				}

			} );

		} );

		await Promise.race( [ run( page, mode ), failure ] );
		await page.close();

	}

} finally {

	server.close();
	if ( browser ) await browser.close();

}

async function run( page, mode ) {

	const query = new URLSearchParams( { hud: 0, count, lights, taau: mode } );
	await page.setViewport( { width, height } );
	await page.goto( `http://127.0.0.1:${server.address().port}/examples/webgpu_forest_procession.html?${query}` );
	await page.waitForFunction( () => window.processionStats?.frame > 0, { timeout: 90000 } );

	// Inspect the device actually presenting the scene, rather than requesting a second adapter.
	const adapter = await page.evaluate( () => {

		const context = document.querySelector( 'canvas' ).getContext( 'webgpu' );
		const { device } = context.getConfiguration();
		device.addEventListener( 'uncapturederror', event => console.error( event.error.message ) );
		device.lost.then( info => console.error( 'WebGPU device lost', info.message ) );
		const { vendor, architecture, description, isFallbackAdapter } = device.adapterInfo;
		return { vendor, architecture, description, isFallbackAdapter };

	} );
	console.log( JSON.stringify( { taau: mode, adapter } ) );
	assert( adapter.vendor && ! adapter.isFallbackAdapter && ! /swiftshader|llvmpipe|software|warp\b/i.test( JSON.stringify( adapter ) ), 'Hardware WebGPU required' );

	let firstHeight;
	for ( const view of [ 'valley', 'road', 'gate' ] ) {

		// Make the intermediate render targets an odd size before returning to the original extent.
		const viewport = view === 'road' ? { width: width | 1, height: ( height >> 1 ) | 1 } : { width, height };
		await page.setViewport( viewport );
		await page.evaluate( name => window.setProcessionView( name ), view );

		const { stats, intervals, canvasHeight } = await page.evaluate( async ( warmup, frames ) => {

			const intervals = [];
			let frame = window.processionStats.frame, previous = performance.now();
			for ( let n = 0; n <= warmup + frames; ) {

				const time = await new Promise( resolve => requestAnimationFrame( resolve ) );
				if ( time - previous > 15000 ) throw new Error( 'Scene stopped presenting frames' );
				if ( frame === window.processionStats.frame ) continue;
				frame = window.processionStats.frame;
				if ( n > warmup ) intervals.push( time - previous );
				previous = time;
				n ++;

			}

			return { stats: window.processionStats, intervals, canvasHeight: document.querySelector( 'canvas' ).height };

		}, warmup, frames );

		intervals.sort( ( a, b ) => a - b );
		const percentile = p => Number( intervals[ Math.ceil( p * frames ) - 1 ].toFixed( 2 ) );
		const path = view === 'gate' && ( mode === taau || mode === '1' ) ? screenshot : undefined;
		const image = await Image.read( await page.screenshot( { path } ) );
		const luma = [];
		for ( let i = 0; i < image.data.length; i += 4 * 17 ) {

			luma.push( ( image.data[ i ] + 2 * image.data[ i + 1 ] + image.data[ i + 2 ] ) / 4 );

		}

		luma.sort( ( a, b ) => a - b );
		const contrast = luma[ Math.floor( luma.length * 0.99 ) ] - luma[ Math.floor( luma.length * 0.01 ) ];
		console.log( JSON.stringify( { view, ...viewport, taau: mode, medianMs: percentile( 0.5 ), p95Ms: percentile( 0.95 ), contrast, stats } ) );
		if ( view === 'valley' ) firstHeight = canvasHeight;
		if ( view === 'road' ) assert( canvasHeight < firstHeight, 'Canvas failed to resize' );
		if ( view === 'gate' ) assert.equal( canvasHeight, firstHeight, 'Canvas failed to restore its original size' );
		assert( contrast > 4, 'Blank or nearly uniform ' + view + ' frame' );
		assert.equal( stats.count, count );
		assert.equal( stats.lights, lights );
		assert( stats.terrainPages > 0, 'No terrain pages' );
		if ( view === 'gate' ) assert( stats.textureTiles > 0, 'No texture tiles streamed' );

	}

}
