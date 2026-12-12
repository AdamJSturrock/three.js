import {
	BasicShadowMap, Box3, DepthTexture, GreaterEqualCompare, LessEqualCompare,
	Matrix4, ShadowNode, Vector2, Vector3
} from 'three/webgpu';
import { int, uniform, vec2, vec3 } from 'three/tsl';

const _bounds = /*@__PURE__*/ new Box3();
const _center = /*@__PURE__*/ new Vector3();

/**
 * A two-level virtual shadow map for a directional light. Layer zero always
 * covers the entire light frustum. A sliding window of fine pages covers
 * the visible region around a world-space focus, e.g. the orbit target.
 *
 * Use BasicShadowMap with opaque casters and an uncropped shadow camera.
 * The light's mapSize sets the resolution of one page. Call invalidate()
 * with both the old and new bounds of any moving or changing caster.
 *
 * @augments ShadowNode
 * @three_import import { VirtualShadowNode } from 'three/addons/tsl/shadows/VirtualShadowNode.js';
 */
class VirtualShadowNode extends ShadowNode {

	static get type() {

		return 'VirtualShadowNode';

	}

	/**
	 * @param {DirectionalLight} light - The shadow casting light.
	 * @param {Object} [options] - Paging options.
	 * @param {number} [options.grid=16] - Number of virtual pages per side.
	 * @param {number} [options.windowSize=4] - Number of resident fine pages per side.
	 */
	constructor( light, { grid = 16, windowSize = 4 } = {} ) {

		super( light );

		if ( light.isDirectionalLight !== true ) throw new TypeError( 'VirtualShadowNode: Expected a directional light.' );
		if ( ! Number.isInteger( grid ) || ! Number.isInteger( windowSize ) || windowSize < 1 || windowSize > 15 || grid < windowSize || grid > 32768 ) {

			throw new RangeError( 'VirtualShadowNode: Expected 1 to 15 resident pages per side within a grid of at most 32768.' );

		}

		/**
		 * World-space position to keep in the fine shadow window.
		 *
		 * @type {Vector3}
		 */
		this.focus = new Vector3();

		/**
		 * Number of layers rendered or reused on the latest shadow update.
		 * Includes the coarse layer.
		 *
		 * @type {{rendered:number,reused:number}}
		 * @readonly
		 */
		this.stats = { rendered: 0, reused: 0 };

		this._grid = grid;
		this._windowSize = windowSize;
		this._origin = uniform( new Vector2() );
		this._matrix = new Matrix4();
		this._layersMask = 0;
		this._sceneId = - 1;
		this._pages = new Int32Array( 1 + windowSize * windowSize ).fill( - 1 );

	}

	/**
	 * Marks resident pages intersecting the caster for a redraw. Omitting
	 * the bounds invalidates every page, e.g. after replacing the casters.
	 *
	 * @param {Box3} [bounds] - World bounds, including any vertex displacement.
	 */
	invalidate( bounds ) {

		const pages = this._pages;

		if ( bounds === undefined ) {

			pages.fill( - 1 );
			return;

		}

		if ( bounds.isEmpty() ) return;

		const grid = this._grid;
		const { min, max } = _bounds.copy( bounds ).applyMatrix4( this._matrix );

		if ( min.x > 1 || max.x < 0 || min.y > 1 || max.y < 0 ) return;

		pages[ 0 ] = - 1;

		for ( let i = 1; i < pages.length; i ++ ) {

			const x = pages[ i ] % grid;
			const y = Math.floor( pages[ i ] / grid );

			if ( x <= max.x * grid && x + 1 >= min.x * grid && y <= ( 1 - min.y ) * grid && y + 1 >= ( 1 - max.y ) * grid ) {

				pages[ i ] = - 1;

			}

		}

	}

	setupRenderTarget( shadow, builder ) {

		const { renderer } = builder;
		if ( shadow.camera.view?.enabled ) throw new Error( 'VirtualShadowNode: Expected an uncropped shadow camera.' );

		if ( renderer.shadowMap.type !== BasicShadowMap || renderer.shadowMap.transmitted || shadow.filterNode ) {

			throw new Error( 'VirtualShadowNode: Use BasicShadowMap without transmission or custom filtering.' );

		}

		const { width, height } = shadow.mapSize;
		const depth = this._pages.length;
		const shadowMap = builder.createRenderTarget( width, height, { count: 0, depth, useArrayDepthTexture: true } );
		const depthTexture = new DepthTexture( width, height, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, depth );
		depthTexture.compareFunction = renderer.reversedDepthBuffer ? GreaterEqualCompare : LessEqualCompare;
		shadowMap.depthTexture = depthTexture;
		this.invalidate();

		return { shadowMap, depthTexture };

	}

	setupShadowFilter( builder, inputs ) {

		const { shadowCoord } = inputs;
		const size = this._windowSize;
		const coord = shadowCoord.xy.mul( this._grid );
		const tile = coord.floor().clamp( vec2( 0 ), vec2( this._grid - 1 ) );
		const local = tile.sub( this._origin );
		const fine = local.greaterThanEqual( vec2( 0 ) ).all().and( local.lessThan( vec2( size ) ).all() );

		// Each tile in the window has a unique slot. Sliding by one page
		// preserves the slots of all overlapping tiles without a table upload.
		const slot = tile.mod( vec2( size ) );
		const layer = fine.select( int( slot.y.mul( size ).add( slot.x ).add( 1 ) ), int( 0 ) );
		const uv = fine.select( coord.sub( tile ), shadowCoord.xy );

		return super.setupShadowFilter( builder, { ...inputs, shadowCoord: vec3( uv, shadowCoord.z ), depthLayer: layer } );

	}

	renderShadow( { renderer, scene } ) {

		const { shadow, shadowMap, stats } = this;
		const { camera, mapSize } = shadow;
		const pages = this._pages;
		const size = this._windowSize;
		const grid = this._grid;

		camera.updateProjectionMatrix();
		shadow.updateMatrices( this.light );

		if ( shadow.needsUpdate || this._sceneId !== scene.id || this._layersMask !== camera.layers.mask ||
			! this._matrix.equals( shadow.matrix ) || shadowMap.width !== mapSize.width || shadowMap.height !== mapSize.height ) {

			this._matrix.copy( shadow.matrix );
			this._sceneId = scene.id;
			this._layersMask = camera.layers.mask;
			shadowMap.setSize( mapSize.width, mapSize.height, pages.length );
			this.invalidate();

		}

		const center = _center.copy( this.focus ).applyMatrix4( shadow.matrix );
		const origin = this._origin.value;
		origin.set( center.x, 1 - center.y ).multiplyScalar( grid ).subScalar( size / 2 ).round().clampScalar( 0, grid - size );

		stats.rendered = 0;
		stats.reused = 0;

		if ( pages[ 0 ] === - 1 ) {

			renderer.setRenderTarget( shadowMap, 0 );
			renderer.render( scene, camera );
			pages[ 0 ] = 0;
			stats.rendered ++;

		} else {

			stats.reused ++;

		}

		try {

			for ( let y = origin.y; y < origin.y + size; y ++ ) {

				for ( let x = origin.x; x < origin.x + size; x ++ ) {

					const slot = 1 + ( y % size ) * size + x % size;
					const page = y * grid + x;

					if ( pages[ slot ] === page ) {

						stats.reused ++;
						continue;

					}

					camera.setViewOffset( grid, grid, x, y, 1, 1 );
					renderer.setRenderTarget( shadowMap, slot );
					renderer.render( scene, camera );
					pages[ slot ] = page;
					stats.rendered ++;

				}

			}

		} finally {

			camera.clearViewOffset();

		}

	}

}

export { VirtualShadowNode };
