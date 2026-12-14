import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type { Enemy } from '../entities/Enemy';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Where he was hit, as far as what he does about it goes. */
type Kind = 'chest' | 'gut' | 'back' | 'throat' | 'arm' | 'leg';

interface Dying {
  e: Enemy;
  kind: Kind;
  /** The hitbox the round went into, and the wound on it in its own frame: the hands follow it wherever it goes. */
  box: THREE.Object3D;
  local: THREE.Vector3;
  /** Out of the body at the wound, in the hitbox's frame. */
  out: THREE.Vector3;
  /** Which side of him it's on: +1 his right. */
  side: 1 | -1;
  /** The hand on it (+1 right, −1 left); both, for the chest, gut and throat. */
  hand: 1 | -1;
  both: boolean;
  t: number;
  /** Seconds of each part: knocked back, staggering, legs going. */
  hitT: number;
  staggerT: number;
  buckleT: number;
  /** The shove the round gave him (world, m/s), dying away. */
  push: THREE.Vector3;
  /** Which way he lurches off (world, flat). */
  away: THREE.Vector3;
  /** Each his own: the stagger's rhythm, its stride. */
  seed: number;
  stride: number;
  /** Where his hands were last frame (body frame), eased to the wound rather than snapped. */
  reach: number;
  /** How his legs go: down onto his knees first, or straight over. */
  knees: boolean;
}

/** The walk's ground speed at a stride of w (Enemy's walk cycle: 0.82 m legs, 0.55·w rad swing, 7.5·(0.5+w) rad/s). */
const groundSpeed = (w: number): number => 2 * 0.82 * Math.sin(0.55 * w) * ((7.5 * (0.5 + w)) / Math.PI);

/**
 * The range's slow deaths (Y): a round that kills him doesn't drop him
 * where he stands. He's knocked back a step by it, his hands go to where
 * it went in (both on a hole in his chest, gut or throat, the other hand
 * gripping a shot arm, a hand on a shot leg, one reaching round for a hole
 * in his back) and he staggers off hunched over it, a few drunken steps,
 * till his knees give and he goes down — the ragdoll taking over from the
 * pose he's in. A head shot is still the end of him there and then; and
 * another round, or anything heavier, finishes him wherever he is.
 */
export class RangeDeaths {
  private dying = new Map<Enemy, Dying>();
  private static _w = new THREE.Vector3();
  private static _a = new THREE.Vector3();
  private static _b = new THREE.Vector3();
  private static _q = new THREE.Quaternion();
  private static _e = new THREE.Euler();

  constructor(
    private readonly o: {
      world: CANNON.World;
      /** The hall's floor, x ±halfW and z from back to front: he stays in it. */
      halfW: number;
      back: number;
      front: number;
      /** Something else has hold of him (the alien arms): he's theirs, not ours. */
      owned: (e: Enemy) => boolean;
      /** He's down: the ragdoll from here. */
      fall: (e: Enemy, at: THREE.Vector3, dir: THREE.Vector3, part: string, impulse: number) => void;
      groan: (k: number) => void;
    }
  ) {}

  has(e: Enemy): boolean {
    return this.dying.has(e);
  }

  /** Done with him: the next thing to kill him drops him as anything would. */
  forget(e: Enemy): void {
    if (!this.dying.delete(e)) return;
    e.pose = null;
    e.setWalk(0);
    e.setKneeling(false);
  }

  reset(): void {
    for (const e of [...this.dying.keys()]) this.forget(e);
  }

  /** A killing round: begins his dying if it's the kind he can walk a little way with. False if it should drop him now. */
  start(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string): boolean {
    if (this.dying.has(e) || part === 'head') return false;
    const box = this.boxAt(e, point, part);
    if (!box) return false;
    e.root.updateMatrixWorld(true);
    const body = e.root.worldToLocal(point.clone());
    // Out of him at the wound: back along the round (an entry hole faces whoever made it)
    box.updateWorldMatrix(true, false);
    const local = box.worldToLocal(point.clone());
    const out = box.worldToLocal(point.clone().sub(dir)).sub(local).normalize();

    const side: 1 | -1 = body.x >= 0 ? 1 : -1;
    // In his front or his back: which way the skin faces there (his front is −z)
    const outBody = RangeDeaths._w.copy(out).transformDirection(box.matrixWorld);
    const facing = RangeDeaths._a.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    const front = outBody.dot(facing) > -0.15;
    let kind: Kind;
    if (part === 'arm') kind = 'arm';
    else if (part === 'leg') kind = 'leg';
    else if (body.y > 1.42) kind = 'throat';
    else if (!front) kind = 'back';
    else kind = body.y < 1.12 ? 'gut' : 'chest';

    const r = Math.random();
    const flat = V(dir.x, 0, dir.z);
    if (flat.lengthSq() < 1e-6) flat.copy(facing).negate();
    flat.normalize();
    // Off across the shooter's line, round to the side he was hit on — or, now and then, lurching on
    // towards him: a drunk's line either way, never straight back. Shot in the back, on ahead.
    const across = Math.random() < 0.3 ? 2.1 + 0.5 * Math.random() : 1.15 + 0.5 * Math.random();
    const turn = front ? across * (Math.random() < 0.8 ? -side : side) : (Math.random() - 0.5) * 0.8;
    const away = flat.clone().applyAxisAngle(V(0, 1, 0), turn);
    const d: Dying = {
      e,
      kind,
      box,
      local,
      out,
      side,
      hand: kind === 'arm' ? (-side as 1 | -1) : side,
      both: kind === 'chest' || kind === 'gut' || kind === 'throat',
      t: 0,
      hitT: 0.34,
      staggerT: kind === 'leg' ? 0.9 + 0.5 * r : kind === 'throat' ? 1.5 + 0.8 * r : 1.6 + 1.1 * r,
      buckleT: 0,
      push: flat.clone().multiplyScalar(kind === 'leg' ? 0.9 : 1.6),
      away,
      seed: Math.random() * 100,
      stride: kind === 'leg' ? 0.24 : 0.34 + 0.1 * Math.random(),
      reach: 0,
      knees: Math.random() < 0.6
    };
    // Onto his knees takes the kneel's time to get there; going straight over, only a moment
    d.buckleT = d.knees ? 0.95 + 0.3 * Math.random() : 0.4;
    this.dying.set(e, d);
    e.setAiming(false);
    e.dropGun(this.o.world, flat.clone().multiplyScalar(0.5));
    e.woundAlive(point, dir);
    e.flinch(1);
    e.setAgony(1);
    this.o.groan(0.8);
    return true;
  }

  /** The hitbox of that part nearest the point, as the round found it. */
  private boxAt(e: Enemy, point: THREE.Vector3, part: string): THREE.Object3D | null {
    let best: THREE.Object3D | null = null;
    let bestD = Infinity;
    for (const m of e.parts as THREE.Mesh[]) {
      if (m.userData.part !== part || !m.geometry) continue;
      m.updateWorldMatrix(true, false);
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const p = RangeDeaths._w.copy(point);
      m.worldToLocal(p);
      g.boundingBox!.clampPoint(p, p);
      m.localToWorld(p);
      const dd = p.distanceToSquared(point);
      if (dd < bestD) {
        bestD = dd;
        best = m;
      }
    }
    return best;
  }

  update(dt: number): void {
    for (const d of [...this.dying.values()]) {
      const e = d.e;
      if (!e.alive || this.o.owned(e)) {
        this.forget(e);
        continue;
      }
      d.t += dt;
      this.step(d, dt);
    }
  }

  private step(d: Dying, dt: number): void {
    const e = d.e;
    const { hitT, staggerT, buckleT } = d;
    const t = d.t;
    const sm = THREE.MathUtils.smoothstep;
    // 0..1 through each part
    const hit = Math.min(1, t / hitT);
    const stag = THREE.MathUtils.clamp((t - hitT) / staggerT, 0, 1);
    const buck = THREE.MathUtils.clamp((t - hitT - staggerT) / buckleT, 0, 1);
    const wob = Math.sin(t * 2.3 + d.seed) * 0.6 + Math.sin(t * 3.7 + d.seed * 1.7) * 0.4;

    // ---- Where he goes: shoved back by the round, then lurching off, then nowhere
    const pos = e.position;
    d.push.multiplyScalar(Math.exp(-dt * 7));
    pos.addScaledVector(d.push, dt);
    let w = 0;
    if (t > hitT * 0.7 && buck < 1) {
      // Steps that come and go: a lurch, a stumble, a lurch, failing as he goes
      // (lurch: a heavy step, then barely one)
      const lurch = 0.5 + 0.5 * Math.sin(t * 4.3 + d.seed);
      w = d.stride * (0.45 + 0.8 * lurch) * (1 - 0.5 * stag) * (1 - sm(buck, 0, 0.6));
      // Round towards the way he's lurching, swaying off it as he goes
      const want = RangeDeaths._b.copy(d.away).applyAxisAngle(RangeDeaths._a.set(0, 1, 0), 0.45 * wob);
      e.faceToward(RangeDeaths._w.copy(pos).add(want), dt, 2.2);
    }
    e.setWalk(w);
    // The ground the stride covers (strideBlend eases after setWalk; this follows it closely enough)
    const fwd = RangeDeaths._w.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    pos.addScaledVector(fwd, groundSpeed(w) * dt);
    pos.x = THREE.MathUtils.clamp(pos.x, -this.o.halfW + 0.6, this.o.halfW - 0.6);
    pos.z = THREE.MathUtils.clamp(pos.z, this.o.back + 0.6, this.o.front - 0.6);

    // ---- His body: jolted back by it, then hunched over the hole, then folding
    // (worked out as how far forward he's bent; the rig's lean is the other way round)
    const jolt = Math.sin(Math.min(1, t / 0.22) * Math.PI) * (1 - hit * 0.5);
    let lean: number;
    switch (d.kind) {
      case 'gut':
        lean = 0.62;
        break;
      case 'chest':
        lean = 0.48;
        break;
      case 'back':
        lean = -0.2; // arched away from it
        break;
      case 'throat':
        lean = 0.25;
        break;
      case 'leg':
        lean = 0.5;
        break;
      default:
        lean = 0.32;
    }
    lean = lean * sm(t, 0.08, hitT + 0.3) - (d.kind === 'back' ? -0.25 : 0.32) * jolt + 0.05 * wob * stag;
    lean += sm(buck, 0, 1) * (d.kind === 'back' ? 0.55 : 0.2) + (d.knees ? 0.15 * sm(buck, 0.5, 1) : 0);
    // The legs going: onto his knees (the kneel, and a moment there, swaying), or just giving a little as he goes over
    if (d.knees && buck > 0) e.setKneeling(true);
    const crouch = d.knees && buck > 0 ? 0 : Math.max(d.kind === 'leg' ? 0.2 * sm(t, 0.05, 0.3) * (1 - sm(stag, 0, 0.15)) : 0, 0.22 * sm(buck, 0, 1));
    const stance = 0.55 * (1 - sm(t, hitT * 0.6, hitT * 1.1));
    // The hurt side turned away with it
    const twist = -d.side * (0.32 * jolt + 0.12) + 0.06 * wob;

    // ---- His hands: on it, and the other one out for balance or over the first
    d.reach = Math.min(1, d.reach + dt / 0.22);
    const k = sm(d.reach, 0, 1);
    e.root.updateMatrixWorld(true);
    d.box.updateWorldMatrix(true, false);
    const at = (off: number, lift = 0, across = 0): THREE.Vector3 => {
      const p = RangeDeaths._w.copy(d.local).addScaledVector(d.out, off);
      d.box.localToWorld(p);
      const b = e.root.worldToLocal(p);
      b.y += lift;
      b.x += across;
      return b.clone();
    };
    const outBody = (): THREE.Vector3 => {
      const n = RangeDeaths._b.copy(d.out).transformDirection(d.box.matrixWorld);
      // world → body frame (the root is turned about y only)
      return n.applyQuaternion(RangeDeaths._q.copy(e.root.quaternion).invert()).normalize().clone();
    };
    const n = outBody();
    const palm = n.clone().negate();
    const thumb = V(0, 1, 0).addScaledVector(palm, -palm.y).normalize();
    // Shoulders rounded down over it, the head with them (none of that for a hole in his back: he arches)
    const hunch = d.kind === 'back' ? 0 : Math.max(0, lean) * k;
    const shift = V(0, -0.07 * hunch, -0.11 * hunch);
    const pose: NonNullable<Enemy['pose']> = { lean: -lean, crouch, stance, twist, shift, curl: 0.45 };
    // Where a hand hangs at rest, for easing from
    const rest = (s: number): THREE.Vector3 => V(0.3 * s, 0.82, -0.05);
    const placeHand = (s: number, target: THREE.Vector3): void => {
      const h = rest(s).lerp(target, k);
      if (s > 0) {
        pose.handR = h;
        pose.palmR = palm;
        pose.thumbR = thumb;
      } else {
        pose.handL = h;
        pose.palmL = palm;
        pose.thumbL = thumb;
      }
    };
    const flail = (s: number): void => {
      // A little out from his side for his balance, swinging with the stagger; letting go as his legs do
      const go = sm(buck, 0, 1);
      const out = (0.32 + 0.16 * wob * (0.4 + stag)) * (1 - 0.6 * go);
      const q = RangeDeaths._q.setFromEuler(RangeDeaths._e.set(0.12 + 0.14 * Math.sin(t * 3.1 + d.seed) + 0.2 * go, 0, out * s));
      if (s > 0) {
        pose.armR = q.clone();
        pose.foreR = 0.35 + 0.15 * wob;
      } else {
        pose.armL = q.clone();
        pose.foreL = 0.35 + 0.15 * wob;
      }
    };
    switch (d.kind) {
      case 'chest':
      case 'gut':
      case 'throat': {
        // One hand flat on it, the other over the first, pressing
        placeHand(d.hand, at(0.05));
        placeHand(-d.hand, at(0.085, d.kind === 'throat' ? -0.03 : 0.045, -d.hand * 0.07));
        break;
      }
      case 'back': {
        // Round behind him for it; it isn't easy to reach
        placeHand(d.hand, at(0.06));
        pose.elbow = V(0.9, -0.3, 0.6);
        flail(-d.hand);
        break;
      }
      case 'arm': {
        // The shot arm hangs; the other hand grips it where it went in
        placeHand(d.hand, at(0.04));
        const s = -d.hand;
        // (dead weight: straight down, swinging with his steps)
        const q = RangeDeaths._q.setFromEuler(RangeDeaths._e.set(0.04 + 0.14 * Math.sin(t * 4.3 + d.seed), 0, 0.09 * s));
        if (s > 0) {
          pose.armR = q.clone();
          pose.foreR = 0.12;
        } else {
          pose.armL = q.clone();
          pose.foreL = 0.12;
        }
        break;
      }
      case 'leg': {
        placeHand(d.hand, at(0.05));
        flail(-d.hand);
        break;
      }
    }
    // Head down at it (back on a throat or back wound), rolling as he goes (the rig's +x is the chin up)
    const nod = d.kind === 'throat' ? -0.15 : d.kind === 'back' ? -0.3 : 0.4;
    pose.head = new THREE.Euler(-(nod * k + 0.15 * sm(buck, 0, 1)), 0.1 * wob, 0.12 * wob * stag);
    e.pose = pose;
    e.setAgony(0.75 + 0.25 * Math.abs(Math.sin(t * 1.7 + d.seed)));

    // ---- Down
    if (buck >= 1) {
      this.dying.delete(e);
      e.ragdollFromPose = true;
      e.ragdollKeepBends = true;
      // Over forward and to the hurt side, gently: there's no round in it now
      const dir = fwd.clone().multiplyScalar(0.7);
      dir.addScaledVector(V(Math.cos(e.yaw), 0, -Math.sin(e.yaw)), 0.4 * d.side).setY(-0.3).normalize();
      const at0 = e.root.localToWorld(V(0, 1.15, -0.1));
      this.o.fall(e, at0, dir, d.kind === 'leg' ? 'leg' : 'torso', d.knees ? 0.3 : 0.55);
      e.pose = null;
      e.setKneeling(false);
    }
  }
}
