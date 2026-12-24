import * as THREE from 'three';

/**
 * Three.js works out every point and spot light in full at every pixel,
 * whether or not it reaches: with a dozen in a level, most of them switched
 * off (muzzle flashes, sparks) or out of range, that's most of a pixel's
 * cost. It already knows which those are (`directLight.visible`); so they're
 * passed over. The picture's the same to the last bit.
 */
{
  const call = 'RE_Direct( directLight, geometryPosition';
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const dir = chunk.indexOf('NUM_DIR_LIGHTS');
  const local = chunk.slice(0, dir);
  THREE.ShaderChunk.lights_fragment_begin = local.split(call).join(`if ( directLight.visible ) ${call}`) + chunk.slice(dir);
}
