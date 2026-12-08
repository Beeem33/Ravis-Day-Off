import * as THREE from 'three';
import { FirstPersonArms, grip, type HandShape } from './RaviVisual';

/**
 * Ravi on his hands and knees: both palms flat on the floor in front of him,
 * and the right one able to leave it — out to something lying there, round
 * it, and back up. His real arms, laid onto two anchors in the world each
 * frame (after the camera has been placed), from shoulders set low and
 * forward of the eyes the way they are on all fours.
 */

const FLAT: HandShape = { fingers: [[10, 8, 4], [8, 8, 4], [8, 8, 4], [10, 10, 6]], thumb: [0.12, 0.1, 0.05], spread: 9 };
/** A palm flat on the floor: wrist back toward him, knuckles away, the forearm going up to the shoulder. */
const PALM_R = grip([0, 0.03, 0.07], [0, 0, -1], [0, -1, 0], [0.3, 0.75, 0.6], FLAT);
const PALM_L = grip([0, 0.03, 0.07], [0, 0, -1], [0, -1, 0], [-0.3, 0.75, 0.6], FLAT);
/** Round a can standing on the floor (anchor at its middle, can up): the same hold the drink uses. */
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
  update(floorL: THREE.Vector3, floorR: THREE.Vector3, yaw: number, rightTo: THREE.Vector3 | null = null, reach = 0): void {
    if (!this.shown) return;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
    this.anchorL.position.copy(floorL);
    this.anchorL.quaternion.copy(q);
    if (rightTo && reach > 0) {
      // Up off the floor, over, and down round it
      const k = reach * reach * (3 - 2 * reach);
      const p = floorR.clone().lerp(rightTo, k);
      p.y += Math.sin(k * Math.PI) * 0.12;
      this.anchorR.position.copy(p);
      this.anchorR.quaternion.copy(q);
      this.arms.set('r', this.anchorR, k > 0.6 ? ROUND_R : PALM_R);
    } else {
      this.anchorR.position.copy(floorR);
      this.anchorR.quaternion.copy(q);
    }
    // On all fours the shoulders are straight over the hands, a touch behind them
    const back = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.06);
    this.arms.shoulder('l', floorL.clone().add(back).setY(floorL.y + 0.56), true);
    this.arms.shoulder('r', floorR.clone().add(back).setY(floorR.y + 0.56), true);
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
