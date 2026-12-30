import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { addLimbContacts } from './LimbContacts';
import type { Enemy } from './Enemy';
import type { HandGoal } from './HitmanVisual';

/**
 * A ragdoll he gets back up out of. Enemy.die() takes a man's limbs off him for
 * good; this leaves his rig where it is and lays the physics over it after his
 * update, part by part, so that afterwards it can hand him back to his own
 * animation (blended, through a get-up) as if nothing had happened.
 *
 * The bodies and joints are the ones die() builds, so he falls the same.
 */

type Limb = { center: THREE.Vector3; half: THREE.Vector3; mass: number; sphere?: number; below: number };
const LIMBS: Record<string, Limb> = {
  pelvis: { center: new THREE.Vector3(0, 0.96, 0), half: new THREE.Vector3(0.22, 0.15, 0.12), mass: 14, below: 0 },
  torso: { center: new THREE.Vector3(0, 1.27, 0), half: new THREE.Vector3(0.23, 0.18, 0.13), mass: 18, below: 0 },
  head: { center: new THREE.Vector3(0, 1.585, 0), half: new THREE.Vector3(0.12, 0.13, 0.12), mass: 5, sphere: 0.13, below: 0 },
  armL: { center: new THREE.Vector3(-0.29, 1.255, 0), half: new THREE.Vector3(0.06, 0.145, 0.07), mass: 2.5, below: 0.145 },
  armR: { center: new THREE.Vector3(0.29, 1.255, 0), half: new THREE.Vector3(0.06, 0.145, 0.07), mass: 2.5, below: 0.145 },
  foreL: { center: new THREE.Vector3(-0.29, 0.965, 0), half: new THREE.Vector3(0.055, 0.145, 0.065), mass: 1.8, below: 0.145 },
  foreR: { center: new THREE.Vector3(0.29, 0.965, 0), half: new THREE.Vector3(0.055, 0.145, 0.065), mass: 2.5, below: 0.145 },
  legL: { center: new THREE.Vector3(-0.115, 0.615, 0), half: new THREE.Vector3(0.085, 0.205, 0.095), mass: 6, below: 0.205 },
  legR: { center: new THREE.Vector3(0.115, 0.615, 0), half: new THREE.Vector3(0.085, 0.205, 0.095), mass: 6, below: 0.205 },
  shinL: { center: new THREE.Vector3(-0.115, 0.205, 0), half: new THREE.Vector3(0.08, 0.205, 0.09), mass: 4, below: 0.205 },
  shinR: { center: new THREE.Vector3(0.115, 0.205, 0), half: new THREE.Vector3(0.08, 0.205, 0.09), mass: 4, below: 0.205 }
};
/** Parents before children (an arm's world place is worked out from the torso's). */
export const LIMB_ORDER = ['pelvis', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR'] as const;
export type LimbName = (typeof LIMB_ORDER)[number];
/** Where each rig group is in the world (its own origin: a joint, for the arms and legs). */
export type LimbPose = Record<LimbName, { p: THREE.Vector3; q: THREE.Quaternion }>;

type Rig = { drive: Record<string, unknown> & Record<LimbName, THREE.Object3D>; hitman?: { sync(d: unknown): void } };
const rigOf = (e: Enemy): Rig => e as unknown as Rig;

const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Every rig group's world place, as his own update just left it. */
export function captureLimbs(e: Enemy): LimbPose {
  const d = rigOf(e).drive;
  e.root.updateMatrixWorld(true);
  const out = {} as LimbPose;
  for (const n of LIMB_ORDER) {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    d[n].matrixWorld.decompose(p, q, _s);
    out[n] = { p, q };
  }
  return out;
}

/**
 * Put every rig group at a world place, and the model after it. `hands`: how much of
 * his own hand goals (the reach his update gave his arms) to keep, 0 for none.
 */
/** A hand put somewhere: the point it closes on, which way its palm looks and its thumb points, and where the elbow goes. */
export interface Grip {
  at: THREE.Vector3;
  palm: THREE.Vector3;
  thumb: THREE.Vector3;
  pole: THREE.Vector3;
  curl: number;
  w: number;
}

export function applyLimbs(e: Enemy, pose: LimbPose, hands = 0, flat?: [number, number], grips?: { L?: Grip; R?: Grip }): void {
  const r = rigOf(e);
  const d = r.drive;
  d.kneel = 0;
  for (const g of [d.handL, d.handR] as { w: number }[]) g.w *= hands;
  if (grips)
    for (const s of ['L', 'R'] as const) {
      const g = grips[s];
      const h = d[`hand${s}`] as HandGoal;
      if (!g) continue;
      h.w = g.w;
      h.at.copy(g.at);
      h.thumb = g.thumb;
      h.palm = g.palm;
      h.pole = g.pole;
      h.wrist = 1.15;
      h.onHead = null;
      h.curl = g.curl;
    }
  if (flat) {
    d.plantL = flat[0];
    d.plantR = flat[1];
  }
  for (const n of LIMB_ORDER) {
    const o = d[n];
    const par = o.parent!;
    par.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(_p, _q, _s);
    _m.compose(pose[n].p, pose[n].q, _s);
    _inv.copy(par.matrixWorld).invert();
    _m.premultiply(_inv);
    _m.decompose(o.position, o.quaternion, _s);
    o.updateMatrixWorld(true);
  }
  r.hitman?.sync(d);
}

export function blendLimbs(a: LimbPose, b: LimbPose, k: number, out?: LimbPose): LimbPose {
  const o = out ?? ({} as LimbPose);
  for (const n of LIMB_ORDER) {
    const t = o[n] ?? (o[n] = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    t.p.lerpVectors(a[n].p, b[n].p, k);
    t.q.slerpQuaternions(a[n].q, b[n].q, k);
  }
  return o;
}

/**
 * A body laid out by hand: which way each part points and the way it faces, and
 * where his hips are; the joints follow down from the hips. `along` is the way the
 * limb runs from its top joint (for the torso, pelvis and head: the way up them);
 * `front` the way its front looks.
 */
export type Layout = { hips: THREE.Vector3 } & Record<LimbName, { along: THREE.Vector3; front: THREE.Vector3 }>;

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
export function limbQ(up: THREE.Vector3, front: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _y.copy(up).normalize();
  _z.copy(front).multiplyScalar(-1);
  _z.addScaledVector(_y, -_z.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

export function layoutPose(L: Layout, out?: LimbPose): LimbPose {
  const o = out ?? ({} as LimbPose);
  const set = (n: LimbName, up: THREE.Vector3, front: THREE.Vector3): THREE.Quaternion => {
    const t = o[n] ?? (o[n] = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    return limbQ(up, front, t.q);
  };
  const local = (q: THREE.Quaternion, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q);
  const qP = set('pelvis', L.pelvis.along, L.pelvis.front);
  o.pelvis.p.copy(L.hips);
  const qT = set('torso', L.torso.along, L.torso.front);
  const waist = L.hips.clone().add(local(qP, 0, 0.14, 0));
  o.torso.p.copy(waist).add(local(qT, 0, 0.17, 0));
  const qH = set('head', L.head.along, L.head.front);
  const neck = o.torso.p.clone().add(local(qT, 0, 0.2, 0));
  o.head.p.copy(neck).add(local(qH, 0, 0.115, 0));
  for (const [s, sx] of [['L', -1], ['R', 1]] as const) {
    const qa = set(`arm${s}`, L[`arm${s}`].along.clone().negate(), L[`arm${s}`].front);
    const sh = o.torso.p.clone().add(local(qT, sx * 0.29, 0.13, 0));
    o[`arm${s}`].p.copy(sh);
    set(`fore${s}`, L[`fore${s}`].along.clone().negate(), L[`fore${s}`].front);
    o[`fore${s}`].p.copy(sh).add(local(qa, 0, -0.29, 0));
    const ql = set(`leg${s}`, L[`leg${s}`].along.clone().negate(), L[`leg${s}`].front);
    const hip = L.hips.clone().add(local(qP, sx * 0.115, -0.14, 0));
    o[`leg${s}`].p.copy(hip);
    set(`shin${s}`, L[`shin${s}`].along.clone().negate(), L[`shin${s}`].front);
    o[`shin${s}`].p.copy(hip).add(local(ql, 0, -0.41, 0));
  }
  return o;
}

/**
 * Uneven ground as physics, a square `size` across round (cx, cz): a heightfield
 * off the height function, lifted `lift` (the limbs' boxes are a little slimmer
 * than the clothes on them, which would otherwise sink into it).
 */
export function groundBody(height: (x: number, z: number) => number, cx: number, cz: number, size = 6, step = 0.2, lift = 0.03): CANNON.Body {
  const n = Math.ceil(size / step) + 1;
  const x0 = cx - size / 2;
  const z0 = cz + size / 2;
  const data: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < n; j++) row.push(height(x0 + i * step, z0 - j * step) + lift);
    data.push(row);
  }
  const body = new CANNON.Body({ mass: 0, shape: new CANNON.Heightfield(data, { elementSize: step }) });
  // (a heightfield's heights are along its own Z: laid down flat, its Y runs to the world's −Z)
  body.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  body.position.set(x0, 0, z0);
  return body;
}

export class PoseRagdoll {
  readonly world: CANNON.World;
  readonly bodies = new Map<LimbName, CANNON.Body>();
  private pose: LimbPose;

  /** Bodies where his limbs are this moment, joined as die() joins them, on the floor given (see groundBody). */
  constructor(
    private e: Enemy,
    floor: CANNON.Body
  ) {
    const w = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
    this.world = w;
    w.addBody(floor);
    this.pose = captureLimbs(e);
    for (const n of LIMB_ORDER) {
      const L = LIMBS[n];
      const { p, q } = this.pose[n];
      const c = new THREE.Vector3(0, -L.below, 0).applyQuaternion(q).add(p);
      const body = new CANNON.Body({
        mass: L.mass,
        shape: L.sphere ? new CANNON.Sphere(L.sphere) : new CANNON.Box(new CANNON.Vec3(L.half.x, L.half.y, L.half.z)),
        position: new CANNON.Vec3(c.x, c.y, c.z),
        linearDamping: 0.04,
        angularDamping: n.startsWith('leg') || n.startsWith('shin') ? 0.55 : n.startsWith('arm') || n.startsWith('fore') ? 0.25 : 0.2,
        collisionFilterGroup: 2,
        collisionFilterMask: 1
      });
      body.quaternion.set(q.x, q.y, q.z, q.w);
      w.addBody(body);
      this.bodies.set(n, body);
    }
    const joint = (a: LimbName, b: LimbName, pivot: THREE.Vector3, angle: number, twist: number) => {
      const pa = pivot.clone().sub(LIMBS[a].center);
      const pb = pivot.clone().sub(LIMBS[b].center);
      const c = new CANNON.ConeTwistConstraint(this.bodies.get(a)!, this.bodies.get(b)!, {
        pivotA: new CANNON.Vec3(pa.x, pa.y, pa.z),
        pivotB: new CANNON.Vec3(pb.x, pb.y, pb.z),
        axisA: new CANNON.Vec3(0, 1, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle,
        twistAngle: twist,
        maxForce: 1e4
      });
      c.collideConnected = false;
      w.addConstraint(c);
    };
    joint('torso', 'head', new THREE.Vector3(0, 1.47, 0), 0.9, Math.PI / 2);
    joint('torso', 'armL', new THREE.Vector3(-0.29, 1.4, 0), 1.4, 0.6);
    joint('torso', 'armR', new THREE.Vector3(0.29, 1.4, 0), 1.4, 0.6);
    joint('armL', 'foreL', new THREE.Vector3(-0.29, 1.11, 0), 1.0, 0.3);
    joint('armR', 'foreR', new THREE.Vector3(0.29, 1.11, 0), 1.0, 0.3);
    joint('torso', 'pelvis', new THREE.Vector3(0, 1.1, 0), 0.45, 0.3);
    joint('pelvis', 'legL', new THREE.Vector3(-0.115, 0.82, 0), 0.6, 0.25);
    joint('pelvis', 'legR', new THREE.Vector3(0.115, 0.82, 0), 0.6, 0.25);
    joint('legL', 'shinL', new THREE.Vector3(-0.115, 0.41, 0), 0.55, 0.15);
    joint('legR', 'shinR', new THREE.Vector3(0.115, 0.41, 0), 0.55, 0.15);
    addLimbContacts(w, this.bodies);
  }

  part(n: LimbName): CANNON.Body {
    return this.bodies.get(n)!;
  }

  /** How much he's still moving. */
  motion(): number {
    let s = 0;
    for (const b of this.bodies.values()) s += b.velocity.length() + b.angularVelocity.length() * 0.3;
    return s / this.bodies.size;
  }

  /** On a step: the physics, then his limbs onto it (call after his own update). */
  step(dt: number): void {
    if (dt > 0) this.world.step(1 / 120, dt, 12);
    for (const n of LIMB_ORDER) {
      const b = this.bodies.get(n)!;
      const t = this.pose[n];
      t.q.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      t.p.set(0, LIMBS[n].below, 0).applyQuaternion(t.q).add(_p.set(b.position.x, b.position.y, b.position.z));
    }
    applyLimbs(this.e, this.pose);
  }

  /** Where he lies, as he lies now. */
  current(): LimbPose {
    return blendLimbs(this.pose, this.pose, 0);
  }
}
