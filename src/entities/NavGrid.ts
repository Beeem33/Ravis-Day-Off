import * as THREE from 'three';
import type { Collider } from '../environment/OfficeLevelBuilder';

const CELL = 0.3;

/**
 * NavGrid — where a person can stand on a floor, worked out from what's solid
 * on it, and the way from one place to another round the furniture. One per
 * set of colliders, made when it's first asked for and again if anything has
 * been added or knocked out since (a wall coming in, a lorry parked on it).
 */
export class NavGrid {
  private static made = new WeakMap<Collider[], { grid: NavGrid; key: number }>();

  static of(colliders: Collider[], bounds: THREE.Box3, radius: number): NavGrid {
    let key = colliders.length * 1000;
    for (const c of colliders) if (c.disabled) key++;
    const had = NavGrid.made.get(colliders);
    if (had && had.key === key) return had.grid;
    const grid = new NavGrid(colliders, bounds, radius);
    NavGrid.made.set(colliders, { grid, key });
    return grid;
  }

  private readonly nx: number;
  private readonly nz: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly blocked: Uint8Array;

  private constructor(colliders: Collider[], b: THREE.Box3, radius: number) {
    this.x0 = b.min.x;
    this.z0 = b.min.z;
    this.nx = Math.ceil((b.max.x - b.min.x) / CELL) + 1;
    this.nz = Math.ceil((b.max.z - b.min.z) / CELL) + 1;
    this.blocked = new Uint8Array(this.nx * this.nz);
    for (const c of colliders) {
      if (c.disabled || c.box.max.y < 0.12 || c.box.min.y > 1.6) continue;
      const i0 = Math.max(0, Math.ceil((c.box.min.x - radius - this.x0) / CELL));
      const i1 = Math.min(this.nx - 1, Math.floor((c.box.max.x + radius - this.x0) / CELL));
      const k0 = Math.max(0, Math.ceil((c.box.min.z - radius - this.z0) / CELL));
      const k1 = Math.min(this.nz - 1, Math.floor((c.box.max.z + radius - this.z0) / CELL));
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) this.blocked[k * this.nx + i] = 1;
    }
  }

  private cell(x: number, z: number): number {
    const i = THREE.MathUtils.clamp(Math.round((x - this.x0) / CELL), 0, this.nx - 1);
    const k = THREE.MathUtils.clamp(Math.round((z - this.z0) / CELL), 0, this.nz - 1);
    return k * this.nx + i;
  }

  private at(c: number): THREE.Vector3 {
    return new THREE.Vector3(this.x0 + (c % this.nx) * CELL, 0, this.z0 + Math.floor(c / this.nx) * CELL);
  }

  /** The nearest place to stand to a point, within a metre and a half or so; −1 if there's none. */
  private free(x: number, z: number): number {
    const c = this.cell(x, z);
    if (!this.blocked[c]) return c;
    const ci = c % this.nx;
    const ck = Math.floor(c / this.nx);
    let best = -1;
    let bestD = Infinity;
    for (let dk = -5; dk <= 5; dk++) {
      for (let di = -5; di <= 5; di++) {
        const i = ci + di;
        const k = ck + dk;
        if (i < 0 || k < 0 || i >= this.nx || k >= this.nz || this.blocked[k * this.nx + i]) continue;
        const d = Math.hypot(this.x0 + i * CELL - x, this.z0 + k * CELL - z);
        if (d < bestD) {
          bestD = d;
          best = k * this.nx + i;
        }
      }
    }
    return best;
  }

  /** Can somebody walk it in a straight line? */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / (CELL * 0.5)));
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      if (this.blocked[this.cell(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u)]) return false;
    }
    return true;
  }

  /**
   * The way from `from` to `to` (or as near it as can be stood), corners cut.
   * Null if there isn't one.
   */
  path(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] | null {
    const s = this.free(from.x, from.z);
    const g = this.free(to.x, to.z);
    if (s < 0 || g < 0) return null;
    if (s === g) return [this.at(g)];
    const { nx, nz, blocked } = this;
    const gi = g % nx;
    const gk = Math.floor(g / nx);
    const h = (c: number): number => {
      const dx = Math.abs((c % nx) - gi);
      const dz = Math.abs(Math.floor(c / nx) - gk);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const cost = new Map<number, number>([[s, 0]]);
    const prev = new Map<number, number>();
    const done = new Set<number>();
    // A binary heap of [priority, cell]
    const heap: [number, number][] = [[h(s), s]];
    const push = (e: [number, number]): void => {
      let i = heap.push(e) - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const [, c] = pop();
      if (c === g) break;
      if (done.has(c)) continue;
      done.add(c);
      const ci = c % nx;
      const ck = Math.floor(c / nx);
      const base = cost.get(c)!;
      for (let dk = -1; dk <= 1; dk++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dk) continue;
          const i = ci + di;
          const k = ck + dk;
          if (i < 0 || k < 0 || i >= nx || k >= nz) continue;
          const n = k * nx + i;
          if (blocked[n]) continue;
          if (di && dk && (blocked[ck * nx + i] || blocked[k * nx + ci])) continue; // (not through a corner)
          const v = base + (di && dk ? 1.414 : 1);
          if (v < (cost.get(n) ?? Infinity)) {
            cost.set(n, v);
            prev.set(n, c);
            push([v + h(n), n]);
          }
        }
      }
    }
    if (!prev.has(g)) return null;
    const cells: THREE.Vector3[] = [];
    for (let c = g; c !== s; c = prev.get(c)!) cells.push(this.at(c));
    cells.push(this.at(s));
    cells.reverse();
    // Pull it tight: from each point, straight to the furthest one that can be walked to
    const out: THREE.Vector3[] = [];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.clear(cells[i], cells[j])) j--;
      out.push(cells[j]);
      i = j;
    }
    return out;
  }
}
