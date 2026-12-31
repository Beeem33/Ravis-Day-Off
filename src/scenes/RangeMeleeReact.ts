import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type { Enemy } from '../entities/Enemy';
import type { CutReact } from '../entities/QuickMeleeV2Arms';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const sm = THREE.MathUtils.smoothstep;
const c01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * How each knife cut (V) takes a man down, in every level and the range. Every one of them
 * has his hands go to where the knife went in and stay there all the way
 * down, and every one goes down its own way:
 *
 * - chestL / chestR (the forehand and the backhand across his chest): spun
 *   round with the cut, a hand clamped across the slash and the other arm
 *   thrown out, two staggering steps the way the blade went, and over
 *   sideways.
 * - throat: both hands at his neck, his head thrown back, a step back, down
 *   onto his knees and over onto his face.
 * - gut: doubled right over both hands, a stumble back, knees, face down.
 * - face: a hand slapped over his face as his head snaps back, arched
 *   backwards, reeling back two steps, and flat on his back.
 *
 * Driven through the enemy's held pose (Enemy.pose), as RangeDeaths does;
 * at the end the ragdoll takes over from the pose he's in, hands still on it.
 */
interface Script {
  /** Where on him (body frame: +x his right, −z his front, y up). */
  wound: THREE.Vector3;
  part: 'torso' | 'head';
  /** Which hands clutch it: his right, his left, or both. */
  hands: 'R' | 'L' | 'both';
  /** Seconds: jolted, staggering, going down. */
  hitT: number;
  stagT: number;
  downT: number;
  /** Which way his steps take him, from the blow: along it, or straight back from Ravi. */
  steps: 'push' | 'back';
  stride: number;
  /** Spun round (rad, + to his left) over the jolt and the stagger. */
  spin: number;
  /** Bent forward (+) or arched back (−): in the jolt, the stagger, going down. */
  lean: [number, number, number];
  /** Head (rad, + chin up), the same three. */
  head: [number, number, number];
  /** Onto his knees first. */
  knees: boolean;
  /** Which way he goes over: along the blow, forward onto his face, or back. */
  fall: 'push' | 'forward' | 'back';
}

const SCRIPTS: Record<CutReact, Script> = {
  // Ravi's forehand runs right to left: across the man, from his left shoulder down to his right side
  chestL: {
    wound: V(0.06, 1.28, -0.14),
    part: 'torso',
    hands: 'L',
    hitT: 0.16,
    stagT: 0.55,
    downT: 0.32,
    steps: 'push',
    stride: 0.7,
    spin: -1.5,
    lean: [-0.15, 0.45, 0.7],
    head: [0.35, -0.25, -0.1],
    knees: false,
    fall: 'push'
  },
  chestR: {
    wound: V(-0.06, 1.28, -0.14),
    part: 'torso',
    hands: 'R',
    hitT: 0.16,
    stagT: 0.55,
    downT: 0.32,
    steps: 'push',
    stride: 0.7,
    spin: 1.5,
    lean: [-0.15, 0.45, 0.7],
    head: [0.35, -0.25, -0.1],
    knees: false,
    fall: 'push'
  },
  throat: {
    wound: V(0, 1.5, -0.08),
    part: 'head',
    hands: 'both',
    hitT: 0.2,
    stagT: 0.45,
    downT: 0.55,
    steps: 'back',
    stride: 0.45,
    spin: 0.3,
    lean: [-0.25, 0.2, 0.55],
    head: [0.55, 0.3, -0.35],
    knees: true,
    fall: 'forward'
  },
  gut: {
    wound: V(0, 1.05, -0.15),
    part: 'torso',
    hands: 'both',
    hitT: 0.18,
    stagT: 0.45,
    downT: 0.55,
    steps: 'back',
    stride: 0.38,
    spin: 0,
    lean: [0.6, 0.9, 1.0],
    head: [-0.2, -0.35, -0.45],
    knees: true,
    fall: 'forward'
  },
  // The rising backhand runs low left to high right on Ravi's side: up across the man's right cheek
  face: {
    wound: V(-0.04, 1.66, -0.1),
    part: 'head',
    hands: 'R',
    hitT: 0.18,
    stagT: 0.6,
    downT: 0.3,
    steps: 'back',
    stride: 0.6,
    spin: 0.9,
    lean: [-0.45, -0.3, -0.5],
    head: [0.7, 0.45, 0.6],
    knees: false,
    fall: 'back'
  }
};

interface Reacting {
  e: Enemy;
  s: Script;
  kind: CutReact;
  t: number;
  /** The hitbox the hands go to, and the wound on it, in its own frame. */
  box: THREE.Object3D;
  local: THREE.Vector3;
  /** Out of him at the wound (box frame). */
  out: THREE.Vector3;
  /** The blow, flat (world). */
  push: THREE.Vector3;
  /** The shove it gave him (world m/s), dying away. */
  shove: THREE.Vector3;
  /** Which way his steps go (world, flat). */
  travel: THREE.Vector3;
  yaw0: number;
  /** Toward Ravi when it landed (world, flat). */
  toRavi: THREE.Vector3;
  w: number;
  seed: number;
  /** A level's: he's dead to it already (Enemy.staggering), and this puts him on the floor. */
  deferred: boolean;
  /** When he next looks where he's going, whether there's something there, and the floor he last found under him. */
  nextLook: number;
  stuck: boolean;
  floorY: number;
}

/** The walk cycle's ground speed at stride w (as RangeDeaths). */
const groundSpeed = (w: number): number => 2 * 0.82 * Math.sin(0.55 * w) * ((7.5 * (0.5 + w)) / Math.PI);

export class RangeMeleeReact {
  private on = new Map<Enemy, Reacting>();
  private static _a = new THREE.Vector3();
  private static _b = new THREE.Vector3();
  private static _q = new THREE.Quaternion();
  private static _e = new THREE.Euler();

  constructor(
    private readonly o: {
      world: CANNON.World;
      /** The range's hall, to stay in. */
      halfW?: number;
      back?: number;
      front?: number;
      /** A level's walls instead: something in the way from a to b, or no floor at b? */
      blocked?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
      /** The floor under his feet there (null: none). */
      floor?: (p: THREE.Vector3) => number | null;
      /** He's gone down: the ragdoll has him. */
      fell?: (e: Enemy) => void;
      owned: (e: Enemy) => boolean;
      groan: (k: number) => void;
    }
  ) {}

  /** All of them. */
  get men(): Enemy[] {
    return [...this.on.keys()];
  }

  has(e: Enemy): boolean {
    return this.on.has(e);
  }

  forget(e: Enemy): void {
    if (!this.on.delete(e)) return;
    e.pose = null;
    e.setWalk(0);
    e.walkDir = 0;
    e.setKneeling(false);
  }

  reset(): void {
    for (const e of [...this.on.keys()]) this.forget(e);
  }

  /** What he's on has moved, and he's been moved with it: so has the floor he thinks he's on. */
  shift(e: Enemy, by: THREE.Vector3): void {
    const r = this.on.get(e);
    if (r) r.floorY += by.y;
  }

  /** The knife's gone in: `push` the blow (world), `from` where Ravi is. */
  start(e: Enemy, kind: CutReact, push: THREE.Vector3, from: THREE.Vector3, deferred = false): boolean {
    if (this.on.has(e)) return false;
    const s = SCRIPTS[kind];
    e.root.updateMatrixWorld(true);
    const point = e.root.localToWorld(s.wound.clone());
    const box = this.boxAt(e, point, s.part);
    if (!box) return false;
    box.updateWorldMatrix(true, false);
    const local = box.worldToLocal(point.clone());
    const facing = V(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    const out = box.worldToLocal(point.clone().add(facing)).sub(local).normalize();
    const flat = V(push.x, 0, push.z);
    if (flat.lengthSq() < 1e-6) flat.copy(facing).negate();
    flat.normalize();
    const toRavi = from.clone().sub(e.position).setY(0);
    if (toRavi.lengthSq() < 1e-6) toRavi.copy(facing);
    toRavi.normalize();
    const travel = s.steps === 'push' ? flat.clone().lerp(toRavi.clone().negate(), 0.25).normalize() : toRavi.clone().negate();
    this.on.set(e, {
      e,
      s,
      kind,
      t: 0,
      box,
      local,
      out,
      push: flat,
      shove: flat.clone().multiplyScalar(2.6),
      travel,
      yaw0: e.yaw,
      toRavi,
      w: 0,
      seed: Math.random() * 100,
      deferred,
      nextLook: 0,
      stuck: false,
      floorY: e.position.y
    });
    e.setAiming(false);
    e.dropGun(this.o.world, flat.clone().multiplyScalar(0.6));
    e.woundAlive(point, push);
    e.flinch(1);
    e.setAgony(1);
    this.o.groan(0.9);
    return true;
  }

  private boxAt(e: Enemy, point: THREE.Vector3, part: string): THREE.Object3D | null {
    let best: THREE.Object3D | null = null;
    let bestD = Infinity;
    const p = RangeMeleeReact._a;
    for (const m of e.parts as THREE.Mesh[]) {
      if (!m.geometry || (m.userData.part !== part && m.userData.part !== 'torso' && m.userData.part !== 'head')) continue;
      m.updateWorldMatrix(true, false);
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      p.copy(point);
      m.worldToLocal(p);
      g.boundingBox!.clampPoint(p, p);
      m.localToWorld(p);
      // The part asked for wins a tie
      const dd = p.distanceToSquared(point) + (m.userData.part === part ? 0 : 0.01);
      if (dd < bestD) {
        bestD = dd;
        best = m;
      }
    }
    return best;
  }

  update(dt: number): void {
    for (const r of [...this.on.values()]) {
      if (r.deferred && (!r.e.staggering || !r.e.root.parent)) {
        // (taken out of the level meanwhile)
        this.on.delete(r.e);
        if (r.e.staggering) r.e.abandonStagger();
        continue;
      }
      if ((!r.deferred && !r.e.alive) || this.o.owned(r.e)) {
        this.forget(r.e);
        continue;
      }
      r.t += dt;
      this.step(r, dt);
    }
  }

  private step(r: Reacting, dt: number): void {
    const { e, s } = r;
    const t = r.t;
    const hit = c01(t / s.hitT);
    const stag = c01((t - s.hitT) / s.stagT);
    const down = c01((t - s.hitT - s.stagT) / s.downT);
    const wob = Math.sin(t * 9 + r.seed) * 0.5 + Math.sin(t * 5.3 + r.seed) * 0.5;

    // ---- Where he goes: knocked along the blow, then his steps, then nowhere
    const pos = e.position;
    // (a level's walls, its desks, the edge of a drop: looked for just ahead, and he stops short of them)
    if (this.o.blocked && t >= r.nextLook) {
      r.nextLook = t + 0.12;
      const y = this.o.floor?.(pos) ?? null;
      if (y !== null && Math.abs(y - r.floorY) < 0.4) r.floorY = y;
      if (r.shove.lengthSq() > 0.02 && this.o.blocked(pos, RangeMeleeReact._a.copy(r.push).multiplyScalar(0.6).add(pos))) r.shove.set(0, 0, 0);
      r.stuck = this.o.blocked(pos, RangeMeleeReact._a.copy(r.travel).multiplyScalar(0.6).add(pos));
    }
    r.shove.multiplyScalar(Math.exp(-dt * 6));
    pos.addScaledVector(r.shove, dt);
    if (this.o.floor) pos.y += (r.floorY - pos.y) * Math.min(1, dt * 10);
    if (r.stuck) r.w = 0;
    const want = !r.stuck && t > s.hitT * 0.6 && down < 0.6 ? s.stride * (1 - 0.5 * stag) * (1 - down) : 0;
    r.w += (want - r.w) * Math.min(1, dt * 9);
    e.setWalk(r.w);
    // Off the walls
    const { halfW, back, front } = this.o;
    const hall = halfW !== undefined && back !== undefined && front !== undefined;
    if (hall) {
      const W = halfW - 1.2;
      if ((pos.x > W && r.travel.x > 0) || (pos.x < -W && r.travel.x < 0)) r.travel.x = -r.travel.x;
      if ((pos.z > front - 1.2 && r.travel.z > 0) || (pos.z < back + 1.2 && r.travel.z < 0)) r.travel.z = -r.travel.z;
    }
    pos.addScaledVector(r.travel, groundSpeed(r.w) * 0.8 * dt);
    if (hall) {
      pos.x = THREE.MathUtils.clamp(pos.x, -halfW + 0.6, halfW - 0.6);
      pos.z = THREE.MathUtils.clamp(pos.z, back + 0.6, front - 0.6);
    }
    // Spun round with it: most of the turn in the jolt, the rest as he staggers
    const spin = s.spin * (0.7 * sm(hit, 0, 1) + 0.3 * sm(stag, 0, 1));
    e.yaw = r.yaw0 + spin;
    e.root.rotation.y = e.yaw;
    const lx = r.travel.x * Math.cos(e.yaw) - r.travel.z * Math.sin(e.yaw);
    const lz = r.travel.x * Math.sin(e.yaw) + r.travel.z * Math.cos(e.yaw);
    e.walkDir = Math.atan2(lx, -lz);

    // ---- His body
    const jolt = Math.sin(c01(t / 0.18) * Math.PI);
    const lean = s.lean[0] * jolt * (1 - stag) + s.lean[1] * sm(t, s.hitT * 0.5, s.hitT + 0.25) * (1 - down) + s.lean[2] * sm(down, 0, 1) + 0.04 * wob * stag;
    const headPitch = s.head[0] * jolt + s.head[1] * sm(stag, 0, 0.5) * (1 - down) + s.head[2] * down;
    if (s.knees && down > 0.15) e.setKneeling(true);
    const crouch = s.knees ? 0.18 * sm(stag, 0.4, 1) * (1 - sm(down, 0.1, 0.3)) : 0.3 * sm(down, 0, 1);
    const twist = (s.spin > 0 ? 1 : s.spin < 0 ? -1 : 0) * 0.35 * jolt + 0.05 * wob;
    const hunch = Math.max(0, lean);
    const shift = V(0, -0.08 * hunch, -0.12 * hunch);
    const pose: NonNullable<Enemy['pose']> = { lean: -lean, crouch, stance: 0.25 * (1 - sm(t, 0, 0.3)), twist, shift, curl: 0.55 };

    // ---- His hands: on it, the other out for balance unless it's on it too
    const reach = sm(t, 0.02, 0.2);
    e.root.updateMatrixWorld(true);
    r.box.updateWorldMatrix(true, false);
    const at = (off: number, lift = 0, across = 0): THREE.Vector3 => {
      const p = RangeMeleeReact._a.copy(r.local).addScaledVector(r.out, off);
      r.box.localToWorld(p);
      const b = e.root.worldToLocal(p);
      b.y += lift;
      b.x += across;
      return b.clone();
    };
    const n = RangeMeleeReact._b.copy(r.out).transformDirection(r.box.matrixWorld);
    n.applyQuaternion(RangeMeleeReact._q.copy(e.root.quaternion).invert()).normalize();
    const palm = n.clone().negate();
    const thumb = V(0, 1, 0).addScaledVector(palm, -palm.y).normalize();
    const rest = (sd: number): THREE.Vector3 => V(0.3 * sd, 0.82, -0.05);
    const place = (sd: number, target: THREE.Vector3): void => {
      const h = rest(sd).lerp(target, reach);
      if (sd > 0) {
        pose.handR = h;
        pose.palmR = palm;
        pose.thumbR = thumb;
      } else {
        pose.handL = h;
        pose.palmL = palm;
        pose.thumbL = thumb;
      }
    };
    const flail = (sd: number, k: number): void => {
      const q = RangeMeleeReact._q.setFromEuler(RangeMeleeReact._e.set(0.3 + 0.25 * wob + 0.4 * down, 0, (0.55 + 0.25 * wob) * k * sd));
      if (sd > 0) {
        pose.armR = q.clone();
        pose.foreR = 0.4;
      } else {
        pose.armL = q.clone();
        pose.foreL = 0.4;
      }
    };
    if (s.hands === 'both') {
      place(1, at(0.05, 0, 0.04));
      place(-1, at(0.085, r.kind === 'throat' ? -0.04 : 0.04, -0.06));
    } else {
      const sd = s.hands === 'R' ? 1 : -1;
      // The cut runs across him: the hand goes flat over the middle of it
      place(sd, at(0.05, 0, r.kind === 'face' ? 0 : -sd * 0.05));
      flail(-sd, 1 - 0.5 * down);
    }
    pose.head = new THREE.Euler(headPitch, 0.18 * wob * (1 - down), 0.15 * spin);
    e.pose = pose;
    e.setAgony(1);

    // ---- Over
    if (down >= 1) {
      this.on.delete(e);
      e.ragdollFromPose = true;
      e.ragdollKeepBends = true;
      const fwd = V(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      const dir =
        s.fall === 'push' ? r.push.clone().multiplyScalar(0.8).addScaledVector(fwd, 0.3) : s.fall === 'forward' ? fwd.clone() : fwd.clone().negate();
      dir.setY(s.fall === 'back' ? -0.1 : -0.35).normalize();
      const at0 = e.root.localToWorld(V(0, s.fall === 'back' ? 1.35 : 1.15, 0));
      e.die(at0, dir, this.o.world, s.part === 'head' ? 'torso' : s.part, s.knees ? 0.4 : 0.9, { wound: false });
      e.launch(dir.clone().setY(0).normalize().multiplyScalar(s.fall === 'forward' ? 0.8 : 1.8).setY(0.4));
      e.pose = null;
      e.walkDir = 0;
      e.setKneeling(false);
      this.o.fell?.(e);
    }
  }
}
