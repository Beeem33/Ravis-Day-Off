import * as THREE from 'three';
import type { Enemy } from './Enemy';
import { applyLimbs, blendLimbs, layoutPose, type Layout, type LimbPose } from './PoseRagdoll';

/**
 * BodyActor — a person posed limb by limb instead of by the walk cycle: hauled
 * along the floor by the wrists, bent double doing the hauling, sat against a
 * wall with their knees up, laid out under a sheet. Each limb is either pointed
 * somewhere or reaches for something (a hand, a foot), and the elbows and knees
 * follow; what comes out is laid on the rig after its own update has run.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const DOWN = V(0, -1, 0);
const AHEAD = V(0, 0, -1);

type Dir = [number, number, number];
type Side = 'L' | 'R';

/** Which way every part runs, in the body's own frame (feet down, front −Z, right +X). */
export interface Posture {
  /** How high the hips are off the floor. */
  hips: number;
  pelvis?: Dir;
  torso?: Dir;
  head?: Dir;
  /** Which way the face looks, if not simply ahead. */
  face?: Dir;
  armL?: Dir;
  foreL?: Dir;
  armR?: Dir;
  foreR?: Dir;
  legL?: Dir;
  shinL?: Dir;
  legR?: Dir;
  shinR?: Dir;
}

const _q = new THREE.Quaternion();

/** A posture stood (or laid: `lie`) somewhere, facing `yaw`. */
export function posed(p: Posture, at: THREE.Vector3, yaw: number, lie?: THREE.Quaternion): LimbPose {
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  if (lie) q.multiply(lie);
  const dir = (d: Dir | undefined, rest: THREE.Vector3): { along: THREE.Vector3; front: THREE.Vector3 } => {
    const a = d ? V(...d).normalize() : rest.clone();
    const f = AHEAD.clone().applyQuaternion(_q.setFromUnitVectors(rest, a));
    return { along: a.applyQuaternion(q), front: f.applyQuaternion(q) };
  };
  const L = { hips: at.clone().setY(at.y + p.hips) } as Layout;
  L.pelvis = dir(p.pelvis, UP);
  L.torso = dir(p.torso, UP);
  L.head = dir(p.head, UP);
  if (p.face) L.head.front = V(...p.face).applyQuaternion(q);
  for (const s of ['L', 'R'] as Side[]) {
    L[`arm${s}`] = dir(p[`arm${s}`], DOWN);
    L[`fore${s}`] = dir(p[`fore${s}`], DOWN);
    L[`leg${s}`] = dir(p[`leg${s}`], DOWN);
    L[`shin${s}`] = dir(p[`shin${s}`], DOWN);
  }
  return layoutPose(L);
}

/** Laid on their back, head the way `yaw` faces; on their front; on their right side. */
export const ON_BACK = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2));
export const FACE_DOWN = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.PI / 2);
export const ON_SIDE = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -Math.PI / 2);

// ------------------------------------------------------------------- postures

/** Sat on the floor with their back to something, knees up, arms round their shins, face in their knees. `up`: 0 hidden, 1 looking out over them. */
export function hugKnees(up = 0, rock = 0, tremble = 0): Posture {
  const t = tremble;
  return {
    hips: 0.135,
    pelvis: [0, 1, 0.12 - rock * 0.25],
    torso: [t * 0.5, 1, -0.34 + up * 0.22 - rock],
    head: [t, 1, -0.95 + up * 0.9 - rock],
    legL: [-0.12, 0.74, -0.66],
    shinL: [0.06, -1, -0.12],
    legR: [0.13, 0.7, -0.7],
    shinR: [-0.05, -1, -0.1],
    armL: [-0.1, -0.62, -0.72],
    foreL: [0.78, -0.16 + t, -0.45],
    armR: [0.1, -0.55, -0.78],
    foreR: [-0.8, -0.2 - t, -0.42]
  };
}

/** The same, hands over the back of their head, elbows in. */
export function coverHead(rock = 0, tremble = 0): Posture {
  return {
    ...hugKnees(0, rock, tremble),
    armL: [-0.28, 0.35, -0.9],
    foreL: [0.85, 0.3 + tremble, 0.44],
    armR: [0.3, 0.3, -0.92],
    foreR: [-0.85, 0.34 - tremble, 0.4]
  };
}

/** Curled up on their right side, arms over their head. (With ON_SIDE.) */
export function curledUp(tremble = 0): Posture {
  return {
    hips: 0.17,
    pelvis: [-0.08, 1, -0.1],
    torso: [-0.2, 1, -0.4 + tremble],
    head: [0.15, 1, -0.9 + tremble],
    legL: [-0.05, 0.1, -1],
    shinL: [0.12, -0.9, 0.5],
    legR: [0.02, 0.25, -1],
    shinR: [0.0, -0.95, 0.4],
    armL: [0.15, 0.5, -0.85],
    foreL: [0.35, 0.75, 0.45],
    armR: [-0.05, 0.6, -0.8],
    foreR: [-0.1, 0.9, 0.4]
  };
}

/** Dead, on their back (with ON_BACK): a few ways of lying. */
export function laidOut(kind: number): Posture {
  const k = kind % 4;
  if (k === 0) return { hips: 0.12, head: [0.18, 1, 0.12], face: [0.55, 0.1, -1], armL: [-0.95, -0.3, 0.06], foreL: [-0.4, 0.95, 0.08], armR: [0.5, -0.9, 0.08], foreR: [-0.3, -0.9, -0.28], legL: [-0.16, -1, 0.02], shinL: [-0.1, -1, 0.05], legR: [0.3, -1, -0.12], shinR: [-0.25, -1, 0.14] };
  if (k === 1) return { hips: 0.12, head: [-0.25, 1, 0.1], face: [-0.8, 0.1, -0.8], armL: [-0.45, -1, 0.05], foreL: [-0.7, -0.7, 0.05], armR: [1, 0.35, 0.08], foreR: [0.75, 0.75, 0.05], legL: [-0.35, -1, -0.5], shinL: [0.3, -1, 0.72], legR: [0.12, -1, 0.02], shinR: [0.18, -1, 0.05] };
  if (k === 2) return { hips: 0.12, head: [0.05, 1, 0.14], armL: [-0.24, -1, 0.05], foreL: [-0.05, -1, 0.02], armR: [0.24, -1, 0.05], foreR: [0.05, -1, 0.02], legL: [-0.05, -1, 0.03], shinL: [-0.04, -1, 0.04], legR: [0.05, -1, 0.03], shinR: [0.04, -1, 0.04] };
  return { hips: 0.12, head: [0.3, 1, 0.05], face: [0.9, 0.2, -0.6], armL: [-0.35, 0.95, 0.1], foreL: [0.35, 0.95, 0.06], armR: [0.75, -0.7, 0.05], foreR: [0.6, -0.8, 0.03], legL: [-0.5, -1, -0.03], shinL: [0.1, -1, 0.05], legR: [0.18, -1, 0.02], shinR: [0.05, -1, 0.04] };
}

/** Dead on their face (with FACE_DOWN). */
export function onFace(kind = 0): Posture {
  return kind % 2
    ? { hips: 0.12, head: [0.2, 1, 0.1], face: [0.9, 0, -0.4], armL: [-0.75, 0.75, 0.1], foreL: [-0.1, 1, 0.08], armR: [0.5, -0.9, 0.1], foreR: [0.7, -0.6, 0.05], legL: [-0.2, -1, 0.05], shinL: [-0.1, -1, 0.05], legR: [0.55, -0.85, 0.02], shinR: [-0.25, -1, 0.04] }
    : { hips: 0.12, head: [-0.2, 1, 0.1], face: [-0.9, 0, -0.4], armL: [-0.45, 0.95, 0.1], foreL: [0.3, 1, 0.08], armR: [0.9, 0.5, 0.1], foreR: [0.35, 0.95, 0.06], legL: [-0.12, -1, 0.05], shinL: [-0.2, -1, 0.05], legR: [0.2, -1, 0.04], shinR: [0.15, -1, 0.04] };
}

// --------------------------------------------------------------------- reach

const SHOULDER = { x: 0.29, y: 0.13 };
const HIP = { x: 0.115, y: -0.14 };
const ARM = 0.29;
const LEG = 0.41;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Two equal bones from `from` toward `to`, the joint thrown out toward `pole`: which way each runs. */
function twoBone(from: THREE.Vector3, to: THREE.Vector3, len: number, pole: THREE.Vector3, upper: THREE.Vector3, lower: THREE.Vector3): void {
  _a.subVectors(to, from);
  const d = THREE.MathUtils.clamp(_a.length(), 0.08, len * 2 - 0.002);
  _a.normalize();
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a));
  if (_b.lengthSq() < 1e-6) _b.set(_a.y, -_a.x, 0.01);
  _b.normalize();
  const out = Math.sqrt(Math.max(0, len * len - (d * d) / 4));
  upper.copy(_a).multiplyScalar(d / 2).addScaledVector(_b, out).normalize();
  lower.copy(_a).multiplyScalar(d / 2).addScaledVector(_b, -out).normalize();
}

/** Everything a working body is told, in the world: where its hips are and what each end of it has hold of. */
export interface Work {
  hips: THREE.Vector3;
  /** The way they face, on the flat. */
  facing: THREE.Vector3;
  /** Which way each runs up from below; upright if not given. */
  pelvis?: THREE.Vector3;
  torso?: THREE.Vector3;
  head?: THREE.Vector3;
  /** Which way the face looks. */
  face?: THREE.Vector3;
  handL?: THREE.Vector3;
  handR?: THREE.Vector3;
  footL?: THREE.Vector3;
  footR?: THREE.Vector3;
  /** Where the elbows and knees go (defaults: out and back; ahead). */
  elbow?: number;
  /** Which way an elbow goes, instead (a hand up at his own face, say). */
  elbowL?: THREE.Vector3;
  elbowR?: THREE.Vector3;
  knee?: THREE.Vector3;
  /** The same for one knee, over `knee`. */
  kneeL?: THREE.Vector3;
  kneeR?: THREE.Vector3;
}

/** A body doing something with its hands and feet: solved to a pose. */
export function working(w: Work): LimbPose {
  const f = w.facing.clone().setY(0).normalize();
  const right = new THREE.Vector3().crossVectors(f, UP).normalize();
  const upright = (a: THREE.Vector3 | undefined): { along: THREE.Vector3; front: THREE.Vector3 } => {
    const along = (a ?? UP).clone().normalize();
    return { along, front: f.clone().addScaledVector(along, -f.dot(along)).normalize() };
  };
  const L = { hips: w.hips.clone() } as Layout;
  L.pelvis = upright(w.pelvis);
  L.torso = upright(w.torso ?? w.pelvis);
  L.head = upright(w.head ?? w.torso);
  if (w.face) L.head.front = w.face.clone().normalize();
  // Where the shoulders and the hips' joints come to, from those three
  const side = (o: { along: THREE.Vector3; front: THREE.Vector3 }): THREE.Vector3 => new THREE.Vector3().crossVectors(o.front, o.along).normalize();
  const chest = w.hips.clone().addScaledVector(L.pelvis.along, 0.14).addScaledVector(L.torso.along, 0.17);
  const sR = side(L.torso);
  const hR = side(L.pelvis);
  for (const [s, k] of [['L', -1], ['R', 1]] as const) {
    const sh = chest.clone().addScaledVector(L.torso.along, SHOULDER.y).addScaledVector(sR, k * SHOULDER.x);
    const hand = w[`hand${s}`] ?? sh.clone().addScaledVector(UP, -0.54).addScaledVector(f, 0.06);
    const up = new THREE.Vector3();
    const low = new THREE.Vector3();
    twoBone(sh, hand, ARM, w[`elbow${s}`] ?? right.clone().multiplyScalar(k * (w.elbow ?? 0.8)).addScaledVector(f, -0.7).addScaledVector(UP, -0.35), up, low);
    const fr = new THREE.Vector3().crossVectors(_c.crossVectors(up, low).lengthSq() > 1e-5 ? _c.normalize() : right, up).normalize();
    L[`arm${s}`] = { along: up, front: fr.dot(f) < 0 && Math.abs(up.y) > 0.8 ? fr.negate() : fr };
    L[`fore${s}`] = { along: low, front: L[`arm${s}`].front };
    const hip = w.hips.clone().addScaledVector(L.pelvis.along, HIP.y).addScaledVector(hR, k * HIP.x);
    const foot = w[`foot${s}`] ?? hip.clone().setY(0.03);
    const th = new THREE.Vector3();
    const shin = new THREE.Vector3();
    twoBone(hip, foot, LEG, w[`knee${s}`] ?? w.knee ?? f.clone().addScaledVector(right, k * 0.18), th, shin);
    const front = (d: THREE.Vector3): THREE.Vector3 => f.clone().addScaledVector(d, -f.dot(d)).normalize();
    L[`leg${s}`] = { along: th, front: Math.abs(th.dot(f)) > 0.95 ? UP.clone() : front(th) };
    L[`shin${s}`] = { along: shin, front: Math.abs(shin.dot(f)) > 0.95 ? UP.clone() : front(shin) };
  }
  return layoutPose(L);
}

/**
 * A dead weight hauled by the wrists: `grip` is where they've got hold of him, `pull` the way he's
 * going (flat). On his back, shoulders off the floor, head hanging, heels trailing. `floor` is its height.
 */
export function hauled(grip: THREE.Vector3, pull: THREE.Vector3, floor = 0, sway = 0, spread = 0.12): LimbPose {
  const u = pull.clone().setY(0).normalize();
  const side = new THREE.Vector3().crossVectors(u, UP).normalize();
  const shY = floor + 0.36;
  const rise = THREE.MathUtils.clamp((grip.y - shY) / 0.55, -0.4, 0.95);
  const arm = u.clone().multiplyScalar(Math.sqrt(1 - rise * rise)).addScaledVector(UP, rise);
  const S = grip.clone().addScaledVector(arm, -0.55);
  const sin = THREE.MathUtils.clamp((S.y - floor - 0.12) / 0.44, 0, 0.8);
  const along = u.clone().multiplyScalar(Math.sqrt(1 - sin * sin)).addScaledVector(UP, sin).addScaledVector(side, sway * 0.12).normalize();
  const front = UP.clone().addScaledVector(along, -along.y).normalize();
  const hips = S.clone().addScaledVector(along, -0.44);
  hips.y = Math.max(floor + 0.115, hips.y);
  // His right, from the way he lies: up his body × out of his chest
  const right = new THREE.Vector3().crossVectors(front, along).normalize();
  const back = u.clone().negate();
  const L = { hips } as Layout;
  const flat = along.clone().setY(along.y * 0.35).normalize();
  L.pelvis = { along: flat, front: UP.clone().addScaledVector(flat, -flat.y).normalize() };
  L.torso = { along, front };
  const hd = along.clone().addScaledVector(UP, -0.75).addScaledVector(right, 0.25 + sway * 0.3).normalize();
  L.head = { along: hd, front: UP.clone().addScaledVector(right, 0.45 + sway * 0.4).addScaledVector(hd, 0).normalize() };
  const chest = hips.clone().addScaledVector(flat, 0.14).addScaledVector(along, 0.17);
  for (const [s, k] of [['L', -1], ['R', 1]] as const) {
    const sh = chest.clone().addScaledVector(along, SHOULDER.y).addScaledVector(right, k * SHOULDER.x);
    const at = grip.clone().addScaledVector(right, k * spread);
    const up = new THREE.Vector3();
    const low = new THREE.Vector3();
    twoBone(sh, at, ARM, right.clone().multiplyScalar(k).addScaledVector(UP, -0.4), up, low);
    L[`arm${s}`] = { along: up, front: front.clone() };
    L[`fore${s}`] = { along: low, front: front.clone() };
    const hip = hips.clone().addScaledVector(flat, HIP.y).addScaledVector(right, k * HIP.x);
    const drop = Math.max(-0.12, (floor + 0.09 - hip.y) / 0.41);
    const th = back.clone().addScaledVector(right, k * 0.14 - sway * 0.12).setY(drop).normalize();
    const shin = back.clone().addScaledVector(right, k * 0.03 - sway * 0.25).setY(-0.02).normalize();
    L[`leg${s}`] = { along: th, front: UP.clone().addScaledVector(right, k * 0.5).normalize() };
    L[`shin${s}`] = { along: shin, front: UP.clone().addScaledVector(right, k * 0.7).normalize() };
  }
  return layoutPose(L);
}

// --------------------------------------------------------------------- actor

/** Someone who's always posed this way: hand them a pose each frame, or fade to one. */
export class BodyActor {
  private last: LimbPose | null = null;
  private from: LimbPose | null = null;
  private k = 1;
  private len = 0;

  constructor(readonly e: Enemy) {}

  /** From however they are now, into whatever they're next handed, over `seconds`. */
  ease(seconds: number): void {
    if (!this.last) return;
    this.from = blendLimbs(this.last, this.last, 0);
    this.k = 0;
    this.len = Math.max(0.01, seconds);
  }

  /** This frame's pose (the figure's own update has to run every frame it's shown). `flat`: each foot flat on the floor, however its shin's leaning (0..1). */
  set(pose: LimbPose, dt: number, hands = 0, flat?: [number, number]): void {
    this.e.update(dt);
    let p = pose;
    if (this.from && this.k < 1) {
      this.k = Math.min(1, this.k + dt / this.len);
      p = blendLimbs(this.from, pose, this.k * this.k * (3 - 2 * this.k));
      if (this.k >= 1) this.from = null;
    }
    this.last = p;
    applyLimbs(this.e, p, hands, flat);
  }
}
