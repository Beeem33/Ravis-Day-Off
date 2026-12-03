import * as THREE from 'three';
import { FirstPersonArms, grip, HAND, mixShape } from './RaviVisual';
import { lucilleBat } from '../environment/Level20Props';

/**
 * Ravi's fists in first person, for the fight on the beach: up in a guard,
 * left a little ahead, bobbing; Q throws the left (a jab), E the right (a
 * cross, the shoulder turned into it); held up together they cover his face.
 * Then, for the end of it, both hands round Lucille.
 *
 * Camera space throughout: −Z ahead, +X right, +Y up.
 */

type Side = 'l' | 'r';
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Seconds: out to full stretch, then back. */
export const PUNCH = {
  l: { out: 0.085, back: 0.2 },
  r: { out: 0.12, back: 0.26 }
} as const;

interface FistKey {
  p: THREE.Vector3;
  /** Wrist to knuckles. */
  along: THREE.Vector3;
  palm: THREE.Vector3;
}

const GUARD: Record<Side, FistKey> = {
  l: { p: V(-0.14, -0.13, -0.4), along: V(0.12, 0.28, -0.95).normalize(), palm: V(0.72, -0.6, 0.1).normalize() },
  r: { p: V(0.16, -0.16, -0.35), along: V(-0.12, 0.28, -0.95).normalize(), palm: V(-0.72, -0.6, 0.1).normalize() }
};
const STRIKE: Record<Side, FistKey> = {
  l: { p: V(-0.04, -0.06, -0.66), along: V(0.05, 0.05, -1).normalize(), palm: V(0.2, -1, 0).normalize() },
  r: { p: V(0.02, -0.07, -0.7), along: V(-0.05, 0.05, -1).normalize(), palm: V(-0.2, -1, 0).normalize() }
};
const BLOCK: Record<Side, FistKey> = {
  l: { p: V(-0.075, -0.02, -0.27), along: V(0.05, 1, -0.15).normalize(), palm: V(0, 0, 1) },
  r: { p: V(0.075, -0.03, -0.27), along: V(-0.05, 1, -0.15).normalize(), palm: V(0, 0, 1) }
};
const LOW: Record<Side, FistKey> = {
  l: { p: V(-0.22, -0.5, -0.3), along: V(0.1, -0.3, -1).normalize(), palm: V(1, 0, 0) },
  r: { p: V(0.24, -0.52, -0.28), along: V(-0.1, -0.3, -1).normalize(), palm: V(-1, 0, 0) }
};

/** Bat poses: where the knob end sits and which way the bat and its lettered face (+Z) point. */
export interface BatKey {
  p: THREE.Vector3;
  axis: THREE.Vector3;
  face: THREE.Vector3;
}
export type BatPose = 'catch' | 'look' | 'ready' | 'raise' | 'strike';
const BAT: Record<BatPose, BatKey> = {
  catch: { p: V(0.02, -0.3, -0.34), axis: V(0.25, 0.75, -0.6).normalize(), face: V(0, 0.3, 1).normalize() },
  look: { p: V(-0.24, -0.2, -0.44), axis: V(0.84, 0.42, -0.2).normalize(), face: V(0, 0.15, 1).normalize() },
  ready: { p: V(0.12, -0.3, -0.3), axis: V(0.2, 0.95, 0.1).normalize(), face: V(-0.3, 0, 1).normalize() },
  raise: { p: V(0.04, 0.12, -0.12), axis: V(0.05, 0.45, 0.9).normalize(), face: V(0, -1, 0.4).normalize() },
  strike: { p: V(0.0, -0.18, -0.42), axis: V(0.0, -0.35, -0.94).normalize(), face: V(0, 1, -0.3).normalize() }
};

const fistGrip = (sd: Side) =>
  // Wrist at the anchor, knuckles along −Z, palm −Y (the anchor is turned to the key each frame)
  grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [sd === 'r' ? 0.1 : -0.1, 0.12, 1], HAND.fist);

export class FightArms {
  readonly root = new THREE.Group();
  private hands: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private arms: FirstPersonArms;
  private t = 0;
  /** Time since each punch was thrown (−1: none in the air). */
  private punchT: Record<Side, number> = { l: -1, r: -1 };
  private blockK = 0;
  private lowK = 0;
  private recoil = new THREE.Vector3();
  private recoilV = new THREE.Vector3();
  /** Moving (0..1), for the bob. */
  move = 0;
  blocking = false;
  /** Fists dropped, out of the fight. */
  lowered = false;
  /** A handful of sand: the right hand open, dragged low across the beach and flicked up (0..1), or −1. */
  private sweepK = -1;
  // ---- the bat
  readonly bat: THREE.Group;
  private batHold = new THREE.Group();
  private batOn = false;
  private batFrom: BatKey = BAT.catch;
  private batTo: BatKey = BAT.catch;
  private batK = 1;
  private batDur = 0.4;
  /** Speeding up all the way in (a swing), rather than easing in and out. */
  private batAccel = false;

  constructor(camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.hands.l, this.hands.r, this.batHold);
    this.bat = lucilleBat();
    this.batHold.add(this.bat);
    this.batHold.visible = false;
    this.arms = new FirstPersonArms(this.root, camera).set('r', this.hands.r, fistGrip('r')).set('l', this.hands.l, fistGrip('l'));
    for (const sd of ['l', 'r'] as Side[]) this.hands[sd].add(this.buildCuts(sd));
  }

  // ---- split knuckles
  private cuts: Record<Side, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private cutK = 0;
  private static cutMats: { blood: THREE.Material; cut: THREE.Material } | null = null;

  /** On the fist (anchor frame: knuckles −Z, the back of the hand +Y): a graze over each knuckle, a split, blood run back from it. */
  private buildCuts(sd: Side): THREE.Group {
    const mats = (FightArms.cutMats ??= {
      blood: new THREE.MeshStandardMaterial({ color: 0x7a0808, roughness: 0.25, metalness: 0 }),
      cut: new THREE.MeshStandardMaterial({ color: 0x2a0202, roughness: 0.4, metalness: 0 })
    });
    const g = this.cuts[sd];
    const blob = new THREE.SphereGeometry(1, 10, 6);
    const s = sd === 'r' ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      // On the knuckle's joint; the marks sunk into the skin over it so only their tops show
      const k = new THREE.Group();
      const [x, z] = KNUCKLES[i];
      k.position.set(s * x, 0, z);
      const over = new THREE.Group();
      over.rotation.x = -0.8;
      const graze = new THREE.Mesh(blob, mats.blood);
      graze.scale.set(0.0085, 0.0052, 0.007);
      graze.position.y = KNUCKLE_UP - 0.004;
      const split = new THREE.Mesh(blob, mats.cut);
      split.scale.set(0.0055, 0.0057, 0.0011);
      split.position.y = KNUCKLE_UP - 0.004;
      split.rotation.y = (i - 1.5) * 0.3;
      over.add(graze, split);
      // and back along the back of his hand from it
      const run = new THREE.Mesh(blob, mats.blood);
      run.scale.set(0.0019, 0.0035, 0.011);
      run.position.set(0.001 * (i - 1.5), KNUCKLE_UP - 0.002, 0.014);
      k.add(over, run);
      k.userData.order = [2, 0, 3, 1][i];
      g.add(k);
    }
    g.visible = false;
    return g;
  }

  /** How cut up his hands are (0..1): one knuckle then the next, then all of them bleeding. */
  setKnuckles(k: number): void {
    this.cutK = Math.min(1, Math.max(0, k));
  }

  get ready(): boolean {
    return this.arms.ready;
  }

  /** The right hand open, down to the sand (or back to a fist). */
  sweep(k: number | null): void {
    if (k === null) {
      if (this.sweepK >= 0) this.arms.set('r', this.hands.r, fistGrip('r'));
      this.sweepK = -1;
      return;
    }
    if (this.sweepK < 0) this.arms.set('r', this.hands.r, grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [0.25, 0.2, 1], HAND.open));
    this.sweepK = Math.min(1, Math.max(0, k));
  }

  /** Throw one; false if that hand's still coming back. */
  punch(sd: Side): boolean {
    if (this.batOn || this.lowered) return false;
    const t = this.punchT[sd];
    if (t >= 0 && t < PUNCH[sd].out + PUNCH[sd].back * 0.55) return false;
    this.punchT[sd] = 0;
    return true;
  }

  /** How far out a punch is (0..1), and whether it's at full stretch this frame. */
  extension(sd: Side): number {
    const t = this.punchT[sd];
    if (t < 0) return 0;
    const P = PUNCH[sd];
    if (t < P.out) return 1 - Math.pow(1 - t / P.out, 3);
    return Math.max(0, 1 - (t - P.out) / P.back);
  }

  /** A blow landing on him: the fists knocked back toward his face. */
  knock(dir: THREE.Vector3, k = 1): void {
    this.recoilV.addScaledVector(dir, 1.6 * k);
  }

  // ---- the bat

  /** Both hands onto Lucille (or off her, to the fists). */
  holdBat(on: boolean, pose: BatPose = 'catch'): void {
    this.batOn = on;
    this.batHold.visible = on;
    if (on) {
      this.batFrom = this.batTo = BAT[pose];
      this.batK = 1;
      // Left hand low by the knob, right above it: knuckles forward round the handle
      this.arms
        .set('l', this.bat, grip([-0.026, 0.075, 0.068], [0, 0, -1], [1, 0, 0], [-0.35, -0.4, 1], mixShape(HAND.fist, HAND.relaxed, 0.15)))
        .set('r', this.bat, grip([0.026, 0.165, 0.068], [0, 0, -1], [-1, 0, 0], [0.35, -0.4, 1], mixShape(HAND.fist, HAND.relaxed, 0.15)));
    } else {
      this.arms.set('l', this.hands.l, fistGrip('l')).set('r', this.hands.r, fistGrip('r'));
    }
  }

  /** Move the bat to a pose over `dur` seconds. */
  batTo_(pose: BatPose, dur: number): void {
    this.batFrom = this.currentBat();
    this.batAccel = false;
    this.batTo = BAT[pose];
    this.batK = 0;
    this.batDur = Math.max(0.01, dur);
  }

  /** Move the bat to a worked-out pose (camera space) over `dur` seconds. */
  batToKey(key: BatKey, dur: number, accel = false): void {
    this.batFrom = this.currentBat();
    this.batAccel = accel;
    this.batTo = key;
    this.batK = 0;
    this.batDur = Math.max(0.01, dur);
  }

  /** The bat put straight there, this frame. */
  setBat(key: BatKey): void {
    this.batFrom = this.batTo = key;
    this.batK = 1;
  }

  /** Where the bat's going, moved (mid-swing, to follow what it's aimed at). */
  retarget(key: BatKey): void {
    this.batTo = key;
  }

  /** How far through the move the bat is (0..1). */
  get batDone(): number {
    return this.batK;
  }

  private currentBat(): BatKey {
    const k = this.batEase(this.batK);
    const q = FightArms.keyQ(this.batFrom).slerp(FightArms.keyQ(this.batTo), k);
    return {
      p: this.batFrom.p.clone().lerp(this.batTo.p, k),
      axis: V(0, 1, 0).applyQuaternion(q),
      face: V(0, 0, 1).applyQuaternion(q)
    };
  }

  private batEase(k: number): number {
    const x = Math.min(1, Math.max(0, k));
    return this.batAccel ? x * x : x * x * (3 - 2 * x);
  }

  /** A pose's turn: its axis up the bat (+Y), its lettered face +Z. */
  private static keyQ(b: BatKey): THREE.Quaternion {
    const y = b.axis.clone().normalize();
    const z = b.face.clone().addScaledVector(y, -b.face.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }

  /** Put the bat (knob, axis, face) in camera space. */
  private placeBat(b: BatKey): void {
    this.bat.position.set(0, 0, 0);
    this.batHold.position.copy(b.p);
    this.batHold.quaternion.copy(FightArms.keyQ(b));
  }

  /** The bat's world transform now (for handing it to the world). */
  batWorld(outP: THREE.Vector3, outQ: THREE.Quaternion): void {
    this.bat.updateWorldMatrix(true, false);
    this.bat.getWorldPosition(outP);
    this.bat.getWorldQuaternion(outQ);
  }

  hideArms(on: boolean): void {
    this.root.visible = !on;
  }

  update(dt: number): void {
    this.t += dt;
    const t = this.t;
    this.blockK += ((this.blocking && !this.batOn ? 1 : 0) - this.blockK) * Math.min(1, dt * 14);
    this.lowK += ((this.lowered && !this.batOn ? 1 : 0) - this.lowK) * Math.min(1, dt * 4);
    // Knocked back, sprung back
    this.recoilV.addScaledVector(this.recoil, -260 * dt).multiplyScalar(Math.max(0, 1 - dt * 16));
    this.recoil.addScaledVector(this.recoilV, dt);
    if (this.batOn) {
      this.batK = Math.min(1, this.batK + dt / this.batDur);
      const b = this.currentBat();
      // A little life in it
      b.p.y += Math.sin(t * 1.9) * 0.004;
      b.p.add(this.recoil);
      this.placeBat(b);
    }
    for (const sd of ['l', 'r'] as Side[]) {
      const s = sd === 'r' ? 1 : -1;
      const g = GUARD[sd];
      // Bob and weave: a boxer's bounce, more when he's moving
      const bob = V(Math.sin(t * 2.3 + (s > 0 ? 0 : 1.3)) * 0.008, Math.sin(t * 4.6 + s) * (0.006 + this.move * 0.014), Math.sin(t * 2.9 + s * 0.7) * 0.01);
      const p = g.p.clone().add(bob);
      const along = g.along.clone();
      const palm = g.palm.clone();
      // A punch: out on a straight line, the fist turning over at the end
      const e = this.extension(sd);
      if (e > 0) {
        const st = STRIKE[sd];
        p.lerp(st.p, e);
        along.lerp(st.along, e).normalize();
        palm.lerp(st.palm, Math.min(1, e * 1.3)).normalize();
      }
      if (this.blockK > 0.001) {
        const bl = BLOCK[sd];
        p.lerp(bl.p, this.blockK);
        along.lerp(bl.along, this.blockK).normalize();
        palm.lerp(bl.palm, this.blockK).normalize();
      }
      if (this.lowK > 0.001) {
        const lo = LOW[sd];
        p.lerp(lo.p, this.lowK);
        along.lerp(lo.along, this.lowK).normalize();
        palm.lerp(lo.palm, this.lowK).normalize();
      }
      if (this.sweepK >= 0) {
        // Down and across, right to left, fingers in the sand, then up and out at him
        const k = this.sweepK;
        if (sd === 'r') {
          const fl = Math.max(0, (k - 0.6) / 0.4);
          p.set(0.3 - k * 0.46, -0.33 + fl * 0.17, -0.5 - k * 0.1);
          along.set(-0.35 - 0.2 * fl, -0.55 + 0.9 * fl, -0.75).normalize();
          palm.set(-0.55, 0.25 + 0.4 * fl, -0.8).normalize();
        } else {
          p.copy(LOW.l.p);
          along.copy(LOW.l.along);
          palm.copy(LOW.l.palm);
        }
      }
      p.add(this.recoil);
      const h = this.hands[sd];
      h.position.copy(p);
      // The anchor: −Z the knuckles, −Y the palm
      const z = along.clone().negate();
      const yv = palm.clone().negate().addScaledVector(z, palm.dot(z)).normalize();
      const x = new THREE.Vector3().crossVectors(yv, z);
      h.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, yv, z));
      if (this.punchT[sd] >= 0) {
        this.punchT[sd] += dt;
        if (this.punchT[sd] > PUNCH[sd].out + PUNCH[sd].back) this.punchT[sd] = -1;
      }
    }
    for (const sd of ['l', 'r'] as Side[]) {
      const g = this.cuts[sd];
      // (on the fists only: not round the bat, not with his hand open in the sand)
      g.visible = this.cutK > 0.01 && !this.batOn && !(sd === 'r' && this.sweepK >= 0);
      if (!g.visible) continue;
      // (his right takes more of it)
      const k = this.cutK * (sd === 'r' ? 1 : 0.8);
      for (const c of g.children) {
        const o = c.userData.order as number;
        const a = Math.min(1, Math.max(0, (k - o * 0.18) / 0.3));
        c.visible = a > 0;
        c.scale.setScalar(0.4 + 0.6 * a);
        // the run of blood back over the hand only once it's really open
        c.children[1].visible = k > 0.45 + o * 0.12;
      }
    }
    this.root.updateMatrixWorld(true);
    this.arms.update();
  }
}

/** Index to little finger: where each knuckle is on the right fist's anchor (x, z), off the hand's own bones; and how far out the skin over them is. */
const KNUCKLES: [number, number][] = [
  [-0.019, -0.093],
  [0, -0.095],
  [0.019, -0.089],
  [0.036, -0.079]
];
const KNUCKLE_UP = 0.0145;
