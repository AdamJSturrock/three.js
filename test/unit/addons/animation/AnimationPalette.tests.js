import { AnimationClip, BooleanKeyframeTrack, Group, Mesh } from 'three';
import { AnimationPalette } from '../../../../examples/jsm/animation/AnimationPalette.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'AnimationPalette', () => {

		QUnit.test( 'Flattened attachments inherit visibility at each sample', assert => {

			const root = new Group();
			const cape = new Group();
			const hidden = new Group();
			cape.name = 'Cape';
			hidden.visible = false;
			root.add( cape, hidden, new Mesh() );
			cape.add( new Mesh() );
			hidden.add( new Mesh() );

			const track = new BooleanKeyframeTrack( 'Cape.visible', [ 0, 0.5 ], [ false, true ] );
			const palette = new AnimationPalette( root, new AnimationClip( 'walk', 1, [ track ] ), 4 );
			const a = palette.createInstance();
			const b = palette.createInstance();

			assert.notOk( a.children[ 0 ].visible, 'The first sample hides the cape.' );
			assert.notOk( a.children[ 1 ].visible, 'Meshes under a hidden group stay hidden.' );
			assert.ok( cape.visible, 'Sampling does not change the source.' );

			a.children[ 2 ].visible = false;
			palette.setTime( a, - 0.5 );
			assert.ok( a.children[ 0 ].visible, 'The cape becomes visible in the second half.' );
			assert.notOk( b.children[ 0 ].visible, 'The second player stays at its own sample.' );
			assert.notOk( a.children[ 2 ].visible, 'Playback preserves overrides on unanimated attachments.' );

			palette.setTime( a, 1.25 );
			assert.notOk( a.children[ 0 ].visible, 'Looping restores the initial visibility.' );

		} );

	} );

} );
