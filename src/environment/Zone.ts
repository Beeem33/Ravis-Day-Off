import * as THREE from 'three';

/**
 * Part of a level that can't be seen from the rest of it: everything behind a
 * shut door, say. Hidden, it costs nothing to draw, and whoever's in it
 * needn't be kept moving.
 *
 * The lights in it are left alone. Turning one off changes how many there
 * are, and every shader in the level is built for that number: they'd all be
 * compiled again on the spot.
 */
export class Zone {
  private put: THREE.Object3D[] = [];
  private _hidden = false;

  constructor(private readonly parts: THREE.Object3D[]) {}

  /** Every mesh in `group` that's wholly where `inside` says (its box, in the world), bar anything in `not`. */
  static within(group: THREE.Object3D, inside: (b: THREE.Box3) => boolean, not: THREE.Object3D[] = []): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const box = new THREE.Box3();
    group.updateMatrixWorld(true);
    const look = (o: THREE.Object3D): void => {
      if (not.includes(o)) return;
      const m = o as THREE.Mesh;
      if (m.geometry && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh) {
        box.makeEmpty().expandByObject(m);
        let lit = false;
        m.traverse((c) => (lit ||= !!(c as THREE.Light).isLight));
        if (!box.isEmpty() && inside(box) && !lit) {
          out.push(m); // (and whatever hangs off it)
          return;
        }
      }
      for (const c of o.children) look(c);
    };
    look(group);
    return out;
  }

  get hidden(): boolean {
    return this._hidden;
  }

  /** Out of sight, or back (only what was there to be seen when it went). */
  hide(on: boolean): void {
    if (on === this._hidden) return;
    this._hidden = on;
    if (on) {
      this.put = this.parts.filter((o) => o.visible);
      for (const o of this.put) o.visible = false;
    } else for (const o of this.put.splice(0)) o.visible = true;
  }
}
