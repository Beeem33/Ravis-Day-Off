import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SUN, DAWN_HAZE, DAWN_DENSITY, GROUND_Y, JET_AT, JET_RIDE, ROOF, SKY_GLSL, glowTexture, DawnClouds } from './Level18Roof';

/**
 * Level 18 part 2 — where she goes once she's off the end of the runway: down
 * off the tower's lip into the dive, levelled out just over a sea of cloud,
 * and on through a city of glass towers standing up out of it, banked hard
 * between them — twice close enough to put a wingtip along a tower's face —
 * and then up and away.
 *
 * World as the roof's: x east, z south, y up, the deck at y 0. She flies west
 * (−x), into the sunrise.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The top of the cloud sea: the jet skims it; the towers come up through it. */
export const CLOUD_TOP = -118;
/** How far she rolls from where she stands to the runway's end, where she goes off it. */
export const EDGE_S = JET_AT.x - ROOF.x0;
/** Her height over the cloud through the city, and where the towers stop and she climbs away. */
const CRUISE_Y = -100;
const DIVE_LEN = 330;
export const CITY_END = 2060;
const CLIMB_LEN = 1300;
const TOP_Y = 150;
const PATH_LEN = CITY_END + CLIMB_LEN + 3000;
/** The jet's half-span (m), and her wingtips, plane-local (+x her right, +z aft). */
export const HALF_SPAN = 28;
export const TIP_LOCAL = V(HALF_SPAN - 0.1, 1.05, 12.8);
const G = 9.8;
const CITY_V = 86;

/** The turns through the city: where (along her path from the runway's end), how long either side, how far round (rad, + to her left). */
const TURNS: [number, number, number][] = [
  [700, 70, 0.45],
  [885, 80, -0.8],
  [1065, 68, 0.7],
  [1330, 80, -0.6],
  [1505, 70, 0.75],
  [1770, 70, -0.55],
  [1935, 60, 0.05]
];

/** Where she rolls into a tower's face: her path's s there, which way she's rolled (+ right wing down), and the tower's on her other side, under the high wing. */
export interface ScrapeSpec {
  s: number;
  bank: number;
}
const SCRAPES: ScrapeSpec[] = [
  { s: 1200, bank: -1.0 },
  { s: 1640, bank: 1.0 }
];
/** The bank held flat through a scrape, either side of its middle, and the roll into and out of it. */
const SCRAPE_HOLD = 34;
const SCRAPE_RAMP = 36;

const hann = (u: number): number => (Math.abs(u) >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * u)));
const smooth01 = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/**
 * Her line from the runway's end on, sampled every metre: where her middle
 * is, which way she's heading, how far she's rolled. Before s 0 she's still
 * on the deck, rolling west along the runway's centreline.
 */
export class FlightPath {
  readonly length = PATH_LEN;
  private pos: Float32Array;
  private head: Float32Array;
  private bank: Float32Array;

  constructor() {
    const n = PATH_LEN + 1;
    this.pos = new Float32Array(n * 3);
    this.head = new Float32Array(n);
    this.bank = new Float32Array(n);
    const kappa = (s: number): number => TURNS.reduce((k, [c, w, a]) => k + (a / w) * hann((s - c) / w), 0);
    let th = 0;
    let x = ROOF.x0;
    let z = 0;
    const turnBank = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = i;
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = this.heightAt(s);
      this.pos[i * 3 + 2] = z;
      this.head[i] = th;
      const k = kappa(s);
      // (a turn to her left, + κ, is her left wing down: a negative roll)
      turnBank[i] = -Math.atan((CITY_V * CITY_V * k) / G);
      th += k;
      x += -Math.cos(th);
      z += Math.sin(th);
    }
    // The roll eased (a moving average over 30 m), capped, and then held flat through each scrape
    const W = 15;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let c = 0;
      for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) {
        sum += turnBank[j];
        c++;
      }
      let b = THREE.MathUtils.clamp(sum / c, -1.15, 1.15);
      for (const sc of SCRAPES) {
        const d = Math.abs(i - sc.s);
        const k = d < SCRAPE_HOLD ? 1 : smooth01(1 - (d - SCRAPE_HOLD) / SCRAPE_RAMP);
        b = THREE.MathUtils.lerp(b, sc.bank, k);
      }
      this.bank[i] = b;
    }
  }

  /** Her height: off the lip, down in the dive, level just over the cloud, and up and away after the city. */
  private heightAt(s: number): number {
    if (s <= DIVE_LEN) return JET_RIDE + (CRUISE_Y - JET_RIDE) * smooth01(s / DIVE_LEN);
    if (s <= CITY_END) return CRUISE_Y + Math.sin((s - DIVE_LEN) * 0.011) * 2.2;
    const y0 = CRUISE_Y + Math.sin((CITY_END - DIVE_LEN) * 0.011) * 2.2;
    return y0 + (TOP_Y - y0) * smooth01((s - CITY_END) / CLIMB_LEN);
  }

  /** Where her middle is at s (world). */
  point(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    if (s <= 0) return out.set(ROOF.x0 - s, JET_RIDE, 0);
    if (s >= PATH_LEN) {
      const i = PATH_LEN;
      const th = this.head[i];
      return out.set(this.pos[i * 3] - Math.cos(th) * (s - PATH_LEN), this.pos[i * 3 + 1], this.pos[i * 3 + 2] + Math.sin(th) * (s - PATH_LEN));
    }
    const i = Math.floor(s);
    const f = s - i;
    const a = i * 3;
    const b = Math.min(PATH_LEN, i + 1) * 3;
    return out.set(
      this.pos[a] + (this.pos[b] - this.pos[a]) * f,
      this.pos[a + 1] + (this.pos[b + 1] - this.pos[a + 1]) * f,
      this.pos[a + 2] + (this.pos[b + 2] - this.pos[a + 2]) * f
    );
  }

  /** Her roll at s (+ her right wing down). */
  rollAt(s: number): number {
    if (s <= 0 || s >= PATH_LEN) return 0;
    const i = Math.floor(s);
    return this.bank[i] + (this.bank[Math.min(PATH_LEN, i + 1)] - this.bank[i]) * (s - i);
  }

  /** Her heading at s: 0 due west, + round to the south (her left). */
  headingAt(s: number): number {
    if (s <= 0) return 0;
    if (s >= PATH_LEN) return this.head[PATH_LEN];
    const i = Math.floor(s);
    return this.head[i] + (this.head[Math.min(PATH_LEN, i + 1)] - this.head[i]) * (s - i);
  }

  /** Which way she's going at s (world, unit). */
  tangent(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const a = this.point(s - 1.5, _a);
    const b = this.point(s + 1.5, _b);
    return out.subVectors(b, a).normalize();
  }

  /**
   * Her attitude at s: nose along her line (−Z plane-local), rolled. `right`
   * and `up` out if wanted: her own right and up, roll and all.
   */
  attitude(s: number, out = new THREE.Quaternion()): THREE.Quaternion {
    const f = this.tangent(s, _f);
    const r = _r.crossVectors(f, _up).normalize();
    const u = _u.crossVectors(r, f).normalize();
    const b = this.rollAt(s);
    // (rolled about her own axis: her up leans over to the side of the wing that's gone down)
    const r2 = _r2.copy(r).multiplyScalar(Math.cos(b)).addScaledVector(u, -Math.sin(b));
    const u2 = _u2.copy(u).multiplyScalar(Math.cos(b)).addScaledVector(r, Math.sin(b));
    return out.setFromRotationMatrix(_m.makeBasis(r2, u2, _back.copy(f).negate()));
  }

  /** Her right, level (no roll): across her line, horizontal. */
  levelRight(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const th = this.headingAt(s);
    return out.set(-Math.sin(th), 0, -Math.cos(th));
  }

  /** How fast she wants to be going at s (on from the runway's end), and how hard she gets there. */
  accel(s: number, v: number): number {
    if (s < DIVE_LEN) {
      // Falling off the lip and down: gravity along her line, her engines on top
      const slope = (this.heightAt(s + 2) - this.heightAt(s)) / 2;
      return Math.max(0, -slope) * G * 0.85 + 2.5;
    }
    const want = s < CITY_END ? CITY_V : 80;
    return THREE.MathUtils.clamp((want - v) * 0.8, -5, 5);
  }
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _r2 = new THREE.Vector3();
const _u2 = new THREE.Vector3();
const _back = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();

// =============================================================== the cloud sea

/**
 * A sea of cloud with the dawn on it: one flat sheet at CLOUD_TOP, its billows
 * worked out per pixel (noise, lit from the low sun so every one throws its
 * shadow), going to haze with distance. Open round the tower the roof is on,
 * so the city's streets are still there under the roof, and the lip of the
 * cloud ragged.
 */
function cloudSea(): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    fog: false,
    uniforms: {
      uSun: { value: SUN.clone() },
      uHaze: { value: DAWN_HAZE.clone() },
      uDensity: { value: DAWN_DENSITY * 0.8 },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uHaze;
      uniform float uDensity, uTime;
      varying vec3 vW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float a = 0.5, s = 0.0;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
        return s;
      }
      // The billows' height at a point: big rolls, lumps on them
      float billow(vec2 q) {
        vec2 p = q / 210.0 + vec2(uTime * 0.004, 0.0);
        float h = fbm(p);
        h = 1.0 - abs(h * 2.0 - 1.0);
        return h * 0.75 + fbm(q / 46.0 + vec2(0.0, uTime * 0.01)) * 0.35;
      }
      void main() {
        vec2 q = vW.xz;
        float d = length(vW - cameraPosition);
        // (the detail eases off with distance: far off it'd only shimmer)
        float e = mix(3.0, 26.0, clamp(d / 1500.0, 0.0, 1.0));
        float h = billow(q);
        float hx = billow(q + vec2(e, 0.0));
        float hz = billow(q + vec2(0.0, e));
        vec3 n = normalize(vec3(-(hx - h) / e * 140.0, 1.0, -(hz - h) / e * 140.0));
        float lit = clamp(dot(n, uSun) * 1.6 + 0.25, 0.0, 1.0);
        vec3 shade = vec3(0.6, 0.55, 0.7);
        vec3 sunny = vec3(1.0, 0.84, 0.7);
        vec3 col = mix(shade, sunny, lit) * (0.82 + h * 0.3);
        // The tops of the billows towards the sun, rimmed gold
        col += vec3(1.0, 0.62, 0.32) * pow(clamp(dot(n, uSun) * 1.8, 0.0, 1.0), 3.0) * 0.35 * h;
        float k = 1.0 - exp(-pow(d * uDensity, 1.3));
        col = mix(col, uHaze * 1.08, clamp(k, 0.0, 0.92));
        // Open round the roof's tower, the lip of it ragged
        float r = length(q - vec2(-110.0, 0.0)) + (fbm(q / 60.0) - 0.5) * 120.0;
        float a = smoothstep(360.0, 470.0, r);
        // Thinner into its billows' hollows at the lip
        a *= smoothstep(0.0, 0.35, h + a * 0.6 - 0.15);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(-1500, CLOUD_TOP, 0);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.name = 'cloud sea';
  return mesh;
}

// =============================================================== the towers

/**
 * Curtain wall: glass with the dawn sky in it (its colour by the sky the
 * pane is turned to, bright at a glancing angle, a hot glint where the sun
 * is in it), mullions and floor lines over it, the odd pane a shade off its
 * neighbours; going into the cloud at its foot, into haze with distance.
 */
function glassMaterial(tint: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: false,
    uniforms: {
      uSun: { value: SUN.clone() },
      uTint: { value: new THREE.Color(tint) },
      uHaze: { value: DAWN_HAZE.clone() },
      uDensity: { value: DAWN_DENSITY },
      uCloud: { value: CLOUD_TOP }
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vDir;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vDir = vec3(0.0);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint, uHaze;
      uniform float uDensity, uCloud;
      varying vec3 vW;
      varying vec3 vN;
      ${SKY_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vW - cameraPosition);
        float lit = max(dot(n, uSun), 0.0);
        vec3 col;
        if (n.y > 0.7) {
          // Roofs and ledges: pale stone in the sun
          col = vec3(0.5, 0.47, 0.45) * (0.45 + lit * 1.2);
        } else {
          // The grid on the wall: across it (round the building), and up it floor by floor
          vec2 t = normalize(vec2(-n.z, n.x) + vec2(1e-5, 0.0));
          vec2 f = vec2(dot(vW.xz, t), vW.y);
          vec2 cell = floor(f / vec2(1.55, 3.9));
          vec2 inC = fract(f / vec2(1.55, 3.9));
          float mull = 1.0 - step(0.07, inC.x) * step(inC.x, 0.93) * step(0.1, inC.y) * step(inC.y, 0.9);
          float spandrel = step(0.86, inC.y);
          float h = hash(cell);
          // Each pane a touch out of true, so the reflection breaks up across them
          vec3 nn = normalize(n + vec3(h - 0.5, hash(cell + 3.1) - 0.5, h * 0.7 - 0.35) * 0.05);
          vec3 r = reflect(v, nn);
          vec3 sky = r.y > 0.0 ? dawn(r) : mix(vec3(0.98, 0.84, 0.76), vec3(0.72, 0.62, 0.72), clamp(-r.y * 4.0, 0.0, 1.0));
          float fres = 0.12 + 0.88 * pow(1.0 - max(dot(-v, n), 0.0), 4.0);
          vec3 glass = mix(uTint * (0.22 + 0.08 * h), sky, 0.3 + 0.62 * fres);
          glass += uTint * lit * 0.16;
          glass += vec3(1.0, 0.82, 0.56) * pow(max(dot(r, uSun), 0.0), 420.0) * 4.0;
          // A few still lit inside from the night
          glass += vec3(1.0, 0.76, 0.46) * step(0.965, hash(cell * 1.7 + 5.0)) * 0.35 * (1.0 - fres);
          vec3 frame = mix(vec3(0.42, 0.44, 0.48), uTint * 0.9, 0.35) * (0.3 + 1.0 * lit);
          col = mix(glass, frame, max(mull, spandrel * 0.6));
        }
        // Into the cloud at its foot, softly, not a cut
        float edge = uCloud + 16.0 + (hash(floor(vW.xz / 7.0)) - 0.5) * 8.0;
        float cb = smoothstep(edge, uCloud - 2.0, vW.y);
        // (none of it down in the hole round the roof's tower: there's no cloud there for them to go into)
        cb *= smoothstep(380.0, 470.0, length(vW.xz - vec2(-110.0, 0.0)));
        col = mix(col, vec3(0.98, 0.86, 0.79), cb * 0.92);
        float d = length(vW - cameraPosition);
        float k = 1.0 - exp(-pow(d * uDensity, 1.35));
        col = mix(col, uHaze, clamp(k, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
}

type TowerKind = 'needle' | 'twist' | 'sail' | 'twin' | 'ring' | 'blade' | 'stepped' | 'slab';

interface TowerPlan {
  kind: TowerKind;
  x: number;
  z: number;
  /** Its top (world y, spire and all). */
  top: number;
  /** How far out from its middle it reaches, every way. */
  r: number;
  yaw: number;
  /** A banner on it, if any: which of them. */
  banner: number;
}

/** A box, base on y 0 at its middle unless moved, turned by yaw about y. */
function block(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  g.rotateY(yaw);
  g.translate(x, y, z);
  return g;
}

/** Up out of its base, with a tower's foot hid in the cloud: only what's above the sea, and a little under, is built. */
function towerGeometry(kind: TowerKind, H: number, R: number, rnd: () => number): { glass: THREE.BufferGeometry; metal: THREE.BufferGeometry | null } {
  const glass: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];
  // (nothing of it is seen under the cloud but near the hole round the roof: the base is a plain shaft)
  switch (kind) {
    case 'needle': {
      // Three wings round a core, stepping back tier by tier, the core going on up into a spire
      const core = H * 0.8;
      const tiers = 9;
      for (let i = 0; i < tiers; i++) {
        const y0 = (core * i) / tiers;
        const y1 = (core * (i + 1)) / tiers;
        const k = 1 - i / tiers;
        const len = R * (0.35 + 0.65 * k);
        const w = R * (0.22 + 0.2 * k);
        for (let j = 0; j < 3; j++) {
          const a = (j * Math.PI * 2) / 3 + (i % 2) * 0.0;
          glass.push(block(w, y1 - y0, len, Math.sin(a) * len * 0.5, y0, Math.cos(a) * len * 0.5, a));
        }
      }
      const c = new THREE.CylinderGeometry(R * 0.12, R * 0.2, core * 0.25, 12);
      c.translate(0, core * 0.875, 0);
      glass.push(c);
      const sp = new THREE.CylinderGeometry(0.25, R * 0.12, H - core, 10);
      sp.translate(0, core + (H - core) / 2, 0);
      metal.push(sp);
      break;
    }
    case 'twist': {
      // A square shaft turned a quarter round over its height, narrowing a little, a glass cap
      const w = R * 1.35;
      const g = new THREE.BoxGeometry(w, H, w, 1, 48, 1);
      g.translate(0, H / 2, 0);
      const p = g.attributes.position as THREE.BufferAttribute;
      const turn = (0.9 + rnd() * 0.7) * (rnd() < 0.5 ? -1 : 1);
      for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) / H;
        const a = turn * t;
        const s = 1 - 0.22 * t;
        const x = p.getX(i) * s;
        const z = p.getZ(i) * s;
        p.setXYZ(i, x * Math.cos(a) - z * Math.sin(a), p.getY(i), x * Math.sin(a) + z * Math.cos(a));
      }
      g.computeVertexNormals();
      glass.push(g);
      const cap = new THREE.ConeGeometry(w * 0.55, 14, 4);
      cap.rotateY(Math.PI / 4 + turn);
      cap.translate(0, H + 7, 0);
      glass.push(cap);
      break;
    }
    case 'sail': {
      // A sail: curved on its back, straight down its front, coming to a point at the top; a mast up its leading edge
      const sh = new THREE.Shape();
      sh.moveTo(-R, 0);
      sh.quadraticCurveTo(0, R * 1.3, R, 0);
      sh.quadraticCurveTo(0, R * 0.45, -R, 0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: H * 0.88, bevelEnabled: false, steps: 24, curveSegments: 14 });
      g.rotateX(-Math.PI / 2);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) / (H * 0.88);
        const s = 1 - 0.75 * t * t;
        p.setX(i, p.getX(i) * s);
        p.setZ(i, (p.getZ(i) + R * 0.5) * s - R * 0.5);
      }
      g.computeVertexNormals();
      glass.push(g);
      const mast = new THREE.CylinderGeometry(0.3, 1.4, H, 8);
      mast.translate(0, H / 2, -R * 0.5);
      metal.push(mast);
      break;
    }
    case 'twin': {
      // Two slim towers, their tops cut on a slant the same way, a bridge across between them high up
      for (const sx of [-1, 1]) {
        const h = sx < 0 ? H : H * 0.9;
        const w = R * 0.62;
        const prof = new THREE.Shape();
        prof.moveTo(-w / 2, 0);
        prof.lineTo(w / 2, 0);
        prof.lineTo(w / 2, h - w * 0.9);
        prof.lineTo(-w / 2, h);
        prof.closePath();
        const g = new THREE.ExtrudeGeometry(prof, { depth: w, bevelEnabled: false });
        g.translate(sx * R * 0.55, 0, -w / 2);
        glass.push(g);
      }
      const yb = H * 0.62;
      glass.push(block(R * 0.6, 9, R * 0.3, 0, yb, 0));
      break;
    }
    case 'ring': {
      // A round glass tower, a ring standing up round its crown on fins, a spire out of the middle
      const body = H * 0.86;
      const c = new THREE.CylinderGeometry(R * 0.72, R * 0.9, body, 28, 1);
      c.translate(0, body / 2, 0);
      glass.push(c);
      const t = new THREE.TorusGeometry(R * 0.95, 1.2, 8, 40);
      t.rotateX(Math.PI / 2);
      t.translate(0, body - 4, 0);
      metal.push(t);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        metal.push(block(1.2, 26, R * 0.3, Math.sin(a) * R * 0.82, body - 18, Math.cos(a) * R * 0.82, a));
      }
      const sp = new THREE.CylinderGeometry(0.2, 1.6, H - body + 6, 8);
      sp.translate(0, body - 6 + (H - body + 6) / 2, 0);
      metal.push(sp);
      break;
    }
    case 'blade': {
      // A thin slab, its top raked off steeply
      const w = R * 1.6;
      const d = R * 0.55;
      const prof = new THREE.Shape();
      prof.moveTo(-w / 2, 0);
      prof.lineTo(w / 2, 0);
      prof.lineTo(w / 2, H);
      prof.lineTo(-w / 2, H - w * 0.8);
      prof.closePath();
      const g = new THREE.ExtrudeGeometry(prof, { depth: d, bevelEnabled: false });
      g.translate(0, 0, -d / 2);
      glass.push(g);
      break;
    }
    case 'stepped': {
      // Stepped back three times, a crown of fins at the top and a spike
      const steps = [1, 0.8, 0.6, 0.42];
      let y = 0;
      const hs = [0.5, 0.22, 0.14, 0.08];
      steps.forEach((k, i) => {
        const h = H * hs[i];
        glass.push(block(R * 1.3 * k, h, R * 1.3 * k, 0, y, 0));
        y += h;
      });
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        metal.push(block(0.8, 16, 4, Math.sin(a) * R * 0.3, y - 2, Math.cos(a) * R * 0.3, a));
      }
      const sp = new THREE.CylinderGeometry(0.2, 1.2, H - y + 4, 8);
      sp.translate(0, y + (H - y + 4) / 2 - 4, 0);
      metal.push(sp);
      break;
    }
    case 'slab': {
      // A plain block, sheer glass all down its faces (the ones she can put a wing along)
      glass.push(block(R * 1.4, H, R * 1.0, 0, 0, 0));
      glass.push(block(R * 1.1, 8, R * 0.7, 0, H, 0));
      break;
    }
  }
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
  return { glass: mergeGeometries(glass.map(flat), false)!, metal: metal.length ? mergeGeometries(metal.map(flat), false)! : null };
}

/** How far out a kind of tower reaches from its middle, for its size R. */
const REACH: Record<TowerKind, number> = { needle: 1.0, twist: 1.0, sail: 1.05, twin: 0.95, ring: 1.0, blade: 0.85, stepped: 0.95, slab: 0.95 };

/** The banners: big ones, hung down a face, for anyone going past at three hundred an hour. */
const BANNERS: { lines: string[]; bg: string; fg: string }[] = [
  { lines: ['NOW LEASING', 'FLOORS', '1 TO 212'], bg: '#d8261c', fg: '#ffffff' },
  { lines: ['NO LOW', 'FLYING', 'THANK YOU'], bg: '#ffffff', fg: '#c81e1e' },
  { lines: ['WORLD\'S', '4TH', 'TALLEST'], bg: '#f2c230', fg: '#1a1a1a' },
  { lines: ['YOUR AD', 'HERE', '555-0199'], bg: '#1b4fa8', fg: '#ffffff' },
  { lines: ['HAPPY 40TH', 'DEEPAK!'], bg: '#ff6fb5', fg: '#ffffff' },
  { lines: ['MALL', 'OPENING', 'SOON', '(SINCE 2009)'], bg: '#ffffff', fg: '#1a1a1a' },
  { lines: ['SKY SPA', 'NOW WITH', 'MORE SKY'], bg: '#17a39a', fg: '#ffffff' },
  { lines: ['RAVI', 'CALL YOUR', 'MOTHER'], bg: '#f2c230', fg: '#b3121a' }
];
/** On the towers she scrapes, a banner right where the wing goes. */
const SCRAPE_BANNERS: { lines: string[]; bg: string; fg: string }[] = [
  { lines: ['PLEASE DO', 'NOT SCRAPE', 'THE BUILDING'], bg: '#ffffff', fg: '#c81e1e' },
  { lines: ['WINDOW', 'CLEANING', 'TUESDAYS'], bg: '#1b4fa8', fg: '#ffffff' }
];

function bannerTexture(b: { lines: string[]; bg: string; fg: string }): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = b.bg;
  g.fillRect(0, 0, 512, 1024);
  // A border in the ink colour, and the grommets down its edges
  g.strokeStyle = b.fg;
  g.lineWidth = 14;
  g.strokeRect(22, 22, 468, 980);
  g.fillStyle = '#9a9a9a';
  for (let y = 40; y < 1000; y += 120) for (const x of [10, 502]) g.fillRect(x - 4, y - 4, 8, 8);
  g.fillStyle = b.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Each line as big as it'll go across the banner
  const n = b.lines.length;
  const lh = 900 / n;
  b.lines.forEach((l, i) => {
    let fs = Math.min(lh * 0.78, 190);
    g.font = `900 ${fs}px Impact, 'Arial Black', Arial, sans-serif`;
    const w = g.measureText(l).width;
    if (w > 440) fs *= 440 / w;
    g.font = `900 ${fs}px Impact, 'Arial Black', Arial, sans-serif`;
    g.fillText(l, 256, 62 + lh * (i + 0.5));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Broken panes: dark holes where the glass went, jagged, cracks running off them. */
function scarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  let s = 5;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.clearRect(0, 0, 256, 128);
  for (let k = 0; k < 9; k++) {
    const cx = 10 + rnd() * 236;
    const cy = 30 + rnd() * 68;
    g.fillStyle = `rgba(${12 + rnd() * 10},${12 + rnd() * 10},${18 + rnd() * 10},0.96)`;
    g.beginPath();
    const n = 7 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = (18 + rnd() * 26) * (i % 2 ? 0.55 : 1);
      g.lineTo(cx + Math.cos(a) * r * 1.6, cy + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  }
  // The gouge along the middle where the tip went
  g.fillStyle = 'rgba(8,8,10,0.98)';
  g.fillRect(0, 56, 256, 16);
  g.strokeStyle = 'rgba(235,245,250,0.85)';
  g.lineWidth = 1.5;
  for (let k = 0; k < 40; k++) {
    const x = rnd() * 256;
    const y = 30 + rnd() * 68;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 50);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A tower she puts a wingtip along: its face, where the tip runs along it, and the broken glass the tip leaves. */
export interface Scrape {
  /** Her path's s through the middle of it. */
  s: number;
  /** Which of her wingtips does it: +1 her right, −1 her left. */
  side: number;
  /** The face: a point on it (where the tip's line runs along its middle), its outward normal (towards her line), and along it the way she's going. */
  at: THREE.Vector3;
  normal: THREE.Vector3;
  along: THREE.Vector3;
  /** Half the face's length along her line. */
  half: number;
  /** The scar's pieces, in order along the face, each shown as the tip passes. */
  scar: THREE.Mesh[];
  /** Seconds in contact so far, and whether the first touch has gone off. */
  touching: boolean;
  hit: boolean;
}

export interface Skyline {
  group: THREE.Group;
  sea: THREE.Mesh;
  puffs: THREE.Mesh;
  scrapes: Scrape[];
  /** The sea's billows drifting. */
  update(time: number): void;
}

/**
 * The towers along her way: placed against her line so the near ones are
 * close but never on it (allowing for her wings at whatever roll she's at,
 * her fin, and him on the end of the tongue behind and under her), the two
 * she scrapes placed so her high wingtip runs along a face, and the far ones
 * filling the sky behind.
 */
export function buildSkyline(path: FlightPath): Skyline {
  const group = new THREE.Group();
  group.name = 'skyline';
  const sea = cloudSea();
  group.add(sea);
  // Puffs and lumps sat on the sea, small, for something to go past
  const puffs = new DawnClouds(CLOUD_TOP - 9, 12, 300, 2600, 21, { x: -110, z: 0, r: 430 }, 0.2).mesh;
  group.add(puffs);

  let seed = 1777;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // Her swept space through the city, every 3 m: her middle, level right, how wide and how deep she is there
  interface Slice { c: THREE.Vector3; right: THREE.Vector3; fwd: THREE.Vector3; w: number; low: number; high: number }
  const slices: Slice[] = [];
  for (let s = 120; s <= CITY_END + 700; s += 3) {
    const c = path.point(s);
    const b = path.rollAt(s);
    const right = path.levelRight(s);
    const fwd = V(right.z, 0, -right.x);
    const w = HALF_SPAN * Math.abs(Math.cos(b)) + 4;
    // (under her: her low wing, or him on the tongue, 12 m under and then some, behind her on this same line)
    const low = Math.min(c.y - HALF_SPAN * Math.abs(Math.sin(b)) - 4, c.y - 18);
    const high = c.y + HALF_SPAN * Math.abs(Math.sin(b)) + 14;
    slices.push({ c, right, fwd, w, low, high });
  }
  /** How much room a tower at (x, z) of reach r, top `top`, leaves her (m; negative: it's in her way). */
  const room = (x: number, z: number, r: number, top: number): number => {
    let best = Infinity;
    for (const sl of slices) {
      const dx = x - sl.c.x;
      const dz = z - sl.c.z;
      const al = dx * sl.fwd.x + dz * sl.fwd.z;
      if (Math.abs(al) > 34 + r) continue;
      if (top < sl.low - 3) continue;
      const lat = Math.abs(dx * sl.right.x + dz * sl.right.z);
      best = Math.min(best, lat - r - sl.w);
    }
    return best;
  };
  const plans: TowerPlan[] = [];
  const clearOf = (x: number, z: number, r: number): boolean => plans.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r + 12);
  const kinds: TowerKind[] = ['needle', 'twist', 'sail', 'twin', 'ring', 'blade', 'stepped', 'slab'];
  const pickKind = (): TowerKind => kinds[Math.floor(rnd() * kinds.length)];

  // ---- The two she scrapes: a sheer face along her line, just inside where her high wingtip will be
  const scrapes: Scrape[] = [];
  const glassMats = [0x5d82b8, 0xc89a5a, 0x4f9a96, 0x9aa3ae, 0x7a6aa8].map(glassMaterial);
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, roughness: 0.3, metalness: 0.5 });
  const scarTex = scarTexture();
  const scarMat = new THREE.MeshStandardMaterial({ map: scarTex, transparent: true, alphaTest: 0.25, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const q = new THREE.Quaternion();
  SCRAPES.forEach((sc, i) => {
    // (the high wing: rolled right, + bank, her left wing's up; rolled left, her right)
    const side = sc.bank > 0 ? -1 : 1;
    path.attitude(sc.s, q);
    const centre = path.point(sc.s);
    const tip = TIP_LOCAL.clone().multiply(V(side, 1, 1)).applyQuaternion(q).add(centre);
    const right = path.levelRight(sc.s);
    const fwd = V(right.z, 0, -right.x);
    const normal = right.clone().multiplyScalar(-side);
    // The face 0.6 m inside the tip's line: it's in the glass all the way along
    const at = tip.clone().addScaledVector(normal, 0.6);
    const half = 24;
    const depth = 46;
    const top = tip.y + 70 + rnd() * 50;
    const H = top - GROUND_Y;
    const mid = at.clone().addScaledVector(normal, -depth / 2);
    const yaw = Math.atan2(fwd.x, fwd.z);
    // (its own z along her line, x out across it)
    const g = new THREE.BoxGeometry(depth, H, half * 2);
    g.translate(0, H / 2, 0);
    const m = new THREE.Mesh(g, glassMats[i === 0 ? 3 : 0]);
    m.position.set(mid.x, GROUND_Y, mid.z);
    m.rotation.y = yaw;
    m.castShadow = true;
    group.add(m);
    // Its crown: a lip and a plant room
    const crown = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.7, 10, half * 1.6), glassMats[2]);
    crown.position.set(mid.x, top + 5, mid.z);
    crown.rotation.y = yaw;
    group.add(crown);
    // Its banner, a little ahead of where the tip comes along it, so he can read it before it's gone
    const banTex = bannerTexture(SCRAPE_BANNERS[i]);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(18, 36), new THREE.MeshStandardMaterial({ map: banTex, roughness: 0.85, side: THREE.DoubleSide }));
    ban.position.copy(at).addScaledVector(fwd, half * 0.45).addScaledVector(normal, 0.25);
    ban.position.y = tip.y + 28;
    ban.lookAt(ban.position.clone().add(normal));
    group.add(ban);
    // The scar, piece by piece along the tip's line
    const scar: THREE.Mesh[] = [];
    const N = 24;
    for (let k = 0; k < N; k++) {
      const piece = new THREE.Mesh(new THREE.PlaneGeometry((half * 2) / N + 0.6, 5.5 + rnd() * 2.5), scarMat);
      // (from the end she comes to first, which is the one furthest back along her line)
      piece.position.copy(at).addScaledVector(fwd, ((k + 0.5) * half * 2) / N - half).addScaledVector(normal, 0.08);
      piece.position.y += (rnd() - 0.5) * 0.8;
      piece.lookAt(piece.position.clone().add(normal));
      piece.rotateZ((rnd() - 0.5) * 0.1);
      piece.visible = false;
      group.add(piece);
      scar.push(piece);
    }
    scrapes.push({ s: sc.s, side, at: at.clone(), normal, along: fwd.clone(), half, scar, touching: false, hit: false });
    plans.push({ kind: 'slab', x: mid.x, z: mid.z, top, r: Math.hypot(half, depth / 2), yaw, banner: -1 });
  });

  // ---- Gates: a pair either side of her, the gap between them barely what she needs at her roll there
  const place = (kind: TowerKind, x: number, z: number, R: number, top: number, banner = -1): boolean => {
    const r = R * REACH[kind];
    if (!clearOf(x, z, r)) return false;
    plans.push({ kind, x, z, top, r, yaw: rnd() * Math.PI * 2, banner });
    return true;
  };
  for (const s of [520, 790, 980, 1120, 1420, 1560, 1860, 1990]) {
    const i = Math.round((s - 120) / 3);
    const sl = slices[i];
    for (const sd of [-1, 1]) {
      const R = 20 + rnd() * 12;
      const kind = pickKind();
      const r = R * REACH[kind];
      const off = sl.w + r + 4.5 + rnd() * 4;
      const x = sl.c.x + sl.right.x * off * sd;
      const z = sl.c.z + sl.right.z * off * sd;
      const top = sl.c.y + 40 + rnd() * 140;
      if (room(x, z, r, top) >= 3.5) place(kind, x, z, R, top);
    }
  }
  // ---- The near ones: all along her way, close to her line either side
  let bannerNext = 0;
  for (let tries = 0; tries < 2600 && plans.length < 70; tries++) {
    const s = 300 + rnd() * (CITY_END + 200 - 300);
    const i = Math.round((s - 120) / 3);
    const sl = slices[i];
    const sd = rnd() < 0.5 ? -1 : 1;
    const R = 16 + rnd() * 18;
    const kind = pickKind();
    const r = R * REACH[kind];
    const off = sl.w + r + 4 + Math.pow(rnd(), 1.5) * 70;
    const x = sl.c.x + sl.right.x * off * sd;
    const z = sl.c.z + sl.right.z * off * sd;
    const top = rnd() < 0.15 ? sl.c.y - 28 - rnd() * 20 : sl.c.y + 20 + rnd() * 170;
    if (room(x, z, r, top) < 3.5) continue;
    // (a banner on some of those near her, on a face turned back towards her coming)
    const ban = (kind === 'slab' || kind === 'blade') && top > sl.c.y + 80 && off < sl.w + r + 40 && bannerNext < BANNERS.length && rnd() < 0.7 ? bannerNext : -1;
    if (place(kind, x, z, R, top, ban) && ban >= 0) bannerNext++;
  }
  // ---- The far ones, filling the sky out to the haze either side and ahead
  for (let tries = 0; tries < 3000 && plans.length < 150; tries++) {
    const s = 100 + rnd() * (CITY_END + 900);
    const i = Math.min(slices.length - 1, Math.max(0, Math.round((s - 120) / 3)));
    const sl = slices[i];
    const sd = rnd() < 0.5 ? -1 : 1;
    const R = 18 + rnd() * 24;
    const kind = pickKind();
    const r = R * REACH[kind];
    const off = 110 + Math.pow(rnd(), 0.8) * 650;
    const x = sl.c.x + sl.right.x * off * sd;
    const z = sl.c.z + sl.right.z * off * sd;
    // (none in the hole round the roof's tower, nor on the roof)
    if (Math.hypot(x + 110, z) < 470) continue;
    const top = CLOUD_TOP + 50 + Math.pow(rnd(), 1.3) * 300;
    if (room(x, z, r, top) < 6) continue;
    place(kind, x, z, R, top);
  }
  // ---- Down in the hole round the roof's tower, the tall ones she dives at
  for (let tries = 0; tries < 300; tries++) {
    const a = Math.PI * (0.55 + rnd() * 0.9);
    const d = 300 + rnd() * 160;
    const x = -110 + Math.cos(a) * d;
    const z = Math.sin(a) * d * 1.2;
    if (x > ROOF.x0 - 70) continue;
    const R = 18 + rnd() * 14;
    const kind = pickKind();
    const top = -60 + rnd() * 110;
    if (room(x, z, R * REACH[kind], top) < 6) continue;
    place(kind, x, z, R, top);
    if (plans.filter((p) => Math.hypot(p.x + 110, p.z) < 480).length >= 6) break;
  }

  // ---- Build them
  for (const p of plans) {
    if (p.kind === 'slab' && p.banner < 0 && scrapes.some((sc) => Math.hypot(sc.at.x - p.x, sc.at.z - p.z) < 60)) continue;
    const H = p.top - GROUND_Y;
    const R = p.r / REACH[p.kind];
    const geo = towerGeometry(p.kind, H, R, rnd);
    const mat = glassMats[Math.floor(rnd() * glassMats.length)];
    // (one with a banner is turned square to the east, so the face it's on looks back at her coming)
    const yaw = p.banner >= 0 ? Math.PI / 2 : p.yaw;
    const m = new THREE.Mesh(geo.glass, mat);
    m.position.set(p.x, GROUND_Y, p.z);
    m.rotation.y = yaw;
    m.castShadow = true;
    group.add(m);
    if (geo.metal) {
      const mm = new THREE.Mesh(geo.metal, metalMat);
      mm.position.copy(m.position);
      mm.rotation.y = yaw;
      mm.castShadow = true;
      group.add(mm);
    }
    if (p.banner >= 0) {
      // Down the face that looks back east, at her coming (its own +z, turned east)
      const tex = bannerTexture(BANNERS[p.banner]);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(22, 44), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide }));
      const faceOut = towerFace(p.kind, R);
      ban.position.set(p.x + faceOut + 0.4, CRUISE_Y + 14 + rnd() * 18, p.z);
      ban.rotation.y = Math.PI / 2;
      group.add(ban);
    }
  }
  return {
    group,
    sea,
    puffs,
    scrapes,
    update(time: number): void {
      (sea.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    }
  };
}

/** How far a tower's face is out from its middle, on the side a banner goes (+z of its own, turned to face east). */
function towerFace(kind: TowerKind, R: number): number {
  switch (kind) {
    case 'slab':
      return R * 0.5;
    case 'blade':
      return R * 0.275;
    default:
      return R * 0.5;
  }
}

// =============================================================== what comes off a scrape

/**
 * Glass off a tower's face: big flat pieces, turning over and over as they
 * go, glinting, down into the cloud. Instanced; a fixed pool.
 */
export class ShardFall {
  readonly mesh: THREE.InstancedMesh;
  private p: { pos: THREE.Vector3; vel: THREE.Vector3; axis: THREE.Vector3; spin: number; ang: number; size: number; life: number }[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();

  constructor(scene: THREE.Object3D, count = 420) {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.6, 0, -0.5, -0.4, 0.05, 0.55, -0.3, -0.04, 0.1, -0.55, 0], 3));
    tri.setIndex([0, 1, 2, 1, 3, 2]);
    tri.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xcfe4f0, roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(tri, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.count = count;
    for (let i = 0; i < count; i++) {
      this.p.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), spin: 0, ang: 0, size: 0, life: 0 });
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    }
    scene.add(this.mesh);
  }

  spawn(at: THREE.Vector3, out: THREE.Vector3, carry: THREE.Vector3, n: number): void {
    for (let k = 0; k < n; k++) {
      const p = this.p[this.next];
      this.next = (this.next + 1) % this.p.length;
      p.pos.copy(at).add(_s.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3));
      p.vel.copy(out).multiplyScalar(4 + Math.random() * 12).addScaledVector(carry, 0.1 + Math.random() * 0.35);
      p.vel.y += Math.random() * 6 - 1;
      p.vel.x += (Math.random() - 0.5) * 6;
      p.vel.z += (Math.random() - 0.5) * 6;
      p.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      p.spin = 4 + Math.random() * 12;
      p.ang = Math.random() * 6;
      p.size = 0.35 + Math.pow(Math.random(), 2) * 1.6;
      p.life = 7;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.p.length; i++) {
      const p = this.p[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      // Falling, the air slowing the big flat things hard (they flutter down), turning over
      p.vel.y -= G * dt;
      p.vel.multiplyScalar(Math.exp(-dt * (0.9 + 0.4 / p.size)));
      p.pos.addScaledVector(p.vel, dt);
      p.ang += p.spin * dt;
      const k = p.life <= 0 || p.pos.y < CLOUD_TOP - 6 ? 0 : p.size;
      if (k === 0) p.life = 0;
      this.m.compose(p.pos, this.q.setFromAxisAngle(p.axis, p.ang), this.s.setScalar(k));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const _s = new THREE.Vector3();

/**
 * Sparks off a wingtip dragged along a tower: big enough to see from a
 * hundred metres back, white-hot going to orange, thrown off and falling.
 */
export class EmberStream {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;
  private n: number;

  constructor(scene: THREE.Object3D, count = 1400) {
    this.n = count;
    this.pos = new Float32Array(count * 3).fill(-99999);
    this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: true, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(at: THREE.Vector3, out: THREE.Vector3, back: THREE.Vector3, n: number): void {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      this.pos[i * 3] = at.x + (Math.random() - 0.5) * 0.6;
      this.pos[i * 3 + 1] = at.y + (Math.random() - 0.5) * 0.6;
      this.pos[i * 3 + 2] = at.z + (Math.random() - 0.5) * 0.6;
      const sp = 6 + Math.random() * 22;
      this.vel[i * 3] = out.x * sp * 0.6 + back.x * sp + (Math.random() - 0.5) * 10;
      this.vel[i * 3 + 1] = out.y * sp * 0.6 + back.y * sp + Math.random() * 9 - 2;
      this.vel[i * 3 + 2] = out.z * sp * 0.6 + back.z * sp + (Math.random() - 0.5) * 10;
      this.life[i] = 0.5 + Math.random() * 0.9;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= G * dt;
      const drag = Math.exp(-dt * 1.4);
      for (let a = 0; a < 3; a++) {
        this.vel[i * 3 + a] *= drag;
        this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
      }
      // White-hot, to orange, to a dull red, and out
      const t = Math.max(0, this.life[i]);
      const k = Math.min(1, t * 1.6);
      this.col[i * 3] = k * 1.0;
      this.col[i * 3 + 1] = k * (0.22 + 0.45 * Math.min(1, t * 1.1));
      this.col[i * 3 + 2] = k * (0.03 + 0.25 * Math.max(0, t - 0.9));
      if (this.life[i] <= 0) this.pos[i * 3 + 1] = -99999;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
