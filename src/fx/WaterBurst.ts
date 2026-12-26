import * as THREE from 'three';

/**
 * WaterBurst — water thrown up by something heavy going through the top of
 * it. Two things, as it is: sheets, that come up whole and tear into strings
 * and then nothing; and the drops they tear into, each on its own arc, drawn
 * as far along it as it goes while the shutter's open, and in the depth, so the
 * lens focuses on them and not on what's behind.
 *
 * All of it's worked out on the graphics card from where each bit started:
 * nothing here is touched again after it's thrown.
 */

const G = 9.8;

/** Where a thing thrown at t0 has got to, slowed by the air. */
const FLIGHT = /* glsl */ `
  uniform float uNow;
  uniform vec3 uCamV;
  attribute vec3 aP; attribute vec3 aV; attribute vec4 aT; attribute vec2 aS;
  // aT: when, how long for, how big, any number; aS: the sea's height there, how much air slows it
  void flight(out vec3 p, out vec3 v, out float u) {
    float t = uNow - aT.x;
    u = t / aT.y;
    float k = aS.y;
    vec3 vt = vec3(0.0, -${G.toFixed(1)} / k, 0.0);
    float e = exp(-k * max(t, 0.0));
    v = vt + (aV - vt) * e;
    p = aP + (aV - vt) * (1.0 - e) / k + vt * t;
  }`;

/** Torn water: a sheet's holes and strings in red, finer in green. Tiles. */
function tornTile(): THREE.DataTexture {
  const N = 256;
  let seed = 7301;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const layer = (cx: number, cy: number): ((x: number, y: number) => number) => {
    const g = Float32Array.from({ length: cx * cy }, rnd);
    return (x, y) => {
      const u = (x / N) * cx;
      const v = (y / N) * cy;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const f = (a: number): number => a * a * (3 - 2 * a);
      const at = (a: number, b: number): number => g[(b % cy) * cx + (a % cx)];
      const s = f(u - i);
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), s), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), s), f(v - j));
    };
  };
  // (longer the way it's going, down the picture, than across)
  const a = layer(6, 3);
  const b = layer(13, 6);
  const c = layer(29, 13);
  const d = layer(64, 40);
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const ridge = (n: number): number => 1 - Math.abs(2 * n - 1);
      const r = 0.42 * ridge(a(x, y)) + 0.32 * ridge(b(x, y)) + 0.17 * ridge(c(x, y)) + 0.09 * d(x, y);
      const g = 0.5 * c(x, y) + 0.5 * d(x, y);
      data.set([Math.round(255 * r), Math.round(255 * g), 0, 255], (y * N + x) * 4);
    }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** A ring of thrown things: the oldest given up for the newest. */
class Thrown {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly at: THREE.InstancedBufferAttribute[];
  private next = 0;

  constructor(private readonly n: number, readonly mat: THREE.ShaderMaterial) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.instanceCount = n;
    this.at = ([['aP', 3], ['aV', 3], ['aT', 4], ['aS', 2]] as const).map(([name, k]) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a;
    });
    this.clear();
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  clear(): void {
    const t = this.at[2];
    for (let i = 0; i < this.n; i++) t.setXYZW(i, -1e3, 1, 0, 0);
    t.needsUpdate = true;
  }

  add(p: THREE.Vector3, v: THREE.Vector3, now: number, life: number, size: number, sea: number, drag: number): void {
    const i = this.next;
    this.next = (i + 1) % this.n;
    this.at[0].setXYZ(i, p.x, p.y, p.z);
    this.at[1].setXYZ(i, v.x, v.y, v.z);
    this.at[2].setXYZW(i, now, life, size, Math.random());
    this.at[3].setXY(i, sea, drag);
    for (const a of this.at) a.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

export class WaterBurst {
  readonly group = new THREE.Group();
  private readonly drops: Thrown;
  private readonly sheets: Thrown;
  private readonly torn = tornTile();
  private readonly u = {
    uNow: { value: 0 },
    uCamV: { value: new THREE.Vector3() },
    uH: { value: 800 },
    uSun: { value: new THREE.Vector3(0, 0, -1) },
    uLit: { value: new THREE.Color() },
    uShade: { value: new THREE.Color() },
    uTorn: { value: this.torn }
  };
  private now = 0;

  /** `k`: how much of it there is (less on a phone). */
  constructor(private readonly k = 1) {
    this.drops = new Thrown(
      Math.round(9000 * k),
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: /* glsl */ `
          ${FLIGHT}
          uniform float uH; uniform vec3 uSun, uLit, uShade;
          varying vec2 vQ; varying vec3 vC;
          void main() {
            vec3 p, v; float u;
            flight(p, v, u);
            vec4 mv = viewMatrix * vec4(p, 1.0);
            if (u < 0.0 || u > 1.0 || mv.z > -0.9 || (p.y < aS.x - 0.06 && v.y < 0.0)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            // As far as it goes in a 1/48 s shutter, as the camera (going along too) sees it
            vec3 r = mat3(viewMatrix) * (v - uCamV);
            vec2 way = r.xy - mv.xy / mv.z * r.z;
            float go = length(way) * 0.013;
            way = go > 1e-5 ? way / max(length(way), 1e-5) : vec2(0.0, 1.0);
            float px = -mv.z / (uH * projectionMatrix[1][1]);
            float size = aT.z * (1.0 - 0.5 * u * u);
            float wide = max(size, px * 0.55);
            vec2 q = position.xy;
            mv.xy += vec2(way.y, -way.x) * q.x * wide + way * q.y * (wide + go);
            gl_Position = projectionMatrix * mv;
            vQ = q;
            // Lit through from behind; and a glint off one in a while whichever way
            float thru = pow(max(dot(normalize(p - cameraPosition), uSun), 0.0), 5.0);
            float glint = step(0.86, fract(aT.w * 37.0 + uNow * 5.0 * aT.w));
            float thin = min(1.0, size / wide) * wide / (wide + go * 0.55);
            vC = (uShade * 1.1 + uLit * (0.22 + 0.62 * thru + 0.8 * glint)) * mix(0.3, 1.0, thin);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vQ; varying vec3 vC;
          void main() {
            float d = dot(vQ, vQ);
            if (d > 1.0) discard;
            gl_FragColor = vec4(vC * (0.78 + 0.35 * vQ.y * vQ.y), 1.0);
          }`
      })
    );
    this.sheets = new Thrown(
      Math.round(520 * k),
      new THREE.ShaderMaterial({
        uniforms: this.u,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          ${FLIGHT}
          varying vec2 vQ, vUv2; varying float vU, vThru, vHigh;
          uniform vec3 uSun;
          void main() {
            vec3 p, v; float u;
            flight(p, v, u);
            vec4 mv = viewMatrix * vec4(p, 1.0);
            if (u < 0.0 || u > 1.0 || mv.z > -1.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            vec3 r = mat3(viewMatrix) * (v - uCamV * 0.55);
            vec2 way = r.xy;
            float go = length(way);
            way = go > 0.05 ? way / go : vec2(0.0, 1.0);
            // Drawn out along the way it's going as it flies
            float size = aT.z * (0.55 + 0.95 * sqrt(u));
            float turn = (aT.w - 0.5) * 1.1;
            way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * way;
            vec2 q = position.xy;
            mv.xy += vec2(way.y, -way.x) * q.x * size * (0.62 + 0.3 * fract(aT.w * 13.0)) + way * q.y * size * (1.0 + min(go * 0.05, 0.5));
            gl_Position = projectionMatrix * mv;
            vQ = q;
            vUv2 = q * (0.20 + 0.22 * aT.z) + vec2(fract(aT.w * 91.7), fract(aT.w * 47.3));
            vU = u;
            vHigh = clamp((p.y - aS.x) / 1.3, 0.0, 1.0);
            vThru = pow(max(dot(normalize(p - cameraPosition), uSun), 0.0), 5.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uTorn; uniform vec3 uLit, uShade;
          varying vec2 vQ, vUv2; varying float vU, vThru, vHigh;
          void main() {
            vec2 t = texture2D(uTorn, vUv2).rg;
            float fine = texture2D(uTorn, vUv2 * 3.1 + 0.37).g;
            float body = t.x * 0.72 + fine * 0.28;
            // Ragged at the edge, and holes opening through it till there's only strings, then none
            float edge = 1.0 - dot(vQ, vQ);
            float h = body + 0.55 * edge - 0.42;
            float need = mix(0.30, 0.86, pow(vU, 0.75));
            float a = smoothstep(need, need + 0.10, h) * smoothstep(0.0, 0.25, edge);
            if (a < 0.02) discard;
            // Thick in the middle of a string, clear at its edges: white where there's air in it, the sea's own colour
            // where not. The thick of it's in its own shade, more so low down; the thin of it has the sun in it
            float thick = smoothstep(need, need + 0.34, h);
            float n = texture2D(uTorn, vUv2 + vec2(0.010, 0.016)).r - t.x;
            float relief = clamp(0.45 + n * 6.0, 0.0, 1.0);
            float deep = thick * (1.0 - 0.6 * vHigh);
            float air = smoothstep(0.34, 0.66, fine + 0.2 * relief);
            vec3 white = uShade * (0.55 + 0.75 * relief) * (1.0 - 0.35 * deep) + uLit * (0.05 + 0.24 * relief) * (1.0 - 0.5 * deep) + uLit * vThru * 0.46 * (1.0 - 0.85 * deep) * (0.35 + 0.65 * relief);
            vec3 clear = uShade * vec3(0.30, 0.48, 0.58) + uLit * vec3(0.55, 0.80, 0.70) * vThru * 0.35;
            gl_FragColor = vec4(mix(clear, white, air), a * mix(0.42, 0.88, air) * mix(1.0, 0.55, vU));
          }`
      })
    );
    this.sheets.mesh.renderOrder = 5;
    this.group.add(this.drops.mesh, this.sheets.mesh);
  }

  clear(): void {
    this.drops.clear();
    this.sheets.clear();
  }

  /** `cam`: how the camera's going, m/s. */
  update(dt: number, cam: THREE.Vector3, sun: THREE.Vector3, lit: THREE.Color, shade: THREE.Color, height: number): void {
    this.now += dt;
    const u = this.u;
    u.uNow.value = this.now;
    u.uCamV.value.copy(cam);
    u.uSun.value.copy(sun);
    u.uLit.value.copy(lit);
    u.uShade.value.copy(shade);
    u.uH.value = height * 0.5;
  }

  /** How many of something to throw this frame, for `n` of it on average. */
  private count(n: number): number {
    const m = n * this.k;
    return Math.floor(m) + (Math.random() < m % 1 ? 1 : 0);
  }

  drop(n: number, make: (p: THREE.Vector3, v: THREE.Vector3) => void, sea: number, size: [number, number], life = 1.7): void {
    const p = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = this.count(n); i > 0; i--) {
      make(p, v);
      // (most of them small; the smaller, the sooner the air has them)
      const s = size[0] + (size[1] - size[0]) * Math.pow(Math.random(), 3.2);
      this.drops.add(p, v, this.now, life * (0.6 + 0.6 * Math.random()), s, sea, THREE.MathUtils.clamp(0.011 / s, 0.25, 2.6));
    }
  }

  sheet(n: number, make: (p: THREE.Vector3, v: THREE.Vector3) => void, sea: number, size: [number, number], life = 0.7): void {
    const p = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = this.count(n); i > 0; i--) {
      make(p, v);
      this.sheets.add(p, v, this.now, life * (0.7 + 0.6 * Math.random()), size[0] + (size[1] - size[0]) * Math.random(), sea, 0.5);
    }
  }

  dispose(): void {
    this.drops.dispose();
    this.sheets.dispose();
    this.torn.dispose();
  }
}
