import * as CANNON from 'cannon-es';

/**
 * Fixes to cannon-es, applied once at start-up.
 *
 * A sphere near a trimesh asks the trimesh, every step, for the triangles
 * round it (getTrianglesInAABB), and then tests each one. cannon-es answers
 * from an octree that has two problems for a big mesh like Level 16's cave
 * (twelve thousand triangles, a tunnel 150m long):
 *
 *  - its aabbQuery visits every node of the tree on every query (it checks a
 *    node's box before taking its triangles, but queues the children anyway);
 *  - a triangle that crosses any of a node's split planes stays in that node,
 *    and the cave runs straight down the root's middle: a thousand floor and
 *    roof triangles sit in the root and come back from every query.
 *
 * So a sphere on the cave floor tested ~1400 triangles a step, and a crawler's
 * ragdoll is two dozen spheres: 60ms a physics step for one of them. Big
 * trimeshes get a uniform grid instead (built the first time they're asked):
 * each 1m cell lists the triangles whose bounds touch it, and a query takes
 * the cells under its box and keeps the triangles whose own bounds overlap
 * it — a few dozen at most. The octree's pruning is fixed as well, for
 * anything that still uses it.
 */
type OctNode = { aabb: CANNON.AABB; data: number[]; children: OctNode[] };

interface Grid {
  cell: number;
  x0: number;
  y0: number;
  z0: number;
  nx: number;
  ny: number;
  nz: number;
  cells: (number[] | undefined)[];
  /** Each triangle's bounds: minx, miny, minz, maxx, maxy, maxz. */
  tb: Float32Array;
  stamp: Uint32Array;
  pass: number;
}

const GRID_MIN_TRIS = 512;

function buildGrid(t: CANNON.Trimesh): Grid {
  const v = t.vertices;
  const ix = t.indices;
  const n = ix.length / 3;
  const tb = new Float32Array(n * 6);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    let a = Infinity, b = Infinity, c = Infinity, d = -Infinity, e = -Infinity, f = -Infinity;
    for (let k = 0; k < 3; k++) {
      const j = ix[i * 3 + k] * 3;
      const px = v[j], py = v[j + 1], pz = v[j + 2];
      if (px < a) a = px;
      if (py < b) b = py;
      if (pz < c) c = pz;
      if (px > d) d = px;
      if (py > e) e = py;
      if (pz > f) f = pz;
    }
    tb.set([a, b, c, d, e, f], i * 6);
    if (a < x0) x0 = a;
    if (b < y0) y0 = b;
    if (c < z0) z0 = c;
    if (d > x1) x1 = d;
    if (e > y1) y1 = e;
    if (f > z1) z1 = f;
  }
  const cell = 1;
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell) + 1);
  const ny = Math.max(1, Math.ceil((y1 - y0) / cell) + 1);
  const nz = Math.max(1, Math.ceil((z1 - z0) / cell) + 1);
  const cells: (number[] | undefined)[] = new Array(nx * ny * nz);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    const ax = Math.floor((tb[o] - x0) / cell), bx = Math.floor((tb[o + 3] - x0) / cell);
    const ay = Math.floor((tb[o + 1] - y0) / cell), by = Math.floor((tb[o + 4] - y0) / cell);
    const az = Math.floor((tb[o + 2] - z0) / cell), bz = Math.floor((tb[o + 5] - z0) / cell);
    for (let gz = az; gz <= bz; gz++)
      for (let gy = ay; gy <= by; gy++)
        for (let gx = ax; gx <= bx; gx++) {
          const k = gx + nx * (gy + ny * gz);
          (cells[k] ??= []).push(i);
        }
  }
  return { cell, x0, y0, z0, nx, ny, nz, cells, tb, stamp: new Uint32Array(n), pass: 0 };
}

export function patchCannon(): void {
  // ---- The solver: nothing to solve between two bodies that can't move. A settled corpse's ragdoll
  // joints are a dozen equations each, put to the solver every step (ten iterations of them) though
  // both their bodies are asleep and won't integrate a thing: a few lab corpses cost more than the
  // rest of the world. A body that's shot or landed on wakes, and its joints are back in the solve.
  const SP = CANNON.Solver.prototype as unknown as { addEquation(eq: CANNON.Equation): void; __stillSkip?: boolean };
  if (!SP.__stillSkip) {
    SP.__stillSkip = true;
    const still = (b: CANNON.Body): boolean => b.sleepState === CANNON.Body.SLEEPING || b.type === CANNON.Body.STATIC;
    SP.addEquation = function (this: CANNON.Solver, eq: CANNON.Equation): void {
      if (!eq.enabled || eq.bi.isTrigger || eq.bj.isTrigger) return;
      if (still(eq.bi) && still(eq.bj)) return;
      this.equations.push(eq);
    };
  }

  // ---- The octree: prune the subtrees a query misses
  const probe = new CANNON.Trimesh([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2]);
  let proto: Record<string, unknown> | null = Object.getPrototypeOf((probe as unknown as { tree: object }).tree);
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'aabbQuery')) proto = Object.getPrototypeOf(proto);
  if (proto && !(proto as { __pruned?: boolean }).__pruned) {
  (proto as { __pruned?: boolean }).__pruned = true;
  proto.aabbQuery = function (this: OctNode, aabb: CANNON.AABB, result: number[]): number[] {
    const queue: OctNode[] = [this];
    while (queue.length) {
      const node = queue.pop()!;
      if (!node.aabb.overlaps(aabb)) continue;
      const d = node.data;
      for (let i = 0; i < d.length; i++) result.push(d[i]);
      const c = node.children;
      for (let i = 0; i < c.length; i++) queue.push(c[i]);
    }
    return result;
  };
  }

  // ---- Big trimeshes: a grid instead of the octree
  const T = CANNON.Trimesh.prototype as unknown as {
    getTrianglesInAABB(this: CANNON.Trimesh & { __grid?: Grid }, aabb: CANNON.AABB, result: number[]): number[];
  };
  if ((T as unknown as { __gridPatched?: boolean }).__gridPatched) return;
  (T as unknown as { __gridPatched?: boolean }).__gridPatched = true;
  const octreeQuery = T.getTrianglesInAABB;
  T.getTrianglesInAABB = function (aabb, result) {
    if (this.indices.length / 3 < GRID_MIN_TRIS) return octreeQuery.call(this, aabb, result);
    const g = (this.__grid ??= buildGrid(this));
    const s = this.scale;
    const lx = aabb.lowerBound.x / s.x, ly = aabb.lowerBound.y / s.y, lz = aabb.lowerBound.z / s.z;
    const ux = aabb.upperBound.x / s.x, uy = aabb.upperBound.y / s.y, uz = aabb.upperBound.z / s.z;
    const ax = Math.max(0, Math.floor((Math.min(lx, ux) - g.x0) / g.cell)), bx = Math.min(g.nx - 1, Math.floor((Math.max(lx, ux) - g.x0) / g.cell));
    const ay = Math.max(0, Math.floor((Math.min(ly, uy) - g.y0) / g.cell)), by = Math.min(g.ny - 1, Math.floor((Math.max(ly, uy) - g.y0) / g.cell));
    const az = Math.max(0, Math.floor((Math.min(lz, uz) - g.z0) / g.cell)), bz = Math.min(g.nz - 1, Math.floor((Math.max(lz, uz) - g.z0) / g.cell));
    if (ax > bx || ay > by || az > bz) return result;
    // (each triangle once, however many of the cells it's in)
    g.pass = (g.pass + 1) >>> 0;
    if (g.pass === 0) {
      g.stamp.fill(0);
      g.pass = 1;
    }
    const tb = g.tb;
    const x0 = Math.min(lx, ux), x1 = Math.max(lx, ux), y0 = Math.min(ly, uy), y1 = Math.max(ly, uy), z0 = Math.min(lz, uz), z1 = Math.max(lz, uz);
    for (let gz = az; gz <= bz; gz++)
      for (let gy = ay; gy <= by; gy++)
        for (let gx = ax; gx <= bx; gx++) {
          const list = g.cells[gx + g.nx * (gy + g.ny * gz)];
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const t = list[i];
            if (g.stamp[t] === g.pass) continue;
            g.stamp[t] = g.pass;
            const o = t * 6;
            if (tb[o] > x1 || tb[o + 3] < x0 || tb[o + 1] > y1 || tb[o + 4] < y0 || tb[o + 2] > z1 || tb[o + 5] < z0) continue;
            result.push(t);
          }
        }
    return result;
  };
}
