import * as THREE from 'three';
import { FirstPersonArms, FirstPersonLegs, HAND, elbowToward, mixShape, type Grip, type HandShape } from './RaviVisual';

/**
 * The range's third quick melee (H, with MELEE V3 on): an uppercut that
 * lifts a man off his feet, and before he comes down, a second blow that
 * sends him away — a left hook, a big wide haymaker off the right, or a
 * boot in the chest. Or a hook first, that puts him over sideways in a
 * tucked flip, and as he comes round, an uppercut or the boot.
 *
 * He hangs back out of arm's reach while he's up (he'd fill the view
 * otherwise), and Ravi steps in to him for the second blow.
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
export type Ease = 'io' | 'in' | 'out' | 'lin';

/** From the wrist to the front of the knuckles, a fist. */
export const FIST_AT = 0.085;

export interface HK {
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

export interface NK {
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

/**
 * Where the man is while he's off his feet (hold frame, from tPop: the
 * first key is where he was as the first blow landed).
 */
interface Fly {
  /** What the track places: the middle of his head, or the middle of him (what a tuck turns about). */
  pivot: 'head' | 'core';
  x: NK[];
  y: NK[];
  z: NK[];
  /** Tipped back (rad). */
  tilt: NK[];
  /** Turned over sideways, a cartwheel (rad, + takes the top of him to Ravi's right): what a hook puts on him. */
  roll: NK[];
  /** 0..1: knees pulled up to his chest, curled round them. */
  tuck: NK[];
  /** Twisted round on himself (rad, + turns his face to his own left): side-on, so the tuck shows. */
  turn?: NK[];
}

export interface V3Move {
  name: string;
  /** The first blow, and the hand it comes from: an uppercut that lifts him, or a punch to the side of the head that spins him up. */
  first: 'uppercut' | 'side';
  opens: Side;
  /** Seconds: the first blow lands; the second starts (the swish); it lands; all over. */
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
  fly: Fly;
  /**
   * Ravi dashes in to the second blow: from, to (s), and how far (m). Till
   * then the man hangs well out of reach, where he doesn't fill the view;
   * the fly track closes on Ravi over the same time (eased the same way),
   * so the dash and his drift add up to the gap.
   */
  stepIn: [number, number, number] | null;
  /** +1: the second blow takes him off to Ravi's right; −1 to his left; 0 straight on (or up). */
  side: number;
  /** The hook that opens: +1 sends his head to Ravi's right. */
  openSide: number;
  blow: 'hook' | 'haymaker' | 'kick' | 'uppercut' | 'none';
  /** Where the man's brought to for the first blow (m): across (+ Ravi's right) and ahead of his eyes. Default: dead ahead, at MEET. */
  meet?: [number, number];
  /** Nobody there: the uppercut alone, into the air. */
  quick: boolean;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ hands
const FIST = HAND.fist;
const LOOSE = HAND.relaxed;

/** His right shoulder: where it sits; dropped and back to load an uppercut; driven up and forward into it. */
export const SH = V(0.172, -0.22, 0.08);
const SH_LOAD = V(0.18, -0.27, 0.12);
const SH_DRIVE = V(0.15, -0.19, -0.02);
const SH_UP = V(0.15, -0.14, -0.03);

/**
 * Where his right hip is (the kick's): well down under the eyes and a little
 * back, so a kick comes up into the view from below — the knee first, then
 * the whole leg rising out to him — rather than straight out along the
 * line of sight, where all you'd see of it is the sole.
 */
const HIP = V(0.17, -0.52, 0.08);
/** How much longer than his own the kicking leg's drawn (first person wants it): thigh and shin, as drawn. */
export const LEG_K = 1.25;
export const THIGH = 0.426 * LEG_K;
export const SHIN = 0.435 * LEG_K;

/**
 * Where the man stands for the first blow (m, ahead of Ravi's eyes) — and
 * so where his head is as he's lifted.
 */
export const MEET = 0.58;
const HEAD0 = { y: -0.03, z: -MEET };
/** The middle of him, standing there (hold frame): his own (0, 1.02, −0.12), a little in front of his spine. */
const CORE0 = { y: 1.02 - 1.63, z: -MEET + 0.12 };
/** Where the middle of him is to his chin, upright (hold frame): for an uppercut in the air. */
const CHIN_UP = 0.45;

export function key(t: number, p: THREE.Vector3, along: THREE.Vector3, palm: THREE.Vector3, pole: THREE.Vector3, sh: THREE.Vector3, shape: HandShape, ease: Ease = 'io', lock = 0): HK {
  // (the palm squared to the back of the hand, so the two always make a hand)
  const a = along.clone().normalize();
  const pm = palm.clone().addScaledVector(a, -palm.dot(a)).normalize();
  return { t, p: p.clone(), along: a, palm: pm, pole: pole.clone().normalize(), sh: sh.clone(), shape, ease, lock };
}
/** The same key with its hand laid along the forearm. */
export const locked = (k: HK, lock = 0.85): HK => ({ ...k, lock });

/** The right hand's rest, down out of frame; the left is the mirror of it. */
export const restR = (t: number, ease: Ease = 'io'): HK => key(t, V(0.25, -0.6, -0.1), V(-0.05, 0.25, -1), V(-0.95, -0.2, -0.05), V(0.5, -1, 0.3), SH, LOOSE, ease);
/** The right fist up in a guard, low by his chin. */
export const guardR = (t: number, ease: Ease = 'io', y = -0.23): HK =>
  locked(key(t, V(0.2, y, -0.33), V(-0.25, 0.35, -0.9), V(-0.95, -0.2, 0.18), V(0.7, -1, 0.2), SH, FIST, ease), 0.7);

const MIRROR = (v: THREE.Vector3): THREE.Vector3 => V(-v.x, v.y, v.z);

export function mirrorKey(k: HK): HK {
  return { ...k, p: MIRROR(k.p), along: MIRROR(k.along), palm: MIRROR(k.palm), pole: MIRROR(k.pole), sh: MIRROR(k.sh) };
}
export const guardL = (t: number, ease: Ease = 'io', y = -0.23): HK => mirrorKey(guardR(t, ease, y));

/**
 * The right uppercut: down by the hip, the shoulder dropped; up through his
 * chin (knuckles up, palm to Ravi, the elbow under the fist) at `t`; and on
 * up, driving him off his feet. `y` lifts the whole of it for a chin that's
 * already in the air.
 */
export function uppercutR(t: number, y = 0): HK[] {
  const up = V(0, y, 0);
  const lift = V(0, y * 0.4, 0);
  return [
    locked(key(t - 0.065, V(0.16, -0.47 + y * 0.6, -0.22), V(-0.05, 0.85, -0.5), V(0, 0.5, 0.85), V(0.5, -1, 0.3), SH_LOAD, FIST, 'out'), 0.6),
    locked(key(t, V(0.02, -0.25, -0.443).add(up), V(-0.1, 0.92, -0.37), V(0, 0.37, 0.92), V(0.35, -1, 0.15), SH_DRIVE.clone().add(lift), FIST, 'in'), 0.75),
    locked(key(t + 0.07, V(0.06, 0.02, -0.43).add(up), V(-0.05, 1, -0.12), V(0, 0.12, 1), V(0.55, -1, 0.1), SH_UP.clone().add(lift), FIST, 'out'), 0.6)
  ];
}

/**
 * The left hook, into the side of a head whose middle is at `h` (hold frame).
 *
 * Out of the guard the elbow comes up and out to the side, level with the
 * fist, the shoulder rolled back; then the turn of the body brings the
 * whole arm round in one piece — the elbow staying bent about square, the
 * forearm laid flat across in front of him, the fist flat (palm down) — and
 * through the side of the head, on a little past, and back up to the guard.
 * Round, not out and back: a hook, not a jab and not a swipe.
 *
 * `wide`: 0 a short lead hook; up to 1, the long one off the back hand —
 * wound up further back and swung round wider. (Off the right: mirrorKey.)
 */
export function hookL(tLoad: number, tHit: number, h: THREE.Vector3, tGuard: number, wide = 0): HK[] {
  const along = V(0.84, -0.1, -0.53).normalize();
  // (knuckles flush on the side of his head, a touch under the middle of it)
  const fist = V(h.x - 0.13, h.y - 0.02, h.z + 0.02);
  const w = fist.clone().addScaledVector(along, -0.085);
  // (a head higher than his own shoulder takes the shoulder up with the punch)
  const lift = Math.max(0, h.y + 0.1) * 0.3;
  const shLoad = V(-0.19 - 0.01 * wide, -0.21, 0.12 + 0.04 * wide);
  const shHit = V(-0.14, -0.2 + lift, -0.06 - 0.02 * wide);
  // Cocked: fist by his own cheekbone, elbow up and out
  const load = V(-0.27 - 0.07 * wide, -0.17 + lift * 0.5, -0.22 + 0.05 * wide);
  // and halfway round: out wide of the straight line in, still bent
  const mid = load.clone().add(w).multiplyScalar(0.5).add(V(-0.06 - 0.04 * wide, 0.02, -0.02));
  const tMid = tLoad + (tHit - tLoad) * 0.55;
  return [
    locked(key(tLoad, load, V(0.35, 0.15, -0.92), V(0.25, -0.95, 0.15), V(-1, 0.35, 0.3), shLoad, FIST)),
    locked(key(tMid, mid, V(0.62, 0, -0.78), V(0.05, -1, 0), V(-1, 0.45, 0.05), shLoad.clone().lerp(shHit, 0.55), FIST, 'in')),
    locked(key(tHit, w, along, V(0, -1, 0), V(-1, 0.45, -0.1), shHit, FIST, 'lin')),
    // through, across, and the shoulder on round behind it
    locked(key(tHit + 0.05, w.clone().add(V(0.1, -0.02, 0.03)), V(0.92, -0.1, -0.38), V(0, -1, 0), V(-1, 0.4, -0.1), shHit.clone().add(V(0.03, 0, -0.02)), FIST, 'out')),
    guardL(tGuard)
  ];
}

export const nk = (t: number, v: number, ease: Ease = 'io'): NK => ({ t, v, ease });
const neg = (ks: NK[]): NK[] => ks.map((k) => ({ ...k, v: -k.v }));
const none = [nk(0, 0)];

/** The same move off the other hand (and foot), and the other way. */
export function mirrorMove(m: V3Move): V3Move {
  return {
    ...m,
    name: m.name + '-m',
    opens: m.opens === 'r' ? 'l' : 'r',
    r: m.l.map(mirrorKey),
    l: m.r.map(mirrorKey),
    yaw: neg(m.yaw),
    roll: neg(m.roll),
    // (the leg's turn is already taken inward on either side where it's laid: only the side changes)
    leg: m.leg && { ...m.leg, side: m.leg.side === 'r' ? 'l' : 'r' },
    fly: { ...m.fly, x: neg(m.fly.x), roll: neg(m.fly.roll), turn: m.fly.turn && neg(m.fly.turn) },
    side: -m.side,
    openSide: -m.openSide
  };
}

/**
 * The front kick: hanging; the knee driven up high — up into the bottom of
 * the view — and tucked; then the leg snapped out long and rising, the boot
 * flat into his chest at `t`; held out there a moment; back down.
 */
function kickLeg(t: number, end: number): LegTrack {
  return {
    side: 'r',
    // (the knee up high and across, then the leg out long and rising to him; held out there a moment)
    hip: [nk(0, -1.5), nk(t - 0.24, -1.45), nk(t - 0.11, 0.88, 'out'), nk(t - 0.06, 0.82), nk(t, 0.47), nk(t + 0.12, 0.43, 'out'), nk(end - 0.04, -1.45)],
    turn: [nk(0, 0), nk(t - 0.11, 0.1), nk(t, 0.17), nk(t + 0.12, 0.15), nk(end - 0.04, 0)],
    knee: [nk(0, 0.3), nk(t - 0.24, 0.45), nk(t - 0.11, 2.2, 'out'), nk(t - 0.06, 2.0), nk(t, 0.1), nk(t + 0.12, 0.16, 'out'), nk(end - 0.04, 0.35)]
  };
}

/** Where the hook lands (the middle of his head): coming down in front of Ravi, a little to the right of his nose — a left hook's fist arrives from the left. */
const HOOK_AT = V(0.1, -0.09, -0.49);

/**
 * HOOK: the right uppercut lifts him and he goes up and back, out of reach;
 * as he comes back down Ravi dashes in and a left hook comes round into the
 * side of his head. Off to the right.
 */
const HOOK: V3Move = {
  name: 'hook',
  first: 'uppercut',
  opens: 'r',
  tPop: 0.14,
  tWind: 0.47,
  tHit: 0.56,
  tEnd: 0.94,
  stepIn: [0.4, 0.56, 0.9],
  side: 1,
  openSide: 0,
  blow: 'hook',
  quick: false,
  r: [restR(0), ...uppercutR(0.14), guardR(0.36), guardR(0.5), guardR(0.59, 'io', -0.25), guardR(0.71, 'io', -0.26), restR(0.94)],
  l: [mirrorKey(restR(0)), guardL(0.12, 'out', -0.24), guardL(0.42, 'io', -0.22), ...hookL(0.47, 0.56, HOOK_AT, 0.72), mirrorKey(restR(0.94))],
  // (the body turned back to load it, then round hard into it: the view goes with the shoulders)
  yaw: [nk(0, 0), nk(0.075, -0.03), nk(0.14, 0.04, 'in'), nk(0.36, 0.03), nk(0.47, 0.1), nk(0.56, -0.07, 'in'), nk(0.62, -0.11, 'out'), nk(0.94, 0)],
  roll: [nk(0, 0), nk(0.14, -0.02), nk(0.47, 0.03), nk(0.56, -0.045, 'in'), nk(0.62, -0.05, 'out'), nk(0.94, 0)],
  // (watching him up; then eyes down to him as he comes down into it)
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.14, -0.01), nk(0.28, 0.22, 'out'), nk(0.42, 0.2), nk(0.56, 0.05), nk(0.67, 0.04), nk(0.94, 0)],
  leg: null,
  fly: {
    pivot: 'head',
    x: [nk(0.14, 0), nk(0.36, -0.04), nk(0.56, HOOK_AT.x)],
    y: [nk(0.14, HEAD0.y), nk(0.22, 0.2, 'out'), nk(0.34, 0.32, 'out'), nk(0.4, 0.3), nk(0.56, HOOK_AT.y)],
    z: [nk(0.14, HEAD0.z), nk(0.34, -1.8, 'out'), nk(0.4, -1.7), nk(0.56, HOOK_AT.z)],
    tilt: [nk(0.14, 0), nk(0.22, 0.08, 'out'), nk(0.56, 0)],
    roll: none,
    tuck: none
  }
};

/**
 * HAYMAKER: the left uppercut this time; then the right comes all the way
 * round — wound right back, the body turned away, and swung through wide in
 * a big rear hook. Off to the left.
 */
const HAYMAKER: V3Move = {
  name: 'haymaker',
  first: 'uppercut',
  opens: 'l',
  tPop: 0.14,
  tWind: 0.44,
  tHit: 0.56,
  tEnd: 0.96,
  stepIn: [0.4, 0.56, 0.9],
  side: -1,
  openSide: 0,
  blow: 'haymaker',
  quick: false,
  l: [mirrorKey(restR(0)), ...uppercutR(0.14).map(mirrorKey), guardL(0.36), guardL(0.5), guardL(0.59, 'io', -0.25), guardL(0.71, 'io', -0.26), mirrorKey(restR(0.96))],
  r: [restR(0), guardR(0.12, 'out', -0.24), guardR(0.38, 'io', -0.22), ...hookL(0.45, 0.56, HOOK_AT, 0.75, 1).map(mirrorKey), restR(0.96)],
  yaw: [nk(0, 0), nk(0.075, 0.03), nk(0.14, -0.04, 'in'), nk(0.38, 0), nk(0.45, -0.14), nk(0.56, 0.1, 'in'), nk(0.63, 0.16, 'out'), nk(0.96, 0)],
  roll: [nk(0, 0), nk(0.14, 0.02), nk(0.45, -0.035), nk(0.56, 0.055, 'in'), nk(0.63, 0.065, 'out'), nk(0.96, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.14, -0.01), nk(0.28, 0.22, 'out'), nk(0.42, 0.2), nk(0.56, 0.05), nk(0.67, 0.04), nk(0.96, 0)],
  leg: null,
  fly: {
    pivot: 'head',
    x: [nk(0.14, 0), nk(0.36, 0.04), nk(0.56, -HOOK_AT.x)],
    y: [nk(0.14, HEAD0.y), nk(0.22, 0.2, 'out'), nk(0.34, 0.32, 'out'), nk(0.4, 0.3), nk(0.56, HOOK_AT.y)],
    z: [nk(0.14, HEAD0.z), nk(0.34, -1.8, 'out'), nk(0.4, -1.7), nk(0.56, HOOK_AT.z)],
    tilt: [nk(0.14, 0), nk(0.22, 0.08, 'out'), nk(0.56, 0)],
    roll: none,
    tuck: none
  }
};

/** Where the boot lands: the middle of his chest — what that puts his head at (and the middle of him, for a flip), hold frame. */
const KICK_HEAD = V(0, 0.18, -1.04);
const KICK_CORE = V(0, -0.38, -0.9);

/**
 * KICK: the right uppercut lifts him and he goes up and back; both fists up
 * in a guard, Ravi steps in, the right knee comes up into view and the leg
 * drives out long, the boot flat into his chest while he's still off the
 * ground. Straight away.
 */
const KICK: V3Move = {
  name: 'kick',
  first: 'uppercut',
  opens: 'r',
  tPop: 0.14,
  tWind: 0.44,
  tHit: 0.56,
  tEnd: 0.95,
  stepIn: [0.42, 0.56, 0.4],
  side: 0,
  openSide: 0,
  blow: 'kick',
  quick: false,
  r: [restR(0), ...uppercutR(0.14), guardR(0.36), guardR(0.5, 'io', -0.21), guardR(0.6, 'io', -0.27), guardR(0.74, 'io', -0.25), restR(0.95)],
  l: [mirrorKey(restR(0)), guardL(0.12, 'out', -0.24), guardL(0.36, 'io', -0.22), guardL(0.5, 'io', -0.2), guardL(0.6, 'io', -0.26), guardL(0.74, 'io', -0.25), mirrorKey(restR(0.95))],
  yaw: [nk(0, 0), nk(0.075, -0.03), nk(0.14, 0.04, 'in'), nk(0.4, 0.0), nk(0.56, -0.03, 'in'), nk(0.66, -0.02), nk(0.95, 0)],
  roll: [nk(0, 0), nk(0.14, -0.02), nk(0.4, 0.0), nk(0.56, 0.025, 'in'), nk(0.68, 0.015), nk(0.95, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.14, -0.01), nk(0.28, 0.2, 'out'), nk(0.44, 0.1), nk(0.56, 0.04, 'in'), nk(0.68, 0.02), nk(0.95, 0)],
  leg: kickLeg(0.56, 0.95),
  fly: {
    pivot: 'head',
    x: [nk(0.14, 0), nk(0.56, KICK_HEAD.x)],
    y: [nk(0.14, HEAD0.y), nk(0.22, 0.14, 'out'), nk(0.34, 0.22, 'out'), nk(0.56, KICK_HEAD.y)],
    z: [nk(0.14, HEAD0.z), nk(0.34, -1.8, 'out'), nk(0.42, -1.75), nk(0.56, KICK_HEAD.z)],
    tilt: [nk(0.14, 0), nk(0.22, 0.08, 'out'), nk(0.56, 0)],
    roll: none,
    tuck: none
  }
};

/**
 * The opening of the flips: Ravi steps in and a left hook lands flush on the
 * side of his head — he goes up and over sideways, knees tucked to his
 * chest, a full turn in the air, opening out again as he comes round.
 */
/** Where he's brought for it: a hook's distance, a little to the right (the fist comes from the left). */
const FLIP_MEET: [number, number] = [0.1, 0.5];
const FLIP_AT = V(FLIP_MEET[0], HEAD0.y, -FLIP_MEET[1]);
const FLIP_CORE0 = { x: FLIP_MEET[0], y: CORE0.y, z: -FLIP_MEET[1] + 0.12 };
const FLIP_OPEN = {
  tPop: 0.14,
  l: (finish: number, end: number): HK[] => [mirrorKey(restR(0)), ...hookL(0.07, 0.14, FLIP_AT, 0.3), guardL(finish - 0.1, 'io', -0.21), guardL(finish, 'io', -0.26), guardL(finish + 0.12, 'io', -0.25), mirrorKey(restR(end))],
  yawIn: [nk(0, 0), nk(0.07, 0.09), nk(0.14, -0.06, 'in'), nk(0.22, -0.08, 'out'), nk(0.42, 0)],
  rollIn: [nk(0, 0), nk(0.07, 0.03), nk(0.14, -0.04, 'in'), nk(0.22, -0.04), nk(0.3, 0)],
  roll: (spin: number): NK[] => [nk(0.14, 0), nk(0.48, spin - 0.68, 'lin'), nk(0.6, spin, 'out')],
  tuck: [nk(0.14, 0), nk(0.24, 1, 'out'), nk(0.5, 1), nk(0.6, 0)],
  // (the blow on the side of his face turns it away as it puts him over: side-on to Ravi at the top, so the curl reads; square again to meet the finisher)
  turn: [nk(0.14, 0), nk(0.3, 1.0, 'out'), nk(0.44, 0.95), nk(0.58, 0)]
};

/** FLIP + UPPERCUT: spun up by the hook; as he comes round, Ravi dashes in and uppercuts him on up and over backwards. */
const FLIP_UPPER: V3Move = {
  name: 'flip-uppercut',
  first: 'side',
  opens: 'l',
  tPop: FLIP_OPEN.tPop,
  tWind: 0.6,
  tHit: 0.68,
  tEnd: 1.05,
  stepIn: [0.52, 0.68, 0.8],
  side: 0,
  openSide: 1,
  blow: 'uppercut',
  quick: false,
  meet: FLIP_MEET,
  l: FLIP_OPEN.l(0.68, 1.05),
  r: [restR(0), guardR(0.14, 'out', -0.24), guardR(0.5), ...uppercutR(0.68, 0.25), guardR(0.88, 'io', -0.25), restR(1.05)],
  yaw: [...FLIP_OPEN.yawIn, nk(0.6, -0.03), nk(0.68, 0.04, 'in'), nk(0.78, 0.02), nk(1.05, 0)],
  roll: [...FLIP_OPEN.rollIn, nk(0.68, -0.02), nk(1.05, 0)],
  lean: [nk(0, 0), nk(0.07, 0.01), nk(0.14, -0.01), nk(0.3, 0.08), nk(0.5, 0.06), nk(0.6, 0.1), nk(0.68, 0.2, 'in'), nk(0.8, 0.32, 'out'), nk(1.05, 0)],
  leg: null,
  fly: {
    pivot: 'core',
    x: [nk(0.14, FLIP_CORE0.x), nk(0.3, 0.24, 'out'), nk(0.5, 0.08), nk(0.68, 0)],
    y: [nk(0.14, FLIP_CORE0.y), nk(0.3, -0.1, 'out'), nk(0.45, -0.02, 'out'), nk(0.56, -0.08), nk(0.68, 0.1 - CHIN_UP)],
    z: [nk(0.14, FLIP_CORE0.z), nk(0.3, -1.55, 'out'), nk(0.52, -1.62), nk(0.68, -0.48)],
    tilt: none,
    roll: FLIP_OPEN.roll(Math.PI * 2),
    tuck: FLIP_OPEN.tuck,
    turn: FLIP_OPEN.turn
  }
};

/** FLIP + KICK: spun up by the hook; as he comes round the boot goes into his chest. Straight away. */
const FLIP_KICK: V3Move = {
  name: 'flip-kick',
  first: 'side',
  opens: 'l',
  tPop: FLIP_OPEN.tPop,
  tWind: 0.54,
  tHit: 0.66,
  tEnd: 1.02,
  stepIn: [0.5, 0.66, 0.4],
  side: 0,
  openSide: 1,
  blow: 'kick',
  quick: false,
  meet: FLIP_MEET,
  l: FLIP_OPEN.l(0.66, 1.02),
  r: [restR(0), guardR(0.14, 'out', -0.24), guardR(0.56, 'io', -0.21), guardR(0.66, 'io', -0.27), guardR(0.78, 'io', -0.25), restR(1.02)],
  yaw: [...FLIP_OPEN.yawIn, nk(0.66, -0.03, 'in'), nk(0.76, -0.02), nk(1.02, 0)],
  roll: [...FLIP_OPEN.rollIn, nk(0.66, 0.025, 'in'), nk(0.78, 0.015), nk(1.02, 0)],
  lean: [nk(0, 0), nk(0.07, 0.01), nk(0.14, -0.01), nk(0.3, 0.08), nk(0.52, 0.06), nk(0.66, 0.03), nk(0.8, 0.02), nk(1.02, 0)],
  leg: kickLeg(0.66, 1.02),
  fly: {
    pivot: 'core',
    x: [nk(0.14, FLIP_CORE0.x), nk(0.3, 0.24, 'out'), nk(0.5, 0.08), nk(0.66, KICK_CORE.x)],
    y: [nk(0.14, FLIP_CORE0.y), nk(0.3, -0.1, 'out'), nk(0.45, -0.02, 'out'), nk(0.66, KICK_CORE.y)],
    z: [nk(0.14, FLIP_CORE0.z), nk(0.3, -1.55, 'out'), nk(0.5, -1.62), nk(0.66, KICK_CORE.z)],
    tilt: none,
    roll: FLIP_OPEN.roll(Math.PI * 2),
    tuck: FLIP_OPEN.tuck,
    turn: FLIP_OPEN.turn
  }
};

export const MOVES: V3Move[] = [HOOK, HAYMAKER, KICK, FLIP_UPPER, FLIP_KICK];

/** Nobody in reach: the uppercut alone, at the air, quick. */
const WHIFF: V3Move = {
  name: 'uppercut',
  first: 'uppercut',
  opens: 'r',
  tPop: 0.14,
  tWind: 0.04,
  tHit: 0.14,
  tEnd: 0.46,
  stepIn: null,
  side: 0,
  openSide: 0,
  blow: 'none',
  quick: true,
  r: [restR(0), ...uppercutR(0.14), restR(0.46)],
  l: [mirrorKey(restR(0)), guardL(0.12, 'out', -0.24), guardL(0.26, 'io', -0.24), mirrorKey(restR(0.46))],
  yaw: [nk(0, 0), nk(0.075, -0.03), nk(0.14, 0.04, 'in'), nk(0.46, 0)],
  roll: [nk(0, 0), nk(0.14, -0.02), nk(0.46, 0)],
  lean: [nk(0, 0), nk(0.075, -0.04), nk(0.2, 0.06), nk(0.46, 0)],
  leg: null,
  fly: { pivot: 'head', x: none, y: none, z: none, tilt: none, roll: none, tuck: none }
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

export function num(ks: NK[], t: number): number {
  const { a, b, k } = span(ks, t);
  return a.v + (b.v - a.v) * k;
}

/** The hand's turn: −Z its back (wrist to knuckles), −Y its palm. */
export function handQ(along: THREE.Vector3, palm: THREE.Vector3): THREE.Quaternion {
  const z = along.clone().negate().normalize();
  const y = palm.clone().negate().addScaledVector(z, palm.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export interface Pose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  pole: THREE.Vector3;
  sh: THREE.Vector3;
  shape: HandShape;
  lock: number;
}

export function sample(ks: HK[], t: number): Pose {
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
    // (lifted well clear of the dark floor: the kick's meant to be seen)
    this.legs = new FirstPersonLegs(this.root, camera, 0x2a3858)
      .set('r', this.hips.r, () => this.knee.r)
      .set('l', this.hips.l, () => this.knee.l)
      .lengthen(LEG_K);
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
    // (no kick: no legs at all — with neither side on, what's left of them hung at rest up across the top of the view)
    this.legs.showAll(!!m.leg);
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

  /** Where he's to be while he's in the air (hold frame: the point the fly track places, into `out`), and how he's turned and curled. */
  flyAt(t: number, out: THREE.Vector3): { tilt: number; roll: number; tuck: number; turn: number } {
    const f = this.move!.fly;
    out.set(num(f.x, t), num(f.y, t), num(f.z, t));
    return { tilt: num(f.tilt, t), roll: num(f.roll, t), tuck: THREE.MathUtils.clamp(num(f.tuck, t), 0, 1), turn: f.turn ? num(f.turn, t) : 0 };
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
    const knee = V(0, 0, -THIGH);
    const foot = knee.add(V(0, -Math.sin(k), -Math.cos(k)).multiplyScalar(SHIN));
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
