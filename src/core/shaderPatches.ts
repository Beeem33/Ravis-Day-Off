import * as THREE from 'three';

/**
 * How a pixel's lit, rewritten for two things: the time a pixel takes, and
 * the time the shader takes to build.
 *
 * Three.js pastes its whole lighting model into every lit shader once for
 * every light in the scene ("unrolling" the loop over them). With twenty
 * lamps that's a shader of ninety thousand characters, and on Windows, where
 * the browser hands it on to Direct3D's own compiler, half a second or more
 * for each of the sixty or seventy a level needs: half a minute of loading
 * the first time round, and a freeze for any that turns up mid-level. One
 * loop over all of them, suns and spots and lamps, has it in there once.
 *
 * (Shadows have a texture each, which a loop can't pick between: how much of
 * each light gets past them is worked out first, one after another. There's
 * one in a scene, if that. Lamps with shadows and lights that throw pictures
 * aren't seen to: nothing here has any.)
 *
 * And it works every light out in full at every pixel, whether or not it
 * reaches. It already knows which don't (`directLight.visible`), so they're
 * passed over; and the lamps LightLock tops the count up with are all at the
 * end, marked by a decay below zero, so the first one ends the loop. The
 * picture's the same.
 */
{
  const C = THREE.ShaderChunk;
  const from = C.lights_fragment_begin.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
  const to = C.lights_fragment_begin.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (from >= 0 && to > from)
    C.lights_fragment_begin =
      C.lights_fragment_begin.slice(0, from) +
      `#if ( NUM_DIR_LIGHTS + NUM_SPOT_LIGHTS + NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	float dirShade[ NUM_DIR_LIGHT_SHADOWS ];
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		dirShade[ i ] = receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	float spotShade[ NUM_SPOT_LIGHT_SHADOWS ];
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotShade[ i ] = receiveShadow ? getShadow( spotShadowMap[ i ], spotLightShadows[ i ].shadowMapSize, spotLightShadows[ i ].shadowIntensity, spotLightShadows[ i ].shadowBias, spotLightShadows[ i ].shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	for ( int i = 0; i < NUM_DIR_LIGHTS + NUM_SPOT_LIGHTS + NUM_POINT_LIGHTS; i ++ ) {
		directLight.visible = false;
		#if NUM_DIR_LIGHTS > 0
		if ( i < NUM_DIR_LIGHTS ) {
			getDirectionalLightInfo( directionalLights[ i ], directLight );
			#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
			if ( i < NUM_DIR_LIGHT_SHADOWS ) directLight.color *= dirShade[ i ];
			#endif
			directLight.visible = directLight.color != vec3( 0.0 );
		}
		#endif
		#if NUM_SPOT_LIGHTS > 0
		if ( i >= NUM_DIR_LIGHTS && i < NUM_DIR_LIGHTS + NUM_SPOT_LIGHTS ) {
			int s = i - NUM_DIR_LIGHTS;
			if ( spotLights[ s ].decay >= 0.0 ) getSpotLightInfo( spotLights[ s ], geometryPosition, directLight );
			#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
			if ( s < NUM_SPOT_LIGHT_SHADOWS ) directLight.color *= spotShade[ s ];
			#endif
		}
		#endif
		#if NUM_POINT_LIGHTS > 0
		if ( i >= NUM_DIR_LIGHTS + NUM_SPOT_LIGHTS ) {
			int p = i - NUM_DIR_LIGHTS - NUM_SPOT_LIGHTS;
			if ( pointLights[ p ].decay < 0.0 ) break;
			getPointLightInfo( pointLights[ p ], geometryPosition, directLight );
		}
		#endif
		if ( directLight.visible ) {
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
#endif
` +
      C.lights_fragment_begin.slice(to);
}

/**
 * Bones by number, kept as floats.
 *
 * Direct3D won't turn a whole number in a mesh into the float the shader asks
 * for, so the browser on Windows quietly builds the shader over again to do
 * it: on the first frame it's drawn with, whatever was built beforehand, with
 * everything stopped while it does. That was every man's skin, shirt, mouth
 * and lips, a third to half a second each. (Nothing else in the game keeps
 * whole numbers that aren't fractions of something, which it can turn.)
 */
{
  const floats = new WeakMap<THREE.BufferAttribute, THREE.BufferAttribute>();
  const set = THREE.BufferGeometry.prototype.setAttribute;
  THREE.BufferGeometry.prototype.setAttribute = function (this: THREE.BufferGeometry, name, attribute) {
    const a = attribute as THREE.BufferAttribute;
    if (name === 'skinIndex' && a.isBufferAttribute && !(a.array instanceof Float32Array)) {
      let f = floats.get(a);
      if (!f) {
        // (the one copy, for however many meshes share it)
        f = new THREE.BufferAttribute(new Float32Array(a.array), a.itemSize);
        f.name = a.name;
        f.setUsage(a.usage);
        floats.set(a, f);
      }
      return set.call(this, name, f);
    }
    return set.call(this, name, attribute);
  } as typeof set;
}

/**
 * The end of a shader, where light's made into the colours of the screen: left
 * out when the exposure's below zero, which is how a draw into a picture
 * says it wants the light as it is (see TargetTwin).
 */
{
  const C = THREE.ShaderChunk;
  C.tonemapping_fragment = `
#if defined( TONE_MAPPING )
	if ( toneMappingExposure >= 0.0 ) gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif
`;
  // (the tone mapping's own part has the uniform in it, where that's been put in: once is enough)
  C.tonemapping_pars_fragment = `
#define HAS_EXPOSURE
${C.tonemapping_pars_fragment}`;
  C.colorspace_pars_fragment = `
#ifndef HAS_EXPOSURE
	uniform float toneMappingExposure;
#endif
${C.colorspace_pars_fragment}`;
  C.colorspace_fragment = `
if ( toneMappingExposure >= 0.0 ) gl_FragColor = linearToOutputTexel( gl_FragColor );
`;
}

/**
 * Both kinds of fog in the one shader, or a level with the one kind can't use
 * what a level with the other has built. The thickening kind (FogExp2) is given
 * to the shader as the plain kind starting a million metres behind, with its
 * density for the far end (see LightLock).
 */
{
  const line = 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );';
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
    line,
    'float fogFactor = fogNear < -100000.0 ? 1.0 - exp( - fogFar * fogFar * vFogDepth * vFogDepth ) : smoothstep( fogNear, fogFar, vFogDepth );'
  );
}
