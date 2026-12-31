import * as THREE from 'three';

/** A big mesh that stays where it is, its triangles sorted by where they are on the plan. */
interface Plan {
  geo: THREE.BufferGeometry;
  ver: number;
  at: THREE.Matrix4;
  /** Nine numbers a triangle (in the world), and how level each is. */
  t: number[];
  up: number[];
  cells: Map<number, number[]>;
  /** The ones too big to be in squares. */
  wide: number[];
  built: number;
}

interface Job {
  m: THREE.Mesh;
  p: Plan;
  i: number;
  n: number;
}

export interface Below {
  object: THREE.Object3D;
  distance: number;
  y: number;
}

const CELL = 1;
const key = (x: number, z: number): number => (x + 4096) * 8192 + (z + 4096);
/** Fewer triangles than this and they may as well be gone through one by one. */
const BIG = 200;

/**
 * DownLook — what's straight down from a point. Every dead man and every one
 * dying on his feet is asking it of a whole level, several times a second,
 * and a level's walls and stairs are one mesh of forty thousand triangles: a
 * ray goes through all of them, every time. So the big ones that don't move
 * are sorted, once, by the square metre, and only what's over that metre is
 * looked at. Anything else (small, moving, instanced) gets the ray.
 */
export class DownLook {
  private plans = new WeakMap<THREE.Object3D, Plan | 'no' | 'soon'>();
  private todo: Job[] = [];
  private asked = 0;
  private ray = new THREE.Raycaster();
  private near: THREE.Object3D[] = [];
  private static readonly DOWN = new THREE.Vector3(0, -1, 0);

  constructor() {
    // (drawn or not: what a level leaves out of the picture, far off, is there all the same)
    this.ray.layers.enableAll();
  }

  /** The first thing under there, no further than `far`; `skip`ped things aside, and anything steeper than `level` (1 flat, 0 upright). */
  under(list: THREE.Object3D[], x: number, y: number, z: number, far: number, skip: (o: THREE.Object3D) => boolean, level = 0): Below | null {
    this.near.length = 0;
    let best: Below | null = null;
    let reach = far;
    for (const o of list) {
      if (skip(o)) continue;
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && m.geometry) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        _s.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
        const c = _s.center;
        const r = _s.radius + 0.02;
        if (Math.abs(c.x - x) > r || Math.abs(c.z - z) > r || c.y + r < y - far || c.y - r > y) continue;
        const p = this.plan(m);
        if (p) {
          const d = this.drop(p, x, y, z, reach, level);
          if (d !== null) {
            best = { object: o, distance: d, y: y - d };
            reach = d;
          }
          continue;
        }
      }
      this.near.push(o);
    }
    if (!this.near.length) return best;
    this.ray.set(_o.set(x, y, z), DownLook.DOWN);
    this.ray.far = reach;
    for (const h of this.ray.intersectObjects(this.near, false)) {
      if (level > 0 && _n.copy(h.face?.normal ?? _up).transformDirection(h.object.matrixWorld).y <= level) continue;
      return { object: h.object, distance: h.distance, y: h.point.y };
    }
    return best;
  }

  /**
   * The sorting, a little at a time: `ms` of it, from a level's own frame.
   * Never all at once, in the middle of a fight, because somebody's asked:
   * till a mesh is done it gets the ray, as it always did.
   */
  work(list: THREE.Object3D[], ms: number): void {
    if (this.asked >= list.length && !this.todo.length) return;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const j = this.todo[0];
      if (!j) {
        if (this.asked >= list.length) return;
        const m = list[this.asked++] as THREE.Mesh;
        if (m.isMesh && m.geometry && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) this.plan(m);
        continue;
      }
      if (this.sort(j, 400)) {
        this.todo.shift();
        this.plans.set(j.m, j.p);
      }
    }
  }

  private plan(m: THREE.Mesh): Plan | null {
    const had = this.plans.get(m);
    if (had === 'no' || had === 'soon') return null;
    const g = m.geometry;
    const pos = g.attributes.position as THREE.BufferAttribute;
    if (had && had.geo === g && had.ver === pos.version && had.at.equals(m.matrixWorld)) return had;
    const n = g.index ? g.index.count : pos ? pos.count : 0;
    const mat = m.material as THREE.Material;
    const odd =
      !pos || n < BIG * 3 || m.userData.carry || m.userData.enemy || Array.isArray(m.material) || !mat || mat.side === THREE.BackSide || g.drawRange.count !== Infinity || g.drawRange.start !== 0 || !!g.morphAttributes.position;
    // (moved, or been changed, more than the once: it's one of those that does)
    if (odd || (had && had.built >= 3)) {
      this.plans.set(m, 'no');
      return null;
    }
    this.plans.set(m, 'soon');
    this.todo.push({ m, i: 0, n, p: { geo: g, ver: pos.version, at: m.matrixWorld.clone(), t: [], up: [], cells: new Map(), wide: [], built: (had?.built ?? 0) + 1 } });
    return null;
  }

  /** So many more of its triangles. True once that's all of them. */
  private sort(j: Job, many: number): boolean {
    const { p, n } = j;
    const g = p.geo;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const both = (j.m.material as THREE.Material).side === THREE.DoubleSide;
    const e = p.at.elements;
    const flip = p.at.determinant() < 0 ? -1 : 1;
    const v = _v;
    const end = Math.min(n, j.i + many * 3);
    for (let i = j.i; i + 2 < end; i += 3) {
      for (let k = 0; k < 3; k++) {
        const q = g.index ? g.index.getX(i + k) : i + k;
        const x = pos.getX(q);
        const y = pos.getY(q);
        const z = pos.getZ(q);
        v[k * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        v[k * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        v[k * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
      const ax = v[3] - v[0];
      const ay = v[4] - v[1];
      const az = v[5] - v[2];
      const bx = v[6] - v[0];
      const by = v[7] - v[1];
      const bz = v[8] - v[2];
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz);
      const up = l > 1e-12 ? (flip * ny) / l : 0;
      if (Math.abs(up) < 1e-3 || (up < 0 && !both)) continue;
      const id = p.up.length;
      p.up.push(up);
      for (let k = 0; k < 9; k++) p.t.push(v[k]);
      const x0 = Math.floor(Math.min(v[0], v[3], v[6]) / CELL);
      const x1 = Math.floor(Math.max(v[0], v[3], v[6]) / CELL);
      const z0 = Math.floor(Math.min(v[2], v[5], v[8]) / CELL);
      const z1 = Math.floor(Math.max(v[2], v[5], v[8]) / CELL);
      // (a whole floor in two triangles: quicker asked every time than put in every square)
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 60) {
        p.wide.push(id);
        continue;
      }
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const c = p.cells.get(key(cx, cz));
          if (c) c.push(id);
          else p.cells.set(key(cx, cz), [id]);
        }
    }
    j.i += many * 3;
    return j.i >= n;
  }

  /** How far down to the first of them, if any. */
  private drop(p: Plan, x: number, y: number, z: number, far: number, level: number): number | null {
    let best: number | null = null;
    const { t, up, wide } = p;
    const c = p.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    const some = c ? c.length : 0;
    for (let k = 0; k < some + wide.length; k++) {
      const id = k < some ? c![k] : wide[k - some];
      if (level > 0 && up[id] <= level) continue;
      const i = id * 9;
      const x0 = t[i];
      const z0 = t[i + 2];
      const ax = t[i + 3] - x0;
      const az = t[i + 5] - z0;
      const bx = t[i + 6] - x0;
      const bz = t[i + 8] - z0;
      const det = ax * bz - bx * az;
      if (det === 0) continue;
      const px = x - x0;
      const pz = z - z0;
      const u = (px * bz - bx * pz) / det;
      const w = (ax * pz - px * az) / det;
      if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
      const d = y - (t[i + 1] + u * (t[i + 4] - t[i + 1]) + w * (t[i + 7] - t[i + 1]));
      if (d < 0 || d > far || (best !== null && d >= best)) continue;
      best = d;
    }
    return best;
  }
}
const _v = new Float64Array(9);
const _s = new THREE.Sphere();
const _o = new THREE.Vector3();
const _n = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
