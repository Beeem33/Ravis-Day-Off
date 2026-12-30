import * as THREE from 'three';
import { AIR, ownAir } from './AlienAir';

/**
 * SinkRock — what the great sinkhole's rock is drawn with, and the noise its
 * water, sky and moonbeams are made of: all of it cheap, since the rock fills
 * the screen and the water stands the height of it.
 *
 * The rock has every light that stays still laid on it beforehand, corner by
 * corner (`bake` and which way it's from; `aux`: moss, the moon in at the
 * mouth, the moon in at the hole, wet). Only the lamp and the flashes are
 * worked out as it's drawn. One picture, read close to and from far
 * off: which way its faces lean (rg), how high it stands (b), and its cracks (a).
 */

/** Metres to a tile of the rock's picture: a whole number of them round the shaft. */
export const TILE = (Math.PI * 2 * 32) / 32;

/** Noise that comes round again every `P`, read off a table. */
function lattice(P: number, seed: number): (u: number, v: number) => number {
  const t = new Float32Array(P * P);
  for (let i = 0; i < t.length; i++) {
    const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    t[i] = s - Math.floor(s);
  }
  return (u, v) => {
    const x = Math.floor(u);
    const y = Math.floor(v);
    let a = u - x;
    let b = v - y;
    a = a * a * (3 - 2 * a);
    b = b * b * (3 - 2 * b);
    const x0 = ((x % P) + P) % P;
    const y0 = (((y % P) + P) % P) * P;
    const x1 = (x0 + 1) % P;
    const y1 = (y0 + P) % (P * P);
    const p = t[y0 + x0] + (t[y0 + x1] - t[y0 + x0]) * a;
    const q = t[y1 + x0] + (t[y1 + x1] - t[y1 + x0]) * a;
    return p + (q - p) * b;
  };
}

function picture(S: number, at: (u: number, v: number, o: Uint8Array, k: number) => void, repeat = true): THREE.DataTexture {
  const d = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) at(i / S, j / S, d, (j * S + i) * 4);
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Broken cells of stone, `nx` by `ny` of them to the tile: how far in from the nearest crack, and how the face he's looking at leans. */
function broken(nx: number, ny: number, seed: number): (u: number, v: number, out: [number, number]) => void {
  const h = (i: number, j: number, k: number): number => {
    const s = Math.sin((((i % nx) + nx) % nx) * 127.1 + (((j % ny) + ny) % ny) * 269.5 + k * 74.7 + seed) * 43758.5453;
    return s - Math.floor(s);
  };
  const px = new Float32Array(9);
  const py = new Float32Array(9);
  return (u, v, out) => {
    const x = u * nx;
    const y = v * ny;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let best = 9;
    let at = 0;
    for (let k = 0; k < 9; k++) {
      const i = cx + (k % 3) - 1;
      const j = cy + Math.floor(k / 3) - 1;
      px[k] = i + 0.08 + h(i, j, 1) * 0.84 - x;
      py[k] = j + 0.08 + h(i, j, 2) * 0.84 - y;
      const d = px[k] * px[k] + py[k] * py[k];
      if (d < best) (best = d), (at = k);
    }
    let edge = 9;
    for (let k = 0; k < 9; k++) {
      if (k === at) continue;
      const dx = px[k] - px[at];
      const dy = py[k] - py[at];
      const l = Math.sqrt(dx * dx + dy * dy);
      edge = Math.min(edge, ((px[k] + px[at]) * dx + (py[k] + py[at]) * dy) / (2 * l));
    }
    const i = cx + (at % 3) - 1;
    const j = cy + Math.floor(at / 3) - 1;
    out[0] = edge;
    out[1] = h(i, j, 3) * 0.6 - (px[at] * (h(i, j, 4) - 0.5) + py[at] * (h(i, j, 5) - 0.35)) * 1.15;
  };
}

/** Bedded stone, broken up by the weather: faces knocked off it every way, big and small, the beds showing through; cracks; grain. */
export function bedRock(): THREE.DataTexture {
  const S = 512;
  const n4 = lattice(4, 1);
  const n9 = lattice(9, 2);
  const n20 = lattice(20, 3);
  const n46 = lattice(46, 4);
  const n110 = lattice(110, 5);
  const big = broken(4, 6, 3.1);
  const mid = broken(9, 15, 8.7);
  const H = new Float32Array(S * S);
  const crack = new Float32Array(S * S);
  const A: [number, number] = [0, 0];
  const C: [number, number] = [0, 0];
  const step = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const u = i / S;
      const v = j / S;
      const w1 = n4(u * 4, v * 4) - 0.5;
      const w2 = n9(u * 9, v * 9) - 0.5;
      const w3 = n20(u * 20, v * 20) - 0.5;
      const w4 = n46(u * 46, v * 46) - 0.5;
      const g = n110(u * 110, v * 110) - 0.5;
      big(u + w2 * 0.05 + w3 * 0.018, v + w1 * 0.05 + w3 * 0.018, A);
      mid(u + w2 * 0.03 + w4 * 0.008, v + w3 * 0.026 + w4 * 0.008, C);
      // Beds, coming and going along it
      const bv = v * 7 + w1 * 0.9 + w2 * 0.4;
      const bed = bv - Math.floor(bv);
      const shelf = step(0, 0.75, bed) * (1 - step(0.86, 1, bed));
      // (each crack open for some of its length, and closed up for the rest)
      const open = step(-0.18, 0.2, w2 + w3 * 0.5);
      const c1 = 1 - Math.min(1, A[0] / (0.022 + 0.05 * open));
      const c2 = (1 - Math.min(1, C[0] / 0.07)) * step(0.0, 0.25, w1 + w3 * 0.6);
      const chip = 1 - Math.abs(w3 * 2) * 0.8;
      H[j * S + i] = 0.2 + A[1] * 0.3 + C[1] * 0.13 + shelf * 0.09 + w2 * 0.2 + chip * 0.09 + w4 * 0.12 + g * 0.09 - c1 * (0.05 + 0.16 * open) - c2 * 0.08;
      crack[j * S + i] = (0.35 + 0.65 * open) * Math.max(0, 1 - A[0] / 0.2);
    }
  return picture(S, (u, v, o, k) => {
    const i = Math.round(u * S);
    const j = Math.round(v * S);
    const at = (a: number, b: number): number => H[((b + S) % S) * S + ((a + S) % S)];
    const dx = (at(i + 1, j) - at(i - 1, j)) * 9;
    const dy = (at(i, j + 1) - at(i, j - 1)) * 9;
    const l = 1 / Math.sqrt(1 + dx * dx + dy * dy);
    o[k] = 127.5 - dx * l * 127;
    o[k + 1] = 127.5 - dy * l * 127;
    o[k + 2] = Math.max(0, Math.min(255, at(i, j) * 255));
    o[k + 3] = Math.max(0, Math.min(255, crack[j * S + i] * 255));
  });
}

/** r: noise, 32 cells across; g: that heaped up on itself, cloud on cloud; b: another of the same. */
export function noisePicture(): THREE.DataTexture {
  const a = lattice(32, 11);
  const L = [8, 17, 35, 70].map((p, i) => lattice(p, 20 + i));
  const M = [8, 17, 35, 70].map((p, i) => lattice(p, 40 + i));
  const heap = (n: typeof L, u: number, v: number): number => n.reduce((s, f, i) => s + f(u * [8, 17, 35, 70][i], v * [8, 17, 35, 70][i]) * [0.53, 0.27, 0.13, 0.07][i], 0);
  return picture(256, (u, v, o, k) => {
    o[k] = a(u * 32, v * 32) * 255;
    o[k + 1] = heap(L, u, v) * 255;
    o[k + 2] = heap(M, u, v) * 255;
    o[k + 3] = 255;
  });
}
/** The same two calls the old shaders made (`vn` plain noise, `fb` clouds of it), a texture read each. */
export const NOISE = `
  uniform sampler2D uN;
  float vn(vec2 p) { return texture2D(uN, p / 32.0).r; }
  float fb(vec2 p) { return texture2D(uN, p / 8.0).g; }`;

export interface RockUniforms {
  uRock: { value: THREE.Texture };
  uN: { value: THREE.Texture };
  uMoonDir: { value: THREE.Vector3 };
  uMoonC: { value: THREE.Color };
  uHoleK: { value: number };
}

/** The rock. */
export function sinkRock(u: RockUniforms, side: THREE.Side = THREE.FrontSide): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uAirT: AIR.uAirT, uBakeK: AIR.uBakeK });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 bake; attribute vec3 bakeDir; attribute vec4 aux; attribute vec2 tuv; varying vec3 vBake; varying vec3 vBakeDir; varying vec4 vAux; varying vec2 vTuv; varying vec3 vWP; varying vec3 vWN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvBake = bake; vBakeDir = bakeDir; vAux = aux; vTuv = tuv; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = mat3(modelMatrix) * objectNormal;');
    // (none of the lights from off in the sky: that's laid on it already)
    const loop = /#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)/;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(loop, '#if 0'))
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uRock; uniform sampler2D uN; uniform vec3 uMoonDir; uniform vec3 uMoonC; uniform float uHoleK; uniform float uAirT; uniform float uBakeK;
        varying vec3 vBake; varying vec3 vBakeDir; varying vec4 vAux; varying vec2 vTuv; varying vec3 vWP; varying vec3 vWN;
        vec3 skN; float skWet; float skMoss; vec4 skT; vec4 skM;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 n = normalize(vWN) * (gl_FrontFacing ? 1.0 : -1.0);
          float top = smoothstep(0.5, 0.8, abs(n.y));
          vec4 a = texture2D(uRock, vTuv);
          vec4 b = texture2D(uRock, vec2(vWP.x * 0.92 + vWP.z * 0.39, (vWP.z * 0.92 - vWP.x * 0.39) * 0.6) * ${(1 / TILE).toFixed(5)});
          skT = mix(a, b, top);
          skM = mix(texture2D(uN, vTuv * 0.125), texture2D(uN, vWP.xz * 0.02), top);
          // (and the same again five times the size: great faces off it, for the eye to find from across the shaft)
          vec4 far = mix(texture2D(uRock, vTuv * 0.21875 + 0.37), texture2D(uRock, vWP.xz * 0.035 + 0.37), top);
          vec2 s = (skT.rg * 2.0 - 1.0) * 0.95 + (far.rg * 2.0 - 1.0) * 0.6;
          vec3 T = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-4, 0.0, 0.0));
          vec3 sideN = T * s.x + cross(n, T) * s.y;
          skN = normalize(n + mix(sideN, vec3(s.x, 0.0, s.y), top));
          float grain = skT.b;
          diffuseColor.rgb *= (0.16 + 1.9 * grain * grain + 0.3 * grain) * (0.4 + 1.1 * far.b) * (0.55 + 0.9 * skM.b);
          skM.r = far.a;
          // Water's found its way down it here and there: darker, and it shines
          skWet = smoothstep(0.1, 0.9, vAux.w + (0.5 - grain) * 0.3);
          diffuseColor.rgb *= 1.0 - 0.42 * skWet;
          skMoss = smoothstep(0.4, 0.66, vAux.x + (0.5 - grain) * 0.7 + (skM.g - 0.5) * 1.1) * step(0.01, vAux.x);
          vec3 mc = mix(vec3(0.018, 0.075, 0.07), vec3(0.05, 0.11, 0.07), clamp(skM.b * 1.8 - 0.4, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, mc * (0.4 + 1.5 * grain), skMoss * 0.9);
          skWet *= 1.0 - skMoss;
        }`
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(skN, 0.0)).xyz);')
      .replace(
        '#include <emissivemap_fragment>',
        `{
          vec3 bD = normalize(vBakeDir + vec3(1e-4));
          float bW = dot(skN, bD) * 0.5 + 0.5;
          float mN = max(dot(skN, uMoonDir), 0.0);
          vec3 moon = uMoonC * (vAux.y + vAux.z * uHoleK * 1.5);
          totalEmissiveRadiance += diffuseColor.rgb * (vBake * (uBakeK * bW * bW * 1.6) + moon * mN);
          // Off the wet of it
          vec3 rf = reflect(normalize(vWP - cameraPosition), skN);
          float sB = pow(max(dot(rf, bD), 0.0), 10.0);
          float sM = pow(max(dot(rf, uMoonDir), 0.0), 18.0);
          totalEmissiveRadiance += (vBake * uBakeK * sB * 0.3 + moon * sM * 0.32) * (0.08 + skWet);
          // Whatever it is that glows down here, showing in the cracks: thick in some places, and none in most
          float where = smoothstep(0.56, 0.74, skM.g) * (1.0 - vAux.y * 0.8);
          float vein = skT.a * skT.a * skT.a * 0.5 + smoothstep(0.7, 1.0, skT.a) * 0.55 + skM.r * skM.r * skM.r * 0.8;
          vec3 vc = mix(vec3(0.05, 0.62, 0.75), vec3(0.42, 0.2, 0.95), 0.5 + 0.5 * sin(vWP.y * 0.09 + 1.2));
          totalEmissiveRadiance += vc * vein * where * (0.7 + 0.3 * sin(uAirT * 0.8 + vWP.y * 0.5)) * mix(0.55, 0.17, smoothstep(0.55, 0.85, vWN.y));
          totalEmissiveRadiance += vec3(0.03, 0.42, 0.36) * skMoss * smoothstep(0.62, 0.85, skT.b) * 0.55;
        }`
      );
  };
  m.customProgramCacheKey = () => 'sinkrock6';
  ownAir(m);
  return m;
}
