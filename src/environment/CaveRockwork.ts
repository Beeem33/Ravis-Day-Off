import * as THREE from 'three';
import { mergeVertices } from '../core/mergeVertices';
import { makeCanvas } from './Level8Builder';
import { triplanar, fbm, ridged, periodicFbm, type Level16Data } from './Level16Builder';
import { air, type Glow } from './AlienAir';
import type { Passage, Sample } from './CavePassage';

/**
 * CaveRockwork — the cave's rock itself, whatever passage it's round
 * (CavePassage): the walls and roof and floor as one skin bulged by noise,
 * its colours, everything that glows laid on it as light when it's built, and
 * the loose stuff lying about. The cave's made with it, and so is the last
 * bend of it that opens on the sinkhole.
 */

/** Something that glows: its light's laid on the rock round it, once. */
export interface Light {
  p: THREE.Vector3;
  c: THREE.Color;
  r: number;
  k: number;
}
export interface Inst {
  m: THREE.Matrix4;
  c?: THREE.Color;
  /** Where its light's worked out for (rock things). */
  at?: THREE.Vector3;
}
/** Nothing's drawn from further off than this: the haze has it. */
export const SIGHT = 42;

export class CaveRockwork {
  protected group = new THREE.Group();
  protected shootables: THREE.Object3D[] = [];
  protected rock!: THREE.MeshStandardMaterial;
  protected loosen!: THREE.MeshStandardMaterial;
  /** What glows in its own colours: the fungus, the threads. */
  protected bio!: THREE.MeshStandardMaterial;
  protected rockT!: THREE.CanvasTexture;
  protected lights: Light[] = [];
  protected lit = new Map<number, Light[]>();
  protected glows: Glow[] = [];
  protected chunks: Level16Data['chunks'] = [];
  /** The rock's lengths, waiting for every light to be in before theirs is laid on them. */
  protected bare: { g: THREE.BufferGeometry; z0: number; z1: number; out?: THREE.Vector3 }[] = [];
  protected caveTri: { pos: Float32Array; idx: Uint32Array } = { pos: new Float32Array(0), idx: new Uint32Array(0) };

  constructor(protected readonly way: Passage) {}

  /** `dark`: no light on it from off in the sky (it's inside, and the level's got one). */
  protected materials(dark = false): void {
    const rockT = (this.rockT = caveRock());
    const own = <M extends THREE.MeshStandardMaterial>(m: M): M => (dark ? inside(m) : m);
    this.rock = own(air(triplanar(new THREE.MeshStandardMaterial({ map: rockT, bumpMap: rockT, bumpScale: 1.9, vertexColors: true, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide }), 0.4, 1), { rock: true }));
    // (the same, its grain finer: for what's small)
    this.loosen = own(air(triplanar(new THREE.MeshStandardMaterial({ map: rockT, bumpMap: rockT, bumpScale: 1.2, vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), 1.15, 1), { rock: true }));
    this.bio = own(air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide }), { lum: true, glow: 0.3 }));
  }

  /**
   * The passage itself: a tube round the curve, its cross-section a tall
   * oval with the bottom cut flat for a floor, the walls pushed in and out by
   * noise so they bulge and fold, open at both ends.
   */
  protected tube(): THREE.Mesh[] {
    const R = 36;
    const ringEvery = 2;
    const rings = this.way.samples.filter((_, i) => i % ringEvery === 0);
    const pos: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    rings.forEach((s) => {
      const side = new THREE.Vector3(-s.t.z, 0, s.t.x);
      for (let k = 0; k <= R; k++) {
        const th = (k / R) * Math.PI * 2;
        // (squared off toward the bottom: a wide flat floor, the walls rising off it steeply)
        let lx = Math.sign(Math.cos(th)) * Math.pow(Math.abs(Math.cos(th)), 0.7) * s.w;
        let ly = Math.sin(th) * s.h * 0.55 + s.h * 0.45;
        const floor = ly <= 0;
        if (floor) ly = 0;
        v.copy(s.p).addScaledVector(side, lx);
        v.y += ly;
        // Folds and bulges in the walls and roof (less on the floor)
        const n = fbm(v.x * 0.22 + v.y * 0.15, v.z * 0.22 - v.y * 0.1) * 1.3 + fbm(v.x * 0.8, v.z * 0.8 + v.y) * 0.35;
        const out = floor ? 0 : n * Math.min(1, s.w / 3.7);
        lx += Math.sign(lx || 1) * out * Math.abs(Math.cos(th));
        v.copy(s.p).addScaledVector(side, lx);
        v.y += floor ? fbm(v.x * 0.35, v.z * 0.35) * 0.08 : ly + out * Math.max(0, Math.sin(th)) * 0.8;
        pos.push(v.x, v.y, v.z);
      }
    });
    for (let r = 0; r < rings.length - 1; r++)
      for (let k = 0; k < R; k++) {
        const a = r * (R + 1) + k;
        const b = a + R + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo = mergeVertices(geo);
    geo.computeVertexNormals();
    this.caveTri = {
      pos: new Float32Array((geo.getAttribute('position') as THREE.BufferAttribute).array),
      idx: new Uint32Array(geo.getIndex()!.array)
    };
    // Cut into lengths of a few metres (normals worked out on the whole, so no seams): each is
    // something a shot can hit and blood can be laid on, following the rock's folds (small
    // enough to project a decal onto quickly), and culled when it's behind him
    const ix = geo.getIndex()!.array;
    const P = geo.getAttribute('position') as THREE.BufferAttribute;
    const N = geo.getAttribute('normal') as THREE.BufferAttribute;
    const per = R * 6;
    const SEG = 6;
    const chunks: THREE.Mesh[] = [];
    const unseen = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
    for (let r0 = 0; r0 < rings.length - 1; r0 += SEG) {
      const r1 = Math.min(rings.length - 1, r0 + SEG);
      const map = new Map<number, number>();
      const cp: number[] = [];
      const cn: number[] = [];
      const ci: number[] = [];
      for (let i = r0 * per; i < r1 * per; i++) {
        const v = ix[i];
        let j = map.get(v);
        if (j === undefined) {
          j = cp.length / 3;
          map.set(v, j);
          cp.push(P.getX(v), P.getY(v), P.getZ(v));
          cn.push(N.getX(v), N.getY(v), N.getZ(v));
        }
        ci.push(j);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(cn, 3));
      g.setIndex(ci);
      g.computeBoundingSphere();
      g.computeBoundingBox();
      // (what's hit, and marked: never itself drawn. What's drawn is the same surface cut finer, for the light)
      const m = new THREE.Mesh(g, unseen);
      m.userData.projectDecals = true;
      this.group.add(m);
      this.shootables.push(m);
      chunks.push(m);
      this.bare.push({ g, z0: g.boundingBox!.min.z, z1: g.boundingBox!.max.z });
    }
    geo.dispose();
    return chunks;
  }

  // ------------------------------------------------------------- light

  /** Something glowing at `p`: on the rock round it, and on whatever comes by. */
  protected shine(p: THREE.Vector3, color: number, r: number, k: number, floor = 1): void {
    this.lights.push({ p: p.clone(), c: new THREE.Color(color).lerp(CaveRockwork.PALE, 0.13), r, k: k * 0.97 });
    const h = Math.max(0, p.y - this.way.floor(p.x, p.z));
    const g = Math.min(1, k * 0.42 * Math.max(0, 1 - h / 6)) * floor;
    if (g > 0.02) this.glows.push({ x: p.x, z: p.z, r: r * 0.85, color, k: g });
  }

  private static readonly PALE = new THREE.Color(1, 1, 1);
  private static readonly L = new THREE.Vector3();
  /** The light at `p` (on a face looking along `n`, if it's a face), and which way most of it's coming from. */
  protected lightAt(p: THREE.Vector3, n: THREE.Vector3 | null, out: THREE.Color, dir?: THREE.Vector3): THREE.Color {
    if (!this.lit.size)
      for (const l of this.lights)
        for (let b = Math.floor((l.p.z - l.r) / 4); b <= Math.floor((l.p.z + l.r) / 4); b++) {
          const a = this.lit.get(b);
          if (a) a.push(l);
          else this.lit.set(b, [l]);
        }
    out.setRGB(0, 0, 0);
    dir?.set(0, 0, 0);
    const L = CaveRockwork.L;
    for (const l of this.lit.get(Math.floor(p.z / 4)) ?? []) {
      L.subVectors(l.p, p);
      const d2 = L.lengthSq();
      if (d2 > l.r * l.r) continue;
      const u = 1 - d2 / (l.r * l.r);
      const d = Math.sqrt(d2);
      L.multiplyScalar(1 / Math.max(d, 1e-3));
      const f = ((u * u) / (1 + d2 * 0.42)) * l.k * (n ? Math.max(0, (n.dot(L) + 0.35) / 1.35) : 0.7);
      if (f <= 0) continue;
      out.r += l.c.r * f;
      out.g += l.c.g * f;
      out.b += l.c.b * f;
      dir?.addScaledVector(L, f);
    }
    return out;
  }

  /** The rock drawn at last: each length cut finer, its colours and its light on every corner; and the loose rock's. */
  protected layLight(): void {
    const c = new THREE.Color();
    const d = new THREE.Vector3();
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (const b of this.bare) {
      const P = b.g.getAttribute('position') as THREE.BufferAttribute;
      const Nm = b.g.getAttribute('normal') as THREE.BufferAttribute;
      const I = b.g.getIndex()!.array;
      const pos = Array.from(P.array as Float32Array);
      const nrm = Array.from(Nm.array as Float32Array);
      const mids = new Map<number, number>();
      const mid = (i: number, j: number): number => {
        const k = i < j ? i * 65536 + j : j * 65536 + i;
        let m = mids.get(k);
        if (m === undefined) {
          m = pos.length / 3;
          for (let a = 0; a < 3; a++) pos.push((pos[i * 3 + a] + pos[j * 3 + a]) / 2);
          n.set(nrm[i * 3] + nrm[j * 3], nrm[i * 3 + 1] + nrm[j * 3 + 1], nrm[i * 3 + 2] + nrm[j * 3 + 2]).normalize();
          nrm.push(n.x, n.y, n.z);
          mids.set(k, m);
        }
        return m;
      };
      const idx: number[] = [];
      for (let t = 0; t < I.length; t += 3) {
        const [i, j, k] = [I[t], I[t + 1], I[t + 2]];
        const [a, e, f] = [mid(i, j), mid(j, k), mid(k, i)];
        idx.push(i, a, f, a, j, e, f, e, k, a, e, f);
      }
      const N = pos.length / 3;
      const col = new Float32Array(N * 3);
      const bake = new Float32Array(N * 3);
      const from = new Float32Array(N * 3);
      // (one with its own way out is all wound the one way: turned, or not, as a whole)
      let way = 0;
      if (b.out) for (let i = 0; i < N; i++) way += nrm[i * 3] * b.out.x + nrm[i * 3 + 1] * b.out.y + nrm[i * 3 + 2] * b.out.z;
      for (let i = 0; i < N; i++) {
        p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        n.set(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]);
        // (the side that faces in)
        const s = b.out ? null : this.way.nearest(p.x, p.z).s;
        if ((s ? n.x * (s.p.x - p.x) + n.y * (s.p.y + s.h * 0.45 - p.y) + n.z * (s.p.z - p.z) : way) < 0) n.negate();
        this.lightAt(p, n, c, d).toArray(bake, i * 3);
        d.toArray(from, i * 3);
        this.stone(p, n, c).toArray(col, i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('bake', new THREE.BufferAttribute(bake, 3));
      g.setAttribute('bakeDir', new THREE.BufferAttribute(from, 3));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, this.rock);
      this.group.add(m);
      this.chunks.push({ mesh: m, lo: 0, hi: SIGHT, z0: b.z0, z1: b.z1 });
    }
    for (const r of this.loose) {
      const bake = new Float32Array(r.list.length * 3);
      const from = new Float32Array(r.list.length * 3);
      r.list.forEach((it, i) => {
        this.lightAt(it.at!, null, c, d).multiplyScalar(1.2).toArray(bake, i * 3);
        d.toArray(from, i * 3);
      });
      r.geo.setAttribute('bake', new THREE.InstancedBufferAttribute(bake, 3));
      r.geo.setAttribute('bakeDir', new THREE.InstancedBufferAttribute(from, 3));
    }
  }

  /** The rock's own colour at a point on it: grey-brown, violet and rust in bands, mud on the floor. */
  protected stone(p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color): THREE.Color {
    const a = fbm(p.x * 0.12 + p.y * 0.2, p.z * 0.12) * 0.5 + 0.5;
    const band = ridged(p.y * 0.55 + fbm(p.x * 0.2, p.z * 0.2) * 1.4, p.z * 0.03);
    out.setHex(0x8d8894).lerp(CaveRockwork.TINT[0], THREE.MathUtils.clamp(a * 1.6 - 0.3, 0, 1));
    out.lerp(CaveRockwork.TINT[1], THREE.MathUtils.clamp((band - 0.62) * 2.4, 0, 0.75));
    if (n.y > 0.6) out.lerp(CaveRockwork.TINT[2], Math.min(1, (n.y - 0.6) * 2.2));
    return out;
  }
  private static readonly TINT = [new THREE.Color(0x706a82), new THREE.Color(0x94786c), new THREE.Color(0x6f675f)];

  /** Loose rock, instanced: lit once every light's in. */
  protected loose: { geo: THREE.BufferGeometry; list: Inst[] }[] = [];

  /** Many of one thing, in lengths of the cave, each drawn only when it's in sight. */
  protected instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: Inst[], hi = SIGHT): void {
    const cells = new Map<number, Inst[]>();
    for (const it of items) {
      const k = Math.floor(it.m.elements[14] / 18);
      const l = cells.get(k);
      if (l) l.push(it);
      else cells.set(k, [it]);
    }
    for (const [k, list] of cells) {
      let g = geo;
      if (mat === this.rock || mat === this.loosen) {
        g = new THREE.BufferGeometry();
        for (const a of ['position', 'normal', 'color']) g.setAttribute(a, geo.getAttribute(a));
        g.setIndex(geo.getIndex());
        this.loose.push({ geo: g, list });
      }
      const im = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((it, i) => {
        im.setMatrixAt(i, it.m);
        if (it.c) im.setColorAt(i, it.c);
      });
      im.computeBoundingSphere();
      this.group.add(im);
      this.chunks.push({ mesh: im, lo: 0, hi, z0: k * 18, z1: k * 18 + 18 });
    }
  }

  /** The rock over (x, z): where, and which way it faces. */
  protected roofOver(x: number, z: number): { p: THREE.Vector3; n: THREE.Vector3 } | null {
    this.rc.set(new THREE.Vector3(x, this.way.floor(x, z) + 1.4, z), new THREE.Vector3(0, 1, 0));
    this.rc.far = 18;
    const hit = this.rc.intersectObjects(this.shootables, false)[0];
    if (!hit?.face) return null;
    const n = hit.face.normal.clone();
    if (n.y > 0) n.negate();
    return { p: hit.point, n };
  }

  /** A lump of broken rock, a metre or so through. */
  protected rubble(shade = 0.4): THREE.BufferGeometry {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(0.72 + ridged(v.x * 1.1 + 3, v.y * 1.1 + v.z) * 0.5);
      p.setXYZ(i, v.x, v.y * 0.72, v.z);
    }
    g = g.toNonIndexed();
    g.computeVertexNormals();
    g = mergeVertices(g);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(shade), 3));
    return g;
  }

  protected rc = new THREE.Raycaster();
  /**
   * The rock as drawn near `p` (wallPoint's is the passage's smooth outline;
   * the real wall bulges in front of it or folds back behind): found by
   * looking back at it along `n` from in front. `lift` off it.
   */
  protected onRock(p: THREE.Vector3, n: THREE.Vector3, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
    return this.findRock(p, n, lift) ?? { p: p.clone().addScaledVector(n, lift), n: n.clone() };
  }

  /** The same, or null where there's no rock to be found that way. */
  protected findRock(p: THREE.Vector3, n: THREE.Vector3, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } | null {
    this.rc.set(p.clone().addScaledVector(n, 1.8), n.clone().negate());
    this.rc.far = 3.6;
    const hit = this.rc.intersectObjects(this.shootables, false)[0];
    if (!hit || !hit.face || Math.abs(hit.distance - 1.8) > 1.2) return null;
    const nn = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (nn.dot(n) < 0) nn.negate();
    return { p: hit.point.clone().addScaledVector(nn, lift), n: nn };
  }
}

/** Under rock: no light from off in the sky gets to it. */
function inside<M extends THREE.Material>(mat: M): M {
  const was = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    was.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)/, '#if 0'));
  };
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key.call(mat) + '|inside';
  return mat;
}

/**
 * The cave's rock, not a picture but what it's made from: red its height
 * (lumps, cracks, grain), green where the wet's got to, blue the threads
 * that grow through it (where it crosses the middle). Seamless.
 */
export function caveRock(): THREE.CanvasTexture {
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const P = 6;
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const u = (i / S) * P;
      const v = (j / S) * P;
      const a = periodicFbm(u, v, P, 3);
      const b = periodicFbm(u * 2 + 5, v * 2 + 1, P * 2, 3);
      // Cracks: where two folds of noise meet, warped by a third
      const k = Math.abs(periodicFbm(u + a * 0.9, v + b * 0.9, P, 3) - 0.44);
      const crack = Math.min(1, k * 26);
      const grain = periodicFbm(u * 9, v * 9, P * 9, 2) - 0.37;
      const pit = Math.max(0, periodicFbm(u * 4 + 3, v * 4, P * 4, 2) - 0.47) * 0.9;
      const h = 0.22 + a * 0.52 + b * 0.34 + grain * 0.34 - (1 - crack) * 0.22 - pit;
      const o = (j * S + i) * 4;
      img.data[o] = Math.max(0, Math.min(255, h * 255));
      img.data[o + 1] = Math.max(0, Math.min(255, (periodicFbm(u + 2, v + 3, P, 4) * 1.15 - 0.04) * 255));
      img.data[o + 2] = Math.max(0, Math.min(255, (periodicFbm(u + b * 0.5 + 1, v + a * 0.7, P, 3) * 1.12) * 255));
      img.data[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // (no anisotropy: it's read nine times a pixel, and that was a third of the cave's frame)
  return t;
}
