import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type { Enemy } from '../entities/Enemy';
import type { Below, DownLook } from '../core/DownLook';

/** Those who've died in a level's world, since it was last looked at (Enemy.die puts them there). */
export type Fallen = CANNON.World & { fallen?: Enemy[] };

interface Lying {
  e: Enemy;
  /** What he's on, if that's something that moves, and where it was. */
  on: THREE.Object3D | null;
  at: THREE.Vector3;
  /** ...or who he's lying on, and where they were: he goes wherever they do. */
  who: Enemy | null;
  whoAt: THREE.Vector3;
  /** Not still yet, and nothing under him, though he isn't falling: how long. And what's under him then, for how fast it's going. */
  hung: number;
  deck: THREE.Object3D | null;
  /** Only just gone down: 2, what he was stood on to be found; 1, how fast that was going to be seen; 0, had it given him. */
  fresh: number;
  /** How long he's been going down; and how fast up or down he was going, last looked at. */
  age: number;
  vy: number;
  /** Let down: what of him had something under it already, which is what he was hung up by. */
  snag: Set<string>;
  /** ...and how far he's come. */
  come: number;
  /** ...and whether his gun's on it with him. */
  gun: boolean;
  firm: boolean;
  t: number;
  tips: number;
  /** Going down as he is, this fast. */
  sink: number;
  pool: 'no' | 'due' | 'done';
}

/** From the middle of his chest, or his seat, down to what he's lying on: no more than this. */
const REACH = 0.5;

/**
 * LaidOut — the dead, once they're still. A body that's come to rest is
 * asleep to the physics and stays wherever that was, whatever becomes of what
 * was under it: a lift's deck goes and he's left lying on the air. So he's
 * looked at: something has to be there under his chest or his seat. If it's
 * something that moves he goes with it. If there's nothing he's tipped off
 * whatever's caught him by an arm; and if he still won't go, let down to
 * what's below. He's looked at on the way down as well: hung up on nothing,
 * he's not left there till he's still. His blood's not pooled till he's lying
 * on something.
 */
export class LaidOut {
  private all: Lying[] = [];
  private ray = new THREE.Raycaster();
  private look = true;
  private near: THREE.Object3D[] = [];

  constructor(
    private feel: DownLook,
    private o: {
      shootables: () => THREE.Object3D[];
      /** What he's on is done for (a lift cut loose): he's let go of. */
      gone: (on: THREE.Object3D) => boolean;
      /** There are floors here that go up and down: he's looked at on his way down as well, not only once he's still. (Anywhere else, a man limp in mid-air may be a scene's own doing.) */
      lifts: () => boolean;
      pool: (e: Enemy) => void;
      /** Below this there's nothing: he's taken away. */
      bottom: () => number;
    }
  ) {
    // (whatever's there, drawn or not: a level leaves out of the picture what's far off up or down it, and he's still lying on it)
    this.ray.layers.enableAll();
  }

  /** A pool under him once he's lying on something. */
  bleeds(e: Enemy): void {
    const l = this.all.find((x) => x.e === e);
    if (!l) this.o.pool(e);
    else if (l.pool === 'no') l.pool = 'due';
  }

  private down(p: { x: number; y: number; z: number }, far: number, e: Enemy): Below | null {
    // (nor anybody still on his feet: he'll not be there long)
    return this.feel.under(this.o.shootables(), p.x, p.y + 0.12, p.z, far + 0.12, (o) => {
      const u = o.userData;
      return u.glass || (u.enemy && (u.enemy === e || (u.enemy as Enemy).breathing));
    });
  }

  /** What's under his chest, or his seat. */
  under(e: Enemy, far = REACH): Below | null {
    for (const n of ['torso', 'pelvis']) {
      const b = e.ragdollPart(n);
      const h = b && this.down(b.position, far, e);
      if (h) return h;
    }
    return null;
  }

  update(world: Fallen, dt: number): void {
    if (world.fallen?.length) for (const e of world.fallen.splice(0)) this.all.push({ e, on: null, at: new THREE.Vector3(), who: null, whoAt: new THREE.Vector3(), hung: 0, deck: null, fresh: 2, age: 0, vy: 0, snag: new Set(), come: 0, gun: false, firm: false, t: 0, tips: 0, sink: 0, pool: 'no' });
    let looked = false;
    this.look = true;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const l = this.all[i];
      const { e } = l;
      const chest = e.ragdollPart('torso');
      if (!chest) {
        this.all.splice(i, 1);
        continue;
      }
      if (chest.position.y < this.o.bottom()) {
        e.removeCorpse();
        this.all.splice(i, 1);
        continue;
      }
      // (nobody else is seeing to him: his body's gone on falling and he's been left standing where he died)
      if (!e.seen && !e.settled && this.o.lifts()) e.update(dt);
      e.seen = false;
      e.followGun();
      if (!e.settled) {
        this.going(world, l, dt);
        continue;
      }
      l.deck = null;
      l.hung = l.age = 0;
      e.ground.set(0, 0, 0);
      if (l.sink) {
        this.letDown(l, dt);
        continue;
      }
      if (l.on) {
        if (!l.on.parent || this.o.gone(l.on)) {
          l.on = l.who = null;
          l.firm = false;
          e.wakeCorpse();
          continue;
        }
        const p = l.on.getWorldPosition(_p);
        if (p.distanceToSquared(l.at) > 1e-9) {
          e.carryCorpse(p.y - l.at.y, p.x - l.at.x, p.z - l.at.z, l.gun);
          l.whoAt.add(p).sub(l.at);
          l.at.copy(p);
        }
      }
      // (one a frame, and each only now and then: the first time, there and then)
      l.t -= dt;
      // (lying on somebody: whatever they've come to rest on, so has he; and gone from under him, down he goes)
      if (l.who) {
        const w = this.all.find((x) => x.e === l.who);
        const c = l.who.ragdollPart('torso')?.position;
        if (!w || !c || (!w.e.settled && Math.hypot(c.x - l.whoAt.x, c.y - l.whoAt.y, c.z - l.whoAt.z) > 0.15)) {
          l.who = l.on = null;
          l.firm = false;
          e.wakeCorpse();
          continue;
        }
        if (w.e.settled && w.on !== l.on) this.put(l, w.on);
      }
      if (l.firm && (l.t > 0 || looked || e.isParked)) continue;
      if (l.firm) looked = true;
      l.t = 1.8 + Math.random() * 0.5;
      const h = this.under(e);
      if (h) {
        l.firm = true;
        const who = h.object.userData.enemy as Enemy | undefined;
        const under = who ? this.all.find((x) => x.e === who) : null;
        l.who = under && under.who !== e ? under.e : null;
        const c = l.who?.ragdollPart('torso')?.position;
        if (c) l.whoAt.set(c.x, c.y, c.z);
        this.put(l, who ? (under?.on ?? null) : ((h.object.userData.carry as THREE.Object3D | undefined) ?? null));
        if (l.pool === 'due') {
          l.pool = 'done';
          this.o.pool(e);
        }
        continue;
      }
      // Hung up by something (a rope he's tangled in), or nothing's known about what's under him at all: left as he is
      if (this.held(world, e) || !this.down(chest.position, 400, e)) {
        l.firm = true;
        if (l.pool === 'due') {
          l.pool = 'done';
          this.o.pool(e);
        }
        continue;
      }
      this.put(l, null);
      l.who = null;
      l.firm = false;
      this.free(l);
    }
  }

  /**
   * Nothing under him. Up on his own legs still, he's pushed over, and again
   * if he has to be (three times, and he's slumped there for good); hung by an arm, once, and then let go of; and with
   * nothing holding him that anyone can see, straight down.
   */
  private free(l: Lying): void {
    const { e } = l;
    const legs = this.legs(e);
    if (legs ? l.tips++ < 3 : l.tips++ < 1 && this.caught(e)) return this.tip(e);
    if (legs) {
      l.firm = true;
      return;
    }
    if (!e.settled) e.settle();
    l.snag.clear();
    for (const [n, b] of e.ragdollParts()) if (this.down(b.position, 0.4, e)) l.snag.add(n);
    l.sink = 0.6;
    l.come = 0;
  }

  /** On this now (nothing: the floor, or something else that stays where it is). */
  private put(l: Lying, on: THREE.Object3D | null): void {
    if (on === l.on) return;
    l.on = on;
    if (on) {
      on.getWorldPosition(l.at);
      const g = l.e.dropped;
      l.gun = !!g && this.down(g.position, 0.5, l.e)?.object.userData.carry === on;
    }
    l.e.ride(!!on, l.gun);
  }

  /**
   * Not still yet. What he's come down on, if it's on the move, so he can be
   * still on that; and if there's nothing there and yet he isn't falling (an
   * arm's caught, or he's on something nobody can see), he's not left like it.
   */
  private going(world: CANNON.World, l: Lying, dt: number): void {
    const { e } = l;
    if (!this.o.lifts()) {
      l.on = l.who = null;
      l.firm = false;
      l.sink = 0;
      return;
    }
    l.age += dt;
    if (l.on) e.ride(false);
    l.on = l.who = null;
    l.firm = false;
    l.sink = 0;
    if (l.fresh === 2) {
      // (from his chest to the floor he was on his feet on, or on his knees)
      const c = e.ragdollPart('torso')!.position;
      const h = this.down(c, 1.75, e);
      l.deck = h && !h.object.userData.enemy ? ((h.object.userData.carry as THREE.Object3D | undefined) ?? null) : null;
      l.deck?.getWorldPosition(l.at);
      l.fresh = l.deck ? 1 : 0;
      l.t = 0.2;
      return;
    }
    if (l.deck) {
      const p = l.deck.getWorldPosition(_p);
      if (dt > 1e-4) e.ground.copy(p).sub(l.at).divideScalar(dt);
      l.at.copy(p);
      // (stood still to the physics, he'd be left in the air by one going down, and hit by one coming up)
      if (l.fresh && !this.o.gone(l.deck)) e.launch(e.ground);
      l.fresh = 0;
    } else e.ground.set(0, 0, 0);
    l.t -= dt;
    if (l.t > 0 || !this.look) return;
    // (one of them a frame)
    this.look = false;
    const since = 0.2 - l.t;
    l.t = 0.2;
    const chest = e.ragdollPart('torso')!;
    const h = this.under(e);
    const who = h?.object.userData.enemy as Enemy | undefined;
    const deck = h && !who ? ((h.object.userData.carry as THREE.Object3D | undefined) ?? null) : null;
    if (deck !== l.deck) {
      l.deck = deck;
      deck?.getWorldPosition(l.at);
    }
    // (on his way down: falling, or folding up over his own legs. Swinging by an arm off the edge of something isn't.
    // Nor's he hung if he's in the air and slowing as anything thrown does: a lift stopping dead sends them up off it)
    const vy = chest.velocity.y;
    const free = vy - l.vy < 0.4 * world.gravity.y * since;
    l.vy = vy;
    if (h || free || vy - e.ground.y < -1.6 || (l.age < 2 && this.legs(e)) || this.held(world, e)) {
      l.hung = 0;
      return;
    }
    l.hung += since;
    // (slumped up against something, he's given longer each time: it's a look, not a fault)
    if (l.hung < (l.tips && this.legs(e) ? 0.4 + 0.5 * l.tips : 0.4) || !this.down(chest.position, 400, e)) return;
    l.hung = 0;
    this.free(l);
  }

  /** His legs under him yet? (Not hooked over the edge of something, and him head down below it.) */
  private legs(e: Enemy): boolean {
    const chest = e.ragdollPart('torso')!.position.y;
    for (const n of ['shinL', 'shinR']) {
      const b = e.ragdollPart(n);
      if (b && b.position.y < chest - 0.2 && this.down(b.position, 0.45, e)) return true;
    }
    return false;
  }

  /** Has he an arm or a leg on something, the rest of him over nothing? */
  private caught(e: Enemy): boolean {
    for (const b of e.ragdollParts().values()) if (this.down(b.position, 0.32, e)) return true;
    return false;
  }

  /** Is he fastened to anything that isn't him? */
  private held(world: CANNON.World, e: Enemy): boolean {
    const mine = new Set(e.ragdollParts().values());
    return world.constraints.some((c) => mine.has(c.bodyA) !== mine.has(c.bodyB));
  }

  /** Caught by an arm or a leg, the rest of him over nothing: pushed off the way he's hanging. */
  private tip(e: Enemy): void {
    const c = new THREE.Vector3();
    const held = new THREE.Vector3();
    let n = 0;
    for (const b of e.ragdollParts().values()) {
      if (!this.down(b.position, 0.32, e)) continue;
      held.add(_p.set(b.position.x, 0, b.position.z));
      n++;
    }
    for (const k of ['torso', 'pelvis']) {
      const b = e.ragdollPart(k);
      if (b) c.add(_p.set(b.position.x / 2, 0, b.position.z / 2));
    }
    if (n) c.addScaledVector(held, -1 / n);
    if (!n || c.lengthSq() < 0.004) c.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    c.setY(0).normalize();
    // (not into whatever he's leaning on: round from there to the first way that's clear)
    const at = e.ragdollPart('torso')!.position;
    for (const a of [0, 0.9, -0.9, 1.8, -1.8, Math.PI]) {
      _d.copy(c).applyAxisAngle(_up, a);
      if (a !== Math.PI && this.wall(at, _d)) continue;
      c.copy(_d);
      break;
    }
    c.multiplyScalar(1.7).setY(0.5);
    e.wakeCorpse();
    e.launch(c, 2);
  }

  /** Is there anything there, beside him, to stop him going over that way? */
  private wall(p: { x: number; y: number; z: number }, dir: THREE.Vector3): boolean {
    this.near.length = 0;
    for (const o of this.o.shootables()) {
      const m = o as THREE.Mesh;
      if (o.userData.enemy) continue;
      if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && m.geometry) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        _s.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
        if (_s.center.distanceTo(_o.set(p.x, p.y, p.z)) > _s.radius + 0.9) continue;
      }
      this.near.push(o);
    }
    this.ray.far = 0.85;
    for (const y of [0, -0.45]) {
      this.ray.set(_o.set(p.x, p.y + y, p.z), dir);
      if (this.ray.intersectObjects(this.near, false).length) return true;
    }
    return false;
  }

  /** Down as he is, as anything falls, till the first of him's on something: and then he's limp again, to lie down on it. */
  private letDown(l: Lying, dt: number): void {
    const { e } = l;
    l.sink = Math.min(17, l.sink + 19 * dt);
    const step = l.sink * dt;
    let gap = Infinity;
    for (const [n, b] of e.ragdollParts()) {
      const main = n === 'torso' || n === 'pelvis';
      if (!main && l.snag.has(n)) continue;
      const h = this.down(b.position, step + 0.6, e);
      if (h) gap = Math.min(gap, h.distance - 0.12 - (main ? 0.17 : 0.1));
    }
    if (gap > step) {
      e.carryCorpse(-step, 0, 0, true);
      l.come += step;
      if (l.come < 1.2 || gap < 1e9) return;
      // (clear of whatever it was: limp again, and falling as fast as he was)
      const v = l.sink;
      l.sink = l.t = l.hung = 0;
      l.vy = -v;
      e.wakeCorpse();
      e.launch(_o.set(0, -v, 0), 0.8);
      return;
    }
    if (gap > 0) e.carryCorpse(-gap, 0, 0, true);
    l.sink = l.t = 0;
    l.vy = 0;
    if (!this.under(e, 0.3)) e.wakeCorpse();
  }
}
const _p = new THREE.Vector3();
const _s = new THREE.Sphere();
const _d = new THREE.Vector3();
const _o = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
