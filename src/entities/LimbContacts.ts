import * as THREE from 'three';
import * as CANNON from 'cannon-es';

/**
 * A ragdoll's limbs kept out of each other. The bodies cannon knows about
 * don't collide among themselves (their boxes overlap at every joint, which
 * locks the knees and elbows), so this is done apart from it, for the pairs
 * that aren't joined: one leg and the other, the forearms and everything
 * they can fall across. Each limb is a capsule as it is DRAWN — the model's
 * shoulders are a hand's breadth inside the rig's — worked out from the
 * bodies the way HitmanVisual works its bones out, and where two of them
 * meet a contact goes into the solver along with the joints.
 */

/** Where the model's joints are, stood at rest (its left; the right mirrors it). */
const REST = {
  hip: [0.089, 0.896, 0.004],
  knee: [0.098, 0.488, 0.008],
  ankle: [0.098, 0.098, 0.009],
  toe: [0.098, 0.03, -0.13],
  shoulder: [0.174, 1.399, 0.005],
  elbow: [0.238, 1.116, 0.006],
  fingers: [0.258, 0.72, -0.02]
} as const;
/** The middle of the rig's pelvis (its body's centre), stood at rest. */
const PELVIS = new THREE.Vector3(0, 0.96, 0);
const HIPS = new THREE.Vector3(0, 0.896, 0.006);
const SPINE = new THREE.Vector3(0, 1.022, 0.004);
const CHEST = new THREE.Vector3(0, 1.158, 0.004);

type Seg = 'thigh' | 'shin' | 'foot' | 'arm' | 'fore';
type Part = `${Seg}${'L' | 'R'}` | 'chestL' | 'chestR' | 'bellyL' | 'bellyR' | 'skull';
/** How thick each is drawn (m). */
const RADIUS: Record<string, number> = { thigh: 0.083, shin: 0.066, foot: 0.045, arm: 0.05, fore: 0.043, chest: 0.115, belly: 0.11, skull: 0.11 };
const radiusOf = (p: Part): number => RADIUS[p.replace(/[LR]$/, '')];
const BODY: Record<string, string> = { thigh: 'leg', shin: 'shin', foot: 'shin', arm: 'arm', fore: 'fore' };
const bodyOf = (p: Part): string => {
  if (p.startsWith('chest')) return 'torso';
  if (p.startsWith('belly')) return 'pelvis';
  if (p === 'skull') return 'head';
  return BODY[p.slice(0, -1)] + p.slice(-1);
};

/** What can meet what. The first of each is one body, the second another it isn't joined to (or, an upper arm and the ribs, only its elbow end). */
const PAIRS: [Part[], Part[]][] = [
  [['thighL'], ['thighR']],
  [['thighL'], ['shinR', 'footR']],
  [['thighR'], ['shinL', 'footL']],
  [['shinL', 'footL'], ['shinR', 'footR']],
  [['foreL'], ['foreR']],
  [['foreL'], ['armR']],
  [['foreR'], ['armL']]
];
for (const s of ['L', 'R'] as const) {
  PAIRS.push(
    [[`fore${s}`], ['chestL', 'chestR']],
    [[`fore${s}`], ['bellyL', 'bellyR']],
    [[`fore${s}`], ['skull']],
    [[`fore${s}`], ['thighL']],
    [[`fore${s}`], ['thighR']],
    [[`fore${s}`], ['shinL']],
    [[`fore${s}`], ['shinR']],
    [[`arm${s}`], [`chest${s}`]]
  );
}

const _v = new THREE.Vector3();
const _spineQ = new THREE.Quaternion();
const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _r = new THREE.Vector3();

/** The nearest points of two segments. */
function nearest(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3, pa: THREE.Vector3, pb: THREE.Vector3): number {
  _d1.subVectors(a1, a0);
  _d2.subVectors(b1, b0);
  _r.subVectors(a0, b0);
  const a = Math.max(1e-8, _d1.lengthSq());
  const e = Math.max(1e-8, _d2.lengthSq());
  const f = _d2.dot(_r);
  const c = _d1.dot(_r);
  const b = _d1.dot(_d2);
  const den = a * e - b * b;
  const clamp = THREE.MathUtils.clamp;
  // (side by side, anywhere along them is as near: the middle, rather than flicking end to end)
  let s = den > 1e-5 * a * e ? clamp((b * f - c * e) / den, 0, 1) : 0.5;
  let t = (b * s + f) / e;
  if (t < 0 || t > 1) {
    t = clamp(t, 0, 1);
    s = clamp((b * t - c) / a, 0, 1);
  }
  pa.copy(a0).addScaledVector(_d1, s);
  pb.copy(b0).addScaledVector(_d2, t);
  return pa.distanceTo(pb);
}

/** Every limb of one ragdoll as it's drawn, worked out once a step for all its contacts. */
class DrawnLimbs {
  readonly at = new Map<Part, [THREE.Vector3, THREE.Vector3]>();
  /** Limbs that have come off him: no longer where the bones would say. */
  readonly loose = new Set<string>();
  private step = -1;
  private pos = new Map<string, THREE.Vector3>();
  private quat = new Map<string, THREE.Quaternion>();

  constructor(private bodies: ReadonlyMap<string, CANNON.Body>) {
    for (const n of bodies.keys()) {
      this.pos.set(n, new THREE.Vector3());
      this.quat.set(n, new THREE.Quaternion());
    }
    for (const s of ['L', 'R'] as const) {
      for (const k of ['thigh', 'shin', 'foot', 'arm', 'fore', 'chest', 'belly'] as const) this.at.set(`${k}${s}`, [new THREE.Vector3(), new THREE.Vector3()]);
    }
    this.at.set('skull', [new THREE.Vector3(), new THREE.Vector3()]);
  }

  refresh(step: number): void {
    if (step === this.step) return;
    this.step = step;
    for (const [n, b] of this.bodies) {
      this.pos.get(n)!.set(b.position.x, b.position.y, b.position.z);
      this.quat.get(n)!.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    }
    const qP = this.quat.get('pelvis')!;
    const qT = this.quat.get('torso')!;
    const hips = _hips.copy(HIPS).sub(PELVIS).applyQuaternion(qP).add(this.pos.get('pelvis')!);
    _spineQ.slerpQuaternions(qP, qT, 0.5);
    const chest = _chest.copy(hips).add(_v.subVectors(SPINE, HIPS).applyQuaternion(qP)).add(_v.subVectors(CHEST, SPINE).applyQuaternion(_spineQ));
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? -1 : 1;
      const off = (to: readonly number[], from: readonly number[] | THREE.Vector3, q: THREE.Quaternion): THREE.Vector3 => {
        const f = from instanceof THREE.Vector3 ? [from.x, from.y, from.z] : [from[0] * sx, from[1], from[2]];
        return _v.set(to[0] * sx - f[0], to[1] - f[1], to[2] - f[2]).applyQuaternion(q);
      };
      const [t0, t1] = this.at.get(`thigh${s}`)!;
      t0.copy(hips).add(off(REST.hip, HIPS, qP));
      t1.copy(t0).add(off(REST.knee, REST.hip, this.quat.get(`leg${s}`)!));
      const [s0, s1] = this.at.get(`shin${s}`)!;
      const qS = this.quat.get(`shin${s}`)!;
      s0.copy(t1);
      s1.copy(s0).add(off(REST.ankle, REST.knee, qS));
      const [f0, f1] = this.at.get(`foot${s}`)!;
      f0.copy(s1);
      f1.copy(s1).add(off(REST.toe, REST.ankle, qS));
      const [a0, a1] = this.at.get(`arm${s}`)!;
      a0.copy(chest).add(off(REST.shoulder, CHEST, qT));
      a1.copy(a0).add(off(REST.elbow, REST.shoulder, this.quat.get(`arm${s}`)!));
      const [e0, e1] = this.at.get(`fore${s}`)!;
      e0.copy(a1);
      e1.copy(e0).add(off(REST.fingers, REST.elbow, this.quat.get(`fore${s}`)!));
      // (its elbow half: the rest of an upper arm is in his armpit whatever he does)
      a0.lerp(a1, 0.6);
      const [c0, c1] = this.at.get(`chest${s}`)!;
      c0.copy(chest).add(_v.set(0.07 * sx, -0.02, 0).applyQuaternion(qT));
      c1.copy(chest).add(_v.set(0.07 * sx, 0.2, 0).applyQuaternion(qT));
      const [b0, b1] = this.at.get(`belly${s}`)!;
      b0.copy(hips).add(_v.set(0.06 * sx, 0, 0).applyQuaternion(qP));
      b1.copy(hips).add(_v.set(0.06 * sx, 0.12, 0).applyQuaternion(qP));
    }
    const [k0, k1] = this.at.get('skull')!;
    k0.copy(this.pos.get('head')!);
    k1.copy(k0).addScaledVector(_v.set(0, 1, 0).applyQuaternion(this.quat.get('head')!), 0.04);
    this.loose.clear();
    for (const s of ['L', 'R'] as const) {
      for (const [part, body] of [['thigh', 'leg'], ['shin', 'shin'], ['fore', 'fore']] as const) {
        const [p0, p1] = this.at.get(`${part}${s}`)!;
        if (_v.lerpVectors(p0, p1, 0.5).distanceTo(this.pos.get(`${body}${s}`)!) > 0.4) this.loose.add(`${body}${s}`);
      }
    }
  }
}
const _hips = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _ba = new THREE.Vector3();
const _bb = new THREE.Vector3();

/** One pair of limbs that may not pass through each other. */
export class LimbContact extends CANNON.Constraint {
  private eq: CANNON.ContactEquation;
  /** How far into each other they were as he died (hands clutched to a wound): let out gradually, not fired apart. */
  private slack = -1;
  private ra = 0;
  private rb = 0;

  constructor(
    private limbs: DrawnLimbs,
    private a: Part[],
    private b: Part[],
    A: CANNON.Body,
    B: CANNON.Body
  ) {
    super(A, B, { collideConnected: true, wakeUpBodies: false });
    this.eq = new CANNON.ContactEquation(A, B, 4e3);
    this.eq.enabled = false;
    this.equations.push(this.eq);
  }

  update(): void {
    const eq = this.eq;
    const A = this.bodyA;
    const B = this.bodyB;
    eq.enabled = false;
    // (at rest: nothing to work out, and nothing for the solver)
    if (A.sleepState === CANNON.Body.SLEEPING && B.sleepState === CANNON.Body.SLEEPING) return;
    const world = A.world;
    if (!world) return;
    const L = this.limbs;
    L.refresh(world.stepnumber);
    if (L.loose.has(bodyOf(this.a[0])) || L.loose.has(bodyOf(this.b[0]))) return;
    let deep = 0;
    for (const pa of this.a) {
      const [a0, a1] = L.at.get(pa)!;
      for (const pb of this.b) {
        const [b0, b1] = L.at.get(pb)!;
        const over = radiusOf(pa) + radiusOf(pb) - nearest(a0, a1, b0, b1, _pa, _pb);
        if (over > deep) {
          deep = over;
          _ba.copy(_pa);
          _bb.copy(_pb);
          eq.ni.set(_pb.x - _pa.x, _pb.y - _pa.y, _pb.z - _pa.z);
          this.ra = radiusOf(pa);
          this.rb = radiusOf(pb);
        }
      }
    }
    if (this.slack < 0) this.slack = deep;
    else this.slack = Math.max(0, this.slack - world.dt * 0.25);
    if (deep - this.slack <= 0) return;
    const n = eq.ni;
    // (dead centre through each other: apart whichever way they were made)
    if (n.lengthSquared() < 1e-8) n.set(0, 1, 0);
    n.normalize();
    const ra = this.ra - this.slack * 0.5;
    const rb = this.rb - this.slack * 0.5;
    eq.ri.set(_ba.x + n.x * ra - A.position.x, _ba.y + n.y * ra - A.position.y, _ba.z + n.z * ra - A.position.z);
    eq.rj.set(_bb.x - n.x * rb - B.position.x, _bb.y - n.y * rb - B.position.y, _bb.z - n.z * rb - B.position.z);
    // (flesh, not wood: harder than this and a limb caught between two others never lies still)
    eq.setSpookParams(1e5, 4, world.dt > 0 ? world.dt : 1 / 60);
    eq.enabled = true;
  }
}

/** Everything that can meet on this ragdoll, put into the world with it. */
export function addLimbContacts(world: CANNON.World, bodies: ReadonlyMap<string, CANNON.Body>): void {
  const limbs = new DrawnLimbs(bodies);
  for (const [a, b] of PAIRS) {
    const A = bodies.get(bodyOf(a[0]));
    const B = bodies.get(bodyOf(b[0]));
    if (A && B) world.addConstraint(new LimbContact(limbs, a, b, A, B));
  }
}
