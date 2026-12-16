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
/** The walk's ground speed at a stride of w (Enemy's walk cycle), so his feet don't slide. */
const groundSpeed = (w: number): number => 2 * 0.82 * Math.sin(0.55 * w) * ((7.5 * (0.5 + w)) / Math.PI);

/** A fist on the desk: this stretch of this recording (seconds), every one. */
const SMASH = { url: 'audio/desk-smash.mp3', from: 0.8, to: 1.2 };

/** Up slowly, down hard: how high a fist is `u` (0..1) through one blow; it lands at u = 1. */
const blow = (u: number): number => (u < 0.7 ? Math.sin((u / 0.7) * Math.PI * 0.5) : 1 - (u - 0.7) / 0.3);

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

type Beat = 'standUp' | 'pace' | 'still' | 'smash' | 'point' | 'arms' | 'flip' | 'swipe' | 'sit' | 'slump';
/** After his ten seconds sat at it: what he does, from when (seconds into the clip). */
const SCRIPT: [number, Beat][] = [
  [10, 'standUp'],
  [11.6, 'pace'],
  [16.0, 'smash'],
  [18.6, 'pace'],
  [21.9, 'still'], // the clip goes quiet for a couple of seconds here
  [24.2, 'point'],
  [26.6, 'pace'],
  [30.0, 'smash'],
  [32.6, 'arms'],
  [34.4, 'pace'],
  [38.0, 'point'],
  [40.2, 'smash'],
  [42.6, 'pace'],
  [45.8, 'flip'],
  [49.6, 'swipe'],
  [51.2, 'sit'],
  [53.0, 'slump']
];
/** How long he's sat raging before he's up out of the chair. */
const SEATED = 10;

/**
 * The man at the desk by the office door on the prologue's call floor,
 * losing it at whoever's on his line, timed to the clip of it (seconds in:
 * `update`'s `T`). Ten seconds sat at it — fists on the desk, a finger
 * jabbed at the screen, arms thrown up, the desk shaken — then up out of the
 * chair, shoving it back, and pacing behind the desk with his hands on his
 * head, breaking off to smash the desk again and jab at the screen; at the
 * end of it he gives the screen the finger, sweeps everything off the desk,
 * pulls the chair back in and sits with his face buried in his arms.
 * Before Ravi's on the floor (`T` < 0) he's at the sat part, round and round.
 */
export class PrologueRager {
  private items: Item[] = [];
  private seat: THREE.Vector3;
  private yaw0: number;
  private chairHome: { p: THREE.Vector3; ry: number } | null = null;
  private chairShove = 0;
  private chairWant = 0;
  private sat = true;
  private lastBlow = '';
  private paceTo = 1;
  private arrivedAt = -1;
  private beatWas: Beat | null = null;
  private shakeNext = 0;
  /** The pose as it's eased onto him. */
  private cur: Target | null = null;
  private static _a = V();
  private static _m = new THREE.Matrix4();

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

  /**
   * A frame of him: `T` seconds into the clip (below 0: it hasn't started), `level` how loud it is
   * right now (0..1), `ear` where Ravi's hearing it from.
   */
  update(dt: number, T: number, level: number, ear: THREE.Vector3): void {
    const e = this.e;
    const d = e.position.distanceTo(ear);
    let tg: Target;
    let face = 0.45 + 0.55 * Math.min(1, level * 1.6);
    let eyes = 0.55;
    if (T < SEATED) {
      tg = this.seated(T < 0 ? (((T % SEATED) + SEATED) % SEATED) : T, dt, d);
      this.hold(this.seat, this.yaw0);
    } else {
      let i = SCRIPT.length - 1;
      while (i > 0 && SCRIPT[i][0] > T) i--;
      const [t0, beat] = SCRIPT[i];
      const t1 = SCRIPT[i + 1]?.[0] ?? Infinity;
      if (beat !== this.beatWas) {
        this.beatWas = beat;
        this.arrivedAt = -1;
        e.setMiddleFingers(false, false);
      }
      tg = this.standing(beat, T - t0, t1 - t0, T, dt, d, ear);
      if (beat === 'still') face = 0.25 + 0.5 * level;
      if (beat === 'slump') {
        face = 0.06;
        eyes = 0.1;
      }
    }
    e.setRage(face, eyes);
    e.setHeadLook(null);
    this.apply(tg, dt);
    this.updateChair(dt);
    this.updateItems(dt, ear);
  }

  // ------------------------------------------------------------------ sat

  /** The first ten seconds, sat at it. */
  private seated(T: number, dt: number, d: number): Target {
    const deskY = 0.79;
    // Double fists: up over his head, down on the desk, five times
    if (T < 2.2) return this.slams(T, 0.44, 0.6, deskY, 'a', d, 0.9);
    if (T < 3.4) {
      // Leant right in, jabbing at the screen
      const j = Math.abs(Math.sin((T - 2.2) * 9));
      return {
        hR: V(0.07, 1.1 + 0.03 * j, -0.56 - 0.1 * j),
        hL: V(-0.16, deskY, -0.44),
        palmL: V(0, -1, 0),
        thumbL: V(1, 0, 0),
        curl: 0.8,
        lean: 0.42,
        twist: 0.08,
        head: V(0.05 + 0.1 * j, 0.06 * Math.sin(T * 5), 0),
        shift: V(0, 0, -0.1),
        rate: 14
      };
    }
    if (T < 4.6) {
      // Arms thrown out wide, flung back in the chair: what is wrong with you
      const k = ease((T - 3.4) / 0.3);
      const shake = 0.03 * Math.sin(T * 13);
      return {
        hR: V(0.52, 1.3 + shake, -0.2),
        hL: V(-0.52, 1.3 - shake, -0.2),
        palmR: V(0, 1, 0),
        thumbR: V(0, 0, -1),
        palmL: V(0, 1, 0),
        thumbL: V(0, 0, -1),
        curl: 0.25,
        lean: -0.22 * k,
        twist: 0.1 * Math.sin(T * 4),
        head: V(0.35 * k, 0.15 * Math.sin(T * 3), 0),
        shift: V(0, 0, 0.04),
        rate: 9
      };
    }
    if (T < 7.0) {
      // Hammering: one fist then the other, quick, his whole body behind each
      const lt = T - 4.6;
      const P = 0.3;
      const k = Math.floor(lt / P);
      const lift = blow((lt % P) / P);
      const right = k % 2 === 0;
      const up = V(right ? 0.17 : -0.16, deskY + 0.46 * lift, -0.46 + 0.1 * lift);
      const down = V(right ? -0.16 : 0.17, deskY, -0.44);
      this.landed(`d${k}`, k >= 1, d, 0.75);
      return {
        hR: right ? up : down,
        hL: right ? down : up,
        palmR: V(0, -1, 0.15),
        thumbR: V(-1, 0, 0),
        palmL: V(0, -1, 0.15),
        thumbL: V(1, 0, 0),
        curl: 1,
        lean: 0.28 + 0.15 * (1 - lift),
        twist: (right ? -1 : 1) * 0.14 * (1 - lift),
        head: V(-0.18 * (1 - lift) + 0.08, 0.1 * Math.sin(T * 6), 0),
        shift: V(0, -0.02 * (1 - lift), -0.06),
        rate: 26
      };
    }
    if (T < 8.2) {
      // Hands to his head, rocking
      const r = Math.sin((T - 7) * 5);
      return {
        hR: V(0.15, 1.24, -0.06),
        hL: V(-0.15, 1.24, -0.06),
        palmR: V(-1, 0, 0.3),
        thumbR: V(0, 0, -1),
        palmL: V(1, 0, 0.3),
        thumbL: V(0, 0, -1),
        curl: 0.4,
        lean: -0.05 + 0.08 * r,
        twist: 0.08 * r,
        head: V(-0.3 + 0.08 * r, 0.25 * Math.sin(T * 3.1), 0),
        shift: V(0, 0, 0.02),
        rate: 10
      };
    }
    if (T < 9.0) {
      // Both hands on the desk's edge, shaking it: everything on it rattling
      const s = Math.sin(T * 38);
      if (T >= this.shakeNext) {
        this.shakeNext = T + 0.11;
        this.jolt(0.35);
        this.audio.keyClatter(d);
      }
      return {
        hR: V(0.27, deskY - 0.01, -0.42),
        hL: V(-0.27, deskY - 0.01, -0.42),
        palmR: V(0, -1, 0),
        thumbR: V(-1, 0, 0),
        palmL: V(0, -1, 0),
        thumbL: V(1, 0, 0),
        curl: 0.95,
        lean: 0.3 + 0.04 * s,
        twist: 0.05 * s,
        head: V(-0.1, 0.05 * s, 0),
        shift: V(0.03 * s, 0, -0.06),
        rate: 30
      };
    }
    // Two last, the biggest
    return this.slams(T - 9, 0.5, 0.68, deskY, 'g', d, 1.1);
  }

  /** Both fists up and down on the desk, every `P` seconds: `top` how far up they go. */
  private slams(lt: number, P: number, top: number, deskY: number, key: string, d: number, strength: number, standing = false): Target {
    const k = Math.floor(lt / P);
    const lift = blow((lt % P) / P);
    this.landed(`${key}${k}`, k >= 1, d, strength);
    const y = deskY + top * lift;
    const z = (standing ? -0.56 : -0.47) + (standing ? 0.3 : 0.15) * lift;
    return {
      hR: V(0.17, y, z),
      hL: V(-0.16, y + 0.03 * Math.sin(lt * 9), z - 0.01),
      palmR: V(0, -1, 0.15),
      thumbR: V(-1, 0, 0),
      palmL: V(0, -1, 0.15),
      thumbL: V(1, 0, 0),
      curl: 1,
      lean: standing ? 0.2 + 0.5 * (1 - lift) : 0.18 + 0.32 * (1 - lift),
      twist: 0.05 * Math.sin(lt * 7),
      // Chin up yelling as they go up; snapped down at the desk as they land
      head: V(0.2 * lift - 0.25 * (1 - lift), 0.1 * Math.sin(lt * 5), 0.05 * Math.sin(lt * 6.7)),
      shift: V(0, -0.03 * (1 - lift), -0.05),
      rate: 28
    };
  }

  /** A blow landing (once per `key`): the smash, and everything on the desk jumping. */
  private landed(key: string, on: boolean, d: number, strength: number): void {
    if (!on || key === this.lastBlow) return;
    this.lastBlow = key;
    const near = Math.max(0, 1 - d / 32);
    this.audio.sampleSlice(SMASH.url, SMASH.from, SMASH.to, (0.12 + 1.1 * near * near) * Math.min(1.2, strength));
    this.jolt(strength);
  }

  private jolt(k: number): void {
    for (const it of this.items) {
      if (it.state !== 'desk') continue;
      const heavy = it.kind === 'monitor' || it.kind === 'plant';
      it.hopV = Math.max(it.hopV, (heavy ? 0.35 : 0.7) * k * (0.7 + 0.6 * Math.random()));
      it.wob = Math.max(it.wob, (heavy ? 0.05 : 0.1) * k);
    }
  }

  /** Kept at a spot facing a way (sat, or stood still at the desk). */
  private hold(at: THREE.Vector3, yaw: number): void {
    const e = this.e;
    e.position.x = at.x;
    e.position.z = at.z;
    e.yaw = yaw;
    e.root.rotation.y = yaw;
    e.setWalk(0);
  }

  // ------------------------------------------------------------------ up

  private standing(beat: Beat, lt: number, len: number, T: number, dt: number, d: number, ear: THREE.Vector3): Target {
    const e = this.e;
    const hands = (): Target => ({
      // On top of his head, fingers laced, elbows out
      hR: V(0.1, 1.76, -0.01),
      hL: V(-0.1, 1.76, -0.01),
      palmR: V(0, -1, 0),
      thumbR: V(0, 0, -1),
      palmL: V(0, -1, 0),
      thumbL: V(0, 0, -1),
      curl: 0.45,
      lean: 0.06,
      twist: 0.12 * Math.sin(T * 1.9),
      head: V(-0.22 + 0.12 * Math.sin(T * 1.6), 0.35 * Math.sin(T * 2.3), 0),
      shift: V(),
      rate: 8
    });
    switch (beat) {
      case 'standUp': {
        // Hands down on the desk, shoves himself up, the chair sent back behind him
        if (this.sat && lt >= 0.15) {
          this.sat = false;
          e.setSitting(false);
          this.chairWant = 1;
          this.audio.bodyThud(d);
        }
        this.hold(this.seat, this.yaw0);
        if (lt < 0.55) {
          return {
            hR: V(0.22, 0.79, -0.44),
            hL: V(-0.22, 0.79, -0.44),
            palmR: V(0, -1, 0),
            thumbR: V(-1, 0, 0),
            palmL: V(0, -1, 0),
            thumbL: V(1, 0, 0),
            curl: 0.6,
            lean: 0.45,
            twist: 0,
            head: V(0.15, 0, 0),
            shift: V(0, 0, -0.08),
            rate: 12
          };
        }
        return hands();
      }
      case 'pace': {
        // Up and down behind the desk, hands on his head, turning at each end
        const z = this.seat.z - 0.3;
        const xs = [this.seat.x - 0.75, this.seat.x + 0.95];
        const to = V(xs[this.paceTo > 0 ? 1 : 0], 0, z);
        if (Math.hypot(to.x - e.position.x, to.z - e.position.z) < 0.12) this.paceTo = -this.paceTo;
        this.walkTo(to, dt, 0.58);
        // Now and then a look round at the screen, yelling at it
        const t = hands();
        const look = Math.sin(T * 0.9) > 0.55;
        if (look) t.head = V(0.15, -0.6 * Math.sign(this.paceTo), 0);
        return t;
      }
      case 'still': {
        // Bent over, hands on his knees, getting his breath
        e.setWalk(0);
        const b = Math.sin(T * 4.2);
        const k = ease(lt / 0.5);
        return {
          hR: V(0.18, 0.62 + 0.02 * b, -0.22),
          hL: V(-0.18, 0.62 + 0.02 * b, -0.22),
          palmR: V(0, -1, 0),
          thumbR: V(-1, 0, 0),
          palmL: V(0, -1, 0),
          thumbL: V(1, 0, 0),
          curl: 0.5,
          lean: 0.55 * k,
          twist: 0,
          head: V(0.25 * k + 0.05 * b, 0.1 * Math.sin(T * 1.3), 0),
          shift: V(0, 0.015 * b, 0),
          rate: 6
        };
      }
      case 'smash':
      case 'point':
      case 'arms':
      case 'flip':
      case 'swipe': {
        // Back to the front of the desk first
        if (!this.atDesk(dt)) return { ...hands(), head: V(0, 0, 0) };
        if (this.arrivedAt < 0) this.arrivedAt = lt;
        const at = lt - this.arrivedAt;
        if (beat === 'smash') return this.slams(at, 0.52, 1.0, 0.8, `s${Math.floor(T)}`, d, 1.25, true);
        if (beat === 'point') {
          const j = Math.abs(Math.sin(at * 8));
          return {
            hR: V(0.05, 1.3 + 0.04 * j, -0.62 - 0.12 * j),
            hL: V(-0.24, 0.8, -0.5),
            palmL: V(0, -1, 0),
            thumbL: V(1, 0, 0),
            curl: 0.85,
            lean: 0.4,
            twist: 0.1,
            head: V(0.02 + 0.1 * j, 0.08 * Math.sin(at * 5), 0),
            shift: V(0, 0, -0.06),
            rate: 14
          };
        }
        if (beat === 'arms') {
          const k = ease(at / 0.3);
          const s = Math.sin(at * 3);
          return {
            hR: V(0.58, 1.55 + 0.05 * s, -0.12),
            hL: V(-0.58, 1.55 - 0.05 * s, -0.12),
            palmR: V(0, 1, 0),
            thumbR: V(0, 0, -1),
            palmL: V(0, 1, 0),
            thumbL: V(0, 0, -1),
            curl: 0.2,
            lean: -0.18 * k,
            twist: 0.35 * s,
            head: V(0.35 * k, 0.5 * s, 0),
            shift: V(),
            rate: 9
          };
        }
        if (beat === 'flip') {
          // The finger, right in the screen's face; then both of them
          const both = at > 1.3;
          e.setMiddleFingers(both, true);
          const j = Math.abs(Math.sin(at * 6));
          return {
            hR: V(0.12, 1.32 + 0.02 * j, -0.6 - 0.14 * j),
            hL: both ? V(-0.14, 1.3 + 0.02 * j, -0.58 - 0.12 * j) : V(-0.24, 0.8, -0.5),
            palmR: V(0, 0, 1),
            thumbR: V(-1, 0, 0),
            palmL: both ? V(0, 0, 1) : V(0, -1, 0),
            thumbL: V(1, 0, 0),
            curl: 1,
            lean: 0.42,
            twist: 0,
            head: V(0.05 + 0.06 * j, 0.06 * Math.sin(at * 4), 0),
            shift: V(0, 0, -0.08),
            rate: 16
          };
        }
        return this.swipe(at, dt, d);
      }
      case 'sit': {
        // Pulls the chair back in under him and drops into it
        this.hold(this.seat, this.yaw0);
        if (!this.sat && lt >= 0.35) {
          this.sat = true;
          e.setSitting(true);
          this.audio.bodyThud(d);
        }
        this.chairWant = 0;
        return {
          hR: V(0.22, 0.8, -0.44),
          hL: V(-0.22, 0.8, -0.44),
          palmR: V(0, -1, 0),
          thumbR: V(-1, 0, 0),
          palmL: V(0, -1, 0),
          thumbL: V(1, 0, 0),
          curl: 0.5,
          lean: 0.3 + 0.3 * ease((lt - 0.8) / 1),
          twist: 0,
          head: V(-0.2 - 0.3 * ease((lt - 0.8) / 1), 0, 0),
          shift: V(0, 0, -0.06),
          rate: 5
        };
      }
      case 'slump': {
        // Face down in his folded arms on the empty desk, his shoulders going
        this.hold(this.seat, this.yaw0);
        const b = Math.sin(T * 2.4);
        // (sat, it's the shoulders that come forward: right down over the desk, the head on the arms)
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
    }
    void ear;
    return hands();
  }

  /** Walks him to the front of his desk and turns him to it; true once he's there. */
  private atDesk(dt: number): boolean {
    const e = this.e;
    const dx = this.seat.x - e.position.x;
    const dz = this.seat.z - e.position.z;
    if (this.arrivedAt >= 0 || Math.hypot(dx, dz) < 0.06) {
      e.setWalk(0);
      e.position.x = this.seat.x;
      e.position.z = this.seat.z;
      e.faceToward(PrologueRager._a.set(this.seat.x, 0, this.seat.z + 2), dt, 9);
      let off = e.yaw - this.yaw0;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      return this.arrivedAt >= 0 || Math.abs(off) < 0.25;
    }
    this.walkTo(this.seat, dt, 0.42);
    return false;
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
    if (!c) this.cur = { ...tg, hR: tg.hR.clone(), hL: tg.hL.clone(), head: tg.head.clone(), shift: tg.shift.clone() };
    else {
      const k = 1 - Math.exp(-dt * (tg.rate ?? 12));
      c.hR.lerp(tg.hR, k);
      c.hL.lerp(tg.hL, k);
      c.head.lerp(tg.head, k);
      c.shift.lerp(tg.shift, k);
      c.lean += (tg.lean - c.lean) * k;
      c.twist += (tg.twist - c.twist) * k;
      c.curl += (tg.curl - c.curl) * k;
    }
    const p = this.cur!;
    const pose: Pose = {
      handR: p.hR.clone(),
      handL: p.hL.clone(),
      curl: p.curl,
      lean: p.lean,
      twist: p.twist,
      shift: p.shift.clone(),
      head: new THREE.Euler(p.head.x, p.head.y, p.head.z)
    };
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
