import * as THREE from 'three';
import type { Enemy } from './Enemy';

/**
 * What's on the end of the grabber's tongue, as a thing with weight.
 *
 * Two masses on a rod: where the tongue has hold of it (a man's chest, a
 * hound's middle), pulled about by the tongue as if on a stiff spring, and
 * its legs, hung off that and left behind by every swing. It reels in at a
 * speed that can be followed, orbits him rather than coming through him,
 * slides along what it's dragged against, and lands on it as hard as it was
 * really going. The same two masses, let go of, are the body in the air.
 *
 * Stepped at a fixed rate inside, so a swing is the same swing at 30, 60 or
 * 144 frames a second; it looks for walls once a frame, along the way it went.
 */

export interface GrabHit {
  point: THREE.Vector3;
  /** Out of the surface, back at whatever came at it. */
  normal: THREE.Vector3;
  object?: THREE.Object3D;
}

export interface GrabContact extends GrabHit {
  /** How fast it went into the surface (m/s, straight in). */
  speed: number;
  /** The way it was going. */
  dir: THREE.Vector3;
}

/** The level round it. */
export interface GrabWorld {
  /** The first solid thing along a line. */
  ray(from: THREE.Vector3, d: THREE.Vector3, len: number): GrabHit | null;
  /** Upright boxes it can't be inside (a room's colliders). */
  boxes?(): readonly { box: THREE.Box3; disabled?: boolean }[];
  /** Anything else it has to be kept out of (the lie of the land, a cave): moves `p`, and says which way out it was. */
  limit?(p: THREE.Vector3, r: number): THREE.Vector3 | null;
}

const STEP = 1 / 120;
const G = 19;
/** The tongue's pull: how quick it answers (rad/s), and how much it's damped (1 would never overshoot). */
const PULL = 11.5;
const DAMP = 0.72;
/** The most it can pull (m/s²): it's strong, but he weighs something. */
const ACC = 210;
/** How fast it reels in, and the fastest a swing goes. */
const REEL = 23;
const FAST = 27;
/** Never nearer him than this (level, from his eyes). */
const NEAR = 1.75;
/** How far off its spot before it's arrived, and how long before it's taken to have. */
const THERE = 1.2;
/** How far past its length the tongue will stretch (caught behind something) and for how long, before it slips off. */
const STRETCH = 3.4;
const SLIP = 0.55;

const UP = new THREE.Vector3(0, 1, 0);
const wrap = (a: number): number => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

export class GrabRig {
  /** Where the tongue has it, and the end of its legs. */
  readonly at = new THREE.Vector3();
  readonly foot = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  readonly fv = new THREE.Vector3();
  /** How it's turned, and the way its own up points. */
  readonly q = new THREE.Quaternion();
  readonly up = new THREE.Vector3(0, 1, 0);
  /** In front of him, the reel in over: from here it can be slammed. */
  arrived = false;
  /** The tongue's been stretched past what it'll take: it's slipped off. */
  slipped = false;
  /** On the floor (in the air it isn't; dragged along it, it is). */
  grounded = false;
  groundT = 0;
  age = 0;
  /** The fastest it's gone in the last moment. */
  private peak = 0;
  private strain = 0;
  /** Which way round him it's going, when he's turned right about. */
  private way = 0;
  private spin = 0;

  private want = new THREE.Vector3();
  private was = new THREE.Vector3();
  private a = new THREE.Vector3();
  private t1 = new THREE.Vector3();
  private t2 = new THREE.Vector3();
  private t3 = new THREE.Vector3();
  private dq = new THREE.Quaternion();
  private hits: GrabContact | null = null;

  constructor(
    /** From where it's held down to its legs' weight; its radius against a wall, and lying on the floor. */
    private readonly o: { drop: number; r: number; flat: number; head: number; front: 1 | -1 }
  ) {}

  /** Taken hold of, stood at `at` turned by `yaw`, going at `v`. */
  begin(at: THREE.Vector3, yaw: number, v?: THREE.Vector3): this {
    this.at.copy(at);
    this.up.set(0, 1, 0);
    this.foot.copy(at).y -= this.o.drop;
    if (v) this.v.copy(v);
    else this.v.set(0, 0, 0);
    this.fv.copy(this.v);
    this.q.setFromAxisAngle(UP, yaw);
    this.arrived = this.slipped = this.grounded = false;
    this.age = this.peak = this.strain = this.way = this.spin = this.groundT = 0;
    return this;
  }

  /** The way it's facing. */
  facing(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, 0, this.o.front).applyQuaternion(this.q);
  }

  get speed(): number {
    return this.v.length();
  }

  /**
   * A frame on the end of the tongue: hauled toward `out` metres off along
   * `dir` from his eye, going along with him as he walks (`carry`). Back
   * comes whatever it was swung into, if it was.
   */
  hold(dt: number, eye: THREE.Vector3, dir: THREE.Vector3, out: number, carry: THREE.Vector3, world: GrabWorld): GrabContact | null {
    this.age += dt;
    this.hits = null;
    const { at, v, want, a } = this;
    this.was.copy(at);
    const n = Math.max(1, Math.min(12, Math.ceil(dt / STEP - 1e-6)));
    const h = Math.min(dt, 0.1) / n;
    const level = Math.max(NEAR + 0.25, Math.hypot(dir.x, dir.z) * out);
    for (let i = 0; i < n; i++) {
      // Where it's wanted: along his look — but never straight there through him: round him, the way he turned
      const bx = at.x - eye.x;
      const bz = at.z - eye.z;
      const az = Math.atan2(bx, bz);
      let turn = wrap(Math.atan2(dir.x, dir.z) - az);
      if (this.way && Math.abs(turn) > 2.2 && Math.sign(turn) !== this.way) turn += this.way * Math.PI * 2;
      this.way = Math.abs(turn) > 0.3 ? Math.sign(turn) : 0;
      const to = az + THREE.MathUtils.clamp(turn, -1.2, 1.2);
      want.set(eye.x + Math.sin(to) * level, eye.y + THREE.MathUtils.clamp(dir.y * out, -1.15, 1.6), eye.z + Math.cos(to) * level);
      // The tongue: a damped spring with only so much strength, his own walking carried along for nothing
      a.subVectors(want, at).multiplyScalar(PULL * PULL);
      a.x -= (v.x - carry.x) * 2 * DAMP * PULL;
      a.y -= v.y * 2 * DAMP * PULL;
      a.z -= (v.z - carry.z) * 2 * DAMP * PULL;
      if (a.lengthSq() > ACC * ACC) a.setLength(ACC);
      a.y -= G * 0.5;
      v.addScaledVector(a, h);
      const top = this.arrived ? FAST : REEL;
      if (v.lengthSq() > top * top) v.setLength(top);
      at.addScaledVector(v, h);
      // Not into his face
      const d = Math.hypot(at.x - eye.x, at.z - eye.z);
      if (d < NEAR) {
        const nx = d > 1e-3 ? (at.x - eye.x) / d : -Math.sin(to);
        const nz = d > 1e-3 ? (at.z - eye.z) / d : -Math.cos(to);
        at.x = eye.x + nx * NEAR;
        at.z = eye.z + nz * NEAR;
        const into = (v.x - carry.x) * nx + (v.z - carry.z) * nz;
        if (into < 0) {
          v.x -= nx * into;
          v.z -= nz * into;
        }
      }
      this.trail(h);
    }
    if (!this.arrived && (at.distanceTo(want) < THERE || this.age > 1.4)) this.arrived = true;
    this.settleIn(world, 0.22, dt);
    // Dragged in over things, not stopped dead by the first table
    if (!this.arrived && this.hits && (this.hits as GrabContact).normal.y < 0.6) v.y = Math.max(v.y, 5.5);
    // Caught behind something, him walking off: it stretches, and it slips off
    const far = at.distanceTo(eye) - out;
    this.strain = far > STRETCH && (this.arrived || this.age > 1.4) ? this.strain + dt : Math.max(0, this.strain - dt * 2);
    if (this.strain > SLIP) this.slipped = true;
    this.peak = Math.max(this.speed, this.peak * Math.exp(-dt * 7));
    // Turned to face him, slowly swinging past it
    this.t1.set(eye.x - at.x, 0, eye.z - at.z);
    this.pose(dt, this.t1.normalize());
    return this.hits;
  }

  /** Thrown: with all the speed the swing gave it, a flick still counting for a moment after; with none, tossed off the way he's looking. */
  launch(look: THREE.Vector3, carry: THREE.Vector3, max = 22): void {
    const { v, fv, t1 } = this;
    t1.copy(v).sub(carry);
    const s = t1.length();
    if (s > 4.5) {
      const go = Math.max(s, THREE.MathUtils.lerp(s, this.peak, 0.6));
      v.multiplyScalar((go / Math.max(s, 1e-3)) * 1.12);
      v.y += 1.8;
    } else v.addScaledVector(look, 6.5).y += 2.2;
    if (v.length() > max) v.setLength(max);
    // The end that was held goes; the legs come after, over the top or under
    fv.copy(v).multiplyScalar(0.62).addScaledVector(t1.set(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5), 2 + v.length() * 0.16);
    this.grounded = false;
    this.groundT = 0;
    this.age = 0;
  }

  /** A frame in the air, or sliding to a stop on the floor. */
  fly(dt: number, world: GrabWorld): GrabContact | null {
    this.age += dt;
    this.hits = null;
    const { at, foot, v, fv, t1 } = this;
    this.was.copy(at);
    const n = Math.max(1, Math.min(12, Math.ceil(dt / STEP - 1e-6)));
    const h = Math.min(dt, 0.1) / n;
    for (let i = 0; i < n; i++) {
      v.y -= G * h;
      fv.y -= G * h;
      at.addScaledVector(v, h);
      foot.addScaledVector(fv, h);
      // The rod between them: the heavier end gives less
      t1.subVectors(foot, at);
      const len = t1.length();
      if (len < 1e-4) continue;
      const k = (len - this.o.drop) / len;
      at.addScaledVector(t1, k * 0.4);
      foot.addScaledVector(t1, -k * 0.6);
      v.addScaledVector(t1, (k * 0.4) / h);
      fv.addScaledVector(t1, (-k * 0.6) / h);
    }
    this.grounded = false;
    this.settleIn(world, 0.2, dt);
    if (this.grounded) {
      this.groundT += dt;
      const f = Math.exp(-dt * 5.5);
      v.x *= f;
      v.z *= f;
      fv.x *= f;
      fv.z *= f;
    }
    this.pose(dt, null);
    return this.hits;
  }

  /** The legs, hanging off the end that's held, left behind by where it goes. */
  private trail(h: number): void {
    const { at, foot, fv, t2 } = this;
    // (nor are his legs going over his head: past level they're soon down again)
    fv.y -= G * (foot.y > at.y - this.o.drop * 0.25 ? 7 : 1.3) * h;
    // (he's not a rope: he damps his own swinging)
    const k = 1 - Math.exp(-4.2 * h);
    fv.x += (this.v.x - fv.x) * k;
    fv.y += (this.v.y - fv.y) * k;
    fv.z += (this.v.z - fv.z) * k;
    t2.copy(foot);
    foot.addScaledVector(fv, h);
    const d = this.t3.subVectors(foot, at);
    const len = d.length();
    if (len > 1e-4) foot.copy(at).addScaledVector(d, this.o.drop / len);
    else foot.copy(at).y -= this.o.drop;
    fv.subVectors(foot, t2).divideScalar(h);
  }

  /** Where it's got to, put right by what's in the way: along the way it went, its head, its legs. */
  private settleIn(world: GrabWorld, bounce: number, dt: number): void {
    const { at, foot, v, fv, was, t1, t2 } = this;
    const { r, flat } = this.o;
    const aimed = this.a.copy(at);
    const mv = t1.subVectors(at, was);
    at.copy(was);
    for (let pass = 0; pass < 2; pass++) {
      const L = mv.length();
      if (L < 1e-5) break;
      const d = t2.copy(mv).divideScalar(L);
      const hit = world.ray(at, d, L + r);
      if (!hit) {
        at.add(mv);
        break;
      }
      const nrm = hit.normal;
      const clear = nrm.y > 0.6 ? flat : r;
      const into = -d.dot(nrm);
      const s = this.t3.subVectors(at, hit.point).dot(nrm);
      const go = into > 1e-3 ? THREE.MathUtils.clamp((s - clear) / into, 0, L) : L;
      if (go >= L) {
        at.add(mv);
        break;
      }
      at.addScaledVector(d, go);
      if (s < clear) at.addScaledVector(nrm, Math.min(0.08, clear - s));
      this.strike(hit, d, bounce);
      // What's left of the way, along the surface
      mv.copy(d).multiplyScalar(L - go);
      mv.addScaledVector(nrm, -mv.dot(nrm));
    }
    // Clear of the boxes it's come alongside (a ray's as thin as a hair, and he isn't)
    const boxes = world.boxes?.();
    if (boxes)
      for (const { box, disabled } of boxes) {
        if (disabled || at.y > box.max.y + r || at.y < box.min.y - r || at.x > box.max.x + r || at.x < box.min.x - r || at.z > box.max.z + r || at.z < box.min.z - r) continue;
        const c = box.clampPoint(at, t1);
        const away = t2.subVectors(at, c);
        const d = away.length();
        const clear = Math.abs(away.y) > d * 0.7 ? flat : r;
        if (d >= clear) continue;
        if (d > 1e-4) away.divideScalar(d);
        else {
          // Right inside it: out by the nearest side, if that's near
          const xl = at.x - box.min.x;
          const xh = box.max.x - at.x;
          const zl = at.z - box.min.z;
          const zh = box.max.z - at.z;
          const yh = box.max.y - at.y;
          const m = Math.min(xl, xh, zl, zh, yh);
          if (m > 0.7) continue;
          away.set(m === xl ? -1 : m === xh ? 1 : 0, m === yh ? 1 : 0, m === zl ? -1 : m === zh ? 1 : 0);
          at.addScaledVector(away, m);
        }
        at.addScaledVector(away, clear - d);
        const speed = -v.dot(away);
        if (speed > 0) this.strike({ point: at.clone().addScaledVector(away, -clear), normal: away.clone() }, t1.copy(v).normalize(), bounce);
      }
    if (world.limit) {
      const n = world.limit(at, r);
      if (n && v.dot(n) < 0) this.strike({ point: at.clone().addScaledVector(n, n.y > 0.6 ? -flat : -r), normal: n.clone() }, t1.copy(v).normalize(), bounce);
    }
    // Its head, under a ceiling
    if (this.o.head > 0 && at.y > was.y - 0.02) {
      const over = world.ray(at, this.up, this.o.head);
      if (over && over.normal.y < -0.4) {
        const s = this.t3.subVectors(at, over.point).dot(over.normal);
        const need = this.o.head * Math.max(0, -this.up.dot(over.normal)) - s;
        if (need > 0) {
          at.addScaledVector(over.normal, need);
          this.strike(over, t1.copy(v).normalize(), bounce);
        }
      }
    }
    foot.add(t1.subVectors(at, aimed));
    // Its legs: laid along whatever they've met, not through it
    const reach = t1.subVectors(foot, at);
    const len = reach.length() || 1;
    const down = world.ray(at, reach.divideScalar(len), this.o.drop + 0.1);
    if (down) {
      const nrm = down.normal;
      const s = Math.max(0, t2.subVectors(at, down.point).dot(nrm) - 0.1);
      if (s < this.o.drop) {
        const side = reach.addScaledVector(nrm, -reach.dot(nrm));
        if (side.lengthSq() < 1e-4) {
          // (straight at it: off the way it's trailing)
          side.copy(v).negate().addScaledVector(nrm, v.dot(nrm));
          if (side.lengthSq() < 1e-4) side.set(nrm.y, nrm.z, nrm.x).addScaledVector(nrm, -(nrm.y * nrm.x + nrm.z * nrm.y + nrm.x * nrm.z));
        }
        side.normalize();
        foot.copy(at).addScaledVector(nrm, -s).addScaledVector(side, Math.sqrt(this.o.drop * this.o.drop - s * s));
        const into = fv.dot(nrm);
        if (into < 0) fv.addScaledVector(nrm, -into * 1.1);
        fv.multiplyScalar(Math.exp(-dt * 6));
      }
    }
  }

  /** Into something: the speed it had that way taken off it (a bit given back), a scrape's worth off the rest; kept if it's the hardest this frame. */
  private strike(hit: GrabHit, dir: THREE.Vector3, bounce: number): void {
    const { v } = this;
    const n = hit.normal;
    if (n.y > 0.6) this.grounded = true;
    const into = -v.dot(n);
    if (into <= 0) return;
    if (!this.hits || into > this.hits.speed) this.hits = { point: hit.point.clone(), normal: n.clone(), object: hit.object, speed: into, dir: dir.clone() };
    v.addScaledVector(n, into);
    v.multiplyScalar(n.y > 0.6 ? 0.96 : 0.9);
    v.addScaledVector(n, into * (into > 3 ? bounce : 0));
  }

  /** Turned the way its two ends lie; on the tongue, brought round to `face`. */
  private pose(dt: number, face: THREE.Vector3 | null): void {
    const u = this.t2.subVectors(this.at, this.foot).normalize();
    this.dq.setFromUnitVectors(this.up, u);
    this.q.premultiply(this.dq);
    this.up.copy(u);
    if (face) {
      const f = this.facing(this.t3);
      const want = this.a.copy(face).addScaledVector(u, -face.dot(u));
      if (want.lengthSq() > 0.02) {
        want.normalize();
        const ang = Math.atan2(this.t1.crossVectors(f, want).dot(u), f.dot(want));
        const k = Math.min(dt, 1 / 30);
        this.spin += (ang * 46 - this.spin * 8) * k;
        this.q.premultiply(this.dq.setFromAxisAngle(u, this.spin * dt));
      }
    } else if (this.grounded) {
      // Rolled over onto his back, or his front, whichever he's nearer
      const f = this.facing(this.t3);
      const want = this.a.set(0, f.y >= 0 ? 1 : -1, 0).addScaledVector(u, f.y >= 0 ? -u.y : u.y);
      if (want.lengthSq() > 0.05) {
        want.normalize();
        const ang = Math.atan2(this.t1.crossVectors(f, want).dot(u), f.dot(want));
        this.q.premultiply(this.dq.setFromAxisAngle(u, ang * Math.min(1, dt * 9)));
      }
    }
    this.q.normalize();
  }
}

// ---------------------------------------------------------------- a man on it

/** Where the tongue has a man: this far up him. */
export const CHEST = 1.15;
/** How far out in front he's held. */
export const HOLD_OUT = 3.4;
/** Swung into something at this (m/s, straight into it): hurt; and dead. */
export const SLAM_HURT = 4;
export const SLAM_KILL = 9.5;

const EUL = new THREE.Euler();
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

export const manRig = (): GrabRig => new GrabRig({ drop: 1.0, r: 0.42, flat: 0.21, head: 0.66, front: -1 });

/** The man where the rig has him. */
export function seatMan(e: Enemy, rig: GrabRig): void {
  e.root.quaternion.copy(rig.q);
  e.position.copy(rig.at).addScaledVector(rig.up, -CHEST);
}

/**
 * Hung by the chest off the end of it: both hands at the thing that's got
 * him, legs kicking for a floor that isn't there; whipped round fast, his
 * arms go out and his legs just trail.
 */
export function dangle(e: Enemy, t: number, speed: number): void {
  const k = THREE.MathUtils.smoothstep(speed, 6, 15);
  const w = (f: number, a: number): number => Math.sin(t * f + a);
  const kick = 1 - k * 0.8;
  e.pose = {
    handR: V(0.09 + w(17, 0) * 0.03, 1.2 + w(13, 1) * 0.04, -0.3).lerp(V(0.55, 1.5 + w(9, 0) * 0.08, 0.02), k),
    handL: V(-0.09 + w(15, 2) * 0.03, 1.16 + w(12, 3) * 0.05, -0.3).lerp(V(-0.55, 1.45 + w(8, 2) * 0.08, 0.05), k),
    curl: 0.85 - 0.5 * k,
    head: EUL.clone().set(0.12 + w(7, 0) * 0.14 + 0.25 * k, w(5.3, 1) * 0.3 * (1 - k), w(6.1, 2) * 0.14),
    lean: 0.05 + w(8, 1) * 0.05,
    liftL: Math.max(0, 0.36 + 0.42 * w(11, 0)) * kick,
    liftR: Math.max(0, 0.36 + 0.42 * w(11, 2.6)) * kick
  };
}

/** A man let go of: in the air, on the floor, getting up. */
export class ThrownMan {
  phase: 'fly' | 'down' | 'up' = 'fly';
  t = 0;
  /** The highest he's been, and the floor he's on. */
  top: number;
  floor = 0;
  private q0 = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private feet = V();
  private mid = V();
  private yaw = 0;

  constructor(
    readonly e: Enemy,
    readonly rig: GrabRig
  ) {
    this.top = rig.at.y;
  }

  /** The middle of him. */
  get at(): THREE.Vector3 {
    return this.rig.at;
  }

  get v(): THREE.Vector3 {
    return this.rig.v;
  }

  /**
   * One frame. `on.hit`: he's gone into something upright, or a ceiling,
   * hard; `on.land`: he's come down (`fell`: how far; true back: leave him
   * be, he's dead); `on.up`: he's on his feet again. False once he's done
   * with. `ride`: how the floor's moved under him, if it has.
   */
  update(dt: number, world: GrabWorld, on: { hit(c: GrabContact): void; land(speed: number, fell: number): boolean; rise?(): void; up(): void }, ride?: (at: THREE.Vector3, floor: number) => number | null): boolean {
    const { e, rig } = this;
    this.t += dt;
    if (this.phase === 'fly') {
      const c = rig.fly(dt, world);
      this.top = Math.max(this.top, rig.at.y);
      if (c && c.normal.y <= 0.6 && c.speed > 3) on.hit(c);
      if (c && c.normal.y > 0.6) this.floor = c.point.y;
      if (c && c.normal.y > 0.6 && (c.speed > 3 || rig.groundT < dt * 1.5)) {
        if (on.land(c.speed, this.top - this.floor)) return false;
        this.top = this.floor;
      }
      const w = (f: number, a: number): number => Math.sin(this.t * f + a);
      const slack = rig.grounded ? 0.35 : 1;
      e.pose = {
        handR: V(0.5, 1.45 + w(9, 0) * 0.16 * slack, -0.12 + w(7, 1) * 0.2 * slack),
        handL: V(-0.5, 1.4 + w(8, 2) * 0.16 * slack, -0.1 + w(10, 0) * 0.2 * slack),
        curl: 0.35,
        head: EUL.clone().set(0.1 + w(6, 1) * 0.18 * slack, w(5, 0) * 0.2 * slack, w(7, 2) * 0.12 * slack),
        liftL: Math.max(0, 0.3 + w(8, 0) * 0.3) * slack,
        liftR: Math.max(0, 0.3 + w(9, 2) * 0.3) * slack
      };
      seatMan(e, rig);
      if ((rig.grounded && (rig.v.lengthSq() < 1.6 || rig.groundT > 1.1)) || this.t > 6) {
        this.phase = 'down';
        this.t = 0;
      }
      return true;
    }
    const f = ride?.(rig.at, this.floor);
    if (f !== null && f !== undefined) {
      rig.at.y += f - this.floor;
      rig.foot.y += f - this.floor;
      this.floor = f;
    }
    if (this.phase === 'down') {
      rig.fly(dt, world);
      seatMan(e, rig);
      // Winded: an arm over his ribs, the other out where it fell
      const k = Math.min(1, this.t * 4);
      e.pose = { handR: V(0.5, 1.4, -0.1).lerp(V(0.12, 1.12, -0.24), k), handL: V(-0.5, 1.4, -0.1).lerp(V(-0.52, 1.2, -0.06), k), curl: 0.5, liftL: 0.35 * k, head: EUL.clone().set(0.1, Math.sin(this.t * 2) * 0.35, 0) };
      if (this.t > 1.1) {
        this.phase = 'up';
        this.t = 0;
        this.q0.copy(rig.q);
        // Up the way a man gets up: off his back he sits up facing his feet, off his front he pushes up facing his head
        const back = rig.facing().y >= 0;
        const h = V(rig.up.x, 0, rig.up.z);
        if (h.lengthSq() < 1e-3) h.copy(rig.facing()).setY(0);
        if (back) h.negate();
        this.yaw = Math.atan2(-h.x, -h.z);
        this.q1.setFromAxisAngle(UP, this.yaw);
        this.feet.copy(e.position);
        this.mid.set(THREE.MathUtils.lerp(e.position.x, rig.at.x, 0.55), this.floor, THREE.MathUtils.lerp(e.position.z, rig.at.z, 0.55));
        on.rise?.();
      }
      return true;
    }
    const k = Math.min(1, this.t / 0.85);
    const s = k * k * (3 - 2 * k);
    const fold = Math.sin(Math.PI * Math.min(1, k * 1.08));
    e.root.quaternion.slerpQuaternions(this.q0, this.q1, Math.min(1, s * 1.25));
    e.position.lerpVectors(this.feet, this.mid, s);
    e.position.y = THREE.MathUtils.lerp(this.feet.y, this.floor, s);
    e.pose = { crouch: Math.max(0, fold), lean: -0.5 * Math.max(0, fold), handR: V(0.12, 1.12, -0.24).lerp(V(0.24, 0.95, -0.28), s), handL: V(-0.52, 1.2, -0.06).lerp(V(-0.24, 0.92, -0.3), s), curl: 0.4 };
    if (k < 1) return true;
    e.root.rotation.set(0, this.yaw, 0, 'XYZ');
    e.position.set(this.mid.x, this.floor, this.mid.z);
    e.pose = null;
    on.up();
    return false;
  }
}

/** The nearest the stretch a→b comes to the line up a standing man, if it's within `rad` of it: how far along it is (0..1). */
export function brushes(a: THREE.Vector3, b: THREE.Vector3, feet: THREE.Vector3, rad: number, lo = 0.35, hi = 1.7): number | null {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const k = l2 > 1e-8 ? THREE.MathUtils.clamp(((feet.x - a.x) * dx + (feet.z - a.z) * dz) / l2, 0, 1) : 0;
  const y = a.y + (b.y - a.y) * k;
  const gx = a.x + dx * k - feet.x;
  const gz = a.z + dz * k - feet.z;
  const gy = Math.max(0, feet.y + lo - y, y - feet.y - hi);
  return gx * gx + gz * gz + gy * gy < rad * rad ? k : null;
}

/**
 * Who a shot at the crosshair is meant for: the one it's on, or the one it's
 * nearest to missing (within half a metre or so, more further off).
 */
export function preyUnder(eye: THREE.Vector3, dir: THREE.Vector3, far: number, among: Iterable<Enemy>): Enemy | null {
  let best: Enemy | null = null;
  let score = 1;
  for (const e of among) {
    const c = e.position;
    const x = c.x - eye.x;
    const y = c.y + 1.1 - eye.y;
    const z = c.z - eye.z;
    const along = x * dir.x + y * dir.y + z * dir.z;
    if (along < 0.5 || along > far + 0.6) continue;
    const ox = x - dir.x * along;
    const oy = y - dir.y * along;
    const oz = z - dir.z * along;
    // (taller than he's wide)
    const off = Math.hypot(Math.hypot(ox, oz), Math.max(0, Math.abs(oy) - 0.6)) / (0.55 + along * 0.022);
    if (off < score) {
      score = off;
      best = e;
    }
  }
  return best;
}
