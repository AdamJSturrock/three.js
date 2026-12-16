// A projected chart on the flight deck. The chart coordinates can be
// schematic. They are never used to steer the ship or position the eye.
export function createHologram( button, onVisit ) {

	const hud = document.getElementById( 'flight-hud' );
	const panel = document.createElement( 'section' );
	panel.id = 'flight-projection';
	panel.hidden = true;
	panel.setAttribute( 'aria-label', 'Navigation projection' );
	button.setAttribute( 'aria-controls', panel.id );
	panel.innerHTML = `
		<style>
			#flight-projection {position:absolute;bottom:21%;right:max(7vw,78px);width:min(39vw,422px);pointer-events:auto;user-select:none;color:#bcfff4;background:radial-gradient(ellipse,#042034ab,#0315217a 48%,transparent 72%);--dial:clamp(168px,31vh,268px)}
			#flight-projection canvas {display:block;position:static;width:100%;height:min(var(--dial),var(--available,100vh));touch-action:none;pointer-events:auto}
			#flight-projection select {appearance:auto;background:#031a2dc2;color:#aafff1;border:1px solid #9efcee55;font:500 12px system-ui;cursor:pointer;max-width:105px;border-radius:15px;padding:6px 7px;text-align:left}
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
		</style>
		<div class="cap"><span></span>
			<select aria-label="Chart scale">
				<option value="auto">Auto</option>
				<option value="system">Orbits</option>
				<option value="galaxies">Galaxies</option>
				<option value="web">Cosmic web</option>
			</select>
			<button aria-label="Hide navigation projection">×</button></div>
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
	let data, chosen, drag, yaw = 0.4, tilt = 0.63, last = 0;

	function toggle( open ) {

		if ( open && document.pointerLockElement ) document.exitPointerLock();
		panel.hidden = ! open;
		button.setAttribute( 'aria-pressed', String( open ) );
		drag = null;
		chosen = null;
		last = 0;

	}

	toggle( false );
	scope.onchange = () => {

		chosen = null;
		last = 0;
		scope.blur();

	};

	button.onclick = () => toggle( panel.hidden );
	close.onclick = () => toggle( false );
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

		last = 0;

	};

	canvas.onlostpointercapture = () => drag = null;

	function update( chart ) {

		if ( panel.hidden || hud.hidden || ! chart || document.body.classList.contains( 'clean' ) ) return;
		const now = performance.now();
		if ( now - last < 33 && chart.mode === data?.mode ) return;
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
		const label = system ? 'Orbits' : mode === 'galaxies' ? 'Galaxies' : 'Cosmic web';
		if ( heading.textContent !== label + ' · ' + title ) heading.textContent = label + ' · ' + title;
		const target = active?.name || 'Scanning…', distance = active?.detail || '';
		if ( name.textContent !== target ) name.textContent = target;
		if ( detail.textContent !== distance ) detail.textContent = distance;
		if ( plot.disabled !== ! active ) plot.disabled = ! active;
		if ( next.disabled !== ( items.length < 2 ) ) back.disabled = next.disabled = items.length < 2;

		// Keep clear of the wrapped flight buttons on short and touch screens.
		if ( innerWidth <= 780 || innerHeight < 570 ) {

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

		const amber = '#ffcf83';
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

		projected.sort( ( a, b ) => a.k - b.k || Number( a.item === active ) - Number( b.item === active ) );
		const labels = [];
		for ( const v of projected ) {

			const isTarget = v.item === active;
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
				labels.unshift( v );

			} else if ( labels.length < 10 ) labels.push( v );

		}

		ctx.globalAlpha = 1;
		ctx.font = '500 11px ui-monospace,monospace';
		const occupied = [];
		ctx.shadowColor = '#011924';
		ctx.shadowBlur = 4;
		for ( const v of labels ) {

			const full = v.item.name;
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

	return { update, get scope() {

		return scope.value;

	} };

}
