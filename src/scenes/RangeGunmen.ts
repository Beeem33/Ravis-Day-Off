import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { Enemy } from '../entities/Enemy';
import { NavGrid } from '../entities/NavGrid';
import { GunmanAnim, type GunmanEvent, type GunmanGun } from '../entities/GunmanAnim';

/**
 * What the testing range's dummies do with the moves B filmed for them
 * (GunmanAnim). Left to themselves (ALL) each one stands on guard, steps
 * forward, back or across, fires a few and reloads when he's dry; or the
 * whole range is held on one move, on the spot, to look at it (M).
 * They fire blanks: a flash and a bang, and nothing comes out.
 *
 * Until Ravi shoots at them. A round close by puts everyone near it on alert,
 * and from then on what they fire is live. Each of them makes up his own mind
 * (RUN_CHANCE, and never the lot of them): some stand and shoot it out, the
 * rest run for the closest cover, get down on a knee behind it and lean out
 * to fire (the second clip he filmed). When it's been quiet a while they get
 * back up.
 *
 * The ones a round only just misses try to get out of the way of it, as often
 * as not, whichever way it didn't come by (the fourth clip).
 *
 * Shot in the support arm (the hand off the gun's other side) one of them
 * doesn't go down: the arm hangs, and he fights on one-handed (the third clip)
 * with a gun that never runs dry, since he's no hand left to reload it.
 *
 * Half of them have pistols and half have rifles. It's all the same to a man
 * with a rifle, except that where the others fire a round he fires a burst.
 */
export const MOVES = ['ALL', 'IDLE', 'FORWARD', 'BACK', 'SIDEWAYS', 'SHOOT', 'RELOAD', 'COVER', 'ARM HIT', 'DODGE'] as const;
export type Move = (typeof MOVES)[number];

/** Steps, m/s: ahead, back, across. */
const SPEED = { ahead: 0.62, back: 0.52, across: 0.42 };
const MAG: Record<GunmanGun, number> = { pistol: 10, rifle: 30 };
/** A rifle's rounds, one after the next (s). */
const BETWEEN = 0.105;
/** No further than this from where he was put, and no nearer to Ravi. */
const LEASH = 2.6;
const NEAR = 2.6;
/** His own half-width, for what he won't walk into. */
const ROOM = 0.42;

/** Shot at, how likely each is to run for it, and the most of them that will be at it at once. */
const RUN_CHANCE = 0.5;
const RUN_SHARE = 0.65;
/** A round passing this close is one fired at him. */
const EARSHOT = 2.3;
/** Closer than this and he may throw himself out of the way of it: the closer, the likelier. */
const CLOSE = 1.5;
const RUN_SPEED = 3.4;
/** How far he'll go for it. */
const FAR = 16;
/** Knelt behind it: how far in from its edge, and back from it. */
const IN = 0.24;
const BEHIND = 0.42;
/** Tall enough to kneel behind. */
const COVER_H = 0.95;

/** Somewhere to kneel: behind `box`, with its edge on his left (1) or his right (−1). */
interface Slot {
  box: THREE.Box3;
  side: 1 | -1;
  at: THREE.Vector3;
}

interface Man {
  anim: GunmanAnim;
  home: THREE.Vector3;
  doing: 'stand' | 'walk' | 'shoot';
  until: number;
  /** Rounds still to fire; with a rifle, bursts. */
  shots: number;
  rounds: number;
  /** The rest of the burst he's in the middle of, and how long to the next round of it. */
  burst: number;
  gap: number;
  wait: number;
  /** Shooting to hit until then. */
  alert: number;
  going: null | 'about' | 'run' | 'down';
  slot: Slot | null;
  path: THREE.Vector3[];
  /** Out of cover's shelter this long. */
  bare: number;
  /** His arm's only hanging for the look at it (M on ARM HIT). */
  shown: boolean;
  /** Not to dodge again before then: nobody does it to every round. */
  spry: number;
}

export interface RangeGunmenHost {
  audio: AudioManager;
  colliders: () => Collider[];
  player: () => THREE.Vector3;
  dropMag: (pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; direction: THREE.Vector3; mesh?: THREE.Object3D; half?: THREE.Vector3 }) => void;
  /** Fire on Ravi for real, from this man's muzzle. False if he can't (one of his own is in the way). */
  fire: (e: Enemy, gun: GunmanGun) => boolean;
  bounds: { halfW: number; back: number; front: number };
}

export class RangeGunmen {
  move: Move = 'ALL';
  private men = new Map<Enemy, Man>();
  private t = 0;

  constructor(private readonly host: RangeGunmenHost) {}

  /** Put a gun in a new dummy's hands. */
  arm(e: Enemy, gun: GunmanGun): void {
    const anim = new GunmanAnim(e, gun);
    anim.onEvent = (ev) => this.sound(e, ev, gun);
    anim.onMagFlung = (pose) => this.host.dropMag(gun === 'rifle' ? { ...pose, mesh: anim.magazine, half: new THREE.Vector3(0.012, 0.08, 0.035) } : pose);
    this.men.set(e, { anim, home: e.position.clone(), doing: 'stand', until: this.t + 0.6 + Math.random() * 2.5, shots: 0, rounds: 3 + Math.floor(Math.random() * (MAG[gun] - 2)), burst: 0, gap: 0, wait: 0, alert: 0, going: null, slot: null, path: [], bare: 0, shown: false, spry: 0 });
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
      m.burst = 0;
      m.anim.move.set(0, 0);
      if (m.shown) {
        m.shown = false;
        m.anim.heal();
        m.rounds = MAG[m.anim.carries];
      }
      this.up(m);
    }
  }

  /**
   * A round in his support arm. True if that's all it does to him: the arm's
   * gone dead, and he fights on without it. (One in it again, once he's over
   * the first, is a round in the arm like any other.)
   */
  wing(e: Enemy, dir: THREE.Vector3): boolean {
    const m = this.men.get(e);
    if (!m || !m.anim.active) return false;
    if (m.anim.limp && !m.shown) return m.anim.reeling;
    if (m.shown) m.anim.heal();
    m.shown = false;
    m.anim.wing(dir);
    m.rounds = Infinity;
    m.shots = 0;
    m.burst = 0;
    if (!m.going) {
      // On his feet: he takes it, then he shoots back
      m.doing = 'shoot';
      m.shots = 3 + Math.floor(Math.random() * 4);
      m.wait = 0;
    } else if (m.going === 'down') m.until = this.t + 1.4 + Math.random();
    return true;
  }

  /** On his knee behind something, or nearly. */
  down(e: Enemy): boolean {
    return !!this.men.get(e)?.anim.down;
  }

  /** His support arm's been shot already. */
  limp(e: Enemy): boolean {
    const m = this.men.get(e);
    return !!m && m.anim.limp && !m.shown;
  }

  /** What he should be facing, and how quickly he turns to it. */
  facing(e: Enemy): { at: THREE.Vector3; rate: number } {
    const m = this.men.get(e);
    if (m?.going === 'run' && m.path.length) return { at: m.path[0].clone().sub(e.position).setY(0).normalize().multiplyScalar(4).add(e.position), rate: 11 };
    return { at: this.host.player(), rate: m?.going === 'down' ? 9 : 3 };
  }

  /** Ravi's fired: `from` to where it ended. Whoever it went close to knows about it. */
  shotAt(from: THREE.Vector3, end: THREE.Vector3): void {
    if (this.move !== 'ALL') return;
    const seg = new THREE.Line3(from, end);
    const near = new THREE.Vector3();
    for (const [e, m] of this.men) {
      if (!e.alive || !m.anim.active) continue;
      const mid = new THREE.Vector3(e.position.x, m.anim.down ? 0.7 : 1.2, e.position.z);
      seg.closestPointToPoint(mid, true, near);
      const miss = near.distanceTo(mid);
      if (miss >= EARSHOT) continue;
      this.alarm(e, m);
      if (miss < CLOSE) this.flinch(e, m, near.sub(mid), miss);
    }
  }

  /** A round's just gone by him, `off` to one side: out of the way, or not. */
  private flinch(e: Enemy, m: Man, off: THREE.Vector3, miss: number): void {
    if (m.going || this.t < m.spry || !m.anim.canDodge) return;
    // (whether he does or he doesn't, that's him made up his mind for a moment)
    m.spry = this.t + 0.35 + Math.random() * 0.5;
    if (Math.random() > 0.8 - 0.45 * (miss / CLOSE)) return;
    // Away from it, mostly; if it came down the middle, either
    const right = off.x * Math.cos(e.yaw) - off.z * Math.sin(e.yaw);
    let to: 1 | -1 = Math.abs(right) < 0.08 || Math.random() < 0.12 ? (Math.random() < 0.5 ? 1 : -1) : right > 0 ? 1 : -1;
    const clear = (s: 1 | -1): boolean => !this.blocked(e, this.world(e, -s * (GunmanAnim.dodgeRoom(s) + 0.1), 0).add(e.position));
    let room = clear(to);
    if (!room && clear(to === 1 ? -1 : 1)) {
      to = to === 1 ? -1 : 1;
      room = true;
    }
    m.anim.move.set(0, 0);
    m.burst = 0;
    m.anim.dodge(to, room);
    m.spry = this.t + GunmanAnim.DODGE_TIME + 0.4 + Math.random() * 1.4;
    // Then he's back at it
    m.wait = Math.max(m.wait, GunmanAnim.DODGE_TIME + Math.random() * 0.25);
    if (m.doing !== 'shoot') {
      m.doing = 'shoot';
      m.shots = 2 + Math.floor(Math.random() * 3);
    }
  }

  private alarm(e: Enemy, m: Man): void {
    const fresh = this.t >= m.alert;
    m.alert = this.t + 9 + Math.random() * 6;
    if (m.going === 'down') {
      // Leant out with rounds coming in: often as not he ducks back
      if (m.anim.leaning && Math.random() < 0.3) m.shots = 0;
      return;
    }
    if (m.going) return;
    // (he makes up his mind once, when it starts: stands or runs, till it's gone quiet again)
    if (fresh) {
      if (this.wantsCover()) {
        const slot = this.closest(e);
        if (slot) {
          m.slot = slot.slot;
          m.path = slot.path;
          m.going = 'about';
          m.until = this.t + 0.1 + Math.random() * 0.45;
          return;
        }
      }
    }
    if (fresh && !m.anim.reloading) {
      // Stands his ground
      m.anim.move.set(0, 0);
      m.doing = 'shoot';
      m.shots = 3 + Math.floor(Math.random() * 4);
      m.wait = 0.25 + Math.random() * 0.5;
    }
  }

  private wantsCover(): boolean {
    let up = 0;
    let gone = 0;
    for (const [e, m] of this.men) {
      if (!e.alive) continue;
      up++;
      if (m.going) gone++;
    }
    if (up > 1 && gone + 1 > Math.max(1, Math.floor(up * RUN_SHARE))) return false;
    return Math.random() < RUN_CHANCE;
  }

  /** Every place to kneel out of Ravi's sight as things stand: two to a box, one by each edge. */
  private slots(): Slot[] {
    const eye = this.host.player();
    const boxes = this.host.colliders().filter(({ box: b }) => b.min.y < 0.2 && b.max.y >= COVER_H && b.max.x - b.min.x < 8 && b.max.z - b.min.z < 8);
    const inside = (p: THREE.Vector3, r: number): boolean => boxes.some(({ box: b }) => p.x > b.min.x - r && p.x < b.max.x + r && p.z > b.min.z - r && p.z < b.max.z + r);
    const b = this.host.bounds;
    const out: Slot[] = [];
    for (const { box } of boxes) {
      const d = box.getCenter(new THREE.Vector3()).sub(eye).setY(0);
      if (d.length() < 3) continue;
      d.normalize();
      const across = new THREE.Vector3(-d.z, 0, d.x); // to Ravi's right, so to the left of a man facing him
      const corners = [box.min.x, box.max.x].flatMap((x) => [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, 0, z)));
      for (const side of [1, -1] as const) {
        const edge = corners.reduce((a, c) => (c.dot(across) * side > a.dot(across) * side ? c : a));
        const at = edge.clone().addScaledVector(across, -side * IN);
        // Straight back from there till he's clear of it
        let k = 0;
        while (k < 4 && inside(at, BEHIND)) {
          at.addScaledVector(d, 0.06);
          k += 0.06;
        }
        // Room for him, and for him to lean out past the edge
        const lean = at.clone().addScaledVector(across, side * 0.75);
        if (k >= 4 || inside(lean, 0.05) || Math.abs(at.x) > b.halfW - 0.8 || at.z < b.back + 0.6 || at.z > b.front - 0.6) continue;
        out.push({ box, side, at });
      }
    }
    return out;
  }

  /** The closest of them that nobody's in, by the way he'd have to run. */
  private closest(e: Enemy): { slot: Slot; path: THREE.Vector3[] } | null {
    const b = this.host.bounds;
    const grid = NavGrid.of(this.host.colliders(), new THREE.Box3(new THREE.Vector3(-b.halfW, 0, b.back), new THREE.Vector3(b.halfW, 0, b.front)), 0.3);
    let best: { slot: Slot; path: THREE.Vector3[] } | null = null;
    let bestD = FAR;
    for (const slot of this.slots()) {
      if (slot.at.distanceTo(e.position) >= bestD) continue;
      let taken = false;
      for (const [o, m] of this.men) if (o !== e && o.alive && ((m.slot && m.slot.at.distanceTo(slot.at) < 0.95) || o.position.distanceTo(slot.at) < 0.7)) taken = true;
      if (taken) continue;
      const way = grid.path(e.position, slot.at);
      if (!way) continue;
      const path = [...way.slice(0, -1), slot.at.clone()];
      let len = 0;
      let p = e.position;
      for (const q of path) {
        len += Math.hypot(q.x - p.x, q.z - p.z);
        p = q;
      }
      if (len < bestD) {
        bestD = len;
        best = { slot, path };
      }
    }
    return best;
  }

  /** Back on his feet, wherever he's got to. */
  private up(m: Man): void {
    m.going = null;
    m.slot = null;
    m.path = [];
    m.anim.running = m.anim.leaning = false;
    m.anim.cover = null;
    m.anim.pitch = 0;
  }

  /** Off to it, and down behind it. */
  private run(e: Enemy, m: Man, dt: number): void {
    const a = m.anim;
    if (m.going === 'about') {
      a.move.set(0, 0);
      if (this.t < m.until || a.reloading || a.reeling || a.dodging) return;
      m.going = 'run';
    }
    const last = m.path.length === 1;
    const to = m.path[0];
    const left = Math.hypot(to.x - e.position.x, to.z - e.position.z);
    a.running = true;
    a.move.set(0, -RUN_SPEED * (last ? Math.min(1, 0.35 + left * 0.8) : 1));
    const go = Math.min(left, a.vel.length() * dt);
    if (left > 1e-3) {
      e.position.x += ((to.x - e.position.x) / left) * go;
      e.position.z += ((to.z - e.position.z) / left) * go;
    }
    if (last && left < 0.35) {
      // Down onto his knee over the last of it
      m.going = 'down';
      m.bare = 0;
      a.running = false;
      a.move.set(0, 0);
      a.cover = m.slot!.side;
      a.leaning = false;
      m.shots = 0;
      m.until = this.t + 1.0 + Math.random() * 0.9;
    } else if (!last && left < 0.12) m.path.shift();
  }

  /** Behind it: sit tight, lean out and fire a few, back in; reload in there when he's dry. */
  private hide(e: Enemy, m: Man, dt: number): void {
    const a = m.anim;
    a.move.set(0, 0);
    // The last step to his place; and if Ravi's moved round a little, shuffled along to stay behind it
    const eye = this.host.player();
    if (!a.leaning) {
      const now = this.slots().filter((s) => s.box === m.slot!.box && s.side === m.slot!.side)[0];
      if (now && now.at.distanceTo(e.position) < 0.9) m.slot = now;
      const to = m.slot!.at;
      const off = Math.hypot(to.x - e.position.x, to.z - e.position.z);
      if (off > 0.02) e.position.lerp(new THREE.Vector3(to.x, e.position.y, to.z), Math.min(1, (dt * (a.down ? 1.1 : 2.6)) / off));
    }
    // Got round the side of him: off again, or up and at it
    const chest = new THREE.Vector3(e.position.x, 0.45, e.position.z);
    const ray = new THREE.Ray(eye.clone().setY(1.5), chest.clone().sub(eye.clone().setY(1.5)).normalize());
    m.bare = ray.intersectBox(m.slot!.box, new THREE.Vector3()) || a.leaning ? 0 : m.bare + dt;
    if (m.bare > 0.7 && a.tucked && !a.reloading) {
      this.up(m);
      const next = Math.random() < 0.6 ? this.closest(e) : null;
      if (next) {
        m.slot = next.slot;
        m.path = next.path;
        m.going = 'about';
        m.until = this.t + 0.3;
      }
      return;
    }
    if (a.reloading) return;
    if (a.leaning) {
      if ((m.shots <= 0 || m.rounds <= 0) && this.ready(m)) {
        a.leaning = false;
        m.until = this.t + 1.1 + Math.random() * 1.7;
      } else if (a.out && m.wait <= 0 && this.ready(m) && m.shots > 0) {
        m.shots--;
        this.shoot(e, m, 0.34 + Math.random() * 0.3);
      }
      return;
    }
    if (!a.tucked) return;
    if (m.rounds <= 0) {
      a.reload();
      m.rounds = MAG[a.carries];
      m.until = this.t + a.reloadTime + 0.3 + Math.random() * 0.6;
    } else if (this.t >= m.until) {
      if (this.move === 'ALL' && this.t >= m.alert) {
        // Gone quiet: up he gets, and this is where he is now
        this.up(m);
        m.home.copy(e.position);
        m.doing = 'stand';
        m.until = this.t + 1.5 + Math.random() * 2;
        return;
      }
      a.leaning = true;
      m.shots = 2 + Math.floor(Math.random() * 4);
      m.wait = 0;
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
      m.burst = 0;
      this.up(m);
      m.home.copy(e.position);
      return;
    }
    m.wait -= dt;
    const eye = this.host.player();
    m.anim.pitch = Math.atan2(1.45 - (m.anim.down ? 0.95 : 1.42), Math.max(1.5, Math.hypot(eye.x - e.position.x, eye.z - e.position.z)));
    // Throwing himself aside: carried along just as far as his feet take him, and nothing else till he's done
    if (m.anim.slip) {
      const to = this.world(e, m.anim.slip, 0).add(e.position);
      e.position.copy(to);
      if (to.distanceTo(m.home) > LEASH) m.home.add(this.world(e, m.anim.slip, 0));
    }
    if (m.anim.dodging && !m.going) return void m.anim.move.set(0, 0);
    // Taking a round in the arm on his feet: nothing else till he's got the gun back up
    if (m.anim.reeling && !m.going) return void m.anim.move.set(0, 0);
    // The rest of a burst
    if (m.burst > 0 && (m.gap -= dt) <= 0) this.round(e, m);
    if (m.going === 'down') this.hide(e, m, dt);
    else if (m.going) this.run(e, m, dt);
    else if (this.move === 'ALL') this.live(e, m, dt);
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
        if (m.wait <= 0 && this.ready(m)) this.shoot(e, m, 0.5 + Math.random() * 0.2);
        break;
      case 'RELOAD':
        if (m.wait <= 0 && !a.reloading && !a.limp) {
          a.reload();
          m.wait = a.reloadTime + 0.9;
        }
        break;
      case 'DODGE':
        // One way, then the other
        if (this.t >= m.until && a.canDodge) {
          a.dodge(m.shots % 2 ? 1 : -1);
          m.shots++;
          m.until = this.t + GunmanAnim.DODGE_TIME + 0.7;
        }
        break;
      case 'ARM HIT':
        // Hit, up again one-handed, a few rounds; made good, and hit again
        if (m.anim.limp && !m.shown) {
          if (m.wait <= 0 && this.ready(m)) this.shoot(e, m, 0.7 + Math.random() * 0.3);
        } else if (!m.shown) {
          if (this.t < m.until) break;
          m.shown = true;
          m.shots = 4;
          a.wing(new THREE.Vector3());
        } else if (m.shots > 0) {
          if (m.wait <= 0 && this.ready(m)) {
            m.shots--;
            this.shoot(e, m, 0.65 + Math.random() * 0.25);
          }
        } else if (this.ready(m) && m.wait <= 0) {
          m.shown = false;
          a.heal();
          m.until = this.t + 1.2;
        }
        break;
      case 'COVER': {
        // Down where he is, as if there were an edge there: in, out, a few rounds, in
        a.cover ??= Math.random() < 0.5 ? 1 : -1;
        if (a.leaning) {
          if (m.shots <= 0 && this.ready(m)) {
            a.leaning = false;
            m.until = this.t + 1.9;
          } else if (a.out && m.wait <= 0 && this.ready(m)) {
            m.shots--;
            this.shoot(e, m, 0.4 + Math.random() * 0.25);
          }
        } else if (a.tucked && this.t >= m.until) {
          a.leaning = true;
          m.shots = 4;
          m.wait = 0;
        }
        break;
      }
    }
  }

  /** Left to himself. */
  private live(e: Enemy, m: Man, dt: number): void {
    const a = m.anim;
    if (a.reloading) return void a.move.set(0, 0);
    if (m.rounds <= 0 && this.ready(m) && m.wait <= 0) {
      a.move.set(0, 0);
      a.reload();
      m.rounds = MAG[a.carries];
      m.doing = 'stand';
      m.until = this.t + a.reloadTime + 0.8 + Math.random() * 1.5;
      return;
    }
    if (m.doing === 'shoot') {
      if (m.shots <= 0 || m.rounds <= 0) {
        m.doing = 'stand';
        m.until = this.t + 0.7 + Math.random() * 1.8;
      } else if (m.wait <= 0 && this.ready(m)) {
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

  /** Back on the sights, and not halfway through a burst. */
  private ready(m: Man): boolean {
    return m.anim.steady && m.burst <= 0;
  }

  /** A round, or with a rifle three to five of them (one or two, one-handed); and not again for `next`. */
  private shoot(e: Enemy, m: Man, next: number): void {
    m.burst = m.anim.carries === 'pistol' ? 1 : m.anim.limp ? 1 + Math.floor(Math.random() * 2) : 3 + Math.floor(Math.random() * 3);
    m.wait = next + (m.burst - 1) * BETWEEN;
    this.round(e, m);
  }

  private round(e: Enemy, m: Man): void {
    // (gone dry, or something's stopped him)
    if (m.rounds <= 0 || m.anim.reloading || m.anim.reeling || m.anim.dodging) return void (m.burst = 0);
    m.burst--;
    m.gap = BETWEEN + (m.anim.limp ? 0.09 : 0);
    // (live only once he's been shot at)
    if (this.t < m.alert && this.move === 'ALL' && !this.host.fire(e, m.anim.carries)) return void (m.burst = 0);
    m.rounds--;
    e.flashMuzzle();
    m.anim.fire();
    this.host.audio.enemyGunshot(this.dist(e), m.anim.carries);
  }

  private sound(e: Enemy, ev: GunmanEvent, gun: GunmanGun): void {
    // (only near enough to hear it: these have no distance of their own)
    if (this.dist(e) > 9) return;
    const { audio } = this.host;
    if (ev === 'magOut') audio.magOut();
    else if (ev === 'magIn') audio.magIn();
    else if (gun === 'pistol') audio.slideRack();
    else if (ev === 'slideBack') audio.boltBack();
    else audio.boltForward();
  }
}
