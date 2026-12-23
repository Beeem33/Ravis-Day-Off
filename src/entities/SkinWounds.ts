import * as THREE from 'three';
import { woundCanvas } from '../fx/BulletHoleArt';

/**
 * Bullet holes in a man, that are in him: each is a patch of his own surface
 * — whatever he's wearing there, cut out of the very triangles of it and
 * laid back over them — so it's there from wherever that bit of him can be
 * seen, and bends and folds with it. (A flat card stuck where the round hit
 * stood off him or sank into him, and was there from in front and nowhere
 * else.) A round goes through: a hole where it went in, and a worse one
 * where it came out. All of one man's are one mesh, one draw.
 *
 * It's worked out on the model at rest: the round's line is brought back
 * through the bone it struck, and what it meets is looked for there.
 */

/** A mesh's triangles, laid out to be looked through: a box round every few dozen of them. */
interface Soup {
  idx: ArrayLike<number>;
  pos: Float32Array;
  nor: Float32Array;
  si: Uint16Array | null;
  sw: Float32Array | null;
  /** The bone with most hold of each corner. */
  top: Uint16Array | null;
  box: Float32Array;
}
const PER = 48;
const soups = new WeakMap<THREE.BufferGeometry, Soup>();

function flat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, n: number): Float32Array {
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k);
  return out;
}

function soupOf(g: THREE.BufferGeometry): Soup {
  let s = soups.get(g);
  if (s) return s;
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = flat(g.attributes.position, 3);
  const idx = g.index ? g.index.array : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
  const sw = g.attributes.skinWeight ? flat(g.attributes.skinWeight, 4) : null;
  const si = sw ? Uint16Array.from(flat(g.attributes.skinIndex, 4)) : null;
  let top: Uint16Array | null = null;
  if (si && sw) {
    top = new Uint16Array(pos.length / 3);
    for (let i = 0; i < top.length; i++) {
      let b = 0;
      for (let k = 1; k < 4; k++) if (sw[i * 4 + k] > sw[i * 4 + b]) b = k;
      top[i] = si[i * 4 + b];
    }
  }
  const tris = Math.floor(idx.length / 3);
  const box = new Float32Array(Math.ceil(tris / PER) * 6);
  for (let c = 0; c * 6 < box.length; c++) {
    box.fill(Infinity, c * 6, c * 6 + 3);
    box.fill(-Infinity, c * 6 + 3, c * 6 + 6);
    for (let i = c * PER * 3; i < Math.min((c + 1) * PER, tris) * 3; i++) {
      for (let k = 0; k < 3; k++) {
        const v = pos[idx[i] * 3 + k];
        if (v < box[c * 6 + k]) box[c * 6 + k] = v;
        if (v > box[c * 6 + 3 + k]) box[c * 6 + 3 + k] = v;
      }
    }
  }
  s = { idx, pos, nor: flat(g.attributes.normal, 3), si, sw, top, box };
  soups.set(g, s);
  return s;
}

/** Something he's got on (or is): its triangles, and how they come to be on him at rest. */
interface Layer {
  s: Soup;
  /** Its own frame → him at rest, and back; null when they're the same. */
  out: THREE.Matrix4 | null;
  back: THREE.Matrix4 | null;
  /** For what isn't skinned: the one bone it rides. */
  bone: number;
}

interface Met {
  t: number;
  p: THREE.Vector3;
  n: THREE.Vector3;
}

/** Corners there's room for in one man's; and the corners of triangles to each of those. */
const MOST = 16000;
const FAN = 6;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _ray = new THREE.Ray();
const _box = new THREE.Box3();
const _hit = new THREE.Vector3();

export class SkinWounds {
  mesh: THREE.SkinnedMesh | null = null;
  private room = 0;
  private at = 0;
  private iAt = 0;
  /** What each hole has of the corners and of the triangles: from, to, from, to. */
  private spans: [number, number, number, number][] = [];

  constructor(private model: THREE.Object3D, private ref: THREE.SkinnedMesh) {}

  private static mat: THREE.MeshStandardMaterial | null = null;
  static material(): THREE.MeshStandardMaterial {
    if (SkinWounds.mat) return SkinWounds.mat;
    // Four of them to a sheet
    const S = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S * 2;
    const g = cv.getContext('2d')!;
    for (let i = 0; i < 4; i++) g.drawImage(woundCanvas(i + 1), (i % 2) * S, Math.floor(i / 2) * S, S, S);
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const m = new THREE.MeshStandardMaterial({
      name: 'HM_Wound',
      roughness: 0.42,
      map,
      // (wet, and to be made out on a black suit)
      color: new THREE.Color(1.5, 1.3, 1.3),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      side: THREE.DoubleSide
    });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aHole; varying vec3 vHole; varying vec2 vWu;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHole = aHole; vWu = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHole; varying vec2 vWu;')
        .replace(
          '#include <map_fragment>',
          `vec4 hole = texture2D(map, (clamp(vWu, 0.0, 1.0) * 0.98 + 0.01 + vHole.xy) * 0.5);
          if (min(vWu.x, vWu.y) < 0.0 || max(vWu.x, vWu.y) > 1.0) discard;
          hole.a *= smoothstep(0.0, 0.4, vHole.z);
          diffuseColor *= hole;`
        );
    };
    m.customProgramCacheKey = () => 'skin-wound';
    return (SkinWounds.mat = m);
  }

  /** Bone `k`: him at rest → as he is. */
  private posed(k: number, out: THREE.Matrix4): THREE.Matrix4 {
    const sk = this.ref.skeleton;
    return out.copy(sk.bones[k].matrixWorld).multiply(sk.boneInverses[k]).multiply(this.ref.bindMatrix);
  }

  /** A round into the bone `on` at `p`, going `dir` (both the world's). False if there's nothing there to put a hole in. */
  add(p: THREE.Vector3, dir: THREE.Vector3, on: THREE.Object3D): boolean {
    const bones = this.ref.skeleton.bones;
    let bone: THREE.Object3D | null = on;
    while (bone && bones.indexOf(bone as THREE.Bone) < 0) bone = bone.parent;
    if (!bone) return false;
    this.model.updateWorldMatrix(true, true);
    const k = bones.indexOf(bone as THREE.Bone);
    const m = this.posed(k, new THREE.Matrix4());
    // (a limb that's been shot off him: nothing of it left to hit)
    if (Math.abs(m.determinant()) < 1e-6) return false;
    m.invert();
    const o = p.clone().applyMatrix4(m);
    const d = dir.clone().transformDirection(m);

    // What the round could be going through: the bone it struck and those either side of it (his arm may be
    // nowhere near his ribs now, but at rest it hangs beside them). And what a hole there could spread on to
    const near = new Set<number>([k]);
    const wide = new Set<number>([k]);
    const walk = (b: THREE.Object3D, deep: number): void => {
      for (const c of b.children) {
        const i = bones.indexOf(c as THREE.Bone);
        if (i < 0) continue;
        if (deep < 1 || /Hand|Foot/.test(on.name)) near.add(i);
        wide.add(i);
        if (deep < 1 || /Hand|Foot/.test(on.name)) walk(c, deep + 1);
      }
    };
    walk(bone, 0);
    const up = bones.indexOf(bone.parent as THREE.Bone);
    if (up >= 0) {
      near.add(up);
      wide.add(up);
      const up2 = bones.indexOf(bone.parent!.parent as THREE.Bone);
      if (up2 >= 0) wide.add(up2);
    }
    const layers = this.layers();
    let met = this.through(layers, near, o, d);
    if (!met.length) {
      // Wide of him by a hair (what's shot at is a little bigger than he is): on to the nearest of him to it
      const v = this.nearest(layers, near, o, d);
      if (!v) return false;
      const inside = this.ref.skeleton.boneInverses[k].clone().multiply(this.ref.bindMatrix).invert();
      const mid = new THREE.Vector3().setFromMatrixPosition(inside).sub(v);
      mid.addScaledVector(d, -mid.dot(d));
      if (mid.lengthSq() > 1e-6) v.addScaledVector(mid.normalize(), 0.012);
      met = this.through(layers, near, v, d);
      if (!met.length) met = [{ t: 0, p: v, n: d.clone().negate() }];
    }
    let first = met[0];
    let last = met[0];
    for (const h of met) if (h.t < first.t) first = h;
    for (const h of met) if (h.t > last.t && h.t < first.t + 0.55) last = h;
    let any = this.patch(layers, wide, first.p, first.n.dot(d) < -0.15 ? first.n : d.clone().negate(), 0.068 + Math.random() * 0.036);
    if (last.t > first.t + 0.03) any = this.patch(layers, wide, last.p, last.n.dot(d) > 0.15 ? last.n : d.clone(), 0.085 + Math.random() * 0.045) || any;
    return any;
  }

  private layers(): Layer[] {
    const out: Layer[] = [];
    const bones = this.ref.skeleton.bones;
    const look = (o: THREE.Object3D): void => {
      if (!o.visible) return;
      const m = o as THREE.Mesh;
      if (m.isMesh && m !== this.mesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh && m.geometry.attributes.position) {
        const mats = ([] as THREE.Material[]).concat(m.material);
        if (mats.some((q) => q.visible && !q.transparent)) {
          const s = soupOf(m.geometry);
          const sk = m as THREE.SkinnedMesh;
          if (sk.isSkinnedMesh && s.si) {
            if (sk.skeleton === this.ref.skeleton) out.push({ s, out: null, back: null, bone: -1 });
          } else {
            let b: THREE.Object3D | null = m.parent;
            while (b && bones.indexOf(b as THREE.Bone) < 0) b = b.parent;
            if (b) {
              const k = bones.indexOf(b as THREE.Bone);
              const w = this.posed(k, new THREE.Matrix4());
              if (Math.abs(w.determinant()) > 1e-6) {
                const L = w.invert().multiply(m.matrixWorld);
                if (Math.abs(L.determinant()) > 1e-9) out.push({ s, out: L, back: L.clone().invert(), bone: k });
              }
            }
          }
        }
      }
      for (const c of o.children) look(c);
    };
    look(this.model);
    return out;
  }

  /** Everything the line meets, `t` metres on from `o`. */
  private through(layers: Layer[], near: Set<number>, o: THREE.Vector3, d: THREE.Vector3): Met[] {
    const met: Met[] = [];
    for (const { s, out, back, bone } of layers) {
      if (bone >= 0 && !near.has(bone)) continue;
      _o.copy(o).addScaledVector(d, -0.35);
      _d.copy(d);
      if (back) {
        _o.applyMatrix4(back);
        _d.transformDirection(back);
      }
      _ray.set(_o, _d);
      for (let c = 0; c * 6 < s.box.length; c++) {
        const B = c * 6;
        _box.min.set(s.box[B], s.box[B + 1], s.box[B + 2]);
        _box.max.set(s.box[B + 3], s.box[B + 4], s.box[B + 5]);
        if (!_ray.intersectsBox(_box)) continue;
        for (let i = c * PER * 3, e = Math.min(s.idx.length - 2, (c + 1) * PER * 3); i < e; i += 3) {
          const [x, y, z] = [s.idx[i], s.idx[i + 1], s.idx[i + 2]];
          if (s.top && !near.has(s.top[x])) continue;
          _a.fromArray(s.pos, x * 3);
          _b.fromArray(s.pos, y * 3);
          _c.fromArray(s.pos, z * 3);
          if (!_ray.intersectTriangle(_a, _b, _c, false, _hit)) continue;
          const p = _hit.clone();
          const n = new THREE.Vector3(s.nor[x * 3] + s.nor[y * 3] + s.nor[z * 3], s.nor[x * 3 + 1] + s.nor[y * 3 + 1] + s.nor[z * 3 + 1], s.nor[x * 3 + 2] + s.nor[y * 3 + 2] + s.nor[z * 3 + 2]).normalize();
          if (out) {
            p.applyMatrix4(out);
            n.transformDirection(out);
          }
          const t = _n.copy(p).sub(o).dot(d);
          if (t < 0.75) met.push({ t, p, n });
        }
      }
    }
    return met;
  }

  /** The corner of him nearest the line. */
  private nearest(layers: Layer[], near: Set<number>, o: THREE.Vector3, d: THREE.Vector3): THREE.Vector3 | null {
    let best = 0.2 * 0.2;
    let at: THREE.Vector3 | null = null;
    for (const { s, out } of layers) {
      if (out || !s.top) continue;
      for (let i = 0; i < s.top.length; i++) {
        if (!near.has(s.top[i])) continue;
        _a.fromArray(s.pos, i * 3).sub(o);
        const t = _a.dot(d);
        if (t > 0.4 || t < -0.3) continue;
        const q = _a.addScaledVector(d, -t).lengthSq();
        if (q < best) {
          best = q;
          (at ??= new THREE.Vector3()).fromArray(s.pos, i * 3);
        }
      }
    }
    return at;
  }

  /** The hole at `p`, facing `n`, `half` across from its middle: every bit of every layer there that faces that way. */
  private patch(layers: Layer[], wide: Set<number>, p: THREE.Vector3, n: THREE.Vector3, half: number): boolean {
    const spin = Math.random() * Math.PI * 2;
    const u = new THREE.Vector3(0, 1, 0);
    if (Math.abs(n.y) > 0.9) u.set(1, 0, 0);
    u.addScaledVector(n, -u.dot(n)).normalize().applyAxisAngle(n, spin);
    const v = new THREE.Vector3().crossVectors(n, u);
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const hole: number[] = [];
    const idx: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const cx = Math.random() < 0.5 ? 0 : 1;
    const cy = Math.random() < 0.5 ? 0 : 1;
    const local = new THREE.Vector3();
    const P = [_a, _b, _c];
    const U = [0, 0, 0];
    const W = [0, 0, 0];
    const F = [0, 0, 0];
    const D = [0, 0, 0];
    for (const { s, out, back, bone } of layers) {
      if (bone >= 0 && !wide.has(bone)) continue;
      const have = new Map<number, number>();
      local.copy(p);
      let r = half * 1.45;
      if (back) {
        local.applyMatrix4(back);
        r *= back.getMaxScaleOnAxis();
      }
      for (let c = 0; c * 6 < s.box.length; c++) {
        const B = c * 6;
        if (local.x < s.box[B] - r || local.y < s.box[B + 1] - r || local.z < s.box[B + 2] - r || local.x > s.box[B + 3] + r || local.y > s.box[B + 4] + r || local.z > s.box[B + 5] + r) continue;
        for (let i = c * PER * 3, e = Math.min(s.idx.length - 2, (c + 1) * PER * 3); i < e; i += 3) {
          if (s.top && !wide.has(s.top[s.idx[i]])) continue;
          for (let j = 0; j < 3; j++) {
            const q = s.idx[i + j];
            P[j].fromArray(s.pos, q * 3);
            _n.fromArray(s.nor, q * 3);
            if (out) {
              P[j].applyMatrix4(out);
              _n.transformDirection(out);
            }
            F[j] = _n.dot(n);
            _d.copy(P[j]).sub(p);
            U[j] = _d.dot(u) / half;
            W[j] = _d.dot(v) / half;
            D[j] = _d.dot(n);
          }
          if (F[0] + F[1] + F[2] <= 0.1) continue;
          if (Math.min(U[0], U[1], U[2]) > 1 || Math.max(U[0], U[1], U[2]) < -1 || Math.min(W[0], W[1], W[2]) > 1 || Math.max(W[0], W[1], W[2]) < -1) continue;
          if (Math.min(D[0], D[1], D[2]) > 0.06 || Math.max(D[0], D[1], D[2]) < -0.075) continue;
          for (let j = 0; j < 3; j++) {
            const q = s.idx[i + j];
            const was = have.get(q);
            if (was !== undefined) {
              idx.push(was);
              continue;
            }
            have.set(q, pos.length / 3);
            idx.push(pos.length / 3);
            _n.fromArray(s.nor, q * 3);
            if (out) _n.transformDirection(out);
            pos.push(P[j].x + _n.x * 0.0015, P[j].y + _n.y * 0.0015, P[j].z + _n.z * 0.0015);
            nor.push(_n.x, _n.y, _n.z);
            uv.push(U[j] * 0.5 + 0.5, W[j] * 0.5 + 0.5);
            hole.push(cx, cy, Math.max(0, F[j]));
            if (s.si && s.sw) for (let w = 0; w < 4; w++) (si.push(s.si[q * 4 + w]), sw.push(s.sw[q * 4 + w]));
            else (si.push(bone, 0, 0, 0), sw.push(1, 0, 0, 0));
          }
        }
      }
    }
    const count = pos.length / 3;
    if (!count || count > MOST / 2) return false;
    this.put(count, idx, { position: pos, normal: nor, uv, aHole: hole, skinIndex: si, skinWeight: sw });
    return true;
  }

  /** Into his mesh of them: round and round it, the oldest going when there's no more room. */
  private put(count: number, idx: number[], data: Record<string, number[]>): void {
    const need = Math.max(this.at + count, Math.ceil((this.iAt + idx.length) / FAN));
    if (need > this.room && this.room < MOST) {
      const room = Math.min(MOST, Math.max(1536, this.room * 2, need));
      const g = new THREE.BufferGeometry();
      const old = this.mesh?.geometry;
      for (const [n, k] of [['position', 3], ['normal', 3], ['uv', 2], ['aHole', 3], ['skinIndex', 4], ['skinWeight', 4]] as const) {
        const arr = n === 'skinIndex' ? new Uint16Array(room * k) : new Float32Array(room * k);
        if (old) arr.set(old.attributes[n].array as Float32Array);
        const a = new THREE.BufferAttribute(arr, k);
        a.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(n, a);
      }
      const ix = new Uint16Array(room * FAN);
      if (old) ix.set(old.index!.array as Uint16Array);
      g.setIndex(new THREE.BufferAttribute(ix, 1).setUsage(THREE.DynamicDrawUsage));
      if (this.mesh) {
        old!.dispose();
        this.mesh.geometry = g;
      } else {
        const r = this.ref;
        const m = (this.mesh = new THREE.SkinnedMesh(g, SkinWounds.material()));
        m.name = 'SkinWounds';
        r.parent!.add(m);
        m.position.copy(r.position);
        m.quaternion.copy(r.quaternion);
        m.scale.copy(r.scale);
        m.bind(r.skeleton, r.bindMatrix);
        m.boundingSphere = r.boundingSphere;
        m.frustumCulled = r.frustumCulled;
        m.receiveShadow = true;
        m.renderOrder = 3;
        m.raycast = (): void => {};
      }
      this.room = room;
    }
    if (need > this.room) this.at = this.iAt = 0;
    const from = this.at;
    const to = from + count;
    const iFrom = this.iAt;
    const iTo = iFrom + idx.length;
    const g = this.mesh!.geometry;
    const I = g.index!;
    if (iTo > I.count) return;
    // (whichever was there before goes altogether, not half of it)
    this.spans = this.spans.filter(([a, b, c, d]) => {
      if ((b <= from || a >= to) && (d <= iFrom || c >= iTo)) return true;
      I.array.fill(0, c, d);
      I.addUpdateRange(c, d - c);
      return false;
    });
    this.spans.push([from, to, iFrom, iTo]);
    for (let i = 0; i < idx.length; i++) I.array[iFrom + i] = idx[i] + from;
    I.addUpdateRange(iFrom, idx.length);
    I.needsUpdate = true;
    for (const n of Object.keys(data)) {
      const a = g.attributes[n] as THREE.BufferAttribute;
      a.array.set(data[n], from * a.itemSize);
      a.addUpdateRange(from * a.itemSize, count * a.itemSize);
      a.needsUpdate = true;
    }
    this.at = to;
    this.iAt = iTo;
    g.setDrawRange(0, Math.max(...this.spans.map((q) => q[3])));
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.mesh = null;
    this.room = this.at = this.iAt = 0;
    this.spans = [];
  }
}
