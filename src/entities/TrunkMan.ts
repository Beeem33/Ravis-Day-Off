import * as THREE from 'three';
import type { CarRig } from '../scenes/Level8Contracts';
import { openingTrunk, TRUNK_FLOOR, TRUNK_LIP, type Trunk } from '../environment/BossTrunk';
import { BUCKET, OilSlicks, OilStream } from '../fx/OilSlicks';
import { CarPose } from './CarMan';
import { Enemy } from './Enemy';

/**
 * TrunkMan — the boss's man in the boot, with the oil. He shoves the lid up
 * with his left hand and holds it there; hauls a bucket up onto the back
 * edge with his right, lays it over, heaves the bottom of it up till it's all
 * gone down on the road; shoves the empty out after it; and ducks back in,
 * pulling the lid down over him.
 */

/** When each thing happens, seconds in. */
const T = {
  up: 0.95, // the lid's up and he's up under it
  grab: 0.75, // his hand's on the bucket's rim
  onLip: 1.65, // it's lying on the back edge
  under: 1.95, // his hand's slid down to the bottom of it
  tip: 2.25, // the bottom heaved up
  dry: 3.75, // the last of it's gone
  behind: 4.1, // his palm on the base
  shove: 4.32, // out it goes
  duck: 4.75, // the lid starts down, him under it
  end: 5.4
};
/** The bucket: which side of him, stood in the boot, and lying on the back edge. */
const STOOD = new THREE.Vector3(-0.42, TRUNK_FLOOR + BUCKET.h / 2 + 0.01, 2.2);
const LAID = new THREE.Vector3(-0.3, TRUNK_LIP.y + BUCKET.r + 0.005, TRUNK_LIP.z + 0.02);
/** How far over it lies, and how far over it's heaved. */
const LIE = 1.36;
const POUR = 2.12;

const sm = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const ease = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
};

/** How far his hand's got from the rim to the bottom of the bucket. */
const under01 = (t: number): number => ease(T.onLip - 0.03, T.under, t) * (1 - ease(T.dry, T.behind, t));

export class TrunkMan {
  readonly trunk: Trunk;
  readonly man: Enemy;
  /** Seconds in; −1, shut in there. */
  private t = -1;
  private readonly pose = new CarPose();
  private readonly stream: OilStream;
  private bucket: ReturnType<typeof OilSlicks.bucket> | null = null;
  private spare: ReturnType<typeof OilSlicks.bucket>;
  private held = false;
  private wide = 1;
  private wob = Math.random() * 10;
  /** Shot: back down in there with the lid dropping on him, from how far open it was. */
  private dropT = -1;
  private dropK = 0;
  private readonly R: number;
  onLid: ((open: boolean) => void) | null = null;
  onPour: (() => void) | null = null;
  onShove: (() => void) | null = null;

  constructor(
    private readonly rig: CarRig,
    private readonly oil: OilSlicks,
    private readonly groundAt: () => number
  ) {
    this.R = rig.body.position.y;
    this.trunk = openingTrunk(rig);
    this.man = new Enemy(new THREE.Vector3(), Math.PI, 41, { name: 'POLICE FORCE AGENT' });
    this.man.hideWeapon();
    this.man.naturalArms = true;
    rig.body.add(this.man.root);
    this.man.root.visible = false;
    this.stream = new OilStream(rig.body);
    this.spare = OilSlicks.bucket();
    this.spare.group.visible = false;
    rig.body.add(this.spare.group);
  }

  get busy(): boolean {
    return this.t >= 0 || this.dropT >= 0;
  }

  /** Can he be shot: up, and out from under the lid. */
  get exposed(): boolean {
    return this.t > 0.5 && this.t < T.duck + 0.2;
  }

  /** Up he comes. */
  start(): void {
    if (this.busy) return;
    this.t = 0;
    this.bucket = this.spare;
    this.bucket.group.visible = true;
    this.held = true;
    this.bucket.level(1);
    this.wide = 0.9 + Math.random() * 0.25;
    this.man.root.visible = true;
    this.onLid?.(true);
  }

  /** Hit: the lid falls out of his hand, and him with it. */
  hit(): void {
    if (this.t < 0) return;
    this.dropK = this.trunk.k;
    this.dropT = 0;
    this.t = -1;
    this.man.flinch(1);
    if (this.held && this.bucket) this.letGo(0.6);
  }

  /** Shut, him in it, at once (a cutscene). */
  shut(): void {
    this.t = this.dropT = -1;
    this.trunk.set(0);
    this.man.root.visible = false;
    this.stream.stop();
    this.spare.group.visible = false;
    this.held = false;
  }

  /** `vel`: the car's, in the world. */
  update(dt: number, vel: THREE.Vector3): void {
    this.wob += dt;
    const lip = TrunkMan.lipAt;
    let flow = 0;
    if (this.dropT >= 0) {
      this.dropT += dt;
      const u = this.dropT;
      // Down it comes on its own weight
      this.trunk.set(Math.max(0, this.dropK * (1 - (u / 0.42) ** 2)));
      this.poseAt(T.duck + Math.min(1, u / 0.32) * (T.end - T.duck), dt);
      if (u >= 0.42) {
        this.dropT = -1;
        this.man.root.visible = false;
        this.onLid?.(false);
      }
    } else if (this.t >= 0) {
      const t0 = this.t;
      const t = (this.t += dt);
      const over = 1 + 0.045 * Math.sin(Math.min(1, Math.max(0, (t - 0.8) / 0.5)) * Math.PI);
      const down = Math.min(1, Math.max(0, (t - T.duck) / (T.end - T.duck - 0.05)));
      const road = 0.012 * Math.sin(this.wob * 9) + 0.008 * Math.sin(this.wob * 14.3);
      this.trunk.set(t < T.duck ? ease(0.05, T.up, t) * over + road * sm(0.5, 1, t) : Math.max(0, 1 - down * down * (1.6 - 0.6 * down)));
      if (this.held && this.bucket) flow = this.placeBucket(t);
      this.poseAt(t, dt);
      if (t0 < T.tip - 0.35 && t >= T.tip - 0.35) this.onPour?.();
      if (t0 < T.shove && t >= T.shove && this.held) {
        this.letGo(1);
        this.onShove?.();
      }
      if (t >= T.end) {
        this.t = -1;
        this.trunk.set(0);
        this.man.root.visible = false;
        this.onLid?.(false);
      }
    }
    // Out over the lowest of the rim
    if (flow > 0 && this.bucket) {
      const g = this.bucket.group;
      lip.set(0, BUCKET.h / 2, BUCKET.r - 0.03).applyQuaternion(g.quaternion).add(g.position);
    }
    const was = this.stream.landing;
    // The car's body rides on its springs over the road: the road, in its frame
    const ground = this.rig.body.worldToLocal(TrunkMan.a.setFromMatrixPosition(this.rig.group.matrixWorld).setY(this.groundAt())).y;
    this.stream.update(dt, lip, flow, ground, vel.length());
    if (this.stream.landing > 0.004) {
      if (was <= 0.004) this.oil.begin();
      const at = this.rig.body.localToWorld(TrunkMan.a.copy(this.stream.land));
      // Splashed wide where it lands, wandering
      const w = this.wide * 1.75 * Math.sqrt(this.stream.landing) * (1 + 0.16 * Math.sin(this.wob * 7.3) + 0.1 * Math.sin(this.wob * 17));
      this.oil.lay(at.x, at.z, w);
      this.landAt.copy(at);
      this.landing = this.stream.landing;
    } else {
      if (was > 0.004) this.oil.end();
      this.landing = 0;
    }
  }
  /** Where the oil's hitting the road, and how much of it. */
  readonly landAt = new THREE.Vector3();
  landing = 0;

  /** The bucket at `t`: stood in the boot, up onto the back edge, over, emptied. Returns how fast it's pouring. */
  private placeBucket(t: number): number {
    const B = this.bucket!;
    const g = B.group;
    const lift = ease(T.grab, T.onLip, t);
    const tilt = lift * LIE * sm(0.15, 1, lift) + (POUR - LIE) * ease(T.under - 0.05, T.tip + 0.5, t) - 0.42 * sm(T.dry, T.behind, t);
    // Up over the edge of the boot, not through it
    const p = g.position.lerpVectors(STOOD, LAID, lift);
    p.y += 0.2 * Math.sin(Math.PI * Math.min(1, lift * 1.15)) * (1 - lift * 0.3);
    // Heaved over the edge it rolls up and out on it a little; pulled back a hand's breadth for the shove, then gone
    const heave = sm(T.under, T.tip + 0.4, t);
    p.z += 0.07 * heave - 0.1 * sm(T.dry, T.behind, t) + 0.46 * ease(T.behind + 0.02, T.shove + 0.03, t);
    p.y += 0.05 * heave * (1 - sm(T.dry, T.behind, t));
    p.y -= this.R;
    g.rotation.set(tilt, 0.05 * Math.sin(this.wob * 3), 0.03 * Math.sin(this.wob * 5) * lift);
    // How much of it's still in there
    const left = 1 - sm(T.onLip - 0.05, T.dry - 0.15, t);
    B.level(left);
    const f = sm(1.2, 1.7, tilt) * (t < T.dry ? 1 : 0) * (0.35 + 0.65 * sm(0, 0.5, left)) * sm(0, 0.06, left);
    // Glugging as the air gets in
    return f * (0.86 + 0.14 * Math.sin(this.wob * 23));
  }

  /** The bucket, empty, on its own: out over the back edge by `k` of a shove. */
  private letGo(k: number): void {
    const B = this.bucket!;
    this.held = false;
    B.level(0);
    B.group.updateWorldMatrix(true, false);
    const q = this.rig.body.getWorldQuaternion(TrunkMan.q);
    const v = TrunkMan.a.set(-0.25 + Math.random() * 0.5, 0.5 * k, 3.6 * k).applyQuaternion(q).add(this.lastVel);
    const spin = TrunkMan.b.set(5 + Math.random() * 4, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3).applyQuaternion(q);
    this.oil.toss(B.group, v, spin);
    // The next one: ready in there
    this.spare = OilSlicks.bucket();
    this.spare.group.visible = false;
    this.rig.body.add(this.spare.group);
  }
  readonly lastVel = new THREE.Vector3();

  /** Him at `t`. */
  private poseAt(t: number, dt: number): void {
    const P = this.pose;
    const R = this.R;
    // In there on his belly, up under the lid on his knees, sat back on his heels; and the way back down
    const up = ease(0.05, 0.85, t) * (1 - ease(T.duck, T.end - 0.12, t));
    const work = sm(T.grab, T.onLip, t) * (1 - sm(T.dry, T.duck, t));
    const heave = sm(T.under, T.tip + 0.3, t) * (1 - sm(T.dry - 0.2, T.behind, t));
    const push = sm(T.behind, T.shove, t) * (1 - sm(T.shove + 0.05, T.duck, t));
    const y = THREE.MathUtils.lerp(0.62, 0.745 + 0.03 * heave, up);
    const z = THREE.MathUtils.lerp(1.62, 2.06 + 0.05 * work, up);
    P.hips.set(0.02 - 0.05 * work, y - R, z);
    const bob = 0.012 * Math.sin(this.wob * 9);
    // Folded right forward in there; up, leant out over the edge, a bit over to the bucket
    const pitch = THREE.MathUtils.lerp(1.45, 0.36 + 0.1 * work + 0.12 * push - 0.06 * heave, up) + bob;
    const roll = -0.1 * work;
    P.turn.setFromEuler(TrunkMan.e.set(-pitch, Math.PI + 0.12 * work, roll, 'YXZ'));
    P.lean = -0.12 * work - 0.1 * push;
    // His legs: out flat behind him, then folded under
    P.thigh = THREE.MathUtils.lerp(-0.1, 0.92 + pitch * 0.55, up);
    P.shin = THREE.MathUtils.lerp(-0.15, -2.45, up);
    // ---- His left: under the lid's back edge, shoving it up, holding it there, hauling it down
    const L = P.L;
    this.trunk.onLid(TrunkMan.a.set(0.3, 0.668, TRUNK_LIP.z - 0.05), L.at);
    const lidQ = this.trunk.lid.quaternion;
    L.palm.set(0, -0.35, 1).normalize().applyQuaternion(lidQ);
    L.thumb.set(-1, 0, 0);
    L.elbow.set(0.75, -0.7, -0.15);
    L.curl = 0.95;
    // ---- His right: the bucket's rim, along it to the bottom, its base; then back to him
    const H = P.R;
    const rest = TrunkMan.b.set(-0.34, 0.74 - R, 2.36);
    if (this.held && this.bucket) {
      const g = this.bucket.group;
      const under = ease(T.onLip - 0.03, T.under, t);
      const base = ease(T.dry + 0.05, T.behind, t);
      const v = THREE.MathUtils.lerp(BUCKET.h / 2, -BUCKET.h * 0.36, under);
      const rad = THREE.MathUtils.lerp(BUCKET.r0, BUCKET.r, v / BUCKET.h + 0.5) + 0.03;
      H.at.set(0.02, THREE.MathUtils.lerp(v, -BUCKET.h / 2 - 0.03, base), THREE.MathUtils.lerp(-rad, -0.03, base));
      // (sliding: off the side of it a finger's breadth)
      H.at.z -= 0.025 * Math.sin(Math.PI * under) + 0.05 * Math.sin(Math.PI * base);
      H.at.applyQuaternion(g.quaternion).add(g.position);
      H.palm.set(0, base * 1, 1 - base).normalize().applyQuaternion(g.quaternion);
      H.thumb.set(1, 0, 0).applyQuaternion(g.quaternion);
      H.curl = 0.95 - 0.55 * under - 0.25 * base;
      // From where it was propped, onto it
      const on = ease(0.3, T.grab, t);
      H.at.lerpVectors(rest, H.at, on);
      this.lastR.copy(H.at);
    } else {
      // Following through after it, then in
      const back = ease(T.shove + 0.02, T.duck + 0.1, t);
      const far = sm(T.shove, T.shove + 0.07, t);
      H.at.copy(this.lastR);
      H.at.z += 0.05 * far * (1 - back);
      H.at.lerp(rest.set(-0.3, 0.76 - R, z + 0.22), back);
      H.palm.set(0, -back, 1 - back * 0.9).normalize();
      H.thumb.set(1, 0, 0);
      H.curl = 0.25;
    }
    H.elbow.set(-0.9, -0.12 - 0.4 * (1 - work) - 0.25 * (under01(t) + push), -0.3);
    // His eyes on what he's doing, up the road once it's going
    P.head.set(THREE.MathUtils.lerp(0.9, 0.12 - 0.35 * work + 0.42 * heave, up), 0.22 * work * (1 - heave), 0);
    P.place(this.man, dt);
  }
  private readonly lastR = new THREE.Vector3();

  private static readonly lipAt = new THREE.Vector3();
  private static readonly a = new THREE.Vector3();
  private static readonly b = new THREE.Vector3();
  private static readonly q = new THREE.Quaternion();
  private static readonly e = new THREE.Euler();
}
