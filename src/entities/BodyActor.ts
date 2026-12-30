import * as THREE from 'three';
import type { Enemy } from './Enemy';
import { applyLimbs, blendLimbs, layoutPose, limbQ, type Grip, type Layout, type LimbPose } from './PoseRagdoll';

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
/** The same face down, with their feet fallen outward (`k`) instead of stood on their toes in the floor. */
export function prone(p: Posture, at: THREE.Vector3, yaw: number, lie: THREE.Quaternion, k = 1): LimbPose {
  const L = postured(p, at, yaw, lie);
  const r = V(Math.cos(yaw), 0, -Math.sin(yaw));
  for (const [s, side] of [['L', -1], ['R', 1]] as const) {
    L[`shin${s}`].front.addScaledVector(r, side * 2.6 * k).normalize();
    L[`leg${s}`].front.addScaledVector(r, side * 0.6 * k).normalize();
  }
  return layoutPose(L);
}

export function posed(p: Posture, at: THREE.Vector3, yaw: number, lie?: THREE.Quaternion): LimbPose {
  return layoutPose(postured(p, at, yaw, lie));
}

function postured(p: Posture, at: THREE.Vector3, yaw: number, lie?: THREE.Quaternion): Layout {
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
  return L;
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

// ------------------------------------------------------- the body's own joints
//
// The rig that's posed isn't the shape of the body that's drawn on it: its
// shoulders are wider, its legs shorter, its hips' joints lower. Stood up it
// makes no odds. Sat on a floor it puts their feet through it. These are the
// body's own joints, so a foot, a knee or a hand can be put somewhere exactly.

/** How high the ankle is over a foot flat on the floor; and up on its toes, behind somebody kneeling. */
export const ANKLE = 0.098;
const TIPTOE = 0.185;
/** How high the knee's joint is, knelt on. */
const KNEE = 0.06;
const BONE = {
  hip: V(0.089, -0.064, 0.004), spine: V(0, 0.062, 0.004), chest: V(0, 0.136, 0), shoulder: V(0.174, 0.241, 0.001), neck: V(0, 0.277, 0.004), head: V(0, 0.083, 0.001),
  leg: V(0.009, -0.408, 0.004), shin: V(0, -0.39, 0.001), arm: V(0.064, -0.283, 0.001), fore: V(0.016, -0.274, -0.021)
};
const own = (b: THREE.Vector3, k: number): THREE.Vector3 => V(b.x * k, b.y, b.z);

/** Where the drawn body's joints come to, laid out like this. */
function joints(L: Layout): Joints {
  const q = (n: 'pelvis' | 'torso' | 'head'): THREE.Quaternion => limbQ(L[n].along, L[n].front, new THREE.Quaternion());
  return jointsAt(L.hips, q('pelvis'), q('torso'), q('head'));
}

interface Joints {
  hip: (k: number) => THREE.Vector3;
  shoulder: (k: number) => THREE.Vector3;
  head: THREE.Vector3;
  headQ: THREE.Quaternion;
}

function jointsAt(hips: THREE.Vector3, qP: THREE.Quaternion, qT: THREE.Quaternion, qH: THREE.Quaternion): Joints {
  const chest = hips.clone().add(BONE.spine.clone().applyQuaternion(qP)).add(BONE.chest.clone().applyQuaternion(qP.clone().slerp(qT, 0.5)));
  return {
    hip: (k) => hips.clone().add(own(BONE.hip, k).applyQuaternion(qP)),
    shoulder: (k) => chest.clone().add(own(BONE.shoulder, k).applyQuaternion(qT)),
    head: chest.clone().add(BONE.neck.clone().applyQuaternion(qT)).add(BONE.head.clone().applyQuaternion(qT.clone().slerp(qH, 0.5))),
    headQ: qH
  };
}

/** How far into the floor somebody's knees and feet are, posed like this (0 or less: they're clear of it). */
function sunk(p: LimbPose, flat: [number, number]): number {
  const J = jointsAt(p.pelvis.p, p.pelvis.q, p.torso.q, p.head.q);
  let deep = -1;
  for (const [s, k] of [['L', -1], ['R', 1]] as const) {
    const knee = J.hip(k).add(own(BONE.leg, k).applyQuaternion(p[`leg${s}`].q));
    const ankle = knee.clone().add(own(BONE.shin, k).applyQuaternion(p[`shin${s}`].q));
    const q = p[`shin${s}`].q.clone();
    const yaw = new THREE.Quaternion(0, q.y, 0, q.w);
    if (yaw.lengthSq() < 1e-8) yaw.identity();
    q.slerp(yaw.normalize(), flat[k < 0 ? 0 : 1]);
    for (const at of [V(0, -0.095, 0.05), V(0, -0.09, -0.185)]) deep = Math.max(deep, -(ankle.y + at.applyQuaternion(q).y));
    deep = Math.max(deep, 0.055 - knee.y);
  }
  return deep;
}

/** Where a hand is, posed like this, as something it could have hold of. */
function handAt(p: LimbPose, s: Side): Grip {
  const k = s === 'L' ? -1 : 1;
  const q = p[`fore${s}`].q;
  const at = jointsAt(p.pelvis.p, p.pelvis.q, p.torso.q, p.head.q).shoulder(k)
    .add(own(BONE.arm, k).applyQuaternion(p[`arm${s}`].q))
    .add(own(BONE.fore, k).applyQuaternion(q))
    .add(V(0, -0.07, -0.01).applyQuaternion(q));
  return { at, palm: V(-k, 0, 0).applyQuaternion(q), thumb: V(0, 0, -1).applyQuaternion(q), pole: V(0, 0, 1).applyQuaternion(p[`arm${s}`].q), curl: 0.1, w: 1 };
}

/** The limb turned so that the bone in it (which hangs a little off straight) runs along `dir`. */
function boned(bone: THREE.Vector3, k: number, dir: THREE.Vector3, front: THREE.Vector3): { along: THREE.Vector3; front: THREE.Vector3 } {
  const q = limbQ(dir.clone().negate(), front, new THREE.Quaternion());
  const is = own(bone, k).normalize().applyQuaternion(q);
  q.premultiply(new THREE.Quaternion().setFromUnitVectors(is, dir));
  return { along: DOWN.clone().applyQuaternion(q), front: AHEAD.clone().applyQuaternion(q) };
}

/** From `from` to `to` over two bones, the joint between them out toward `pole`: which way each runs. */
function reach2(from: THREE.Vector3, to: THREE.Vector3, a: number, b: number, pole: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const d = to.clone().sub(from);
  const l = THREE.MathUtils.clamp(d.length(), Math.abs(a - b) + 0.02, a + b - 0.003);
  d.normalize();
  const out = pole.clone().addScaledVector(d, -pole.dot(d));
  if (out.lengthSq() < 1e-6) out.set(d.y, -d.x, 0.01);
  out.normalize();
  const x = (a * a - b * b + l * l) / (2 * l);
  const mid = d.clone().multiplyScalar(x).addScaledVector(out, Math.sqrt(Math.max(0, a * a - x * x)));
  return [mid.clone().normalize(), d.multiplyScalar(l).sub(mid).normalize()];
}

/** A leg down to an ankle; the front of it kept to the front, however it's bent (a kneeling man's toes are under him). */
function legTo(L: Layout, s: Side, from: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, right: THREE.Vector3): void {
  const k = s === 'L' ? -1 : 1;
  const [th, sh] = reach2(from, ankle, BONE.leg.length(), BONE.shin.length(), pole);
  L[`leg${s}`] = boned(BONE.leg, k, th, new THREE.Vector3().crossVectors(right, th));
  L[`shin${s}`] = boned(BONE.shin, k, sh, new THREE.Vector3().crossVectors(right, sh));
}

/** An arm to a wrist, its elbow bending the way an elbow does. */
function armTo(L: Layout, s: Side, from: THREE.Vector3, wrist: THREE.Vector3, pole: THREE.Vector3, f: THREE.Vector3): void {
  const k = s === 'L' ? -1 : 1;
  const [up, low] = reach2(from, wrist, BONE.arm.length(), BONE.fore.length(), pole);
  const n = new THREE.Vector3().crossVectors(up, low);
  if (n.length() < 0.12) n.crossVectors(up, f);
  n.normalize();
  L[`arm${s}`] = boned(BONE.arm, k, up, new THREE.Vector3().crossVectors(n, up));
  L[`fore${s}`] = boned(BONE.fore, k, low, new THREE.Vector3().crossVectors(n, low));
}

/** Knelt: the knee on the floor ahead of the hip, the shin back from it, up on the toes. `foot`: which way back, if not straight. */
function kneelLeg(L: Layout, s: Side, hip: THREE.Vector3, f: THREE.Vector3, right: THREE.Vector3, floor: number): void {
  const k = s === 'L' ? -1 : 1;
  const a = BONE.leg.length();
  const b = BONE.shin.length();
  const drop = Math.min(a - 0.002, hip.y - floor - KNEE);
  const knee = hip.clone().addScaledVector(f, Math.sqrt(a * a - drop * drop)).addScaledVector(right, k * 0.035).setY(floor + KNEE);
  const ankle = knee.clone().addScaledVector(f, -Math.sqrt(b * b - (TIPTOE - KNEE) ** 2)).addScaledVector(right, k * -0.02).setY(floor + TIPTOE);
  const th = knee.clone().sub(hip).normalize();
  const sh = ankle.sub(knee).normalize();
  L[`leg${s}`] = boned(BONE.leg, k, th, new THREE.Vector3().crossVectors(right, th));
  L[`shin${s}`] = boned(BONE.shin, k, sh, new THREE.Vector3().crossVectors(right, sh));
}

/** A hand on something: palm and fingers which way, elbow out toward `pole`. */
export function grip(s: Side, at: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3, pole: THREE.Vector3, curl = 0.15): Grip {
  const p = palm.clone().normalize();
  const g = fingers.clone().addScaledVector(p, -fingers.dot(p)).normalize();
  const thumb = s === 'R' ? new THREE.Vector3().crossVectors(g, p) : new THREE.Vector3().crossVectors(p, g);
  return { at, palm: p, thumb, pole, curl, w: 1 };
}

/** Knelt down: a hand on their own thigh. `hip` is that hip's joint. */
export function onThigh(s: Side, hip: THREE.Vector3, f: THREE.Vector3): Grip {
  const r = new THREE.Vector3().crossVectors(f, UP).normalize();
  const k = s === 'L' ? -1 : 1;
  const drop = Math.min(0.4, hip.y - KNEE);
  const thigh = f.clone().multiplyScalar(Math.sqrt(0.1665 - drop * drop)).addScaledVector(UP, -drop).normalize();
  const top = new THREE.Vector3().crossVectors(r, thigh).normalize();
  return grip(s, hip.clone().addScaledVector(thigh, 0.24).addScaledVector(top, 0.12).addScaledVector(r, k * 0.02), top.clone().negate(), thigh.clone().addScaledVector(r, -k * 0.3), r.clone().multiplyScalar(k).addScaledVector(f, -0.4), 0.2);
}

/** Everything about somebody for a frame: how they're laid out, which feet are flat, what their hands are on. */
export interface Act {
  pose: LimbPose;
  /** Eased into: how far out of the straight line a hand goes on its way, halfway there. */
  way?: { L?: THREE.Vector3; R?: THREE.Vector3 };
  flat?: [number, number];
  grips?: { L?: Grip; R?: Grip };
}

/**
 * Sat on the floor against something with their knees up and their feet flat:
 * arms round their shins (`up`: 0 face down, 1 looking out over them), or both
 * hands over the back of their head (`cover`).
 */
export function huddled(at: THREE.Vector3, yaw: number, o: { up?: number; rock?: number; tremble?: number; cover?: number; bareR?: boolean }): Act {
  const cover = o.cover ?? 0;
  const p = hugKnees(o.up ?? 0, o.rock ?? 0, o.tremble ?? 0);
  p.hips = 0.122;
  const L = postured(p, at, yaw);
  const f = V(-Math.sin(yaw), 0, -Math.cos(yaw));
  const r = new THREE.Vector3().crossVectors(f, UP);
  const to = (ahead: number, y: number, side: number): THREE.Vector3 => at.clone().addScaledVector(f, ahead).addScaledVector(r, side).add(V(0, y, 0));
  const J = joints(L);
  const grips: { L?: Grip; R?: Grip } = {};
  for (const [s, k] of [['L', -1], ['R', 1]] as const) {
    legTo(L, s, J.hip(k), to(0.4 + 0.02 * k, ANKLE + 0.006, k * 0.1), UP.clone().addScaledVector(r, k * 0.12), r);
    // Round the front of their shins, one hand over the other; or up on the back of the skull
    const hug = to(s === 'R' ? 0.405 : 0.385, s === 'R' ? 0.3 : 0.25, k * 0.035);
    const out = V(k * 0.42, 0.62, 0.66).normalize().applyQuaternion(J.headQ);
    const skull = J.head.clone().add(V(0, 0.115, -0.005).applyQuaternion(J.headQ)).addScaledVector(out, 0.142 + (o.tremble ?? 0) * 0.3);
    const palm = f.clone().negate().lerp(out.negate(), cover);
    const fingers = r.clone().multiplyScalar(-k).lerp(V(-k * 0.8, 0.25, 0.55).applyQuaternion(J.headQ), cover);
    const pole = r.clone().multiplyScalar(k).addScaledVector(UP, -0.5).lerp(r.clone().multiplyScalar(k * 0.75).addScaledVector(f, 0.9).addScaledVector(UP, -0.2), cover);
    const hand = hug.lerp(skull, cover);
    grips[s] = grip(s, hand, palm, fingers, pole, 0.45 - 0.25 * cover);
    armTo(L, s, J.shoulder(k), hand.clone().addScaledVector(fingers.normalize(), -0.07), pole, f);
  }
  return { pose: layoutPose(L), flat: [1, 1], grips };
}

/** Everything a working body is told, in the world: where its hips are and what each end of it has hold of. */
export interface Work {
  hips: THREE.Vector3;
  /**
   * By the drawn body's own joints: `footL/R` are then its ankles (ANKLE over the floor, flat on it) and
   * `handL/R` its wrists. `kneel`: both knees on the floor at this height instead, wherever the hips put them.
   */
  own?: boolean;
  kneel?: number;
  /** The same for the legs alone. */
  legs?: boolean;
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
  return layoutPose(worked(w));
}

/** The same with its hands put on things: `hold` is told where the head and the hips' joints have come to. */
export function acting(w: Work, flat: [number, number], hold: (at: { head: THREE.Vector3; headQ: THREE.Quaternion; hip: (k: number) => THREE.Vector3 }) => { L?: Grip; R?: Grip }): Act {
  const L = worked({ ...w, own: true });
  const J = joints(L);
  const grips = hold(J);
  const f = w.facing.clone().setY(0).normalize();
  for (const [s, k] of [['L', -1], ['R', 1]] as const) {
    const g = grips[s];
    // (the arm brought to about there first, so that all the hand has to do is close on it)
    if (g) armTo(L, s, J.shoulder(k), g.at.clone().addScaledVector(s === 'R' ? new THREE.Vector3().crossVectors(g.palm, g.thumb) : new THREE.Vector3().crossVectors(g.thumb, g.palm), -0.07), g.pole, f);
  }
  return { pose: layoutPose(L), flat, grips };
}

function worked(w: Work): Layout {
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
  if (w.own || w.legs) {
    const J = joints(L);
    for (const [s, k] of [['L', -1], ['R', 1]] as const) {
      const sh = J.shoulder(k);
      const pole = w[`elbow${s}`] ?? right.clone().multiplyScalar(k * (w.elbow ?? 0.8)).addScaledVector(f, -0.7).addScaledVector(UP, -0.35);
      if (w.own) armTo(L, s, sh, w[`hand${s}`] ?? sh.clone().addScaledVector(UP, -0.54).addScaledVector(f, 0.06), pole, f);
      const hip = J.hip(k);
      if (w.kneel !== undefined) kneelLeg(L, s, hip, f, right, w.kneel);
      else legTo(L, s, hip, w[`foot${s}`] ?? hip.clone().setY(ANKLE), w[`knee${s}`] ?? w.knee ?? f.clone().addScaledVector(right, k * 0.18), right);
    }
    if (w.own) return L;
  }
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
    if (w.legs) continue;
    const hip = w.hips.clone().addScaledVector(L.pelvis.along, HIP.y).addScaledVector(hR, k * HIP.x);
    const foot = w[`foot${s}`] ?? hip.clone().setY(0.03);
    const th = new THREE.Vector3();
    const shin = new THREE.Vector3();
    twoBone(hip, foot, LEG, w[`knee${s}`] ?? w.knee ?? f.clone().addScaledVector(right, k * 0.18), th, shin);
    const front = (d: THREE.Vector3): THREE.Vector3 => f.clone().addScaledVector(d, -f.dot(d)).normalize();
    L[`leg${s}`] = { along: th, front: Math.abs(th.dot(f)) > 0.95 ? UP.clone() : front(th) };
    L[`shin${s}`] = { along: shin, front: Math.abs(shin.dot(f)) > 0.95 ? UP.clone() : front(shin) };
  }
  return L;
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

  private lastAct: Act | null = null;
  private fromAct: Act | null = null;
  private fromHand: { L?: Grip; R?: Grip } = {};

  /** This frame's pose, with its feet and hands. Eases like `set`, hands and all. */
  act(a: Act, dt: number): void {
    this.e.update(dt);
    let p = a.pose;
    const flat: [number, number] = a.flat ? [a.flat[0], a.flat[1]] : [0, 0];
    const grips: { L?: Grip; R?: Grip } = {};
    let u = 1;
    if (this.from && this.k < 1) {
      this.k = Math.min(1, this.k + dt / this.len);
      u = this.k * this.k * (3 - 2 * this.k);
      const was = this.fromAct?.flat ?? [0, 0];
      const ends = [sunk(this.from, was), sunk(p, flat)];
      p = blendLimbs(this.from, p, u);
      flat[0] = was[0] + (flat[0] - was[0]) * u;
      flat[1] = was[1] + (flat[1] - was[1]) * u;
      // Halfway from one to the other is no pose at all, and can have a leg through the floor: up, by as much as it is
      const up = Math.max(0, sunk(p, flat)) - Math.max(0, ends[0]) * (1 - u) - Math.max(0, ends[1]) * u;
      if (up > 0) for (const n in p) p[n as keyof LimbPose].p.y += up;
      if (this.k >= 1) this.from = null;
    }
    for (const s of ['L', 'R'] as const) {
      const g = a.grips?.[s];
      // (a hand that had hold of nothing sets off from where it was)
      const free = u < 1 && !this.fromAct?.grips?.[s];
      const o = u < 1 ? (this.fromAct?.grips?.[s] ?? (g && this.fromHand[s])) : undefined;
      if (!g && !o) continue;
      if (!o || !g) grips[s] = { ...(g ?? o)!, w: g ? g.w * u : o!.w * (1 - u) };
      else {
        const mix = (a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 => a.clone().lerp(b, u).normalize();
        const palm = mix(o.palm, g.palm);
        const thumb = mix(o.thumb, g.thumb);
        if (palm.lengthSq() < 0.5) palm.copy(g.palm);
        if (thumb.lengthSq() < 0.5) thumb.copy(g.thumb);
        const at = o.at.clone().lerp(g.at, u);
        if (a.way?.[s]) at.addScaledVector(a.way[s]!, Math.sin(u * Math.PI));
        grips[s] = { at, palm, thumb, pole: mix(o.pole, g.pole), curl: o.curl + (g.curl - o.curl) * u, w: (o.w + (g.w - o.w) * u) * (free ? Math.min(1, this.k * 6) : 1) };
      }
    }
    this.last = p;
    this.lastAct = { pose: p, flat, grips };
    applyLimbs(this.e, p, 0, flat, grips);
  }

  /** From however they are now, into whatever they're next handed, over `seconds`. */
  ease(seconds: number): void {
    if (!this.last) return;
    this.fromAct = this.lastAct;
    this.from = blendLimbs(this.last, this.last, 0);
    this.fromHand = { L: handAt(this.last, 'L'), R: handAt(this.last, 'R') };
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
    this.lastAct = { pose: p, flat };
    applyLimbs(this.e, p, hands, flat);
  }
}
