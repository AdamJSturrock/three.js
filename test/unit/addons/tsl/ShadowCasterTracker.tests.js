import { Box3, Group, Vector3 } from 'three/webgpu';
import { ShadowCasterTracker } from '../../../../examples/jsm/tsl/shadows/ShadowCasterTracker.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'ShadowCasterTracker', () => {

		QUnit.test( 'Track motion, animation in place, visibility and removal', assert => {

			const updates = [];
			const tracker = new ShadowCasterTracker( { invalidateDynamic: box => updates.push( [ box.min.x, box.max.x ] ) } );
			const parent = new Group();
			const caster = new Group();
			parent.add( caster );
			const bounds = new Box3( new Vector3( - 1, - 1, - 1 ), new Vector3( 1, 1, 1 ) );

			tracker.track( caster, bounds, false );
			tracker.update();
			tracker.update();
			assert.deepEqual( updates.splice( 0 ), [ [ - 1, 1 ] ], 'A rigid caster at rest updates only once.' );

			parent.position.x = 8;
			parent.scale.x = 2;
			tracker.update();
			assert.deepEqual( updates.splice( 0 ), [ [ - 1, 1 ], [ 6, 10 ] ], 'Parent motion clears the old location and marks the new one.' );

			parent.visible = false;
			tracker.update();
			tracker.update();
			assert.deepEqual( updates.splice( 0 ), [ [ 6, 10 ] ], 'Hiding the group clears the shadow once.' );

			tracker.track( caster, bounds );
			parent.visible = true;
			tracker.update();
			tracker.update();
			assert.deepEqual( updates.splice( 0 ), [ [ 6, 10 ], [ 6, 10 ] ], 'Animation in place changes the shadow.' );

			tracker.untrack( caster );
			tracker.update();
			assert.deepEqual( updates, [ [ 6, 10 ] ], 'Removing the caster clears its last shadow.' );

		} );

	} );

} );
