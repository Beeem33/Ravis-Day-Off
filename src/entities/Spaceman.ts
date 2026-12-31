import * as THREE from 'three';
import { HAND, RaviVisual, type HandShape, type RaviRig, type SeatPose } from './RaviVisual';
import { dressSuitBody } from './SuitDress';
import { pistolProp } from './RaviRagdoll';
import { BAR } from './ToxicCart';

/**
 * Spaceman — the Calamity Company's one man in the cave, in the same suit as
 * Ravi's. Posed from scratch every frame (RaviRig.seat): pushing his cart,
 * one hand up for whoever that is to stop, the gun out, a shove, off at a run,
 * and thrown down flat by what the cart does.
 *
 * Stood at the group's origin, facing +Z (the rig's own way round: his left is +X).
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
/** Round a grip, first finger along the guard. */
const GRIP: HandShape = { fingers: [[18, 30, 20], [62, 82, 50], [66, 84, 52], [68, 84, 54]], thumb: [0.4, 0.5, 0.4] };
/** From him to his cart's middle when he's got hold of it. */
export const REACH = 0.5 - BAR.z;

interface Arm {
  wrist: THREE.Vector3;
  along: THREE.Vector3;
  palm: THREE.Vector3;
  elbow: THREE.Vector3;
  shape: HandShape;
}
const mix = (a: Arm, b: Arm, k: number): Arm => ({
  wrist: a.wrist.clone().lerp(b.wrist, k),
  along: a.along.clone().lerp(b.along, k).normalize(),
  palm: a.palm.clone().lerp(b.palm, k).normalize(),
  elbow: a.elbow.clone().lerp(b.elbow, k).normalize(),
  shape: k > 0.5 ? b.shape : a.shape
});

export class Spaceman {
  readonly group = new THREE.Group();
  /** For a shot at him. */
  readonly hit: THREE.Mesh;
  readonly gun = pistolProp();
  private rig: RaviRig | null = null;
  private rest = { hip: 0.9, ankle: 0.09, side: 0.1 };

  // ---- What he's at, each 0..1 but his step
  /** Metres walked (or run), for his feet. */
  step = 0;
  /** How fast he's going, m/s. */
  speed = 0;
  /** His hands on the bar. */
  push = 1;
  /** His left hand up: stop. */
  halt = 0;
  /** The gun: in its holster, to out and levelled. */
  draw = 0;
  /** Thrown back by a shot. */
  kick = 0;
  /** The shove: all of him behind it. */
  shove = 0;
  /** Running for it. */
  run = 0;
  /** Off his feet: how far over he is, 1 flat on his face. */
  down = 0;
  /** ...or on his back, if that's the way it took him. */
  back = false;
  /** His head turned to look (radians, + to his left). */
  look = 0;

  constructor() {
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.85, 0.55), new THREE.MeshBasicMaterial({ visible: false }));
    this.hit.position.y = 0.92;
    this.hit.userData.spaceman = true;
    this.group.add(this.hit, this.gun);
    RaviVisual.whenReady(() => {
      const rig = (this.rig = RaviVisual.rig('body'));
      dressSuitBody(rig);
      const hip = RaviVisual.restBone('thigh_l').modelP;
      const foot = RaviVisual.restBone('foot_l').modelP;
      this.rest = { hip: hip.y, ankle: foot.y, side: Math.abs(foot.x) };
      this.group.add(rig.root);
      this.pose();
    });
  }

  /** One foot through its step: where the ankle is, and how far up on his toes (radians). */
  private foot(ph: number, stride: number, lift: number): { z: number; y: number; toe: number } {
    const u = ((ph % 1) + 1) % 1;
    // On the ground for the first 0.6 of it (less at a run), going back under him; then through
    const on = 0.6 - 0.22 * this.run;
    if (u < on) {
      const k = u / on;
      return { z: stride * (0.5 - k), y: 0.05 * smooth((k - 0.72) / 0.28), toe: 0.55 * smooth((k - 0.7) / 0.3) };
    }
    const k = (u - on) / (1 - on);
    return { z: stride * (smooth(k) - 0.5), y: lift * Math.sin(Math.PI * Math.min(1, k * 1.05)) + 0.05 * (1 - k), toe: 0.55 * (1 - smooth(k * 1.6)) - 0.3 * smooth((k - 0.7) / 0.3) };
  }

  pose(): void {
    const rig = this.rig;
    if (!rig) return;
    const { hip, ankle, side } = this.rest;
    const go = Math.min(1, this.speed / 1.1);
    const stride = THREE.MathUtils.lerp(0.66 * go, 1.12, this.run);
    const ph = this.step / Math.max(0.5, THREE.MathUtils.lerp(1.15, 2.5, this.run));
    const swing = Math.sin(ph * Math.PI * 2);
    const bounce = Math.abs(Math.cos(ph * Math.PI * 2)) * (0.02 * go + 0.05 * this.run);
    const gait = { l: this.foot(ph, stride, THREE.MathUtils.lerp(0.09, 0.3, this.run)), r: this.foot(ph + 0.5, stride, THREE.MathUtils.lerp(0.09, 0.3, this.run)) };
    const heave = Math.sin(Math.PI * Math.min(1, this.shove));
    const D = this.down;
    // ---- His arms: on the bar, or whatever else they're doing
    const onBar = (s: 1 | -1): Arm => ({ wrist: V(s * 0.21, BAR.y + 0.035, 0.42 + heave * 0.16), along: V(-s * 0.1, -0.12, 1).normalize(), palm: V(0, -1, -0.12).normalize(), elbow: V(s, -0.7, -0.5).normalize(), shape: HAND.fist });
    const loose = (s: 1 | -1): Arm => {
      const sw = swing * -s;
      const r = this.run;
      return {
        wrist: V(s * THREE.MathUtils.lerp(0.27, 0.2, r), THREE.MathUtils.lerp(0.88, 1.12 + sw * 0.16, r), THREE.MathUtils.lerp(0.06 + sw * 0.12 * go, 0.14 + sw * 0.3, r)),
        along: V(-s * 0.15 * r, THREE.MathUtils.lerp(-1, 0.35, r), THREE.MathUtils.lerp(0.15, 1, r)).normalize(),
        palm: V(-s, 0, 0.1).normalize(),
        elbow: V(s * 0.5, -0.4, -1).normalize(),
        shape: HAND.relaxed
      };
    };
    let L = mix(loose(1), onBar(1), smooth(this.push));
    let R = mix(loose(-1), onBar(-1), smooth(this.push));
    if (this.halt > 0) L = mix(L, { wrist: V(0.2, 1.44, 0.46), along: V(0.05, 1, 0.12).normalize(), palm: V(0, 0.1, 1).normalize(), elbow: V(1, -1, -0.2).normalize(), shape: HAND.open }, smooth(this.halt));
    // Down to his hip for it, and up along it
    const hold: Arm = { wrist: V(-0.23, 0.98, 0.02), along: V(0, -1, 0.25).normalize(), palm: V(1, 0, 0), elbow: V(-0.6, 0.1, -1).normalize(), shape: GRIP };
    const k = this.kick;
    const level: Arm = { wrist: V(-0.09, 1.43 + k * 0.05, 0.47 - k * 0.06), along: V(0.02, k * 0.35, 1).normalize(), palm: V(1, 0, 0), elbow: V(-1, -0.9, -0.2).normalize(), shape: GRIP };
    const out = this.draw;
    if (out > 0) R = out < 0.4 ? mix(R, hold, smooth(out / 0.4)) : mix(hold, level, smooth((out - 0.4) / 0.6));
    if (this.run > 0 && out > 0) R = mix({ ...R }, { ...loose(-1), shape: GRIP }, smooth(this.run));
    if (D > 0) {
      // Thrown: arms out ahead of him, and either side of his head once he's down
      L = mix(L, { wrist: V(0.42, 1.62, 0.2 + 0.3 * (1 - D)), along: V(0.3, 1, 0).normalize(), palm: V(0, 0, 1), elbow: V(1, 0, 0.1).normalize(), shape: HAND.relaxed }, smooth(D * 2.4));
      R = mix(R, { wrist: V(-0.5, 1.3, 0.16 + 0.4 * (1 - D)), along: V(-0.5, 0.8, 0).normalize(), palm: V(0, 0, 1), elbow: V(-1, -0.3, 0.1).normalize(), shape: HAND.relaxed }, smooth(D * 2.4));
    }
    const lean = 5 * this.push * go + 11 * heave + 9 * this.run + 4 * smooth(this.draw) * (1 - this.run);
    const twist = -10 * smooth(this.draw) * (1 - this.run) + swing * 5 * Math.max(go * 0.5, this.run) * (1 - this.push * 0.7);
    const deg = THREE.MathUtils.radToDeg(this.look) * (1 - D);
    const pose: SeatPose = {
      hips: V(0, hip - 0.035 - 0.05 * this.run - 0.07 * heave + bounce, -0.03 * this.push),
      lean: [lean * 0.6, lean * 0.5, lean * 0.4, lean * 0.3, -lean * 0.5, -lean * 0.8],
      twist: [twist * 0.2, twist * 0.3, twist * 0.3, twist * 0.2, deg * 0.4, deg * 0.6],
      legs: {
        l: { ankle: V(side * 0.95 + D * 0.1, ankle + gait.l.y * (1 - D), gait.l.z * (1 - D) - 0.12 * heave), knee: V(0.12, 0, 1) },
        r: { ankle: V(-side * 0.95 - D * 0.14, ankle + gait.r.y * (1 - D) + D * 0.1, gait.r.z * (1 - D) + 0.2 * heave), knee: V(-0.12 - D * 0.5, 0, 1).normalize() }
      },
      arms: { l: L, r: R }
    };
    rig.seat(pose);
    // Up on his toes behind him; flat on his face, his feet out straight
    for (const s of ['l', 'r'] as const) {
      const toe = THREE.MathUtils.lerp(gait[s].toe, 1.1, smooth(D));
      if (Math.abs(toe) > 0.01) rig.abs(`foot_${s}`, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), toe));
    }
    rig.apply();
    // The whole of him over on to his front, about his feet
    rig.root.rotation.x = D * (Math.PI / 2) * (this.back ? -1 : 1);
    rig.root.position.set(0, D * 0.2, 0);
    // ---- What's in his hand (on his hip till then), left where he falls
    const g = this.gun;
    g.visible = D < 0.5;
    if (out < 0.4) {
      g.position.set(-0.21, 0.94, 0.0);
      g.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      g.position.copy(R.wrist).addScaledVector(R.along, 0.085);
      g.quaternion.setFromUnitVectors(V(0, 0, -1), R.along);
      g.position.y += 0.03;
    }
  }

  /** Where the round comes from (world). */
  muzzle(): THREE.Vector3 {
    return this.gun.localToWorld(V(0, 0.034, -0.13));
  }
}
