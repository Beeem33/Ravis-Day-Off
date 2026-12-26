import * as THREE from 'three';

/**
 * One set of shaders for the screen and for a picture.
 *
 * What goes to the screen has its tones and its colours done at the end of
 * every shader; what goes into a render target (the soft background of a
 * close-up, a car's mirror, a framed photograph) is left as light, to be done
 * later. Three.js builds those as two different shaders, so the first frame of
 * a close-up had every shader in the level built all over again on it, and on
 * Windows that's a freeze of many seconds at just the wrong moment.
 *
 * So a target is drawn to with the screen's own shaders, told by an exposure
 * below zero to leave the end part out (see shaderPatches). Three only
 * hands the screen's shaders to a target it takes for a headset's, so for the
 * length of the draw that's what it's taken for. The fog and the background go
 * in as plain colours, which it would have given a headset already done: they
 * are undone first by as much. The picture comes out the same.
 */
type Target = THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean };

export function installTargetTwin(renderer: THREE.WebGLRenderer): void {
  const as = <T>(on: boolean, scene: THREE.Object3D, draw: () => T): T => {
    const target = renderer.getRenderTarget() as Target | null;
    if (!on || !target || target.isXRRenderTarget) return draw();
    const s = scene as THREE.Scene;
    const plain: THREE.Color[] = [];
    if (s.isScene) {
      if (s.fog) plain.push(s.fog.color);
      const bg = s.background as THREE.Color | null;
      if (bg?.isColor && bg !== s.fog?.color) plain.push(bg);
    }
    const were = plain.map((c) => c.clone());
    const exposure = renderer.toneMappingExposure;
    const space = target.texture.colorSpace;
    for (const c of plain) c.convertSRGBToLinear();
    renderer.toneMappingExposure = -1;
    target.isXRRenderTarget = true;
    target.texture.colorSpace = renderer.outputColorSpace;
    try {
      return draw();
    } finally {
      plain.forEach((c, i) => c.copy(were[i]));
      renderer.toneMappingExposure = exposure;
      target.isXRRenderTarget = false;
      target.texture.colorSpace = space;
    }
  };
  const render = renderer.render.bind(renderer);
  renderer.render = (scene, camera): void => as(true, scene, () => render(scene, camera));
}
