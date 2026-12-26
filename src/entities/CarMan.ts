import * as THREE from 'three';
import type { Enemy, EnemyAnimator, EnemyRig } from './Enemy';

/**
 * CarMan — putting one of the boss's men somewhere in or on a car, by hand:
 * his hips at a point, turned any way, his feet and his hands each on
 * something. Everything's in the frame his root hangs in (the car's body).
 */

/** Hip joints, rig frame (see Enemy: thighs from here, 0.41 to the knee, 0.41 on to the ankle). */
const HIP_X = 0.115;
const HIP_Y = 0.82;
const PELVIS_Y = 0.96;
const BONE = 0.41;
/** From the end of the shin on down to the sole. */
export const SOLE = 0.09;

const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _n = new THREE.Vector3();
const _f = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _e = new THREE.Euler();

export interface Hand {
  at: THREE.Vector3;
  /** Which way its palm faces and its thumb points. */
  palm: THREE.Vector3;
  thumb: THREE.Vector3;
  /** Which way the elbow goes. */
  elbow: THREE.Vector3;
  /** 0 open .. 1 round something .. 2 a fist. */
  curl: number;
}

export const hand = (): Hand => ({ at: new THREE.Vector3(), palm: new THREE.Vector3(0, -1, 0), thumb: new THREE.Vector3(1, 0, 0), elbow: new THREE.Vector3(0, -1, 0), curl: 0.6 });

/** The whole of him, this frame. */
export class CarPose implements EnemyAnimator {
  /** The middle of his hips, and which way he's turned (his front is −Z). */
  readonly hips = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly L = hand();
  readonly R = hand();
  /** Where each foot goes (the end of the shin) and which way that knee goes: or, for one not placed, its thigh's and shin's own bends. */
  readonly footL = new THREE.Vector3();
  readonly footR = new THREE.Vector3();
  readonly kneeL = new THREE.Vector3(0, 1, 0);
  readonly kneeR = new THREE.Vector3(0, 1, 0);
  placedL = false;
  placedR = false;
  thigh = 0;
  shin = 0;
  /** The chest bent on the hips (negative forward) and the head on the neck. */
  lean = 0;
  readonly head = new THREE.Euler();
  /** How much of him these have: 1 all, 0 the ordinary animation (his legs; his arms are his pose's). */
  k = 1;
  /** How high his hips are over his root, as the ordinary animation has them (knelt, they're lower). */
  private hipsY = PELVIS_Y;

  private readonly pose = {
    handL: new THREE.Vector3(),
    handR: new THREE.Vector3(),
    palmL: new THREE.Vector3(),
    palmR: new THREE.Vector3(),
    thumbL: new THREE.Vector3(),
    thumbR: new THREE.Vector3(),
    elbowL: new THREE.Vector3(),
    elbowR: new THREE.Vector3(),
    curlL: 0.6,
    curlR: 0.6,
    lean: 0,
    head: new THREE.Euler()
  };

  /** Put him there, and a frame of him. */
  place(e: Enemy, dt: number): void {
    e.root.quaternion.copy(this.turn);
    e.root.position.copy(this.hips).sub(_u.set(0, this.hipsY, 0).applyQuaternion(this.turn));
    _qi.copy(this.turn).invert();
    const P = this.pose;
    const local = (h: Hand, at: THREE.Vector3, palm: THREE.Vector3, thumb: THREE.Vector3, elbow: THREE.Vector3, side: number): void => {
      at.copy(h.at).sub(e.root.position).applyQuaternion(_qi);
      palm.copy(h.palm).applyQuaternion(_qi);
      thumb.copy(h.thumb).applyQuaternion(_qi);
      elbow.copy(h.elbow).applyQuaternion(_qi);
      // (a pose's elbow: x outwards, either side)
      elbow.x *= side;
    };
    local(this.L, P.handL, P.palmL, P.thumbL, P.elbowL, -1);
    local(this.R, P.handR, P.palmR, P.thumbR, P.elbowR, 1);
    P.curlL = this.L.curl;
    P.curlR = this.R.curl;
    P.lean = this.lean;
    P.head.copy(this.head);
    e.pose = P;
    e.animator = this;
    e.update(dt);
  }

  apply(_dt: number, rig: EnemyRig): boolean {
    this.hipsY = rig.pelvis.position.y;
    this.leg(rig.legL, rig.shinL, -1, this.placedL ? this.footL : null, this.kneeL);
    this.leg(rig.legR, rig.shinR, 1, this.placedR ? this.footR : null, this.kneeR);
    // (the legs only: the rest of him goes on as it was posed)
    return false;
  }

  private leg(leg: THREE.Object3D, shin: THREE.Object3D, side: number, foot: THREE.Vector3 | null, knee: THREE.Vector3): void {
    let bend = this.shin;
    if (!foot) _q.setFromEuler(_e.set(this.thigh, 0, side * 0.06));
    else {
      // The two bones to the foot, the knee the way it's asked, the shin folding back
      const w = _w.copy(foot).sub(this.hips).applyQuaternion(_qi);
      // (from this hip joint)
      w.sub(_f.set(side * HIP_X, HIP_Y - PELVIS_Y, 0));
      const d = THREE.MathUtils.clamp(w.length(), 0.16, 2 * BONE * 0.999);
      w.normalize();
      const n = _n.copy(knee).applyQuaternion(_qi);
      n.addScaledVector(w, -n.dot(w));
      if (n.lengthSq() < 1e-6) n.set(0, 0, -1).addScaledVector(w, w.z);
      n.normalize();
      const a = Math.acos(d / (2 * BONE));
      const u = _u.copy(w).multiplyScalar(Math.cos(a)).addScaledVector(n, Math.sin(a)).normalize();
      const f = _f.copy(w).multiplyScalar(Math.cos(a)).addScaledVector(n, -Math.sin(a)).normalize();
      // The thigh hangs down its −Y; the knee folds the shin toward its +Z
      _y.copy(u).negate();
      _z.copy(f).addScaledVector(u, -u.dot(f));
      if (_z.lengthSq() < 1e-8) _z.copy(n).negate();
      _z.normalize();
      _x.crossVectors(_y, _z);
      _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
      bend = -2 * a;
    }
    // (the ordinary animation swings a thigh to and fro only: whatever else is left on it is last frame's, of this)
    const b = shin.rotation.x;
    leg.rotation.set(leg.rotation.x, 0, 0);
    leg.quaternion.slerp(_q, this.k);
    shin.rotation.set(THREE.MathUtils.lerp(b, bend, this.k), 0, 0);
  }
}
