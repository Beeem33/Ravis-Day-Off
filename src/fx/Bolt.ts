import * as THREE from 'three';

/**
 * A bolt of current between two points: a jagged line of thin additive
 * segments with a wider, fainter halo round each, re-drawn whenever `set` is
 * called (call it every few hundredths of a second while it's live and it
 * crawls). Built once; shown and hidden with `visible`.
 */
export class Bolt {
  readonly group = new THREE.Group();
  private core: THREE.Mesh[] = [];
  private halo: THREE.Mesh[] = [];
  private pts: THREE.Vector3[] = [];
  private static geo: THREE.BoxGeometry | null = null;
  private tmp = new THREE.Vector3();
  private side = new THREE.Vector3();
  private up = new THREE.Vector3();

  constructor(private n = 14, thick = 0.03, color = 0xd8f8ff) {
    if (!Bolt.geo) Bolt.geo = new THREE.BoxGeometry(1, 1, 1);
    const coreMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const haloMat = new THREE.MeshBasicMaterial({ color: 0x3aa8ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (let i = 0; i < n; i++) {
      const c = new THREE.Mesh(Bolt.geo, coreMat);
      c.scale.set(thick, thick, 1);
      const h = new THREE.Mesh(Bolt.geo, haloMat);
      h.scale.set(thick * 3, thick * 3, 1);
      c.renderOrder = h.renderOrder = 5;
      this.group.add(c, h);
      this.core.push(c);
      this.halo.push(h);
    }
    for (let i = 0; i <= n; i++) this.pts.push(new THREE.Vector3());
    this.group.visible = false;
  }

  set visible(v: boolean) {
    this.group.visible = v;
  }

  get visible(): boolean {
    return this.group.visible;
  }

  /** Re-draw it from `a` to `b`, kinked by up to `jitter` metres (most in the middle). */
  set(a: THREE.Vector3, b: THREE.Vector3, jitter: number): void {
    const dir = this.tmp.copy(b).sub(a);
    const len = dir.length();
    dir.normalize();
    this.side.set(-dir.z, 0, dir.x);
    if (this.side.lengthSq() < 1e-4) this.side.set(1, 0, 0);
    this.side.normalize();
    this.up.crossVectors(dir, this.side).normalize();
    for (let i = 0; i <= this.n; i++) {
      const k = i / this.n;
      const env = Math.sin(k * Math.PI);
      const p = this.pts[i].copy(a).addScaledVector(dir, k * len);
      if (i > 0 && i < this.n) {
        p.addScaledVector(this.side, (Math.random() - 0.5) * 2 * jitter * env);
        p.addScaledVector(this.up, (Math.random() - 0.5) * 2 * jitter * env);
      }
    }
    for (let i = 0; i < this.n; i++) {
      const p0 = this.pts[i];
      const p1 = this.pts[i + 1];
      const l = p0.distanceTo(p1);
      for (const m of [this.core[i], this.halo[i]]) {
        m.position.copy(p0).add(p1).multiplyScalar(0.5);
        m.lookAt(p1);
        m.scale.z = l;
      }
    }
  }
}
