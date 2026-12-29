import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint, profiledTube, wetFlesh } from './AlienCreatures';

/**
 * What comes back up: lengths of gut in loops, a rack of ribs with the meat
 * still on it, a skull, a leg to the knee, lumps. All made at load and kept
 * out of sight; thrown, they fly, bounce once, wet, and lie where they stop.
 */
interface Piece {
  m: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  state: 'off' | 'fly' | 'still';
  /** Half how thick it is lying down. */
  low: number;
  hit: number;
}

let geos: { g: THREE.BufferGeometry; low: number }[] | null = null;
function pieces(): { g: THREE.BufferGeometry; low: number }[] {
  if (geos) return geos;
  const out: { g: THREE.BufferGeometry; low: number }[] = [];
  const red = (g: THREE.BufferGeometry, a: number, b: number): THREE.BufferGeometry => {
    const A = new THREE.Color(a);
    const B = new THREE.Color(b);
    paint(g, (p, _n, o) => void o.copy(A).lerp(B, 0.5 + 0.5 * Math.sin(p.x * 37 + p.y * 29 + p.z * 41)));
    return g;
  };
  // Gut, in loops
  for (let k = 0; k < 3; k++) {
    const pts = Array.from({ length: 15 }, (_, i) => {
      const a = i * (1.1 + k * 0.23);
      const r = 0.1 + 0.07 * Math.sin(i * 1.7 + k);
      return new THREE.Vector3(Math.cos(a) * r + i * 0.022 - 0.15, Math.abs(Math.sin(i * 1.3 + k)) * 0.05, Math.sin(a) * r * 1.2);
    });
    out.push({ g: red(profiledTube(new THREE.CatmullRomCurve3(pts), 130, 9, (u) => 0.03 * (1 + 0.28 * Math.sin(u * 120) + 0.2 * Math.sin(u * 23)) * Math.min(1, Math.min(u, 1 - u) * 14 + 0.35)), 0x9a4a52, 0x6a2a3a), low: 0.03 });
  }
  // Ribs, on a stretch of spine
  {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++)
      for (const s of [-1, 1]) {
        const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.02, i * 0.07 - 0.18), new THREE.Vector3(s * 0.12, 0.05, i * 0.07 - 0.17), new THREE.Vector3(s * (0.17 - Math.abs(i - 2.5) * 0.012), -0.04, i * 0.07 - 0.14), new THREE.Vector3(s * (i === 4 ? 0.13 : 0.08), -0.13, i * 0.07 - 0.12)]);
        parts.push(profiledTube(c, 14, 6, (u) => 0.012 * (1 - u * 0.4)));
      }
    for (let i = 0; i < 9; i++) {
      const v = new THREE.IcosahedronGeometry(0.03, 1).toNonIndexed();
      v.scale(1, 1.1, 0.8);
      v.translate(0, 0.025, i * 0.055 - 0.24);
      v.deleteAttribute('uv');
      const n = v.getAttribute('position').count;
      v.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      parts.push(v);
    }
    out.push({ g: red(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!, 0xd8c8a0, 0x8a2a22), low: 0.1 });
  }
  // The skull, long, teeth in it
  {
    const s = new THREE.SphereGeometry(0.12, 26, 18);
    const p = s.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const f = z > 0 ? 1 + z * 13 : 1;
      const hole = Math.exp(-((Math.abs(x) - 0.06) ** 2 + (y - 0.05) ** 2 + (z - 0.07) ** 2) * 1300);
      p.setXYZ(i, x * (z > 0 ? 0.68 : 1) * (1 - hole * 0.5), y * (z > 0 ? 0.55 : 0.85), z * f * (1 - hole * 0.45));
    }
    s.computeVertexNormals();
    const parts = [s.toNonIndexed()];
    for (let i = 0; i < 12; i++) {
      const t = new THREE.ConeGeometry(0.007, 0.036, 5).toNonIndexed();
      t.rotateX(Math.PI);
      t.translate((i % 2 ? 1 : -1) * 0.045, -0.055, 0.1 + Math.floor(i / 2) * 0.028);
      parts.push(t);
    }
    out.push({ g: red(mergeGeometries(parts, false)!, 0xdccfa8, 0xa03a2a), low: 0.06 });
  }
  // A leg to the knee
  {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.2, 0, 0), new THREE.Vector3(0, 0.05, 0.02), new THREE.Vector3(0.2, 0, 0.06), new THREE.Vector3(0.3, -0.02, 0.05)]);
    out.push({ g: red(profiledTube(c, 26, 10, (u, a) => (0.065 - 0.036 * u) * (1 + 0.16 * Math.sin(a * 3 + u * 12) + (u < 0.05 ? -0.4 : 0))), 0x5a2a3a, 0x8a3a3a), low: 0.045 });
  }
  // Lumps of it
  for (let k = 0; k < 3; k++) {
    const g = new THREE.IcosahedronGeometry(0.075 + k * 0.02, 3);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const n = 1 + 0.25 * Math.sin(x * 40 + k) * Math.sin(y * 35) + 0.14 * Math.sin(z * 60 + k * 2);
      p.setXYZ(i, x * n * 1.3, y * n * 0.7, z * n);
    }
    g.computeVertexNormals();
    out.push({ g: red(g, 0x8a1a24, 0x4a1020), low: 0.05 });
  }
  geos = out;
  return out;
}

/**
 * Blood right in front of his face: small, wet, and drawn out along the way
 * it's going, where the level's flat drops would only be spots. Its own
 * space is whatever it's hung on (the camera).
 */
export class Gush {
  readonly mesh: THREE.InstancedMesh;
  private at: THREE.Vector3[] = [];
  private v: THREE.Vector3[] = [];
  private r: number[] = [];
  private left: number[] = [];
  private next = 0;
  private live = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private g = new THREE.Vector3();
  private static readonly Y = new THREE.Vector3(0, 1, 0);

  constructor(private n = 220) {
    const mat = new THREE.MeshPhysicalMaterial({ color: 0x7a0410, emissive: 0x2a0004, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) {
      this.mesh.setMatrixAt(i, this.m);
      this.at.push(new THREE.Vector3());
      this.v.push(new THREE.Vector3());
      this.r.push(0);
      this.left.push(0);
    }
  }
  /** `count` of them out of `from` along `v` (m/s), `loose` about it. */
  spurt(from: THREE.Vector3, v: THREE.Vector3, count: number, loose = 0.5, size = 1): void {
    this.live = 1.2;
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (k + 1) % this.n;
      this.at[k].copy(from).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.02));
      this.v[k].copy(v).multiplyScalar(0.35 + Math.random() * 0.9).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(loose * 2 * Math.random()));
      this.r[k] = (0.0011 + Math.pow(Math.random(), 3) * 0.0062) * size;
      this.left[k] = 0.5 + Math.random() * 0.6;
    }
  }
  /** `down`: the way things fall, in its own space. */
  update(dt: number, down: THREE.Vector3): void {
    if (this.live <= 0) return;
    this.live -= dt;
    this.g.copy(down).multiplyScalar(6 * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.left[i] <= 0) continue;
      this.left[i] -= dt;
      const v = this.v[i].add(this.g);
      this.at[i].addScaledVector(v, dt);
      const sp = v.length();
      const r = this.left[i] <= 0 || this.live <= 0 ? 0 : this.r[i];
      this.q.setFromUnitVectors(Gush.Y, this.s.copy(v).divideScalar(Math.max(sp, 1e-4)));
      this.m.compose(this.at[i], this.q, this.s.set(r, r * (1 + Math.min(4.5, sp * 1.6)), r));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Guts {
  readonly group = new THREE.Group();
  private all: Piece[] = [];
  private next = 0;
  /** One of them down, hard enough to hear. */
  onLand: ((at: THREE.Vector3) => void) | null = null;

  constructor(sets = 3) {
    const mat = wetFlesh(3, { clearcoat: 1, rough: 0.22 });
    mat.sheen = 0;
    for (let s = 0; s < sets; s++)
      for (const { g, low } of pieces()) {
        const m = new THREE.Mesh(g, mat);
        m.visible = false;
        m.receiveShadow = true;
        this.group.add(m);
        this.all.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), state: 'off', low, hit: 0 });
      }
  }

  /** `n` of them out of `at` along `v`, spread by `loose`; `scale` for what they came out of. */
  spill(at: THREE.Vector3, v: THREE.Vector3, n: number, loose = 1.4, scale = 1): void {
    for (let i = 0; i < n; i++) {
      const p = this.all[this.next];
      this.next = (this.next + 1) % this.all.length;
      p.m.visible = true;
      p.m.scale.setScalar(scale * (0.9 + Math.random() * 0.4));
      p.m.position.copy(at).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.25));
      p.m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.v.copy(v).multiplyScalar(0.7 + Math.random() * 0.6).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(loose));
      p.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16);
      p.state = 'fly';
      p.hit = 0;
    }
  }

  update(dt: number, ground: (x: number, y: number, z: number) => number): void {
    for (const p of this.all) {
      if (p.state !== 'fly') continue;
      p.v.y -= 11 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.w.x * dt;
      p.m.rotation.y += p.w.y * dt;
      p.m.rotation.z += p.w.z * dt;
      const q = p.m.position;
      const g = ground(q.x, q.y + 0.4, q.z) + p.low * p.m.scale.x;
      if (q.y > g) continue;
      q.y = g;
      if (!p.hit) this.onLand?.(q);
      if (++p.hit > 2 || Math.abs(p.v.y) < 1.2) {
        p.state = 'still';
        // (on its flat, near enough)
        p.m.rotation.set(0, p.m.rotation.y, 0);
        continue;
      }
      p.v.set(p.v.x * 0.45, -p.v.y * 0.22, p.v.z * 0.45);
      p.w.multiplyScalar(0.4);
    }
  }
}
