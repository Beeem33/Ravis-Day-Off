import * as THREE from 'three';
import { leafMat as mat, leafGeometry, leaf, stalk } from './Foliage';

/**
 * The street outside the call centre (level 0): a morning market's stalls
 * and what's on them, and the street furniture round it — lamps, benches,
 * bins, trees in their grates, a news kiosk, bikes, parked cars and the
 * shopfronts across the road. Everything here is static: built as groups of
 * small meshes for mergeStatic to fold. (The people and the traffic that
 * move are StreetLife's.)
 *
 * Every group is built standing at the origin, its front towards +z.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

const unitSphere = new THREE.SphereGeometry(1, 7, 5);
const petalSphere = new THREE.SphereGeometry(1, 5, 3);
const unitBox = new THREE.BoxGeometry(1, 1, 1);

function box(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const b = new THREE.Mesh(unitBox, m);
  b.scale.set(w, h, d);
  b.position.set(x, y, z);
  b.rotation.set(rx, ry, rz);
  g.add(b);
  return b;
}
function cyl(g: THREE.Object3D, rt: number, rb: number, h: number, x: number, y: number, z: number, m: THREE.Material, seg = 10): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  c.position.set(x, y, z);
  g.add(c);
  return c;
}
function ball(g: THREE.Object3D, r: number, x: number, y: number, z: number, m: THREE.Material, sy = 1, sx = 1, geo: THREE.BufferGeometry = unitSphere): THREE.Mesh {
  const b = new THREE.Mesh(geo, m);
  b.scale.set(r * sx, r * sy, r);
  b.position.set(x, y, z);
  g.add(b);
  return b;
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A small seeded random. */
export function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// ------------------------------------------------------------------ stalls

export type Goods = 'fruit' | 'veg' | 'flowers' | 'spice' | 'bread' | 'fabric' | 'tea';

/** Awning stripes, one texture per pair of colours (shared by every stall that has them). */
const stripeTex = new Map<string, THREE.MeshLambertMaterial>();
function stripes(a: string, b: string): THREE.MeshLambertMaterial {
  const k = a + b;
  let m = stripeTex.get(k);
  if (!m) {
    const t = canvas(128, 16, (g) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? b : a;
        g.fillRect(i * 16, 0, 16, 16);
      }
      // A little weathering
      g.fillStyle = 'rgba(0,0,0,0.06)';
      for (let i = 0; i < 40; i++) g.fillRect((i * 37) % 128, (i * 11) % 16, 3, 1);
    });
    t.wrapS = THREE.RepeatWrapping;
    m = new THREE.MeshLambertMaterial({ map: t });
    stripeTex.set(k, m);
  }
  return m;
}

/** The chalkboard price signs: one atlas, each sign a strip of it. */
let chalkMat: THREE.MeshLambertMaterial | null = null;
const CHALK = ['ORANGES 3/£1', 'APPLES 80p lb', 'TOMATOES £1', 'FRESH FLOWERS', 'SPICES · TEA', 'BREAD BAKED TODAY', 'SCARVES £5', 'MASALA CHAI 1.50'];
function chalk(i: number): { m: THREE.MeshLambertMaterial; v0: number; v1: number } {
  if (!chalkMat) {
    const t = canvas(256, 256, (g) => {
      for (let k = 0; k < 8; k++) {
        g.fillStyle = '#1f2421';
        g.fillRect(0, k * 32, 256, 32);
        g.strokeStyle = '#7a5a3a';
        g.lineWidth = 3;
        g.strokeRect(1.5, k * 32 + 1.5, 253, 29);
        g.fillStyle = k % 2 ? '#f4efe0' : '#f1e27a';
        g.font = 'bold 17px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(CHALK[k], 128, k * 32 + 17);
      }
    });
    chalkMat = new THREE.MeshLambertMaterial({ map: t });
  }
  const k = i % 8;
  return { m: chalkMat, v0: 1 - (k + 1) / 8, v1: 1 - k / 8 };
}
function stripPlane(w: number, h: number, v0: number, v1: number): THREE.PlaneGeometry {
  const p = new THREE.PlaneGeometry(w, h);
  const uv = p.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) > 0.5 ? v1 : v0);
  return p;
}

/** A shallow wooden crate, open, tipped towards the customer, with produce heaped in it. */
function crate(g: THREE.Object3D, x: number, y: number, z: number, w: number, d: number, fill: (into: THREE.Group, w: number, d: number) => void, tip = 0.22): void {
  const c = new THREE.Group();
  c.position.set(x, y, z);
  c.rotation.x = tip;
  g.add(c);
  const wood = mat(0xb58a58);
  const dark = mat(0x8a6640);
  const h = 0.14;
  box(c, w, 0.015, d, 0, 0.008, 0, dark);
  for (const s of [-1, 1]) {
    // Two slats a side, a gap between them
    box(c, w, 0.05, 0.015, 0, 0.035, s * (d / 2 - 0.008), wood);
    box(c, w, 0.05, 0.015, 0, 0.105, s * (d / 2 - 0.008), wood);
    box(c, 0.015, h, d, s * (w / 2 - 0.008), h / 2, 0, wood);
    // Corner posts
    for (const t of [-1, 1]) box(c, 0.03, h + 0.01, 0.03, s * (w / 2 - 0.015), h / 2, t * (d / 2 - 0.015), dark);
  }
  const into = new THREE.Group();
  into.position.y = 0.02;
  c.add(into);
  fill(into, w - 0.04, d - 0.04);
}

/** A heap of round things in a w × d tray: a layer, and a smaller one on top. */
function heap(into: THREE.Group, w: number, d: number, r: number, colors: number[], seed: number, sy = 1, sx = 1): void {
  const rnd = seeded(seed);
  const step = r * 2 * 0.95;
  for (let layer = 0; layer < 3; layer++) {
    const inset = layer * r * 1.1;
    for (let x = -w / 2 + r + inset; x <= w / 2 - r - inset + 1e-6; x += step)
      for (let z = -d / 2 + r + inset; z <= d / 2 - r - inset + 1e-6; z += step) {
        if (layer > 0 && rnd() < 0.25) continue;
        const m = mat(colors[Math.floor(rnd() * colors.length)]);
        const b = ball(into, r * (0.88 + 0.2 * rnd()), x + (rnd() - 0.5) * r * 0.3, r * sy + layer * r * 1.35, z + (rnd() - 0.5) * r * 0.3, m, sy, sx);
        b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      }
  }
}

const FILL: Record<string, (into: THREE.Group, w: number, d: number, seed: number) => void> = {
  oranges: (g, w, d, s) => heap(g, w, d, 0.04, [0xe8892a, 0xf09a32, 0xe07d22], s),
  apples: (g, w, d, s) => heap(g, w, d, 0.04, [0xb8262a, 0xa31f24, 0xc9443a, 0x8fbf3a], s, 0.92),
  greens: (g, w, d, s) => heap(g, w, d, 0.04, [0x8fbf3a, 0x9dcc48, 0x7aac2e], s, 0.92),
  lemons: (g, w, d, s) => heap(g, w, d, 0.035, [0xe8d23a, 0xf0dc4a], s, 0.85, 1.25),
  tomatoes: (g, w, d, s) => heap(g, w, d, 0.035, [0xd42a1e, 0xc4231a, 0xe0402a], s, 0.85),
  aubergines: (g, w, d, s) => heap(g, w, d, 0.04, [0x3d1f44, 0x4a2652], s, 0.8, 1.9),
  peppers: (g, w, d, s) => heap(g, w, d, 0.042, [0x2f8a2a, 0xd8341e, 0xe8c22a], s, 1.1),
  onions: (g, w, d, s) => heap(g, w, d, 0.038, [0xb87a3e, 0xc98c4a, 0x9a4a6a], s, 0.95),
  cabbage: (g, w, d, s) => heap(g, w, d, 0.075, [0x7fae4e, 0x92bd5c, 0x6e9a44], s, 0.9),
  potatoes: (g, w, d, s) => heap(g, w, d, 0.035, [0xb89a64, 0xa88a58, 0xc4a670], s, 0.8, 1.3),
  carrots: (g, w, d, s) => {
    const rnd = seeded(s);
    for (let i = 0; i < 26; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.17, 6), mat(0xe8762a));
      c.position.set((rnd() - 0.5) * (w - 0.05), 0.03 + rnd() * 0.04, (rnd() - 0.5) * (d - 0.06));
      c.rotation.set(Math.PI / 2 + (rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 1.2);
      g.add(c);
      if (i % 3 === 0) ball(g, 0.025, c.position.x, c.position.y + 0.02, c.position.z - 0.09, mat(0x4f8a2e), 0.6);
    }
  },
  bananas: (g, w, d, s) => {
    const rnd = seeded(s);
    for (let i = 0; i < 7; i++) {
      const hand = new THREE.Group();
      hand.position.set((rnd() - 0.5) * (w - 0.12), 0.04, (rnd() - 0.5) * (d - 0.1));
      hand.rotation.y = rnd() * 6;
      g.add(hand);
      for (let k = 0; k < 5; k++) {
        const b = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.017, 5, 8, 1.4), mat(k % 2 ? 0xe8cf3a : 0xdcc232));
        b.position.set(0, 0.012 * k, (k - 2) * 0.03);
        b.rotation.set(Math.PI / 2, 0, -0.7);
        hand.add(b);
      }
    }
  },
  grapes: (g, w, d, s) => {
    const rnd = seeded(s);
    for (let i = 0; i < 6; i++) {
      const cx = (rnd() - 0.5) * (w - 0.1);
      const cz = (rnd() - 0.5) * (d - 0.1);
      const col = mat(i % 2 ? 0x5a2a5a : 0x9fbf4a);
      for (let k = 0; k < 12; k++) ball(g, 0.014, cx + (rnd() - 0.5) * 0.07, 0.02 + rnd() * 0.04, cz + (rnd() - 0.5) * 0.1 * (1 - k / 20), col);
    }
  }
};

/** A galvanised bucket of cut flowers. */
function flowerBucket(g: THREE.Object3D, x: number, y: number, z: number, colors: number[], seed: number): void {
  const rnd = seeded(seed);
  const b = new THREE.Group();
  b.position.set(x, y, z);
  g.add(b);
  const zinc = mat(0x9aa3a8);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.26, 12, 1, true), zinc);
  bucket.position.y = 0.13;
  b.add(bucket);
  cyl(b, 0.1, 0.1, 0.01, 0, 0.005, 0, zinc, 12);
  const torus = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.008, 5, 14), zinc);
  torus.rotation.x = Math.PI / 2;
  torus.position.y = 0.26;
  b.add(torus);
  const stem = mat(0x4f7a33);
  const leafG = leafGeometry(0.09, 0.03, 0.02, 0.005, 0.45);
  for (let i = 0; i < 10; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.09;
    const top = V(Math.cos(a) * (rr + 0.05), 0.48 + rnd() * 0.16, Math.sin(a) * (rr + 0.05));
    b.add(stalk(V(Math.cos(a) * rr * 0.6, 0.2, Math.sin(a) * rr * 0.6), V(top.x * 0.8, top.y * 0.7, top.z * 0.8), top, 0.004, stem, 3));
    const col = mat(colors[i % colors.length]);
    // A bloom: a cupped ring of petals round a heart
    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * Math.PI * 2 + a;
      const petal = ball(b, 0.024, top.x + Math.cos(pa) * 0.022, top.y + 0.01, top.z + Math.sin(pa) * 0.022, col, 0.45, 1, petalSphere);
      petal.rotation.set(0, -pa, 0.5);
    }
    ball(b, 0.012, top.x, top.y + 0.018, top.z, mat(0xe8c23a), 1, 1, petalSphere);
    if (i % 3 === 0) b.add(leaf(leafG, stem, V(top.x * 0.7, 0.34, top.z * 0.7), -a, 0.3));
  }
}

/** A clay bowl heaped with a cone of ground spice. */
function spiceBowl(g: THREE.Object3D, x: number, y: number, z: number, color: number): void {
  const pts = [V(0, 0), V(0.07, 0), V(0.1, 0.03), V(0.115, 0.07), V(0.11, 0.075), V(0.095, 0.035), V(0, 0.03)].map((v) => new THREE.Vector2(v.x, v.y));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), mat(0x9a5a3a));
  bowl.position.set(x, y, z);
  g.add(bowl);
  const mound = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.1, 14), mat(color));
  mound.position.set(x, y + 0.115, z);
  g.add(mound);
  // A scoop stuck in it
  box(g, 0.012, 0.012, 0.12, x + 0.03, y + 0.13, z + 0.02, mat(0xb8a07a), -0.6, 0.4);
}

/** A sack, its top rolled down, full of something. */
function sack(g: THREE.Object3D, x: number, y: number, z: number, color: number, seed: number): void {
  const pts = [V(0, 0), V(0.15, 0), V(0.19, 0.08), V(0.2, 0.3), V(0.21, 0.36), V(0.24, 0.39), V(0.22, 0.42), V(0.19, 0.4)].map((v) => new THREE.Vector2(v.x, v.y));
  const s = new THREE.Mesh(new THREE.LatheGeometry(pts, 12), mat(0xc8b48a));
  s.position.set(x, y, z);
  s.rotation.y = seed;
  g.add(s);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat(color));
  top.scale.y = 0.4;
  top.position.set(x, y + 0.37, z);
  g.add(top);
}

/** A loaf: a fat capsule, scored. */
function loaf(g: THREE.Object3D, x: number, y: number, z: number, len: number, r: number, ry: number, color: number): void {
  const l = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 8), mat(color));
  l.rotation.set(0, ry, Math.PI / 2);
  l.scale.set(1, 1, 0.8);
  l.position.set(x, y + r * 0.8, z);
  g.add(l);
  for (let i = -1; i <= 1; i++) {
    const cut = box(g, 0.006, 0.004, r * 1.2, 0, 0, 0, mat(0xe8c48a));
    cut.position.set(x + Math.cos(ry) * i * len * 0.3, y + r * 1.58, z - Math.sin(ry) * i * len * 0.3);
    cut.rotation.y = ry + 0.5;
  }
}

/** A wicker basket: a flared bowl, weave bands round it. */
function basket(g: THREE.Object3D, x: number, y: number, z: number, w: number, d: number): THREE.Group {
  const b = new THREE.Group();
  b.position.set(x, y, z);
  g.add(b);
  const wick = mat(0xb08a52);
  box(b, w, 0.02, d, 0, 0.01, 0, wick);
  for (const s of [-1, 1]) {
    box(b, w, 0.1, 0.018, 0, 0.05, s * (d / 2), wick, s * 0.2);
    box(b, 0.018, 0.1, d, s * (w / 2), 0.05, 0, wick, 0, 0, -s * 0.2);
  }
  const band = mat(0x8a6638);
  for (const s of [-1, 1]) box(b, w + 0.02, 0.014, 0.022, 0, 0.09, s * (d / 2 + 0.01), band, s * 0.2);
  return b;
}

/**
 * A market stall: a timber frame under a striped canvas awning with a
 * scalloped edge, a counter under a cloth, and the goods: crates of fruit
 * and veg, buckets of flowers, bowls of spice, baskets of bread, a rail of
 * scarves, or an urn of tea. 2.6 m wide (x), 1.6 deep (z), front at +z.
 */
export function marketStall(goods: Goods, seed: number): THREE.Group {
  const g = new THREE.Group();
  const rnd = seeded(seed * 97 + 13);
  const W = 2.6;
  const D = 1.6;
  const FH = 0.86;
  const timber = mat(0x6e5236);
  const palettes: [string, string, number][] = [
    ['#c23b2f', '#f2ece0', 0xc23b2f],
    ['#2f6e4a', '#f2ece0', 0x2f6e4a],
    ['#2c4f8a', '#f2ece0', 0x2c4f8a],
    ['#e0a12a', '#f2ece0', 0xd08f1e],
    ['#6a3a7a', '#f2ece0', 0x6a3a7a]
  ];
  const [ca, cb, edge] = palettes[seed % palettes.length];
  const awn = stripes(ca, cb);

  // ---- Frame: four posts, rails along the top
  const posts: [number, number, number][] = [
    [-W / 2 + 0.05, D / 2 - 0.05, 2.15],
    [W / 2 - 0.05, D / 2 - 0.05, 2.15],
    [-W / 2 + 0.05, -D / 2 + 0.05, 2.45],
    [W / 2 - 0.05, -D / 2 + 0.05, 2.45]
  ];
  for (const [x, z, h] of posts) {
    box(g, 0.07, h, 0.07, x, h / 2, z, timber);
    // A foot plate
    box(g, 0.16, 0.03, 0.16, x, 0.015, z, mat(0x3a3d40));
  }
  for (const [z, h] of [[D / 2 - 0.05, 2.12], [-D / 2 + 0.05, 2.42]] as [number, number][]) box(g, W, 0.06, 0.06, 0, h, z, timber);
  for (const s of [-1, 1]) {
    const side = box(g, 0.06, 0.06, D, s * (W / 2 - 0.05), 2.28, 0, timber);
    side.rotation.x = Math.atan2(0.3, D);
  }

  // ---- The awning: sloping from the back down past the front, its scalloped edge hanging off it
  const slope = Math.atan2(0.4, D + 0.5);
  const len = Math.hypot(D + 0.5, 0.4);
  const canvasTop = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.2, len), awn);
  canvasTop.rotation.set(-Math.PI / 2 + slope, 0, 0);
  canvasTop.position.set(0, 2.5 - 0.2, 0.25 - 0.0);
  // Its texture runs across, stripes down the slope
  const uv = canvasTop.geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 4);
  g.add(canvasTop);
  // (and its underside, the same canvas seen from below)
  const under = canvasTop.clone();
  under.rotation.x += Math.PI;
  under.rotation.z = Math.PI;
  under.position.y -= 0.01;
  g.add(under);
  const fz = 0.25 + (len / 2) * Math.cos(slope);
  const fy = 2.3 - (len / 2) * Math.sin(slope);
  const scallop = new THREE.CircleGeometry(0.11, 8, Math.PI, Math.PI);
  const n = 12;
  for (let i = 0; i < n; i++) {
    const s = new THREE.Mesh(scallop, i % 2 ? mat(0xf2ece0) : mat(edge));
    s.position.set(-W / 2 - 0.1 + (i + 0.5) * ((W + 0.2) / n), fy - 0.005, fz);
    s.scale.set(((W + 0.2) / n) / 0.22 * 1.02, 1, 1);
    g.add(s);
    const back = s.clone();
    back.rotation.y = Math.PI;
    back.position.z -= 0.002;
    g.add(back);
  }
  box(g, W + 0.2, 0.06, 0.012, 0, fy + 0.02, fz, mat(edge));

  // ---- The counter, under its cloth, the cloth hanging down the front
  const cloth = mat([0xe8e1cf, 0x2f4a6b, 0x8a2a2a, 0x4a6b3a, 0xd8c08a][(seed + 2) % 5]);
  box(g, W - 0.1, 0.04, D * 0.62, 0, FH, 0.2, mat(0x8a6a48));
  box(g, W - 0.06, 0.012, D * 0.62 + 0.04, 0, FH + 0.026, 0.2, cloth);
  box(g, W - 0.06, FH - 0.12, 0.012, 0, (FH - 0.12) / 2 + 0.14, 0.2 + D * 0.31 + 0.02, cloth);
  for (const s of [-1, 1]) box(g, 0.012, FH - 0.12, D * 0.62 + 0.04, s * (W / 2 - 0.03), (FH - 0.12) / 2 + 0.14, 0.2, cloth);
  // Trestle legs under it, a stack of empty crates behind
  const back = -D / 2 + 0.35;
  for (let i = 0; i < 2; i++) box(g, 0.5, 0.3, 0.35, -W / 2 + 0.4 + i * 0.05, 0.15 + i * 0.3, back - 0.05, mat(i ? 0xa8804e : 0x9a744a), 0, i * 0.1);
  const top = FH + 0.035;

  // ---- What it sells
  switch (goods) {
    case 'fruit':
    case 'veg': {
      const kinds = goods === 'fruit' ? ['oranges', 'apples', 'bananas', 'lemons', 'grapes', 'greens'] : ['tomatoes', 'cabbage', 'carrots', 'aubergines', 'peppers', 'onions', 'potatoes'];
      // Two rows of crates on the counter, the back row raised on a step
      box(g, W - 0.2, 0.14, 0.42, 0, top + 0.07, 0.02, mat(0x8a6a48));
      let k = Math.floor(rnd() * kinds.length);
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < 4; i++) {
          const kind = kinds[k++ % kinds.length];
          const x = -W / 2 + 0.38 + i * 0.6;
          crate(g, x, top + (row ? 0.14 : 0), row ? 0.02 : 0.42, 0.52, 0.38, (into, w, d) => FILL[kind](into, w, d, seed * 31 + k), row ? 0.12 : 0.25);
        }
      // A scale, and a stack of paper bags
      const sc = new THREE.Group();
      sc.position.set(W / 2 - 0.25, top + 0.15, -0.3);
      g.add(sc);
      box(sc, 0.22, 0.08, 0.2, 0, 0.04, 0, mat(0xd8d4c8));
      box(sc, 0.14, 0.12, 0.02, 0, 0.14, -0.06, mat(0xd8d4c8), -0.2);
      cyl(sc, 0.12, 0.1, 0.03, 0, 0.1, 0.02, mat(0xb8bcc0), 14);
      box(g, 0.16, 0.06, 0.12, -W / 2 + 0.25, top + 0.17, -0.3, mat(0xc8a878));
      break;
    }
    case 'flowers': {
      // Buckets on the counter and stood on the ground out front, stepped up
      const sets = [[0xd9556b, 0xf2efe4], [0xe8c23a, 0xe0803a], [0xc8659e, 0xf2efe4], [0xd42a1e], [0x8a5ac8, 0xf2efe4], [0xf2efe4, 0xe8a0b0]];
      for (let i = 0; i < 5; i++) flowerBucket(g, -W / 2 + 0.3 + i * 0.5, top, 0.05 + (i % 2) * 0.25, sets[i % sets.length], seed * 7 + i);
      for (let i = 0; i < 4; i++) flowerBucket(g, -W / 2 + 0.45 + i * 0.58, 0, D / 2 + 0.3, sets[(i + 2) % sets.length], seed * 11 + i);
      // Wrapped bunches lying ready, and a roll of paper
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 8, 1, true), mat(0xf4f0e8));
        c.rotation.set(0, i * 0.3, Math.PI / 2);
        c.position.set(W / 2 - 0.5 + i * 0.12, top + 0.06, -0.2 + i * 0.05);
        g.add(c);
        ball(g, 0.05, c.position.x - 0.17, top + 0.07, c.position.z, mat(sets[i][0]), 0.8);
      }
      break;
    }
    case 'spice': {
      const cols = [0xc23b1a, 0xe8a82a, 0x8a5a2a, 0x6a8a2a, 0xd86a1a, 0xe8d23a, 0x5a3a1e, 0xa8281e];
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < 5; i++) spiceBowl(g, -W / 2 + 0.3 + i * 0.5, top + row * 0.1, 0.4 - row * 0.32, cols[(i + row * 5) % cols.length]);
      box(g, W - 0.3, 0.1, 0.3, 0, top + 0.05, 0.08, mat(0x8a6a48));
      for (let i = 0; i < 3; i++) sack(g, -W / 2 + 0.4 + i * 0.6, 0, D / 2 + 0.35, [0xc8a050, 0x8a5a2a, 0xe8e0c8][i], seed + i);
      // Jars on a shelf at the back
      box(g, W - 0.3, 0.03, 0.22, 0, 1.35, -D / 2 + 0.2, timber);
      for (let i = 0; i < 9; i++) {
        cyl(g, 0.045, 0.045, 0.14, -W / 2 + 0.35 + i * 0.24, 1.43, -D / 2 + 0.2, mat(0xc8d8d8), 8);
        cyl(g, 0.04, 0.04, 0.1, -W / 2 + 0.35 + i * 0.24, 1.42, -D / 2 + 0.2, mat(cols[i % cols.length]), 8);
        cyl(g, 0.048, 0.048, 0.025, -W / 2 + 0.35 + i * 0.24, 1.51, -D / 2 + 0.2, mat(0x3a3d40), 8);
      }
      break;
    }
    case 'bread': {
      for (let i = 0; i < 4; i++) {
        const b = basket(g, -W / 2 + 0.35 + i * 0.62, top, 0.25, 0.5, 0.42);
        for (let k = 0; k < 4; k++) loaf(b, -0.12 + (k % 2) * 0.22, 0.02 + Math.floor(k / 2) * 0.05, -0.1 + Math.floor(k / 2) * 0.16, 0.12, 0.065, 0.2 * k, [0xc8843a, 0xb87030, 0xd8a058][(i + k) % 3]);
      }
      // Baguettes stood up in a tall basket, and a tray of buns
      const tall = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.4, 12, 1, true), mat(0xb08a52));
      tall.position.set(W / 2 - 0.3, top + 0.2, -0.35);
      g.add(tall);
      for (let k = 0; k < 6; k++) {
        const bg = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.55, 3, 6), mat(0xd09048));
        bg.position.set(W / 2 - 0.3 + Math.cos(k) * 0.06, top + 0.42, -0.35 + Math.sin(k) * 0.06);
        bg.rotation.set((k % 3) * 0.08 - 0.08, 0, (k % 2) * 0.12 - 0.06);
        g.add(bg);
      }
      box(g, 0.6, 0.02, 0.35, -0.2, top + 0.01, -0.3, mat(0x9aa0a6));
      for (let k = 0; k < 12; k++) ball(g, 0.04, -0.45 + (k % 6) * 0.1, top + 0.045, -0.4 + Math.floor(k / 6) * 0.14, mat(0xd8a058), 0.7);
      break;
    }
    case 'fabric': {
      // Folded stacks on the counter; scarves hung from a rail along the front
      const cols = [0xc23b5a, 0x2c6e8a, 0xe8b82a, 0x6a3a7a, 0x2f8a5a, 0xd8602a, 0xf2ece0, 0x1f2a44];
      for (let i = 0; i < 6; i++)
        for (let k = 0; k < 4 + (i % 3); k++) box(g, 0.32, 0.035, 0.26, -W / 2 + 0.3 + i * 0.4, top + 0.018 + k * 0.036, 0.25 + (k % 2) * 0.01, mat(cols[(i * 3 + k) % cols.length]));
      box(g, W - 0.1, 0.025, 0.025, 0, 1.95, D / 2 - 0.05, mat(0x9aa0a6));
      for (let i = 0; i < 11; i++) {
        const h = 0.6 + rnd() * 0.35;
        const sc = box(g, 0.16, h, 0.008, -W / 2 + 0.2 + i * 0.22, 1.95 - h / 2, D / 2 - 0.05, mat(cols[i % cols.length]));
        sc.rotation.z = (rnd() - 0.5) * 0.05;
        // Its fringe
        box(g, 0.16, 0.04, 0.006, sc.position.x, 1.95 - h - 0.02, D / 2 - 0.05, mat(cols[(i + 3) % cols.length]));
      }
      break;
    }
    case 'tea': {
      // A steel urn and its tap, glasses on a tray, a stack of cups, a cool box under it
      cyl(g, 0.17, 0.17, 0.48, -0.6, top + 0.24, -0.1, mat(0xb8bcc0), 16);
      cyl(g, 0.12, 0.17, 0.08, -0.6, top + 0.52, -0.1, mat(0xb8bcc0), 16);
      cyl(g, 0.025, 0.025, 0.04, -0.6, top + 0.58, -0.1, mat(0x1f1f22), 8);
      box(g, 0.03, 0.03, 0.1, -0.6, top + 0.08, 0.04, mat(0x1f1f22));
      box(g, 0.6, 0.015, 0.38, 0.25, top + 0.008, 0.2, mat(0x9aa0a6));
      for (let k = 0; k < 12; k++) cyl(g, 0.028, 0.022, 0.08, 0.05 + (k % 4) * 0.13, top + 0.055, 0.08 + Math.floor(k / 4) * 0.12, mat(k % 3 === 0 ? 0xc88a3a : 0xdce8ec), 8);
      for (let k = 0; k < 6; k++) cyl(g, 0.045, 0.035, 0.1, 0.85, top + 0.05 + k * 0.03, -0.2, mat(0xf2efe8), 10);
      box(g, 0.6, 0.38, 0.4, 0.5, 0.19, D / 2 + 0.3, mat(0x2c6e8a));
      box(g, 0.62, 0.06, 0.42, 0.5, 0.41, D / 2 + 0.3, mat(0xe8e6df));
      // A short menu board on the back post
      const s = chalk(7);
      const m = new THREE.Mesh(stripPlane(0.9, 0.12, s.v0, s.v1), s.m);
      m.position.set(0, 1.75, -D / 2 + 0.1);
      g.add(m);
      break;
    }
  }

  // ---- A chalkboard on an easel out front, angled to the walkers
  const sign = { fruit: 0, veg: 2, flowers: 3, spice: 4, bread: 5, fabric: 6, tea: 7 }[goods];
  const s = chalk(sign + (goods === 'fruit' ? Math.floor(rnd() * 2) : 0));
  const easel = new THREE.Group();
  easel.position.set(W / 2 + 0.25, 0, D / 2 + 0.2);
  easel.rotation.y = 0.5;
  g.add(easel);
  for (const sx of [-1, 1]) box(easel, 0.03, 0.95, 0.03, sx * 0.24, 0.45, 0, timber, -0.12);
  box(easel, 0.03, 0.9, 0.03, 0, 0.44, -0.2, timber, 0.3);
  const board = new THREE.Mesh(stripPlane(0.46, 0.06 * 8 * 0.6, s.v0, s.v1), s.m);
  board.position.set(0, 0.62, 0.045);
  board.rotation.x = -0.12;
  easel.add(board);
  box(easel, 0.5, 0.31, 0.02, 0, 0.62, 0.03, mat(0x6e5236), -0.12);

  // ---- Price tags clipped along the front of the counter
  for (let i = 0; i < 5; i++) box(g, 0.08, 0.06, 0.005, -W / 2 + 0.35 + i * 0.5, FH - 0.03, 0.2 + D * 0.31 + 0.03, mat(0xf2ece0));
  return g;
}

/** Bunting: little flags on a sagging line from a to b. */
export function bunting(a: THREE.Vector3, b: THREE.Vector3, sag = 0.35, seed = 1): THREE.Group {
  const g = new THREE.Group();
  const cols = [0xc23b2f, 0xe8c23a, 0x2c6e8a, 0x2f8a5a, 0xf2ece0, 0xd8602a];
  const n = Math.max(4, Math.round(a.distanceTo(b) / 0.32));
  const pt = (t: number): THREE.Vector3 => a.clone().lerp(b, t).add(V(0, -sag * 4 * t * (1 - t), 0));
  const flag = new THREE.BufferGeometry();
  flag.setAttribute('position', new THREE.Float32BufferAttribute([-0.1, 0, 0, 0.1, 0, 0, 0, -0.2, 0, 0.1, 0, 0, -0.1, 0, 0, 0, -0.2, 0], 3));
  flag.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0, 1, 1, 0, 1, 0.5, 0], 2));
  flag.computeVertexNormals();
  const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
  for (let i = 0; i < n; i++) {
    const p = pt((i + 0.5) / n);
    const f = new THREE.Mesh(flag, mat(cols[(i + seed) % cols.length]));
    f.position.copy(p);
    f.rotation.set(0, yaw, 0);
    g.add(f);
  }
  // The line itself, in a few straight runs
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const p0 = pt(i / segs);
    const p1 = pt((i + 1) / segs);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, p0.distanceTo(p1), 4), mat(0x2a2a2a));
    l.position.copy(p0).add(p1).multiplyScalar(0.5);
    l.quaternion.setFromUnitVectors(V(0, 1, 0), p1.clone().sub(p0).normalize());
    g.add(l);
  }
  return g;
}

// ------------------------------------------------------------------ street furniture

/** A street lamp: a tapered post on a plinth, an arm out over the road, the lantern on its end. */
export function streetLamp(): THREE.Group {
  const g = new THREE.Group();
  const paint = mat(0x2a3138);
  cyl(g, 0.12, 0.14, 0.5, 0, 0.25, 0, paint, 10);
  cyl(g, 0.06, 0.09, 5.2, 0, 2.85, 0, paint, 10);
  cyl(g, 0.09, 0.09, 0.08, 0, 0.55, 0, paint, 10);
  g.add(stalk(V(0, 5.3, 0), V(0, 5.9, 0.1), V(0, 5.75, 1.2), 0.04, paint, 6));
  box(g, 0.34, 0.1, 0.6, 0, 5.72, 1.35, paint);
  box(g, 0.28, 0.03, 0.5, 0, 5.66, 1.35, mat(0xe8eef0));
  // A banner bracket on the post: the market's
  box(g, 0.5, 0.02, 0.02, 0.0, 3.9, 0.06, paint, 0, Math.PI / 2);
  return g;
}

/** A park bench: cast ends, five slats, the back raked. 1.8 m long (x). */
export function bench(): THREE.Group {
  const g = new THREE.Group();
  const iron = mat(0x23282c);
  const wood = mat(0x8a6038);
  for (const s of [-1, 1]) {
    box(g, 0.06, 0.45, 0.06, s * 0.82, 0.225, 0.2, iron);
    box(g, 0.06, 0.82, 0.06, s * 0.82, 0.41, -0.22, iron, -0.12);
    box(g, 0.06, 0.05, 0.5, s * 0.82, 0.44, 0, iron);
    box(g, 0.06, 0.05, 0.4, s * 0.82, 0.66, 0.02, iron);
  }
  for (let i = 0; i < 3; i++) box(g, 1.8, 0.035, 0.1, 0, 0.46, 0.17 - i * 0.12, wood);
  for (let i = 0; i < 2; i++) box(g, 1.8, 0.1, 0.03, 0, 0.62 + i * 0.16, -0.24 - i * 0.02, wood, -0.12);
  return g;
}

/** A street bin: a round steel body on a plinth, a domed lid with its slot. */
export function streetBin(): THREE.Group {
  const g = new THREE.Group();
  const body = mat(0x2f4a3b);
  cyl(g, 0.22, 0.2, 0.08, 0, 0.04, 0, mat(0x23282c), 12);
  cyl(g, 0.24, 0.22, 0.76, 0, 0.46, 0, body, 14);
  for (let i = 0; i < 3; i++) cyl(g, 0.245, 0.245, 0.03, 0, 0.2 + i * 0.25, 0, mat(0xc8a24a), 14);
  const lid = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), body);
  lid.scale.y = 0.45;
  lid.position.y = 0.84;
  g.add(lid);
  box(g, 0.2, 0.05, 0.08, 0, 0.88, 0.2, mat(0x111214), -0.4);
  return g;
}

/** A tree in its pavement grate: a trunk forking into boughs, a crown in clumps. */
export function streetTree(seed: number): THREE.Group {
  const g = new THREE.Group();
  const rnd = seeded(seed * 53 + 7);
  const bark = mat(0x4b3a2a);
  box(g, 1.2, 0.03, 1.2, 0, 0.015, 0, mat(0x2a2c2e));
  for (let i = -2; i <= 2; i++) box(g, 1.1, 0.035, 0.03, 0, 0.02, i * 0.2, mat(0x1c1d1f));
  cyl(g, 0.15, 0.22, 2.6, 0, 1.3, 0, bark, 9);
  // A guard round the young trunk
  for (const a of [0, 1, 2, 3]) {
    const s = box(g, 0.03, 1.2, 0.03, Math.cos(a * Math.PI / 2 + 0.78) * 0.3, 0.6, Math.sin(a * Math.PI / 2 + 0.78) * 0.3, mat(0x2a3138));
    s.rotation.set(0, 0, 0);
  }
  cyl(g, 0.43, 0.43, 0.03, 0, 1.15, 0, mat(0x2a3138), 12).scale.set(1, 1, 1);
  const tops: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.6 + rnd();
    const to = V(Math.cos(a) * (0.8 + rnd() * 0.4), 3.6 + rnd() * 0.7, Math.sin(a) * (0.8 + rnd() * 0.4));
    g.add(stalk(V(0, 2.4, 0), V(to.x * 0.3, 3.1, to.z * 0.3), to, 0.07, bark, 4));
    tops.push(to);
  }
  const greens = [0x5a7d3a, 0x4d6f33, 0x67894a, 0x587a36, 0x72944e];
  const blob = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 11; i++) {
    const at = tops[i % tops.length];
    const c = new THREE.Mesh(blob, mat(greens[i % greens.length]));
    const r = 0.75 + rnd() * 0.5;
    c.scale.set(r, r * 0.8, r);
    c.position.set(at.x * (0.6 + rnd() * 0.6) + (rnd() - 0.5) * 0.6, at.y + 0.2 + rnd() * 0.8, at.z * (0.6 + rnd() * 0.6) + (rnd() - 0.5) * 0.6);
    c.rotation.set(rnd() * 3, rnd() * 3, 0);
    g.add(c);
  }
  return g;
}

/** A bike rack, two bikes chained to it. */
export function bikeRack(): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(0x9aa0a6);
  for (let i = 0; i < 3; i++) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.025, 6, 16, Math.PI), steel);
    hoop.position.set(i * 0.8 - 0.8, 0.02, 0);
    g.add(hoop);
  }
  const bike = (x: number, col: number): void => {
    const b = new THREE.Group();
    b.position.set(x, 0, 0.25);
    b.rotation.y = 0.05;
    g.add(b);
    const tyre = mat(0x1a1a1c);
    const frame = mat(col);
    for (const z of [-0.52, 0.52]) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.022, 6, 20), tyre);
      w.rotation.y = Math.PI / 2;
      w.position.set(0, 0.35, z);
      b.add(w);
      cyl(b, 0.025, 0.025, 0.06, 0, 0.35, z, steel, 6).rotation.z = Math.PI / 2;
    }
    const tube = (a: THREE.Vector3, c: THREE.Vector3, r = 0.017, m: THREE.Material = frame): void => {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(c), 6), m);
      t.position.copy(a).add(c).multiplyScalar(0.5);
      t.quaternion.setFromUnitVectors(V(0, 1, 0), c.clone().sub(a).normalize());
      b.add(t);
    };
    const bb = V(0, 0.32, 0.02);
    const seat = V(0, 0.82, 0.18);
    const head = V(0, 0.8, -0.38);
    tube(bb, seat);
    tube(bb, head);
    tube(seat.clone().setY(0.74), head.clone().setY(0.74));
    tube(bb, V(0, 0.35, 0.52));
    tube(seat.clone().setY(0.74), V(0, 0.35, 0.52));
    tube(head, V(0, 0.35, -0.52));
    tube(head, head.clone().add(V(0, 0.15, 0.04)));
    tube(V(-0.24, 0.95, -0.34), V(0.24, 0.95, -0.34), 0.014, steel);
    box(b, 0.12, 0.04, 0.26, 0, 0.86, 0.2, tyre);
  };
  bike(-0.8, 0x2c6e8a);
  bike(0.8, 0xc23b2f);
  return g;
}

/** A news kiosk: a little hut, its hatch propped open, papers and magazines out front. 1.8 wide (x). */
export function newsKiosk(): THREE.Group {
  const g = new THREE.Group();
  const green = mat(0x2f5a46);
  box(g, 1.8, 2.2, 1.4, 0, 1.1, 0, green);
  box(g, 2.0, 0.1, 1.6, 0, 2.25, 0, mat(0x23282c));
  // The hatch, its window and the shelf
  box(g, 1.5, 0.9, 0.03, 0, 1.45, 0.71, mat(0x2a2f33));
  box(g, 1.5, 0.8, 0.03, 0, 2.08, 0.95, green, -1.1);
  box(g, 1.6, 0.04, 0.35, 0, 1.0, 0.85, mat(0x6e5236));
  box(g, 1.7, 0.28, 0.04, 0, 2.48, 0.72, mat(0xe8e2d0));
  // Racks of magazines down the front, papers in a bin
  const cols = [0xc23b2f, 0x2c4f8a, 0xe8c23a, 0xf2ece0, 0x6a3a7a, 0x2f8a5a, 0xd8602a];
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 6; i++) box(g, 0.2, 0.27, 0.01, -0.62 + i * 0.25, 0.25 + r * 0.26, 0.74 + r * 0.01, mat(cols[(i + r * 2) % cols.length]), -0.15);
  for (let i = 0; i < 5; i++) box(g, 0.3, 0.02, 0.22, -0.5 + i * 0.26, 1.03 + (i % 2) * 0.01, 0.85, mat(i % 2 ? 0xe8e4d8 : 0xdcd8cc));
  return g;
}

/** A small car, parked or driving: body, cabin, glass, wheels, lights. Length along z (front −z), 4.1 m. */
export function car(color: number): THREE.Group {
  const g = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color });
  const glass = mat(0x2a3440);
  const rubber = mat(0x161718);
  const trim = mat(0x2a2c2e);
  box(g, 1.72, 0.5, 4.1, 0, 0.55, 0, paint);
  box(g, 1.7, 0.12, 4.0, 0, 0.84, 0, paint);
  // The cabin: roof, pillars, glass all round
  box(g, 1.5, 0.06, 1.9, 0, 1.4, 0.25, paint);
  box(g, 1.52, 0.5, 0.06, 0, 1.13, -0.86, glass, -0.85);
  box(g, 1.52, 0.48, 0.06, 0, 1.13, 1.32, glass, 0.6);
  for (const s of [-1, 1]) {
    box(g, 0.04, 0.42, 1.9, s * 0.76, 1.13, 0.25, glass);
    box(g, 0.05, 0.46, 0.06, s * 0.77, 1.15, 0.28, paint);
    // Mirrors, door lines, handles
    box(g, 0.14, 0.08, 0.1, s * 0.92, 0.98, -0.62, paint);
    box(g, 0.005, 0.46, 0.004, s * 0.865, 0.62, 0.3, trim);
    box(g, 0.02, 0.025, 0.12, s * 0.87, 0.75, -0.1, trim);
    box(g, 0.02, 0.025, 0.12, s * 0.87, 0.75, 0.75, trim);
  }
  // Bumpers, grille, lights, plates
  box(g, 1.76, 0.18, 0.12, 0, 0.4, -2.08, trim);
  box(g, 1.76, 0.18, 0.12, 0, 0.4, 2.08, trim);
  box(g, 0.8, 0.16, 0.02, 0, 0.62, -2.06, trim);
  for (const s of [-1, 1]) {
    box(g, 0.32, 0.12, 0.03, s * 0.62, 0.66, -2.05, mat(0xf2f0e0));
    box(g, 0.3, 0.12, 0.03, s * 0.64, 0.68, 2.05, mat(0xa82020));
  }
  box(g, 0.5, 0.11, 0.01, 0, 0.42, -2.15, mat(0xf2f0e8));
  box(g, 0.5, 0.11, 0.01, 0, 0.42, 2.15, mat(0xe8c23a));
  // Wheels in their arches
  for (const sx of [-1, 1])
    for (const sz of [-1.32, 1.32]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.22, 14), rubber);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx * 0.78, 0.31, sz);
      g.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.23, 10), mat(0xb8bcc0));
      hub.rotation.z = Math.PI / 2;
      hub.position.set(sx * 0.78, 0.31, sz);
      g.add(hub);
    }
  return g;
}

// ------------------------------------------------------------------ across the road

const SHOPS: [string, string, string][] = [
  ['BAKERY', '#7a2a24', '#f2e6c8'],
  ['MOBILE REPAIRS', '#22344f', '#f2f2f2'],
  ['PHARMACY', '#2f6e4a', '#ffffff'],
  ['TAILOR', '#3b3b3b', '#e8c86a'],
  ['CAFÉ', '#5e3f6b', '#f2ece0'],
  ['BOOKS', '#2d4a3b', '#e8dcc0'],
  ['HARDWARE', '#e0c15a', '#1f1f1f'],
  ['SWEET CENTRE', '#c23b5a', '#fff2e0'],
  ['LAUNDERETTE', '#2c6e8a', '#ffffff'],
  ['TRAVEL', '#d8602a', '#ffffff'],
  ['FLORIST', '#4a6b3a', '#f2ece0'],
  ['BARBER', '#1f2a44', '#e8e8e8']
];
let fasciaMat: THREE.MeshLambertMaterial | null = null;
function fascia(i: number): { m: THREE.MeshLambertMaterial; v0: number; v1: number } {
  if (!fasciaMat) {
    const t = canvas(512, 768, (g) => {
      SHOPS.forEach(([name, bg, ink], k) => {
        g.fillStyle = bg;
        g.fillRect(0, k * 64, 512, 64);
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(0, k * 64, 512, 4);
        g.fillStyle = ink;
        g.font = 'bold 38px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(name, 256, k * 64 + 34);
      });
    });
    fasciaMat = new THREE.MeshLambertMaterial({ map: t });
  }
  const k = i % SHOPS.length;
  return { m: fasciaMat, v0: 1 - (k + 1) / SHOPS.length, v1: 1 - k / SHOPS.length };
}

/**
 * One shopfront across the road, `w` wide (x), its face at z = 0, front +z:
 * the signboard over it, a recessed window with its display behind, the
 * door, pilasters either side, and sometimes an awning out over the pavement
 * and goods put out under it.
 */
export function shopfront(i: number, w: number): THREE.Group {
  const g = new THREE.Group();
  const rnd = seeded(i * 71 + 5);
  const [, bg] = SHOPS[i % SHOPS.length];
  const col = new THREE.Color(bg).getHex();
  const stone = mat(0xcfc6b4);
  // Pilasters and the stall-riser under the window
  for (const s of [-1, 1]) box(g, 0.35, 3.6, 0.25, s * (w / 2 - 0.175), 1.8, 0.1, stone);
  box(g, w, 0.25, 0.3, 0, 3.75, 0.12, stone);
  const f = fascia(i);
  const sign = new THREE.Mesh(stripPlane(w - 0.7, 0.7, f.v0, f.v1), f.m);
  sign.position.set(0, 3.25, 0.2);
  g.add(sign);
  box(g, w - 0.6, 0.78, 0.1, 0, 3.25, 0.14, mat(col));
  // The window, its frame, what's in it; and the door
  const doorX = (rnd() < 0.5 ? -1 : 1) * (w / 2 - 1.0);
  const winW = w - 0.7 - 1.3;
  const winX = doorX > 0 ? -0.65 : 0.65;
  box(g, winW, 0.55, 0.2, winX, 0.275, 0.05, mat(col));
  box(g, winW, 2.2, 0.02, winX, 1.65, -0.25, mat(0x1e2830));
  const glassM = new THREE.MeshLambertMaterial({ color: 0x8aa8b8, transparent: true, opacity: 0.3, depthWrite: false });
  box(g, winW, 2.2, 0.01, winX, 1.65, 0.05, glassM);
  box(g, winW + 0.06, 0.06, 0.08, winX, 2.78, 0.06, mat(0x2a2c2e));
  box(g, winW + 0.06, 0.06, 0.08, winX, 0.57, 0.06, mat(0x2a2c2e));
  box(g, 0.05, 2.2, 0.08, winX, 1.65, 0.06, mat(0x2a2c2e));
  // The display: shelves with colour on them
  for (let r = 0; r < 3; r++) {
    box(g, winW - 0.2, 0.03, 0.3, winX, 0.9 + r * 0.55, -0.1, mat(0xe8e2d6));
    for (let k = 0; k < 6; k++) box(g, 0.18 + rnd() * 0.1, 0.18 + rnd() * 0.15, 0.15, winX - winW / 2 + 0.3 + k * (winW - 0.5) / 5, 1.0 + r * 0.55, -0.1, mat([0xc23b2f, 0xe8c23a, 0x2c6e8a, 0xf2ece0, 0x2f8a5a, col][(k + r + i) % 6]));
  }
  box(g, 1.0, 2.3, 0.05, doorX, 1.15, -0.1, mat(0x1e2830));
  box(g, 0.8, 1.5, 0.01, doorX, 1.4, -0.07, glassM);
  box(g, 1.1, 0.08, 0.1, doorX, 2.32, 0.0, mat(col));
  box(g, 0.03, 0.3, 0.03, doorX + 0.35, 1.1, -0.04, mat(0xb8bcc0));
  // Upstairs: the sills of the first-floor windows, a bracket for a hanging sign
  for (const s of [-1, 1]) box(g, 1.1, 0.06, 0.18, s * w / 4, 4.75, 0.08, stone);
  if (rnd() < 0.5) {
    box(g, 0.04, 0.04, 0.6, w / 2 - 0.2, 3.95, 0.4, mat(0x23282c));
    box(g, 0.02, 0.5, 0.5, w / 2 - 0.2, 3.65, 0.55, mat(col));
  }
  // Some put out an awning, and goods under it
  if (i % 3 !== 2) {
    const pal = [['#c23b2f', '#f2ece0'], ['#2f6e4a', '#f2ece0'], ['#2c4f8a', '#e8e2d6'], ['#e0a12a', '#3b3b3b']][i % 4];
    const a = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.6, 1.5), stripes(pal[0], pal[1]));
    a.rotation.x = -Math.PI / 2 + 0.45;
    a.position.set(0, 2.62, 0.68);
    const uv = a.geometry.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (w - 0.6) / 0.5);
    g.add(a);
    const ua = a.clone();
    ua.rotation.x += Math.PI;
    ua.rotation.z = Math.PI;
    ua.position.y -= 0.01;
    g.add(ua);
    box(g, w - 0.6, 0.22, 0.02, 0, 2.2, 1.35, a.material as THREE.Material);
    for (const s of [-1, 1]) box(g, 0.03, 0.03, 1.3, s * (w / 2 - 0.35), 2.5, 0.7, mat(0x23282c), -0.4);
    if (i % 2 === 0) {
      // A table out front, crates on it
      box(g, 1.6, 0.04, 0.6, winX, 0.8, 0.75, mat(0x6e5236));
      for (const s of [-1, 1]) box(g, 0.04, 0.8, 0.55, winX + s * 0.75, 0.4, 0.75, mat(0x3a3d40));
      for (let k = 0; k < 3; k++) {
        const kinds = ['oranges', 'apples', 'tomatoes', 'lemons', 'onions'];
        crate(g, winX - 0.5 + k * 0.5, 0.82, 0.75, 0.45, 0.4, (into, ww, dd) => FILL[kinds[(i + k) % kinds.length]](into, ww, dd, i * 5 + k), 0.15);
      }
    } else {
      // Café chairs and a table
      cyl(g, 0.35, 0.35, 0.03, winX, 0.74, 0.9, mat(0xe8e6df), 14);
      cyl(g, 0.03, 0.03, 0.72, winX, 0.37, 0.9, mat(0x23282c), 6);
      cyl(g, 0.22, 0.22, 0.02, winX, 0.01, 0.9, mat(0x23282c), 10);
      for (const s of [-1, 1]) {
        const ch = new THREE.Group();
        ch.position.set(winX + s * 0.6, 0, 0.9);
        ch.rotation.y = s * Math.PI / 2;
        g.add(ch);
        box(ch, 0.42, 0.03, 0.42, 0, 0.45, 0, mat(0x2a3138));
        box(ch, 0.42, 0.42, 0.03, 0, 0.67, 0.2, mat(0x2a3138));
        for (const lx of [-1, 1]) for (const lz of [-1, 1]) box(ch, 0.025, 0.45, 0.025, lx * 0.18, 0.225, lz * 0.18, mat(0x23282c));
      }
    }
  }
  return g;
}
