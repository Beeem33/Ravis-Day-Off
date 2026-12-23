import * as THREE from 'three';

/**
 * Sculpting with distance fields: a shape is a function that says how far a
 * point is from its skin (below zero inside), built out of simple solids
 * melted into one another, and `skinOf` lays a smooth mesh over it. Good for
 * the soft, seamless shapes that primitives stuck together never make: a body.
 */
export type Field = (x: number, y: number, z: number) => number;

/** The nearer of two, melted together over `k` metres where they meet. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

export function ramp(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** A limb: a cone with round ends from `a` (radius ra) to `b` (rb), `belly` thicker in the middle. */
export function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, belly = 0): Field {
  const ax = a.x, ay = a.y, az = a.z;
  const dx = b.x - ax, dy = b.y - ay, dz = b.z - az;
  const L2 = Math.max(1e-9, dx * dx + dy * dy + dz * dz);
  return (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / L2));
    const ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t;
    return Math.sqrt(ex * ex + ey * ey + ez * ez) - (ra + (rb - ra) * t + belly * 4 * t * (1 - t));
  };
}

/** An egg: radii (rx, ry, rz), stood in `m`'s frame. */
export function egg(m: THREE.Matrix4, rx: number, ry: number, rz: number): Field {
  const e = m.clone().invert().elements;
  return (x, y, z) => {
    const a = (e[0] * x + e[4] * y + e[8] * z + e[12]) / rx;
    const b = (e[1] * x + e[5] * y + e[9] * z + e[13]) / ry;
    const c = (e[2] * x + e[6] * y + e[10] * z + e[14]) / rz;
    const k0 = Math.sqrt(a * a + b * b + c * c);
    const k1 = Math.sqrt((a / rx) ** 2 + (b / ry) ** 2 + (c / rz) ** 2);
    return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
}

export interface Skin {
  pos: Float32Array;
  nor: Float32Array;
  idx: number[];
}

/** A mesh over the field's zero, inside `box`, on a grid of `cell` (open where the box cuts it). */
export function skinOf(f: Field, box: THREE.Box3, cell: number): Skin {
  const { min, max } = box;
  const nx = Math.ceil((max.x - min.x) / cell) + 1;
  const ny = Math.ceil((max.y - min.y) / cell) + 1;
  const nz = Math.ceil((max.z - min.z) / cell) + 1;
  const val = new Float32Array(nx * ny * nz);
  // Only the blocks the skin might run through are worth sampling closely
  const B = 6;
  const reach = B * cell * 0.87 * 1.5;
  for (let bz = 0; bz < nz; bz += B)
    for (let by = 0; by < ny; by += B)
      for (let bx = 0; bx < nx; bx += B) {
        const c = f(min.x + (bx + B / 2) * cell, min.y + (by + B / 2) * cell, min.z + (bz + B / 2) * cell);
        const far = Math.abs(c) > reach;
        for (let k = bz; k < Math.min(nz, bz + B); k++)
          for (let j = by; j < Math.min(ny, by + B); j++)
            for (let i = bx; i < Math.min(nx, bx + B); i++)
              val[i + nx * (j + ny * k)] = far ? c : f(min.x + i * cell, min.y + j * cell, min.z + k * cell);
      }
  const at = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const o = i + nx * (j + ny * k);
        let inside = 0;
        for (let c = 0; c < 8; c++) if (val[o + corner[c]] < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        let x = 0, y = 0, z = 0, n = 0;
        for (const [a, b] of edges) {
          const va = val[o + corner[a]];
          const vb = val[o + corner[b]];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          x += (a & 1) + ((b & 1) - (a & 1)) * t;
          y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          n++;
        }
        at[o] = pos.length / 3;
        pos.push(min.x + (i + x / n) * cell, min.y + (j + y / n) * cell, min.z + (k + z / n) * cell);
      }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  const Y = nx;
  const Z = nx * ny;
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const o = i + nx * (j + ny * k);
        const v = val[o] < 0;
        if (v !== val[o + 1] < 0) quad(at[o - Y - Z], at[o - Z], at[o], at[o - Y], !v);
        if (v !== val[o + Y] < 0) quad(at[o - 1 - Z], at[o - 1], at[o], at[o - Z], !v);
        if (v !== val[o + Z] < 0) quad(at[o - 1 - Y], at[o - Y], at[o], at[o - 1], !v);
      }
  // Every point down onto the skin itself, and the way it faces there
  const P = new Float32Array(pos);
  const N = new Float32Array(pos.length);
  const e = cell * 0.35;
  for (let i = 0; i < P.length; i += 3) {
    let gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < 2; it++) {
      const x = P[i], y = P[i + 1], z = P[i + 2];
      gx = (f(x + e, y, z) - f(x - e, y, z)) / (2 * e);
      gy = (f(x, y + e, z) - f(x, y - e, z)) / (2 * e);
      gz = (f(x, y, z + e) - f(x, y, z - e)) / (2 * e);
      const g2 = Math.max(0.2, gx * gx + gy * gy + gz * gz);
      const d = THREE.MathUtils.clamp(f(x, y, z), -cell, cell) / g2;
      if (it === 0) {
        P[i] -= gx * d;
        P[i + 1] -= gy * d;
        P[i + 2] -= gz * d;
      }
    }
    const l = Math.hypot(gx, gy, gz) || 1;
    N[i] = gx / l;
    N[i + 1] = gy / l;
    N[i + 2] = gz / l;
  }
  return { pos: P, nor: N, idx };
}
