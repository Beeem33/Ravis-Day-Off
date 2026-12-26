import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SEA_GLSL, seaTile } from '../fx/SeaTile';

/**
 * Level21Sea — open water at sundown: the sky, the sea under it, and the wake
 * of whatever's crossing it.
 *
 * The sun goes down toward −Z and never leaves it; each shot turns the van
 * instead. The sky is worked out once a shot into a panorama as well as drawn
 * behind everything, and the sea and the van's paint both take their
 * reflections from that, so the colours always agree.
 *
 * The sea is a wheel of rings centred under the camera, finer the nearer:
 * swell to look at up close, and running out past the horizon. `seaHeight`
 * is the same swell on this side, for what floats on it.
 */

// ------------------------------------------------------------------ swell

/** [which way it runs (deg from +X toward +Z), length m, height m] */
const SWELL: readonly (readonly [number, number, number])[] = [
  [62, 47, 0.34],
  [95, 29, 0.17],
  [38, 17, 0.085],
  [118, 10.5, 0.05],
  [71, 6.3, 0.028]
];
const WAVES = SWELL.map(([deg, len, a]) => {
  const r = THREE.MathUtils.degToRad(deg);
  const k = (Math.PI * 2) / len;
  return { x: Math.cos(r), z: Math.sin(r), k, w: Math.sqrt(9.8 * k) * 0.8, a };
});

/** The swell's height at a point of the sea. */
export function seaHeight(x: number, z: number, t: number): number {
  let h = 0;
  for (const w of WAVES) h += w.a * Math.sin((w.x * x + w.z * z) * w.k - w.w * t);
  return h;
}

const f = (v: number): string => v.toFixed(5);

/** How many places at once the sea remembers something having gone through it. */
const HOLES = 12;
const HOLES_GLSL = /* glsl */ `
  uniform vec4 uHoles[${HOLES}]; // where (xz), when, how hard
  uniform float uHoled;          // any at all
  // The top of the sea where something's come up through it or gone in: heaped up, then rings running out
  float holeRise(vec2 p, float t) {
    if (uHoled < 0.5) return 0.0;
    float h = 0.0;
    for (int i = 0; i < ${HOLES}; i++) {
      vec4 o = uHoles[i];
      float a = t - o.z;
      if (o.w <= 0.0 || a < 0.0 || a > 3.0) continue;
      float d = distance(p, o.xy);
      if (d > 6.0) continue;
      float r = d - 0.25 - 1.7 * a;
      h += o.w * (0.075 * exp(-1.3 * a) * cos(6.5 * r) * exp(-2.6 * r * r) + 0.07 * smoothstep(0.0, 0.07, a) * exp(-5.0 * a) * exp(-3.2 * d * d));
    }
    return h;
  }
`;

const SWELL_GLSL = /* glsl */ `
  // Height in x, slope in yz. fp: metres to a pixel (or a gap in the mesh); what's finer than that is left out
  vec3 swell(vec2 p, float t, float fp) {
    vec3 o = vec3(0.0);
    float ph, on;
    ${WAVES.map(
      (w) => `
    on = 1.0 - smoothstep(${f((Math.PI * 2) / w.k / 7)}, ${f((Math.PI * 2) / w.k / 2.5)}, fp);
    ph = dot(vec2(${f(w.x)}, ${f(w.z)}), p) * ${f(w.k)} - ${f(w.w)} * t;
    o += on * vec3(${f(w.a)} * sin(ph), ${f(w.a * w.k)} * cos(ph) * vec2(${f(w.x)}, ${f(w.z)}));`
    ).join('')}
    return o;
  }
  // The van's wake: how far back it is, how far off its line, and the water it throws up
  uniform vec4 uVan;   // where it is (xz), which way it's going (xz)
  uniform float uWay;  // how much way it has on (0 none)
  vec2 vanFrame(vec2 p) {
    vec2 d = p - uVan.xy;
    return vec2(dot(d, uVan.zw), dot(d, vec2(-uVan.w, uVan.z)));
  }
  float wakeRise(vec2 p) {
    vec2 q = vanFrame(p);
    float b = 4.4 - q.x;
    if (b < -1.0 || uWay <= 0.0) return 0.0;
    float back = max(b, 0.0);
    // The two arms off the bow, spreading
    float arm = abs(q.y) - (1.75 + back * 0.31);
    float wide = 0.42 + back * 0.035;
    float h = 0.30 * exp(-back / 38.0) * exp(-arm * arm / (wide * wide)) * smoothstep(-1.0, 1.5, b);
    // Hollow behind it, and the hump the engines push up after that
    float s = -4.6 - q.x;
    if (s > 0.0) {
      float lane = exp(-q.y * q.y / (2.2 + s * 0.05));
      h += lane * (-0.22 * exp(-s / 2.2) + 0.34 * exp(-pow((s - 6.0) / 3.4, 2.0)) + 0.10 * sin(s * 0.75) * exp(-s / 26.0));
    }
    return h * uWay;
  }
`;

// ------------------------------------------------------------------ sky

/** Four sheets of smooth cloudy noise, tiling, in one texture. */
function noiseTile(): THREE.DataTexture {
  const N = 256;
  let seed = 4711;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = new Uint8Array(N * N * 4);
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(N * N);
    let amp = 1;
    for (let cells = 4 + c; cells <= 128; cells *= 2) {
      const g = Float32Array.from({ length: cells * cells }, rnd);
      for (let y = 0; y < N; y++) {
        const v = (y / N) * cells;
        const j = Math.floor(v);
        const fy = v - j;
        const sy = fy * fy * (3 - 2 * fy);
        for (let x = 0; x < N; x++) {
          const u = (x / N) * cells;
          const i = Math.floor(u);
          const fx = u - i;
          const sx = fx * fx * (3 - 2 * fx);
          const at = (a: number, b: number): number => g[(b % cells) * cells + (a % cells)];
          const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
          const bot = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
          sum[y * N + x] += (top + (bot - top) * sy) * amp;
        }
      }
      amp *= 0.55;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < N * N; i++) data[i * 4 + c] = Math.round(((sum[i] - lo) / (hi - lo)) * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const SKY_GLSL = /* glsl */ `
  uniform vec3 uSun;
  uniform float uDusk;
  uniform float uDrift;
  uniform sampler2D uNoise;
  vec3 sunColour() { return mix(vec3(1.0, 0.47, 0.16), vec3(1.0, 0.27, 0.08), uDusk); }
  // d: which way; disc: 1 with the sun itself in it
  vec3 skyAt(vec3 d, float disc) {
    float y = max(d.y, 0.0);
    vec2 az = normalize(d.xz + vec2(1e-5, 0.0));
    vec2 sa = normalize(uSun.xz);
    float c = dot(az, sa) * 0.5 + 0.5;
    float near = pow(c, 4.0);
    vec3 zen = mix(vec3(0.060, 0.115, 0.270), vec3(0.012, 0.022, 0.075), uDusk);
    vec3 mid = mix(mix(vec3(0.150, 0.170, 0.320), vec3(0.58, 0.23, 0.25), near), mix(vec3(0.045, 0.05, 0.135), vec3(0.27, 0.095, 0.17), near), uDusk);
    vec3 hor = mix(mix(vec3(0.340, 0.250, 0.330), vec3(1.42, 0.46, 0.13), near), mix(vec3(0.115, 0.085, 0.165), vec3(0.95, 0.23, 0.07), near), uDusk);
    vec3 col = mix(hor, mid, smoothstep(0.0, 0.20, y));
    col = mix(col, zen, smoothstep(0.08, 0.62, y));
    float m = max(dot(d, uSun), 0.0);
    vec3 sc = sunColour();
    col += sc * (0.30 * pow(m, 10.0) + 0.75 * pow(m, 110.0) + 1.5 * pow(m, 1500.0)) * mix(1.0, 0.75, uDusk);

    // The sun: a disc, a little darker round its rim
    float ang = acos(min(dot(d, uSun), 1.0));
    float r = ang / 0.0185;
    vec3 sunDisc = mix(vec3(17.0, 9.4, 3.6), vec3(13.0, 3.6, 0.85), uDusk) * (0.62 + 0.38 * sqrt(max(1.0 - r * r, 0.0)));
    float inDisc = disc * (1.0 - smoothstep(0.96, 1.03, r));
    col = mix(col, sunDisc, inDisc);

    // High up, long combed streaks of ice
    vec2 p = d.xz / (y + 0.24);
    vec2 cs = vec2(0.86, 0.51);
    vec2 q = vec2(dot(p, cs), dot(p, vec2(-cs.y, cs.x)));
    float bend = texture2D(uNoise, p * 0.05).g;
    float ci = texture2D(uNoise, q * vec2(0.045, 0.21) + vec2(uDrift * 0.0006, bend * 0.3)).r * 0.6 + texture2D(uNoise, q * vec2(0.13, 0.62) + bend * 0.2).g * 0.4;
    ci = smoothstep(0.46, 0.86, ci) * smoothstep(0.05, 0.22, y);
    vec3 ciC = mix(mix(vec3(0.42, 0.30, 0.40), vec3(1.55, 0.72, 0.42), near), mix(vec3(0.16, 0.10, 0.19), vec3(0.95, 0.24, 0.20), near), uDusk);
    col = mix(col, ciC, ci * 0.62);

    // Under them, broken cloud lit from below on the side toward the sun
    p = d.xz / (y + 0.085);
    vec2 w = (vec2(texture2D(uNoise, p * 0.021).b, texture2D(uNoise, p * 0.021 + 0.37).a) - 0.5) * 1.6;
    vec2 u = p * vec2(0.034, 0.058) + w * 0.12 + uDrift * vec2(0.0004, 0.0);
    float n = texture2D(uNoise, u).r * 0.72 + texture2D(uNoise, u * 3.7 + 0.2).g * 0.28;
    vec2 u2 = u + sa * vec2(0.034, 0.058) * 0.75;
    float n2 = texture2D(uNoise, u2).r * 0.72 + texture2D(uNoise, u2 * 3.7 + 0.2).g * 0.28;
    float a = smoothstep(0.53, 0.72, n) * smoothstep(0.03, 0.10, y) * (1.0 - smoothstep(0.55, 0.95, y) * 0.6);
    float lit = clamp((n - n2) * 4.2 + 0.42, 0.0, 1.0);
    vec3 shade = mix(mix(vec3(0.135, 0.120, 0.215), vec3(0.34, 0.17, 0.21), near), mix(vec3(0.04, 0.036, 0.085), vec3(0.13, 0.055, 0.10), near), uDusk);
    vec3 glow = mix(mix(vec3(0.62, 0.36, 0.38), vec3(2.3, 0.98, 0.36), near), mix(vec3(0.22, 0.12, 0.19), vec3(1.55, 0.34, 0.13), near), uDusk);
    col = mix(col, mix(shade, glow, lit * lit), a * 0.9);

    // And away along the horizon, the tops of clouds that are over it
    float bearing = atan(d.z, d.x);
    float top = texture2D(uNoise, vec2(bearing * 0.62, 0.13)).r * 0.6 + texture2D(uNoise, vec2(bearing * 2.6, 0.61)).g * 0.28 + texture2D(uNoise, vec2(bearing * 9.0, d.y * 3.0)).b * 0.12;
    top = max(top - 0.40, 0.0) * 0.22;
    float bank = (1.0 - smoothstep(top - 0.006, top + 0.002, d.y)) * step(0.004, top) * smoothstep(0.002, 0.012, d.y);
    float rim = smoothstep(top - 0.013, top - 0.001, d.y);
    vec3 bankC = mix(mix(hor, shade, 0.62), glow, rim * (0.25 + 0.75 * near));
    col = mix(col, bankC, bank * (0.8 - 0.35 * inDisc));

    // The first of the stars
    if (uDusk > 0.55) {
      vec3 g = floor(d * 190.0);
      float s = fract(sin(dot(g, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      vec3 l = fract(d * 190.0) - 0.5;
      col += vec3(0.8, 0.86, 1.0) * step(0.9966, s) * smoothstep(0.32, 0.0, length(l)) * smoothstep(0.55, 1.0, uDusk) * smoothstep(0.10, 0.45, y) * (1.0 - a) * (1.0 - near * 0.7);
    }
    // Under the horizon there's only the sea: dark, some of the glow on it
    vec3 low = mix(hor * 0.22, vec3(0.012, 0.022, 0.035), smoothstep(0.0, -0.5, d.y));
    return mix(low, col, smoothstep(-0.004, 0.0, d.y));
  }
`;

const EQUIRECT = /* glsl */ `
  vec2 toPano(vec3 d) { return vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5); }
`;

// ------------------------------------------------------------------ all of it

export interface SkyState {
  /** Degrees the sun's middle is over the horizon. */
  elevation: number;
  /** 0 gold .. 1 nearly night. */
  dusk: number;
}

export class SunsetSea {
  readonly group = new THREE.Group();
  readonly sun = new THREE.Vector3(0, 0.05, -1).normalize();
  /** The sun's own light, for whoever's lighting things by it. */
  readonly sunColour = new THREE.Color();
  /** The sky's reflections, for the scene's `environment`. */
  environment: THREE.Texture | null = null;

  private readonly shared = {
    uSun: { value: this.sun },
    uDusk: { value: 0 },
    uDrift: { value: 0 },
    uNoise: { value: noiseTile() }
  };
  private readonly sea: THREE.ShaderMaterial;
  private readonly seaMesh: THREE.Mesh;
  private readonly dome: THREE.Mesh;
  private readonly pano = new THREE.WebGLRenderTarget(1024, 512, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    wrapS: THREE.RepeatWrapping,
    depthBuffer: false
  });
  private readonly panoQuad: FullScreenQuad;
  private readonly envScene = new THREE.Scene();
  private envRT: THREE.WebGLRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;

  private readonly holes = Array.from({ length: HOLES }, () => new THREE.Vector4(0, 0, -99, 0));
  private hole = 0;

  constructor(fine: boolean) {
    const domeVert = /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`;
    const dome = (disc: string): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        uniforms: this.shared,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: domeVert,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          ${SKY_GLSL}
          void main() { gl_FragColor = vec4(skyAt(normalize(vDir), ${disc}), 1.0); }`
      });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), dome('1.0'));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    const envDome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), dome('0.0'));
    envDome.frustumCulled = false;
    this.envScene.add(envDome);

    this.panoQuad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: this.shared,
        depthTest: false,
        depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          ${SKY_GLSL}
          void main() {
            float a = (vUv.x - 0.5) * 6.2831853;
            float e = (vUv.y - 0.5) * 3.1415927;
            gl_FragColor = vec4(skyAt(vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e)), 0.0), 1.0);
          }`
      })
    );

    // ---- the sea's mesh: rings round the camera, each a bit further out than the last
    const rings = fine ? 230 : 130;
    const segs = fine ? 360 : 200;
    const pos = new Float32Array((rings * segs + 1) * 3);
    const idx: number[] = [];
    for (let i = 0; i < rings; i++) {
      const u = (i + 1) / rings;
      const r = 26 * u + 9000 * Math.pow(u, 9);
      for (let j = 0; j < segs; j++) {
        const a = ((j + (i % 2) * 0.5) / segs) * Math.PI * 2;
        pos.set([Math.cos(a) * r, 0, Math.sin(a) * r], (1 + i * segs + j) * 3);
      }
    }
    for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
    for (let i = 1; i < rings; i++)
      for (let j = 0; j < segs; j++) {
        const a = 1 + (i - 1) * segs + j;
        const b = 1 + (i - 1) * segs + ((j + 1) % segs);
        idx.push(a, b, a + segs, b, b + segs, a + segs);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.sea = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uTime: { value: 0 },
        uTile: { value: seaTile() },
        uPano: { value: this.pano.texture },
        uVan: { value: new THREE.Vector4(0, 0, 0, -1) },
        uWay: { value: 1 },
        uHoles: { value: this.holes },
        uHoled: { value: 0 },
        uGrid: { value: new THREE.Vector2(26 / rings, (Math.PI * 2) / segs) },
        uFar: { value: 0 }
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uGrid;
        varying vec3 vWorld;
        varying vec2 vRest;
        ${SWELL_GLSL}
        ${HOLES_GLSL}
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vRest = w.xz;
          float r = length(position.xz);
          float gap = max(uGrid.x + r * 0.012, r * uGrid.y);
          w.y += swell(w.xz, uTime, gap).x + wakeRise(w.xz) * (1.0 - smoothstep(0.7, 2.4, gap));
          w.y += holeRise(w.xz, uTime) * (1.0 - smoothstep(0.25, 0.7, gap));
          // (kept out of the van: pushed down under its floor)
          vec2 q = abs(vanFrame(w.xz));
          w.y -= 1.1 * (1.0 - smoothstep(4.0, 4.5, q.x)) * (1.0 - smoothstep(1.15, 1.45, q.y)) * step(0.001, uWay);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uPano;
        uniform float uFar;
        varying vec3 vWorld;
        varying vec2 vRest;
        ${SKY_GLSL}
        ${SEA_GLSL}
        ${SWELL_GLSL}
        ${HOLES_GLSL}
        ${EQUIRECT}
        void main() {
          vec2 p = vRest;
          vec3 toCam = cameraPosition - vWorld;
          float dist = length(toCam);
          vec3 v = toCam / dist;
          float fp = max(length(dFdx(p)), length(dFdy(p)));
          float patchy = texture2D(uTile, p / 430.0 + uTime * 0.001).b;
          Sea w = seaAt(p, fp, 0.62 + 0.62 * patchy);
          vec3 sw = swell(p, uTime, fp);
          // The wake's own shape, by its slope
          float e = max(0.12, fp);
          float w0 = wakeRise(p);
          vec2 wg = vec2(wakeRise(p + vec2(e, 0.0)) - w0, wakeRise(p + vec2(0.0, e)) - w0) / e;
          if (uHoled > 0.5) {
            float h0 = holeRise(p, uTime);
            wg += vec2(holeRise(p + vec2(e, 0.0), uTime) - h0, holeRise(p + vec2(0.0, e), uTime) - h0) / e;
          }

          // ---- white water
          vec2 q = vanFrame(p);
          float lace = texture2D(uTile, p / 4.3 + vec2(0.0, uTime * 0.02)).b * 0.55 + texture2D(uTile, p.yx / 1.7 + uTime * 0.013).b * 0.45;
          float net = 1.0 - smoothstep(0.015, 0.115, abs(lace - 0.5));
          float foam = 0.0;
          if (uWay > 0.0) {
            float s = -4.3 - q.x;
            float halfW = 1.25 + max(s, 0.0) * 0.055 + (texture2D(uTile, vec2(q.x / 21.0, 0.2) + uTime * 0.01).b - 0.5) * 1.1;
            float lane = smoothstep(-0.4, 0.5, s) * (1.0 - smoothstep(halfW * 0.55, halfW, abs(q.y)));
            float old = exp(-max(s, 0.0) / 34.0);
            foam += lane * mix(net * 0.62, 0.55 + 0.45 * smoothstep(0.3, 0.6, lace), old * old) * (0.25 + 0.75 * old);
            float b = 4.4 - q.x;
            float back = max(b, 0.0);
            float arm = abs(q.y) - (1.62 + back * 0.31);
            float crest = exp(-arm * arm / (0.10 + back * 0.030)) * smoothstep(-0.6, 0.6, b) * exp(-back / 17.0);
            foam += crest * (0.35 + 0.65 * smoothstep(0.38, 0.6, lace)) * 1.15;
            // Thrown up along the tubes
            float hull = smoothstep(2.35, 1.6, abs(q.y) + pow(max(q.x - 3.0, 0.0), 2.0) * 0.42 + (lace - 0.5) * 0.7) * smoothstep(5.9, 4.7, abs(q.x));
            foam += hull * (0.45 + 0.5 * net);
            foam *= uWay;
          }
          if (uHoled > 0.5) {
            // Boiling white where it went through, spreading and going to lace as the air comes up out of it
            for (int i = 0; i < ${HOLES}; i++) {
              vec4 o = uHoles[i];
              float a = uTime - o.z;
              if (o.w <= 0.0 || a < 0.0 || a > 5.0) continue;
              float R = sqrt(o.w) * (0.42 + 1.15 * (1.0 - exp(-1.9 * a)));
              float d = distance(p, o.xy) / R + (lace - 0.5) * 1.15;
              float old = 1.0 - exp(-1.1 * a);
              float in1 = 1.0 - smoothstep(0.45, 1.0, d);
              foam += in1 * mix(0.35 + 0.5 * net, net * 0.7, old) * exp(-0.55 * a) * min(1.0, o.w * 1.6);
              // (and the edge of it, riding out)
              float rim = d - 0.95;
              foam += exp(-rim * rim * 26.0) * (0.3 + 0.7 * net) * 0.7 * exp(-1.7 * a) * min(1.0, o.w);
            }
          }
          float cap = smoothstep(0.50, 0.68, w.fold + (lace - 0.5) * 0.35 + (patchy - 0.5) * 0.45) * (1.0 - smoothstep(0.8, 5.0, fp));
          foam = clamp(foam + cap * 0.55, 0.0, 1.0);

          vec2 g = w.g + sw.yz + wg + (lace - 0.5) * foam * vec2(0.5, 0.35);
          vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
          float rough = w.rough + foam * 0.05;

          // ---- what's in it: the sky, by how steeply it's seen and how broken up it is
          float cv = max(dot(n, v), 0.015);
          float fres = seaFresnel(cv, rough);
          vec3 r = reflect(-v, n);
          r.y = abs(r.y) + sqrt(rough) * 0.42;
          r = normalize(r);
          vec3 refl = textureLod(uPano, toPano(r), clamp(1.0 + log2(1.0 + sqrt(rough) * 34.0), 0.0, 6.0)).rgb;
          vec3 sc = sunColour();
          vec3 body = mix(vec3(0.0055, 0.0260, 0.0400), vec3(0.0030, 0.0090, 0.0200), uDusk);
          // The sun coming through the tops of the waves toward him
          float thru = pow(max(dot(-v, normalize(uSun + vec3(0.0, 0.12, 0.0))), 0.0), 4.0) * clamp((sw.x + w0) * 1.4 + w.h * 0.09 + 0.16, 0.0, 1.0);
          body += vec3(0.05, 0.16, 0.12) * sc * thru * (1.0 - 0.7 * uDusk) * 1.4;
          vec3 col = mix(body, refl, fres);
          float up = smoothstep(-0.02, 0.02, uSun.y);
          float glit = min(seaGlitter(g, v, normalize(vec3(uSun.x, max(uSun.y, 0.012), uSun.z)), rough) * 1.9, 26.0);
          col += sc * vec3(1.0, 1.05, 1.1) * glit * mix(1.0, 0.5, uDusk) * up;

          vec3 amb = textureLod(uPano, vec2(0.25, 0.80), 6.0).rgb * 0.9 + textureLod(uPano, vec2(0.25, 0.53), 6.0).rgb * 0.45;
          vec3 white = 0.86 * (amb + sc * (0.55 * max(dot(n, uSun), 0.0) + 0.30 * up) * mix(2.2, 0.8, uDusk));
          col = mix(col, white, foam * 0.92);

          // ---- the haze it all goes away into
          vec3 away = textureLod(uPano, toPano(normalize(vec3(-v.x, 0.012, -v.z))), 2.0).rgb;
          float hz = 1.0 - exp(-dist * 0.00042);
          col = mix(col, away, hz * hz * 0.96);
          gl_FragColor = vec4(col, 1.0);
        }`
    });
    this.seaMesh = new THREE.Mesh(geo, this.sea);
    this.seaMesh.frustumCulled = false;
    this.group.add(this.seaMesh);
  }

  /** Put the sun where the shot wants it, and work out its light. Follow with `bake` for the reflections. */
  setSky(s: SkyState): void {
    const e = THREE.MathUtils.degToRad(s.elevation);
    this.sun.set(0, Math.sin(e), -Math.cos(e));
    this.shared.uDusk.value = s.dusk;
    this.sunColour.setRGB(1, 0.56, 0.24).lerp(new THREE.Color().setRGB(1, 0.33, 0.12), s.dusk);
  }

  /** The panorama the sea reflects (cheap: every frame while the sky's changing). */
  bakePano(renderer: THREE.WebGLRenderer): void {
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(this.pano);
    this.panoQuad.render(renderer);
    renderer.setRenderTarget(was);
  }

  /** The panorama and the environment both: a few ms, for a cut. */
  bake(renderer: THREE.WebGLRenderer): void {
    this.bakePano(renderer);
    this.pmrem ??= new THREE.PMREMGenerator(renderer);
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 50);
    this.environment = this.envRT.texture;
    old?.dispose();
  }

  /** Where the van is and which way it's going (unit), and how much way it has on. */
  setVan(x: number, z: number, dx: number, dz: number, way: number): void {
    (this.sea.uniforms.uVan.value as THREE.Vector4).set(x, z, dx, dz);
    this.sea.uniforms.uWay.value = way;
  }

  /** Something's gone through the top of it here, `time` as given to update; 1 is a big thing going hard. */
  breach(x: number, z: number, time: number, force: number): void {
    this.holes[this.hole].set(x, z, time, force);
    this.hole = (this.hole + 1) % HOLES;
    this.sea.uniforms.uHoled.value = 1;
  }

  /** As if nothing ever had. */
  settle(): void {
    for (const h of this.holes) h.w = 0;
    this.sea.uniforms.uHoled.value = 0;
  }

  update(time: number, cam: THREE.Camera): void {
    this.sea.uniforms.uTime.value = time;
    this.shared.uDrift.value = time;
    this.seaMesh.position.set(cam.position.x, 0, cam.position.z);
  }

  dispose(): void {
    this.pano.dispose();
    this.envRT?.dispose();
    this.pmrem?.dispose();
    this.shared.uNoise.value.dispose();
    this.sea.dispose();
    this.seaMesh.geometry.dispose();
  }
}

// ------------------------------------------------------------------ the mainland

/**
 * Home: the city along the horizon, dark against the sunset, its windows
 * coming on. Low in the middle, where the sun goes down.
 */
export function mainland(): { mesh: THREE.Mesh; setLights(k: number): void; setHaze(c: THREE.Color): void } {
  let seed = 77;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pos: number[] = [];
  const uv: number[] = [];
  const id: number[] = [];
  const tower = (x: number, z: number, w: number, h: number): void => {
    const k = rnd();
    const quad = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, wide: number): void => {
      pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0);
      const u = wide / 9;
      const v0 = y0 / 7;
      const v1 = y1 / 7;
      uv.push(0, v0, u, v0, u, v1, 0, v0, u, v1, 0, v1);
      for (let i = 0; i < 6; i++) id.push(k);
    };
    // (only ever seen from the sea: a front, and a side each way)
    quad(x - w / 2, z, x + w / 2, z, 0, h, w);
    quad(x + w / 2, z, x + w / 2, z - w, 0, h, w);
    quad(x - w / 2, z - w, x - w / 2, z, 0, h, w);
    if (h > 120 && k > 0.35) {
      const s = w * 0.55;
      const t = h * (1.08 + 0.14 * rnd());
      quad(x - s / 2, z, x + s / 2, z, h, t, s);
      if (k > 0.6) quad(x - 1.2, z, x + 1.2, z, t, t + 34, 0.01);
    }
  };
  for (let i = 0; i < 330; i++) {
    const x = (rnd() * 2 - 1) * 2300;
    const down = Math.exp(-Math.pow((Math.abs(x) - 620) / 330, 2));
    const gap = THREE.MathUtils.smoothstep(Math.abs(x), 90, 420);
    const h = 16 + rnd() * 34 + gap * (rnd() * 60 + down * Math.pow(rnd(), 1.6) * 260);
    tower(x, -rnd() * 420, 22 + rnd() * 34, h);
  }
  // The land it stands on, and hills behind
  for (let i = 0; i < 90; i++) {
    const x0 = -4200 + (i / 90) * 8400;
    const x1 = x0 + 8400 / 90;
    const hill = (x: number): number => 12 + 78 * Math.pow(Math.abs(Math.sin(x * 0.0011 + 0.6) * 0.6 + Math.sin(x * 0.0031) * 0.4), 1.5) * THREE.MathUtils.smoothstep(Math.abs(x), 300, 1900);
    pos.push(x0, -4, -700, x1, -4, -700, x1, hill(x1), -700, x0, -4, -700, x1, hill(x1), -700, x0, hill(x0), -700);
    uv.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    for (let j = 0; j < 6; j++) id.push(-1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aId', new THREE.Float32BufferAttribute(id, 1));
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uLights: { value: 0.5 }, uHaze: { value: new THREE.Color(0.7, 0.3, 0.15) } },
    vertexShader: /* glsl */ `
      attribute float aId;
      varying vec2 vUv; varying float vId; varying float vY;
      void main() { vUv = uv; vId = aId; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uLights; uniform vec3 uHaze;
      varying vec2 vUv; varying float vId; varying float vY;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 col = mix(vec3(0.016, 0.014, 0.030), uHaze, 0.40 + 0.24 * exp(-vY / 26.0));
        if (vId >= 0.0) {
          vec2 c = floor(vUv);
          vec2 q = fract(vUv);
          float on = step(1.0 - uLights * 0.42, h(c + vId * 97.0));
          float pane = step(0.22, q.x) * step(q.x, 0.78) * step(0.3, q.y) * step(q.y, 0.78);
          vec3 tint = mix(vec3(1.0, 0.62, 0.28), vec3(0.85, 0.90, 1.0), step(0.78, h(c.yx + vId)));
          // (too far off for each window: where they'd be finer than a pixel, their light spread out)
          float fine = 1.0 - smoothstep(0.35, 1.2, max(fwidth(vUv.x), fwidth(vUv.y)));
          col += tint * uLights * mix(0.10, on * pane * 1.5, fine);
        }
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    setLights: (k) => (mat.uniforms.uLights.value = k),
    setHaze: (c) => (mat.uniforms.uHaze.value as THREE.Color).copy(c)
  };
}
