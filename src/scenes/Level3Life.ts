import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import type { AudioManager } from '../core/AudioManager';
import { ACT_LEN, deskActPose, mixPose, typingPose, type DeskAct, type Pose } from './StaffPoses';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The sister office's desks are a little lower than the call floor's. */
const DESK_DROP = 0.025;

type Job = 'type' | 'call' | 'cooler' | 'greeter' | 'after';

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
  /** At the cooler: where they are in the round of it, and the yaw facing the taps. */
  round: number;
  faceYaw: number;
  /** After: which of the shocked poses. */
  shock: number;
}

/**
 * Level3Life — the floor going about its day, as held poses: typing at the
 * desks with the odd stretch, a word to the next desk, a hand to the
 * headset; somebody at the cooler filling a cup, turning round to drink it
 * and looking about; the colleague who wanders over to talk, talking with
 * his hands. Then the engine note outside, everybody's head coming round
 * to the wall; the impact, a flinch, and the scene's panic. And afterwards,
 * what the survivors do with their hands.
 *
 * Nobody here moves the feet but the greeter's walk; the scene owns
 * positions, AIs and deaths, and calls release() when it takes somebody back.
 */
export class Level3Life {
  private workers = new Map<Enemy, Worker>();
  private t = 0;
  /** Where the noise is coming from (the north wall). */
  private noise = new THREE.Vector3();

  constructor(private audio: AudioManager) {}

  private add(e: Enemy, job: Job, phase: number): Worker {
    const w: Worker = { e, job, phase, actT: 0, nextAct: 2 + ((phase * 7.3) % 10), clatter: Math.random() * 2, heard: -1, side: 1, round: 0, faceYaw: e.yaw, shock: 0 };
    this.workers.set(e, w);
    e.naturalArms = true;
    return w;
  }

  desk(e: Enemy, call: boolean, phase: number): void {
    this.add(e, call ? 'call' : 'type', phase);
  }

  /** At the cooler, facing it (yaw `faceYaw`), a paper cup in the right hand. */
  cooler(e: Enemy, faceYaw: number): void {
    const w = this.add(e, 'cooler', 0.7);
    w.faceYaw = faceYaw;
    w.round = 1.5;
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
    e.setHeadLook(null);
    e.pose = seated
      ? { handR: V(0.1, 1.38, -0.16), handL: V(-0.1, 1.38, -0.16), elbow: V(1, 0.2, -0.6), curl: 0.6, shift: V(0, -0.08, -0.14), head: new THREE.Euler(-0.5, 0, 0) }
      : { handR: V(0.1, 1.5, -0.14), handL: V(-0.1, 1.5, -0.14), elbow: V(1, 0.2, -0.6), curl: 0.6, crouch: 0.42, shift: V(0, 0, -0.06), head: new THREE.Euler(-0.45, 0, 0) };
  }

  update(dt: number, ravi: THREE.Vector3, talk: { line: number; progress: number; typing: boolean }): void {
    this.t += dt;
    const t = this.t;
    for (const w of this.workers.values()) {
      const e = w.e;
      if (!e.alive) continue;
      let pose: Pose | null = null;
      switch (w.job) {
        case 'type':
          pose = this.withAct(w, dt, this.lower(typingPose(t, w.phase, 'desk')));
          w.clatter -= dt;
          if (w.clatter <= 0 && w.heard < 0) {
            w.clatter = 0.6 + Math.random() * 2.2;
            const d = e.position.distanceTo(ravi);
            if (d < 9) this.audio.keyClatter(d);
          }
          break;
        case 'call': {
          // On a call through the headset: talking it through with one hand, the other on the desk
          const g = Math.sin(t * 1.3 + w.phase);
          pose = this.withAct(w, dt, {
            handR: V(0.2 + 0.06 * Math.sin(t * 2.2 + w.phase), 1.06 + 0.05 * g, -0.36),
            handL: V(-0.14, 0.775, -0.46),
            palmL: V(0, -1, 0),
            thumbL: V(1, 0, 0),
            curl: 0.15,
            shift: V(0, 0, -0.05),
            head: new THREE.Euler(0.05 * Math.sin(t * 2.6 + w.phase), 0.15 * Math.sin(t * 0.7 + w.phase), 0)
          });
          break;
        }
        case 'cooler':
          pose = this.atCooler(w, dt);
          break;
        case 'greeter':
          pose = this.talking(w, talk);
          break;
        case 'after':
          pose = this.shocked(w);
          break;
      }
      if (w.heard !== -1) pose = this.listen(w, dt, pose ?? {});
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

  /** A desk worker's base pose broken now and then by one of the things people do at a desk. */
  private withAct(w: Worker, dt: number, base: Pose): Pose {
    if (!w.act) {
      w.nextAct -= dt;
      // (nothing new once the engine's heard: one already going is blended out by listen)
      if (w.nextAct > 0 || w.heard !== -1) return base;
      const acts: DeskAct[] = w.job === 'call' ? ['ear', 'ear', 'chin', 'stretch', 'scratch', 'point'] : ['stretch', 'chin', 'rub', 'scratch', 'neighbour', 'neighbour', 'point'];
      w.act = acts[Math.floor(Math.random() * acts.length)];
      w.actT = 0;
    }
    const len = ACT_LEN[w.act];
    const u = (w.actT += dt);
    if (u >= len) {
      w.act = undefined;
      w.nextAct = 6 + Math.random() * 12;
      return base;
    }
    const r = Math.min(1, u / 0.45, (len - u) / 0.45);
    const k = r * r * (3 - 2 * r);
    return mixPose(base, this.lower(deskActPose(w.act, u, w.phase)), k);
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
    const seated = w.job === 'type' || w.job === 'call';
    const s = w.side;
    const still: Pose = seated
      ? { handR: V(0.2, 0.78, -0.4), handL: V(-0.2, 0.78, -0.4), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.45, twist: 0.55 * s, shift: V(0, 0.02, 0) }
      : { ...base, twist: 0.4 * s, head: undefined };
    const p = mixPose(base, still, k);
    p.head = undefined; // the neck does the looking
    if (!seated && base.handR && !still.handR) p.handR = base.handR;
    return p;
  }

  /**
   * The cooler, round and round: bend to the tap and fill the cup, come up
   * with it, turn round to the room and drink, stand about with it looking
   * at nothing, turn back and top it up.
   */
  private atCooler(w: Worker, dt: number): Pose {
    const e = w.e;
    const LEN = 13;
    w.round = (w.round + dt) % LEN;
    const u = w.round;
    const ease = (a: number, b: number): number => {
      const x = THREE.MathUtils.clamp((u - a) / (b - a), 0, 1);
      return x * x * (3 - 2 * x);
    };
    // Facing the cooler, or turned round to the room (the turn is the feet)
    const turned = ease(3.4, 4.4) * (1 - ease(10.6, 11.8));
    if (w.heard === -1) {
      e.yaw = w.faceYaw + Math.PI * 0.85 * turned;
      e.root.rotation.y = e.yaw;
    }
    const fill: Pose = {
      handR: V(0.06, 0.86, -0.36),
      handL: V(-0.05, 0.92, -0.38),
      palmR: V(-1, 0, 0),
      thumbR: V(0, 1, 0),
      palmL: V(0, -1, 0.2),
      thumbL: V(1, 0, 0),
      curl: 0.55,
      crouch: 0.3,
      shift: V(0, 0, -0.08),
      head: new THREE.Euler(-0.4, 0, 0)
    };
    const hold: Pose = { handR: V(0.14, 1.08, -0.26), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0), curl: 0.55, head: new THREE.Euler(0, 0.25 * Math.sin(u * 0.6), 0) };
    const sip: Pose = { handR: V(0.04, 1.47, -0.14), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0.3), curl: 0.55, head: new THREE.Euler(0.3, 0, 0) };
    // 0–2.6 at the tap; 2.6–3.4 up with it; 4.6–5.8 the first sip; 5.8–10.4 stood about, a sip at 8; back round and down again by 12.4
    let p = mixPose(fill, hold, ease(2.4, 3.3));
    const s1 = ease(4.6, 5.0) * (1 - ease(5.6, 6.1));
    const s2 = ease(8.0, 8.4) * (1 - ease(8.9, 9.3));
    p = mixPose(p, sip, Math.max(s1, s2));
    // Looking round the room while stood there
    if (u > 6 && u < 10.4) p.head = new THREE.Euler(-0.05, 0.5 * Math.sin((u - 6) * 0.7 + w.phase), 0);
    p = mixPose(p, fill, ease(11.8, 12.6));
    return p;
  }

  /**
   * The colleague who came over for a chat: the line on the box decides the
   * hands. A point at Ravi and a grin with the first, hands up at the gun,
   * leant in with the gossip, and at the end of it, the noise.
   */
  private talking(w: Worker, talk: { line: number; progress: number; typing: boolean }): Pose | null {
    const t = this.t;
    if (talk.line < 0) return null;
    const go = talk.typing ? 1 : 0.35;
    const beat = Math.sin(t * 3.1 + w.phase) * go;
    if (talk.line === 0) {
      // Finger-guns at him, a little bob with it
      const k = Math.min(1, talk.progress * 3);
      return {
        handR: V(0.16, 1.18 + 0.03 * beat, -0.42 * k - 0.1 * (1 - k)),
        palmR: V(-1, 0, 0),
        thumbR: V(0, 1, 0),
        curl: 0.75,
        handL: V(-0.2, 1.0, -0.12),
        head: new THREE.Euler(0.08 * beat, 0, 0.06)
      };
    }
    if (talk.line === 1) {
      // Palms up to the gun, then a laugh and an "only joking" wave
      const laugh = talk.progress > 0.62 ? Math.abs(Math.sin(t * 9)) * 0.03 : 0;
      return talk.progress < 0.62
        ? { handR: V(0.24, 1.25, -0.3), handL: V(-0.24, 1.25, -0.3), palmR: V(0, 0, -1), thumbR: V(-1, 0, 0), palmL: V(0, 0, -1), thumbL: V(1, 0, 0), curl: 0.05, shift: V(0, 0, 0.04), head: new THREE.Euler(-0.05, 0, 0) }
        : { handR: V(0.22 + 0.05 * Math.sin(t * 7), 1.22, -0.34), handL: V(-0.12, 1.02 + laugh, -0.12), palmR: V(0, 0, -1), thumbR: V(-1, 0, 0), curl: 0.1, shift: V(0, laugh, 0), head: new THREE.Euler(0.25 + laugh * 3, 0, 0) };
    }
    // The gossip: leant in, a hand at the side of his mouth; then the sound
    if (talk.progress < 0.86) {
      return {
        handR: V(0.07, 1.5, -0.2),
        palmR: V(-0.6, 0, -0.8),
        thumbR: V(0, 1, 0),
        curl: 0.1,
        handL: V(-0.18, 1.0 + 0.04 * beat, -0.3),
        shift: V(0, -0.02, -0.08),
        twist: 0.08,
        head: new THREE.Euler(0.05, -0.15, 0)
      };
    }
    return { handR: V(0.18, 1.0, -0.2), handL: V(-0.18, 1.0, -0.2), curl: 0.4, twist: 0.3, head: new THREE.Euler(0.05, 0.9, 0) };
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
