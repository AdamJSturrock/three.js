import { AnimationMixer, Bone, DetachedBindMode, Group, Mesh, Skeleton, SkinnedMesh } from 'three';
import { clone } from '../utils/SkeletonUtils.js';

// Keep the sampled inverse bind matrix. Recomputing it from the world
// matrix would cancel the player's placement. Using the bind matrix as
// the local transform instead could inflate culling bounds for rigs
// whose geometry and armature are authored in different units.

class PaletteMesh extends SkinnedMesh {

	updateMatrixWorld( force ) {

		Mesh.prototype.updateMatrixWorld.call( this, force );

	}

}

// A stable skeleton per player keeps motion history independent when two players
// arrive at the same sample from different poses. Meshlets read the sample directly.
// Other renderers use the regular skeleton buffer or its padded texture.

class PaletteSkeleton extends Skeleton {

	constructor( pose ) {

		super( pose.bones, pose.boneInverses );
		this.palettePose = pose;
		this.update();

	}

	update() {

		this.boneMatrices.set( this.palettePose.boneMatrices );
		if ( this.boneTexture !== null ) this.boneTexture.needsUpdate = true;

	}

}

/**
 * Samples one looping skeletal animation for a crowd. Each player selects an
 * independent time without evaluating a mixer or traversing a bone hierarchy.
 * The meshlet pipeline uploads each distinct sampled pose once per frame.
 *
 * Use short clips with named tracks. The cloned model must contain its bones.
 * Players contain just the meshes, with rigid attachments in model space.
 * Sampled bones are shared, read-only snapshots. Playback steps between samples
 * without interpolation, so choose a sample rate appropriate for the distance.
 *
 * @three_import import { AnimationPalette } from 'three/addons/animation/AnimationPalette.js';
 */
class AnimationPalette {

	/**
	 * @param {Object3D} root - The character in model space.
	 * @param {AnimationClip} clip - The looping clip.
	 * @param {number} [fps=24] - Target sample rate.
	 */
	constructor( root, clip, fps = 24 ) {

		if ( ! Number.isFinite( clip.duration ) || clip.duration <= 0 || ! Number.isFinite( fps ) || fps <= 0 ) {

			throw new RangeError( 'AnimationPalette: Expected a positive duration and sample rate.' );

		}

		const source = clone( root );
		const mixer = new AnimationMixer( source );
		mixer.clipAction( clip ).play();

		const meshes = [];
		source.traverse( object => {

			if ( object.isMesh ) meshes.push( object );

		} );

		const count = Math.max( 1, Math.round( clip.duration * fps ) );
		const frames = [];
		const animatedVisibility = new Uint8Array( meshes.length );

		for ( let i = 0; i < count; i ++ ) {

			mixer.setTime( i * clip.duration / count );
			source.updateMatrixWorld( true );

			const frame = [];

			for ( let j = 0; j < meshes.length; j ++ ) {

				const mesh = meshes[ j ];
				let pose = null;

				if ( mesh.isSkinnedMesh ) {

					const skeleton = mesh.skeleton;

					const bones = skeleton.bones.map( bone => {

						const snapshot = new Bone();
						snapshot.name = bone.name;
						snapshot.matrixWorld.copy( bone.matrixWorld );
						return snapshot;

					} );

					pose = new Skeleton( bones, skeleton.boneInverses );
					pose.update();

				}

				// Flattening the hierarchy removes the parents that would hide a mesh.
				let ancestor = mesh;
				while ( ancestor !== null && ancestor.visible ) ancestor = ancestor.parent;

				const visible = ancestor === null;
				if ( i > 0 && visible !== frames[ 0 ][ j ].visible ) animatedVisibility[ j ] = 1;

				frame.push( {
					visible,
					pose,
					matrix: mesh.matrixWorld.clone(),
					inverse: mesh.bindMatrixInverse?.clone(),
					weights: mesh.morphTargetInfluences?.slice()
				} );

			}

			frames.push( frame );

		}

		mixer.stopAllAction();

		this.duration = clip.duration;
		this._frames = frames;
		this._meshes = meshes;
		this._animatedVisibility = animatedVisibility;

	}

	/**
	 * Creates a player sharing geometry, materials and sampled poses.
	 *
	 * @return {Group} The player, initially at time zero.
	 */
	createInstance() {

		const player = new Group();

		for ( let i = 0; i < this._meshes.length; i ++ ) {

			const source = this._meshes[ i ];
			const mesh = source.isSkinnedMesh ? new PaletteMesh( source.geometry, source.material ).copy( source, false ) : source.clone( false );
			mesh.matrixAutoUpdate = false;
			mesh.visible = this._frames[ 0 ][ i ].visible;

			if ( mesh.isSkinnedMesh ) {

				mesh.bindMode = DetachedBindMode;
				mesh.skeleton = new PaletteSkeleton( this._frames[ 0 ][ i ].pose );

				// A bounding sphere for a single sample can hide other poses.
				// Meshlet culling computes its own bounds from the sampled bones.

				mesh.frustumCulled = false;

			}

			player.add( mesh );

		}

		this.setTime( player, 0 );

		return player;

	}

	/**
	 * Selects the sample at the given looping time, including negative times.
	 *
	 * @param {Group} player - A player created by this palette.
	 * @param {number} time - Playback time in seconds.
	 */
	setTime( player, time ) {

		const phase = time / this.duration;
		const count = this._frames.length;
		const frame = this._frames[ Math.round( ( phase - Math.floor( phase ) ) * count ) % count ];

		for ( let i = 0; i < frame.length; i ++ ) {

			const mesh = player.children[ i ];
			const { matrix, inverse, pose, weights } = frame[ i ];

			mesh.matrix.copy( matrix );
			mesh.matrixWorldNeedsUpdate = true;
			if ( this._animatedVisibility[ i ] ) mesh.visible = frame[ i ].visible;

			if ( pose !== null ) {

				mesh.bindMatrixInverse.copy( inverse );
				mesh.skeleton.palettePose = pose;
				mesh.skeleton.bones = pose.bones;

			}

			if ( weights !== undefined ) {

				for ( let k = 0; k < weights.length; k ++ ) mesh.morphTargetInfluences[ k ] = weights[ k ];

			}

		}

	}

}

export { AnimationPalette };
