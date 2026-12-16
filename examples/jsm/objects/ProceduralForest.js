import {
	BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, Frustum, Group, IndirectStorageBufferAttribute,
	LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardNodeMaterial, RedFormat, StorageBufferAttribute, Vector2, Vector3, Vector4
} from 'three/webgpu';
import {
	Fn, If, Return, atomicAdd, atomicStore, attribute, cos, float, floor, hash, instanceIndex, max, mix,
	normalGeometry, positionGeometry, sin, smoothstep, storage, texture, transformNormalToView, uint, uniform,
	varying, vec2, vec3, vec4
} from 'three/tsl';

// One shared cutout for the two nearer levels. Stamp rows of paired sprays
// around a central stem. The root sits at (0.5,0) and the ends point toward V=1.
function pineNeedles() {

	const size = 128;
	const data = new Uint8Array( size * size );

	function stroke( x, y, dx, dy, width ) {

		const steps = Math.ceil( Math.hypot( dx, dy ) * 1.5 );
		for ( let k = 0; k <= steps; k ++ ) {

			const t = k / steps;
			const u = x + t * dx, v = y + t * dy;
			const r = width * ( 1 - t ) + 0.6;

			for ( let j = Math.max( 0, Math.ceil( v - r ) ); j <= Math.min( size - 1, v + r ); j ++ ) {

				for ( let i = Math.max( 0, Math.ceil( u - r ) ); i <= Math.min( size - 1, u + r ); i ++ ) {

					if ( ( i - u ) ** 2 + ( j - v ) ** 2 <= r * r ) data[ j * size + i ] = 255;

				}

			}

		}

	}

	stroke( 64, 0, 0, 127, 9 );

	for ( let i = 0; i < 34; i ++ ) {

		const side = i % 2 === 0 ? - 1 : 1;
		const y = 2 + i * 3.45;
		const dx = Math.sin( Math.PI * y / size ) * side * ( 49 + 11 * Math.cos( i * 2.33 ) );
		const dy = ( size - y ) * ( 0.43 + 0.14 * Math.sin( i * 1.8 ) );
		stroke( 64, y, dx, dy, 3 );

		for ( let j = 0; j < 14; j ++ ) {

			const t = ( j + 1 ) / 15;
			const reach = 0.13 * ( 1 - t * 0.68 );
			stroke( 64 + t * dx, y + t * dy, dx * 0.28, dy * 0.24 + ( j % 2 ? dx : - dx ) * reach, 1.3 );

		}

	}

	const map = new DataTexture( data, size, size, RedFormat );
	map.generateMipmaps = true;
	map.minFilter = LinearMipmapLinearFilter;
	map.magFilter = LinearFilter;
	map.needsUpdate = true;
	return map;

}

// All levels share the root, leader and crown profile. The outer ends of a whorl
// split into individual drooping boughs up close and a single scalloped rim far away.
function pineGeometry( tiers, branches, teeth, widthScale ) {

	const positions = [], normals = [], colors = [], uvs = [], indices = [];

	function point( azimuth, radius, y, slope, r, g, b, u = 0.5, v = 0 ) {

		const x = Math.cos( azimuth ), z = Math.sin( azimuth );
		const length = Math.hypot( 1, slope );
		positions.push( x * radius, y, z * radius );
		normals.push( x / length, slope / length, z / length );
		colors.push( r, g, b );
		uvs.push( u, v );
		return positions.length / 3 - 1;

	}

	// Sink the base slightly into sloping ground.
	for ( let i = 0; i < branches; i ++ ) {

		const angle = i * Math.PI * 2 / branches;
		const a = point( angle, 0.014, - 0.05, 0, 0.065, 0.033, 0.019 );
		point( angle, 0.004, 0.84, 0, 0.12, 0.072, 0.042 );
		const b = ( a + 2 ) % ( branches * 2 );
		indices.push( a, a + 1, b, b, a + 1, b + 1 );

	}

	for ( let layer = 0; layer < tiers; layer ++ ) {

		const t = layer / ( tiers - 1 );
		const y = 0.14 + t * 0.711;
		const radius = 0.181 * widthScale * ( 1 - 0.76 * t );
		const peak = Math.min( 1, y + Math.max( 0.14, 1.35 / tiers ) + ( t * t ) * 0.09 );
		const tilt = 0.43 + t * 0.22;
		const arc = 2 * Math.PI / branches;

		for ( let i = 0; i < branches; i ++ ) {

			const angle = arc * i + layer * 2.4 + 0.16 * Math.sin( i * 7.3 + layer );
			const phase = i * 43.3 + layer * 18.7;
			const hue = 0.86 + 0.25 * Math.cos( phase ) + 0.38 * t;
			const width = radius * ( 1 + 0.23 * Math.sin( phase ) );
			const skew = Math.sin( phase * 1.61 ) * 0.04;
			const base = y + skew;
			const rise = i === 0 ? peak : peak - ( 0.043 - skew ) * ( 0.5 + 0.5 * t );
			const root = point( angle, 0, rise, tilt, 0.018, 0.050, 0.034 );

			for ( let j = 0; j <= teeth; j ++ ) {

				const q = j / teeth - 0.5;
				const edge = Math.abs( q ) * 2;
				const serration = ( j % 2 === 0 ? 0.80 : 1.04 ) + 0.12 * Math.sin( phase + j * 4.7 );
				const scale = ( 1 - 0.16 * edge ) * serration;
				const light = hue * scale;
				const tip = point( angle + q * arc * 1.34, width * scale,
					base + ( 1 - scale ) * ( peak - base ) * 0.45 + 0.018 * Math.sin( phase + j ), tilt * serration,
					0.093 * light, 0.213 * light, 0.114 * light, q + 0.5, 1 );

				if ( j > 0 ) indices.push( root, tip, tip - 1 );

			}

		}

	}

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( positions, 3 ) );
	geometry.setAttribute( 'normal', new Float32BufferAttribute( normals, 3 ) );
	geometry.setAttribute( 'pineColor', new Float32BufferAttribute( colors, 3 ) );
	geometry.setAttribute( 'uv', new Float32BufferAttribute( uvs, 2 ) );
	geometry.setIndex( indices );
	return geometry;

}

function pineMaterial( records, clock, wind, needles ) {

	const tree = storage( records, 'vec4', records.count ).toReadOnly().element( instanceIndex );
	// Variation depends only on the root, never on the GPU append order.
	const phase = tree.x.mul( 2.47 ).add( tree.z.mul( 3.13 ) );
	const c = cos( phase ), s = sin( phase );
	const rotate = v => vec3( v.x.mul( c ).sub( v.z.mul( s ) ), v.y, v.z.mul( c ).add( v.x.mul( s ) ) );
	const material = new MeshStandardNodeMaterial( { side: DoubleSide, roughness: 0.96 } );

	material.positionNode = Fn( () => {

		const p = rotate( positionGeometry ).toVar();
		const drift = sin( phase.mul( 0.51 ) );
		p.xz.mulAssign( drift.mul( 0.21 ).add( 1 ) );
		p.x.addAssign( p.y.mul( p.y ).mul( c ).mul( 0.052 ) );
		p.z.addAssign( p.y.mul( 10 ).add( phase ).sin().mul( p.y ).mul( 0.018 ) );
		const gust = sin( clock.mul( 1.4 ).sub( tree.x.mul( 0.17 ) ).sub( tree.z.mul( 0.09 ) ) );
		const flutter = sin( clock.mul( 3.2 ).add( phase ).add( p.y.mul( 5 ) ) );
		const bend = max( p.y, 0 ).pow2().mul( wind );
		p.x.addAssign( gust.add( flutter.mul( 0.21 ) ).mul( bend ) );
		p.z.addAssign( flutter.mul( bend ).mul( 0.25 ) );
		return tree.xyz.add( p.mul( tree.w ) );

	} )();

	material.normalNode = varying( transformNormalToView( rotate( normalGeometry ) ) ).normalize();
	const hue = sin( phase.mul( 1.71 ) ).mul( 0.5 ).add( 0.5 );
	const tint = mix( vec3( 0.48, 0.74, 0.94 ), vec3( 1.57, 1.28, 0.64 ), hue );
	material.colorNode = varying( attribute( 'pineColor', 'vec3' ).mul( tint ) );
	if ( needles !== null ) {

		const coverage = texture( needles ).r;
		material.maskNode = coverage.greaterThan( 0.31 );
		material.colorNode = material.colorNode.mul( coverage.mul( 0.6 ).add( 0.4 ) );

	}

	return material;

}

/**
 * A camera-centred window of GPU-generated conifers for a native WebGPU renderer.
 * The group stays at the world origin, Y up. Each XZ cell owns at most one tree.
 * A single compute pass scatters and compacts into three indirect, indexed draws.
 * The outer fifth of the radius thins out as the camera moves.
 *
 * @param {Object} [options={}] - Forest parameters.
 * @param {number} [options.side=128] - Candidate cells per side, 4 to 1024.
 * @param {number} [options.seed=42] - Unsigned 32-bit placement seed.
 * @param {number} [options.spacing=5] - Cell size in world units.
 * @param {number} [options.height=12] - Typical tree height in world units.
 * @param {number} [options.density=0.7] - Probability of keeping a candidate, in [0, 1].
 * @param {number} [options.wind=0.025] - Sway amplitude as a fraction of height.
 * @param {Function} [options.heightNode] - TSL callback from XZ to terrain Y.
 * @param {Function} [options.densityNode] - TSL callback from XZ to a density multiplier in [0, 1].
 * @param {boolean} [options.castShadow=false] - Include offscreen trees in the generated lists for shadows.
 * @return {Object} The object to add, three placement buffers (XYZ and height), update(renderer, camera, seconds) and dispose().
 */
function createProceduralForest( {
	side = 128, seed = 42, spacing = 5, height = 12, density = 0.7, wind = 0.025,
	heightNode = () => float( 0 ), densityNode = () => float( 1 ), castShadow = false
} = {} ) {

	if ( ! Number.isInteger( side ) || side < 4 || side > 1024 ) throw new RangeError( 'ProceduralForest: side must be an integer from 4 to 1024.' );
	if ( ! Number.isInteger( seed ) || seed < 0 || seed > 0xffffffff ) throw new RangeError( 'ProceduralForest: expected a uint32 seed.' );
	if ( ! Number.isFinite( density ) || density < 0 || density > 1 ) throw new RangeError( 'ProceduralForest: density must be in [0, 1].' );
	if ( ! Number.isFinite( wind ) || ! Number.isFinite( spacing ) || spacing <= 0 || ! Number.isFinite( height ) || height <= 0 ) {

		throw new RangeError( 'ProceduralForest: expected positive finite dimensions and finite wind.' );

	}

	const object = new Group();
	const clock = uniform( 0 ), eye = uniform( new Vector3() );
	const pixelScale = uniform( 1 ), perspective = uniform( 1 );
	const frustum = new Frustum(), viewProjection = new Matrix4(), size = new Vector2();
	const planes = frustum.planes.map( () => uniform( new Vector4() ) );
	// Broader boughs compensate for lost projected area as the crown loses facets.
	const levels = [ pineGeometry( 14, 10, 7, 1 ), pineGeometry( 8, 7, 3, 1.18 ), pineGeometry( 4, 5, 1, 1.83 ) ];
	const needles = pineNeedles();
	const capacity = side * side;
	const records = levels.map( () => new StorageBufferAttribute( capacity, 4 ) );
	const writes = records.map( buffer => storage( buffer, 'vec4', capacity ) );
	const indirect = new IndirectStorageBufferAttribute( 5 * levels.length, 1 );
	const commands = storage( indirect, 'uint', indirect.count ).toAtomic();

	const trees = levels.map( ( geometry, i ) => {

		indirect.array[ i * 5 ] = geometry.index.count;
		geometry.setIndirect( indirect, i * 20 );
		const tree = new Mesh( geometry, pineMaterial( records[ i ], clock, wind, i === 2 ? null : needles ) );
		tree.frustumCulled = false;
		tree.receiveShadow = true;
		tree.castShadow = castShadow;
		object.add( tree );
		return tree;

	} );

	const clear = Fn( () => {

		for ( let i = 0; i < levels.length; i ++ ) atomicStore( commands.element( uint( i * 5 + 1 ) ), uint( 0 ) );

	} )().compute( 1 ).setName( 'Forest / Reset counts' );

	const scatter = Fn( () => {

		const index = vec2( instanceIndex.mod( uint( side ) ), instanceIndex.div( uint( side ) ) );
		const cell = floor( eye.xz.div( spacing ) ).add( index ).sub( Math.floor( side / 2 ) ).toVar();
		// Convert through signed integers so cells on opposite sides of zero have distinct hashes.
		const key = cell.x.toInt().toUint().mul( uint( 0x8da6b343 ) )
			.bitXor( cell.y.toInt().toUint().mul( uint( 0xd8163841 ) ) ).bitXor( uint( seed ) ).toVar();
		const jitter = vec2( hash( key ), hash( key.add( uint( 1 ) ) ) ).mul( 0.84 ).add( 0.08 );
		const xz = cell.add( jitter ).mul( spacing ).toVar();
		const distance = xz.distance( eye.xz );
		const radius = ( Math.floor( side / 2 ) - 1 ) * spacing;
		const fade = smoothstep( radius * 0.8, radius, distance ).oneMinus();

		If( hash( key.add( uint( 2 ) ) ).lessThan( fade.mul( density ).mul( densityNode( xz ) ) ), () => {

			const root = vec3( xz.x, heightNode( xz ), xz.y ).toVar();
			const h = hash( key.add( uint( 3 ) ) ).mul( 0.62 ).add( 0.69 ).mul( height ).toVar();

			if ( castShadow === false ) {

				const centre = vec4( root.add( vec3( 0, h.mul( 0.5 ), 0 ) ), 1 );
				const extent = h.mul( - 0.73 - 1.6 * Math.abs( wind ) );
				let outside = planes[ 0 ].dot( centre ).lessThan( extent );
				for ( let i = 1; i < 6; i ++ ) outside = outside.or( planes[ i ].dot( centre ).lessThan( extent ) );
				If( outside, () => {

					Return();

				} );

			}

			// Independent transition thresholds spread the level changes across the forest.
			// Each tree appends exactly once, so each list needs at most side² records.
			const depth = max( mix( float( 1 ), root.distance( eye ), perspective ), 0.01 );
			const pixels = h.mul( pixelScale ).div( depth ).toVar();
			const transition = hash( key.add( uint( 4 ) ) ).mul( 0.40 ).add( 0.80 );
			const append = i => {

				const slot = atomicAdd( commands.element( uint( i * 5 + 1 ) ), uint( 1 ) ).toVar();
				writes[ i ].element( slot ).assign( vec4( root, h ) );

			};

			If( pixels.greaterThan( transition.mul( 140 ) ), () => append( 0 ) )
				.ElseIf( pixels.greaterThan( transition.mul( 42 ) ), () => append( 1 ) )
				.Else( () => append( 2 ) );

		} );

	} )().compute( capacity ).setName( 'Forest / Scatter' );

	function update( renderer, camera, seconds ) {

		camera.getWorldPosition( eye.value );
		clock.value = seconds;
		perspective.value = camera.isPerspectiveCamera ? 1 : 0;
		pixelScale.value = renderer.getDrawingBufferSize( size ).height * camera.projectionMatrix.elements[ 5 ] * 0.5;

		if ( castShadow === false ) {

			viewProjection.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse );
			frustum.setFromProjectionMatrix( viewProjection, camera.coordinateSystem, camera.reversedDepth );

			for ( let i = 0; i < 6; i ++ ) {

				const plane = frustum.planes[ i ];
				planes[ i ].value.set( plane.normal.x, plane.normal.y, plane.normal.z, plane.constant );

			}

		}

		renderer.compute( clear );
		renderer.compute( scatter );

	}

	function dispose() {

		object.removeFromParent();
		clear.dispose();
		scatter.dispose();
		indirect.dispose();
		needles.dispose();

		for ( let i = 0; i < trees.length; i ++ ) {

			trees[ i ].geometry.dispose();
			trees[ i ].material.dispose();
			records[ i ].dispose();

		}

	}

	return { object, records, update, dispose };

}

export { createProceduralForest };
