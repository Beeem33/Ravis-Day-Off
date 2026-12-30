import * as THREE from 'three';

/**
 * QuickRay — for a great still lump of rock that's looked along, shot at and
 * climbed on all the time. The usual way a ray's tried against every triangle
 * in it, thousands of them, each time; here they're boxed up a few dozen
 * together first, in the order they're drawn in (so each boxful lies close),
 * and only the boxes it goes through are opened.
 *
 * For a mesh that stands where its corners say it does, seen from the front.
 */
const PER = 24;

export function quickRay(mesh: THREE.Mesh): void {
  const g = mesh.geometry;
  const P = g.getAttribute('position').array as Float32Array;
  const I = g.index!.array;
  const tris = I.length / 3;
  const n = Math.ceil(tris / PER);
  const box = new Float32Array(n * 6);
  for (let b = 0; b < n; b++) {
    const o = b * 6;
    box.fill(Infinity, o, o + 3);
    box.fill(-Infinity, o + 3, o + 6);
    for (let i = b * PER * 3; i < Math.min(I.length, (b + 1) * PER * 3); i++)
      for (let k = 0; k < 3; k++) {
        const v = P[I[i] * 3 + k];
        if (v < box[o + k]) box[o + k] = v;
        if (v > box[o + 3 + k]) box[o + 3 + k] = v;
      }
  }
  if (!g.boundingSphere) g.computeBoundingSphere();
  const ball = g.boundingSphere!;
  mesh.raycast = (rc, out): void => {
    const ray = rc.ray;
    if (!ray.intersectsSphere(ball)) return;
    const { x: ox, y: oy, z: oz } = ray.origin;
    const { x: dx, y: dy, z: dz } = ray.direction;
    const ix = 1 / dx;
    const iy = 1 / dy;
    const iz = 1 / dz;
    const { near, far } = rc;
    for (let b = 0; b < n; b++) {
      const o = b * 6;
      let a = (box[o] - ox) * ix;
      let c = (box[o + 3] - ox) * ix;
      let t0 = Math.min(a, c);
      let t1 = Math.max(a, c);
      a = (box[o + 1] - oy) * iy;
      c = (box[o + 4] - oy) * iy;
      t0 = Math.max(t0, Math.min(a, c));
      t1 = Math.min(t1, Math.max(a, c));
      a = (box[o + 2] - oz) * iz;
      c = (box[o + 5] - oz) * iz;
      t0 = Math.max(t0, Math.min(a, c));
      t1 = Math.min(t1, Math.max(a, c));
      if (!(t1 >= Math.max(t0, near)) || t0 > far) continue;
      const end = Math.min(I.length, (b + 1) * PER * 3);
      for (let i = b * PER * 3; i < end; i += 3) {
        const p = I[i] * 3;
        const q = I[i + 1] * 3;
        const r = I[i + 2] * 3;
        const e1x = P[q] - P[p];
        const e1y = P[q + 1] - P[p + 1];
        const e1z = P[q + 2] - P[p + 2];
        const e2x = P[r] - P[p];
        const e2y = P[r + 1] - P[p + 1];
        const e2z = P[r + 2] - P[p + 2];
        const hx = dy * e2z - dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (det < 1e-9) continue;
        const sx = ox - P[p];
        const sy = oy - P[p + 1];
        const sz = oz - P[p + 2];
        const u = sx * hx + sy * hy + sz * hz;
        if (u < 0 || u > det) continue;
        const kx = sy * e1z - sz * e1y;
        const ky = sz * e1x - sx * e1z;
        const kz = sx * e1y - sy * e1x;
        const v = dx * kx + dy * ky + dz * kz;
        if (v < 0 || u + v > det) continue;
        const t = (e2x * kx + e2y * ky + e2z * kz) / det;
        if (t < near || t > far) continue;
        out.push({
          distance: t,
          point: new THREE.Vector3(ox + dx * t, oy + dy * t, oz + dz * t),
          object: mesh,
          faceIndex: i / 3,
          face: { a: p / 3, b: q / 3, c: r / 3, materialIndex: 0, normal: new THREE.Vector3(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x).normalize() }
        });
      }
    }
  };
}
