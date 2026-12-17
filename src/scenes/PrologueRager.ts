import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import type { AudioManager } from '../core/AudioManager';
import type { RagerDesk } from '../environment/PrologueBuilder';

type Pose = NonNullable<Enemy['pose']>;
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const ease = (x: number): number => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
/** 0 outside a..b, 1 inside it, eased in and out over `r` seconds either side. */
const span = (t: number, a: number, b: number, r = 0.25): number => ease((t - a) / r) * (1 - ease((t - b) / r));
/** The walk's ground speed at a stride of w (Enemy's walk cycle), so his feet don't slide. */
const groundSpeed = (w: number): number => 2 * 0.82 * Math.sin(0.55 * w) * ((7.5 * (0.5 + w)) / Math.PI);

/** A fist on the desk: this stretch of this recording (seconds), every one. */
const SMASH = { url: 'audio/desk-smash.mp3', from: 0.8, to: 1.2 };

/*
 * The clip, by its own clock (seconds), from a transcript of it. He's a
 * scammer on his headset with the mark's screen up on his own:
 *   0.4–21.9   him, all charm: "Steve, I'm gonna go ahead and I'll do this for you … you don't have to
 *              send me the picture of your agreement until afterwards … whatever's more convenient for you … Okay?"
 *   22–24.3    nothing: he's waiting on an answer (the scene holds the clip here till Ravi's on the floor)
 *   24.3–27.5  the mark, swearing at him, three times
 *   27.9–36.5  him: "Are you listening to me? I'm gonna take a hundred dollars away from you.
 *              I told you not to use that language around me. Okay?"
 *   36.4–43.4  him: "Do not redeem! DO NOT REDEEM … the cards!" — the mark: "What?" — "Do not redeem the cards!"
 *   44–47.1    the mark: "Yes, I'm redeeming the cards! I'm redeeming the cards!"
 *   47.75–53   him: "No!" six times
 */
/** When it's the mark talking (through his headset, on the clip): his own mouth shut. */
const MARK: [number, number][] = [
  [24.3, 27.5],
  [41.45, 41.85],
  [44.0, 47.1]
];
/** Where the clip holds, waiting on Ravi (in the quiet after "Okay?"). */
export const RAGE_HOLD = 22.4;
/** The stressed syllables of his lines: a nod, a hand, on each. */
const STRESS = [
  0.38, 0.79, 1.52, 1.92, 2.51, 3.02, 3.95, 4.49, 5.01, 5.38, 5.68, 6.84, 7.5, 8.33, 9.44, 9.86, 10.48, 11.11, 12.19, 12.92, 14.31, 15.17,
  16.39, 17.2, 18.17, 19.41, 19.85, 21.71, 27.88, 28.35, 28.68, 29.19, 29.57, 29.82, 30.16, 31.28, 33.09, 33.68, 34.05, 34.42, 34.67, 35.04,
  35.43, 36.18
];
/** His hand chopped at the screen on these (him laying down the law). */
const JABS = [28.68, 29.19, 29.82, 31.28, 32.05, 40.0, 40.35];
const CHOPS = [33.09, 33.68, 34.42, 35.04, 35.43];

type Hand = 'R' | 'L' | 'B';
/** A blow: when the fist lands (on a shouted word), with which hand, how hard. */
interface Blow {
  at: number;
  hand: Hand;
  k: number;
  /** How long before landing the fist starts up (set from the gap before it). */
  wind?: number;
}
const BLOWS: Blow[] = [
  { at: 36.85, hand: 'R', k: 0.85 }, // "Do not re-DEEM!"
  { at: 38.27, hand: 'B', k: 1.25 }, // "DO not redeem"
  { at: 39.05, hand: 'R', k: 0.9 }, // "… re-DEEM"
  { at: 41.0, hand: 'B', k: 1.1 }, // "… the CARDS!"
  { at: 41.97, hand: 'R', k: 0.85 }, // "DO not redeem …"
  { at: 43.1, hand: 'B', k: 1.2 }, // "… the CARDS!"
  { at: 47.8, hand: 'B', k: 1.35 }, // "NO!"
  { at: 49.33, hand: 'R', k: 1.1 }, // "NO!"
  { at: 50.48, hand: 'L', k: 1.1 }, // "NO!"
  { at: 51.02, hand: 'B', k: 1.2 }, // "NO!"
  { at: 52.68, hand: 'B', k: 1.45 } // the last "NO!"
];
for (let i = 0; i < BLOWS.length; i++) BLOWS[i].wind = Math.min(0.42, i ? BLOWS[i].at - BLOWS[i - 1].at - 0.2 : 0.42);

/** A hand's turn: which way its palm faces, which way its thumb points (body frame). */
interface Turn {
  palm: THREE.Vector3;
  thumb: THREE.Vector3;
}
/** Both hands' turns, as a target takes them. */
const turn = (r: Turn, l: Turn) => ({ palmR: r.palm, thumbR: r.thumb, palmL: l.palm, thumbL: l.thumb });

/** What his body's doing this frame, before it's eased onto him. */
interface Target {
  hR: THREE.Vector3;
  hL: THREE.Vector3;
  palmR?: THREE.Vector3;
  thumbR?: THREE.Vector3;
  palmL?: THREE.Vector3;
  thumbL?: THREE.Vector3;
  curl: number;
  lean: number;
  twist: number;
  head: THREE.Vector3;
  shift: THREE.Vector3;
  crouch?: number;
  /** Which way the elbows go (body frame, x mirrored for the left); left out, down and a little out and back. */
  elbow?: THREE.Vector3;
  /** How quickly the eased pose follows (per second): fast for blows, slower between things. */
  rate?: number;
}

/** The eased pose: the target's numbers, and each hand's turn as a rotation, so a change of grip turns the wrist rather than snapping it. */
interface Held {
  hR: THREE.Vector3;
  hL: THREE.Vector3;
  qR: THREE.Quaternion;
  qL: THREE.Quaternion;
  curl: number;
  lean: number;
  twist: number;
  head: THREE.Vector3;
  shift: THREE.Vector3;
  crouch: number;
  elbow: THREE.Vector3;
}

/** One of the things on his desk, and where it is in being knocked about. */
interface Item {
  o: THREE.Object3D;
  kind: string;
  y0: number;
  rx0: number;
  rz0: number;
  /** A jump off the desk when he hits it: how high, and how fast it's going. */
  hop: number;
  hopV: number;
  wob: number;
  state: 'desk' | 'fly' | 'floor';
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  /** Lying on the floor: how it ends up. */
  lie: THREE.Euler | null;
  landed: boolean;
}

/** The top of the desk, where a hand rests on it (body frame, stood at the desk or sat at it). */
const DESK_Y = 0.785;
/** Where he stands at the desk: this far toward it from his seat, his thighs just off its edge. */
const STAND_F = 0.22;
/**
 * The model's own shoulders (its upper arms' heads) and arm: narrower than
 * the rig's, and they only go where the chest takes them. A hand is never
 * asked further from one than REACH, so the arm keeps a bend in it rather
 * than locking out straight and wringing the wrist to make up the rest.
 */
const SHOULDER_X = 0.174;
const SHOULDER_Y = 1.4;
/** Shoulder to wrist, at most (the arm's 0.565 straight). */
const REACH = 0.5;
/** Where the hand closes round, off the wrist: along the fingers and out of the palm (the model's own). */
const GRIP_F = 0.085;
const GRIP_P = 0.026;
/** The elbows for a hand up at the ear or out in front: down, out and forward of the shoulder. */
const ELBOW_UP = V(0.5, -0.6, -0.6);
/** How far the chest's lean carries the shoulders (the model's, measured), and the ears. */
const BEND_R = 0.3;
const EAR_R = 0.37;
const DEFAULT_ELBOW = V(0.3, -1, 0.3);

// Hand turns, body frame (front −Z, right +X): which way the palm faces and
// the thumb points. Kept to what a hand can do: palm down, the thumb in; palm
// up, the thumb out; palm to the face, fingers up, the thumb out to that side.
const DOWN_R = { palm: V(0, -1, 0), thumb: V(-1, 0, 0) };
const DOWN_L = { palm: V(0, -1, 0), thumb: V(1, 0, 0) };
const UP_R = { palm: V(0, 1, 0), thumb: V(1, 0, 0) };
const UP_L = { palm: V(0, 1, 0), thumb: V(-1, 0, 0) };
/** Edge on, the thumb up, fingers at the screen: a point, a chop. */
const EDGE_R = { palm: V(-1, 0, 0), thumb: V(0, 1, 0) };
/** Cupped over the headset on his left ear: palm to it, fingers up — which puts the thumb back. */
const EAR_L = { palm: V(1, 0, 0), thumb: V(0, 0, 1) };
/** A hammer fist: the little-finger edge down, the palm in, the thumb end up and forward along the forearm's line. */
const HAMMER_R = { palm: V(-1, 0, 0), thumb: V(0, 0.55, -0.83) };
const HAMMER_L = { palm: V(1, 0, 0), thumb: V(0, 0.55, -0.83) };
/** The back of the hand to the screen, the finger up at it. */
const FINGER_R = { palm: V(0, 0, 1), thumb: V(1, 0, 0) };
const FINGER_L = { palm: V(0, 0, 1), thumb: V(-1, 0, 0) };
/** On top of his head: palms down, fingers in toward each other, so the thumbs point back. */
const CROWN = { palm: V(0, -1, 0), thumb: V(0, 0, 1) };
/** Forearms folded across the desk: palms down, fingers across to the other elbow, thumbs back toward him. */
const FOLD = { palm: V(0, -1, 0), thumb: V(0, 0, 1) };

/**
 * The man at the desk by the office door on the prologue's call floor, a
 * scammer on his headset, acted to the clip of his call (seconds in:
 * `update`'s `T`, which the scene holds at RAGE_HOLD till Ravi's on the
 * floor). Sat working the mark with all the charm in the world, then still
 * as the mark swears at him; up out of the chair at "Are you listening to
 * me?", laying down the law at the screen and walking it off, then a fist on
 * the desk for every shouted word of "Do not redeem the cards!"; hands on his
 * head and away as the mark redeems them; a blow for every "No!". Once it's
 * over he gives the screen the finger, sweeps the desk clear, gets his
 * breath, sits back down and puts his face in his arms.
 */
export class PrologueRager {
  private items: Item[] = [];
  private seat: THREE.Vector3;
  private yaw0: number;
  private fwd: THREE.Vector3;
  private right: THREE.Vector3;
  private chairHome: { p: THREE.Vector3; ry: number } | null = null;
  private chairShove = 0;
  private chairWant = 0;
  private sat = true;
  private nextBlow = 0;
  private flipping = false;
  /** His own clock, for what he does while the clip's held. */
  private clock = 0;
  private clickNext = 2;
  /** His own reckoning of how far down in the chair he is: the rig's sit blend, at the rig's rate. */
  private sitK = 1;
  private sitWant = 1;
  /** The chair kept back at least this far (0..1 of its shove) while he's backing onto it. */
  private chairFloor = 0;
  private walking = false;
  /** The pose as it's eased onto him. */
  private cur: Held | null = null;
  private static _a = V();
  private static _t = V();
  private static _p = V();
  private static _n = V();
  private static _m = new THREE.Matrix4();
  private static _qR = new THREE.Quaternion();
  private static _qL = new THREE.Quaternion();

  constructor(
    private readonly e: Enemy,
    seat: THREE.Vector3,
    yaw: number,
    private readonly chair: THREE.Object3D | undefined,
    private readonly desk: RagerDesk,
    private readonly audio: AudioManager
  ) {
    this.seat = seat.clone();
    this.yaw0 = yaw;
    this.fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right = V(Math.cos(yaw), 0, -Math.sin(yaw));
    if (chair) this.chairHome = { p: chair.position.clone(), ry: chair.rotation.y };
    for (const o of desk.items) {
      this.items.push({
        o,
        kind: (o.userData.kind as string) ?? 'thing',
        y0: o.position.y,
        rx0: o.rotation.x,
        rz0: o.rotation.z,
        hop: 0,
        hopV: 0,
        wob: 0,
        state: 'desk',
        vel: V(),
        spin: V(),
        lie: null,
        landed: false
      });
    }
  }

  /** A spot by his seat: `f` toward the desk, `r` to his right. */
  private spot(f: number, r: number): THREE.Vector3 {
    return this.seat.clone().addScaledVector(this.fwd, f).addScaledVector(this.right, r);
  }

  /**
   * A frame of him: `T` seconds into the clip (below 0: not started yet),
   * `level` how loud it is right now (0..1), `ear` where Ravi's hearing it from.
   */
  update(dt: number, T: number, level: number, ear: THREE.Vector3): void {
    const e = this.e;
    this.clock += dt;
    this.sitK += (this.sitWant - this.sitK) * Math.min(1, dt * 4.5);
    T = Math.max(0, T);
    const d = e.position.distanceTo(ear);
    const mine = !MARK.some(([a, b]) => T >= a && T < b) && T < 53;
    // His mouth goes with the clip when it's him talking
    const talk = mine ? clamp01(level * 1.5) : 0;
    let face = { open: talk, eyes: 1, frown: 0, smile: 0 };
    let tg: Target;
    if (T < 24.3) {
      tg = T < 22.0 ? this.charm(T) : this.waiting();
      face = { open: talk * 0.7, eyes: 0.95, frown: 0, smile: T < 22.0 ? 0.35 : 0.1 };
      this.hold(this.seat, this.yaw0);
    } else if (T < 27.75) {
      tg = this.insulted(T);
      const k = ease((T - 24.4) / 2.5);
      face = { open: 0, eyes: 1 - 0.4 * k, frown: k, smile: 0 };
      this.hold(this.seat, this.yaw0);
    } else if (T < 53.1) {
      tg = this.onHisFeet(T, dt, d);
      const horror = span(T, 44.4, 47.2, 0.15);
      face = horror > 0.5 ? { open: 0.5 + 0.3 * talk, eyes: 1, frown: 0.4, smile: 0 } : { open: Math.max(talk, 0.06), eyes: 0.55, frown: 1, smile: 0 };
    } else {
      tg = this.after(T, dt, d);
      face = T < 57.3 ? { open: 0.12, eyes: 0.5, frown: 1, smile: 0 } : T < 60.2 ? { open: 0.22, eyes: 0.6, frown: 0.6, smile: 0 } : { open: 0.04, eyes: 0.1, frown: 0.3, smile: 0 };
    }
    // Stood: the blows' timing
    this.blowSounds(T, d);
    if (this.flipping !== (T >= 53.1 && T < 55.7)) {
      this.flipping = !this.flipping;
      if (!this.flipping) e.setMiddleFingers(false, false);
    }
    e.setRage(face.open, face.eyes, face.frown, face.smile);
    e.setHeadLook(null);
    this.apply(tg, dt);
    this.updateChair(dt);
    this.updateItems(dt, ear);
  }

  // ------------------------------------------------------------------ sat, working the mark

  /** How much a stressed syllable's just gone by: 1 on it, falling away over `len`. */
  private accent(T: number, at: number[], len = 0.35): number {
    let a = 0;
    for (const o of at) {
      const u = T - o;
      if (u >= 0 && u < len) a = Math.max(a, (1 - u / len) ** 2);
    }
    return a;
  }

  /** Talking the mark round: sat back easy, the mouse in one hand, the other doing the persuading. */
  private charm(T: number): Target {
    const acc = this.accent(T, STRESS);
    const mouse = V(0.27 + 0.012 * Math.sin(T * 1.3), DESK_Y, -0.46 + 0.01 * Math.sin(T * 0.9));
    let hL = V(-0.2, DESK_Y, -0.42);
    let left = DOWN_L;
    let hR = mouse;
    let right = DOWN_R;
    let curl = 0.3;
    // "I'll do this for you": the open hand, offered to the screen
    const offer = span(T, 1.4, 4.0, 0.3);
    // "you don't have to …": waved away
    const wave = span(T, 4.35, 5.7, 0.2);
    // "if that makes you feel more comfortable": a hand on his heart
    const heart = span(T, 8.5, 10.6, 0.35);
    // "whenever you want": both hands, palms up — whatever suits you
    const shrug = span(T, 13.4, 15.3, 0.3);
    // "whatever's more convenient for you": the hand rolling it along
    const roll = span(T, 16.3, 18.7, 0.3);
    if (offer > 0) {
      hL = hL.lerp(V(-0.22, 0.97 + 0.04 * acc, -0.47), offer);
      left = { palm: V(0.2, 0.9, -0.4), thumb: V(-1, 0, 0) };
    } else if (wave > 0) {
      hL = hL.lerp(V(-0.25 + 0.07 * Math.sin((T - 4.35) * 9), 0.95, -0.42), wave);
      left = { palm: V(0, 0, -1), thumb: V(1, 0, 0) };
    } else if (heart > 0) {
      hL = hL.lerp(V(-0.05, 1.0, -0.16), heart);
      left = { palm: V(0, 0, 1), thumb: V(0, 1, 0) };
    } else if (roll > 0) {
      const a = (T - 16.3) * 7;
      hL = hL.lerp(V(-0.24 + 0.05 * Math.cos(a), 0.96 + 0.05 * Math.sin(a), -0.44), roll);
      left = { palm: V(0.3, 0.8, -0.3), thumb: V(-1, 0, 0) };
    }
    if (shrug > 0) {
      hL = hL.lerp(V(-0.3, 0.93, -0.36), shrug);
      hR = mouse.clone().lerp(V(0.3, 0.93, -0.36), shrug);
      left = UP_L;
      right = UP_R;
      curl = 0.15;
    }
    // "Okay?": a nod, eyebrows up, sat forward
    const ok = span(T, 21.6, 22.3, 0.15);
    return {
      hR,
      hL,
      ...turn(right, left),
      curl,
      lean: 0.08 + 0.08 * ok + 0.03 * Math.sin(T * 0.6),
      twist: 0.06 * Math.sin(T * 0.35) - 0.08 * offer,
      // Nodding along with himself, the head tipped over, now and then a look away and back
      head: V(-0.09 * acc + 0.04 * Math.sin(T * 0.8) - 0.12 * ok, 0.12 * Math.sin(T * 0.23) + 0.18 * span(T, 11.2, 12.4, 0.3), 0.08 * Math.sin(T * 0.31) + 0.1 * shrug),
      shift: V(),
      rate: 7
    };
  }

  /** Waiting on the mark's answer (as long as the scene's holding the clip): leant in, a hand to the headset, clicking about. */
  private waiting(): Target {
    const c = this.clock;
    if (c >= this.clickNext) {
      this.clickNext = c + 1.6 + Math.random() * 3;
      this.audio.keyClatter(99);
    }
    // Now and then he looks off, and back to the screen
    const away = Math.max(0, Math.sin(c * 0.37) - 0.75) * 4;
    const lean = 0.18 + 0.02 * Math.sin(c * 1.7);
    return {
      hR: V(0.27 + 0.02 * Math.sin(c * 0.9), DESK_Y, -0.46 + 0.015 * Math.sin(c * 1.4)),
      hL: this.earAt(lean),
      ...turn(DOWN_R, EAR_L),
      curl: 0.35,
      lean,
      twist: 0.04,
      head: V(-0.06, 0.04 + 0.35 * away, 0.12),
      shift: V(0, 0.006 * Math.sin(c * 1.9), 0),
      elbow: ELBOW_UP,
      rate: 4
    };
  }

  /** The mark swearing at him: he stops dead, the headset pressed to his ear, the head going slowly side to side. */
  private insulted(T: number): Target {
    const recoil = Math.exp(-Math.max(0, T - 24.4) * 3) * (T > 24.35 ? 1 : 0);
    const shake = span(T, 26.3, 27.3, 0.2) * Math.sin((T - 26.3) * 7);
    const inhale = span(T, 27.4, 27.9, 0.15);
    const lean = 0.14 + 0.18 * ease((T - 25.3) / 1.2) - 0.1 * recoil - 0.05 * inhale;
    return {
      hR: V(0.22, DESK_Y, -0.44),
      hL: this.earAt(lean),
      ...turn(DOWN_R, EAR_L),
      curl: 0.55,
      lean,
      twist: 0,
      head: V(0.14 * recoil - 0.08 * ease((T - 25.3) / 1) + 0.18 * inhale, 0.22 * shake, 0.14 * span(T, 25.3, 26.4, 0.25)),
      shift: V(0, 0.02 * inhale, 0),
      elbow: ELBOW_UP,
      rate: 8
    };
  }

  // ------------------------------------------------------------------ up

  /** His left ear, for a hand cupped over the headset on it (body frame): sat or stood, leant forward by `lean`. */
  private earAt(lean: number, crouch = 0): THREE.Vector3 {
    const y = 1.59 - 0.355 * this.sitK - 0.42 * crouch;
    return V(-0.14, y - EAR_R * (1 - Math.cos(lean)), -0.01 - EAR_R * Math.sin(lean));
  }

  /** Off the chair and on his feet, from "Are you listening to me?" to the last "No!". */
  private onHisFeet(T: number, dt: number, d: number): Target {
    const desk = this.spot(STAND_F, 0);
    // ----- "Are you listening to me?": his weight over his feet, pushing up off the desk and the chair shoved back; a step in, at the screen
    if (T < 28.45) {
      if (this.sat && T >= 27.82) {
        this.sitDown(false);
        this.chairWant = 1;
        this.audio.bodyThud(d);
      }
      if (T < 28.1) this.hold(this.seat, this.yaw0);
      else this.goTo(desk, dt, 0.22);
      const off = ease((T - 27.98) / 0.3);
      const jab = this.accent(T, [28.35], 0.4);
      const lean = 0.55 - 0.22 * off + 0.08 * jab;
      return {
        hR: V(0.22, DESK_Y, -0.46).lerp(V(0.14, 1.1, -0.4), off).lerp(V(0.07, 1.22, -0.64), jab),
        hL: V(-0.22, DESK_Y, -0.46).lerp(this.earAt(lean), off),
        ...(off < 0.5 ? turn(DOWN_R, DOWN_L) : turn(EDGE_R, EAR_L)),
        curl: 0.5 - 0.3 * off,
        lean,
        twist: 0.06 * jab,
        head: V(0.12 - 0.1 * jab, 0, 0),
        shift: V(),
        elbow: V(0.6, -0.8, 0.4).lerp(ELBOW_UP, off),
        rate: 10
      };
    }
    // ----- "I'm gonna take a HUNDRED dollars away from you": at the screen, the hand chopping at it, the other on the headset
    if (T < 32.85) {
      this.goTo(desk, dt, 0.22);
      const jab = this.accent(T, JABS, 0.32);
      const lean = 0.3 + 0.12 * jab;
      return {
        hR: V(0.14, 1.1, -0.4).lerp(V(0.07, 1.22, -0.64), jab),
        hL: this.earAt(lean),
        ...turn(EDGE_R, EAR_L),
        curl: 0.15,
        lean,
        twist: 0.08 * jab,
        head: V(0.06 - 0.1 * jab, 0.06 * Math.sin(T * 1.3), 0),
        shift: V(),
        elbow: ELBOW_UP,
        rate: 14
      };
    }
    // ----- "I told you not to use that language around me": walked off a few slow steps, still at it, then back
    if (T < 36.45) {
      const out = this.spot(-0.05, -0.62);
      let there = false;
      if (T < 35.55) there = this.goTo(out, dt, 0.3, this.yawTo(this.spot(0.85, 0)));
      else this.goTo(desk, dt, 0.36);
      const chop = this.accent(T, CHOPS, 0.3);
      // "Okay?": both hands out at the screen
      const ok = span(T, 36.1, 36.6, 0.12);
      const lean = 0.1 + 0.1 * chop;
      const t: Target = {
        hR: V(0.2, 1.22 - 0.22 * chop, -0.38 - 0.06 * chop),
        hL: this.earAt(lean),
        ...turn(EDGE_R, EAR_L),
        curl: 0.2,
        lean,
        twist: there ? 0.1 * chop : 0,
        head: V(0.05 - 0.1 * chop, 0.05 * Math.sin(T * 1.1), 0),
        shift: V(),
        elbow: ELBOW_UP,
        rate: 12
      };
      if (ok > 0) {
        t.hR.lerp(V(0.32, 1.05, -0.4), ok);
        t.hL.lerp(V(-0.32, 1.05, -0.4), ok);
        Object.assign(t, turn(UP_R, UP_L));
        t.head.x += 0.14 * ok;
      }
      return t;
    }
    // ----- the mark's going to redeem them: hands to his head, turned away, back to the screen
    if (T >= 44.35 && T < 47.35) {
      const away = this.spot(-0.18, 0.42);
      if (T < 44.7) this.goTo(desk, dt, 0.2);
      else if (T < 46.25) this.goTo(away, dt, 0.28, this.yaw0 + 2.3);
      else this.goTo(desk, dt, 0.42);
      const up = span(T, 45.6, 46.25, 0.2);
      const down = ease((T - 47.0) / 0.3);
      const hands = V(0.085, 1.68, 0.03).lerp(V(0.25, DESK_Y, -0.3), down);
      return {
        hR: hands,
        hL: V(-hands.x, hands.y, hands.z),
        ...(down < 0.5 ? turn(CROWN, CROWN) : turn(DOWN_R, DOWN_L)),
        curl: 0.35,
        lean: 0.04 + 0.5 * down - 0.06 * up,
        twist: 0.1 * Math.sin(T * 1.9) * (1 - down),
        // Staring at it; up at the ceiling; at it again
        head: V(0.1 + 0.35 * up - 0.2 * down, 0.15 * Math.sin(T * 2.1) * (1 - up), 0),
        shift: V(),
        // Elbows out to the sides and a little forward, holding his head
        elbow: V(1, 0.15, -0.35).lerp(V(0.6, -0.5, 0.6), down),
        rate: 9
      };
    }
    // ----- at the desk, over it, a fist down on every shouted word
    this.goTo(desk, dt, 0.3);
    return this.atTheDesk(T);
  }

  /** Bent over the desk on his fists, at the screen: and the blows. */
  private atTheDesk(T: number): Target {
    const scream = span(T, 51.35, 52.2, 0.18);
    const fR = this.fist(T, 'R');
    const fL = this.fist(T, 'L');
    const hit = Math.max(fR.hit, fL.hit);
    const rise = Math.max(fR.up, fL.up);
    const lean = 0.62 + 0.14 * hit - 0.12 * rise - 0.7 * scream;
    const jab = this.accent(T, JABS, 0.3);
    const t: Target = {
      hR: V(0.25, DESK_Y + 0.01 + fR.up, -0.3 + fR.back).lerp(V(0.08, 1.16, -0.6), jab),
      hL: V(-0.25, DESK_Y + 0.01 + fL.up, -0.3 + fL.back),
      ...turn(HAMMER_R, HAMMER_L),
      curl: fR.up > 0.02 || fL.up > 0.02 || hit > 0.1 ? 1 : 0.85,
      lean,
      // The shoulder goes back with the fist coming up, and through with it coming down
      twist: 0.14 * (fL.up - fR.up),
      crouch: (0.08 + 0.06 * hit) * (1 - scream),
      // Chin up at the screen as the fists go up; down at the desk as they land; thrown back screaming
      head: V(-0.1 + 0.28 * rise - 0.25 * hit + 0.6 * scream, 0.06 * Math.sin(T * 1.7), 0),
      shift: V(),
      elbow: V(0.6, -0.5, 0.6),
      rate: 30
    };
    if (scream > 0) {
      // Straight up, fists by his chest, screaming at the ceiling
      t.hR.lerp(V(0.2, 1.28, -0.24), scream);
      t.hL.lerp(V(-0.2, 1.28, -0.24), scream);
      t.elbow = V(0.6, -0.5, 0.6).lerp(V(0.5, -1, 0.3), scream);
      t.curl = 1;
    }
    return t;
  }

  /**
   * One hand through the blows: how far up off the desk it is, drawn back
   * toward him, and how much it's just landed (1 at the moment it does).
   * Up slowly, down hard, held on the desk a moment, eased off it.
   */
  private fist(T: number, hand: 'R' | 'L'): { up: number; back: number; hit: number } {
    let up = 0;
    let hit = 0;
    for (const b of BLOWS) {
      if (b.hand !== hand && b.hand !== 'B') continue;
      const u = T - b.at;
      const wind = b.wind ?? 0.42;
      if (u < -wind || u > 0.6) continue;
      const top = 0.28 + 0.18 * b.k;
      let y: number;
      if (u < -0.12) y = top * ease((u + wind) / Math.max(0.05, wind - 0.12));
      else if (u < 0) {
        const s = (u + 0.12) / 0.12;
        y = top * (1 - s * s);
      } else if (u < 0.18) y = 0;
      else y = 0.05 * ease((u - 0.18) / 0.4);
      up = Math.max(up, y);
      if (u >= -0.05 && u < 0.3) hit = Math.max(hit, b.k * (u < 0 ? 1 + u / 0.05 : 1 - u / 0.3));
    }
    return { up, back: 0.3 * up, hit: Math.min(1, hit) };
  }

  /** The blows' sound and the desk jumping, as each lands. */
  private blowSounds(T: number, d: number): void {
    while (this.nextBlow < BLOWS.length && T >= BLOWS[this.nextBlow].at) {
      const b = BLOWS[this.nextBlow++];
      if (T - b.at > 0.15) continue; // (long gone: a skip, not a blow)
      const near = Math.max(0, 1 - d / 32);
      this.audio.sampleSlice(SMASH.url, SMASH.from, SMASH.to, (0.08 + 0.75 * near * near) * Math.min(1.3, b.k));
      this.jolt(b.k);
    }
  }

  // ------------------------------------------------------------------ after: the finger, the desk cleared, back down

  private after(T: number, dt: number, d: number): Target {
    const e = this.e;
    const desk = this.spot(STAND_F, 0);
    if (T < 55.7) {
      // The finger, right in the screen's face; then both of them
      this.goTo(desk, dt, 0.3);
      const at = T - 53.1;
      const both = at > 0.9;
      e.setMiddleFingers(both, true);
      const j = Math.abs(Math.sin(at * 3.4));
      return {
        hR: V(0.13, 1.26 + 0.02 * j, -0.46 - 0.07 * j),
        hL: both ? V(-0.14, 1.24 + 0.02 * j, -0.44 - 0.06 * j) : V(-0.25, DESK_Y, -0.3),
        ...turn(FINGER_R, both ? FINGER_L : DOWN_L),
        curl: 1,
        lean: 0.32,
        twist: 0,
        head: V(0.1 + 0.05 * j, 0.06 * Math.sin(at * 2.3), 0),
        shift: V(),
        elbow: ELBOW_UP,
        rate: 12
      };
    }
    if (T < 57.3) {
      this.goTo(desk, dt, 0.3);
      return this.swipe(T - 55.7, dt, d);
    }
    if (T < 58.4) {
      // Hands on the empty desk, head down, getting his breath
      this.goTo(desk, dt, 0.3);
      const b = Math.sin(T * 4.4);
      return {
        hR: V(0.25, DESK_Y, -0.3),
        hL: V(-0.25, DESK_Y, -0.3),
        ...turn(DOWN_R, DOWN_L),
        curl: 0.3,
        lean: 0.58 + 0.03 * b,
        twist: 0,
        crouch: 0.12,
        head: V(-0.4 + 0.05 * b, 0, 0),
        shift: V(0, 0.012 * b, 0),
        elbow: V(0.6, -0.4, 0.7),
        rate: 5
      };
    }
    // Back off the desk onto his seat, still facing it, feeling behind him
    // for the chair and pulling it in; down into it as it comes in under him
    if (!this.sat) {
      const there = this.backTo(this.seat, dt, 0.25);
      this.chairWant = 0;
      // The chair kept just behind his legs till he's on it
      const along = PrologueRager._a.copy(e.position).sub(this.seat).dot(this.fwd);
      this.chairFloor = clamp01((0.34 - along) / 0.85);
      if (there && T >= 58.9) {
        this.sitDown(true);
        this.audio.bodyThud(d);
      }
      const reach = span(T, 58.45, 58.95, 0.15);
      return {
        hR: V(0.22, 1.0, -0.2).lerp(V(0.3, 0.86, 0.2), reach),
        hL: V(-0.2, 0.98, -0.24),
        ...turn(reach > 0.5 ? { palm: V(0, -1, 0), thumb: V(1, 0, 0) } : DOWN_R, DOWN_L),
        curl: 0.4,
        lean: 0.25 + 0.1 * reach,
        twist: -0.15 * reach,
        head: V(-0.2 - 0.1 * reach, -0.55 * reach, 0),
        shift: V(),
        elbow: V(0.4, -1, 0.3),
        rate: 7
      };
    }
    this.hold(this.seat, this.yaw0);
    // Down: the chair comes the rest of the way in as he drops onto it
    this.chairFloor = 0.42 * (1 - ease(this.sitK / 0.55));
    if (T < 60.2) {
      const k = ease((T - 59.3) / 0.9);
      return {
        hR: V(0.22, DESK_Y, -0.47),
        hL: V(-0.22, DESK_Y, -0.47),
        ...turn(DOWN_R, DOWN_L),
        curl: 0.45,
        lean: 0.3 + 0.35 * k,
        twist: 0,
        head: V(-0.2 - 0.35 * k, 0, 0),
        shift: V(),
        elbow: V(0.6, -0.6, 0.4),
        rate: 5
      };
    }
    // Face down in his folded arms on the empty desk, his shoulders going
    const b = Math.sin(T * 2.4);
    return {
      hR: V(-0.12, 0.8, -0.56),
      hL: V(0.12, 0.82, -0.5),
      ...turn(FOLD, FOLD),
      curl: 0.5,
      lean: 1.22 + 0.03 * b,
      twist: 0,
      head: V(-1.0, 0.05 * Math.sin(T * 0.7), 0),
      shift: V(0, 0.01 * b, 0),
      // Elbows out on the desk either side, the forearms across
      elbow: V(1, -0.25, -0.55),
      rate: 3
    };
  }

  private jolt(k: number): void {
    for (const it of this.items) {
      if (it.state !== 'desk') continue;
      const heavy = it.kind === 'monitor' || it.kind === 'plant';
      it.hopV = Math.max(it.hopV, (heavy ? 0.35 : 0.7) * k * (0.7 + 0.6 * Math.random()));
      it.wob = Math.max(it.wob, (heavy ? 0.05 : 0.1) * k);
    }
  }

  /** Down into the chair, or up out of it. */
  private sitDown(on: boolean): void {
    this.sat = on;
    this.sitWant = on ? 1 : 0;
    this.e.setSitting(on);
  }

  /** Kept at a spot facing a way (sat). */
  private hold(at: THREE.Vector3, yaw: number): void {
    const e = this.e;
    e.position.x = at.x;
    e.position.z = at.z;
    e.yaw = yaw;
    e.root.rotation.y = yaw;
    e.setWalk(0);
    e.walkDir = 0;
    this.walking = false;
  }

  private yawTo(p: THREE.Vector3): number {
    return Math.atan2(-(p.x - this.e.position.x), -(p.z - this.e.position.z));
  }

  /** Walks him to `to`, then stands there turning to `yaw` (the desk, by default); true once he's stood there. */
  private goTo(to: THREE.Vector3, dt: number, w: number, yaw = this.yaw0): boolean {
    const e = this.e;
    if (Math.hypot(to.x - e.position.x, to.z - e.position.z) > 0.04) {
      this.walkTo(to, dt, w);
      return false;
    }
    e.setWalk(0);
    e.walkDir = 0;
    this.walking = false;
    e.position.x = to.x;
    e.position.z = to.z;
    let off = yaw - e.yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    e.yaw += off * Math.min(1, dt * 7);
    e.root.rotation.y = e.yaw;
    return true;
  }

  /** A stride along to `to` (turning onto it first): his feet's pace, not a slide. */
  private walkTo(to: THREE.Vector3, dt: number, w: number): void {
    const e = this.e;
    this.walking = true;
    e.faceToward(to, dt, 8);
    const want = Math.atan2(-(to.x - e.position.x), -(to.z - e.position.z));
    let off = want - e.yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    const go = Math.max(0, Math.cos(off)) ** 2;
    e.setWalk(w * (0.35 + 0.65 * go));
    e.walkDir = 0;
    const dist = Math.hypot(to.x - e.position.x, to.z - e.position.z);
    const step = Math.min(dist, groundSpeed(w) * go * dt);
    if (dist > 1e-4) {
      e.position.x += ((to.x - e.position.x) / dist) * step;
      e.position.z += ((to.z - e.position.z) / dist) * step;
    }
  }

  /** Steps him back onto `to` without turning round: still facing `yaw`, the walk run backwards. True once he's there. */
  private backTo(to: THREE.Vector3, dt: number, w: number, yaw = this.yaw0): boolean {
    const e = this.e;
    e.yaw = yaw;
    e.root.rotation.y = yaw;
    const dist = Math.hypot(to.x - e.position.x, to.z - e.position.z);
    if (dist <= 0.01) {
      e.position.x = to.x;
      e.position.z = to.z;
      e.setWalk(0);
      e.walkDir = 0;
      this.walking = false;
      return true;
    }
    this.walking = true;
    e.setWalk(w);
    e.walkDir = Math.PI;
    const step = Math.min(dist, groundSpeed(w) * dt);
    e.position.x += ((to.x - e.position.x) / dist) * step;
    e.position.z += ((to.z - e.position.z) / dist) * step;
    return false;
  }

  /** One arm wound back, swept right across the desk, and everything on it off the end of it. */
  private swipe(at: number, dt: number, d: number): Target {
    const e = this.e;
    const wind = ease(at / 0.35);
    const sweep = ease((at - 0.35) / 0.42);
    const after = ease((at - 0.8) / 0.6);
    // His right, to his left (the desk's open end), low across the top of it.
    // The hand goes as far as his arm will take it; what it's sent flying
    // goes the rest of the way along the line it was swept on
    const line = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.25, 0.72, wind), -0.92, sweep);
    const x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.22, 0.45, wind), -0.4, sweep);
    const hR = V(x, THREE.MathUtils.lerp(0.9, 1.12, after), THREE.MathUtils.lerp(-0.4, -0.3, after));
    if (at >= 0.35 && at < 0.95) {
      // Whatever the arm reaches goes: the hand's line across the desk, in the world
      e.root.updateMatrixWorld(true);
      const hw = e.root.localToWorld(PrologueRager._a.set(line, 0.86, -0.5));
      for (const it of this.items) {
        if (it.state !== 'desk') continue;
        const ix = it.o.position.x;
        // (he's facing +z, his left is +x: the hand's going up x)
        if (hw.x < ix - 0.04) continue;
        this.launch(it);
        if (it.kind === 'keyboard' || it.kind === 'monitor') this.audio.keyClatter(d);
      }
    }
    if (at >= 0.4 && at - dt < 0.4) this.audio.deskSlam(d, 0.7);
    return {
      hR,
      hL: V(-0.36, 1.12, -0.16),
      ...turn(EDGE_R, { palm: V(0, 0, -1), thumb: V(0, 1, 0) }),
      curl: 0.4,
      lean: 0.4 + 0.3 * wind * (1 - after * 0.7),
      // Wound up turned to his right; round to his left through the sweep
      twist: -0.35 * wind + 0.9 * sweep - 0.3 * after,
      crouch: 0.12 * (1 - after),
      head: V(-0.15 + 0.3 * after, 0.4 * sweep * (1 - after * 0.5), 0),
      shift: V(),
      elbow: V(0.6, -0.6, 0.4),
      rate: 24
    };
  }

  /** Off it goes: along the desk and off its end, tumbling. */
  private launch(it: Item): void {
    it.state = 'fly';
    const heavy = it.kind === 'monitor';
    it.vel.set((heavy ? 1.6 : 2.4) + Math.random() * 1.6, (heavy ? 0.4 : 0.9) + Math.random() * 0.8, -0.2 - Math.random() * 0.6);
    it.spin.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 10, -(heavy ? 3 : 6) - Math.random() * 6);
  }

  // ------------------------------------------------------------------ the pose, the chair, the desk

  /** A hand's turn as a rotation: its thumb along +X, its palm along +Y. */
  private static handQ(h: { palm: THREE.Vector3; thumb: THREE.Vector3 } | undefined, out: THREE.Quaternion): THREE.Quaternion {
    const t = PrologueRager._t.copy(h?.thumb ?? DOWN_R.thumb).normalize();
    const p = PrologueRager._p.copy(h?.palm ?? DOWN_R.palm);
    p.addScaledVector(t, -p.dot(t)).normalize();
    const n = PrologueRager._n.crossVectors(t, p);
    return out.setFromRotationMatrix(PrologueRager._m.makeBasis(t, p, n));
  }

  /** The target eased onto him, then given to him as his pose. */
  private apply(tg: Target, dt: number): void {
    const R = PrologueRager;
    const qR = R.handQ(tg.palmR && tg.thumbR ? { palm: tg.palmR, thumb: tg.thumbR } : DOWN_R, R._qR);
    const qL = R.handQ(tg.palmL && tg.thumbL ? { palm: tg.palmL, thumb: tg.thumbL } : DOWN_L, R._qL);
    // No squat while he's walking (it plants his feet) or getting up or down
    const crouchWant = this.walking || this.sitK > 0.05 ? 0 : tg.crouch ?? 0;
    const elbowWant = tg.elbow ?? DEFAULT_ELBOW;
    const c = this.cur;
    if (!c) {
      this.cur = {
        hR: tg.hR.clone(),
        hL: tg.hL.clone(),
        qR: qR.clone(),
        qL: qL.clone(),
        curl: tg.curl,
        lean: tg.lean,
        twist: tg.twist,
        head: tg.head.clone(),
        shift: tg.shift.clone(),
        crouch: crouchWant,
        elbow: elbowWant.clone()
      };
    } else {
      const k = 1 - Math.exp(-dt * (tg.rate ?? 12));
      // A wrist turns no quicker than this, however fast the hand's going
      const kq = 1 - Math.exp(-dt * Math.min(tg.rate ?? 12, 14));
      c.hR.lerp(tg.hR, k);
      c.hL.lerp(tg.hL, k);
      c.qR.slerp(qR, kq);
      c.qL.slerp(qL, kq);
      c.head.lerp(tg.head, k);
      c.shift.lerp(tg.shift, k);
      c.lean += (tg.lean - c.lean) * k;
      c.twist += (tg.twist - c.twist) * k;
      c.curl += (tg.curl - c.curl) * k;
      c.crouch += (crouchWant - c.crouch) * Math.min(k, 1 - Math.exp(-dt * 8));
      c.elbow.lerp(elbowWant, k);
    }
    const p = this.cur!;
    // Where his shoulders are: the hips' height (sat, squatting), the chest's
    // lean and turn. The rig's are carried there too (they hang off its hips,
    // not its chest), so its arms solve from where the model's are
    const bend = V(0, -BEND_R * (1 - Math.cos(p.lean)), -BEND_R * Math.sin(p.lean));
    const ck = Math.min(1, p.crouch / 0.15);
    const drop = 0.355 * this.sitK + 0.42 * p.crouch * ck;
    const cosT = Math.cos(p.twist);
    const sinT = Math.sin(p.twist);
    const palmR = V(0, 1, 0).applyQuaternion(p.qR);
    const thumbR = V(1, 0, 0).applyQuaternion(p.qR);
    const palmL = V(0, 1, 0).applyQuaternion(p.qL);
    const thumbL = V(1, 0, 0).applyQuaternion(p.qL);
    const hand = (h: THREE.Vector3, side: number, palm: THREE.Vector3, thumb: THREE.Vector3): THREE.Vector3 => {
      const x = side * SHOULDER_X;
      const z = bend.z + 0.06 * p.crouch * ck;
      const S = V(x * cosT + z * sinT, SHOULDER_Y - drop + bend.y + p.shift.y, -x * sinT + z * cosT);
      // The wrist, back from where the hand closes (the fingers run palm × thumb
      // on the right hand, thumb × palm on the left)
      const grip = (side > 0 ? palm.clone().cross(thumb) : thumb.clone().cross(palm)).multiplyScalar(GRIP_F).addScaledVector(palm, GRIP_P);
      const v = h.clone().sub(grip).sub(S);
      if (v.length() > REACH) v.setLength(REACH);
      return S.add(v).add(grip);
    };
    const pose: Pose = {
      handR: hand(p.hR, 1, palmR, thumbR),
      handL: hand(p.hL, -1, palmL, thumbL),
      palmR,
      thumbR,
      palmL,
      thumbL,
      curl: p.curl,
      // (the rig's lean runs the other way: positive tips the chest back)
      lean: -p.lean,
      twist: p.twist,
      shift: p.shift.clone().add(bend),
      head: new THREE.Euler(p.head.x, p.head.y, p.head.z),
      elbow: p.elbow.clone()
    };
    if (p.crouch > 0.005) pose.crouch = p.crouch;
    this.e.pose = pose;
  }

  private updateChair(dt: number): void {
    const ch = this.chair;
    const h = this.chairHome;
    if (!ch || !h) return;
    // Shoved back hard when he gets up; pulled in after him when he sits,
    // no further than the backs of his legs till he's on it
    const want = Math.max(this.chairWant, this.chairFloor);
    const rate = want > this.chairShove ? 7 : 6;
    this.chairShove += (want - this.chairShove) * Math.min(1, dt * rate);
    const k = this.chairShove;
    ch.position.set(h.p.x + 0.12 * k, h.p.y, h.p.z - 0.85 * k);
    ch.rotation.y = h.ry + 0.55 * k;
  }

  private updateItems(dt: number, ear: THREE.Vector3): void {
    const D = this.desk;
    for (const it of this.items) {
      const o = it.o;
      if (it.state === 'desk') {
        // Jumping when the desk's hit, and settling
        if (it.hopV > 0 || it.hop > 0) {
          it.hop += it.hopV * dt;
          it.hopV -= 9.8 * dt;
          if (it.hop <= 0) {
            it.hop = 0;
            it.hopV = 0;
          }
          o.position.y = it.y0 + it.hop;
        }
        if (it.wob > 0.001) {
          it.wob *= Math.exp(-dt * 6);
          o.rotation.x = it.rx0 + it.wob * Math.sin(performance.now() * 0.03);
          o.rotation.z = it.rz0 + it.wob * 0.6 * Math.cos(performance.now() * 0.027);
        }
        continue;
      }
      if (it.state === 'floor') {
        if (it.lie) {
          o.rotation.x += (it.lie.x - o.rotation.x) * Math.min(1, dt * 10);
          o.rotation.z += (it.lie.z - o.rotation.z) * Math.min(1, dt * 10);
        }
        it.vel.multiplyScalar(Math.exp(-dt * 6));
        o.position.x += it.vel.x * dt;
        o.position.z += it.vel.z * dt;
        continue;
      }
      // Flying: along the top while it's over it, then off and down
      it.vel.y -= 9.8 * dt;
      o.position.addScaledVector(it.vel, dt);
      o.rotation.x += it.spin.x * dt;
      o.rotation.y += it.spin.y * dt;
      o.rotation.z += it.spin.z * dt;
      const over = o.position.x > D.x0 && o.position.x < D.x1 && o.position.z > D.z0 && o.position.z < D.z1;
      if (over && o.position.y < D.top) {
        o.position.y = D.top;
        it.vel.y = Math.max(0, it.vel.y);
      }
      if (o.position.y <= 0.01) {
        o.position.y = 0.01;
        if (!it.landed) {
          it.landed = true;
          this.landSound(it, o.position.distanceTo(ear));
        }
        if (Math.abs(it.vel.y) > 1.4) {
          it.vel.y = -it.vel.y * 0.25;
          it.vel.x *= 0.5;
          it.vel.z *= 0.5;
          it.spin.multiplyScalar(0.4);
        } else {
          it.state = 'floor';
          it.vel.y = 0;
          // Down on its side, its back, its face
          const r = Math.random();
          const side = it.kind === 'mug' || it.kind === 'pens' || it.kind === 'plant';
          const flat = it.kind === 'papers' || it.kind === 'mouse';
          it.lie = new THREE.Euler(
            flat ? 0 : it.kind === 'monitor' ? (r < 0.5 ? Math.PI / 2 : -Math.PI / 2) : it.kind === 'keyboard' ? (r < 0.4 ? Math.PI : 0) : side ? Math.PI / 2 : 0,
            0,
            0
          );
          o.rotation.x = THREE.MathUtils.euclideanModulo(o.rotation.x + Math.PI, Math.PI * 2) - Math.PI;
          o.rotation.z = THREE.MathUtils.euclideanModulo(o.rotation.z + Math.PI, Math.PI * 2) - Math.PI;
        }
      }
    }
  }

  private landSound(it: Item, d: number): void {
    const a = this.audio;
    switch (it.kind) {
      case 'monitor':
        a.deskSlam(d, 0.6);
        a.pistolClatter(d);
        break;
      case 'mug':
        a.glassShatter(d);
        break;
      case 'keyboard':
      case 'phone':
      case 'mouse':
        a.pistolClatter(d);
        break;
      case 'pens':
      case 'plate':
        a.canClatter(d);
        break;
      case 'plant':
        a.bodyThud(d);
        break;
    }
  }
}
