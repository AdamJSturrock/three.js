import { DepthTexture, PerspectiveCamera, RenderTarget, Texture } from 'three/webgpu';
import { texture } from 'three/tsl';
import { taau } from '../../../../examples/jsm/tsl/display/TAAUNode.js';
import { createRenderer, generateCode } from '../../tsl/code.js';

function createScenePass() {

	const camera = new PerspectiveCamera();
	const target = new RenderTarget( 32, 32, { count: 2, depthTexture: new DepthTexture( 32, 32 ) } );
	const node = taau( texture( target.texture ), texture( target.depthTexture ), texture( target.textures[ 1 ] ), camera );
	return { camera, target, node };

}

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'TAAUNode', () => {

			QUnit.test( 'Reject stale color on camera cuts, output resizes and input scale changes', assert => {

				const { target, node } = createScenePass();
				let size = 64;
				const history = [];

				const renderer = {
					getDrawingBufferSize: v => v.set( size, size ),
					getRenderTarget: () => null,
					getActiveCubeFace: () => 0,
					getActiveMipmapLevel: () => 0,
					getRenderObjectFunction: () => null,
					getPixelRatio: () => 1,
					getMRT: () => null,
					getClearColor: c => c,
					getClearAlpha: () => 1,
					getScissorTest: () => false,
					setRenderTarget() {},
					setRenderObjectFunction() {},
					setPixelRatio() {},
					setMRT() {},
					setClearColor() {},
					setScissorTest() {},
					copyTextureToTexture() {},
					render: () => history.push( node._historyValid.value )
				};

				const render = () => node.updateBefore( { renderer } );

				render();
				render();
				node.resetHistory();
				render();
				render();
				assert.deepEqual( history.splice( 0 ), [ false, true, false, true ], 'One resolve per frame, even after a cut.' );

				size = 96;
				node.setSize( size, size );
				render();
				node.setSize( size, size );
				render();
				assert.deepEqual( history.splice( 0 ), [ false, true ], 'A manual resize invalidates history only when dimensions change.' );

				// The renderer resizes the depth attachment when binding the target.
				target.setSize( 48, 48 );
				target.depthTexture.image.width = 48;
				target.depthTexture.image.height = 48;
				render();
				render();
				assert.deepEqual( history, [ false, true ], 'A new depth size invalidates the old history pair.' );
				assert.strictEqual( node._historyRenderTarget.textures.length, 1, 'Only the resolved color is copied to history.' );

				node.dispose();
				target.dispose();

			} );

			QUnit.test( 'Restart jitter after a seek without changing an off-center camera', assert => {

				const { camera, node, target } = createScenePass();
				camera.setViewOffset( 100, 80, 10, 5, 80, 70 );
				const original = camera.projectionMatrix.clone();

				node.setViewOffset( 32, 32 );
				const initial = camera.projectionMatrix.clone();
				node.clearViewOffset();
				node.setViewOffset( 32, 32 );
				const second = camera.projectionMatrix.clone();
				node.clearViewOffset();
				node.resetHistory();
				node.setViewOffset( 32, 32 );
				const afterSeek = camera.projectionMatrix.clone();
				node.clearViewOffset();

				assert.notOk( initial.equals( second ), 'Successive samples have different offsets.' );
				assert.ok( initial.equals( afterSeek ), 'Replaying the first frame starts at the same sample.' );
				assert.ok( original.equals( camera.projectionMatrix ), 'Picking retains the original camera projection.' );

				node.dispose();
				target.dispose();

			} );

			QUnit.test( 'An optional reactive mask adds one fetch to the resolve', assert => {

				const { node, target } = createScenePass();
				const renderer = createRenderer( 'wgsl' );

				function countLoads() {

					generateCode( () => node, 'wgsl', renderer );
					const code = generateCode( () => node._resolveMaterial.fragmentNode, 'wgsl', renderer );
					return code.match( /textureLoad\(/g ).length;

				}

				const loads = countLoads();
				node.reactiveMaskNode = texture( new Texture() );
				assert.strictEqual( countLoads(), loads + 1 );

				node.dispose();
				target.dispose();

			} );

		} );

	} );

} );
