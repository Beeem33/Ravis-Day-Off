import * as THREE from 'three';
import { grabberHead, wetFlesh } from './AlienCreatures';

/**
 * The grabber's tongue: a stretch of ribbed flesh from the cannon's mouth to
 * whatever it's got hold of, the little mouth on its end.
 *
 * It has some give: it leaves the barrel the way the barrel points, sags with
 * its own weight, bows out behind a swing and quivers after it, wriggles on
 * its way out, and swallows (a lump running back down it) while it has hold.
 *
 * Its tube is one buffer made once and bent into shape in place each frame:
 * no new geometry, no garbage, while it's out.
 */
const SEGS = 30;
const RADIAL = 8;
/** Out, and back in (m/s). */
export const TONGUE_OUT = 62;
const TONGUE_BACK = 58;

export class GrabTongue {
  state: 'idle' | 'out' | 'hold' | 'back' = 'idle';
  readonly from = new THREE.Vector3();
  readonly tip = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, -1);
  /** The way the barrel points, if there's one: it leaves along that. */
  barrel: THREE.Vector3 | null = null;
  len = 0;
  readonly mesh: THREE.Mesh;
  readonly head: THREE.Group;
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private t = 0;
  /** How far its two bends are off the straight, and how fast they're going. */
  private bend = [new THREE.Vector3(), new THREE.Vector3()];
  private bendV = [new THREE.Vector3(), new THREE.Vector3()];
  private chord = new THREE.Vector3();
  private chordWas = new THREE.Vector3();
  private chordV = new THREE.Vector3();
  private live = false;
  private side = new THREE.Vector3(1, 0, 0);
  // (scratch)
  private p1 = new THREE.Vector3();
  private p2 = new THREE.Vector3();
  private c = new THREE.Vector3();
  private g = new THREE.Vector3();
  private n = new THREE.Vector3();
  private b = new THREE.Vector3();
  private w = new THREE.Vector3();

  constructor(
    scene: THREE.Object3D,
    private radius = 0.045,
    private headScale = 0.55
  ) {
    const g = new THREE.BufferGeometry();
    const n = (SEGS + 1) * (RADIAL + 1);
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nor);
    // Darker where it's rooted, raw pink out at the end
    const col = new Float32Array(n * 3);
    for (let s = 0; s <= SEGS; s++)
      for (let r = 0; r <= RADIAL; r++) {
        const u = s / SEGS;
        const k = 0.82 + 0.18 * Math.cos((r / RADIAL) * Math.PI * 2);
        col.set([(0.55 + 0.28 * u) * k, (0.17 + 0.12 * u) * k, (0.36 + 0.13 * u) * k], (s * (RADIAL + 1) + r) * 3);
      }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const idx: number[] = [];
    for (let s = 0; s < SEGS; s++)
      for (let r = 0; r < RADIAL; r++) {
        const a = s * (RADIAL + 1) + r;
        const b = a + RADIAL + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, wetFlesh(4));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.head = grabberHead().group;
    this.head.scale.setScalar(headScale);
    this.head.visible = false;
    scene.add(this.mesh, this.head);
  }

  get material(): THREE.Material {
    return this.mesh.material as THREE.Material;
  }

  /** Off along `at` from the mouth. */
  shoot(at: THREE.Vector3): void {
    this.dir.subVectors(at, this.from).normalize();
    this.state = 'out';
    this.len = 0;
    this.tip.copy(this.from);
    this.live = false;
  }

  /** The stretch it covers this frame on its way out: from where its tip was (`a`) to where it is now (its tip). */
  advance(dt: number, a: THREE.Vector3, speed = TONGUE_OUT): number {
    const before = this.len;
    this.len += speed * dt;
    a.copy(this.from).addScaledVector(this.dir, before);
    this.tip.copy(this.from).addScaledVector(this.dir, this.len);
    return this.len - before;
  }

  /** Reeled back in (call each frame), and drawn from `from` to `tip`. */
  update(dt: number): void {
    this.t += dt;
    if (this.state === 'back') {
      this.len = Math.min(this.len, this.tip.distanceTo(this.from));
      this.len = Math.max(0, this.len - TONGUE_BACK * dt);
      this.dir.copy(this.tip).sub(this.from).normalize();
      this.tip.copy(this.from).addScaledVector(this.dir, this.len);
      if (this.len < 0.3) this.state = 'idle';
    }
    const on = this.state !== 'idle' && this.len > 0.05;
    this.mesh.visible = on;
    this.head.visible = on;
    if (!on) {
      this.live = false;
      return;
    }
    this.flex(dt);
    const { from: a, tip: z, c, g, n, b, w, p1, p2, t } = this;
    const len = this.chord.length();
    const P = this.pos.array as Float32Array;
    const N = this.nor.array as Float32Array;
    // Thinner the further it's stretched
    const rad = this.radius * (1 - 0.22 * Math.min(1, len / 26));
    const ribs = 9;
    const gulp = this.state === 'hold' ? 1.15 - ((t * 0.9) % 1.3) : -9;
    n.copy(this.side);
    for (let s = 0; s <= SEGS; s++) {
      const u = s / SEGS;
      const i = 1 - u;
      // A curve through the four of them, and the way it's going there
      c.copy(a).multiplyScalar(i * i * i).addScaledVector(p1, 3 * i * i * u).addScaledVector(p2, 3 * i * u * u).addScaledVector(z, u * u * u);
      g.set(0, 0, 0)
        .addScaledVector(a, -3 * i * i)
        .addScaledVector(p1, 3 * i * i - 6 * i * u)
        .addScaledVector(p2, 6 * i * u - 3 * u * u)
        .addScaledVector(z, 3 * u * u)
        .normalize();
      // Its frame carried along it, never flipping over
      n.addScaledVector(g, -n.dot(g));
      if (n.lengthSq() < 1e-6) n.set(g.z, g.x, g.y).addScaledVector(g, -(g.z * g.x + g.x * g.y + g.y * g.z));
      n.normalize();
      if (s === 0) this.side.copy(n);
      b.crossVectors(g, n);
      const ph = u * len * ribs;
      const rib = Math.max(0, Math.sin(ph));
      const lump = Math.exp(-(((u - gulp) / 0.07) ** 2)) * 0.55;
      const R = rad * (1 + 0.24 * rib + lump) * (1.12 - 0.32 * u);
      // (the ribs' own slope, for the light on them)
      const slope = rib > 0 ? -0.55 * Math.cos(ph) : 0;
      for (let r = 0; r <= RADIAL; r++) {
        const ang = (r / RADIAL) * Math.PI * 2;
        w.copy(n).multiplyScalar(Math.cos(ang)).addScaledVector(b, Math.sin(ang));
        const k = (s * (RADIAL + 1) + r) * 3;
        P[k] = c.x + w.x * R;
        P[k + 1] = c.y + w.y * R;
        P[k + 2] = c.z + w.z * R;
        w.addScaledVector(g, slope).normalize();
        N[k] = w.x;
        N[k + 1] = w.y;
        N[k + 2] = w.z;
      }
    }
    this.pos.needsUpdate = true;
    this.nor.needsUpdate = true;
    // The mouth on its end: agape going out, worrying at what it's got
    this.head.position.copy(z);
    this.head.lookAt(c.copy(z).add(g));
    const bite = this.state === 'out' ? 1.25 : this.state === 'hold' ? 1.02 + Math.abs(Math.sin(t * 9)) * 0.1 : 0.85;
    this.head.scale.set(this.headScale * bite, this.headScale * bite, this.headScale);
  }

  /** Its two bends: off the straight by its sag, by the swing it's trailing, by its own wriggling; sprung, so they quiver. */
  private flex(dt: number): void {
    const { chord, chordWas, chordV, g, w } = this;
    chord.subVectors(this.tip, this.from);
    const len = chord.length() || 1;
    const still = this.state === 'hold' || this.state === 'back';
    if (!this.live) {
      this.live = true;
      chordWas.copy(chord);
      chordV.set(0, 0, 0);
      for (const v of [...this.bend, ...this.bendV]) v.set(0, 0, 0);
    }
    // How it's being swept (across itself: going out or in doesn't bend it)
    g.subVectors(chord, chordWas).divideScalar(Math.max(dt, 1e-3));
    chordWas.copy(chord);
    w.copy(chord).divideScalar(len);
    g.addScaledVector(w, -g.dot(w));
    if (g.lengthSq() > 1600) g.setLength(40);
    chordV.lerp(g, 1 - Math.exp(-dt * 24));
    const steps = Math.max(1, Math.min(8, Math.ceil(dt * 120 - 1e-6)));
    const h = Math.min(dt, 0.07) / steps;
    const sag = Math.min(1.4, len * (still ? 0.035 : 0.06));
    const wr = this.state === 'out' ? Math.min(0.28, len * 0.03) : 0.02;
    for (let i = 0; i < 2; i++) {
      const o = this.bend[i];
      const v = this.bendV[i];
      const k = i === 0 ? 0.8 : 1;
      const wx = Math.sin(this.t * 31 + i * 2.1) * wr;
      const wy = Math.cos(this.t * 27 + i * 2.6) * wr - sag * k;
      const wz = Math.sin(this.t * 24 + i * 1.4) * wr;
      for (let s = 0; s < steps; s++) {
        v.x += ((wx - chordV.x * 0.052 * k - o.x) * 420 - v.x * 13) * h;
        v.y += ((wy - chordV.y * 0.052 * k - o.y) * 420 - v.y * 13) * h;
        v.z += ((wz - chordV.z * 0.052 * k - o.z) * 420 - v.z * 13) * h;
        o.addScaledVector(v, h);
      }
      const most = len * 0.3;
      if (o.lengthSq() > most * most) o.setLength(most);
    }
    this.p1.copy(this.from).addScaledVector(chord, 1 / 3).add(this.bend[0]);
    this.p2.copy(this.from).addScaledVector(chord, 2 / 3).add(this.bend[1]);
    // Out of the barrel the way it points
    if (this.barrel) this.p1.addScaledVector(g.copy(this.barrel).multiplyScalar(len / 3).addScaledVector(chord, -1 / 3), 0.55);
  }
}
