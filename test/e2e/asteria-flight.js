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
	await page.click( '#submerge' );
	const dive = await advance( 11, 0.1 );
	assert.equal( dive.mode, 'flight' );
	assert( Number( dive.depth ) > 100 );
	assert.equal( Number( dive.engineAngle ), 90 );
	await page.keyboard.down( 'w' );
	const swim = await advance( 2, 0.06 );
	assert( dive.z - swim.z > 175 );
	assert( Math.abs( dive.depth - swim.depth ) < 12 );
	assert.equal( Number( swim.engineAngle ), 0 );
	await page.keyboard.down( 'Shift' );
	const boost = await advance( 1.3, 0.065 );
	assert( swim.z - boost.z > 287 );
	await page.keyboard.up( 'Shift' );
	await page.keyboard.down( 'f' );
	const brake = await advance( 0.4, 0.05 );
	assert( boost.z - brake.z < 16 );
	await page.keyboard.up( 'f' );
	await page.keyboard.up( 'w' );
	await page.keyboard.press( 't' );
	assert.equal( Number( ( await advance( 1.6, 0.1 ) ).engineAngle ), 90 );
	await page.click( '#nozzles' );
	assert.equal( Number( ( await advance( 1.6, 0.1 ) ).engineAngle ), 0 );
	await page.click( '#nozzles' );
	await page.click( '#flight-camera' );
	assert( ( await advance( 1 ) ).cockpit );
	await page.keyboard.press( 'b' );
	assert.equal( Number( ( await advance( 5, 0.1 ) ).depth ), 0 );
	await page.keyboard.down( 'x' );
	await advance( 3, 0.08 );
	await page.keyboard.up( 'x' );
	assert( Number( ( await advance( 0.3 ) ).depth ) > 30 );
	await page.click( '#touchdown' );
	assert.equal( ( await advance( 11 ) ).mode, 'landed' );

	// One held key from the pad, through both render scales, and back.
	// The HUD and original canvas stay attached across each handoff.
	await page.keyboard.down( 'Space' );
	const climb = await advance( 12.6, 0.1 );
	assert.equal( climb.mode, 'space' );
	assert.equal( climb.active, true );
	assert( Number( climb.radialFacing ) > 0.99, 'Nose should point away from Earth on ascent' );
	assert.equal( await page.evaluate( () => window.galaxy.controls.enabled ), false );
	const range = () => page.evaluate( () => window.galaxy.controls.getDistance() );
	const orbit = await range();
	await advance( 24, 0.1 );
	await page.keyboard.up( 'Space' );
	assert( await range() > orbit * 1e8 );
	assert( await page.evaluate( () => document.body.classList.contains( 'universe' ) ) );
	await page.keyboard.press( 'c' );
	const far = await range();
	await page.keyboard.down( 'ArrowRight' );
	await advance( 0.65, 0.08 );
	await page.keyboard.up( 'ArrowRight' );
	assert( Math.abs( await range() - far ) < far * 1e-8 );
	await page.keyboard.press( 'c' );
	await page.keyboard.down( 'x' );
	await advance( 37, 0.1 );
	await page.keyboard.up( 'x' );
	const landed = await advance( 6 );
	assert.equal( landed.mode, 'landed' );
	assert.equal( landed.planet, 'Earth' );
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
	assert.equal( await page.$eval( '#submerge', button => button.hidden ), true );
	await page.click( '#orbit' );
	assert.equal( ( await advance( 13 ) ).active, false );
	assert.equal( await page.evaluate( () => window.galaxy.controls.enabled ), true );
	await page.click( '#system-planet-4' );
	await advance( 5 );
	assert.equal( await page.$eval( '#land-planet', button => button.hidden ), true );
	await page.click( '#pilot-space' );
	assert.equal( ( await advance( 0.5 ) ).mode, 'space' );
	const beforeCruise = await range();
	await page.click( '#cruise' );
	await advance( 1.5, 0.1 );
	await page.click( '#cruise' );
	assert( await range() > beforeCruise * 2 );
	await page.keyboard.press( 'Escape' );
	assert.equal( ( await advance( 0.25 ) ).active, false );
	assert( await page.evaluate( () => window.galaxy.controls.enabled ) );
	// Cross the whole Earth in one boosted step without selecting it.
	// Only set the start pose. The pilot and normal frame loop own the rest.
	await page.goto( url + '?here&system&time=0&benchmark' );
	await page.waitForFunction( () => !! window.galaxy );
	const newCanvas = await page.evaluateHandle( () => window.galaxy.renderer.domElement );
	await page.evaluate( () => {

		const { planets, camera } = window.galaxy;
		const earth = planets[ 2 ];
		const centre = earth.mesh.getWorldPosition( camera.position.clone() );
		camera.position.copy( centre );
		camera.position.y += 3.22 * earth.size;
		camera.lookAt( centre );

	} );
	await page.click( '#pilot-space' );
	await page.keyboard.down( 'w' );
	await page.keyboard.down( 'Shift' );
	const contact = await page.evaluate( canvas => {

		const g = window.galaxy;
		g.frame( 0.1 );
		g.frame( 0.1 );
		if ( g.renderer.domElement !== canvas ) throw Error( 'Lost original canvas' );

		return { ...document.querySelector( '#flight-hud' ).dataset };

	}, newCanvas );
	await page.keyboard.up( 'Shift' );
	await page.keyboard.up( 'w' );
	assert.equal( contact.terrain, 'geographic' );
	assert.equal( contact.mode, 'flight' );
	assert.equal( await page.$eval( '#flight-world', e => e.textContent ), 'Earth' );
	assert.deepEqual( errors, [] );
	console.log( 'Passed surface, diving, cockpit, Earth to cosmic web and back, Mars transfer and unselected entry.' );

} finally {

	if ( browser ) await browser.close();
	server.close();

}
