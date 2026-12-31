import * as THREE from 'three';

/**
 * What blood lands on. A splat's a picture: laid down as a flat card it hangs
 * out over a ledge, floats across the gap by a door frame and stays behind in
 * the air when a lift goes up without it. Here the ground under it is found
 * for real: every triangle there is within its reach (of whatever it hit, and
 * whatever's next to that), cut to its outline. So it goes over an edge on to
 * the step below, stops where there's nothing, and lies over rough rock.
 *
 * Meshes are boxed up a few dozen triangles together the first time they're
 * asked about, so a whole merged floor costs a glance.
 */

const PER = 24;
interface Boxes {
  tris: number;
  n: number;
  box: Float32Array;
}
const boxed = new WeakMap<THREE.BufferGeometry, Boxes>();

function boxesOf(g: THREE.BufferGeometry): Boxes {
  const pos = g.getAttribute('position');
  const idx = g.index;
  const tris = Math.floor((idx ? idx.count : pos.count) / 3);
  const was = boxed.get(g);
  if (was && was.tris === tris) return was;
  const n = Math.ceil(tris / PER);
  const box = new Float32Array(n * 6);
  for (let b = 0; b < n; b++) {
    const o = b * 6;
    box.fill(Infinity, o, o + 3);
    box.fill(-Infinity, o + 3, o + 6);
    const end = Math.min(tris, (b + 1) * PER) * 3;
    for (let i = b * PER * 3; i < end; i++) {
      const v = idx ? idx.getX(i) : i;
      const x = pos.getX(v);
      const y = pos.getY(v);
      const z = pos.getZ(v);
      if (x < box[o]) box[o] = x;
      if (y < box[o + 1]) box[o + 1] = y;
      if (z < box[o + 2]) box[o + 2] = z;
      if (x > box[o + 3]) box[o + 3] = x;
      if (y > box[o + 4]) box[o + 4] = y;
      if (z > box[o + 5]) box[o + 5] = z;
    }
  }
  const made = { tris, n, box };
  boxed.set(g, made);
  return made;
}

/** The big ones boxed up now (a level loading), not on the first shot of a fight. */
export function readyForBlood(list: THREE.Object3D[]): void {
  for (const o of list) {
    const m = o as THREE.Mesh;
    if (m.isMesh && !o.userData.enemy && !o.userData.noDecal && m.geometry.getAttribute('position')?.count > 1500) boxesOf(m.geometry);
  }
}

/** Something blood can be on, near enough to matter, and where it's stood. */
export interface Ground {
  m: THREE.Mesh;
  at: THREE.Matrix4;
}

const S = new THREE.Sphere();

/**
 * Out of everything a bullet can hit: what's within `r` of `c`. `on` is what
 * the blood hit; whatever moves (`userData.carry`) is only its own ground,
 * and never anybody else's.
 */
export function groundNear(list: THREE.Object3D[], c: THREE.Vector3, r: number, on: THREE.Object3D | null): Ground[] {
  const out: Ground[] = [];
  const carry = on?.userData.carry ?? null;
  const seen = !on || on.visible;
  for (const o of list) {
    const m = o as THREE.Mesh;
    if (!m.isMesh) continue;
    const u = o.userData;
    if (o !== on) {
      if (u.enemy || u.glass || u.noDecal || (seen && on && !o.visible)) continue;
      if ((u.carry ?? null) !== carry) continue;
    }
    if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh) continue;
    const g = m.geometry;
    if (!g?.getAttribute('position')) continue;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const im = m as unknown as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      const M = new THREE.Matrix4();
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, M);
        if (M.elements[0] === 0 && M.elements[5] === 0) continue;
        M.premultiply(m.matrixWorld);
        S.copy(g.boundingSphere!).applyMatrix4(M);
        if (S.center.distanceToSquared(c) < (S.radius + r) ** 2) out.push({ m, at: M.clone() });
      }
      continue;
    }
    S.copy(g.boundingSphere!).applyMatrix4(m.matrixWorld);
    if (S.center.distanceToSquared(c) < (S.radius + r) ** 2) out.push({ m, at: m.matrixWorld });
  }
  return out;
}

/** One triangle of the ground, in the frame asked in: x and y across the surface, z out of it. */
export interface Tri {
  /** Its corners. */
  p: number[];
  /** Its normals there. */
  n: number[];
  /** The way it faces itself. */
  f: [number, number, number];
}

const inv = new THREE.Matrix4();
const D = new THREE.Matrix4();
const B = new THREE.Matrix4();
const NM = new THREE.Matrix3();
const box = new THREE.Box3();
const v = new THREE.Vector3();

/**
 * Every triangle of `near` that's in the box x0..x1, y0..y1, z0..z1 of
 * `frame` (no scale in it) and faces up out of it by at least `facing`.
 */
export function trianglesIn(near: Ground[], frame: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, facing: number): Tri[] {
  const out: Tri[] = [];
  inv.copy(frame).invert();
  for (const { m, at } of near) {
    const g = m.geometry;
    D.multiplyMatrices(inv, at);
    // (the box, seen from where the mesh's corners are written down)
    B.copy(D).invert();
    box.min.set(x0, y0, z0);
    box.max.set(x1, y1, z1);
    box.applyMatrix4(B);
    const { min, max } = box;
    const b = boxesOf(g);
    const pos = g.getAttribute('position');
    const nor = (m.material as THREE.MeshStandardMaterial).flatShading ? undefined : g.getAttribute('normal');
    const idx = g.index;
    const e = D.elements;
    const flip = D.determinant() < 0 ? -1 : 1;
    const side = Array.isArray(m.material) ? THREE.FrontSide : m.material.side;
    NM.getNormalMatrix(D);
    const q = NM.elements;
    const P = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < b.n; k++) {
      const o = k * 6;
      if (b.box[o] > max.x || b.box[o + 3] < min.x || b.box[o + 1] > max.y || b.box[o + 4] < min.y || b.box[o + 2] > max.z || b.box[o + 5] < min.z) continue;
      const end = Math.min(b.tris, (k + 1) * PER);
      for (let t = k * PER; t < end; t++) {
        for (let c = 0; c < 3; c++) {
          const i = idx ? idx.getX(t * 3 + c) : t * 3 + c;
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          P[c * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
          P[c * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          P[c * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        }
        if (Math.max(P[0], P[3], P[6]) < x0 || Math.min(P[0], P[3], P[6]) > x1) continue;
        if (Math.max(P[1], P[4], P[7]) < y0 || Math.min(P[1], P[4], P[7]) > y1) continue;
        if (Math.max(P[2], P[5], P[8]) < z0 || Math.min(P[2], P[5], P[8]) > z1) continue;
        const ax = P[3] - P[0], ay = P[4] - P[1], az = P[5] - P[2];
        const bx = P[6] - P[0], by = P[7] - P[1], bz = P[8] - P[2];
        let fx = ay * bz - az * by;
        let fy = az * bx - ax * bz;
        let fz = ax * by - ay * bx;
        const l = Math.hypot(fx, fy, fz) * flip;
        if (!(Math.abs(l) > 1e-10)) continue;
        fx /= l;
        fy /= l;
        fz /= l;
        // (seen from whichever side it's drawn from)
        const s = side === THREE.BackSide || (side === THREE.DoubleSide && fz < 0) ? -1 : 1;
        if (fz * s < facing) continue;
        const n: number[] = [];
        for (let c = 0; c < 3; c++) {
          if (!nor) {
            n.push(fx * s, fy * s, fz * s);
            continue;
          }
          const i = idx ? idx.getX(t * 3 + c) : t * 3 + c;
          const x = nor.getX(i);
          const y = nor.getY(i);
          const z = nor.getZ(i);
          v.set(q[0] * x + q[3] * y + q[6] * z, q[1] * x + q[4] * y + q[7] * z, q[2] * x + q[5] * y + q[8] * z).normalize();
          if (v.x * fx + v.y * fy + v.z * fz < 0) v.negate();
          n.push(v.x * s, v.y * s, v.z * s);
        }
        out.push({ p: P.slice(), n, f: [fx * s, fy * s, fz * s] });
      }
    }
  }
  return out;
}

/** Level with the surface itself, near enough. */
const LEVEL = 0.03;
const flat = (t: Tri): boolean => Math.abs(t.p[2]) < LEVEL && Math.abs(t.p[5]) < LEVEL && Math.abs(t.p[8]) < LEVEL;

/** Is (x, y) over this triangle? */
export function over(t: Tri, x: number, y: number): boolean {
  const p = t.p;
  const e = 1e-4;
  const a = (p[3] - p[0]) * (y - p[1]) - (p[4] - p[1]) * (x - p[0]);
  const b = (p[6] - p[3]) * (y - p[4]) - (p[7] - p[4]) * (x - p[3]);
  const c = (p[0] - p[6]) * (y - p[7]) - (p[1] - p[7]) * (x - p[6]);
  return (a >= -e && b >= -e && c >= -e) || (a <= e && b <= e && c <= e);
}

/** Is there surface at (x, y), level with where it was hit? */
export const solidAt = (tris: Tri[], x: number, y: number): boolean => tris.some((t) => flat(t) && over(t, x, y));

const G = 9;
/** Where there's surface under a splat `sx` by `sy`: a grid of G by G across it. */
export function cover(tris: Tri[], sx: number, sy: number): { grid: Uint8Array; all: boolean } {
  const grid = new Uint8Array(G * G);
  const level = tris.filter(flat);
  let all = true;
  for (let j = 0; j < G; j++)
    for (let i = 0; i < G; i++) {
      const u = (i + 0.5) / G - 0.5;
      const w = (j + 0.5) / G - 0.5;
      if (level.some((t) => over(t, u * sx, w * sy))) grid[j * G + i] = 1;
      // (nothing's painted in the picture's corners)
      else if (u * u + w * w < 0.21) all = false;
    }
  return { grid, all };
}

/** Corners as they come out of the cut: x, y, z, and a normal. */
type Poly = number[][];

function cut(poly: Poly, axis: number, at: number, keep: number): Poly {
  const out: Poly = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = (a[axis] - at) * keep;
    const db = (b[axis] - at) * keep;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const k = da / (da - db);
      out.push(a.map((q, j) => q + (b[j] - q) * k));
    }
  }
  return out;
}

/** What `tris` come to, cut to a splat `sx` by `sy`: three corners at a time, each [x, y, z, nx, ny, nz]. Lifted `lift` off what it's on. */
export function cutTo(tris: Tri[], sx: number, sy: number, z0: number, z1: number, grid: Uint8Array, lift: number): number[][] {
  const out: number[][] = [];
  for (const t of tris) {
    let poly: Poly = [0, 1, 2].map((c) => [t.p[c * 3], t.p[c * 3 + 1], t.p[c * 3 + 2], t.n[c * 3], t.n[c * 3 + 1], t.n[c * 3 + 2]]);
    poly = cut(poly, 0, -sx / 2, 1);
    if (poly.length) poly = cut(poly, 0, sx / 2, -1);
    if (poly.length) poly = cut(poly, 1, -sy / 2, 1);
    if (poly.length) poly = cut(poly, 1, sy / 2, -1);
    if (poly.length) poly = cut(poly, 2, z0, 1);
    if (poly.length) poly = cut(poly, 2, z1, -1);
    if (poly.length < 3) continue;
    // Under something that's caught it already: a shelf under a table's top
    if (poly.every((c) => c[2] < -LEVEL)) {
      let i0 = G, i1 = -1, j0 = G, j1 = -1;
      for (const c of poly) {
        const i = Math.max(0, Math.min(G - 1, Math.floor((c[0] / sx + 0.5) * G)));
        const j = Math.max(0, Math.min(G - 1, Math.floor((c[1] / sy + 0.5) * G)));
        i0 = Math.min(i0, i);
        i1 = Math.max(i1, i);
        j0 = Math.min(j0, j);
        j1 = Math.max(j1, j);
      }
      let hid = true;
      for (let j = j0; j <= j1 && hid; j++) for (let i = i0; i <= i1 && hid; i++) if (!grid[j * G + i]) hid = false;
      if (hid) continue;
    }
    for (const c of poly) for (let k = 0; k < 3; k++) c[k] += t.f[k] * lift;
    // (each corner its own: they're moved into place one by one after this)
    for (let i = 1; i < poly.length - 1; i++) out.push(poly[0].slice(), poly[i].slice(), poly[i + 1].slice());
  }
  return out;
}

// ------------------------------------------------------------- what's been laid down

export interface Smear {
  start: number;
  count: number;
  /** Its middle, where the mesh it's in is. */
  at: THREE.Vector3;
  gone: boolean;
  /** Spreading: how far across the picture's shown (its corners as they'll be, kept). */
  uv?: Float32Array;
}

/**
 * Cut blood, one mesh of it however much there is: a ring, the oldest of it
 * written over. All of it's painted from one sheet of every splat there is
 * (`cell`: which), so it's one draw.
 */
export class Smears {
  readonly mesh: THREE.Mesh;
  readonly all: Smear[] = [];
  private head = 0;
  private high = 0;
  private readonly at: { pos: THREE.BufferAttribute; nor: THREE.BufferAttribute; uv: THREE.BufferAttribute; cell: THREE.BufferAttribute };

  constructor(parent: THREE.Object3D, mat: THREE.Material, private readonly cap: number) {
    const g = new THREE.BufferGeometry();
    const mk = (n: number): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage);
    this.at = { pos: mk(3), nor: mk(3), uv: mk(2), cell: mk(2) };
    g.setAttribute('position', this.at.pos);
    g.setAttribute('normal', this.at.nor);
    g.setAttribute('uv', this.at.uv);
    g.setAttribute('aCell', this.at.cell);
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.raycast = () => {};
    parent.add(this.mesh);
  }

  /** `pts`: corners, three at a time, [x, y, z, nx, ny, nz, u, v]. */
  add(pts: number[][], cell: [number, number], middle: THREE.Vector3): Smear | null {
    const n = pts.length;
    if (!n || n > this.cap) return null;
    if (this.head + n > this.cap) this.head = 0;
    const start = this.head;
    // (whatever's there is the oldest there is)
    for (let i = this.all.length - 1; i >= 0; i--) {
      const s = this.all[i];
      if (s.start < start + n && s.start + s.count > start) this.lose(s);
    }
    const { pos, nor, uv, cell: at } = this.at;
    pts.forEach((p, i) => {
      const k = start + i;
      pos.setXYZ(k, p[0], p[1], p[2]);
      nor.setXYZ(k, p[3], p[4], p[5]);
      uv.setXY(k, p[6], p[7]);
      at.setXY(k, cell[0], cell[1]);
    });
    for (const a of [pos, nor, uv, at]) this.touch(a, start, n);
    this.head = start + n;
    this.high = Math.max(this.high, this.head);
    this.mesh.geometry.setDrawRange(0, this.high);
    const s: Smear = { start, count: n, at: middle.clone(), gone: false };
    this.all.push(s);
    return s;
  }

  private touch(a: THREE.BufferAttribute, start: number, n: number): void {
    // (nothing's drawn it for a while: all of it, next time)
    if (a.updateRanges.length > 60) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, a.array.length);
    } else a.addUpdateRange(start * a.itemSize, n * a.itemSize);
    a.needsUpdate = true;
  }

  lose(s: Smear): void {
    if (s.gone) return;
    s.gone = true;
    const i = this.all.indexOf(s);
    if (i >= 0) this.all.splice(i, 1);
    (this.at.pos.array as Float32Array).fill(0, s.start * 3, (s.start + s.count) * 3);
    this.touch(this.at.pos, s.start, s.count);
  }

  /** Shown `k` of the way out from its middle. */
  spread(s: Smear, k: number): void {
    if (s.gone) return;
    const uv = this.at.uv.array as Float32Array;
    s.uv ??= uv.slice(s.start * 2, (s.start + s.count) * 2);
    for (let i = 0; i < s.uv.length; i++) uv[s.start * 2 + i] = 0.5 + (s.uv[i] - 0.5) / k;
    this.touch(this.at.uv, s.start, s.count);
  }

  /** Its corners as they were given (to be put on something else). */
  take(s: Smear): { pts: number[][]; cell: [number, number] } {
    const { pos, nor, uv, cell } = this.at;
    const pts: number[][] = [];
    for (let i = s.start; i < s.start + s.count; i++) {
      const j = (i - s.start) * 2;
      pts.push([pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), s.uv ? s.uv[j] : uv.getX(i), s.uv ? s.uv[j + 1] : uv.getY(i)]);
    }
    return { pts, cell: [cell.getX(s.start), cell.getY(s.start)] };
  }
}

/** Painted from the sheet: each corner says which square of it, and nothing's shown past that square's edges. */
export function fromSheet(mat: THREE.Material, across: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aCell;\nvarying vec2 vCell;\nvarying vec2 vAcross;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCell = aCell;\nvAcross = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCell;\nvarying vec2 vAcross;')
      .replace('#include <map_fragment>', `diffuseColor *= texture2D( map, ( vCell + clamp( vAcross, 0.006, 0.994 ) ) * ${(1 / across).toFixed(6)} );`);
  };
  mat.customProgramCacheKey = () => `bloodsheet${across}`;
}

// ------------------------------------------------------------- where drops come down

/** Somewhere a spray's falling: which parts of it have a floor to land on. */
export interface Footing {
  has(x: number, z: number): boolean;
}

const R = 2.8;
const N = 28;
let last: { list: THREE.Object3D[]; x: number; y: number; z: number; t: number; f: Footing | null } | null = null;
const up = new THREE.Matrix4();

/**
 * The floor at height `y` round (x, z): null if it's all there (nearly always),
 * or what there is of it, for a drop to ask before it settles.
 */
export function footing(scene: THREE.Scene, x: number, y: number, z: number): Footing | null {
  const on = scene.userData.bloodOn as (() => THREE.Object3D[]) | undefined;
  if (!on) return null;
  const list = on();
  const now = performance.now();
  if (last && last.list === list && now - last.t < 400 && Math.abs(last.y - y) < 0.02 && Math.hypot(last.x - x, last.z - z) < 0.6) return last.f;
  // (x across, y towards −z, z up)
  up.makeRotationX(-Math.PI / 2).setPosition(x, y, z);
  // (level with the floor, on whatever: a lift's deck as well)
  const near: Ground[] = [];
  const c = new THREE.Vector3(x, y, z);
  const movers = new Set<THREE.Object3D | null>([null]);
  for (const o of list) if (o.userData.carry) movers.add(o.userData.carry as THREE.Object3D);
  for (const m of movers) near.push(...groundNear(m ? list.filter((o) => o.userData.carry === m) : list, c, R * 1.42, m ? list.find((o) => o.userData.carry === m)! : null));
  const tris = trianglesIn(near, up, -R, R, -R, R, -0.07, 0.07, 0.6);
  const grid = new Uint8Array(N * N);
  let left = N * N;
  const w = (R * 2) / N;
  for (const t of tris) {
    const i0 = Math.max(0, Math.floor((Math.min(t.p[0], t.p[3], t.p[6]) + R) / w));
    const i1 = Math.min(N - 1, Math.floor((Math.max(t.p[0], t.p[3], t.p[6]) + R) / w));
    const j0 = Math.max(0, Math.floor((Math.min(t.p[1], t.p[4], t.p[7]) + R) / w));
    const j1 = Math.min(N - 1, Math.floor((Math.max(t.p[1], t.p[4], t.p[7]) + R) / w));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (!grid[j * N + i] && over(t, (i + 0.5) * w - R, (j + 0.5) * w - R)) {
          grid[j * N + i] = 1;
          left--;
        }
    if (!left) break;
  }
  const f: Footing | null = left
    ? {
        has: (px, pz) => {
          const i = Math.max(0, Math.min(N - 1, Math.floor((px - x + R) / w)));
          const j = Math.max(0, Math.min(N - 1, Math.floor((z - pz + R) / w)));
          return grid[j * N + i] === 1;
        }
      }
    : null;
  last = { list, x, y, z, t: now, f };
  return f;
}
