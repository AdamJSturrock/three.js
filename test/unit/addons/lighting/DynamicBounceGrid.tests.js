import { Box3, Color, DataUtils, PointLight, Vector3 } from 'three/webgpu';
import { DynamicBounceGrid } from '../../../../examples/jsm/lighting/DynamicBounceGrid.js';

function box( x, y, z, width, height, depth ) {

	return new Box3( new Vector3( x, y, z ), new Vector3( x + width, y + height, z + depth ) );

}

// Decode one color of the uploaded linear irradiance field at a probe center.
function sample( grid, x, y, z, channel, normalY = 0 ) {

	const { data, width, height, depth } = grid.texture.image;
	const start = 4 * ( x + width * ( y + height * ( z + depth / 3 * channel ) ) );
	return Math.max( 0, DataUtils.fromHalfFloat( data[ start ] ) + normalY * DataUtils.fromHalfFloat( data[ start + 2 ] ) );

}

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'Lighting', () => {

		QUnit.module( 'DynamicBounceGrid', () => {

			QUnit.test( 'Reflect only from surfaces and preserve bounce direction and albedo', assert => {

				const grid = new DynamicBounceGrid( box( 0, 0, 0, 3, 2, 1 ) );
				const source = new PointLight( 0xffffff, 10, 4 );
				source.position.set( 0.5, 1.5, 0.5 );
				grid.update( [ source ] );

				assert.ok( grid.texture.image.data.every( value => value === 0 ), 'No double counting of direct light.' );

				grid.addBox( box( 0, - 1, 0, 3, 1, 1 ), new Color( 1, 0.5, 0 ) );
				grid.prepare();
				grid.update( [ source ] );

				const red = sample( grid, 0, 0, 0, 0, - 1 );
				assert.ok( red > 0, 'Receiver facing the floor catches bounced light.' );
				assert.ok( Math.abs( sample( grid, 0, 0, 0, 1, - 1 ) / red - 0.5 ) < 0.001 );
				assert.strictEqual( sample( grid, 0, 0, 0, 2, - 1 ), 0 );
				assert.strictEqual( sample( grid, 0, 0, 0, 0, 1 ), 0, 'Upward facing surface rejects light from directly below.' );

				source.position.x = 2.5;
				grid.update( [ source ] );
				assert.strictEqual( sample( grid, 2, 0, 0, 0, - 1 ), red, 'Moving light reaches the opposite edge.' );
				assert.ok( sample( grid, 0, 0, 0, 0, - 1 ) < red );

				source.distance = 0.5;
				grid.update( [ source ] );
				assert.ok( grid.texture.image.data.every( value => value === 0 ), 'No reflector within the light range.' );

				source.distance = 0;
				grid.update( [ source ] );
				assert.ok( sample( grid, 2, 0, 0, 0 ) > 0, 'Unlimited range.' );

				grid.update( [] );
				assert.ok( grid.texture.image.data.every( value => value === 0 ), 'Turning off the last emitter clears history.' );
				grid.dispose();

			} );

			QUnit.test( 'Occlude both segments of the indirect light path', assert => {

				const grid = new DynamicBounceGrid( box( 0, 0, 0, 3, 2, 1 ) );
				grid.addBox( box( 0, - 1, 0, 1, 1, 1 ), new Color( 1, 1, 1 ) );

				const source = new PointLight();
				source.position.set( 0.5, 1.5, 0.5 );
				grid.update( [ source ] );
				assert.ok( sample( grid, 2, 1, 0, 0 ) > 0, 'Without a wall light reaches the distant probe.' );

				grid.addBox( box( 1.49, 0, 0, 0.02, 2, 1 ), new Color( 0, 0, 0 ) );
				grid.update( [ source ] );
				assert.ok( sample( grid, 0, 1, 0, 0 ) > 0 );
				assert.strictEqual( sample( grid, 2, 1, 0, 0 ), 0, 'The wall blocks patch-to-probe transfer.' );

				source.position.x = 2.5;
				grid.update( [ source ] );
				assert.ok( grid.texture.image.data.every( value => value === 0 ), 'The wall also blocks the emitter-to-patch ray.' );
				grid.dispose();

			} );

			QUnit.test( 'Validate dimensions and release the texture', assert => {

				const bounds = box( 0, 0, 0, 3, 2, 1 );
				assert.throws( () => new DynamicBounceGrid( bounds, 0 ), /spacing/ );
				assert.throws( () => new DynamicBounceGrid( bounds, 0.001 ), /spacing/ );
				assert.throws( () => new DynamicBounceGrid( new Box3() ), /dimensions/ );

				const grid = new DynamicBounceGrid( bounds, 2 );
				assert.deepEqual( grid.resolution.toArray(), [ 2, 1, 1 ] );
				let disposed = false;
				grid.texture.addEventListener( 'dispose', () => disposed = true );
				grid.dispose();
				assert.ok( disposed );

			} );

		} );

	} );

} );
