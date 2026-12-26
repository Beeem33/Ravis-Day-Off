import * as THREE from 'three';
import { withGlock } from './GunModels';
import { HitmanVisual } from './HitmanVisual';
import type { Enemy, EnemyRig } from './Enemy';

/**
 * GunmanAnim — a man with a pistol in both hands, moving the way B does in
 * the reference clip he filmed for it (IMG_8217, Dec 2026). The clip was
 * motion-tracked and the numbers below are read off it:
 *
 *  - idle: left foot forward, right foot back and turned out; hips 20° and
 *    shoulders 26° round to his right; the pistol at chin height, right elbow
 *    out, left arm across under it, head tipped down to the sights
 *  - walking: the same guard kept, knees bent and hips back, short quick steps
 *    (2.2 a second) with the left foot always the leading one. The feet are
 *    planted and pushed along the ground whichever way he goes, so back is
 *    the walk reversed and sideways is the same step taken across
 *  - firing: the muzzle thrown right up and the hands with it, back down on
 *    the sights in about 0.4 s
 *  - reloading, 4 s: gun canted in and the slide locked back; muzzle up by
 *    his right cheek and the empty mag stripped and flung out to his left;
 *    the hand behind his hip for a fresh one, up and in; over the top to let
 *    the slide go; and back on the sights
 *
 * And from a second clip (IMG_8218), going for cover:
 *
 *  - running: bent well over, the gun held in low against his belly
 *  - tucked: down on the knee nearer the cover's edge-side, sat back on that
 *    heel and turned side-on to it, head down, the gun upright by his face
 *  - leaning out: the feet stay put and he turns and tips out past the edge,
 *    the gun canted over; a few rounds, and back in
 *
 * And from a third (IMG_8219), his support arm shot: see WING_BODY.
 *
 * And from a fourth (IMG_8220), throwing himself out of the way of a round: see DODGE.
 *
 * It takes over a man's whole pose while `active`: nothing of it runs for an
 * enemy that has not been given one (Enemy.animator), and only the testing
 * range gives them out.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const c01 = (x: number): number => Math.min(1, Math.max(0, x));
const ease = (x: number): number => {
  const k = c01(x);
  return k * k * (3 - 2 * k);
};
const DEG = Math.PI / 180;

/** Steps: one foot's whole cycle (s), and how much of it that foot is on the ground. */
const CYCLE = 0.91;
const GROUNDED = 0.6;
const LIFT = 0.075;
/** The guard: where each ankle stands from under him, and how far its toes are turned (+ to his left). */
const FOOT_L = { x: -0.13, z: -0.15, yaw: -0.05 };
const FOOT_R = { x: 0.15, z: 0.15, yaw: -0.62 };
/** The gun's hold from between his shoulders, body frame (−Z ahead, +X his right). */
const AIM = V(0.07, 0.035, -0.43);
/** Running for it: quicker, longer, higher steps, the feet under him. */
const RUN = { cycle: 0.56, grounded: 0.4, lift: 0.2, x: 0.085, z: 0.04 };
/** One shot, thrown up and back down. */
const KICK = 0.42;

/** The Glock's own frame: barrel down −Z, +Y up, +X his right. */
const GRIP = V(0, -0.03, 0.07);
const MUZZLE = V(0, 0.045, -0.16);
/** Its magazine, where a hand takes it by the base. */
const MAG_HOLD = V(0, -0.095, 0.08);
const RAKE = V(0, 1, -0.3).normalize();

interface GunKey {
  t: number;
  /** From between the shoulders, body frame. */
  p: THREE.Vector3;
  q: THREE.Quaternion;
}
interface HandKey {
  t: number;
  /** In the gun's frame, or the body's (from between the shoulders). */
  on: 'gun' | 'body';
  at: THREE.Vector3;
  thumb: THREE.Vector3;
  palm: THREE.Vector3;
  curl: number;
  pole: THREE.Vector3;
}
/** The rest of him through the reload: chest turn and side lean, head turn and dip (radians, on top of the guard; `yaw` is the whole turn). */
interface BodyKey {
  t: number;
  yaw: number;
  side: number;
  look: number;
  dip: number;
}

const aimQ = (f: THREE.Vector3, up: THREE.Vector3): THREE.Quaternion => {
  const z = f.clone().normalize().negate();
  const y = up.clone().addScaledVector(z, -up.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
};
const gk = (t: number, p: THREE.Vector3, f: THREE.Vector3, up: THREE.Vector3): GunKey => ({ t, p, q: aimQ(f, up) });

const LEVEL = [V(0, 0, -1), V(0, 1, 0)] as const;
const CANT = [V(-0.5, 0.42, -0.76), V(0.25, 0.9, 0.3)] as const;
const UPRIGHT = [V(0.3, 0.88, -0.36), V(0.8, -0.38, -0.25)] as const;
const RELOAD_GUN: GunKey[] = [
  gk(0, AIM, ...LEVEL),
  gk(0.32, V(0.06, 0.02, -0.34), ...CANT),
  gk(1.12, V(0.05, 0.0, -0.33), ...CANT),
  gk(1.4, V(0.15, -0.03, -0.32), ...UPRIGHT),
  gk(1.8, V(0.17, -0.04, -0.31), ...UPRIGHT),
  gk(2.2, V(0.1, -0.1, -0.31), V(0.12, 0.9, -0.42), V(0.75, -0.3, -0.45)),
  gk(2.62, V(0.07, -0.1, -0.31), V(0.05, 0.9, -0.42), V(0.75, -0.25, -0.45)),
  gk(2.95, V(0.05, -0.08, -0.32), V(-0.1, 0.75, -0.6), V(0.7, 0.2, 0.1)),
  gk(3.2, V(0.05, 0.0, -0.33), ...CANT),
  gk(3.5, V(0.05, 0.01, -0.34), ...CANT),
  gk(3.92, AIM, ...LEVEL)
];

/** Held in low, running; upright by his face, tucked; and canted over, leaning out (to his left: `s` −1 to his right). */
const RUN_HOLD = gk(0, V(0.05, -0.3, -0.27), V(-0.45, -0.6, -0.66), V(-0.1, 0.75, -0.65));
const TUCK_HOLD = gk(0, V(0.05, -0.02, -0.25), V(-0.08, 0.94, -0.33), V(0, 0.33, 0.94));
const PEEK_HOLD = {
  1: gk(0, V(-0.1, 0.03, -0.4), V(0, 0, -1), V(-0.8, 0.6, 0)),
  [-1]: gk(0, V(0.12, 0.03, -0.4), V(0, 0, -1), V(0.3, 0.95, 0))
} as Record<1 | -1, GunKey>;
/** Turned side-on behind it, and how far round he comes to lean out; and how far over he tips. */
const TUCK_YAW = 108 * DEG;
const TUCK_HIPS = 98 * DEG;

/** Knelt, with the edge on his left (mirrored for his right): the ankle behind the knee that's down, how high that knee is, and the other foot. */
const KNEEL = { ankle: V(0.36, 0.19, -0.06), kneeY: 0.07, front: V(-0.3, 0, 0.08) };

const DOWN = V(-0.4, -1, 0.05);
const OUT = V(-1, -0.35, 0.1);
const ON_GRIP = { on: 'gun' as const, at: V(-0.022, -0.04, 0.045), thumb: RAKE, palm: V(1, 0, 0.35), curl: 0.95, pole: DOWN };
/** Palm down over the back of the slide, thumb to him. */
const slide = (t: number, z: number, y = 0.05, curl = 0.9): HandKey => ({ t, on: 'gun', at: V(-0.004, y, z), thumb: V(0, 0, 1), palm: V(0, -1, 0), curl, pole: OUT });
const mag = (t: number, dy: number, curl = 1): HandKey => ({ t, on: 'gun', at: V(0, MAG_HOLD.y - dy, MAG_HOLD.z + dy * 0.3), thumb: RAKE, palm: V(1, 0, 0), curl, pole: OUT });
const free = (t: number, at: THREE.Vector3, thumb: THREE.Vector3, palm: THREE.Vector3, curl: number, pole = OUT): HandKey => ({ t, on: 'body', at, thumb, palm, curl, pole });
const RELOAD_HAND: HandKey[] = [
  { t: 0, ...ON_GRIP },
  { t: 0.2, ...ON_GRIP },
  slide(0.42, 0.0, 0.13, 0.15),
  slide(0.58, 0.05),
  slide(0.72, 0.05),
  slide(0.92, 0.09),
  slide(1.05, 0.09, 0.07, 0.4),
  mag(1.38, 0),
  mag(1.48, 0),
  mag(1.62, 0.15),
  // Flung out, arm straight, the hand open
  free(1.76, V(-0.8, 0.0, -0.12), V(0, 0.6, -0.8), V(-0.2, -0.8, -0.55), 0.05, V(0, -1, 0.3)),
  free(1.9, V(-0.55, -0.27, -0.02), V(0, 0.4, -0.9), V(0.2, -0.5, -0.4), 0.1, V(-0.4, -0.3, 0.9)),
  // Behind the hip for the next one
  free(2.12, V(-0.19, -0.46, 0.2), V(0.1, -0.9, -0.3), V(0.6, 0, -0.8), 0.6, V(-1, 0, 0.5)),
  free(2.5, V(-0.18, -0.45, 0.2), V(0.1, -0.9, -0.3), V(0.6, 0, -0.8), 1, V(-1, 0, 0.5)),
  free(2.65, V(-0.42, -0.36, -0.03), V(0.1, 0.5, -0.8), V(0.9, 0, -0.1), 1, V(-1, 0, 0.5)),
  free(2.78, V(-0.32, -0.16, -0.24), V(0.5, 0.75, -0.3), V(0.7, -0.4, -0.3), 1),
  mag(2.92, 0.14),
  mag(3.02, 0),
  mag(3.08, -0.004),
  slide(3.24, 0.06, 0.12, 0.15),
  slide(3.32, 0.09),
  slide(3.42, 0.095),
  slide(3.54, 0.15, 0.1, 0.2),
  { t: 3.78, ...ON_GRIP, curl: 0.4 },
  { t: 3.92, ...ON_GRIP }
];
const YAW = -26 * DEG;
const RELOAD_BODY: BodyKey[] = [
  { t: 0, yaw: YAW, side: 0, look: 0, dip: 0 },
  { t: 0.45, yaw: -5 * DEG, side: 1 * DEG, look: 0.12, dip: -0.12 },
  { t: 1.1, yaw: 0, side: 2 * DEG, look: 0.12, dip: -0.12 },
  { t: 1.6, yaw: 2 * DEG, side: 9 * DEG, look: 0, dip: -0.05 },
  { t: 1.78, yaw: 12 * DEG, side: 11 * DEG, look: 0.15, dip: -0.08 },
  { t: 2.2, yaw: 10 * DEG, side: 10 * DEG, look: 0.45, dip: -0.28 },
  { t: 2.6, yaw: 11 * DEG, side: 10 * DEG, look: 0.4, dip: -0.28 },
  { t: 2.95, yaw: 9 * DEG, side: 11 * DEG, look: 0.12, dip: -0.25 },
  { t: 3.3, yaw: -2 * DEG, side: 5 * DEG, look: 0.05, dip: -0.12 },
  { t: 3.6, yaw: -15 * DEG, side: 0, look: 0, dip: -0.05 },
  { t: 3.95, yaw: YAW, side: 0, look: 0, dip: 0 }
];

/**
 * His support arm shot out from under the gun (the third clip, IMG_8219): it's
 * flung off, he's turned round after it, looks down at it, doubled over with
 * the gun trailing across him; then up, and the gun swung out at the end of
 * one straight arm, side-on now with the right foot leading. The last key is
 * how he stands from then on.
 */
interface WingKey {
  t: number;
  hips: number;
  yaw: number;
  bend: number;
  look: number;
  dip: number;
}
const wk = (t: number, hips: number, yaw: number, bend: number, look: number, dip: number): WingKey => ({ t, hips: hips * DEG, yaw: yaw * DEG, bend: bend * DEG, look: look * DEG, dip: dip * DEG });
const WING_BODY: WingKey[] = [
  wk(0, -20, -26, 10, -2, -6),
  wk(0.14, -14, 6, 14, 10, -14),
  wk(0.34, 6, 30, 12, 42, -30),
  wk(0.65, 24, 44, 14, 62, -38),
  wk(1.0, 38, 62, 28, 72, -42),
  wk(1.35, 60, 82, 32, 76, -34),
  wk(1.6, 56, 72, 18, 28, -12),
  wk(1.95, 48, 58, 7, -2, -3)
];
const WING_GUN: GunKey[] = [
  gk(0, AIM, ...LEVEL),
  gk(0.18, V(0.1, 0.0, -0.37), V(-0.1, 0.22, -0.97), V(0, 1, 0.2)),
  gk(0.45, V(0.02, -0.04, -0.33), V(-0.52, 0.5, -0.7), V(0.3, 0.8, 0.3)),
  gk(0.8, V(-0.13, -0.15, -0.31), V(-0.94, 0.08, -0.33), V(0, 1, 0)),
  gk(1.3, V(-0.27, -0.36, -0.2), V(-0.82, -0.5, -0.25), V(-0.4, 0.86, 0)),
  gk(1.55, V(-0.2, -0.2, -0.38), V(-0.78, -0.06, -0.62), V(0, 1, 0)),
  gk(1.74, V(-0.02, 0.0, -0.62), V(-0.22, 0.05, -0.97), V(0, 1, 0)),
  gk(1.95, V(0.08, 0.085, -0.76), ...LEVEL)
];
/** From the hit to the gun back up, on his feet. */
const WING_TIME = 1.95;
/** Side-on, one-handed: where his feet end up, and when each of them steps there. */
const WING_L = { x: -0.17, z: 0.19, yaw: 0.95, from: 0.32, for: 0.42 };
const WING_R = { x: 0.13, z: -0.13, yaw: 0.12, from: 0.92, for: 0.42 };
/** One shot off one hand kicks higher, and takes longer to come back from. */
const WING_KICK = 0.52;
/** Shoulder to the middle of the fist, hanging. */
const HANG = 0.54;

/**
 * Out of the way of a round (the fourth clip, IMG_8220): the top half of him
 * whips over sideways and down, the gun dropped in against his belly, before
 * his feet have moved at all; then they catch him up — going left, the near
 * foot flung out wide and the other after it; going right, deeper, the far
 * foot coming through first — and the gun's straight back up, close at the
 * chin and then out on the sights.
 */
interface DodgeKey {
  t: number;
  /** Over to that side, and down (radians). */
  side: number;
  bend: number;
  /** The gun: how far down at his belly, and how far in at his chin. */
  low: number;
  close: number;
  /** Round to his left (+) from his guard: chest and hips. */
  yaw: number;
  hips: number;
}
const dk = (t: number, side: number, bend: number, low: number, close: number, yaw: number, hips: number): DodgeKey => ({ t, side: side * DEG, bend: bend * DEG, low, close, yaw: yaw * DEG, hips: hips * DEG });
interface Dodge {
  keys: DodgeKey[];
  /** Metres, and when each foot goes: [starts, takes]. */
  far: number;
  feet: { L: [number, number]; R: [number, number] };
}
const DODGE: Record<1 | -1, Dodge> = {
  1: {
    keys: [dk(0, 0, 0, 0, 0, 0, 0), dk(0.14, 10, 9, 0.45, 0, 8, 6), dk(0.32, 26, 24, 1, 0, 36, 26), dk(0.52, 26, 22, 1, 0, 44, 32), dk(0.74, 19, 4, 0.35, 0.8, 30, 24), dk(0.95, 9, 1, 0, 0.7, 16, 12), dk(1.2, 0, 0, 0, 0, 0, 0)],
    far: 0.6,
    feet: { L: [0.38, 0.32], R: [0.72, 0.33] }
  },
  [-1]: {
    keys: [dk(0, 0, 0, 0, 0, 0, 0), dk(0.14, 19, 14, 0.5, 0, 0, -6), dk(0.32, 42, 28, 1, 0, -6, -14), dk(0.5, 37, 28, 1, 0, -6, -14), dk(0.7, 19, 12, 0.45, 0.5, -3, -8), dk(0.9, 7, 3, 0, 0.5, 0, 0), dk(1.2, 0, 0, 0, 0, 0, 0)],
    far: 0.72,
    feet: { L: [0.4, 0.3], R: [0.66, 0.32] }
  }
} as Record<1 | -1, Dodge>;
const LOW_HOLD = gk(0, V(0.07, -0.27, -0.24), V(-0.4, -0.35, -0.85), V(0, 0.9, -0.3));
const CLOSE_HOLD = V(0.07, 0.0, -0.3);

export type GunmanEvent = 'slideBack' | 'magOut' | 'magIn' | 'slideHome';
const RELOAD_EVENTS: [number, GunmanEvent][] = [
  [0.8, 'slideBack'],
  [1.5, 'magOut'],
  [3.02, 'magIn'],
  [3.42, 'slideHome']
];

/** The two keys either side of `t`, and how far between. */
function span<K extends { t: number }>(keys: K[], t: number): [K, K, number] {
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  return [a, b, ease((t - a.t) / (b.t - a.t))];
}

export class GunmanAnim {
  static readonly RELOAD_TIME = 3.95;
  static readonly DODGE_TIME = 1.2;
  /** Off, he is left to whatever else poses him (a death, a grab, a throw). */
  active = true;
  /** Which way he steps, body frame, m/s: x to his right, z behind him. */
  readonly move = new THREE.Vector2();
  /** Reload events, for the sound of it. */
  onEvent: ((e: GunmanEvent) => void) | null = null;
  /** The empty mag leaves his hand: where, how it's turned, and which way it's flung (world). */
  onMagFlung: ((pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; direction: THREE.Vector3 }) => void) | null = null;

  /** Running, bent over with the gun in low, rather than walking his guard. */
  running = false;
  /** Down behind something: 1 with its edge on his left, −1 on his right. Null, on his feet. */
  cover: 1 | -1 | null = null;
  /** Down in cover, leant out past the edge to shoot. */
  leaning = false;
  /** Radians up (+) or down to what he's aiming at. */
  pitch = 0;
  /** His left arm's no use to him any more: it hangs, he shoots one-handed, and he can't reload. */
  limp = false;
  /** Since it was hit. */
  private limpT = 99;
  /** How much of the reeling from it he does: all of it on his feet, none running or down. */
  private reel = 0;
  /** The dead hand, in the world: where it is and how it's moving. */
  private readonly hang = V();
  private readonly hangV = V();
  private hung = false;
  /** Throwing himself out of the way: how long since he started, which way (1 his left), how far, and how hard. */
  private dodgeT = 99;
  private dodgeTo: 1 | -1 = 1;
  private dodgeFar = 0;
  private dodgeK = 1;
  /** How much further he's gone sideways this frame (m, + to his right), for whoever moves him. */
  slip = 0;
  private side: 1 | -1 = 1;
  /** How far into each: the run, the kneel and the lean (0..1). */
  private runK = 0;
  private kneel = 0;
  private lean = 0;

  /** `move`, eased: what the feet push against the ground at — so what he should be moved by. */
  readonly vel = new THREE.Vector2();
  private was = false;
  private t = Math.random() * 20;
  private phase = Math.random();
  private stride = 0;
  private shotT = 9;
  private shotAmp = 0;
  private shotTwist = 0;
  private reloadT = -1;
  private fired = 0;
  private flung = false;

  private readonly gun = new THREE.Group();
  private readonly slideG = new THREE.Group();
  private readonly magG = new THREE.Group();
  private readonly goal = {
    R: { at: V(), thumb: V(), palm: V(), pole: V(), curl: 1 },
    L: { at: V(), thumb: V(), palm: V(), pole: V(), curl: 1 }
  };
  /** The model's legs: hip joints from the pelvis' middle, and the bones' lengths. */
  private readonly legs: { hip: THREE.Vector3; a: number; b: number; ankle: number }[];

  constructor(private readonly e: Enemy) {
    const body = new THREE.Group();
    body.rotation.y = Math.PI / 2;
    this.gun.add(body, this.slideG, this.magG);
    withGlock((glb) => {
      body.add(glb);
      const inv = new THREE.Matrix4().copy(body.matrix.compose(body.position, body.quaternion, body.scale));
      for (const [name, to] of [['Slide', this.slideG], ['Magazine', this.magG]] as const) {
        const part = glb.getObjectByName(name);
        if (!part) continue;
        // Into the gun's own frame, wherever the gun is by the time this arrives
        part.updateMatrix();
        const m = inv.clone().multiply(part.matrix);
        to.add(part);
        m.decompose(part.position, part.quaternion, part.scale);
      }
    });
    e.equipWeapon(this.gun, GRIP, ON_GRIP.at, MUZZLE);
    e.gunHalf.set(0.02, 0.09, 0.12);
    this.legs = (['L', 'R'] as const).map((sd) => {
      if (!HitmanVisual.ready) return { hip: V(sd === 'L' ? -0.115 : 0.115, -0.14, 0), a: 0.41, b: 0.41, ankle: 0 };
      const p = (n: string): THREE.Vector3 => HitmanVisual.restOf(`${n}_${sd}`).modelP;
      return {
        hip: p('UpperLeg').clone().sub(V(0, 0.96, 0)),
        a: p('UpperLeg').distanceTo(p('LowerLeg')),
        b: p('LowerLeg').distanceTo(p('Foot')),
        ankle: p('Foot').y
      };
    });
    e.animator = this;
  }

  get reloading(): boolean {
    return this.reloadT >= 0;
  }
  /** Back on the sights and ready for another. */
  get steady(): boolean {
    return !this.reloading && !this.reeling && !this.dodging && this.shotT > this.kickTime * (this.kneel > 0.5 ? 0.7 : 0.9);
  }
  private get kickTime(): number {
    return this.limp && this.kneel < 0.5 ? WING_KICK : KICK;
  }
  /** Still taking the hit to his arm. */
  get reeling(): boolean {
    return this.limp && this.limpT < (this.reel > 0.5 ? WING_TIME : 0.6);
  }

  /** Midway out of the way of something. */
  get dodging(): boolean {
    return this.dodgeT < GunmanAnim.DODGE_TIME;
  }
  /** Free to: on his feet, not running, nothing else happening to him. */
  get canDodge(): boolean {
    return this.active && !this.dodging && !this.reloading && !this.reeling && !this.cover && this.kneel < 0.05 && !this.running && this.runK < 0.05;
  }
  /** Sideways room he needs for it. */
  static dodgeRoom(to: 1 | -1): number {
    return DODGE[to].far;
  }

  /** Out of the way, to his left (1) or right (−1); on the spot — only the top half of him — if there's no `room`. */
  dodge(to: 1 | -1, room = true): void {
    if (!this.canDodge) return;
    this.dodgeT = 0;
    this.dodgeTo = to;
    this.dodgeK = 0.85 + Math.random() * 0.25;
    this.dodgeFar = room ? DODGE[to].far * (0.8 + Math.random() * 0.25) : 0;
  }

  /** A round through his support arm. `dir`: the way it was going (world). */
  wing(dir: THREE.Vector3): void {
    if (this.limp) return;
    this.limp = true;
    this.limpT = 0;
    this.dodgeT = 99;
    this.reel = this.kneel > 0.1 || this.runK > 0.4 ? 0 : 1;
    this.reloadT = -1;
    this.shotT = 9;
    this.leaning = false;
    // Flung off the gun: out to his left and back, and the round's own shove
    this.hung = false;
    const q = this.e.root.getWorldQuaternion(new THREE.Quaternion());
    this.hangV.set(-3.4, -0.2, 1.1).applyQuaternion(q).addScaledVector(dir, 1.2);
  }

  /** Good as new (the range's own look at the move, which nobody was really shot for). */
  heal(): void {
    this.limp = false;
    this.limpT = 99;
    this.reel = 0;
  }

  /** Down on his knee, or most of the way. */
  get down(): boolean {
    return this.kneel > 0.4;
  }
  /** Right out past the edge with the gun up. */
  get out(): boolean {
    return this.kneel > 0.95 && this.lean > 0.93;
  }
  /** Right back in behind it. */
  get tucked(): boolean {
    return this.kneel > 0.95 && this.lean < 0.06;
  }

  /** One shot's worth of recoil. The scene makes the flash and the noise. */
  fire(): void {
    this.shotT = 0;
    this.shotAmp = (42 + Math.random() * 28) * DEG;
    this.shotTwist = (Math.random() - 0.35) * 0.16;
  }

  reload(): void {
    if (this.reloading || this.limp) return;
    this.reloadT = 0;
    this.fired = 0;
    this.flung = false;
  }

  /** Let go of him, everything this turned that the ordinary animation doesn't square up put back. */
  private release(rig: EnemyRig): void {
    this.was = false;
    this.reloadT = -1;
    this.shotT = 9;
    this.stride = 0;
    this.runK = this.kneel = this.lean = 0;
    this.cover = null;
    this.running = this.leaning = false;
    this.vel.set(0, 0);
    this.hung = false;
    this.dodgeT = 99;
    this.slip = 0;
    this.magG.visible = true;
    this.magG.position.set(0, 0, 0);
    this.magG.quaternion.identity();
    this.slideG.position.set(0, 0, 0);
    for (const sd of ['L', 'R'] as const) if (this.e.armGoal[sd] === this.goal[sd]) delete this.e.armGoal[sd];
    // (the rest it squares up itself: see Enemy.twisted and legsPlanted)
    rig.pelvis.rotation.x = rig.pelvis.rotation.y = 0;
    rig.head.rotation.z = 0;
  }

  private static _q = new THREE.Quaternion();
  private static _q2 = new THREE.Quaternion();
  private static _e = new THREE.Euler();
  private static _m = new THREE.Matrix4();

  /** Pose him. Called by Enemy once its own animation has run; true if this has him. */
  apply(dt: number, rig: EnemyRig): boolean {
    if (!this.active || !rig.able) {
      if (this.was) this.release(rig);
      return false;
    }
    this.was = true;
    const A = GunmanAnim;
    this.t += dt;
    this.shotT += dt;
    this.limpT += dt;
    const was = this.dodgeT;
    this.dodgeT += dt;
    const gone = (t: number): number => ease((t - 0.3) / 0.8);
    this.slip = was < A.DODGE_TIME ? -this.dodgeTo * this.dodgeFar * (gone(this.dodgeT) - gone(was)) : 0;

    // ---- Which way, and how much of a walk it is
    this.vel.lerp(this.move, 1 - Math.exp(-dt * 7));
    if (this.cover && this.kneel < 0.02) this.side = this.cover;
    const toward = (v: number, to: number, s: number): number => (v < to ? Math.min(to, v + dt / s) : Math.max(to, v - dt / s));
    this.runK = toward(this.runK, this.running ? 1 : 0, 0.25);
    this.kneel = toward(this.kneel, this.cover ? 1 : 0, this.cover ? 0.42 : 0.5);
    // (out in under half a second, back in a shade slower: as in the clip)
    this.lean = toward(this.lean, this.leaning && this.kneel > 0.9 ? 1 : 0, 0.45);
    const rn = ease(this.runK);
    const kn = ease(this.kneel);
    const pk = ease(this.lean);
    const sd = this.side;
    const mix = THREE.MathUtils.lerp;
    const speed = this.vel.length();
    this.stride += (c01(speed / 0.35) - this.stride) * (1 - Math.exp(-dt * 10));
    const w = this.stride;
    if (w > 0.02) this.phase = (this.phase + dt / mix(CYCLE, RUN.cycle, rn)) % 1;

    // ---- The reload's clock
    let rt = this.reloadT;
    if (rt >= 0) {
      rt = this.reloadT += dt;
      while (this.fired < RELOAD_EVENTS.length && rt >= RELOAD_EVENTS[this.fired][0]) this.onEvent?.(RELOAD_EVENTS[this.fired++][1]);
      if (rt >= A.RELOAD_TIME) rt = this.reloadT = -1;
    }

    // ---- A shot: up in a snap, held an instant, and settled back down
    const s = this.shotT;
    const kick = s < 0.06 ? ease(s / 0.06) : s < 0.12 ? 1 : 1 - ease((s - 0.12) / (this.kickTime - 0.12));

    // ---- Hips: low and back, sinking on each step, his weight drifting while he stands
    const breathe = Math.sin(this.t * 1.7);
    const drift = Math.sin(this.t * 0.62) * 0.012 * (1 - w);
    const step = Math.cos(this.phase * Math.PI * 4 - 0.6); // twice a cycle: lowest as each foot lands
    const pelvis = rig.pelvis;
    pelvis.position.set(drift + Math.sin(this.phase * Math.PI * 2) * 0.016 * w, 0.96 - 0.045 - 0.03 * w - 0.12 * rn - 0.016 * step * w * (1 + rn), 0.02 + 0.025 * w);
    // Winged: how far through the reeling he is (straight to the end of it, if he was down or running), and how
    // much of that is him: none of it while he runs or kneels
    const [wa, wb, wt] = span(WING_BODY, this.reel > 0.5 ? this.limpT : WING_TIME);
    const wing = (k: 'hips' | 'yaw' | 'bend' | 'look' | 'dip'): number => mix(wa[k], wb[k], wt);
    const hurt = this.limp ? 1 : 0;
    const hipYaw = mix(mix(mix(-20 * DEG, wing('hips'), hurt), 0, rn), sd * mix(TUCK_HIPS, 38 * DEG, pk), kn);
    pelvis.quaternion.setFromEuler(A._e.set(-0.05 - 0.05 * w - 0.12 * rn, hipYaw, Math.sin(this.phase * Math.PI * 2) * 0.025 * w, 'YXZ'));

    // Out of the way of something: over, down, and his feet after him
    const dg = this.dodging ? DODGE[this.dodgeTo] : null;
    const [da, db, dkk] = dg ? span(dg.keys, this.dodgeT) : [DODGE[1].keys[0], DODGE[1].keys[0], 0];
    const duck = (k: 'side' | 'bend' | 'low' | 'close' | 'yaw' | 'hips'): number => (dg ? mix(da[k], db[k], dkk) * (k === 'side' || k === 'bend' ? this.dodgeK : 1) : 0);
    for (const i of [0, 1]) {
      const f = this.feet[i];
      f.x = f.up = 0;
      if (!dg) continue;
      const [from, takes] = i === 0 ? dg.feet.L : dg.feet.R;
      const k = c01((this.dodgeT - from) / takes);
      // Where it's been put, from under where he's got to
      f.x = -this.dodgeTo * this.dodgeFar * (ease(k) - gone(this.dodgeT));
      f.up = Math.sin(k * Math.PI) * 0.09 * (this.dodgeFar > 0 ? 1 : 0);
    }
    if (dg) {
      pelvis.quaternion.premultiply(A._q.setFromEuler(A._e.set(0, duck('hips') * (this.limp ? 0.3 : 1), 0)));
      pelvis.quaternion.multiply(A._q.setFromEuler(A._e.set(0, 0, this.dodgeTo * duck('side') * 0.25)));
      pelvis.position.x += -this.dodgeTo * duck('side') * 0.1;
      pelvis.position.y -= 0.05 * duck('low');
      // Low enough for the foot that's furthest out to reach the floor
      for (const i of [0, 1]) {
        const L = this.legs[i];
        const hip = L.hip.clone().applyQuaternion(pelvis.quaternion);
        const stand = this.stand(i);
        const out = Math.hypot(stand.x + this.feet[i].x - pelvis.position.x - hip.x, stand.z - pelvis.position.z - hip.z);
        const far = (L.a + L.b) * 0.985;
        pelvis.position.y = Math.min(pelvis.position.y, L.ankle + Math.sqrt(Math.max(0.09, far * far - out * out)) - hip.y);
      }
    }

    // Down on a knee: sat back on that heel, tucked; up off it and out over the front foot to lean out
    if (kn > 0) {
      const x = sd * mix(0.24, -0.15, pk);
      pelvis.position.lerp(V(x, this.kneelHeight(x, pelvis.quaternion), 0), kn);
      pelvis.position.y += 0.05 * Math.sin(pk * Math.PI) * kn;
    }

    // ---- Legs
    for (let i = 0; i < 2; i++) this.leg(i, rig, w, rn, kn);

    // ---- Chest and head
    const [ba, bb, bk] = rt >= 0 ? span(RELOAD_BODY, rt) : [RELOAD_BODY[0], RELOAD_BODY[0], 0];
    const key = (k: 'yaw' | 'side' | 'look' | 'dip'): number => mix(ba[k], bb[k], bk);
    // Everything he does with his hands turns with him, side-on in the tuck
    const turned = sd * TUCK_YAW * kn * (1 - pk);
    const swing = Math.sin(this.phase * Math.PI * 2) * 0.16 * rn * w;
    const yaw = mix(mix(mix(key('yaw'), wing('yaw'), hurt), swing, rn), turned + (sd * 20 * DEG * pk + (key('yaw') - YAW) * 0.5), kn);
    const bend = duck('bend') + mix(mix(mix(10 * DEG, wing('bend'), hurt) + 7 * DEG * w, 34 * DEG, rn), mix(42 * DEG, 9 * DEG, pk), kn) + breathe * 0.006 - 5 * DEG * kick;
    const tip = this.dodgeTo * duck('side') + mix(-key('side'), sd * 31 * DEG * pk, kn);
    rig.torso.quaternion.setFromEuler(A._e.set(-bend, yaw + duck('yaw') * (this.limp ? 0.3 : 1), tip, 'YXZ'));
    rig.torso.position.set(0, 0.31, 0).applyQuaternion(rig.torso.quaternion).add(pelvis.position);
    const chest = V(0, 0.45, 0).applyQuaternion(rig.torso.quaternion).add(pelvis.position);
    chest.y += breathe * 0.003;
    // Chin down to the sights, head tipped over them; eyes on whoever he's facing
    const nod = rt >= 0 ? 0.35 : 1;
    rig.head.quaternion.setFromEuler(
      A._e.set(
        mix(mix(mix(-0.1, wing('dip'), hurt), -0.06, rn), mix(-0.68, -0.04, pk), kn) + key('dip') * (1 - 0.5 * kn) + 0.07 * kick,
        turned * 0.85 + mix(key('look') - 0.04, wing('look') * (1 - kn), hurt) * (1 - rn),
        this.dodgeTo * duck('side') * 0.55 + mix(-0.21 * nod * (1 - rn) * (1 - 1.5 * hurt), sd * 0.3 * pk, kn),
        'YXZ'
      )
    );
    rig.head.position.set(0, 0.185, -0.015).applyQuaternion(rig.torso.quaternion).add(chest);

    // ---- The gun, in the body's frame
    const at = V();
    const gq = A._q;
    {
      at.copy(AIM);
      at.y += breathe * 0.004 + 0.006 * step * w;
      at.x += Math.sin(this.t * 0.9) * 0.004;
      gq.setFromEuler(A._e.set(Math.sin(this.t * 1.3) * 0.008, Math.sin(this.t * 0.8) * 0.008, 0));
      if (hurt) {
        const [a, b, k] = span(WING_GUN, this.reel > 0.5 ? this.limpT : WING_TIME);
        at.add(V().lerpVectors(a.p, b.p, k).sub(AIM));
        gq.multiply(new THREE.Quaternion().slerpQuaternions(a.q, b.q, k));
        // One hand's never as still as two
        at.x += Math.sin(this.t * 2.3) * 0.006;
        at.y += Math.sin(this.t * 3.1) * 0.007;
      }
    }
    if (dg) {
      at.lerp(CLOSE_HOLD, duck('close'));
      at.lerp(LOW_HOLD.p, duck('low'));
      gq.slerp(LOW_HOLD.q, duck('low'));
    }
    if (rn > 0) {
      at.lerp(RUN_HOLD.p, rn);
      at.y += 0.02 * step * w * rn;
      gq.slerp(RUN_HOLD.q, rn);
    }
    if (kn > 0) {
      const out = PEEK_HOLD[sd];
      at.lerp(TUCK_HOLD.p.clone().lerp(out.p, pk), kn);
      gq.slerp(new THREE.Quaternion().slerpQuaternions(TUCK_HOLD.q, out.q, pk), kn);
    }
    if (rt >= 0) {
      // From however he was holding it into the reload, and back to it
      const [a, b, k] = span(RELOAD_GUN, rt);
      const in01 = ease(rt / 0.3) * (1 - ease((rt - 3.6) / 0.32));
      at.lerp(V().lerpVectors(a.p, b.p, k), in01);
      gq.slerp(new THREE.Quaternion().slerpQuaternions(a.q, b.q, k), in01);
    }
    if (this.pitch !== 0) {
      const up = this.pitch * (1 - rn) * (1 - kn * (1 - pk)) * (rt >= 0 ? 0 : 1);
      gq.premultiply(A._q2.setFromEuler(A._e.set(up, 0, 0, 'YXZ')));
      at.y += Math.sin(up) * 0.4;
    }
    if (kick > 0.001) {
      const one = hurt * (1 - kn);
      at.y += (0.075 + 0.12 * one) * kick;
      at.z += (0.07 + 0.05 * one) * kick;
      gq.premultiply(A._q2.setFromEuler(A._e.set(this.shotAmp * kick * (1 - 0.45 * kn + 0.15 * one), this.shotTwist * kick, 0, 'YXZ')));
    }
    const frame = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), turned);
    at.applyQuaternion(frame).add(chest); // the grip in his fist
    gq.premultiply(frame);
    const gunAt = at.clone().sub(GRIP.clone().applyQuaternion(gq)); // the gun's own origin
    const onGun = (p: THREE.Vector3): THREE.Vector3 => p.clone().applyQuaternion(gq).add(gunAt);

    // The slide: thrown by a shot, hauled and locked by hand, home when it's let go
    let back = s < 0.09 ? Math.sin((s / 0.09) * Math.PI) * 0.038 : 0;
    if (rt >= 0.72 && rt < 3.42) back = 0.038 * ease((rt - 0.72) / 0.18);
    else if (rt >= 3.42) back = 0.038 * (1 - c01((rt - 3.42) / 0.04));
    this.slideG.position.z = back;

    // ---- Hands
    const { R, L } = this.goal;
    R.at.copy(at);
    R.thumb.copy(RAKE).applyQuaternion(gq);
    R.palm.set(-1, 0, 0).applyQuaternion(gq);
    // Elbow out to the side on the sights, tucked down with the gun up by his face
    const tuck = rt >= 0 ? ease((rt - 1.1) / 0.3) * (1 - ease((rt - 3.0) / 0.4)) : 0;
    const drop = Math.max(tuck, rn, kn * (1 - pk));
    R.pole.set(0.95 - 0.55 * drop, mix(-0.62 - 0.4 * drop, sd > 0 ? 0.05 : -0.6, kn * pk * (rt >= 0 ? 0 : 1)), 0.05 + 0.3 * rn).applyQuaternion(frame);
    if (hurt) {
      R.pole.lerp(V(0.45, -1, 0.1).applyQuaternion(frame), 1 - Math.max(rn, kn));
    }
    if (rt >= 0) {
      const [a, b, k] = span(RELOAD_HAND, rt);
      const put = (key: HandKey): [THREE.Vector3, THREE.Vector3, THREE.Vector3] =>
        key.on === 'gun'
          ? [onGun(key.at), key.thumb.clone().applyQuaternion(gq), key.palm.clone().applyQuaternion(gq)]
          : [key.at.clone().applyQuaternion(frame).add(chest), key.thumb.clone().applyQuaternion(frame), key.palm.clone().applyQuaternion(frame)];
      const [p0, t0, m0] = put(a);
      const [p1, t1, m1] = put(b);
      L.at.lerpVectors(p0, p1, k);
      L.thumb.lerpVectors(t0.normalize(), t1.normalize(), k).normalize();
      L.palm.lerpVectors(m0.normalize(), m1.normalize(), k).normalize();
      L.pole.lerpVectors(a.pole, b.pole, k).applyQuaternion(frame);
      L.curl = THREE.MathUtils.lerp(a.curl, b.curl, k);
    } else {
      L.at.copy(onGun(ON_GRIP.at));
      L.thumb.copy(RAKE).applyQuaternion(gq);
      L.palm.copy(ON_GRIP.palm).applyQuaternion(gq);
      L.pole.copy(ON_GRIP.pole).applyQuaternion(frame);
      L.curl = ON_GRIP.curl;
    }
    if (hurt) this.dangle(dt, L, chest, rig.torso.quaternion);

    // ---- The rig's own arms follow (the ragdoll, and anything that asks where they are, reads them)
    for (const [arm, fore, side, g] of [[rig.armL, rig.foreL, -1, L], [rig.armR, rig.foreR, 1, R]] as const) {
      arm.position.set(side * 0.29, 0, 0).applyQuaternion(rig.torso.quaternion).add(chest);
      rig.reach(arm, fore, g.at, side, V(g.pole.x * side, g.pole.y, g.pole.z));
    }

    // ---- The gun hung off the forearm it's a child of, put where it's wanted (equipWeapon lines the grip up on GRIP_AT)
    const holder = rig.weapon;
    const chainQ = A._q2.copy(rig.armR.quaternion).multiply(rig.foreR.quaternion).invert();
    holder.position
      .copy(gunAt)
      .sub(this.gun.position.clone().applyQuaternion(gq))
      .sub(rig.armR.position)
      .applyQuaternion(rig.armR.quaternion.clone().invert())
      .sub(rig.foreR.position)
      .applyQuaternion(rig.foreR.quaternion.clone().invert());
    holder.quaternion.copy(chainQ).multiply(gq);

    // ---- The magazine: in the gun, or in his hand
    const root = this.e.root;
    root.updateWorldMatrix(true, false);
    const carried = rt >= 0 && ((rt >= 1.48 && rt < 1.7) || (rt >= 2.3 && rt < 3.02));
    this.magG.visible = rt < 0 || rt < 1.7 || rt >= 2.3;
    if (carried) {
      const y = L.thumb.clone();
      const x = L.palm.clone().addScaledVector(y, -L.palm.dot(y)).normalize();
      const handQ = new THREE.Quaternion().setFromRotationMatrix(A._m.makeBasis(x, y, x.clone().cross(y)));
      // (the hand lies along the mag's rake: turned back to the mag's own upright)
      handQ.multiply(new THREE.Quaternion().setFromUnitVectors(RAKE, V(0, 1, 0)));
      const pos = L.at.clone().sub(MAG_HOLD.clone().applyQuaternion(handQ));
      const inv = gq.clone().invert();
      this.magG.position.copy(pos).sub(gunAt).applyQuaternion(inv);
      this.magG.quaternion.copy(inv).multiply(handQ);
    } else {
      this.magG.position.set(0, 0, 0);
      this.magG.quaternion.identity();
    }
    if (rt >= 1.7 && !this.flung) {
      this.flung = true;
      const rq = root.getWorldQuaternion(new THREE.Quaternion());
      this.onMagFlung?.({
        position: root.localToWorld(L.at.clone()),
        quaternion: rq.clone(),
        direction: V(-1, 0.25, -0.25).normalize().applyQuaternion(frame).applyQuaternion(rq)
      });
    }

    // Out into the world, for the model's arms to be solved onto
    const rootQ = root.getWorldQuaternion(A._q2);
    for (const sd of ['L', 'R'] as const) {
      const g = this.goal[sd];
      root.localToWorld(g.at);
      g.thumb.applyQuaternion(rootQ);
      g.palm.applyQuaternion(rootQ);
      g.pole.applyQuaternion(rootQ);
      this.e.armGoal[sd] = g;
    }
    return true;
  }

  /**
   * The dead arm: a weight on the end of a string off his shoulder. It goes
   * where his body throws it — flung off by the hit, swung by every step and
   * turn and by the gun's kick — and comes to rest hanging beside him.
   */
  private dangle(dt: number, L: { at: THREE.Vector3; thumb: THREE.Vector3; palm: THREE.Vector3; pole: THREE.Vector3; curl: number }, chest: THREE.Vector3, chestQ: THREE.Quaternion): void {
    const root = this.e.root;
    root.updateWorldMatrix(true, false);
    const rq = root.getWorldQuaternion(new THREE.Quaternion());
    const shoulder = V(-0.175, -0.01, 0).applyQuaternion(chestQ).add(chest);
    const top = root.localToWorld(shoulder.clone());
    if (!this.hung) {
      // From wherever the hand was
      this.hung = true;
      if (this.limpT < 0.3) root.localToWorld(this.hang.copy(L.at));
      else this.hang.copy(top).y -= HANG;
    }
    // (stepped finely enough to hold together on a slow frame)
    const n = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / n;
    const out = V(-0.2, 0, -0.03).applyQuaternion(chestQ);
    out.y = 0;
    out.applyQuaternion(rq);
    for (let i = 0; i < n; i++) {
      // Hanging a little off his side, not through his hip
      const rest = V(top.x + out.x, top.y - HANG, top.z + out.z);
      this.hangV.addScaledVector(rest.sub(this.hang), 26 * h).multiplyScalar(Math.exp(-2.6 * h));
      this.hang.addScaledVector(this.hangV, h);
      const arm = this.hang.clone().sub(top);
      const len = arm.length();
      if (len > HANG) {
        // The end of its reach: what was pulling it further is gone
        arm.divideScalar(len);
        this.hang.copy(top).addScaledVector(arm, HANG);
        const away = this.hangV.dot(arm);
        if (away > 0) this.hangV.addScaledVector(arm, -away);
      }
    }
    L.at.copy(root.worldToLocal(this.hang.clone()));
    const down = L.at.clone().sub(shoulder).normalize();
    const palm = V(1, 0, 0).applyQuaternion(chestQ);
    palm.addScaledVector(down, -palm.dot(down)).normalize();
    const loose = ease(this.limpT / 0.16);
    L.palm.lerp(palm, loose).normalize();
    L.thumb.lerp(palm.clone().cross(down), loose).normalize();
    L.pole.lerp(V(-0.35, -0.1, 1).applyQuaternion(chestQ), loose);
    L.curl = THREE.MathUtils.lerp(L.curl, 0.12, loose);
  }

  /** Each foot's own, on top of the step: how far to the side of where it would be, and off the floor. */
  private readonly feet = [{ x: 0, up: 0 }, { x: 0, up: 0 }];

  /** Where a foot stands in his guard: two-handed, or side-on once his arm's gone. */
  private stand(i: number): { x: number; z: number; yaw: number; f: number } {
    const from = i === 0 ? FOOT_L : FOOT_R;
    if (!this.limp) return { ...from, f: 0 };
    const mix = THREE.MathUtils.lerp;
    const to = i === 0 ? WING_L : WING_R;
    const f = this.reel > 0.5 ? c01((this.limpT - to.from) / to.for) : 1;
    const e = ease(f);
    return { x: mix(from.x, to.x, e), z: mix(from.z, to.z, e), yaw: mix(from.yaw, to.yaw, e), f };
  }

  /** How high his hips are with the outside knee on the floor, sat `x` across from it. */
  private kneelHeight(x: number, q: THREE.Quaternion): number {
    const L = this.legs[this.side > 0 ? 1 : 0];
    const hip = L.hip.clone().applyQuaternion(q);
    const knee = this.side * (KNEEL.ankle.x - Math.sqrt(Math.max(0, L.b * L.b - (KNEEL.ankle.y - KNEEL.kneeY) ** 2)));
    const off = x + hip.x - knee;
    return KNEEL.kneeY + Math.sqrt(Math.max(0.02, L.a * L.a - off * off)) - hip.y;
  }

  /**
   * One leg: the ankle where the step has it, the hip where the pelvis does,
   * and the knee bent out over the toes between them. On the ground the foot
   * goes back exactly as fast as he goes forward, so it stays where it was put.
   * Down in cover the one away from the edge is on its knee, the other's foot
   * flat out in front of it.
   */
  private leg(i: number, rig: EnemyRig, w: number, rn: number, kn: number): void {
    const mix = THREE.MathUtils.lerp;
    const L = this.legs[i];
    const stand = this.stand(i);
    const shuffle = Math.sin(stand.f * Math.PI) * 0.07 + this.feet[i].up;
    const ph = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
    const grounded = mix(GROUNDED, RUN.grounded, rn);
    const reach = mix(CYCLE, RUN.cycle, rn) * grounded;
    let k: number;
    let up = 0;
    let flat = 1;
    if (ph < grounded) k = 0.5 - ph / grounded;
    else {
      const f = (ph - grounded) / (1 - grounded);
      k = -0.5 + ease(f);
      up = Math.sin(f * Math.PI) * mix(LIFT, RUN.lift, rn) * w;
      // Running, the foot hangs off the shin as it comes through
      flat = 1 - rn * w * Math.sin(Math.min(1, f * 1.15) * Math.PI) * 0.85;
    }
    const yaw = stand.yaw * (1 - rn);
    const foot = V(this.feet[i].x + mix(stand.x, i === 0 ? -RUN.x : RUN.x, rn) + this.vel.x * reach * k, L.ankle + up + shuffle * (1 - kn), mix(stand.z, RUN.z, rn) + this.vel.y * reach * k);
    const ahead = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    if (kn > 0) {
      const sd = this.side;
      const isDown = sd > 0 ? i === 1 : i === 0;
      if (isDown) {
        foot.lerp(V(sd * KNEEL.ankle.x, KNEEL.ankle.y, KNEEL.ankle.z), kn);
        ahead.lerp(V(-sd * 0.75, -0.65, 0), kn);
        flat *= 1 - kn;
      } else {
        foot.lerp(V(sd * KNEEL.front.x, L.ankle, KNEEL.front.z), kn);
        ahead.lerp(V(-sd * 0.9, 0.35, -0.3), kn);
      }
      foot.y += 0.06 * Math.sin(kn * Math.PI);
    }
    if (i === 0) rig.flatL = flat;
    else rig.flatR = flat;
    const [leg, shin] = i === 0 ? [rig.legL, rig.shinL] : [rig.legR, rig.shinR];
    const hip = L.hip.clone().applyQuaternion(rig.pelvis.quaternion).add(rig.pelvis.position);
    leg.position.copy(hip);
    const d = foot.sub(hip);
    const dist = THREE.MathUtils.clamp(d.length(), Math.abs(L.a - L.b) + 0.01, (L.a + L.b) * 0.998);
    d.normalize();
    ahead.addScaledVector(d, -ahead.dot(d)).normalize();
    const cosA = THREE.MathUtils.clamp((L.a * L.a + dist * dist - L.b * L.b) / (2 * L.a * dist), -1, 1);
    const thigh = d.clone().multiplyScalar(cosA).addScaledVector(ahead, Math.sqrt(1 - cosA * cosA));
    const cosK = THREE.MathUtils.clamp((L.a * L.a + L.b * L.b - dist * dist) / (2 * L.a * L.b), -1, 1);
    // The thigh hangs down its −Y with the knee's front to its −Z; the shin folds back about X
    const y = thigh.clone().negate();
    const x = ahead.clone().cross(d).normalize().negate();
    leg.quaternion.setFromRotationMatrix(GunmanAnim._m.makeBasis(x, y, x.clone().cross(y)));
    shin.rotation.set(-(Math.PI - Math.acos(cosK)), 0, 0);
  }
}
