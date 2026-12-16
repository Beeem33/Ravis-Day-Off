import * as THREE from 'three';

/**
 * Leaves, pots and the plants made of them: shared by every level's potted
 * plants (flowerPot) and anything else that wants a real leaf rather than a
 * flattened box.
 *
 * A leaf is a thin two-sided strip, pointed at both ends, folded along its
 * midrib and bowed along its length, so it reads as a leaf from any side
 * without a double-sided material (one more shader variant per level).
 * Geometries are cached by shape: a room of plants shares a handful, and
 * mergeStatic bakes each placed copy into its bucket anyway.
 */

const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<number, THREE.MeshLambertMaterial>();

/** One Lambert per colour, shared: the merge buckets them together either way. */
export function leafMat(color: number): THREE.MeshLambertMaterial {
  let m = matCache.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color });
    matCache.set(color, m);
  }
  return m;
}

/**
 * A leaf along +x from its stalk end at the origin, its face up (+y).
 * @param len    tip to stalk (m)
 * @param wid    at its widest (m)
 * @param droop  how far the tip falls below the stalk's line (m; negative lifts it)
 * @param fold   how far the edges sit below the midrib (m): a V down its middle
 * @param shape  where it's widest, 0..1 along it (0.35 a broad rubber-plant leaf, 0.5 a lance)
 * @param twist  radians the tip turns about the midrib
 */
export function leafGeometry(len: number, wid: number, droop = 0.04, fold = 0.008, shape = 0.4, twist = 0): THREE.BufferGeometry {
  const key = [len, wid, droop, fold, shape, twist].map((n) => n.toFixed(3)).join(',');
  const hit = geoCache.get(key);
  if (hit) return hit;
  const N = 7;
  const top: number[] = [];
  // Rows of three along it: left edge, midrib, right edge
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = t * len;
    // Widest at `shape`, tapering to a point at the tip and a narrow base at the stalk
    const u = t < shape ? t / shape : 1 - (t - shape) / (1 - shape);
    const half = (wid / 2) * Math.pow(Math.sin((u * Math.PI) / 2), t < shape ? 0.7 : 1.1) * (t < 1 ? 1 : 0);
    const y = -droop * t * t;
    const a = twist * t;
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (const side of [-1, 0, 1]) {
      const zl = side * half;
      const yl = side === 0 ? 0 : -fold * (half / (wid / 2 || 1));
      top.push(x, y + yl * c - zl * s * 0.2, zl * c + yl * s);
    }
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const nTop = top.length / 3;
  // The underside, a hair beneath, wound the other way
  pos.push(...top);
  for (let k = 0; k < nTop; k++) pos.push(top[k * 3], top[k * 3 + 1] - 0.0015, top[k * 3 + 2]);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < 2; j++) {
      const a = i * 3 + j;
      const b = a + 1;
      const c = a + 3;
      const d = a + 4;
      idx.push(a, b, c, b, d, c);
      idx.push(nTop + a, nTop + c, nTop + b, nTop + b, nTop + c, nTop + d);
    }
  }
  // (uvs only so it merges with everything else that has them)
  const uv: number[] = [];
  for (let k = 0; k < 2 * nTop; k++) uv.push(Math.floor((k % nTop) / 3) / N, (k % 3) / 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  geoCache.set(key, g);
  return g;
}

/** A leaf placed: its stalk end at `at`, pointing out along `yaw` (about y), raised `pitch` above the flat. */
export function leaf(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  at: THREE.Vector3,
  yaw: number,
  pitch: number,
  roll = 0
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(at);
  m.rotation.order = 'YZX';
  m.rotation.set(roll, yaw, pitch);
  return m;
}

/** A bent stalk: a thin tube along a quadratic curve. */
export function stalk(from: THREE.Vector3, bend: THREE.Vector3, to: THREE.Vector3, r: number, mat: THREE.Material, seg = 5): THREE.Mesh {
  const curve = new THREE.QuadraticBezierCurve3(from, bend, to);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 5, false), mat);
}

/**
 * A plant pot, turned: a foot ring, a gently bellied body, a rolled lip and
 * soil sunk inside it, stood in a saucer. `r` is its radius at the lip.
 */
export function turnedPot(r: number, h: number, clay: THREE.Material, soil: THREE.Material, saucer = true, matFor: (c: number) => THREE.Material = leafMat): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0, 0.006),
    new THREE.Vector2(r * 0.66, 0.006),
    new THREE.Vector2(r * 0.7, 0.0),
    new THREE.Vector2(r * 0.74, 0.02),
    new THREE.Vector2(r * 0.72, 0.032),
    new THREE.Vector2(r * 0.8, h * 0.3),
    new THREE.Vector2(r * 0.9, h * 0.65),
    new THREE.Vector2(r * 0.95, h * 0.84),
    // The lip: out, over and back in
    new THREE.Vector2(r * 1.04, h * 0.86),
    new THREE.Vector2(r * 1.08, h * 0.92),
    new THREE.Vector2(r * 1.06, h * 0.995),
    new THREE.Vector2(r * 0.98, h),
    new THREE.Vector2(r * 0.93, h * 0.97),
    new THREE.Vector2(r * 0.9, h * 0.9)
  ];
  let geo = geoCache.get(`pot${r.toFixed(3)},${h.toFixed(3)}`);
  if (!geo) {
    geo = new THREE.LatheGeometry(pts, 20);
    geoCache.set(`pot${r.toFixed(3)},${h.toFixed(3)}`, geo);
  }
  const pot = new THREE.Mesh(geo, clay);
  pot.position.y = saucer ? 0.018 : 0;
  g.add(pot);
  const top = pot.position.y;
  // Soil, a little domed, a few pebbles on it
  const dirt = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.88, 0.03, 16), soil);
  dirt.position.y = top + h * 0.9 - 0.025;
  g.add(dirt);
  const pebble = matFor(0x8d8577);
  for (let i = 0; i < 4; i++) {
    const a = i * 2.1 + 0.4;
    const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.011 + (i % 2) * 0.005, 0), pebble);
    p.position.set(Math.cos(a) * r * (0.35 + 0.12 * i), top + h * 0.9 - 0.006, Math.sin(a) * r * (0.35 + 0.12 * i));
    g.add(p);
  }
  if (saucer) {
    const sp = [
      new THREE.Vector2(0, 0.003),
      new THREE.Vector2(r * 0.95, 0.003),
      new THREE.Vector2(r * 1.0, 0),
      new THREE.Vector2(r * 1.12, 0.012),
      new THREE.Vector2(r * 1.16, 0.026),
      new THREE.Vector2(r * 1.12, 0.028),
      new THREE.Vector2(r * 1.06, 0.016),
      new THREE.Vector2(0, 0.016)
    ];
    const sd = new THREE.Mesh(new THREE.LatheGeometry(sp, 20), clay);
    g.add(sd);
  }
  return g;
}

/** A small seeded random, so the same plant comes out the same each load. */
function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

let plantNo = 0;

/**
 * Potted plant. `kind` picks the silhouette: a tall rubber plant on a woody
 * stem for corners, a low leafy peace-lily in flower for desks and counters,
 * and a half-dead one, browning and slumped over its rim, for the corners
 * nobody waters. Radius is roughly 0.24 m for 'tall' and 0.2 m otherwise
 * (its pot well inside that), so callers can size colliders by it.
 * `matFor` gives the material for a colour (a level drawn in standard
 * materials passes its own, so the plant costs it no new shader).
 */
export function pottedPlant(kind: 'tall' | 'bushy' | 'dying' = 'bushy', matFor: (c: number) => THREE.Material = leafMat): THREE.Group {
  const g = new THREE.Group();
  const r = rand(0x9e37 + plantNo++ * 7919);
  const dying = kind === 'dying';
  const potR = kind === 'tall' ? 0.17 : 0.145;
  const potH = kind === 'tall' ? 0.3 : 0.24;
  const clay = matFor(dying ? 0x8a5a44 : 0xa8624a);
  g.add(turnedPot(potR, potH, clay, matFor(0x2e241b), true, matFor));
  const base = 0.018 + potH * 0.9 - 0.012;
  const dark = matFor(dying ? 0x6d6a33 : kind === 'tall' ? 0x24592b : 0x2f6e33);
  const light = matFor(dying ? 0x8a7a3a : kind === 'tall' ? 0x3a7d3a : 0x4a9146);
  const at = new THREE.Vector3();

  if (kind === 'tall') {
    // A woody trunk, leaning a touch, with a side branch; broad glossy leaves
    // up both, on short stalks, angled up young at the top and drooping older below
    const wood = matFor(0x4a3a26);
    const lean = new THREE.Vector3((r() - 0.5) * 0.06, 0, (r() - 0.5) * 0.06);
    const trunkTop = new THREE.Vector3(lean.x, base + 0.8, lean.z);
    g.add(stalk(new THREE.Vector3(0, base - 0.02, 0), new THREE.Vector3(-lean.x, base + 0.4, -lean.z), trunkTop, 0.019, wood, 6));
    const bYaw = r() * Math.PI * 2;
    const bFrom = new THREE.Vector3(lean.x * 0.4, base + 0.36, lean.z * 0.4);
    const bTo = new THREE.Vector3(Math.cos(bYaw) * 0.13, base + 0.62, Math.sin(bYaw) * 0.13);
    g.add(stalk(bFrom, bFrom.clone().lerp(bTo, 0.5).setY(base + 0.44), bTo, 0.012, wood, 4));
    const stems: [THREE.Vector3, THREE.Vector3, number][] = [
      [new THREE.Vector3(0, base + 0.12, 0), trunkTop, 16],
      [bFrom, bTo, 7]
    ];
    for (const [a, b, n] of stems) {
      for (let i = 0; i < n; i++) {
        const t = 0.15 + (0.85 * i) / (n - 1);
        at.lerpVectors(a, b, t);
        const yaw = i * 2.4 + r() * 0.5;
        const young = t > 0.75;
        const len = (young ? 0.15 : 0.22) + r() * 0.05;
        const geo = leafGeometry(len, len * 0.56, young ? 0.02 : 0.06, 0.012, 0.38, (r() - 0.5) * 0.4);
        // The short stalk out to it
        const out = new THREE.Vector3(Math.cos(yaw) * 0.035, 0.012, -Math.sin(yaw) * 0.035).add(at);
        g.add(stalk(at.clone(), at.clone().lerp(out, 0.5).setY(out.y + 0.01), out, 0.004, dark, 2));
        g.add(leaf(geo, young ? light : dark, out, yaw, young ? 0.65 : 0.12 - 0.15 * (1 - t), (r() - 0.5) * 0.3));
      }
      // And a furled new leaf at the very tip
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.07, 5), light);
      tip.position.copy(b).setY(b.y + 0.03);
      g.add(tip);
    }
  } else if (!dying) {
    // A clump of lance leaves arching up and out of the soil on long stalks,
    // and a few white flowers held up above them
    const n = 19;
    for (let i = 0; i < n; i++) {
      const yaw = (i / n) * Math.PI * 2 + r() * 0.35;
      const inner = i % 3 === 0;
      const len = (inner ? 0.17 : 0.21) + r() * 0.06;
      const rise = inner ? 0.07 + r() * 0.03 : 0.025 + r() * 0.03;
      const sr = 0.02 + r() * 0.02;
      const from = new THREE.Vector3(Math.cos(yaw) * sr, base, -Math.sin(yaw) * sr);
      const to = new THREE.Vector3(Math.cos(yaw) * (sr + 0.03), base + rise, -Math.sin(yaw) * (sr + 0.03));
      g.add(stalk(from, from.clone().setY(base + rise * 0.7), to, 0.0045, dark, 3));
      const geo = leafGeometry(len, len * 0.42, 0.07 + r() * 0.05, 0.014, 0.45, (r() - 0.5) * 0.5);
      g.add(leaf(geo, inner ? light : i % 2 ? dark : light, to, yaw, inner ? 0.95 : 0.5 + r() * 0.25, (r() - 0.5) * 0.25));
    }
    const spathe = matFor(0xf2efe4);
    const spadix = matFor(0xe8d36a);
    for (let i = 0; i < 4; i++) {
      const yaw = i * 1.7 + r() * 0.4;
      const h = 0.27 + r() * 0.1;
      const from = new THREE.Vector3(Math.cos(yaw) * 0.02, base, -Math.sin(yaw) * 0.02);
      const top = new THREE.Vector3(Math.cos(yaw) * 0.09, base + h, -Math.sin(yaw) * 0.09);
      g.add(stalk(from, from.clone().setY(base + h * 0.6), top, 0.0035, dark, 3));
      // The white hood, cupped round the yellow spike, facing outward
      g.add(leaf(leafGeometry(0.085, 0.05, -0.02, 0.022, 0.42), spathe, top, yaw + Math.PI, 1.25));
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.04, 5), spadix);
      sp.position.copy(top).add(new THREE.Vector3(Math.cos(yaw) * 0.012, 0.02, -Math.sin(yaw) * 0.012));
      sp.rotation.set(Math.sin(yaw) * 0.25, 0, Math.cos(yaw) * 0.25);
      g.add(sp);
    }
  } else {
    // Browning leaves slumped out over the rim, a couple still half up; dead ones on the soil and the floor
    const brown = matFor(0x7a5a2c);
    const n = 9;
    for (let i = 0; i < n; i++) {
      const yaw = (i / n) * Math.PI * 2 + r() * 0.4;
      const len = 0.17 + r() * 0.07;
      const up = i % 4 === 0;
      const from = new THREE.Vector3(Math.cos(yaw) * 0.03, base, -Math.sin(yaw) * 0.03);
      const to = new THREE.Vector3(Math.cos(yaw) * 0.07, base + (up ? 0.09 : 0.04), -Math.sin(yaw) * 0.07);
      g.add(stalk(from, from.clone().setY(to.y), to, 0.004, dark, 3));
      const geo = leafGeometry(len, len * 0.3, up ? 0.08 : 0.16, 0.014, 0.5, (r() - 0.5) * 0.8);
      g.add(leaf(geo, i % 3 === 0 ? brown : i % 2 ? dark : light, to, yaw, up ? 0.5 : 0.05, (r() - 0.5) * 0.5));
    }
    const curled = leafGeometry(0.07, 0.03, -0.012, 0.012, 0.5, 0.6);
    for (let i = 0; i < 5; i++) {
      const yaw = i * 1.9 + r();
      const onFloor = i > 2;
      const d = onFloor ? potR * 1.3 + r() * 0.08 : 0.04 + r() * 0.06;
      at.set(Math.cos(yaw) * d, onFloor ? 0.004 : base + 0.006, -Math.sin(yaw) * d);
      g.add(leaf(curled, brown, at, r() * 6.28, 0, (r() - 0.5) * 0.3));
    }
  }
  return g;
}
