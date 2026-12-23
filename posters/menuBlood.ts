// Taken from src/scenes/MainMenuScene.ts: the blood on his white suit, as the main menu has it.
import * as THREE from 'three';
export function skinUnderShirt(base: THREE.Material): THREE.Material {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <common>', '#include <common>\n' + NOISE + BLOOD)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n  if (vRest.y < 1.43 && abs(vRest.x) < 0.22) discard;\n  vec2 bl = faceBlood(vRest);\n  diffuseColor.rgb = bloodColour(bl.x * 0.92, 0.0, diffuseColor.rgb, vRest.xy * 2.0) * mix(1.0, 1.7, smoothstep(0.2, 0.8, bl.x));'
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.28, smoothstep(0.3, 1.0, bl.x));');
  };
  m.customProgramCacheKey = () => 'menu-skin-under-shirt-bloodied';
  return m;
}
const NOISE = /* glsl */ `
  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 4; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s;
  }
`;
const BLOOD = /* glsl */ `
  float bh(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float drop(vec2 p, vec2 c, float r, vec2 dir, float stretch) {
    vec2 d = p - c;
    float a = dot(d, dir);
    float b = dot(d, vec2(-dir.y, dir.x));
    // (the tail drawn out behind the head of it, the way it flew)
    float k = a < 0.0 ? stretch : 1.0;
    return 1.0 - smoothstep(r * 0.55, r, length(vec2(a / k, b)));
  }
  vec2 shirtBlood(vec3 p) {
    vec2 q = p.xy;
    float front = smoothstep(0.015, 0.05, p.z);
    float m = 0.0;
    // A soak on his right, low on the chest
    vec2 c = vec2(-0.105, 1.2);
    vec2 d = (q - c) * vec2(1.0, 0.8);
    // (turned and pulled about, so the noise's own grid doesn't square it off)
    vec2 t = mat2(0.79, 0.61, -0.61, 0.79) * q;
    vec2 wq = vec2(fbm(t * 26.0 + 5.0), fbm(t * 26.0 + 31.0)) - 0.5;
    d += wq * 0.055;
    float an = atan(d.y, d.x);
    float r = 0.043 + 0.012 * sin(an * 3.0 + 0.8) + 0.008 * sin(an * 5.0 + 2.1) + 0.006 * sin(an * 11.0) + 0.03 * (fbm(t * 70.0 + 3.1) - 0.5);
    float L = length(d);
    float soak = 1.0 - smoothstep(r - 0.018, r, L);
    float halo = (1.0 - smoothstep(r, r + 0.022, L)) * (1.0 - soak);
    m = max(m, soak);
    // Spray up and across his chest from it, strung out the way it flew
    vec2 dir = normalize(vec2(0.55, 0.83));
    vec2 side = vec2(-dir.y, dir.x);
    for (int i = 0; i < 26; i++) {
      float fi = float(i);
      float t = bh(fi + 1.3);
      vec2 cc = c + dir * (0.03 + t * 0.24) + side * (bh(fi + 7.7) - 0.5) * (0.05 + t * 0.14);
      float rr = mix(0.012, 0.0035, t) * (0.6 + 0.8 * bh(fi + 3.9));
      m = max(m, drop(q, cc, rr, dir, 2.2 + t * 2.0));
    }
    // A fine mist of it round the spray
    float mist = step(0.86, vnoise(q * 220.0)) * (1.0 - smoothstep(0.05, 0.2, length((q - c - dir * 0.08) * vec2(1.0, 0.7))));
    // Two runs down out of the soak, a bead at the foot of each
    for (int j = 0; j < 2; j++) {
      float fx = c.x - 0.025 + float(j) * 0.04 + 0.004 * sin(q.y * 60.0 + float(j));
      float top = c.y - 0.03;
      float len = 0.09 + 0.05 * float(j);
      float run = (1.0 - smoothstep(0.0015, 0.0045, abs(q.x - fx))) * step(top - len, q.y) * step(q.y, top);
      run = max(run, 1.0 - smoothstep(0.004, 0.007, length(q - vec2(fx, top - len))));
      m = max(m, run);
    }
    return vec2(m * front, halo * front);
  }
  vec2 faceBlood(vec3 p) {
    if (p.y < 1.55 || p.z < 0.02 || abs(p.x) > 0.1) return vec2(0.0);
    vec2 q = p.xy;
    float m = 0.0;
    // Spatter across his right cheek and up into the brow
    vec2 dir = normalize(vec2(0.45, 0.89));
    vec2 side = vec2(-dir.y, dir.x);
    vec2 c = vec2(-0.048, 1.572);
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float t = bh(fi + 21.1);
      vec2 cc = c + dir * (t * 0.1) + side * (bh(fi + 5.3) - 0.5) * (0.02 + t * 0.05);
      float rr = mix(0.0045, 0.0018, t) * (0.6 + 0.8 * bh(fi + 9.1));
      m = max(m, drop(q, cc, rr, dir, 2.0 + t * 1.5));
    }
    // And a smear back across the cheekbone, where he's wiped at it
    vec2 sd = q - vec2(-0.05, 1.594);
    float band = 1.0 - smoothstep(0.003, 0.009, abs(sd.y + sd.x * 0.25));
    float span = smoothstep(-0.045, -0.02, sd.x) * (1.0 - smoothstep(0.02, 0.035, sd.x));
    m = max(m, band * span * (0.55 + 0.45 * vnoise(q * 400.0)) * 0.85);
    // (not in his eyes: the sockets kept clean)
    for (int e = 0; e < 2; e++) {
      vec2 eye = vec2(e == 0 ? -0.033 : 0.033, 1.622);
      m *= smoothstep(0.012, 0.02, length((q - eye) * vec2(0.8, 1.6)));
    }
    return vec2(m * smoothstep(0.02, 0.05, p.z), 0.0);
  }
  vec3 bloodColour(float m, float halo, vec3 base, vec2 q) {
    vec3 fresh = vec3(0.17, 0.005, 0.009);
    vec3 dry = vec3(0.055, 0.004, 0.006);
    vec3 col = mix(dry, fresh, smoothstep(0.4, 1.0, m) * (0.7 + 0.3 * vnoise(q * 90.0)));
    vec3 c = mix(base, col, smoothstep(0.0, 0.6, m));
    return mix(c, base * vec3(0.86, 0.6, 0.6), halo * 0.55);
  }
`;

/** His white shirt, with the blood worked into it (see BLOOD). */
export function bloodyShirt(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\n' + NOISE + BLOOD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec2 bl = shirtBlood(vRest);\n  diffuseColor.rgb = bloodColour(bl.x, bl.y, diffuseColor.rgb, vRest.xy);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.3, smoothstep(0.3, 1.0, bl.x));');
  };
  m.customProgramCacheKey = () => 'menu-shirt-blood';
}
