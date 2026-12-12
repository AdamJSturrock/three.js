import { Box3, Matrix4 } from 'three/webgpu';

/**
 * Tracks registered dynamic shadow casters in a virtual shadow map. One
 * registration can cover a character with several skinned meshes. Use a
 * conservative box for the whole animation to avoid walking skinned vertices.
 *
 * @three_import import { ShadowCasterTracker } from 'three/addons/tsl/shadows/ShadowCasterTracker.js';
 */
class ShadowCasterTracker {

	/**
	 * @param {VirtualShadowNode} shadow - The shadow cache to update.
	 */
	constructor( shadow ) {

		this.shadow = shadow;
		this._casters = new Map();

	}

	/**
	 * Registers a caster or replaces its bounds. The caller puts the meshes
	 * on the dynamic layer and keeps the local box fixed until re-registration.
	 *
	 * @param {Object3D} object - Root of the moving object.
	 * @param {Box3} bounds - Local bounds enclosing all poses and displacements.
	 * @param {boolean} [animated=true] - Whether the shape inside the box can change.
	 */
	track( object, bounds, animated = true ) {

		this.untrack( object );
		this._casters.set( object, { bounds, animated, previous: new Box3(), matrix: new Matrix4() } );

	}

	/**
	 * Clears the last shadow when removing a caster from the scene.
	 *
	 * @param {Object3D} object - Previously registered caster.
	 */
	untrack( object ) {

		const entry = this._casters.get( object );
		if ( entry === undefined ) return;

		if ( ! entry.previous.isEmpty() ) this.shadow.invalidateDynamic( entry.previous );
		this._casters.delete( object );

	}

	/**
	 * Call after advancing animations and before rendering. Even with a fixed
	 * root, a swinging arm can change the silhouette inside the same box.
	 */
	update() {

		for ( const [ object, entry ] of this._casters ) {

			const { bounds, animated, previous, matrix } = entry;
			let ancestor = object;
			while ( ancestor !== null && ancestor.visible ) ancestor = ancestor.parent;

			if ( ancestor !== null ) {

				if ( ! previous.isEmpty() ) {

					this.shadow.invalidateDynamic( previous );
					previous.makeEmpty();

				}

				continue;

			}

			object.updateWorldMatrix( true, false );

			if ( ! previous.isEmpty() && matrix.equals( object.matrixWorld ) ) {

				if ( animated ) this.shadow.invalidateDynamic( previous );
				continue;

			}

			if ( ! previous.isEmpty() ) this.shadow.invalidateDynamic( previous );
			matrix.copy( object.matrixWorld );
			previous.copy( bounds ).applyMatrix4( matrix );
			this.shadow.invalidateDynamic( previous );

		}

	}

}

export { ShadowCasterTracker };
