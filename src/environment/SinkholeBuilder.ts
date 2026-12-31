import { glowSprite } from '../entities/AlienCreatures';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from '../core/mergeVertices';
import type { Collider } from './OfficeLevelBuilder';
import { fbm, frondTexture, ridged, type Level16Data } from './Level16Builder';
import { air, clearAir, part, whole } from './AlienAir';
import { quickRay } from './QuickRay';
import { hard, shelfClump } from './AlienCrag';
import { SinkholePassage, type WayIn } from './SinkholePassage';
import { buildGateHouse, type Gate } from './GateHouse';
import { capCluster, crystalCluster, dripstone, fernGeometry, giantMushroom, leviathan, moundGeometry, rng, shelf as shelfPlate, spores, tube, tuftGeometry, bulbStalk } from './AlienFlora';
import { NOISE, TILE, bedRock, noisePicture, sinkRock, type RockUniforms } from './SinkRock';
import {
  BEDS,
  DENS,
  GATE,
  HOLE,
  HOLE_R,
  LEDGES,
  OPEN,
  POOL,
  RING,
  ROOF,
  SHY,
  SUN,
  TOP,
  TUNNEL,
  angleOf,
  bedAt,
  bedQ,
  bedY,
  edgeAt,
  edgeD,
  edgeS,
  floorY,
  holeAt,
  inTunnel,
  upTunnel,
  SEALED,
  WAY_IN,
  ledgeFace,
  ledgeLow,
  ledgeMean,
  ledgeTop,
  moonAt,
  offGate,
  offHole,
  onSurface,
  polar,
  roofEdge,
  roofUnder,
  roofed,
  smooth,
  surfaceY,
  trailAt,
  wallFace,
  wallMean
} from './SinkholeWorld';

/**
 * SinkholeBuilder — the great sinkhole itself: what SinkholeWorld says is
 * there, drawn, at night. Rock in beds one over another, thick courses of it
 * stood out and thin ones worn back; ledges built out of the wall course by
 * course, horns of it reaching out over the drops; half the top roofed with a
 * ragged slab of the surface, and the moon coming down past its edge; water
 * falling the height of it; and everything that's taken root down here, by
 * its own light.
 *
 * It's a big place to see all of at once, so nothing in it that stands still
 * is lit as it's drawn: the light's laid on the rock and the plants when it's
 * built. The rock's in big plain sheets, bent only where its beds are, and
 * the grain of it is a picture.
 */

export type GripKind = 'plain' | 'crust' | 'breath' | 'shy';
export interface GripSpot {
  at: THREE.Vector3;
  /** Out of the rock it's grown on. */
  n: THREE.Vector3;
  kind: GripKind;
}
export interface SinkExtras {
  /** The last of the cave, that he comes in by. */
  wayIn: WayIn;
  /** The rock as triangles, for loose bodies. */
  caveTri: { pos: Float32Array; idx: Uint32Array };
  eggs: { mesh: THREE.Group; at: THREE.Vector3; eaten: boolean }[];
  drips: { top: THREE.Vector3; floor: number; t: number; every: number }[];
  lightAt: (p: THREE.Vector3, out: THREE.Color, dir?: THREE.Vector3) => THREE.Color;
  grips: GripSpot[];
  /** The mat of roots stopping up the hole in the roof, and the knots that hold it there. */
  mat: { group: THREE.Group; knots: { mesh: THREE.Mesh; at: THREE.Vector3; hp: number }[] };
  /** What moves by the clock: the falls, the pool, the beams (uT); the second beam's strength (uK). */
  clocks: THREE.ShaderMaterial[];
  beam2: THREE.ShaderMaterial;
  beam1: THREE.ShaderMaterial;
  eyes: { obj: THREE.Object3D; at: THREE.Vector3 }[];
  /** Where the falls land. */
  falls: { foot: THREE.Vector3; top: THREE.Vector3 };
  skyMat: THREE.ShaderMaterial;
  /** What the rock's drawn with (how much of the moon's in at the hole). */
  rockU: RockUniforms;
  /** Not worth drawing from further off than this. */
  small: { o: THREE.Object3D; at: THREE.Vector3; far: number }[];
  /** What's up on the surface: nothing of it to be seen from far down. */
  above: THREE.Group;
  /** The way home, out along the trail. */
  home: Gate;
}

interface Light {
  p: THREE.Vector3;
  c: THREE.Color;
  r: number;
  k: number;
}
interface Sown {
  m: THREE.Matrix4;
  c?: THREE.Color;
}
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1);
const D2R = Math.PI / 180;
/** The stone's own colours, bed by bed: slate, plum, a green one, near black, a pale one. */
const STONE = [[0.3, 0.33, 0.47], [0.37, 0.29, 0.45], [0.23, 0.33, 0.4], [0.2, 0.2, 0.31], [0.42, 0.4, 0.53], [0.29, 0.25, 0.41], [0.25, 0.3, 0.45]];
/** The moon, on the rock. */
const MOON = new THREE.Color(0.62, 0.8, 1.15);

/** A plant's share of the light that's been laid on the rock it stands on (`stand`, per plant); none of the lights from off in the sky. */
function shaded<M extends THREE.Material>(mat: M): M {
  mat.onBeforeCompile = ((was) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
    was.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 stand; varying vec3 vStand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStand = stand;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStand;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vStand * (0.62 + 0.38 * normal.y);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)/, '#if 0'));
  })(mat.onBeforeCompile);
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key.call(mat) + '|stand';
  return mat;
}

// ================================================================ sheets of it

interface Sheet {
  nc: number;
  nr: number;
  /** Where corner (i, j) is; how open to the light. */
  at: (i: number, j: number, p: THREE.Vector3) => number;
  /** Its colour, if it isn't the stone's own for its height. */
  tone?: (i: number, j: number, p: THREE.Vector3, ao: number, c: THREE.Color) => void;
  /** Where on the picture. */
  uv: (i: number, j: number, p: THREE.Vector3) => [number, number];
  /** Rows the rock breaks along: the light on one side of it nothing to do with the light on the other. */
  cut?: (j: number) => boolean;
  /** Its last column's its first. */
  closed?: boolean;
  flip?: boolean;
  /** So many columns to a piece; the rows it's cut into pieces at. */
  per?: number;
  bands?: number[];
  skip?: (p: THREE.Vector3) => boolean;
}
/** A sheet of rock, in pieces: each with bounds of its own to be left out by. */
function sheet(o: Sheet): THREE.BufferGeometry[] {
  const { nc, nr } = o;
  const n = nr + 1;
  const N = (nc + 1) * n;
  const P = new Float32Array(N * 3);
  const C = new Float32Array(N * 3);
  const U = new Float32Array(N * 2);
  const p = V(0, 0, 0);
  const c = new THREE.Color();
  for (let i = 0; i <= nc; i++)
    for (let j = 0; j <= nr; j++) {
      const k = i * n + j;
      const ao = o.at(i, j, p);
      p.toArray(P, k * 3);
      if (o.tone) o.tone(i, j, p, ao, c);
      else tone(p, ao, c);
      c.toArray(C, k * 3);
      const uv = o.uv(i, j, p);
      U[k * 2] = uv[0];
      U[k * 2 + 1] = uv[1];
    }
  // Which way each corner faces: on the side of it below the row, and above
  const lo = new Float32Array(N * 3);
  const hi = new Float32Array(N * 3);
  const dead = new Uint8Array(nc * nr);
  const e = V(0, 0, 0);
  const f = V(0, 0, 0);
  const s = o.flip ? -1 : 1;
  const add = (to: Float32Array, k: number): void => {
    to[k * 3] += e.x;
    to[k * 3 + 1] += e.y;
    to[k * 3 + 2] += e.z;
  };
  for (let i = 0; i < nc; i++)
    for (let j = 0; j < nr; j++) {
      const a = i * n + j;
      const b = a + n;
      if (o.skip) {
        p.set(0, 0, 0);
        for (const k of [a, b, a + 1, b + 1]) p.add(e.fromArray(P, k * 3));
        if (o.skip(p.multiplyScalar(0.25))) {
          dead[i * nr + j] = 1;
          continue;
        }
      }
      e.fromArray(P, (b + 1) * 3).sub(f.fromArray(P, a * 3));
      f.fromArray(P, (a + 1) * 3);
      f.x -= P[b * 3];
      f.y -= P[b * 3 + 1];
      f.z -= P[b * 3 + 2];
      e.cross(f).multiplyScalar(s);
      add(hi, a);
      add(hi, b);
      add(lo, a + 1);
      add(lo, b + 1);
    }
  if (o.closed)
    for (const w of [lo, hi])
      for (let j = 0; j < n * 3; j++) w[j] = w[nc * n * 3 + j] = w[j] + w[nc * n * 3 + j];
  const cut = Array.from({ length: n }, (_, j) => j > 0 && j < nr && !!o.cut?.(j));
  for (let k = 0; k < N; k++) {
    e.fromArray(lo, k * 3);
    f.fromArray(hi, k * 3);
    if (!cut[k % n]) {
      e.add(f);
      f.copy(e);
    }
    if (e.lengthSq() < 1e-12) e.copy(f);
    if (f.lengthSq() < 1e-12) f.copy(e);
    e.normalize().toArray(lo, k * 3);
    f.normalize().toArray(hi, k * 3);
  }
  const out: THREE.BufferGeometry[] = [];
  const per = o.per ?? nc;
  const bands = [0, ...(o.bands ?? []), nr];
  for (let i0 = 0; i0 < nc; i0 += per)
    for (let b = 0; b + 1 < bands.length; b++) {
      const i1 = Math.min(nc, i0 + per);
      const [j0, j1] = [bands[b], bands[b + 1]];
      const pos: number[] = [];
      const nrm: number[] = [];
      const col: number[] = [];
      const uv: number[] = [];
      // (a row it breaks along: its corners twice over)
      const below: number[] = [];
      const above: number[] = [];
      let m = 0;
      for (let j = j0; j <= j1; j++) {
        below.push(m++);
        above.push(cut[j] && j > j0 && j < j1 ? m++ : m - 1);
      }
      const wide = m;
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const k = i * n + j;
          const twice = above[j - j0] !== below[j - j0];
          for (let q = 0; q < (twice ? 2 : 1); q++) {
            const w = twice ? (q ? hi : lo) : j === j0 ? hi : lo;
            pos.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
            nrm.push(w[k * 3], w[k * 3 + 1], w[k * 3 + 2]);
            col.push(C[k * 3], C[k * 3 + 1], C[k * 3 + 2]);
            uv.push(U[k * 2], U[k * 2 + 1]);
          }
        }
      const idx: number[] = [];
      for (let i = i0; i < i1; i++)
        for (let j = j0; j < j1; j++) {
          if (dead[i * nr + j]) continue;
          const a = (i - i0) * wide + above[j - j0];
          const a1 = (i - i0) * wide + below[j - j0 + 1];
          if (o.flip) idx.push(a, a1, a + wide, a + wide, a1, a1 + wide);
          else idx.push(a, a + wide, a1, a + wide, a1 + wide, a1);
        }
      if (!idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('tuv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      out.push(g);
    }
  return out;
}
/** The stone's colour there, by the bed it's in. */
function tone(p: THREE.Vector3, ao: number, c: THREE.Color, bed = bedAt(bedQ(angleOf(p.x, p.z), p.y))): THREE.Color {
  const s = STONE[(bed * 3) % STONE.length];
  const k = smooth(0, 0.3, ao) * (0.35 + 0.75 * Math.min(1.25, ao)) * (BEDS[bed].hard ? 1 : 0.72) * (0.9 + 0.35 * fbm(p.x * 0.09 + 3, p.z * 0.09 + p.y * 0.05, 2));
  return c.setRGB(s[0] * k, s[1] * k, s[2] * k);
}
const round = (deg: number, y: number): [number, number] => [(deg * D2R * RING) / TILE, y / TILE];
const flat = (_i: number, _j: number, p: THREE.Vector3): [number, number] => [p.x / TILE, p.z / TILE];

/** A piece of its own, ready to go in with the rock: its colour, and the picture laid on it from whichever side it faces. */
function piece(g: THREE.BufferGeometry, m?: THREE.Matrix4, ao: (p: THREE.Vector3) => number = () => 0.85, paint?: (p: THREE.Vector3, c: THREE.Color) => void): THREE.BufferGeometry {
  const c = g.clone();
  for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
  if (m) c.applyMatrix4(m);
  const P = c.getAttribute('position') as THREE.BufferAttribute;
  if (!c.index) c.setIndex([...Array(P.count).keys()]);
  if (!c.getAttribute('normal')) c.computeVertexNormals();
  // (inside out: turned the right way)
  const I = c.index!;
  const a = V(0, 0, 0);
  const b = V(0, 0, 0);
  const d = V(0, 0, 0);
  let vol = 0;
  for (let i = 0; i < I.count; i += 3) vol += a.fromBufferAttribute(P, I.getX(i)).dot(b.fromBufferAttribute(P, I.getX(i + 1)).cross(d.fromBufferAttribute(P, I.getX(i + 2))));
  const Nm = c.getAttribute('normal') as THREE.BufferAttribute;
  if (vol < 0) {
    const w = I.array.slice();
    for (let i = 0; i < w.length; i += 3) [w[i], w[i + 1]] = [w[i + 1], w[i]];
    c.setIndex(new THREE.BufferAttribute(w, 1));
    c.computeVertexNormals();
  }
  const col = new THREE.Color();
  const at = new Map<number, number>();
  const pos: number[] = [];
  const nrm: number[] = [];
  const cl: number[] = [];
  const uv: number[] = [];
  const J = c.index!;
  const idx = new Uint32Array(J.count);
  for (let i = 0; i < J.count; i += 3) {
    const t = [J.getX(i), J.getX(i + 1), J.getX(i + 2)];
    b.fromBufferAttribute(P, t[1]).sub(a.fromBufferAttribute(P, t[0]));
    b.cross(d.fromBufferAttribute(P, t[2]).sub(a));
    const [x, y, z] = [Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)];
    const w = y > x * 1.15 && y > z * 1.15 ? 0 : x > z ? (b.x > 0 ? 1 : 2) : b.z > 0 ? 3 : 4;
    for (let k = 0; k < 3; k++) {
      const key = t[k] * 5 + w;
      let n = at.get(key);
      if (n === undefined) {
        at.set(key, (n = pos.length / 3));
        a.fromBufferAttribute(P, t[k]);
        pos.push(a.x, a.y, a.z);
        nrm.push((c.getAttribute('normal') as THREE.BufferAttribute).getX(t[k]), (c.getAttribute('normal') as THREE.BufferAttribute).getY(t[k]), (c.getAttribute('normal') as THREE.BufferAttribute).getZ(t[k]));
        if (paint) paint(a, col);
        else tone(a, ao(a), col);
        cl.push(col.r, col.g, col.b);
        uv.push((w === 0 ? a.x : w === 1 ? -a.z : w === 2 ? a.z : w === 3 ? a.x : -a.x) / TILE, (w === 0 ? a.z : a.y) / TILE);
      }
      idx[i + k] = n;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  out.setAttribute('tuv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
/** A tube with nothing on it but its shape. */
function bare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

export class SinkholeBuilder {
  private group = new THREE.Group();
  /** The rim's plain and what's off beyond it. */
  private above = new THREE.Group();
  private small: SinkExtras['small'] = [];
  private shootables: THREE.Object3D[] = [];
  private colliders: Collider[] = [];
  private lights: Light[] = [];
  private lit = new Map<number, Light[]>();
  private rock!: THREE.MeshLambertMaterial;
  private rockU!: RockUniforms;
  private noise!: THREE.DataTexture;
  private bio!: THREE.Material;
  private leaf!: THREE.Material;
  private frond!: THREE.Material;
  /** The rock, by the lump it'll be drawn in, waiting for all the lights before its own is laid on it. */
  private lots = new Map<string, { list: THREE.BufferGeometry[]; hit: boolean }>();
  private tri: { pos: number[]; idx: number[] } = { pos: [], idx: [] };
  private R = rng(4242);

  build(): Level16Data & SinkExtras {
    const rockT = bedRock();
    this.noise = noisePicture();
    this.rockU = { uRock: { value: rockT }, uN: { value: this.noise }, uMoonDir: { value: SUN.clone() }, uMoonC: { value: MOON.clone() }, uHoleK: { value: 0 } };
    this.rock = sinkRock(this.rockU);
    const plant = (o: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
    const frondT = frondTexture();
    this.bio = air(shaded(plant({})), { lum: true, own: true, plain: true });
    this.frond = air(shaded(plant({ map: frondT, alphaTest: 0.45 })), { sway: 0.05, own: true, plain: true });
    this.leaf = air(shaded(plant({})), { lum: true, own: true, plain: true, sway: 0.06 });
    clearAir();
    // Where the moon lands, thrown back across the shaft
    this.lights.push({ p: polar(118, 25, 82), c: new THREE.Color(0.55, 0.72, 1), r: 46, k: 3.4 });
    this.lights.push({ p: polar(118, 27, 62), c: new THREE.Color(0.5, 0.66, 1), r: 38, k: 2 });
    // The pool: something in it that shines
    this.shine(V(POOL.x, 0.6, POOL.z), 0x2ad0e0, 21, 2.6);
    this.buildWalls();
    this.buildFloor();
    LEDGES.forEach((l, i) => this.buildLedge(l, i));
    this.buildRoof();
    this.buildSurface();
    this.buildTunnel();
    const grips = this.buildHorns();
    this.buildBoulders();
    this.buildBones();
    const eggs = this.buildEggs();
    this.buildGrowth();
    this.buildRoots();
    const mat = this.buildMat();
    const gate = buildGateHouse();
    this.above.add(gate.group);
    this.colliders.push(...gate.colliders);
    this.shootables.push(...gate.shootables);
    for (const l of gate.spill) this.shine(l.p, l.c, l.r, l.k);
    const eyes = this.buildEyes();
    const clocks: THREE.ShaderMaterial[] = [];
    const falls = this.buildFalls(clocks);
    const { beam1, beam2 } = this.buildBeams(clocks);
    const skyMat = this.buildSky();
    clocks.push(skyMat);
    this.group.add(spores(130, 30, 20, [0x7fe8ff, 0xb9a0ff, 0x8affd8], 0.8));
    this.layLight();
    this.group.add(this.above);
    const dummyMat = (u: Record<string, { value: unknown }>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms: u });
    const far = V(0, -999, 999);
    const drips: SinkExtras['drips'] = ([[150, 19, 6], [214, 27, 5], [262, 26, 3], [184, 25, 4], [84, 21, -1]] as const).map(([a, r, l]) => {
      const p = polar(a, r);
      const top = l < 0 ? ROOF - 0.5 : Math.min(ROOF - 0.5, LEDGES[l].y + 22);
      return { top: p.clone().setY(top), floor: this.under(p.x, p.z, l < 0 ? 0 : LEDGES[l].y), t: Math.random() * 3, every: 1.6 + Math.random() * 2.4 };
    });
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      start: (() => {
        const s = WAY_IN.samples[SEALED + 10];
        return { pos: V(s.p.x, floorY(s.p.x, s.p.z), s.p.z), yaw: Math.atan2(-s.t.x, -s.t.z) };
      })(),
      door: { slab: new THREE.Object3D(), collider: { box: new THREE.Box3(far, far), disabled: true }, button: far.clone(), buttonMat: new THREE.MeshStandardMaterial(), light: new THREE.PointLight(), open: () => {} },
      tablet: { obj: new THREE.Object3D(), at: far.clone(), beacon: new THREE.MeshStandardMaterial() },
      portal: { group: new THREE.Group(), disc: dummyMat({ uT: { value: 0 }, uK: { value: 0 } }), at: V(GATE.x, GATE.y, GATE.z) },
      trunks: [],
      water: dummyMat({ uT: { value: 0 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } }),
      bubbleSpots: [{ x: POOL.x, z: POOL.z, y: POOL.y, r: 4 }],
      sky: dummyMat({ uT: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2() } }),
      planets: [],
      far: [],
      dispose: () => {
        gate.dispose();
        this.wayIn.dispose();
        [rockT, this.noise, frondT].forEach((t) => t.dispose());
      },
      terrain: this.shootables[0] as THREE.Mesh,
      mapCanvas: this.buildMap(),
      mapBounds: { x0: -40, x1: 40, z0: -40, z1: 56 },
      specimens: [],
      station: { update: () => {} },
      chunks: [],
      trapSpots: [polar(160, 15), polar(228, 19), polar(330, 16)].map((p) => p.setY(floorY(p.x, p.z))),
      note: { at: far.clone(), obj: new THREE.Object3D(), cologne: far.clone() },
      glowMats: [],
      arenaTrees: [],
      caveGate: { box: new THREE.Box3(far.clone(), far.clone()), disabled: true },
      groundFog: dummyMat({ uT: { value: 0 }, uScale: { value: 1 }, uAlpha: { value: 0 } }),
      caveTri: { pos: new Float32Array(this.tri.pos), idx: new Uint32Array(this.tri.idx) },
      eggs,
      drips,
      lightAt: (p, out, dir) => {
        this.lightAt(p, null, out, dir);
        return upTunnel(p.x, p.y, p.z) > 0 ? out.add(this.wayIn.lightAt(p, this.wc)) : out;
      },
      wayIn: this.wayIn,
      grips,
      mat,
      clocks,
      beam1,
      beam2,
      eyes,
      falls,
      skyMat,
      rockU: this.rockU,
      small: this.small,
      above: this.above,
      home: gate
    };
  }

  // ------------------------------------------------------------- the rock

  private put(g: THREE.BufferGeometry | THREE.BufferGeometry[], lot: string, hit = true): void {
    let l = this.lots.get(lot);
    if (!l) this.lots.set(lot, (l = { list: [], hit }));
    if (Array.isArray(g)) l.list.push(...g);
    else l.list.push(g);
  }
  /** A coarse sheet of it for loose bodies to land on. */
  private solid(cols: number, rows: number, at: (i: number, j: number) => THREE.Vector3 | null): void {
    const { pos, idx } = this.tri;
    const b = pos.length / 3;
    const ok: boolean[] = [];
    for (let i = 0; i <= cols; i++)
      for (let j = 0; j <= rows; j++) {
        const p = at(i, j);
        ok.push(!!p);
        pos.push(p?.x ?? 0, p?.y ?? -50, p?.z ?? 0);
      }
    const n = rows + 1;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const [a, c] = [i * n + j, (i + 1) * n + j];
        if (!(ok[a] && ok[c] && ok[a + 1] && ok[c + 1])) continue;
        idx.push(b + a, b + c, b + a + 1, b + c, b + c + 1, b + a + 1);
      }
  }

  /** The heights (in the beds' own measure) a face is drawn at, `a` up to `b`: either side of every break between two beds, and so far apart between them. */
  private courses(a: number, b: number, step: number): { q: number; cut: boolean }[] {
    const out: { q: number; cut: boolean }[] = [{ q: a, cut: false }];
    let last = a;
    const upTo = (q: number): void => {
      const n = Math.max(1, Math.ceil((q - last) / step));
      for (let i = 1; i < n; i++) out.push({ q: last + ((q - last) * i) / n, cut: false });
    };
    for (const k of BEDS) {
      if (k.y < a + 0.3 || k.y > b - 0.3) continue;
      upTo(k.y);
      out.push({ q: k.y - 0.02, cut: true }, { q: k.y + 0.02, cut: true });
      last = k.y;
    }
    upTo(b);
    out.push({ q: b, cut: false });
    return out;
  }

  /** The shaft's wall, all the way round and up over the rim, the way in cut through it. */
  private buildWalls(): void {
    // Closer together where there's a hole in it that he gets near
    const A: number[] = [];
    for (let a = 0; a < 359.4; ) {
      A.push(a);
      a += DENS.some((d, i) => i < 4 && Math.abs(a - d.a) < 6.5) ? 0.75 : 1.65;
    }
    A.push(360);
    const Q = this.courses(-1.4, TOP - 1.6, 1.7);
    const lip = [[0, -0.7], [0.15, -0.2], [0.7, 0.04], [2.0, 0.06], [4.4, -0.35]];
    const last = Q.length - 1;
    const nr = last + lip.length;
    const nc = A.length - 1;
    const at = (i: number, j: number, p: THREE.Vector3): number => {
      const a = A[i] % 360;
      if (j <= last) {
        const y = bedY(a, Q[j].q);
        const f = wallFace(a, y, Q[j].q);
        p.copy(polar(a, f.r, y));
        return f.ao * (0.7 + 0.3 * smooth(-0.5, 3, y));
      }
      const [o, h] = lip[j - last - 1];
      const f = wallFace(a, TOP - 1.6);
      p.copy(polar(a, f.r + o + 0.1));
      p.y = surfaceY(p.x, p.z) + h;
      return 0.9;
    };
    const parts = sheet({
      nc,
      nr,
      at,
      tone: (_i, j, p, ao, c) => void tone(p, ao, c, bedAt(Q[Math.min(last, j)].q)),
      uv: (i, _j, p) => round(A[i], p.y),
      cut: (j) => j <= last && Q[j].cut,
      closed: true,
      per: Math.ceil(nc / 8),
      bands: [0.25, 0.5, 0.75].map((k) => Math.round(last * k)),
      skip: (m) => m.z > 0 && (m.x / 5.0) ** 2 + ((m.y - TUNNEL.h * 0.5) / 3.85) ** 2 < 1
    });
    parts.forEach((g, i) => this.put(g, `wall${i}`));
    this.solid(72, 40, (i, j) => {
      const a = ((i / 72) * 360) % 360;
      const y = -1 + j * 2.82;
      const p = polar(a, wallMean(a, y), y);
      return inTunnel(p.x, p.z) && p.z > 0 && y < 4.5 ? null : p;
    });
  }

  private buildFloor(): void {
    // Rings of it, out from the middle
    const nc = 100;
    const nr = 30;
    sheet({
      nc,
      nr,
      at: (i, j, p) => {
        p.copy(polar(((i / nc) * 360) % 360, 0.02 + Math.pow(j / nr, 0.85) * 36.5));
        p.y = floorY(p.x, p.z);
        // (in under the cave's own floor)
        if (p.z > 33 && inTunnel(p.x, p.z)) p.y -= 0.4 * smooth(33.4, 35, p.z);
        const wet = 1 - smooth(POOL.r * 0.7, POOL.r * 1.5, Math.hypot(p.x - POOL.x, p.z - POOL.z));
        return 0.8 - wet * 0.4 + (ridged(p.x * 0.35, p.z * 0.35) - 0.5) * 0.35;
      },
      tone: (_i, _j, p, ao, c) => void tone(p, ao, c, 3 + 2 * Math.round(1 + 1.4 * fbm(p.x * 0.05, p.z * 0.05, 2))),
      uv: flat,
      closed: true,
      per: 25
    }).forEach((g, i) => this.put(g, `floor${i}`));
    this.solid(40, 14, (i, j) => {
      const p = polar(((i / 40) * 360) % 360, (j / 14) * 36);
      return p.setY(floorY(p.x, p.z));
    });
  }

  private buildLedge(l: (typeof LEDGES)[number], n: number): void {
    const span = l.a1 - l.a0;
    const nc = Math.round((span * Math.PI * 25) / 180 / 0.72);
    const low = l.under > 0 ? l.under : -1.2;
    const deg = (i: number): number => l.a0 + 0.12 + (i / nc) * (span - 0.24);
    // (how far it is along its lip to each corner: its ends turn in to the wall)
    const run = [0];
    const [now, was] = [V(0, 0, 0), V(0, 0, 0)];
    for (let i = 0; i <= nc; i++) {
      const a = deg(i);
      now.copy(polar(a, Math.min(36, ledgeMean(l, a))));
      if (i) run.push(run[i - 1] + now.distanceTo(was));
      was.copy(now);
    }
    // Its face, the lip down to where it runs back into the wall, broken along the beds the wall is
    const Q = this.courses(low - 3.2, l.y + 3.2, 1.35);
    this.put(
      sheet({
        nc,
        nr: Q.length - 1,
        at: (i, j, p) => {
          const a = deg(i);
          const y = Math.max(ledgeLow(l, a), Math.min(l.y, bedY(a, Q[j].q)));
          const f = ledgeFace(l, a, y, Math.abs(y - l.y) < 1e-6 ? undefined : Q[j].q);
          p.copy(polar(a, Math.min(f.r, 37.5), y));
          if (y > l.y - 0.02) p.y = ledgeTop(l, p.x, p.z);
          return f.ao * (0.62 + 0.38 * (1 - smooth(2, 10, l.y - y)));
        },
        tone: (_i, j, p, ao, c) => void tone(p, ao, c, bedAt(Q[j].q)),
        // (as long as it is down the slope of it, not just how far down)
        uv: (i, _j, p) => [(run[i] + n * 9) / TILE, (p.y - (Math.hypot(p.x, p.z) - Math.min(36, ledgeMean(l, deg(i)))) * 0.85) / TILE],
        cut: (j) => Q[j].cut
      }),
      `ledge${n}`
    );
    // Its top, from the lip back into the wall
    const depth = 11;
    this.put(
      sheet({
        nc,
        nr: depth,
        at: (i, j, p) => {
          const a = deg(i);
          const r0 = Math.min(37, ledgeFace(l, a, l.y).r);
          const r1 = Math.max(r0 + 0.02, wallMean(a, l.y) + 3.4);
          p.copy(polar(a, r0 + (r1 - r0) * Math.pow(j / depth, 1.15)));
          p.y = ledgeTop(l, p.x, p.z);
          return 0.68 + 0.4 * ridged(p.x * 0.3, p.z * 0.3) - 0.25 * smooth(30, 34, Math.hypot(p.x, p.z));
        },
        tone: (_i, _j, p, ao, c) => void tone(p, ao, c, 2 + n * 2),
        uv: flat
      }),
      `ledge${n}`
    );
    const m = Math.max(4, Math.round(span / 4));
    this.solid(m, 6, (i, j) => {
      const a = l.a0 + 0.2 + (i / m) * (span - 0.4);
      const r0 = Math.min(36, ledgeFace(l, a, l.y).r);
      const p = polar(a, r0 + (37 - r0) * (j / 6));
      return p.setY(ledgeTop(l, p.x, p.z));
    });
    this.solid(m, 5, (i, j) => {
      const a = l.a0 + 0.2 + (i / m) * (span - 0.4);
      const y = l.y - (j / 5) * (l.y - ledgeLow(l, a));
      return polar(a, Math.min(37, ledgeFace(l, a, y).r + 0.1), y);
    });
  }

  /** The roof over the most of it: its broken underside, its ragged edge, and the surface on top of it. */
  private buildRoof(): void {
    const S0 = -31;
    const S1 = 31;
    const nc = 72;
    const under = 30;
    const lip = 6;
    const top = 14;
    const back = (s: number): number => -Math.sqrt(Math.max(4, 35 * 35 - s * s));
    const sOf = (i: number): number => S0 + (i / nc) * (S1 - S0);
    sheet({
      nc,
      nr: under + lip + top,
      at: (i, j, p) => {
        const s = sOf(i);
        const e = roofEdge(s);
        const d0 = back(s);
        if (j <= under) {
          const d = d0 + (e - d0) * (1 - Math.pow(1 - j / under, 1.35));
          const q = roofUnder(s, d);
          p.copy(edgeAt(s, d, q.y));
          return q.ao;
        }
        if (j <= under + lip) {
          const u = (j - under) / (lip + 1);
          const y0 = roofUnder(s, e).y;
          const at = edgeAt(s, e);
          const y1 = surfaceY(at.x, at.z) - 0.2;
          const k = ridged(s * 0.3 + 3, u * 1.6);
          p.copy(edgeAt(s, e + Math.sin(u * Math.PI) * 0.7 + (k - 0.5) * 1.1, y0 + (y1 - y0) * u));
          return 0.5 + 0.6 * k;
        }
        const u = (j - under - lip) / top;
        p.copy(edgeAt(s, e + (d0 - e) * u));
        p.y = surfaceY(p.x, p.z);
        return 0.85;
      },
      uv: (_i, j, p) => (j <= under || j > under + lip ? [p.x / TILE, p.z / TILE] : [edgeS(p.x, p.z) / TILE, p.y / TILE]),
      cut: (j) => j === under || j === under + lip,
      flip: true,
      per: 36,
      skip: (m) => offHole(m) < HOLE_R - 0.15
    }).forEach((g, i) => this.put(g, `roof${i}`));
    // The hole's own sides
    const across = V(SUN.y, -SUN.x, 0).normalize();
    const other = new THREE.Vector3().crossVectors(SUN, across);
    this.put(
      sheet({
        nc: 24,
        nr: 9,
        at: (i, j, p) => {
          const a = ((i % 24) / 24) * Math.PI * 2;
          const v = -5.4 + (j / 9) * 10.6;
          const k = ridged((i % 24) * 0.21 + 13, v * 0.4);
          const r = HOLE_R + 0.3 - k * 0.4 + Math.pow(Math.abs(v) / 5.4, 4) * 1.1;
          p.copy(HOLE).addScaledVector(SUN, v).addScaledVector(across, Math.cos(a) * r).addScaledVector(other, Math.sin(a) * r);
          return 0.5 + 0.5 * k;
        },
        uv: (i, _j, p) => [(i / 24) * 2.2, p.y / TILE],
        closed: true,
        flip: true
      }),
      'roof0'
    );
    // Stalactites off it
    const drip = [0, 1, 2].map((v) => dripstone(v));
    for (let k = 0; k < 84; k++) {
      const s = S0 + 6 + this.R() * (S1 - S0 - 12);
      const e = roofEdge(s);
      const d = e - 0.8 - Math.pow(this.R(), 1.5) * (e - back(s) - 6);
      const q = roofUnder(s, d);
      const p = edgeAt(s, d, q.y + 0.35);
      if (offHole(p) < HOLE_R + 1 || Math.hypot(p.x, p.z) > 27) continue;
      const len = 0.8 + Math.pow(this.R(), 2.2) * 6.2;
      const w = 0.35 + len * 0.16;
      this.put(piece(drip[k % 3], new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, this.R() * 6), V(w * 1.7, len, w * 1.7))), 'drips');
    }
  }

  /** Out over the rim: a plain of broken rock running off to the crags round it. */
  private buildSurface(): void {
    // (closer together where he walks out over it)
    const A: number[] = [];
    for (let a = 0; a < 359.4; a += a < 32 || a > 349 ? 1.1 : 3.4) A.push(a);
    A.push(360);
    const nc = A.length - 1;
    const nr = 40;
    this.put(
      sheet({
        nc,
        nr,
        at: (i, j, p) => {
          const a = A[i] % 360;
          const u = j / nr;
          const r0 = wallFace(a, TOP - 1.6).r + 4.2;
          p.copy(polar(a, r0 + (96 - r0) * Math.pow(u, 1.45)));
          const r = Math.hypot(p.x, p.z);
          const k = ridged(p.x * 0.06 + 7, p.z * 0.06 + 2);
          p.y = surfaceY(p.x, p.z);
          return 0.6 + 0.5 * k * smooth(0, 4, Math.min(offGate(p.x, p.z), trailAt(p.x, p.z).d) + (r < 40 ? 4 : 0)) + 0.12;
        },
        uv: flat,
        closed: true
      }),
      'plain',
      false
    );
    // Off to the edge of the sky: range behind range of it
    this.put(
      sheet({
        nc: 150,
        nr: 24,
        at: (i, j, p) => {
          const a = ((i / 150) * 360) % 360;
          const r = 94 + Math.pow(j / 24, 1.25) * 330;
          p.copy(polar(a, r));
          const w = fbm(p.x * 0.011 + 3, p.z * 0.011) * 26;
          const one = Math.pow(ridged((p.x + w) * 0.0125 + 1.3, (p.z - w) * 0.0125 + 6), 2.1);
          const two = ridged(p.x * 0.034 + 9, p.z * 0.034);
          const up = smooth(92, 170, r);
          p.y = surfaceY(p.x * (94 / r), p.z * (94 / r)) + up * (one * 118 + two * two * 26 - 14) - 26 * smooth(330, 424, r);
          return 0.5 + 0.6 * two;
        },
        uv: (_i, _j, p) => [p.x / TILE / 5, p.z / TILE / 5],
        closed: true
      }),
      'plain',
      false
    );
  }

  /** The way in: the last of the cave (its own rock: SinkholePassage), opening out of the wall. */
  private buildTunnel(): void {
    const way = (this.wayIn = new SinkholePassage().build());
    this.group.add(way.group);
    this.shootables.push(...way.shootables);
    const b = this.tri.pos.length / 3;
    for (const n of way.tri.pos) this.tri.pos.push(n);
    for (const n of way.tri.idx) this.tri.idx.push(b + n);
    // Its mouth: broken rock all round it
    for (let k = 0; k < 24; k++) {
      const a = -0.35 + ((k + this.R() * 0.9) / 24) * (Math.PI + 0.7);
      const big = Math.pow(this.R(), 2);
      const o = 0.2 + this.R() * 0.5 + big * 0.9;
      const x = Math.cos(a) * (5.0 + o);
      const y = TUNNEL.h * 0.5 + Math.sin(a) * (3.9 + o);
      this.put(this.boulder(300 + k, V(x, y, 33.1 + this.R() * 0.6 - Math.abs(x) * 0.09), 0.6 + big * 1.3), 'tunnel');
    }
    // (as many numbers as there used to be drawn here: everything sown after this stays where it's always been)
    for (let k = 0; k < 96; k++) this.R();
    const R = rng(909);
    // ...and some of it fallen in over the cave's own floor, where the one runs into the other
    for (let k = 0; k < 16; k++) {
      const z = 32.6 + R() * 3.6;
      const x = (R() < 0.5 ? -1 : 1) * (2.9 + R() * 1.5);
      this.put(this.boulder(340 + k, V(x, floorY(x, z) + 0.05, z), 0.14 + R() ** 2 * 0.6), 'tunnel');
    }
    // (and grit and flat bits of it right across, so there's no line to be seen where the floors meet)
    for (let k = 0; k < 64; k++) {
      const x = (R() * 2 - 1) * 4.2;
      const z = 33.9 + (R() + R() - 1) * 1.5 + Math.sin(x * 1.1) * 0.35;
      const s = 0.07 + R() ** 2 * (Math.abs(x) < 1.6 ? 0.14 : 0.3);
      this.put(this.boulder(360 + (k % 24), V(x, floorY(x, z) - s * 0.35, z), s), 'tunnel');
    }
    this.shine(V(-1.7, 2.6, 36), 0x3ab0f0, 7, 0.9);
  }

  private wayIn!: WayIn;
  private wc = new THREE.Color();

  private stones = new Map<number, THREE.BufferGeometry>();
  private boulder(k: number, at: THREE.Vector3, s: number): THREE.BufferGeometry {
    const big = s > 0.95 ? 2 : s > 0.4 ? 1 : 0;
    const v = (k % 9) + big * 9;
    let g = this.stones.get(v);
    if (!g) this.stones.set(v, (g = this.stone(k % 9, [1, 2, 4][big])));
    return piece(g, new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(new THREE.Euler(k * 0.7, k * 1.7, k * 0.31)), V(s, s, s)));
  }
  /** One broken rock, a metre in the middle. */
  private stone(k: number, n: number): THREE.BufferGeometry {
    const ico = new THREE.IcosahedronGeometry(1, n);
    ico.deleteAttribute('uv');
    ico.deleteAttribute('normal');
    const g = mergeVertices(ico);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const v = V(0, 0, 0);
    // Knocked flat on a few sides, and rough all over
    const cut = Array.from({ length: 9 }, (_, f) => {
      const a = k * 2.3 + f * 2.4;
      const e = Math.sin(f * 1.9 + k * 1.3) * 1.2;
      return { n: V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), d: 0.6 + 0.26 * Math.abs(Math.sin(k * 1.7 + f * 2.9)) };
    });
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      let r = 1 + fbm(v.x * 1.6 + k * 7.1, v.y * 1.6 + v.z * 2.1) * 0.5;
      for (const c of cut) {
        const d = c.n.dot(v);
        if (d > 0.3) r = Math.min(r, (c.d + fbm(v.x * 3 + k, v.y * 3 + v.z * 3) * 0.1) / d);
      }
      p.setXYZ(i, v.x * r, v.y * r, v.z * r);
    }
    g.computeVertexNormals();
    return hard(g);
  }

  /** What there is to stand on at (x, z) from about height `y`. */
  private under(x: number, z: number, y: number): number {
    let g = y > TOP - 5 && onSurface(x, z) ? surfaceY(x, z) : floorY(x, z);
    const deg = angleOf(x, z);
    const r = Math.hypot(x, z);
    for (const l of LEDGES) if (Math.abs(l.y - y) < 4 && deg > l.a0 && deg < l.a1 && r > ledgeFace(l, deg, l.y).r + 0.1) g = Math.max(g, ledgeTop(l, x, z));
    return g;
  }

  private buildBoulders(): void {
    let k = 100;
    // Down the foot of the walls, and out across the floor
    for (let i = 0; i < 46; i++) {
      const a = this.R() * 360;
      const p = polar(a, 22 + this.R() * 10);
      if (p.z > 0 && Math.abs(p.x) < 4.5) continue;
      const s = 0.45 + Math.pow(this.R(), 2) * 2.2;
      p.y = floorY(p.x, p.z) + s * 0.15;
      this.put(this.boulder(k++, p, s), `floor${Math.floor(a / 90)}`);
      if (s > 0.9) this.colliders.push({ box: new THREE.Box3(V(p.x - s * 0.62, p.y - 1, p.z - s * 0.62), V(p.x + s * 0.62, p.y + s * 0.6, p.z + s * 0.62)) });
    }
    // On the ledges, back against the wall mostly
    LEDGES.forEach((l, n) => {
      for (let i = 0; i < 10; i++) {
        const a = l.a0 + 3 + this.R() * (l.a1 - l.a0 - 6);
        const e = ledgeMean(l, a);
        if (e > 30) continue;
        const p = polar(a, e + 0.8 + (1 - Math.pow(this.R(), 2.2)) * (31 - e));
        const s = 0.18 + Math.pow(this.R(), 2.5) * 0.95;
        p.y = ledgeTop(l, p.x, p.z) + s * 0.1;
        this.put(this.boulder(k++, p, s), `ledge${n}`);
        if (s > 0.55) this.colliders.push({ box: new THREE.Box3(V(p.x - s * 0.6, p.y - 0.6, p.z - s * 0.6), V(p.x + s * 0.6, p.y + s * 0.55, p.z + s * 0.6)) });
      }
    });
    // Up on the surface
    for (let i = 0; i < 60; i++) {
      const p = polar(this.R() * 360, 30 + this.R() * 34);
      const s = 0.3 + Math.pow(this.R(), 2.6) * 2.6;
      p.y = surfaceY(p.x, p.z) + s * 0.1;
      if (Math.abs(angleOf(p.x, p.z) - 13) < 9 && Math.hypot(p.x, p.z) < 40) continue;
      if (trailAt(p.x, p.z).d < 3 + s * 1.2 || offGate(p.x, p.z) < 2.5 + s) continue;
      this.put(this.boulder(k++, p, s), 'rim');
    }
    // Along the trail, where it's cut through
    for (let i = 0; i < 34; i++) {
      const t = 0.12 + this.R() * 0.82;
      const x = 38 + t * 30;
      const c = trailAt(x, 6 + t * 8);
      const s = 0.25 + Math.pow(this.R(), 2.2) * 1.5;
      const p = V(c.x + (this.R() - 0.5) * 3, 0, c.z + (i % 2 ? 1 : -1) * (4.2 + s * 1.1 + this.R() * 3.4));
      if (offGate(p.x, p.z) < 3 + s) continue;
      p.y = surfaceY(p.x, p.z) + s * 0.08;
      this.put(this.boulder(k++, p, s), 'rim');
    }
  }

  // ------------------------------------------------------------- what the grabber takes hold of

  /** Horns of rock out over the drops from the wall, and on the end of each the flesh. */
  private buildHorns(): GripSpot[] {
    const out: GripSpot[] = [];
    const horn = (deg: number, r: number, y: number, kind: GripKind, from: { r: number; y: number; deg?: number }, thick = 1): void => {
      const tip = polar(deg, r, y);
      const root = polar(from.deg ?? deg, from.r, from.y);
      const mid = root.clone().lerp(tip, 0.55);
      mid.y = Math.max(root.y, tip.y) + 1.6;
      const crook = tip.clone().add(V(0, 1.5, 0)).addScaledVector(polar(deg, 1), 0.5);
      const c = new THREE.CatmullRomCurve3([root, mid, crook, tip.clone().add(V(0, 0.35, 0))]);
      const g = tube(c, 26, 10, (u, a) => {
        const k = ridged(u * 3.4 + deg, a * 0.7 + 5);
        return thick * (1.75 - 1.32 * Math.pow(u, 0.7)) * (1.12 - k * 0.3) + 0.1 * Math.sin(u * 40);
      });
      this.put(piece(hard(bare(g)), undefined, (p) => 0.8 + 0.35 * fbm(p.x, p.y + p.z)), `horn${out.length}`);
      out.push({ at: tip, n: V(0, -1, 0), kind });
      this.tips.push(tip);
      this.shine(tip.clone().add(V(0, -0.8, 0)), 0xff3a86, 10, 2.6);
    };
    horn(37, 19.8, 22.2, 'plain', { r: 34, y: 24.5 });
    horn(344, 19.2, 40.4, 'crust', { r: 33.5, y: 42.6 });
    // (out of the falls' end of the third ledge: one, and on to the next)
    horn(234, 17.6, 51, 'plain', { r: 35, y: 53.5 }, 1.1);
    horn(203, 19.4, 62.4, 'plain', { r: 35, y: 65 });
    // (rooted well round from the fifth ledge: off that, there's to be nothing between him and the knots)
    horn(208, 19.6, 84.3, 'breath', { deg: 198, r: 34.5, y: 88 }, 0.9);
    // (the shy one's on the end of a root of rock hanging from the roof)
    {
      const c = new THREE.CatmullRomCurve3([polar(177, 21.2, ROOF + 1.4), polar(176, 20.6, ROOF - 3), polar(177, 20.0, ROOF - 5.2), SHY.clone().add(V(0, 0.3, 0))]);
      const g = tube(c, 22, 10, (u, a) => 1.25 - 0.9 * Math.pow(u, 0.6) + 0.1 * Math.sin(u * 30 + a * 2) + 0.12 * Math.sin(a * 3 + u * 5));
      this.put(piece(hard(bare(g))), 'drips');
      out.push({ at: SHY.clone(), n: V(0, -1, 0), kind: 'shy' });
    }
    // (well round from the last one: let go of it and there's nothing between him and that)
    horn(33, 21.4, 104.8, 'plain', { r: 32.5, y: 104.5 }, 0.9);
    // Up on the surface, a great hook of it leaning out over the drop
    horn(12, 24.4, 118.6, 'plain', { r: 35, y: 110 }, 1.25);
    return out;
  }

  // ------------------------------------------------------------- light

  private shine(p: THREE.Vector3, color: number, r: number, k: number): void {
    this.lights.push({ p: p.clone(), c: new THREE.Color(color), r, k });
  }
  private static key(x: number, y: number, z: number): number {
    return (Math.floor(x / 10) + 20) * 10000 + (Math.floor(y / 10) + 20) * 100 + Math.floor(z / 10) + 20;
  }
  /** Points across the open mouth, for how much of the sky a place can see. */
  private sky: THREE.Vector3[] = [];
  private lightAt(p: THREE.Vector3, n: THREE.Vector3 | null, out: THREE.Color, dir?: THREE.Vector3): THREE.Color {
    if (!this.sky.length) {
      for (let s = -22; s <= 22; s += 11) for (let d = -2; d <= 25; d += 8.5) if (Math.hypot(s, d) < 25 && d > roofEdge(s) + 0.5) this.sky.push(edgeAt(s, d, TOP + 1.5));
      const K = SinkholeBuilder.key;
      for (const l of this.lights) {
        const seen = new Set<number>();
        for (let x = l.p.x - l.r; x < l.p.x + l.r + 10; x += 10)
          for (let y = l.p.y - l.r; y < l.p.y + l.r + 10; y += 10)
            for (let z = l.p.z - l.r; z < l.p.z + l.r + 10; z += 10) {
              const k = K(Math.min(x, l.p.x + l.r), Math.min(y, l.p.y + l.r), Math.min(z, l.p.z + l.r));
              if (seen.has(k)) continue;
              seen.add(k);
              const a = this.lit.get(k);
              if (a) a.push(l);
              else this.lit.set(k, [l]);
            }
      }
    }
    out.setRGB(0, 0, 0);
    dir?.set(0, 0, 0);
    const L = SinkholeBuilder.L;
    // ---- The night sky, as much of it as there is up there
    if (p.y > TOP - 1.4 && Math.hypot(p.x, p.z) > 25) {
      const f = n ? 0.55 + 0.45 * n.y : 0.8;
      out.setRGB(0.15 * f, 0.18 * f, 0.36 * f);
      dir?.set(0, 1, 0);
    } else {
      let e = 0;
      for (const s of this.sky) {
        L.subVectors(s, p);
        const d2 = L.lengthSq();
        const d = Math.sqrt(d2);
        L.multiplyScalar(1 / d);
        const f = (45 * 2.05 * Math.max(0.05, L.y) * (n ? Math.max(0, (n.dot(L) + 0.3) / 1.3) : 0.6)) / (d2 + 60);
        e += f;
        dir?.addScaledVector(L, f * 0.3);
      }
      // (under a ledge that hangs over it: only what comes in at the side)
      const deg = angleOf(p.x, p.z);
      for (const l of LEDGES) if (l.under > 0 && p.y < l.under + 0.5 && p.y > l.under - 26 && deg > l.a0 && deg < l.a1 && Math.hypot(p.x, p.z) > l.r) e *= 0.45;
      if (inTunnel(p.x, p.z) && p.z > 29 && p.y < 7) e *= Math.exp(-(p.z - 29) * 0.4);
      e = (e * 2.5) / (1 + e * 0.9);
      out.setRGB(0.26 * e, 0.28 * e, 0.56 * e);
    }
    for (const l of this.lit.get(SinkholeBuilder.key(p.x, p.y, p.z)) ?? []) {
      L.subVectors(l.p, p);
      const d2 = L.lengthSq();
      if (d2 > l.r * l.r) continue;
      if (l.r > 30 && inTunnel(p.x, p.z) && p.z > 33) continue;
      const u = 1 - d2 / (l.r * l.r);
      const d = Math.sqrt(d2);
      L.multiplyScalar(1 / Math.max(d, 1e-3));
      const soft = l.r > 30 ? 60 : l.r > 15 ? 18 : 1 / 0.42;
      const f = ((u * u * soft * 0.42) / (soft * 0.42 + d2 * 0.42)) * l.k * (n ? Math.max(0, (n.dot(L) + 0.35) / 1.35) : 0.7);
      if (f <= 0) continue;
      out.r += l.c.r * f;
      out.g += l.c.g * f;
      out.b += l.c.b * f;
      dir?.addScaledVector(L, f);
    }
    return out;
  }
  private static readonly L = new THREE.Vector3();

  /** Lays the light on all of a piece of rock: `at`, if it isn't where it's going to be. */
  private bake(g: THREE.BufferGeometry, at?: THREE.Vector3, wall = false): void {
    const P = g.getAttribute('position') as THREE.BufferAttribute;
    const Nm = g.getAttribute('normal') as THREE.BufferAttribute;
    const light = new Float32Array(P.count * 3);
    const from = new Float32Array(P.count * 3);
    const aux = new Float32Array(P.count * 4);
    const p = V(0, 0, 0);
    const q = V(0, 0, 0);
    const n = V(0, 0, 0);
    const d = V(0, 0, 0);
    const c = new THREE.Color();
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      if (at) p.add(at);
      n.fromBufferAttribute(Nm, i);
      this.lightAt(p, n, c, d).toArray(light, i * 3);
      d.toArray(from, i * 3);
      const deep = p.y < TOP - 1.5;
      // Moss on what faces up into the light; the moon; the moon by the other way in; water
      const moss = n.y > 0.35 ? (smooth(0.35, 0.85, n.y) * (deep ? 0.5 : 0.12) + (deep ? 0.75 : 0.5) * fbm(p.x * 0.21, p.z * 0.21 + p.y * 0.1) + 0.1 * Math.min(1, light[i * 3 + 1])) * (wall ? smooth(0, 0.35, fbm(p.x * 0.09 + 5, p.z * 0.09 + p.y * 0.07)) : 1) : 0;
      const s = n.dot(SUN);
      const lit = s > -0.25 && !at;
      q.copy(p).addScaledVector(n, 0.25);
      const a = angleOf(p.x, p.z);
      const fall = Math.abs(a - 281) < 16 ? 0.6 * (1 - smooth(6, 16, Math.abs(a - 281))) : 0;
      const wet = deep && n.y < 0.8 ? smooth(0.02, 0.5, fbm(a * 0.22 + 7, p.y * 0.03, 2)) + fall : fall * 0.8;
      aux.set([moss, lit ? moonAt(q) : 0, lit && p.y > 50 ? holeAt(q) : 0, wet], i * 4);
    }
    g.setAttribute('bake', new THREE.BufferAttribute(light, 3));
    g.setAttribute('bakeDir', new THREE.BufferAttribute(from, 3));
    g.setAttribute('aux', new THREE.BufferAttribute(aux, 4));
  }

  private layLight(): void {
    for (const [name, l] of this.lots) {
      const g = l.list.length > 1 ? mergeGeometries(l.list, false)! : l.list[0];
      this.bake(g, undefined, name.startsWith('wall'));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.rock);
      m.name = name;
      (name === 'plain' || name === 'rim' ? this.above : this.group).add(m);
      if (l.hit) {
        quickRay(m);
        this.shootables.push(m);
      }
    }
    this.lots.clear();
    this.layStanding();
  }

  // ------------------------------------------------------------- what grows

  private tips: THREE.Vector3[] = [];
  private standing: THREE.InstancedMesh[] = [];
  private layStanding(): void {
    const m = new THREE.Matrix4();
    const p = V(0, 0, 0);
    const c = new THREE.Color();
    for (const im of this.standing) {
      const a = new Float32Array(im.count * 3);
      im.geometry.computeBoundingBox();
      const up = im.geometry.boundingBox!.max.y * 0.6 + 0.05;
      const down = im.geometry.boundingBox!.min.y < -0.6;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        this.lightAt(p.set(0, down ? -0.5 : up, 0).applyMatrix4(m), null, c);
        const k = moonAt(p) * 0.5;
        c.r += MOON.r * k;
        c.g += MOON.g * k;
        c.b += MOON.b * k;
        c.toArray(a, i * 3);
      }
      im.geometry.setAttribute('stand', new THREE.InstancedBufferAttribute(a, 3));
    }
    this.standing.length = 0;
  }

  /** So many of the one thing. `far`: past this it's too small to be worth drawing. */
  private inst(geo: THREE.BufferGeometry, mat: THREE.Material, list: Sown[], far = 0, tall = 24): void {
    if (!list.length) return;
    // In lumps by where they are, so what's behind him isn't drawn
    const cells = new Map<string, Sown[]>();
    for (const it of list) {
      const e = it.m.elements;
      const y = e[13];
      let k = y > TOP - 1.5 ? 'top' : `${Math.floor(((angleOf(e[12], e[14]) + 30) % 360) / 90)},${Math.floor(y / tall)}`;
      LEDGES.forEach((l, i) => {
        if (tall === 24 && Math.abs(y - l.y) < 1.6) k = `l${i === 2 ? 3 : i}`;
      });
      const a = cells.get(k);
      if (a) a.push(it);
      else cells.set(k, [it]);
    }
    for (const [k, l] of cells) {
      // (its own copy of the shape, sharing all of it: only the light on each is its own; laid at the end, once every light's in)
      const own = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(geo.attributes)) own.setAttribute(name, a);
      own.setIndex(geo.index);
      const im = new THREE.InstancedMesh(own, mat, l.length);
      this.standing.push(im);
      l.forEach((it, i) => {
        im.setMatrixAt(i, it.m);
        im.setColorAt(i, it.c ?? WHITE);
      });
      im.computeBoundingSphere();
      (k === 'top' ? this.above : this.group).add(im);
      if (far && k !== 'top') this.small.push({ o: im, at: im.boundingSphere!.center.clone(), far: far + im.boundingSphere!.radius * 0.6 });
    }
  }
  private stood(p: THREE.Vector3, s: number, sy = s, yaw = this.R() * 6.28, n?: THREE.Vector3): THREE.Matrix4 {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    if (n) q.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, n));
    return new THREE.Matrix4().compose(p, q, V(s, sy, s));
  }
  /** A place on a ledge, `u` 0 at its lip .. 1 at the wall. */
  private onLedge(i: number, deg: number, u: number): THREE.Vector3 {
    const l = LEDGES[i];
    const e = Math.min(31, ledgeFace(l, deg, l.y).r + 0.35);
    const p = polar(deg, e + (Math.max(e + 0.5, wallFace(deg, l.y + 0.8).r - 0.4) - e) * u);
    return p.setY(ledgeTop(l, p.x, p.z));
  }
  private wallAt(deg: number, y: number): { p: THREE.Vector3; n: THREE.Vector3 } {
    const f = (a: number, h: number): THREE.Vector3 => polar((a + 360) % 360, wallFace((a + 360) % 360, h).r, h);
    const p = f(deg, y);
    const a = f(deg + 0.6, y).sub(f(deg - 0.6, y));
    const b = f(deg, y + 0.35).sub(f(deg, y - 0.35));
    const n = b.cross(a).normalize();
    if (n.x * p.x + n.z * p.z > 0) n.negate();
    return { p, n };
  }

  private buildGrowth(): void {
    const R = this.R;
    const tint = (h: number, s: number, l: number): THREE.Color => new THREE.Color().setHSL(h, s, l);
    // The low stuff: thick where there's light and water
    const ferns: Sown[] = [];
    const tufts: Sown[] = [];
    const mounds: Sown[] = [];
    const bulbs: Sown[] = [];
    const caps: Sown[] = [];
    const stood = [[14, 24.6, 17], [344, 23.6, 35], [259, 25.4, 37.3], [190, 25, 57], [214, 24.6, 79], [177.5, 26, 90], [52, 24.4, 94]].map(([a, r, y]) => polar(a, r, y));
    const drop = (p: THREE.Vector3, k: number): void => {
      if (k < 0.32) ferns.push({ m: this.stood(p, 0.55 + R() * 0.75), c: tint(R() < 0.6 ? 0.44 + R() * 0.1 : 0.72 + R() * 0.1, 0.55, 0.42) });
      else if (k < 0.7) tufts.push({ m: this.stood(p, 0.6 + R() * 0.9), c: tint(0.42 + R() * 0.14, 0.5, 0.4) });
      else if (k < 0.89) mounds.push({ m: this.stood(p.clone().add(V(0, -0.08, 0)), 0.3 + R() * 0.6), c: tint(R() < 0.6 ? 0.45 + R() * 0.1 : 0.78, 0.45, 0.3) });
      else {
        const hue = [0x3ae8e0, 0x50a0ff, 0xb070ff][Math.floor(R() * 3)];
        const it = { m: this.stood(p, 0.6 + R() * 0.45), c: new THREE.Color(hue) };
        if (stood.some((q) => Math.abs(q.y - p.y) < 3 && Math.hypot(q.x - p.x, q.z - p.z) < 3.2)) return;
        bulbs.push(it);
        this.shine(p.clone().add(V(0, 0.7, 0)), hue, 5.5, 1.3);
      }
    };
    LEDGES.forEach((l, i) => {
      for (let k = 0; k < (i === 2 ? 20 : 78); k++) {
        const a = l.a0 + 2.5 + R() * (l.a1 - l.a0 - 5);
        if (ledgeMean(l, a) > 29) continue;
        // (in drifts, not sown evenly)
        const p = this.onLedge(i, a, R() < 0.35 ? R() * 0.08 : R());
        if (fbm(p.x * 0.35, p.z * 0.35 + i * 9) < -0.12) continue;
        if (DENS.some((d) => Math.abs(d.a - a) < 6 && Math.abs(d.y - l.y) < 4 && Math.hypot(p.x, p.z) > 27)) continue;
        drop(p, R());
      }
    });
    for (let k = 0; k < 230; k++) {
      const p = polar(R() * 360, 6 + R() * 25);
      const w = Math.hypot(p.x - POOL.x, p.z - POOL.z);
      if (w < POOL.r + 0.6 || (p.z > 12 && Math.abs(p.x) < 2.6)) continue;
      if (fbm(p.x * 0.22, p.z * 0.22 + 4) < -0.05) continue;
      drop(p.setY(floorY(p.x, p.z)), R());
    }
    for (let k = 0; k < 90; k++) {
      const p = polar(R() * 360, 30 + R() * 26);
      if (fbm(p.x * 0.12, p.z * 0.12) < 0 || trailAt(p.x, p.z).d < 3.4) continue;
      p.y = surfaceY(p.x, p.z);
      (R() < 0.6 ? tufts : mounds).push({ m: this.stood(p, 0.5 + R() * 0.8), c: new THREE.Color().setHSL(0.6 + R() * 0.1, 0.35, 0.36) });
    }
    this.inst(fernGeometry(), this.frond, ferns, 34);
    this.inst(tuftGeometry(), this.leaf, tufts, 30);
    this.inst(moundGeometry(), this.leaf, mounds, 38);
    this.inst(bulbStalk(), this.bio, bulbs, 46);

    // ---- Great mushrooms, in stands: over the pool's far bank, and up on the dark ledges
    const spots: [number, number, number, number][] = [
      // ledge (-1 the floor), angle, how far back, how big
      [-1, 236, 23, 1.7], [-1, 247, 26, 1.2], [-1, 224, 26.5, 1.0], [-1, 318, 25, 1.4], [-1, 327, 28, 0.95], [-1, 196, 24, 1.35], [-1, 187, 28, 0.9], [-1, 73, 27, 0.8], [-1, 276, 27, 1.1],
      [0, 44, 0.8, 0.62], [1, 336, 0.82, 0.8], [1, 331, 0.55, 0.45], [3, 264, 0.8, 0.6], [4, 167, 0.8, 0.9], [4, 171, 0.45, 0.5], [5, 236, 0.8, 0.85], [5, 230, 0.6, 0.45], [6, 150, 0.45, 0.95], [6, 146, 0.8, 0.6], [6, 171, 0.86, 0.8], [7, 48, 0.8, 0.7]
    ];
    const shrooms = [0, 1, 2].map((v) => giantMushroom(v));
    const by: Sown[][] = [[], [], []];
    spots.forEach(([i, a, back, s], k) => {
      const v = k % 3;
      const p = i < 0 ? polar(a, back) : this.onLedge(i, a, back);
      if (i < 0) p.y = floorY(p.x, p.z);
      p.y -= 0.12;
      const hue = [0x48d0f0, 0xc060e8, 0x5a90ff, 0x40e0b0][(k + (i > 3 ? 1 : 0)) % 4];
      by[v].push({ m: this.stood(p, s), c: new THREE.Color(hue).lerp(WHITE, 0.2) });
      const h = shrooms[v].h * s;
      this.shine(p.clone().add(V(0, h * 0.7, 0)), hue, 10 + s * 5, 3.4 * s);
      const st = shrooms[v].stem * s * 0.8;
      this.colliders.push({ box: new THREE.Box3(V(p.x - st, p.y - 0.5, p.z - st), V(p.x + st, p.y + h * 0.8, p.z + st)) });
    });
    by.forEach((l, v) => this.inst(shrooms[v].geo, this.bio, l));

    // ---- Shelves of fungus up the walls: thinning out toward the top, where there's a moon
    const plates: Sown[][] = [[], [], []];
    for (let k = 0; k < 104; k++) {
      const a = R() * 360;
      const y = 3 + Math.pow(R(), 1.25) * 98;
      if (DENS.some((d) => Math.abs(d.a - a) < 7 && Math.abs(d.y - y) < 4)) continue;
      const at = this.wallAt(a, y);
      const s = 0.8 + R() * 1.7;
      const hue = [0x40c8f0, 0x48e0c0, 0xa878ff, 0x5a90ff][Math.floor(R() * 4)];
      const got = shelfClump((du, dv) => this.wallAt(a + (du / RING) * 57.3, y + dv), s);
      // (none across the way in from the cave)
      if (Math.abs(at.p.x) < 8 && at.p.z > 0 && y < 12) continue;
      for (const g of got) plates[g.v % 3].push({ m: g.m, c: new THREE.Color(hue).lerp(WHITE, 0.15) });
      if (got.length) this.shine(at.p.clone().addScaledVector(at.n, 0.9), hue, 8.5, 2);
    }
    plates.forEach((l, v) => this.inst(shelfPlate(v), this.bio, l, 0, 40));

    // ---- Caps along the foot of the rock, crystals out of it on the dark side
    for (let k = 0; k < 64; k++) {
      const i = Math.floor(R() * LEDGES.length);
      const l = LEDGES[i];
      const a = l.a0 + 4 + R() * (l.a1 - l.a0 - 8);
      if (ledgeMean(l, a) > 28) continue;
      const p = this.onLedge(i, a, 0.86 + R() * 0.12);
      const hue = [0x48d0f0, 0x58e8c0, 0xa880ff][i % 3];
      caps.push({ m: this.stood(p, 1 + R() * 1.4), c: new THREE.Color(hue) });
      if (k % 2) this.shine(p.clone().add(V(0, 0.4, 0)), hue, 4.5, 1.1);
    }
    this.inst(capCluster(0), this.bio, caps, 40);
    const gems: Sown[][] = [[], []];
    for (const [a, y, s] of [[193, 14, 1.8], [152, 26, 1.4], [205, 31, 2.1], [224, 44, 2.0], [170, 50, 1.7], [30, 40, 2.2], [130, 58, 2.2], [350, 66, 2.0], [262, 60, 1.9], [212, 82, 1.3], [218, 85.5, 0.9], [224, 89, 1.6], [150, 95, 1.4], [178, 93, 0.9], [240, 93, 1.7], [100, 74, 2.0]] as const) {
      const at = this.wallAt(a, y);
      const hue = (y | 0) % 3 ? 0x9060ff : 0x4080ff;
      gems[Math.round(y) % 2].push({ m: this.stood(at.p.clone().addScaledVector(at.n, -0.25), s, s, R() * 6, at.n), c: new THREE.Color(hue) });
      this.shine(at.p.clone().addScaledVector(at.n, 0.9 * s), hue, 12, 3.2);
    }
    gems.forEach((l, v) => this.inst(crystalCluster(v), this.bio, l, 0, 60));
  }

  /** Roots, vines and rags of moss: thick over the roof's broken edge, off the ledges' lips, up the walls. */
  private buildRoots(): void {
    const R = this.R;
    // A few kinds of strand, a metre long, hanging from the origin
    const strand = (v: number): THREE.BufferGeometry => {
      const q = rng(300 + v);
      const parts: THREE.BufferGeometry[] = [];
      const c = new THREE.CatmullRomCurve3([V(0, 0.06, 0), V((q() - 0.5) * 0.05, -0.3, (q() - 0.5) * 0.05), V((q() - 0.5) * 0.09, -0.65, (q() - 0.5) * 0.09), V((q() - 0.5) * 0.05, -1, 0)]);
      parts.push(part(tube(c, 5, 3, (u) => 0.015 * (1.1 - u * 0.75)), (p, k) => void k.setRGB(0.2, 0.22, 0.28).multiplyScalar(0.8 + 0.2 * Math.sin(p.y * 40)), 0));
      if (v > 0)
        for (let k = 0; k < 9; k++) {
          const u = 0.1 + q() * 0.88;
          const at = c.getPointAt(u);
          const l = 0.06 + q() * 0.06;
          const g = new THREE.PlaneGeometry(0.026, l);
          g.translate(0, -l / 2, 0);
          g.rotateX(0.5 + q() * 0.6);
          g.rotateY(q() * 6.28);
          g.translate(at.x, at.y, at.z);
          parts.push(part(g, (_p, k2) => void k2.setRGB(0.13, 0.33, 0.36), v === 2 && k % 3 === 0 ? 0.8 : 0));
        }
      return whole(parts);
    };
    const kinds = [strand(0), strand(1), strand(2)];
    const lists: Sown[][] = [[], [], []];
    const hang = (p: THREE.Vector3, len: number, w = 1): void => {
      // (none across his face where he hangs)
      if (this.tips.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 4 && p.y > t.y - 7 && p.y - len < t.y + 2)) return;
      lists[Math.floor(R() * 3)].push({ m: new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, R() * 6), V(len * w * 0.55, len, len * w * 0.55)), c: new THREE.Color().setHSL(0.42 + R() * 0.15, 0.25, 0.55 + R() * 0.3) });
    };
    for (let k = 0; k < 250; k++) {
      const s = -25 + R() * 50;
      const e = roofEdge(s);
      if (Math.abs(e) > Math.sqrt(26 * 26 - Math.min(675, s * s))) continue;
      const d = e - R() * R() * 3;
      hang(edgeAt(s, d, roofUnder(s, d).y + 0.3), 1.6 + Math.pow(R(), 2.2) * 13);
    }
    for (let k = 0; k < 130; k++) {
      const a = R() * 360;
      const f = wallFace(a, TOP - 1.6);
      const p = polar(a, f.r - 0.05);
      if (roofed(p.x, p.z)) continue;
      hang(p.setY(TOP - 1.9), 1.5 + Math.pow(R(), 2) * 11);
    }
    for (const l of LEDGES)
      for (let k = 0; k < 34; k++) {
        const a = l.a0 + 1 + R() * (l.a1 - l.a0 - 2);
        const f = ledgeFace(l, a, l.y - 0.4);
        if (f.r > 31) continue;
        hang(polar(a, f.r - 0.08, l.y - 0.2), 0.9 + Math.pow(R(), 2) * 6);
      }
    const vine = air(shaded(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), { lum: true, own: true, plain: true });
    kinds.forEach((g, i) => this.inst(g, vine, lists[i], 52, 40));
    // The thick ones: great roots of whatever stood up there, down the walls and across the roof
    const root = (pts: THREE.Vector3[], r: number, seed: number, lot: string): void => {
      const c = new THREE.CatmullRomCurve3(pts);
      this.put(this.rooty(bare(tube(c, Math.max(8, Math.round(c.getLength() * 0.95)), 5, (u, a) => r * (1.05 - u * 0.8) * (1 + 0.16 * Math.sin(a * 3 + u * 26 + seed)))), seed), lot, false);
    };
    for (let k = 0; k < 22; k++) {
      const pts: THREE.Vector3[] = [];
      let a = (k / 22) * 360 + R() * 9;
      const n = 6 + Math.floor(R() * 9);
      let y = TOP - 0.2;
      for (let i = 0; i < n; i++) {
        const f = this.wallAt((a + 360) % 360, y);
        pts.push(f.p.addScaledVector(f.n, 0.12));
        a += (R() - 0.5) * 9;
        y -= 2.2 + R() * 3;
      }
      root(pts, 0.18 + R() * 0.3, k, 'roots');
    }
    for (let k = 0; k < 14; k++) {
      const s = -22 + (k / 13) * 44 + R() * 2;
      const e = roofEdge(s);
      const lie = (d: number, h: number): THREE.Vector3 => {
        const q = edgeAt(s, d);
        return q.setY(surfaceY(q.x, q.z) + h);
      };
      const pts = [lie(e - 6, -0.25), lie(e - 4, 0.02), lie(e - 2, 0.06), lie(e - 0.4, 0.05), edgeAt(s, e + 0.75, TOP - 1.3), edgeAt(s + (R() - 0.5) * 3, e + 0.5, ROOF - 0.5), edgeAt(s + (R() - 0.5) * 5, e - 1.5 - R() * 3, ROOF - 3 - R() * 3), edgeAt(s + (R() - 0.5) * 6, e - 2 - R() * 4, ROOF - 6 - R() * 9)];
      root(pts, 0.14 + R() * 0.18, k + 50, 'roots');
    }
  }
  private rooty(g: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
    return piece(g, undefined, undefined, (p, c) => {
      const k = 0.7 + 0.5 * fbm(p.x * 3 + seed, p.y * 2);
      c.setRGB(0.33 * k, 0.28 * k, 0.34 * k);
    });
  }

  /** The bones of what fell in once: its ribs over the way in from the cave, its skull by the pool. */
  private buildBones(): void {
    const B = leviathan((x, z) => {
      const p = V(x, 0, z).applyAxisAngle(UP, -0.35).add(V(-1, 0, 21));
      return floorY(p.x, p.z);
    });
    const m = new THREE.Matrix4().makeRotationY(-0.35).setPosition(-1, 0, 21);
    this.put(piece(B.geo, m, undefined, (p, c) => {
      const k = 0.75 + 0.5 * fbm(p.x * 1.3, p.y * 1.3 + p.z);
      c.setRGB(0.62 * k, 0.64 * k, 0.72 * k);
    }), 'bones');
    for (const f of B.feet) {
      const p = V(f.x, 0, f.z).applyMatrix4(m);
      const r = f.r * 0.85;
      this.colliders.push({ box: new THREE.Box3(V(p.x - r, -1, p.z - r), V(p.x + r, floorY(p.x, p.z) + f.h, p.z + r)) });
    }
  }

  // ------------------------------------------------------------- the mat over the hole

  private buildMat(): SinkExtras['mat'] {
    const group = new THREE.Group();
    const at = HOLE.clone().addScaledVector(SUN, -3.6);
    group.position.copy(at);
    const R = rng(77);
    const list: THREE.BufferGeometry[] = [];
    const a1 = V(SUN.y, -SUN.x, 0).normalize();
    const a2 = new THREE.Vector3().crossVectors(SUN, a1);
    const on = (a: number, r: number, h = 0): THREE.Vector3 => V(0, 0, 0).addScaledVector(a1, Math.cos(a) * r).addScaledVector(a2, Math.sin(a) * r).addScaledVector(SUN, h);
    // Woven: ropes of it across each other every way, and a plug of moss behind
    for (let k = 0; k < 30; k++) {
      const a = R() * 6.28;
      const b = a + Math.PI + (R() - 0.5) * 1.6;
      const r = 3.0 + R() * 0.8;
      const c = new THREE.CatmullRomCurve3([on(a, r, 0.7), on(a + 0.3, r * 0.5, -0.2 - R() * 0.5), on(b + 0.3, r * 0.4, -0.25 - R() * 0.5), on(b, r, 0.7)]);
      list.push(this.rooty(bare(tube(c, 13, 5, (u, q) => (0.09 + (k % 4) * 0.045) * (1 + 0.2 * Math.sin(q * 2 + u * 22)))), k));
    }
    // The knots it hangs by: let down out of it on cords, where they can be seen from under it
    const hangs = ([[0.4, 1.7, 3.3], [2.6, 1.5, 2.5], [4.6, 1.8, 4.0]] as const).map(([a, r, drop]) => {
      const top = on(a, r, -0.2);
      const end = top.clone().add(V(0, -drop, 0));
      list.push(this.rooty(bare(tube(new THREE.CatmullRomCurve3([top, top.clone().add(V(0.12, -drop * 0.4, 0.08)), end.clone().add(V(-0.08, drop * 0.25, 0)), end.clone().add(V(0, 0.3, 0))]), 12, 6, (u, q) => 0.1 * (1 + 0.25 * Math.sin(q * 3 + u * 20)) + 0.16 * Math.pow(u, 6))), 3));
      return end;
    });
    const plug = new THREE.CircleGeometry(3.1, 28, 0, Math.PI * 2);
    const pp = plug.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const q = on(Math.atan2(pp.getY(i), pp.getX(i)), Math.hypot(pp.getX(i), pp.getY(i)), 0.25 + R() * 0.25);
      pp.setXYZ(i, q.x, q.y, q.z);
    }
    plug.computeVertexNormals();
    list.push(this.rooty(plug, 5));
    for (let k = 0; k < 34; k++) {
      const p = on(R() * 6.28, R() * 2.8, -0.3);
      const c = new THREE.CatmullRomCurve3([p, p.clone().add(V((R() - 0.5) * 0.4, -0.8, 0)), p.clone().add(V((R() - 0.5) * 0.6, -1.4 - R() * 1.6, (R() - 0.5) * 0.4))]);
      list.push(this.rooty(bare(tube(c, 5, 3, (u) => 0.035 * (1 - u * 0.8))), k));
    }
    const g = mergeGeometries(list, false)!;
    this.shine(at.clone().add(V(0, -3.4, 0)), 0xff7a20, 7, 1.4);
    this.sky.length = 0;
    this.lit.clear();
    this.bake(g, at);
    this.sky.length = 0;
    this.lit.clear();
    group.add(new THREE.Mesh(g, sinkRock(this.rockU, THREE.DoubleSide)));
    // Swollen, lit from inside
    const knots = hangs.map((end, i) => {
      const geo = new THREE.IcosahedronGeometry(0.62, 4);
      const p = geo.getAttribute('position') as THREE.BufferAttribute;
      const v = V(0, 0, 0);
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k);
        const s = 1 + 0.22 * Math.sin(v.x * 9 + i) * Math.sin(v.y * 8) + 0.12 * Math.sin(v.z * 17);
        p.setXYZ(k, v.x * s, v.y * s * 1.25, v.z * s);
      }
      geo.computeVertexNormals();
      // (both sides of it: a shot that's stepped in through its skin is stopped on the way out)
      const k = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xa84a20, emissive: 0xff7a20, emissiveIntensity: 1.5, roughness: 0.3, side: THREE.DoubleSide }));
      k.position.copy(end);
      k.add(glowSprite(0xff7a20, 3.4, 0.55));
      group.add(k);
      return { mesh: k, at: at.clone().add(k.position), hp: 3 };
    });
    this.group.add(group);
    return { group, knots };
  }

  // ------------------------------------------------------------- eggs, eyes

  private buildEggs(): SinkExtras['eggs'] {
    const out: SinkExtras['eggs'] = [];
    const shell = new THREE.MeshLambertMaterial({ color: 0xe8b0a0, emissive: 0xc04a20, emissiveIntensity: 0.5, transparent: true, opacity: 0.72 });
    const yolk = new THREE.MeshBasicMaterial({ color: 0xff9a50, toneMapped: false });
    const add = (deg: number, y: number, n: number): void => {
      for (let k = 0; k < n; k++) {
        const at = this.wallAt(deg + (k - n / 2) * 0.9 + this.R() * 0.4, y + (this.R() - 0.5) * 0.8);
        const g = new THREE.Group();
        const s = 0.2 + this.R() * 0.07;
        const e = new THREE.SphereGeometry(s, 14, 10);
        e.scale(1, 1.4, 1);
        const body = new THREE.Group();
        body.add(new THREE.Mesh(new THREE.SphereGeometry(s * 0.5, 10, 6), yolk), new THREE.Mesh(e, shell));
        g.add(body);
        g.position.copy(at.p).addScaledVector(at.n, 0.1);
        g.quaternion.setFromUnitVectors(UP, at.n.clone().add(V(0, 0.7, 0)).normalize());
        this.group.add(g);
        this.small.push({ o: body, at: g.position.clone(), far: 26 });
        out.push({ mesh: g, at: g.position.clone(), eaten: false });
      }
      const at = this.wallAt(deg, y);
      this.shine(at.p.addScaledVector(at.n, 0.6), 0xff8040, 5, 1.3);
    };
    add(17, 18.7, 4);
    add(328, 36.7, 4);
    add(287, 39, 3);
    add(168, 58.8, 4);
    add(243, 80.8, 4);
    add(178, 91.8, 4);
    add(34, 95.8, 4);
    return out;
  }

  private buildEyes(): SinkExtras['eyes'] {
    const out: SinkExtras['eyes'] = [];
    const m = [0xffd23a, 0x9aff5a, 0xff6a4a].map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    DENS.forEach((d, i) => {
      if (i < 1) return;
      const f = wallMean(d.a, d.y) + d.deep * 0.55;
      const gap = 0.16 + this.R() * 0.12;
      const e = new THREE.Mesh(
        mergeGeometries((i % 3 === 0 ? [-1.5, -0.5, 0.5, 1.5] : [-1, 1]).map((s) => new THREE.SphereGeometry(0.075, 8, 6).scale(1, 0.7, 0.6).translate(s * gap, i % 3 === 0 ? Math.abs(s) * 0.1 : 0, 0)))!,
        m[i % 3]
      );
      e.position.copy(polar(d.a, f, d.y - 0.2));
      e.lookAt(0, d.y, 0);
      this.group.add(e);
      out.push({ obj: e, at: e.position.clone() });
    });
    return out;
  }

  // ------------------------------------------------------------- water

  /** Water over the rim, falling the whole height of it into the pool, and the mist it throws up. */
  private buildFalls(clocks: THREE.ShaderMaterial[]): SinkExtras['falls'] {
    const deg = 281;
    const lip = polar(deg, wallFace(deg, TOP - 1.6).r - 0.2, TOP - 0.6);
    const foot = polar(deg, 18.6, POOL.y);
    const out = polar(deg, -1);
    const side = V(-out.z, 0, out.x);
    // Its arc: out over the edge, and down
    const H = lip.y - foot.y;
    const run = Math.hypot(lip.x - foot.x, lip.z - foot.z);
    const at = (u: number): THREE.Vector3 => lip.clone().addScaledVector(out, run * Math.pow(u, 0.42)).setY(lip.y - H * u);
    const layers = 2;
    const pos: number[] = [];
    const uv: number[] = [];
    const lay: number[] = [];
    const idx: number[] = [];
    const N = 44;
    const M = 6;
    for (let l = 0; l < layers; l++) {
      const b = pos.length / 3;
      for (let j = 0; j <= N; j++) {
        const u = j / N;
        const c = at(u * u * 0.4 + u * 0.6).addScaledVector(out, l * (0.35 + u * 0.7) - 0.2);
        const w = 1.8 + u * 1.9 + l * 0.4;
        for (let i = 0; i <= M; i++) {
          const s = (i / M) * 2 - 1;
          const bow = (1 - s * s) * (0.35 + u * 0.5);
          pos.push(c.x + side.x * s * w + out.x * bow, c.y, c.z + side.z * s * w + out.z * bow);
          uv.push(s, H - (c.y - foot.y));
          lay.push(l);
        }
      }
      for (let j = 0; j < N; j++)
        for (let i = 0; i < M; i++) {
          const a = b + j * (M + 1) + i;
          idx.push(a, a + 1, a + M + 1, a + 1, a + M + 2, a + M + 1);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('lay', new THREE.Float32BufferAttribute(lay, 1));
    g.setIndex(idx);
    const uN = { value: this.noise };
    const water = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFog: { value: new THREE.Vector3() }, uDens: { value: 0 }, uN },
      vertexShader: `attribute float lay; varying vec2 vQ; varying float vL; varying float vY; varying float vD;
        uniform float uT;
        void main(){ vQ = uv; vL = lay; vY = position.y; vec3 p = position;
          p.xz += sin(uv.y * 0.6 - uT * 5.0 + lay * 2.0 + uv.x * 3.0) * 0.06 * min(1.0, uv.y * 0.05);
          vec4 mv = viewMatrix * vec4(p, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uT; uniform vec3 uFog; uniform float uDens; varying vec2 vQ; varying float vL; varying float vY; varying float vD;
        ${NOISE}
        void main(){
          // (falling faster the further it's come)
          float d = sqrt(vQ.y + 0.6);
          float x = vQ.x * (2.6 + vL) + vL * 7.0;
          float a = fb(vec2(x * 1.6, d * 2.1 - uT * 2.6));
          float b = vn(vec2(x * 7.0, d * 3.4 - uT * 4.4 + 9.0));
          float s = smoothstep(0.34, 0.76, a * 0.75 + b * 0.38);
          float edge = 1.0 - smoothstep(0.62, 1.0, abs(vQ.x) + (b - 0.5) * 0.4);
          // Torn to rags as it comes down
          float rag = smoothstep(0.0, 0.5, a + 0.42 - vQ.y * 0.0036);
          vec3 shade = mix(vec3(0.035, 0.07, 0.13), vec3(0.24, 0.34, 0.50), s);
          // Where the moon's on it; and what's in the pool shining up through the foot of it
          float moon = smoothstep(80.0, 100.0, vY);
          vec3 c = mix(shade, vec3(0.62, 0.78, 1.0) * (0.3 + s * 0.6), moon);
          c += vec3(0.02, 0.20, 0.24) * smoothstep(20.0, 0.0, vY) * (0.4 + s);
          float al = edge * rag * (0.3 + 0.62 * s) * (vL > 0.5 ? 0.6 : 1.0);
          float f = 1.0 - exp(-uDens * uDens * vD * vD);
          gl_FragColor = vec4(mix(c, uFog, f * 0.75), al * (1.0 - f * 0.45));
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const m = new THREE.Mesh(g, water);
    m.renderOrder = 3;
    m.frustumCulled = false;
    this.group.add(m);
    clocks.push(water);
    // ---- The stream feeding it, up on the surface; the pool it falls in
    const pool = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFog: { value: new THREE.Vector3() }, uDens: { value: 0 }, uFoot: { value: foot }, uN },
      vertexShader: 'varying vec3 vP; varying float vD; void main(){ vP = position; vec4 mv = viewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uT; uniform vec3 uFog; uniform float uDens; uniform vec3 uFoot; varying vec3 vP; varying float vD;
        ${NOISE}
        void main(){
          vec2 q = vP.xz;
          vec2 o = q - uFoot.xz; float r = length(o);
          float ring = sin(r * 3.4 - uT * 7.0) * exp(-r * 0.16);
          float w1 = fb(q * 1.9 + uT * 0.5);
          float w2 = fb(q * 1.7 - uT * 0.4 + 5.0);
          vec3 N = normalize(vec3((w1 - 0.5) * 0.5 + o.x / max(r, 0.2) * ring * 0.2, 1.0, (w2 - 0.5) * 0.5 + o.y / max(r, 0.2) * ring * 0.2));
          vec3 V = normalize(vP - cameraPosition); vec3 R = reflect(V, N);
          float fr = 0.06 + 0.94 * pow(1.0 - max(dot(-V, N), 0.0), 4.0);
          // The open sky up there, seen in it where it is
          vec2 up = q + R.xz / max(R.y, 0.08) * 110.0;
          float d = dot(up, vec2(${Math.cos(OPEN).toFixed(3)}, ${Math.sin(OPEN).toFixed(3)}));
          float open = smoothstep(3.0, 7.0, d) * (1.0 - smoothstep(23.0, 30.0, length(up)));
          vec3 c = mix(vec3(0.004, 0.028, 0.045), vec3(0.02, 0.03, 0.07), fr) + open * fr * vec3(0.3, 0.36, 0.6);
          c += vec3(0.7, 0.85, 1.0) * pow(max(dot(R, vec3(${SUN.x.toFixed(3)}, ${SUN.y.toFixed(3)}, ${SUN.z.toFixed(3)})), 0.0), 220.0) * 0.8;
          // What lives in it, lit up where the water's stirred
          float stir = smoothstep(0.5, 0.75, w1 * 0.6 + w2 * 0.5) + 0.5 * abs(ring);
          c += vec3(0.02, 0.42, 0.50) * stir * (0.25 + 0.75 * exp(-r * 0.12));
          // Foam where the falls land, breaking up and drifting out
          float foam = smoothstep(0.35, 0.8, fb(q * 1.7 - o / max(r, 0.3) * uT * 1.1) + 0.75 - r * 0.17);
          c = mix(c, vec3(0.22, 0.46, 0.56), foam * 0.8);
          float f = 1.0 - exp(-uDens * uDens * vD * vD);
          gl_FragColor = vec4(mix(c, uFog, f), 0.92);
        }`,
      transparent: true,
      depthWrite: false
    });
    const pg = new THREE.CircleGeometry(POOL.r + 5, 40);
    pg.rotateX(-Math.PI / 2);
    pg.translate(POOL.x, POOL.y, POOL.z);
    const pm = new THREE.Mesh(pg, pool);
    pm.renderOrder = 2;
    this.group.add(pm);
    clocks.push(pool);
    // ---- Mist: soft puffs rolling out from the foot of it, and drifting up beside it
    const n = 17;
    const mp = new Float32Array(n * 3);
    const ms = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const hi = i % 3 === 0;
      mp.set([foot.x + (this.R() - 0.5) * 5, hi ? 2 + this.R() * 50 : 0.4, foot.z + (this.R() - 0.5) * 5], i * 3);
      ms.set([this.R() * 100, hi ? 8 + this.R() * 5 : 6 + this.R() * 5], i * 2);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    mg.setAttribute('sd', new THREE.BufferAttribute(ms, 2));
    const mist = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uScale: { value: 1 }, uFoot: { value: foot }, uN },
      vertexShader: `attribute vec2 sd; uniform float uT; uniform float uScale; uniform vec3 uFoot; varying float vA; varying float vS; varying float vY;
        void main(){ float t = fract(uT * 0.09 + sd.x * 0.137); vec3 p = position;
          vec2 o = p.xz - uFoot.xz; p.xz += normalize(o + 0.01) * t * (p.y < 1.0 ? 9.0 : 2.5); p.y += t * (p.y < 1.0 ? 2.6 : 5.0) ;
          vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z; vS = sd.x; vY = p.y;
          vA = sin(t * 3.1416) * smoothstep(4.0, 13.0, d);
          gl_PointSize = min(sd.y * (0.6 + t) * uScale / max(d, 0.5), uScale * 0.42); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uT; varying float vA; varying float vS; varying float vY;
        ${NOISE}
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
          float k = (1.0 - r) * (1.0 - r) * (0.3 + 0.9 * fb(q * 1.3 + vS + uT * 0.1));
          gl_FragColor = vec4(mix(vec3(0.06, 0.26, 0.34), vec3(0.24, 0.32, 0.5), smoothstep(4.0, 40.0, vY)), k * vA * 0.2); }`,
      transparent: true,
      depthWrite: false
    });
    const pts = new THREE.Points(mg, mist);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    pts.onBeforeRender = (r) => void (mist.uniforms.uScale.value = r.domElement.height);
    this.group.add(pts);
    clocks.push(mist);
    // The spout: the stream's bed, a trough of rock out over the edge
    for (let k = 0; k < 6; k++) this.put(this.boulder(700 + k, lip.clone().addScaledVector(side, (k % 2 ? 1 : -1) * (2.0 + (k % 3) * 0.35)).addScaledVector(out, -1.6 + Math.floor(k / 2) * 0.9).add(V(0, 0.1, 0)), 0.96 + (k % 3) * 0.2), 'roof0');
    const sg = new THREE.PlaneGeometry(3.2, 34, 4, 30);
    sg.rotateX(-Math.PI / 2);
    sg.rotateY(Math.atan2(out.x, out.z));
    const sp = sg.getAttribute('position') as THREE.BufferAttribute;
    const c0 = lip.clone().addScaledVector(out, -17);
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i) + c0.x;
      const z = sp.getZ(i) + c0.z;
      sp.setXYZ(i, x, Math.max(lip.y + 0.1, surfaceY(x, z) + 0.05), z);
    }
    const stream = pool.clone();
    stream.uniforms.uFoot.value = lip.clone().addScaledVector(out, -300);
    stream.uniforms.uN = uN;
    const sm = new THREE.Mesh(sg, stream);
    sm.renderOrder = 2;
    this.above.add(sm);
    clocks.push(stream);
    return { foot, top: lip };
  }

  // ------------------------------------------------------------- the light in the air

  /** Sheets of light standing in the air along the way it falls: `at` where each comes down, how wide, how long. */
  private shafts(at: { p: THREE.Vector3; w: number; l: number; k: number }[], strength: number): THREE.ShaderMaterial {
    const base = new THREE.PlaneGeometry(1, 1, 1, 6);
    base.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('foot', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.p.x, b.p.y, b.p.z])), 3));
    g.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.w, b.l, b.k])), 3));
    g.instanceCount = at.length;
    const m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uK: { value: strength }, uSun: { value: SUN }, uN: { value: this.noise } },
      vertexShader: `attribute vec3 foot; attribute vec3 size; uniform vec3 uSun; varying vec2 vQ; varying float vF; varying float vS; varying float vY; varying float vK;
        void main(){ vec3 at = foot + uSun * position.y * size.y; vec3 eye = at - cameraPosition;
          vec3 side = normalize(cross(uSun, eye)); vec3 p = at + side * position.x * size.x;
          vQ = vec2(position.x * 2.0, position.y); vS = foot.x * 0.7 + foot.z * 1.3; vY = p.y; vK = size.z;
          // (edge on to him, or right by his eye, there's nothing of it to see)
          vec3 along = uSun * dot(eye, uSun); vF = smoothstep(0.5, 7.0, length(eye - along));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uT; uniform float uK; varying vec2 vQ; varying float vF; varying float vS; varying float vY; varying float vK;
        ${NOISE}
        void main(){
          float a = max(1.0 - vQ.x * vQ.x, 0.0); a *= a;
          // (streaks down it, and thicker and thinner along it, slowly going by)
          a *= 0.25 + 1.2 * texture2D(uN, vec2(vQ.x * 0.13 + vS, vQ.y * 0.5 - uT * 0.004)).g;
          a *= smoothstep(0.0, 0.16, vQ.y) * (1.0 - smoothstep(0.78, 1.0, vQ.y));
          a *= mix(0.5, 1.15, smoothstep(30.0, 104.0, vY));
          gl_FragColor = vec4(vec3(0.46, 0.66, 1.0) * a * vF * uK * vK, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
    return m;
  }

  private buildBeams(clocks: THREE.ShaderMaterial[]): { beam1: THREE.ShaderMaterial; beam2: THREE.ShaderMaterial } {
    const R = rng(12);
    const at: { p: THREE.Vector3; w: number; l: number; k: number }[] = [];
    for (let k = 0; k < 40 && at.length < 9; k++) {
      const s = -20 + ((k * 0.382 + R() * 0.1) % 1) * 40;
      const d = roofEdge(s) + 1 + Math.pow(R(), 1.3) * 17;
      if (Math.hypot(s, d) > 24.5) continue;
      // Down till it lands: the floor, or the wall it meets first
      let l = 0;
      const p = edgeAt(s, d, TOP);
      while (p.y > 0.4 && l < 140) {
        l += 0.6;
        p.addScaledVector(SUN, -0.6);
        if (Math.hypot(p.x, p.z) > wallMean(angleOf(p.x, p.z), p.y) + 0.5) break;
      }
      at.push({ p, w: 3.4 + R() * 6.5, l: l + 3, k: 0.7 + R() * 0.7 });
    }
    const beam1 = this.shafts(at, 0.12);
    const l2 = HOLE.clone().sub(SHY).length() + 30;
    const f2 = SHY.clone().addScaledVector(SUN, -26);
    const beam2 = this.shafts([{ p: f2, w: 4.0, l: l2, k: 1 }, { p: f2.clone().add(V(0.4, 0, 0.3)), w: 2.2, l: l2, k: 1.2 }], 0);
    clocks.push(beam1, beam2);
    return { beam1, beam2 };
  }

  /** The night over it: a river of gas across it, stars, the great planet up out of the haze, the moon that lights the place. */
  private buildSky(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uSun: { value: SUN }, uPl: { value: V(0.72, 0.3, 0.42).normalize() }, uN: { value: this.noise } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform float uT; uniform vec3 uSun; uniform vec3 uPl; varying vec3 vD;
        ${NOISE}
        float st(vec3 q, float t) { vec3 i = floor(q); float r = fract(sin(dot(i, vec3(127.1, 311.7, 74.7))) * 43758.5453); return step(t, r) * (1.0 - smoothstep(0.04, 0.36, length(fract(q) - 0.5))) * (0.35 + 0.65 * fract(r * 971.0)); }
        void main(){
          vec3 d = normalize(vD); float up = max(d.y, 0.0); float s = max(dot(d, uSun), 0.0);
          vec3 c = mix(vec3(0.13, 0.12, 0.27), vec3(0.035, 0.04, 0.12), smoothstep(0.0, 0.4, up));
          c = mix(c, vec3(0.012, 0.014, 0.05), smoothstep(0.35, 1.0, up));
          vec2 p = d.xz / (d.y + 0.22);
          float g1 = texture2D(uN, p * 0.16 + 0.2).g; float g2 = texture2D(uN, p * 0.37 + 0.6).b;
          float across = dot(d, normalize(vec3(0.62, 0.42, 0.45)));
          float band = exp(-pow((across + (g1 - 0.5) * 0.5) * 3.4, 2.0)) * smoothstep(0.05, 0.4, up);
          c += mix(vec3(0.24, 0.07, 0.36), vec3(0.04, 0.28, 0.38), smoothstep(0.4, 0.62, g1)) * band * (0.15 + g2 * g2 * 2.0);
          float stars = st(d * 150.0, 0.9972) * 1.1 + st(d * 290.0, 0.9955 - band * 0.012) * 0.6;
          float cl = texture2D(uN, p * 0.1 + uT * 0.0006).b;
          float bank = smoothstep(0.52, 0.75, cl) * (1.0 - smoothstep(0.1, 0.7, up));
          // The planet, huge, its lit edge toward the moon
          float pd = acos(clamp(dot(d, uPl), -1.0, 1.0)); float pr = 0.27; float hid = 0.0;
          if (pd < pr) {
            vec3 ax = normalize(cross(uPl, vec3(0.0, 1.0, 0.0))); vec3 ay = cross(ax, uPl);
            vec2 q = vec2(dot(d, ax), dot(d, ay)) / sin(pr); float z = sqrt(max(0.0, 1.0 - dot(q, q)));
            vec3 n = normalize(ax * q.x + ay * q.y - uPl * z);
            float l = smoothstep(-0.1, 0.9, dot(n, uSun));
            float b = 0.5 + 0.5 * sin(q.y * 17.0 + texture2D(uN, q * 0.3).g * 5.0);
            hid = smoothstep(0.0, 0.06, z);
            c = mix(c, c * 0.25 + mix(vec3(0.34, 0.30, 0.62), vec3(0.20, 0.34, 0.58), b) * l * 1.1 + vec3(0.02, 0.03, 0.08), hid);
          }
          float rd = length(vec2(dot(d - uPl, normalize(cross(uPl, vec3(0.35, 1.0, 0.0)))), dot(d - uPl, normalize(vec3(0.35, 1.0, 0.0))) * 5.5));
          c += vec3(0.24, 0.28, 0.46) * smoothstep(0.34, 0.37, rd) * (1.0 - smoothstep(0.52, 0.56, rd)) * (0.4 + 0.6 * vn(vec2(rd * 90.0, 1.0))) * step(0.0, dot(d, uPl)) * (pd < pr && d.y > uPl.y ? 0.0 : 1.0) * 0.7;
          c += vec3(0.8, 0.9, 1.0) * stars * smoothstep(0.04, 0.3, up) * (1.0 - bank) * (1.0 - hid);
          c = mix(c, vec3(0.10, 0.11, 0.24) + vec3(0.2, 0.26, 0.4) * s, bank * 0.6);
          c += vec3(0.7, 0.86, 1.0) * (smoothstep(0.9986, 0.9990, s) * 1.5 + pow(s, 260.0) * 0.4 + pow(s, 40.0) * 0.16 + pow(s, 7.0) * 0.06);
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    // (last of all that's solid: only where there's nothing else in front of it)
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 16), mat);
    sky.frustumCulled = false;
    sky.renderOrder = 1;
    this.group.add(sky);
    return mat;
  }

  /** The tracker's picture of it, from above: each ledge, its height. */
  private buildMap(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 576;
    const g = c.getContext('2d')!;
    g.fillStyle = '#04130c';
    g.fillRect(0, 0, 480, 576);
    const X = (x: number): number => (x + 40) * 6;
    const Z = (z: number): number => (z + 40) * 6;
    const ringAt = (f: (a: number) => number, a0: number, a1: number): void => {
      for (let a = a0; a <= a1; a += 1) {
        const p = polar(a, f(a));
        g.lineTo(X(p.x), Z(p.z));
      }
    };
    g.beginPath();
    ringAt((a) => wallMean(a % 360, 4), 0, 360);
    g.fillStyle = '#0a2a1a';
    g.fill();
    // (the last of the cave, as far back as there is any)
    g.beginPath();
    for (let i = SEALED; i < WAY_IN.samples.length; i++) g.lineTo(X(WAY_IN.samples[i].p.x), Z(WAY_IN.samples[i].p.z));
    g.strokeStyle = '#0a2a1a';
    g.lineWidth = 32;
    g.stroke();
    LEDGES.forEach((l) => {
      g.beginPath();
      ringAt((a) => Math.min(33, ledgeMean(l, a)), l.a0 + 0.1, l.a1 - 0.1);
      for (let a = l.a1; a >= l.a0; a--) {
        const p = polar(a, 33);
        g.lineTo(X(p.x), Z(p.z));
      }
      g.closePath();
      g.fillStyle = `rgba(${40 + l.y * 1.3}, ${140 + l.y}, 110, 0.55)`;
      g.fill();
      g.strokeStyle = '#7dffb0';
      g.lineWidth = 1.5;
      g.stroke();
      const m = polar((l.a0 + l.a1) / 2, 28);
      g.fillStyle = '#eafff2';
      g.font = 'bold 15px "Courier New", monospace';
      g.textAlign = 'center';
      if (l.a1 - l.a0 > 20) g.fillText(`+${Math.round(l.y)}`, X(m.x), Z(m.z) + (l.y > 60 ? 18 : 0));
    });
    g.fillStyle = 'rgba(60,150,200,0.6)';
    g.beginPath();
    g.arc(X(POOL.x), Z(POOL.z), POOL.r * 5.4, 0, 7);
    g.fill();
    return c;
  }
}

