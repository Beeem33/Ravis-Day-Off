import * as THREE from 'three';
import { mergeVertices } from '../core/mergeVertices';

/**
 * PackProps — a furnished room drawn as next to nothing. Every plain painted
 * or metal thing in it (no picture on it, not glowing, not seen through) goes
 * into one mesh: its colour, and how rough and how metal it is, kept corner by
 * corner. Eighty-odd materials and as many draws become one of each, and it
 * looks the same.
 */

let packed: THREE.MeshStandardMaterial | null = null;
/** The one material: colour from the corner, roughness and metalness too (`rm`). */
export function packMaterial(): THREE.MeshStandardMaterial {
  if (packed) return packed;
  packed = rough(new THREE.MeshStandardMaterial({ vertexColors: true }));
  return packed;
}
/** Has a material take its roughness and metalness from `rm`, corner by corner. */
export function rough<M extends THREE.MeshStandardMaterial>(m: M): M {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 rm; varying vec2 vRm;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRm = rm;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRm;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRm.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRm.y;');
  };
  m.customProgramCacheKey = () => 'packrm';
  return m;
}

const plain = (m: THREE.Material): m is THREE.MeshStandardMaterial => {
  const s = m as THREE.MeshPhysicalMaterial;
  return !!s.isMeshStandardMaterial && s.visible && !s.transparent && !s.emissive.getHex() && !s.vertexColors && !s.flatShading && s.side !== THREE.BackSide && !Object.values(s).some((v) => (v as THREE.Texture)?.isTexture);
};

/** Packs what can be of everything under `root`, bar what's in `keep` (and under it). The mesh it makes hangs on `root`. */
export function pack(root: THREE.Object3D, keep: THREE.Object3D[] = []): THREE.Mesh | null {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const list: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D): void => {
    if (keep.includes(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m.material) && m.visible && plain(m.material)) list.push(m);
    for (const c of o.children) walk(c);
  };
  for (const c of root.children) walk(c);
  if (list.length < 2) return null;
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const rm: number[] = [];
  const idx: number[] = [];
  const M = new THREE.Matrix4();
  const N = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const m of list) {
    M.multiplyMatrices(inv, m.matrixWorld);
    N.getNormalMatrix(M);
    const g = m.geometry;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const P = g.getAttribute('position');
    const Q = g.getAttribute('normal');
    const mat = m.material as THREE.MeshPhysicalMaterial;
    // (a coat of varnish: near enough a smoother paint)
    const r = mat.roughness * (1 - 0.4 * (mat.clearcoat ?? 0));
    const turned = M.determinant() < 0;
    for (const back of mat.side === THREE.DoubleSide ? [false, true] : [false]) {
      const b = pos.length / 3;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(M);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(Q, i).applyMatrix3(N).normalize();
        if (back) v.negate();
        nrm.push(v.x, v.y, v.z);
        col.push(mat.color.r, mat.color.g, mat.color.b);
        rm.push(r, mat.metalness);
      }
      const I = g.index;
      const n = I ? I.count : P.count;
      for (let i = 0; i < n; i += 3) {
        const [a, c, d] = I ? [I.getX(i), I.getX(i + 1), I.getX(i + 2)] : [i, i + 1, i + 2];
        if (back !== turned) idx.push(b + a, b + d, b + c);
        else idx.push(b + a, b + c, b + d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('rm', new THREE.Float32BufferAttribute(rm, 2));
  g.setIndex(idx);
  const one = new THREE.Mesh(mergeVertices(g, 1e-4), packMaterial());
  for (const m of list) {
    // (one with things hung on it stays, as a bare node)
    if (m.children.length) {
      const n = new THREE.Group();
      n.position.copy(m.position);
      n.quaternion.copy(m.quaternion);
      n.scale.copy(m.scale);
      n.add(...m.children);
      m.parent!.add(n);
    }
    m.removeFromParent();
  }
  root.add(one);
  return one;
}

/** How many sides something round needs, `r` across, before it can't be told from round (1 mm off): never more than `most`. */
export const sides = (r: number, most: number): number => Math.min(most, Math.max(6, Math.ceil(Math.PI / Math.acos(1 - Math.min(0.5, 0.0011 / Math.max(r, 1e-4))))));
/** three's own round shapes, with only as many sides as that. */
export const cyl = (a: number, b: number, h: number, n = 32, hs = 1, open = false, from = 0, by = Math.PI * 2): THREE.CylinderGeometry => new THREE.CylinderGeometry(a, b, h, sides(Math.max(a, b), n), hs, open, from, by);
export const cone = (r: number, h: number, n = 32, hs = 1, open = false): THREE.ConeGeometry => new THREE.ConeGeometry(r, h, sides(r, n), hs, open);
export const ball = (r: number, w = 32, h = 16, p0 = 0, p = Math.PI * 2, t0 = 0, t = Math.PI): THREE.SphereGeometry => {
  const n = sides(r, w);
  return new THREE.SphereGeometry(r, n, Math.min(h, Math.max(3, Math.ceil(((n / 2) * t) / Math.PI))), p0, p, t0, t);
};
export const hoop = (r: number, tube: number, a = 12, b = 48, arc = Math.PI * 2): THREE.TorusGeometry => new THREE.TorusGeometry(r, tube, Math.min(a, sides(tube, a)), Math.max(4, Math.ceil((sides(r, b) * arc) / (Math.PI * 2))), arc);
export const disc = (r: number, n = 32): THREE.CircleGeometry => new THREE.CircleGeometry(r, sides(r, n));
export const pipe = (c: THREE.Curve<THREE.Vector3>, along: number, r: number, round = 8, closed = false): THREE.TubeGeometry => new THREE.TubeGeometry(c, along, r, Math.min(round, Math.max(4, sides(r, round))), closed);
