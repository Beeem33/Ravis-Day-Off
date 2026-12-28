import * as THREE from 'three';

/**
 * The enemies' and coworkers' model, smoothed out once as it loads: the
 * jacket's torn hem and the split up the back of it, the pinched tops and
 * puckered ends of the sleeves, the strips standing off the trousers for
 * creases and the hole between the legs, the heels open at the back, the
 * neck coming out through the collar, lapels standing off the chest.
 *
 * Everything's worked on in the model's own rest frame (metres, facing −z,
 * feet at 0), piece by piece: each garment is several closed pieces of mesh.
 */

const S = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);

/** Straight lines between points: `xs` going up. */
function along(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
}

/** One connected piece of a mesh, and where it is. */
interface Piece {
  verts: number[];
  lo: THREE.Vector3;
  hi: THREE.Vector3;
}

/** A geometry opened up for work: its own copies of positions and normals, its vertices joined by where they are. */
class Cloth {
  readonly pos: THREE.BufferAttribute;
  readonly nor: THREE.BufferAttribute;
  /** The point each vertex is at (several vertices share one along a hard edge or a texture's seam). */
  readonly at: Int32Array;
  readonly pieces: Piece[] = [];
  private readonly pieceOf: Int32Array;
  private readonly touched = new Set<number>();

  constructor(readonly g: THREE.BufferGeometry) {
    this.pos = (g.attributes.position as THREE.BufferAttribute).clone();
    this.nor = (g.attributes.normal as THREE.BufferAttribute).clone();
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nor);
    const n = this.pos.count;
    const keys = new Map<string, number>();
    this.at = new Int32Array(n);
    for (let v = 0; v < n; v++) {
      const k = `${Math.round(this.pos.getX(v) * 2e4)},${Math.round(this.pos.getY(v) * 2e4)},${Math.round(this.pos.getZ(v) * 2e4)}`;
      if (!keys.has(k)) keys.set(k, keys.size);
      this.at[v] = keys.get(k)!;
    }
    const up = new Int32Array(keys.size).map((_, i) => i);
    const find = (a: number): number => {
      while (up[a] !== a) a = up[a] = up[up[a]];
      return a;
    };
    const idx = g.index!.array;
    for (let i = 0; i < idx.length; i += 3) {
      const a = find(this.at[idx[i]]);
      up[find(this.at[idx[i + 1]])] = a;
      up[find(this.at[idx[i + 2]])] = a;
    }
    const byRoot = new Map<number, number>();
    this.pieceOf = new Int32Array(n);
    const p = new THREE.Vector3();
    for (let v = 0; v < n; v++) {
      const r = find(this.at[v]);
      let i = byRoot.get(r);
      if (i === undefined) {
        byRoot.set(r, (i = this.pieces.length));
        this.pieces.push({ verts: [], lo: new THREE.Vector3(9, 9, 9), hi: new THREE.Vector3(-9, -9, -9) });
      }
      const piece = this.pieces[i];
      piece.verts.push(v);
      p.fromBufferAttribute(this.pos, v);
      piece.lo.min(p);
      piece.hi.max(p);
      this.pieceOf[v] = i;
    }
  }

  /** Move a piece's vertices: `f` changes each point in place. */
  move(piece: Piece, f: (p: THREE.Vector3, v: number) => void): void {
    const p = new THREE.Vector3();
    for (const v of piece.verts) {
      p.fromBufferAttribute(this.pos, v);
      f(p, v);
      this.pos.setXYZ(v, p.x, p.y, p.z);
    }
    this.touched.add(this.pieces.indexOf(piece));
  }

  /** Take pieces out of the mesh altogether. */
  drop(gone: Piece[]): void {
    const out = new Set(gone.map((p) => this.pieces.indexOf(p)));
    const idx = this.g.index!.array;
    const keep: number[] = [];
    for (let i = 0; i < idx.length; i += 3) if (!out.has(this.pieceOf[idx[i]])) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    this.g.setIndex(keep);
  }

  /** Ease a piece's points toward their neighbours, `w` of the way each time (0: left where it is), without it shrinking. */
  ease(piece: Piece, times: number, w: (p: THREE.Vector3) => number): void {
    const near = new Map<number, Set<number>>();
    const idx = this.g.index!.array;
    const me = this.pieces.indexOf(piece);
    const link = (a: number, b: number): void => {
      if (!near.has(a)) near.set(a, new Set());
      near.get(a)!.add(b);
    };
    for (let i = 0; i < idx.length; i += 3) {
      if (this.pieceOf[idx[i]] !== me) continue;
      const t = [this.at[idx[i]], this.at[idx[i + 1]], this.at[idx[i + 2]]];
      for (let k = 0; k < 3; k++) {
        link(t[k], t[(k + 1) % 3]);
        link(t[(k + 1) % 3], t[k]);
      }
    }
    const P = new Map<number, THREE.Vector3>();
    for (const v of piece.verts) if (!P.has(this.at[v])) P.set(this.at[v], new THREE.Vector3().fromBufferAttribute(this.pos, v));
    const W = new Map([...P].map(([k, p]) => [k, w(p)] as const));
    const mean = new THREE.Vector3();
    for (let pass = 0; pass < times * 2; pass++) {
      const k = pass % 2 ? -0.52 : 0.5;
      const next = new Map<number, THREE.Vector3>();
      for (const [i, p] of P) {
        const wi = W.get(i)!;
        const ns = near.get(i);
        if (wi <= 0 || !ns) continue;
        mean.set(0, 0, 0);
        for (const j of ns) mean.add(P.get(j)!);
        next.set(i, p.clone().lerp(mean.divideScalar(ns.size), k * wi));
      }
      for (const [i, p] of next) P.set(i, p);
    }
    this.move(piece, (p, v) => p.copy(P.get(this.at[v])!));
  }

  /** The moved pieces' shading worked out again: smooth across a seam that was smooth before, sharp where it was sharp. */
  shade(): void {
    const idx = this.g.index!.array;
    const face = new Map<number, THREE.Vector3>();
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < idx.length; i += 3) {
      if (!this.touched.has(this.pieceOf[idx[i]])) continue;
      a.fromBufferAttribute(this.pos, idx[i]);
      b.fromBufferAttribute(this.pos, idx[i + 1]).sub(a);
      c.fromBufferAttribute(this.pos, idx[i + 2]).sub(a);
      b.cross(c);
      for (let k = 0; k < 3; k++) {
        const v = idx[i + k];
        if (!face.has(v)) face.set(v, new THREE.Vector3());
        face.get(v)!.add(b);
      }
    }
    const here = new Map<number, number[]>();
    for (const v of face.keys()) {
      if (!here.has(this.at[v])) here.set(this.at[v], []);
      here.get(this.at[v])!.push(v);
    }
    const sum = new THREE.Vector3();
    const next: [number, THREE.Vector3][] = [];
    for (const [v] of face) {
      a.fromBufferAttribute(this.nor, v);
      sum.set(0, 0, 0);
      for (const u of here.get(this.at[v])!) if (u === v || b.fromBufferAttribute(this.nor, u).dot(a) > 0.6) sum.add(face.get(u)!);
      if (sum.lengthSq() > 1e-16) next.push([v, sum.clone().normalize()]);
    }
    for (const [v, n] of next) this.nor.setXYZ(v, n.x, n.y, n.z);
  }

  /** Set one vertex's shading by hand. */
  face(v: number, n: THREE.Vector3): void {
    this.nor.setXYZ(v, n.x, n.y, n.z);
  }
}

/** How far forward (−z; or back, `way` 1) a set of pieces comes at x, y; null where they aren't. */
function frontOf(cloth: Cloth, pieces: Piece[], way: 1 | -1 = -1): (x: number, y: number) => number | null {
  const mine = new Set<number>();
  for (const p of pieces) for (const v of p.verts) mine.add(v);
  const idx = cloth.g.index!.array;
  const T: number[][] = [];
  const { pos } = cloth;
  for (let i = 0; i < idx.length; i += 3) {
    if (!mine.has(idx[i])) continue;
    const t: number[] = [];
    for (let k = 0; k < 3; k++) t.push(pos.getX(idx[i + k]), pos.getY(idx[i + k]), pos.getZ(idx[i + k]));
    if (Math.max(t[2] * way, t[5] * way, t[8] * way) > 0) T.push(t);
  }
  return (x, y) => {
    let best: number | null = null;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of T) {
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      if (u < -1e-4 || w < -1e-4 || u + w > 1.0001) continue;
      const z = u * az + w * bz + (1 - u - w) * cz;
      if (best === null || z * way > best * way) best = z;
    }
    return best;
  };
}

/** The bottom edge of the jacket, and where the cloth of it is just above. */
const HEM = 0.957;
/** And of its sleeves. */
const CUFF = 0.857;

function torso(c: Cloth, p: Piece): void {
  // The split up the middle of the back: closed over, level with the cloth each side of it
  c.move(p, (q) => {
    if (q.z > 0.05 && q.y > 0.9635 && q.y < 1.06 && Math.abs(q.x) < 0.03) {
      q.z += (along([0.97, 0.99, 1.034, 1.06], [0.11, 0.109, 0.105, 0.1025], q.y) - q.z) * (1 - S(0.024, 0.03, Math.abs(q.x)));
    }
  });
  // How far out the cloth is all the way round, just above the hem
  const N = 72;
  const R = new Array<number>(N).fill(0);
  const q = new THREE.Vector3();
  const slot = (x: number, z: number): number => ((Math.atan2(z, x) / (Math.PI * 2)) * N + N) % N;
  for (const v of p.verts) {
    q.fromBufferAttribute(c.pos, v);
    if (q.y < 0.976 || q.y > 1.0) continue;
    const i = Math.round(slot(q.x, q.z)) % N;
    R[i] = Math.max(R[i], Math.hypot(q.x, q.z));
  }
  const ring = R.map((r, i) => {
    if (r) return r;
    let a = 1;
    let b = 1;
    while (!R[(i - a + N) % N] && a < N) a++;
    while (!R[(i + b) % N] && b < N) b++;
    return (R[(i - a + N) % N] * b + R[(i + b) % N] * a) / (a + b);
  });
  const round = ring.map((_, i) => (ring[(i + N - 1) % N] + 2 * ring[i] + ring[(i + 1) % N]) / 4);
  // And the edge itself: one clean line, turned in a little, flat underneath
  c.move(p, (o) => {
    // (at the back, everything the corners of the split had)
    if (o.y > (o.z > 0.05 && Math.abs(o.x) < 0.035 ? 0.99 : 0.972)) return;
    const s = slot(o.x, o.z);
    const i = Math.floor(s);
    const edge = THREE.MathUtils.lerp(round[i % N], round[(i + 1) % N], s - i);
    const r = Math.hypot(o.x, o.z);
    if (r > edge * 0.9) {
      const k = (edge * 0.99) / r;
      o.x *= k;
      o.z *= k;
    }
    o.y = HEM;
  });
}

function sleeve(c: Cloth, p: Piece): void {
  const side = Math.sign(p.lo.x + p.hi.x);
  c.move(p, (q) => {
    const x = q.x * side;
    if (q.y > 1.245) {
      // The top of it, drawn up to a point: in under the round one that goes over it (shoulder)
      const k = S(1.268, 1.3, q.y);
      q.x -= side * k * 0.016 * S(0.16, 0.26, x);
      q.z -= Math.sign(q.z - 0.0065) * k * Math.min(0.009, Math.abs(q.z - 0.0065));
      q.y -= 0.02 * S(1.36, 1.43, q.y);
    } else if (q.y < 0.889) {
      // The end of it: straight down over the cuff, not gathered to a point
      const cx = 0.252;
      const cz = -0.0118;
      const r = Math.max(1e-5, Math.hypot(x - cx, q.z - cz));
      if (r > 0.018) {
        q.x = side * (cx + ((x - cx) * 0.0412) / r);
        q.z = cz + ((q.z - cz) * 0.0412) / r;
      }
      q.y = CUFF;
    }
  });
}

/** The top of a sleeve: round over the shoulder. */
function shoulder(c: Cloth, arm: Piece): void {
  const side = Math.sign(arm.lo.x + arm.hi.x);
  const from = c.g.attributes.position.count;
  const P: number[] = [];
  const I: number[] = [];
  const UP = 14;
  const ROUND = 28;
  for (let j = 0; j <= UP; j++) {
    const y = 1.252 + 0.183 * Math.sin((j / UP) * (Math.PI / 2));
    const t = Math.max(0, (y - 1.26) / 0.175);
    const inner = 0.163 - 0.016 * S(1.26, 1.36, y) + 0.05 * Math.max(0, (y - 1.385) / 0.05) ** 1.6;
    const outer = 0.2757 - 0.0595 * t ** 3.6;
    const wide = 0.0572 - 0.044 * t ** 6;
    const cx = (inner + outer) / 2;
    // (its bottom edge in under the sleeve's own cloth)
    const tuck = 0.0016 * (1 - S(1.252, 1.268, y));
    for (let i = 0; i <= ROUND; i++) {
      const a = (i / ROUND) * Math.PI * 2;
      P.push(side * (cx + (outer - cx - tuck) * Math.cos(a)), y, 0.0065 + (wide - tuck) * Math.sin(a));
      if (i < ROUND && j < UP) {
        const v = from + j * (ROUND + 1) + i;
        const w = v + ROUND + 1;
        if (side > 0) I.push(v, w, v + 1, w, w + 1, v + 1);
        else I.push(v, v + 1, w, w, v + 1, w + 1);
      }
    }
  }
  // (and closed over)
  const mid = P.length / 3;
  P.push(side * 0.205, 1.4362, 0.0065);
  for (let i = 0; i < ROUND; i++) {
    const v = from + UP * (ROUND + 1) + i;
    if (side > 0) I.push(v, from + mid, v + 1);
    else I.push(v, v + 1, from + mid);
  }
  sew(c, arm.verts, P, I, (y) => 1 - S(1.262, 1.285, y));
}

function trousers(c: Cloth, p: Piece): void {
  // In under the jacket at the hips, where they stood out past it like a box
  c.move(p, (q) => {
    if (q.y > 0.8) q.x *= 1 - 0.075 * S(0.82, 0.95, q.y);
  });
}

/** A lapel, a pocket: laid on the cloth, not standing off it. */
function lay(c: Cloth, p: Piece, front: (x: number, y: number) => number | null, most: number): void {
  c.move(p, (q) => {
    const z = front(q.x, q.y);
    if (z === null || q.z > z) return;
    q.z = z - Math.min(most, (z - q.z) * 0.6);
  });
}

/** New cloth sewn on: points and triangles (numbered on from the geometry's last vertex), going with the bones of whatever of `like` is nearest — and shaded like it, by `same` (0: as its own shape has it). */
function sew(c: Cloth, like: number[], P: number[], I: number[], same?: (y: number, x: number) => number): void {
  const g = c.g;
  const from = g.attributes.position.count;
  const n = P.length / 3;
  const si = g.attributes.skinIndex as THREE.BufferAttribute;
  const sw = g.attributes.skinWeight as THREE.BufferAttribute;
  const [p, q] = [new THREE.Vector3(), new THREE.Vector3()];
  const bones: number[] = [];
  const weights: number[] = [];
  const there = Array.from({ length: n }, () => new THREE.Vector3());
  for (let v = 0; v < n; v++) {
    const sum = new Map<number, number>();
    p.fromArray(P, v * 3);
    for (const u of like) {
      const d = q.fromBufferAttribute(c.pos, u).distanceToSquared(p);
      if (d > 0.01) continue;
      const w = 1 / (d ** 2 + 4e-7);
      there[v].addScaledVector(q.fromBufferAttribute(c.nor, u), 1 / (d ** 2 + 1e-9));
      for (let k = 0; k < 4; k++) if (sw.getComponent(u, k) > 0) sum.set(si.getComponent(u, k), (sum.get(si.getComponent(u, k)) ?? 0) + w * sw.getComponent(u, k));
    }
    const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const all = top.reduce((a, b) => a + b[1], 0) || 1;
    for (let k = 0; k < 4; k++) {
      bones.push(top[k]?.[0] ?? 0);
      weights.push((top[k]?.[1] ?? 0) / all);
    }
  }
  // Its shading (points in the same place share it)
  const N = Array.from({ length: n }, () => new THREE.Vector3());
  const [a, b, d] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < I.length; i += 3) {
    a.fromArray(P, (I[i] - from) * 3);
    b.fromArray(P, (I[i + 1] - from) * 3).sub(a);
    d.fromArray(P, (I[i + 2] - from) * 3).sub(a);
    b.cross(d);
    for (let k = 0; k < 3; k++) N[I[i + k] - from].add(b);
  }
  // (a point that comes round to where another is: one shading between them)
  const spot = new Map<string, THREE.Vector3>();
  const spotOf = (v: number): string => `${Math.round(P[v * 3] * 1e4)},${Math.round(P[v * 3 + 1] * 1e4)},${Math.round(P[v * 3 + 2] * 1e4)}`;
  N.forEach((m, v) => spot.set(spotOf(v), (spot.get(spotOf(v)) ?? new THREE.Vector3()).add(m)));
  N.forEach((m, v) => {
    m.copy(spot.get(spotOf(v))!).normalize();
    const k = same?.(P[v * 3 + 1], P[v * 3]) ?? 0;
    if (k > 0 && there[v].lengthSq() > 0) m.lerp(there[v].normalize(), k).normalize();
  });
  const more: Record<string, number[]> = { position: P, normal: N.flatMap((v) => v.toArray()), skinIndex: bones, skinWeight: weights };
  for (const [name, old] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    const size = old.itemSize;
    const arr = new (old.array.constructor as Float32ArrayConstructor)((from + n) * size);
    const unit = old.normalized ? (arr instanceof Uint8Array ? 255 : 65535) : 1;
    for (let i = 0; i < from; i++) for (let k = 0; k < size; k++) arr[i * size + k] = old.getComponent(i, k) * unit;
    more[name]?.forEach((x, i) => (arr[from * size + i] = x * unit));
    g.setAttribute(name, new THREE.BufferAttribute(arr, size, old.normalized));
  }
  g.setIndex([...Array.from(g.index!.array), ...I]);
}

/** A strip of lining behind where the split up the back was, for the nicks left in the cloth at its corners. */
function lining(c: Cloth, body: Piece): void {
  const back = frontOf(c, [body], 1);
  const from = c.g.attributes.position.count;
  const P: number[] = [];
  const I: number[] = [];
  const ACROSS = 6;
  const UP = 6;
  for (let j = 0; j <= UP; j++) {
    const y = HEM + 0.0002 + (j / UP) * 0.09;
    for (let i = 0; i <= ACROSS; i++) {
      const x = ((i / ACROSS) * 2 - 1) * 0.042;
      P.push(x, y, Math.max(back(x, y) ?? 0, back(-x, y) ?? 0, 0.103) - 0.0007);
      if (i < ACROSS && j < UP) {
        const v = from + j * (ACROSS + 1) + i;
        const w = v + ACROSS + 1;
        I.push(v, v + 1, w, w, v + 1, w + 1);
      }
    }
  }
  sew(c, body.verts, P, I, () => 1);
}

/** The jacket's collar, round the back of his neck: it stopped at the sides. */
function collar(c: Cloth, body: Piece): void {
  const from = c.g.attributes.position.count;
  const P: number[] = [];
  const I: number[] = [];
  const LONG = 26;
  const ROUND = 10;
  for (let i = 0; i <= LONG; i++) {
    const u = (i / LONG) * 2 - 1;
    const a = u * 1.75;
    // (thinning away at each end, inside what there is of it down the front)
    const k = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 6));
    const [cx, cz, y] = [0.0715 * Math.sin(a), 0.0665 * Math.cos(a), 1.4845 + 0.0035 * Math.cos(a)];
    for (let j = 0; j <= ROUND; j++) {
      const b = (j / ROUND) * Math.PI * 2;
      const out = 0.0045 * k * Math.cos(b) - 0.0025 * k * Math.sin(b);
      P.push(cx + Math.sin(a) * out, y + 0.0125 * k * Math.sin(b), cz + Math.cos(a) * out);
      if (i < LONG && j < ROUND) {
        const v = from + i * (ROUND + 1) + j;
        const w = v + ROUND + 1;
        I.push(v, w, v + 1, w, w + 1, v + 1);
      }
    }
  }
  sew(c, body.verts, P, I);
}

/** The seat: the cloth between the legs, front and back, where the trousers were open and torn. It runs on from each leg's own, and goes in between them. */
function seat(c: Cloth, legs: Piece): void {
  const g = c.g;
  const HALF = 0.056;
  const ACROSS = 14;
  const DOWN = 16;
  const P: number[] = [];
  const I: number[] = [];
  const from = g.attributes.position.count;
  const leg = [-1, 1].map((way) => frontOf(c, [legs], way as 1 | -1));
  for (let f = 0; f < 2; f++) {
    const way = f ? 1 : -1;
    const at = (x: number, y: number): number => ((leg[f](x, y) ?? way * 0.08) + (leg[f](-x, y) ?? way * 0.08)) / 2;
    const base = from + P.length / 3;
    for (let j = 0; j <= DOWN; j++) {
      const y = 0.985 - (j / DOWN) * 0.115;
      // Where it leaves the legs, and how fast the cloth's falling away there; lower down it comes to lie along them
      const yy = Math.min(y, 0.94);
      const z0 = at(HALF, yy) * way;
      const slope = THREE.MathUtils.clamp((at(HALF + 0.008, yy) * way - z0) / 0.008, 0.05, 0.6);
      const k = 1 - S(0.875, 0.962, y);
      for (let i = 0; i <= ACROSS; i++) {
        const x = ((i / ACROSS) * 2 - 1) * HALF;
        const plain = z0 - slope * HALF * 0.5 * (1 - (x / HALF) ** 2);
        const ax = Math.abs(x);
        const down = Math.min(y, 0.905);
        const groove = (ax > 0.012 ? at(ax, down) * way : at(0.012, down) * way - (0.012 - ax) * 2.5) + z0 - at(HALF, down) * way;
        P.push(x, y, way * (THREE.MathUtils.lerp(plain, Math.min(plain, groove), k) + 0.0008 - 0.0026 * S(0.55, 1, k)));
        if (i < ACROSS && j < DOWN) {
          const a = base + j * (ACROSS + 1) + i;
          const b = a + ACROSS + 1;
          if (f) I.push(a, b, a + 1, b, b + 1, a + 1);
          else I.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
  }
  // (only what of the legs is whole, down from where they were torn)
  const whole = legs.verts.filter((v) => c.pos.getY(v) < 0.92 || Math.abs(c.pos.getX(v)) > 0.05);
  sew(c, whole, P, I, (y, x) => Math.max(S(0.6, 1, Math.abs(x) / HALF), 0.85 * (1 - S(0.875, 0.94, y))));
}

/** The whole man, as he comes out of the file. */
export function tidyBody(scene: THREE.Object3D): void {
  const cloth = (name: string): Cloth | null => {
    const m = scene.getObjectByName(name) as THREE.Mesh | undefined;
    return m?.isMesh ? new Cloth(m.geometry) : null;
  };
  const suit = cloth('HitmanBody_1');
  const shirt = cloth('HitmanBody_2');
  const shoes = cloth('HitmanBody_5');
  const face = cloth('HitmanFace_1');
  if (!suit || !shirt || !shoes || !face) return;
  const tall = (p: Piece): number => p.hi.y - p.lo.y;

  const body = suit.pieces.find((p) => p.hi.y > 1.45 && tall(p) > 0.45);
  const legs = suit.pieces.find((p) => p.lo.y < 0.1 && tall(p) > 0.9);
  if (!body || !legs) return;
  torso(suit, body);
  trousers(suit, legs);
  const arms = suit.pieces.filter((p) => p.lo.y > 0.8 && tall(p) > 0.45 && p !== body);
  for (const p of arms) sleeve(suit, p);

  const chest = frontOf(suit, [body]);
  const panel = shirt.pieces.find((p) => tall(p) > 0.3);
  const white = panel ? frontOf(shirt, [panel]) : chest;
  const front = (x: number, y: number): number | null => {
    const a = chest(x, y);
    const b = white(x, y);
    return a === null ? b : b === null ? a : Math.min(a, b);
  };
  const gone: Piece[] = [];
  for (const p of suit.pieces) {
    const h = tall(p);
    if (p.lo.y < 0.2 && h > 0.7 && h < 0.9) gone.push(p); // the strips up the trousers
    else if (p.lo.y > 1.15 && h > 0.25 && h < 0.35) {
      // A lapel: its wavy edge drawn as one line, and the bottom of it down on the chest
      suit.move(p, (q) => {
        if (q.y < 1.34) q.x = Math.sign(q.x) * Math.min(Math.abs(q.x), 0.0285 + 0.0785 * (Math.max(0, q.y - 1.17) / 0.17) ** 0.85);
        q.z += along([1.17, 1.21, 1.25, 1.3], [0.006, 0.0105, 0.005, 0], q.y);
      });
    } else if (h < 0.02 && p.lo.y > 1.3) {
      if (p.lo.x > 0) gone.push(p); // (one breast pocket: the side the handkerchief's in)
      else {
        // (clear of the lapel)
        suit.move(p, (q) => void (q.x -= 0.024));
        lay(suit, p, front, 0.003);
      }
    } else if (h < 0.02 && p.lo.y > 1.03) lay(suit, p, front, 0.004);
   
  }
  suit.drop(gone);
  suit.shade();
  // What's flat underneath is shaded as the cloth above it is, right down to the edge
  const n = new THREE.Vector3();
  for (const p of [body, ...arms]) {
    const edge = p === body ? HEM : CUFF;
    const cx = p === body ? 0 : Math.sign(p.lo.x) * 0.252;
    for (const v of p.verts) if (Math.abs(suit.pos.getY(v) - edge) < 1e-5) suit.face(v, n.set(suit.pos.getX(v) - cx, -0.004, suit.pos.getZ(v)).normalize());
  }
  const q = new THREE.Vector3();
  for (const v of body.verts) {
    q.fromBufferAttribute(suit.pos, v);
    if (q.z > 0.08 && q.y < 1.07 && Math.abs(q.x) < 0.045) suit.face(v, n.set(q.x * 3, 0.03, 1).normalize());
  }
  // (nor is there a bright line along the top of each turn-up)
  for (const p of suit.pieces) {
    if (p.lo.y > 0.1 || tall(p) > 0.1) continue;
    for (const v of p.verts) {
      n.fromBufferAttribute(suit.nor, v);
      if (n.y > 0.25) suit.face(v, n.set(suit.pos.getX(v) - (p.lo.x + p.hi.x) / 2, 0, suit.pos.getZ(v) - (p.lo.z + p.hi.z) / 2).normalize());
    }
  }
  seat(suit, legs);
  collar(suit, body);
  lining(suit, body);
  for (const p of arms) shoulder(suit, p);

  for (const p of shirt.pieces) {
    if (p.lo.y > 1.46) {
      // The shirt's collar the same, its ends brought round to meet
      let gap = 9;
      for (const v of p.verts) if (shirt.pos.getZ(v) > 0.02) gap = Math.min(gap, Math.atan2(Math.abs(shirt.pos.getX(v)), shirt.pos.getZ(v)));
      shirt.move(p, (q) => {
        if (q.z <= 0) return;
        const a = Math.atan2(Math.abs(q.x), q.z);
        const to = a - (gap + 0.09) * (1 - a / (Math.PI / 2));
        const r = Math.hypot(q.x, q.z);
        q.x = (q.x < 0 ? -1 : 1) * r * Math.sin(to);
        q.z = r * Math.cos(to) * 1.2;
      });
    } else if (p === panel) {
      // The front of it: its square top corners in under the collar
      shirt.move(p, (q) => {
        const k = S(1.44, 1.482, q.y);
        q.x *= 1 - 0.2 * k;
        if (q.z < -0.07) q.z += 0.01 * k;
        q.y = Math.min(q.y, 1.482);
      });
    } else if (p.lo.y > 1.3) {
      shirt.move(p, (q) => void (q.x -= 0.024));
      lay(shirt, p, front, 0.0055);
    }
  }
  shirt.shade();

  // The heels: down to the sole all round the back
  for (const p of shoes.pieces) {
    if (p.lo.y < 0.02 || tall(p) < 0.04) continue;
    const cx = (p.lo.x + p.hi.x) / 2;
    shoes.move(p, (q) => {
      const back = S(-0.005, 0.02, q.z);
      const low = 1 - S(0.046, 0.06, q.y);
      q.y += (0.008 - q.y) * low * back;
      q.x = cx + (q.x - cx) * (1 + 0.05 * back);
      q.z += 0.004 * back;
    });
  }
  shoes.shade();

  // His neck: inside his collar
  for (const p of face.pieces) {
    if (p.lo.y > 1.47 || p.hi.y > 1.6) continue;
    face.move(p, (q) => {
      const k = 1 - 0.16 * (1 - S(1.5, 1.545, q.y));
      if (q.z > 0) q.z *= k;
    });
  }
  face.shade();
}

/**
 * The front of a plain shirt, where the jacket it's made from is open down
 * to the waist: how far forward the chest would be at x, y if it were
 * carried straight across from one side to the other, and up to the collar.
 */
function plainFront(c: Cloth, body: Piece): (x: number, y: number) => number {
  const front = frontOf(c, [body]);
  const both = (x: number, y: number): number => ((front(x, y) ?? -0.09) + (front(-x, y) ?? -0.09)) / 2;
  const Y: number[] = [];
  const A: number[] = [];
  const B: number[] = [];
  for (let y = 1.1; y <= 1.445; y += 0.015) {
    const z1 = both(0.09, y);
    const b = THREE.MathUtils.clamp((both(0.125, y) - z1) / (0.125 ** 2 - 0.09 ** 2), 0, 1.4) * 0.6;
    Y.push(y);
    B.push(b);
    A.push(z1 - b * 0.09 ** 2);
  }
  return (x, y) => {
    const xx = Math.min(0.09, Math.abs(x)) ** 2;
    const z = Math.abs(x) > 0.09 ? both(x, y) : along(Y, A, y) + along(Y, B, y) * xx;
    const neck = THREE.MathUtils.lerp(z, Math.max(z, -0.087 + 3 * xx), S(1.415, 1.474, y));
    // (and at the sides, back with the slope of his shoulders)
    const slope = Math.max(neck, along([1.42, 1.44, 1.46, 1.47, 1.48], [-0.13, -0.1, -0.074, -0.052, -0.028], y));
    return THREE.MathUtils.lerp(neck, slope, S(0.055, 0.088, Math.abs(x)));
  };
}

const chestOf = (c: Cloth): Piece | undefined => c.pieces.find((p) => p.hi.y > 1.45 && p.hi.y - p.lo.y > 0.45);

/** The jacket as a plain shirt: its opening closed. Give it a geometry of its own; its positions and normals are replaced. */
export function closeFront(g: THREE.BufferGeometry): void {
  const c = new Cloth(g);
  const body = chestOf(c);
  if (!body) return;
  const plain = plainFront(c, body);
  // What was the opening goes in behind, out of sight
  c.move(body, (q) => {
    const ax = Math.abs(q.x);
    if (q.z > -0.015 || q.y < 1.105 || q.y > 1.482 || ax > 0.13) return;
    const z = plain(q.x, q.y) + 0.006;
    if (q.z < z) q.z += (z - q.z) * S(1.105, 1.14, q.y) * (1 - S(0.084, 0.1, ax));
  });
  // and one plain piece of cloth goes over it, running on from the chest at each side
  const from = g.attributes.position.count;
  const P: number[] = [];
  const I: number[] = [];
  const HALF = 0.108;
  const ACROSS = 20;
  const UP = 22;
  for (let j = 0; j <= UP; j++) {
    for (let i = 0; i <= ACROSS; i++) {
      const x = ((i / ACROSS) * 2 - 1) * HALF;
      // (its top follows the slope of his shoulders)
      const y = 1.1 + (j / UP) * (0.378 - 0.008 * S(0.055, HALF, Math.abs(x)));
      const edge = Math.max(S(0.094, 0.106, Math.abs(x)), 1 - S(1.1, 1.13, y), j === UP ? 1 : 0);
      P.push(x, y, plain(x, y) - 0.0014 + 0.0026 * edge);
      if (i < ACROSS && j < UP) {
        const v = from + j * (ACROSS + 1) + i;
        const w = v + ACROSS + 1;
        I.push(v, w, v + 1, w, w + 1, v + 1);
      }
    }
  }
  const near = body.verts.filter((v) => c.pos.getZ(v) < -0.03);
  const groups = g.groups.map((x) => ({ ...x }));
  sew(c, near, P, I, (y, x) => Math.max(S(0.08, 0.106, Math.abs(x)), 1 - S(1.1, 1.15, y)));
  // (in with the shirt's triangles, ahead of the trousers')
  if (groups.length === 2) {
    const all = Array.from(g.index!.array);
    const own = all.splice(all.length - I.length, I.length);
    all.splice(groups[0].count, 0, ...own);
    g.setIndex(all);
    g.clearGroups();
    g.addGroup(0, groups[0].count + own.length, 0);
    g.addGroup(groups[0].count + own.length, groups[1].count, 1);
  }
}

/** And the white front that showed in the opening: just behind the closed-up shirt, there only to fill in under the collar. */
export function tuckFront(g: THREE.BufferGeometry, suit: THREE.BufferGeometry): void {
  const s = new Cloth(suit.clone());
  const body = chestOf(s);
  const c = new Cloth(g);
  const panel = c.pieces.find((p) => p.hi.y - p.lo.y > 0.3);
  if (!body || !panel) return;
  const plain = plainFront(s, body);
  c.move(panel, (q) => {
    if (q.z < -0.065) q.z = plain(q.x, q.y) + 0.0015 + 0.006 * (1 - S(1.36, 1.42, q.y));
  });
  c.shade();

  // A shirt's collar, folded down over the band of it: round his neck, and a point each side of the top button
  const from = g.attributes.position.count;
  const P: number[] = [];
  const I: number[] = [];
  const LONG = 48;
  const DOWN = 5;
  const [t, b] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i <= LONG; i++) {
    const u = (i / LONG) * 2 - 1;
    const a = Math.abs(u) * 2.95;
    const side = Math.sign(u);
    const f = S(1.75, 2.75, a);
    t.set(0.0635 * Math.sin(a), 1.496 + 0.0065 * Math.cos(a), (Math.cos(a) > 0 ? 0.0595 : 0.093) * Math.cos(a));
    b.set(0.08 * Math.sin(a), 1.466, (Math.cos(a) > 0 ? 0.075 : 0.1) * Math.cos(a));
    b.lerp(new THREE.Vector3(0.057, 1.418, plain(0.057, 1.418) - 0.004), f);
    for (let j = 0; j <= DOWN; j++) {
      const k = j / DOWN;
      const x = THREE.MathUtils.lerp(t.x, b.x, k);
      const y = THREE.MathUtils.lerp(t.y, b.y, k) + 0.004 * Math.sin(Math.PI * k);
      let z = THREE.MathUtils.lerp(t.z, b.z, k);
      if (a > 1.75) z = THREE.MathUtils.lerp(z, Math.min(z, plain(x, y) - 0.0045), S(1.75, 2.1, a) * Math.min(1, k * 3));
      const r = Math.hypot(x, z) || 1;
      const out = 0.005 * Math.sin(Math.PI * Math.min(1, k * 1.2 + 0.1));
      P.push(side * (x + (x / r) * out), y, z + (z / r) * out);
      if (i < LONG && j < DOWN) {
        const v = from + i * (DOWN + 1) + j;
        const w = v + DOWN + 1;
        I.push(v, v + 1, w, w, v + 1, w + 1);
      }
    }
  }
  const near: number[] = [];
  for (const p of c.pieces) if (p.hi.y > 1.4) near.push(...p.verts);
  sew(c, near, P, I);
}
