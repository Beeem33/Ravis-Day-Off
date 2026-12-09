import * as THREE from 'three';

/**
 * Ways across one flat floor round the things standing on it: a grid of the
 * floor with every solid box grown by a body's width, A* over it, and the
 * result pulled straight wherever there's a clear line. For the people on a
 * set-piece floor who'd otherwise run in straight lines through the sofas.
 */
export class FloorPlanner {
  private nx: number;
  private nz: number;
  private blocked: Uint8Array;

  constructor(
    private boxes: THREE.Box3[],
    private bounds: { x0: number; x1: number; z0: number; z1: number },
    private y: number,
    private cell = 0.25,
    private radius = 0.36
  ) {
    this.nx = Math.ceil((bounds.x1 - bounds.x0) / cell);
    this.nz = Math.ceil((bounds.z1 - bounds.z0) / cell);
    this.blocked = new Uint8Array(this.nx * this.nz);
    for (let iz = 0; iz < this.nz; iz++)
      for (let ix = 0; ix < this.nx; ix++) {
        const x = bounds.x0 + (ix + 0.5) * cell;
        const z = bounds.z0 + (iz + 0.5) * cell;
        if (this.inside(x, z, radius)) this.blocked[iz * this.nx + ix] = 1;
      }
  }

  /** Every box on this floor that a body in this place would be standing in. */
  private inside(x: number, z: number, r: number): boolean {
    for (const b of this.boxes) if (x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r) return true;
    return false;
  }

  clear(x: number, z: number): boolean {
    return !this.inside(x, z, this.radius * 0.8);
  }

  private ix(x: number): number {
    return THREE.MathUtils.clamp(Math.floor((x - this.bounds.x0) / this.cell), 0, this.nx - 1);
  }
  private iz(z: number): number {
    return THREE.MathUtils.clamp(Math.floor((z - this.bounds.z0) / this.cell), 0, this.nz - 1);
  }

  /** The nearest free cell to this one, out in rings. */
  private free(i: number): number {
    if (!this.blocked[i]) return i;
    const cx = i % this.nx;
    const cz = Math.floor(i / this.nx);
    for (let r = 1; r < 24; r++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = cx + dx;
          const z = cz + dz;
          if (x < 0 || z < 0 || x >= this.nx || z >= this.nz) continue;
          const j = z * this.nx + x;
          if (!this.blocked[j]) return j;
        }
    return i;
  }

  private centre(i: number): THREE.Vector3 {
    return new THREE.Vector3(this.bounds.x0 + ((i % this.nx) + 0.5) * this.cell, this.y, this.bounds.z0 + (Math.floor(i / this.nx) + 0.5) * this.cell);
  }

  /** Clear the whole way between two points (checked every half cell)? */
  lineClear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      if (this.inside(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, this.radius * 0.9)) return false;
    }
    return true;
  }

  /** From a to b round everything: the corners to go by, ending on b (or the nearest free spot to it). */
  route(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] {
    if (this.lineClear(a, b)) return [b.clone().setY(this.y)];
    const start = this.free(this.iz(a.z) * this.nx + this.ix(a.x));
    const goal = this.free(this.iz(b.z) * this.nx + this.ix(b.x));
    const N = this.nx * this.nz;
    const g = new Float32Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const shut = new Uint8Array(N);
    const gx = goal % this.nx;
    const gz = Math.floor(goal / this.nx);
    const h = (i: number) => Math.hypot((i % this.nx) - gx, Math.floor(i / this.nx) - gz);
    // A binary heap of [f, i]
    const heap: number[] = [];
    const fOf: number[] = [];
    const push = (i: number, f: number) => {
      heap.push(i);
      fOf.push(f);
      let k = heap.length - 1;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (fOf[p] <= fOf[k]) break;
        [heap[p], heap[k]] = [heap[k], heap[p]];
        [fOf[p], fOf[k]] = [fOf[k], fOf[p]];
        k = p;
      }
    };
    const pop = (): number => {
      const top = heap[0];
      const li = heap.pop()!;
      const lf = fOf.pop()!;
      if (heap.length) {
        heap[0] = li;
        fOf[0] = lf;
        let k = 0;
        for (;;) {
          const l = k * 2 + 1;
          const r = l + 1;
          let m = k;
          if (l < heap.length && fOf[l] < fOf[m]) m = l;
          if (r < heap.length && fOf[r] < fOf[m]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          [fOf[m], fOf[k]] = [fOf[k], fOf[m]];
          k = m;
        }
      }
      return top;
    };
    g[start] = 0;
    push(start, h(start));
    const steps = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
    ];
    let found = false;
    while (heap.length) {
      const i = pop();
      if (shut[i]) continue;
      if (i === goal) {
        found = true;
        break;
      }
      shut[i] = 1;
      const x = i % this.nx;
      const z = Math.floor(i / this.nx);
      for (const [dx, dz, c] of steps) {
        const X = x + dx;
        const Z = z + dz;
        if (X < 0 || Z < 0 || X >= this.nx || Z >= this.nz) continue;
        const j = Z * this.nx + X;
        if (this.blocked[j] || shut[j]) continue;
        // no cutting a corner between two blocked cells
        if (dx && dz && (this.blocked[z * this.nx + X] || this.blocked[Z * this.nx + x])) continue;
        const ng = g[i] + c;
        if (ng < g[j]) {
          g[j] = ng;
          from[j] = i;
          push(j, ng + h(j));
        }
      }
    }
    if (!found) return [b.clone().setY(this.y)];
    const cells: THREE.Vector3[] = [];
    for (let i = goal; i !== -1; i = from[i]) cells.push(this.centre(i));
    cells.reverse();
    // Ends exact where they're clear
    if (this.clear(b.x, b.z)) cells[cells.length - 1] = b.clone().setY(this.y);
    // Pull it straight: from where we are, the furthest corner we can see
    const out: THREE.Vector3[] = [];
    let at = a.clone().setY(this.y);
    let k = 0;
    while (k < cells.length) {
      let far = k;
      for (let j = cells.length - 1; j > k; j--)
        if (this.lineClear(at, cells[j])) {
          far = j;
          break;
        }
      out.push(cells[far]);
      at = cells[far];
      k = far + 1;
    }
    return out;
  }

  /** Through each of these in turn, round whatever's in between. The first is where they are. */
  routeVia(points: THREE.Vector3[]): THREE.Vector3[] {
    const out = [points[0].clone().setY(this.y)];
    for (let i = 1; i < points.length; i++) out.push(...this.route(out[out.length - 1], points[i]));
    return out;
  }

  /** Out of anything they've been shoved into, the short way. */
  pushOut(p: THREE.Vector3, r = this.radius * 0.8): void {
    for (const b of this.boxes) {
      const x0 = b.min.x - r;
      const x1 = b.max.x + r;
      const z0 = b.min.z - r;
      const z1 = b.max.z + r;
      if (p.x <= x0 || p.x >= x1 || p.z <= z0 || p.z >= z1) continue;
      const dl = p.x - x0;
      const dr = x1 - p.x;
      const dn = p.z - z0;
      const df = z1 - p.z;
      const m = Math.min(dl, dr, dn, df);
      if (m === dl) p.x = x0;
      else if (m === dr) p.x = x1;
      else if (m === dn) p.z = z0;
      else p.z = z1;
    }
  }
}
