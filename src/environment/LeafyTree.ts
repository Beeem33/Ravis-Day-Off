import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * LeafyTree — a broadleaf street tree as two geometries, trunk and crown,
 * light baked into their vertex colours (for the unlit, instanced trees of
 * the outdoor levels: never turn an instance, or its sun goes round with
 * it). About 6.9 m tall, its trunk .26 m at the foot and clear to 3 m, the
 * crown some 2.3 m out from it.
 *
 * `near` is for trees you walk under: roots and boughs, crowns lumpy and
 * covered in sprigs of leaves so their outline's ragged against the sky.
 * The other's for the ones across the road: the same shape in a tenth of it.
 * The leaves are single blades: the crown's material has to be double-sided.
 */
export function leafyTree(shade: (nx: number, ny: number, nz: number) => number, rnd: () => number, near = true): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  // Where the foliage masses sit: x, y, z, radius
  const lumps: [number, number, number, number][] = near
    ? [[0, 4.35, 0, 1.65], [0.95, 4.75, 0.35, 1.25], [-0.95, 4.6, -0.4, 1.25], [-0.35, 4.5, 0.95, 1.15], [0.45, 4.55, -0.95, 1.15], [0.35, 5.65, 0.3, 1.2], [-0.45, 5.45, -0.35, 1.15], [0.0, 6.15, -0.1, 0.8]]
    : [[0, 4.4, 0, 1.75], [0.9, 5.0, 0.35, 1.35], [-0.85, 4.75, -0.45, 1.35], [-0.2, 4.7, 0.9, 1.15], [0.1, 5.85, -0.15, 1.15]];
  const lump = (x: number, y: number, z: number): number => 0.5 + 0.5 * Math.sin(x * 4.1 + 1.3 * Math.sin(y * 3.3)) * Math.cos(z * 3.9 + 1.7 * Math.cos(y * 2.7 + x));

  const colour = (g: THREE.BufferGeometry, of: (x: number, y: number, z: number, s: number) => number): THREE.BufferGeometry => {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) c.fill(of(p.getX(i), p.getY(i), p.getZ(i), shade(n.getX(i), n.getY(i), n.getZ(i))), i * 3, i * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  // Darker down in between the masses and under the crown than out at the top of it
  const within = (x: number, y: number, z: number, s: number): number => {
    const out = Math.min(1, Math.hypot(x, (y - 4.9) * 0.85, z) / 2.1);
    return s * (0.62 + 0.38 * out * out) * (0.86 + 0.14 * Math.min(1, Math.max(0, (y - 3) / 2.4)));
  };

  const parts: THREE.BufferGeometry[] = [];
  const v = new THREE.Vector3();
  for (const [x, y, z, r] of lumps) {
    const g = new THREE.IcosahedronGeometry(r, near ? 3 : 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = 0.86 + (near ? 0.2 : 0.16) * lump(v.x + x, v.y + y, v.z + z);
      p.setXYZ(i, v.x * k + x, v.y * k * 0.92 + y, v.z * k + z);
    }
    g.deleteAttribute('uv');
    parts.push(colour(g, within));
  }
  if (near) {
    // Sprigs: a pair of leaf-shaped blades each, seen from both sides, stood
    // about on the outside of the masses with the light of where they stand
    const pos: number[] = [];
    const nor: number[] = [];
    const n = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const at = new THREE.Vector3();
    for (const [x, y, z, r] of lumps) {
      const count = Math.round(150 * r * r);
      for (let i = 0; i < count; i++) {
        const h = 1 - (2 * (i + 0.5)) / count;
        const t = i * 2.39996 + rnd() * 0.5;
        n.set(Math.cos(t) * Math.sqrt(1 - h * h), h, Math.sin(t) * Math.sqrt(1 - h * h));
        at.set(n.x * r + x, n.y * r * 0.92 + y, n.z * r + z);
        if (lumps.some(([X, Y, Z, R]) => R !== r && Math.hypot(at.x - X, (at.y - Y) / 0.92, at.z - Z) < R * 0.94)) continue;
        a.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(n).normalize();
        b.crossVectors(n, a).addScaledVector(n, 0.5 + rnd() * 0.9).normalize();
        const L = 0.2 + rnd() * 0.16;
        const W = L * (0.34 + rnd() * 0.12);
        for (const turn of [0, 1.1]) {
          const s = a.clone().applyAxisAngle(b, turn);
          const root = at.clone().addScaledVector(n, -0.12);
          const tip = root.clone().addScaledVector(b, L * 1.5);
          const mid = root.clone().addScaledVector(b, L * 0.7);
          const l = mid.clone().addScaledVector(s, W);
          const q = mid.clone().addScaledVector(s, -W);
          for (const tri of [[root, l, tip], [root, tip, q]]) {
            for (const w of tri) {
              pos.push(w.x, w.y, w.z);
              nor.push(n.x, n.y, n.z);
            }
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    let blade = 0;
    let vary = 1;
    parts.push(colour(g, (x, y, z, s) => {
      if (blade++ % 6 === 0) vary = 0.88 + rnd() * 0.36;
      return within(x, y, z, s) * vary;
    }));
  }
  const crown = mergeGeometries(parts, false)!;

  // ---- The trunk: a slight lean and sway to it, roots spreading at the foot
  const wood: THREE.BufferGeometry[] = [];
  const stem = near ? new THREE.CylinderGeometry(0.14, 0.23, 3.6, 12, 12) : new THREE.CylinderGeometry(0.15, 0.25, 3.4, 7, 2);
  stem.translate(0, near ? 1.8 : 1.7, 0);
  {
    const p = stem.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const t = Math.atan2(p.getZ(i), p.getX(i));
      const foot = Math.max(0, 1 - y / 0.55);
      const k = 1 + (near ? foot * foot * (0.55 + 0.35 * Math.cos(t * 5 + 0.6)) + 0.045 * Math.sin(t * 7 + y * 1.4) : foot * 0.3);
      const sway = 0.05 * Math.sin(y * 1.5);
      p.setXYZ(i, p.getX(i) * k + sway, y, p.getZ(i) * k + 0.04 * Math.sin(y * 1.1 + 0.8));
    }
    stem.computeVertexNormals();
  }
  wood.push(stem);
  if (near) {
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (const [i, [x, y, z, r]] of lumps.slice(1, 6).entries()) {
      from.set(0.02, 2.55 + i * 0.16, 0.02);
      to.set(x * 0.85, y - r * 0.55, z * 0.85);
      const len = from.distanceTo(to);
      const bough = new THREE.CylinderGeometry(0.035, 0.075, len, 7, 1);
      bough.applyQuaternion(q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
      bough.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      wood.push(bough);
    }
  }
  const trunk = mergeGeometries(
    wood.map((g) => {
      const f = g.toNonIndexed();
      f.deleteAttribute('uv');
      // Bark: streaks up it, and the shade of the crown at the top
      return colour(f, (x, y, z, s) => s * (near ? 0.82 + 0.26 * Math.abs(Math.sin(Math.atan2(z, x) * 9 + y * 0.9)) : 1) * (1 - 0.35 * Math.min(1, Math.max(0, (y - 2) / 1.4))));
    }),
    false
  )!;
  return { trunk, crown };
}

/** A low clump of the same leaf, about 1 m across and .6 tall, standing on y = 0. For scaling to suit. */
export function leafyShrub(shade: (nx: number, ny: number, nz: number) => number, rnd: () => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const lumps: [number, number, number, number][] = [[0, 0.24, 0, 0.32], [0.26, 0.18, 0.1, 0.23], [-0.25, 0.19, -0.08, 0.24], [0.02, 0.16, 0.24, 0.2]];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const [x, y, z, r] of lumps) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      n.copy(v).normalize();
      pos.push(v.x * 0.9 + x, v.y * 0.9 + y, v.z * 0.9 + z);
      const s = shade(n.x, n.y, n.z) * (0.5 + 0.7 * Math.max(0, Math.min(1, v.y + y)));
      col.push(s, s, s);
    }
    for (let i = 0; i < 46; i++) {
      const h = 1 - (1.35 * (i + 0.5)) / 46;
      const t = i * 2.39996 + rnd();
      n.set(Math.cos(t) * Math.sqrt(1 - h * h), h, Math.sin(t) * Math.sqrt(1 - h * h));
      const at = n.clone().multiplyScalar(r * 0.86).add(v.set(x, y, z));
      const along = n.clone().add(v.set(rnd() - 0.5, rnd() * 0.7, rnd() - 0.5)).normalize();
      const side = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(along).normalize();
      const L = 0.09 + rnd() * 0.08;
      const s = shade(n.x, n.y, n.z) * (0.62 + rnd() * 0.5) * (0.6 + 0.8 * Math.max(0, Math.min(1, at.y)));
      const tip = at.clone().addScaledVector(along, L);
      const l = at.clone().addScaledVector(along, L * 0.5).addScaledVector(side, L * 0.3);
      const q = at.clone().addScaledVector(along, L * 0.5).addScaledVector(side, -L * 0.3);
      for (const w of [at, l, tip, at, tip, q]) {
        pos.push(w.x, w.y, w.z);
        col.push(s, s, s);
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
