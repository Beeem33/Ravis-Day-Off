import * as THREE from 'three';

/**
 * A posed character turned into a still: every skinned mesh worked out where
 * the pose has put it, welded, and subdivided (Loop) so nothing on him has a
 * corner a game model has. `aRest` keeps where each point is on him standing
 * at rest, for paint that goes with the body.
 */
type Arr = { n: number; d: Float32Array };

export interface BakeOpts {
  /** Subdivisions for a material name (default 0). */
  levels(mat: string, mesh: string): number;
  /** Move a point once smoothed: rest position, rest normal → how far out along the normal (m). */
  sculpt?(mat: string, mesh: string): ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => number) | null;
  /** Per point, a number for the paint to go by (`aMask`). */
  mask?(mat: string, mesh: string): ((x: number, y: number, z: number) => number) | null;
  /** Put another material on. */
  dress?(mat: THREE.Material, mesh: THREE.Mesh): THREE.Material | null | false;
}

function weld(idx: ArrayLike<number>, key: Float32Array, attrs: Arr[]): { idx: number[]; attrs: Arr[] } {
  const map = new Map<string, number>();
  const to = new Int32Array(key.length / 3);
  const keep: number[] = [];
  for (let i = 0; i < to.length; i++) {
    const k = `${Math.round(key[i * 3] * 2e4)},${Math.round(key[i * 3 + 1] * 2e4)},${Math.round(key[i * 3 + 2] * 2e4)}`;
    let j = map.get(k);
    if (j === undefined) {
      j = keep.length;
      map.set(k, j);
      keep.push(i);
    }
    to[i] = j;
  }
  const out: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = to[idx[t]], b = to[idx[t + 1]], c = to[idx[t + 2]];
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  return { idx: out, attrs: attrs.map(({ n, d }) => {
    const q = new Float32Array(keep.length * n);
    keep.forEach((i, j) => { for (let k = 0; k < n; k++) q[j * n + k] = d[i * n + k]; });
    return { n, d: q };
  }) };
}

/** One level of Loop: the first two attributes (posed, rest) smoothed, the rest just carried. */
function loop(idx: number[], attrs: Arr[]): { idx: number[]; attrs: Arr[] } {
  const nv = attrs[0].d.length / attrs[0].n;
  const edges = new Map<number, { a: number; b: number; o: number[]; id: number }>();
  const E = (a: number, b: number, o: number): number => {
    const k = a < b ? a * nv + b : b * nv + a;
    let e = edges.get(k);
    if (!e) edges.set(k, (e = { a: Math.min(a, b), b: Math.max(a, b), o: [], id: nv + edges.size }));
    e.o.push(o);
    return e.id;
  };
  const out: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ab = E(a, b, c), bc = E(b, c, a), ca = E(c, a, b);
    out.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  const near: number[][] = Array.from({ length: nv }, () => []);
  const rim: number[][] = Array.from({ length: nv }, () => []);
  for (const e of edges.values()) {
    near[e.a].push(e.b);
    near[e.b].push(e.a);
    if (e.o.length !== 2) {
      rim[e.a].push(e.b);
      rim[e.b].push(e.a);
    }
  }
  const res = attrs.map(({ n, d }, ai) => {
    const q = new Float32Array((nv + edges.size) * n);
    const soft = ai < 2;
    for (let i = 0; i < nv; i++) {
      const R = rim[i], N = near[i];
      for (let k = 0; k < n; k++) {
        const v = d[i * n + k];
        let r = v;
        if (soft) {
          if (R.length === 2) r = v * 0.75 + (d[R[0] * n + k] + d[R[1] * n + k]) * 0.125;
          else if (R.length === 0 && N.length > 2) {
            const m = N.length;
            const be = m === 3 ? 3 / 16 : 3 / (8 * m);
            let s = 0;
            for (const j of N) s += d[j * n + k];
            r = v * (1 - m * be) + s * be;
          }
        }
        q[i * n + k] = r;
      }
    }
    for (const e of edges.values()) for (let k = 0; k < n; k++) {
      const m = (d[e.a * n + k] + d[e.b * n + k]) / 2;
      q[e.id * n + k] = soft && e.o.length === 2 ? m * 0.75 + (d[e.o[0] * n + k] + d[e.o[1] * n + k]) * 0.125 : m;
    }
    return { n, d: q };
  });
  return { idx: out, attrs: res };
}

/** Paint worked out from where a point is at rest goes by `aRest` now. */
function restful(m: THREE.Material): THREE.Material {
  const c = m.clone();
  const was = m.onBeforeCompile;
  c.onBeforeCompile = (sh, r) => {
    was.call(m, sh, r);
    if (/=\s*position\s*;/.test(sh.vertexShader) || !/aRest/.test(sh.vertexShader)) {
      sh.vertexShader = 'attribute vec3 aRest;\n' + sh.vertexShader.replace(/(\bv\w+)\s*=\s*position\s*;/g, '$1 = aRest;').replace(/position\.(\w)(?=[^;]*;)/g, (s) => s);
    }
  };
  const k = m.customProgramCacheKey.bind(m);
  c.customProgramCacheKey = () => `still:${was.toString().length}:${k()}`;
  return c;
}

export function bake(root: THREE.Object3D, o: BakeOpts): THREE.Group {
  root.updateMatrixWorld(true);
  const out = new THREE.Group();
  const v = new THREE.Vector3();
  const seen = (q: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = q; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  root.traverse((q) => {
    const m = q as THREE.SkinnedMesh;
    if (!m.isMesh || !seen(m)) return;
    const mat0 = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    if (!mat0.visible) return;
    const dressed = o.dress?.(mat0, m);
    if (dressed === false) return;
    const g = m.geometry;
    if (!m.isSkinnedMesh) {
      const s = new THREE.Mesh(g, dressed ?? m.material);
      s.name = m.name;
      s.matrixAutoUpdate = false;
      s.matrix.copy(m.matrixWorld);
      out.add(s);
      return;
    }
    m.skeleton.update();
    const P = g.attributes.position;
    const pos = new Float32Array(P.count * 3), rest = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      m.getVertexPosition(i, v);
      v.applyMatrix4(m.matrixWorld).toArray(pos, i * 3);
      rest[i * 3] = P.getX(i);
      rest[i * 3 + 1] = P.getY(i);
      rest[i * 3 + 2] = P.getZ(i);
    }
    const L = o.levels(mat0.name, m.name);
    const extra: [string, Arr][] = [];
    for (const n of Object.keys(g.attributes)) {
      if (/^(position|normal|skinIndex|skinWeight)$/.test(n) || (n === 'uv' && L > 0)) continue;
      const a = g.attributes[n];
      const d = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) d[i * a.itemSize + k] = a.getComponent(i, k);
      extra.push([n, { n: a.itemSize, d }]);
    }
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: P.count }, (_, i) => i);
    const all = [{ n: 3, d: pos }, { n: 3, d: rest }, ...extra.map((e) => e[1])];
    let k = L > 0 ? weld(index, rest, all) : { idx: index, attrs: all };
    for (let i = 0; i < L; i++) k = loop(k.idx, k.attrs);
    const ng = new THREE.BufferGeometry();
    ng.setIndex(new THREE.BufferAttribute(new Uint32Array(k.idx), 1));
    ng.setAttribute('position', new THREE.BufferAttribute(k.attrs[0].d, 3));
    ng.computeVertexNormals();
    // (which way each point faces at rest, for paint laid on from the front)
    const rg = new THREE.BufferGeometry();
    rg.setIndex(ng.index);
    rg.setAttribute('position', new THREE.BufferAttribute(k.attrs[1].d, 3));
    rg.computeVertexNormals();
    const rn = rg.attributes.normal.array as Float32Array;
    const f = o.sculpt?.(mat0.name, m.name);
    if (f) {
      const p = k.attrs[0].d, r = k.attrs[1].d, nn = ng.attributes.normal.array;
      for (let i = 0; i < p.length; i += 3) {
        const d = f(r[i], r[i + 1], r[i + 2], rn[i], rn[i + 1], rn[i + 2]);
        p[i] += nn[i] * d;
        p[i + 1] += nn[i + 1] * d;
        p[i + 2] += nn[i + 2] * d;
      }
      ng.computeVertexNormals();
    }
    ng.setAttribute('aRest', new THREE.BufferAttribute(k.attrs[1].d, 3));
    ng.setAttribute('aRestN', new THREE.BufferAttribute(rn, 3));
    const mk = o.mask?.(mat0.name, m.name);
    const md = new Float32Array(rn.length / 3);
    if (mk) for (let i = 0; i < md.length; i++) md[i] = mk(k.attrs[1].d[i * 3], k.attrs[1].d[i * 3 + 1], k.attrs[1].d[i * 3 + 2]);
    ng.setAttribute('aMask', new THREE.BufferAttribute(md, 1));
    extra.forEach(([n], i) => ng.setAttribute(n, new THREE.BufferAttribute(k.attrs[i + 2].d, k.attrs[i + 2].n)));
    const s = new THREE.Mesh(ng, dressed ?? restful(mat0));
    s.name = m.name;
    out.add(s);
  });
  return out;
}

/** The face as it is at rest, square on, for laying paint over: `win` = [x0, y0, size]. `front` +1 faces +Z. */
export function restFace(b: THREE.Group, names: RegExp, front: number): THREE.Group {
  const out = new THREE.Group();
  b.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry.attributes.aRest || !names.test(m.name + '|' + (m.material as THREE.Material).name)) return;
    const g = m.geometry.clone();
    g.setAttribute('position', m.geometry.attributes.aRest);
    g.setAttribute('normal', m.geometry.attributes.aRestN);
    const c = new THREE.Mesh(g, (m.material as THREE.Material));
    if (front < 0) c.rotation.y = Math.PI;
    out.add(c);
  });
  return out;
}
