import * as THREE from 'three';
import { Kit, std } from './WorkstationProps';

/**
 * BreachProps — what's left of a wall a truck has been through: the panel
 * with a torn hole in it (plaster, then the blockwork behind, studs and bar
 * sticking out), slabs of it that fly, and the heap of it on the floor.
 */

const R = Math.random;
const rnd = (a: number, b: number): number => a + R() * (b - a);

const block = (): THREE.Material => std(0x8b867d, 0.95);
const blockDark = (): THREE.Material => std(0x6f6b64, 0.95);
const plaster = (): THREE.Material => std(0xbdb8ac, 0.95);
const timber = (): THREE.Material => std(0xa3845a, 0.9);
const rust = (): THREE.Material => std(0x6b4a35, 0.8, 0.3);

/** The ragged edge of the hole, floor to floor over the top: `grow` lets it out. */
function tear(hw: number, top: number, jag: number[], grow: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  let i = 0;
  const j = (): number => jag[i++ % jag.length];
  for (let y = 0; y < top - 0.45; y += 0.31) pts.push(new THREE.Vector2(-(hw + grow + (y === 0 ? 0.12 : j() * 0.3)), y));
  for (let x = -hw + 0.1; x < hw; x += 0.36) pts.push(new THREE.Vector2(x, top + grow - 0.12 - Math.abs(x / hw) ** 3 * 0.32 + j() * 0.26));
  for (let y = Math.floor((top - 0.45) / 0.31) * 0.31; y >= 0; y -= 0.31) pts.push(new THREE.Vector2(hw + grow + (y === 0 ? 0.12 : j() * 0.3), y));
  return pts;
}

/**
 * A wall panel `w` by `h` with a hole `hw` either side of the middle and
 * `top` high knocked through it. Its face keeps the panel's own texture
 * layout, so nothing shifts when one is swapped for the other.
 */
export function wallRemains(w: number, h: number, t: number, face: THREE.Material, hw: number, top: number): { group: THREE.Group; panel: THREE.Mesh } {
  const group = new THREE.Group();
  const jag = Array.from({ length: 40 }, () => R());
  const cut = (grow: number, depth: number): THREE.BufferGeometry => {
    const s = new THREE.Shape([
      new THREE.Vector2(-w / 2, 0), ...tear(hw, top, jag, grow), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, h), new THREE.Vector2(-w / 2, h)
    ]);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h);
    return g;
  };
  const panel = new THREE.Mesh(cut(0.1, t), face);
  panel.userData.surface = 'concrete';
  group.add(panel);
  const k = new Kit();
  k.add(cut(0, t * 0.62), block());
  // Mortar lines where the blocks show, studs and bar out of the edge
  for (const s of [-1, 1]) {
    for (let y = 0.3; y < top - 0.3; y += 0.42) {
      const len = rnd(0.25, 0.6);
      k.cyl(0.009, 0.009, len, rust(), s * (hw + 0.1 - len * 0.32), y + rnd(-0.08, 0.08), rnd(-0.05, 0.05), rnd(-0.5, 0.5), 0, Math.PI / 2 + rnd(-0.45, 0.45), 6);
    }
  }
  for (let x = -hw + 0.3; x < hw; x += rnd(0.35, 0.6)) {
    const len = rnd(0.2, 0.5);
    k.cyl(0.009, 0.009, len, rust(), x, top + 0.12 - len * 0.35, rnd(-0.05, 0.05), rnd(-0.6, 0.6), 0, rnd(-0.4, 0.4), 6);
  }
  k.build(group);
  return { group, panel };
}

/** A slab of wall broken out in one piece: plaster on one side, block behind. */
export function wallSlab(size: number): THREE.Group {
  const n = 4 + Math.floor(R() * 4);
  const pts = Array.from({ length: n }, (_, i) => {
    const a = ((i + rnd(-0.38, 0.38)) / n) * Math.PI * 2;
    const r = size * rnd(0.27, 0.66);
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r * rnd(0.7, 1));
  });
  const t = 0.09 + size * 0.1;
  const k = new Kit();
  k.add(new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: t, bevelEnabled: false }), block(), 0, 0, -t / 2);
  k.add(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((p) => p.clone().multiplyScalar(rnd(0.9, 1)))), { depth: 0.016, bevelEnabled: false }), plaster(), 0, 0, t / 2);
  if (R() < 0.6) k.cyl(0.009, 0.009, size * rnd(0.8, 1.3), rust(), 0, 0, 0, 0, 0, rnd(0, 3), 6);
  return k.build();
}

/** A heap of it, `w` by `d` and about `h` high: broken block, slabs leant on each other, dust, bar, a stud or two. */
export function rubbleHeap(w: number, d: number, h: number): THREE.Group {
  const k = new Kit();
  const stones = [block(), blockDark(), plaster(), block()];
  const lump = new THREE.DodecahedronGeometry(0.5, 0);
  const brick = new THREE.BoxGeometry(1, 1, 1);
  // The mound under it all
  const mound = new THREE.SphereGeometry(0.5, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = mound.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const q = 1 + 0.16 * Math.sin(p.getX(i) * 23 + p.getZ(i) * 17);
    p.setXYZ(i, p.getX(i) * q, p.getY(i) * q, p.getZ(i) * q);
  }
  mound.computeVertexNormals();
  k.add(mound, std(0x8f8a80, 1), 0, -0.02, 0, 0, 0, 0, w * 1.05, h * 1.1, d * 1.05);
  const top = (x: number, z: number): number => h * 0.55 * Math.sqrt(Math.max(0, 1 - (2 * x / w) ** 2 - (2 * z / d) ** 2));
  const count = Math.round(34 * w * d);
  for (let i = 0; i < count; i++) {
    const a = R() * Math.PI * 2;
    const r = Math.sqrt(R()) * 0.62;
    const x = Math.cos(a) * r * w;
    const z = Math.sin(a) * r * d;
    const s = 0.05 + R() ** 2.2 * 0.24;
    const y = top(x, z) + s * 0.25;
    const m = stones[i % 4];
    if (i % 3 === 0) k.add(brick, m, x, y, z, rnd(0, 3), rnd(0, 3), rnd(0, 3), s * 1.5, s * 0.75, s * 0.8);
    else k.add(lump, m, x, y, z, rnd(0, 3), rnd(0, 3), rnd(0, 3), s * 1.1, s * 0.75, s);
  }
  for (let i = 0; i < 4; i++) k.cyl(0.01, 0.01, rnd(0.5, 1.1), rust(), rnd(-0.4, 0.4) * w, h * 0.5, rnd(-0.3, 0.3) * d, rnd(-0.9, 0.9), 0, rnd(0.5, 1.6), 6);
  k.box(0.045, 0.09, rnd(0.8, 1.2), timber(), rnd(-0.3, 0.3) * w, h * 0.55, 0, rnd(-0.4, 0.4), rnd(0, 3), 0.2);
  const g = k.build();
  // A slab or two leant on the top
  for (let i = 0; i < 2; i++) {
    const s = wallSlab(rnd(0.5, 0.9));
    s.position.set(rnd(-0.28, 0.28) * w, h * 0.55, rnd(-0.2, 0.2) * d);
    s.rotation.set(-1.1 + rnd(-0.4, 0.4), rnd(0, 6), rnd(-0.3, 0.3));
    g.add(s);
  }
  return g;
}
