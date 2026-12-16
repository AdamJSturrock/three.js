// node test/e2e/lantern-city.js --mode=hybrid --lights=100000 --output=.git/lantern
// Wall time per frame in short queue-drained batches, including CPU submission.
// These percentiles describe throughput, not GPU timestamps or display cadence.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer';
import { Scene, Vector3 } from 'three/webgpu';
import { createLanternShadows } from '../../examples/jsm/utils/LanternShadows.js';
import { Image } from './image.js';
import { createServer } from '../../utils/server.js';

const defaults = { width: 1280, height: 720, lights: 100000, warmup: 12, frames: 24 };
const options = { mode: { type: 'string', default: 'hybrid' }, output: { type: 'string' } };
for ( const name in defaults ) options[ name ] = { type: 'string', default: String( defaults[ name ] ) };

const { values } = parseArgs( { options } );
for ( const name in defaults ) {

	values[ name ] = Number( values[ name ] );
	assert( Number.isSafeInteger( values[ name ] ) && values[ name ] > 0, 'Expected positive integer for --' + name );

}

const { width, height, mode, lights, output } = values;
assert( [ 100000, 1000000 ].includes( lights ), 'Expected --lights=100000 or 1000000' );
assert( [ 'grid', 'hybrid' ].includes( mode ), 'Expected --mode=grid or hybrid' );

checkOpposedLights();
const server = createServer();
let browser;

try {

	server.listen( 0, '127.0.0.1' );
	await once( server, 'listening' );
	browser = await puppeteer.launch( { headless: true, args: [ '--enable-unsafe-webgpu' ] } );
	const page = await browser.newPage();
	const failure = new Promise( ( resolve, reject ) => {

		page.on( 'pageerror', reject );
		page.on( 'error', reject );
		page.on( 'console', message => {

			if ( message.type() === 'error' || /GPUValidationError|GPUDeviceLost|WGSL parsing error/i.test( message.text() ) ) reject( new Error( message.text() ) );

		} );

	} );

	await Promise.race( [ run( page ), failure ] );

} finally {

	server.close();
	if ( browser ) await browser.close();

}

async function run( page ) {

	const query = new URLSearchParams( { benchmark: 1, hud: 0, mode, lights } );
	await page.setViewport( { width, height } );
	await page.goto( `http://127.0.0.1:${server.address().port}/examples/webgpu_lantern_city.html?${query}` );
	await page.waitForFunction( () => window.cityTest, { timeout: 90000 } );

	const adapter = await page.evaluate( () => {

		const { device } = window.cityTest.renderer.backend;
		device.addEventListener( 'uncapturederror', event => console.error( event.error.message ) );
		device.lost.then( info => console.error( 'WebGPU device lost', info.message ) );
		const { vendor, architecture, description, isFallbackAdapter } = device.adapterInfo;
		return { vendor, architecture, description, isFallbackAdapter };

	} );
	console.log( JSON.stringify( { browser: await browser.version(), adapter, ...values } ) );
	assert( adapter.vendor && ! adapter.isFallbackAdapter && ! /swiftshader|llvmpipe|software|warp\b/i.test( JSON.stringify( adapter ) ), 'Hardware WebGPU required' );

	let previous;
	for ( const view of [ 'skyline', 'street', 'flight' ] ) {

		const result = await page.evaluate( measure, view, values );
		const path = output && `${output}-${view}.jpg`;
		const image = await Image.read( await page.screenshot( { path, type: 'jpeg', quality: 95 } ) );
		const thumbnail = image.scale( 0.125 );
		const luma = [];
		for ( let i = 0; i < thumbnail.data.length; i += 4 ) {

			luma.push( ( thumbnail.data[ i ] + 2 * thumbnail.data[ i + 1 ] + thumbnail.data[ i + 2 ] ) / 4 );

		}

		luma.sort( ( a, b ) => a - b );
		const contrast = luma[ Math.floor( luma.length * 0.99 ) ] - luma[ Math.floor( luma.length * 0.01 ) ];
		const changed = previous ? thumbnail.compare( previous, thumbnail.clone(), 0.03 ) / luma.length : null;
		console.log( JSON.stringify( { view, ...result, contrast, changed, path } ) );
		assert( contrast > 4, 'Blank or nearly uniform ' + view + ' frame' );
		if ( previous ) assert( changed > 0.01, 'Image unchanged after cut to ' + view );
		previous = thumbnail;

		if ( view !== 'flight' ) await checkShadows( page, view );
		if ( view === 'street' ) await checkPaving( page );

	}

	if ( mode === 'hybrid' ) {

		const trace = await page.evaluate( checkTransitions );
		console.log( JSON.stringify( trace ) );
		assert( trace.fades > 0 && trace.shadowFrames > 0, 'Expected fades and a shadow during the descent' );
		assert( trace.maxActive > 0 && trace.maxActive <= 256 && trace.finalActive === 0, 'Unexpected allocation on return to altitude' );

	}

}

function checkOpposedLights() {

	const scene = new Scene();
	const camera = new Vector3( 0, 2, 4 );
	const positions = new Float32Array( [ - 2, 3, 0, 0, 2, 3, 0, 0 ] );
	const colors = new Float32Array( [ 1, 1, 1, 10, 1, 1, 1, 10 ] );
	const project = createLanternShadows( scene, 1, positions, colors, 2, 5.5, i => colors[ i * 4 + 3 ] );
	const mapped = [ { index: 0, weight: 0.5, shadow: true } ];
	assert.equal( project( camera, [ 0, 0 ], [], true ), 2, 'Opposed shadows should both survive' );
	assert.equal( project( camera, [ 0, 0 ], mapped, true ), 2, 'Keep the residual shadow during promotion' );
	mapped[ 0 ].weight = 1;
	assert.equal( project( camera, [ 0, 0 ], mapped, true ), 1, 'Avoid a duplicate shadow after promotion' );
	colors[ 7 ] = 0;
	assert.equal( project( camera, [ 0, 0 ], mapped, true ), 0, 'Dark lights cannot cast shadows' );
	colors[ 7 ] = 10;
	assert.equal( project( camera, [ 0, 0 ], [], false ), 0 );
	assert.equal( project( camera.setY( 70 ), [ 0, 0 ], [], true ), 0 );

}

async function checkPaving( page ) {

	// Freeze time and the exact-light assignments. Toggle one pass at a time.
	async function capture( id, enabled ) {

		await page.evaluate( async ( id, enabled ) => {

			const { render, renderer, stats } = window.cityTest;
			const button = document.getElementById( id );
			if ( button.getAttribute( 'aria-pressed' ) !== String( enabled ) ) button.click();
			render( 0.75, 0 );
			await renderer.backend.device.queue.onSubmittedWorkDone();
			if ( id === 'directional' && Boolean( stats.projections ) !== enabled ) throw new Error( 'Projection state mismatch' );

		}, id, enabled );
		return ( await Image.read( await page.screenshot() ) ).data;

	}

	for ( const id of [ 'directional', 'reflections' ] ) {

		const off = await capture( id, false );
		const on = await capture( id, true );
		const sign = id === 'directional' ? - 1 : 1;
		let changed = 0;
		for ( let i = 0; i < on.length; i += 4 ) {

			if ( ( on[ i ] - off[ i ] ) * sign > 4 ) changed ++;

		}

		console.log( JSON.stringify( { id, changed } ) );
		assert( changed > 0, 'Missing street contribution from ' + id );

	}

}

// Compare the exact same instant. At altitude no point light is promoted,
// so the skyline comparison also catches missing city-wide shadow coverage.
async function checkShadows( page, view ) {

	async function capture( enabled ) {

		await page.evaluate( async ( enabled ) => {

			const { renderer, render, moonlight, localShadows, stats } = window.cityTest;
			const button = document.getElementById( 'shadows' );
			if ( button.getAttribute( 'aria-pressed' ) !== String( enabled ) ) button.click();
			render( 0.75, 0 );
			await renderer.backend.device.queue.onSubmittedWorkDone();
			if ( ! moonlight.shadow.map || moonlight.shadow.autoUpdate !== enabled ) throw new Error( 'Moon shadow state mismatch' );
			const active = localShadows.filter( light => light.shadow.map && light.shadow.autoUpdate && light.intensity > 0 );
			if ( active.length !== stats.shadows || ( ! enabled && stats.shadows ) ) throw new Error( 'Local shadow state mismatch' );

		}, enabled );
		return ( await Image.read( await page.screenshot() ) ).data;

	}

	const off = await capture( false );
	const on = await capture( true );
	let darkened = 0;
	for ( let i = 0; i < on.length; i += 4 ) {

		if ( off[ i + 1 ] - on[ i + 1 ] > 8 ) darkened ++;

	}

	const fraction = darkened * 4 / on.length;
	console.log( JSON.stringify( { view, shadowCoverage: fraction } ) );
	assert( fraction > 0.01, 'Shadow toggle barely changes ' + view );

}

// Exercise both directions, separately from timed batches. Verify the upload
// weights against the energy assigned to the individual point lights.
async function checkTransitions() {

	const { renderer, setView, render, stats, shadow, weights } = window.cityTest;
	setView( 'flight' );
	let fades = 0, shadowFrames = 0, maxActive = 0;
	for ( let i = 0; i <= 200; i ++ ) {

		render( i / 10, 0.1 );
		if ( i % 2 === 0 ) await renderer.backend.device.queue.onSubmittedWorkDone();
		let sum = 0, partial = false;
		for ( const weight of weights ) {

			if ( ! ( weight >= 0 && weight <= 1 ) ) throw new Error( 'Invalid grid exclusion' );
			if ( weight > 0 && weight < 1 ) partial = true;
			sum += weight;

		}

		if ( Math.abs( sum - stats.exactWeight ) > 0.001 ) throw new Error( 'Light weight mismatch' );
		if ( partial ) fades ++;
		maxActive = Math.max( maxActive, stats.exact );
		if ( stats.shadows >= 1 && shadow.intensity > 0 && shadow.shadow.map && shadow.shadow.autoUpdate ) shadowFrames ++;

	}

	return { fades, shadowFrames, maxActive, finalActive: stats.exact };

}

async function measure( view, { warmup, frames, mode, lights } ) {

	const { renderer, setView, render, stats } = window.cityTest;
	const { queue } = renderer.backend.device;
	setView( view );
	const samples = [];
	const batch = frames % 2 === 0 ? 2 : 1;
	const delta = 1 / 30;
	await queue.onSubmittedWorkDone();

	for ( let i = - warmup; i < frames; ) {

		const size = i < 0 ? Math.min( - i, batch ) : batch;
		const start = performance.now();
		for ( let j = 0; j < size; j ++ ) {

			await render( ( i + warmup + j ) * delta, delta );
			const { count, exact, shadows, gridWeight, exactWeight } = stats;
			if ( count !== lights || ! ( shadows >= 0 && shadows <= exact && exact <= count ) ||
				! ( gridWeight >= 0 && exactWeight >= 0 && exactWeight <= exact && Math.abs( gridWeight + exactWeight - count ) < 0.001 ) ||
				( mode === 'grid' && exact !== 0 ) ) {

				throw new Error( 'Invalid light allocation at ' + view + ' frame ' + i + ': ' + JSON.stringify( stats ) );

			}

		}

		await queue.onSubmittedWorkDone();
		if ( i >= 0 ) samples.push( ( performance.now() - start ) / size );
		i += size;

	}

	if ( mode === 'hybrid' && view === 'street' && warmup + frames > 10 && stats.shadows < 1 ) throw new Error( 'No street shadows' );

	const sorted = samples.slice().sort( ( a, b ) => a - b );
	const middle = Math.floor( sorted.length / 2 );
	const medianMs = ( sorted[ middle ] + sorted[ Math.floor( ( sorted.length - 1 ) / 2 ) ] ) / 2;
	const p95Ms = sorted[ Math.ceil( sorted.length * 0.95 ) - 1 ];
	return { batch, samples, medianMs, p95Ms, stats };

}
