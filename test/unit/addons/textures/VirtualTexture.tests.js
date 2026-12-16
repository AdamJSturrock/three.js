import { VirtualTexture } from '../../../../examples/jsm/textures/VirtualTexture.js';

const min = { x: 0, y: 0 };
const max = { x: 1, y: 1 };

function page( color ) {

	return new Uint8Array( 4 * 4 * 4 ).fill( color );

}

function entry( cache, x, y ) {

	const { data, width } = cache.table.image;
	const i = 2 * ( y * width + x );
	return [ data[ i ], data[ i + 1 ] ];

}

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'VirtualTexture', () => {

		QUnit.test( 'streams only missing pages and falls back to the best resident ancestor', async ( assert ) => {

			const cache = new VirtualTexture( 2, 2, 3, page( 1 ), ( level, x, y ) => page( level + 1 + x + y ) );

			assert.ok( cache.sample().isNode );
			assert.deepEqual( entry( cache, 0, 0 ), [ 0, 0 ], 'root available immediately' );
			assert.deepEqual( [ ...cache.pages.layerUpdates ], [ 0 ] );
			cache.pages.clearLayerUpdates();

			cache.setView( 1, min, { x: .5, y: .5 } );
			assert.ok( await cache.update() );
			assert.deepEqual( [ ...cache.pages.layerUpdates ], [ 1 ], 'only one dirty layer' );
			assert.strictEqual( cache.pages.image.data[ 64 ], 2 );
			cache.setView( 2, min, { x: .25, y: .25 } );
			assert.deepEqual( entry( cache, 0, 0 ), [ 1, 1 ], 'parent while loading' );
			assert.ok( await cache.update() );
			assert.deepEqual( entry( cache, 0, 0 ), [ 2, 2 ] );
			assert.deepEqual( entry( cache, 1, 1 ), [ 1, 1 ], 'sibling still has parent' );
			assert.notOk( await cache.update(), 'cache hit' );

			cache.setView( 1, min, { x: .5, y: .5 } );
			assert.deepEqual( entry( cache, 0, 0 ), [ 1, 1 ], 'zooming out avoids undersampling the child' );
			cache.setView( 2, { x: .75, y: .75 }, max );
			await cache.update();
			assert.deepEqual( entry( cache, 3, 3 ), [ 2, 2 ] );
			assert.deepEqual( entry( cache, 0, 0 ), [ 1, 1 ], 'evicted child cannot point at new data' );
			assert.strictEqual( cache.pages.image.data[ 0 ], 1, 'root remains pinned' );
			cache.dispose();

		} );

		QUnit.test( 'coarsens to fit and retains visible pages across a pan', async ( assert ) => {

			const cache = new VirtualTexture( 2, 2, 3, page( 1 ), () => page( 2 ) );
			cache.setView( 2, min, max );
			assert.strictEqual( cache.level, 0 );
			cache.setView( 2, min, { x: 1, y: .25 } );
			assert.strictEqual( cache.level, 1 );
			cache.setView( 2, min, { x: .5, y: .25 } );
			await cache.update();
			await cache.update();
			cache.setView( 2, { x: .25, y: 0 }, { x: .75, y: .25 } );
			await cache.update();
			assert.deepEqual( entry( cache, 0, 0 ), [ 0, 0 ] );
			assert.deepEqual( entry( cache, 1, 0 ), [ 2, 2 ] );
			assert.deepEqual( entry( cache, 2, 0 ), [ 1, 2 ] );
			assert.notOk( await cache.update() );
			cache.dispose();

		} );

		QUnit.test( 'rejects malformed data without losing residency', async ( assert ) => {

			assert.throws( () => new VirtualTexture( 2, 2, 2, page( 1 ).subarray( 1 ), () => {} ), /RGBA8/ );
			const cache = new VirtualTexture( 2, 2, 2, page( 1 ), ( level, x ) => x === 0 ? page( 2 ) : new Uint8Array( 3 ) );
			assert.throws( () => cache.setView( 3, min, max ), /Invalid view/ );
			cache.setView( 1, min, { x: .5, y: .5 } );
			await cache.update();
			cache.setView( 1, { x: .5, y: 0 }, { x: 1, y: .5 } );
			await assert.rejects( cache.update(), /RGBA8/ );
			assert.deepEqual( entry( cache, 0, 0 ), [ 1, 1 ] );
			assert.deepEqual( entry( cache, 3, 0 ), [ 0, 0 ] );
			cache.dispose();

		} );

		QUnit.test( 'an unavailable page does not block its neighbours', async ( assert ) => {

			let offline = true;
			const cache = new VirtualTexture( 2, 1, 3, page( 1 ), async ( level, x ) => {

				if ( offline && x === 0 ) throw new Error( 'offline' );
				return page( x + 2 );

			} );

			cache.setView( 1, min, { x: 1, y: .5 } );
			await assert.rejects( cache.update(), /offline/ );
			assert.ok( await cache.update() );
			assert.deepEqual( entry( cache, 0, 0 ), [ 0, 0 ], 'root covers the missing page' );
			assert.deepEqual( entry( cache, 1, 0 ), [ 1, 1 ], 'neighbour is ready' );
			offline = false;
			assert.ok( await cache.update() );
			assert.deepEqual( entry( cache, 0, 0 ), [ 2, 1 ], 'retry succeeds' );
			assert.notOk( cache.needsUpdate );
			cache.dispose();

		} );

		QUnit.test( 'panning keeps failed requests behind other visible pages', async ( assert ) => {

			const cache = new VirtualTexture( 2, 2, 4, page( 1 ), async ( level, x ) => {

				if ( x === 0 ) throw new Error( 'offline' );
				return page( 2 );

			} );

			cache.setView( 2, min, { x: .5, y: .25 } );
			await assert.rejects( cache.update(), /offline/ );
			cache.setView( 2, min, { x: .75, y: .25 } );
			assert.ok( await cache.update() );
			assert.deepEqual( entry( cache, 1, 0 ), [ 1, 2 ], 'the waiting neighbour loads before the failed page retries' );
			cache.dispose();

		} );

		QUnit.test( 'cancels obsolete requests when panning or disposing', async ( assert ) => {

			let signal;
			const cache = new VirtualTexture( 2, 2, 3, page( 1 ), ( level, x, y, abortSignal ) => {

				if ( y === 3 ) return page( 3 );
				signal = abortSignal;
				return new Promise( ( resolve, reject ) => {

					signal.addEventListener( 'abort', () => reject( signal.reason ) );

				} );

			} );

			cache.setView( 2, min, { x: .25, y: .25 } );
			const first = cache.update();
			cache.setView( 2, min, { x: .5, y: .25 } );
			assert.notOk( signal.aborted, 'still visible' );
			cache.setView( 2, { x: .75, y: .75 }, max );
			assert.ok( signal.aborted, 'obsolete page' );
			assert.notOk( await first );
			assert.ok( await cache.update() );
			assert.deepEqual( entry( cache, 3, 3 ), [ 1, 2 ] );

			cache.setView( 2, min, { x: .25, y: .25 } );
			const last = cache.update();
			cache.dispose();
			assert.ok( signal.aborted, 'disposed' );
			assert.notOk( await last );

		} );

		QUnit.test( 'bounds concurrent work and discards stale or disposed requests', async ( assert ) => {

			let resolve;
			const cache = new VirtualTexture( 2, 2, 2, page( 1 ), () => new Promise( done => resolve = done ) );
			cache.setView( 2, min, { x: .25, y: .25 } );
			const first = cache.update();
			assert.notOk( await cache.update() );
			cache.setView( 2, { x: .75, y: .75 }, max );
			cache.setView( 2, min, { x: .25, y: .25 } );
			resolve( page( 2 ) );
			assert.notOk( await first, 'an obsolete response cannot satisfy a new request for the same page' );
			assert.deepEqual( entry( cache, 0, 0 ), [ 0, 0 ] );
			const second = cache.update();
			const version = cache.pages.version;
			cache.dispose();
			resolve( page( 3 ) );
			assert.notOk( await second );
			assert.strictEqual( cache.pages.version, version );

		} );

	} );

} );
