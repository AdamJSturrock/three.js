import { createCockpit } from './AsteriaCockpit.js';
import { createVTOL } from './AsteriaVTOL.js';
import * as THREE from 'three/webgpu';
import { createSky } from './AsteriaSky.js';
import { createTerrain } from './AsteriaTerrain.js';
import { createWater } from './AsteriaWater.js';
import { createFlora } from './AsteriaFlora.js';
import { createShip } from './AsteriaShip.js';
import { createPilot } from './AsteriaPilot.js';
import { createDrive } from './AsteriaDrive.js';
import { createOutpost } from './AsteriaOutpost.js';

const { clamp, smoothstep, lerp, damp } = THREE.MathUtils;
const element = id => document.getElementById( id );
const range = n => n >= 1000 ? ( n / 1000 ).toLocaleString( 'en', { maximumFractionDigits: 1 } ) + ' km' : Math.round( n ) + ' m';
const tau = Math.PI * 2;

export function canLand( planet ) {

	return ! [ 'gas', 'neptune' ].includes( planet.surface );

}

// The host scene uses compressed orbital separations. Rebase the selected sphere
// at its sub-camera point, preserving angular size, pole, spin and viewing ray.
// All coordinates in this frame, including camera clearance, are in metres.
function surfaceFrame( body, orbitCamera, distance ) {

	const { planet } = body;
	const radius = planet.radius * 6371000;
	const orbit = radius * ( distance / body.size - 1 );
	const seed = planet.seed >>> 0;
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera( orbitCamera.fov, orbitCamera.aspect, 0.1, 12 * radius );
	camera.rotation.order = 'YXZ';
	camera.rotation.x = - Math.PI / 2;
	const north = camera.quaternion.clone().multiply( orbitCamera.quaternion.clone().invert() );
	const globe = body.mesh.clone();
	globe.geometry = new THREE.SphereGeometry( 1, 384, 256 );
	globe.quaternion.premultiply( north );
	globe.position.set( 0, - radius, 0 );
	globe.scale.setScalar( radius );
	scene.add( globe );

	const sun = new THREE.Vector3( - 0.44, 0.42, - 0.78 ).normalize();
	const key = new THREE.DirectionalLight( 0xfff0d7, 2.2 );
	key.position.copy( sun ).multiplyScalar( 100 );
	scene.add( new THREE.HemisphereLight( 0xfffafa, 0x887463, 1.45 ), key );
	key.castShadow = true;
	key.shadow.mapSize.setScalar( innerWidth > 750 ? 2048 : 1024 );
	key.shadow.camera.left = key.shadow.camera.bottom = - 48;
	key.shadow.camera.right = key.shadow.camera.top = 48;
	key.shadow.camera.far = 230;
	key.shadow.normalBias = 0.045;
	key.shadow.bias = - 0.0002;
	key.shadow.camera.updateProjectionMatrix();
	scene.add( key.target );
	scene.fog = new THREE.FogExp2( 0xb5d6ee, 0.000075 );
	const options = { scene, planet, radius, seed, sun, camera, albedo: body.map };
	const sky = createSky( options );
	const solid = canLand( planet );
	const wet = [ 'earth', 'ocean' ].includes( planet.surface );
	const terrain = solid ? createTerrain( options ) : null;
	options.terrain = terrain;
	const water = solid ? createWater( options ) : null;
	const flora = solid ? createFlora( options ) : null;
	const outpost = solid ? createOutpost( options ) : null;
	const ship = createShip();
	scene.add( ship.group, camera );
	scene.traverse( mesh => {

		if ( mesh.isMesh && ! mesh.material.transparent && mesh.geometry !== globe.geometry && mesh.material.fog ) {

			mesh.castShadow = mesh.receiveShadow = true;

		}

	} );
	const cabin = createCockpit( camera );
	const jets = createVTOL( ship.group );

	// A soft contact shadow gives the landing gear a reference as it settles.
	const shade = new Uint8Array( 4 * 64 * 64 );
	for ( let i = 0; i < 4096; ++ i ) {

		const r = Math.hypot( ( i % 64 - 31.5 ) / 32, ( ( i >> 6 ) - 31.5 ) / 32 );
		shade[ i * 4 + 1 ] = 255 * ( 1 - smoothstep( r, 0.12, 1 ) );

	}

	const shadowMap = new THREE.DataTexture( shade, 64, 64 );
	shadowMap.needsUpdate = true;
	const shadow = new THREE.Mesh( new THREE.PlaneGeometry( 14, 18 ), new THREE.MeshBasicMaterial( { alphaMap: shadowMap, color: 0x0, transparent: true, depthWrite: false } ) );
	shadow.rotation.order = 'YXZ';
	shadow.rotation.x = - Math.PI / 2;
	scene.add( shadow );

	const sea = ( x, z ) => - ( x * x + z * z ) / ( radius + Math.sqrt( Math.max( 0, radius ** 2 - x ** 2 - z ** 2 ) ) );
	const ground = ( x, z ) => solid ? Math.max( terrain.heightAt( x, z ), outpost.heightAt( x, z ), wet ? sea( x, z ) : - Infinity ) : sea( x, z ) + 620;
	const eye = body.localEye.value.clone();
	const inv = globe.quaternion.clone().invert();
	function draw( renderer, time, height, dt, thrust, heat, landed, cockpit, speed, extend ) {

		const { x, y, z } = camera.position;
		const altitude = Math.max( 0, y - sea( x, z ) );
		camera.aspect = renderer.domElement.width / renderer.domElement.height;
		camera.near = clamp( height * 0.0009, 0.065, ship.group.visible ? 2 : radius * 0.01 );
		camera.far = altitude < 12000 && solid ? 320000 : Math.max( 480000, altitude + radius * 4 );
		if ( cockpit ) camera.near = 0.05;
		camera.updateProjectionMatrix();
		cabin.update( dt, { active: cockpit, heat, thrust, speed, altitude: height, time } );
		jets.update( dt, { time, altitude: height, power: landed ? 0 : 1 - smoothstep( height, 8, 120 ), wet: wet && terrain.heightAt( x, z ) < sea( x, z ) } );
		sky.update( x, z, altitude, time );
		key.shadow.autoUpdate = altitude < 430;
		key.target.position.set( x, ground( x, z ), z );
		key.position.copy( key.target.position ).addScaledVector( sun, 100 );
		key.intensity = damp( key.intensity, scene.fog.density > 0.00019 ? 0.44 : 2.2, 3.5, dt );
		const cover = 1 - smoothstep( altitude, 17000, 88000 );
		globe.visible = ! solid || altitude > 11500;
		globe.scale.setScalar( radius - ( solid ? 2300 * cover : 0 ) );
		body.localEye.value.subVectors( camera.position, globe.position ).applyQuaternion( inv ).divideScalar( radius );
		if ( solid && cover > 0 ) {

			terrain.update( x, z, altitude, time );
			water.update( x, z, altitude, time );
			flora.update( x, z, height, time );
			outpost.update( x, z, height, time );

		}

		terrain?.setFade( cover );
		water?.setFade?.( cover );
		ship.update( dt, { time, thrust, heat, landed, gear: extend } );
		const p = ship.group.position;
		const floor = ground( p.x, p.z );
		shadow.visible = solid && p.y - floor < 35;
		if ( shadow.visible ) {

			shadow.position.set( p.x, floor + 0.18, p.z );
			shadow.rotation.y = ship.group.rotation.y;
			shadow.material.opacity = 0.6 * ( 1 - smoothstep( p.y - floor, 0, 35 ) );

		}

		renderer.render( scene, camera );

	}

	function dispose() {

		for ( const layer of [ terrain, water, flora, outpost, sky, jets, cabin, ship ] ) layer?.dispose();
		key.shadow.dispose();
		shadowMap.dispose();
		shadow.material.dispose();
		shadow.geometry.dispose();
		globe.geometry.dispose();
		body.localEye.value.copy( eye );

	}

	return { radius, orbit, planet, solid, wet, camera, ship, sky, terrain, ground, sea, outpost, draw, dispose };

}

// Monotone cubic through orbital, atmospheric and final-approach waypoints.
// Slopes are in metres per second. Log altitude avoids a stall above the clouds.
function altitudeAt( t, orbit ) {

	const profile = [
		[ 0, orbit, 0 ], [ 3.8, 116000, - 24600 ], [ 7, 49000, - 19000 ],
		[ 9.5, 9700, - 6600 ], [ 12, 950, - 880 ], [ 15, 56, - 38 ], [ 18, 1, 0 ]
	];
	for ( let i = 1; i < profile.length; i ++ ) {

		const [ a, p, v ] = profile[ i - 1 ], [ b, q, w ] = profile[ i ];
		if ( t > b ) continue;
		const u = clamp( ( t - a ) / ( b - a ), 0, 1 );
		const y = lerp( Math.log( p ), Math.log( q ), u * u * ( 3 - 2 * u ) );
		return Math.exp( y + u * ( 1 - u ) * ( b - a ) * ( ( 1 - u ) * v / p - u * w / q ) ) - 1;

	}

	return 0;

}

export function createFlight( renderer, soundtrack, renderOrbit ) {

	const canvas = renderer.domElement;
	const pilot = createPilot( { canvas } );
	const drive = createDrive( { canvas } );
	const hud = element( 'flight-hud' );
	const reduce = matchMedia( '(prefers-reduced-motion: reduce)' );
	const position = new THREE.Vector3(), velocity = new THREE.Vector3();
	const orientation = new THREE.Euler( 0, 0, 0, 'YXZ' );
	const direction = new THREE.Vector3(), scratch = new THREE.Vector3();
	const start = new THREE.Vector3(), previous = new THREE.Vector3();
	const aim = new THREE.Quaternion(), from = new THREE.Quaternion();
	const chase = new THREE.Vector3();
	let world, mode = 'idle', time = 0, phase = 0, heat = 0, thrust = 0, weather = 'auto';
	let yaw = 0, pitch = 0, bank = 0, transition = 0, duration = 0;
	let speed = 0, height = 0, cockpit = false, jump = false, wheel = 0, touchLift = 0;
	let homeSite = false, lift = false, startHeight = 0, startYaw = 0, startPitch = 0;
	let exposure, shadows;

	function effects( dt, warp = 0 ) {

		const state = {
			time, speed, heat, thrust, warp, mode, altitude: height, storm: weather === 'storm',
			wet: world?.wet, atmosphere: world?.planet.atmosphere
		};
		soundtrack.flight( state );
		if ( reduce.matches ) state.warp = state.heat = 0;
		drive.update( dt, state );

	}

	function setMode( next, seconds = 0 ) {

		from.copy( world.camera.quaternion );
		start.copy( world.camera.position );
		transition = 0;
		duration = seconds;
		mode = next;
		previous.copy( position );
		if ( next !== 'flight' ) cockpit = false;
		hud.dataset.mode = next;
		hud.classList.toggle( 'cockpit', cockpit );
		pilot.update( 0, next );
		wheel = 0;
		touchLift = 0;
		velocity.setScalar( 0 );
		const entry = mode === 'entry', walk = mode === 'walk', flight = mode === 'flight', parked = mode === 'landed';
		element( 'flight-weather' ).hidden = ! world.planet.atmosphere || ! world.wet && world.planet.surface !== 'cloud';
		element( 'takeoff' ).hidden = ! parked;
		element( 'disembark' ).hidden = ! parked;
		element( 'board' ).hidden = ! walk;
		element( 'orbit' ).hidden = mode === 'ascent';
		element( 'manual' ).hidden = ! entry && mode !== 'landing';
		element( 'touchdown' ).hidden = ! flight || ! world.solid;
		element( 'flight-camera' ).hidden = ! flight;
		element( 'flight-lift' ).hidden = ! flight;
		element( 'flight-map' ).hidden = ! world.outpost?.position || ! walk && ! flight;
		element( 'pilot-hint' ).textContent = matchMedia( '(pointer: coarse)' ).matches ?
			( flight || walk ? 'Drag left to move · Drag right to look' : '' ) :
			walk ? 'WASD to walk · Drag to look · Shift to run · Space to jump · E to board' :
				flight ? 'WASD to fly · Drag to steer · Q/E to roll · Space/X to climb or dive · Shift to boost' :
					parked ? 'E to walk · Space to take off' : '';

	}

	function launch( body, camera, distance, land ) {

		world = surfaceFrame( body, camera, distance );
		exposure = renderer.toneMappingExposure;
		shadows = renderer.shadowMap.enabled;
		renderer.shadowMap.enabled = true;
		document.body.classList.add( 'piloting' );
		hud.hidden = false;
		time = phase = heat = thrust = yaw = bank = height = speed = 0;
		cockpit = false;
		weather = 'auto';
		element( 'flight-weather' ).textContent = 'Weather · Auto';
		element( 'flight-camera' ).textContent = 'Cockpit';
		element( 'flight-world' ).textContent = body.planet.name;
		element( 'flight-radius' ).textContent = body.planet.kind + ' · ' + range( 2 * world.radius ) + ' across';
		lift = false;
		position.set( 0, world.orbit, 0 );
		previous.copy( position );
		world.camera.position.copy( position );
		world.ship.group.position.copy( position );
		pitch = - Math.PI / 2;
		setMode( land && world.solid ? 'entry' : 'approach' );
		element( 'manual' ).hidden = false;

	}

	function finish() {

		world.dispose();
		world = null;
		hud.hidden = true;
		document.body.classList.remove( 'piloting' );
		mode = 'idle';
		pilot.update( 0, 'idle' );
		renderer.toneMappingExposure = exposure;
		renderer.shadowMap.enabled = shadows;
		speed = heat = thrust = height = 0;
		effects( 0 );

	}

	function orbit() {

		if ( ! world || mode === 'ascent' ) return;
		if ( mode === 'walk' ) board();
		const { x, y, z } = position;
		startHeight = y - world.ground( x, z );
		startYaw = yaw % tau;
		startPitch = pitch;
		setMode( 'ascent', 0.8 );
		chase.copy( position );
		phase = 0;

	}

	function manual() {

		if ( ! world || ! [ 'entry', 'approach', 'landing', 'landed' ].includes( mode ) ) return;
		lift = mode === 'landed';
		if ( lift ) {

			phase = 0;
			pitch = - 0.09;

		}

		pitch = clamp( pitch, - 1.52, 1.52 );
		setMode( 'flight', 0.7 );
		previous.copy( position );

	}

	function touchdown() {

		if ( mode !== 'flight' || ! world.solid ) return;
		chase.copy( position );
		startHeight = position.y - world.ground( position.x, position.z );
		startYaw = yaw;
		startPitch = pitch;
		// Put a wet or obstructed approach on the surveyed landing site.
		const { x, z } = position;
		homeSite = world.wet && world.terrain.heightAt( x, z ) < world.sea( x, z ) + 1 || world.outpost.position && Math.hypot( world.outpost.position.x - x, world.outpost.position.z - z ) < 24;
		phase = 0;
		setMode( 'landing', 0.65 );

	}

	function walk() {

		if ( mode !== 'landed' ) return;
		position.addScaledVector( direction.set( Math.cos( yaw ), 0, Math.sin( yaw ) ), 6.6 );
		position.y = world.ground( position.x, position.z );
		pitch = - 0.05;
		setMode( 'walk', 0.85 );

	}

	function board() {

		if ( mode !== 'walk' ) return;
		position.copy( world.ship.group.position );
		yaw = - world.ship.group.rotation.y;
		pitch = - 0.13;
		setMode( 'landed', 1.1 );

	}

	function weatherToggle() {

		weather = weather === 'auto' ? 'storm' : weather === 'storm' ? 'clear' : 'auto';
		world.sky.setWeather( weather );
		element( 'flight-weather' ).textContent = 'Weather · ' + weather[ 0 ].toUpperCase() + weather.slice( 1 );

	}

	element( 'orbit' ).onclick = orbit;
	element( 'manual' ).onclick = element( 'takeoff' ).onclick = manual;
	element( 'touchdown' ).onclick = touchdown;
	element( 'board' ).onclick = board;
	element( 'disembark' ).onclick = walk;
	element( 'flight-weather' ).onclick = weatherToggle;
	element( 'flight-camera' ).onclick = () => {

		cockpit = ! cockpit;
		element( 'flight-camera' ).textContent = cockpit ? 'Chase' : 'Cockpit';
		hud.classList.toggle( 'cockpit', cockpit );
		from.copy( world.camera.quaternion );
		start.copy( world.camera.position );
		transition = 0;
		duration = 0.42;

	};

	for ( const id of [ 'rise', 'dive' ] ) {

		const button = element( id );
		button.onpointerdown = event => {

			button.setPointerCapture( event.pointerId );
			touchLift = id === 'rise' ? 1 : - 1;

		};

		button.onlostpointercapture = () => touchLift = 0;

	}

	window.addEventListener( 'keydown', event => {

		if ( ! world || event.repeat || event.metaKey || event.ctrlKey || event.altKey ) return;
		if ( event.code === 'Escape' && ! document.pointerLockElement ) orbit();
		if ( event.code === 'KeyV' && mode === 'flight' ) element( 'flight-camera' ).click();
		if ( event.code === 'KeyL' && mode === 'flight' ) touchdown();
		if ( event.code === 'KeyE' ) {

			if ( mode === 'landed' ) walk();
			else if ( mode === 'walk' ) board();

		}

		if ( event.code === 'Space' && mode === 'landed' ) {

			event.preventDefault();
			manual();

		}

	}, true );
	canvas.addEventListener( 'wheel', event => {

		if ( ! world ) return;
		event.preventDefault();
		if ( mode === 'flight' ) wheel = clamp( wheel + event.deltaY * 0.012, - 1, 1 );
		else if ( event.deltaY > 0 && ( mode === 'entry' || mode === 'approach' ) ) orbit();
		else if ( event.deltaY < 0 && mode === 'landed' ) walk();
		else if ( event.deltaY > 0 && mode === 'walk' ) board();
		else if ( event.deltaY > 0 && mode === 'landed' ) orbit();

	}, { passive: false } );

	function steer( dt, input ) {

		const { solid, radius, ground, outpost, sea, terrain } = world;
		const walk = mode === 'walk';
		yaw += input.yaw;
		pitch = clamp( pitch + input.pitch, - 1.54, 1.54 );
		bank = damp( bank, walk ? 0 : 0.74 * input.roll + 0.25 * input.strafe, 4, dt );
		orientation.set( walk ? 0 : pitch, - yaw, - bank );
		direction.set( input.strafe, 0, - input.forward ).applyEuler( orientation );
		const limit = walk ? input.boost ? 7.5 : 3.2 : Math.min( 36000000, 34 + 0.005 * height + height ** 0.92 * 0.37 ) * ( input.boost ? 5 : 1 );
		if ( ! walk ) direction.y += input.lift + touchLift + wheel;
		wheel *= Math.exp( - 1.9 * dt );
		direction.clampLength( 0, 1 ).multiplyScalar( limit );
		const fall = velocity.y;
		velocity.lerp( direction, 1 - Math.exp( - dt * ( walk ? 10 : 3.7 ) ) );
		if ( walk ) {

			const jumpNow = input.lift > 0 && ! jump && position.y < ground( position.x, position.z ) + 0.03;
			velocity.y = jumpNow ? 4 : fall - dt * clamp( world.planet.gravity * 9.81, 1, 60 );
			jump = input.lift > 0;

		}

		scratch.copy( position );
		position.addScaledVector( velocity, dt );
		outpost?.resolve( position, walk ? 0.38 : 4.5 );
		const { x, z } = position;
		if ( walk && world.wet && terrain.heightAt( x, z ) < sea( x, z ) - 0.82 ) position.copy( scratch );
		if ( walk ) {

			const ship = world.ship.group.position;
			if ( ( x - ship.x ) ** 2 + ( z - ship.z ) ** 2 < 17 ) position.copy( scratch );

		}

		phase += dt;
		const floor = ground( position.x, position.z ) + ( walk ? 0 : lift && phase < 1.8 ? 4 * smoothstep( phase, 0, 1.8 ) : 2.5 );
		if ( position.y <= floor ) {

			position.y = floor;
			velocity.y = Math.max( 0, velocity.y );

		}

		if ( ! walk && ( position.y > world.orbit * 0.94 || Math.hypot( x, z ) > Math.min( radius * 0.22, solid ? 900000 : 3800000 ) ) ) orbit();
		if ( ! walk && position.y <= floor && ( input.lift < 0 || touchLift < 0 || wheel < - 0.2 ) && solid ) touchdown();

	}

	function course( dt ) {

		const { orbit: far, ground, solid } = world;
		if ( mode === 'entry' || mode === 'approach' ) {

			phase = reduce.matches ? 18 : Math.min( 18, phase + dt );
			if ( mode === 'approach' ) phase = Math.min( phase, solid ? 13.3 : 10.2 );
			const progress = solid ? smoothstep( phase, 6.6, 15.1 ) : smoothstep( phase, 6.7, 11.4 );
			pitch = lerp( - Math.PI / 2, - 0.13, progress );
			position.y = ground( 0, 0 ) + altitudeAt( phase, far - ground( 0, 0 ) + 1 );
			if ( mode === 'approach' && phase >= ( solid ? 13.3 : 10.2 ) ) manual();
			else if ( phase >= 18 ) setMode( 'landed' );

		} else if ( mode === 'landing' ) {

			phase += dt;
			const u = smoothstep( phase, 0, clamp( 2 + Math.log1p( startHeight ) * 0.6, 3, 13 ) );
			position.x = lerp( chase.x, homeSite ? 0 : chase.x, u );
			position.z = lerp( chase.z, homeSite ? 0 : chase.z, u );
			position.y = ground( position.x, position.z ) + Math.expm1( ( 1 - u ) * Math.log1p( startHeight ) );
			pitch = lerp( startPitch, - 0.13, u );
			yaw = startYaw;
			bank *= Math.exp( - dt * 3 );
			if ( u >= 1 ) setMode( 'landed' );

		} else if ( mode === 'ascent' ) {

			phase += dt;
			const u = reduce.matches ? 1 : smoothstep( phase, 0, 10 );
			position.x = chase.x * ( 1 - u );
			position.z = chase.z * ( 1 - u );
			const y = lerp( Math.log1p( startHeight + 5 ), Math.log1p( far - ground( 0, 0 ) + 5 ), u );
			position.y = ground( position.x, position.z ) + Math.expm1( y ) - 5;
			pitch = lerp( startPitch, - Math.PI / 2, smoothstep( u, 0.25, 0.81 ) );
			yaw = startYaw * ( 1 - u );
			bank *= Math.exp( - dt * 3 );
			if ( u >= 1 ) return false;

		}

		return true;

	}

	function pose( dt ) {

		const { camera, ship, ground } = world;
		const walk = mode === 'walk', parked = mode === 'landed' || walk;
		orientation.set( pitch, - yaw, - bank, 'YXZ' );
		aim.setFromEuler( orientation );
		if ( ! walk ) {

			ship.group.position.copy( position );
			ship.group.rotation.set( parked ? 0 : pitch * smoothstep( height, 1, 17 ), - yaw, - bank, 'YXZ' );

		}

		const outside = 1 - smoothstep( height, 105000, 390000 );
		ship.group.visible = walk || ( outside > 0.1 && ! cockpit );
		ship.group.scale.setScalar( smoothstep( outside, 0.1, 0.83 ) );
		camera.position.set( 0, 4.4 + Math.max( 0, 1 - camera.aspect ) * 2.2, 20.5 + Math.max( 0, 1 - camera.aspect ) * 15 ).applyQuaternion( aim ).multiplyScalar( outside );
		if ( cockpit ) camera.position.set( 0, 2.5, - 4.5 ).applyQuaternion( aim );
		if ( walk ) camera.position.set( 0, 1.72 + 0.037 * Math.sin( time * 11 ) * Math.min( 1, speed / 3 ), 0 );
		camera.position.add( position );
		camera.quaternion.copy( aim );
		transition += dt;
		if ( transition < duration ) {

			const t = 1 - smoothstep( transition, 0, duration );
			camera.position.lerp( start, t );
			camera.quaternion.slerp( from, t );

		}

		const { x, z } = camera.position;
		camera.position.y = Math.max( ground( x, z ) + 1.4, camera.position.y );
		camera.fov = lerp( 65, 41, smoothstep( height, 78000, Math.max( 130000, world.orbit ) ) );
		if ( ! reduce.matches ) camera.fov += heat * 5 + Math.min( 8, speed / 1700 ) * outside;

	}

	const labels = { landed: 'Touchdown', walk: 'On foot', flight: 'Free flight', ascent: 'Returning to orbit', landing: 'Landing', entry: 'Descent', approach: 'Approach' };
	function display() {

		const { x, z } = position;
		hud.dataset.x = x.toFixed( 2 );
		hud.dataset.z = z.toFixed( 2 );
		hud.dataset.altitude = height.toFixed( 2 );
		element( 'flight-status' ).textContent = labels[ mode ];
		element( 'flight-alt' ).textContent = range( height );
		element( 'flight-speed' ).textContent = speed < 10 ? speed.toFixed( 1 ) + ' m/s' : range( speed ) + '/s';
		element( 'flight-heat' ).hidden = heat < 0.02;
		element( 'heat-level' ).style.transform = 'scaleX(' + heat + ')';
		const site = world.outpost?.position;
		if ( site && ! element( 'flight-map' ).hidden ) {

			const bearing = Math.atan2( site.x - x, z - site.z ) - yaw;
			element( 'flight-bearing' ).style.transform = 'rotate(' + bearing + 'rad)';
			element( 'flight-distance' ).textContent = range( Math.hypot( site.x - x, site.z - z ) );

		}

		if ( mode === 'walk' ) element( 'board' ).textContent = 'Board ship · ' + range( position.distanceTo( world.ship.group.position ) );

	}

	function update( dt, warp ) {

		time += dt;
		if ( ! world ) {

			effects( dt, warp );
			return false;

		}

		const input = pilot.update( dt, mode );
		if ( mode === 'flight' || mode === 'walk' ) steer( Math.min( 0.1, dt ), input );
		else if ( ! course( dt ) ) {

			finish();
			return false;

		}

		const { x, y, z } = position;
		height = Math.max( 0, y - world.ground( x, z ) );
		speed = dt ? position.distanceTo( previous ) / dt : 0;
		previous.copy( position );

		// Illustrative stagnation heating. Use air speed, not the animation
		// timer. There is no heating in a vacuum or at stationary hover.
		const h = y - world.sea( x, z );
		const density = world.planet.atmosphere / 0.58 * Math.exp( - Math.max( 0, h ) / 8200 ) * ( 1 - smoothstep( h, 90000, 135000 ) );
		const flux = Math.sqrt( density ) * ( Math.min( speed, 40000 ) / 5700 ) ** 3;
		heat = damp( heat, 1 - Math.exp( - flux ), flux > heat ? 4 : 1.2, dt );
		thrust = mode === 'landed' || mode === 'walk' ? 0 : 0.15 + 0.85 * smoothstep( speed, 0, 260 );
		pose( dt );
		renderer.toneMappingExposure = lerp( 1, exposure, smoothstep( height, 90000, world.orbit ) );
		const blend = h > world.radius * 0.51;
		if ( blend ) {

			renderOrbit();
			renderer.autoClear = false;
			renderer.clearDepth();

		}

		world.draw( renderer, time, height, dt, thrust, heat, mode === 'landed' || mode === 'walk', cockpit, speed, height < 17 && ( mode !== 'flight' && mode !== 'ascent' || mode === 'flight' && lift && phase < 0.7 ) );
		if ( blend ) renderer.autoClear = true;
		const drivePower = smoothstep( speed, 60000, 490000 ) * smoothstep( h, 135000, 460000 );
		effects( dt, drivePower );
		display();
		return true;

	}

	return { launch, update, orbit, get active() {

		return !! world;

	} };

}
