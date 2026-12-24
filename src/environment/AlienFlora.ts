import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, ridged } from './Level16Builder';
import { AIR, part, whole } from './AlienAir';

/**
 * AlienFlora — what grows, lies and drifts about on the far side: trees,
 * ferns, grass, bulbs, great glowing mushrooms, crystals, the bones of
 * something enormous; and in the air, spores, the star's beams, and the
 * drifters. Each is one geometry, so each is one draw however many there are.
 */

/** A seeded random, so each tree shape is the same every time. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function tube(curve: THREE.Curve<THREE.Vector3>, segs: number, radial: number, r: (u: number, a: number) => number): THREE.BufferGeometry {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const ring = Math.floor(i / (radial + 1));
    const a = ((i % (radial + 1)) / radial) * Math.PI * 2;
    const u = ring / segs;
    curve.getPointAt(Math.min(1, u), c);
    v.fromBufferAttribute(p, i).sub(c).multiplyScalar(r(u, a));
    p.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** A lumpy round puff of foliage, smooth-shaded. */
export function puff(r: number, detail: number, seed: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + fbm(v.x * 1.6 + seed, v.z * 1.6 + v.y * 0.9) * 0.45 + ridged(v.x * 3 + seed, v.y * 3 + v.z) * 0.12;
    v.multiplyScalar(k);
    v.y *= 0.82;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const WOOD = 0x6a5c6c;
const FRUIT = [0x5af0ff, 0xff62d0, 0xffc45a, 0x8cff8a];

/**
 * One tree shape (v picks which): a trunk that flares at the root and
 * twists as it rises; roots spreading into the ground; branches up and out
 * of its upper half; a cluster of foliage at each branch end and on top,
 * dark underneath and bright where the light gets at it; vines hanging from
 * under the crowns with glowing fruit on their ends; shelves of fungus up
 * the trunk. And a far version: the trunk, and a few plain crowns.
 */
export function buildTree(v: number): { near: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const R = rng(1013 + v * 7919);
  const H = 3.4 + v * 0.45;
  const lean = new THREE.Vector3((R() - 0.5) * 0.8, 0, (R() - 0.5) * 0.8);
  const trunkPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 5; i++) {
    const u = i / 5;
    trunkPts.push(new THREE.Vector3(lean.x * u * u + Math.sin(u * 4 + v) * 0.15, -0.4 + u * H, lean.z * u * u + Math.cos(u * 3 + v) * 0.15));
  }
  const trunkC = new THREE.CatmullRomCurve3(trunkPts);
  const trunkR = (u: number, a: number): number => (0.34 * (1 - u * 0.62) + 0.22 * Math.pow(Math.max(0, 1 - u * 5), 2)) * (1 + 0.1 * Math.sin(a * 5 + u * 9) + 0.04 * Math.sin(a * 11 - u * 14));
  const near: THREE.BufferGeometry[] = [];
  const far: THREE.BufferGeometry[] = [];
  const wood = (g: THREE.BufferGeometry, to = near): void => void to.push(part(g, WOOD, 0, 1));
  wood(tube(trunkC, 22, 14, trunkR));
  wood(tube(trunkC, 6, 7, trunkR), far);
  // Roots
  const nRoots = 5 + Math.floor(R() * 2);
  for (let k = 0; k < nRoots; k++) {
    const a = (k / nRoots) * Math.PI * 2 + R() * 0.6;
    const l = 0.9 + R() * 0.8;
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.35, 0),
      new THREE.Vector3(Math.cos(a) * l * 0.45, 0.14, Math.sin(a) * l * 0.45),
      new THREE.Vector3(Math.cos(a + 0.3) * l * 0.8, 0.02, Math.sin(a + 0.3) * l * 0.8),
      new THREE.Vector3(Math.cos(a) * l * 1.1, -0.25, Math.sin(a) * l * 1.1)
    ]);
    wood(tube(c, 9, 6, (u) => 0.13 * (1 - u * 0.8)));
  }
  // Shelves of fungus up one side of the trunk
  const shelfA = R() * 6.28;
  for (let k = 0; k < 4; k++) {
    const u = 0.22 + k * 0.1;
    const at = trunkC.getPointAt(u);
    const a = shelfA + (R() - 0.5) * 1.2;
    const r = 0.16 - k * 0.018;
    const g = new THREE.SphereGeometry(r, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1, 0.4, 1);
    g.translate(at.x + Math.cos(a) * (trunkR(u, a) + r * 0.25), at.y, at.z + Math.sin(a) * (trunkR(u, a) + r * 0.25));
    near.push(part(g, 0x3fd8e8, (p) => (p.y - at.y < r * 0.16 ? 0.7 : 0.08), 2));
  }
  // Branches, and where each ends
  const tips: { p: THREE.Vector3; s: number }[] = [{ p: trunkC.getPointAt(1).clone().add(new THREE.Vector3(0, 0.5, 0)), s: 1.25 }];
  const nB = 4 + Math.floor(R() * 3);
  for (let k = 0; k < nB; k++) {
    const u = 0.45 + R() * 0.45;
    const base = trunkC.getPointAt(u);
    const a = (k / nB) * Math.PI * 2 + R() * 0.8;
    const l = 1.3 + R() * 1.1;
    const up = 0.55 + R() * 0.45;
    const mid = base.clone().add(new THREE.Vector3(Math.cos(a) * l * 0.5, l * up * 0.35, Math.sin(a) * l * 0.5));
    const end = base.clone().add(new THREE.Vector3(Math.cos(a) * l, l * up, Math.sin(a) * l));
    const c = new THREE.CatmullRomCurve3([base, mid, end]);
    const r0 = trunkR(u, 0) * 0.45;
    wood(tube(c, 9, 7, (t) => r0 * (1 - t * 0.7)));
    wood(tube(c, 3, 4, (t) => r0 * (1 - t * 0.7)), far);
    tips.push({ p: end, s: 0.75 + R() * 0.35 });
    // A twig or two off it
    if (R() < 0.7) {
      const tb = c.getPointAt(0.6);
      const ta = a + (R() < 0.5 ? 0.9 : -0.9);
      const te = tb.clone().add(new THREE.Vector3(Math.cos(ta) * 0.7, 0.5, Math.sin(ta) * 0.7));
      wood(tube(new THREE.CatmullRomCurve3([tb, tb.clone().lerp(te, 0.5).add(new THREE.Vector3(0, 0.1, 0)), te]), 5, 5, (t) => r0 * 0.5 * (1 - t * 0.7)));
      tips.push({ p: te, s: 0.55 });
    }
  }
  // Foliage: a cluster of puffs at each tip, shaded into its own underside and middle
  let top = -Infinity;
  let bottom = Infinity;
  for (const t of tips) {
    top = Math.max(top, t.p.y + t.s);
    bottom = Math.min(bottom, t.p.y - t.s);
  }
  const shade = (cy: number, r: number) => (p: THREE.Vector3, c: THREE.Color): void => {
    const own = Math.max(0, Math.min(1, (p.y - cy) / (r * 1.6) + 0.5));
    const all = Math.max(0, Math.min(1, (p.y - bottom) / (top - bottom)));
    c.setScalar(0.24 + own * 0.5 + all * 0.36);
  };
  tips.forEach((t, i) => {
    const n = t.s > 1 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + R();
      const off = new THREE.Vector3(Math.cos(a) * 0.5 * t.s, (R() - 0.3) * 0.4 * t.s, Math.sin(a) * 0.5 * t.s);
      const r = (0.85 + R() * 0.35) * t.s;
      const g = puff(r, 3, i * 13 + k);
      g.translate(t.p.x + off.x, t.p.y + off.y, t.p.z + off.z);
      const sh = shade(t.p.y + off.y, r);
      near.push(part(g, sh));
      // Leaves standing off it, so its edge is leaves and not a ball's
      near.push(part(leaves(new THREE.Vector3(t.p.x + off.x, t.p.y + off.y, t.p.z + off.z), r, Math.round(56 * r), R), (p, c) => {
        sh(p, c);
        c.multiplyScalar(1.12);
      }));
    }
    const f = puff(1.15 * t.s, 1, i * 7);
    f.translate(t.p.x, t.p.y, t.p.z);
    far.push(part(f, shade(t.p.y, 1.15 * t.s)));
    far.push(part(leaves(t.p, 1.2 * t.s, Math.round(20 * t.s), R, 1.7), shade(t.p.y, 1.15 * t.s)));
    // Vines hanging from under it, a glowing fruit on the end of each
    if (i > 0 && R() < 0.62)
      for (let k = 0; k < (R() < 0.4 ? 2 : 1); k++) {
        const s = t.p.clone().add(new THREE.Vector3((R() - 0.5) * 0.9, -0.4 * t.s, (R() - 0.5) * 0.9));
        const len = 0.9 + R() * 1.6;
        const e = s.clone().add(new THREE.Vector3((R() - 0.5) * 0.3, -len, (R() - 0.5) * 0.3));
        const c = new THREE.CatmullRomCurve3([s, s.clone().add(new THREE.Vector3((R() - 0.5) * 0.2, -len * 0.5, (R() - 0.5) * 0.2)), e]);
        near.push(part(tube(c, 6, 3, (u) => 0.022 * (1 - u * 0.5)), 0x4a3450, 0, 2));
        const b = new THREE.SphereGeometry(0.055 + R() * 0.03, 7, 6);
        b.scale(1, 1.4, 1);
        b.translate(e.x, e.y - 0.05, e.z);
        near.push(part(b, FRUIT[(v + k) % 4], 1.1, 2));
        const bf = new THREE.OctahedronGeometry(0.045, 0);
        bf.scale(1, 1.4, 1);
        bf.translate(e.x, e.y - 0.05, e.z);
        far.push(part(bf, FRUIT[(v + k) % 4], 1.1, 2));
      }
  });
  return { near: whole(near), far: whole(far) };
}

/** `n` pointed leaves over a puff's surface, out and drooping: two triangles each. */
function leaves(at: THREE.Vector3, r: number, n: number, R: () => number, big = 1): THREE.BufferGeometry {
  const pos = new Float32Array(n * 18);
  const nrm = new Float32Array(n * 18);
  const out = new THREE.Vector3();
  const along = new THREE.Vector3();
  const side = new THREE.Vector3();
  const base = new THREE.Vector3();
  const q = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < n; i++) {
    const y = R() * 1.75 - 0.85;
    const a = R() * 6.28;
    const h = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
    out.set(Math.cos(a) * h, y, Math.sin(a) * h).normalize();
    side.set(-Math.sin(a), 0, Math.cos(a)).applyAxisAngle(out, (R() - 0.5) * 1.6);
    along.copy(out).multiplyScalar(0.75).addScaledVector(new THREE.Vector3(0, -1, 0), 0.35 + R() * 0.5).normalize();
    base.copy(out).multiplyScalar(r * 0.93).setY(out.y * r * 0.78).add(at);
    const L = big * (0.17 + R() * 0.15) * Math.min(1.1, r + 0.2);
    const w = L * 0.17;
    q[0].copy(base);
    q[1].copy(base).addScaledVector(along, L * 0.45).addScaledVector(side, w);
    q[2].copy(base).addScaledVector(along, L);
    q[3].copy(base).addScaledVector(along, L * 0.45).addScaledVector(side, -w);
    [0, 1, 2, 0, 2, 3].forEach((k, j) => {
      q[k].toArray(pos, (i * 6 + j) * 3);
      out.toArray(nrm, (i * 6 + j) * 3);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

/** A frond-bush: arching fern fronds out from the middle, drooping at their tips. */
export function fernGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const n = 9;
  for (let k = 0; k < n; k++) {
    const L = 0.9 + (k % 3) * 0.2;
    const g = new THREE.PlaneGeometry(0.36, L, 2, 7);
    g.translate(0, L / 2, 0);
    const a = (k / n) * Math.PI * 2 + (k % 2) * 0.3;
    const rise = 0.5 + (k % 2) * 0.25;
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const w = p.getX(i);
      const t = p.getY(i) / L;
      const o = t * L * 0.8;
      const h = L * rise * Math.sin(t * Math.PI * 0.72);
      // Folded a little along its rib
      const cup = Math.abs(w) * 0.35;
      p.setXYZ(i, Math.cos(a) * o - Math.sin(a) * w, h + cup, Math.sin(a) * o + Math.cos(a) * w);
    }
    g.computeVertexNormals();
    // Dark where they come out of the ground, bright at the tips
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) c.fill(0.35 + 0.75 * Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) / 0.7), i * 3, i * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/** A low mound of leafy growth. */
export function moundGeometry(): THREE.BufferGeometry {
  const g = puff(0.75, 2, 3.3);
  g.scale(1, 0.75, 1);
  g.translate(0, 0.28, 0);
  return whole([part(g, (p, c) => void c.setScalar(0.3 + Math.max(0, Math.min(1, p.y / 0.85)) * 0.75))]);
}

/** A tuft of spiky grass: thin blades fanning out and up, bending over, a few with a bead of light at the tip. */
export function tuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 16; k++) {
    const L = 0.38 + ((k * 37) % 10) * 0.04;
    const g = new THREE.PlaneGeometry(0.036, L, 1, 3);
    g.translate(0, L / 2, 0);
    const a = k * 2.4;
    const bend = 0.25 + (k % 4) * 0.1;
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const w = p.getX(i) * (1 - (p.getY(i) / L) * 0.92);
      const t = p.getY(i) / L;
      const o = 0.04 + t * t * L * bend;
      p.setXYZ(i, Math.cos(a) * o - Math.sin(a) * w, t * L * (1 - bend * 0.3 * t), Math.sin(a) * o + Math.cos(a) * w);
    }
    g.computeVertexNormals();
    parts.push(part(g, (q, c) => void c.setScalar(0.25 + Math.min(1, q.y / 0.5) * 0.85), (q) => (k % 5 === 0 && q.y > L * 0.75 ? 1.4 : 0)));
  }
  return whole(parts);
}

/** A glowing bulb on a curved stalk, two smaller ones beside it, a leaf or two at the foot. */
export function bulbStalk(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [dx, dz, h, r] of [[0, 0, 0.95, 0.11], [0.12, 0.06, 0.6, 0.07], [-0.08, 0.1, 0.45, 0.06]]) {
    const top = new THREE.Vector3(dx + 0.1, h, dz);
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(dx, 0, dz), new THREE.Vector3(dx - 0.05, h * 0.5, dz), top]);
    parts.push(part(tube(c, 7, 5, (u) => 0.02 * (1 - u * 0.4)), 0x405048, (p) => Math.pow(p.y / h, 4) * 0.5));
    const b = new THREE.SphereGeometry(r, 12, 9);
    b.scale(1, 1.3, 1);
    b.translate(top.x, top.y + r * 0.9, top.z);
    parts.push(part(b, 0xffffff, (p) => 0.42 + ((p.y - top.y) / r) * 0.16));
  }
  return whole(parts);
}

/** Reeds for the water's edge: tall stalks, a glowing head on each, long leaves. */
export function reedGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const R = rng(77);
  for (let k = 0; k < 7; k++) {
    const a = R() * 6.28;
    const r = 0.08 + R() * 0.3;
    const h = 1.1 + R() * 1.1;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const top = new THREE.Vector3(x * 1.9, h, z * 1.9);
    parts.push(part(tube(new THREE.CatmullRomCurve3([new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x * 1.2, h * 0.5, z * 1.2), top]), 5, 4, (u) => 0.016 * (1 - u * 0.4)), 0x4a6a4c));
    if (k < 5) {
      const b = new THREE.CapsuleGeometry(0.02, 0.15, 3, 7);
      b.translate(top.x, top.y + 0.05, top.z);
      parts.push(part(b, 0xffffff, (p) => 0.18 + ((p.y - top.y) / 0.1) * 0.12));
    }
    const leaf = new THREE.PlaneGeometry(0.045, h * 0.8, 1, 4);
    leaf.translate(0, h * 0.4, 0);
    const p = leaf.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / (h * 0.8);
      const o = r + t * t * 0.5;
      const w = p.getX(i) * (1 - t * 0.9);
      p.setXYZ(i, Math.cos(a + 1) * o - Math.sin(a + 1) * w, p.getY(i), Math.sin(a + 1) * o + Math.cos(a + 1) * w);
    }
    leaf.computeVertexNormals();
    parts.push(part(leaf, 0x4f7a58));
  }
  return whole(parts);
}

/**
 * A mushroom taller than he is (v picks which): a stem swollen at the foot
 * with a torn skirt round it, a broad cap curling under at its rim, warts on
 * top, and underneath the gills, lit from inside. Two small ones at its foot.
 */
export function giantMushroom(v: number): { geo: THREE.BufferGeometry; h: number; r: number; stem: number; kids: { x: number; z: number; h: number; r: number }[] } {
  const R = rng(401 + v * 97);
  const H = [3.4, 5.2, 2.3][v % 3];
  const W = [1.75, 2.3, 1.45][v % 3];
  const parts: THREE.BufferGeometry[] = [];
  const one = (x: number, z: number, h: number, w: number, lean: number, near: boolean): void => {
    const top = new THREE.Vector3(x + lean, h, z + lean * 0.4);
    const stemC = new THREE.CatmullRomCurve3([new THREE.Vector3(x, -0.3, z), new THREE.Vector3(x + lean * 0.1, h * 0.35, z), new THREE.Vector3(x + lean * 0.65, h * 0.75, z + lean * 0.2), top]);
    const sr = w * 0.13;
    parts.push(
      part(
        tube(stemC, near ? 20 : 6, near ? 22 : 6, (u, a) => sr * (1.5 - u * 0.75 + Math.pow(1 - u, 6) * 1.1) * (1 + (near ? Math.sin(a * 7 + u * 2) * 0.05 + Math.sin(a * 11 - u * 3) * 0.035 : 0) + Math.sin(u * 23) * 0.02)),
        (p, c) => void c.setRGB(0.62, 0.56, 0.66).multiplyScalar((0.3 + 0.55 * Math.max(0, Math.min(1, p.y / h))) * (1 + fbm(Math.atan2(p.z - z, p.x - x) * 2.6, p.y * 0.5 + v) * 0.8)),
        (p) => Math.pow(Math.max(0, p.y / h), 5) * 0.35
      )
    );
    if (near) {
      // The skirt
      const sk = new THREE.CylinderGeometry(sr * 0.9, sr * 2.1, h * 0.12, 16, 2, true);
      const sp = sk.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sp.count; i++) if (sp.getY(i) < 0) sp.setY(i, sp.getY(i) - ((i * 7) % 5) * 0.02 * w);
      const at = stemC.getPointAt(0.72);
      sk.translate(at.x, at.y, at.z);
      parts.push(part(sk, 0xb0a0b8, 0.12));
    }
    // The cap: over the top and round the rim, then back underneath to the stem
    const segs = near ? 36 : 12;
    const over: THREE.Vector2[] = [];
    for (let i = 0; i <= 9; i++) {
      const t = (i / 9) * Math.PI * 0.56;
      over.push(new THREE.Vector2(Math.max(0.001, Math.sin(t) * w), Math.cos(t) * w * 0.52));
    }
    const under = [over[9].clone(), new THREE.Vector2(w * 0.93, over[9].y - w * 0.05), new THREE.Vector2(w * 0.72, w * 0.0), new THREE.Vector2(w * 0.45, w * 0.045), new THREE.Vector2(w * 0.24, w * 0.02), new THREE.Vector2(sr * 0.6, w * -0.03)];
    const wave = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const r = Math.hypot(p.getX(i), p.getZ(i)) / w;
        const k = 1 + (Math.sin(a * 5 + v) * 0.04 + Math.sin(a * 9 + 2) * 0.02) * r;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) + Math.sin(a * 3 + v * 2) * 0.06 * w * r * r, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      g.rotateZ(-lean * 0.12);
      g.translate(top.x, top.y - w * 0.04, top.z);
      return g;
    };
    parts.push(
      part(
        wave(new THREE.LatheGeometry(over, segs)),
        (p, c) => {
          const r = Math.hypot(p.x - top.x, p.z - top.z) / w;
          c.setRGB(0.9, 0.9, 0.95).multiplyScalar(0.2 + (1 - r) * 0.3 + Math.max(0, fbm((p.x * 3.1) / w + 9, (p.z * 3.1) / w + v)) * 0.6 + Math.pow(r, 6) * 0.3);
        },
        (p) => 0.03 + 0.42 * Math.pow(Math.min(1, Math.hypot(p.x - top.x, p.z - top.z) / w), 9) + 0.2 * Math.max(0, fbm((p.x * 3.1) / w + 9, (p.z * 3.1) / w + v))
      )
    );
    // Underneath: gills, every other line of it let down, bright in the folds and dark along their edges
    const gn = near ? 88 : 20;
    const gill = new THREE.LatheGeometry(under, gn);
    const gp = gill.getAttribute('position') as THREE.BufferAttribute;
    const low = new Float32Array(gp.count);
    const col = under.length;
    for (let i = 0; i < gp.count; i++) {
      const c = Math.floor(i / col);
      const at = i % col;
      if (c % 2 && c < gn && at > 0 && at < col - 1) {
        gp.setY(i, gp.getY(i) - w * (at === 1 ? 0.012 : 0.055));
        low[i] = 1;
      }
    }
    wave(gill);
    // (part() goes corner by corner: which are the let-down ones, in its order)
    const ix = gill.getIndex()!;
    let a = 0;
    let b = 0;
    parts.push(
      part(
        gill,
        (_p, c) => void c.setScalar(low[ix.getX(a++)] ? 0.5 : 0.95),
        (p) => (low[ix.getX(b++)] ? 0.1 : 0.24 + 0.5 * (1 - Math.hypot(p.x - top.x, p.z - top.z) / w))
      )
    );
    // Warts on the cap
    if (near)
      for (let k = 0; k < 17; k++) {
        const t = 0.12 + Math.sqrt(R()) * 1.25;
        const an = R() * 6.28;
        const r = w * (0.035 + R() * 0.05);
        const g = new THREE.IcosahedronGeometry(r, 1);
        g.scale(1, 0.45, 1);
        g.rotateZ(-Math.sin(t) * 0.8);
        g.rotateY(-an);
        g.translate(Math.cos(an) * Math.sin(t) * w * 0.97, Math.cos(t) * w * 0.52, Math.sin(an) * Math.sin(t) * w * 0.97);
        parts.push(part(wave(g), 0xffffff, 0.4));
      }
  };
  one(0, 0, H, W, 0.35 - v * 0.2, true);
  // (the little ones at its foot, and where they are: he can't walk through those either)
  const kids: { x: number; z: number; h: number; r: number }[] = [];
  for (let k = 0; k < 2; k++) {
    const a = R() * 6.28;
    const h = H * (0.2 + R() * 0.14);
    const w = W * (0.22 + R() * 0.1);
    kids.push({ x: Math.cos(a) * W * 0.62, z: Math.sin(a) * W * 0.62, h, r: w * 0.55 });
    one(kids[k].x, kids[k].z, h, w, 0.1, false);
  }
  return { geo: whole(parts), h: H, r: W, stem: W * 0.28, kids };
}

/** Crystals out of the rock: a clump of six-sided blades leaning every way, brighter to the tip. */
export function crystalCluster(v: number): THREE.BufferGeometry {
  const R = rng(31 + v * 53);
  const parts: THREE.BufferGeometry[] = [];
  const n = 8 + v * 2;
  for (let k = 0; k < n; k++) {
    const main = k === 0;
    const h = main ? 1.9 : 0.5 + R() * 1.0;
    const r = main ? 0.2 : 0.07 + R() * 0.09;
    const g = new THREE.CylinderGeometry(r * 0.86, r, h, 6, 1);
    const tip = new THREE.ConeGeometry(r * 0.86, r * (1.6 + R()), 6, 1);
    tip.translate(0, h / 2 + (tip.parameters.height as number) / 2, 0);
    for (const x of [g, tip]) x.translate(0, h / 2 - 0.15, 0);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(main ? 0.12 : (R() - 0.5) * 1.5, R() * 3, main ? -0.1 : (R() - 0.5) * 1.5));
    const off = new THREE.Vector3((R() - 0.5) * (main ? 0 : 0.5), 0, (R() - 0.5) * (main ? 0 : 0.5));
    for (const x of [g, tip]) {
      const y = x.toNonIndexed();
      y.computeVertexNormals();
      const full = h + r * 2;
      const local = y.getAttribute('position').clone() as THREE.BufferAttribute;
      let i = 0;
      const lum = (): number => 0.06 + 0.42 * Math.pow(Math.max(0, local.getY(i++) / full), 1.4);
      y.applyQuaternion(q);
      y.translate(off.x, off.y, off.z);
      parts.push(part(y, 0xffffff, lum));
    }
  }
  return whole(parts);
}

/** Shelf fungus for a rock face: broad half-rounds one over another, out along +z, lit from underneath. */
export function shelves(): THREE.BufferGeometry {
  const R = rng(613);
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, y, r, d] of [[-0.35, -0.85, 0.62, 0.8], [0.3, -0.42, 1.0, 1], [-0.45, 0.02, 0.78, 0.85], [0.2, 0.42, 0.55, 0.75], [-0.2, 0.78, 0.36, 0.7]]) {
    // Each a thick half-round: humped on top and ringed with its years, its edge rolled over, pale pores beneath
    const prof = [
      [0.001, 0.2],
      [0.35, 0.19],
      [0.62, 0.13],
      [0.84, 0.05],
      [0.97, -0.03],
      [1.0, -0.09],
      [0.95, -0.14],
      [0.7, -0.13],
      [0.4, -0.2],
      [0.12, -0.34]
    ].map(([a, b]) => new THREE.Vector2(a * r, b * r));
    const g = new THREE.LatheGeometry(prof, 22, -Math.PI * 0.62, Math.PI * 1.24);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getX(i), p.getZ(i));
      const w = 1 + Math.sin(a * 5 + r * 9) * 0.06 + Math.sin(a * 11 + x * 7) * 0.025;
      p.setXYZ(i, p.getX(i) * w * 1.1, p.getY(i) + Math.sin(a * 3 + y * 5) * 0.05 * r, p.getZ(i) * w * d);
    }
    g.computeVertexNormals();
    g.rotateX((R() - 0.5) * 0.2);
    g.translate(x, y, 0);
    const from = (q: THREE.Vector3): number => Math.hypot((q.x - x) / 1.1, q.z / d) / r;
    parts.push(
      part(
        g,
        (q, c) => {
          const u = from(q);
          const under = q.y < y - 0.06 * r;
          c.setScalar(under ? 0.75 : 0.16 + 0.2 * Math.max(0, Math.sin(u * 22)) + 0.6 * Math.pow(Math.min(1, u), 5));
        },
        (q) => (q.y < y - 0.06 * r ? 0.42 : from(q) > 0.9 ? 0.3 : 0.015)
      )
    );
  }
  return whole(parts);
}

/** Roots hanging down a rock face: a curtain of them, some with a bead of light at the end. Down from the origin. */
export function hangingRoots(): THREE.BufferGeometry {
  const R = rng(827);
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 11; k++) {
    const x = (k - 5) * 0.34 + (R() - 0.5) * 0.3;
    const len = 2.2 + R() * 4.2;
    const z = 0.1 + R() * 0.35;
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 0.3, -0.2), new THREE.Vector3(x + (R() - 0.5) * 0.3, -len * 0.3, z + 0.12), new THREE.Vector3(x + (R() - 0.5) * 0.5, -len * 0.7, z), new THREE.Vector3(x + (R() - 0.5) * 0.4, -len, z + 0.05)]);
    parts.push(part(tube(c, 8, 4, (u) => 0.036 * (1 - u * 0.75)), 0x9a8a98, 0.015));
    if (k % 3 === 0) {
      const e = c.getPointAt(1);
      const b = new THREE.SphereGeometry(0.075, 7, 6);
      b.scale(1, 1.5, 1);
      b.translate(e.x, e.y - 0.06, e.z);
      parts.push(part(b, 0xffffff, 1));
    }
  }
  return whole(parts);
}

/**
 * The bones of something enormous, long dead: a spine along the ground, a
 * cage of ribs arching over the way he walks, a skull half sunk at one end.
 * Along −z from the origin. `feet`: where the ribs stand, to be walked round.
 */
export function leviathan(ground: (x: number, z: number) => number): { geo: THREE.BufferGeometry; feet: { x: number; z: number; r: number; h: number }[]; length: number } {
  const R = rng(9001);
  const parts: THREE.BufferGeometry[] = [];
  const feet: { x: number; z: number; r: number; h: number }[] = [];
  const bone = (p: THREE.Vector3, c: THREE.Color): void => {
    const n = fbm(p.x * 0.9 + 4, p.z * 0.9 + p.y * 0.6);
    c.setRGB(0.66, 0.61, 0.5).multiplyScalar(0.75 + n * 0.5);
    // Grown over, near the ground
    const g = p.y - ground(p.x, p.z);
    c.lerp(new THREE.Color(0.1, 0.24, 0.22), Math.max(0, Math.min(0.75, 0.75 - g * 0.6 + n)));
  };
  const N = 9;
  const L = 17;
  const arch = (k: number): { h: number; w: number } => {
    const u = k / (N - 1);
    const b = Math.sin((0.18 + u * 0.72) * Math.PI);
    return { h: 2.4 + b * 3.4, w: 1.8 + b * 2.9 };
  };
  const spine: THREE.Vector3[] = [];
  for (let k = 0; k < N; k++) {
    const z = -(k / (N - 1)) * L;
    const { h, w } = arch(k);
    const y0 = ground(0, z);
    const topP = new THREE.Vector3(Math.sin(k * 0.6) * 0.3, y0 + h, z);
    spine.push(topP);
    for (const s of [-1, 1]) {
      const broken = (k === 2 && s > 0) || (k === 6 && s < 0);
      const fx = s * w * 0.92;
      const fz = z + 0.5 + (R() - 0.5) * 0.5;
      const pts = [
        topP.clone(),
        new THREE.Vector3(s * w * 0.62, y0 + h * 0.98, z + 0.1),
        new THREE.Vector3(s * w * 1.12, y0 + h * 0.6, z + 0.3),
        new THREE.Vector3(fx, ground(fx, fz) - 0.4, fz)
      ];
      const c = new THREE.CatmullRomCurve3(pts);
      const end = broken ? 0.48 : 1;
      const piece = broken ? new THREE.CatmullRomCurve3([0, 0.16, 0.32, 0.48].map((t) => c.getPointAt(t))) : c;
      parts.push(part(tube(piece, 20, 8, (u, a) => (0.22 - 0.1 * u * end) * (1 + 0.28 * Math.cos(a * 2)) * (broken && u > 0.94 ? 0.5 : 1)), bone));
      if (!broken) feet.push({ x: fx, z: fz, r: 0.22, h: 2.4 });
      else {
        // The rest of it, on the ground
        const bx = s * (w + 0.9);
        const l = new THREE.CatmullRomCurve3([0, 0.5, 1].map((t) => new THREE.Vector3(bx + Math.sin(t * 3) * 0.35 * s, ground(bx, z - 1 + t * 2.4) + 0.12, z - 1 + t * 2.4)));
        parts.push(part(tube(l, 10, 8, (u) => 0.15 * (1 - u * 0.4)), bone));
      }
    }
  }
  // The spine over the top: a knuckle and a spur at each rib and between
  const sc = new THREE.CatmullRomCurve3(spine);
  for (let k = 0; k <= 26; k++) {
    const p = sc.getPointAt(k / 26);
    const g = new THREE.CylinderGeometry(0.24, 0.27, 0.5, 9, 1);
    g.rotateX(Math.PI / 2);
    g.translate(p.x, p.y + 0.05, p.z);
    parts.push(part(g, bone));
    const sp = new THREE.ConeGeometry(0.12, 0.65 + Math.sin((k / 26) * Math.PI) * 0.55, 5, 1);
    sp.rotateX(0.35);
    sp.translate(p.x, p.y + 0.5, p.z + 0.1);
    parts.push(part(sp, bone));
  }
  // The skull, half sunk past the near end: a domed back to it, a long snout, horns swept back, and something still alight in the sockets
  {
    const z = 3.6;
    const y = ground(1.2, z);
    const pose = new THREE.Matrix4().compose(new THREE.Vector3(1.2, y + 0.62, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0.42, 0.16)), new THREE.Vector3(1.25, 1.25, 1.25));
    const add = (g: THREE.BufferGeometry, c: number | ((p: THREE.Vector3, c: THREE.Color) => void) = bone, lum = 0): void => void parts.push(part(g.applyMatrix4(pose), c, lum));
    const sculpt = (g: THREE.BufferGeometry, f: (v: THREE.Vector3) => void): THREE.BufferGeometry => {
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      const m = mergeVertices(g, 1e-3);
      const p = m.getAttribute('position') as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        f(v);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      m.computeVertexNormals();
      return m;
    };
    const eyes = [-1, 1].map((s) => new THREE.Vector3(s * 0.66, 0.2, 0.62));
    // Skull and upper jaw in one: a ball drawn out into a snout, flat along the top, pinched behind the cheeks, the sockets pressed into it
    add(
      sculpt(new THREE.IcosahedronGeometry(1, 14), (v) => {
        const f = Math.max(0, v.z);
        const n = Math.pow(f, 1.25);
        const wide = 1 - 0.58 * Math.min(1, n * 1.05) + 0.12 * Math.exp(-Math.pow((v.z - 0.18) * 4, 2));
        const tall = 0.84 - 0.36 * Math.min(1, n * 1.1);
        v.set(v.x * wide, v.y * tall - n * 0.16, v.z > 0 ? v.z * (1 + n * 1.55) : v.z * 0.95);
        // A crest down the middle, brows over the eyes
        v.y += 0.13 * Math.exp(-Math.pow(v.x * 6, 2)) * Math.max(0, v.y) * (v.z < 1.2 ? 1 : 0.2);
        for (const s of [-1, 1]) v.y += 0.16 * Math.exp(-(Math.pow((v.x - s * 0.5) * 3.4, 2) + Math.pow((v.z - 0.62) * 3, 2))) * (v.y > 0 ? 1 : 0);
        for (const e of eyes) {
          const d = v.distanceTo(e);
          if (d < 0.36) v.addScaledVector(new THREE.Vector3(-e.x, -0.05, -0.18).normalize(), (0.36 - d) * 1.25);
        }
        // The nostrils
        for (const s of [-1, 1]) {
          const d = Math.hypot(v.x - s * 0.15, (v.z - 2.12) * 0.6);
          if (d < 0.13 && v.y > -0.1) v.y -= (0.13 - d) * 1.6;
        }
        v.multiplyScalar(1 + fbm(v.x * 2.4 + 7, v.z * 2.4 + v.y * 2) * 0.05);
      }),
      (q, c) => {
        bone(q, c);
        const l = q.clone().applyMatrix4(new THREE.Matrix4().copy(pose).invert());
        let k = 1;
        for (const e of eyes) k = Math.min(k, Math.max(0, (l.distanceTo(e) - 0.16) / 0.2));
        c.multiplyScalar(0.06 + 0.94 * Math.min(1, k));
      }
    );
    for (const e of eyes) {
      const g = new THREE.SphereGeometry(0.1, 9, 7);
      g.translate(e.x * 0.72, e.y - 0.02, e.z - 0.08);
      add(g, 0x48e8ff, 1.1);
    }
    for (const s of [-1, 1]) {
      // Horns: out from behind the brow, back, and up at the ends
      const h = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.5, 0.42, -0.1), new THREE.Vector3(s * 1.05, 0.75, -0.55), new THREE.Vector3(s * 1.5, 0.8, -1.35), new THREE.Vector3(s * 1.45, 1.25, -2.15)]);
      add(tube(h, 24, 9, (u) => (0.24 * (1 - u) + 0.02) * (1 + 0.1 * Math.max(0, Math.sin(u * 70)))));
      const h2 = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.75, 0.05, -0.2), new THREE.Vector3(s * 1.2, 0, -0.55), new THREE.Vector3(s * 1.35, 0.2, -1.0)]);
      add(tube(h2, 12, 7, (u) => 0.13 * (1 - u) + 0.012));
      // The cheek's arch, from the jaw's hinge to under the eye
      add(tube(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.72, -0.12, -0.35), new THREE.Vector3(s * 1.0, -0.18, 0.15), new THREE.Vector3(s * 0.66, -0.16, 0.85)]), 12, 7, () => 0.085));
      // The lower jaw, dropped open and gone into the ground at its tip
      add(tube(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.7, -0.1, -0.4), new THREE.Vector3(s * 0.68, -0.52, 0.05), new THREE.Vector3(s * 0.46, -0.62, 1.1), new THREE.Vector3(s * 0.12, -0.6, 2.1)]), 18, 8, (u) => 0.15 - u * 0.05));
      for (let k = 0; k < 9; k++) {
        const t = k / 8;
        const big = k === 6 ? 2 : k % 2 ? 1 : 0.72;
        const zz = 0.75 + t * 1.55;
        const xx = s * (0.5 - t * 0.27);
        const c = new THREE.ConeGeometry(0.052 * (0.8 + big * 0.35), 0.24 * big, 6);
        c.rotateX(Math.PI);
        c.translate(xx, -0.34 - t * 0.05 - 0.1 * big, zz);
        add(c, 0xb8ac8c);
        const d = new THREE.ConeGeometry(0.05, 0.2 + (k % 3) * 0.05, 6);
        d.translate(s * (0.5 - t * 0.33), -0.44 + (k % 3) * 0.02, zz - 0.1);
        add(d, 0xa89c7c);
      }
    }
    feet.push({ x: 1.2, z, r: 1.35, h: 1.7 }, { x: 1.9, z: z + 1.6, r: 0.85, h: 1.1 }, { x: 2.3, z: z + 2.5, r: 0.5, h: 0.8 });
  }
  return { geo: whole(parts), feet, length: L };
}

// ================================================================ in the air

const VNOISE = `
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }`;

/** Specks of light adrift all round him, wherever he goes: the same few hundred, wrapped about the camera. `dust`: dark, but for where his lamp's on them. */
export function spores(n: number, box: number, tall: number, colors: number[], bright = 1, dust = false): THREE.Points {
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    pos.set([Math.random() * box, Math.random() * tall, Math.random() * box], i * 3);
    c.set(colors[Math.floor(Math.random() * colors.length)]).toArray(col, i * 3);
    seed[i] = Math.random() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uAirT: AIR.uAirT, uBeamDir: AIR.uBeamDir, uBeamC: AIR.uBeamC, uBox: { value: new THREE.Vector3(box, tall, box) }, uScale: { value: 1 }, uBright: { value: bright } },
    vertexShader: `
      attribute vec3 color; attribute float seed;
      uniform float uAirT; uniform vec3 uBox; uniform float uScale; uniform float uBright; uniform vec3 uBeamDir; uniform vec3 uBeamC; varying vec3 vC;
      void main(){
        vec3 p = position + vec3(uAirT * 0.35 + sin(uAirT * 0.4 + seed) * 1.2, uAirT * 0.12 + sin(uAirT * 0.7 + seed * 1.7) * 0.5, cos(uAirT * 0.33 + seed * 2.1) * 1.2);
        vec3 half3 = uBox * 0.5;
        p = mod(p - cameraPosition + half3, uBox) - half3 + cameraPosition;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        float edge = 1.0 - smoothstep(0.7, 1.0, length((p - cameraPosition) / half3));
        float tw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uAirT * (0.8 + fract(seed) * 1.6) + seed * 5.0), 2.0);
        vC = color * edge * tw * smoothstep(0.3, 1.4, d) * uBright;
        ${dust ? 'float lit = smoothstep(0.86, 0.97, dot(normalize(p - cameraPosition), uBeamDir)); vC = uBeamC * 2.2 * lit * edge * smoothstep(0.5, 1.6, d) * (0.4 + fract(seed * 1.3)) * uBright;' : ''}
        gl_PointSize = clamp((${dust ? '0.012 + fract(seed * 3.7) * 0.014' : '0.05 + fract(seed * 3.7) * 0.06'}) * uScale / max(d, 0.1), 1.5, 26.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vC; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard; float k = pow(1.0 - r, 2.0); gl_FragColor = vec4(vC * (k + (1.0 - smoothstep(0.0, 0.35, r)) * 0.8), 1.0); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 6;
  p.onBeforeRender = (r) => void (m.uniforms.uScale.value = r.domElement.height);
  return p;
}

/** The star's light coming down through the haze in beams, each turned about its own length to face him. */
export function beams(at: { x: number; y: number; z: number; w: number; l: number }[], k = 1, own?: { dir: THREE.Vector3; color: THREE.Vector3 }): THREE.Mesh {
  const base = new THREE.PlaneGeometry(1, 1, 1, 6);
  base.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('foot', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.x, b.y, b.z])), 3));
  g.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.w, b.l])), 2));
  g.instanceCount = at.length;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...AIR, uK: { value: k }, ...(own ? { uAirOn: { value: 1 }, uAirSun: { value: own.dir }, uAirStar: { value: own.color } } : {}) },
    vertexShader: `
      attribute vec3 foot; attribute vec2 size; uniform vec3 uAirSun; varying vec2 vQ; varying float vF; varying float vS;
      void main(){
        vec3 axis = uAirSun; vec3 at = foot + axis * position.y * size.y;
        vec3 side = normalize(cross(axis, at - cameraPosition));
        vec3 p = at + side * position.x * size.x * (1.0 + position.y * 0.5);
        vQ = vec2(position.x * 2.0, position.y); vS = foot.x * 0.7 + foot.z;
        float d = distance(foot + axis * size.y * 0.25, cameraPosition);
        vF = ${own ? 'smoothstep(1.5, 6.0, d) * (1.0 - smoothstep(22.0, 40.0, d))' : 'smoothstep(5.0, 16.0, d) * (1.0 - smoothstep(60.0, 95.0, d))'};
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uAirStar; uniform float uAirT; uniform float uAirOn; uniform float uK; varying vec2 vQ; varying float vF; varying float vS;
      ${VNOISE}
      void main(){
        float a = pow(1.0 - vQ.x * vQ.x, 2.0) * smoothstep(0.0, 0.12, vQ.y) * (1.0 - smoothstep(0.45, 1.0, vQ.y));
        a *= 0.45 + 0.55 * vn(vec2(vQ.x * 3.0 + vS, uAirT * 0.12 + vS * 3.0));
        gl_FragColor = vec4(uAirStar * a * vF * uAirOn * uK, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/**
 * The drifters: bells of thin glowing skin, trailing threads, beating slowly
 * along up between the walls. Nothing to do with him; they were here first.
 */
export function drifters(at: { x: number; y: number; z: number; s: number; color: number }[]): THREE.Mesh {
  const bell: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8) * Math.PI * 0.6;
    bell.push(new THREE.Vector2(Math.max(0.001, Math.sin(t)), Math.cos(t) * 0.8));
  }
  const parts: THREE.BufferGeometry[] = [new THREE.LatheGeometry(bell, 18)];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const long = 2.2 + (k % 3) * 1.1;
    const r = new THREE.PlaneGeometry(0.07, long, 1, 10);
    r.translate(0, -long / 2 - 0.1, 0);
    r.rotateY(a * 1.7);
    const rr = k % 3 === 0 ? 0.2 : 0.8;
    r.translate(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    parts.push(r);
  }
  const base = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('normal', base.getAttribute('normal'));
  g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.x, b.y, b.z, b.s])), 4));
  const c = new THREE.Color();
  g.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => c.set(b.color).toArray())), 3));
  g.instanceCount = at.length;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...AIR },
    vertexShader: `
      attribute vec4 at; attribute vec3 tint; uniform float uAirT; varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vL;
      void main(){
        float s = at.x * 1.3 + at.z; float beat = uAirT * 1.5 + s;
        vec3 p = position;
        float down = clamp(-p.y, 0.0, 4.5);
        float pump = sin(beat - p.y * 0.8);
        p.xz *= down > 0.0 ? 1.0 : 1.0 + pump * 0.12 * (1.0 - p.y);
        p.x += sin(beat * 0.5 + down * 1.3 + s) * down * 0.13; p.z += cos(beat * 0.4 + down * 1.1) * down * 0.13;
        p *= at.w;
        vec3 w = p + at.xyz + vec3(sin(uAirT * 0.05 + s) * 7.0, sin(uAirT * 0.21 + s) * 0.9 + pump * 0.12, cos(uAirT * 0.043 + s * 1.3) * 7.0);
        vN = normal; vV = cameraPosition - w; vL = down; vC = tint;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `
      uniform float uAirOn; varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vL;
      void main(){
        float d = length(vV);
        float e = 1.0 - abs(dot(normalize(vN), vV / d));
        float k = vL > 0.02 ? 0.4 * (1.0 - vL / 4.6) : 0.14 + pow(e, 2.0) * 0.85;
        gl_FragColor = vec4(vC * k * uAirOn * exp(-d * d * 0.00016) * smoothstep(1.5, 5.0, d), 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

// ================================================================ in the cave

/** A stalactite, a metre long and hanging from the origin, point down: fluted, ringed where it's grown in fits. */
export function dripstone(v: number): THREE.BufferGeometry {
  const R = rng(97 + v * 41);
  const ph = R() * 6;
  const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(0.01, -0.35, 0.01), new THREE.Vector3((R() - 0.5) * 0.06, -0.7, (R() - 0.5) * 0.06), new THREE.Vector3((R() - 0.5) * 0.05, -1, (R() - 0.5) * 0.05)]);
  const g = tube(c, 21, 11, (u, a) => {
    const ring = Math.sin(u * 27 + ph + Math.sin(a + ph) * 0.8);
    return (0.165 * Math.pow(1 - u, 1.1) * (1 - u * 0.25) + 0.016 * Math.sqrt(Math.max(0, 1 - u))) * (1 + 0.14 * Math.sin(a * 3 + ph + u * 2) + 0.07 * Math.sin(a * 5 - ph) + 0.1 * ring + 0.45 * Math.pow(Math.max(0, 1 - u * 5), 2));
  });
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

/** A pillar, where a stalactite and what was growing up to it met long ago: a metre high, a metre round the foot; scaled to fit. */
export function pillar(v: number): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((y, i) => new THREE.Vector3(Math.sin(i * 1.7 + v) * 0.12 * (i % 4 ? 1 : 0), y, Math.cos(i * 2.1 + v) * 0.12 * (i % 4 ? 1 : 0))));
  const g = tube(c, 34, 26, (u, a) => {
    const waist = 0.42 + 0.62 * Math.pow(Math.abs(u - 0.54) * 2, 2.2);
    const flute = 0.09 * Math.sin(a * 7 + u * 3 + v) + 0.05 * Math.sin(a * 13 - u * 5);
    const rings = 0.05 * Math.sin(u * 46 + Math.sin(a * 2) * 1.5) + 0.12 * fbm(u * 9 + v * 3, Math.sin(a) * 1.5);
    return waist * (1 + flute + rings);
  });
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

/** A clump of little caps, a couple of hand's breadths across, growing up from the origin. */
export function capCluster(v: number): THREE.BufferGeometry {
  const R = rng(271 + v * 17);
  const parts: THREE.BufferGeometry[] = [];
  const n = 7 + v * 2;
  for (let k = 0; k < n; k++) {
    const a = R() * 6.28;
    const d = k ? 0.05 + R() * 0.24 : 0;
    const h = (k ? 0.08 + R() * 0.2 : 0.34) * (1 - d);
    const r = (k ? 0.035 + R() * 0.05 : 0.105) * 1.0;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const lean = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(d * 0.3);
    const top = new THREE.Vector3(x + lean.x, h, z + lean.z);
    parts.push(part(tube(new THREE.CatmullRomCurve3([new THREE.Vector3(x, -0.04, z), new THREE.Vector3(x + lean.x * 0.3, h * 0.55, z + lean.z * 0.3), top]), 4, 5, (u) => r * 0.24 * (1.25 - u * 0.4)), 0x9a90b0, (p) => 0.05 + 0.2 * Math.max(0, p.y / h)));
    const prof = [
      [0.001, 0.62],
      [0.45, 0.52],
      [0.82, 0.24],
      [1.0, -0.06],
      [0.9, -0.1],
      [0.5, 0.05],
      [0.2, 0.12]
    ].map(([b, c]) => new THREE.Vector2(b * r, c * r));
    const cap = new THREE.LatheGeometry(prof, 11);
    cap.rotateX(lean.z * 2);
    cap.rotateZ(-lean.x * 2);
    cap.translate(top.x, top.y, top.z);
    parts.push(part(cap, (p, c) => void c.setScalar(p.y > top.y + r * 0.2 ? 0.42 : 0.95), (p) => (p.y > top.y + r * 0.2 ? 0.14 : 0.7)));
  }
  return whole(parts);
}

/** A thread hanging from a roof with drops of light strung down it: a metre of it, from the origin. */
export function lureThread(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [part(tube(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(0.006, -0.5, 0), new THREE.Vector3(0, -1, 0.004)]), 3, 3, () => 0.0035), 0xffffff, 0.12)];
  for (let k = 0; k < 7; k++) {
    const b = new THREE.OctahedronGeometry(0.011 + (k === 6 ? 0.012 : 0) + (k % 2) * 0.003, 1);
    b.scale(1, 1.0, 1);
    b.translate(0, -0.16 - k * 0.14, 0);
    parts.push(part(b, 0xffffff, 0.95));
  }
  return whole(parts);
}

/** Lights on a roof, hundreds of them, each its own size and slow blink: a sky of them over his head. */
export function glowworms(at: { p: THREE.Vector3; s: number; c: THREE.Color }[]): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at.flatMap((a) => [a.p.x, a.p.y, a.p.z])), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(at.flatMap((a) => [a.c.r, a.c.g, a.c.b])), 3));
  g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(at.map((a) => a.s)), 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uAirT: AIR.uAirT, uScale: { value: 1 } },
    vertexShader: `
      attribute vec3 color; attribute float size; uniform float uAirT; uniform float uScale; varying vec3 vC;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = -mv.z;
        float s = fract(position.x * 3.7 + position.z * 1.3);
        vC = color * (0.45 + 0.55 * sin(uAirT * (0.4 + s) + s * 40.0)) * (1.0 - smoothstep(24.0, 46.0, d));
        gl_PointSize = clamp(size * uScale / max(d, 0.1), 1.6, 40.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vC; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard; gl_FragColor = vec4(vC * (pow(1.0 - r, 2.6) * 0.7 + (1.0 - smoothstep(0.08, 0.3, r))), 1.0); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const p = new THREE.Points(g, m);
  p.renderOrder = 5;
  p.frustumCulled = false;
  p.onBeforeRender = (r) => void (m.uniforms.uScale.value = r.domElement.height);
  return p;
}

/**
 * Still water on a cave's floor: black, showing back whatever's glowing
 * round it, rings going out where drops land. `y(x, z)`: the floor.
 */
export function pools(at: { x: number; z: number; r: number }[], y: (x: number, z: number) => number): THREE.Mesh {
  const pos: number[] = [];
  const edge: number[] = [];
  const mid: number[] = [];
  const idx: number[] = [];
  const N = 22;
  for (const a of at) {
    const h = y(a.x, a.z) + 0.035;
    const seed = a.x * 3.1 + a.z;
    const b = pos.length / 3;
    pos.push(a.x, h, a.z);
    edge.push(1);
    mid.push(a.x, a.z);
    for (const k of [0.72, 1])
      for (let i = 0; i < N; i++) {
        const t = (i / N) * Math.PI * 2;
        const r = a.r * k * (1 + 0.22 * Math.sin(t * 2 + seed) + 0.12 * Math.sin(t * 5 + seed * 2));
        pos.push(a.x + Math.cos(t) * r, h, a.z + Math.sin(t) * r);
        edge.push(k < 1 ? 0.8 : 0);
        mid.push(a.x, a.z);
      }
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      idx.push(b, b + 1 + j, b + 1 + i, b + 1 + i, b + 1 + j, b + 1 + N + i, b + 1 + j, b + 1 + N + j, b + 1 + N + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  g.setAttribute('mid', new THREE.Float32BufferAttribute(mid, 2));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...AIR },
    vertexShader: `attribute float edge; attribute vec2 mid; varying float vE; varying vec3 vP; varying vec2 vM; varying float vD;
      void main(){ vE = edge; vP = position; vM = mid; vec4 mv = viewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      uniform float uAirT; uniform sampler2D uGlowMap; uniform vec4 uGlowBox; uniform vec3 uBeamDir; uniform vec3 uBeamC;
      varying float vE; varying vec3 vP; varying vec2 vM; varying float vD;
      ${VNOISE}
      void main(){
        vec2 q = vP.xz; float seed = fract(vM.x * 0.7 + vM.y * 0.31);
        // A drop now and then, its rings going out
        float t = fract(uAirT * (0.35 + seed * 0.3) + seed); vec2 off = (vec2(h1(vM + floor(uAirT * (0.35 + seed * 0.3) + seed)), h1(vM.yx + 3.0 + floor(uAirT * (0.35 + seed * 0.3) + seed))) - 0.5) * 0.5;
        vec2 dq = q - vM - off; float d = length(dq);
        float ring = sin((d - t * 1.6) * 34.0) * exp(-abs(d - t * 1.6) * 9.0) * (1.0 - t);
        vec2 w = vec2(vn(q * 5.0 + uAirT * 0.25), vn(q * 5.0 - uAirT * 0.21 + 7.0)) - 0.5;
        vec3 N = normalize(vec3(w.x * 0.13 + dq.x / max(d, 0.05) * ring * 0.22, 1.0, w.y * 0.13 + dq.y / max(d, 0.05) * ring * 0.22));
        vec3 V = normalize(vP - cameraPosition); vec3 R = reflect(V, N);
        vec3 c = vec3(0.0);
        for (int i = 1; i <= 3; i++) { float h = float(i) * 0.9; c += texture2D(uGlowMap, (vP.xz + R.xz / max(R.y, 0.2) * h - uGlowBox.xy) * uGlowBox.zw).rgb * (0.7 - float(i) * 0.13); }
        float fr = 0.12 + 0.88 * pow(1.0 - max(dot(-V, N), 0.0), 3.0);
        // What's over it, upside down in it: broken into streaks by the ripples, and pricked with the roof's own lights
        vec2 up = vP.xz + R.xz / max(R.y, 0.2) * 5.0;
        float st = h1(floor(up * 3.2)); vec2 sf = fract(up * 3.2) - 0.5;
        float star = step(0.86, st) * (1.0 - smoothstep(0.03, 0.2, length(sf))) * (0.5 + 0.5 * sin(uAirT * (0.5 + st) + st * 90.0));
        float streak = 0.55 + 0.75 * smoothstep(0.35, 0.75, vn(vec2(dot(q, vec2(0.7, 0.7)) * 1.2, dot(q, vec2(-0.7, 0.7)) * 1.2) + w * 2.2 + R.xz * 1.5));
        c = c * fr * 0.62 * streak + vec3(0.16, 0.42, 0.6) * star * 0.5;
        c += uBeamC * pow(max(dot(normalize(vec3(R.x, -R.y, R.z)), uBeamDir), 0.0), 60.0) * 0.8;
        c = sqrt(clamp(c, 0.0, 1.0));
        float a = smoothstep(0.0, 0.5, vE) * (0.8 + 0.2 * fr);
        gl_FragColor = vec4(c * exp(-vD * 0.035), a * (1.0 - smoothstep(26.0, 42.0, vD)));
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}
