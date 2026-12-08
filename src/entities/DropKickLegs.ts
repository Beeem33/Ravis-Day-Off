import * as THREE from 'three';
import { FirstPersonLegs } from './RaviVisual';

/**
 * DropKickLegs — both of Ravi's legs in first person, for a scripted
 * dropkick: the scene poses them every frame (where the hips are under the
 * camera, how far up the thighs swing, how bent the knees are) and they're
 * drawn as his own legs, longer than life the way the other viewmodels draw
 * them.
 *
 * Each hip is a group under the camera, its thigh along its −Z: rotation.x
 * 0 has the leg straight out in front of the camera, −π/2 straight down.
 */
export class DropKickLegs {
  readonly root = new THREE.Group();
  private hip: Record<'l' | 'r', THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private knee: Record<'l' | 'r', number> = { l: 0, r: 0 };
  private legs: FirstPersonLegs;
  /** How much further than his own the legs are drawn. */
  static readonly REACH = 1.12;

  constructor(camera: THREE.PerspectiveCamera) {
    camera.add(this.root);
    this.root.visible = false;
    this.root.add(this.hip.l, this.hip.r);
    this.root.traverse((o) => {
      o.frustumCulled = false;
    });
    this.legs = new FirstPersonLegs(this.root, camera, 0x0a0e16)
      .set('l', this.hip.l, () => this.knee.l)
      .set('r', this.hip.r, () => this.knee.r)
      .lengthen(DropKickLegs.REACH);
  }

  /**
   * Both legs, mirrored: the hips `y` under the camera and `z` along it (+
   * back), each `apart` off the middle; swung up by `swing` (0 out in front,
   * −π/2 down), splayed out by `splay`, the knees bent by `knee`. `lag` holds
   * the left a little behind the right (it's never quite together).
   */
  pose(y: number, z: number, apart: number, swing: number, splay: number, knee: number, lag = 0): void {
    for (const [s, h] of [
      [1, this.hip.r],
      [-1, this.hip.l]
    ] as [number, THREE.Group][]) {
      const l = s < 0 ? lag : 0;
      h.position.set(s * apart, y, z);
      h.rotation.set(swing - l * 0.6, -s * splay, s * 0.04, 'YXZ');
      this.knee[s > 0 ? 'r' : 'l'] = Math.max(0, knee + l * 0.9);
    }
    this.legs.update();
  }

  set visible(on: boolean) {
    this.root.visible = on;
  }

  get visible(): boolean {
    return this.root.visible;
  }
}
