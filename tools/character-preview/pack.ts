import * as THREE from 'three';
import type { Baked } from './kit';

/** A man, squashed small enough to sit inside a web page: what the preview's built with, and read back with. */
export interface Look { color?: number; rough?: number; metal?: number; opacity?: number; double?: boolean; map?: string; normalMap?: string; bumpMap?: string; roughnessMap?: string; scale?: number; rep?: Record<string, number[]>; emissive?: number }
export interface Chunk { mat: string; look?: Look; box: number[]; uvBox: number[]; nv: number; ni: number; pos: string; nor: string; col: string; uv: string; idx: string }
export interface Packed { tris: number; chunks: Chunk[]; pics: Record<string, string> }

const b64 = (a: Uint8Array | Uint16Array | Uint32Array | Int8Array): string => {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
};
const raw = (s: string): ArrayBuffer => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u.buffer; };

export function pack(b: Baked, look?: Look): Chunk {
  const nv = b.pos.length / 3;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], ul = [1e9, 1e9], uh = [-1e9, -1e9];
  b.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  b.uv.forEach((v, i) => { ul[i % 2] = Math.min(ul[i % 2], v); uh[i % 2] = Math.max(uh[i % 2], v); });
  const pos = Uint16Array.from(b.pos, (v, i) => Math.round(((v - lo[i % 3]) / (hi[i % 3] - lo[i % 3] || 1)) * 65535));
  const uv = Uint16Array.from(b.uv, (v, i) => Math.round(((v - ul[i % 2]) / (uh[i % 2] - ul[i % 2] || 1)) * 65535));
  const nor = Int8Array.from(b.nor, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127));
  const col = Uint8Array.from(b.col, (v) => Math.round(Math.sqrt(Math.max(0, Math.min(1, v))) * 255));
  return { mat: b.mat, look, box: [...lo, ...hi], uvBox: [...ul, ...uh], nv, ni: b.idx.length, pos: b64(pos), nor: b64(nor), col: b64(col), uv: b64(uv), idx: b64(nv < 65536 ? Uint16Array.from(b.idx) : b.idx) };
}

export function unpack(c: Chunk): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = new Uint16Array(raw(c.pos)), n = new Int8Array(raw(c.nor)), k = new Uint8Array(raw(c.col)), u = new Uint16Array(raw(c.uv));
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(p, (v, i) => c.box[i % 3] + (v / 65535) * (c.box[3 + (i % 3)] - c.box[i % 3])), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(n, (v) => v / 127), 3));
  if (k.length) g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(k, (v) => (v / 255) ** 2), 3));
  if (u.length) g.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(u, (v, i) => c.uvBox[i % 2] + (v / 65535) * (c.uvBox[2 + (i % 2)] - c.uvBox[i % 2])), 2));
  g.setIndex(new THREE.BufferAttribute(c.nv < 65536 ? new Uint16Array(raw(c.idx)) : new Uint32Array(raw(c.idx)), 1));
  return g;
}

/** One of the game's own men as he stands: posed, every mesh of him laid out flat, his materials noted down. */
export function flatten(root: THREE.Object3D): Packed {
  root.updateMatrixWorld(true);
  const pics: Record<string, string> = {};
  const picture = (t: THREE.Texture | null | undefined): string | undefined => {
    if (!t?.image) return undefined;
    if (pics[t.uuid]) return t.uuid;
    const im = t.image as { width: number; height: number; data?: Uint8Array };
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d')!;
    if (im.data) { const d = g.createImageData(im.width, im.height); d.data.set(im.data); g.putImageData(d, 0, 0); } else g.drawImage(t.image as CanvasImageSource, 0, 0);
    pics[t.uuid] = c.toDataURL('image/jpeg', 0.9) + (t.flipY ? '' : '#n');
    return t.uuid;
  };
  const chunks: Chunk[] = [];
  let tris = 0;
  const p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3();
  root.traverseVisible((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    const g = m.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, U = g.attributes.uv;
    const flip = m.matrixWorld.determinant() < 0;
    const pos = new Float32Array(P.count * 3), nor = new Float32Array(P.count * 3);
    const place = (v: THREE.Vector3, i: number): THREE.Vector3 => { if (m.isSkinnedMesh) m.applyBoneTransform(i, v); return v.applyMatrix4(m.matrixWorld); };
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      n.fromBufferAttribute(N, i);
      q.copy(p).addScaledVector(n, 0.001);
      place(p, i);
      place(q, i).sub(p).normalize();
      // (the game's men look down -Z; these are turned about)
      pos.set([-p.x, p.y, -p.z], i * 3);
      nor.set([-q.x, q.y, -q.z], i * 3);
    }
    const all = g.index ? Array.from(g.index.array) : Array.from({ length: P.count }, (_, i) => i);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const groups = Array.isArray(m.material) && g.groups.length ? g.groups : [{ start: 0, count: all.length, materialIndex: 0 }];
    for (const gr of groups) {
      const a = mats[gr.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      if (!a || a.visible === false || a.opacity === 0) continue;
      const ix = all.slice(gr.start, gr.start + Math.min(gr.count, all.length));
      if (flip) for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
      const near = new Map<number, number>(), keep: number[] = [];
      const idx = Uint32Array.from(ix, (i) => { let k = near.get(i); if (k === undefined) { near.set(i, (k = keep.length)); keep.push(i); } return k; });
      const col: number[] = [], uv: number[] = [];
      for (const i of keep) { if (C && a.vertexColors) col.push(C.getX(i), C.getY(i), C.getZ(i)); if (U) uv.push(U.getX(i), U.getY(i)); }
      const rep: Record<string, number[]> = {};
      for (const k of ['map', 'normalMap', 'bumpMap', 'roughnessMap'] as const) if (a[k]) rep[k] = [a[k]!.repeat.x, a[k]!.repeat.y];
      tris += idx.length / 3;
      chunks.push(pack({ name: '', mat: a.name || a.type, pos: Float32Array.from(keep.flatMap((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]])), nor: Float32Array.from(keep.flatMap((i) => [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]])), col: Float32Array.from(col), uv: Float32Array.from(uv), idx },
        { color: a.color?.getHex(), rough: a.roughness, metal: a.metalness, opacity: a.opacity, double: a.side === THREE.DoubleSide, emissive: a.emissive?.getHex(), map: picture(a.map), normalMap: picture(a.normalMap), bumpMap: picture(a.bumpMap), roughnessMap: picture(a.roughnessMap), scale: a.normalMap ? a.normalScale.x : a.bumpScale, rep }));
    }
  });
  return { tris, chunks, pics };
}
