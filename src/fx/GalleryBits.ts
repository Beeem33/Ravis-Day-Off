import * as THREE from 'three';

/**
 * The small machinery behind the gallery's effects (GalleryFx): shafts and
 * beams of light in the haze, motes, embers, smoke lying in the air, sheets
 * of paper and splinters of glass coming down, sprinklers and the water they
 * leave. Each is one mesh and one draw call, made up front, none of it
 * allocating once the level is running.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

let noise: THREE.CanvasTexture | null = null;
/** Soft noise that repeats: smoke, dust in a beam, where water's spread to. Kept for good, a few kilobytes. */
export function noiseTex(): THREE.CanvasTexture {
  if (noise) return noise;
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const px = g.createImageData(N, N);
  let s = 77;
  const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  const sum = new Float32Array(N * N);
  for (const [n, k] of [[4, 0.5], [8, 0.26], [16, 0.15], [32, 0.09]]) {
    const v = Array.from({ length: n * n }, r);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const fx = (x / N) * n;
        const fy = (y / N) * n;
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const u = (fx - i) ** 2 * (3 - 2 * (fx - i));
        const w = (fy - j) ** 2 * (3 - 2 * (fy - j));
        const at = (a: number, b: number): number => v[(b % n) * n + (a % n)];
        sum[y * N + x] += k * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w);
      }
  }
  for (let i = 0; i < N * N; i++) {
    const v = Math.max(0, Math.min(255, (sum[i] - 0.22) * 440));
    px.data.set([v, v, v, 255], i * 4);
  }
  g.putImageData(px, 0, 0);
  noise = new THREE.CanvasTexture(c);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  return noise;
}

export const glow = (uniforms: Record<string, THREE.IUniform>, vertexShader: string, fragmentShader: string, add = true): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false });

// -------------------------------------------------------------------- beams

/** A shaft of light: from `a` to `b`, so wide at each, always turned to face you. */
export interface Beam {
  a: THREE.Vector3;
  b: THREE.Vector3;
  wa: number;
  wb: number;
  colour: THREE.Color;
  k: number;
}

/** Light you can see in the air: the sun through the skylight, the beacons going round, a searchlight. */
export class Beams {
  readonly mesh: THREE.Mesh;
  readonly list: Beam[] = [];
  private readonly at: Record<'aA' | 'aB' | 'aC', THREE.InstancedBufferAttribute>;
  private readonly u = { uT: { value: 0 }, uN: { value: noiseTex() } };

  constructor(private readonly max: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = {
      aA: new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4),
      aB: new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4),
      aC: new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3)
    };
    for (const [n, a] of Object.entries(this.at)) {
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(n, a);
    }
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      g,
      glow(
        this.u,
        /* glsl */ `
        attribute vec4 aA; attribute vec4 aB; attribute vec3 aC;
        varying vec3 vC; varying vec4 vS; varying vec3 vP;
        void main() {
          vec3 p = mix(aA.xyz, aB.xyz, position.y);
          float w = mix(aA.w, aB.w, position.y);
          vec3 side = cross(normalize(aB.xyz - aA.xyz), normalize(cameraPosition - p));
          // (looked at end on there's nothing of it to see)
          float turn = smoothstep(0.12, 0.6, length(side));
          side = normalize(side);
          p += side * position.x * w;
          vC = aC * turn; vS = vec4(position.x * w, w, position.y, length(aB.xyz - aA.xyz)); vP = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
        /* glsl */ `
        uniform float uT; uniform sampler2D uN;
        varying vec3 vC; varying vec4 vS; varying vec3 vP;
        void main() {
          float s = abs(vS.x / vS.y);
          float soft = pow(max(0.0, 1.0 - s), 1.7);
          float ends = smoothstep(0.0, 0.06, vS.z) * smoothstep(1.0, 0.6, vS.z);
          float d = texture2D(uN, vP.xy * 0.07 + vec2(uT * 0.008, -uT * 0.013)).r * texture2D(uN, vP.zy * 0.11 - vec2(uT * 0.011, uT * 0.006)).r;
          // Gone as you walk into it, not a card in front of your face
          float near = smoothstep(0.6, 3.5, distance(vP, cameraPosition));
          gl_FragColor = vec4(vC * soft * ends * near * (0.45 + 1.5 * d), 1.0);
        }`
      )
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  add(a: THREE.Vector3, b: THREE.Vector3, wa: number, wb: number, hex: number, k: number): Beam {
    const x = { a: a.clone(), b: b.clone(), wa, wb, colour: new THREE.Color(hex), k };
    if (this.list.length < this.max) this.list.push(x);
    return x;
  }

  update(dt: number): void {
    this.u.uT.value += dt;
    let n = 0;
    for (const b of this.list) {
      if (b.k < 0.002) continue;
      this.at.aA.setXYZW(n, b.a.x, b.a.y, b.a.z, b.wa);
      this.at.aB.setXYZW(n, b.b.x, b.b.y, b.b.z, b.wb);
      this.at.aC.setXYZ(n, b.colour.r * b.k, b.colour.g * b.k, b.colour.b * b.k);
      n++;
    }
    for (const a of Object.values(this.at)) a.needsUpdate = true;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
  }
}

// -------------------------------------------------------------------- motes

/** Dust in the air, drifting, each speck catching the light as it turns. All of it worked out on the card. */
export class Motes {
  readonly points: THREE.Points;
  readonly u = { uT: { value: 0 }, uK: { value: 1 }, uLo: { value: V(0, 0, 0) }, uSpan: { value: V(1, 1, 1) }, uWind: { value: V(0, 0, 0) } };

  constructor(box: THREE.Box3, n: number) {
    const p = new Float32Array(n * 3);
    const q = new Float32Array(n * 2);
    for (let i = 0; i < n * 3; i++) p[i] = Math.random();
    for (let i = 0; i < n * 2; i++) q[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aR', new THREE.BufferAttribute(q, 2));
    this.u.uLo.value.copy(box.min);
    box.getSize(this.u.uSpan.value);
    this.points = new THREE.Points(
      g,
      glow(
        this.u,
        /* glsl */ `
        uniform float uT; uniform vec3 uLo; uniform vec3 uSpan; uniform vec3 uWind;
        attribute vec2 aR; varying float vA;
        void main() {
          vec3 d = vec3(sin(uT * 0.13 + aR.x * 40.0) * 0.6, -uT * (0.02 + aR.y * 0.06), cos(uT * 0.11 + aR.y * 40.0) * 0.6) + uWind;
          vec3 p = uLo + fract(position + d / uSpan) * uSpan;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vA = (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uT * (0.6 + aR.x * 1.7) + aR.y * 50.0), 3.0)) * smoothstep(0.4, 1.4, -mv.z);
          gl_PointSize = clamp((9.0 + 15.0 * aR.x) / -mv.z, 1.0, 4.5);
          gl_Position = projectionMatrix * mv;
        }`,
        /* glsl */ `
        uniform float uK; varying float vA;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.88, 0.66) * max(0.0, 1.0 - r) * vA * uK * 0.62, 1.0); }`
      )
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }
}

// ------------------------------------------------------------------- embers

interface Ember {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  life: number;
  seed: number;
}

/** Sparks off something burning, carried up and about on its own heat. */
export class Embers {
  readonly points: THREE.Points;
  private readonly all: Ember[];
  private next = 0;
  private t = 0;

  constructor(n: number) {
    this.all = Array.from({ length: n }, (_, i) => ({ p: V(0, -90, 0), v: V(0, 0, 0), t: 1, life: 0, seed: i * 2.399 }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-90), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      glow(
        {},
        /* glsl */ `
        attribute float aK; varying float vK;
        void main() { vK = aK; vec4 mv = viewMatrix * vec4(position, 1.0); gl_PointSize = aK <= 0.0 ? 0.0 : clamp(46.0 * (0.4 + 0.6 * aK) / -mv.z, 1.6, 12.0); gl_Position = projectionMatrix * mv; }`,
        /* glsl */ `
        varying float vK;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(mix(vec3(0.9, 0.1, 0.01), vec3(1.0, 0.72, 0.3), vK) * pow(max(0.0, 1.0 - r), 1.6) * min(1.0, vK * 3.0) * 1.7, 1.0); }`
      )
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }

  spawn(x: number, y: number, z: number, up = 1.2, out = 0.5): void {
    const e = this.all[this.next];
    this.next = (this.next + 1) % this.all.length;
    e.p.set(x, y, z);
    e.v.set((Math.random() - 0.5) * out, up * (0.6 + Math.random() * 0.8), (Math.random() - 0.5) * out);
    e.t = 0;
    e.life = 1.6 + Math.random() * 2.6;
  }

  update(dt: number, wind: THREE.Vector3): void {
    this.t += dt;
    const p = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const k = this.points.geometry.attributes.aK as THREE.BufferAttribute;
    this.all.forEach((e, i) => {
      if (e.t >= 1) {
        k.setX(i, 0);
        return;
      }
      e.t += dt / e.life;
      const s = this.t * 2.1 + e.seed;
      e.v.x += (Math.sin(s) * 1.4 + wind.x - e.v.x * 0.9) * dt;
      e.v.z += (Math.cos(s * 1.3) * 1.4 + wind.z - e.v.z * 0.9) * dt;
      e.v.y += (0.35 - e.v.y * 0.35 + wind.y) * dt;
      e.p.addScaledVector(e.v, dt);
      p.setXYZ(i, e.p.x, e.p.y, e.p.z);
      k.setX(i, Math.max(0, 1 - e.t) * (0.7 + 0.3 * Math.sin(this.t * 17 + e.seed * 5)));
    });
    p.needsUpdate = k.needsUpdate = true;
  }
}

// ------------------------------------------------------------------- scraps

export interface Scrap {
  on: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  size: number;
  seed: number;
  t: number;
  /** Lying where it came down. */
  rest: boolean;
}

/**
 * Bits of something light or something sharp, in the air and then on the
 * floor: pages and leaves that slide about on their way down, glass that
 * doesn't. The oldest goes when there's no more to be had.
 */
export class Scraps {
  readonly mesh: THREE.InstancedMesh;
  readonly all: Scrap[];
  private next = 0;
  private t = 0;
  private look = 0;
  private static readonly m = new THREE.Matrix4();
  private static readonly q = new THREE.Quaternion();
  private static readonly s = V(1, 1, 1);

  /**
   * `flat`: how one lies, turned about X. `fall`: how fast it comes down once
   * the air has hold of it (0: like a stone, and it bounces).
   */
  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    n: number,
    private readonly fall: number,
    private readonly floorAt: (p: THREE.Vector3) => number,
    private readonly flat = -Math.PI / 2,
    private readonly onLand: ((p: THREE.Vector3, speed: number) => void) | null = null
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    // (tinted from the start: the first coloured one can't mean a new shader)
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) this.mesh.setColorAt(i, white);
    this.all = Array.from({ length: n }, (_, i) => ({ on: false, p: V(0, -90, 0), v: V(0, 0, 0), r: new THREE.Euler(), w: V(0, 0, 0), size: 1, seed: i * 1.7, t: 0, rest: true }));
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size = 1, colour?: THREE.Color): Scrap {
    const s = this.all[this.next];
    if (colour) this.mesh.setColorAt(this.next, colour);
    if (colour && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.next = (this.next + 1) % this.all.length;
    s.on = true;
    s.rest = false;
    s.t = 0;
    s.p.set(x, y, z);
    s.v.set(vx, vy, vz);
    s.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    s.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 12);
    s.size = size;
    return s;
  }

  /** A gust along the floor from `at`: what's lying within `r` goes up again, out and round. */
  gust(at: THREE.Vector3, r: number, k: number): void {
    for (const s of this.all) {
      if (!s.on || Math.abs(s.p.y - at.y) > 2.5) continue;
      const dx = s.p.x - at.x;
      const dz = s.p.z - at.z;
      const d = Math.hypot(dx, dz);
      if (d > r || Math.random() > 0.6) continue;
      const f = (k * (1 - d / r)) / Math.max(0.4, d);
      s.rest = false;
      s.t = 0;
      s.v.x += dx * f - dz * f * 0.6;
      s.v.z += dz * f + dx * f * 0.6;
      s.v.y += k * (0.5 + Math.random() * 0.6) * (1 - d / r);
      s.w.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 10);
    }
  }

  update(dt: number, wind: THREE.Vector3): void {
    this.t += dt;
    this.look = (this.look + 1) % 6;
    let top = 0;
    let moved = false;
    for (let i = 0; i < this.all.length; i++) {
      const s = this.all[i];
      if (!s.on) continue;
      top = i + 1;
      if (s.rest) {
        // (a few of them each frame: what it's lying on may have sunk, or gone)
        if (i % 6 !== this.look) continue;
        const f = this.floorAt(s.p) + 0.006 + (i % 16) * 0.0005;
        if (f > s.p.y - 0.004) continue;
        moved = true;
        if (f > s.p.y - 1.2) {
          s.p.y = f;
          this.mesh.setMatrixAt(i, Scraps.m.compose(s.p, Scraps.q.setFromEuler(s.r), Scraps.s.setScalar(s.size)));
          continue;
        }
        s.rest = false;
        s.t = 0;
        s.v.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8);
        s.w.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 5);
      }
      moved = true;
      s.t += dt;
      // (a long way down: that's the last of it)
      if (s.p.y < -45) {
        s.on = false;
        this.mesh.setMatrixAt(i, Scraps.m.makeScale(0, 0, 0));
        continue;
      }
      if (this.fall > 0) {
        // The air has it: down slowly, sliding one way and the other
        const a = this.t * 2.6 + s.seed;
        const drag = Math.min(1, dt * 2.4);
        s.v.x += (Math.sin(a) * 0.9 + wind.x - s.v.x) * drag;
        s.v.z += (Math.cos(a * 0.8) * 0.9 + wind.z - s.v.z) * drag;
        s.v.y += (-this.fall * (0.75 + 0.35 * Math.cos(a * 2)) + wind.y - s.v.y) * Math.min(1, dt * 1.9);
        const calm = Math.max(0, 1 - s.t * 0.5);
        s.r.x += (s.w.x * calm + Math.cos(a) * 1.3) * dt;
        s.r.y += (s.w.y * calm + 0.7) * dt;
        s.r.z += (s.w.z * calm + Math.sin(a) * 1.3) * dt;
      } else {
        s.v.y -= 11 * dt;
        s.r.x += s.w.x * dt;
        s.r.y += s.w.y * dt;
        s.r.z += s.w.z * dt;
      }
      s.p.addScaledVector(s.v, dt);
      const f = this.floorAt(s.p) + 0.006 + (i % 16) * 0.0005;
      if (s.p.y <= f && s.v.y < 0) {
        s.p.y = f;
        if (this.fall === 0 && s.v.y < -1.6) {
          this.onLand?.(s.p, -s.v.y);
          s.v.set(s.v.x * 0.45 + (Math.random() - 0.5) * 1.2, -s.v.y * 0.22, s.v.z * 0.45 + (Math.random() - 0.5) * 1.2);
        } else {
          s.rest = true;
          s.r.set(this.flat + (Math.random() - 0.5) * 0.08, 0, Math.random() * 6.28);
        }
      }
      Scraps.q.setFromEuler(s.r);
      this.mesh.setMatrixAt(i, Scraps.m.compose(s.p, Scraps.q, Scraps.s.setScalar(s.size)));
    }
    this.mesh.count = top;
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** A page: a few lines of nothing, a heading, somebody's highlighter. */
export function pageMaterial(): THREE.Material {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f1e7';
  g.fillRect(0, 0, 96, 128);
  g.fillStyle = '#d8661f';
  g.fillRect(8, 8, 12, 12);
  g.fillStyle = '#2b3446';
  g.fillRect(25, 11, 44, 6);
  g.fillStyle = 'rgba(255,226,60,0.75)';
  g.fillRect(8, 54, 60, 9);
  g.fillStyle = 'rgba(50,54,64,0.7)';
  for (let i = 0; i < 13; i++) if (i !== 6) g.fillRect(8, 30 + i * 7, i % 5 === 4 ? 38 : 66 + ((i * 37) % 14), 2.4);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
}

// --------------------------------------------------------------------- haze

/** Smoke lying in the air: sheets of it, one over another, turning over slowly; thickest where you put it. */
export class Haze {
  readonly mesh: THREE.Mesh;
  readonly u = { uT: { value: 0 }, uK: { value: 0.3 }, uN: { value: noiseTex() }, uC: { value: new THREE.Color(0.3, 0.29, 0.28) }, uHot: { value: [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)] } };

  constructor(x0: number, x1: number, z0: number, z1: number, ys: number[]) {
    const pos: number[] = [];
    const uv: number[] = [];
    for (const y of ys) for (const [a, b] of [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]) {
      pos.push(x0 + (x1 - x0) * a, y, z0 + (z1 - z0) * b);
      uv.push(a, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mesh = new THREE.Mesh(
      g,
      glow(
        this.u,
        'varying vec3 vP; varying vec2 vU; void main() { vP = position; vU = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
        /* glsl */ `
        uniform float uT; uniform float uK; uniform sampler2D uN; uniform vec3 uC; uniform vec3 uHot[3];
        varying vec3 vP; varying vec2 vU;
        void main() {
          vec2 q = vP.xz + vP.y * vec2(3.1, 1.7);
          float n = texture2D(uN, q * 0.043 + vec2(uT * 0.006, uT * 0.004)).r * 0.62 + texture2D(uN, q * 0.11 - vec2(uT * 0.011, -uT * 0.007)).r * 0.5;
          float e = smoothstep(0.0, 0.14, vU.x) * smoothstep(1.0, 0.86, vU.x) * smoothstep(0.0, 0.2, vU.y) * smoothstep(1.0, 0.8, vU.y);
          // (from the side a sheet of it would be a line across the view)
          e *= smoothstep(0.03, 0.3, abs(normalize(cameraPosition - vP).y));
          vec3 c = uC; float more = 0.0;
          for (int i = 0; i < 3; i++) { float w = exp(-dot(vP.xz - uHot[i].xy, vP.xz - uHot[i].xy) * 0.09) * uHot[i].z; more += w; c += vec3(0.5, 0.19, 0.05) * w * 0.55; }
          gl_FragColor = vec4(c, clamp(smoothstep(0.34, 0.95, n) * e * uK * (0.7 + more * 1.3), 0.0, 0.8));
        }`,
        false
      )
    );
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }
}

// ---------------------------------------------------------------- sprinklers

/** Sprinklers going off: the water coming off each head like the ribs of an umbrella, and breaking on the floor. */
export class Sprinklers {
  readonly rain: THREE.LineSegments;
  readonly splash: THREE.Points;
  readonly pool: THREE.Mesh;
  readonly u = { uT: { value: 0 }, uOn: { value: 0 }, uWet: { value: 0 }, uN: { value: noiseTex() }, uM: { value: null as THREE.DataTexture | null }, uSink: { value: new THREE.Vector3(-1e4, 1, 0) } };
  /** What floor there is under it, a cell to the half metre. */
  private readonly cells: { w: number; d: number; a: Uint8Array<ArrayBuffer> };
  private cell = 0;
  on = false;
  /** How bright the water is, full on. */
  most = 1;

  constructor(readonly heads: THREE.Vector3[], floor: number, private readonly area: { x0: number; x1: number; z0: number; z1: number }) {
    const cw = Math.max(2, Math.ceil((area.x1 - area.x0) * 2));
    const cd = Math.max(2, Math.ceil((area.z1 - area.z0) * 2));
    this.cells = { w: cw, d: cd, a: new Uint8Array(cw * cd).fill(255) };
    const mask = new THREE.DataTexture(this.cells.a, cw, cd, THREE.RedFormat, THREE.UnsignedByteType);
    mask.unpackAlignment = 1;
    mask.magFilter = mask.minFilter = THREE.LinearFilter;
    mask.needsUpdate = true;
    this.u.uM.value = mask;
    const N = 420;
    const p: number[] = [];
    const q: number[] = [];
    for (const h of heads) for (let i = 0; i < N; i++) {
      const s = [Math.random() * 6.283, Math.sqrt(Math.random()) * 2.1 + 0.1, Math.random()];
      for (const e of [0, 1]) {
        p.push(h.x, h.y, h.z);
        q.push(s[0], s[1], s[2], e);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(q, 4));
    const box = `const float FLOOR = ${floor.toFixed(3)}; const float ZLO = ${area.z0.toFixed(2)}; const float ZHI = ${area.z1.toFixed(2)};`;
    const floored = `uniform sampler2D uM; uniform vec3 uSink; float floored(vec2 q) { return smoothstep(0.45, 0.55, texture2D(uM, (q - vec2(${area.x0.toFixed(2)}, ${area.z0.toFixed(2)})) / vec2(${(area.x1 - area.x0).toFixed(2)}, ${(area.z1 - area.z0).toFixed(2)})).r); }
      float sunk(float z) { float k = 1.0 - clamp((-z - uSink.x) / uSink.y, 0.0, 1.0); return uSink.z * k * k; }`;
    this.rain = new THREE.LineSegments(
      g,
      glow(
        this.u,
        /* glsl */ `
        ${box}
        ${floored}
        uniform float uT; attribute vec4 aS; varying float vA;
        void main() {
          const float T = 0.68;
          float t = fract(uT * (1.25 + aS.z * 0.25) + aS.z * 7.0) * T + aS.w * 0.034;
          vec3 h = position;
          // Off the plate flat and fast, then it's just falling
          float k = 1.0 - exp(-t * 4.2);
          vec3 p = vec3(h.x + cos(aS.x) * aS.y * k, h.y - 0.5 * t - 0.5 * 11.6 * t * t, h.z + sin(aS.x) * aS.y * k);
          vA = (p.y < FLOOR || p.z > ZHI) ? 0.0 : 1.0;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          // (nothing out of a pipe that's gone down with the floor under it)
          vA *= smoothstep(0.25, 1.1, -mv.z) * floored(h.xz);
          gl_Position = projectionMatrix * mv;
        }`,
        'uniform float uOn; varying float vA; void main() { gl_FragColor = vec4(vec3(0.62, 0.74, 0.8) * 0.42 * vA * uOn, 1.0); }'
      )
    );
    const n = 260;
    const a: number[] = [];
    const b: number[] = [];
    for (let i = 0; i < n; i++) {
      a.push(Math.random(), 0, Math.random());
      b.push(Math.random());
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    sg.setAttribute('aS', new THREE.Float32BufferAttribute(b, 1));
    this.splash = new THREE.Points(
      sg,
      glow(
        this.u,
        /* glsl */ `
        ${floored}
        uniform float uT; attribute float aS; varying float vK;
        void main() {
          float c = uT * 3.4 + aS * 9.0;
          float i = floor(c); vK = fract(c);
          vec2 r = fract(sin(vec2(dot(vec2(position.x, i), vec2(12.99, 78.23)), dot(vec2(position.z, i), vec2(39.35, 11.13)))) * 43758.55);
          vec3 p = vec3(mix(${area.x0.toFixed(2)}, ${area.x1.toFixed(2)}, r.x), ${(floor + 0.03).toFixed(3)}, mix(${area.z0.toFixed(2)}, ${area.z1.toFixed(2)}, r.y));
          float here = floored(p.xz); p.y -= sunk(p.z);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = here < 0.5 ? 0.0 : clamp((14.0 + 60.0 * vK) / -mv.z, 1.0, 40.0);
          if (here < 0.5) mv.z = 10.0;
          gl_Position = projectionMatrix * mv;
        }`,
        /* glsl */ `
        uniform float uOn; varying float vK;
        void main() { vec2 q = (gl_PointCoord - 0.5) * 2.0; q.y *= 2.1; float r = length(q); float ring = smoothstep(0.22, 0.0, abs(r - 0.78)); gl_FragColor = vec4(vec3(0.6, 0.7, 0.78) * ring * (1.0 - vK) * 0.6 * uOn, 1.0); }`
      )
    );
    const w = area.x1 - area.x0;
    const d = area.z1 - area.z0;
    this.pool = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d, 1, Math.ceil(d * 1.5)).rotateX(-Math.PI / 2).translate((area.x0 + area.x1) / 2, floor + 0.0055, (area.z0 + area.z1) / 2),
      glow(
        this.u,
        `${floored} varying vec3 vP; varying vec2 vU; void main() { vP = position; vP.y -= sunk(position.z); vU = uv; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
        /* glsl */ `
        ${floored}
        uniform float uT; uniform float uOn; uniform float uWet; uniform sampler2D uN; varying vec3 vP; varying vec2 vU;
        float ring(vec2 p, float k) {
          vec2 c = floor(p); float i = floor(uT * k + fract(sin(dot(c, vec2(12.9, 78.2))) * 437.5)); float f = fract(uT * k + fract(sin(dot(c, vec2(12.9, 78.2))) * 437.5));
          vec2 o = 0.3 + 0.4 * fract(sin(vec2(dot(c + i, vec2(27.1, 61.7)), dot(c - i, vec2(69.5, 18.3)))) * 4375.5);
          float r = length(fract(p) - o);
          return sin((r - f * 0.42) * 62.0) * smoothstep(0.09, 0.0, abs(r - f * 0.42)) * (1.0 - f);
        }
        void main() {
          float n = texture2D(uN, vP.xz * 0.16).r * 0.7 + texture2D(uN, vP.xz * 0.47 + 0.3).r * 0.3;
          float e = smoothstep(0.0, 0.1, vU.x) * smoothstep(1.0, 0.9, vU.x) * smoothstep(0.0, 0.12, vU.y) * smoothstep(1.0, 0.92, vU.y);
          float wet = smoothstep(0.0, 0.05, n * e - (1.0 - uWet) * 0.75 - 0.05) * floored(vP.xz);
          if (wet < 0.01) discard;
          vec2 q = vP.xz;
          float rip = (ring(q * 2.3, 1.7) + ring(q * 3.1 + 4.0, 2.1) + ring(q * 1.7 + 9.0, 1.4)) * uOn;
          vec3 v = normalize(cameraPosition - vP);
          vec3 nn = normalize(vec3(rip * 0.35 + (n - 0.5) * 0.12, 1.0, rip * 0.35 + (texture2D(uN, vP.zx * 0.31 + uT * 0.01).r - 0.5) * 0.12));
          vec3 r = reflect(-v, nn);
          // What it shows back: the ceiling's lights, the red of the alarms
          float lamps = smoothstep(0.86, 0.99, sin(vP.x * 1.571 + r.x * 3.0 + 1.6)) * smoothstep(0.2, 0.9, r.y);
          float fres = pow(1.0 - max(0.0, dot(nn, v)), 3.0);
          vec3 c = vec3(0.012, 0.016, 0.026) + vec3(0.85, 0.82, 0.74) * lamps * 0.5 + vec3(0.42, 0.5, 0.58) * fres * 0.7 + vec3(0.5) * max(0.0, rip) * 0.4;
          gl_FragColor = vec4(c, wet * clamp(0.5 + fres * 0.5 + abs(rip) * 0.3, 0.0, 0.94));
        }`,
        false
      )
    );
    for (const o of [this.rain, this.splash, this.pool]) o.frustumCulled = false;
    this.pool.renderOrder = 2;
    this.rain.renderOrder = this.splash.renderOrder = 8;
    this.show();
  }

  private show(): void {
    this.rain.visible = this.splash.visible = this.u.uOn.value > 0.003;
    this.pool.visible = this.u.uWet.value > 0.02;
  }

  update(dt: number): void {
    this.u.uT.value += dt;
    this.u.uOn.value += ((this.on ? this.most : 0) - this.u.uOn.value) * Math.min(1, dt * 3);
    if (this.on) this.u.uWet.value = Math.min(1, this.u.uWet.value + dt * 0.3);
    this.show();
  }

  /** What's left to be wet: `ground` well under it where there isn't any. A few cells of it each time. */
  over(ground: (x: number, z: number) => number, n = 60): void {
    const { w, d, a } = this.cells;
    const { x0, x1, z0, z1 } = this.area;
    let changed = false;
    for (let k = 0; k < Math.min(n, a.length); k++) {
      const c = (this.cell = (this.cell + 1) % a.length);
      if (!a[c]) continue;
      if (ground(x0 + (((c % w) + 0.5) / w) * (x1 - x0), z0 + ((Math.floor(c / w) + 0.5) / d) * (z1 - z0)) > -1.5) continue;
      a[c] = 0;
      changed = true;
    }
    if (changed) this.u.uM.value!.needsUpdate = true;
  }
}
