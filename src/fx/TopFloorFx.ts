import * as THREE from 'three';
import { glow, noiseTex } from './GalleryBits';
import { glowTexture } from '../environment/Level18Roof';
import { tex } from '../environment/GalleryKit';
import { sinking, type Part } from '../environment/BreakKit';

/**
 * What the helicopter leaves behind it on the top floor: the smoke down the
 * whole length of each rocket's flight, from the pod it came out of to
 * whatever it hit, hanging there; and the holes its gun puts through a wall,
 * with the morning coming in at them.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------ rockets' smoke

const FLIGHTS = 20;
const SEG = 44;

interface Flight {
  a: THREE.Vector3;
  b: THREE.Vector3;
  t0: number;
  /** When it got there (−1: it hasn't yet). */
  t1: number;
  rocket: number;
}

export class RocketTrails {
  readonly group = new THREE.Group();
  private readonly list: Flight[] = [];
  private readonly mesh: THREE.Mesh;
  private readonly at: Record<'aA' | 'aB', THREE.InstancedBufferAttribute>;
  private readonly u = { uT: { value: 0 }, uN: { value: noiseTex() }, uTint: { value: new THREE.Color(0.66, 0.56, 0.49) } };
  private readonly lights: THREE.Sprite[] = [];
  private readonly flares: { s: THREE.Sprite; t: number }[] = [];

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= SEG; i++) pos.push(-1, i / SEG, 0, 1, i / SEG, 0);
    for (let i = 0; i < SEG; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.at = { aA: new THREE.InstancedBufferAttribute(new Float32Array(FLIGHTS * 4), 4), aB: new THREE.InstancedBufferAttribute(new Float32Array(FLIGHTS * 4), 4) };
    for (const [n, a] of Object.entries(this.at)) {
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(n, a);
    }
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, glow(
      this.u,
      /* glsl */ `
      attribute vec4 aA; attribute vec4 aB;
      uniform float uT;
      varying vec4 vS; varying float vAge;
      void main() {
        vec3 dir = aB.xyz - aA.xyz;
        float len = max(length(dir), 0.001);
        float d = position.y * len;
        vec3 p = aA.xyz + dir * position.y;
        // (how long ago it went by there)
        float age = max(0.0, uT - mix(aA.w, aB.w, position.y));
        float w = 0.12 + 0.6 * (1.0 - exp(-age * 1.5));
        // It wanders off the line it was laid along, up and to the side, the longer it hangs
        float q = aA.w * 7.3;
        float lift = age * 0.2 + min(age, 2.5) * (0.13 * sin(d * 1.15 + q) + 0.08 * sin(d * 2.9 - q * 1.7 + age));
        p.y += lift;
        vec3 side = normalize(cross(dir / len, normalize(cameraPosition - p)) + vec3(0.0, 1e-4, 0.0));
        p += side * position.x * w * (1.0 + 0.3 * sin(d * 2.1 + q * 3.0));
        vS = vec4(position.x, d, w, len); vAge = age;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
      /* glsl */ `
      uniform float uT; uniform sampler2D uN; uniform vec3 uTint;
      varying vec4 vS; varying float vAge;
      void main() {
        float y = vS.x * vS.z;
        float n = texture2D(uN, vec2(vS.y * 0.17 - vAge * 0.05, y * 0.34 + vS.y * 0.03)).r;
        float m = texture2D(uN, vec2(vS.y * 0.46 + 0.4 + y * 0.2, y * 0.9 - vS.y * 0.09 + vAge * 0.06)).r;
        // Round in section, in billows; coming apart into puffs of it, and those to nothing. No end to it that's cut off square
        float r = 1.0 - vS.x * vS.x;
        float ends = smoothstep(0.0, 0.7, vS.y + 0.3 * n) * mix(1.0, smoothstep(0.0, 1.6, vS.w - vS.y + 0.5 * n - 0.25), smoothstep(0.05, 0.4, vAge));
        float shape = r * (0.45 + 0.6 * n + 0.5 * m) * ends;
        float gone = 0.1 + 0.3 * vAge;
        float a = smoothstep(gone, gone + 0.5, shape) * smoothstep(2.7, 0.9, vAge) * 0.85;
        vec3 c = uTint * (0.55 + 0.7 * n + 0.35 * m + 0.2 * vS.x);
        c = mix(c, vec3(3.0, 1.5, 0.5), exp(-vAge * 16.0));
        gl_FragColor = vec4(c, clamp(a, 0.0, 0.9));
      }`,
      false
    ));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.group.add(this.mesh);
    // The light of the motor itself
    const m = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb060, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(m);
      s.position.set(0, -400, 0);
      s.scale.setScalar(2.6);
      this.lights.push(s);
      this.group.add(s);
    }
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(m.clone());
      s.position.set(0, -400, 0);
      this.flares.push({ s, t: 1 });
      this.group.add(s);
    }
  }

  /** The whole pod lit up as one goes. */
  flare(at: THREE.Vector3): void {
    const f = this.flares.reduce((a, b) => (b.t > a.t ? b : a));
    f.t = 0;
    f.s.position.copy(at);
  }

  start(rocket: number, at: THREE.Vector3): void {
    if (this.list.length >= FLIGHTS) this.list.shift();
    this.list.push({ a: at.clone(), b: at.clone(), t0: this.u.uT.value, t1: -1, rocket });
  }
  private flight(rocket: number): Flight | undefined {
    return this.list.find((f) => f.rocket === rocket && f.t1 < 0);
  }
  move(rocket: number, at: THREE.Vector3): void {
    this.flight(rocket)?.b.copy(at);
  }
  stop(rocket: number, at: THREE.Vector3): void {
    const f = this.flight(rocket);
    if (!f) return;
    f.b.copy(at);
    f.t1 = this.u.uT.value;
  }

  update(dt: number): void {
    const t = (this.u.uT.value += dt);
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].t1 >= 0 && t - this.list[i].t1 > 3.4) this.list.splice(i, 1);
    let lit = 0;
    this.list.forEach((f, i) => {
      this.at.aA.setXYZW(i, f.a.x, f.a.y, f.a.z, f.t0);
      this.at.aB.setXYZW(i, f.b.x, f.b.y, f.b.z, f.t1 < 0 ? t : f.t1);
      if (f.t1 < 0 && lit < this.lights.length) {
        const s = this.lights[lit++];
        s.position.copy(f.b);
        s.scale.setScalar(2.2 + Math.random() * 1.1);
      }
    });
    for (; lit < this.lights.length; lit++) this.lights[lit].position.y = -400;
    for (const f of this.flares) {
      f.t += dt * 4.2;
      if (f.t >= 1) f.s.position.y = -400;
      f.s.scale.setScalar(3.2 + 4.4 * f.t);
      f.s.material.opacity = Math.max(0, 1 - f.t);
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.list.length;
    this.at.aA.needsUpdate = this.at.aB.needsUpdate = true;
  }
}

// ------------------------------------------------------- holes through a wall

function holeSheet(through: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  let q = 7;
  const r = (): number => ((q = (q * 16807) % 2147483647) - 1) / 2147483646;
  const blob = (rad: number, rough: number, fill: string): void => {
    g.fillStyle = fill;
    g.beginPath();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const d = rad * (1 - rough / 2 + r() * rough);
      g.lineTo(64 + Math.cos(a) * d, 64 + Math.sin(a) * d);
    }
    g.fill();
  };
  g.strokeStyle = 'rgba(38,32,26,0.75)';
  for (let i = 0; i < 9; i++) {
    let a = r() * 6.28;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(64, 64);
    for (let d = 14; d < 34 + r() * 26; d += 8) {
      a += (r() - 0.5) * 0.4;
      g.lineTo(64 + Math.cos(a) * d, 64 + Math.sin(a) * d);
    }
    g.stroke();
  }
  blob(38, 0.5, 'rgba(206,198,182,0.95)');
  blob(27, 0.5, '#7d746a');
  blob(19, 0.45, '#1c1511');
  if (through) {
    blob(14, 0.4, '#ffdcae');
    blob(9, 0.4, '#fff6e4');
  }
  return tex(c);
}

interface Hole {
  at: THREE.Vector3;
  part: Part | null;
  /** Whether there's light to be seen coming in at it; and which way: the way the round came. */
  shaft: boolean;
  dir: THREE.Vector3;
}

/** The holes: bright ones, in a wall with the day behind it (the light comes in at them); and dark ones, where the same rounds ended up. */
export class WallHoles {
  readonly group = new THREE.Group();
  readonly list: (Hole | null)[];
  private readonly thru: THREE.InstancedMesh;
  private readonly pock: THREE.InstancedMesh;
  private n = 0;
  private k = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();

  /** (more of them than its gun has time to make: one never goes so another can come) */
  constructor(readonly max = 900) {
    this.list = Array.from({ length: max }, () => null);
    const plane = new THREE.PlaneGeometry(1, 1);
    const make = (through: boolean): THREE.InstancedMesh => {
      const mat = through
        ? new THREE.MeshBasicMaterial({ map: holeSheet(true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ map: holeSheet(false), transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide });
      const im = new THREE.InstancedMesh(plane, mat, max);
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.m.makeScale(0, 0, 0).setPosition(0, -300, 0);
      for (let i = 0; i < max; i++) im.setMatrixAt(i, this.m);
      im.renderOrder = 2;
      this.group.add(im);
      return im;
    };
    this.thru = make(true);
    this.pock = make(false);
    this.thru.count = this.pock.count = 0;
    // (they go down with the wall they're in)
    for (const im of [this.thru, this.pock]) sinking(im.material as THREE.Material);
  }

  private set(im: THREE.InstancedMesh, i: number, at: THREE.Vector3, ry: number, s: number): void {
    this.q.setFromEuler(new THREE.Euler(0, ry, Math.random() * 6.28, 'YXZ'));
    this.m.compose(at, this.q, V(s, s, s));
    im.setMatrixAt(i, this.m);
    im.instanceMatrix.needsUpdate = true;
  }

  /** Right through, there: seen from the room (+X). `part`: the bit of wall it's in. */
  through(at: THREE.Vector3, part: Part | null, dir: THREE.Vector3): void {
    const i = this.n++ % this.max;
    // (light in at one in three, and not two of them side by side)
    const shaft = !this.list.some((h) => h?.shaft && h.at.distanceToSquared(at) < 0.12) && Math.random() < 0.4;
    this.list[i] = { at: at.clone(), part, shaft, dir: dir.clone().normalize() };
    this.set(this.thru, i, at, Math.PI / 2, 0.13 + Math.random() * 0.13);
    this.thru.count = Math.min(this.n, this.max);
  }
  /** And into the wall behind that. */
  into(at: THREE.Vector3, part: Part | null): void {
    const i = this.k++ % this.max;
    this.behindIt[i] = part;
    this.set(this.pock, i, at, -Math.PI / 2, 0.14 + Math.random() * 0.16);
    this.pock.count = Math.min(this.k, this.max);
  }
  /** What each of those is in. */
  private readonly behindIt: (Part | null)[] = [];
  /** Everything this side of there's gone: `s` along the building. */
  behind(s: number): void {
    const m = this.m.makeScale(0, 0, 0).setPosition(0, -300, 0);
    for (let i = 0; i < Math.max(this.thru.count, this.pock.count); i++) {
      const h = this.list[i];
      if (h && -h.at.z < s) {
        this.list[i] = null;
        this.thru.setMatrixAt(i, m);
        this.thru.instanceMatrix.needsUpdate = true;
      }
      const e = this.pock.instanceMatrix.array;
      if (e[i * 16 + 13] > -100 && -e[i * 16 + 14] < s) {
        this.pock.setMatrixAt(i, m);
        this.pock.instanceMatrix.needsUpdate = true;
      }
    }
  }
  /** That bit of the wall's gone, and the holes in it. */
  gone(p: Part): void {
    if (p.kind.o.fall !== 'wall') return;
    this.behindIt.forEach((q, i) => {
      if (q !== p) return;
      this.behindIt[i] = null;
      this.m.makeScale(0, 0, 0).setPosition(0, -300, 0);
      this.pock.setMatrixAt(i, this.m);
      this.pock.instanceMatrix.needsUpdate = true;
    });
    this.list.forEach((h, i) => {
      if (!h || h.part !== p) return;
      this.list[i] = null;
      this.m.makeScale(0, 0, 0).setPosition(0, -300, 0);
      this.thru.setMatrixAt(i, this.m);
      this.thru.instanceMatrix.needsUpdate = true;
    });
  }
}
