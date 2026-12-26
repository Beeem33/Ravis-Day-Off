import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { Enemy } from '../entities/Enemy';
import { GunmanAnim, type GunmanEvent } from '../entities/GunmanAnim';

/**
 * What the testing range's dummies do with the moves B filmed for them
 * (GunmanAnim). Left to themselves (ALL) each one stands on guard, steps
 * forward, back or across, fires a few and reloads when he's dry; or the
 * whole range is held on one move, on the spot, to look at it (M).
 * They fire blanks: a flash and a bang, and nothing comes out.
 */
export const MOVES = ['ALL', 'IDLE', 'FORWARD', 'BACK', 'SIDEWAYS', 'SHOOT', 'RELOAD'] as const;
export type Move = (typeof MOVES)[number];

/** Steps, m/s: ahead, back, across. */
const SPEED = { ahead: 0.62, back: 0.52, across: 0.42 };
const MAG = 10;
/** No further than this from where he was put, and no nearer to Ravi. */
const LEASH = 2.6;
const NEAR = 2.6;
/** His own half-width, for what he won't walk into. */
const ROOM = 0.42;

interface Man {
  anim: GunmanAnim;
  home: THREE.Vector3;
  doing: 'stand' | 'walk' | 'shoot';
  until: number;
  shots: number;
  rounds: number;
  wait: number;
}

export interface RangeGunmenHost {
  audio: AudioManager;
  colliders: () => Collider[];
  player: () => THREE.Vector3;
  dropMag: (pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; direction: THREE.Vector3 }) => void;
  bounds: { halfW: number; back: number; front: number };
}

export class RangeGunmen {
  move: Move = 'ALL';
  private men = new Map<Enemy, Man>();
  private t = 0;

  constructor(private readonly host: RangeGunmenHost) {}

  /** Put a pistol in a new dummy's hands. */
  arm(e: Enemy): void {
    const anim = new GunmanAnim(e);
    anim.onEvent = (ev) => this.sound(e, ev);
    anim.onMagFlung = (pose) => this.host.dropMag(pose);
    this.men.set(e, { anim, home: e.position.clone(), doing: 'stand', until: this.t + 0.6 + Math.random() * 2.5, shots: 0, rounds: 3 + Math.floor(Math.random() * (MAG - 2)), wait: 0 });
  }

  forget(e: Enemy): void {
    this.men.delete(e);
  }

  /** On to the next move for all of them. */
  next(): void {
    this.move = MOVES[(MOVES.indexOf(this.move) + 1) % MOVES.length];
    for (const m of this.men.values()) {
      m.doing = 'stand';
      m.until = this.t + 0.4 + Math.random() * 1.5;
      m.wait = 0.3;
      m.anim.move.set(0, 0);
    }
  }

  tick(dt: number): void {
    this.t += dt;
  }

  /** One man, before his own update. `own`: he's nobody else's (no hold, no slow death, not in the arms' grip). */
  update(e: Enemy, dt: number, own: boolean): void {
    const m = this.men.get(e);
    if (!m) return;
    m.anim.active = own;
    if (!own) {
      m.home.copy(e.position);
      return;
    }
    m.wait -= dt;
    if (this.move === 'ALL') this.live(e, m, dt);
    else this.show(e, m);
  }

  /** Held on one move, on the spot. */
  private show(e: Enemy, m: Man): void {
    const a = m.anim;
    a.move.set(0, 0);
    switch (this.move) {
      case 'FORWARD':
        a.move.set(0, -SPEED.ahead);
        break;
      case 'BACK':
        a.move.set(0, SPEED.back);
        break;
      case 'SIDEWAYS':
        // Two seconds one way, two the other
        a.move.set(Math.floor(this.t / 2) % 2 ? SPEED.across : -SPEED.across, 0);
        break;
      case 'SHOOT':
        if (m.wait <= 0 && a.steady) this.shoot(e, m, 0.5 + Math.random() * 0.2);
        break;
      case 'RELOAD':
        if (m.wait <= 0 && !a.reloading) {
          a.reload();
          m.wait = GunmanAnim.RELOAD_TIME + 0.9;
        }
        break;
    }
  }

  /** Left to himself. */
  private live(e: Enemy, m: Man, dt: number): void {
    const a = m.anim;
    if (a.reloading) return void a.move.set(0, 0);
    if (m.rounds <= 0 && a.steady && m.wait <= 0) {
      a.move.set(0, 0);
      a.reload();
      m.rounds = MAG;
      m.doing = 'stand';
      m.until = this.t + GunmanAnim.RELOAD_TIME + 0.8 + Math.random() * 1.5;
      return;
    }
    if (m.doing === 'shoot') {
      if (m.shots <= 0 || m.rounds <= 0) {
        m.doing = 'stand';
        m.until = this.t + 0.7 + Math.random() * 1.8;
      } else if (m.wait <= 0 && a.steady) {
        m.shots--;
        this.shoot(e, m, 0.48 + Math.random() * 0.25);
      }
    } else if (this.t >= m.until) {
      if (m.doing === 'walk' || Math.random() < 0.45) {
        a.move.set(0, 0);
        m.doing = 'shoot';
        m.shots = 2 + Math.floor(Math.random() * 4);
        m.wait = 0.35;
      } else this.setOff(e, m);
    }
    this.walk(e, m, dt);
  }

  /** Pick a way to step that he has the room for. */
  private setOff(e: Enemy, m: Man): void {
    const ways = [
      [0, -SPEED.ahead],
      [0, SPEED.back],
      [-SPEED.across, 0],
      [SPEED.across, 0]
    ].sort(() => Math.random() - 0.5);
    for (const [x, z] of ways) {
      const far = this.world(e, x, z).multiplyScalar(1.6).add(e.position);
      if (far.distanceTo(m.home) > LEASH || this.blocked(e, far)) continue;
      m.anim.move.set(x, z);
      m.doing = 'walk';
      m.until = this.t + 1.5 + Math.random() * 1.8;
      return;
    }
    m.until = this.t + 1;
  }

  /** Taken along at just the speed his feet are pushing. */
  private walk(e: Enemy, m: Man, dt: number): void {
    const v = m.anim.vel;
    if (v.lengthSq() < 1e-4) return;
    const to = this.world(e, v.x, v.y).multiplyScalar(dt).add(e.position);
    const out = to.distanceTo(m.home);
    if (this.blocked(e, to) || (out > LEASH && out > e.position.distanceTo(m.home))) {
      m.anim.move.set(0, 0);
      m.anim.vel.multiplyScalar(0.8);
      if (m.doing === 'walk') m.until = Math.min(m.until, this.t + 0.3);
      return;
    }
    e.position.copy(to);
  }

  /** Body frame (x his right, z behind) to the world. */
  private world(e: Enemy, x: number, z: number): THREE.Vector3 {
    const c = Math.cos(e.yaw);
    const s = Math.sin(e.yaw);
    return new THREE.Vector3(x * c + z * s, 0, -x * s + z * c);
  }

  private blocked(e: Enemy, p: THREE.Vector3): boolean {
    const b = this.host.bounds;
    if (Math.abs(p.x) > b.halfW - ROOM || p.z < b.back + ROOM || p.z > b.front - ROOM) return true;
    const near = (q: THREE.Vector3, d: number): boolean => {
      const now = Math.hypot(e.position.x - q.x, e.position.z - q.z);
      const then = Math.hypot(p.x - q.x, p.z - q.z);
      return then < d && then < now; // (already too close, he can still step away)
    };
    if (near(this.host.player(), NEAR)) return true;
    for (const o of this.men.keys()) if (o !== e && o.alive && near(o.position, 0.95)) return true;
    for (const { box } of this.host.colliders()) {
      if (box.max.y < 0.1) continue;
      if (p.x > box.min.x - ROOM && p.x < box.max.x + ROOM && p.z > box.min.z - ROOM && p.z < box.max.z + ROOM) return true;
    }
    return false;
  }

  private dist(e: Enemy): number {
    return this.host.player().distanceTo(e.position);
  }

  private shoot(e: Enemy, m: Man, next: number): void {
    m.rounds--;
    m.wait = next;
    e.flashMuzzle();
    m.anim.fire();
    this.host.audio.enemyGunshot(this.dist(e), 'pistol');
  }

  private sound(e: Enemy, ev: GunmanEvent): void {
    // (only near enough to hear it: these have no distance of their own)
    if (this.dist(e) > 9) return;
    const { audio } = this.host;
    if (ev === 'magOut') audio.magOut();
    else if (ev === 'magIn') audio.magIn();
    else audio.slideRack();
  }
}
