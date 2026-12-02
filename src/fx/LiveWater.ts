import * as THREE from 'three';

const RIPPLES = 10;

/**
 * Standing water that moves, and shows the current going through it.
 *
 * Patches a level's own water materials (the lit body and the additive glint
 * sheet over it) rather than replacing them, so they keep every light in the
 * scene. On the way through the vertex shader the surface is lifted by a few
 * crossing swells and by rings spreading out from wherever something hit it
 * (an arc, a body), and its normal is bent to match — that is what makes a
 * torch's highlight crawl over it the way it does on real water. In the
 * fragment shader the same rings carry a cold blue glow outward from every
 * strike, so you can see the charge run across the surface.
 *
 * The plane has to be subdivided for the swell to show (see the builder);
 * on a single quad only the glow and the normals do anything.
 */
export class LiveWater {
  readonly uniforms = {
    uTime: { value: 0 },
    uRip: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 99, 0)) },
    uLive: { value: 0 },
    uGlowCol: { value: new THREE.Color(0x5fd8ff) }
  };
  private next = 0;

  /** `glow`: the lit body (gets the current's light); the glint sheet only rides the swell. */
  patch(mat: THREE.Material, glow: boolean): void {
    const U = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      const common = /* glsl */ `
        uniform float uTime;
        uniform vec4 uRip[${RIPPLES}];
        uniform float uLive;
        uniform vec3 uGlowCol;
        varying vec2 vWXZ;
        // Height of the surface at world (x, z), and its slope
        float lwHeight(vec2 p, out vec2 g) {
          float h = 0.0;
          g = vec2(0.0);
          vec2 D[4];
          D[0] = normalize(vec2(1.0, 0.35)); D[1] = normalize(vec2(-0.6, 1.0));
          D[2] = normalize(vec2(0.2, -1.0)); D[3] = normalize(vec2(-1.0, -0.15));
          float K[4]; K[0] = 1.7; K[1] = 2.9; K[2] = 4.3; K[3] = 6.1;
          float A[4]; A[0] = 0.011; A[1] = 0.007; A[2] = 0.004; A[3] = 0.0025;
          float S[4]; S[0] = 0.9; S[1] = 1.4; S[2] = 2.1; S[3] = 2.9;
          float chop = 1.0 + uLive * 0.8;
          for (int i = 0; i < 4; i++) {
            float ph = dot(D[i], p) * K[i] + uTime * S[i];
            h += A[i] * chop * sin(ph);
            g += A[i] * chop * K[i] * cos(ph) * D[i];
          }
          for (int i = 0; i < ${RIPPLES}; i++) {
            vec4 r = uRip[i];
            if (r.w <= 0.0 || r.z > 4.0) continue;
            vec2 q = p - r.xy;
            float d = length(q) + 1e-4;
            float front = r.z * 2.4;
            float env = exp(-pow((d - front) * 1.8, 2.0)) * exp(-r.z * 1.3) * r.w;
            float ph = (d - front) * 13.0;
            h += 0.03 * env * sin(ph);
            g += 0.03 * env * 13.0 * cos(ph) * (q / d);
          }
          return h;
        }`;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + common)
        .replace(
          '#include <beginnormal_vertex>',
          `vec2 lwG;
          vec4 lwW = modelMatrix * vec4(position, 1.0);
          float lwH = lwHeight(lwW.xz, lwG);
          // (the plane lies flat: its local +Y is world -Z, local +Z is up)
          vec3 objectNormal = normalize(vec3(-lwG.x, lwG.y, 1.0));
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(tangent.xyz);
          #endif`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          {
            vec2 g2;
            vec4 w2 = modelMatrix * vec4(position, 1.0);
            transformed.z += lwHeight(w2.xz, g2);
            vWXZ = w2.xz;
          }`
        );
      if (glow) {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec4 uRip[' + RIPPLES + '];\nuniform float uLive;\nuniform vec3 uGlowCol;\nvarying vec2 vWXZ;')
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            {
              float lw = 0.0;
              for (int i = 0; i < ${RIPPLES}; i++) {
                vec4 r = uRip[i];
                if (r.w <= 0.0 || r.z > 4.0) continue;
                float d = distance(vWXZ, r.xy);
                float front = r.z * 2.4;
                // the ring running out, and the flash where it struck
                lw += exp(-pow((d - front) * 3.2, 2.0)) * exp(-r.z * 2.4) * r.w * 0.55;
                lw += exp(-d * d * 3.0) * exp(-r.z * 7.0) * r.w * 1.8;
              }
              // the whole sheet crawling faintly while it's live
              float crawl = sin(vWXZ.x * 3.1 + uTime * 7.0) * sin(vWXZ.y * 2.3 - uTime * 5.3);
              lw += uLive * 0.035 * max(0.0, crawl);
              totalEmissiveRadiance += uGlowCol * lw;
            }`
          );
      } else {
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;');
      }
    };
    mat.customProgramCacheKey = () => 'livewater:' + (glow ? 1 : 0);
    mat.needsUpdate = true;
  }

  /** Something hit the water at (x, z): a ring of current and a swell running out from it. */
  ripple(x: number, z: number, strength = 1): void {
    const r = this.uniforms.uRip.value[this.next];
    r.set(x, z, 0, strength);
    this.next = (this.next + 1) % RIPPLES;
  }

  update(dt: number, live: number): void {
    this.uniforms.uTime.value += dt;
    this.uniforms.uLive.value = live;
    for (const r of this.uniforms.uRip.value) r.z += dt;
  }
}
