import * as THREE from 'three';
import { FirstPersonArms, HAND, elbowToward, mixShape, type Grip, type HandShape } from './RaviVisual';

/**
 * The range's third quick melee (H, with MELEE V3 on): both of Ravi's arms,
 * and a man in them. One hand shoots out and pinches him by the throat (or
 * both take him by the shirt), hoists him off his feet and holds him up out
 * in front while Ravi keeps walking, then the other hand comes round and
 * swipes him away sideways — or both arms heave him off to the side.
 *
 * Everything here is in the HOLD frame: Ravi's body, not his head. Its
 * origin is his eyes; −Z is the way his body faces, +X his right, +Y up. It
 * turns with him and tips only part of the way his view does (the scene
 * sets it), so looking about while he holds a man doesn't swing the man
 * through the floor. The shoulders are in it too, and move: back as an arm
 * cocks, round and forward as it swings, up as it lifts — that's the body
 * turning into the blow.
 *
 * Each arm is keyframed: where the wrist is, which way the back of the hand
 * runs and the palm faces, which way the elbow wants to go, where the
 * shoulder is, and the hand's shape. The elbow is solved each frame from the
 * shoulder, the wrist and that pole (elbowToward), so it bends the way an
 * elbow does through the whole swing; the hand turns from key to key as one
 * rotation (slerp), never through a wrung-out wrist.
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

export interface V3Move {
  name: string;
  /** Who has hold of him: one hand by the throat, or both in his shirt. */
  holds: Side | 'both';
  hold: 'throat' | 'collar';
  /** Seconds: the hand closes on him; the blow lands (or he's let go of); all over. */
  tGrab: number;
  tHit: number;
  tEnd: number;
  /** The swipe begins (the swish). */
  tWind: number;
  r: HK[];
  l: HK[];
  /** The view turned with the body (rad, + to his left), rolled, and lifted. */
  yaw: NK[];
  roll: NK[];
  pitch: NK[];
  /** +1: he goes off to Ravi's right; −1 to his left. */
  side: number;
  /** A fist to the head, the back of a fist to the head, or thrown. */
  blow: 'hook' | 'backfist' | 'hurl';
  /** No one to take hold of: a quick swipe at whoever's there. */
  quick: boolean;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const N = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).normalize();

// ------------------------------------------------------------------ hands
/** Reaching for him: open, fingers spread and a little hooked. */
const CLAW: HandShape = { fingers: [[16, 22, 14], [14, 20, 12], [16, 22, 14], [20, 26, 16]], thumb: [-0.15, 0.05, 0.08], spread: 12 };
/** Clamped round a throat: fingers hooked hard into the side of it, the thumb round the other. */
const THROAT: HandShape = { fingers: [[46, 62, 40], [50, 64, 42], [54, 66, 44], [58, 70, 46]], thumb: [0.42, 0.35, 0.25], spread: 3 };
/** Fistfuls of his shirt. */
const CLENCH: HandShape = mixShape(HAND.fist, HAND.relaxed, 0.12);
/** Let go of him: thrown open. */
const FLUNG: HandShape = { fingers: [[6, 8, 4], [5, 7, 4], [7, 9, 5], [9, 11, 6]], thumb: [-0.1, 0.1, 0.1], spread: 10 };
const FIST = HAND.fist;
const LOOSE = HAND.relaxed;

/** His shoulders: where they sit, coming forward into a reach, and up under a lift. */
const SH = V(0.172, -0.22, 0.08);
const SH_REACH = V(0.165, -0.2, 0.0);
const SH_LIFT = V(0.155, -0.13, -0.03);

/** Where a hand grips him, from its wrist, in the hand's own frame (along the back of it, out of the palm). */
const GRIP_AT: Record<V3Move['hold'], { along: number; palm: number }> = {
  throat: { along: 0.1, palm: 0.04 },
  collar: { along: 0.07, palm: 0.028 }
};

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

// The throat: in, closed on it, up, held
const reachThroat = (t: number): HK => key(t, V(0.1, -0.29, -0.4), V(-0.08, 0.6, -0.8), V(0.02, -0.8, -0.6), V(0.7, -1, 0.2), SH_REACH, CLAW, 'out');
const grabThroat = (t: number): HK => key(t, V(0.07, -0.28, -0.45), V(-0.05, 0.8, -0.6), V(0, -0.6, -0.8), V(0.8, -1, 0.1), SH_REACH, THROAT, 'out');
const liftThroat = (t: number, y = 0.03): HK => key(t, V(0.05, y, -0.44), V(-0.05, 0.95, -0.3), V(0, -0.3, -0.95), V(0.9, -0.8, 0.3), SH_LIFT, THROAT, 'io');

const MIRROR = (v: THREE.Vector3): THREE.Vector3 => V(-v.x, v.y, v.z);

function mirrorKey(k: HK): HK {
  return { ...k, p: MIRROR(k.p), along: MIRROR(k.along), palm: MIRROR(k.palm), pole: MIRROR(k.pole), sh: MIRROR(k.sh) };
}

/** The same move off the other hand, and the other way. */
export function mirrorMove(m: V3Move): V3Move {
  const neg = (ks: NK[]): NK[] => ks.map((k) => ({ ...k, v: -k.v }));
  return {
    ...m,
    name: m.name + '-m',
    holds: m.holds === 'both' ? 'both' : m.holds === 'r' ? 'l' : 'r',
    r: m.l.map(mirrorKey),
    l: m.r.map(mirrorKey),
    yaw: neg(m.yaw),
    roll: neg(m.roll),
    side: -m.side
  };
}

const nk = (t: number, v: number, ease: Ease = 'io'): NK => ({ t, v, ease });

/**
 * HOOK: his right hand on the man's throat, up off his feet; the left comes
 * up into a guard while he's carried, draws back wide — elbow up, the
 * shoulder back — and swings round through the side of his head. The right
 * pulls him into it a little and lets go as it lands: he goes off to the
 * right.
 */
const HOOK: V3Move = {
  name: 'hook',
  holds: 'r',
  hold: 'throat',
  tGrab: 0.1,
  tWind: 0.62,
  tHit: 0.76,
  tEnd: 1.12,
  side: 1,
  blow: 'hook',
  quick: false,
  r: [
    restR(0),
    reachThroat(0.07),
    grabThroat(0.1),
    liftThroat(0.3),
    liftThroat(0.56, 0.06),
    // Drags him down and across into it
    key(0.69, V(0.0, -0.12, -0.42), V(-0.1, 0.92, -0.4), V(0, -0.4, -0.92), V(0.9, -0.8, 0.3), V(0.15, -0.17, -0.03), THROAT),
    key(0.76, V(0.01, -0.12, -0.42), V(-0.1, 0.92, -0.4), V(0, -0.4, -0.92), V(0.9, -0.8, 0.3), V(0.15, -0.17, -0.03), THROAT),
    // and lets go as it lands
    key(0.8, V(0.13, -0.17, -0.41), V(-0.05, 0.85, -0.5), V(0, -0.5, -0.85), V(0.9, -0.8, 0.3), V(0.16, -0.18, -0.01), FLUNG, 'out'),
    key(0.88, V(0.3, -0.44, -0.26), V(-0.1, 0.6, -0.8), V(-0.2, -0.8, -0.6), V(0.6, -1, 0.2), SH, LOOSE, 'out'),
    restR(1.12)
  ],
  l: [
    mirrorKey(restR(0)),
    mirrorKey(restR(0.38)),
    // Up into a guard, low on the left
    locked(key(0.56, V(-0.22, -0.22, -0.34), V(0.25, 0.35, -0.9), V(0.95, -0.2, 0.18), V(-0.7, -1, 0.2), V(-0.172, -0.22, 0.08), FIST), 0.7),
    // Drawn back wide: elbow out, the shoulder back
    locked(key(0.69, V(-0.4, -0.02, -0.16), V(0.25, 0.15, -1), V(1, 0, 0.25), V(-1, 0.3, 0.5), V(-0.2, -0.2, 0.14), FIST)),
    // Round through the side of his jaw: the elbow out level with it, the shoulder kept down
    locked(key(0.76, V(-0.15, 0.07, -0.43), V(0.6, 0.1, -0.8), V(0.8, 0, 0.6), V(-1, 0.4, 0.2), V(-0.15, -0.19, 0.0), FIST, 'in')),
    // and on across, dropping: the elbow comes down under it, out of his eyes
    locked(key(0.88, V(0.12, -0.1, -0.46), V(0.6, 0.35, -0.7), V(0.75, 0, 0.65), V(-0.2, -1, 0.3), V(-0.08, -0.17, -0.05), FIST, 'out')),
    mirrorKey(restR(1.12))
  ],
  yaw: [nk(0, 0), nk(0.3, 0), nk(0.56, 0.02), nk(0.69, 0.08), nk(0.76, -0.03, 'in'), nk(0.88, -0.09, 'out'), nk(1.12, 0)],
  roll: [nk(0, 0), nk(0.56, 0), nk(0.69, 0.03), nk(0.76, -0.02, 'in'), nk(0.88, -0.035, 'out'), nk(1.12, 0)],
  pitch: [nk(0, 0), nk(0.1, -0.02, 'out'), nk(0.3, 0.05), nk(0.56, 0.04), nk(0.76, 0.02), nk(1.12, 0)]
};

/**
 * BACKFIST: his left hand on the throat this time; the right folds across
 * his chest, the fist up by his left ear, and the back of it whips out
 * across the man's jaw. The left draws him in towards it and lets go: off
 * to the right.
 */
const BACKFIST: V3Move = {
  name: 'backfist',
  holds: 'l',
  hold: 'throat',
  tGrab: 0.1,
  tWind: 0.62,
  tHit: 0.75,
  tEnd: 1.12,
  side: 1,
  blow: 'backfist',
  quick: false,
  l: [
    mirrorKey(restR(0)),
    mirrorKey(reachThroat(0.07)),
    mirrorKey(grabThroat(0.1)),
    mirrorKey(liftThroat(0.3)),
    mirrorKey(liftThroat(0.56, 0.06)),
    key(0.68, V(0.05, -0.14, -0.4), V(0.12, 0.92, -0.4), V(0, -0.4, -0.92), V(-0.9, -0.8, 0.3), V(-0.14, -0.17, -0.04), THROAT),
    key(0.75, V(0.04, -0.14, -0.4), V(0.12, 0.92, -0.4), V(0, -0.4, -0.92), V(-0.9, -0.8, 0.3), V(-0.14, -0.17, -0.04), THROAT),
    key(0.79, V(-0.08, -0.17, -0.4), V(0.05, 0.85, -0.5), V(0, -0.5, -0.85), V(-0.9, -0.8, 0.3), V(-0.15, -0.18, -0.02), FLUNG, 'out'),
    key(0.87, V(-0.3, -0.44, -0.26), V(0.1, 0.6, -0.8), V(0.2, -0.8, -0.6), V(-0.6, -1, 0.2), MIRROR(SH), LOOSE, 'out'),
    mirrorKey(restR(1.12))
  ],
  r: [
    restR(0),
    restR(0.38),
    locked(key(0.55, V(0.22, -0.22, -0.34), V(-0.25, 0.35, -0.9), V(-0.95, -0.2, 0.18), V(0.7, -1, 0.2), SH, FIST), 0.7),
    // Folded across his chest, the fist up by his left collarbone, thumb up, the elbow out in front
    locked(key(0.68, V(-0.13, 0.03, -0.22), V(-0.96, 0.14, -0.19), V(-0.2, 0, 1), V(0.6, -0.2, -1), V(0.12, -0.2, -0.03), FIST)),
    // Out: the back of the fist through his jaw, the arm all but straight
    locked(key(0.75, V(-0.1, 0.05, -0.43), V(0.1, 0.15, -1), V(-1, 0, -0.1), V(0.6, -1, 0.1), V(0.13, -0.17, -0.04), FIST, 'in')),
    locked(key(0.88, V(0.32, 0.06, -0.34), V(0.7, 0.1, -0.7), V(-0.7, 0, -0.7), V(0.7, -1, 0.3), V(0.16, -0.16, 0.0), FIST, 'out')),
    restR(1.12)
  ],
  yaw: [nk(0, 0), nk(0.3, 0), nk(0.55, 0.01), nk(0.68, 0.09), nk(0.75, -0.02, 'in'), nk(0.88, -0.1, 'out'), nk(1.12, 0)],
  roll: [nk(0, 0), nk(0.55, 0), nk(0.68, 0.035), nk(0.75, -0.02, 'in'), nk(0.88, -0.03, 'out'), nk(1.12, 0)],
  pitch: [nk(0, 0), nk(0.1, -0.02, 'out'), nk(0.3, 0.05), nk(0.55, 0.04), nk(0.75, 0.02), nk(1.12, 0)]
};

/**
 * HURL: both fists in his shirt, up off his feet; carried, swung round to
 * the right — the body coiling with it — and heaved off to the left, let go
 * of halfway through the swing.
 */
const lapelR = (t: number, p: THREE.Vector3, sh: THREE.Vector3, shape: HandShape, ease: Ease = 'io'): HK =>
  key(t, p, V(-0.2, 0.3, -0.93), V(-0.9, -0.3, 0.1), V(0.8, -1, 0.1), sh, shape, ease);
const lapelL = (t: number, p: THREE.Vector3, sh: THREE.Vector3, shape: HandShape, ease: Ease = 'io'): HK =>
  key(t, p, V(0.2, 0.3, -0.93), V(0.9, -0.3, 0.1), V(-0.8, -1, 0.1), sh, shape, ease);
const HURL: V3Move = {
  name: 'hurl',
  holds: 'both',
  hold: 'collar',
  tGrab: 0.11,
  tWind: 0.66,
  tHit: 0.75,
  tEnd: 1.14,
  side: -1,
  blow: 'hurl',
  quick: false,
  r: [
    restR(0),
    lapelR(0.08, V(0.12, -0.33, -0.36), SH_REACH, CLAW, 'out'),
    lapelR(0.11, V(0.08, -0.36, -0.38), SH_REACH, CLENCH, 'out'),
    lapelR(0.32, V(0.09, -0.03, -0.4), SH_LIFT, CLENCH),
    lapelR(0.52, V(0.09, -0.02, -0.4), SH_LIFT, CLENCH),
    // Swung round to the right, coiled
    locked(lapelR(0.66, V(0.26, 0.05, -0.32), V(0.19, -0.16, 0.08), CLENCH), 0.5),
    // and heaved across to the left: let go
    locked(key(0.75, V(-0.06, 0.02, -0.44), V(-0.6, 0.3, -0.75), V(-0.75, -0.2, 0.6), V(0.8, -1, 0.0), V(0.13, -0.15, -0.06), FLUNG, 'in'), 0.6),
    locked(key(0.88, V(-0.2, -0.12, -0.38), V(-0.7, 0.1, -0.7), V(-0.6, -0.4, 0.6), V(0.6, -1, -0.1), V(0.12, -0.17, -0.04), LOOSE, 'out'), 0.6),
    restR(1.14)
  ],
  l: [
    mirrorKey(restR(0)),
    lapelL(0.08, V(-0.12, -0.33, -0.36), MIRROR(SH_REACH), CLAW, 'out'),
    lapelL(0.11, V(-0.08, -0.36, -0.38), MIRROR(SH_REACH), CLENCH, 'out'),
    lapelL(0.32, V(-0.09, -0.03, -0.4), MIRROR(SH_LIFT), CLENCH),
    lapelL(0.52, V(-0.09, -0.02, -0.4), MIRROR(SH_LIFT), CLENCH),
    locked(lapelL(0.66, V(0.08, 0.07, -0.42), V(-0.13, -0.15, -0.06), CLENCH), 0.5),
    locked(key(0.75, V(-0.26, 0.0, -0.34), V(-0.3, 0.3, -0.9), V(0.95, -0.1, -0.3), V(-1, -0.6, 0.3), V(-0.2, -0.17, 0.08), FLUNG, 'in'), 0.6),
    locked(key(0.88, V(-0.36, -0.16, -0.2), V(-0.5, 0.1, -0.85), V(0.85, -0.2, -0.5), V(-1, -0.8, 0.4), V(-0.2, -0.2, 0.1), LOOSE, 'out'), 0.6),
    mirrorKey(restR(1.14))
  ],
  yaw: [nk(0, 0), nk(0.32, 0), nk(0.52, -0.01), nk(0.66, -0.11), nk(0.75, 0.05, 'in'), nk(0.88, 0.13, 'out'), nk(1.14, 0)],
  roll: [nk(0, 0), nk(0.52, 0), nk(0.66, -0.035), nk(0.75, 0.03, 'in'), nk(0.88, 0.04, 'out'), nk(1.14, 0)],
  pitch: [nk(0, 0), nk(0.11, -0.02, 'out'), nk(0.32, 0.05), nk(0.52, 0.04), nk(0.75, 0.0), nk(1.14, 0)]
};

export const MOVES: V3Move[] = [HOOK, BACKFIST, HURL];

/**
 * Nobody near enough to take hold of: just the swipe, quick — the striking
 * hand straight up from its rest, drawn back and through. (From HOOK and
 * BACKFIST; the holding hand stays down.)
 */
function quickOf(m: V3Move): V3Move {
  const striker: Side = m.holds === 'r' ? 'l' : 'r';
  const holder: Side = striker === 'r' ? 'l' : 'r';
  const keys = m[striker];
  // (every striking track ends wind-up, blow, follow-through, rest)
  const from = keys.length - 4;
  const shift = keys[from].t - 0.13;
  const swing = keys.slice(from, keys.length - 1).map((k) => ({ ...k, t: k.t - shift }));
  const end = swing[swing.length - 1].t + 0.2;
  const rest = (sd: Side, t: number): HK => (sd === 'r' ? restR(t) : mirrorKey(restR(t)));
  const time = (ks: NK[]): NK[] => [nk(0, 0), ...ks.filter((k) => k.t >= m.tWind && k.t < m.tEnd).map((k) => ({ ...k, t: k.t - shift })), nk(end, 0)];
  const out: V3Move = {
    ...m,
    name: m.name + '-quick',
    quick: true,
    tGrab: -1,
    tWind: 0.04,
    tHit: m.tHit - shift,
    tEnd: end,
    yaw: time(m.yaw),
    roll: time(m.roll),
    pitch: [nk(0, 0), nk(end, 0)]
  };
  out[striker] = [rest(striker, 0), ...swing, rest(striker, end)];
  out[holder] = [rest(holder, 0), rest(holder, end)];
  return out;
}

export const QUICK: V3Move[] = [quickOf(HOOK), quickOf(BACKFIST)];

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

// ------------------------------------------------------------------ the arms

export class MeleeV3Arms {
  readonly root = new THREE.Group();
  private hands: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  /** Each arm's grip: the anchor is the wrist, turned as the hand; only `toward` (the elbow) and the shape change. */
  private grips: Record<Side, Grip> = {
    l: { wrist: V(0, 0, 0), along: V(0, 0, -1), palm: V(0, -1, 0), toward: V(0, 0, 1), shape: LOOSE },
    r: { wrist: V(0, 0, 0), along: V(0, 0, -1), palm: V(0, -1, 0), toward: V(0, 0, 1), shape: LOOSE }
  };
  private arms: FirstPersonArms;
  private move: V3Move | null = null;
  private t = -1;
  /** A tremor in the holding hand (0..1): the strain of keeping a man up. */
  private strain = 0;
  /** The view's own turn, roll and lift this frame (rad): the scene adds them to the camera. */
  camYaw = 0;
  camRoll = 0;
  camPitch = 0;

  constructor(readonly camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.hands.l, this.hands.r);
    this.arms = new FirstPersonArms(this.root, camera);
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
    this.strain = 0;
    this.root.visible = true;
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
    const held = !m.quick && t > m.tGrab && t < m.tHit;
    this.strain += ((held ? 1 : 0) - this.strain) * Math.min(1, dt * 10);
    this.camYaw = num(m.yaw, t);
    this.camRoll = num(m.roll, t);
    this.camPitch = num(m.pitch, t);
  }

  /**
   * Lay the arms: `holdQ` is the hold frame (world turn: his body's heading,
   * tipped part way with his view). Call once the camera is where it's drawn.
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
      if (this.holding(sd)) s.p.add(this.tremor());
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
    this.root.updateMatrixWorld(true);
    this.arms.update();
  }

  private holding(sd: Side): boolean {
    const m = this.move;
    return !!m && !m.quick && (m.holds === sd || m.holds === 'both');
  }

  private tremor(): THREE.Vector3 {
    const t = this.t;
    const k = this.strain;
    return V(Math.sin(t * 37) * 0.003 * k, Math.sin(t * 29 + 1) * 0.004 * k, Math.sin(t * 23 + 2) * 0.002 * k);
  }

  /**
   * Where the hold is (world): the point of the throat or the shirt the
   * hand(s) have, by the hand(s) as they are now. Null with nothing in them.
   */
  holdPoint(out: THREE.Vector3): THREE.Vector3 | null {
    const m = this.move;
    if (!m || m.quick || this.t < 0) return null;
    const at = GRIP_AT[m.hold];
    const sides: Side[] = m.holds === 'both' ? ['l', 'r'] : [m.holds];
    out.set(0, 0, 0);
    const v = new THREE.Vector3();
    for (const sd of sides) {
      const h = this.hands[sd];
      h.updateWorldMatrix(true, false);
      v.set(0, -at.palm, -at.along).applyMatrix4(h.matrixWorld);
      out.add(v);
    }
    return out.divideScalar(sides.length);
  }

  /** Where the striking hand is now (world): the fist that lands. */
  fistWorld(out: THREE.Vector3): THREE.Vector3 {
    const m = this.move;
    const sd: Side = !m || m.holds === 'both' ? 'r' : m.holds === 'r' ? 'l' : 'r';
    const h = this.hands[sd];
    h.updateWorldMatrix(true, false);
    return out.set(0, 0, -0.08).applyMatrix4(h.matrixWorld);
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
