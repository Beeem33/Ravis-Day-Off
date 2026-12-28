import * as THREE from 'three';
import { skinOf, smin, smax, ramp, type Field } from '../../src/entities/sculpt';

/** What the two men are made with: cloth shapes, a noise, a mesh thinner, and the shade in the hollows. */

export type P2 = [number, number];
export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
export const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
export const bump = (x: number, w: number): number => Math.exp(-(x * x) / (w * w));

/** Signed distance to a polygon in the plane. */
export function poly(pts: P2[]): (x: number, y: number) => number {
  return (x, y) => {
    let d = 1e9;
    let s = 1;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1];
      const wx = x - pts[i][0], wy = y - pts[i][1];
      const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
      d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
      const a = y >= pts[i][1], b = y < pts[j][1], c = ex * wy > ey * wx;
      if ((a && b && c) || (!a && !b && !c)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}

/** A body of soft-cornered slices, one to a height: [y, half width, to the front, to the back]. */
export function loft(rows: number[][], p = 2.5, zc = -0.01): Field {
  const at = (y: number, k: number): number => {
    let i = 0;
    while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
    const a = rows[Math.max(0, i - 1)], b = rows[i], c = rows[i + 1], e = rows[Math.min(rows.length - 1, i + 2)];
    const t = Math.min(1, Math.max(0, (y - b[0]) / (c[0] - b[0])));
    const h = c[0] - b[0];
    const m0 = ((c[k] - a[k]) / (c[0] - a[0])) * h, m1 = ((e[k] - b[k]) / (e[0] - b[0])) * h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[k] + (t3 - t2) * m1;
  };
  return (x, y, z) => {
    const w = at(y, 1);
    const zz = z - zc;
    const f = zz > 0 ? at(y, 2) : at(y, 3);
    const ax = Math.abs(x) + 1e-5, az = Math.abs(zz) + 1e-5;
    const n = (ax / w) ** p + (az / f) ** p;
    const r = n ** (1 / p);
    const g = (r / n) * Math.hypot(ax ** (p - 1) / w ** p, az ** (p - 1) / f ** p);
    const d = (r - 1) / Math.max(g, 4);
    return Math.max(d, y - rows[rows.length - 1][0], rows[0][0] - y);
  };
}

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
/** Smooth noise, -1 to 1. */
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const s = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  const u = s(x - i), v = s(y - j), w = s(z - k);
  const L = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c = (a: number, b: number, e: number): number => hash(i + a, j + b, k + e);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}
/** Folds: the sharp side of a noise. */
export const fold = (x: number, y: number, z: number): number => 1 - Math.abs(noise(x, y, z)) * 2.2;

export type Paint = (p: THREE.Vector3, n: THREE.Vector3, ao: number, c: THREE.Color) => void;

export interface Part {
  name: string;
  mat: string;
  f: Field;
  box: [number, number, number, number, number, number];
  cell: number;
  /** How many triangles it may keep. */
  tris: number;
  paint: Paint;
  /** Texture repeats a metre. */
  uv?: number;
  /** Also on the other side (x turned over). */
  mirror?: boolean;
}

export interface Baked { name: string; mat: string; pos: Float32Array; nor: Float32Array; col: Float32Array; uv: Float32Array; idx: Uint32Array }

/** Thin a mesh to `want` triangles: the edges whose going changes its shape least, first. */
export function thin(pos: Float32Array, tri: number[], want: number): { pos: Float32Array; idx: number[] } {
  const nv = pos.length / 3;
  let nt = tri.length / 3;
  if (nt <= want) return { pos, idx: tri };
  const T = Int32Array.from(tri);
  const alive = new Uint8Array(nt).fill(1);
  const P = Float64Array.from(pos);
  const Q = new Float64Array(nv * 10);
  const around: number[][] = Array.from({ length: nv }, () => []);
  const nrm = (a: number, b: number, c: number, o: number[]): number => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    o[0] = uy * vz - uz * vy; o[1] = uz * vx - ux * vz; o[2] = ux * vy - uy * vx;
    const l = Math.hypot(o[0], o[1], o[2]);
    if (l > 1e-14) { o[0] /= l; o[1] /= l; o[2] /= l; }
    return l;
  };
  const addPlane = (v: number, a: number, b: number, c: number, d: number, w: number): void => {
    const q = v * 10;
    Q[q] += w * a * a; Q[q + 1] += w * a * b; Q[q + 2] += w * a * c; Q[q + 3] += w * a * d; Q[q + 4] += w * b * b;
    Q[q + 5] += w * b * c; Q[q + 6] += w * b * d; Q[q + 7] += w * c * c; Q[q + 8] += w * c * d; Q[q + 9] += w * d * d;
  };
  const o = [0, 0, 0];
  const edges = new Map<number, number>();
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    const l = nrm(a, b, c, o);
    const d = -(o[0] * P[a * 3] + o[1] * P[a * 3 + 1] + o[2] * P[a * 3 + 2]);
    for (const v of [a, b, c]) { addPlane(v, o[0], o[1], o[2], d, l); around[v].push(t); }
    for (const [i, j] of [[a, b], [b, c], [c, a]]) { const k = Math.min(i, j) * nv + Math.max(i, j); edges.set(k, (edges.get(k) ?? 0) + 1); }
  }
  // An open edge stays where it is
  for (const [k, n] of edges) if (n === 1) {
    const i = Math.floor(k / nv), j = k % nv;
    const t = around[i].find((q) => around[j].includes(q))!;
    nrm(T[t * 3], T[t * 3 + 1], T[t * 3 + 2], o);
    const ex = P[j * 3] - P[i * 3], ey = P[j * 3 + 1] - P[i * 3 + 1], ez = P[j * 3 + 2] - P[i * 3 + 2];
    const L = Math.hypot(ex, ey, ez);
    const a = (ey * o[2] - ez * o[1]) / L, b = (ez * o[0] - ex * o[2]) / L, c = (ex * o[1] - ey * o[0]) / L;
    const d = -(a * P[i * 3] + b * P[i * 3 + 1] + c * P[i * 3 + 2]);
    addPlane(i, a, b, c, d, L * L * 20); addPlane(j, a, b, c, d, L * L * 20);
  }
  const err = (i: number, j: number, x: number, y: number, z: number): number => {
    const q = (n: number): number => Q[i * 10 + n] + Q[j * 10 + n];
    return q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9);
  };
  const best = [0, 0, 0];
  const cost = (i: number, j: number): number => {
    let m = Infinity;
    for (const k of [0, 0.5, 1]) {
      const x = P[i * 3] + (P[j * 3] - P[i * 3]) * k, y = P[i * 3 + 1] + (P[j * 3 + 1] - P[i * 3 + 1]) * k, z = P[i * 3 + 2] + (P[j * 3 + 2] - P[i * 3 + 2]) * k;
      const e = err(i, j, x, y, z);
      if (e < m) { m = e; best[0] = x; best[1] = y; best[2] = z; }
    }
    const L2 = (P[i * 3] - P[j * 3]) ** 2 + (P[i * 3 + 1] - P[j * 3 + 1]) ** 2 + (P[i * 3 + 2] - P[j * 3 + 2]) ** 2;
    return m + L2 * L2 * 0.002 + 1e-15 * L2;
  };
  const ver = new Int32Array(nv);
  const heap: [number, number, number, number, number][] = [];
  const push = (e: [number, number, number, number, number]): void => {
    let i = heap.push(e) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; }
    heap[i] = e;
  };
  const pop = (): [number, number, number, number, number] | undefined => {
    const top = heap[0];
    const e = heap.pop();
    if (e && heap.length) {
      let i = 0;
      for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; }
      heap[i] = e;
    }
    return top;
  };
  for (const k of edges.keys()) { const i = Math.floor(k / nv), j = k % nv; push([cost(i, j), i, j, 0, 0]); }
  const o2 = [0, 0, 0];
  while (nt > want) {
    const e = pop();
    if (!e) break;
    const [, i, j, vi, vj] = e;
    if (ver[i] !== vi || ver[j] !== vj || ver[i] < 0 || ver[j] < 0) continue;
    cost(i, j);
    const [x, y, z] = best;
    // Nothing may turn over
    let ok = true;
    for (const [v, w] of [[i, j], [j, i]]) {
      for (const t of around[v]) {
        if (!alive[t]) continue;
        const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
        if (a === w || b === w || c === w) continue;
        nrm(a, b, c, o);
        const sx = P[v * 3], sy = P[v * 3 + 1], sz = P[v * 3 + 2];
        P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
        const l = nrm(a, b, c, o2);
        P[v * 3] = sx; P[v * 3 + 1] = sy; P[v * 3 + 2] = sz;
        if (l < 1e-12 || o[0] * o2[0] + o[1] * o2[1] + o[2] * o2[2] < 0.35) { ok = false; break; }
      }
      if (!ok) break;
    }
    if (!ok) continue;
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    for (let k = 0; k < 10; k++) Q[i * 10 + k] += Q[j * 10 + k];
    for (const t of around[j]) {
      if (!alive[t]) continue;
      if (T[t * 3] === i || T[t * 3 + 1] === i || T[t * 3 + 2] === i) { alive[t] = 0; nt--; continue; }
      for (let k = 0; k < 3; k++) if (T[t * 3 + k] === j) T[t * 3 + k] = i;
      around[i].push(t);
    }
    ver[j] = -1;
    ver[i]++;
    around[i] = around[i].filter((t) => alive[t]);
    const near = new Set<number>();
    for (const t of around[i]) for (let k = 0; k < 3; k++) if (T[t * 3 + k] !== i) near.add(T[t * 3 + k]);
    for (const n of near) push([cost(i, n), i, n, ver[i], ver[n]]);
  }
  const map = new Int32Array(nv).fill(-1);
  const np: number[] = [];
  const ni: number[] = [];
  for (let t = 0; t < alive.length; t++) if (alive[t]) for (let k = 0; k < 3; k++) {
    const v = T[t * 3 + k];
    if (map[v] < 0) { map[v] = np.length / 3; np.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
    ni.push(map[v]);
  }
  return { pos: Float32Array.from(np), idx: ni };
}

/** Sculpt a part, thin it, set the way it faces from the sculpture, shade its hollows, lay the cloth on it. */
export function bake(p: Part, all: Field): Baked {
  const b = p.box;
  const s = skinOf(p.f, new THREE.Box3(V(b[0], b[1], b[2]), V(b[3], b[4], b[5])), p.cell);
  const full = s.idx.length / 3;
  const t = thin(s.pos, s.idx, p.tris);
  const nv = t.pos.length / 3;
  const N = new Float32Array(nv * 3);
  const C = new Float32Array(nv * 3);
  const q = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  const e = p.cell * 0.4;
  const f = p.f;
  for (let i = 0; i < nv; i++) {
    let x = t.pos[i * 3], y = t.pos[i * 3 + 1], z = t.pos[i * 3 + 2];
    for (let k = 0; k < 2; k++) {
      n.set(f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)).divideScalar(2 * e);
      const g = Math.max(0.3, n.lengthSq());
      const d = THREE.MathUtils.clamp(f(x, y, z), -p.cell, p.cell) / g;
      if (k === 0) { x -= n.x * d; y -= n.y * d; z -= n.z * d; }
    }
    n.normalize();
    t.pos[i * 3] = x; t.pos[i * 3 + 1] = y; t.pos[i * 3 + 2] = z;
    n.toArray(N, i * 3);
    let ao = 0;
    let w = 0;
    for (const [h, k] of [[0.006, 1], [0.014, 0.8], [0.03, 0.6], [0.06, 0.5]]) {
      ao += k * Math.min(1, Math.max(0, all(x + n.x * h, y + n.y * h, z + n.z * h) / h));
      w += k;
    }
    ao = 0.32 + 0.68 * Math.min(1, (ao / w) * 1.12);
    p.paint(q.set(x, y, z), n, ao, c);
    c.multiplyScalar(ao).toArray(C, i * 3);
  }
  // The cloth's laid on from whichever side each triangle mostly faces
  const k = p.uv ?? 25;
  const key = new Map<number, number>();
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < t.idx.length; i += 3) {
    const [a, bb, cc] = [t.idx[i], t.idx[i + 1], t.idx[i + 2]];
    const sx = Math.abs(N[a * 3] + N[bb * 3] + N[cc * 3]), sy = Math.abs(N[a * 3 + 1] + N[bb * 3 + 1] + N[cc * 3 + 1]), sz = Math.abs(N[a * 3 + 2] + N[bb * 3 + 2] + N[cc * 3 + 2]);
    const ax = sy > sx * 1.3 && sy > sz * 1.3 ? 1 : sx > sz ? 0 : 2;
    for (const v of [a, bb, cc]) {
      const h = v * 3 + ax;
      let at = key.get(h);
      if (at === undefined) {
        at = pos.length / 3;
        key.set(h, at);
        const x = t.pos[v * 3], y = t.pos[v * 3 + 1], z = t.pos[v * 3 + 2];
        pos.push(x, y, z);
        nor.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
        col.push(C[v * 3], C[v * 3 + 1], C[v * 3 + 2]);
        if (ax === 0) uv.push(z * k, y * k); else if (ax === 1) uv.push(x * k, z * k); else uv.push(x * k, y * k);
      }
      idx.push(at);
    }
  }
  if (p.mirror) {
    const m = pos.length / 3, ni = idx.length;
    for (let i = 0; i < m; i++) { pos.push(-pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); nor.push(-nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); col.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); uv.push(uv[i * 2], uv[i * 2 + 1]); }
    for (let i = 0; i < ni; i += 3) idx.push(idx[i] + m, idx[i + 2] + m, idx[i + 1] + m);
  }
  console.log(`  ${p.name.padEnd(10)} ${full} -> ${idx.length / 3} triangles`);
  return { name: p.name, mat: p.mat, pos: Float32Array.from(pos), nor: Float32Array.from(nor), col: Float32Array.from(col), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
}
export { smin, smax, ramp, type Field };
