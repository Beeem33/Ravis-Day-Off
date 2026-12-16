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
  /** How quickly the eased pose follows (per second): fast for blows, slower between things. */
  rate?: number;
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
  /** The pose as it's eased onto him. */
  private cur: Target | null = null;
  private static _a = V();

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
    const mouse = V(0.27 + 0.012 * Math.sin(T * 1.3), DESK_Y, -0.45 + 0.01 * Math.sin(T * 0.9));
    let hL = V(-0.2, DESK_Y, -0.38);
    let palmL = V(0, -1, 0);
    let thumbL = V(1, 0, 0);
    let hR = mouse;
    let palmR = V(0, -1, 0);
    let thumbR = V(-1, 0, 0);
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
      palmL = V(0.2, 0.9, -0.4).normalize();
      thumbL = V(1, 0, 0);
    } else if (wave > 0) {
      hL = hL.lerp(V(-0.25 + 0.07 * Math.sin((T - 4.35) * 9), 0.95, -0.42), wave);
      palmL = V(0, 0, -1);
      thumbL = V(1, 0, 0);
    } else if (heart > 0) {
      hL = hL.lerp(V(-0.05, 1.0, -0.16), heart);
      palmL = V(0, 0, 1);
      thumbL = V(0, 1, 0);
    } else if (roll > 0) {
      const a = (T - 16.3) * 7;
      hL = hL.lerp(V(-0.24 + 0.05 * Math.cos(a), 0.96 + 0.05 * Math.sin(a), -0.44), roll);
      palmL = V(0.3, 0.8, -0.3).normalize();
      thumbL = V(1, 0, 0);
    }
    if (shrug > 0) {
      hL = hL.lerp(V(-0.3, 0.93, -0.36), shrug);
      hR = mouse.clone().lerp(V(0.3, 0.93, -0.36), shrug);
      palmL = V(0, 1, 0);
      thumbL = V(-1, 0, 0);
      palmR = V(0, 1, 0);
      thumbR = V(1, 0, 0);
      curl = 0.15;
    }
    // "Okay?": a nod, eyebrows up, sat forward
    const ok = span(T, 21.6, 22.3, 0.15);
    return {
      hR,
      hL,
      palmR,
      thumbR,
      palmL,
      thumbL,
      curl,
      lean: 0.04 + 0.08 * ok + 0.03 * Math.sin(T * 0.6),
      twist: 0.06 * Math.sin(T * 0.35) - 0.08 * offer,
      // Nodding along with himself, the head tipped over, now and then a look away and back
      head: V(-0.09 * acc + 0.04 * Math.sin(T * 0.8) - 0.12 * ok, 0.12 * Math.sin(T * 0.23) + 0.18 * span(T, 11.2, 12.4, 0.3), 0.08 * Math.sin(T * 0.31) + 0.1 * shrug),
      shift: V(0, 0, -0.03 * ok),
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
    return {
      hR: V(0.27 + 0.02 * Math.sin(c * 0.9), DESK_Y, -0.45 + 0.015 * Math.sin(c * 1.4)),
      hL: V(-0.14, 1.19, -0.02),
      palmR: V(0, -1, 0),
      thumbR: V(-1, 0, 0),
      palmL: V(1, 0, 0),
      thumbL: V(0, 0, -1),
      curl: 0.35,
      lean: 0.16 + 0.02 * Math.sin(c * 1.7),
      twist: 0.04,
      head: V(-0.06, 0.04 + 0.35 * away, 0.12),
      shift: V(0, 0.006 * Math.sin(c * 1.9), -0.04),
      rate: 4
    };
  }

  /** The mark swearing at him: he stops dead, the headset pressed to his ear, the head going slowly side to side. */
  private insulted(T: number): Target {
    const recoil = Math.exp(-Math.max(0, T - 24.4) * 3) * (T > 24.35 ? 1 : 0);
    const shake = span(T, 26.3, 27.3, 0.2) * Math.sin((T - 26.3) * 7);
    const inhale = span(T, 27.4, 27.9, 0.15);
    return {
      hR: V(0.22, DESK_Y, -0.42),
      hL: V(-0.14, 1.2, -0.02),
      palmR: V(0, -1, 0),
      thumbR: V(-1, 0, 0),
      palmL: V(1, 0, 0),
      thumbL: V(0, 0, -1),
      curl: 0.55,
      lean: 0.1 + 0.18 * ease((T - 25.3) / 1.2) - 0.08 * recoil,
      twist: 0,
      head: V(0.14 * recoil - 0.08 * ease((T - 25.3) / 1) + 0.18 * inhale, 0.22 * shake, 0.14 * span(T, 25.3, 26.4, 0.25)),
      shift: V(0, 0.03 * inhale, -0.05 * ease((T - 25.3) / 1.2)),
      rate: 8
    };
  }

  // ------------------------------------------------------------------ up

  /** His ear, as a hand goes to the headset on it (body frame, stood, bent forward by `lean`). */
  private earAt(lean: number): THREE.Vector3 {
    const b = this.bend(lean);
    return V(-0.14, 1.6 + b.y, -0.02 + b.z);
  }

  /** Off the chair and on his feet, from "Are you listening to me?" to the last "No!". */
  private onHisFeet(T: number, dt: number, d: number): Target {
    const e = this.e;
    const desk = this.spot(0.16, 0);
    // ----- up out of the chair, shoving it back
    if (T < 28.45) {
      if (this.sat && T >= 27.82) {
        this.sat = false;
        e.setSitting(false);
        this.chairWant = 1;
        this.audio.bodyThud(d);
      }
      if (T < 28.1) this.hold(this.seat, this.yaw0);
      else this.goTo(desk, dt, 0.22);
      const jab = this.accent(T, [28.35], 0.4);
      return {
        hR: V(0.22, DESK_Y, -0.42).lerp(V(0.1, 1.2, -0.55), jab),
        hL: V(-0.22, DESK_Y, -0.42),
        palmR: V(0, -1, 0),
        thumbR: V(-1, 0, 0),
        palmL: V(0, -1, 0),
        thumbL: V(1, 0, 0),
        curl: 0.6,
        lean: 0.5,
        twist: 0,
        head: V(0.22, 0, 0),
        shift: V(0, 0, -0.06),
        rate: 10
      };
    }
    // ----- "I'm gonna take a HUNDRED dollars away from you": at the screen, the hand chopping at it, the other on the headset
    if (T < 32.85) {
      this.goTo(desk, dt, 0.22);
      const jab = this.accent(T, JABS, 0.32);
      const lean = 0.32 + 0.1 * jab;
      return {
        hR: V(0.13, 1.12, -0.42).lerp(V(0.06, 1.2, -0.6), jab),
        hL: this.earAt(lean),
        palmR: V(-1, 0, 0),
        thumbR: V(0, 1, 0),
        palmL: V(1, 0, 0),
        thumbL: V(0, 0, -1),
        curl: 0.15,
        lean,
        twist: 0.08 * jab,
        head: V(0.12 - 0.12 * jab, 0.06 * Math.sin(T * 1.3), 0),
        shift: V(),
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
      const t: Target = {
        hR: V(0.2, 1.22 - 0.22 * chop, -0.36 - 0.06 * chop),
        hL: this.earAt(0.12),
        palmR: V(-1, 0, 0),
        thumbR: V(0, 1, 0),
        palmL: V(1, 0, 0),
        thumbL: V(0, 0, -1),
        curl: 0.2,
        lean: 0.12 + 0.08 * chop,
        twist: there ? 0.1 * chop : 0,
        head: V(0.05 - 0.1 * chop, 0.05 * Math.sin(T * 1.1), 0),
        shift: V(),
        rate: 12
      };
      if (ok > 0) {
        t.hR.lerp(V(0.34, 1.05, -0.38), ok);
        t.hL.lerp(V(-0.34, 1.05, -0.38), ok);
        t.palmR = V(0, 1, 0);
        t.thumbR = V(1, 0, 0);
        t.palmL = V(0, 1, 0);
        t.thumbL = V(-1, 0, 0);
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
      const hands = V(0.1, 1.76, -0.01).lerp(V(0.22, DESK_Y, -0.36), down);
      return {
        hR: hands,
        hL: V(-hands.x, hands.y, hands.z),
        palmR: V(0, -1, 0),
        thumbR: V(0, 0, -1),
        palmL: V(0, -1, 0),
        thumbL: V(0, 0, -1),
        curl: 0.45,
        lean: 0.06 + 0.4 * down,
        twist: 0.1 * Math.sin(T * 1.9),
        // Staring at it; up at the ceiling; at it again
        head: V(0.1 + 0.35 * up, 0.15 * Math.sin(T * 2.1) * (1 - up), 0),
        shift: V(),
        rate: 9
      };
    }
    // ----- at the desk, over it, a fist down on every shouted word
    this.goTo(desk, dt, 0.3);
    return this.atTheDesk(T);
  }

  /** Bent over the desk, both hands on it, at the screen: and the blows. */
  private atTheDesk(T: number): Target {
    const scream = span(T, 51.35, 52.2, 0.18);
    const fR = this.fist(T, 'R');
    const fL = this.fist(T, 'L');
    const hit = Math.max(fR.hit, fL.hit);
    const rise = Math.max(fR.up, fL.up);
    const lean = 0.55 + 0.18 * hit - 0.1 * rise - 0.65 * scream;
    const jab = this.accent(T, JABS, 0.3);
    const t: Target = {
      hR: V(0.2, DESK_Y + fR.up, -0.36 + fR.back).lerp(V(0.05, 1.08, -0.62), jab),
      hL: V(-0.2, DESK_Y + fL.up, -0.36 + fL.back),
      palmR: V(0, -1, 0.2),
      thumbR: V(-1, 0, 0),
      palmL: V(0, -1, 0.2),
      thumbL: V(1, 0, 0),
      curl: fR.up > 0.02 || fL.up > 0.02 || hit > 0.1 ? 1 : 0.5,
      lean,
      twist: 0.12 * (fL.up - fR.up),
      crouch: 0.12 + 0.1 * hit,
      // Chin up at the screen as the fists go up; down at the desk as they land; thrown back screaming
      head: V(0.18 + 0.3 * rise - 0.3 * hit + 0.5 * scream, 0.06 * Math.sin(T * 1.7), 0),
      shift: V(),
      rate: 30
    };
    if (scream > 0) {
      // Straight up, fists by his chest, screaming at the ceiling
      t.hR.lerp(V(0.2, 1.3, -0.26), scream);
      t.hL.lerp(V(-0.2, 1.3, -0.26), scream);
      t.crouch = (t.crouch ?? 0) * (1 - scream);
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
      const top = 0.3 + 0.2 * b.k;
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
    const desk = this.spot(0.16, 0);
    if (T < 55.7) {
      // The finger, right in the screen's face; then both of them
      this.goTo(desk, dt, 0.3);
      const at = T - 53.1;
      const both = at > 0.9;
      e.setMiddleFingers(both, true);
      const j = Math.abs(Math.sin(at * 3.4));
      return {
        hR: V(0.12, 1.2 + 0.03 * j, -0.56 - 0.1 * j),
        hL: both ? V(-0.14, 1.18 + 0.03 * j, -0.54 - 0.09 * j) : V(-0.22, DESK_Y, -0.36),
        palmR: V(0, 0, 1),
        thumbR: V(-1, 0, 0),
        palmL: both ? V(0, 0, 1) : V(0, -1, 0),
        thumbL: V(1, 0, 0),
        curl: 1,
        lean: 0.36,
        twist: 0,
        head: V(0.12 + 0.05 * j, 0.06 * Math.sin(at * 2.3), 0),
        shift: V(),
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
        hR: V(0.24, DESK_Y, -0.36),
        hL: V(-0.24, DESK_Y, -0.36),
        palmR: V(0, -1, 0),
        thumbR: V(-1, 0, 0),
        palmL: V(0, -1, 0),
        thumbL: V(1, 0, 0),
        curl: 0.3,
        lean: 0.55 + 0.03 * b,
        twist: 0,
        crouch: 0.08,
        head: V(-0.35 + 0.05 * b, 0, 0),
        shift: V(0, 0.015 * b, 0),
        rate: 5
      };
    }
    // Pulls the chair back in under him and drops into it
    this.goTo(this.seat, dt, 0.2);
    this.chairWant = 0;
    if (!this.sat && T >= 58.8) {
      this.sat = true;
      e.setSitting(true);
      this.audio.bodyThud(d);
    }
    if (T < 60.2) {
      return {
        hR: V(0.22, DESK_Y, -0.44),
        hL: V(-0.22, DESK_Y, -0.44),
        palmR: V(0, -1, 0),
        thumbR: V(-1, 0, 0),
        palmL: V(0, -1, 0),
        thumbL: V(1, 0, 0),
        curl: 0.5,
        lean: 0.3 + 0.3 * ease((T - 59.2) / 1),
        twist: 0,
        head: V(-0.2 - 0.3 * ease((T - 59.2) / 1), 0, 0),
        shift: V(0, 0, -0.06),
        rate: 5
      };
    }
    // Face down in his folded arms on the empty desk, his shoulders going
    // (sat, it's the shoulders that come forward: right down over the desk, the head on the arms)
    const b = Math.sin(T * 2.4);
    return {
      hR: V(-0.13, 0.81, -0.5),
      hL: V(0.14, 0.82, -0.54),
      palmR: V(0, -1, 0),
      thumbR: V(-1, 0, 0),
      palmL: V(0, -1, 0),
      thumbL: V(1, 0, 0),
      curl: 0.55,
      lean: 0.72 + 0.03 * b,
      twist: 0,
      head: V(-0.75, 0.05 * Math.sin(T * 0.7), 0),
      shift: V(0, -0.2 + 0.012 * b, -0.34),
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

  /** Kept at a spot facing a way (sat). */
  private hold(at: THREE.Vector3, yaw: number): void {
    const e = this.e;
    e.position.x = at.x;
    e.position.z = at.z;
    e.yaw = yaw;
    e.root.rotation.y = yaw;
    e.setWalk(0);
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

  /** One arm wound back, swept right across the desk, and everything on it off the end of it. */
  private swipe(at: number, dt: number, d: number): Target {
    const e = this.e;
    const wind = ease(at / 0.35);
    const sweep = ease((at - 0.35) / 0.42);
    const after = ease((at - 0.8) / 0.6);
    // His right, to his left (the desk's open end), low across the top of it
    const x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.25, 0.72, wind), -0.92, sweep);
    const hR = V(x, THREE.MathUtils.lerp(0.86, 1.18, after), THREE.MathUtils.lerp(-0.5, -0.32, after));
    if (at >= 0.35 && at < 0.95) {
      // Whatever the arm reaches goes: the hand's line across the desk, in the world
      e.root.updateMatrixWorld(true);
      const hw = e.root.localToWorld(PrologueRager._a.set(x, 0.86, -0.5));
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
      hL: V(-0.3, 1.25, -0.2),
      palmR: V(-1, 0, 0),
      thumbR: V(0, 1, 0),
      palmL: V(0, 0, -1),
      thumbL: V(0, 1, 0),
      curl: 0.4,
      lean: 0.22 + 0.35 * wind * (1 - after * 0.6),
      twist: 0.45 * wind - 0.8 * sweep + 0.25 * after,
      head: V(-0.1 + 0.3 * after, -0.3 * sweep, 0),
      shift: V(0, 0, -0.05),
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

  /** The target eased onto him, then given to him as his pose. */
  private apply(tg: Target, dt: number): void {
    const c = this.cur;
    if (!c) this.cur = { ...tg, hR: tg.hR.clone(), hL: tg.hL.clone(), head: tg.head.clone(), shift: tg.shift.clone(), crouch: tg.crouch ?? 0 };
    else {
      const k = 1 - Math.exp(-dt * (tg.rate ?? 12));
      c.hR.lerp(tg.hR, k);
      c.hL.lerp(tg.hL, k);
      c.head.lerp(tg.head, k);
      c.shift.lerp(tg.shift, k);
      c.lean += (tg.lean - c.lean) * k;
      c.twist += (tg.twist - c.twist) * k;
      c.curl += (tg.curl - c.curl) * k;
      c.crouch = (c.crouch ?? 0) + ((tg.crouch ?? 0) - (c.crouch ?? 0)) * k;
    }
    const p = this.cur!;
    const pose: Pose = {
      handR: p.hR.clone(),
      handL: p.hL.clone(),
      curl: p.curl,
      lean: p.lean,
      twist: p.twist,
      // Stood, leaning carries his shoulders and head over with his chest
      shift: p.shift.clone().add(this.bend(p.lean)),
      head: new THREE.Euler(p.head.x, p.head.y, p.head.z)
    };
    if (!this.sat && p.crouch) pose.crouch = p.crouch;
    if (tg.palmR && tg.thumbR) {
      pose.palmR = tg.palmR;
      pose.thumbR = tg.thumbR;
    }
    if (tg.palmL && tg.thumbL) {
      pose.palmL = tg.palmL;
      pose.thumbL = tg.thumbL;
    }
    this.e.pose = pose;
  }

  /**
   * Where his shoulders (and head) go as he leans, stood: they hang off his
   * hips rather than his chest, so they have to be carried over by hand.
   */
  private bend(lean: number): THREE.Vector3 {
    if (this.sat) return V();
    return V(0, -0.3 * (1 - Math.cos(lean)), -0.3 * Math.sin(lean));
  }

  private updateChair(dt: number): void {
    const ch = this.chair;
    const h = this.chairHome;
    if (!ch || !h) return;
    // Shoved back hard when he gets up; drawn in slower when he sits
    const rate = this.chairWant > this.chairShove ? 7 : 3.2;
    this.chairShove += (this.chairWant - this.chairShove) * Math.min(1, dt * rate);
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
