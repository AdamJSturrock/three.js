import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const base = '6574ba78797f754e9527e05b3dbe8e20a6e63edd';
const patch = 'ba1924747bcbd4dd16c5f3790dbcc215acf46ef0';
const pipeline = '/examples/jsm/pipelines/MeshletDrawingPipeline.js';
function source( revision, path ) {

	return execFileSync( 'git', [ 'show', revision + ':' + path.slice( 1 ) ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 } );

}

const files = new Map();

for ( const path of [
	'/build/three.core.js', '/build/three.webgpu.js', '/build/three.nodes.js', '/build/three.tsl.js',
	'/examples/jsm/utils/MeshletGeometryUtils.js', '/examples/jsm/libs/meshopt_clusterizer.module.js',
	'/examples/jsm/libs/meshopt_simplifier.module.js'
] ) {

	const contents = source( base, path );
	assert.ok( contents === source( patch, path ), 'Shared dependency changed: ' + path );
	files.set( path, contents );

}

const versions = new Map( [ base, patch ].map( sha => [ sha, source( sha, pipeline ) ] ) );

export { base, patch, pipeline, files, versions };
