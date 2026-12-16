import { AnalyticLightNode, Box3, Color, Data3DTexture, DataUtils, HalfFloatType, Light, LinearFilter, Ray, Vector3 } from 'three/webgpu';
import { If, normalWorld, positionWorld, texture3D, vec3, vec4 } from 'three/tsl';

const _ray = /*@__PURE__*/ new Ray();
const _hit = /*@__PURE__*/ new Vector3();
const _delta = /*@__PURE__*/ new Vector3();
const _probe = /*@__PURE__*/ new Vector3();

function blocked( surfaces, origin, direction, distanceSq ) {

	_ray.set( origin, direction );

	for ( let i = 0; i < surfaces.length; i ++ ) {

		if ( _ray.intersectBox( surfaces[ i ].box, _hit ) && origin.distanceToSquared( _hit ) <= distanceSq ) return true;

	}

	return false;

}

// Precompute the visible solid angle of a Lambertian patch at each nearby probe.
// Limit propagation to four cells. The area term bounds the form factor near contact.
function linkPatch( grid, position, normal, area, albedo ) {

	const size = grid._cellSize;
	const { x: nx, y: ny, z: nz } = grid.resolution;
	const min = grid.boundingBox.min;
	const index = position.clone().sub( min ).divide( size ).floor();

	const links = [];
	const maxDistanceSq = 16 * grid.spacing * grid.spacing;

	for ( let z = Math.max( index.z - 4, 0 ); z <= Math.min( index.z + 4, nz - 1 ); z ++ ) {

		for ( let y = Math.max( index.y - 4, 0 ); y <= Math.min( index.y + 4, ny - 1 ); y ++ ) {

			for ( let x = Math.max( index.x - 4, 0 ); x <= Math.min( index.x + 4, nx - 1 ); x ++ ) {

				_probe.set( x + 0.5, y + 0.5, z + 0.5 ).multiply( size ).add( min );
				_delta.subVectors( _probe, position );

				const distanceSq = _delta.lengthSq();
				if ( distanceSq >= maxDistanceSq || normal.dot( _delta ) <= 0 ) continue;

				_delta.normalize();
				if ( blocked( grid._surfaces, position, _delta, distanceSq ) ) continue;

				// Store the constant and linear coefficients of clamped cosine,
				// including 1/pi for the diffuse reflection. Incoming direction
				// at the probe points back towards the patch.
				const fade = 1 - distanceSq / maxDistanceSq;
				const weight = fade * fade * normal.dot( _delta ) * area / ( Math.PI * distanceSq + area );
				links.push( 4 * ( x + nx * ( y + ny * z ) ), weight * 0.25,
					- _delta.x * weight * 0.5, - _delta.y * weight * 0.5, - _delta.z * weight * 0.5 );

			}

		}

	}

	if ( links.length > 0 ) grid._patches.push( { position, normal, area, albedo, links: new Float32Array( links ) } );

}

function buildFace( grid, surface, axis, side ) {

	const u = ( axis + 1 ) % 3;
	const v = ( axis + 2 ) % 3;
	const face = ( side > 0 ? surface.box.max : surface.box.min ).getComponent( axis );
	const clip = surface.box.clone().intersect( grid.boundingBox );

	if ( clip.isEmpty() || face < clip.min.getComponent( axis ) || face > clip.max.getComponent( axis ) ) return;

	const width = clip.max.getComponent( u ) - clip.min.getComponent( u );
	const height = clip.max.getComponent( v ) - clip.min.getComponent( v );
	if ( width <= 0 || height <= 0 ) return;

	const columns = Math.ceil( width / grid.spacing );
	const rows = Math.ceil( height / grid.spacing );
	const area = width * height / ( columns * rows );
	const normal = new Vector3().setComponent( axis, side );

	for ( let j = 0; j < rows; j ++ ) {

		for ( let i = 0; i < columns; i ++ ) {

			// Start just outside the surface to avoid self-intersections.
			const position = new Vector3()
				.setComponent( axis, face + grid.spacing * side * 1e-5 )
				.setComponent( u, clip.min.getComponent( u ) + width * ( i + 0.5 ) / columns )
				.setComponent( v, clip.min.getComponent( v ) + height * ( j + 0.5 ) / rows );

			if ( grid._surfaces.some( s => s.box.containsPoint( position ) ) ) continue;

			linkPatch( grid, position, normal, area, surface.albedo );

		}

	}

}

/**
 * A local, single-bounce diffuse light for moving point emitters and static
 * box proxies. Examples include torchlight reflecting from walls and floors
 * onto animated characters. The CPU caches patch-to-probe visibility once,
 * then tests emitter-to-patch visibility as lights move. No camera, depth
 * pass or readback is required. Only indirect irradiance is added.
 *
 * Use a few dozen nearby emitters, simple proxies and a modest grid. The
 * spacing sets both the patch size and the probe pitch. Thin walls below
 * that scale can leak during trilinear filtering. Leave half a cell of
 * padding for the fade at the volume boundary. The light volume and
 * emitters are in world coordinates, independent of the light's transform.
 *
 * @augments Light
 * @three_import import { DynamicBounceGrid } from 'three/addons/lighting/DynamicBounceGrid.js';
 */
class DynamicBounceGrid extends Light {

	/**
	 * @param {Box3} bounds - Static bounds of the indirect lighting volume.
	 * @param {number} [spacing=1] - Approximate distance between probes in world units.
	 */
	constructor( bounds = new Box3( new Vector3(), new Vector3( 1, 1, 1 ) ), spacing = 1 ) {

		super( 0xffffff );

		const size = bounds.getSize( new Vector3() );

		if ( ! Number.isFinite( spacing ) || spacing <= 0 || ! Number.isFinite( size.lengthSq() ) || Math.min( size.x, size.y, size.z ) <= 0 ) {

			throw new RangeError( 'DynamicBounceGrid: Expected finite positive dimensions and spacing.' );

		}

		this.type = 'DynamicBounceGrid';
		this.boundingBox = bounds.clone();
		this.spacing = spacing;
		this.resolution = size.clone().divideScalar( spacing ).ceil().max( new Vector3( 1, 1, 1 ) );
		this._cellSize = size.divide( this.resolution );
		this._surfaces = [];
		this._patches = [];
		this._dirty = true;

		const { x, y, z } = this.resolution;

		if ( x * y * z > 262144 || Math.max( x, y, z * 3 ) > 2048 ) {

			throw new RangeError( 'DynamicBounceGrid: Increase the probe spacing or use smaller bounds.' );

		}

		// One RGBA volume per color channel, each storing four coefficients.
		this._coefficients = new Float32Array( x * y * z * 12 );
		this.texture = new Data3DTexture( new Uint16Array( this._coefficients.length ), x, y, z * 3 );
		this.texture.type = HalfFloatType;
		this.texture.minFilter = LinearFilter;
		this.texture.magFilter = LinearFilter;
		this.texture.needsUpdate = true;

	}

	/**
	 * Registers a static solid. Black surfaces occlude without reflecting.
	 *
	 * @param {Box3} box - World-space proxy bounds.
	 * @param {Color} albedo - Linear diffuse reflectance.
	 * @return {DynamicBounceGrid} This light.
	 */
	addBox( box, albedo ) {

		this._surfaces.push( { box: box.clone(), albedo: new Color().copy( albedo ) } );
		this._dirty = true;
		return this;

	}

	/**
	 * Rebuilds static transfer links. Called automatically on the first update after adding surfaces.
	 */
	prepare() {

		this._patches.length = 0;

		for ( const surface of this._surfaces ) {

			if ( surface.albedo.r + surface.albedo.g + surface.albedo.b === 0 ) continue;

			for ( let axis = 0; axis < 3; axis ++ ) {

				buildFace( this, surface, axis, 1 );
				buildFace( this, surface, axis, - 1 );

			}

		}

		this._dirty = false;

	}

	/**
	 * Updates the indirect field from a list of world-space point emitters.
	 * Only call when sources change. An empty list clears the bounce.
	 *
	 * @param {Array<{position:Vector3,color:Color,intensity:number,distance:number}>} emitters - Point sources in candela with optional range.
	 */
	update( emitters ) {

		if ( this._dirty ) this.prepare();

		const coefficients = this._coefficients;
		const stride = coefficients.length / 3;
		coefficients.fill( 0 );

		for ( let i = 0; i < this._patches.length; i ++ ) {

			const { position, normal, area, albedo, links } = this._patches[ i ];
			let r = 0, g = 0, b = 0;

			for ( let j = 0; j < emitters.length; j ++ ) {

				const source = emitters[ j ];
				if ( source.intensity <= 0 ) continue;

				_delta.subVectors( source.position, position );
				const distanceSq = _delta.lengthSq();
				const rangeSq = source.distance * source.distance;
				if ( ( rangeSq > 0 && distanceSq >= rangeSq ) || _delta.dot( normal ) <= 0 ) continue;

				_delta.normalize();
				if ( blocked( this._surfaces, position, _delta, distanceSq ) ) continue;

				// Match the smooth finite range of PointLight. The finite area of
				// the patch bounds irradiance as an emitter crosses its center.
				const ratio = rangeSq > 0 ? distanceSq / rangeSq : 0;
				const fade = 1 - ratio * ratio;
				const energy = source.intensity * normal.dot( _delta ) * fade * fade / ( distanceSq + area / Math.PI );
				r += energy * source.color.r;
				g += energy * source.color.g;
				b += energy * source.color.b;

			}

			if ( r + g + b === 0 ) continue;

			r *= albedo.r;
			g *= albedo.g;
			b *= albedo.b;

			for ( let j = 0; j < links.length; j += 5 ) {

				const start = links[ j ];

				for ( let k = 0; k < 4; k ++ ) {

					const weight = links[ j + k + 1 ];
					coefficients[ start + k ] += weight * r;
					coefficients[ start + k + stride ] += weight * g;
					coefficients[ start + k + 2 * stride ] += weight * b;

				}

			}

		}

		const data = this.texture.image.data;

		for ( let i = 0; i < coefficients.length; i ++ ) {

			data[ i ] = DataUtils.toHalfFloat( Math.max( - 65504, Math.min( coefficients[ i ], 65504 ) ) );

		}

		this.texture.needsUpdate = true;

	}

	/**
	 * Releases the irradiance texture.
	 */
	dispose() {

		this.texture.dispose();
		super.dispose();

	}

}

class DynamicBounceGridNode extends AnalyticLightNode {

	static get type() {

		return 'DynamicBounceGridNode';

	}

	setup( builder ) {

		const grid = this.light;
		const volume = texture3D( grid.texture );
		const size = vec3( grid.boundingBox.getSize( new Vector3() ) );
		const uvw = positionWorld.sub( vec3( grid.boundingBox.min ) ).div( size ).toVar();
		const halfTexel = vec3( 0.5 ).div( vec3( grid.resolution ) );

		If( uvw.greaterThanEqual( vec3( 0 ) ).all().and( uvw.lessThanEqual( vec3( 1 ) ).all() ), () => {

			// Offset onto the lit side of the surface. Clamping to texel centers
			// prevents hardware filtering across the three color slabs.
			const p = uvw.add( normalWorld.mul( halfTexel ) ).clamp( halfTexel, halfTexel.oneMinus() ).toVar();
			const basis = vec4( 1, normalWorld );
			const sample = channel => volume.sample( vec3( p.xy, p.z.add( channel ).div( 3 ) ) ).level( 0 ).dot( basis );
			const irradiance = vec3( sample( 0 ), sample( 1 ), sample( 2 ) ).max( 0 );

			const edge = uvw.min( uvw.oneMinus() ).div( halfTexel ).toVar();
			const fade = edge.x.min( edge.y ).min( edge.z ).saturate();
			builder.context.irradiance.addAssign( irradiance.mul( this.colorNode ).mul( fade ) );

		} );

	}

}

DynamicBounceGrid.registerNode( DynamicBounceGridNode );

export { DynamicBounceGrid };
