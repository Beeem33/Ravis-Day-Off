import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import { makeCanvas } from './Level8Builder';
import { triplanar, fbm, type Level16Data } from './Level16Builder';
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
}

export class Level16CaveBuilder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private rock!: THREE.MeshStandardMaterial;
  private retRoom!: THREE.Group;
  private caveTri: CaveExtras['caveTri'] = { pos: new Float32Array(0), idx: new Uint32Array(0) };

  build(): Level16Data & CaveExtras {
    this.rock = triplanar(new THREE.MeshStandardMaterial({ map: wetRock(), bumpMap: wetRock(true), bumpScale: 2.2, color: 0x8a8478, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }), 0.3, 1);
    const mesh = this.buildPassage();
    const eggs = this.buildEggs();
    const drips = this.buildDrips();
    this.buildGlow();
    const holes = this.buildHoles();
    const { portal, ret } = this.buildReturnStation();
    const dummyMat = (u: Record<string, { value: unknown }>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms: u });
    const far = new THREE.Vector3(0, -999, 999);
    this.buildCocoons();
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
      trunks: [],
      water: dummyMat({ uT: { value: 0 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } }),
      bubbleSpots: drips.map((d) => ({ x: d.top.x, z: d.top.z, y: d.floor + 0.02, r: 0.4 })),
      sky: dummyMat({ uT: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2() } }),
      planets: [],
      terrain: mesh,
      mapCanvas: this.buildMap(),
      mapBounds: { x0: -30, x1: 30, z0: -160, z1: 12 },
      specimens: [],
      station: { update: () => {} },
      chunks: [],
      trapSpots: traps,
      note: { at: far.clone(), obj: new THREE.Object3D(), cologne: far.clone() },
      glowMats: this.glowMats,
      arenaTrees: [],
      caveGate: { box: new THREE.Box3(far.clone(), far.clone()), disabled: true },
      groundFog: dummyMat({ uT: { value: 0 }, uScale: { value: 1 }, uAlpha: { value: 0 } }),
      caveTri: this.caveTri,
      ret,
      // Seven hundred meshes of furnished room at the far end of 150 m of cave: drawn only from its last stretch
      roomFar: { obj: this.retRoom, at: new THREE.Vector3(0, RETURN_ROOM.y + 1.5, RZ), r: 42 },
      eggs,
      drips,
      packs: holes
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
      const m = new THREE.Mesh(g, this.rock);
      m.userData.projectDecals = true;
      this.group.add(m);
      this.shootables.push(m);
      chunks.push(m);
    }
    geo.dispose();
    const mesh = chunks[0];
    // The far end shut with rock; the near end the light of outside
    const last = rings[rings.length - 1];
    {
      // (a hole in it the size of the station room's front, which closes it)
      const R0 = Math.max(last.w, last.h) * 1.3;
      const cy = last.p.y + last.h * 0.45;
      const sh = new THREE.Shape();
      sh.absarc(0, 0, R0, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      const y0 = RETURN_ROOM.y - 0.15 - cy;
      const y1 = RETURN_ROOM.y + RETURN_ROOM.h + 0.25 - cy;
      hole.moveTo(-4.35, y0);
      hole.lineTo(-4.35, y1);
      hole.lineTo(4.35, y1);
      hole.lineTo(4.35, y0);
      hole.closePath();
      sh.holes.push(hole);
      const cap = new THREE.Mesh(new THREE.ShapeGeometry(sh, 40), this.rock);
      cap.position.set(0, cy, RETURN_ROOM.z1 + 0.06);
      this.group.add(cap);
    }
    const first = rings[0];
    const sky = new THREE.Mesh(new THREE.CircleGeometry(Math.max(first.w, first.h) * 1.3, 32), new THREE.MeshBasicMaterial({ color: 0x2a1a40, toneMapped: false }));
    sky.position.copy(first.p).add(new THREE.Vector3(0, first.h * 0.45, 0)).addScaledVector(first.t, -0.4);
    sky.lookAt(sky.position.clone().add(first.t));
    this.group.add(sky);
    return mesh;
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
    const glow = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xd8481a, emissiveIntensity: 0.7, roughness: 0.4 });
    this.glowMats.push(glow);
    const embryo = new THREE.MeshStandardMaterial({ color: 0x14040a, roughness: 0.6 });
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
    // What's in it: curled up, its head tucked, a dark shape against the glow
    const curl = new THREE.TorusGeometry(0.085, 0.042, 10, 20, Math.PI * 1.6);
    curl.rotateY(Math.PI / 2);
    const head = new THREE.SphereGeometry(0.04, 12, 10);
    head.translate(0, 0.07, 0.03);
    const curled = mergeGeometries([curl.toNonIndexed(), head.toNonIndexed()], false)!;
    const coreGeo = new THREE.SphereGeometry(0.09, 14, 12);
    coreGeo.scale(0.9, 1.4, 0.9);

    // ---- The clusters
    const spots = [40, 70, 110, 150, 190, 220, 250, 270, 300, 320, 350];
    spots.forEach((si, c) => {
      if (si >= samples.length) return;
      const side = c % 2 ? 1 : -1;
      for (const m of this.shootables) m.updateMatrixWorld(true);
      const w0 = this.wallPoint(si, side, 0.4 + (c % 3) * 0.5, 0);
      const base = this.onRock(w0.p, w0.n, -0.12);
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
      this.group.add(nest);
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
      if (vt.length) this.group.add(new THREE.Mesh(mergeGeometries(vt, false)!, vein));
      // Slime run down the wall from it, and a pool on the floor under it
      for (let k = 0; k < 3; k++) {
        const x0 = (Math.random() - 0.5) * 0.8;
        const top = this.onRock(base.p.clone().addScaledVector(u, x0).add(new THREE.Vector3(0, -0.35, 0)), base.n, 0.02).p;
        const floor = caveFloor(top.x + base.n.x * 0.3, top.z + base.n.z * 0.3);
        const mid = this.onRock(top.clone().add(new THREE.Vector3(0, -(top.y - floor) * 0.5, 0)), base.n, 0.02).p;
        const crv = new THREE.CatmullRomCurve3([top, mid, new THREE.Vector3(mid.x, floor + 0.02, mid.z).addScaledVector(base.n, 0.1)]);
        this.group.add(new THREE.Mesh(new THREE.TubeGeometry(crv, 16, 0.012 + Math.random() * 0.012, 6, false), slime));
      }
      {
        const fp = base.p.clone().addScaledVector(base.n, 0.6);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.3 + Math.random() * 0.2, 24), slime);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(fp.x, caveFloor(fp.x, fp.z) + 0.025, fp.z);
        pool.scale.set(1.3, 0.8, 1);
        pool.renderOrder = 2;
        this.group.add(pool);
      }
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
        const core = new THREE.Mesh(coreGeo, glow);
        const inside = new THREE.Mesh(curled, embryo);
        inside.rotation.set(Math.random(), Math.random() * 6, 0);
        g.add(core, inside, egg, new THREE.Mesh(vr.veins, vein), new THREE.Mesh(vr.drool, slime));
        g.scale.setScalar(0.8 + Math.random() * 0.5);
        this.group.add(g);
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
    const silk = new THREE.MeshPhysicalMaterial({ color: 0xcfc8b4, roughness: 0.55, sheen: 1, sheenColor: new THREE.Color(0xf0f0e0), sheenRoughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.3 });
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
        this.group.add(c);
        // Its strands up to the rock
        const top = new THREE.Vector3(at.x, hangY + len / 2 - 0.05, at.z);
        const st: THREE.BufferGeometry[] = [];
        for (let j = 0; j < 4; j++) {
          const a = (j / 4) * Math.PI * 2;
          const end = new THREE.Vector3(at.x + Math.cos(a) * 0.4, roof + 0.2, at.z + Math.sin(a) * 0.4);
          st.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([top, top.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.05, 0)), end]), 8, 0.007, 4, false));
        }
        this.group.add(new THREE.Mesh(mergeGeometries(st, false)!, strand));
      } else {
        // Stuck to the wall, leaning, its foot near the floor
        const w0 = this.wallPoint(i, k % 4 === 1 ? 1 : -1, 0.9 + len * 0.4, 0);
        const w = this.onRock(w0.p, w0.n, 0.24);
        c.position.copy(w.p);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0).addScaledVector(w.n, -0.25).normalize());
        this.group.add(c);
      }
    }
  }

  /** Water dripping from the roof: where it falls from, and a puddle where it lands. */
  private buildDrips(): CaveExtras['drips'] {
    const drips: CaveExtras['drips'] = [];
    const puddleMat = new THREE.MeshStandardMaterial({ color: 0x0a1418, roughness: 0.02, metalness: 0.6, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    for (let i = 10; i < samples.length - 10; i += 9) {
      const s = samples[i];
      const side = new THREE.Vector3(-s.t.z, 0, s.t.x);
      const off = (Math.random() - 0.5) * s.w * 1.1;
      const x = s.p.x + side.x * off;
      const z = s.p.z + side.z * off;
      const floor = caveGround(x, z);
      const top = new THREE.Vector3(x, s.p.y + s.h * 0.9, z);
      drips.push({ top, floor, t: Math.random() * 3, every: 0.8 + Math.random() * 2.5 });
      const pd = new THREE.Mesh(new THREE.CircleGeometry(0.3 + Math.random() * 0.4, 18), puddleMat);
      pd.rotation.x = -Math.PI / 2;
      pd.position.set(x, floor + 0.02, z);
      pd.renderOrder = 2;
      this.group.add(pd);
      // A stalactite over it, the drip coming off its tip
      const st = new THREE.Mesh(new THREE.ConeGeometry(0.12 + Math.random() * 0.15, 0.8 + Math.random() * 1.2, 8, 3), this.rock);
      st.rotation.x = Math.PI;
      st.position.set(x, top.y + 0.6, z);
      this.group.add(st);
    }
    return drips;
  }

  /** Glowing fungus on the walls and floor-edges, crystals in clusters, more stalactites. */
  private buildGlow(): void {
    const fungus = new THREE.MeshStandardMaterial({ color: 0x101820, emissive: 0x3aa8d8, emissiveIntensity: 0.55, roughness: 0.5 });
    const crystal = new THREE.MeshStandardMaterial({ color: 0x1a0828, emissive: 0x8040d0, emissiveIntensity: 0.8, roughness: 0.15 });
    this.glowMats.push(fungus, crystal);
    const cap = new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.5, 1);
    const shard = new THREE.OctahedronGeometry(0.18, 0);
    shard.scale(0.6, 2.4, 0.6);
    const capM = new THREE.InstancedMesh(cap, fungus, 900);
    const shardM = new THREE.InstancedMesh(shard, crystal, 260);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let nc = 0;
    let ns = 0;
    for (let i = 0; i < samples.length; i += 2) {
      for (const side of [-1, 1]) {
        if (Math.random() < 0.16 && nc < 900) {
          const w = this.wallPoint(i, side, Math.random() * 1.2, -0.05);
          for (let k = 0; k < 2 && nc < 900; k++) {
            q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), w.n.clone().add(new THREE.Vector3(0, 1.5, 0)).normalize());
            const s = 0.6 + Math.random() * 1.2;
            m4.compose(w.p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4)), q, new THREE.Vector3(s, s, s));
            capM.setMatrixAt(nc++, m4);
          }
        }
        if (Math.random() < 0.035 && ns < 255) {
          const w = this.wallPoint(i, side, 0.5 + Math.random() * 3, 0.1);
          for (let k = 0; k < 4 && ns < 260; k++) {
            q.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 1.4, Math.random() * 6, (Math.random() - 0.5) * 1.4));
            const s = 0.5 + Math.random() * 1.2;
            m4.compose(w.p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.5)), q, new THREE.Vector3(s, s, s));
            shardM.setMatrixAt(ns++, m4);
          }
        }
      }
    }
    capM.count = nc;
    shardM.count = ns;
    for (const im of [capM, shardM]) {
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      this.group.add(im);
    }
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
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.35, 10, 24), this.rock);
      rim.position.copy(w.p).addScaledVector(w.n, 0.1);
      rim.lookAt(rim.position.clone().add(w.n));
      rim.scale.set(1, 1.3, 1);
      this.group.add(rim);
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
    this.retRoom = outer;
    outer.position.set(0, RETURN_ROOM.y, RZ);
    outer.rotation.y = Math.PI;
    const g = new THREE.Group();
    g.position.z = -134.5;
    outer.add(g);
    this.group.add(outer);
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
    const furn = furnishStation(g, solid, { x0, x1, z0, z1, h });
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

/** Wet rock: seamless noise, darker and smoother than the canyon's, glistening (its own bump). */
function wetRock(bump = false): THREE.CanvasTexture {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const P = 8;
  const hash = (x: number, y: number): number => {
    const s = Math.sin(((x % P) + P) % P * 127.1 + (((y % P) + P) % P) * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x: number, y: number, p: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const m = (a: number): number => ((a % p) + p) % p;
    const a = hash(m(xi), m(yi));
    const b = hash(m(xi + 1), m(yi));
    const cc = hash(m(xi), m(yi + 1));
    const d = hash(m(xi + 1), m(yi + 1));
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const u = (i / S) * P;
      const v = (j / S) * P;
      let h = 0;
      let amp = 0.5;
      let f = 1;
      for (let o = 0; o < 5; o++) {
        h += noise(u * f, v * f, P * f) * amp;
        f *= 2;
        amp *= 0.5;
      }
      const k = (j * S + i) * 4;
      const val = bump ? h * 255 : 50 + h * 110;
      img.data[k] = val;
      img.data[k + 1] = bump ? val : val * 0.96;
      img.data[k + 2] = bump ? val : val * 0.9;
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (!bump) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
