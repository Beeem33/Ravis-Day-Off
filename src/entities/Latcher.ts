import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mouth, paint, profiledTube, wetFlesh } from './AlienCreatures';

/**
 * Latcher — it waits on the underside of things and lets go when something
 * warm's under it. A plated back like a horseshoe crab's, eight hooked legs
 * to shut round a head with, and underneath the only part of it anyone sees
 * for long: a pale belly working like a bellows, and in the middle of that a
 * round mouth.
 *
 * Its own space: belly and mouth toward +Z (his face), the top of it +Y.
 */
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const MOUTH = { y: 0.02, r: 0.072 };
/** How far out the belly stands at (x, y). */
function bulge(x: number, y: number): number {
  const u = 1 - (x / 0.19) ** 2 - (y / 0.248) ** 2;
  return Math.sqrt(Math.max(0, u)) * 0.084;
}

let bellyGeo: THREE.BufferGeometry | null = null;
let backGeo: THREE.BufferGeometry | null = null;
let thighGeo: THREE.BufferGeometry | null = null;
let shinGeo: THREE.BufferGeometry | null = null;
let clawGeo: THREE.BufferGeometry | null = null;

function belly(): THREE.BufferGeometry {
  if (bellyGeo) return bellyGeo;
  bellyGeo = new THREE.SphereGeometry(0.2, 72, 44);
  const p = bellyGeo.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Longer than wide, flat; banded across, and folded in toward the mouth
    const y = v.y / 0.2;
    const band = Math.pow(Math.abs(Math.sin(y * 13)), 0.6);
    const front = Math.max(0, v.z / 0.2);
    const r = Math.hypot(v.x, v.y - 0.02);
    const pucker = Math.exp(-Math.pow((r - 0.092) * 26, 2)) * 0.017 * front;
    const a = Math.atan2(v.y - 0.02, v.x);
    const fold = 0.006 * Math.sin(a * 15) * front * Math.exp(-r * 6);
    v.set(v.x * 0.95, v.y * 1.24, v.z * (v.z > 0 ? 0.42 : 0.3));
    v.z += (band - 0.6) * 0.012 * front + pucker + fold;
    v.x *= 1 + (band - 0.5) * 0.03;
    // (gone in the middle of it: that's its mouth)
    if (front > 0) v.z -= 0.12 * (1 - smooth((r - MOUTH.r * 0.72) / (MOUTH.r * 0.4)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  bellyGeo.computeVertexNormals();
  paint(bellyGeo, (q, n, o) => {
    const band = Math.pow(Math.abs(Math.sin((q.y / 0.248) * 13)), 0.6);
    o.setRGB(0.86, 0.66, 0.6).lerp(new THREE.Color(0.5, 0.2, 0.28), (1 - band) * 0.75);
    o.lerp(new THREE.Color(0.18, 0.07, 0.1), smooth((0.2 - n.z) / 0.7) * 0.9);
    const r = Math.hypot(q.x, q.y - 0.02);
    o.lerp(new THREE.Color(0.75, 0.14, 0.2), Math.exp(-Math.pow((r - 0.07) * 22, 2)) * 0.8);
  });
  return bellyGeo;
}
function back(): THREE.BufferGeometry {
  if (backGeo) return backGeo;
  backGeo = new THREE.SphereGeometry(0.235, 72, 40, 0, Math.PI * 2, 0, Math.PI * 0.58);
  backGeo.rotateX(-Math.PI / 2);
  const p = backGeo.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const y = v.y / 0.235;
    // Plates across it, each lapping the next, a ridge down the middle, a skirt of points
    const plate = ((y * 4.2 + 9) % 1);
    const ridge = Math.exp(-Math.pow(v.x * 22, 2)) * 0.022;
    const a = Math.atan2(v.y, v.x);
    const edge = smooth((v.z + 0.075) / 0.05);
    v.set(v.x * (1.02 + edge * 0.06 * Math.abs(Math.sin(a * 9))), v.y * (1.22 + edge * 0.05 * Math.abs(Math.sin(a * 9))), v.z * 0.62 - plate * 0.012 - ridge - 0.01);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  backGeo.computeVertexNormals();
  paint(backGeo, (q, _n, o) => {
    const plate = (((q.y / 1.22 / 0.235) * 4.2 + 9) % 1);
    o.setRGB(0.2, 0.09, 0.12).lerp(new THREE.Color(0.46, 0.2, 0.16), plate * 0.8);
    o.multiplyScalar(0.75 + 0.4 * Math.abs(Math.sin(q.x * 40 + q.y * 23)));
  });
  return backGeo;
}
const limb = (len: number, r0: number, r1: number, bow: number): THREE.BufferGeometry => {
  const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, len * 0.5, -bow), new THREE.Vector3(0, len, 0)]);
  const g = profiledTube(c, 18, 11, (u, a) => (r0 + (r1 - r0) * u + 0.006 * Math.exp(-Math.pow((u - 0.94) * 14, 2)) + 0.004 * Math.exp(-u * 14)) * (1 + 0.12 * Math.cos(a * 3)));
  paint(g, (p, _n, o) => void o.setRGB(0.28, 0.11, 0.13).lerp(new THREE.Color(0.62, 0.34, 0.26), Math.abs(Math.sin((p.y / len) * 9)) * 0.55));
  return g;
};

interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  a: number;
}

interface Wound {
  g: THREE.Group;
  /** What's running out of it, and how far down it's got. */
  runs: { m: THREE.Mesh; len: number; k: number; v: number }[];
}

export class Latcher {
  readonly group = new THREE.Group();
  private legs: Leg[] = [];
  private belly: THREE.Mesh;
  private maw: THREE.Group;
  private wounds: Wound[] = [];
  private t = 0;
  /** 0 spread wide, falling .. 1 shut round him. */
  clutch = 0;
  /** 1 alive and at him .. 0 gone limp. */
  life = 1;
  /** Kicked back by a stab. */
  private jolt = 0;
  readonly woundMat = new THREE.MeshPhysicalMaterial({ color: 0x4a040c, emissive: 0x3a0206, emissiveIntensity: 0.35, roughness: 0.08, clearcoat: 1 });

  constructor() {
    const pale = wetFlesh(2, { clearcoat: 1, rough: 0.26 });
    pale.sheen = 0;
    const shell = wetFlesh(3, { clearcoat: 0.7, rough: 0.34 });
    shell.sheen = 0;
    this.belly = new THREE.Mesh(belly(), pale);
    this.group.add(this.belly, new THREE.Mesh(back(), shell));
    const m = mouth(MOUTH.r, 0.075, pale, { teeth: 16, lip: 0x8a1a28, inner: 0xc04a58 });
    m.group.position.set(0, MOUTH.y, 0.086);
    this.maw = m.flare;
    this.group.add(m.group);
    thighGeo ??= limb(0.17, 0.022, 0.015, 0.03);
    shinGeo ??= limb(0.2, 0.016, 0.008, 0.035);
    clawGeo ??= (() => {
      const parts: THREE.BufferGeometry[] = [];
      for (const s of [-1, 0, 1]) {
        const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(s * 0.012, 0.03, 0.006), new THREE.Vector3(s * 0.014, 0.055, 0.03)]);
        parts.push(profiledTube(c, 8, 7, (u) => 0.006 * (1 - u * 0.92)));
      }
      const g = mergeGeometries(parts, false)!;
      paint(g, (_p, _n, o) => void o.setRGB(0.1, 0.06, 0.05));
      return g;
    })();
    const jointGeo = new THREE.SphereGeometry(1, 14, 10);
    paint(jointGeo, (_p, _n, o) => void o.setRGB(0.4, 0.19, 0.17));
    for (let k = 0; k < 8; k++) {
      const side = k < 4 ? 1 : -1;
      const i = k % 4;
      const a = side > 0 ? 0.95 - i * 0.62 : Math.PI - 0.95 + i * 0.62;
      const hip = new THREE.Group();
      hip.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.2, 0);
      const knee = new THREE.Group();
      knee.position.y = 0.17;
      const claw = new THREE.Mesh(clawGeo, shell);
      claw.position.y = 0.198;
      const cap = new THREE.Mesh(jointGeo, shell);
      cap.scale.setScalar(0.0185);
      knee.add(cap);
      hip.add(new THREE.Mesh(thighGeo, shell), knee);
      knee.add(new THREE.Mesh(shinGeo, shell), claw);
      this.group.add(hip);
      this.legs.push({ hip, knee, a });
    }
    // The holes he puts in it: there, and shut, till he does. Torn at the edges, and running
    const slit = new THREE.SphereGeometry(1, 20, 12);
    const lips = new THREE.TorusGeometry(1, 0.3, 9, 26);
    const lp = lips.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < lp.count; i++) {
      const a = Math.atan2(lp.getY(i), lp.getX(i));
      const k = 1 + 0.16 * Math.sin(a * 7) + 0.1 * Math.sin(a * 13 + 1);
      lp.setXYZ(i, lp.getX(i) * k, lp.getY(i) * k, lp.getZ(i) * (1.2 + 0.5 * Math.sin(a * 5)));
    }
    lips.computeVertexNormals();
    const torn = new THREE.MeshPhysicalMaterial({ color: 0x9a2a34, roughness: 0.18, clearcoat: 1 });
    const run = new THREE.CylinderGeometry(0.0045, 0.0058, 1, 8, 6);
    run.translate(0, -0.5, 0);
    for (let k = 0; k < 9; k++) {
      const w = new THREE.Group();
      const a = k * 2.4 + 0.5;
      const r = 0.115 + (k % 3) * 0.018;
      const x = Math.cos(a) * r;
      const y = MOUTH.y + Math.sin(a) * r * 1.2;
      w.position.set(x, y, bulge(x, y) + 0.003);
      const hole = new THREE.Mesh(slit, this.woundMat);
      hole.scale.set(0.008, 0.021, 0.005);
      hole.rotation.z = a * 0.7;
      const lip = new THREE.Mesh(lips, torn);
      lip.scale.set(0.0095, 0.0225, 0.008);
      lip.rotation.z = a * 0.7;
      w.add(hole, lip);
      const runs: Wound['runs'] = [];
      for (let j = 0; j < 3; j++) {
        const m = new THREE.Mesh(run, this.woundMat);
        const rx = x + (j - 1) * 0.0075;
        m.position.set((j - 1) * 0.0075, -0.012 + (j % 2) * 0.006, 0.001);
        // (down over the curve of it)
        const len = 0.05 + ((k * 7 + j * 3) % 5) * 0.012;
        const y1 = Math.max(-0.235, y - len);
        const dz = bulge(rx, y1) - bulge(rx, y);
        m.rotation.x = Math.atan2(-dz, len);
        m.scale.set(1, 0.001, 0.6);
        w.add(m);
        runs.push({ m, len: Math.hypot(len, dz), k: 0, v: 0.6 + ((k + j) % 3) * 0.35 });
      }
      w.visible = false;
      this.group.add(w);
      this.wounds.push({ g: w, runs });
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** Where the next stab goes (its own space). */
  spot(k: number): THREE.Vector3 {
    return this.wounds[k % this.wounds.length].g.position;
  }
  stabbed(k: number): void {
    this.wounds[k % this.wounds.length].g.visible = true;
    this.jolt = 1;
  }

  update(dt: number): void {
    this.t += dt;
    this.jolt *= Math.exp(-dt * 7);
    const t = this.t;
    const L = this.life;
    this.legs.forEach((l, k) => {
      const c = this.clutch;
      const grope = Math.sin(t * (7 + (k % 3)) + k * 1.9) * 0.1 * L + Math.sin(t * 23 + k) * 0.05 * this.jolt;
      // Out from its side, then forward, past his face on either side and round the back of his head; dead, curled in on itself
      const reach = 0.5 + 0.72 * c;
      const bend = 0.35 - 0.05 * c;
      const dead = 1 - L;
      l.hip.rotation.set(0, 0, l.a - Math.PI / 2, 'ZXY');
      l.hip.rotateX((reach + grope) * L + 2.0 * dead);
      l.knee.rotation.set((bend + grope * 1.4) * L + 1.9 * dead, 0, 0);
    });
    for (const w of this.wounds) {
      if (!w.g.visible) continue;
      for (const r of w.runs) {
        r.k = Math.min(1, r.k + dt * r.v);
        r.m.scale.y = Math.max(0.001, r.len * (1 - (1 - r.k) * (1 - r.k)));
      }
    }
    // Breathing hard; its mouth working at the glass
    const breath = Math.sin(t * 5.2) * 0.5 + 0.5;
    this.belly.scale.set(1 + 0.03 * breath * L, 1 + 0.02 * breath * L, 1 + (0.16 * breath + this.jolt * 0.2) * L);
    const bite = Math.pow(0.5 + 0.5 * Math.sin(t * 8.5), 2);
    this.maw.scale.set(0.78 + 0.34 * bite * L, 0.78 + 0.34 * bite * L, 1 + 0.35 * bite * L);
  }
}

/**
 * What comes out of the hole behind the falls and has him by the ankle: the
 * end of it, in coils round his boot, suckered and hooked. (The length of
 * it back to the hole's a GrabTongue.)
 */
export class AnkleCoil {
  readonly group = new THREE.Group();
  private mat = wetFlesh(4, { clearcoat: 1, rough: 0.28 });
  private cuts: THREE.Mesh[] = [];
  private mesh: THREE.Mesh;

  constructor() {
    this.mat.sheen = 0;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 60; i++) {
      const u = i / 60;
      const a = u * Math.PI * 2 * 2.6 + 0.6;
      const r = 0.088 + 0.012 * Math.sin(a * 3) - (u > 0.9 ? (u - 0.9) * 0.12 : 0) + Math.max(0, 0.12 - u) * 1.2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0.1 - u * 0.24, Math.sin(a) * r * 1.12));
    }
    const c = new THREE.CatmullRomCurve3(pts);
    const g = profiledTube(c, 170, 14, (u, a) => 0.036 * (1 - Math.pow(u, 5) * 0.86) * (1 + 0.16 * Math.max(0, Math.sin(u * 170))) * (1 + 0.1 * Math.cos(a)));
    paint(g, (p, n, o) => {
      const inward = -(p.x * n.x + p.z * n.z) / Math.max(0.02, Math.hypot(p.x, p.z));
      o.setRGB(0.42, 0.1, 0.24).lerp(new THREE.Color(0.92, 0.6, 0.55), Math.max(0, inward));
      o.multiplyScalar(0.8 + 0.3 * Math.sin(p.x * 90 + p.y * 130));
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.group.add(this.mesh);
    // Hooks along it, into the boot
    const hook = new THREE.ConeGeometry(0.007, 0.034, 7);
    const bone = new THREE.MeshPhysicalMaterial({ color: 0xe0d2a8, roughness: 0.3, clearcoat: 0.8 });
    for (let k = 0; k < 15; k++) {
      const u = 0.12 + (k / 15) * 0.82;
      const at = c.getPointAt(u);
      const h = new THREE.Mesh(hook, bone);
      const inw = new THREE.Vector3(-at.x, 0, -at.z).normalize();
      h.position.copy(at).addScaledVector(inw, 0.03).add(new THREE.Vector3(0, k % 2 ? 0.02 : -0.02, 0));
      h.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), inw.add(new THREE.Vector3(0, k % 2 ? 0.5 : -0.5, 0)).normalize());
      this.group.add(h);
    }
    // The cut he's making in it, across the thick of it where it leaves for the hole
    const wound = new THREE.MeshPhysicalMaterial({ color: 0x5a0814, emissive: 0x3a0408, emissiveIntensity: 0.6, roughness: 0.08, clearcoat: 1 });
    for (let k = 0; k < 9; k++) {
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), wound);
      const at = c.getPointAt(0.035 + (k % 3) * 0.012);
      w.position.copy(at).add(new THREE.Vector3((k % 3) * 0.008 - 0.008, 0.026 - Math.floor(k / 3) * 0.012, 0.02));
      w.scale.set(0.24, 0.5, 1.15);
      w.visible = false;
      this.group.add(w);
      this.cuts.push(w);
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }
  /** How far through it he is, 0..1. */
  cut(k: number): void {
    this.cuts.forEach((w, i) => (w.visible = i < k * this.cuts.length));
  }
  squeeze(t: number): void {
    const s = 1 + 0.035 * Math.sin(t * 9);
    this.mesh.scale.set(s, 1, s);
  }
}
