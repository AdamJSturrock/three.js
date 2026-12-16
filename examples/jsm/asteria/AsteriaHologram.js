import * as THREE from 'three/webgpu';

// Mount the projector on the coaming. Markers, paths and the selection
// ring share one deck transform, so all of them move with the pilot's head.
export function createProjection( cabin, camera ) {

	const base = new THREE.Group(), globe = new THREE.Group();
	base.name = 'Navigation projector';
	base.visible = false;
	cabin.add( base );
	base.add( globe );
	globe.position.set( 0, 0, - 0.73 );

	const aqua = 0x91fff3, gold = 0xffbf64;
	const matrix = new THREE.Matrix4(), tint = new THREE.Color(), point = new THREE.Vector3();
	const material = { fog: false, toneMapped: false };
	const glow = { ...material, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
	const lens = new THREE.Mesh( new THREE.TorusGeometry( 0.069, 0.003, 6, 48 ), new THREE.MeshBasicMaterial( { ...glow, color: aqua } ) );
	lens.position.set( 0, - 0.383, - 0.73 );
	lens.material.color.multiplyScalar( 4 );
	lens.rotation.x = Math.PI / 2;
	base.add( lens );

	const beam = new THREE.CylinderGeometry( 0.22, 0.065, 0.4, 36, 1, true );
	const light = [], vertices = beam.getAttribute( 'position' );
	for ( let i = 0; i < vertices.count; i ++ ) {

		const strength = vertices.getY( i ) < 0 ? 1 : 0;
		light.push( 0.12 * strength, 0.96 * strength, strength );

	}

	beam.setAttribute( 'color', new THREE.Float32BufferAttribute( light, 3 ) );
	const projection = new THREE.Mesh( beam, new THREE.MeshBasicMaterial( { ...glow, vertexColors: true, opacity: 0.26 } ) );
	projection.position.set( 0, - 0.183, - 0.73 );
	base.add( projection );

	// One draw per layer for the entire star chart. The rim catches
	// light even on the small silhouettes at the back of the volume.
	const sphere = new THREE.SphereGeometry( 1, 20, 14 );
	const normals = sphere.getAttribute( 'normal' ), shades = [];
	for ( let i = 0; i < normals.count; i ++ ) {

		const key = normals.getY( i ) - 0.5 * normals.getX( i );
		const k = 0.5 + 1.2 * Math.max( 0, key ) + 2.6 * ( 1 - Math.abs( normals.getZ( i ) ) ) ** 3;
		shades.push( k, k, k );

	}

	sphere.setAttribute( 'color', new THREE.Float32BufferAttribute( shades, 3 ) );
	const bodies = new THREE.InstancedMesh( sphere, new THREE.MeshBasicMaterial( { ...material, vertexColors: true } ), 32 );
	const halos = new THREE.InstancedMesh( sphere, new THREE.MeshBasicMaterial( { ...glow, opacity: 0.18 } ), 32 );
	const target = new THREE.Mesh( new THREE.RingGeometry( 0.9, 1, 48 ), new THREE.MeshBasicMaterial( { ...glow, color: gold, side: THREE.DoubleSide } ) );
	const paths = new THREE.BufferGeometry();
	const positions = new THREE.BufferAttribute( new Float32Array( 4096 * 3 ), 3 ).setUsage( THREE.DynamicDrawUsage );
	const colors = new THREE.BufferAttribute( new Float32Array( positions.array.length ), 3 ).setUsage( THREE.DynamicDrawUsage );
	paths.setAttribute( 'position', positions );
	paths.setAttribute( 'color', colors );
	const traces = new THREE.LineSegments( paths, new THREE.LineBasicMaterial( { ...glow, vertexColors: true, opacity: 0.66 } ) );
	globe.add( bodies, halos, traces );
	target.material.color.multiplyScalar( 6 );
	base.add( target );
	bodies.frustumCulled = halos.frustumCulled = traces.frustumCulled = false;

	let cursor = 0;
	function vertex( x, y, z ) {

		positions.setXYZ( cursor, x, y, z );
		colors.setXYZ( cursor ++, tint.r, tint.g, tint.b );

	}

	function orbit( x, y, z, r, segments, tilt = 0 ) {

		let a = x + r, b = y, c = z;
		for ( let i = 1; i <= segments; i ++ ) {

			vertex( a, b, c );
			const t = 2 * Math.PI * i / segments;
			a = x + r * Math.cos( t );
			b = y + r * Math.sin( t ) * Math.sin( tilt );
			c = z + r * Math.sin( t ) * Math.cos( tilt );
			vertex( a, b, c );

		}

	}

	function marker( index, x, y, z, r, color, selected ) {

		tint.set( color ).multiplyScalar( selected ? 6 : 3.8 );
		matrix.makeScale( r, r, r ).setPosition( x, y, z );
		bodies.setMatrixAt( index, matrix );
		bodies.setColorAt( index, tint );
		const size = r * ( selected ? 2.4 : 1.85 );
		matrix.makeScale( size, size, size ).setPosition( x, y, z );
		halos.setMatrixAt( index, matrix );
		halos.setColorAt( index, tint );

	}

	function update( chart, active, yaw, tilt, bounds, projected, compact ) {

		const { items, mode, lines } = chart;
		const system = mode === 'system';
		const flat = system && Math.abs( Math.sin( tilt ) ) < 0.74 && ! compact;
		const radius = 0.73 * Math.min( flat ? 0.43 : 0.35, Math.min( bounds.width, bounds.height * ( flat ? 1.2 : 1 ) ) / innerHeight * 0.86 );
		// The small repeater sits on the starboard bank. Expanding it
		// moves the volume onto the central projector for plotting.
		globe.position.x = 0.73 * ( 2 * ( bounds.left + bounds.width / 2 ) - innerWidth ) / innerHeight;
		globe.position.y = 0.73 * ( 1 - ( 2 * bounds.top + bounds.height ) / innerHeight );
		lens.position.x = projection.position.x = globe.position.x;
		lens.scale.setScalar( compact ? 0.62 : 1 );
		const rise = globe.position.y - lens.position.y;
		projection.scale.set( radius / 0.25, rise / 0.4, radius / 0.25 );
		projection.position.y = lens.position.y + rise / 2;
		globe.scale.set( radius, radius, radius * cabin.scale.y );
		globe.rotation.set( tilt, yaw, 0 );
		globe.updateWorldMatrix( true, false );
		matrix.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse ).multiply( globe.matrixWorld );
		// Project the actual 3D centres for pointer picking and labels. This
		// includes head bob, free look and the current lens, even in portrait.
		projected.length = items.length;
		for ( let i = 0; i < items.length; i ++ ) {

			const v = projected[ i ] ||= {};
			v.item = items[ i ];
			point.copy( v.item ).applyMatrix4( matrix );
			v.x = ( 1 + point.x ) * innerWidth / 2 - bounds.left;
			v.y = ( 1 - point.y ) * innerHeight / 2 - bounds.top;
			v.k = 1 - point.z;

		}

		cursor = 0;
		marker( 0, 0, 0, 0, system ? 0.061 : 0.026, chart.color || aqua, true );
		tint.set( aqua ).multiplyScalar( mode === 'web' ? 2.6 : 0.8 );
		orbit( 0, 0, 0, 1.03, 96 );
		if ( lines ) {

			for ( const l of lines ) {

				vertex( l[ 0 ], l[ 1 ], l[ 2 ] );
				vertex( l[ 3 ], l[ 4 ], l[ 5 ] );

			}

		}

		target.visible = !! active;
		for ( let i = 0; i < items.length; i ++ ) {

			const item = items[ i ];
			const { x, y, z } = item;
			const selected = item === active;
			const size = system ? 0.023 + Math.min( 0.025, 0.008 * Math.sqrt( item.size ) ) : selected ? 0.032 : 0.021;
			const r = compact ? 1.4 * size : size;
			marker( i + 1, x, y, z, r, item.color || aqua, selected );
			tint.set( selected ? gold : aqua ).multiplyScalar( selected ? 7.2 : 2.1 );
			if ( system ) {

				orbit( 0, 0, 0, Math.hypot( x, z ), 80 );
				if ( item.rings ) orbit( x, y, z, 1.6 * r, 28, 0.36 );

			} else if ( selected ) {

				vertex( 0, 0, 0 );
				vertex( x, y, z );

			}

			if ( selected ) {

				target.position.copy( item ).applyMatrix4( globe.matrix );
				target.scale.setScalar( radius * ( r + 0.046 ) );

			}

		}

		for ( const group of [ bodies, halos ] ) {

			group.count = items.length + 1;
			group.instanceMatrix.needsUpdate = group.instanceColor.needsUpdate = true;

		}

		paths.setDrawRange( 0, cursor );
		positions.needsUpdate = colors.needsUpdate = true;

	}

	function dispose() {

		base.removeFromParent();
		for ( const mesh of [ lens, projection, bodies, halos, target, traces ] ) {

			mesh.material.dispose();
			if ( mesh !== halos ) mesh.geometry.dispose();
			if ( mesh.isInstancedMesh ) mesh.dispose();

		}

	}

	return { base, update, dispose };

}

// A projected chart on the flight deck. The chart coordinates can be
// schematic. They are never used to steer the ship or position the eye.
export function createHologram( button, onVisit ) {

	const hud = document.getElementById( 'flight-hud' );
	const panel = document.createElement( 'section' );
	panel.id = 'flight-projection';
	panel.className = 'compact';
	panel.setAttribute( 'aria-label', 'Navigation projection' );
	button.setAttribute( 'aria-controls', panel.id );
	panel.innerHTML = `
		<style>
			#flight-projection {position:absolute;bottom:21%;right:max(7vw,78px);width:min(39vw,422px);pointer-events:auto;user-select:none;color:#bcfff4;background:radial-gradient(ellipse,#042034ab,#0315217a 48%,transparent 72%);--dial:clamp(168px,31vh,268px)}
			#flight-projection canvas {display:block;position:static;width:100%;height:min(var(--dial),var(--available,100vh));touch-action:none;pointer-events:auto}
			#flight-projection select {appearance:auto;background:#031a2dc2;color:#aafff1;border:1px solid #9efcee55;font:500 12px system-ui;cursor:pointer;max-width:134px;border-radius:15px;padding:6px 7px;text-align:left}
			#flight-projection .rail {display:flex;align-items:center;gap:4px;background:linear-gradient(95deg,#052134ef,#081a2be6);border-block:1px solid #78ffef63;padding:3px;box-shadow:0 0 20px #1dfdeb19;backdrop-filter:blur(9px);border-radius:12px}
			#flight-projection .cap {display:flex;align-items:center;gap:8px;letter-spacing:.11em;font:600 11px ui-monospace,monospace;text-transform:uppercase;padding-left:10px;text-shadow:0 1px 4px #001018,0 1px 6px #001018;background:linear-gradient(90deg,transparent,#042233ab 30%,#062234b3)}
			#flight-projection .cap:before {content:'';width:6px;height:6px;border-radius:50%;background:#99fef2;box-shadow:0 0 10px #52ffff}
			#flight-projection button {color:inherit;border-radius:9px;font-size:21px;min-width:35px;padding:4px;touch-action:manipulation}
			#flight-projection button.plot {font:600 12px system-ui;padding:10px;color:#032128;background:#a6f8ec}
			#flight-projection button.plot:hover {background:#edfffc}
			#flight-projection button:disabled {opacity:.4}
			#flight-projection .target,#flight-projection .cap span {flex:1;min-width:0}
			#flight-projection b,#flight-projection output,#flight-projection span {display:block;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
			#flight-projection b {color:#ffdb98;font-weight:550}
			#flight-projection output {color:#bcdbea;font:11px ui-monospace,monospace;margin-top:2px}
			@media (pointer:coarse) { #flight-projection button {min-width:40px;min-height:42px} }
			@media (max-width:780px) and (orientation:portrait) {#flight-projection {width:min(410px,100vw - 22px);right:50%;transform:translateX(50%);bottom:39%;--dial:clamp(115px,24vh,250px)} #flight-lift {z-index:1} #flight-hud:has(#flight-projection:not([hidden])) #flight-deck {bottom:max(8px, env(safe-area-inset-bottom))}}
			@media (max-height:570px) and (orientation:landscape) {#flight-projection {width:clamp(260px,43vw,345px);bottom:23%;--dial:clamp(94px,28vh,145px)}}
			@media (max-width:600px) and (orientation:landscape) {#flight-projection {right:60px;bottom:27%}}
			#flight-hud.cockpit #flight-projection {width:min(60vh,54vw);--dial:40vh;left:50%;right:auto;top:50%;bottom:auto!important;transform:translate(-50%,-50%);height:fit-content;background:radial-gradient(ellipse,#00121d33,transparent 80%)}
			#flight-hud.cockpit #flight-projection canvas {height:var(--dial)}
			@media(max-width:780px) and (orientation:portrait) {#flight-hud.cockpit #flight-projection {width:calc(100vw - 26px);--dial:min(31vh,78vw)}}
			@media(max-height:570px) and (orientation:landscape) {#flight-hud.cockpit #flight-projection {width:clamp(266px,50vw,410px);--dial:34vh}}
			#flight-projection.compact,#flight-hud.cockpit #flight-projection.compact {width:clamp(196px,35vh,300px);--dial:clamp(120px,20vh,195px);left:calc(50% + min(28vh,24vw));right:auto;top:56%;bottom:auto;transform:translate(-50%,-50%);height:fit-content;background:radial-gradient(ellipse,#0114214d,transparent 80%)}
			#flight-projection.compact .rail,#flight-projection.compact .cap:before {display:none}
			#flight-projection.compact .cap {padding-left:0;gap:2px;justify-content:center;border-radius:18px;background:#031526ad}
			#flight-projection.compact .cap span {font-size:10px;letter-spacing:.04em;text-align:center}
			#flight-projection.compact canvas {cursor:grab}
			#flight-projection.compact button {font-size:16px}
			@media (orientation:portrait) {
				#flight-hud.cockpit #flight-projection {top:54%;--dial:min(29vh,72vw)}
				#flight-projection.compact,#flight-hud.cockpit #flight-projection.compact {left:calc(50% - 19vw);top:56%;width:min(53vw,252px);--dial:min(18vh,37vw)}
				#flight-projection.compact .cap span {display:none}
			}
			@media (max-height:570px) and (orientation:landscape) {
				#flight-projection.compact,#flight-hud.cockpit #flight-projection.compact {left:calc(50% + 21vw);top:51%;width:164px;--dial:24vh}
				#flight-projection.compact .cap span {display:none}
			}
		</style>
		<div class="cap"><span></span>
			<select aria-label="Chart scale">
				<option value="auto">Auto</option>
				<option value="system">Orbits</option>
				<option value="stars">Nearby stars</option>
				<option value="galaxies">Galaxies</option>
				<option value="web">Cosmic web</option>
			</select>
			<button aria-label="Expand navigation projection">×</button></div>
		<canvas aria-label="Drag to rotate the chart. Tap a destination or use the adjacent arrows."></canvas>
		<div class="rail">
			<button aria-label="Previous destination">‹</button>
			<div class="target" aria-live="polite"><b></b><output></output></div>
			<button aria-label="Next destination">›</button>
			<button class="plot">Plot course ↗</button>
		</div>`;
	hud.append( panel );
	const canvas = panel.querySelector( 'canvas' );
	const ctx = canvas.getContext( '2d' );
	const [ close, back, next, plot ] = panel.querySelectorAll( 'button' );
	const heading = panel.querySelector( 'span' ), name = panel.querySelector( 'b' ), detail = panel.querySelector( 'output' );
	const scope = panel.querySelector( 'select' );
	const bar = document.getElementById( 'flight-bar' ), instruments = document.getElementById( 'instruments' );
	const projected = [];
	const tau = Math.PI * 2;
	let data, chosen, drag, deck, expanded = false, yaw = 0.4, tilt = 0.63, last = 0;

	function toggle( open ) {

		if ( open && document.pointerLockElement ) document.exitPointerLock();
		expanded = open;
		panel.classList.toggle( 'compact', ! open );
		button.setAttribute( 'aria-expanded', String( open ) );
		button.setAttribute( 'aria-pressed', String( open ) );
		button.textContent = open ? 'Shrink chart' : 'Expand chart';
		close.textContent = open ? '×' : '⤢';
		close.setAttribute( 'aria-label', open ? 'Shrink navigation projection' : 'Expand navigation projection' );
		drag = null;
		last = 0;

	}

	toggle( false );
	scope.onchange = () => {

		chosen = null;
		last = 0;
		scope.blur();

	};

	button.onclick = close.onclick = () => toggle( ! expanded );
	plot.onclick = () => {

		if ( ! data?.items.some( item => item.id === chosen ) ) return;
		const id = chosen;
		toggle( false );
		onVisit( data.mode, id );

	};

	function step( delta ) {

		if ( ! data?.items.length ) return;
		const count = data.items.length;
		chosen = data.items[ ( data.items.findIndex( i => i.id === chosen ) + delta + count ) % count ].id;
		last = 0;

	}

	back.onclick = () => step( - 1 );
	next.onclick = () => step( 1 );
	canvas.onpointerdown = e => {

		if ( ! e.isPrimary || e.button !== 0 ) return;
		canvas.setPointerCapture( e.pointerId );
		drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw, tilt, moved: false };

	};

	canvas.onpointermove = e => {

		if ( drag?.id !== e.pointerId ) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
		if ( Math.hypot( dx, dy ) > 4 ) drag.moved = true;
		if ( ! drag.moved ) return;
		yaw = drag.yaw + dx * 0.012;
		tilt = Math.max( - 1.44, Math.min( 1.44, drag.tilt - dy * 0.012 ) );
		last = 0;

	};

	canvas.onpointerup = e => {

		if ( drag?.id !== e.pointerId || drag.moved ) return;
		const rect = canvas.getBoundingClientRect();
		let distance = e.pointerType === 'touch' ? 25 : 15;
		for ( const p of projected ) {

			const d = Math.hypot( p.x - e.clientX + rect.left, p.y - e.clientY + rect.top );
			if ( d < distance ) {

				chosen = p.item.id;
				distance = d;

			}

		}

		if ( ! expanded ) toggle( true );
		last = 0;

	};

	canvas.onlostpointercapture = () => drag = null;

	function update( chart, projection ) {

		if ( deck !== projection ) {

			if ( deck ) deck.base.visible = false;
			deck = projection;
			last = 0;

		}

		const visible = ! hud.hidden && chart && ! document.body.classList.contains( 'clean' );
		if ( deck ) deck.base.visible = !! visible;
		if ( ! visible ) return;
		const now = performance.now();
		if ( last && now - last < ( expanded ? 33 : 60 ) && chart.mode === data?.mode ) return;
		last = now;
		if ( chart.mode !== data?.mode ) chosen = null;
		data = chart;
		const { items, mode, title, lines } = chart;
		const unavailable = chart.systemAvailable === false;
		if ( scope.options[ 1 ].disabled !== unavailable ) scope.options[ 1 ].disabled = unavailable;
		if ( unavailable && scope.value === 'system' ) scope.value = 'auto';
		const system = mode === 'system';
		const active = items.find( item => item.id === chosen ) || items.find( item => item.selected ) || items[ 0 ];
		chosen = active?.id;
		const label = system ? 'Orbits' : mode === 'stars' ? 'Stars' : mode === 'galaxies' ? 'Galaxies' : 'Cosmic web';
		const caption = expanded ? label + ' · ' + title : scope.value === 'auto' ? label : '';
		if ( heading.textContent !== caption ) heading.textContent = caption;
		const target = active?.name || 'Scanning…', distance = active?.detail || '';
		if ( name.textContent !== target ) name.textContent = target;
		if ( detail.textContent !== distance ) detail.textContent = distance;
		if ( plot.disabled !== ! active ) plot.disabled = ! active;
		if ( next.disabled !== ( items.length < 2 ) ) back.disabled = next.disabled = items.length < 2;

		// Keep clear of the wrapped flight buttons on short and touch screens.
		if ( expanded && ! deck && ( innerWidth <= 780 || innerHeight < 570 ) ) {

			const top = bar.getBoundingClientRect().top;
			const meter = instruments.getBoundingClientRect().top;
			const edge = meter > innerHeight / 2 ? Math.min( top, meter ) : top;
			const bottom = Math.max( 8, Math.round( innerHeight - edge ) + 8 ) + 'px';
			const room = Math.max( 84, Math.floor( edge ) - ( innerWidth < innerHeight ? 258 : 151 ) ) + 'px';
			if ( panel.style.bottom !== bottom ) panel.style.bottom = bottom;
			if ( panel.style.getPropertyValue( '--available' ) !== room ) panel.style.setProperty( '--available', room );

		} else if ( panel.style.bottom ) {

			panel.style.removeProperty( '--available' );
			panel.style.removeProperty( 'bottom' );

		}

		const w = canvas.clientWidth, h = canvas.clientHeight;
		if ( ! w || ! h ) return;
		const ratio = Math.min( devicePixelRatio, 2 );
		if ( canvas.width !== Math.round( w * ratio ) || canvas.height !== Math.round( h * ratio ) ) {

			canvas.width = Math.round( w * ratio );
			canvas.height = Math.round( h * ratio );

		}

		ctx.setTransform( ratio, 0, 0, ratio, 0, 0 );
		ctx.clearRect( 0, 0, w, h );
		const amber = '#ffcf83';
		if ( deck ) {

			deck.update( chart, active, yaw, tilt, canvas.getBoundingClientRect(), projected, ! expanded );

		} else {

			drawFlat( items, active, lines, system, w, h, amber );

		}

		projected.sort( ( a, b ) => a.k - b.k || Number( a.item === active ) - Number( b.item === active ) );
		const labels = [];
		for ( const v of projected ) {

			const isTarget = v.item === active;
			if ( ! deck ) drawMarker( v, isTarget, system, amber );
			if ( isTarget ) {

				labels.unshift( v );

			} else if ( labels.length < ( expanded ? 10 : 3 ) ) labels.push( v );

		}

		ctx.globalAlpha = 1;
		ctx.font = '500 11px ui-monospace,monospace';
		const occupied = [];
		ctx.shadowColor = '#011924';
		ctx.shadowBlur = 4;
		for ( const v of labels ) {

			const full = mode === 'stars' ? v.item.name.split( ' ' )[ 0 ] : v.item.name;
			const max = Math.max( 9, Math.floor( w / 18 ) );
			const text = full.length <= max ? full : full.slice( 0, max - 6 ) + '…' + full.slice( - 5 );
			const width = ctx.measureText( text ).width;
			const x = Math.max( 2, Math.min( w - width - 2, v.x - width / 2 ) );
			const y = v.y > 24 ? v.y - 14 : v.y + 22;
			if ( occupied.some( a => Math.abs( y - a.y ) < 14 && x < a.right && x + width > a.left ) ) continue;
			ctx.fillStyle = v.item === active ? amber : '#e3ffff';
			ctx.fillText( text, x, y, width );
			occupied.push( { left: x - 6, right: x + width + 6, y } );

		}

		ctx.shadowBlur = 0;

	}

	function drawFlat( items, active, lines, system, w, h, amber ) {

		const cx = w / 2, cy = h * 0.46;
		const sy = Math.sin( yaw ), dy = Math.cos( yaw ), st = Math.sin( tilt ), dt = Math.cos( tilt );
		const scale = Math.min( w * 0.414, h * 0.4 / ( system ? Math.max( 0.52, Math.abs( st ) ) : 1 ) );
		function project( x, y, z, out ) {

			const d = z * dy - x * sy;
			out.k = 1 / ( 1 - ( y * st + d * dt ) * 0.19 );
			out.x = cx + ( x * dy + z * sy ) * scale * out.k;
			out.y = cy + ( d * st - y * dt ) * scale * out.k;

		}

		const p = {};
		function ring( radius, colour ) {

			ctx.strokeStyle = colour;
			ctx.beginPath();
			for ( let i = 0; i <= 80; i ++ ) {

				project( radius * Math.cos( tau * i / 80 ), 0, radius * Math.sin( tau * i / 80 ), p );
				ctx.lineTo( p.x, p.y );

			}

			ctx.stroke();

		}

		// Light rising from the emitter and the projected reference plane.
		ctx.save();
		ctx.translate( cx, h - 6 );
		ctx.scale( w * 0.45, h );
		const beam = ctx.createRadialGradient( 0, 0, 0, 0, 0, 1 );
		beam.addColorStop( 0, '#93fff75a' );
		beam.addColorStop( 0.14, '#37ddef22' );
		beam.addColorStop( 1, '#0f8bde00' );
		ctx.fillStyle = beam;
		ctx.beginPath();
		ctx.moveTo( - 0.16, 0 );
		ctx.lineTo( - 1, - 1 );
		ctx.lineTo( 1, - 1 );
		ctx.lineTo( 0.16, 0 );
		ctx.fill();
		ctx.restore();
		ctx.lineWidth = 1;
		ctx.strokeStyle = '#91fff7b3';
		ctx.beginPath();
		ctx.ellipse( cx, h - 6, w * 0.08, 2, 0, 0, tau );
		ctx.stroke();
		ctx.setLineDash( [ 2, 5 ] );
		ring( 1.04, '#9debed6b' );
		ctx.setLineDash( [] );
		if ( system ) {

			for ( const item of items ) ring( Math.hypot( item.x, item.z ), item === active ? '#ffcd868e' : '#80eaf952' );

		} else if ( lines?.length ) {

			ctx.strokeStyle = '#75ddff6b';
			ctx.beginPath();
			for ( const l of lines ) {

				project( l[ 0 ], l[ 1 ], l[ 2 ], p );
				ctx.moveTo( p.x, p.y );
				project( l[ 3 ], l[ 4 ], l[ 5 ], p );
				ctx.lineTo( p.x, p.y );

			}

			ctx.stroke();

		}

		ctx.shadowColor = system ? amber : '#87fffe';
		ctx.shadowBlur = 14;
		ctx.fillStyle = '#edfffd';
		ctx.beginPath();
		ctx.arc( cx, cy, system ? 4 : 2.8, 0, tau );
		ctx.fill();
		ctx.shadowBlur = 0;
		projected.length = items.length;
		for ( let i = 0; i < items.length; i ++ ) {

			const v = projected[ i ] ||= {};
			v.item = items[ i ];
			project( v.item.x, v.item.y, v.item.z, v );

		}

	}

	function drawMarker( v, isTarget, system, amber ) {

		const colour = isTarget ? amber : v.item.color || '#85eafa';
		const size = ( system ? 3.8 : 2 ) * v.k + ( isTarget ? 1.5 : 0 );
		ctx.globalAlpha = isTarget ? 1 : Math.min( 1, v.k * v.k );
		ctx.fillStyle = colour;
		ctx.beginPath();
		ctx.arc( v.x, v.y, size * 1.95, 0, tau );
		ctx.globalAlpha *= 0.2;
		ctx.fill();
		ctx.globalAlpha *= 5;
		ctx.beginPath();
		ctx.arc( v.x, v.y, size, 0, tau );
		ctx.fill();
		if ( isTarget ) {

			ctx.strokeStyle = amber;
			ctx.beginPath();
			ctx.arc( v.x, v.y, size + 4, 0, tau );
			ctx.stroke();

		}

	}

	return { update, get scope() {

		return scope.value;

	} };

}
