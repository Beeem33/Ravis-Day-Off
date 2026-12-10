import * as THREE from 'three';
import { FirstPersonArms, grip, type HandShape } from './RaviVisual';

/**
 * Ravi on his hands and knees: both palms flat on the floor in front of him,
 * and the right one able to leave it — out to something lying there, round
 * it, and back up. His real arms, laid onto two anchors in the world each
 * frame (after the camera has been placed). The shoulders sit just under
 * and behind the eyes, out of the bottom of the frame, so all that's ever in
 * view is what you'd see of your own arms on all fours: forearms and hands,
 * the sleeves running off the edge of the picture, never the cut ends of them.
 */

const FLAT: HandShape = { fingers: [[10, 8, 4], [8, 8, 4], [8, 8, 4], [10, 10, 6]], thumb: [0.12, 0.1, 0.05], spread: 9 };
/** A palm flat on the floor: wrist back toward him, knuckles away, the forearm going up to the shoulder. */
const PALM_R = grip([0, 0.03, 0.07], [0, 0, -1], [0, -1, 0], [0.3, 0.75, 0.6], FLAT);
const PALM_L = grip([0, 0.03, 0.07], [0, 0, -1], [0, -1, 0], [-0.3, 0.75, 0.6], FLAT);
/** Round a can (anchor at its middle, in the can's own frame, can-up +Y): the same hold the drink uses. */
const ROUND_R = grip([0.035, -0.02, 0.07], [0.45, 0.35, -0.82], [-0.7, 0, -0.45], [0.2, -0.45, 0.85], {
  fingers: [[45, 50, 25], [48, 50, 25], [52, 50, 25], [56, 50, 25]],
  thumb: [0.05, 0.1, 0.1]
});

export class FloorHandsViewmodel {
  readonly root = new THREE.Group();
  private arms: FirstPersonArms;
  private anchorL = new THREE.Object3D();
  private anchorR = new THREE.Object3D();
  /** The right hand's free anchor while it reaches (world). */
  private reachTo = new THREE.Object3D();
  private shown = false;

  constructor(private readonly camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
    camera.add(this.root);
    this.root.visible = false;
    scene.add(this.anchorL, this.anchorR, this.reachTo);
    this.arms = new FirstPersonArms(this.root, camera).set('l', this.anchorL, PALM_L).set('r', this.anchorR, PALM_R);
    this.root.traverse((o) => (o.frustumCulled = false));
  }

  set visible(on: boolean) {
    this.shown = on;
    this.root.visible = on;
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Lose the right arm to something else (the drink takes it), or give it back. */
  freeRight(free: boolean): void {
    this.arms.set('r', free ? null : this.anchorR, free ? null : PALM_R);
  }

  /**
   * Place both palms for this frame. `yaw`: the way he faces. `rightTo`: where
   * the right hand is reaching to instead (a can's middle, world), and how far
   * along the reach it is, 0..1.
   */
  /** Where the right shoulder was put last frame (world): the drink takes the arm over from there. */
  readonly rightShoulder = new THREE.Vector3();

  /** `rightFrame`: the frame of the can being reached for (can-up +Y), which the hand turns to as it closes. */
  update(floorL: THREE.Vector3, floorR: THREE.Vector3, yaw: number, rightTo: THREE.Vector3 | null = null, reach = 0, rightFrame: THREE.Quaternion | null = null): void {
    if (!this.shown) return;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
    this.anchorL.position.copy(floorL);
    this.anchorL.quaternion.copy(q);
    let k = 0;
    if (rightTo && reach > 0) {
      // Up off the floor, over, and down round it
      k = reach * reach * (3 - 2 * reach);
      const p = floorR.clone().lerp(rightTo, k);
      p.y += Math.sin(k * Math.PI) * 0.12;
      this.anchorR.position.copy(p);
      this.anchorR.quaternion.copy(q);
      // turning to the can as it closes on it, so it wraps round it the way it's lying
      if (rightFrame) this.anchorR.quaternion.slerp(rightFrame, THREE.MathUtils.smoothstep(k, 0.45, 0.85));
      this.arms.set('r', this.anchorR, k > 0.6 ? ROUND_R : PALM_R);
    } else {
      this.anchorR.position.copy(floorR);
      this.anchorR.quaternion.copy(q);
    }
    // The shoulders: under the eyes and a touch behind, out of the frame. The
    // right one goes with the reach (he leans out onto it), so the arm is
    // never stretched past its length to get to the can.
    this.camera.updateMatrixWorld(true);
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const sh = (s: number, lean: number): THREE.Vector3 =>
      eye.clone().addScaledVector(right, s * 0.19).addScaledVector(fwd, -0.2 + lean).add(new THREE.Vector3(0, -0.22, 0));
    this.arms.shoulder('l', sh(-1, 0), true);
    this.rightShoulder.copy(sh(1, 0.14 * k));
    this.arms.shoulder('r', this.rightShoulder, true);
    this.anchorL.updateMatrixWorld(true);
    this.anchorR.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    this.arms.update();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.anchorL.removeFromParent();
    this.anchorR.removeFromParent();
    this.reachTo.removeFromParent();
  }
}
