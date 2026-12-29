import * as THREE from 'three';
import { FirstPersonArms, grip, mixShape, type Grip, type HandShape } from './RaviVisual';

/**
 * A hand round one of a ladder's rungs, in the camera's frame (he's facing
 * up the ladder): over the top of it, palm forward, the wrist under it, the
 * forearm going down and back towards him. Mirrored for the left.
 */
export const RUNG_SHAPE: HandShape = { fingers: [[88, 98, 62], [90, 100, 62], [92, 100, 62], [94, 98, 60]], thumb: [0.62, 0.9, 0.62] };
export const REACH_SHAPE: HandShape = { fingers: [[18, 14, 8], [16, 12, 8], [18, 12, 8], [22, 14, 8]], thumb: [0.2, 0.25, 0.2] };
export const rungGrip = (sx: number, shape: HandShape): Grip =>
  grip([sx * 0.01, -0.055, 0.045], [0, 0.82, -0.57], [0, -0.25, -0.97], [sx * 0.25, -0.68, 0.69], shape);

/** His two hands going up a ladder, one rung then the next. */
export class ClimbHands {
  private arms: FirstPersonArms;
  private r = new THREE.Object3D();
  private l = new THREE.Object3D();
  private w = new THREE.Vector3();
  private q = new THREE.Vector3();
  /** A palm flat against something overhead (0..1), instead of the right hand's rung. */
  push = 0;
  readonly pushAt = new THREE.Vector3();

  constructor(private cam: THREE.PerspectiveCamera) {
    this.arms = new FirstPersonArms(cam, cam);
    cam.add(this.r, this.l);
    // (nothing of them till he's on it)
    this.arms.set('l', null).set('r', null);
    this.arms.update();
  }

  /**
   * `u`: how many rungs up he is; each hand lets go late in its turn and goes
   * up two, over the top of the next. `rung(j, side)`: where that hand holds
   * rung j, world; `off`: away from the ladder, his side of it.
   */
  update(u: number, rung: (j: number, side: -1 | 1, out: THREE.Vector3) => THREE.Vector3, off: THREE.Vector3): void {
    this.cam.updateMatrixWorld(true);
    for (const [o, side, phase] of [[this.r, 'r', 0], [this.l, 'l', 1]] as const) {
      const sx = side === 'l' ? -1 : 1;
      const v = u + phase;
      const base = Math.floor(v / 2) * 2 + 1 - phase;
      const k = v / 2 - Math.floor(v / 2);
      const t = Math.min(1, Math.max(0, (k - 0.55) / 0.4));
      const go = t * t * (3 - 2 * t);
      rung(base, sx, this.w).lerp(rung(base + 2, sx, this.q), go);
      this.w.addScaledVector(off, Math.sin(go * Math.PI) * 0.14);
      let open = Math.sin(go * Math.PI);
      if (side === 'r' && this.push > 0) {
        this.w.lerp(this.pushAt, this.push);
        open = Math.max(open, this.push);
      }
      o.position.copy(this.cam.worldToLocal(this.w));
      this.arms.set(side, o, rungGrip(sx, mixShape(RUNG_SHAPE, REACH_SHAPE, open)));
    }
    this.arms.update();
  }

  /** Off the ladder. */
  clear(): void {
    this.arms.set('l', null).set('r', null);
    this.arms.update();
    this.r.removeFromParent();
    this.l.removeFromParent();
  }
}
