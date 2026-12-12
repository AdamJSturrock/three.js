import { Box3, DirectionalLight, PointLight, RenderTarget, Vector3 } from 'three/webgpu';
import { VirtualShadowNode } from '../../../../examples/jsm/tsl/shadows/VirtualShadowNode.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'VirtualShadowNode', () => {

			QUnit.test( 'Reject unsupported lights and cache sizes', assert => {

				assert.throws( () => new VirtualShadowNode( new PointLight() ), /directional/ );
				assert.throws( () => new VirtualShadowNode( new DirectionalLight(), { grid: 2, windowSize: 3 } ), /resident/ );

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
