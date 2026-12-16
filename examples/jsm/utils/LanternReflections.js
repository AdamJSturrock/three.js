import { AdditiveBlending, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { cameraPosition, instanceIndex, positionLocal, positionWorld, smoothstep, texture, uv, varying, vec2, vec3 } from 'three/tsl';

// Mirror the brightest avenue emitters in the horizontal paving. Intersect
// the eye-to-mirrored-light ray with y=0, then stretch the specular footprint
// along the ground projection of the ray. Sources stay in the reflection
// even when they leave the viewport or the nearby point light budget.
function createLanternReflections( normalMap, count, source ) {

	const { position, intensity } = source( instanceIndex );
	const eye = cameraPosition.y.max( 0.01 );
	const rise = eye.add( position.y );
	const delta = position.xz.sub( cameraPosition.xz );
	const run = delta.length().max( 0.001 );
	const axis = delta.div( run );
	const across = vec2( axis.y.negate(), axis.x );
	const fraction = eye.div( rise );
	const center = cameraPosition.xz.add( delta.mul( fraction ) );
	const distance = vec2( run, rise ).length();
	const grazing = rise.div( distance ).oneMinus();

	// Rougher reflections spread out with distance. Limit the footprint at
	// grazing angles to avoid drawing the entire road for distant lights.
	const width = distance.mul( fraction ).mul( 0.057 ).add( 0.21 ).min( 1.68 );
	const length = width.mul( run.div( rise ).mul( 1.75 ).add( 1 ) ).min( 10 );
	const xz = center.add( across.mul( positionLocal.x.mul( width ) ) ).add( axis.mul( positionLocal.y.mul( length ) ) );
	const material = new MeshBasicNodeMaterial( { transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false } );
	material.positionNode = vec3( xz.x, 0.006, xz.y );

	// Match the road's five-metre tile and its negative world Z for V.
	// The mip chain smooths the broken streaks continuously on ascent.
	const stone = texture( normalMap, positionWorld.xz.mul( vec2( 0.2, - 0.2 ) ) ).xyz;
	const offset = stone.xy.sub( 0.5 ).mul( vec2( 1.3, 0.72 ) );
	const coord = uv().mul( 2 ).sub( 1 );
	const radial = coord.add( offset );
	const r2 = radial.dot( radial );
	const edge = smoothstep( 0.45, 1, coord.dot( coord ) ).oneMinus();
	const streak = r2.mul( 21 ).add( 1 ).reciprocal().pow( 2 ).add( r2.mul( 6 ).add( 1 ).reciprocal().mul( 0.18 ) );
	const gloss = stone.z.sub( 0.5 ).mul( 2 ).pow( 4 );
	const falloff = distance.mul( 0.029 ).add( 1 ).reciprocal().pow( 2 );
	const reflected = varying( intensity.mul( grazing.mul( 0.082 ).add( 0.034 ) ).mul( falloff ) );
	material.colorNode = reflected.mul( gloss ).mul( edge ).mul( streak );

	const mesh = new Mesh( new PlaneGeometry( 2, 2 ), material );
	mesh.name = 'Lantern City / Wet paving';
	mesh.count = count;
	mesh.frustumCulled = false;
	return mesh;

}

export { createLanternReflections };
