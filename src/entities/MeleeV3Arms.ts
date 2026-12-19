import * as THREE from 'three';
import { FirstPersonArms, FirstPersonLegs, HAND, elbowToward, mixShape, type Grip, type HandShape } from './RaviVisual';

/**
 * The range's third quick melee (H, with MELEE V3 on): an uppercut that
 * lifts a man off his feet, and before he comes down, a second blow that
 * sends him away — a hook, the back of a fist, or a boot in the belly.
 *
 * While he's up he goes where Ravi goes: Ravi can keep walking, turning,
 * running, and the man hangs there in front of him until the second blow
 * lands. (He shouldn't, but it looks good.)
 *
 * Everything here is in the HOLD frame: Ravi's body, not his head. Its
 * origin is his eyes; −Z is the way his body faces, +X his right, +Y up. It
 * turns with him, tips a little with his view, and leans back as he watches
 * the man go up (`lean`). The man in the air is placed in this frame too, so
 * the blows land on him wherever Ravi looks.
 *
 * Each arm is keyframed: where the wrist is, which way the back of the hand
 * runs and the palm faces, which way the elbow wants to go, where the
 * shoulder is, and the hand's shape. The elbow is solved each frame from the
 * shoulder, the wrist and that pole (elbowToward), so it bends the way an
 * elbow does through the whole swing; the hand turns from key to key as one
 * rotation (slerp), never through a wrung-out wrist, and a fist is laid
 * along the forearm behind it (`lock`).
 */
export type Side = 'l' | 'r';
type Ease = 'io' | 'in' | 'out' | 'lin';

interface HK {
  t: number;
  /** The wrist. */
  p: THREE.Vector3;
  /** Back of the hand, wrist to knuckles; and which way the palm faces. */
  along: THREE.Vector3;
  palm: THREE.Vector3;
  /** Which way the elbow goes. */
  pole: THREE.Vector3;
  sh: THREE.Vector3;
  shape: HandShape;
  /** How it gets here from the key before. */
  ease: Ease;
  /**
   * 0..1: how far the hand is laid along the forearm the elbow ends up
   * giving it, rather than the way the key points it. A fist is thrown with
   * the wrist straight behind it, wherever the swing takes the arm.
   */
  lock: number;
}

interface NK {
  t: number;
  v: number;
  ease: Ease;
}

/** The kicking leg: the hip swung (rad: 0 straight out ahead, −π/2 hanging), turned in, and the knee bent. */
interface LegTrack {
  side: Side;
  hip: NK[];
  turn: NK[];
  knee: NK[];
}

export interface V3Move {
  name: string;
  /** The hand the uppercut comes from. */
  pops: Side;
  /** Seconds: the uppercut lands; the second blow starts (the swish); it lands; all over. */
  tPop: number;
  tWind: number;
  tHit: number;
  tEnd: number;
  r: HK[];
  l: HK[];
  /** The view turned with the body (rad, + to his left), and rolled. */
  yaw: NK[];
  roll: NK[];
  /** Leaning back to watch him go up (rad): tips the view and the hold frame both. */
  lean: NK[];
  leg: LegTrack | null;
  /**
   * Where the man's head is while he's up (hold frame, from tPop: the first
   * key is where it was as the fist landed), and how far he's tipped back.
   */
  fly: { x: NK[]; y: NK[]; z: NK[]; tilt: NK[] };
  /**
   * Ravi steps in to the second blow: from, to (s), and how far (m). He's
   * hung back out of arm's reach till then (the fly track closes the same
   * distance over the same time, so he stays put while Ravi comes to him).
   */
  stepIn: [number, number, number] | null;
  /** +1: the blow takes him off to Ravi's right; −1 to his left; 0 straight on, away. */
  side: number;
  blow: 'hook' | 'backfist' | 'kick' | 'none';
  /** Nobody there: the uppercut alone, into the air. */
  quick: boolean;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ hands
const FIST = HAND.fist;
const LOOSE = HAND.relaxed;

/** His right shoulder: where it sits; dropped and back to load an uppercut; driven up and forward into it. */
const SH = V(0.172, -0.22, 0.08);
const SH_LOAD = V(0.18, -0.27, 0.12);
const SH_DRIVE = V(0.15, -0.19, -0.02);
const SH_UP = V(0.15, -0.14, -0.03);

/** Where his right hip is (the kick's): just under the eyes, as the first-person legs have it. */
const HIP = V(0.1, -0.28, 0.1);

/**
 * Where the man stands for the uppercut (m, ahead of Ravi's eyes) — and so
 * where his head is as he's lifted.
 */
export const MEET = 0.58;
const HEAD0 = { y: -0.03, z: -MEET };

function key(t: number, p: THREE.Vector3, along: THREE.Vector3, palm: THREE.Vector3, pole: THREE.Vector3, sh: THREE.Vector3, shape: HandShape, ease: Ease = 'io', lock = 0): HK {
  // (the palm squared to the back of the hand, so the two always make a hand)
  const a = along.clone().normalize();
  const pm = palm.clone().addScaledVector(a, -palm.dot(a)).normalize();
  return { t, p: p.clone(), along: a, palm: pm, pole: pole.clone().normalize(), sh: sh.clone(), shape, ease, lock };
}
/** The same key with its hand laid along the forearm. */
const locked = (k: HK, lock = 0.85): HK => ({ ...k, lock });

/** The right hand's rest, down out of frame; the left is the mirror of it. */
const restR = (t: number, ease: Ease = 'io'): HK => key(t, V(0.25, -0.6, -0.1), V(-0.05, 0.25, -1), V(-0.95, -0.2, -0.05), V(0.5, -1, 0.3), SH, LOOSE, ease);
/** The right fist up in a guard, low by his chin. */
const guardR = (t: number, ease: Ease = 'io', y = -0.23): HK =>
  locked(key(t, V(0.2, y, -0.33), V(-0.25, 0.35, -0.9), V(-0.95, -0.2, 0.18), V(0.7, -1, 0.2), SH, FIST, ease), 0.7);

/**
 * The right uppercut: down by the hip, the shoulder dropped; up through his
 * chin (knuckles up, palm to Ravi, the elbow under the fist) at `t`; and on
 * up past Ravi's own eyes, driving him off his feet.
 */
function uppercutR(t: number): HK[] {
  return [
    locked(key(t - 0.065, V(0.16, -0.47, -0.22), V(-0.05, 0.85, -0.5), V(0, 0.5, 0.85), V(0.5, -1, 0.3), SH_LOAD, FIST, 'out'), 0.6),
    locked(key(t, V(0.02, -0.25, -0.443), V(-0.1, 0.92, -0.37), V(0, 0.37, 0.92), V(0.35, -1, 0.15), SH_DRIVE, FIST, 'in'), 0.75),
    locked(key(t + 0.07, V(0.06, 0.02, -0.43), V(-0.05, 1, -0.12), V(0, 0.12, 1), V(0.55, -1, 0.1), SH_UP, FIST, 'out'), 0.6)
  ];
}

const MIRROR = (v: THREE.Vector3): THREE.Vector3 => V(-v.x, v.y, v.z);

function mirrorKey(k: HK): HK {
  return { ...k, p: MIRROR(k.p), along: MIRROR(k.along), palm: MIRROR(k.palm), pole: MIRROR(k.pole), sh: MIRROR(k.sh) };
}

const nk = (t: number, v: number, ease: Ease = 'io'): NK => ({ t, v, ease });
const neg = (ks: NK[]): NK[] => ks.map((k) => ({ ...k, v: -k.v }));

/** The same move off the other hand (and foot), and the other way. */
export function mirrorMove(m: V3Move): V3Move {
  return {
    ...m,
    name: m.name + '-m',
    pops: m.pops === 'r' ? 'l' : 'r',
    r: m.l.map(mirrorKey),
    l: m.r.map(mirrorKey),
    yaw: neg(m.yaw),
    roll: neg(m.roll),
    leg: m.leg && { ...m.leg, side: m.leg.side === 'r' ? 'l' : 'r', turn: neg(m.leg.turn) },
    fly: { ...m.fly, x: neg(m.fly.x) },
    side: -m.side
  };
}

/**
 * HOOK: the right uppercut lifts him; the left, up in a guard, draws back
 * wide as he goes up — elbow out, the body coiled — and comes round through
 * the side of his head while he's still in the air. Off to the right.
 */
const HOOK: V3Move = {
  name: 'hook',
  pops: 'r',
  tPop: 0.14,
  tWind: 0.42,
  tHit: 0.5,
  tEnd: 0.86,
  stepIn: [0.42, 0.5, 0.36],
  side: 1,
  blow: 'hook',
  quick: false,
  r: [
    restR(0),
    ...uppercutR(0.14),
    // back down into a guard; pulled back as the body turns into the hook
    guardR(0.34),
    guardR(0.44),
    guardR(0.5, 'io', -0.25),
    guardR(0.6, 'io', -0.27),
    restR(0.86)
  ],
  l: [
    mirrorKey(restR(0)),
    // Up into a guard while the right goes in
    mirrorKey(guardR(0.12, 'out', -0.24)),
    // Drawn back wide as he goes up: elbow out, the shoulder back
    locked(key(0.32, V(-0.37, 0.03, -0.18), V(0.25, 0.15, -1), V(1, 0, 0.25), V(-1, 0.3, 0.5), V(-0.2, -0.18, 0.14), FIST)),
    locked(key(0.42, V(-0.4, 0.06, -0.15), V(0.25, 0.2, -1), V(1, 0, 0.25), V(-1, 0.35, 0.5), V(-0.205, -0.17, 0.15), FIST)),
    // Round through the side of his head: the elbow out level with it, the shoulder come round
    locked(key(0.5, V(-0.258, 0.164, -0.456), V(0.6, 0.08, -0.8), V(0.8, 0, 0.6), V(-1, 0.35, 0.2), V(-0.14, -0.1, -0.07), FIST, 'in')),
    // and on across, dropping: the elbow comes down under it, out of his eyes
    locked(key(0.6, V(0.08, 0.0, -0.47), V(0.6, 0.3, -0.75), V(0.75, 0, 0.65), V(-0.2, -1, 0.3), V(-0.08, -0.16, -0.06), FIST, 'out')),
    mirrorKey(restR(0.86))
  ],
  yaw: [nk(0, 0), nk(0.075, -0.03), nk(0.14, 0.04, 'in'), nk(0.32, 0.07), nk(0.42, 0.09), nk(0.5, -0.03, 'in'), nk(0.6, -0.09, 'out'), nk(0.86, 0)],
  roll: [nk(0, 0), nk(0.14, -0.02), nk(0.32, 0.025), nk(0.42, 0.03), nk(0.5, -0.02, 'in'), nk(0.6, -0.035, 'out'), nk(0.86, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.14, -0.01), nk(0.27, 0.26, 'out'), nk(0.42, 0.28), nk(0.5, 0.24), nk(0.62, 0.12), nk(0.86, 0)],
  leg: null,
  fly: {
    x: [nk(0.14, 0), nk(0.34, -0.05), nk(0.5, -0.08)],
    y: [nk(0.14, HEAD0.y), nk(0.22, 0.15, 'out'), nk(0.34, 0.25, 'out'), nk(0.42, 0.23), nk(0.5, 0.17)],
    z: [nk(0.14, HEAD0.z), nk(0.3, -0.88, 'out'), nk(0.42, -0.92), nk(0.5, -0.56, 'lin')],
    tilt: [nk(0.14, 0), nk(0.22, 0.08, 'out'), nk(0.5, 0)]
  }
};

/**
 * BACKFIST: the left uppercut this time; the right folds across his chest,
 * the fist up by his left collarbone, and the back of it whips out across
 * the man's face as he hangs there. Off to the right.
 */
const BACKFIST: V3Move = {
  name: 'backfist',
  pops: 'l',
  tPop: 0.14,
  tWind: 0.42,
  tHit: 0.5,
  tEnd: 0.88,
  stepIn: [0.42, 0.5, 0.34],
  side: 1,
  blow: 'backfist',
  quick: false,
  l: [mirrorKey(restR(0)), ...uppercutR(0.14).map(mirrorKey), mirrorKey(guardR(0.34)), mirrorKey(guardR(0.5, 'io', -0.25)), mirrorKey(guardR(0.62, 'io', -0.27)), mirrorKey(restR(0.88))],
  r: [
    restR(0),
    guardR(0.12, 'out', -0.24),
    // Folded across under his chin, the fist by his left collarbone, the elbow down and out in front: under his eyes, not over them
    locked(key(0.33, V(-0.1, -0.14, -0.27), V(-0.96, 0.2, -0.15), V(-0.2, -0.1, 1), V(0.5, -0.75, -0.6), V(0.12, -0.19, -0.03), FIST)),
    locked(key(0.42, V(-0.12, -0.12, -0.25), V(-0.96, 0.24, -0.12), V(-0.2, -0.1, 1), V(0.5, -0.7, -0.6), V(0.115, -0.19, -0.04), FIST)),
    // Out: the back of the fist through his face, the arm all but straight
    locked(key(0.5, V(-0.077, 0.11, -0.461), V(0.15, 0.12, -1), V(-1, 0, -0.1), V(0.6, -1, 0.1), V(0.13, -0.15, -0.04), FIST, 'in')),
    locked(key(0.6, V(0.33, 0.1, -0.33), V(0.7, 0.12, -0.7), V(-0.7, 0, -0.7), V(0.7, -1, 0.3), V(0.16, -0.16, 0.0), FIST, 'out')),
    restR(0.88)
  ],
  yaw: [nk(0, 0), nk(0.075, 0.03), nk(0.14, -0.04, 'in'), nk(0.33, 0.07), nk(0.42, 0.09), nk(0.5, -0.02, 'in'), nk(0.6, -0.1, 'out'), nk(0.88, 0)],
  roll: [nk(0, 0), nk(0.14, 0.02), nk(0.33, 0.03), nk(0.42, 0.035), nk(0.5, -0.02, 'in'), nk(0.6, -0.03, 'out'), nk(0.88, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.14, -0.01), nk(0.27, 0.25, 'out'), nk(0.42, 0.26), nk(0.5, 0.22), nk(0.62, 0.1), nk(0.88, 0)],
  leg: null,
  fly: {
    x: [nk(0.14, 0), nk(0.34, 0.04), nk(0.5, 0.05)],
    y: [nk(0.14, HEAD0.y), nk(0.22, 0.14, 'out'), nk(0.34, 0.22, 'out'), nk(0.42, 0.19), nk(0.5, 0.12)],
    z: [nk(0.14, HEAD0.z), nk(0.3, -0.86, 'out'), nk(0.42, -0.9), nk(0.5, -0.56, 'lin')],
    tilt: [nk(0.14, 0), nk(0.22, 0.08, 'out'), nk(0.5, 0)]
  }
};

/**
 * KICK: the right uppercut lifts him and he goes up and back; both fists up
 * in a guard, the right knee comes up and the boot drives out flat into his
 * belly while he's still off the ground. Straight away from Ravi.
 */
const KICK: V3Move = {
  name: 'kick',
  pops: 'r',
  tPop: 0.14,
  tWind: 0.38,
  tHit: 0.5,
  tEnd: 0.9,
  stepIn: null,
  side: 0,
  blow: 'kick',
  quick: false,
  r: [restR(0), ...uppercutR(0.14), guardR(0.34), guardR(0.46, 'io', -0.21), guardR(0.56, 'io', -0.27), guardR(0.7, 'io', -0.25), restR(0.9)],
  l: [
    mirrorKey(restR(0)),
    mirrorKey(guardR(0.12, 'out', -0.24)),
    mirrorKey(guardR(0.34, 'io', -0.22)),
    mirrorKey(guardR(0.46, 'io', -0.2)),
    mirrorKey(guardR(0.56, 'io', -0.26)),
    mirrorKey(guardR(0.7, 'io', -0.25)),
    mirrorKey(restR(0.9))
  ],
  yaw: [nk(0, 0), nk(0.075, -0.03), nk(0.14, 0.04, 'in'), nk(0.36, 0.0), nk(0.5, -0.03, 'in'), nk(0.6, -0.02), nk(0.9, 0)],
  roll: [nk(0, 0), nk(0.14, -0.02), nk(0.36, 0.0), nk(0.5, 0.025, 'in'), nk(0.62, 0.015), nk(0.9, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.14, -0.01), nk(0.27, 0.2, 'out'), nk(0.4, 0.08), nk(0.5, 0.04, 'in'), nk(0.62, 0.02), nk(0.9, 0)],
  leg: {
    side: 'r',
    // Hanging; the knee up and tucked; snapped out flat into him; a moment there; back down
    hip: [nk(0, -1.5), nk(0.26, -1.45), nk(0.4, -0.55, 'out'), nk(0.5, -0.05, 'in'), nk(0.57, -0.1, 'out'), nk(0.86, -1.45)],
    turn: [nk(0, 0), nk(0.4, 0.02), nk(0.5, 0.05), nk(0.86, 0)],
    knee: [nk(0, 0.3), nk(0.26, 0.45), nk(0.4, 2.0, 'out'), nk(0.5, 0.12, 'in'), nk(0.57, 0.3, 'out'), nk(0.86, 0.35)]
  },
  fly: {
    x: [nk(0.14, 0), nk(0.5, 0.02)],
    y: [nk(0.14, HEAD0.y), nk(0.22, 0.14, 'out'), nk(0.34, 0.22, 'out'), nk(0.5, 0.15, 'in')],
    z: [nk(0.14, HEAD0.z), nk(0.32, -0.97, 'out'), nk(0.5, -1.06)],
    tilt: [nk(0.14, 0), nk(0.22, 0.08, 'out'), nk(0.5, 0)]
  }
};

export const MOVES: V3Move[] = [HOOK, BACKFIST, KICK];

/** Nobody in reach: the uppercut alone, at the air, quick. */
const WHIFF: V3Move = {
  name: 'uppercut',
  pops: 'r',
  tPop: 0.14,
  tWind: 0.04,
  tHit: 0.14,
  tEnd: 0.46,
  stepIn: null,
  side: 0,
  blow: 'none',
  quick: true,
  r: [restR(0), ...uppercutR(0.14), restR(0.46)],
  l: [mirrorKey(restR(0)), mirrorKey(guardR(0.12, 'out', -0.24)), mirrorKey(guardR(0.26, 'io', -0.24)), mirrorKey(restR(0.46))],
  yaw: [nk(0, 0), nk(0.075, -0.03), nk(0.14, 0.04, 'in'), nk(0.46, 0)],
  roll: [nk(0, 0), nk(0.14, -0.02), nk(0.46, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.2, 0.06), nk(0.46, 0)],
  leg: null,
  fly: { x: [nk(0, 0)], y: [nk(0, 0)], z: [nk(0, 0)], tilt: [nk(0, 0)] }
};
export const QUICK: V3Move[] = [WHIFF];

// ------------------------------------------------------------------ sampling

const EASE: Record<Ease, (x: number) => number> = {
  io: (x) => x * x * (3 - 2 * x),
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) * (1 - x) * (1 - x),
  lin: (x) => x
};

function span<T extends { t: number; ease: Ease }>(ks: T[], t: number): { a: T; b: T; k: number } {
  if (t <= ks[0].t) return { a: ks[0], b: ks[0], k: 0 };
  for (let i = 1; i < ks.length; i++) {
    if (t < ks[i].t) {
      const a = ks[i - 1];
      const b = ks[i];
      return { a, b, k: EASE[b.ease]((t - a.t) / Math.max(1e-4, b.t - a.t)) };
    }
  }
  const z = ks[ks.length - 1];
  return { a: z, b: z, k: 0 };
}

function num(ks: NK[], t: number): number {
  const { a, b, k } = span(ks, t);
  return a.v + (b.v - a.v) * k;
}

/** The hand's turn: −Z its back (wrist to knuckles), −Y its palm. */
function handQ(along: THREE.Vector3, palm: THREE.Vector3): THREE.Quaternion {
  const z = along.clone().negate().normalize();
  const y = palm.clone().negate().addScaledVector(z, palm.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

interface Pose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  pole: THREE.Vector3;
  sh: THREE.Vector3;
  shape: HandShape;
  lock: number;
}

function sample(ks: HK[], t: number): Pose {
  const { a, b, k } = span(ks, t);
  return {
    p: a.p.clone().lerp(b.p, k),
    q: handQ(a.along, a.palm).slerp(handQ(b.along, b.palm), k),
    pole: a.pole.clone().lerp(b.pole, k).normalize(),
    sh: a.sh.clone().lerp(b.sh, k),
    shape: a === b ? a.shape : mixShape(a.shape, b.shape, k),
    lock: a.lock + (b.lock - a.lock) * k
  };
}

// ------------------------------------------------------------------ the arms (and a leg)

export class MeleeV3Arms {
  readonly root = new THREE.Group();
  private hands: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  /** Each arm's grip: the anchor is the wrist, turned as the hand; only `toward` (the elbow) and the shape change. */
  private grips: Record<Side, Grip> = {
    l: { wrist: V(0, 0, 0), along: V(0, 0, -1), palm: V(0, -1, 0), toward: V(0, 0, 1), shape: LOOSE },
    r: { wrist: V(0, 0, 0), along: V(0, 0, -1), palm: V(0, -1, 0), toward: V(0, 0, 1), shape: LOOSE }
  };
  private arms: FirstPersonArms;
  /** The kicking leg: hip joints (built along −Z, so rotation.x swings them up), and how bent each knee is. */
  private hips: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private knee: Record<Side, number> = { l: 0, r: 0 };
  private legs: FirstPersonLegs;
  private move: V3Move | null = null;
  private t = -1;
  /** The view's own turn, roll and lean back this frame (rad): the scene adds them to the camera. */
  camYaw = 0;
  camRoll = 0;
  camPitch = 0;

  constructor(readonly camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.hands.l, this.hands.r);
    this.arms = new FirstPersonArms(this.root, camera);
    this.hips.r.position.copy(HIP);
    this.hips.l.position.copy(MIRROR(HIP));
    for (const sd of ['l', 'r'] as Side[]) {
      this.hips[sd].visible = false;
      this.root.add(this.hips[sd]);
    }
    this.legs = new FirstPersonLegs(this.root, camera, 0x0a0e16)
      .set('r', this.hips.r, () => this.knee.r)
      .set('l', this.hips.l, () => this.knee.l)
      .lengthen(1.15);
    this.root.visible = false;
  }

  get busy(): boolean {
    return this.t >= 0;
  }

  get time(): number {
    return this.t;
  }

  get current(): V3Move | null {
    return this.move;
  }

  play(m: V3Move): void {
    this.move = m;
    this.t = 0;
    this.root.visible = true;
    for (const sd of ['l', 'r'] as Side[]) this.hips[sd].visible = !!m.leg && m.leg.side === sd;
  }

  stop(): void {
    this.move = null;
    this.t = -1;
    this.camYaw = this.camRoll = this.camPitch = 0;
    this.root.visible = false;
  }

  /** On, on: dt (scaled: a hit-stop holds the arms where they are). */
  advance(dt: number): void {
    if (!this.move || this.t < 0) return;
    this.t += dt;
    const m = this.move;
    const t = this.t;
    if (t >= m.tEnd) {
      this.stop();
      return;
    }
    this.camYaw = num(m.yaw, t);
    this.camRoll = num(m.roll, t);
    this.camPitch = num(m.lean, t);
  }

  /** Where his head is to be while he's in the air (hold frame, into `out`); returns how far he's tipped back (rad). */
  flyAt(t: number, out: THREE.Vector3): number {
    const f = this.move!.fly;
    out.set(num(f.x, t), num(f.y, t), num(f.z, t));
    return num(f.tilt, t);
  }

  /**
   * Lay the arms (and the leg): `holdQ` is the hold frame (world turn: his
   * body's heading, tipped with his view and leaning back). Call once the
   * camera is where it's drawn.
   */
  pose(holdQ: THREE.Quaternion): void {
    const m = this.move;
    if (!m || this.t < 0) return;
    const cam = this.camera;
    cam.updateMatrixWorld(true);
    const camQ = cam.getWorldQuaternion(new THREE.Quaternion());
    // root: camera space → hold frame
    this.root.quaternion.copy(camQ).invert().multiply(holdQ);
    this.root.position.set(0, 0, 0);
    const ready = this.arms.ready;
    for (const sd of ['l', 'r'] as Side[]) {
      const s = sample(m[sd], this.t);
      const g = this.grips[sd];
      g.shape = s.shape;
      if (ready) {
        const elbow = elbowToward(s.p, s.sh, s.pole);
        if (s.lock > 0.001) {
          // (the back of the hand brought round onto the forearm's line; the palm keeps its side)
          const along = V(0, 0, -1).applyQuaternion(s.q).lerp(elbow.clone().negate(), s.lock).normalize();
          s.q.copy(handQ(along, V(0, -1, 0).applyQuaternion(s.q)));
        }
        g.toward.copy(elbow.applyQuaternion(s.q.clone().invert())).normalize();
      }
      const h = this.hands[sd];
      h.position.copy(s.p);
      h.quaternion.copy(s.q);
      this.arms.set(sd, h, g).shoulder(sd, s.sh.clone().applyQuaternion(this.root.quaternion));
    }
    if (m.leg) {
      const L = m.leg;
      const sg = L.side === 'r' ? 1 : -1;
      this.hips[L.side].rotation.set(num(L.hip, this.t), num(L.turn, this.t) * sg, -0.03 * sg, 'YXZ');
      this.knee[L.side] = num(L.knee, this.t);
    }
    this.root.updateMatrixWorld(true);
    this.arms.update();
    if (m.leg) this.legs.update();
  }

  /** Where the sole of the kicking boot is now (world), roughly. */
  bootWorld(out: THREE.Vector3): THREE.Vector3 | null {
    const L = this.move?.leg;
    if (!L) return null;
    const h = this.hips[L.side];
    h.updateWorldMatrix(true, false);
    const k = this.knee[L.side];
    // thigh then shin, as the legs are drawn (lengthened)
    const knee = V(0, 0, -0.49);
    const foot = knee.add(V(0, -Math.sin(k), -Math.cos(k)).multiplyScalar(0.5));
    return out.copy(foot).applyMatrix4(h.matrixWorld);
  }

  /** Test hook: one arm's upper-arm joint (world), or null before the model is in. */
  shoulderWorld(sd: Side): THREE.Vector3 | null {
    let found: THREE.Object3D | null = null;
    this.root.traverse((o) => {
      if (o.name === `upperarm_${sd}`) found = o;
    });
    return found ? (found as THREE.Object3D).getWorldPosition(new THREE.Vector3()) : null;
  }
}
