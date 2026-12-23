import * as THREE from 'three';

/**
 * A scientist's lab coat, cut from the shirt he's wearing: the shirt's own
 * cloth let out and ironed flat (its creases, buttons and collar would show
 * through as tears otherwise), opened in a V at the neck over a shirt and
 * tie, with a collar and lapels, buttons down the front, a breast pocket with
 * pens in it, and a skirt to the knee with pockets, open down the front.
 *
 * One skinned mesh, on the shirt's bones, coloured by the vertex.
 */

interface Out {
  P: number[];
  C: number[];
  SI: number[];
  SW: number[];
  I: number[];
}

type Skin = { i: number[]; w: number[] };

const WHITE: [number, number, number] = [0.93, 0.93, 0.9];
const EDGE: [number, number, number] = [0.6, 0.62, 0.62];
const LAPEL: [number, number, number] = [0.99, 0.99, 0.96];

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export function labCoatGeometry(src: THREE.BufferGeometry, names: string[], tie: THREE.Color): THREE.BufferGeometry {
  const pos = src.attributes.position;
  const nor = src.attributes.normal;
  const ski = src.attributes.skinIndex;
  const skw = src.attributes.skinWeight;
  const idx = src.index!.array;
  const g0 = src.groups[0] ?? { start: 0, count: idx.length };
  const bone = (n: string): number => Math.max(0, names.indexOf(n));
  const hips = bone('Hips');
  const legL = bone('UpperLeg_L');
  const legR = bone('UpperLeg_R');

  // ---- The shirt, its seams closed up
  const weld = new Map<string, number>();
  const of = new Map<number, number>();
  const p0: THREE.Vector3[] = [];
  const n0: THREE.Vector3[] = [];
  const skin: Skin[] = [];
  const id = (v: number): number => {
    let j = of.get(v);
    if (j !== undefined) return j;
    const k = `${Math.round(pos.getX(v) * 2e3)},${Math.round(pos.getY(v) * 2e3)},${Math.round(pos.getZ(v) * 2e3)}`;
    j = weld.get(k);
    if (j === undefined) {
      j = p0.length;
      weld.set(k, j);
      p0.push(V(pos.getX(v), pos.getY(v), pos.getZ(v)));
      n0.push(V(0, 0, 0));
      skin.push({ i: [0, 1, 2, 3].map((c) => ski.getComponent(v, c)), w: [0, 1, 2, 3].map((c) => skw.getComponent(v, c)) });
    }
    n0[j].add(V(nor.getX(v), nor.getY(v), nor.getZ(v)));
    of.set(v, j);
    return j;
  };
  const tris: [number, number, number][] = [];
  for (let i = g0.start; i < g0.start + g0.count; i += 3) {
    const a = id(idx[i]);
    const b = id(idx[i + 1]);
    const c = id(idx[i + 2]);
    if (a !== b && b !== c && a !== c) tris.push([a, b, c]);
  }
  const near: Set<number>[] = p0.map(() => new Set<number>());
  const edges = new Map<string, number>();
  for (const [a, b, c] of tris)
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      near[u].add(v);
      near[v].add(u);
      const k = u < v ? `${u},${v}` : `${v},${u}`;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  const rim = new Set<number>();
  for (const [k, n] of edges) if (n === 1) for (const v of k.split(',')) rim.add(+v);

  // ---- Let out, and ironed: the way out from it averaged over its neighbours, then the cloth itself
  let nn = n0.map((n) => n.clone().normalize());
  for (let it = 0; it < 6; it++)
    nn = nn.map((n, i) => {
      const s = n.clone().multiplyScalar(0.8);
      for (const j of near[i]) s.addScaledVector(nn[j], 1 / near[i].size);
      return s.normalize();
    });
  let q = p0.map((p, i) => p.clone().addScaledVector(nn[i], 0.014));
  for (let it = 0; it < 7; it++)
    q = q.map((p, i) => {
      if (rim.has(i)) return p;
      const s = V(0, 0, 0);
      for (const j of near[i]) s.addScaledVector(q[j], 1 / near[i].size);
      return p.clone().lerp(s, 0.5);
    });
  q.forEach((p, i) => {
    const d = p.clone().sub(p0[i]).dot(nn[i]);
    if (d < 0.0095) p.addScaledVector(nn[i], 0.0095 - d);
  });

  const o: Out = { P: [], C: [], SI: [], SW: [], I: [] };
  const put = (p: THREE.Vector3, c: readonly number[], s: Skin): number => {
    o.P.push(p.x, p.y, p.z);
    o.C.push(c[0], c[1], c[2]);
    o.SI.push(...s.i);
    o.SW.push(...s.w);
    return o.P.length / 3 - 1;
  };

  // ---- Open at the neck
  const VB = 1.225;
  const VT = 1.47;
  const half = (y: number): number => 0.006 + 0.066 * Math.pow(THREE.MathUtils.clamp((y - VB) / (VT - VB), 0, 1), 0.8);
  const made = new Map<number, number>();
  const vert = (v: number): number => {
    let j = made.get(v);
    if (j === undefined) made.set(v, (j = put(q[v], WHITE, skin[v])));
    return j;
  };
  for (const t of tris) {
    const x = (q[t[0]].x + q[t[1]].x + q[t[2]].x) / 3;
    const y = (q[t[0]].y + q[t[1]].y + q[t[2]].y) / 3;
    const z = (q[t[0]].z + q[t[1]].z + q[t[2]].z) / 3;
    if (z < 0.01 && y > VB && Math.abs(x) < half(y)) continue;
    o.I.push(vert(t[0]), vert(t[1]), vert(t[2]));
  }

  // ---- The front of it, to lay things on
  const front = tris.filter((t) => t.every((v) => q[v].z < 0.03 && q[v].y > 0.9 && Math.abs(q[v].x) < 0.24));
  const A = V(0, 0, 0);
  const B = V(0, 0, 0);
  const D = V(0, 0, 0);
  const lay = (x: number, y: number, out: number, on: THREE.Vector3[] = q): { p: THREE.Vector3; s: Skin } => {
    let best = Infinity;
    let hit: { p: THREE.Vector3; s: Skin } | null = null;
    for (const [a, b, c] of front) {
      A.copy(on[a]);
      B.copy(on[b]);
      D.copy(on[c]);
      if (x < Math.min(A.x, B.x, D.x) || x > Math.max(A.x, B.x, D.x) || y < Math.min(A.y, B.y, D.y) || y > Math.max(A.y, B.y, D.y)) continue;
      const den = (B.y - D.y) * (A.x - D.x) + (D.x - B.x) * (A.y - D.y);
      if (Math.abs(den) < 1e-12) continue;
      const u = ((B.y - D.y) * (x - D.x) + (D.x - B.x) * (y - D.y)) / den;
      const v = ((D.y - A.y) * (x - D.x) + (A.x - D.x) * (y - D.y)) / den;
      const w = 1 - u - v;
      if (u < -0.001 || v < -0.001 || w < -0.001) continue;
      const z = u * A.z + v * B.z + w * D.z;
      if (z < best) {
        best = z;
        const m = u > v ? (u > w ? a : c) : v > w ? b : c;
        hit = { p: V(x, y, z).addScaledVector(nn[m], out), s: skin[m] };
      }
    }
    if (hit) return hit;
    // (off the edge of it: the nearest bit of cloth there is)
    let k = 0;
    let bd = Infinity;
    for (const t of front)
      for (const v of t) {
        const d = (on[v].x - x) ** 2 + (on[v].y - y) ** 2;
        if (d < bd) {
          bd = d;
          k = v;
        }
      }
    return { p: V(x, y, on[k].z).addScaledVector(nn[k], out), s: skin[k] };
  };
  /** A sheet of cloth, rows by columns. `flip`: which way it faces. */
  const sheet = (rows: number, cols: number, at: (r: number, c: number) => { p: THREE.Vector3; s: Skin; c: readonly number[] }, flip = false): void => {
    const base = o.P.length / 3;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const h = at(r / rows, c / cols);
      put(h.p, h.c, h.s);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = base + r * (cols + 1) + c;
      const b = a + cols + 1;
      if (flip) o.I.push(a, a + 1, b, a + 1, b + 1, b);
      else o.I.push(a, b, a + 1, a + 1, b, b + 1);
    }
  };

  // The tie, on the shirt: a knot, then widening down into the coat
  const tc = [tie.r, tie.g, tie.b] as const;
  const td = [tie.r * 0.6, tie.g * 0.6, tie.b * 0.6] as const;
  sheet(12, 4, (r, c) => {
    const y = 1.452 - r * 0.25;
    const w = r < 0.1 ? 0.017 - 0.004 * (r / 0.1) : 0.012 + 0.013 * r;
    const x = (c * 2 - 1) * w;
    const h = lay(x, y, 0.0125 + 0.004 * (1 - Math.abs(c * 2 - 1)) + (r < 0.1 ? 0.004 : 0), p0);
    return { ...h, c: Math.abs(c - 0.5) > 0.4 || (r > 0.08 && r < 0.13) ? td : tc };
  }, true);

  // The lapels: over the cut edge, widest two thirds of the way up, with a notch under the collar
  for (const sd of [-1, 1]) {
    sheet(14, 5, (r, c) => {
      const y = VB - 0.012 + r * (VT - VB + 0.002);
      const wide = r < 0.72 ? 0.012 + 0.058 * Math.sin((r / 0.72) * Math.PI * 0.5) : r < 0.78 ? 0.04 : 0.056;
      const x = sd * (Math.max(0, half(y) - 0.007) + c * wide);
      const h = lay(x, y, c < 0.05 ? -0.004 : c > 0.95 ? 0.001 : 0.0065);
      return { ...h, c: c < 0.05 || c > 0.95 ? EDGE : LAPEL };
    }, sd > 0);
  }

  // The collar, round the back of his neck: up, and turned down over itself
  {
    const back = tris.filter((t) => t.every((v) => q[v].y > 1.36 && Math.abs(q[v].x) < 0.14));
    const over = (x: number, z: number): { y: number; s: Skin } => {
      let y = 1.44;
      let s = skin[back[0]?.[0] ?? 0];
      let bd = Infinity;
      for (const t of back)
        for (const v of t) {
          const d = (q[v].x - x) ** 2 + (q[v].z - z) ** 2;
          if (d < bd) {
            bd = d;
            y = q[v].y;
            s = skin[v];
          }
        }
      return { y, s };
    };
    const COLS = 20;
    const ring = (c: number, k: number): { p: THREE.Vector3; s: Skin } => {
      const th = 0.72 + c * (Math.PI * 2 - 1.44);
      const sx = Math.sin(th);
      const cz = -Math.cos(th);
      const f = over(sx * 0.082, cz * 0.078 + 0.01);
      const y = Math.min(1.5, f.y);
      // 0 the foot of it, 1 the fold at the top, 2 the edge that's turned down
      const R = k < 1 ? 0.074 - 0.006 * k : 0.068 + 0.036 * (k - 1);
      const Y = k < 1 ? y - 0.01 + 0.042 * k : y + 0.032 - 0.036 * (k - 1);
      return { p: V(sx * R * 1.05, Y, cz * R + 0.01), s: f.s };
    };
    const ks = [0, 0.5, 0.95, 1.1, 1.5, 2];
    sheet(ks.length - 1, COLS, (r, c) => {
      const k = ks[Math.round(r * (ks.length - 1))];
      return { ...ring(c, k), c: k >= 1.9 ? EDGE : LAPEL };
    });
  }

  // Where one side goes over the other, and the buttons that hold it
  sheet(8, 1, (r, c) => ({ ...lay(0.016 + c * 0.0022, VB - 0.004 - r * 0.205, 0.0012), c: EDGE }), true);
  for (const y of [1.185, 1.115, 1.045]) {
    const m = lay(0, y, 0.004);
    const c0 = put(m.p.clone().add(V(0, 0, -0.0012)), [0.72, 0.7, 0.64], m.s);
    const ringOf = (R: number, dz: number, c: readonly number[]): number[] => Array.from({ length: 10 }, (_, i) => put(m.p.clone().add(V(Math.cos((i / 10) * Math.PI * 2) * R, Math.sin((i / 10) * Math.PI * 2) * R, dz)), c, m.s));
    const a = ringOf(0.0058, -0.0015, [0.88, 0.86, 0.8]);
    const b = ringOf(0.0088, 0.002, [0.42, 0.42, 0.42]);
    for (let i = 0; i < 10; i++) {
      const j = (i + 1) % 10;
      o.I.push(c0, a[j], a[i], a[i], a[j], b[i], a[j], b[j], b[i]);
    }
  }

  // The breast pocket, and what's in it
  sheet(5, 4, (r, c) => {
    const x = -0.062 - c * 0.078;
    const y = 1.275 - r * 0.1;
    const e = r < 0.01 || r > 0.99 || c < 0.01 || c > 0.99;
    return { ...lay(x, y, e ? 0.0004 : 0.0045), c: e ? EDGE : r < 0.25 ? LAPEL : WHITE };
  });
  for (const [x, col] of [[-0.078, [0.08, 0.16, 0.6]], [-0.09, [0.62, 0.07, 0.06]], [-0.102, [0.06, 0.06, 0.07]]] as [number, number[]][]) {
    const m = lay(x, 1.272, 0.0045);
    const b = o.P.length / 3;
    const R = 0.0036;
    for (const [dy, k] of [[-0.004, 1], [0.026, 1], [0.03, 0.55]])
      for (let i = 0; i < 6; i++) put(m.p.clone().add(V(Math.cos((i / 6) * Math.PI * 2) * R * k, dy, Math.sin((i / 6) * Math.PI * 2) * R * k)), col, m.s);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) {
      const a = b + r * 6 + i;
      const c = b + r * 6 + ((i + 1) % 6);
      o.I.push(a, a + 6, c, c, a + 6, c + 6);
    }
  }

  // ---- The skirt: down from under the hem of all that, hanging in folds, open at the front
  const TOP = 1.05;
  const BOT = 0.45;
  const OPEN = 0.3;
  const TAU = Math.PI * 2;
  // How far out the coat is all round at the top of it
  const N0 = 48;
  const out = new Array<number>(N0).fill(0);
  const arms = new Set(['UpperArm_L', 'UpperArm_R', 'LowerArm_L', 'LowerArm_R', 'Hand_L', 'Hand_R'].map(bone));
  for (let v = 0; v < q.length; v++) {
    const p = q[v];
    if (skin[v].i.some((b, k) => skin[v].w[k] > 0.1 && arms.has(b))) continue;
    if (p.y < TOP - 0.05 || p.y > TOP + 0.03 || Math.abs(p.x) > 0.21) continue;
    const th = (Math.atan2(p.x, -(p.z - 0.006)) + TAU) % TAU;
    const k = Math.floor((th / TAU) * N0) % N0;
    out[k] = Math.max(out[k], Math.hypot(p.x, p.z - 0.006));
  }
  for (let i = 0; i < N0; i++) if (!out[i]) out[i] = Math.max(out[(i + 1) % N0], out[(i + N0 - 1) % N0], 0.13);
  const sm = out.map((_, i) => (out[(i + N0 - 1) % N0] + out[i] * 2 + out[(i + 1) % N0]) / 4);
  const r0 = (th: number): number => {
    const f = ((th / TAU) * N0 - 0.5 + N0) % N0;
    const i = Math.floor(f);
    return THREE.MathUtils.lerp(sm[i % N0], sm[(i + 1) % N0], f - i) + 0.004;
  };
  const skirt = (th: number, h: number, lift = 0): { p: THREE.Vector3; s: Skin } => {
    const y = TOP + (BOT - TOP) * h;
    const base = r0(th);
    const rx = 0.235 + 0.07 * h;
    const rz = 0.165 + 0.09 * h;
    const wide = 1 / Math.hypot(Math.sin(th) / rx, Math.cos(th) / rz);
    // Hanging in folds, deeper the lower it gets
    const fold = 0.011 * h * Math.sin(th * 7 + 0.6) + 0.006 * h * Math.sin(th * 13 + 2);
    const R = THREE.MathUtils.lerp(base, wide, Math.pow(h, 0.75)) + fold + lift;
    const x = Math.sin(th) * R;
    // (the front of it goes with his thighs, nearly all the way; the back of it hangs more its own way)
    const w = Math.min(0.96, 1.25 * Math.pow(h, 0.62)) * THREE.MathUtils.lerp(0.55, 1, THREE.MathUtils.smoothstep(Math.cos(th), -0.5, 0.35)) * THREE.MathUtils.smoothstep(Math.abs(x), 0, 0.07);
    return { p: V(x, y, -Math.cos(th) * R + 0.006), s: { i: [hips, x < 0 ? legL : legR, 0, 0], w: [1 - w, w, 0, 0] } };
  };
  sheet(12, 44, (r, c) => {
    const th = OPEN + c * (TAU - OPEN * 2);
    const e = r > 0.99 || c < 0.001 || c > 0.999;
    const f = Math.sin(th * 7 + 0.6);
    const k = 1 - 0.12 * r * Math.max(0, -f);
    return { ...skirt(th, r), c: e ? EDGE : [WHITE[0] * k, WHITE[1] * k, WHITE[2] * k] };
  });
  // Its pockets, one each side
  for (const sd of [-1, 1])
    sheet(5, 5, (r, c) => {
      const th = sd > 0 ? 0.78 + c * 0.72 : TAU - 0.78 - c * 0.72;
      const e = r < 0.01 || r > 0.99 || c < 0.01 || c > 0.99;
      return { ...skirt(th, 0.12 + r * 0.32, e ? 0.0008 : 0.0075), c: e ? EDGE : r < 0.25 ? LAPEL : WHITE };
    }, sd < 0);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(o.C, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(o.SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(o.SW, 4));
  g.setIndex(o.I);
  g.computeVertexNormals();
  return g;
}
