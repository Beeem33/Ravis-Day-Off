import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAVE_X, CAVE_MOUTH_Z, CHASM, LEDGE_Y, DENS, baseY, chasmFar, chasmNear, fbm, groundY, halfWidth, ridged, valleyX } from './Level16Builder';

/**
 * AlienCrag — the canyon's rock faces.
 *
 * The ground is one height for each (x, z), and a height can't stand sheer or
 * lean out: drawn by itself a canyon wall comes out a smooth dune. So the
 * walls are drawn as sheets of rock of their own, stood in front of it:
 * buttresses and clefts, blocks broken out along their joints and tilted,
 * ledges, faces that lean out over him. All of it one function of where on
 * the wall you ask (crag), so what's drawn, what stops him and what grows on
 * it agree.
 */

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- Blocks: the face broken into them, each its own tilt and how far it stands out
const KEEP = 1 << 14;
const kx = new Int32Array(KEEP).fill(0x7fffffff);
const ky = new Int32Array(KEEP);
const kv = new Float64Array(KEEP * 5);
function cell(i: number, j: number): number {
  const k = (Math.imul(i, 157) ^ Math.imul(j, 7919)) & (KEEP - 1);
  if (kx[k] !== i || ky[k] !== j) {
    kx[k] = i;
    ky[k] = j;
    for (let n = 0; n < 5; n++) {
      const s = Math.sin(i * 127.1 + j * 311.7 + n * 74.7) * 43758.5453;
      kv[k * 5 + n] = s - Math.floor(s);
    }
  }
  return k * 5;
}
const B = { out: 0, edge: 0 };
/** The block (u, v) is in: how far out its face is there (−1..1 or so), and how near its edge (0 on it). */
function block(u: number, v: number): typeof B {
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  let d1 = 9;
  let d2 = 9;
  let k1 = 0;
  let du1 = 0;
  let dv1 = 0;
  for (let j = iv - 1; j <= iv + 1; j++)
    for (let i = iu - 1; i <= iu + 1; i++) {
      const k = cell(i, j);
      const du = u - (i + 0.15 + kv[k] * 0.7);
      const dv = v - (j + 0.15 + kv[k + 1] * 0.7);
      // (cornered, not round: how rock comes apart along its joints)
      const d = Math.max(Math.abs(du), Math.abs(dv)) * 0.7 + (Math.abs(du) + Math.abs(dv)) * 0.3;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        k1 = k;
        du1 = du;
        dv1 = dv;
      } else if (d < d2) d2 = d;
    }
  B.out = (kv[k1 + 2] - 0.5) * 1.3 + du1 * (kv[k1 + 3] - 0.5) * 1.5 + dv1 * (kv[k1 + 4] - 0.35) * 1.3;
  B.edge = d2 - d1;
  return B;
}

export interface Crag {
  /** How far the rock stands out there (m), of its mean face. */
  out: number;
  /** How much light gets to it: 0 down in a crack, 1 out on an edge. */
  ao: number;
}
const C: Crag = { out: 0, ao: 1 };
/** The rock of a face at `u` along it and `y` up it. */
export function crag(u: number, y: number): Crag {
  const wu = u + fbm(u * 0.11 + 3, y * 0.13) * 2.2;
  const wy = y + fbm(u * 0.13, y * 0.11 + 8) * 1.8 + u * 0.12;
  // Buttresses the height of it, clefts between them
  const but = (ridged(wu * 0.052 + 1.7, wy * 0.014) - 0.47) * 3.6;
  const cleft = Math.pow(1 - Math.min(1, Math.abs(fbm(wu * 0.085 + 20, wy * 0.02, 2)) * 5), 3);
  const a = block(wu / 4.6, wy / 3.1);
  const aOut = a.out;
  const aEdge = a.edge;
  const b = block(wu / 1.75 + 31, wy / 1.15 + 7);
  const crack = 1 - smooth(0.02, 0.13, aEdge);
  const crack2 = 1 - smooth(0.02, 0.16, b.edge);
  const out = but + aOut * 1.25 + b.out * 0.42 - cleft * 2.1 - crack * 0.5 - crack2 * 0.13 + fbm(u * 0.9, y * 0.9 + 4, 2) * 0.16;
  C.out = Math.max(-2.6, Math.min(3.2, out));
  C.ao = Math.max(0.16, Math.min(1.25, 0.72 + aOut * 0.26 + b.out * 0.2 + but * 0.06 - cleft * 0.5 - crack * 0.42 - crack2 * 0.22));
  return C;
}

// ================================================================ the canyon's two sides, and its end

/** How far outside the canyon floor (Level16Builder.outside) its wall stands, `r` metres up it. */
const wAt = (r: number): number => (r <= 0 ? 0 : (-2.6 + Math.sqrt(6.76 + 0.48 * r)) / 0.24);
/** Its x where that's `w`, at z on that side. */
function sideX(side: number, z: number, w: number): number {
  let x = valleyX(z) + side * halfWidth(z);
  for (let k = 0; k < 4; k++) x = valleyX(z) + side * (halfWidth(z) - fbm(x * 0.06, z * 0.06) * 4 + w);
  return x;
}
const foot = new Map<number, number>();
/** The floor at the wall's foot. */
function footY(side: number, z: number): number {
  const k = side * (Math.round(z * 2) + 1000);
  let y = foot.get(k);
  if (y === undefined) {
    const zz = Math.round(z * 2) / 2;
    const over = zz < CHASM.z1 + 2 && zz > CHASM.z0 - 3;
    y = zz < CHASM.z0 + 1 ? LEDGE_Y : over ? baseY(sideX(side, zz, -1.2), zz) : groundY(sideX(side, zz, -1.2), zz);
    foot.set(k, y);
  }
  return y;
}
/** Where a den is, the wall lies back out of the way of its mouth. */
function atDen(side: number, z: number, up: number): number {
  let k = 0;
  for (const d of DENS) {
    if (Math.sign(d.mouth.x - valleyX(d.mouth.z)) !== side) continue;
    k = Math.max(k, (1 - smooth(2.2, 4.2, Math.abs(z - d.mouth.z))) * (1 - smooth(2.6, 4.6, up)));
  }
  return k;
}
const seedOf = (side: number): number => (side > 0 ? 400 : 0);

/** How far outside the canyon floor the rock's face is, `up` metres over the wall's foot: under 0 it leans in over the floor. */
export function sideW(side: number, z: number, up: number): number {
  const c = crag(z + seedOf(side), up);
  // Nearly its mean line at the foot (he walks along it), all of it from head height up; back into the hill at its top
  const amp = 0.3 + 0.7 * smooth(1.2, 5, up);
  const top = smooth(30, 45, up);
  const w = wAt(up) - 0.55 - 0.7 * smooth(0, 6, up) - c.out * amp * (1 - top) + top * 1.4;
  // (the clefts no deeper than the hill behind them, or it'd be the hill that showed)
  const lim = Math.min(w, wAt(Math.max(0, up - 1)) + 0.9 + top * 2);
  const den = atDen(side, z, up);
  return den > 0 ? lim + (Math.max(lim, wAt(up) + 0.8) - lim) * den : lim;
}

/** How far out the rock across the canyon's end stands at x, `up` its foot (as sideW): `ze` −206 (the gate in it) or 150. */
export function endW(ze: number, x: number, u: number, gate: { w: number; h: number } = { w: 4.5, h: 5.35 }): number {
  const c = crag(x + 900 + ze, Math.max(0, u)).out;
  const amp = 0.3 + 0.7 * smooth(1.2, 5, u);
  const top = smooth(30, 45, u);
  let w = wAt(u) - 0.6 - 0.8 * smooth(0, 6, u) - c * amp * (1 - top) + top * 1.4;
  w = Math.min(w, wAt(Math.max(0, u - 1)) + 0.9 + top * 2);
  if (ze < 0) {
    // Round the gate: the rock comes out to its frame, and over it
    const d = Math.max(Math.abs(x - CAVE_X) - gate.w, u - gate.h);
    const k = 1 - smooth(0.4, 5.5, d);
    const front = ze - (CAVE_MOUTH_Z - 0.35) + Math.min(0, -c * 0.35 * smooth(0, 1.5, d)) - 0.25 * smooth(0, 1, d);
    w += (Math.min(w, front) - w) * k;
  }
  return w;
}

/** For what stops him: how far into the rock of the walls (and what he needs clear of it) he is at (x, z), his feet at `y`; under 0, clear. */
export function wallOver(x: number, z: number, y: number): number {
  const side = x > valleyX(z) ? 1 : -1;
  const u = y - footY(side, z);
  const lim = (f: (up: number) => number): number => Math.min(f(Math.max(0, u + 0.2)), f(Math.max(0, u + 1)), f(Math.max(0, u + 1.75))) - 0.42;
  const w = Math.abs(x - valleyX(z)) - halfWidth(z) + fbm(x * 0.06, z * 0.06) * 4;
  let over = w > -4 ? w - lim((up) => sideW(side, z, up)) : -1;
  if (z < CHASM.z0) {
    if (Math.abs(x - CAVE_X) > 4.7) over = Math.max(over, -206 - z - lim((up) => endW(-206, x, up)));
  } else if (z > 144) over = Math.max(over, z - 150 - lim((up) => endW(150, x, up)));
  return over;
}

/** A place on the canyon's wall `up` metres over its foot, and which way the rock faces there. */
export function wallSpot(side: number, z: number, up: number): { p: THREE.Vector3; n: THREE.Vector3 } {
  const at = (zz: number, u: number): THREE.Vector3 => new THREE.Vector3(sideX(side, zz, sideW(side, zz, u)), footY(side, zz) + u, zz);
  const p = at(z, up);
  const du = at(z, up + 0.35).sub(at(z, up - 0.35));
  const dz = at(z + 0.35, up).sub(at(z - 0.35, up));
  const n = du.cross(dz).normalize();
  if (n.x * side > 0) n.negate();
  return { p, n };
}

/** Room at (x, y, z) for something `r` wide, clear of the canyon's walls and of the ground either side of it. */
export function roomFor(x: number, y: number, z: number, r: number): boolean {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const xx = x + Math.cos(a) * r;
    const zz = z + Math.sin(a) * r;
    if (groundY(xx, zz) > y - 0.35) return false;
    const side = xx > valleyX(zz) ? 1 : -1;
    const up = y - footY(side, zz);
    if (up > 0 && Math.abs(xx - valleyX(zz)) > Math.abs(sideX(side, zz, sideW(side, zz, up)) - valleyX(zz)) - 0.15) return false;
  }
  return true;
}

// ================================================================ the sheets

/** Broken rock's normals: sharp wherever it turns by more than a little. */
export function hard(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // (each facet eased some way back to how the rock round it lies: a flake standing off a face in shadow
  // doesn't catch the light all by itself)
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const s = (g.getAttribute('normal') as THREE.BufferAttribute).clone();
  g.setAttribute('lie', s);
  const c = toCreasedNormals(g, 0.36);
  const n = c.getAttribute('normal') as THREE.BufferAttribute;
  const l = c.getAttribute('lie') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i).lerp(w.fromBufferAttribute(l, i), 0.5).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  c.deleteAttribute('lie');
  return mergeVertices(c, 1e-4);
}

/** A sheet of rock: `rows` of points for each of `cols` along it, cut into lengths. */
function sheet(cols: number, rows: number, at: (i: number, j: number, p: THREE.Vector3) => number, flip: boolean, per: number, skip?: (p: THREE.Vector3) => boolean): THREE.BufferGeometry[] {
  const n = rows + 1;
  const pos = new Float32Array((cols + 1) * n * 3);
  const col = new Float32Array((cols + 1) * n * 3);
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i <= cols; i++)
    for (let j = 0; j <= rows; j++) {
      const k = (i * n + j) * 3;
      const ao = at(i, j, p);
      p.toArray(pos, k);
      stone(p, ao, c).toArray(col, k);
    }
  const idx: number[] = [];
  const cut: number[] = [0];
  const m = new THREE.Vector3();
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * n + j;
      const b = a + n;
      if (skip && skip(m.set((pos[a * 3] + pos[b * 3 + 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 4]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 5]) / 2))) continue;
      if (flip) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    if ((i + 1) % per === 0 || i === cols - 1) cut.push(idx.length);
  }
  const whole = new THREE.BufferGeometry();
  whole.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  whole.setIndex(idx);
  whole.computeVertexNormals();
  const nrm = whole.getAttribute('normal').array;
  // Each length its own corners: its own bounds to be left out by, and not much for a shot to look through
  const out: THREE.BufferGeometry[] = [];
  for (let s = 0; s + 1 < cut.length; s++) {
    if (cut[s + 1] === cut[s]) continue;
    const i0 = s * per * n;
    const i1 = Math.min(cols + 1, (s + 1) * per + 1) * n;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.slice(i0 * 3, i1 * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm.slice(i0 * 3, i1 * 3) as Float32Array, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col.slice(i0 * 3, i1 * 3), 3));
    g.setIndex(idx.slice(cut[s], cut[s + 1]).map((v) => v - i0));
    // Its edges hard where the rock breaks, its faces plain between them
    const h = hard(g);
    h.computeBoundingBox();
    h.computeBoundingSphere();
    out.push(h);
  }
  return out;
}

const PALE = new THREE.Color(0xc9c2c6);
const RUST = new THREE.Color(0x9c7f86);
const DARK = new THREE.Color(0x3c3646);
/** The rock's colour: beds of it, paler and rustier, running through at a slant; dark down in the cracks. */
export function stone(p: THREE.Vector3, ao: number, out: THREE.Color): THREE.Color {
  const bed = ridged(p.y * 0.16 + (p.x + p.z) * 0.02 + fbm(p.x * 0.05, p.z * 0.05) * 1.1, 3.3);
  out.copy(PALE).lerp(RUST, Math.min(1, Math.max(0, (bed - 0.5) * 2.4)) * 0.7);
  return out.lerp(DARK, 1 - Math.min(1, ao)).multiplyScalar(0.8 + 0.85 * Math.min(1.25, ao));
}

/**
 * Every face of the canyon but the massif's: its two sides, its two ends (a
 * gap in the north one where the gate stands), and down into the chasm.
 * `gate`: half the gap's width, and its height.
 */
export function canyonFaces(gate: { w: number; h: number }): { geo: THREE.BufferGeometry; z0: number; z1: number }[] {
  const all: THREE.BufferGeometry[] = [];
  // Closer together near the ground, where he sees them close to
  const ups = [-1.5];
  for (let u = -0.5; u < 47; u += u < 9 ? 0.6 : u < 20 ? 0.95 : 1.9) ups.push(u);
  const Z0 = -214;
  const Z1 = 158;
  const nz = Math.round((Z1 - Z0) / 0.7);
  for (const side of [-1, 1])
    all.push(
      ...sheet(
        nz,
        ups.length - 1,
        (i, j, p) => {
          const z = Z0 + (i / nz) * (Z1 - Z0);
          const u = ups[j];
          const w = sideW(side, z, Math.max(0, u));
          p.set(sideX(side, z, w), footY(side, z) + u, z);
          return crag(z + seedOf(side), Math.max(0, u)).ao * (0.72 + 0.28 * smooth(-0.5, 3, u));
        },
        side < 0,
        16
      )
    );
  // ---- The ends, across it
  for (const [ze, dir] of [[-206, -1], [150, 1]] as const) {
    const cx = ze < 0 ? CAVE_X : valleyX(ze);
    const y0 = ze < 0 ? LEDGE_Y : groundY(cx, ze - dir);
    const half = halfWidth(ze) + 12;
    const nx = Math.round((half * 2) / 0.7);
    all.push(
      ...sheet(
        nx,
        ups.length - 1,
        (i, j, p) => {
          const x = cx - half + (i / nx) * half * 2;
          const u = ups[j];
          const c = crag(x + 900 + ze, Math.max(0, u));
          const ao = c.ao;
          p.set(x, y0 + u, ze + dir * endW(ze, x, u, gate));
          return ao * (0.72 + 0.28 * smooth(-0.5, 3, u));
        },
        dir > 0,
        16,
        ze < 0 ? (m) => Math.abs(m.x - cx) < gate.w && m.y - y0 < gate.h : undefined
      )
    );
  }
  // ---- Down into the chasm: its sides under the canyon's, and its two edges, their lips over the ground's ragged end
  {
    const rows = 26;
    const nc = Math.round((CHASM.z1 - CHASM.z0 + 8) / 1.1);
    for (const side of [-1, 1])
      all.push(
        ...sheet(
          nc,
          rows,
          (i, j, p) => {
            const z = CHASM.z0 - 4 + (i / nc) * (CHASM.z1 - CHASM.z0 + 8);
            const f = footY(side, z);
            const y = -33 + (j / rows) * (f - 1.2 + 33);
            const c = crag(z + seedOf(side), y - f);
            p.set(sideX(side, z, -0.55 - Math.max(-0.9, c.out * 0.3)), y, z);
            return c.ao * 0.85;
          },
          side < 0,
          20
        )
      );
    for (const [edge, dir] of [[chasmNear, 1], [chasmFar, -1]] as const) {
      const cx = valleyX(edge === chasmNear ? CHASM.z1 : CHASM.z0);
      const half = halfWidth(edge === chasmNear ? CHASM.z1 : CHASM.z0) + 7;
      const nx = Math.round((half * 2) / 0.8);
      const down = 32;
      all.push(
        ...sheet(
          nx,
          down + 6,
          (i, j, p) => {
            const x = cx - half + (i / nx) * half * 2;
            const e = edge(x);
            const g = groundY(x, e + dir * 0.05);
            if (j < 6) {
              // Over the lip: the bare rock of the edge, broken, running back under the ground a ragged way
              const far = 0.7 + 2.6 * Math.max(0, fbm(x * 0.35 + 40 * dir, 3) + 0.42) + 0.9 * ridged(x * 0.9, 7);
              const back = far * [1, 0.78, 0.55, 0.33, 0.14, 0][j] + 0.06;
              const o = crag(x * 1.6 + 1700 * dir, back * 1.7);
              const lift = [-0.16, 0.02, 0.07, 0.08, 0.05, 0.02][j] + Math.max(-0.05, o.out * 0.035) * (j && j < 5 ? 1 : 0);
              p.set(x, groundY(x, e + dir * back) + lift, e + dir * back);
              return o.ao * 0.9;
            }
            const c = crag(x + 1700 * dir, -(j - 3) * 1.1);
            const d = (j - 6) * 1.2 + 0.18;
            p.set(x, g - d, e - dir * (Math.max(-0.5, c.out * 0.5 * smooth(0, 4, d)) * smooth(0.1, 2.5, d) + 0.05 * Math.min(1, d) - 0.04 * d));
            return c.ao;
          },
          dir < 0,
          16
        )
      );
    }
  }
  return all.map((geo) => ({ geo, z0: geo.boundingBox!.min.z, z1: geo.boundingBox!.max.z }));
}

// ================================================================ what grows on a face

/** The rock `du` along the face from a spot and `dv` up it (null: none there to be found). */
export type Probe = (du: number, dv: number) => { p: THREE.Vector3; n: THREE.Vector3 } | null;

/** The plates of a clump of shelf fungus: where each is from the clump's middle, how big. */
const PLATES = [[-0.35, -0.85, 0.62], [0.3, -0.42, 1.0], [-0.45, 0.02, 0.78], [0.2, 0.42, 0.55], [-0.2, 0.78, 0.36]] as const;

/**
 * A clump of shelf fungus on a face: every plate put on the rock where that
 * one is, square to it, its back edge let in. One with no rock behind the
 * whole of its back (a corner, a cleft) isn't there: none hang off nothing,
 * none are swallowed.
 */
export function shelfClump(probe: Probe, s: number): { m: THREE.Matrix4; v: number }[] {
  const out: { m: THREE.Matrix4; v: number }[] = [];
  const q = new THREE.Quaternion();
  PLATES.forEach(([du, dv, r0], v) => {
    const r = r0 * s;
    const at = probe(du * s, dv * s);
    const l = probe(du * s - r * 0.75, dv * s);
    const o = probe(du * s + r * 0.75, dv * s);
    if (!at || !l || !o) return;
    const n = at.n.clone().setY(0).add(l.n.clone().setY(0)).add(o.n.clone().setY(0));
    if (n.lengthSq() < 0.3 || at.n.y < -0.75) return;
    n.normalize();
    const d = [at, l, o].map((x) => x.p.clone().sub(at.p).dot(n));
    if (Math.max(...d) - Math.min(...d) > r * 0.5) return;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(n.x, n.z));
    out.push({ m: new THREE.Matrix4().compose(at.p.clone().addScaledVector(n, Math.min(...d) - 0.03 * r), q.clone(), new THREE.Vector3(r, r, r)), v });
  });
  return out;
}

/**
 * Where a root lies that's come out of the rock and grown down it: rooted
 * inside it, then on its face all the way, swinging clear only under an
 * overhang and coming back in to it. Null if there isn't a decent length.
 */
export function rootLine(probe: Probe, u: number, len: number, R: () => number): THREE.Vector3[] | null {
  const step = 0.22;
  const pts: THREE.Vector3[] = [];
  let du = u;
  let off = 0;
  let base: THREE.Vector3 | null = null;
  let n0: THREE.Vector3 | null = null;
  for (let d = 0; d <= len; d += step) {
    const r = probe(du, -d);
    if (!r) break;
    if (!base || !n0) {
      base = r.p.clone();
      n0 = r.n.clone().setY(0);
      if (n0.lengthSq() < 0.2) return null;
      n0.normalize();
      pts.push(r.p.clone().addScaledVector(r.n, -0.14).add(new THREE.Vector3(0, 0.12, 0)));
    }
    const on = r.p.clone().sub(base).dot(n0) + 0.055;
    // (never further off the rock than a root would stand)
    off = pts.length < 2 ? on : Math.min(on + 0.32, Math.max(on, off - 0.4 * step));
    const p = r.p.clone().addScaledVector(n0, off - on + 0.055);
    pts.push(p);
    du += (R() - 0.5) * 0.14;
  }
  return pts.length >= 5 ? pts : null;
}
