import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import { makeCanvas } from './Level8Builder';
import { triplanar, fbm, ridged, periodicFbm, type Level16Data } from './Level16Builder';
import { air, airOn, fold, foldNodes, oneOfEach, paintGlow, part, whole, type Glow } from './AlienAir';
import { shelves, capCluster, crystalCluster, giantMushroom, hangingRoots, dripstone, pillar, lureThread, glowworms, pools, spores, beams } from './AlienFlora';
import { wetFlesh } from '../entities/AlienCreatures';
import { furnishStation, airlock, RECEIVER, type StationAnim } from './Level16Station';

/**
 * Level16CaveBuilder — Level 16, part 2: the cave.
 *
 * One long winding passage through the rock, smooth-walled and wet, opening
 * into chambers along the way, ending in a great cavern with the exit portal
 * in it. Water drips from the roof into puddles on the floor; clusters of
 * alien egg-cocoons cling to the walls (he can eat them); glowing fungus and
 * crystals; stalactites; holes in the walls the hounds come out of.
 *
 * The passage follows a curve: its floor height, width and height vary along
 * it. The ground (and the walls, for the player and the hounds and every
 * shot) are worked out from the nearest point on that curve — no boxes, no
 * heightfield to sample.
 *
 * It returns the same shape of data as the canyon's builder (with the parts
 * the cave hasn't got left empty), so the one scene plays both.
 */

// ================================================================ the passage

const PATH: [number, number, number][] = [
  [0, 0, 6],
  [0, 0, -8],
  [-6, -0.4, -22],
  [-4, -1, -38],
  [6, -1.5, -54],
  [10, -2, -68],
  [4, -2.6, -82],
  [-8, -3, -96],
  [-11, -3.2, -110],
  [-3, -3.6, -124],
  [0, -3.8, -142],
  [0, -3.8, -147.2]
];
/** Where it opens out: a chamber's middle (along the curve's z) and how wide. */
const CHAMBERS = [
  { z: -38, w: 9, h: 9 },
  { z: -82, w: 10, h: 10 },
  { z: -142, w: 13, h: 14 }
];
/**
 * The way back: a station room like the one he arrived in, cut into the rock
 * past the last cavern, its door opening on to the cave. Its receiver is the
 * portal home. In the room's own frame it's the arrival station exactly
 * (x −4..4, z 131..138), turned round to face back up the cave.
 */
export const RETURN_ROOM = { x0: -4.2, x1: 4.2, z0: -154.7, z1: -147.4, y: -3.8, h: 3.2 };
/** Room frame → world: turned half round about its middle (local z 134.5 at world z −151). */
const RZ = -151;
const roomToWorld = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(-x, RETURN_ROOM.y + y, RZ - (z - 134.5));
export const CAVE_PORTAL = roomToWorld(RECEIVER.x, 0, RECEIVER.z);
const inRoom = (x: number, z: number): boolean => x > RETURN_ROOM.x0 && x < RETURN_ROOM.x1 && z > RETURN_ROOM.z0 && z < RETURN_ROOM.z1 + 0.3;

interface Sample {
  p: THREE.Vector3;
  t: THREE.Vector3;
  w: number;
  h: number;
}

/**
 * Where it closes in: a squeeze's middle (z), its half-length, and how narrow
 * and low it gets there — just room for him to get through, the walls and
 * roof close round him.
 */
const SQUEEZES = [
  { z: -24, len: 6, w: 2.25, h: 2.75 },
  { z: -66, len: 7, w: 2.1, h: 2.6 },
  { z: -112, len: 6, w: 2.3, h: 2.7 }
];

const curve = new THREE.CatmullRomCurve3(PATH.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
const LEN = curve.getLength();
const STEP = 0.5;
const samples: Sample[] = [];
{
  const n = Math.ceil(LEN / STEP);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u).setY(0).normalize();
    let w = 3.7 + fbm(i * 0.03, 3) * 0.8;
    let h = 4.4 + fbm(i * 0.025, 9) * 0.8;
    for (const c of CHAMBERS) {
      const k = Math.max(0, 1 - Math.abs(p.z - c.z) / 11);
      const s = k * k * (3 - 2 * k);
      w = Math.max(w, w + (c.w - w) * s);
      h = Math.max(h, h + (c.h - h) * s);
    }
    for (const q of SQUEEZES) {
      const k = Math.max(0, 1 - Math.max(0, Math.abs(p.z - q.z) - q.len * 0.5) / (q.len * 0.6));
      const s = k * k * (3 - 2 * k);
      w = Math.min(w, w + (q.w - w) * s);
      h = Math.min(h, h + (q.h - h) * s);
    }
    samples.push({ p, t, w, h });
  }
}
// A grid of the samples by 4 m cell, for finding the nearest quickly
const grid = new Map<string, number[]>();
samples.forEach((s, i) => {
  const k = `${Math.floor(s.p.x / 4)},${Math.floor(s.p.z / 4)}`;
  let a = grid.get(k);
  if (!a) grid.set(k, (a = []));
  a.push(i);
});

/** The nearest point on the passage's middle (horizontally), and how far off it (x, z) is. */
function nearest(x: number, z: number): { s: Sample; d: number; i: number } {
  const cx = Math.floor(x / 4);
  const cz = Math.floor(z / 4);
  let best = -1;
  let bd = Infinity;
  for (let r = 1; r <= 4 && best < 0; r++)
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cz - r; j <= cz + r; j++)
        for (const k of grid.get(`${i},${j}`) ?? []) {
          const s = samples[k];
          const d = (s.p.x - x) ** 2 + (s.p.z - z) ** 2;
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
  if (best < 0) return { s: samples[0], d: 999, i: 0 };
  return { s: samples[best], d: Math.sqrt(bd), i: best };
}

/** The floor's height at (x, z) as if it ran on under the walls (no step up the rock). */
export function caveFloor(x: number, z: number): number {
  if (inRoom(x, z)) return RETURN_ROOM.y;
  const { s } = nearest(x, z);
  return s.p.y + fbm(x * 0.35, z * 0.35) * 0.08;
}

/** How far (x, z) is off the passage's middle, and its half-width there. */
export function caveOffAxis(x: number, z: number): { d: number; w: number; cx: number; cz: number } {
  const { s, d } = nearest(x, z);
  return { d, w: s.w, cx: s.p.x, cz: s.p.z };
}

/** The roof's middle over the passage near (x, z) (its smooth outline; the rock itself bulges about it). */
export function caveRoof(x: number, z: number): number {
  const { s } = nearest(x, z);
  return s.p.y + s.h;
}

/** The floor at (x, z); up the wall, somewhere he can't stand. */
export function caveGround(x: number, z: number): number {
  if (inRoom(x, z)) return RETURN_ROOM.y;
  const { s, d } = nearest(x, z);
  const f = s.p.y + fbm(x * 0.35, z * 0.35) * 0.08;
  return d < s.w * 0.7 ? f : f + 12;
}

/** Inside the rock: past the wall at that height, or above the roof. */
export function caveSolid(x: number, y: number, z: number): boolean {
  if (inRoom(x, z)) return y > RETURN_ROOM.y + RETURN_ROOM.h;
  const { s, d } = nearest(x, z);
  const yy = y - (s.p.y + s.h * 0.45);
  if (yy > s.h * 0.55 - 0.1) return true;
  const half = s.w * Math.pow(Math.sqrt(Math.max(0, 1 - (yy / (s.h * 0.55)) ** 2)), 0.7);
  return d > Math.max(half, s.w * 0.68) - 0.05;
}

/** Which way the rock faces at a point on it: the floor up, a wall in toward the passage's middle, the roof down. */
export function caveNormal(x: number, y: number, z: number): THREE.Vector3 {
  const { s, d } = nearest(x, z);
  const floor = s.p.y + fbm(x * 0.35, z * 0.35) * 0.08;
  if (d < s.w * 0.7 && y < floor + 0.25) return new THREE.Vector3(0, 1, 0);
  const n = new THREE.Vector3(s.p.x - x, 0, s.p.z - z);
  if (n.lengthSq() < 1e-6) n.set(0, -1, 0);
  else n.normalize();
  // Up toward the roof it leans over: facing down as well as in
  const yy = (y - (s.p.y + s.h * 0.45)) / (s.h * 0.55);
  if (yy > 0) n.multiplyScalar(Math.sqrt(Math.max(0, 1 - yy * yy))).setY(-Math.min(1, yy)).normalize();
  return n;
}

/**
 * The rock over every point of the passage, as drawn: the lowest of its
 * triangles over (x, z) that's clear of the floor there — the roof, the
 * arch of the walls coming in toward it, every fold and hanging lump of it.
 * Worked out once, on a 0.2 m grid. Infinity where there's none (the
 * station room, which has its own ceiling).
 */
export function caveRoofMap(tri: { pos: Float32Array; idx: Uint32Array }): (x: number, z: number) => number {
  const C = 0.2;
  const P = tri.pos;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    x0 = Math.min(x0, P[i]);
    x1 = Math.max(x1, P[i]);
    z0 = Math.min(z0, P[i + 2]);
    z1 = Math.max(z1, P[i + 2]);
  }
  const nx = Math.ceil((x1 - x0) / C) + 1;
  const nz = Math.ceil((z1 - z0) / C) + 1;
  const roof = new Float32Array(nx * nz).fill(Infinity);
  const floor = new Float32Array(nx * nz).fill(NaN);
  const I = tri.idx;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const ax = P[a], ay = P[a + 1], az = P[a + 2];
    const bx = P[b], by = P[b + 1], bz = P[b + 2];
    const cx = P[c], cy = P[c + 1], cz = P[c + 2];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    // (edge-on from above: a wall's sheer face covers nothing a head could rise into)
    if (Math.abs(det) < 1e-6) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / C));
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / C));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / C));
    const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) - z0) / C));
    for (let i = i0; i <= i1; i++) {
      const x = x0 + i * C;
      for (let j = j0; j <= j1; j++) {
        const z = z0 + j * C;
        const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
        const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
        const y = l1 * ay + l2 * by + l3 * cy;
        const k = i * nz + j;
        if (y >= roof[k]) continue;
        let f = floor[k];
        if (Number.isNaN(f)) f = floor[k] = caveFloor(x, z);
        // The floor itself (and anything lying low on it) isn't over his head
        if (y > f + 0.6) roof[k] = y;
      }
    }
  }
  return (x: number, z: number): number => {
    if (inRoom(x, z)) return Infinity;
    const i = Math.round((x - x0) / C);
    const j = Math.round((z - z0) / C);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return Infinity;
    return roof[i * nz + j];
  };
}

/** Kept inside the walls (`r` his own radius): true if he had to be moved. */
export function caveConfine(p: THREE.Vector3, r: number): boolean {
  // In the station room (its walls stop him; anything else is kept off them)
  if (inRoom(p.x, p.z) || (p.z < RETURN_ROOM.z1 + 0.3 && Math.abs(p.x) < 0.9)) {
    if (p.z > RETURN_ROOM.z1 - 0.2) return false;
    const x = THREE.MathUtils.clamp(p.x, RETURN_ROOM.x0 + r, RETURN_ROOM.x1 - r);
    const z = THREE.MathUtils.clamp(p.z, RETURN_ROOM.z0 + r, RETURN_ROOM.z1);
    const moved = x !== p.x || z !== p.z;
    p.x = x;
    p.z = z;
    return moved;
  }
  const { s, d } = nearest(p.x, p.z);
  const max = s.w * 0.66 - r;
  if (d <= max) return false;
  const k = max / d;
  p.x = s.p.x + (p.x - s.p.x) * k;
  p.z = s.p.z + (p.z - s.p.z) * k;
  return true;
}

// ================================================================ builder

export interface CaveExtras {
  /** The rock's surface as triangles (the walls, roof and floor as drawn): what loose bodies hit. */
  caveTri: { pos: Float32Array; idx: Uint32Array };
  /** The return station: its three buttons (world), its idle animation, the portal's own light column. */
  ret: { buttons: { at: THREE.Vector3; mat: THREE.MeshStandardMaterial; cap: THREE.Mesh }[]; anim: StationAnim; column: THREE.Mesh; padGlow: THREE.MeshBasicMaterial; light: THREE.PointLight; local: (p: THREE.Vector3) => THREE.Vector3 };
  eggs: { mesh: THREE.Group; at: THREE.Vector3; eaten: boolean }[];
  drips: { top: THREE.Vector3; floor: number; t: number; every: number }[];
  packs: { trigger: number; at: { x: number; z: number }[] }[];
  /** Eyes in the dark of each pack's hole, till it's come out. */
  eyes: { obj: THREE.Object3D; pack: number; at: THREE.Vector3 }[];
  /** What light there is at a point, from all that glows near it (for whatever moves: him, his arms, them). */
  lightAt: (p: THREE.Vector3, out: THREE.Color) => THREE.Color;
}

/** Something that glows: its light's laid on the rock round it, once. */
interface Light {
  p: THREE.Vector3;
  c: THREE.Color;
  r: number;
  k: number;
}
interface Inst {
  m: THREE.Matrix4;
  c?: THREE.Color;
  /** Where its light's worked out for (rock things). */
  at?: THREE.Vector3;
}
/** Nothing's drawn from further off than this: the haze has it. */
const SIGHT = 42;

export class Level16CaveBuilder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  /** What stands up from the floor too big to walk through. */
  private trunks: { x: number; z: number; r: number; h: number }[] = [];
  private shootables: THREE.Object3D[] = [];
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private rock!: THREE.MeshStandardMaterial;
  private loosen!: THREE.MeshStandardMaterial;
  /** What glows in its own colours: the fungus, the threads. */
  private bio!: THREE.MeshStandardMaterial;
  private lights: Light[] = [];
  private lit = new Map<number, Light[]>();
  private glows: Glow[] = [];
  private chunks: Level16Data['chunks'] = [];
  private far: Level16Data['far'] = [];
  private eyes: CaveExtras['eyes'] = [];
  /** The rock's lengths, waiting for every light to be in before theirs is laid on them. */
  private bare: { g: THREE.BufferGeometry; z0: number; z1: number; out?: THREE.Vector3 }[] = [];
  private retRoom!: THREE.Group;
  private caveTri: CaveExtras['caveTri'] = { pos: new Float32Array(0), idx: new Uint32Array(0) };

  build(): Level16Data & CaveExtras {
    const rockT = caveRock();
    this.rock = air(triplanar(new THREE.MeshStandardMaterial({ map: rockT, bumpMap: rockT, bumpScale: 1.9, vertexColors: true, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide }), 0.4, 1), { rock: true });
    // (the same, its grain finer: for what's small)
    this.loosen = air(triplanar(new THREE.MeshStandardMaterial({ map: rockT, bumpMap: rockT, bumpScale: 1.2, vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), 1.15, 1), { rock: true });
    this.bio = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide }), { lum: true, glow: 0.3 });
    const mesh = this.buildPassage();
    for (const m of this.shootables) m.updateMatrixWorld(true);
    const eggs = this.buildEggs();
    const holes = this.buildHoles();
    this.buildGrowth(holes);
    const drips = this.buildDrips();
    const { portal, ret } = this.buildReturnStation();
    const dummyMat = (u: Record<string, { value: unknown }>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms: u });
    const far = new THREE.Vector3(0, -999, 999);
    this.buildCocoons();
    this.group.add(spores(150, 24, 7, [0x5ad8ff, 0x8affc8, 0xc08aff], 0.8), spores(420, 17, 6, [0xffffff], 1, true));
    // Every light's in: on to the rock with it
    this.layLight();
    const unmap = paintGlow({ x0: -32, x1: 32, z0: -162, z1: 14 }, this.glows, caveFloor, 6);
    const traps: THREE.Vector3[] = [-12, -47, -56, -100, -125].map((z) => {
      const { s } = nearest(0, z);
      const off = (Math.sin(z) * 0.5) * s.w * 0.5;
      const x = s.p.x + s.t.z * off;
      const zz = s.p.z - s.t.x * off;
      return new THREE.Vector3(x, caveGround(x, zz), zz);
    });
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      start: { pos: new THREE.Vector3(0, caveGround(0, 2), 2), yaw: 0 },
      door: { slab: new THREE.Object3D(), collider: { box: new THREE.Box3(far, far), disabled: true }, button: far.clone(), buttonMat: new THREE.MeshStandardMaterial(), light: new THREE.PointLight(), open: () => {} },
      tablet: { obj: new THREE.Object3D(), at: far.clone(), beacon: new THREE.MeshStandardMaterial() },
      portal,
      trunks: this.trunks,
      water: dummyMat({ uT: { value: 0 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } }),
      bubbleSpots: drips.map((d) => ({ x: d.top.x, z: d.top.z, y: d.floor + 0.02, r: 0.4 })),
      sky: dummyMat({ uT: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2() } }),
      planets: [],
      far: this.far,
      dispose: () => {
        unmap();
        rockT.dispose();
      },
      terrain: mesh,
      mapCanvas: this.buildMap(),
      mapBounds: { x0: -30, x1: 30, z0: -160, z1: 12 },
      specimens: [],
      station: { update: () => {} },
      chunks: this.chunks,
      trapSpots: traps,
      note: { at: far.clone(), obj: new THREE.Object3D(), cologne: far.clone() },
      glowMats: this.glowMats,
      arenaTrees: [],
      caveGate: { box: new THREE.Box3(far.clone(), far.clone()), disabled: true },
      groundFog: dummyMat({ uT: { value: 0 }, uScale: { value: 1 }, uAlpha: { value: 0 } }),
      caveTri: this.caveTri,
      ret,
      // Seven hundred meshes of furnished room at the far end of 150 m of cave: drawn only from its last stretch
      roomFar: { obj: this.retRoom, at: new THREE.Vector3(0, RETURN_ROOM.y + 1.5, RZ), r: 23 },
      eggs,
      drips,
      packs: holes,
      eyes: this.eyes,
      lightAt: (p, out) => this.lightAt(p, null, out)
    };
  }

  /**
   * The passage itself: a tube round the curve, its cross-section a tall
   * oval with the bottom cut flat for a floor, the walls pushed in and out by
   * noise so they bulge and fold, a cap at the far end and a glow at the
   * mouth behind him.
   */
  private buildPassage(): THREE.Mesh {
    const R = 36;
    const ringEvery = 2;
    const rings = samples.filter((_, i) => i % ringEvery === 0);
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
    const mesh = chunks[0];
    // The far end shut with rock; the near end the light of outside
    const last = rings[rings.length - 1];
    {
      // (a hole in it the size of the station room's front, which closes it: broken rock all round, standing out from it)
      const R0 = Math.max(last.w, last.h) * 1.3;
      // (spread out from the middle of the opening)
      const cy = RETURN_ROOM.y + 1.5;
      const y0 = RETURN_ROOM.y - 0.15 - cy;
      const y1 = RETURN_ROOM.y + RETURN_ROOM.h + 0.25 - cy;
      const cp: number[] = [];
      const ci: number[] = [];
      const N = 72;
      const M = 12;
      for (let j = 0; j <= M; j++)
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2;
          const c = Math.cos(a);
          const sn = Math.sin(a);
          // From the opening's own edge out to past the rock
          const t = Math.min(c > 0 ? 4.35 / c : c < 0 ? -4.35 / c : 99, sn > 0 ? y1 / sn : sn < 0 ? y0 / sn : 99);
          const u = (j / M) ** 1.3;
          const r = t + (R0 - t) * u;
          const x = c * r;
          const y = sn * r;
          const up = y > y0 + 0.4 ? 1 : 0;
          const out = j === 0 ? 0 : up * Math.min(1, u * 5) * (0.2 + Math.max(0, fbm(x * 0.5, y * 0.5 + 4) + 0.35) * 0.8 + ridged(x * 0.7, y * 0.7) * 0.4);
          cp.push(x, y, out);
        }
      for (let j = 0; j < M; j++)
        for (let i = 0; i < N; i++) {
          const a = j * N + i;
          const b = j * N + ((i + 1) % N);
          ci.push(a, b, a + N, b, b + N, a + N);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
      g.setIndex(ci);
      g.translate(0, cy, RETURN_ROOM.z1 + 0.06);
      g.computeVertexNormals();
      this.bare.push({ g, z0: RETURN_ROOM.z1, z1: RETURN_ROOM.z1 + 1, out: new THREE.Vector3(0, 0, 1) });
    }
    const first = rings[0];
    const sky = new THREE.Mesh(new THREE.CircleGeometry(Math.max(first.w, first.h) * 1.3, 32), new THREE.MeshBasicMaterial({ map: mouthLight(), toneMapped: false, fog: false }));
    sky.position.copy(first.p).add(new THREE.Vector3(0, first.h * 0.45, 0)).addScaledVector(first.t, -0.4);
    sky.lookAt(sky.position.clone().add(first.t));
    this.group.add(sky);
    this.chunks.push({ mesh: sky, lo: 0, hi: SIGHT, z0: 6, z1: 8 });
    this.shine(new THREE.Vector3(0, 2.2, 5.5), 0x6a58d8, 13, 2.6);
    return mesh;
  }

  // ------------------------------------------------------------- light

  /** Something glowing at `p`: on the rock round it, and on whatever comes by. */
  private shine(p: THREE.Vector3, color: number, r: number, k: number, floor = 1): void {
    this.lights.push({ p: p.clone(), c: new THREE.Color(color).lerp(Level16CaveBuilder.PALE, 0.07), r, k });
    const h = Math.max(0, p.y - caveFloor(p.x, p.z));
    const g = Math.min(1, k * 0.42 * Math.max(0, 1 - h / 6)) * floor;
    if (g > 0.02) this.glows.push({ x: p.x, z: p.z, r: r * 0.85, color, k: g });
  }

  private static readonly PALE = new THREE.Color(1, 1, 1);
  private static readonly L = new THREE.Vector3();
  /** The light at `p` (on a face looking along `n`, if it's a face), and which way most of it's coming from. */
  private lightAt(p: THREE.Vector3, n: THREE.Vector3 | null, out: THREE.Color, dir?: THREE.Vector3): THREE.Color {
    if (!this.lit.size)
      for (const l of this.lights)
        for (let b = Math.floor((l.p.z - l.r) / 4); b <= Math.floor((l.p.z + l.r) / 4); b++) {
          const a = this.lit.get(b);
          if (a) a.push(l);
          else this.lit.set(b, [l]);
        }
    out.setRGB(0, 0, 0);
    dir?.set(0, 0, 0);
    const L = Level16CaveBuilder.L;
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
  private layLight(): void {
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
        const s = b.out ? null : nearest(p.x, p.z).s;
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
  private stone(p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color): THREE.Color {
    const a = fbm(p.x * 0.12 + p.y * 0.2, p.z * 0.12) * 0.5 + 0.5;
    const band = ridged(p.y * 0.55 + fbm(p.x * 0.2, p.z * 0.2) * 1.4, p.z * 0.03);
    out.setHex(0x8d8894).lerp(Level16CaveBuilder.TINT[0], THREE.MathUtils.clamp(a * 1.6 - 0.3, 0, 1));
    out.lerp(Level16CaveBuilder.TINT[1], THREE.MathUtils.clamp((band - 0.62) * 2.4, 0, 0.75));
    if (n.y > 0.6) out.lerp(Level16CaveBuilder.TINT[2], Math.min(1, (n.y - 0.6) * 2.2));
    return out;
  }
  private static readonly TINT = [new THREE.Color(0x6c628c), new THREE.Color(0xa07868), new THREE.Color(0x6f675f)];

  /** Loose rock, instanced: lit once every light's in. */
  private loose: { geo: THREE.BufferGeometry; list: Inst[] }[] = [];

  /** Many of one thing, in lengths of the cave, each drawn only when it's in sight. */
  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: Inst[], hi = SIGHT): void {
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

  /** What grows where: the colours of its light, by how far in. */
  private hue(z: number): number {
    const l = z > -27 ? [0x2ad0ff, 0x30ffc8, 0x3a9aff] : z > -58 ? [0x3a8cff, 0x34ffd0, 0x62ff9a] : z > -98 ? [0xa04cff, 0xff46c0, 0x6a62ff] : z > -124 ? [0xff8a34, 0xa8ff4a, 0xffb84a] : [0x3aa4ff, 0x4ad8ff, 0x46ffc0];
    return l[Math.floor(Math.random() * l.length)];
  }

  /** The rock over (x, z): where, and which way it faces. */
  private roofOver(x: number, z: number): { p: THREE.Vector3; n: THREE.Vector3 } | null {
    this.rc.set(new THREE.Vector3(x, caveFloor(x, z) + 1.4, z), new THREE.Vector3(0, 1, 0));
    this.rc.far = 18;
    const hit = this.rc.intersectObjects(this.shootables, false)[0];
    if (!hit?.face) return null;
    const n = hit.face.normal.clone();
    if (n.y > 0) n.negate();
    return { p: hit.point, n };
  }

  /** A point on the floor at sample i, `off` half-widths to one side. */
  private floorAt(i: number, off: number): THREE.Vector3 {
    const s = samples[THREE.MathUtils.clamp(i, 0, samples.length - 1)];
    const x = s.p.x - s.t.z * off * s.w;
    const z = s.p.z + s.t.x * off * s.w;
    return new THREE.Vector3(x, caveFloor(x, z), z);
  }

  /**
   * Everything that lives here, and the light of it: shelves of fungus up the
   * walls and caps along their feet; great mushrooms standing in the first
   * cavern and the last; the second a geode, crystals out of every side; lights
   * strung on threads from the roofs, and a sky of them over the last. A cleft
   * in the first cavern's roof lets the outside in, in shafts. And the rock's
   * own growths: stalactites, stalagmites, pillars where they've met, rubble,
   * the bones of what came in before him.
   */
  private buildGrowth(holes: CaveExtras['packs']): void {
    const V3 = THREE.Vector3;
    const up = new V3(0, 1, 0);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const bas = new THREE.Matrix4();
    const put = (p: THREE.Vector3, r: THREE.Quaternion, x: number, y = x, z = x): THREE.Matrix4 => new THREE.Matrix4().compose(p, r.clone(), new V3(x, y, z));
    const tight = (z: number): boolean => SQUEEZES.some((c) => Math.abs(c.z - z) < c.len);
    const nearHole = (p: THREE.Vector3, d: number): boolean => holes.some((h) => h.at.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < d));
    const chamber = (z: number): number => CHAMBERS.findIndex((c) => Math.abs(c.z - z) < 9);
    const shelf: Inst[] = [];
    const caps: Inst[][] = [[], []];
    const cryst: Inst[][] = [[], []];
    const roots: Inst[] = [];
    const drip: Inst[][] = [[], [], []];
    const pillars: Inst[][] = [[], []];
    const stones: Inst[] = [];
    const bones: Inst[] = [];
    const lures: Inst[] = [];
    const worms: { p: THREE.Vector3; s: number; c: THREE.Color }[] = [];
    // ---- Up the walls: a clump of shelves every few metres, and caps growing at their foot
    for (let i = 16; i < samples.length - 12; i += 5 + Math.floor(Math.random() * 6)) {
      const z = samples[i].p.z;
      const side = Math.random() < 0.5 ? -1 : 1;
      if (chamber(z) !== 1 && Math.random() < (tight(z) ? 0.55 : 0.88)) {
        const w = this.wallPoint(i, side, 0.5 + Math.random() * (tight(z) ? 0.9 : 2.2));
        const r = this.findRock(w.p, w.n, -0.04);
        if (r && !nearHole(r.p, 2.6)) {
          const c = this.hue(z);
          const s = tight(z) ? 0.2 + Math.random() * 0.14 : 0.26 + Math.random() * 0.36;
          const f = new V3(r.n.x, r.n.y * 0.3, r.n.z).normalize();
          const x = new V3().crossVectors(up, f).normalize();
          q.setFromRotationMatrix(bas.makeBasis(x, new V3().crossVectors(f, x), f));
          shelf.push({ m: put(r.p, q, s), c: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.08) });
          this.shine(r.p.clone().addScaledVector(f, 0.75 * s + 0.35).add(new V3(0, -0.15, 0)), c, 3.6 + s * 4.5, 0.75 + s * 1.3);
        }
      }
      for (let k = 0; k < 1 + Math.floor(Math.random() * 2.4); k++) {
        const p = this.floorAt(i + Math.floor(Math.random() * 6), side * (0.58 + Math.random() * 0.12));
        if (nearHole(p, 2)) continue;
        const c = this.hue(p.z);
        const s = 0.7 + Math.random() * 1.1;
        q.setFromEuler(e.set((Math.random() - 0.5) * 0.3, Math.random() * 6.28, (Math.random() - 0.5) * 0.3));
        caps[k % 2].push({ m: put(p, q, s), c: new THREE.Color(c) });
        this.shine(p.clone().add(new V3(0, 0.22 * s, 0)), c, 2.4 * s, 0.5 * s);
      }
    }
    // ---- The great mushrooms: the first cavern's, and the last's
    const giants = [0, 1, 2].map((v) => giantMushroom(v));
    const big: Inst[][] = [[], [], []];
    const stand = (ci: number, dz: number, off: number, v: number, sc: number): void => {
      const { i } = nearest(0, CHAMBERS[ci].z + dz);
      const p = this.floorAt(i, off);
      if (nearHole(p, 2.4)) return;
      const c = this.hue(p.z);
      const g = giants[v];
      q.setFromAxisAngle(up, off > 0 ? Math.PI : 0);
      big[v].push({ m: put(p.clone().add(new V3(0, -0.1, 0)), q, sc), c: new THREE.Color(c) });
      const in1 = new V3(samples[i].p.x - p.x, 0, samples[i].p.z - p.z).normalize();
      this.shine(p.clone().addScaledVector(in1, 0.5).add(new V3(0, g.h * sc * 0.78, 0)), c, 6.5 + g.r * sc * 1.6, 2.4);
      this.glows.push({ x: p.x, z: p.z, r: g.r * sc * 2.4, color: c, k: 0.55 });
      this.trunks.push({ x: p.x, z: p.z, r: g.stem * sc, h: g.h * sc });
      for (const kid of g.kids) this.trunks.push({ x: p.x + (off > 0 ? -kid.x : kid.x) * sc, z: p.z + (off > 0 ? -kid.z : kid.z) * sc, r: kid.r * sc, h: kid.h * sc });
    };
    stand(0, 5.5, -0.7, 0, 1);
    stand(0, 1, 0.74, 1, 0.95);
    stand(0, -4.5, -0.72, 1, 1.05);
    stand(0, -6, 0.7, 2, 1);
    stand(0, -1.5, -0.76, 2, 0.9);
    stand(2, 8, 0.72, 1, 1.1);
    stand(2, 5, -0.74, 1, 1.35);
    stand(2, 0.5, 0.74, 0, 1.5);
    stand(2, 2, -0.7, 2, 1.2);
    stand(2, 10, -0.7, 0, 0.9);
    giants.forEach((g, v) => this.instanced(g.geo, this.bio, big[v]));
    // ---- The geode: crystals from the second cavern's floor, walls and roof; odd ones elsewhere
    const crystal = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0.15 }), { lum: true, own: true });
    const grow = (p: THREE.Vector3, n: THREE.Vector3, s: number, c: number, k = 1): void => {
      q.setFromUnitVectors(up, n.clone().add(new V3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4)).normalize());
      cryst[Math.random() < 0.5 ? 0 : 1].push({ m: put(p, q, s), c: new THREE.Color(c) });
      this.shine(p.clone().addScaledVector(n, 1.1 * s), c, 2.6 + s * 2.5, (0.55 + s * 0.55) * k);
    };
    for (let k = 0; k < 30; k++) {
      const { i } = nearest(0, CHAMBERS[1].z + (Math.random() - 0.5) * 17);
      const c = this.hue(samples[i].p.z);
      const s = 0.4 + Math.random() ** 2 * 1.5;
      if (k % 3 === 2) {
        const f = this.floorAt(i, (Math.random() - 0.5) * 1.1);
        const r = this.roofOver(f.x, f.z);
        if (r) grow(r.p, r.n, s * 0.9, c);
      } else {
        const w = this.wallPoint(i, k % 2 ? 1 : -1, 0.1 + Math.random() * 4.5);
        const r = this.findRock(w.p, w.n, -0.05);
        if (r && !nearHole(r.p, 2.8)) grow(r.p, r.n, s, c);
      }
    }
    for (let i = 24; i < samples.length - 8; i += 14 + Math.floor(Math.random() * 14)) {
      if (chamber(samples[i].p.z) === 1) continue;
      const w = this.wallPoint(i, Math.random() < 0.5 ? 1 : -1, 0.4 + Math.random() * 2.6);
      const r = this.findRock(w.p, w.n, -0.04);
      if (r && !nearHole(r.p, 2.8)) grow(r.p, r.n, 0.22 + Math.random() * 0.4, this.hue(r.p.z), 0.8);
    }
    cryst.forEach((l, v) => this.instanced(crystalCluster(v), crystal, l));
    // ---- Roofs: threads hung with lights; and over the last cavern, and patches of the others, a sky of them
    const blue = new THREE.Color();
    const sky = (z0: number, z1: number, n: number, hang: number): void => {
      for (let k = 0; k < n; k++) {
        const { i } = nearest(0, z0 + Math.random() * (z1 - z0));
        const f = this.floorAt(i, (Math.random() + Math.random() - 1) * 0.95);
        const r = this.roofOver(f.x, f.z);
        if (!r || r.p.y < f.y + 3.2) continue;
        blue.setHSL(0.5 + Math.random() * 0.11, 0.9, 0.6);
        worms.push({ p: r.p.clone().addScaledVector(r.n, 0.03), s: 0.06 + Math.random() ** 3 * 0.17, c: blue.clone() });
        if (Math.random() < hang) {
          const l = Math.min(0.3 + Math.random() ** 2 * 2.6, r.p.y - f.y - 2.6);
          q.setFromAxisAngle(up, Math.random() * 6.28);
          if (l > 0.2) lures.push({ m: put(r.p, q, 1, l, 1), c: blue.clone() });
        }
      }
    };
    sky(-129, -147, 620, 0.2);
    sky(-29, -47, 230, 0.22);
    sky(-74, -91, 90, 0.05);
    sky(-9, -18, 90, 0.2);
    sky(-94, -104, 90, 0.25);
    this.group.add(glowworms(worms));
    this.instanced(lureThread(), this.bio, lures);
    for (const [z, k, r] of [[-133, 1.3, 9], [-138, 1.8, 10], [-143, 1.6, 10], [-34, 0.9, 7], [-41, 0.9, 7], [-13, 0.6, 5], [-99, 0.6, 5]]) {
      const { s } = nearest(0, z);
      this.shine(new V3(s.p.x, s.p.y + s.h * 0.86, s.p.z), 0x2a8cff, r, k, 0);
      this.glows.push({ x: s.p.x, z: s.p.z, r: r * 0.9, color: 0x1a5ab0, k: 0.28 });
    }
    // ---- The cleft: the star's light down through the first cavern's roof, and a thinner one before the last door
    for (const [z, off, n] of [[-36, 0.12, 5], [-134, -0.2, 3]]) {
      const { i } = nearest(0, z);
      const f = this.floorAt(i, off);
      const lean = new V3(0.16, 1, 0.12).normalize();
      const roof = this.roofOver(f.x, f.z);
      if (!roof) continue;
      const H = roof.p.y - f.y;
      const at: { x: number; y: number; z: number; w: number; l: number }[] = [];
      const slit: number[] = [];
      for (let k = 0; k <= n * 3; k++) {
        const u = k / (n * 3) - 0.5;
        const x = f.x + lean.x * H + u * 2.3;
        const zz = f.z + lean.z * H + u * 1.1 + Math.sin(k * 2.3) * 0.16;
        const r = this.roofOver(x, zz);
        const y = (r ? r.p.y : roof.p.y) - 0.05;
        const w = 0.13 * (1 - (2 * u) ** 2) * (0.6 + 0.4 * Math.sin(k * 1.7) ** 2);
        slit.push(x + w * 0.4, y, zz - w, x - w * 0.4, y, zz + w);
        if (k % 3 === 1) at.push({ x: x - lean.x * H, y: f.y, z: zz - lean.z * H, w: 0.35 + Math.random() * 0.6, l: H * 1.02 });
      }
      const ix: number[] = [];
      for (let k = 0; k < slit.length / 6 - 1; k++) ix.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(slit, 3));
      g.setIndex(ix);
      const crack = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xc4d8ff, toneMapped: false, side: THREE.DoubleSide, fog: false }));
      const shaft = beams(at, 1, { dir: lean, color: new V3(0.3, 0.38, 0.52) });
      const both = new THREE.Group();
      both.add(crack, shaft);
      this.group.add(both);
      this.far.push({ obj: both, at: f.clone(), r: 40 });
      this.shine(f.clone().add(new V3(0, 1.1, 0)), 0x9cbcff, 6, 1.7);
      this.shine(f.clone().addScaledVector(lean, H * 0.93), 0x9cbcff, 4, 1.1, 0);
    }
    // ---- The rock's own: hanging from the roof (none low enough to meet his head)
    const hang = (x: number, z: number, l: number, w: number): void => {
      const r = this.roofOver(x, z);
      if (!r) return;
      const room = r.p.y - caveFloor(x, z) - 2.35;
      const L = Math.min(l, room);
      if (L < 0.12) return;
      q.setFromEuler(e.set((Math.random() - 0.5) * 0.08, Math.random() * 6.28, (Math.random() - 0.5) * 0.08));
      drip[Math.floor(Math.random() * 3)].push({ m: put(r.p, q, w, L, w), at: r.p.clone().add(new V3(0, -L * 0.5, 0)) });
    };
    for (let k = 0; k < 210; k++) {
      const i = 6 + Math.floor(Math.random() * (samples.length - 12));
      const f = this.floorAt(i, (Math.random() + Math.random() - 1) * 0.9);
      const s = samples[i];
      const l = 0.3 + Math.random() ** 2 * s.h * 0.34;
      // (in bunches: a long one, its short ones round it)
      hang(f.x, f.z, l, 0.55 + l * 0.42);
      for (let j = 0; j < 2; j++) hang(f.x + (Math.random() - 0.5) * 0.9, f.z + (Math.random() - 0.5) * 0.9, l * (0.2 + Math.random() * 0.5), 0.4 + l * 0.2);
    }
    // Standing up from the floor's edges, out of his way
    for (let k = 0; k < 120; k++) {
      const i = 6 + Math.floor(Math.random() * (samples.length - 14));
      const p = this.floorAt(i, (Math.random() < 0.5 ? -1 : 1) * (0.63 + Math.random() * 0.1));
      if (nearHole(p, 2.2)) continue;
      const l = 0.25 + Math.random() ** 2 * (chamber(samples[i].p.z) >= 0 ? 2.2 : 0.9);
      q.setFromEuler(e.set(Math.PI + (Math.random() - 0.5) * 0.12, Math.random() * 6.28, (Math.random() - 0.5) * 0.12));
      const w = 0.7 + l * 0.6;
      drip[Math.floor(Math.random() * 3)].push({ m: put(p, q, w, l, w), at: p.clone().add(new V3(0, l * 0.5, 0)) });
    }
    // And met in the middle: pillars, at the caverns' sides
    for (const [z, off, w] of [[-33.5, 0.78, 4], [-44, -0.78, 4.6], [-77, 0.78, 3.6], [-88, -0.76, 4.2], [-136, 0.8, 5], [-145, -0.78, 5.4], [-131, -0.8, 4.2]]) {
      const { i } = nearest(0, z);
      const p = this.floorAt(i, off);
      const r = this.roofOver(p.x, p.z) ?? { p: p.clone().add(new V3(0, samples[i].h * 0.7, 0)) };
      const H = r.p.y - p.y;
      if (H < 1.5 || nearHole(p, 3)) continue;
      const at = p.clone().add(new V3(0, H * 0.45, 0)).lerp(new V3(samples[i].p.x, p.y + H * 0.45, samples[i].p.z), 0.12);
      q.setFromAxisAngle(up, Math.random() * 6);
      pillars[pillars[0].length > pillars[1].length ? 1 : 0].push({ m: put(p.clone().add(new V3(0, -0.15, 0)), q, w * 0.2, H + 0.45, w * 0.2), at });
      this.trunks.push({ x: p.x, z: p.z, r: w * 0.14, h: H });
    }
    drip.forEach((l, v) => {
      const g = dripstone(v);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.36), 3));
      this.instanced(g, this.loosen, l);
    });
    pillars.forEach((l, v) => {
      const g = pillar(v);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.4), 3));
      this.instanced(g, this.rock, l);
    });
    // ---- Rubble along the walls' feet; small stuff anywhere
    {
      let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      g = mergeVertices(g);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      const v = new V3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        v.multiplyScalar(0.72 + ridged(v.x * 1.1 + 3, v.y * 1.1 + v.z) * 0.5);
        p.setXYZ(i, v.x, v.y * 0.72, v.z);
      }
      g = g.toNonIndexed();
      g.computeVertexNormals();
      g = mergeVertices(g);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.4), 3));
      for (let k = 0; k < 260; k++) {
        const i = 4 + Math.floor(Math.random() * (samples.length - 10));
        const edge = k % 3 !== 0;
        const p2 = this.floorAt(i, edge ? (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.12) : (Math.random() - 0.5) * 1.1);
        const s2 = edge ? 0.1 + Math.random() ** 2 * 0.42 : 0.03 + Math.random() * 0.06;
        q.setFromEuler(e.set(Math.random() * 6, Math.random() * 6, Math.random() * 6));
        stones.push({ m: put(p2, q, s2, s2, s2 * (0.8 + Math.random() * 0.5)), at: p2.clone().add(new V3(0, s2, 0)) });
      }
      this.instanced(g, this.loosen, stones);
    }
    // ---- Bones, by the holes they were dragged to
    {
      const sh = new THREE.CylinderGeometry(0.018, 0.018, 0.34, 7, 3);
      const kn = [-1, 1].flatMap((a) => [-1, 1].map((b) => new THREE.SphereGeometry(0.03, 7, 6).translate(b * 0.018, a * 0.17, 0)));
      const g = whole([sh, ...kn].map((x) => part(x, 0xb4a88c)));
      for (const h of holes)
        for (let k = 0; k < 16; k++) {
          const a = h.at[k % h.at.length];
          const p = new V3(a.x + (Math.random() - 0.5) * 3, 0, a.z + (Math.random() - 0.5) * 3);
          const o = caveOffAxis(p.x, p.z);
          if (o.d > o.w * 0.68) continue;
          p.y = caveFloor(p.x, p.z) + 0.025;
          q.setFromEuler(e.set(Math.PI / 2 + (Math.random() - 0.5) * 0.3, 0, Math.random() * 6.28));
          const s = 0.6 + Math.random() * 1.1;
          bones.push({ m: put(p, q, s) });
        }
      this.instanced(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), bones, 26);
    }
    // ---- Roots come through from above
    for (let k = 0; k < 16; k++) {
      const i = 10 + Math.floor(Math.random() * (samples.length - 30));
      if (tight(samples[i].p.z)) continue;
      const side = k % 2 ? 1 : -1;
      const h = Math.min(samples[i].h * 0.72, 5.5);
      const w = this.wallPoint(i, side, h);
      const r = this.findRock(w.p, w.n, 0.05);
      if (!r || nearHole(r.p, 2.5)) continue;
      const f = new V3(r.n.x, 0, r.n.z).normalize();
      const x = new V3().crossVectors(up, f).normalize();
      q.setFromRotationMatrix(bas.makeBasis(x, up, f));
      const c = this.hue(r.p.z);
      roots.push({ m: put(r.p, q, 0.55, Math.min(0.6, h / 7), 0.55), c: new THREE.Color(c) });
    }
    this.instanced(hangingRoots(), this.bio, roots, 32);
    this.instanced(shelves(), this.bio, shelf);
    caps.forEach((l, v) => this.instanced(capCluster(v), this.bio, l, 36));
  }

  /** A point on the wall at sample i, `side` ±1, `up` metres off the floor, pushed `into` the rock. */
  private rc = new THREE.Raycaster();
  /**
   * The rock as drawn near `p` (wallPoint's is the passage's smooth outline;
   * the real wall bulges in front of it or folds back behind): found by
   * looking back at it along `n` from in front. `lift` off it.
   */
  private onRock(p: THREE.Vector3, n: THREE.Vector3, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
    return this.findRock(p, n, lift) ?? { p: p.clone().addScaledVector(n, lift), n: n.clone() };
  }

  /** The same, or null where there's no rock to be found that way. */
  private findRock(p: THREE.Vector3, n: THREE.Vector3, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } | null {
    this.rc.set(p.clone().addScaledVector(n, 1.8), n.clone().negate());
    this.rc.far = 3.6;
    const hit = this.rc.intersectObjects(this.shootables, false)[0];
    if (!hit || !hit.face || Math.abs(hit.distance - 1.8) > 1.2) return null;
    const nn = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (nn.dot(n) < 0) nn.negate();
    return { p: hit.point.clone().addScaledVector(nn, lift), n: nn };
  }

  private wallPoint(i: number, side: number, up: number, into = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
    const s = samples[Math.min(samples.length - 1, Math.max(0, i))];
    const sd = new THREE.Vector3(-s.t.z, 0, s.t.x).multiplyScalar(side);
    const yy = up - s.h * 0.45;
    const half = s.w * Math.pow(Math.sqrt(Math.max(0, 1 - (yy / (s.h * 0.55)) ** 2)), 0.7);
    const p = s.p.clone().addScaledVector(sd, Math.max(half, s.w * 0.68) + into);
    p.y += up;
    return { p, n: sd.clone().negate() };
  }

  /**
   * Egg clusters on the walls. Each egg is a swollen, lumpy, translucent sac,
   * pale at the top and bruise-dark at the root, glistening wet, a net of dark
   * red veins climbing it from the base and branching; through the shell a
   * warm glow and the dark curled shape of what's growing in it; strings of
   * slime hanging off it. They sit in a fleshy nest stuck to the rock, the
   * nest's own veins running out across the wall, slime running down from it
   * to a glistening pool on the floor. He can eat them (the scene).
   */
  private buildEggs(): CaveExtras['eggs'] {
    const eggs: CaveExtras['eggs'] = [];
    const R = 0.22;
    const SY = 1.45;
    const shell = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      sheen: 0.7,
      sheenColor: new THREE.Color(0xffb0c0),
      transparent: true,
      opacity: 0.8
    });
    const vein = new THREE.MeshStandardMaterial({ color: 0x4a0618, emissive: 0x7a0a1c, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.1 });
    const slime = new THREE.MeshPhysicalMaterial({ color: 0x6a7a30, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.55, emissive: 0x0c1206, depthWrite: false });
    const flesh = wetFlesh(2, { clearcoat: 1, rough: 0.25 });
    // A point on the egg's surface: height y (−1 root … 1 tip) round angle a, pushed out by `out`
    const onEgg = (y: number, a: number, out = 0): THREE.Vector3 => {
      const r = R * Math.sqrt(Math.max(0, 1 - y * y)) * (1 + 0.05 * Math.sin(a * 3 + y * 5)) + out;
      return new THREE.Vector3(Math.cos(a) * r, y * R * SY, Math.sin(a) * r);
    };
    // Three of them, each its own lumps and its own veins (shared by every egg)
    const variants = [0, 1, 2].map((v) => {
      let seed = 17 + v * 31;
      const rnd = (): number => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      const geo = new THREE.SphereGeometry(R, 40, 30);
      const pa = geo.getAttribute('position') as THREE.BufferAttribute;
      const col = new Float32Array(pa.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i);
        const y = pa.getY(i);
        const z = pa.getZ(i);
        const a = Math.atan2(z, x);
        const yy = y / R;
        // Lumpy, bulging where something pushes from inside, pinched toward the root
        const lump = 1 + fbm(x * 18 + v * 3, z * 18 + y * 12) * 0.12 + Math.max(0, Math.sin(a * 2 + v) * Math.sin(yy * 2.4)) * 0.09 - Math.abs(Math.sin(a * 5 + v)) * 0.025 - Math.max(0, -yy - 0.6) * 0.25;
        pa.setXYZ(i, x * lump, y * SY, z * lump);
        // Pale bruised flesh: cream at the tip, pink, purple-black at the root; mottled
        // Sickly: a yellowed tip, a grey-pink middle gone bruise-purple and black at the root; blotched
        c.setHex(0xd8c890).lerp(new THREE.Color(0xa87878), THREE.MathUtils.clamp(0.5 - yy * 0.6, 0, 1)).lerp(new THREE.Color(0x2a0820), THREE.MathUtils.clamp(-yy - 0.2, 0, 1));
        const blot = fbm(x * 22 + 5, z * 22 + y * 9 + v);
        if (blot > 0.25) c.lerp(new THREE.Color(0x5a3a1a), Math.min(1, (blot - 0.25) * 3));
        c.multiplyScalar(0.7 + fbm(x * 40, y * 40 + v) * 0.3);
        col.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      // The veins: up from the root, wandering round it, branching, thinning toward the tip
      const tubes: THREE.BufferGeometry[] = [];
      const climb = (y0: number, a0: number, len: number, rad: number, depth: number): void => {
        const pts: THREE.Vector3[] = [];
        let a = a0;
        let y = y0;
        const n = 9;
        for (let k = 0; k <= n; k++) {
          pts.push(onEgg(Math.min(0.93, y), a, 0.004));
          y += len / n;
          a += (rnd() - 0.5) * 0.5;
          if (depth < 2 && k === 4 && rnd() < 0.8) climb(y, a + (rnd() < 0.5 ? 0.5 : -0.5), len * 0.55, rad * 0.62, depth + 1);
        }
        tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, rad, 5, false));
      };
      for (let k = 0; k < 8; k++) climb(-0.95, (k / 8) * Math.PI * 2 + rnd() * 0.5, 1.2 + rnd() * 0.5, 0.0045, 0);
      const veins = mergeGeometries(tubes, false)!;
      // Strings of slime from its lower side, sagging, a bead on the end of each
      const strands: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 2; k++) {
        const a = rnd() * Math.PI * 2;
        const p0 = onEgg(-0.55, a);
        const L = 0.12 + rnd() * 0.22;
        const crv = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(Math.cos(a) * 0.03, -L * 0.5, Math.sin(a) * 0.03)), p0.clone().add(new THREE.Vector3(Math.cos(a) * 0.02, -L, Math.sin(a) * 0.02))]);
        strands.push(new THREE.TubeGeometry(crv, 10, 0.0035, 5, false));
        const bead = new THREE.SphereGeometry(0.009, 8, 6);
        bead.scale(1, 1.4, 1);
        bead.translate(p0.x + Math.cos(a) * 0.02, p0.y - L, p0.z + Math.sin(a) * 0.02);
        strands.push(bead.toNonIndexed());
      }
      const drool = mergeGeometries(strands.map((g) => (g.index ? g.toNonIndexed() : g)), false)!;
      return { geo, veins, drool };
    });
    // What's in it: curled up, its head tucked, a dark shape against the glow; the veins and the slime with it, all one mesh
    const curl = new THREE.TorusGeometry(0.085, 0.042, 10, 20, Math.PI * 1.6);
    curl.rotateY(Math.PI / 2);
    const head = new THREE.SphereGeometry(0.04, 12, 10);
    head.translate(0, 0.07, 0.03);
    const coreGeo = new THREE.SphereGeometry(0.09, 14, 12);
    coreGeo.scale(0.9, 1.4, 0.9);
    const inner = variants.map((v) => whole([part(coreGeo.clone(), 0xe04a18, 0.85), part(curl.clone(), 0x14040a), part(head.clone(), 0x14040a), part(v.veins, 0x7a0a1c, 0.35), part(v.drool, 0x6a7a30, 0.04)]));

    // ---- The clusters
    const spots = [40, 70, 110, 150, 190, 220, 250, 270, 300, 320, 350];
    spots.forEach((si, c) => {
      if (si >= samples.length) return;
      const side = c % 2 ? 1 : -1;
      const w0 = this.wallPoint(si, side, 0.4 + (c % 3) * 0.5, 0);
      const base = this.onRock(w0.p, w0.n, -0.12);
      const cl = new THREE.Group();
      this.group.add(cl);
      this.far.push({ obj: cl, at: base.p.clone(), r: 40 });
      this.shine(base.p.clone().addScaledVector(base.n, 0.6), 0xff5426, 4.8, 1.05);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), base.n);
      // The nest: a lumpy fleshy mound on the rock
      const nestGeo = new THREE.SphereGeometry(0.75, 28, 18);
      const np = nestGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < np.count; i++) {
        const x = np.getX(i);
        const y = np.getY(i);
        const z = np.getZ(i);
        const k = 1 + fbm(x * 4 + c, y * 4) * 0.25;
        np.setXYZ(i, x * k, y * k * 0.75, z * 0.32 * k);
      }
      nestGeo.computeVertexNormals();
      const nest = new THREE.Mesh(nestGeo, flesh);
      nest.position.copy(base.p);
      nest.quaternion.copy(q);
      cl.add(nest);
      // The nest's veins: out from under it across the wall, branching (a couple of metres of them)
      const vt: THREE.BufferGeometry[] = [];
      const u = new THREE.Vector3().crossVectors(base.n, new THREE.Vector3(0, 1, 0)).normalize();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + Math.random() * 0.4;
        const pts: THREE.Vector3[] = [];
        let d = 0.3;
        let aa = a;
        for (let j = 0; j < 7; j++) {
          const p = base.p.clone().addScaledVector(u, Math.cos(aa) * d).add(new THREE.Vector3(0, Math.sin(aa) * d * 0.8, 0));
          // pressed onto the rock itself (and no further than there's rock to be found)
          const r = this.findRock(p, base.n, 0.012);
          if (!r) break;
          pts.push(r.p);
          d += 0.22 + Math.random() * 0.1;
          aa += (Math.random() - 0.5) * 0.45;
        }
        if (pts.length >= 3) vt.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.014 - k * 0.0008, 6, false));
      }
      if (vt.length) cl.add(new THREE.Mesh(mergeGeometries(vt, false)!, vein));
      // Slime run down the wall from it, and a pool on the floor under it
      for (let k = 0; k < 3; k++) {
        const x0 = (Math.random() - 0.5) * 0.8;
        const top = this.onRock(base.p.clone().addScaledVector(u, x0).add(new THREE.Vector3(0, -0.35, 0)), base.n, 0.02).p;
        const floor = caveFloor(top.x + base.n.x * 0.3, top.z + base.n.z * 0.3);
        const mid = this.onRock(top.clone().add(new THREE.Vector3(0, -(top.y - floor) * 0.5, 0)), base.n, 0.02).p;
        const crv = new THREE.CatmullRomCurve3([top, mid, new THREE.Vector3(mid.x, floor + 0.02, mid.z).addScaledVector(base.n, 0.1)]);
        cl.add(new THREE.Mesh(new THREE.TubeGeometry(crv, 16, 0.012 + Math.random() * 0.012, 6, false), slime));
      }
      {
        const fp = base.p.clone().addScaledVector(base.n, 0.6);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.3 + Math.random() * 0.2, 24), slime);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(fp.x, caveFloor(fp.x, fp.z) + 0.025, fp.z);
        pool.scale.set(1.3, 0.8, 1);
        pool.renderOrder = 2;
        cl.add(pool);
      }
      fold(cl);
      // The eggs on it
      const n = 3 + (c % 4);
      for (let k = 0; k < n; k++) {
        const g = new THREE.Group();
        const off = new THREE.Vector3((Math.random() - 0.5) * 1.0, (Math.random() - 0.5) * 0.8, 0);
        // On the nest, on the rock: its root just into the flesh
        g.position.copy(this.onRock(base.p.clone().add(off.applyQuaternion(q)), base.n, 0.2).p);
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), base.n.clone().add(new THREE.Vector3(0, 0.9, 0)).normalize());
        const vr = variants[(c + k) % 3];
        const egg = new THREE.Mesh(vr.geo, shell);
        egg.renderOrder = 1;
        g.add(new THREE.Mesh(inner[(c + k) % 3], this.bio), egg);
        g.scale.setScalar(0.8 + Math.random() * 0.5);
        cl.add(g);
        eggs.push({ mesh: g, at: g.position.clone(), eaten: false });
      }
    });
    return eggs;
  }

  /**
   * Cocoons: man-sized bundles wound tight in pale silk, wet, lumpy with what's
   * inside, some hung from the roof on strands, some stuck to the walls, one
   * or two split and empty. Not to be eaten.
   */
  private buildCocoons(): void {
    const silk = new THREE.MeshPhysicalMaterial({ color: 0x9a9484, roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xf0f0e0), sheenRoughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    const strand = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.4, transparent: true, opacity: 0.8 });
    const wet = new THREE.MeshPhysicalMaterial({ color: 0x3a1420, roughness: 0.2, clearcoat: 1 });
    const make = (len: number, split: boolean): THREE.Group => {
      const g = new THREE.Group();
      const prof: THREE.Vector2[] = [];
      for (let k = 0; k <= 16; k++) {
        const u = k / 16;
        prof.push(new THREE.Vector2(0.001 + Math.sin(u * Math.PI) ** 0.7 * 0.28 * (1 + 0.15 * Math.sin(u * 9)), (u - 0.5) * len));
      }
      const body = new THREE.LatheGeometry(prof, 28);
      const bp = body.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < bp.count; i++) {
        const x = bp.getX(i);
        const y = bp.getY(i);
        const z = bp.getZ(i);
        // Lumps where what's inside presses out: a shoulder, a knee, a face
        const k = 1 + fbm(x * 6, y * 5 + z * 6) * 0.18 + Math.max(0, Math.sin(y * 4.2)) * 0.06;
        bp.setXYZ(i, x * k, y, z * k);
      }
      body.computeVertexNormals();
      g.add(new THREE.Mesh(body, silk));
      if (split) {
        // Torn open down its front, dark and wet inside, empty
        const gash = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), wet);
        gash.scale.set(0.5, len * 1.6, 0.4);
        gash.position.set(0, 0.05, 0.2);
        g.add(gash);
      }
      // Wound round and round with strands, and across
      const wraps: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 9; k++) {
        const pts: THREE.Vector3[] = [];
        const ph = Math.random() * 6;
        const turns = 2 + Math.random() * 2;
        for (let j = 0; j <= 40; j++) {
          const u = j / 40;
          const y = (u - 0.5) * len * 0.95;
          const r = Math.sin(u * Math.PI) ** 0.7 * 0.29 + 0.012;
          const a = ph + u * turns * Math.PI * 2 * (k % 2 ? 1 : -1);
          pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
        }
        wraps.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.006, 4, false));
      }
      g.add(new THREE.Mesh(mergeGeometries(wraps, false)!, strand));
      return g;
    };
    // Up the passage: hung from the roof (strands up to it), or stuck to a wall
    const rc = new THREE.Raycaster();
    for (const m of this.shootables) m.updateMatrixWorld(true);
    let k = 0;
    for (let i = 60; i < samples.length - 30; i += 34 + Math.floor(Math.random() * 16), k++) {
      const s = samples[i];
      if (SQUEEZES.some((q) => Math.abs(s.p.z - q.z) < q.len)) continue;
      const len = 1.4 + Math.random() * 0.5;
      const c = make(len, k % 4 === 3);
      const all = new THREE.Group();
      all.add(c);
      this.group.add(all);
      this.far.push({ obj: all, at: s.p.clone(), r: 38 });
      if (k % 2 === 0) {
        // Hung: find the rock over it
        const side = new THREE.Vector3(-s.t.z, 0, s.t.x);
        const at = s.p.clone().addScaledVector(side, (Math.random() - 0.5) * s.w * 0.7);
        rc.set(new THREE.Vector3(at.x, s.p.y + 1.5, at.z), new THREE.Vector3(0, 1, 0));
        const hit = rc.intersectObjects(this.shootables, false)[0];
        const roof = hit ? hit.point.y : s.p.y + s.h;
        const hangY = Math.max(s.p.y + 2.3 + len / 2, roof - 0.5 - len / 2);
        c.position.set(at.x, hangY, at.z);
        c.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * 6, (Math.random() - 0.5) * 0.25);
        // Its strands up to the rock
        const top = new THREE.Vector3(at.x, hangY + len / 2 - 0.05, at.z);
        const st: THREE.BufferGeometry[] = [];
        for (let j = 0; j < 4; j++) {
          const a = (j / 4) * Math.PI * 2;
          const end = new THREE.Vector3(at.x + Math.cos(a) * 0.4, roof + 0.2, at.z + Math.sin(a) * 0.4);
          st.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([top, top.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.05, 0)), end]), 8, 0.007, 4, false));
        }
        all.add(new THREE.Mesh(mergeGeometries(st, false)!, strand));
      } else {
        // Stuck to the wall, leaning, its foot near the floor
        const w0 = this.wallPoint(i, k % 4 === 1 ? 1 : -1, 0.9 + len * 0.4, 0);
        const w = this.onRock(w0.p, w0.n, 0.24);
        c.position.copy(w.p);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0).addScaledVector(w.n, -0.25).normalize());
      }
      fold(all);
    }
  }

  /** Water dripping from the roof: where it falls from, and still black pools where it lands. */
  private buildDrips(): CaveExtras['drips'] {
    const drips: CaveExtras['drips'] = [];
    const at: { x: number; z: number; r: number }[] = [];
    for (let i = 10; i < samples.length - 10; i += 9) {
      const s = samples[i];
      const side = new THREE.Vector3(-s.t.z, 0, s.t.x);
      const off = (Math.random() - 0.5) * s.w * 1.1;
      const x = s.p.x + side.x * off;
      const z = s.p.z + side.z * off;
      const roof = this.roofOver(x, z);
      drips.push({ top: new THREE.Vector3(x, (roof ? roof.p.y : s.p.y + s.h * 0.9) - 0.1, z), floor: caveFloor(x, z), t: Math.random() * 3, every: 0.8 + Math.random() * 2.5 });
      at.push({ x, z, r: 0.35 + Math.random() * 0.55 });
    }
    // The caverns' own: wide ones, their mushrooms and crystals standing in them upside down
    for (const [z, off, r] of [[-40, -0.22, 2.3], [-31, 0.2, 1.5], [-80, 0.22, 2], [-86, -0.2, 1.4], [-133, 0.24, 2.2], [-140, -0.24, 2.9]]) {
      const p = this.floorAt(nearest(0, z).i, off);
      at.push({ x: p.x, z: p.z, r });
    }
    this.group.add(pools(at, caveFloor));
    return drips;
  }

  /**
   * Holes in the walls where the hounds live; for each, the pack that comes
   * out of it (when he gets past `trigger`, going on along z).
   */
  private buildHoles(): CaveExtras['packs'] {
    const out: CaveExtras['packs'] = [];
    const dark = new THREE.MeshBasicMaterial({ color: 0x010102, side: THREE.BackSide });
    for (const [zc, side, trig, n] of [
      [-38, 1, -26, 4],
      [-82, -1, -68, 5],
      [-118, 1, -106, 4]
    ]) {
      const { i } = nearest(0, zc);
      const w = this.wallPoint(i, side, 0.8, 0.2);
      const hole = new THREE.Mesh(new THREE.SphereGeometry(1.3, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), dark);
      hole.position.copy(w.p);
      hole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), w.n.clone().negate());
      hole.scale.set(1, 1.3, 1.4);
      this.group.add(hole);
      const lip: THREE.BufferGeometry = new THREE.TorusGeometry(1.3, 0.38, 12, 34);
      lip.deleteAttribute('uv');
      {
        const lp = lip.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < lp.count; k++) {
          const x = lp.getX(k);
          const y = lp.getY(k);
          const f = 0.86 + ridged(x * 0.9 + zc, y * 0.9) * 0.34;
          lp.setXYZ(k, x * f, y * f, lp.getZ(k) * (0.8 + f * 0.6));
        }
      }
      const rim = new THREE.Object3D();
      rim.position.copy(w.p).addScaledVector(w.n, 0.1);
      rim.lookAt(rim.position.clone().add(w.n));
      rim.scale.set(1, 1.3, 1);
      rim.updateMatrix();
      lip.applyMatrix4(rim.matrix);
      lip.computeVertexNormals();
      this.bare.push({ g: lip, z0: w.p.z - 2, z1: w.p.z + 2 });
      this.chunks.push({ mesh: hole, lo: 0, hi: SIGHT, z0: w.p.z - 2, z1: w.p.z + 2 });
      // In it, watching: eyes, a pair to each of them
      const pairs: THREE.BufferGeometry[] = [];
      for (let k = 0; k < n; k++) {
        const x = (k - (n - 1) / 2) * 0.46;
        const y = -0.35 + ((k * 7) % 3) * 0.33;
        for (const s of [-1, 1]) pairs.push(part(new THREE.SphereGeometry(0.034, 8, 6).scale(1.25, 0.8, 0.6).translate(x + s * 0.075, y, (k % 2) * 0.16), 0xff5a2a, 1));
      }
      const eyes = new THREE.Mesh(whole(pairs), this.bio);
      eyes.position.copy(w.p).addScaledVector(w.n, 0.12);
      eyes.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), w.n);
      this.group.add(eyes);
      this.eyes.push({ obj: eyes, pack: out.length, at: eyes.position.clone() });
      const at: { x: number; z: number }[] = [];
      for (let k = 0; k < n; k++) {
        const p = w.p.clone().addScaledVector(w.n, 0.9 + (k % 2) * 0.6);
        const along = new THREE.Vector3(-w.n.z, 0, w.n.x).multiplyScalar((k - (n - 1) / 2) * 0.8);
        p.add(along);
        at.push({ x: p.x, z: p.z });
      }
      out.push({ trigger: trig, at });
    }
    return out;
  }

  /**
   * The station room cut into the rock past the last cavern: the arrival
   * station again (its receiver, console, jars, the lot), its airlock standing
   * open on to the cave. Three buttons on a post by the pad bring the receiver
   * up: a column of light in the hoop. That's the way home.
   */
  private buildReturnStation(): { portal: Level16Data['portal']; ret: CaveExtras['ret'] } {
    const outer = new THREE.Group();
    outer.position.set(0, RETURN_ROOM.y, RZ);
    outer.rotation.y = Math.PI;
    const g = new THREE.Group();
    g.position.z = -134.5;
    outer.add(g);
    this.group.add(outer);
    // What's in it: drawn only once he's near enough to see in at the door
    const inside = new THREE.Group();
    inside.position.copy(g.position);
    outer.add(inside);
    this.retRoom = inside;
    this.far.push({ obj: outer, at: new THREE.Vector3(0, RETURN_ROOM.y + 1.5, RZ), r: 46 });
    const x0 = -4;
    const x1 = 4;
    const z0 = 131;
    const z1 = 138;
    const h = RETURN_ROOM.h;
    // Solid boxes in the room's frame, as world boxes for him
    const solid = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
      const a = roomToWorld(ax, ay, az);
      const b = roomToWorld(bx, by, bz);
      this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)), new THREE.Vector3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z))) });
    };
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xb8bcb8, roughness: 0.6, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2e3338, roughness: 0.5, metalness: 0.6 });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x30353a, roughness: 0.55, metalness: 0.6 });
    const box = (w: number, hh: number, d: number, x: number, y: number, z: number, m: THREE.Material, isSolid = false): THREE.Mesh => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
      o.position.set(x, y, z);
      g.add(o);
      if (isSolid) solid(x - w / 2, y - hh / 2, z - d / 2, x + w / 2, y + hh / 2, z + d / 2);
      return o;
    };
    box(x1 - x0, 0.1, z1 - z0, 0, -0.03, (z0 + z1) / 2, floorMat);
    box(x1 - x0 + 0.4, 0.15, z1 - z0 + 0.4, 0, h + 0.075, (z0 + z1) / 2, wallMat);
    box(0.2, h, z1 - z0, x0 - 0.1, h / 2, (z0 + z1) / 2, wallMat, true);
    box(0.2, h, z1 - z0, x1 + 0.1, h / 2, (z0 + z1) / 2, wallMat, true);
    box(x1 - x0 + 0.4, h, 0.2, 0, h / 2, z1 + 0.1, wallMat, true);
    box(3.0, h, 0.2, x0 + 1.5, h / 2, z0 - 0.1, wallMat, true);
    box(3.0, h, 0.2, x1 - 1.5, h / 2, z0 - 0.1, wallMat, true);
    box(2.0, h - 2.5, 0.2, 0, 2.5 + (h - 2.5) / 2, z0 - 0.1, wallMat, true);
    for (let x = x0 + 1; x < x1; x += 2) box(0.06, h, 0.04, x, h / 2, z1 - 0.02, dark);
    for (let z = z0 + 1; z < z1; z += 2) {
      box(0.04, h, 0.06, x0 + 0.02, h / 2, z, dark);
      box(0.04, h, 0.06, x1 - 0.02, h / 2, z, dark);
    }
    // Its door, standing open on to the cave
    const door = airlock(g, solid, { z0, h });
    door.open(1);
    const furn = furnishStation(inside, solid, { x0, x1, z0, z1, h });
    this.buildFront(g, { x0, x1, z0, h });
    // The seven hundred pieces of it that never move, as a few dozen
    oneOfEach(outer);
    fold(inside, furn.moving);
    foldNodes(outer, new Set(furn.moving));
    // (its lights stay on when it's not drawn: one fewer, and every material there is would have to be made over)
    this.group.updateMatrixWorld(true);
    const lamps: THREE.Object3D[] = [];
    outer.traverse((o) => void ((o as THREE.Light).isLight && lamps.push(o)));
    for (const l of lamps) this.group.attach(l);
    solid(RECEIVER.x - 1.05, -0.1, RECEIVER.z - 1.05, RECEIVER.x + 1.05, 0.122, RECEIVER.z + 1.05);
    // A cold light in it, after the dark of the cave
    const light = new THREE.PointLight(0xdfeeff, 5, 10, 1.4);
    light.position.copy(roomToWorld(0, h - 0.4, 134.5));
    this.group.add(light);
    // ---- The receiver brought up: a column of light in the hoop, the pad glowing under it
    const disc = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uK: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uT; uniform float uK; varying vec2 vUv;
        void main(){
          float band = 0.5 + 0.5 * sin(vUv.y * 30.0 - uT * 6.0 + sin(vUv.x * 18.85) * 2.0);
          float edge = smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
          vec3 c = mix(vec3(0.2, 0.6, 1.0), vec3(0.85, 1.0, 1.0), band);
          gl_FragColor = vec4(c, edge * (0.15 + 0.75 * band) * uK);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, RECEIVER.h, 32, 1, true), disc);
    column.position.set(RECEIVER.x, RECEIVER.h / 2 + 0.12, RECEIVER.z);
    g.add(column);
    const padGlow = new THREE.MeshBasicMaterial({ color: 0x6ae0ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const pg = new THREE.Mesh(new THREE.CircleGeometry(1.0, 40), padGlow);
    pg.rotation.x = -Math.PI / 2;
    pg.position.set(RECEIVER.x, 0.14, RECEIVER.z);
    g.add(pg);
    const plight = new THREE.PointLight(0x6ae0ff, 0, 8, 1.4);
    plight.position.copy(roomToWorld(RECEIVER.x, 1.4, RECEIVER.z));
    this.group.add(plight);
    // ---- The three buttons, on a post by the pad: red, until each is pressed
    const post = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.4, metalness: 0.7 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd8b21c, roughness: 0.55 });
    const PX = -2.3;
    const PZ = 135.6;
    box(0.5, 1.05, 0.4, PX, 0.525, PZ, post, true);
    const top = box(0.62, 0.08, 0.5, PX, 1.09, PZ, yellow);
    top.rotation.x = 0.0;
    const buttons: CaveExtras['ret']['buttons'] = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2a1a, emissiveIntensity: 1.1, roughness: 0.4 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 18), mat);
      const bz = PZ - 0.15 + i * 0.15;
      cap.position.set(PX, 1.16, bz);
      g.add(cap);
      buttons.push({ at: roomToWorld(PX, 1.16, bz), mat, cap });
    }
    // A plate over them
    {
      const c = makeCanvas(256, 96);
      const x = c.getContext('2d')!;
      x.fillStyle = '#111';
      x.fillRect(0, 0, 256, 96);
      x.fillStyle = '#f2c400';
      x.font = 'bold 22px monospace';
      x.fillText('RETURN  //  K09-A > EARTH', 10, 34);
      x.font = '16px monospace';
      x.fillStyle = '#9ad8ff';
      x.fillText('PWR   SYNC   GATE', 40, 72);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.19), new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.5 }));
      plate.position.set(PX + 0.26, 0.85, PZ);
      plate.rotation.y = Math.PI / 2;
      g.add(plate);
    }
    void furn.pad;
    const at = CAVE_PORTAL.clone();
    return {
      portal: { group: outer, disc, at },
      ret: { buttons, anim: furn.anim, column, padGlow, light: plight, local: (p) => { g.updateWorldMatrix(true, false); return g.worldToLocal(p.clone()); } }
    };
  }

  /**
   * The front of it, as he comes on it from the cave: plate gone to rust and
   * weeping it, ribs, pipes run off into the rock, the frame's hazard paint;
   * two lamps on it still burning, and what's inside spilling out of the door.
   */
  private buildFront(g: THREE.Group, r: { x0: number; x1: number; z0: number; h: number }): void {
    const c = makeCanvas(1024, 400);
    const x = c.getContext('2d')!;
    x.fillStyle = '#4c5458';
    x.fillRect(0, 0, 1024, 400);
    for (let k = 0; k < 8; k++)
      for (let j = 0; j < 2; j++) {
        const v = 66 + Math.random() * 22;
        x.fillStyle = `rgb(${v},${v + 7},${v + 9})`;
        x.fillRect(k * 128 + 3, j * 200 + 3, 122, 194);
        x.fillStyle = 'rgba(0,0,0,0.5)';
        for (const [a, b] of [[12, 12], [112, 12], [12, 184], [112, 184], [62, 12], [62, 184]]) x.fillRect(k * 128 + a, j * 200 + b, 5, 5);
      }
    // Rust out of every seam and down
    for (let k = 0; k < 260; k++) {
      const px = Math.random() * 1024;
      const py = Math.random() < 0.6 ? Math.round(Math.random()) * 200 : Math.random() * 400;
      const l = 20 + Math.random() * 150;
      const gr = x.createLinearGradient(0, py, 0, py + l);
      gr.addColorStop(0, `rgba(${110 + Math.random() * 50},${50 + Math.random() * 20},24,${0.2 + Math.random() * 0.4})`);
      gr.addColorStop(1, 'rgba(90,44,24,0)');
      x.fillStyle = gr;
      x.fillRect(px, py, 2 + Math.random() * 9, l);
    }
    const damp = x.createLinearGradient(0, 250, 0, 400);
    damp.addColorStop(0, 'rgba(10,18,14,0)');
    damp.addColorStop(1, 'rgba(10,18,14,0.75)');
    x.fillStyle = damp;
    x.fillRect(0, 0, 1024, 400);
    x.font = 'bold 32px Arial';
    x.fillStyle = 'rgba(216,210,190,0.72)';
    x.fillText('K09-A', 160, 112);
    x.font = 'bold 14px Arial';
    x.fillText('RETURN GATE', 162, 136);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    const plate = new THREE.MeshStandardMaterial({ map: t, roughness: 0.62, metalness: 0.35 });
    const w = r.x1 - r.x0 + 0.4;
    const z = r.z0 - 0.212;
    const sheet = (x0: number, y0: number, x1: number, y1: number): THREE.Mesh => {
      const p = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
      const uv = p.getAttribute('uv') as THREE.BufferAttribute;
      // (seen from outside: its right's the room's left)
      for (let i = 0; i < 4; i++) uv.setXY(i, 1 - ((uv.getX(i) ? x0 : x1) + w / 2) / w, (uv.getY(i) ? y1 : y0) / r.h);
      p.rotateY(Math.PI);
      p.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
      return new THREE.Mesh(p, plate);
    };
    g.add(sheet(-w / 2, 0, -1, r.h), sheet(1, 0, w / 2, r.h), sheet(-1, 2.5, 1, r.h));
    const iron = new THREE.MeshStandardMaterial({ color: 0x33383c, roughness: 0.5, metalness: 0.6 });
    const rust = new THREE.MeshStandardMaterial({ color: 0x6a4028, roughness: 0.75, metalness: 0.3 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number): void => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(px, py, pz);
      g.add(o);
    };
    // What it stands on: a footing let into the cave's floor, stained, with a grating at the door
    const foot = new THREE.MeshStandardMaterial({ color: 0x3d3c3a, roughness: 0.95 });
    for (const s of [-1, 1]) {
      const b = new THREE.BoxGeometry(w / 2 - 0.85, 0.9, 0.62);
      add(b, foot, s * (0.95 + (w / 2 - 0.85) / 2), -0.4, z - 0.1);
    }
    add(new THREE.BoxGeometry(2.1, 0.9, 0.9), foot, 0, -0.47, z - 0.22);
    for (let k = 0; k < 9; k++) add(new THREE.BoxGeometry(1.9, 0.02, 0.035), iron, 0, -0.012, z - 0.62 + k * 0.075);
    for (const px of [-4.1, -3.05, -1.95, 1.95, 3.05, 4.1]) add(new THREE.BoxGeometry(0.12, r.h, 0.12), iron, px, r.h / 2, z - 0.05);
    for (const py of [0.08, r.h - 0.08]) add(new THREE.BoxGeometry(w, 0.16, 0.16), iron, 0, py, z - 0.06);
    for (const [y0, rr, m] of [[2.72, 0.055, rust], [2.9, 0.035, iron], [0.42, 0.07, rust]] as [number, number, THREE.Material][])
      for (const s of [-1, 1]) {
        const cv = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 1.35, y0, z - 0.02), new THREE.Vector3(s * 1.4, y0, z - 0.16), new THREE.Vector3(s * 2.6, y0 + 0.02, z - 0.18), new THREE.Vector3(s * 4.0, y0 + 0.1, z - 0.2), new THREE.Vector3(s * 5.4, y0 + 0.5, z - 0.1)]);
        g.add(new THREE.Mesh(new THREE.TubeGeometry(cv, 26, rr, 9), m));
        for (const u of [0.35, 0.6]) {
          const p = cv.getPointAt(u);
          add(new THREE.BoxGeometry(0.05, rr * 3, rr * 3), iron, p.x, p.y, p.z);
        }
      }
    const lamp = new THREE.MeshStandardMaterial({ color: 0x3a2a10, emissive: 0xffb45a, emissiveIntensity: 2.4 });
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.34, 0.2, 0.2), iron, s * 1.5, 2.78, z - 0.14);
      const o = new THREE.Mesh(new THREE.CircleGeometry(0.075, 18), lamp);
      o.position.set(s * 1.5, 2.77, z - 0.245);
      o.rotation.y = Math.PI;
      g.add(o);
      this.shine(roomToWorld(s * 1.6, 2.5, r.z0 - 0.9), 0xffa850, 6.5, 1.5);
    }
    this.shine(roomToWorld(0, 1.5, r.z0 - 1), 0xcfe6ff, 8.5, 1.9);
    this.glows.push({ x: 0, z: RETURN_ROOM.z1 + 0.6, r: 5.5, color: 0xcfe0ff, k: 0.8 });
  }

  /** The tracker's map: the passage drawn from above. */
  private buildMap(): HTMLCanvasElement {
    const W = 240;
    const H = Math.round((W * 172) / 60);
    const c = makeCanvas(W, H);
    const g = c.getContext('2d')!;
    g.fillStyle = '#081008';
    g.fillRect(0, 0, W, H);
    const px = (x: number): number => ((x + 30) / 60) * W;
    const pz = (z: number): number => ((z + 160) / 172) * H;
    g.strokeStyle = '#4a7a5a';
    g.lineCap = 'round';
    for (const s of samples) {
      g.lineWidth = (s.w * 2 * W) / 60;
      g.beginPath();
      g.moveTo(px(s.p.x), pz(s.p.z));
      g.lineTo(px(s.p.x + s.t.x * 0.6), pz(s.p.z + s.t.z * 0.6));
      g.stroke();
    }
    return c;
  }
}

/**
 * The cave's rock, not a picture but what it's made from: red its height
 * (lumps, cracks, grain), green where the wet's got to, blue the threads
 * that grow through it (where it crosses the middle). Seamless.
 */
function caveRock(): THREE.CanvasTexture {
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
  t.anisotropy = 4;
  return t;
}

/** What's left of the outside, seen from in the cave: the canyon in a violet dusk, its cliffs one behind another in the haze, the ringed world over them. */
function mouthLight(): THREE.CanvasTexture {
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  const r = g.createLinearGradient(0, 40, 0, 330);
  r.addColorStop(0, '#1d1840');
  r.addColorStop(0.55, '#4b4290');
  r.addColorStop(1, '#8d83cf');
  g.fillStyle = r;
  g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(214,220,255,0.8)';
  for (let k = 0; k < 90; k++) g.fillRect(Math.random() * S, Math.random() * 230, 1.3, 1.3);
  // The world overhead, lit from one side
  const w = g.createRadialGradient(196, 172, 4, 212, 186, 44);
  w.addColorStop(0, '#cfc0f2');
  w.addColorStop(0.7, '#7a68b8');
  w.addColorStop(1, 'rgba(70,60,130,0.2)');
  g.fillStyle = w;
  g.beginPath();
  g.arc(212, 186, 40, 0, 7);
  g.fill();
  g.strokeStyle = 'rgba(206,196,255,0.5)';
  g.lineWidth = 3;
  g.beginPath();
  g.ellipse(212, 186, 70, 14, -0.35, 0, 7);
  g.stroke();
  // Cliffs: each nearer lot darker, rising at the sides
  const tint = ['#6f66b4', '#50488e', '#352f68', '#1e1a42'];
  tint.forEach((col, k) => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, S);
    for (let x = 0; x <= S; x += 4) {
      const side = Math.abs(x / S - 0.5) * 2;
      const y = 292 + k * 26 - side * side * (110 + k * 34) - periodicFbm((x / S) * 7 + k * 3.7, k + 0.5, 64, 4) * 90 + 40;
      g.lineTo(x, y);
    }
    g.lineTo(S, S);
    g.fill();
    const mist = g.createLinearGradient(0, 270 + k * 28, 0, 390 + k * 28);
    mist.addColorStop(0, 'rgba(150,140,222,0)');
    mist.addColorStop(1, `rgba(140,132,214,${0.34 - k * 0.06})`);
    g.fillStyle = mist;
    g.fillRect(0, 270 + k * 28, S, S);
  });
  // Trees like great mushrooms, black against it, a light or two in them
  for (const [x, h, k] of [[120, 92, 1], [168, 58, 0.7], [352, 74, 0.85], [404, 118, 1.2], [300, 40, 0.5]] as [number, number, number][]) {
    g.fillStyle = '#141030';
    g.fillRect(x - 3 * k, 398 - h, 6 * k, h + 20);
    g.beginPath();
    g.ellipse(x, 398 - h, 30 * k, 13 * k, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = 'rgba(120,240,220,0.9)';
    for (let j = 0; j < 5; j++) g.fillRect(x + (Math.random() - 0.5) * 48 * k, 398 - h + Math.random() * 14, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
