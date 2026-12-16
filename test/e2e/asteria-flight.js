// Run with node test/e2e/asteria-flight.js on a WebGPU-capable machine.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import puppeteer from 'puppeteer';
import { createServer } from '../../utils/server.js';

const server = createServer();
let browser;

try {

	server.listen( 0, '127.0.0.1' );
	await once( server, 'listening' );
	const url = process.argv[ 2 ] || 'http://127.0.0.1:' + server.address().port + '/examples/webgpu_lights_galaxy.html';
	browser = await puppeteer.launch( { headless: true, args: [ '--enable-unsafe-webgpu' ] } );
	const page = await browser.newPage();
	const errors = [];
	page.on( 'pageerror', error => errors.push( error.message ) );
	page.on( 'console', msg => {

		if ( msg.type() === 'error' ) errors.push( msg.text().slice( 0, 600 ) );

	} );
	await page.emulateMediaFeatures( [ { name: 'prefers-reduced-motion', value: 'no-preference' } ] );
	await page.setViewport( { width: 1080, height: 680 } );
	await page.goto( url + '?benchmark&intro' );
	await page.waitForFunction( () => !! window.galaxy, { timeout: 30000 } );
	const steps = await page.evaluate( async () => {

		const g = window.galaxy;
		g.frame( 9 );
		const zoom = [];
		for ( let i = 0; i < 64; i ++ ) {

			const before = g.controls.getDistance();
			g.frame( 0.25 );
			zoom.push( Math.log( before / g.controls.getDistance() ) );
			if ( i % 4 === 3 ) await g.renderer.backend.device.queue.onSubmittedWorkDone();

		}

		g.frame( 2 );
		await g.renderer.backend.device.queue.onSubmittedWorkDone();
		return zoom;

	} );
	assert( Math.min( ...steps ) > 0.1 && Math.max( ...steps ) - Math.min( ...steps ) < 1e-6, 'Uneven zoom on the way to Sol' );
	assert.equal( await page.$eval( '#system-name', el => el.textContent ), 'Sol' );
	console.log( 'Zoom per quarter second', Math.exp( Math.min( ...steps ) ), Math.exp( Math.max( ...steps ) ) );
	await page.goto( url + '?benchmark&system&here&planet=2' );
	await page.waitForFunction( () => !! window.galaxy, { timeout: 30000 } );
	const canvas = await page.evaluateHandle( () => {

		const { renderer } = window.galaxy;
		renderer.backend.device.addEventListener( 'uncapturederror', event => console.error( event.error.message ) );
		return renderer.domElement;

	} );

	async function advance( t, maxStep = 0.35 ) {

		const result = await page.evaluate( async ( canvas, seconds, step ) => {

			const g = window.galaxy;
			const count = Math.ceil( seconds / step );
			const queue = g.renderer.backend.device.queue;
			for ( let i = 0; i < count; ++ i ) {

				g.frame( seconds / count );
				if ( i % 4 === 3 ) await queue.onSubmittedWorkDone();

			}

			await queue.onSubmittedWorkDone();
			const hud = document.querySelector( '#flight-hud' );
			if ( g.renderer.domElement !== canvas || ! canvas.isConnected ) throw Error( 'Lost original canvas' );
			return { ...hud.dataset, active: ! hud.hidden, planet: document.querySelector( '#system-name' ).textContent, cockpit: hud.classList.contains( 'cockpit' ) };

		}, canvas, t, maxStep );
		assert.deepEqual( errors, [] );
		return result;

	}

	assert.equal( ( await advance( 5 ) ).planet, 'Earth' );
	assert.equal( await page.$eval( '#system-planet-2', b => b.dataset.moons ), '1' );
	await page.click( '#land-planet' );
	const arrival = await advance( 6 );
	assert.equal( arrival.mode, 'entry' );
	assert( Number( arrival.altitude ) > 10000 );
	assert.equal( ( await advance( 14 ) ).mode, 'landed' );
	await page.click( '#disembark' );
	const before = await advance( 1 );
	assert.equal( before.mode, 'walk' );
	await page.keyboard.down( 'w' );
	const after = await advance( 1, 0.08 );
	await page.keyboard.up( 'w' );
	assert( Number( before.z ) - Number( after.z ) > 1 );
	await page.click( '#board' );
	await advance( 1.5 );
	await page.click( '#takeoff' );
	const hover = await advance( 2.1, 0.075 );
	assert.equal( hover.mode, 'flight' );
	assert( Number( hover.altitude ) > 3 );
	await page.click( '#flight-camera' );
	await page.click( '#flight-weather' );
	assert( ( await advance( 1 ) ).cockpit );
	await page.select( '#flight-route', '3' );
	assert.equal( ( await advance( 1 ) ).mode, 'ascent' );
	const destination = await advance( 31 );
	assert.equal( destination.planet, 'Mars' );
	assert.equal( destination.mode, 'flight' );
	await page.click( '#orbit' );
	assert.equal( ( await advance( 13 ) ).active, false );
	assert.equal( await page.evaluate( () => window.galaxy.controls.enabled ), true );
	await page.click( '#system-planet-4' );
	await advance( 5 );
	assert.equal( await page.$eval( '#land-planet', button => button.hidden ), true );
	console.log( 'Passed Earth descent, walk, VTOL, cockpit, Mars transfer and giant controls.' );

} finally {

	if ( browser ) await browser.close();
	server.close();

}
