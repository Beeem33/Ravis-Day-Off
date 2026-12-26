import * as THREE from 'three';
import { FirstPersonArms, grip, type HandShape } from './RaviVisual';

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** A card pinched flat between the thumb, under it, and his first two fingers. */
const PINCH: HandShape = { fingers: [[30, 22, 12], [32, 24, 14], [48, 52, 30], [56, 60, 34]], thumb: [0.35, 0.3, 0.2], spread: 2 };
/** One finger out. */
const POKE: HandShape = { fingers: [[6, 8, 5], [70, 88, 50], [76, 92, 54], [80, 94, 56]], thumb: [0.5, 0.7, 0.5] };

/**
 * His right hand at the gate: the keycard into its reader, and then a finger
 * on the button. Worked in the gate's own directions (into it is −Z), so the
 * card goes in square however he's stood.
 */
export class GateHand {
  private root = new THREE.Group();
  private hand = new THREE.Group();
  private arms: FirstPersonArms;
  private mode: 'card' | 'press' | null = null;
  private t = 0;
  /** What it's for: the slot, or the button (world). */
  private target = new THREE.Vector3();
  /** Once, as the card goes home, as it's read, and as the button goes down. */
  onEvent: (e: 'in' | 'read' | 'press' | 'done') => void = () => {};

  constructor(
    private camera: THREE.Camera,
    private card: THREE.Object3D
  ) {
    camera.add(this.root);
    this.root.add(this.hand);
    this.arms = new FirstPersonArms(this.root, camera);
    this.root.visible = false;
  }

  get busy(): boolean {
    return this.mode !== null;
  }

  start(mode: 'card' | 'press', target: THREE.Vector3): void {
    this.mode = mode;
    this.t = 0;
    this.target.copy(target);
    this.root.visible = true;
    if (mode === 'card') {
      this.hand.add(this.card);
      this.card.visible = true;
      this.card.scale.setScalar(1);
      // Lying flat, its long way forward
      this.card.position.set(-0.012, -0.045, -0.205);
      this.card.rotation.set(-Math.PI / 2, 0, 0);
    } else this.card.visible = false;
  }

  /** How far in the button is (0..1). */
  get pressed(): number {
    return this.mode === 'press' ? smooth((this.t - 0.42) / 0.1) * (1 - smooth((this.t - 0.62) / 0.2)) : 0;
  }

  update(dt: number): void {
    if (!this.mode) return;
    const was = this.t;
    this.t += dt;
    const at = (x: number): boolean => was < x && this.t >= x;
    const t = this.t;
    let up: number;
    let near: number;
    if (this.mode === 'card') {
      up = smooth(t / 0.55) * (1 - smooth((t - 1.85) / 0.45));
      // Card's front edge: a hand's width off, then in, then out again
      near = 0.13 - 0.17 * smooth((t - 0.6) / 0.28) + 0.17 * smooth((t - 1.55) / 0.3);
      if (at(0.86)) this.onEvent('in');
      if (at(1.3)) this.onEvent('read');
      if (at(2.3)) return this.end();
    } else {
      up = smooth(t / 0.4) * (1 - smooth((t - 0.75) / 0.4));
      near = 0.09 - 0.1 * smooth((t - 0.38) / 0.12) + 0.1 * smooth((t - 0.62) / 0.2);
      if (at(0.5)) this.onEvent('press');
      if (at(1.15)) return this.end();
    }
    this.camera.updateWorldMatrix(true, false);
    const inv = this.camera.matrixWorld.clone().invert();
    const reach = this.mode === 'card' ? 0.248 : 0.192;
    const want = this.target.clone().add(new THREE.Vector3(this.mode === 'card' ? 0.012 : -0.012, this.mode === 'card' ? 0.045 : 0.012, reach + near)).applyMatrix4(inv);
    // Up from below, out of sight
    const rest = new THREE.Vector3(0.2, -0.62, -0.12);
    this.hand.position.lerpVectors(rest, want, up);
    const q = new THREE.Quaternion().setFromRotationMatrix(inv);
    this.hand.quaternion.slerpQuaternions(new THREE.Quaternion(), q, up);
    this.hand.updateMatrixWorld(true);
    const g = grip([0, 0, 0], [0, this.mode === 'card' ? -0.08 : 0.02, -1], [0, -1, 0], [0.2, -0.3, 1], this.mode === 'card' ? PINCH : POKE);
    g.toward = this.arms.forearm('r', this.hand, g.wrist, new THREE.Vector3(0.5, -1, 0.1));
    this.arms.set('r', this.hand, g).update();
  }

  private end(): void {
    this.mode = null;
    this.root.visible = false;
    this.onEvent('done');
  }
}
