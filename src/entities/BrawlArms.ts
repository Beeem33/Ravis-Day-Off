import * as THREE from 'three';
import { FirstPersonArms, FirstPersonLegs, HAND, elbowToward, mixShape, type Grip, type HandShape } from './RaviVisual';
import { FIST_AT, LEG_K, SH, SHIN, THIGH, guardL, guardR, handQ, key, locked, mirrorKey, num, sample, type HK, type NK, type Pose, type Side } from './MeleeV3Arms';

/**
 * Ravi's own arms and legs for a fight that's all one long scripted piece
 * (the laboratory's): each arm is either playing a keyframed track, or has
 * hold of something in the world (a wrist, the floor), and goes from the one
 * to the other without a jump. Tracks and poses are melee V3's: see
 * MeleeV3Arms for the frame they're in and how an elbow's found.
 */

/** A hand on something in the world: the wrist, and how the hand's turned (world); the elbow's side (his own frame). */
export interface WorldGrip {
  p: THREE.Vector3;
  along: THREE.Vector3;
  palm: THREE.Vector3;
  pole: THREE.Vector3;
  shape: HandShape;
}

export interface LegKeys {
  /** Where the hip is (his own frame), and the joints: the thigh up from hanging, the leg turned in, the knee bent. */
  at: THREE.Vector3;
  hip: NK[];
  turn: NK[];
  knee: NK[];
}

type Source = { kind: 'track'; keys: HK[]; t: number } | { kind: 'world'; get: () => WorldGrip };

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/**
 * The left uppercut, knuckles up under a chin at `h` (his own frame) at
 * `tHit`: the shoulder dropped and the fist down by his hip, up from there
 * with his legs under it, through the chin and on up past it, then home.
 */
export function upperL(tHit: number, h: THREE.Vector3): HK[] {
  // (keyed as the left's own. The fist stands on end under him: knuckles up, the palm back at Ravi)
  const along = V(0.06, 0.93, -0.36).normalize();
  const palm = V(-0.1, 0.36, 0.93);
  const w = h.clone().addScaledVector(along, -FIST_AT);
  const sh = V(-0.12, -0.17, -0.12);
  return [
    // Down by his hip, the shoulder dropped after it
    locked(key(tHit * 0.45, V(-0.2, -0.47, -0.17), V(0.05, 0.62, -0.78), V(0.1, 0.75, 0.65), V(-0.6, -1, 0.35), V(-0.19, -0.31, 0.1), HAND.fist, 'out'), 0.5),
    locked(key(tHit * 0.78, w.clone().add(V(-0.045, -0.16, 0.09)), V(0.08, 0.84, -0.54), V(0, 0.55, 0.84), V(-0.6, -1, 0.2), V(-0.16, -0.25, 0), HAND.fist, 'in'), 0.6),
    locked(key(tHit, w, along, palm, V(-0.45, -1, 0.1), sh, HAND.fist, 'lin'), 0.7),
    // Through him, and on up
    locked(key(tHit + 0.07, w.clone().add(V(0.01, 0.13, -0.01)), V(0, 1, -0.1), V(-0.1, 0.1, 1), V(-0.5, -1, 0.1), sh.clone().add(V(0.01, 0.08, -0.02)), HAND.fist, 'out'), 0.6),
    locked(key(tHit + 0.24, w.clone().add(V(0.0, 0.17, 0.05)), V(-0.05, 1, 0), V(-0.1, 0, 1), V(-0.6, -1, 0.1), sh.clone().add(V(0, 0.09, 0)), HAND.fist, 'out'), 0.6),
    guardL(tHit + 0.6)
  ];
}

export class BrawlArms {
  readonly root = new THREE.Group();
  private hands: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private grips: Record<Side, Grip> = {
    l: { wrist: V(0, 0, 0), along: V(0, 0, -1), palm: V(0, -1, 0), toward: V(0, 0, 1), shape: HAND.relaxed },
    r: { wrist: V(0, 0, 0), along: V(0, 0, -1), palm: V(0, -1, 0), toward: V(0, 0, 1), shape: HAND.relaxed }
  };
  private arms: FirstPersonArms;
  private src: Record<Side, Source | null> = { l: null, r: null };
  private last: Record<Side, Pose | null> = { l: null, r: null };
  private from: Record<Side, { pose: Pose; t: number; T: number } | null> = { l: null, r: null };
  private hips: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private knee: Record<Side, number> = { l: 0, r: 0 };
  private legs: FirstPersonLegs;
  private leg: Record<Side, { k: LegKeys; t: number; end: number } | null> = { l: null, r: null };
  private holdQ = new THREE.Quaternion();
  private holdP = new THREE.Vector3();

  constructor(readonly camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.hands.l, this.hands.r, this.hips.l, this.hips.r);
    this.arms = new FirstPersonArms(this.root, camera);
    this.legs = new FirstPersonLegs(this.root, camera, 0x2a3858)
      .set('r', this.hips.r, () => this.knee.r)
      .set('l', this.hips.l, () => this.knee.l)
      .lengthen(LEG_K);
    this.hips.l.visible = this.hips.r.visible = false;
    this.legs.showAll(false);
  }

  /** What's between his legs and his eyes when he's on his back: the front of his trousers, his belt, his shirt. */
  private lap: THREE.Group | null = null;
  private makeLap(): THREE.Group {
    const g = new THREE.Group();
    const cloth = new THREE.MeshStandardMaterial({ color: 0x1c2333, roughness: 0.92, emissive: 0x2a3858, emissiveIntensity: 0.55 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0x8fb0d6, roughness: 0.88 });
    const hide = new THREE.MeshStandardMaterial({ color: 0x1b120c, roughness: 0.5 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.3, metalness: 0.7 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.scale.set(sx, sy, sz);
      o.frustumCulled = false;
      g.add(o);
      return o;
    };
    const ball = new THREE.SphereGeometry(1, 28, 20);
    // (−Z is out of the front of him, +Y up toward his head)
    add(ball, cloth, 0, 0.03, 0.05, 0.232, 0.19, 0.128);
    const band = new THREE.CylinderGeometry(1, 1.02, 0.036, 40, 1, true);
    add(band, hide, 0, 0.1, 0.055, 0.219, 1, 0.122);
    const b = add(new THREE.TorusGeometry(0.021, 0.0032, 6, 4), steel, 0, 0.1, -0.07, 1.15, 1, 1);
    b.rotation.z = Math.PI / 4;
    // His shirt: come half out of his belt, creased across, the buttons down it
    const s = new THREE.SphereGeometry(1, 40, 30);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const f = 1 + 0.035 * Math.sin(y * 17 + x * 5 + Math.sin(x * 9)) * (1 - y * y) + 0.02 * Math.sin(x * 21 + y * 8);
      p.setXYZ(i, x * f, y, p.getZ(i) * f);
    }
    s.computeVertexNormals();
    add(s, shirt, 0, 0.24, 0.07, 0.212, 0.17, 0.122);
    add(new THREE.BoxGeometry(0.026, 0.2, 0.004), shirt, 0, 0.21, -0.052, 1, 1, 1);
    for (const y of [0.15, 0.215, 0.28]) add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 12), steel, 0, y, -0.056).rotation.x = Math.PI / 2;
    this.root.add(g);
    return g;
  }

  private swap(side: Side, s: Source | null, blend: number): void {
    const p = this.last[side];
    this.from[side] = p && s && blend > 0 ? { pose: p, t: 0, T: blend } : null;
    this.src[side] = s;
    if (!s) this.last[side] = null;
  }

  /** Play a track from its start (the left's are keyed as the left's: mirrorKey a right one), easing into it over `blend` s. */
  play(side: Side, keys: HK[], blend = 0.08): void {
    this.swap(side, { kind: 'track', keys, t: 0 }, blend);
  }

  /** The same track, its keys worked out again (what it's aimed at has moved): carries on where it had got to. */
  retarget(side: Side, keys: HK[]): void {
    const s = this.src[side];
    if (s?.kind === 'track') s.keys = keys;
  }

  /** Take hold of something: asked for where it is every frame. */
  grab(side: Side, get: () => WorldGrip, blend = 0.18): void {
    this.swap(side, { kind: 'world', get }, blend);
  }

  /**
   * Where a fist's knuckles are to be (world), whatever the track says, and
   * how much (0..1): what makes a punch land on the face it's thrown at
   * rather than near it. Asked every frame as he's laid out; null ends it.
   */
  touch(side: Side, get: (() => { p: THREE.Vector3; k: number }) | null): void {
    this.on[side] = get;
  }
  private on: Record<Side, (() => { p: THREE.Vector3; k: number }) | null> = { l: null, r: null };

  off(side?: Side): void {
    if (!side || side === 'l') this.on.l = null;
    if (!side || side === 'r') this.on.r = null;
    if (side) this.swap(side, null, 0);
    else {
      this.swap('l', null, 0);
      this.swap('r', null, 0);
    }
  }

  /** A leg through its keys, there from the first to `end` (track seconds). */
  kick(side: Side, k: LegKeys, end: number): void {
    this.leg[side] = { k, t: 0, end };
  }
  noLegs(): void {
    this.leg.l = this.leg.r = null;
  }

  /** On by `dt` (the world's time). */
  step(dt: number): void {
    for (const sd of ['l', 'r'] as Side[]) {
      const s = this.src[sd];
      if (s?.kind === 'track') s.t += dt;
      const f = this.from[sd];
      if (f && (f.t += dt) >= f.T) this.from[sd] = null;
      const l = this.leg[sd];
      if (l && (l.t += dt) >= l.end) this.leg[sd] = null;
    }
  }

  private toHold(g: WorldGrip): Pose {
    const inv = this.holdQ.clone().invert();
    return {
      p: g.p.clone().sub(this.holdP).applyQuaternion(inv),
      q: handQ(g.along.clone().applyQuaternion(inv), g.palm.clone().applyQuaternion(inv)),
      pole: g.pole.clone().normalize(),
      sh: SH.clone(),
      shape: g.shape,
      lock: 0
    };
  }

  /**
   * Lay them out: his body's own frame this frame (`at` his eyes, less any
   * the head's gone on its own; `q` the way he's facing). Call last, with
   * the camera where it's drawn from.
   */
  pose(at: THREE.Vector3, q: THREE.Quaternion, hips?: { at: THREE.Vector3; q: THREE.Quaternion }): void {
    const cam = this.camera;
    cam.updateMatrixWorld(true);
    const camQ = cam.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.holdP.copy(at);
    this.holdQ.copy(q);
    this.root.quaternion.copy(camQ).multiply(q);
    this.root.position.copy(cam.worldToLocal(at.clone()));
    const ready = this.arms.ready;
    for (const sd of ['l', 'r'] as Side[]) {
      const src = this.src[sd];
      if (!src) {
        this.arms.set(sd, null);
        continue;
      }
      let s: Pose;
      if (src.kind === 'track') s = sample(src.keys, src.t);
      else {
        s = this.toHold(src.get());
        if (sd === 'l') s.sh.x = -s.sh.x;
        // A reach longer than his arm takes the shoulder with it, as far as a shoulder goes
        const d = s.p.clone().sub(s.sh);
        const over = d.length() - 0.5;
        if (over > 0) s.sh.addScaledVector(d.normalize(), Math.min(over, 0.24));
      }
      const f = this.from[sd];
      if (f) {
        const x = Math.min(1, f.t / f.T);
        const k = x * x * (3 - 2 * x);
        s.p = f.pose.p.clone().lerp(s.p, k);
        s.q = f.pose.q.clone().slerp(s.q, k);
        s.pole = f.pose.pole.clone().lerp(s.pole, k).normalize();
        s.sh = f.pose.sh.clone().lerp(s.sh, k);
        s.shape = mixShape(f.pose.shape, s.shape, k);
        s.lock = f.pose.lock + (s.lock - f.pose.lock) * k;
      }
      const g = this.grips[sd];
      g.shape = s.shape;
      const hq = s.q.clone();
      // On its mark: the knuckles brought to it, and the shoulder after them if it's a stretch
      const mark = this.on[sd]?.() ?? null;
      const to = mark && mark.k > 0 ? mark.p.clone().sub(this.holdP).applyQuaternion(this.holdQ.clone().invert()) : null;
      const bring = (): void => {
        if (!to || !mark) return;
        const d = to.clone().sub(V(0, 0, -FIST_AT).applyQuaternion(hq).add(s.p));
        s.p.addScaledVector(d, mark.k);
        const arm = s.p.clone().sub(s.sh);
        const over = arm.length() - 0.5;
        if (over > 0) s.sh.addScaledVector(arm.normalize(), Math.min(over, 0.24));
      };
      if (to && ready && s.lock > 0.001) {
        // (the wrist's laid along the forearm, which turns as the fist's moved: near enough first, then dead on)
        bring();
        const elbow = elbowToward(s.p, s.sh, s.pole);
        hq.copy(handQ(V(0, 0, -1).applyQuaternion(hq).lerp(elbow.negate(), s.lock).normalize(), V(0, -1, 0).applyQuaternion(hq)));
        bring();
        hq.copy(s.q);
      } else bring();
      this.last[sd] = { p: s.p.clone(), q: s.q.clone(), pole: s.pole.clone(), sh: s.sh.clone(), shape: s.shape, lock: s.lock };
      if (ready) {
        const elbow = elbowToward(s.p, s.sh, s.pole);
        if (s.lock > 0.001) {
          const along = V(0, 0, -1).applyQuaternion(hq).lerp(elbow.clone().negate(), s.lock).normalize();
          hq.copy(handQ(along, V(0, -1, 0).applyQuaternion(hq)));
        }
        g.toward.copy(elbow.applyQuaternion(hq.clone().invert())).normalize();
      }
      const h = this.hands[sd];
      h.position.copy(s.p);
      h.quaternion.copy(hq);
      this.arms.set(sd, h, g).shoulder(sd, s.sh.clone().applyQuaternion(this.root.quaternion).add(this.root.position));
    }
    let any = false;
    for (const sd of ['l', 'r'] as Side[]) {
      const l = this.leg[sd];
      this.hips[sd].visible = !!l;
      if (!l) continue;
      any = true;
      const sg = sd === 'r' ? 1 : -1;
      this.hips[sd].position.copy(l.k.at);
      this.hips[sd].rotation.set(num(l.k.hip, l.t), num(l.k.turn, l.t) * sg, -0.03 * sg, 'YXZ');
      if (hips) {
        // (lying down, his hips aren't square with his head)
        const inv = q.clone().invert();
        this.hips[sd].position.applyQuaternion(hips.q).add(hips.at).sub(at).applyQuaternion(inv);
        this.hips[sd].quaternion.premultiply(inv.multiply(hips.q));
      }
      this.knee[sd] = num(l.k.knee, l.t);
    }
    this.legs.showAll(any);
    // (lying down he can see all the way up them: they're on his hips, which come up some of the way with his knees)
    const r = this.leg.r;
    const seat = hips && r && this.leg.l ? hips.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.3 * (num(r.k.hip, r.t) + 1.4))) : null;
    this.legs.onHips(seat);
    if (this.lap) this.lap.visible = !!seat;
    if (seat) {
      const lap = (this.lap ??= this.makeLap());
      lap.position.copy(this.hips.l.position).add(this.hips.r.position).multiplyScalar(0.5);
      lap.quaternion.copy(q).invert().multiply(seat);
    }
    this.root.updateMatrixWorld(true);
    this.arms.update();
    if (any) this.legs.update();
  }

  /** Where a hand's knuckles are (world), as last laid out. */
  knuckles(side: Side, out = new THREE.Vector3()): THREE.Vector3 {
    const h = this.hands[side];
    h.updateWorldMatrix(true, false);
    return out.set(0, 0, -FIST_AT).applyMatrix4(h.matrixWorld);
  }

  /** Where the sole of a kicking boot is (world), if that leg's out. */
  boot(side: Side, out = new THREE.Vector3()): THREE.Vector3 | null {
    if (!this.leg[side]) return null;
    const h = this.hips[side];
    h.updateWorldMatrix(true, false);
    const k = this.knee[side];
    return out.set(0, -Math.sin(k) * SHIN, -THIGH - Math.cos(k) * SHIN).applyMatrix4(h.matrixWorld);
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}

export { mirrorKey };
