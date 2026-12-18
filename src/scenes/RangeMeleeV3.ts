import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import { CameraFX } from '../core/CameraFX';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { MeleeV3Arms, MOVES, QUICK, mirrorMove, type V3Move } from '../entities/MeleeV3Arms';
import type { BloodDecalSystem } from '../fx/BloodDecalSystem';
import type { ParticleManager } from '../fx/ParticleManager';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;

/** How far he can be taken from (m, flat), and how far off the line of sight (rad). */
const REACH = 2.7;
const CONE = THREE.MathUtils.degToRad(55);
/** The quick swipe, with no one in hand: as far as an arm and a step. */
const SWIPE_REACH = 1.8;
/** Where on him the hand(s) take hold (his body frame: −Z his front). */
const ANCHOR: Record<V3Move['hold'], THREE.Vector3> = {
  throat: V(0, 1.43, -0.07),
  collar: V(0, 1.3, -0.15)
};
const HEAD = V(0, 1.585, 0);
/** How the blow throws him: off to the side (m/s), up, and the cartwheel (rad/s). */
const THROW: Record<V3Move['blow'], { side: number; up: number; spin: number }> = {
  hook: { side: 16, up: 4.6, spin: 7.5 },
  backfist: { side: 15, up: 5.2, spin: 9 },
  hurl: { side: 17.5, up: 6, spin: 6 }
};

/** What melee V3 needs from the range. */
export interface V3Host {
  player: FPSPlayer;
  audio: AudioManager;
  particles: ParticleManager;
  decals: BloodDecalSystem;
  colliders(): Collider[];
  /** The standing dummies nothing else has hold of. */
  free(): Enemy[];
  /** Kill him (no bullet wound: a fist), the range's way. */
  kill(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string, impulse: number): void;
  spatter(point: THREE.Vector3, dir: THREE.Vector3, big: boolean): void;
  hitStop(scale: number, ms: number): void;
  shake(k: number): void;
  /** The hall: x ±halfW, z back..front. */
  bounds: { halfW: number; back: number; front: number };
}

interface Flyer {
  e: Enemy;
  t: number;
  wall: boolean;
  hit: Set<Enemy>;
}

/**
 * MELEE V3, the range's (H, with V on). Ravi takes a man by the throat (or
 * both fists in his shirt), hoists him off his feet and carries him out in
 * front — walking, running, turning as he likes — then swipes him off
 * sideways: a hook, the back of a fist, or both arms heaving him off. He
 * goes the length of the hall, cartwheeling, and takes anyone he meets with
 * him; if he reaches a wall he leaves himself on it.
 *
 * With nobody in reach the same swipe comes out quick and empty-handed, and
 * whoever walks into it goes the same way.
 */
export class RangeMeleeV3 {
  readonly arms: MeleeV3Arms;
  private victim: Enemy | null = null;
  private from = { p: V(), yaw: 0 };
  private lunge = 0;
  private grabbed = false;
  private swished = false;
  private strained = false;
  private struck = false;
  private lastMove = -1;
  private holdPrev = V();
  private holdVel = V();
  private tilt = { x: 0, z: 0 };
  private flyers: Flyer[] = [];
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  constructor(private h: V3Host) {
    this.arms = new MeleeV3Arms(h.player.camera);
  }

  get busy(): boolean {
    return this.arms.busy;
  }

  /** Has hold of him (the range leaves him alone: no turning to face Ravi). */
  owns(e: Enemy): boolean {
    return e === this.victim;
  }

  /** The move under way, for the tests. */
  get move(): V3Move | null {
    return this.arms.current;
  }

  /** H: who's to be taken, and how. */
  start(): boolean {
    if (this.arms.busy) return false;
    const target = this.pick(REACH);
    let m: V3Move;
    if (target) {
      let i = Math.floor(Math.random() * MOVES.length);
      if (i === this.lastMove) i = (i + 1 + Math.floor(Math.random() * (MOVES.length - 1))) % MOVES.length;
      this.lastMove = i;
      m = MOVES[i];
    } else m = QUICK[Math.floor(Math.random() * QUICK.length)];
    if (Math.random() < 0.5) m = mirrorMove(m);
    return this.play(m, target);
  }

  /** Play one move (on him, or on whoever's there): the tests pick theirs. */
  play(m: V3Move, target: Enemy | null): boolean {
    if (this.arms.busy) return false;
    this.arms.play(m);
    this.grabbed = false;
    this.swished = false;
    this.strained = false;
    this.struck = false;
    this.victim = m.quick ? null : target;
    this.lunge = 0;
    if (this.victim) {
      const e = this.victim;
      this.from.p.copy(e.position);
      this.from.yaw = e.yaw;
      // A step in to meet him: a far one is half come for, half dragged in
      const p = this.h.player;
      const d = Math.hypot(e.position.x - p.position.x, e.position.z - p.position.z);
      this.lunge = clamp((d - 0.85) * 0.55, 0, 1.1);
    }
    this.h.audio.punchSwish();
    return true;
  }

  /** Test hook: a move by name ('hook', 'backfist-m', 'hurl', 'hook-quick'…) on the nearest man in reach. */
  playNamed(name: string): boolean {
    const all = [...MOVES, ...QUICK];
    const m = all.find((x) => x.name === name) ?? all.map(mirrorMove).find((x) => x.name === name);
    return !!m && this.play(m, m.quick ? null : this.pick(REACH));
  }

  /** Anyone it had hold of let go of, and the arms put away (the range cleared, the scene left). */
  abort(): void {
    const e = this.victim;
    this.victim = null;
    if (e?.alive) this.letGo(e);
    this.arms.stop();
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
    if (!m || !this.victim || this.lunge <= 0 || t0 >= m.tGrab) return;
    const k = (Math.min(this.arms.time, m.tGrab) - t0) / m.tGrab;
    const p = this.h.player;
    const f = p.forwardDir();
    p.shove(f.x * this.lunge * k, f.z * this.lunge * k, this.h.colliders());
  }

  /** Once the camera is where it's drawn: the view turned, the arms laid, him with them, the blow. */
  pose(dt: number): void {
    this.updateFlyers(dt);
    const m = this.arms.current;
    if (!m) {
      if (this.victim) this.abort();
      return;
    }
    const p = this.h.player;
    const cam = p.camera;
    // The body turning into it: the view goes round with it
    cam.rotation.x += this.arms.camPitch;
    cam.rotation.y += this.arms.camYaw;
    cam.rotation.z += this.arms.camRoll;
    cam.updateMatrixWorld(true);
    // The hold frame: his heading, tipped half as far as he looks (and not past a point)
    this.e.set(clamp(p.pitch, -0.55, 0.55) * 0.5, p.yaw, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    this.arms.pose(this.q);

    const t = this.arms.time;
    const e = this.victim;
    if (e && !e.alive) this.victim = null;
    if (this.victim && t < m.tHit) this.carry(this.victim, m, t, dt);

    if (!this.grabbed && m.tGrab >= 0 && t >= m.tGrab && this.victim) {
      this.grabbed = true;
      this.pinch(this.victim);
    }
    if (!this.strained && this.grabbed && t >= m.tGrab + 0.2 && this.victim) {
      // Choking, off his feet
      this.strained = true;
      this.h.audio.enemyGrunt('strain');
    }
    if (!this.swished && t >= m.tWind) {
      this.swished = true;
      if (m.blow === 'hurl') this.h.audio.effortGrunt(1);
      this.h.audio.kickWhoosh();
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
      if (ang > CONE) continue;
      // Nearest, and the one he's looking at
      const score = d + ang * 1.6;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /** The hand closes on him: a jolt, the breath squeezed out of him, his feet start to go. */
  private pinch(e: Enemy): void {
    const { audio } = this.h;
    e.setWalk(1);
    e.setRun(true);
    e.flinch(1);
    audio.punchImpact(false);
    audio.enemyGrunt('oof');
    this.h.shake(0.3);
    this.h.hitStop(0.2, 45);
  }

  /** Where he is in the hand(s): taken in, held up, carried, swung. */
  private carry(e: Enemy, m: V3Move, t: number, dt: number): void {
    const hp = this.arms.holdPoint(V());
    if (!hp) return;
    const p = this.h.player;
    const yaw = p.yaw + Math.PI;
    // The hold's own speed: what he swings against
    if (t <= m.tGrab) this.holdVel.set(0, 0, 0);
    else if (dt > 0) this.holdVel.lerp(hp.clone().sub(this.holdPrev).divideScalar(Math.max(dt, 1e-3)), Math.min(1, dt * 14));
    if (dt > 0 || t <= m.tGrab) this.holdPrev.copy(hp);
    const fwd = p.forwardDir();
    const right = V(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const held = t >= m.tGrab;
    // Hanging from the hand: his legs trail behind as he's carried on, swing out as he's swung; kicking
    const kick = held ? Math.sin(t * 9.5) * 0.05 : 0;
    const wantX = held ? clamp(this.holdVel.dot(fwd) * 0.04, -0.4, 0.4) + kick : 0;
    const wantZ = held ? clamp(this.holdVel.dot(right) * 0.045, -0.5, 0.5) : 0;
    this.tilt.x += (wantX - this.tilt.x) * Math.min(1, dt * 9);
    this.tilt.z += (wantZ - this.tilt.z) * Math.min(1, dt * 9);
    const anchor = ANCHOR[m.hold];
    if (!held) {
      // Coming in: dragged off his feet towards the hand
      const k = THREE.MathUtils.smoothstep(t / m.tGrab, 0, 1);
      let dy = yaw - this.from.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      e.yaw = this.from.yaw + dy * k;
      e.root.rotation.set(0, e.yaw, 0, 'YXZ');
      const target = hp.clone().sub(anchor.clone().applyEuler(e.root.rotation));
      e.position.copy(this.from.p).lerp(target, k);
    } else {
      e.yaw = yaw;
      e.root.rotation.set(this.tilt.x, yaw, this.tilt.z, 'YXZ');
      e.position.copy(hp).sub(anchor.clone().applyEuler(e.root.rotation));
    }
    const b = this.h.bounds;
    e.position.x = clamp(e.position.x, -b.halfW + 0.45, b.halfW - 0.45);
    e.position.z = clamp(e.position.z, b.back + 0.45, b.front - 0.45);
    e.position.y = Math.max(0, e.position.y);
    this.struggle(e, m, t, held);
    // Swung (or run) into somebody: they go down
    if (held && this.holdVel.length() > 5.5) this.sweep(e, this.holdVel);
  }

  /** His hands on Ravi's wrist (or wrists), his head back, his legs going. */
  private struggle(e: Enemy, m: V3Move, t: number, held: boolean): void {
    const j = held ? 1 : 0.3;
    const w = (a: number, f: number) => Math.sin(t * f + a) * 0.02 * j;
    const throat = m.hold === 'throat';
    e.pose = {
      handR: throat ? V(0.055 + w(0, 11), 1.36 + w(1, 9), -0.2) : V(0.095 + w(0, 10), 1.24 + w(2, 8), -0.28),
      handL: throat ? V(-0.05 + w(2, 10), 1.31 + w(3, 12), -0.26) : V(-0.095 + w(1, 9), 1.24 + w(3, 11), -0.28),
      palmR: V(-1, 0, 0),
      thumbR: V(0, 1, 0),
      palmL: V(1, 0, 0),
      thumbL: V(0, 1, 0),
      curl: 0.85,
      elbow: V(1, -0.5, 0.3),
      head: throat
        ? new THREE.Euler(0.42 * j + Math.sin(t * 11) * 0.07 * j, Math.sin(t * 7) * 0.22 * j, Math.sin(t * 5) * 0.1 * j)
        : new THREE.Euler(0.12 * j, Math.sin(t * 6) * 0.3 * j, 0),
      lean: throat ? 0.06 : -0.08
    };
  }

  private letGo(e: Enemy): void {
    e.pose = null;
    e.setWalk(0);
    e.setRun(false);
    e.root.rotation.set(0, e.yaw, 0, 'XYZ');
    e.position.y = 0;
  }

  // ------------------------------------------------------------- the blow

  private strike(m: V3Move): void {
    const p = this.h.player;
    const fwd = p.forwardDir();
    const right = V(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const s = right.clone().multiplyScalar(m.side);
    if (m.quick) {
      // Empty-handed: whoever's in front of him, within an arm and a step
      const hit = this.pick(SWIPE_REACH);
      if (!hit) return;
      this.launch(hit, m, s, fwd, V(), 0.7);
      return;
    }
    const e = this.victim;
    this.victim = null;
    if (!e || !e.alive) return;
    this.launch(e, m, s, fwd, this.holdVel.clone(), 1);
  }

  /** The blow lands: dead, and thrown off sideways, turning over and over. */
  private launch(e: Enemy, m: V3Move, s: THREE.Vector3, fwd: THREE.Vector3, carried: THREE.Vector3, k: number): void {
    const { audio, particles } = this.h;
    const hurl = m.blow === 'hurl';
    e.root.updateMatrixWorld(true);
    const head = HEAD.clone().applyMatrix4(e.root.matrixWorld);
    const chest = V(0, 1.25, 0).applyMatrix4(e.root.matrixWorld);
    // Where it lands: the side of his head (the fist comes from the other side), or his chest
    const at = hurl ? chest : head.clone().addScaledVector(s, -0.1);
    const dir = s.clone().add(V(0, 0.25, 0)).normalize();
    e.ragdollFromPose = true;
    e.ragdollKeepBends = true;
    this.h.kill(e, at, dir, hurl ? 'torso' : 'head', 2.2);
    if (e.alive) return;
    const T = THROW[m.blow];
    e.unleash(1.7, 32);
    const v = s
      .clone()
      .multiplyScalar(T.side * k)
      .addScaledVector(fwd, 4.5 * k)
      .add(V(0, T.up * k, 0))
      .addScaledVector(carried, 0.35);
    // Head over heels, sideways: the top of him going the way he's thrown
    const w = fwd.clone().multiplyScalar(T.spin * Math.sign(s.dot(V(Math.cos(this.h.player.yaw), 0, -Math.sin(this.h.player.yaw)))) * k);
    const torso = e.ragdollPart('torso');
    const c = torso ? V(torso.position.x, torso.position.y, torso.position.z) : chest;
    for (const [, b] of e.ragdollParts()) {
      const r = V(b.position.x - c.x, b.position.y - c.y, b.position.z - c.z);
      const spin = w.clone().cross(r);
      b.wakeUp();
      b.velocity.set(v.x + spin.x, v.y + spin.y, v.z + spin.z);
      b.angularVelocity.set(w.x, w.y, w.z);
    }
    this.flyers.push({ e, t: 0, wall: false, hit: new Set([e]) });
    // Felt
    audio.punchImpact(true);
    audio.kickImpact();
    if (hurl) audio.bodyThud(0);
    else {
      // Out of the far side of his face, away from the lens: blood, and something white that was his teeth
      audio.neckCrack();
      const out = at.clone().addScaledVector(s, 0.22).addScaledVector(fwd, 0.2);
      particles.concreteChips(out, dir, 0xefe8d4);
      this.h.spatter(out, dir, false);
    }
    this.h.shake(hurl ? 0.8 : 1);
    CameraFX.kick('quad');
    CameraFX.kick('quad');
    this.h.hitStop(0.04, hurl ? 105 : 135);
  }

  /** Swung through the others while he's still held: they're knocked flat. */
  private sweep(held: Enemy, v: THREE.Vector3): void {
    const mid = V(0, 1.0, 0).applyMatrix4(held.root.matrixWorld);
    for (const o of this.h.free()) {
      if (o === held || !o.alive || o.beingExecuted) continue;
      const oc = o.position.clone().add(V(0, 1.0, 0));
      if (oc.distanceTo(mid) > 1.05) continue;
      this.bowl(o, oc, v, 0.6);
      held.flinch(1);
    }
  }

  private bowl(o: Enemy, oc: THREE.Vector3, v: THREE.Vector3, k: number): void {
    const d = v.clone().setY(0.3).normalize();
    o.ragdollFromPose = false;
    this.h.kill(o, oc, d, 'torso', 1.9);
    if (o.alive) return;
    o.unleash(1, 20);
    o.launch(V(v.x * k, 2.2 + Math.abs(v.y) * 0.2, v.z * k));
    this.h.spatter(oc, d, true);
    this.h.audio.bodyThud(oc.distanceTo(this.h.player.position));
    this.h.audio.punchImpact(true);
    this.h.shake(0.35);
  }

  // ------------------------------------------------------------- in the air

  private updateFlyers(dt: number): void {
    const b = this.h.bounds;
    const pp = this.h.player.position;
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      f.t += dt;
      const torso = f.e.ragdollPart('torso');
      if (!torso || f.t > 1.8) {
        this.flyers.splice(i, 1);
        continue;
      }
      const at = V(torso.position.x, torso.position.y, torso.position.z);
      const v = V(torso.velocity.x, torso.velocity.y, torso.velocity.z);
      const speed = v.length();
      // Into the others on the way: they go down with him
      if (speed > 4)
        for (const o of this.h.free()) {
          if (f.hit.has(o) || !o.alive || o.beingExecuted) continue;
          const oc = o.position.clone().add(V(0, 1.0, 0));
          if (oc.distanceTo(at) > 1.0) continue;
          f.hit.add(o);
          this.bowl(o, oc, v, 0.55);
          // (he loses some of it on them)
          for (const [, rb] of f.e.ragdollParts()) rb.velocity.scale(0.8, rb.velocity);
        }
      // A wall: he leaves a mark on it
      if (!f.wall && speed > 5) {
        let n: THREE.Vector3 | null = null;
        const m = 0.55;
        if (at.x > b.halfW - m) n = V(-1, 0, 0);
        else if (at.x < -b.halfW + m) n = V(1, 0, 0);
        else if (at.z < b.back + m) n = V(0, 0, 1);
        else if (at.z > b.front - m) n = V(0, 0, -1);
        if (n) {
          f.wall = true;
          const on = at.clone();
          if (n.x) on.x = -n.x * b.halfW + n.x * 0.01;
          else on.z = n.z > 0 ? b.back + 0.01 : b.front - 0.01;
          const tang = v.clone().addScaledVector(n, -v.dot(n));
          this.h.decals.place('blood', on, n, 1.4 + Math.random() * 0.5, tang.lengthSq() > 0.01 ? tang : undefined, 1.7);
          this.h.particles.bloodSpray(on.clone().addScaledVector(n, 0.2), n, true, 0.02);
          this.h.audio.bodyThud(on.distanceTo(pp));
          this.h.audio.punchImpact(true);
          this.h.shake(clamp(0.5 - on.distanceTo(pp) * 0.02, 0.1, 0.5));
        }
      }
    }
  }
}
