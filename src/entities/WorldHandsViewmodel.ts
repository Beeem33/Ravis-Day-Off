import * as THREE from 'three';
import { FirstPersonArms, elbowToward, grip, mixShape, type HandShape } from './RaviVisual';

type Side = 'l' | 'r';

/** Open, reaching: the fingers loose and a little apart. */
export const HAND_OPEN: HandShape = { fingers: [[10, 12, 6], [10, 12, 6], [12, 14, 7], [14, 16, 8]], thumb: [0.0, 0.1, 0.1], spread: 6 };
/** Hooked round a bar or a lever: the fingers closed most of the way. */
export const HAND_HOOK: HandShape = { fingers: [[62, 70, 30], [64, 70, 30], [66, 72, 32], [70, 74, 34]], thumb: [0.45, 0.35, 0.2] };
/** Shut tight. */
export const HAND_SHUT: HandShape = { fingers: [[88, 90, 40], [88, 90, 40], [88, 90, 40], [88, 90, 40]], thumb: [0.6, 0.5, 0.3] };

/** One hand's job this frame, all in world space. */
export interface WorldHand {
  /** Where the wrist is. */
  wrist: THREE.Vector3;
  /** Which way the back of the hand runs, wrist to middle knuckle. */
  along: THREE.Vector3;
  /** Which way the palm faces. */
  palm: THREE.Vector3;
  shape: HandShape;
  /** Which way the elbow bends out to (world). Down and out by default. */
  pole?: THREE.Vector3;
  /** How far the shoulder leans in after the hand, metres (so a long reach never pulls the arm past its length). */
  lean?: number;
}

/**
 * WorldHandsViewmodel — Ravi's real arms with each hand put on something in
 * the world: the bottom bar of a shutter he's heaving up, the handle of a
 * door. The scene says where each wrist is and which way the hand faces; the
 * forearm is worked out from a natural elbow back to a shoulder that sits
 * under and behind the eyes, out of the bottom of the frame, so the sleeves
 * always run off the edge of the picture and the cut ends never show.
 */
export class WorldHandsViewmodel {
  readonly root = new THREE.Group();
  private arms: FirstPersonArms;
  private anchors: Record<Side, THREE.Object3D> = { l: new THREE.Object3D(), r: new THREE.Object3D() };
  private jobs: Record<Side, WorldHand | null> = { l: null, r: null };
  private shown = false;

  constructor(private readonly camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
    camera.add(this.root);
    this.root.visible = false;
    scene.add(this.anchors.l, this.anchors.r);
    this.arms = new FirstPersonArms(this.root, camera);
    this.root.traverse((o) => (o.frustumCulled = false));
  }

  set visible(on: boolean) {
    this.shown = on;
    this.root.visible = on;
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Give a hand its job for this frame, or take the arm away with null. */
  hand(side: Side, job: WorldHand | null): void {
    this.jobs[side] = job;
  }

  /** Where his shoulder is this frame (world), from the camera, leaning `lean` toward the hand. */
  shoulderAt(side: Side, lean = 0): THREE.Vector3 {
    this.camera.updateMatrixWorld(true);
    const e = this.camera.matrixWorld.elements;
    const eye = new THREE.Vector3(e[12], e[13], e[14]);
    // Level forward and right off the camera's facing, whatever its pitch
    const fwd = new THREE.Vector3(-e[8], 0, -e[10]).normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    return eye
      .addScaledVector(right, (side === 'r' ? 1 : -1) * 0.19)
      .addScaledVector(fwd, -0.24 + lean)
      .add(new THREE.Vector3(0, -0.27, 0));
  }

  update(): void {
    if (!this.shown) return;
    for (const side of ['l', 'r'] as Side[]) {
      const j = this.jobs[side];
      if (!j) {
        this.arms.set(side, null);
        continue;
      }
      const sh = this.shoulderAt(side, j.lean ?? 0);
      const fwd = sh.clone().sub(j.wrist).setY(0).normalize();
      const out = new THREE.Vector3(-fwd.z, 0, fwd.x).multiplyScalar(side === 'r' ? -1 : 1);
      const pole = j.pole ?? out.multiplyScalar(0.6).add(new THREE.Vector3(0, -1, 0)).normalize();
      const toward = elbowToward(j.wrist, sh, pole);
      const a = this.anchors[side];
      a.position.set(0, 0, 0);
      a.quaternion.identity();
      a.updateMatrixWorld(true);
      this.arms.set(side, a, grip([j.wrist.x, j.wrist.y, j.wrist.z], [j.along.x, j.along.y, j.along.z], [j.palm.x, j.palm.y, j.palm.z], [toward.x, toward.y, toward.z], j.shape));
      this.arms.shoulder(side, sh, true);
    }
    this.camera.updateMatrixWorld(true);
    this.arms.update();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.anchors.l.removeFromParent();
    this.anchors.r.removeFromParent();
  }
}

export { mixShape };
