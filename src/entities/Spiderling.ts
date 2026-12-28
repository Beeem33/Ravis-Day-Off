import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { chitinTexture } from './CrawlerHide';
import { ball, hide, once, spikes, sweep, type Spike } from './CreatureSkin';
import { egg, limb, ramp, smin, type Field } from './sculpt';

/**
 * What comes out of the big one's egg sacs: a spider the size of a cat, a
 * swollen glistening abdomen, a hard dark head with a cluster of red eyes,
 * eight long jointed legs. Fast, low to the ground, one good hit each. It
 * runs at him in a weaving line and jumps for him at the end.
 *
 * Dead, it's a ragdoll: its body and each leg their own bodies in the
 * physics, pinned at the hips, thrown and let fall.
 */

let shell: THREE.MeshStandardMaterial | null = null;
let eyeMat: THREE.MeshStandardMaterial | null = null;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const M = (x: number, y: number, z: number, rx = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z);
/** Where its eyes are: x (either side), y, z, how big. */
const EYES: [number, number, number, number][] = [
  [0.026, 0.062, 0.148, 0.0155],
  [0.054, 0.058, 0.128, 0.011],
  [0.014, 0.082, 0.128, 0.0075],
  [0.068, 0.07, 0.1, 0.0075]
];

/** Its body: abdomen, waist and head in one skin, a mark like a flame on its back, bristles; the fangs. (Built the once.) */
const bodyGeo = (): THREE.BufferGeometry =>
  once('spiderling-body', () => {
    const parts: [Field, number][] = [
      [egg(M(0, 0.05, -0.18, 0.1), 0.145, 0.128, 0.185), 0.03],
      [egg(M(0, 0.085, -0.13), 0.1, 0.1, 0.11), 0.04],
      [limb(V(0, 0.02, -0.06), V(0, 0.02, 0.02), 0.045, 0.05), 0.03],
      [egg(M(0, 0.022, 0.045), 0.085, 0.056, 0.09), 0.02],
      [egg(M(0, 0.035, 0.1), 0.062, 0.048, 0.06), 0.03],
      [limb(V(0, 0.04, -0.34), V(0, 0.035, -0.39), 0.022, 0.01), 0.02]
    ];
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) parts.push([limb(V(s * 0.04, 0, 0.09 - i * 0.05), V(s * 0.075, 0.002, 0.1 - i * 0.055), 0.024, 0.024), 0.014]);
      parts.push([limb(V(s * 0.026, 0.012, 0.13), V(s * 0.028, -0.022, 0.165), 0.023, 0.019), 0.012]);
      for (const [x, y, z, r] of EYES) parts.push([egg(M(s * x, y - 0.002, z - 0.005), r * 1.25, r * 1.2, r), 0.007]);
    }
    const f: Field = (x, y, z) => {
      let d = 1e3;
      for (const [g, k] of parts) d = smin(d, g(x, y, z), k);
      // (rolls across the back of it, tight as a drum between)
      return d + 0.004 * Math.pow(Math.max(0, Math.sin(z * 52)), 6) * ramp(0.04, 0.12, y) * (z < -0.05 ? 1 : 0);
    };
    const hideCol = new THREE.Color(0x5e1c26);
    const dark = new THREE.Color(0x160c10);
    const flame = new THREE.Color(0xe8a052);
    const skin = hide(f, [[-0.18, -0.12, -0.43], [0.18, 0.23, 0.23]], 0.0205, (x, y, z, n, c, crease) => {
      if (z < -0.045) {
        c.copy(hideCol).lerp(dark, 0.55 * ramp(0.1, 0.8, n.y)).lerp(new THREE.Color(0xb06a5c), 0.55 * ramp(0.2, 0.9, -n.y));
        const w = 0.052 * (0.35 + 0.65 * Math.abs(Math.sin(z * 26 + 0.6))) * ramp(-0.36, -0.28, z) * (1 - ramp(-0.1, -0.06, z));
        c.lerp(flame, (1 - ramp(w * 0.7, w + 0.008, Math.abs(x))) * ramp(0.35, 0.7, n.y) * (w > 0.004 ? 1 : 0));
      } else c.copy(dark).lerp(new THREE.Color(0x54362e), 0.35 + 0.4 * Math.max(0, -n.y) + 0.25 * crease * Math.max(0, Math.sin(Math.atan2(x, z - 0.04) * 6)));
    }, 0.02);
    const hair: Spike[] = [];
    for (let k = 0; k < 46; k++) {
      const a = k * 2.399;
      const ny = 1 - (1.2 * (k + 0.5)) / 46;
      const q = Math.sqrt(1 - ny * ny);
      const [nx, nz] = [Math.cos(a) * q, Math.sin(a) * q];
      hair.push({ at: [nx * 0.138, 0.055 + ny * 0.125, -0.18 + nz * 0.175], dir: [nx, ny + 0.1, nz - 0.6], len: 0.045 + (k % 3) * 0.008, r: 0.0021, root: 0x1a0e10, tip: 0x8a5a48 });
    }
    const fangs: Spike[] = [-1, 1].map((s) => ({ at: [s * 0.028, -0.026, 0.166], dir: [-s * 0.12, -1, 0.35], len: 0.062, r: 0.0085, root: 0x1a0e10, tip: 0xd8b48a, hook: 0.35, to: [0, -0.2, -1] }));
    return [skin, spikes(hair, 3), spikes(fangs, 6, 2)];
  });
const eyeGeo = (): THREE.BufferGeometry => once('spiderling-eyes', () => [-1, 1].flatMap((s) => EYES.map(([x, y, z, r]) => ball([s * (x + r * 0.1), y + r * 0.35, z + r * 0.45], r, [1, 1, 1], 0xffffff, 9, 7))));

/** A leg: the thigh up from its hip, the knee, the shin down to a point — one piece, bent at the angle it's carried at. */
const legGeo = (): THREE.BufferGeometry =>
  once('spiderling-leg', () => {
    const tint = (u: number, c: THREE.Color): void => void c.setHex(0x1c1012).lerp(new THREE.Color(0x9a5a3e), 0.8 * Math.pow(Math.max(0, Math.sin(u * 13 + 0.4)), 5));
    const thigh = sweep([[0, 0, 0], [0, 0.12, 0.006], [0, 0.222, 0]], 8, 6, (u) => 0.013 + 0.009 * Math.sin(ramp(0, 0.9, u) * Math.PI) - 0.002 * u + 0.004 * ramp(0.88, 1, u), (u, _a, c) => tint(u, c));
    const shin = sweep([[0, 0.006, 0], [0, -0.1, 0.008], [0, -0.3, 0]], 9, 6, (u) => 0.0155 * Math.pow(1 - u, 0.6) + 0.0022 + 0.003 * Math.exp(-Math.pow((u - 0.52) / 0.05, 2)), (u, _a, c) => tint(u * 1.2 + 0.1, c));
    const hair: Spike[] = [];
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4;
      const r = 0.012 * Math.pow(1 - (0.03 + k * 0.032) / 0.3, 0.6);
      hair.push({ at: [Math.cos(a) * r, -0.03 - k * 0.032, 0.006 + Math.sin(a) * r], dir: [Math.cos(a), -0.6, Math.sin(a)], len: 0.034, r: 0.0018, root: 0x1a0e10, tip: 0x8a5a48 });
    }
    const low = [shin, spikes(hair, 3)];
    for (const g of low) {
      g.rotateX(-1.45);
      g.translate(0, 0.22, 0);
    }
    return [thigh, ...low];
  });

export class Spiderling {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  /** Hip pivots, each a thigh and a shin under it. */
  readonly legs: { hip: THREE.Group; knee: THREE.Group; side: number; k: number }[] = [];
  readonly hitbox: THREE.Mesh;
  alive = true;
  hp = 1;
  /** 'hatch': tumbling out of its sac (`vel` carries it); 'run'; 'leap'; 'dead'. */
  state: 'hatch' | 'run' | 'leap' | 'dead' = 'hatch';
  stateT = 0;
  readonly vel = new THREE.Vector3();
  yaw = 0;
  bit = false;
  private ph = Math.random() * 6;
  readonly weave = (Math.random() - 0.5) * 2;
  ragdoll: SpiderlingRagdoll | null = null;

  constructor() {
    if (!shell) {
      const t = chitinTexture();
      shell = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.map, bumpMap: t.bump, bumpScale: 1.2, roughness: 0.3, metalness: 0.06 });
      eyeMat = new THREE.MeshStandardMaterial({ color: 0x2a0404, roughness: 0.05, metalness: 0.1, emissive: 0xff2408, emissiveIntensity: 0.28 });
    }
    this.group.add(this.body);
    this.body.position.y = 0.2;
    this.body.add(new THREE.Mesh(bodyGeo(), shell), new THREE.Mesh(eyeGeo(), eyeMat!));
    // Eight legs: up and out from the hip, a knee high, the shin down to the ground
    for (let k = 0; k < 8; k++) {
      const side = k < 4 ? -1 : 1;
      const i = k % 4;
      const hip = new THREE.Group();
      hip.position.set(side * 0.06, 0.0, 0.1 - i * 0.055);
      hip.rotation.y = side * (Math.PI / 2) + (1.5 - i) * 0.45 * -side;
      this.body.add(hip);
      const thigh = new THREE.Group();
      thigh.rotation.x = 1.0;
      hip.add(thigh);
      thigh.add(new THREE.Mesh(legGeo(), shell));
      this.legs.push({ hip, knee: thigh, side, k: i });
    }
    this.hitbox = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitbox.position.y = 0.2;
    this.hitbox.userData.spider = this;
    this.group.add(this.hitbox);
    this.group.scale.setScalar(1.25);
  }

  /** The legs scuttling at `speed`; the body bobbing. */
  animate(dt: number, speed: number): void {
    if (this.ragdoll) return;
    this.ph += dt * (6 + speed * 3.2);
    const run = Math.min(1, speed / 4);
    this.legs.forEach((l, i) => {
      const off = (i % 2 === 0 ? 0 : Math.PI) + l.k * 0.8;
      const s = Math.sin(this.ph + off);
      l.knee.rotation.x = 1.0 - Math.max(0, s) * 0.5 * run;
      l.hip.rotation.z = Math.cos(this.ph + off) * 0.35 * run * l.side;
    });
    this.body.position.y = 0.2 + Math.abs(Math.sin(this.ph * 2)) * 0.02 * run;
    this.body.rotation.z = Math.sin(this.ph) * 0.05 * run;
  }
}

/**
 * A dead spiderling, limp: the body a ball, each leg a thin box pinned to it
 * at the hip; thrown and let fall on the level's ground.
 */
export class SpiderlingRagdoll {
  private core: CANNON.Body;
  private parts: { body: CANNON.Body; hip: THREE.Group }[] = [];
  private bodies: CANNON.Body[] = [];
  private cons: CANNON.Constraint[] = [];
  private t = 0;
  done = false;
  onRest: ((at: THREE.Vector3) => void) | null = null;
  private rested = false;

  constructor(
    private world: CANNON.World,
    private s: Spiderling,
    vel: THREE.Vector3
  ) {
    s.ragdoll = this;
    s.group.updateMatrixWorld(true);
    const sc = s.group.scale.x;
    const at = s.body.getWorldPosition(new THREE.Vector3());
    const q = s.body.getWorldQuaternion(new THREE.Quaternion());
    const make = (shape: CANNON.Shape, mass: number, p: THREE.Vector3, qq: THREE.Quaternion): CANNON.Body => {
      const b = new CANNON.Body({ mass, shape, linearDamping: 0.05, angularDamping: 0.08 });
      b.position.set(p.x, p.y, p.z);
      b.quaternion.set(qq.x, qq.y, qq.z, qq.w);
      b.collisionFilterGroup = 2;
      b.collisionFilterMask = 1;
      b.velocity.set(vel.x + (Math.random() - 0.5) * 2, vel.y + Math.random() * 1.5, vel.z + (Math.random() - 0.5) * 2);
      b.angularVelocity.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22);
      this.world.addBody(b);
      this.bodies.push(b);
      return b;
    };
    this.core = make(new CANNON.Sphere(0.15 * sc), 2, at, q);
    for (const l of s.legs) {
      const hipW = l.hip.getWorldPosition(new THREE.Vector3());
      const hq = l.hip.getWorldQuaternion(new THREE.Quaternion());
      const mid = hipW.clone().add(new THREE.Vector3(0, 0.0, 0.18 * sc).applyQuaternion(hq));
      const b = make(new CANNON.Box(new CANNON.Vec3(0.012 * sc, 0.012 * sc, 0.2 * sc)), 0.15, mid, hq);
      const w = new CANNON.Vec3(hipW.x, hipW.y, hipW.z);
      const c = new CANNON.PointToPointConstraint(this.core, this.core.pointToLocalFrame(w), b, b.pointToLocalFrame(w), 1e5);
      this.world.addConstraint(c);
      this.cons.push(c);
      this.parts.push({ body: b, hip: l.hip });
    }
    // The legs let go of their stride: each straight out along its body
    for (const l of s.legs) {
      l.knee.rotation.set(Math.PI / 2, 0, 0);
      l.hip.rotation.z = 0;
    }
  }

  update(dt: number): void {
    if (this.done) return;
    this.t += dt;
    const s = this.s;
    const cq = new THREE.Quaternion(this.core.quaternion.x, this.core.quaternion.y, this.core.quaternion.z, this.core.quaternion.w);
    const cp = new THREE.Vector3(this.core.position.x, this.core.position.y, this.core.position.z);
    // The group's frame where the body is (its y offset and scale taken off)
    s.group.quaternion.copy(cq);
    s.group.position.copy(cp).sub(new THREE.Vector3(0, s.body.position.y * s.group.scale.x, 0).applyQuaternion(cq));
    s.body.rotation.set(0, 0, 0);
    const inv = cq.clone().invert();
    for (const p of this.parts) {
      const bq = new THREE.Quaternion(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w);
      p.hip.quaternion.copy(inv.clone().multiply(bq));
    }
    const still = this.core.velocity.length() < 0.2 && this.t > 0.5;
    if (!this.rested && (still || this.t > 2.5)) {
      this.rested = true;
      this.onRest?.(cp.clone());
    }
    if ((still && this.t > 2) || this.t > 8) this.dispose();
  }

  dispose(): void {
    if (this.done) return;
    this.done = true;
    for (const c of this.cons) this.world.removeConstraint(c);
    for (const b of this.bodies) this.world.removeBody(b);
  }
}
