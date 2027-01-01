import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import type { AudioManager } from '../core/AudioManager';
import { PoseBlend } from '../entities/PoseBlend';
import type { HideStyle } from '../environment/Level3Builder';
import { ACT_LEN, deskActPose, handPhone, mixPose, typingPose, type DeskAct, type Pose } from './StaffPoses';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The sister office's desks are a little lower than the call floor's. */
const DESK_DROP = 0.025;

type Job = 'type' | 'hide' | 'smash' | 'run' | 'shred' | 'greeter' | 'after';
const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

interface Worker {
  e: Enemy;
  job: Job;
  phase: number;
  /** A desk act under way, how far in, and when the next one comes. */
  act?: DeskAct;
  actT: number;
  nextAct: number;
  /** Seconds to the next burst of keys. */
  clatter: number;
  /** The truck's engine: seconds since they heard it (−1 not yet), and which shoulder they look over. */
  heard: number;
  side: number;
  /** Where they are in the round of whatever they're doing over and over. */
  round: number;
  /** Hiding: how; and when they next look up, and whether they are. */
  how: HideStyle;
  floor: boolean;
  peek: number;
  peekWant: number;
  nextPeek: number;
  /** When they look round at Ravi coming in: seconds after he does. */
  notice: number;
  /** The two ends of somebody's errand, and whatever's carried one way. */
  from?: THREE.Vector3;
  to?: THREE.Vector3;
  load?: THREE.Object3D;
  /** The hammer's down. */
  struck: boolean;
  /** After: which of the shocked poses. */
  shock: number;
  /** Eases from one pose into the next, for whoever changes a lot. */
  blend: PoseBlend;
  /** The greeter: which line he was last on, and how long he's been on it. */
  line: number;
  lineT: number;
}

/**
 * Level3Life — the floor in hiding, as held poses. They've heard: most of
 * them are down behind desks, arms over their heads, hugging their knees,
 * whispering down a phone, or looking over the edge of something to see who
 * it is at the door. The rest are getting rid of the evidence: somebody
 * wiping a PC, somebody with a hammer and a heap of hard drives, somebody
 * feeding a shredder and somebody running it boxes of files. Dev sees to the
 * door, and talks with his hands. Then the engine note outside, everybody's
 * head coming round to the wall; the impact, a flinch, and the scene's panic.
 * And afterwards, what the survivors do with their hands.
 *
 * Nobody here moves the feet but the one fetching the files; the scene owns
 * everybody else's positions, and the AIs and deaths, and calls release()
 * when it takes somebody back.
 */
export class Level3Life {
  private workers = new Map<Enemy, Worker>();
  private t = 0;
  /** Where the noise is coming from (the north wall). */
  private noise = new THREE.Vector3();
  /** Dev: what he's at, before the talking. */
  dev: 'slot' | 'door' | 'beckon' | 'walk' | 'talk' = 'slot';
  /** What his right hand's on, in the world (the door's handle), and how hard (0..1). */
  readonly devReach = new THREE.Vector3();
  devGrip = 0;
  /** Seconds since Ravi came in through the door (−1: he hasn't). */
  private since = -1;

  constructor(private audio: AudioManager) {}

  private add(e: Enemy, job: Job, phase: number): Worker {
    const w: Worker = { e, job, phase, actT: 0, nextAct: 2 + ((phase * 7.3) % 10), clatter: Math.random() * 2, heard: -1, side: 1, round: 0, how: 'duck', floor: false, peek: 0, peekWant: 0, nextPeek: 1 + Math.random() * 3, notice: 0.1 + Math.random() * 1.1, struck: false, shock: 0, blend: new PoseBlend(e), line: -2, lineT: 0 };
    this.workers.set(e, w);
    e.naturalArms = true;
    return w;
  }

  /** Sat at a PC, wiping it as fast as he can go. */
  wiper(e: Enemy, phase: number): void {
    this.add(e, 'type', phase);
    e.setConcerned();
  }

  /** Down behind something, on his heels, or (`floor`) sat with his back to it. */
  hider(e: Enemy, how: HideStyle, phase: number, floor = false): void {
    const w = this.add(e, 'hide', phase);
    w.how = how;
    w.floor = floor;
    if (floor) e.setSlumped(true);
    if (how === 'phone') e.holdProp(handPhone(), 0.02, 'L');
    e.setScared();
  }

  /** Down on his heels over a hard drive, a hammer in the right hand. */
  smasher(e: Enemy): void {
    this.add(e, 'smash', 0.4);
    e.setConcerned();
  }

  /** From the cabinets to the shredder with `load`, and back for the next. */
  runner(e: Enemy, from: THREE.Vector3, to: THREE.Vector3, load: THREE.Object3D): void {
    const w = this.add(e, 'run', 1.9);
    w.from = from;
    w.to = to;
    w.load = load;
    load.visible = false;
    e.setConcerned();
  }

  /** At the shredder, facing it, the next handful in his left hand. */
  shredder(e: Enemy): void {
    this.add(e, 'shred', 2.1);
    e.setConcerned();
  }

  /** Ravi's in: they look up to see who it is. */
  arrived(): void {
    if (this.since < 0) this.since = 0;
  }

  greeter(e: Enemy): void {
    this.add(e, 'greeter', 1.3);
  }

  /** The survivors, once it's over. */
  aftermath(e: Enemy): void {
    const w = this.add(e, 'after', Math.random() * 6);
    w.shock = Math.floor(Math.random() * 4);
  }

  has(e: Enemy): boolean {
    return this.workers.has(e);
  }

  /** Hand someone back to the scene: their held pose goes. */
  release(e: Enemy): void {
    if (!this.workers.delete(e)) return;
    e.fingerOut('R', null);
    e.pose = null;
    e.setHeadLook(null);
  }

  /** The engine outside: everyone's attention goes to `at`, a beat apart. */
  hear(at: THREE.Vector3): void {
    this.noise.copy(at);
    for (const w of this.workers.values()) {
      if (w.heard >= 0) continue;
      w.heard = -(0.05 + Math.random() * 0.35);
      // Over whichever shoulder is nearer the noise
      const local = at.clone().sub(w.e.position);
      const fx = -Math.sin(w.e.yaw);
      const fz = -Math.cos(w.e.yaw);
      // Positive twist turns him to his left; his left is (fz, −fx) in the world
      w.side = local.x * fz - local.z * fx >= 0 ? 1 : -1;
    }
  }

  /**
   * The wall comes in. Everyone still at it ducks: sat, the arms over the
   * head and down into the desk; on their feet, a crouch with the arms up.
   */
  flinch(e: Enemy, seated: boolean): void {
    const w = this.workers.get(e);
    if (w) this.workers.delete(e);
    e.fingerOut('R', null);
    e.speaking = false;
    e.setHeadLook(null);
    // (down already: right down, arms over his head)
    if (w?.floor) {
      e.pose = { handR: V(0.1, 0.94, 0), handL: V(-0.1, 0.94, 0), elbow: V(1, 0.1, -0.6), curl: 0.5, head: new THREE.Euler(-0.55, 0, 0) };
      return;
    }
    if (w?.job === 'hide' || w?.job === 'smash') {
      e.pose = { crouch: 1, lean: -0.62, shift: V(0, -0.13, -0.15), handR: V(0.08, 1.24, -0.16), handL: V(-0.08, 1.24, -0.16), elbow: V(1, 0.1, -0.8), curl: 0.45, head: new THREE.Euler(-0.5, 0, 0) };
      return;
    }
    e.pose = seated
      ? { handR: V(0.1, 1.38, -0.16), handL: V(-0.1, 1.38, -0.16), elbow: V(1, 0.2, -0.6), curl: 0.6, shift: V(0, -0.08, -0.14), head: new THREE.Euler(-0.5, 0, 0) }
      : { handR: V(0.1, 1.5, -0.14), handL: V(-0.1, 1.5, -0.14), elbow: V(1, 0.2, -0.6), curl: 0.6, crouch: 0.42, shift: V(0, 0, -0.06), head: new THREE.Euler(-0.45, 0, 0) };
  }

  update(dt: number, ravi: THREE.Vector3, talk: { line: number; progress: number; typing: boolean }): void {
    this.t += dt;
    const t = this.t;
    if (this.since >= 0) this.since += dt;
    for (const w of this.workers.values()) {
      const e = w.e;
      if (!e.alive) continue;
      let pose: Pose | null = null;
      switch (w.job) {
        case 'type':
          // (no stretching, no chatting to the next desk: going at it, and a look over his shoulder now and then)
          pose = this.lower(typingPose(t * 1.45, w.phase, 'desk'));
          pose.shift = (pose.shift ?? V(0, 0, 0)).clone().add(V(0, -0.01, -0.06));
          w.clatter -= dt;
          if (w.clatter <= 0 && w.heard < 0) {
            w.clatter = 0.4 + Math.random() * 1.2;
            const d = e.position.distanceTo(ravi);
            if (d < 9) this.audio.keyClatter(d * 0.45);
          }
          this.lookUp(w, ravi, 2.2);
          break;
        case 'hide':
          pose = w.blend.step(dt, this.hiding(w, dt, ravi), 7);
          break;
        case 'smash':
          pose = this.smashing(w, dt, ravi);
          break;
        case 'run':
          pose = w.blend.step(dt, this.running(w, dt, ravi), 9);
          break;
        case 'shred':
          pose = w.blend.step(dt, this.shredding(w), w.heard > 0.7 ? 9 : 6);
          break;
        case 'greeter':
          pose = w.blend.step(dt, w.heard >= 0 ? this.hearkening(w) : this.talking(w, dt, talk, ravi), w.heard >= 0 ? 7 : 5.5);
          break;
        case 'after':
          pose = this.shocked(w);
          break;
      }
      if (w.heard !== -1) {
        if (w.job === 'greeter' || w.job === 'shred') w.heard += dt;
        else pose = this.listen(w, dt, pose ?? {});
      }
      e.pose = pose;
    }
  }

  /** Typing poses are for the call floor's desks: these are a touch lower. */
  private lower(p: Pose): Pose {
    p.handR?.setY(p.handR.y - DESK_DROP);
    // (and the mouse a bit further out)
    if (p.handR && p.handR.x === 0.3) p.handR.x = 0.38;
    p.handL?.setY(p.handL.y - DESK_DROP);
    return p;
  }

  /** His eyes on Ravi for `len` seconds once he's noticed him come in; then back to it. True while they are. */
  private lookUp(w: Worker, ravi: THREE.Vector3, len: number): boolean {
    if (w.heard !== -1) return false;
    const u = this.since - w.notice;
    const on = this.since >= 0 && u > 0 && u < len;
    w.e.setHeadLook(on ? ravi : null);
    return on;
  }

  /**
   * Hiding. Arms over the head, or knees hugged and rocking; the phone with
   * a hand round it; or both hands on the edge of the desk and his eyes over
   * it. All of them have a look now and then, and when the door goes.
   */
  private hiding(w: Worker, dt: number, ravi: THREE.Vector3): Pose {
    const t = this.t + w.phase * 3;
    const on = this.lookUp(w, ravi, 3.4 + w.phase * 0.4);
    if (on) w.peekWant = 1;
    else if ((w.nextPeek -= dt) <= 0) {
      w.peekWant = w.peekWant ? 0 : 1;
      w.nextPeek = w.peekWant ? 0.8 + Math.random() * 1.2 : 2.4 + Math.random() * 3.4;
    }
    w.peek += (w.peekWant - w.peek) * Math.min(1, dt * 3.4);
    const k = w.peek;
    const shake = 0.006 * Math.sin(t * 27) + 0.004 * Math.sin(t * 37);
    const rock = 0.018 * Math.sin(t * 2.4);
    const down = (x: number): { head?: THREE.Euler } => (k < 0.4 ? { head: new THREE.Euler(x, 0, 0.04 * Math.sin(t * 1.3)) } : {});
    if (w.floor) {
      // Sat against it, his legs out in front of him
      if (w.how === 'phone') {
        w.e.speaking = w.heard === -1 && Math.sin(t * 1.1) > -0.35;
        return {
          handL: V(-0.125, 0.86, -0.05), palmL: V(1, 0, 0.2).normalize(), thumbL: V(0, 1, 0.5).normalize(),
          handR: V(0.05, 0.62 + shake, -0.2), palmR: V(-0.3, 0, 1).normalize(), thumbR: V(0, 1, 0), elbow: V(0.55, -1, -0.15), curl: 0.5,
          ...(k < 0.4 ? { head: new THREE.Euler(-0.15, 0.35 * Math.sin(t * 0.9), 0.1) } : {})
        };
      }
      if (w.how === 'peek') {
        // Fingers on the desk's edge, down behind it, then up just far enough to see
        return {
          shift: V(0.02 * Math.sin(t * 0.7), -0.1 + 0.1 * k, -0.05), lean: -0.12 * k,
          handR: V(0.17, 0.745, -0.43), handL: V(-0.17, 0.745, -0.43), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0),
          elbow: V(0.8, -1, 0.3), curl: 0.3, ...(k < 0.3 ? { head: new THREE.Euler(-0.1, 0.25 * Math.sin(t * 0.9), 0) } : {})
        };
      }
      // Both arms over his head; or, looking up, his hands held together under his chin
      return {
        handR: V(0.13 - 0.1 * k, 0.92 - 0.26 * k + shake, 0.02 - 0.22 * k), handL: V(-0.13 + 0.1 * k, 0.92 - 0.24 * k - shake, 0.02 - 0.23 * k), elbow: V(1, 0.1 - 1.1 * k, -0.5), curl: 0.4 + 0.4 * k,
        ...(k < 0.4 ? { head: new THREE.Euler(-0.42 + rock, 0, 0.05 * Math.sin(t * 1.3)) } : {})
      };
    }
    switch (w.how) {
      case 'phone':
        w.e.speaking = w.heard === -1 && Math.sin(t * 1.1) > -0.35;
        return {
          crouch: 0.96 - 0.1 * k, lean: -0.36, shift: V(0, -0.08, -0.1),
          handL: V(-0.12, 1.16 + 0.04 * k, -0.17), palmL: V(1, 0, 0.2).normalize(), thumbL: V(0, 1, 0.8).normalize(),
          handR: V(0.03, 1.07 + 0.04 * k + shake, -0.35), palmR: V(-0.3, 0, 1).normalize(), thumbR: V(0, 1, 0), curl: 0.5,
          ...(k < 0.4 ? { head: new THREE.Euler(-0.2, 0.3 * Math.sin(t * 0.9), 0.1) } : {})
        };
      case 'hug':
        return {
          crouch: 1, lean: -0.76 + rock * 2 + 0.2 * k, shift: V(0, -0.18 + 0.05 * k, -0.2 + rock * 1.4),
          handR: V(-0.13, 0.5 + 0.04 * k, -0.5 + rock), handL: V(0.13, 0.46 + 0.04 * k, -0.52 + rock), curl: 0.7, ...down(-0.5)
        };
      default:
        return {
          crouch: 1, lean: -0.8 + 0.3 * k, shift: V(0, -0.2 + 0.06 * k, -0.2 + 0.08 * k),
          handR: V(0.08 + 0.1 * k, 1.0 - 0.2 * k + shake, -0.36 - 0.04 * k), handL: V(-0.08 - 0.1 * k, 1.0 - 0.2 * k - shake, -0.36 - 0.04 * k),
          elbow: V(1, 0.1 - 0.9 * k, -0.8 + 0.4 * k), curl: 0.45, ...down(-0.5)
        };
    }
  }

  /** On his heels over a hard drive: the hammer up by his ear and down on it, five or six to a drive, and a breather. */
  private smashing(w: Worker, dt: number, ravi: THREE.Vector3): Pose {
    const e = w.e;
    const looking = this.lookUp(w, ravi, 2.6);
    const ROUND = 7.4;
    const BEAT = 0.86;
    // (the hammer stops where it is while he sees who it is)
    if (!looking && w.heard === -1) w.round = (w.round + dt) % ROUND;
    const n = Math.floor(w.round / BEAT);
    const u = w.round / BEAT - n;
    const working = n < 6;
    // Up over the first half, a hang, down in a tenth of a second
    const up = working ? (u < 0.62 ? smooth(u / 0.5) : u < 0.76 ? 1 - ((u - 0.62) / 0.14) ** 2 : 0) : 0.3;
    if (!working || u < 0.4) w.struck = false;
    else if (u >= 0.76 && !w.struck) {
      w.struck = true;
      this.audio.hammerDrive(e.position.distanceTo(ravi));
    }
    const jolt = working && u >= 0.76 && u < 0.9 ? 0.02 : 0;
    // The handle lies forward over the drive at the bottom, and up and back past his ear at the top
    const a = THREE.MathUtils.lerp(-0.1, 1.95, up);
    return {
      crouch: 1,
      lean: -0.72 + 0.34 * up,
      shift: V(0, -0.14 + 0.1 * up - jolt, -0.16 + 0.1 * up),
      handR: V(0.13 + 0.09 * up, 0.14 + 0.82 * up + jolt, -0.42 + 0.14 * up),
      palmR: V(-1, 0, 0),
      thumbR: V(0, Math.sin(a), -Math.cos(a)),
      elbowR: V(0.9, -0.2, 0.8),
      curlR: 1,
      handL: V(-0.2, 0.5, -0.36),
      palmL: V(0, -1, 0),
      thumbL: V(0.9, 0, -0.4).normalize(),
      curlL: 0.35,
      ...(looking || w.heard !== -1 ? {} : { head: new THREE.Euler(working ? -0.28 : -0.05, working ? 0 : 0.3 * Math.sin(w.round * 2), 0) })
    };
  }

  /** Over to the shredder with a box of files, put it down, and back to the cabinets for another. */
  private running(w: Worker, dt: number, ravi: THREE.Vector3): Pose | null {
    const e = w.e;
    const load = w.load!;
    const len = w.from!.distanceTo(w.to!);
    const WALK = len / 2.1;
    const PACK = 2.4; // at the cabinets
    const DROP = 1.3; // at the shredder
    if (w.heard !== -1) {
      e.setWalk(0);
      return load.visible ? Level3Life.carrying() : null;
    }
    w.round = (w.round + dt) % (PACK + DROP + WALK * 2);
    let u = w.round;
    const go = (a: THREE.Vector3, b: THREE.Vector3, s: number): void => {
      // Up to speed and off it again over the first and last tenth
      const k = s < 0.1 ? (s * s) / 0.18 : s > 0.9 ? 1 - ((1 - s) * (1 - s)) / 0.18 : (s - 0.05) / 0.9;
      e.position.lerpVectors(a, b, k);
      e.root.position.copy(e.position);
      e.setWalk(0.62 * Math.min(1, s / 0.1, (1 - s) / 0.1));
      const way = Math.atan2(a.x - b.x, a.z - b.z);
      e.faceToward(e.position.clone().add(V(-Math.sin(way), 0, -Math.cos(way))), dt, 9);
    };
    this.lookUp(w, ravi, 1.6);
    if (u < PACK) {
      // Both hands in a drawer, then the box up off the floor
      e.setWalk(0);
      e.faceToward(e.position.clone().add(V(0, 0, -1)), dt, 8);
      load.visible = u > PACK - 0.35;
      if (load.visible) return Level3Life.carrying();
      const s = Math.sin(u * 7);
      return { handR: V(0.14 + 0.05 * s, 1.14 + 0.05 * Math.abs(s), -0.46), handL: V(-0.14 + 0.04 * s, 1.16 - 0.04 * s, -0.44), curl: 0.5, lean: -0.22, shift: V(0, -0.02, -0.06), head: new THREE.Euler(-0.3, 0.1 * s, 0) };
    }
    u -= PACK;
    if (u < WALK) {
      go(w.from!, w.to!, u / WALK);
      return Level3Life.carrying();
    }
    u -= WALK;
    if (u < DROP) {
      // Down with it, and up without
      e.setWalk(0);
      e.faceToward(e.position.clone().add(V(-0.25, 0, -1)), dt, 9);
      const k = smooth(u / 0.5) * (1 - smooth((u - 0.7) / 0.5));
      load.visible = u < 0.55;
      return { crouch: 0.85 * k, lean: -0.1 - 0.5 * k, handR: V(0.2, 1.0 - 0.66 * k, -0.38), handL: V(-0.2, 1.0 - 0.66 * k, -0.38), palmR: V(-1, 0, 0), thumbR: V(0, 0.2, -1).normalize(), palmL: V(1, 0, 0), thumbL: V(0, 0.2, -1).normalize(), curl: 0.25 };
    }
    u -= DROP;
    load.visible = false;
    go(w.to!, w.from!, u / WALK);
    return null;
  }

  /** A box in front of him, a hand either side of it. */
  private static carrying(): Pose {
    return { handR: V(0.2, 1.0, -0.38), handL: V(-0.2, 1.0, -0.38), palmR: V(-1, 0, 0), thumbR: V(0, 0.2, -1).normalize(), palmL: V(1, 0, 0), thumbL: V(0, 0.2, -1).normalize(), curl: 0.25, lean: 0.05 };
  }

  /**
   * The engine note: the hands stop, come off the keys to the desk's edge,
   * and the chest turns so the head can get round over a shoulder to the wall.
   */
  private listen(w: Worker, dt: number, base: Pose): Pose {
    w.heard += dt;
    if (w.heard < 0) return base;
    if (w.heard < dt * 1.5) w.e.setHeadLook(this.noise);
    const r = Math.min(1, w.heard / 0.6);
    const k = r * r * (3 - 2 * r);
    const seated = w.job === 'type';
    const s = w.side;
    const still: Pose = seated
      ? { handR: V(0.2, 0.78, -0.4), handL: V(-0.2, 0.78, -0.4), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.45, twist: 0.55 * s, shift: V(0, 0.02, 0) }
      : { ...base, twist: 0.4 * s, head: undefined };
    const p = mixPose(base, still, k);
    // (down on his heels, he stays there)
    p.crouch = base.crouch;
    p.lean = base.lean;
    p.curlR = base.curlR;
    p.curlL = base.curlL;
    p.elbowR = base.elbowR;
    p.head = undefined; // the neck does the looking
    if (!seated && base.handR && !still.handR) p.handR = base.handR;
    return p;
  }

  /**
   * Shredding: sheet after sheet into the top of it out of the handful in his
   * left hand, and down to the box beside him for more. Then the engine the
   * other side of the wall: stops, looks at it, and backs off with both hands up.
   */
  private shredding(w: Worker): Pose {
    const t = this.t + w.phase;
    if (w.heard > 0) {
      const h = w.heard;
      if (h < 0.7) return { handR: V(0.16, 1.14, -0.36), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), handL: V(-0.18, 1.14, -0.36), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.2, shift: V(0, 0.01, 0), head: new THREE.Euler(0.14, 0, 0) };
      const j = 0.012 * Math.sin(this.t * 26);
      return {
        handR: V(0.2, 1.36 + j, -0.38), handL: V(-0.22, 1.3 - j, -0.36),
        palmR: V(0, 0.1, -1).normalize(), thumbR: V(-1, 0.3, 0).normalize(), palmL: V(0, 0.1, -1).normalize(), thumbL: V(1, 0.3, 0).normalize(),
        curl: 0.08, lean: 0.07, shift: V(0, -0.02, 0.06), head: new THREE.Euler(0.12, 0, 0)
      };
    }
    const u = t % 5.6;
    if (u < 4.1) {
      // Across to the handful, and in
      const s = Math.sin(u * 4.6);
      const push = Math.max(0, -s);
      return { handR: V(0.02 + 0.06 * s, 1.24 - 0.06 * push, -0.44 - 0.08 * push), palmR: V(-0.3, -0.5, -0.8).normalize(), thumbR: V(-0.9, 0.3, 0.2).normalize(), handL: V(-0.2, 1.14, -0.32), palmL: V(0.5, 0.8, 0).normalize(), thumbL: V(0.3, 0.1, -0.9).normalize(), curl: 0.45, lean: -0.12, shift: V(0.01 * s, 0, -0.03), head: new THREE.Euler(-0.34, 0.06 * s, 0) };
    }
    // Down to the box at his left for the next lot
    const k = smooth((u - 4.1) / 0.45) * (1 - smooth((u - 5.05) / 0.5));
    return { crouch: 0.5 * k, lean: -0.12 - 0.5 * k, twist: 0.5 * k, handR: V(0.12, 1.2 - 0.3 * k, -0.4), handL: V(-0.22 - 0.3 * k, 1.14 - 0.78 * k, -0.32 - 0.06 * k), palmL: V(0.3, -0.9, 0).normalize(), thumbL: V(0.9, 0.3, -0.3).normalize(), curl: 0.45, head: new THREE.Euler(-0.34 - 0.2 * k, 0.5 * k, 0) };
  }

  /** The drive in his left hand, its label outwards: at his side, or `x, y, z`. */
  private drive(x = -0.22, y = 0.98, z = -0.2): Pick<Pose, 'handL' | 'palmL' | 'thumbL' | 'curlL'> {
    return { handL: V(x, y, z), palmL: V(1, 0, 0), thumbL: V(0, 0.75, -0.65).normalize(), curlL: 0.5 };
  }

  /** A point in the world, in `e`'s own frame. */
  private static body(e: Enemy, p: THREE.Vector3): THREE.Vector3 {
    const dx = p.x - e.position.x;
    const dz = p.z - e.position.z;
    const c = Math.cos(e.yaw);
    const s = Math.sin(e.yaw);
    return V(dx * c - dz * s, p.y - e.position.y, dx * s + dz * c);
  }

  /**
   * Dev, who has the door: his eyes to the slot; hauling it open, and waving
   * Ravi in past him; and then, with a hard drive in one hand, telling him
   * what they're doing and why, the other hand doing the talking. He looks
   * at whoever he's talking to, or at what he's talking about; nods along
   * with himself; his weight goes from one foot to the other; and every
   * gesture follows what the line has got to, coming to rest between them.
   */
  private talking(w: Worker, dt: number, talk: { line: number; progress: number; typing: boolean }, ravi: THREE.Vector3): Pose {
    const e = w.e;
    const t = this.t;
    if (talk.line !== w.line) {
      w.line = talk.line;
      w.lineT = 0;
    }
    w.lineT += dt;
    if (this.dev === 'slot') return { ...this.drive(-0.2, 1.0, -0.06), handR: V(0.2, 1.36, -0.13), palmR: V(0, 0, -1), thumbR: V(-1, 0, 0), curlR: 0.6, shift: V(0, -0.082, 0), lean: -0.03 };
    if (this.dev === 'door') {
      // Hauling on the handle, leaning back against the weight of it
      const h = Level3Life.body(e, this.devReach);
      return { ...this.drive(-0.2, 1.02, -0.08), handR: h, palmR: V(-0.25, -0.2, -0.95).normalize(), thumbR: V(-0.95, 0.2, 0.2).normalize(), curlR: 0.9, lean: -0.1 + 0.16 * this.devGrip, twist: -0.25, shift: V(0.02, -0.02, -0.05 + 0.08 * this.devGrip) };
    }
    if (this.dev === 'beckon') {
      // In, in, in
      const s = 0.5 + 0.5 * Math.sin(t * 9.5);
      return { ...this.drive(-0.2, 1.04, -0.12), handR: V(0.3 - 0.1 * s, 1.16 + 0.1 * s, -0.46 + 0.2 * s), palmR: V(-0.5, 0.15, 0.85).normalize(), thumbR: V(0.3, 0.9, 0.1).normalize(), elbowR: V(0.8, -1, 0.1), curlR: 0.12 + 0.35 * s, lean: -0.1, shift: V(0, -0.02, -0.03) };
    }
    if (this.dev === 'walk') {
      e.setHeadLook(ravi);
      return this.drive();
    }
    // Breathing, and the weight going over from one leg to the other
    const breath = 0.006 * Math.sin(t * 2.6);
    const over = Math.sin(t * 0.75 + w.phase);
    const shift = V(0.026 * over, -0.006 * Math.abs(over) + breath, 0);
    const twist = 0.05 * Math.sin(t * 0.9);
    // Eyes on him, a nod on the beat while he talks
    const beat = talk.typing ? Math.sin(t * 6.2) * Math.max(0, Math.sin(t * 1.7)) : 0;
    const at = ravi.clone();
    at.y += 0.07 * beat;
    const p = talk.progress;
    const rest: Pose = { ...this.drive(), handR: V(0.2, 0.97, -0.04), palmR: V(-1, 0, 0.2).normalize(), thumbR: V(0, 0.1, -1).normalize(), curlR: 0.5, shift, twist };
    let out: Pose = rest;
    let finger = false;
    if (talk.line === 0) {
      if (p < 0.3) {
        // "Thank God.": a hand flat to his chest, letting the breath go
        out = { ...rest, handR: V(-0.02, 1.26 + breath * 2, -0.19), palmR: V(-0.1, 0, 1).normalize(), thumbR: V(-0.3, 1, 0).normalize(), elbowR: V(0.9, -0.8, 0), curlR: 0.15, shift: shift.clone().add(V(0, -0.015, 0.02)), lean: 0.03 };
      } else if (p < 0.66) {
        // "We heard about the invasion": out at the door he's just bolted, and everything the other side of it
        out = { ...rest, handR: V(0.3, 1.22 + 0.03 * beat, -0.42), palmR: V(-0.9, 0.3, -0.1).normalize(), thumbR: V(0.1, 0.9, -0.4).normalize(), curlR: 0.2, twist: twist - 0.08 };
      } else {
        // "...everybody is hiding": back over his shoulder at the room, and keeping it down
        if (p < 0.86) at.set(e.position.x + 4, 1.0, e.position.z - 2.5);
        out = { ...rest, handR: V(0.28, 1.12 - 0.04 * Math.sin(t * 7), -0.3), palmR: V(0, -1, -0.1).normalize(), thumbR: V(-1, 0, -0.1).normalize(), curlR: 0.1, shift: shift.clone().add(V(0, -0.03, -0.03)), lean: -0.1 };
      }
    } else if (talk.line === 1) {
      // "We have to destroy our data": the drive held up between them, and a finger on it
      const up = smooth(w.lineT / 0.5) * (1 - smooth((p - 0.72) / 0.14));
      const held = this.drive(-0.22 + 0.13 * up, 0.98 + 0.29 * up, -0.2 - 0.16 * up);
      held.thumbL = V(0.25 * up, 1, -0.65 * (1 - up)).normalize();
      if (up > 0.6 && p < 0.42) at.set(e.position.x, 1.25, e.position.z).add(V(-Math.sin(e.yaw) * 0.42, 0, -Math.cos(e.yaw) * 0.42));
      if (p < 0.72) {
        const tap = up * Math.max(0, Math.sin(t * 7.5)) * (talk.typing ? 1 : 0);
        out = { ...rest, ...held, handR: V(0.14 - 0.02 * tap, 1.2 + 0.02 * up, -0.34), palmR: V(-0.5, -0.8, 0).normalize(), thumbR: V(-0.5, 0.5, -0.7).normalize(), curlR: 0.75, shift: shift.clone().add(V(0, 0, -0.03)), lean: -0.06 };
        finger = up > 0.5;
      } else {
        // "Every drive, every file": round the lot of it
        const s = smooth((p - 0.72) / 0.28);
        out = { ...rest, ...held, handR: V(0.12 + 0.24 * s, 1.16 + 0.03 * beat, -0.42 + 0.1 * s), palmR: V(-0.1, -0.9, -0.3).normalize(), thumbR: V(-0.9, 0.1, -0.3).normalize(), curlR: 0.12, twist: twist - 0.22 * s };
        at.lerp(V(e.position.x + 3, 1.1, e.position.z - 4), s > 0.3 && s < 0.85 ? 0.7 : 0);
      }
    } else if (talk.line === 2) {
      // "If the police get hold of it...": close, and low, the finger going with every word
      finger = true;
      out = { ...rest, handR: V(0.17, 1.24 + 0.035 * Math.sin(t * 8) * (talk.typing ? 1 : 0), -0.36), palmR: V(-1, 0, 0), thumbR: V(0, 0.5, 0.8).normalize(), elbowR: V(0.7, -1, 0.1), curlR: 0.85, shift: shift.clone().add(V(0, -0.02, -0.07)), lean: -0.13 };
    } else if (p < 0.34) {
      // "It is nearly all gone": the flat of the hand, that much of it left
      out = { ...rest, handR: V(0.24 + 0.05 * Math.sin(t * 5), 1.1, -0.36), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), curlR: 0.1, lean: -0.04 };
    } else if (p < 0.62) {
      out = { ...rest, handR: V(0.2, 1.24, -0.36 + 0.02 * beat), palmR: V(0, 0.1, -1).normalize(), thumbR: V(-1, 0.3, 0).normalize(), curlR: 0.12, shift: shift.clone().add(V(0, 0, 0.02)) };
    } else {
      // "...what was that sound?"
      out = this.hearkening(w);
      at.copy(this.noise.lengthSq() ? this.noise : at.clone().set(e.position.x + 6, 1.5, e.position.z - 9));
    }
    e.fingerOut('R', finger ? 'Index' : null);
    e.setHeadLook(at);
    return out;
  }

  /** Stopped mid-word, his ear to it, then round to the wall it's coming from. */
  private hearkening(w: Worker): Pose {
    const h = Math.max(0, w.heard);
    if (w.heard >= 0) w.e.setHeadLook(this.noise);
    if (h > 1.3) {
      // It's getting louder: back on his heels, an arm across himself
      const j = 0.01 * Math.sin(this.t * 24);
      return { ...this.drive(-0.2, 1.1 + j, -0.22), handR: V(0.2, 1.3 + j, -0.36), palmR: V(0, 0.1, -1).normalize(), thumbR: V(-1, 0.3, 0).normalize(), curlR: 0.12, shift: V(0, -0.03, 0.05), lean: 0.06 };
    }
    return { ...this.drive(-0.2, 1.02, -0.2), handR: V(0.22, 1.12, -0.26), palmR: V(-0.6, -0.8, 0).normalize(), thumbR: V(-0.6, 0.4, -0.7).normalize(), curlR: 0.25, shift: V(0, 0.01, 0.01), twist: -0.16 };
  }

  /** Afterwards: a hand over the mouth, both on the head, arms wrapped round, or holding the back of the neck. */
  private shocked(w: Worker): Pose {
    const b = 0.01 * Math.sin(this.t * 1.6 + w.phase);
    switch (w.shock) {
      case 0:
        return { handR: V(0.03, 1.49 + b, -0.15), palmR: V(-0.3, 0, 1), thumbR: V(0, 1, 0), curl: 0.2, handL: V(-0.08, 1.12, -0.16), head: new THREE.Euler(-0.1, 0, 0) };
      case 1:
        return { handR: V(0.1, 1.72 + b, -0.02), handL: V(-0.1, 1.72 + b, -0.02), elbow: V(1, 0.4, 0.2), curl: 0.5, head: new THREE.Euler(-0.08, 0, 0) };
      case 2:
        return { handR: V(-0.14, 1.18 + b, -0.12), handL: V(0.14, 1.15 + b, -0.13), curl: 0.8, shift: V(0, -0.02, -0.02), head: new THREE.Euler(-0.2, 0, 0) };
      default:
        return { handR: V(0.04, 1.58, 0.06), elbowR: V(1, 0.5, -0.2), curl: 0.6, handL: V(-0.2, 0.92, -0.06), head: new THREE.Euler(-0.3 + b * 4, 0, 0) };
    }
  }
}
