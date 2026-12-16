import { BasicShadowMap, Box3, DirectionalLight, PointLight, RenderTarget, Vector3 } from 'three/webgpu';
import { VirtualShadowNode } from '../../../../examples/jsm/tsl/shadows/VirtualShadowNode.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'VirtualShadowNode', () => {

			QUnit.test( 'Reject unsupported lights and cache sizes', assert => {

				assert.throws( () => new VirtualShadowNode( new PointLight() ), /directional/ );
				assert.throws( () => new VirtualShadowNode( new DirectionalLight(), { grid: 2, windowSize: 3 } ), /resident/ );

			} );

			QUnit.test( 'Separate dynamic pages, mask isolation and restoration', assert => {

				const light = new DirectionalLight();
				assert.throws( () => new VirtualShadowNode( light, { dynamicLayer: 0 } ), /layer/ );
				assert.throws( () => new VirtualShadowNode( light, { dynamicLayer: 32 } ), /layer/ );
				assert.throws( () => new VirtualShadowNode( light, { dynamicLayer: 1, windowSize: 12 } ), /resident/ );

				light.position.set( 0, 0, 10 );
				light.updateMatrixWorld();
				const { camera } = light.shadow;
				Object.assign( camera, { left: - 4, right: 4, top: 4, bottom: - 4 } );
				camera.layers.enable( 1 );
				camera.layers.enable( 3 );

				const node = new VirtualShadowNode( light, { grid: 8, windowSize: 2, dynamicLayer: 1 } );
				const draws = [];
				let currentLayer;
				const renderer = {
					shadowMap: { type: BasicShadowMap },
					setRenderTarget( target, layer ) {

						currentLayer = layer;

					},
					render( scene, camera ) {

						draws.push( [ currentLayer, camera.layers.mask ] );

					}
				};

				const builder = { renderer, createRenderTarget: ( w, h, options ) => new RenderTarget( w, h, options ) };
				node.shadowMap = node.setupRenderTarget( light.shadow, builder ).shadowMap;
				assert.strictEqual( node.shadowMap.depth, 10 );
				assert.strictEqual( node.shadowMap.depthTexture.image.depth, 10 );

				function draw() {

					draws.length = 0;
					node.renderShadow( { renderer, scene: { id: 1 } } );

				}

				draw();
				assert.deepEqual( draws, [[ 0, 9 ], [ 4, 9 ], [ 3, 9 ], [ 2, 9 ], [ 1, 9 ],
					[ 5, 2 ], [ 9, 2 ], [ 8, 2 ], [ 7, 2 ], [ 6, 2 ]], 'Only the dynamic range sees layer 1.' );
				assert.strictEqual( camera.layers.mask, 11 );

				draw();
				assert.strictEqual( draws.length, 0 );
				assert.strictEqual( node.stats.dynamicReused, 5 );

				node.invalidateDynamic( new Box3( new Vector3( 0.1, 0.1, 0 ), new Vector3( 0.9, 0.9, 1 ) ) );
				node.invalidateDynamic( new Box3( new Vector3( - 0.9, - 0.9, 0 ), new Vector3( - 0.1, - 0.1, 1 ) ) );
				draw();
				assert.deepEqual( draws, [[ 5, 2 ], [ 8, 2 ], [ 7, 2 ]], 'Refresh the dynamic fallback and both positions.' );
				assert.strictEqual( node.stats.dynamicRendered, 3 );
				assert.strictEqual( node.stats.rendered, 0 );
				assert.strictEqual( node.stats.reused, 5 );

				node.focus.x = 1;
				draw();
				assert.deepEqual( draws, [[ 4, 9 ], [ 2, 9 ], [ 9, 2 ], [ 7, 2 ]], 'Both windows follow the view.' );

				node.invalidate();
				draw();
				assert.strictEqual( draws.length, 10 );

				camera.layers.disable( 1 );
				draw();
				assert.strictEqual( draws.length, 10 );
				assert.strictEqual( draws[ 5 ][ 1 ], 0, 'Clear stale dynamic depth without revealing hidden layers.' );

				camera.layers.enable( 1 );
				renderer.render = ( scene, camera ) => {

					if ( camera.layers.mask === 2 && camera.view.enabled ) throw new Error( 'Interrupted draw' );

				};

				assert.throws( draw, /Interrupted draw/ );
				assert.strictEqual( camera.layers.mask, 11 );
				assert.notOk( camera.view.enabled );
				node.dispose();

			} );

			QUnit.test( 'A dense moving crowd can use a single full-view layer', assert => {

				const light = new DirectionalLight();
				light.position.set( 0, 0, 10 );
				light.updateMatrixWorld();
				light.shadow.camera.layers.enable( 1 );
				const node = new VirtualShadowNode( light, { grid: 8, windowSize: 2, dynamicLayer: 1, dynamicTiles: false } );
				const draws = [];
				const renderer = {
					shadowMap: { type: BasicShadowMap },
					setRenderTarget( target, layer ) {

						draws.push( layer );

					},
					render() {}
				};

				const builder = { renderer, createRenderTarget: ( w, h, options ) => new RenderTarget( w, h, options ) };
				node.shadowMap = node.setupRenderTarget( light.shadow, builder ).shadowMap;
				const frame = { renderer, scene: { id: 1 } };
				node.renderShadow( frame );
				assert.strictEqual( node.shadowMap.depth, 6 );
				assert.strictEqual( draws.length, 6 );
				assert.strictEqual( node.stats.dynamicReused, 0 );
				draws.length = 0;

				node.invalidateDynamic( new Box3( new Vector3( - 2, - 2, 0 ), new Vector3( 2, 2, 1 ) ) );
				node.renderShadow( frame );
				assert.deepEqual( draws, [ 5 ], 'Only the moving layer is redrawn.' );
				assert.strictEqual( node.stats.reused, 5 );

				draws.length = 0;
				node.focus.x = 3;
				node.renderShadow( frame );
				assert.ok( draws.length > 0 && ! draws.includes( 5 ), 'Sliding the static window keeps the moving layer.' );
				assert.strictEqual( node.stats.dynamicReused, 1 );
				node.dispose();

			} );

			QUnit.test( 'Reuse, replacement and localized invalidation', assert => {

				const light = new DirectionalLight();
				light.position.set( 0, 0, 10 );
				light.updateMatrixWorld();
				Object.assign( light.shadow.camera, { left: - 4, right: 4, top: 4, bottom: - 4 } );

				const node = new VirtualShadowNode( light, { grid: 8, windowSize: 2 } );
				node.shadowMap = new RenderTarget( 512, 512, { depth: 5 } );
				const layers = [];
				const renderer = {
					setRenderTarget( target, layer ) {

						layers.push( layer );

					},
					render() {}
				};

				function draw() {

					layers.length = 0;
					node.renderShadow( { renderer, scene: { id: 1 } } );
					assert.strictEqual( node.stats.rendered, layers.length );
					assert.strictEqual( node.stats.reused, 5 - layers.length );
					assert.notOk( light.shadow.camera.view.enabled );

				}

				draw();
				assert.deepEqual( layers.slice().sort(), [ 0, 1, 2, 3, 4 ], 'The entire cache is initialized.' );
				draw();
				assert.strictEqual( layers.length, 0, 'An unchanged view needs no shadow draws.' );

				node.focus.x = 1;
				renderer.render = () => {

					throw new Error( 'Interrupted tile replacement' );

				};

				assert.throws( draw, /Interrupted tile replacement/ );
				renderer.render = () => {};

				node.focus.x = 0;
				draw();
				assert.deepEqual( layers, [ 4 ], 'Returning to the old view repairs the interrupted slot.' );

				node.focus.x = 1;
				draw();
				assert.deepEqual( layers, [ 4, 2 ], 'Sliding by one page replaces one column.' );

				node.invalidate( new Box3( new Vector3( 0.1, 0.1, 0 ), new Vector3( 0.9, 0.9, 1 ) ) );
				draw();
				assert.deepEqual( layers, [ 0, 3 ], 'Invalidate the coarse map and one resident page.' );

				node.invalidate( new Box3( new Vector3( - 3, 2, 0 ), new Vector3( - 2, 3, 1 ) ) );
				draw();
				assert.deepEqual( layers, [ 0 ], 'A distant caster invalidates only the coarse fallback.' );

				node.invalidate( new Box3( new Vector3( 0.1, 0.1, 0 ), new Vector3( 0.9, 0.9, 1 ) ) );
				node.invalidate( new Box3( new Vector3( 1.1, - 0.9, 0 ), new Vector3( 1.9, - 0.1, 1 ) ) );
				draw();
				assert.deepEqual( layers, [ 0, 3, 2 ], 'Remove a moving caster from its old page and draw it into the new one.' );

				light.position.x ++;
				light.updateMatrixWorld();
				draw();
				assert.strictEqual( layers.length, 5, 'A changed light matrix invalidates the full cache.' );
				light.shadow.mapSize.set( 256, 256 );
				draw();
				assert.strictEqual( layers.length, 5, 'A resized target refreshes all pages.' );
				node.dispose();

			} );

		} );

	} );

} );
