import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import type { AudioManager } from '../core/AudioManager';
import { PoseBlend } from '../entities/PoseBlend';
import { ACT_LEN, deskActPose, mixPose, typingPose, type DeskAct, type Pose } from './StaffPoses';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The sister office's desks are a little lower than the call floor's. */
const DESK_DROP = 0.025;

type Job = 'type' | 'call' | 'cooler' | 'copier' | 'greeter' | 'after';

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
  /** Eases from one pose into the next, for whoever changes a lot. */
  blend: PoseBlend;
  /** The greeter: which line he was last on, and how long he's been on it. */
  line: number;
  lineT: number;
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
    const w: Worker = { e, job, phase, actT: 0, nextAct: 2 + ((phase * 7.3) % 10), clatter: Math.random() * 2, heard: -1, side: 1, round: 0, faceYaw: e.yaw, shock: 0, blend: new PoseBlend(e), line: -2, lineT: 0 };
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

  /** At a copier, facing it, seeing to a stack of paper. */
  copier(e: Enemy): void {
    this.add(e, 'copier', 2.1);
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
        case 'copier':
          pose = w.blend.step(dt, this.atCopier(w), w.heard > 0.7 ? 9 : 5);
          break;
        case 'greeter':
          pose = w.blend.step(dt, w.heard >= 0 ? this.hearkening(w) : this.talking(w, dt, talk, ravi), w.heard >= 0 ? 7 : 5.5);
          break;
        case 'after':
          pose = this.shocked(w);
          break;
      }
      if (w.heard !== -1) {
        if (w.job === 'greeter' || w.job === 'copier') w.heard += dt;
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
   * Copying: feeding sheets in under the lid with one hand, a word with the
   * panel, squaring up the stack. Then the engine the other side of the
   * wall: stops, looks at it, and backs off with both hands up.
   */
  private atCopier(w: Worker): Pose {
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
    const u = t % 7.5;
    if (u < 3.4) {
      // Sheet after sheet, over to the feed
      const s = Math.sin(u * 3.7);
      return { handR: V(0.12 - 0.1 * s, 1.2 + 0.03 * Math.abs(s), -0.42), palmR: V(-0.4, -0.9, 0).normalize(), thumbR: V(-0.6, 0.4, -0.7).normalize(), handL: V(-0.2, 1.17, -0.36), palmL: V(0.3, -0.95, 0).normalize(), thumbL: V(0.9, 0.3, -0.3).normalize(), curl: 0.4, shift: V(0.01 * s, 0, -0.03), head: new THREE.Euler(-0.32, -0.1 + 0.06 * s, 0) };
    }
    if (u < 5.2) {
      // Jabbing at the panel
      const tap = Math.max(0, Math.sin(u * 9));
      return { handR: V(-0.12, 1.2 - 0.03 * tap, -0.46), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), handL: V(-0.22, 1.1, -0.3), curl: 0.55, shift: V(-0.03, 0, -0.05), head: new THREE.Euler(-0.38, 0.22, 0) };
    }
    // Waiting on it, weight on one leg, a hand on the lid
    return { handR: V(0.24, 1.2, -0.34), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), handL: V(-0.2, 0.98, -0.02), palmL: V(1, 0, 0.2).normalize(), thumbL: V(0, 0.2, -1).normalize(), curl: 0.35, shift: V(0.035, -0.01, 0), twist: 0.12, head: new THREE.Euler(-0.05, 0.4 * Math.sin(this.t * 0.9), 0.04) };
  }

  /** His coffee, carried in the left hand, upright: at his chest, or `x, y, z`. */
  private cup(x = -0.17, y = 1.1, z = -0.27): Pick<Pose, 'handL' | 'palmL' | 'thumbL' | 'curlL'> {
    return { handL: V(x, y, z), palmL: V(1, 0, 0), thumbL: V(0, 1, 0), curlL: 0.72 };
  }

  /**
   * The colleague who came over for a chat, his coffee in one hand and the
   * other doing the talking. He looks at whoever he's talking to, and at the
   * gun when it's the gun he's talking about; nods along with himself; his
   * weight goes from one foot to the other; and every gesture follows what
   * the line has got to, coming to rest between them.
   */
  private talking(w: Worker, dt: number, talk: { line: number; progress: number; typing: boolean }, ravi: THREE.Vector3): Pose {
    const e = w.e;
    const t = this.t;
    if (talk.line !== w.line) {
      w.line = talk.line;
      w.lineT = 0;
    }
    w.lineT += dt;
    // Breathing, and the weight going over from one leg to the other
    const breath = 0.006 * Math.sin(t * 1.9);
    const over = Math.sin(t * 0.55 + w.phase);
    const shift = V(0.028 * over, -0.006 * Math.abs(over) + breath, 0);
    const twist = 0.05 * Math.sin(t * 0.8);
    const dist = Math.hypot(ravi.x - e.position.x, ravi.z - e.position.z);
    if (talk.line < 0) {
      if (dist > 8.5) {
        // Before Ravi's anywhere near: stood with his coffee, a sip now and then
        const u = (t + w.phase) % 9;
        const k = THREE.MathUtils.smoothstep(u, 5.6, 6.2) * (1 - THREE.MathUtils.smoothstep(u, 7.2, 7.8));
        const c = this.cup(-0.16 + 0.12 * k, 1.1 + 0.35 * k, -0.27 + 0.1 * k);
        if (k > 0.3) c.thumbL = V(0, 1, 0.35).normalize();
        return { ...c, handR: V(0.21, 0.96, -0.03), palmR: V(-1, 0, 0.2).normalize(), thumbR: V(0, 0.1, -1).normalize(), curl: 0.5, shift, twist, head: new THREE.Euler(0.16 * k, 0.4 * Math.sin(t * 0.45), 0) };
      }
      // On his way over: a wave, once Ravi's looking
      const wave = THREE.MathUtils.smoothstep(dist, 2.6, 3.2) * (1 - THREE.MathUtils.smoothstep(dist, 5.2, 5.9));
      if (wave > 0.15)
        return { ...this.cup(), handR: V(0.33 + 0.07 * Math.sin(t * 11), 1.55, -0.24), palmR: V(-0.15, 0, -1).normalize(), thumbR: V(-1, 0.25, 0).normalize(), elbowR: V(0.9, -0.8, 0.2), curlR: 0.08 };
      return this.cup();
    }
    // Eyes on him, a nod on the beat while he talks
    const beat = talk.typing ? Math.sin(t * 6.2) * Math.max(0, Math.sin(t * 1.7)) : 0;
    const at = ravi.clone();
    at.y += 0.07 * beat;
    const p = talk.progress;
    const rest: Pose = { ...this.cup(), handR: V(0.2, 0.97, -0.04), palmR: V(-1, 0, 0.2).normalize(), thumbR: V(0, 0.1, -1).normalize(), curlR: 0.5, shift, twist };
    let out: Pose = rest;
    let finger = false;
    if (talk.line === 0) {
      if (p < 0.5) {
        // "Working hard...": the hand turned over at the state of the place
        out = { ...rest, handR: V(0.3, 1.13 + 0.02 * beat, -0.33), palmR: V(-0.25, 0.95, -0.1).normalize(), thumbR: V(0.8, 0.2, -0.5).normalize(), curlR: 0.18, twist: twist - 0.12 };
      } else if (w.lineT < 4.2) {
        // "...huh, Ravi?": and a finger at him
        const k = Math.min(1, (p - 0.5) * 5);
        out = { ...rest, handR: V(0.17, 1.2 + 0.03 * k, -0.34 - 0.14 * k), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0), curlR: 0.8, shift: shift.clone().add(V(0, 0, -0.03)) };
        finger = true;
      }
    } else if (talk.line === 1) {
      if (p < 0.6) {
        // Looks at the gun; the hand up, only half joking
        const down = p < 0.34 || (p > 0.44 && p < 0.52);
        if (down) at.y -= 0.42;
        out = p < 0.2
          ? { ...rest, ...this.cup(-0.2, 1.16, -0.2), handR: V(0.25, 1.27, -0.31), palmR: V(0, 0.15, -1).normalize(), thumbR: V(-1, 0.3, 0).normalize(), curlR: 0.1, shift: shift.clone().add(V(0, 0, 0.05)), lean: 0.03 }
          : { ...rest, handR: V(0.2, 1.08 + 0.025 * beat, -0.4), palmR: V(-0.45, -0.85, 0).normalize(), thumbR: V(-0.3, 0.3, -0.9).normalize(), curlR: 0.3, twist: twist - 0.06 };
      } else {
        // Laughs at his own joke, waves it off
        const go = THREE.MathUtils.smoothstep(p, 0.6, 0.72);
        const ha = go * Math.max(0, 1 - Math.max(0, w.lineT - 6) * 0.8) * Math.abs(Math.sin(t * 8.5));
        out = { ...rest, ...this.cup(-0.17, 1.06 + 0.012 * ha, -0.24), handR: V(0.27 + 0.09 * Math.sin(t * 6.5) * go, 1.24, -0.32), palmR: V(-0.2, -0.1, -1).normalize(), thumbR: V(-1, 0.25, 0).normalize(), curlR: 0.14, shift: shift.clone().add(V(0, 0.016 * ha, 0.02)), lean: 0.05 * go };
        at.y += 0.12 * go;
      }
    } else if (p < 0.13) {
      // "What brings you here?"
      out = { ...rest, handR: V(0.31, 1.15, -0.3), palmR: V(-0.15, 1, 0).normalize(), thumbR: V(0.85, 0.1, -0.5).normalize(), curlR: 0.15 };
    } else if (p < 0.27) {
      // "Is it the boss?": a thumb back over his shoulder at the offices
      out = { ...rest, handR: V(0.33, 1.33 + 0.02 * beat, -0.06), palmR: V(-0.5, 0, 0.85).normalize(), thumbR: V(0.45, 0.35, 0.8).normalize(), elbowR: V(0.9, -0.9, -0.2), curlR: 0.85, twist: twist - 0.14 };
    } else if (p < 0.55) {
      // Leans in with it, the hand up to the side of his mouth, a look either way
      const look = p > 0.33 && p < 0.4;
      if (look) at.add(V(0, 0, 1.6));
      out = { ...rest, handR: V(0.13, 1.47, -0.2), palmR: V(-0.75, 0, 0.65).normalize(), thumbR: V(-0.1, 1, 0.1).normalize(), elbowR: V(0.75, -1, 0.1), curlR: 0.12, shift: shift.clone().add(V(0, -0.015, -0.07)), lean: -0.12, twist: 0.05 };
    } else if (p < 0.82) {
      // "...what his assistants have been saying": the hand going round with it
      out = { ...rest, handR: V(0.24 + 0.05 * Math.cos(t * 4.6), 1.14 + 0.04 * Math.sin(t * 4.6), -0.36), palmR: V(-0.6, 0.75, 0).normalize(), thumbR: V(0.35, 0.5, -0.8).normalize(), curlR: 0.3, shift: shift.clone().add(V(0, 0, -0.03)), lean: -0.06 };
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
      return { ...this.cup(-0.2, 1.12 + j, -0.24), handR: V(0.2, 1.3 + j, -0.36), palmR: V(0, 0.1, -1).normalize(), thumbR: V(-1, 0.3, 0).normalize(), curlR: 0.12, shift: V(0, -0.03, 0.05), lean: 0.06 };
    }
    return { ...this.cup(-0.18, 1.1, -0.24), handR: V(0.22, 1.12, -0.26), palmR: V(-0.6, -0.8, 0).normalize(), thumbR: V(-0.6, 0.4, -0.7).normalize(), curlR: 0.25, shift: V(0, 0.01, 0.01), twist: -0.16 };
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
