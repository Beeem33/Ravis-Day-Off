import * as THREE from 'three';
import { grabberHead, wetFlesh } from './AlienCreatures';

/**
 * The grabber's tongue: a stretch of ribbed flesh from the cannon's mouth to
 * whatever it's got hold of, a sag in it, the little mouth on its end.
 *
 * Its tube is one buffer made once and bent into shape in place each frame
 * (no new geometry while it's out), so holding a man on it and swinging him
 * about costs next to nothing.
 */
const SEGS = 24;
const RADIAL = 8;

export class GrabTongue {
  state: 'idle' | 'out' | 'hold' | 'back' = 'idle';
  readonly from = new THREE.Vector3();
  readonly tip = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, -1);
  len = 0;
  readonly mesh: THREE.Mesh;
  readonly head: THREE.Group;
  private pos: THREE.BufferAttribute;
  private curve = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
  private frames: { n: THREE.Vector3; b: THREE.Vector3 }[] = [];
  private t = 0;

  constructor(scene: THREE.Object3D, private radius = 0.045, headScale = 0.55) {
    const g = new THREE.BufferGeometry();
    const n = (SEGS + 1) * (RADIAL + 1);
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([0.75, 0.25, 0.45], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const idx: number[] = [];
    for (let s = 0; s < SEGS; s++)
      for (let r = 0; r < RADIAL; r++) {
        const a = s * (RADIAL + 1) + r;
        const b = a + RADIAL + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    g.setIndex(idx);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.mesh = new THREE.Mesh(g, wetFlesh(4));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.head = grabberHead().group;
    this.head.scale.setScalar(headScale);
    this.head.visible = false;
    for (let s = 0; s <= SEGS; s++) this.frames.push({ n: new THREE.Vector3(), b: new THREE.Vector3() });
    scene.add(this.mesh, this.head);
  }

  /** Reeled back in (call each frame), and drawn from `from` to `tip`. */
  update(dt: number): void {
    this.t += dt;
    if (this.state === 'back') {
      this.len = Math.max(0, this.len - 55 * dt);
      this.dir.copy(this.tip).sub(this.from).normalize();
      this.tip.copy(this.from).addScaledVector(this.dir, this.len);
      if (this.len < 0.3) this.state = 'idle';
    }
    const on = this.state !== 'idle' && this.len > 0.05;
    this.mesh.visible = on;
    this.head.visible = on;
    if (!on) return;
    const a = this.from;
    const b = this.tip;
    const len = a.distanceTo(b);
    const [p0, p1, p2, p3] = this.curve.points;
    p0.copy(a);
    p3.copy(b);
    p1.copy(a).lerp(b, 0.25).add(new THREE.Vector3(Math.sin(this.t * 13) * 0.0025 * len, 0, Math.cos(this.t * 11) * 0.0025 * len));
    p2.copy(a).lerp(b, 0.5).y -= Math.min(1.2, len * 0.05);
    this.curve.updateArcLengths();
    // A frame along it (normal and binormal at each ring) from a fixed up, kept from flipping
    const c = new THREE.Vector3();
    const tng = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const P = this.pos;
    for (let s = 0; s <= SEGS; s++) {
      const u = s / SEGS;
      this.curve.getPointAt(u, c);
      this.curve.getTangentAt(u, tng);
      const f = this.frames[s];
      f.n.crossVectors(tng, Math.abs(tng.y) > 0.95 ? v.set(1, 0, 0) : up).normalize();
      f.b.crossVectors(tng, f.n).normalize();
      const rib = this.radius * (1 + 0.25 * Math.max(0, Math.sin(u * len * 9))) * (1 - 0.25 * u);
      for (let r = 0; r <= RADIAL; r++) {
        const ang = (r / RADIAL) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        v.copy(f.n).multiplyScalar(ca * rib).addScaledVector(f.b, sa * rib);
        P.setXYZ(s * (RADIAL + 1) + r, c.x + v.x, c.y + v.y, c.z + v.z);
      }
    }
    P.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.head.position.copy(b);
    this.head.lookAt(c.copy(b).add(this.curve.getTangentAt(1, tng)));
  }
}
