import * as THREE from 'three';
import type { AudioManager } from './AudioManager';
import { CameraFX } from './CameraFX';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { MEET, MeleeV3Arms, MOVES, QUICK, mirrorMove, type V3Move } from '../entities/MeleeV3Arms';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const smooth = (x: number): number => THREE.MathUtils.smoothstep(x, 0, 1);

/** How far he can be gone for (m, flat), and how far off the line of sight (rad). */
const REACH = 2.4;
const CONE = THREE.MathUtils.degToRad(50);
/** On him (his body frame: −Z his front): the middle of his head; the point of his chin; the middle of him, what a tuck turns about. */
const HEAD = V(0, 1.585, 0);
const CHIN = V(0, 1.47, -0.1);
const CORE = V(0, 1.02, -0.12);
/** The middle of his chest, where a boot lands. */
const CHEST = V(0, 1.28, -0.14);
/**
 * How the second blow throws him (m/s): the way it was going, up, and on
 * away from Ravi; and the tumble (rad/s). A few metres, not the length of
 * the hall.
 */
type Blow = 'hook' | 'haymaker' | 'kick' | 'uppercut';
const THROW: Record<Blow, { go: number; up: number; on: number; spin: number }> = {
  // (a hook sends him off to the side and back, on a slant: straight out sideways he was out of the picture in a blink)
  hook: { go: 5.3, up: 3.2, on: 6.9, spin: 5.5 },
  // (the big one off the back hand: further, a little wider, and turning over faster)
  haymaker: { go: 6.2, up: 3.4, on: 7.4, spin: 7 },
  kick: { go: 9.5, up: 2.8, on: 0, spin: 2.5 },
  // (the way it goes is up: and on away from Ravi, over backwards)
  uppercut: { go: 6.3, up: 0, on: 7, spin: 6 }
};

/** The view opened out as Ravi closes for the second blow (deg); and thrown wide when a blow lands: the first, the second. */
const WIDEN_IN = 14;
const WIDEN_POP = 9;
const WIDEN_HIT = 24;

/** What melee V3 needs of the level it's in (QuickMelee makes one of these out of any scene). */
export interface V3Host {
  player: FPSPlayer;
  audio: AudioManager;
  colliders(): Collider[];
  /** The men on their feet he might hit: not the staff, not a boss who can't be hit. */
  free(): Enemy[];
  /** Can he be taken off his feet and carried about? If not (the General; a man on a rope, at a mounted gun, on his knees) he's just hit where he is. */
  carries(e: Enemy): boolean;
  /** A wall (or anything a fist won't go through) between two places on the floor. */
  walled(a: THREE.Vector3, b: THREE.Vector3): boolean;
  /** Kill him (no bullet wound: a fist), the level's way. */
  kill(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string, impulse: number): void;
  /** One he can't pick up, hit where he stands. */
  jab(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string): void;
  /** Ravi has him: whatever he was in the middle of, he isn't now. */
  grabbed(e: Enemy): void;
  spatter(point: THREE.Vector3, dir: THREE.Vector3, big: boolean): void;
  /** The wall that way, if there's one within `far`: where, and which way it faces. */
  surface(from: THREE.Vector3, dir: THREE.Vector3, far: number): { point: THREE.Vector3; normal: THREE.Vector3 } | null;
  /** Blood thrown out off a wall he's hit; and the mark left on it. */
  splat(at: THREE.Vector3, normal: THREE.Vector3, along: THREE.Vector3): void;
  teeth(at: THREE.Vector3, dir: THREE.Vector3): void;
  hitStop(scale: number, ms: number): void;
  shake(k: number): void;
}

interface Flyer {
  e: Enemy;
  t: number;
  wall: boolean;
  hit: Set<Enemy>;
}

/**
 * MELEE V3: the quick attack (H), in every level. Ravi steps in and uppercuts
 * a man off his feet (or hooks him into a flip); while he's up there he goes
 * along with Ravi — walk, run, turn, he hangs in front of him — and before he
 * comes down the second blow sends him off the way it was thrown: a hook or a
 * haymaker off to the side and back, or a front kick straight on. A few
 * metres, tumbling, and anyone he meets goes down with him; if he reaches a
 * wall he leaves a mark on it.
 *
 * Somebody who can't be picked up (the General) takes the one punch where he
 * stands. Nobody in reach: just the uppercut, at the air.
 */
export class MeleeV3 {
  readonly arms: MeleeV3Arms;
  private victim: Enemy | null = null;
  private from = { p: V(), yaw: 0 };
  /** One who can't be picked up: hit where he is. */
  private jabbed: Enemy | null = null;
  private lunge = 0;
  private popped = false;
  private flying = false;
  private swished = false;
  private struck = false;
  private lastMove = -1;
  /** From where his head hangs to the middle of it, in his body's frame (measured as he's picked). */
  private headC = V();
  /** Where the head was put last frame, and how fast it's been going (world): what he takes with him. */
  private prevHead = V();
  private headVel = V();
  /** Where his head really was as he went up, against where the move wants it: faded out. */
  private residual = V();
  private flyers: Flyer[] = [];
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private eye = V();
  /** The view thrown wide by a blow: how far (deg), from when (wall clock, ms), held how long and let back how fast. */
  private snap = { deg: 0, at: 0, hold: 0, back: 1 };

  constructor(private h: V3Host) {
    this.arms = new MeleeV3Arms(h.player.camera);
  }

  get busy(): boolean {
    return this.arms.busy;
  }

  /** The man he's got, till the second blow. */
  get held(): Enemy | null {
    return this.victim;
  }

  /**
   * How much wider the view is than it would be (deg): opening out as Ravi
   * closes on him for the second blow, so he doesn't rush up the lens, and
   * thrown out wider again the instant a blow lands, held there through the
   * hit stop, then let back.
   */
  get widen(): number {
    let w = 0;
    const m = this.arms.current;
    const S = m?.stepIn;
    if (m && S && this.victim && !m.quick) {
      const t = this.arms.time;
      if (t > S[0] && t < m.tHit) w = smooth((t - S[0]) / (m.tHit - S[0])) * WIDEN_IN;
    }
    const s = (performance.now() - this.snap.at) / 1000;
    if (this.snap.deg > 0 && s >= 0) w = Math.max(w, this.snap.deg * (s < this.snap.hold ? 1 : Math.exp(-(s - this.snap.hold) * this.snap.back)));
    return w;
  }

  /** The move under way, for the tests. */
  get move(): V3Move | null {
    return this.arms.current;
  }

  /** H: who, and how. */
  start(): boolean {
    if (this.arms.busy) return false;
    return this.startOn(this.pick(REACH));
  }

  /** The same, on a man of the level's choosing (whoever has just been shoved off him), or at the air. */
  startOn(target: Enemy | null): boolean {
    if (this.arms.busy) return false;
    let m: V3Move;
    if (target && this.h.carries(target)) {
      let i = Math.floor(Math.random() * MOVES.length);
      if (i === this.lastMove) i = (i + 1 + Math.floor(Math.random() * (MOVES.length - 1))) % MOVES.length;
      this.lastMove = i;
      m = MOVES[i];
    } else m = QUICK[Math.floor(Math.random() * QUICK.length)];
    if (Math.random() < 0.5) m = mirrorMove(m);
    return this.play(m, target);
  }

  /** Play one move (on him, or at the air): the tests pick theirs. */
  play(m: V3Move, target: Enemy | null): boolean {
    if (this.arms.busy) return false;
    this.arms.play(m);
    this.popped = false;
    this.flying = false;
    this.swished = false;
    this.struck = false;
    this.victim = m.quick ? null : target;
    this.jabbed = m.quick ? target : null;
    this.lunge = 0;
    const p = this.h.player;
    if (this.jabbed) {
      const d = Math.hypot(this.jabbed.position.x - p.position.x, this.jabbed.position.z - p.position.z);
      this.lunge = clamp((d - 0.95) * 0.8, 0, 1.0);
    }
    if (this.victim) {
      const e = this.victim;
      this.h.grabbed(e);
      e.hold = { pose: null, walk: 0, run: false };
      this.from.p.copy(e.position);
      this.from.yaw = e.yaw;
      e.root.updateMatrixWorld(true);
      this.headC.copy(HEAD).sub(e.root.worldToLocal(e.headWorld()));
      // A step in to meet him: a far one is half gone for, half dragged in
      const d = Math.hypot(e.position.x - p.position.x, e.position.z - p.position.z);
      this.lunge = clamp((d - (m.meet?.[1] ?? MEET)) * 0.6, 0, 1.0);
    }
    this.h.audio.punchSwish();
    return true;
  }

  /** Test hook: a move by name ('hook', 'haymaker-m', 'kick', 'uppercut'…) on the nearest man in reach. */
  playNamed(name: string): boolean {
    return this.playOn(name, this.pick(REACH));
  }

  /** A move by name, on a man the level names. */
  playOn(name: string, target: Enemy | null): boolean {
    const all = [...MOVES, ...QUICK];
    const m = all.find((x) => x.name === name) ?? all.map(mirrorMove).find((x) => x.name === name);
    return !!m && this.play(m, m.quick ? null : target);
  }

  /** Anyone it had let go of, and the arms put away (Ravi's down, a cutscene has him, the scene's left). */
  abort(): void {
    const e = this.victim;
    this.victim = null;
    this.jabbed = null;
    if (e?.alive) this.letGo(e);
    this.arms.stop();
  }

  /** Gone for good (the scene has). */
  dispose(): void {
    this.reset();
    this.arms.root.removeFromParent();
  }

  reset(): void {
    this.abort();
    this.flyers = [];
  }

  /**
   * Before the player moves: the clock (scaled — a hit-stop holds it), and
   * the step in to meet him.
   */
  step(dt: number): void {
    if (!this.arms.busy) return;
    const t0 = this.arms.time;
    this.arms.advance(dt);
    const m = this.arms.current;
    if (!m || (!this.victim && !this.jabbed)) return;
    const t1 = this.arms.time;
    const p = this.h.player;
    const f = p.forwardDir();
    // In to the uppercut
    if (this.lunge > 0 && t0 < m.tPop) {
      const k = (Math.min(t1, m.tPop) - t0) / m.tPop;
      p.shove(f.x * this.lunge * k, f.z * this.lunge * k, this.h.colliders());
    }
    // The dash in to the second blow, while he hangs there (eased as his drift in is)
    const S = m.stepIn;
    if (S && this.victim && this.popped && t0 < S[1] && t1 > S[0]) {
      const k = smooth(clamp((t1 - S[0]) / (S[1] - S[0]), 0, 1)) - smooth(clamp((t0 - S[0]) / (S[1] - S[0]), 0, 1));
      p.shove(f.x * S[2] * k, f.z * S[2] * k, this.h.colliders());
    }
  }

  /** Once the camera is where it's drawn: the view turned, the arms laid, him where he's going, the blows. */
  pose(dt: number): void {
    this.updateFlyers(dt);
    const m = this.arms.current;
    if (!m) {
      if (this.victim) this.abort();
      return;
    }
    const p = this.h.player;
    const cam = p.camera;
    // The body turning into it, leaning back to watch him go up: the view goes with it
    cam.rotation.x += this.arms.camPitch;
    cam.rotation.y += this.arms.camYaw;
    cam.rotation.z += this.arms.camRoll;
    cam.updateMatrixWorld(true);
    cam.getWorldPosition(this.eye);
    // The hold frame: his heading, tipped a little as he looks, and the lean back
    this.e.set(clamp(p.pitch, -0.55, 0.55) * 0.4 + this.arms.camPitch, p.yaw, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    this.arms.pose(this.q);

    const t = this.arms.time;
    if (this.victim && !this.victim.alive) this.victim = null;
    if (this.victim && t < m.tHit) this.place(this.victim, m, t, dt);

    if (!this.popped && t >= m.tPop) {
      this.popped = true;
      this.pop(m);
    }
    if (m.quick) return;
    if (!this.swished && t >= m.tWind) {
      this.swished = true;
      this.h.audio.kickWhoosh();
      if (m.blow === 'kick') this.h.audio.effortGrunt(0.8);
    }
    if (!this.struck && t >= m.tHit) {
      this.struck = true;
      this.strike(m);
    }
  }

  // ------------------------------------------------------------- him

  private pick(reach: number): Enemy | null {
    const p = this.h.player;
    const fwd = p.forwardDir();
    let best: Enemy | null = null;
    let bestScore = Infinity;
    for (const e of this.h.free()) {
      if (!e.alive || e.beingExecuted || !e.root.visible) continue;
      const to = e.position.clone().sub(p.position);
      if (Math.abs(to.y) > 1.4) continue;
      to.y = 0;
      const d = to.length();
      if (d > reach) continue;
      const ang = d > 0.25 ? Math.acos(clamp(to.normalize().dot(fwd), -1, 1)) : 0;
      if (ang > CONE || this.h.walled(p.position, e.position)) continue;
      // Nearest, and the one he's looking at
      const score = d + ang * 1.6;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /** The middle of his head now, in his body's frame (as his body was last posed). */
  private headLocal(e: Enemy, out: THREE.Vector3): THREE.Vector3 {
    return e.root.worldToLocal(e.headWorld(out)).add(this.headC);
  }

  /**
   * Where he is: stepped in to (or dragged in to) the uppercut; then up in
   * the air in front of Ravi, going where he goes.
   */
  private place(e: Enemy, m: V3Move, t: number, dt: number): void {
    const p = this.h.player;
    const face = p.yaw + Math.PI;
    if (t < m.tPop) {
      const k = smooth(t / m.tPop);
      const fwd = p.forwardDir();
      const [mx, mz] = m.meet ?? [0, MEET];
      const meet = V(this.eye.x + fwd.x * mz - fwd.z * mx, this.from.p.y, this.eye.z + fwd.z * mz + fwd.x * mx);
      e.position.lerpVectors(this.from.p, meet, k);
      let dy = face - this.from.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      e.yaw = this.from.yaw + dy * k;
      e.root.rotation.set(0, e.yaw, 0, 'YXZ');
      e.hold!.walk = 0;
      if (k > 0.5) this.keepIn(e, e.position);
      return;
    }
    // Up: his head (or the middle of him) where the move has it, in Ravi's frame — so wherever Ravi goes, he goes
    const want = V();
    const f = this.arms.flyAt(t, want);
    want.applyQuaternion(this.q).add(this.eye);
    // (that point, in his body's frame, as he was last posed — and where it is now, before he's moved)
    const local = m.fly.pivot === 'core' ? CORE.clone() : this.headLocal(e, V());
    const now = local.clone().applyMatrix4(e.root.matrixWorld);
    if (!this.flying) {
      this.flying = true;
      this.residual.copy(now).sub(want);
      this.prevHead.copy(now);
      this.headVel.set(0, 0, 0);
    }
    want.addScaledVector(this.residual, 1 - smooth((t - m.tPop) / 0.12));
    if (dt > 0) {
      this.headVel.lerp(want.clone().sub(this.prevHead).divideScalar(dt), Math.min(1, dt * 12));
      this.prevHead.copy(want);
    }
    e.yaw = face;
    // (twisted round on himself, tipped back, and turned over sideways about his own front-to-back line)
    e.root.rotation.set(f.tilt, face + f.turn, f.roll, 'YXZ');
    e.position.copy(want).sub(local.applyEuler(e.root.rotation));
    this.keepIn(e, want);
    this.airborne(e, t - m.tPop, f.tuck, m.first === 'side' ? m.openSide : 0);
    // Run into somebody with him: they go down
    if (Math.hypot(this.headVel.x, this.headVel.z) > 5.5) this.sweep(e, this.headVel);
  }

  /**
   * On this side of the walls, and over the floor: the middle of him (`mid`,
   * world) taken no further out from Ravi than there's room for, and the
   * whole of him moved by as much.
   */
  private keepIn(e: Enemy, mid: THREE.Vector3): void {
    const p = this.h.player.position;
    e.position.y = Math.max(p.y, e.position.y);
    const dx = mid.x - p.x;
    const dz = mid.z - p.z;
    const R = 0.3;
    const y0 = p.y + 0.95;
    const y1 = p.y + 1.8;
    let k = 1;
    for (const c of this.h.colliders()) {
      if (c.disabled) continue;
      const b = c.box;
      if (b.max.y < y0 || b.min.y > y1) continue;
      if (b.min.x - R > Math.max(p.x, mid.x) || b.max.x + R < Math.min(p.x, mid.x)) continue;
      if (b.min.z - R > Math.max(p.z, mid.z) || b.max.z + R < Math.min(p.z, mid.z)) continue;
      // Where the line out to him goes into the box (grown by his half-width)
      let t0 = 0;
      let t1 = 1;
      let miss = false;
      for (const [o, d, lo, hi] of [
        [p.x, dx, b.min.x - R, b.max.x + R],
        [p.z, dz, b.min.z - R, b.max.z + R]
      ]) {
        if (Math.abs(d) < 1e-6) {
          if (o < lo || o > hi) miss = true;
          continue;
        }
        const a = (lo - o) / d;
        const z = (hi - o) / d;
        t0 = Math.max(t0, Math.min(a, z));
        t1 = Math.min(t1, Math.max(a, z));
      }
      if (miss || t0 > t1) continue;
      k = Math.min(k, t0);
    }
    if (k >= 1) return;
    // (never right on top of Ravi: a hand's breadth into the wall behind him instead)
    const d = Math.hypot(dx, dz);
    k = Math.max(k, Math.min(1, 0.42 / Math.max(0.01, d)));
    e.position.x -= dx * (1 - k);
    e.position.z -= dz * (1 - k);
  }

  /**
   * Knocked up off his feet: his head snapped back (or sideways, by a side
   * punch: `aside` the way it went), his arms thrown up, his legs going —
   * or, `tuck` of the way, curled up round his knees as he goes over.
   */
  private airborne(e: Enemy, s: number, tuck: number, aside: number): void {
    const snap = Math.exp(-s * 7);
    const w = (a: number, f: number) => Math.sin(s * f + a) * 0.04 * (1 - tuck);
    const k = tuck;
    const mix = (a: THREE.Vector3, b: THREE.Vector3) => a.lerp(b, k);
    // (the legs: kicking, or still and drawn up)
    const curled = k > 0.5;
    // (a hook rolls his head over the way it went: + about his own Z takes the top of it to Ravi's right)
    const back = aside ? 0.1 : 0.15 + 0.55 * snap;
    const hold = e.hold!;
    hold.walk = curled ? 0 : 1;
    hold.run = !curled;
    e.pose = hold.pose = {
      // (tucked: arms wrapped round his shins)
      handR: mix(V(0.3 + w(0, 9), 1.56 + 0.12 * snap + w(1, 11), 0.06 + 0.08 * snap), V(0.12, 0.84, -0.4)),
      handL: mix(V(-0.32 + w(2, 10), 1.52 + 0.14 * snap + w(3, 8), 0.1 + 0.08 * snap), V(-0.12, 0.82, -0.4)),
      curl: 0.25 + 0.6 * k,
      elbow: mix(V(1, -0.2, 0.4), V(1, -0.5, 0.1)),
      head: new THREE.Euler(
        THREE.MathUtils.lerp(back + Math.sin(s * 9) * 0.05, -0.45, k),
        Math.sin(s * 6) * 0.12 * (1 - k),
        (aside * 0.6 * snap + Math.sin(s * 5) * 0.08) * (1 - k)
      ),
      lean: THREE.MathUtils.lerp(0.03 + (aside ? 0.05 : 0.22) * snap, -0.38, k),
      // (past 1: the knees right up to his chest, the heels to his seat)
      liftL: k * 1.45,
      liftR: k * 1.4
    };
  }

  private letGo(e: Enemy): void {
    e.hold = null;
    e.pose = null;
    e.slingWeapon(false);
    e.setWalk(0);
    e.setRun(false);
    e.root.rotation.set(0, e.yaw, 0, 'XYZ');
    e.position.y = Math.min(this.from.p.y, this.h.player.position.y);
  }

  // ------------------------------------------------------------- the blows

  /** The first blow lands: his head goes back (or sideways), he's off his feet. (At the air: nothing.) */
  private pop(m: V3Move): void {
    if (m.quick) {
      this.jab(m);
      return;
    }
    const e = this.victim;
    if (!e) return;
    const { audio } = this.h;
    e.flinch(1);
    // (his rifle onto his back: it isn't swung up at Ravi with his arms)
    e.slingWeapon(true);
    audio.punchImpact(true);
    audio.enemyGrunt('oof');
    if (m.first === 'side') audio.kickImpact();
    this.h.shake(m.first === 'side' ? 0.65 : 0.55);
    CameraFX.kick('quad');
    this.h.hitStop(0.05, m.first === 'side' ? 85 : 75);
    // The view thrown out
    this.snap = { deg: WIDEN_POP, at: performance.now(), hold: 0.07, back: 7 };
  }

  /** The one punch, on somebody who stays where he is. */
  private jab(m: V3Move): void {
    const e = this.jabbed;
    this.jabbed = null;
    const p = this.h.player;
    if (!e?.alive || Math.hypot(e.position.x - p.position.x, e.position.z - p.position.z) > REACH) return;
    const fwd = p.forwardDir();
    const right = V(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const side = m.first === 'side';
    const dir = fwd.clone().multiplyScalar(side ? 0.5 : 0.7).addScaledVector(right, side ? m.openSide : 0).add(V(0, side ? 0.15 : 0.7, 0)).normalize();
    const at = e.headWorld().addScaledVector(fwd, -0.1);
    // (up at a giant's ribs, not his chin: as high as a fist goes)
    at.y = Math.min(at.y, this.eye.y + 0.1);
    this.h.jab(e, at, dir, at.y < e.headWorld().y - 0.25 ? 'torso' : 'head');
    this.h.audio.punchImpact(true);
    this.h.spatter(at, dir, false);
    this.h.shake(0.6);
    CameraFX.kick('quad');
    this.h.hitStop(0.05, 80);
    this.snap = { deg: WIDEN_POP, at: performance.now(), hold: 0.07, back: 7 };
  }

  private strike(m: V3Move): void {
    const e = this.victim;
    this.victim = null;
    if (!e || !e.alive || m.blow === 'none') return;
    this.launch(e, m);
  }

  /** The second blow: dead, and sent off the way it was going, turning over. */
  private launch(e: Enemy, m: V3Move): void {
    const { audio } = this.h;
    const p = this.h.player;
    const kick = m.blow === 'kick';
    const upper = m.blow === 'uppercut';
    const fwd = p.forwardDir();
    const right = V(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    // The way it was going: out to the side, straight on, or up
    const go = kick ? fwd.clone() : upper ? V(0, 1, 0) : right.clone().multiplyScalar(m.side);
    e.root.updateMatrixWorld(true);
    const head = this.headLocal(e, V()).applyMatrix4(e.root.matrixWorld);
    const chest = CHEST.clone().applyMatrix4(e.root.matrixWorld);
    // Where it lands: the side of his head the fist came from, his chest, or his chin
    const at = kick ? chest : upper ? CHIN.clone().applyMatrix4(e.root.matrixWorld) : head.clone().addScaledVector(go, -0.1);
    const T = THROW[m.blow as Blow];
    // Which way he goes over the floor: out to the side and back, for a hook
    const away = kick || upper ? fwd.clone() : go.clone().multiplyScalar(T.go).addScaledVector(fwd, T.on).normalize();
    const dir = upper ? fwd.clone().multiplyScalar(0.35).add(go).normalize() : (kick ? go.clone() : away.clone()).add(V(0, 0.25, 0)).normalize();
    e.ragdollFromPose = true;
    e.ragdollKeepBends = true;
    this.h.kill(e, at, dir, kick ? 'torso' : 'head', 1.5);
    if (e.alive) {
      this.letGo(e);
      return;
    }
    e.hold = null;
    e.unleash(1.3, 15);
    // What he had from going along with Ravi, too
    const carried = V(this.headVel.x, 0, this.headVel.z);
    if (carried.length() > 6) carried.setLength(6);
    const v = go.clone().multiplyScalar(T.go).addScaledVector(fwd, T.on).add(V(0, T.up, 0)).addScaledVector(carried, 0.6);
    // Over the way he goes, the top of him first (a hook: sideways and back); over backwards off an uppercut; a boot in the chest folds him round it instead
    const w = kick || upper ? right.clone().multiplyScalar(-T.spin) : V(0, 1, 0).cross(away).multiplyScalar(T.spin);
    const torso = e.ragdollPart('torso');
    const c = torso ? V(torso.position.x, torso.position.y, torso.position.z) : chest;
    for (const [name, b] of e.ragdollParts()) {
      const r = V(b.position.x - c.x, b.position.y - c.y, b.position.z - c.z);
      const spin = w.clone().cross(r);
      // (folded: the middle of him goes first, the head and legs after it)
      const k = kick ? (name.startsWith('torso') || name.startsWith('pelvis') ? 1.08 : name.startsWith('head') || name.startsWith('arm') || name.startsWith('fore') ? 0.82 : 0.88) : 1;
      b.wakeUp();
      b.velocity.set(v.x * k + spin.x, v.y + spin.y, v.z * k + spin.z);
      b.angularVelocity.set(w.x, w.y, w.z);
    }
    this.flyers.push({ e, t: 0, wall: false, hit: new Set([e]) });
    // Felt
    audio.punchImpact(true);
    audio.kickImpact();
    if (kick) {
      audio.bodyThud(0);
      // (the wind knocked out of him: out of his mouth, ahead, away from the lens)
      this.h.spatter(head.clone().addScaledVector(go, 0.15), dir, false);
    } else {
      // Out of the far side of his face, away from the lens: blood, and something white that was his teeth
      audio.neckCrack();
      // (an uppercut throws it up past the top of his head: well out ahead of Ravi, who may be walking on into it)
      const out = at.clone().addScaledVector(go, upper ? 0.3 : 0.22).addScaledVector(fwd, upper ? 0.5 : 0.3);
      this.h.teeth(out, dir);
      this.h.spatter(out, dir, false);
    }
    this.h.shake(kick ? 0.85 : 1);
    CameraFX.kick('quad');
    CameraFX.kick('quad');
    this.h.hitStop(0.04, kick ? 115 : 125);
    // The view thrown wide: held while the world's stopped, then let back as he goes
    this.snap = { deg: WIDEN_HIT, at: performance.now(), hold: 0.14, back: 5 };
  }

  /** Taken through the others while he's up: they're knocked flat. */
  private sweep(held: Enemy, v: THREE.Vector3): void {
    const mid = V(0, 1.0, 0).applyMatrix4(held.root.matrixWorld);
    for (const o of this.h.free()) {
      if (o === held || !o.alive || o.beingExecuted || !this.h.carries(o)) continue;
      const oc = o.position.clone().add(V(0, 1.0, 0));
      if (oc.distanceTo(mid) > 1.0) continue;
      this.bowl(o, oc, v, 0.5);
      held.flinch(1);
    }
  }

  private bowl(o: Enemy, oc: THREE.Vector3, v: THREE.Vector3, k: number): void {
    const d = v.clone().setY(0.3).normalize();
    o.ragdollFromPose = false;
    this.h.kill(o, oc, d, 'torso', 1.6);
    if (o.alive) return;
    o.unleash(1, 12);
    o.launch(V(v.x * k, 2 + Math.abs(v.y) * 0.2, v.z * k));
    this.h.spatter(oc, d, true);
    this.h.audio.bodyThud(oc.distanceTo(this.h.player.position));
    this.h.audio.punchImpact(true);
    this.h.shake(0.35);
  }

  // ------------------------------------------------------------- in the air

  private updateFlyers(dt: number): void {
    const pp = this.h.player.position;
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      f.t += dt;
      const torso = f.e.ragdollPart('torso');
      if (!torso || f.t > 1.4) {
        this.flyers.splice(i, 1);
        continue;
      }
      const at = V(torso.position.x, torso.position.y, torso.position.z);
      const v = V(torso.velocity.x, torso.velocity.y, torso.velocity.z);
      const speed = v.length();
      // Into the others on the way: they go down with him
      if (speed > 3.5)
        for (const o of this.h.free()) {
          if (f.hit.has(o) || !o.alive || o.beingExecuted || !this.h.carries(o)) continue;
          const oc = o.position.clone().add(V(0, 1.0, 0));
          if (oc.distanceTo(at) > 0.95) continue;
          f.hit.add(o);
          this.bowl(o, oc, v, 0.6);
          // (he loses some of it on them)
          for (const [, rb] of f.e.ragdollParts()) rb.velocity.scale(0.75, rb.velocity);
        }
      // A wall: he leaves a mark on it
      if (!f.wall && speed > 4 && this.nearWall(at)) {
        const hit = this.h.surface(at, V(v.x, 0, v.z).normalize(), 0.75);
        if (hit && Math.abs(hit.normal.y) < 0.5) {
          f.wall = true;
          const on = hit.point;
          const tang = v.clone().addScaledVector(hit.normal, -v.dot(hit.normal));
          this.h.splat(on, hit.normal, tang);
          this.h.audio.bodyThud(on.distanceTo(pp));
          this.h.audio.punchImpact(true);
          this.h.shake(clamp(0.5 - on.distanceTo(pp) * 0.02, 0.1, 0.5));
        }
      }
    }
  }

  /** Something solid within reach of him (the cheap test, before anything's cast). */
  private nearWall(at: THREE.Vector3): boolean {
    for (const c of this.h.colliders()) if (!c.disabled && at.y > c.box.min.y && at.y < c.box.max.y && c.box.distanceToPoint(at) < 0.6) return true;
    return false;
  }
}
