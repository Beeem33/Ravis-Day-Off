import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type { Enemy } from '../entities/Enemy';

/** Those who've died in a level's world, since it was last looked at (Enemy.die puts them there). */
export type Fallen = CANNON.World & { fallen?: Enemy[] };

interface Lying {
  e: Enemy;
  /** What he's on, if that's something that moves, and where it was. */
  on: THREE.Object3D | null;
  at: THREE.Vector3;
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
 * what's below. His blood's not pooled till he's lying on something.
 */
export class LaidOut {
  private all: Lying[] = [];
  private ray = new THREE.Raycaster();

  constructor(
    private o: {
      shootables: () => THREE.Object3D[];
      /** What he's on is done for (a lift cut loose): he's let go of. */
      gone: (on: THREE.Object3D) => boolean;
      pool: (e: Enemy) => void;
      /** Below this there's nothing: he's taken away. */
      bottom: () => number;
    }
  ) {}

  /** A pool under him once he's lying on something. */
  bleeds(e: Enemy): void {
    const l = this.all.find((x) => x.e === e);
    if (!l) this.o.pool(e);
    else if (l.pool === 'no') l.pool = 'due';
  }

  private down(p: { x: number; y: number; z: number }, far: number, e: Enemy): THREE.Intersection | null {
    this.ray.set(new THREE.Vector3(p.x, p.y + 0.12, p.z), new THREE.Vector3(0, -1, 0));
    this.ray.far = far + 0.12;
    for (const h of this.ray.intersectObjects(this.o.shootables(), false)) if (h.object.userData.enemy !== e && !h.object.userData.glass) return h;
    return null;
  }

  /** What's under his chest, or his seat. */
  under(e: Enemy, far = REACH): THREE.Intersection | null {
    for (const n of ['torso', 'pelvis']) {
      const b = e.ragdollPart(n);
      const h = b && this.down(b.position, far, e);
      if (h) return h;
    }
    return null;
  }

  update(world: Fallen, dt: number): void {
    if (world.fallen?.length) for (const e of world.fallen.splice(0)) this.all.push({ e, on: null, at: new THREE.Vector3(), gun: false, firm: false, t: 0, tips: 0, sink: 0, pool: 'no' });
    let looked = false;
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
      e.followGun();
      if (!e.settled) {
        l.on = null;
        l.firm = false;
        l.sink = l.t = 0;
        continue;
      }
      if (l.sink) {
        this.letDown(l, dt);
        continue;
      }
      if (l.on) {
        if (!l.on.parent || this.o.gone(l.on)) {
          l.on = null;
          l.firm = false;
          e.wakeCorpse();
          continue;
        }
        const p = l.on.getWorldPosition(_p);
        if (p.distanceToSquared(l.at) > 1e-9) {
          e.carryCorpse(p.y - l.at.y, p.x - l.at.x, p.z - l.at.z, l.gun);
          l.at.copy(p);
        }
      }
      // (one a frame, and each only now and then: the first time, there and then)
      l.t -= dt;
      if (l.firm && (l.t > 0 || looked || e.isParked)) continue;
      if (l.firm) looked = true;
      l.t = 1.8 + Math.random() * 0.5;
      const h = this.under(e);
      if (h) {
        l.firm = true;
        const who = h.object.userData.enemy as Enemy | undefined;
        const on = who ? (this.all.find((x) => x.e === who)?.on ?? null) : ((h.object.userData.carry as THREE.Object3D | undefined) ?? null);
        if (on !== l.on) {
          l.on = on;
          if (on) {
            on.getWorldPosition(l.at);
            const g = e.dropped;
            l.gun = !!g && this.down(g.position, 0.5, e)?.object.userData.carry === on;
          }
        }
        if (l.pool === 'due') {
          l.pool = 'done';
          this.o.pool(e);
        }
        continue;
      }
      // Hung up by something (a rope he's tangled in), or nothing's known about what's under him at all: left as he is
      if (this.held(world, e) || !this.down(chest.position, 90, e)) {
        l.firm = true;
        if (l.pool === 'due') {
          l.pool = 'done';
          this.o.pool(e);
        }
        continue;
      }
      l.on = null;
      l.firm = false;
      if (l.tips++ < 2) this.tip(e);
      else l.sink = 0.6;
    }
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
    c.setY(0).normalize().multiplyScalar(1.7).setY(0.5);
    e.wakeCorpse();
    e.launch(c, 2);
  }

  /** Down as he is, as anything falls, to the first thing under his chest. */
  private letDown(l: Lying, dt: number): void {
    const b = l.e.ragdollPart('torso')!;
    l.sink = Math.min(17, l.sink + 19 * dt);
    const step = l.sink * dt;
    const h = this.down(b.position, step + 0.6, l.e);
    const gap = h ? h.distance - 0.12 : Infinity;
    if (gap - step <= 0.17) {
      l.e.carryCorpse(-Math.max(0, gap - 0.17), 0, 0, true);
      l.sink = l.t = 0;
      return;
    }
    l.e.carryCorpse(-step, 0, 0, true);
  }
}
const _p = new THREE.Vector3();
