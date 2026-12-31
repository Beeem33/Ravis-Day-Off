import * as THREE from 'three';
import { furnishStation, airlock, RECEIVER, roomShell, type StationAnim, stationHull } from './Level16Station';
import { pack } from './PackProps';
import { quickRay } from './QuickRay';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from '../core/mergeVertices';
import type { Collider } from './OfficeLevelBuilder';
import type { CombatLevel } from '../scenes/CombatScene';
import { makeCanvas } from './Level8Builder';
import { suitModel } from '../entities/FieldSuit';
import { AIR, AIR_TINT, TP_MAP, air, airOn, fold, foldNodes, oneOfEach, paintGlow, part, whole, type Glow } from './AlienAir';
import { buildTree, fernGeometry, moundGeometry, tuftGeometry, bulbStalk, reedGeometry, giantMushroom, crystalCluster, shelf, leviathan, spores, beams } from './AlienFlora';
import { canyonFaces, crag, hard, roomFor, shelfClump, stone, wallSpot, type Probe } from './AlienCrag';
import { GATE, buildGate, keycard, type AlienGate } from './AlienGate';

/**
 * Level16Builder — the far side of the Atom Warper.
 *
 * A canyon winding north between jagged, terraced walls of rock, under a
 * black sky with planets in it. The ground is a pale, porous sponge rolling
 * in hills, outcrops of rock standing up out of it; the water is a glowing
 * green, bubbling; the trees are purple and green.
 *
 *  - South end (z ≈ 135): a small survey station, where he arrives.
 *  - The canyon swings west: a meadow with a crashed survey drone and its
 *    tracker tablet; forest; it swings back east to a cliff (z ≈ 30) across
 *    it, five metres high: over it with the pressure shotgun.
 *  - A plateau to a rock massif blocking the canyon; a green lake at its
 *    foot and a flooded passage under it, round turns, up the other side.
 *  - North, the canyon winds again: a clearing where the big one lives; then
 *    a cave in the end wall, and in the cavern at the back of it, the exit
 *    portal.
 *
 * The ground's height is a function (groundY), shared with the scene: the
 * player walks on it directly, not on boxes.
 */

// ================================================================ the ground

export const WATER_Y = 4.6;
export const LAKE_BED = WATER_Y - 3.3;
/** The massif's footprint and its passage. */
export const MASSIF = { x0: -40, x1: 40, z0: -44, z1: -12, top: 33 };
export const CEIL_Y = WATER_Y - 0.45;
export const POOL_A = { x0: -10, x1: 10, z0: -12, z1: -1 };
export const POOL_B = { x0: -11, x1: 11, z0: -57, z1: -44 };
export const BUILDING = { x0: -4, x1: 4, z0: 131, z1: 138, h: 3.2 };
export const CLIFF_Z = 30;
const PATH: [number, number][] = [[0, -10.5], [0, -19], [9, -19], [9, -28], [-8, -28], [-8, -37], [0, -37], [0, -45.5]];
const PATH_HALF = 1.6;

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
/** hash() at a corner of the noise's grid, remembered: asked for the same few thousand corners millions of times over. */
const KEPT = 1 << 16;
const keptX = new Int32Array(KEPT).fill(0x7fffffff);
const keptY = new Int32Array(KEPT);
const kept = new Float64Array(KEPT);
function corner(x: number, y: number): number {
  const k = (Math.imul(x, 73) ^ Math.imul(y, 9973)) & (KEPT - 1);
  if (keptX[k] !== x || keptY[k] !== y) {
    keptX[k] = x;
    keptY[k] = y;
    kept[k] = hash(x, y);
  }
  return kept[k];
}
function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = corner(xi, yi);
  const b = corner(xi + 1, yi);
  const c = corner(xi, yi + 1);
  const d = corner(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x: number, y: number, oct = 4): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += noise(x * f, y * f) * amp;
    f *= 2.03;
    amp *= 0.5;
  }
  return s;
}
/** Ridged: sharp crests, for broken rock. 0..1. */
export function ridged(x: number, y: number): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < 4; i++) {
    const n = 1 - Math.abs(noise(x * f, y * f));
    s += n * n * amp;
    f *= 2.1;
    amp *= 0.5;
  }
  return s;
}
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The canyon's middle at z: it swings west and back east south of the massif, and again north of it. */
export function valleyX(z: number): number {
  const south = smoothstep(4, 18, z) * (1 - smoothstep(112, 126, z));
  const north = 1 - smoothstep(-72, -60, z);
  return south * 20 * Math.sin((z - 4) * 0.045) + north * 18 * Math.sin((z + 66) * 0.05);
}

export const ARENA = new THREE.Vector3(valleyX(-105), 0, -105);
export const MEADOW = new THREE.Vector3(valleyX(92) + 6, 0, 92);
/**
 * Past the big one: a chasm right across the canyon, far too deep to fall
 * into, and pillars of rock standing up out of it — too far apart to jump
 * between without the pressure shotgun. Then a ledge, and the cave.
 */
export const CHASM = { z0: -191.5, z1: -147, floor: -30 };
export const PILLARS = [
  [-161, 0, 6.0, 3.4],
  [-168, -15, 7.2, 2.6],
  [-177, 8, 8.0, 2.7]
].map(([z, dx, y, r]) => ({ x: valleyX(z) + dx, z, y, r }));
export const LEDGE_Y = 8.6;

type Pillar = { x: number; z: number; y: number; r: number };
/** A pillar's edge, out from its middle at angle `a`: broken, lobed, never round. */
export function pillarEdge(p: Pillar, a: number): number {
  return p.r * (1.04 + 0.15 * Math.sin(3 * a + p.z * 0.37) + 0.08 * Math.sin(5 * a + p.x * 0.7) + 0.04 * Math.sin(11 * a + p.z));
}
/** Its top: not flat — tilted a little, lumpy — but it can be stood on anywhere. */
export function pillarTop(p: Pillar, x: number, z: number): number {
  const dx = x - p.x;
  const dz = z - p.z;
  return p.y + 0.07 + dx * 0.04 * Math.sin(p.z) + dz * 0.04 * Math.cos(p.x) + fbm(x * 0.8 + 3, z * 0.8) * 0.16 - Math.hypot(dx, dz) * 0.03;
}
export function onPillar(p: Pillar, x: number, z: number): boolean {
  const d = Math.hypot(x - p.x, z - p.z);
  if (d > p.r * 1.35) return false;
  return d < pillarEdge(p, Math.atan2(z - p.z, x - p.x));
}
/** The chasm's near and far edges, wandering across the canyon rather than cut straight. */
export function chasmNear(x: number): number {
  return CHASM.z1 + Math.sin(x * 0.21 + 1.3) * 1.1 + Math.sin(x * 0.53) * 0.5;
}
export function chasmFar(x: number): number {
  return CHASM.z0 + Math.sin(x * 0.17 + 0.4) * 1.0 + Math.sin(x * 0.61 + 2) * 0.45;
}
/** The cave in the canyon's end wall: part two is in it. */
export const CAVE_MOUTH_Z = -203;
export const CAVE_X = valleyX(CAVE_MOUTH_Z);
export const CAVE_Y = LEDGE_Y;

/** The canyon's half-width at z: wide where there's somewhere to be, narrow between. */
export function halfWidth(z: number): number {
  let hw = 22 + 8 * Math.sin(z * 0.037 + 0.8) + 4 * fbm(z * 0.05, 7);
  hw = Math.max(hw, 34 * (1 - smoothstep(26, 38, Math.abs(z - ARENA.z))));
  hw = Math.max(hw, 30 * (1 - smoothstep(16, 24, Math.abs(z + 28))));
  hw = Math.max(hw, 27 * (1 - smoothstep(16, 26, Math.abs(z - 92))));
  return Math.max(hw, 16);
}

/** How far outside the canyon floor (x, z) is: > 0 up the walls. */
export function outside(x: number, z: number): number {
  const d = Math.abs(x - valleyX(z)) - halfWidth(z) + fbm(x * 0.06, z * 0.06) * 4;
  return Math.max(d, -206 - z, z - 150);
}

function pathDist(x: number, z: number, path: [number, number][] = PATH): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export function inPassage(x: number, z: number): boolean {
  return z < MASSIF.z1 + 0.6 && z > MASSIF.z0 - 0.6 && pathDist(x, z) < PATH_HALF;
}

export function inLake(x: number, z: number): boolean {
  const inA = x > POOL_A.x0 && x < POOL_A.x1 && z > POOL_A.z0 - 0.5 && z < POOL_A.z1;
  const inB = x > POOL_B.x0 && x < POOL_B.x1 && z > POOL_B.z0 && z < POOL_B.z1 + 0.5;
  return inA || inB || inPassage(x, z) || (nearPool(x, z, SHORE) && groundY(x, z) < WATER_Y);
}

/** How far out from a pool its bottom goes on rising: he's still in the water most of the way. */
const SHORE = 4.5;
/** Within `r` of either pool, on the sides that aren't the massif's. */
function nearPool(x: number, z: number, r: number): boolean {
  const a = x > POOL_A.x0 - r && x < POOL_A.x1 + r && z > POOL_A.z0 && z < POOL_A.z1 + r;
  return a || (x > POOL_B.x0 - r && x < POOL_B.x1 + r && z > POOL_B.z0 - r && z < POOL_B.z1);
}

/** Just inside the cave's mouth. */
export function inCave(x: number, z: number): boolean {
  return z < CAVE_MOUTH_Z + 0.5 && z > CAVE_MOUTH_Z - 12 && Math.abs(x - CAVE_X) < 4.4;
}

/** Over the chasm (not on a pillar). */
export function inChasm(x: number, z: number): boolean {
  if (z >= CHASM.z1 || z <= CHASM.z0) return false;
  if (z >= chasmNear(x) || z <= chasmFar(x)) return false;
  return !PILLARS.some((p) => onPillar(p, x, z));
}

/** Decorative ponds: shallow, glowing, bubbling (placed along the canyon's middle). */
export const PONDS: { x: number; z: number; r: number }[] = [
  [62, -8, 6],
  [44, 8, 5],
  [108, 6, 4.5],
  [-84, -9, 6],
  [-128, 10, 6.5]
].map(([z, dx, r]) => ({ x: valleyX(z) + dx, z, r }));

/** Outcrops: steep humps of broken rock standing up from the floor, to go round. */
/** The hill up the canyon from the station, where the pack first shows itself. */
export const HILL = { x: valleyX(96) - 8, z: 96, r: 11, h: 7.5 };

/** How far (x, z) is from the line of sight between the station's door and the hill's crest. */
function offSightline(x: number, z: number): number {
  const ax = 0;
  const az = 128;
  const bx = HILL.x;
  const bz = HILL.z;
  const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t));
}

/**
 * The hounds' dens: holes in the foot of the canyon wall a pack comes out of.
 * Each: its mouth on the canyon floor, which way it faces (yaw), and a point
 * a little way inside it.
 */
export interface Den {
  mouth: THREE.Vector3;
  inner: THREE.Vector3;
  yaw: number;
}
export const DENS: Den[] = [
  [8, 1],
  [-72, -1],
  [-134, 1],
  // On the near side of the chasm, not in it: they come out at him at its edge
  [-140, -1]
].map(([z, side]) => {
  // Out from the middle to the wall's foot
  const cx = valleyX(z);
  let x = cx;
  for (let d = 0; d < 60; d += 0.5) {
    x = cx + side * d;
    if (outside(x, z) > -0.6) break;
  }
  const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  const inward = side;
  return { mouth: new THREE.Vector3(x - side * 1.2, 0, z), inner: new THREE.Vector3(x + inward * 0.6, 0, z), yaw };
});

/** Where the dead explorer lies (near the den the north pack comes out of). */
export const EXPLORER = new THREE.Vector3(valleyX(-64) - 10, 0, -64);

export const OUTCROPS: { x: number; z: number; r: number; h: number }[] = [
  [121, 17, 6, 8],
  [76, -11, 7.5, 10],
  [52, 12, 6.5, 8],
  [12, -16, 6, 7],
  [-70, 13, 7, 9],
  [-142, -10, 7, 10],
  [-128, -18, 5, 7]
].map(([z, dx, r, h]) => ({ x: valleyX(z) + dx, z, r, h }));

/** The bones of something enormous, across the way between the meadow and the cliff: he walks up through its ribs. */
export const BONES = { x: 0.3, z: 78, yaw: -0.707, len: 17 };
function bonesD(x: number, z: number): number {
  const dx = -Math.sin(BONES.yaw);
  const dz = -Math.cos(BONES.yaw);
  const t = Math.max(-5.5, Math.min(BONES.len + 1, (x - BONES.x) * dx + (z - BONES.z) * dz));
  return Math.hypot(x - BONES.x - dx * t, z - BONES.z - dz * t);
}

/** The ground with no cave cut into it: the canyon, its walls, the hills, the outcrops, the flats. */
export function baseY(x: number, z: number): number {
  let h = fbm(x * 0.018, z * 0.018) * 2.6 + fbm(x * 0.07 + 30, z * 0.07) * 0.55;
  // North of the cliff, five metres up
  h += 5 * smoothstep(CLIFF_Z + 0.6, CLIFF_Z - 0.6, z + fbm(x * 0.08, 3) * 1.2);
  // Hills: rolling, walkable, kept off the places that need to be level
  const keep =
    Math.max(
      1 - smoothstep(14, 22, Math.hypot(x, z - 134.5)),
      1 - smoothstep(20, 28, Math.hypot(x - MEADOW.x, z - MEADOW.z)),
      1 - smoothstep(30, 40, Math.hypot(x - ARENA.x, z - ARENA.z)),
      1 - smoothstep(6, 12, Math.abs(z - CLIFF_Z)),
      // Nothing rolling up between the door and the hill: the pack on its crest has to be seen
      1 - smoothstep(5, 11, offSightline(x, z)),
      z < 6 && z > -64 && Math.abs(x) < 36 ? 1 : 0,
      z < -140 ? 1 : 0
    );
  h += Math.max(0, fbm(x * 0.022 + 7, z * 0.022 - 3)) * 9 * (1 - keep);
  // Outcrops: a hump, inside the crag that's built round it
  for (const o of OUTCROPS) {
    const d = Math.hypot(x - o.x, z - o.z);
    if (d > o.r * 1.15) continue;
    const k = smoothstep(o.r * 0.8, o.r * 0.25, d);
    h += o.h * k * (0.75 + 0.5 * ridged(x * 0.25, z * 0.25));
  }
  // The canyon walls: the hill behind the rock that's seen (AlienCrag's faces stand in front of it), and its crests over them
  const d = Math.abs(x - valleyX(z)) - halfWidth(z) + fbm(x * 0.06, z * 0.06) * 4;
  const ends = Math.max(0, z - 150) + Math.max(0, -206 - z);
  const w = Math.max(d, ends);
  if (w > 0) {
    let r = w * 2.6 + w * w * 0.12;
    r += ridged(x * 0.06, z * 0.06) * 2.5 * smoothstep(7, 11, w) - 4.5 * smoothstep(0.5, 3, w) * (1 - smoothstep(8, 11, w));
    // (their crests: peaks and saddles against the sky)
    h += r > 45 ? Math.min(r, 50 + 38 * ridged(x * 0.031 + 3, z * 0.031) + 9 * ridged(x * 0.12, z * 0.12 + 5)) : r;
  }
  // Flattened: the station's pad, the meadow, the clearing, the cave's mouth
  const flat = (cx2: number, cz: number, r: number, y: number): void => {
    const k = 1 - smoothstep(r * 0.6, r, Math.hypot(x - cx2, z - cz));
    h = h + (y - h) * k;
  };
  flat(0, 134.5, 12, 0.6);
  flat(MEADOW.x, MEADOW.z, 20, 0.4);
  flat(ARENA.x, ARENA.z, 30, 5.3);
  // The hill, after the flattening: it stands at the near edge of the meadow, its foot short of the drone
  const dh = Math.hypot(x - HILL.x, z - HILL.z);
  if (dh < HILL.r) h += HILL.h * 0.5 * (1 + Math.cos((Math.PI * dh) / HILL.r));
  return h;
}

/**
 * What the ground came to at each place the building of it asked about: the
 * same quarter of a million places, asked several times over, and all again
 * every time he dies. Only while building; anywhere he walks is worked out.
 */
const ASKED = 1 << 19;
let asked: Float64Array | null = null;
let asking = false;
const bits = new Float64Array(2);
const words = new Uint32Array(bits.buffer);

/** The tracker's map: drawn once, only ever read. */
let trackerMap: HTMLCanvasElement | null = null;

/** The ground's height at (x, z). */
export function groundY(x: number, z: number): number {
  if (!asking) return groundAt(x, z);
  asked ??= new Float64Array(ASKED * 3).fill(NaN);
  bits[0] = x;
  bits[1] = z;
  let h = Math.imul(words[0] ^ Math.imul(words[1], 0x9e3779b1), 0x85ebca6b) ^ Math.imul(words[2] ^ Math.imul(words[3], 0xc2b2ae35), 0x27d4eb2f);
  h = (h ^ (h >>> 15)) & (ASKED - 1);
  const k = h * 3;
  if (asked[k] !== x || asked[k + 1] !== z) {
    asked[k] = x;
    asked[k + 1] = z;
    asked[k + 2] = groundAt(x, z);
  }
  return asked[k + 2];
}
function groundAt(x: number, z: number): number {
  if (inCave(x, z)) return CAVE_Y + fbm(x * 0.4, z * 0.4) * 0.06;
  let h = baseY(x, z);
  // The chasm, its pillars, and the ledge beyond it (the canyon's walls still rise either side)
  if (z < chasmNear(x) + 0.01) {
    const wall = Math.abs(x - valleyX(z)) - halfWidth(z) + fbm(x * 0.06, z * 0.06) * 4 > 0;
    if (z <= chasmFar(x)) return Math.max(h, LEDGE_Y + fbm(x * 0.3, z * 0.3) * 0.12);
    for (const p of PILLARS) if (onPillar(p, x, z)) return pillarTop(p, x, z);
    if (!wall) return CHASM.floor + fbm(x * 0.1, z * 0.1) * 3;
    return h;
  }
  // (a beach he can walk up: an even slope but for its top and foot, never as steep as he can't stand on)
  const lakeEdge = (x0: number, x1: number, z0: number, z1: number): number => {
    const dx = Math.max(x0 - x, 0, x - x1);
    const dz = Math.max(z0 - z, 0, z - z1);
    const d = Math.min(1, Math.hypot(dx, dz) / SHORE);
    return 1 - (0.8 * d + 0.2 * smoothstep(0, 1, d));
  };
  // A bank round the lake, above the water, so the water stops where the pools do
  const rectD = (x0: number, x1: number, z0: number, z1: number): number => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
  const dPool = Math.min(rectD(POOL_A.x0, POOL_A.x1, POOL_A.z0 - 2, POOL_A.z1), rectD(POOL_B.x0, POOL_B.x1, POOL_B.z0, POOL_B.z1 + 2));
  if (dPool < 11) {
    const s = smoothstep(7, 11, dPool);
    h = Math.max(h, (WATER_Y + 0.45) * (1 - s) + h * s);
  }
  const k = Math.max(lakeEdge(POOL_A.x0, POOL_A.x1, POOL_A.z0 - 2, POOL_A.z1), lakeEdge(POOL_B.x0, POOL_B.x1, POOL_B.z0, POOL_B.z1 + 2));
  const under = z < MASSIF.z1 && z > MASSIF.z0 && Math.abs(x) < 30 ? 1 : 0;
  const kk = Math.max(k, under);
  h = h + (LAKE_BED + fbm(x * 0.2, z * 0.2) * 0.25 - h) * kk;
  for (const p of PONDS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > p.r + 4) continue;
    const flatY = pondBase(p);
    h += (flatY - h) * (1 - smoothstep(p.r + 1, p.r + 4, d));
    h -= 1.1 * (1 - smoothstep(p.r * 0.5, p.r + 0.8, d));
  }
  return h;
}

const pondY = new Map<object, number>();
function pondBase(p: { x: number; z: number; r: number }): number {
  let y = pondY.get(p);
  if (y === undefined) pondY.set(p, (y = baseY(p.x, p.z)));
  return y;
}

export function pondLevel(p: { x: number; z: number; r: number }): number {
  return pondBase(p) - 0.3;
}

// ================================================================ triplanar

/**
 * Texture by world position, not UVs: three projections blended by the
 * surface's facing, so a cliff gets the texture at its proper scale instead
 * of stretched down it, and nothing needs UVs. Its bump map too.
 */
export function triplanar<M extends THREE.MeshStandardMaterial>(mat: M, scale: number, bumpScale = 1): M {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tpScale = { value: scale };
    sh.uniforms.tpBump = { value: bumpScale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTpPos;\nvarying vec3 vTpNrm;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vTpPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vTpNrm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vTpPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTpNrm = normalize(mat3(modelMatrix) * objectNormal);
        #endif`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTpPos;
        varying vec3 vTpNrm;
        uniform float tpScale;
        uniform float tpBump;
        // How high the texture under it stands, if that's been read already (below zero: not yet)
        float tpH = -1.0;
        vec4 tpSample(sampler2D t, float s) {
          vec3 w = pow(abs(normalize(vTpNrm)), vec3(4.0));
          w /= (w.x + w.y + w.z);
          vec3 p = vTpPos * s;
          return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
        }`
      )
      .replace('#include <map_fragment>', TP_MAP)
      .replace(
        '#include <bumpmap_pars_fragment>',
        `#ifdef USE_BUMPMAP
          // How deep a bumpScale of 1 is, in metres
          #define TP_DEEP 0.016
          uniform sampler2D bumpMap;
          uniform float bumpScale;
          vec2 dHdxy_fwd() {
            float h = bumpScale * TP_DEEP * (tpH >= 0.0 ? tpH : tpSample(bumpMap, tpScale * tpBump).x);
            // (none where one pixel covers more of it than a bump does: there it'd break up into streaks)
            return vec2(dFdx(h), dFdy(h)) * (1.0 - smoothstep(0.02, 0.12, length(fwidth(vTpPos)) * tpScale));
          }
          // The slope of it in metres to the metre. (Three.js takes the rise from one pixel to the next as the slope, whatever a
          // pixel spans: flat close to, and further off or edge-on so steep it's only noise.)
          vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
            vec3 vSigmaX = dFdx( surf_pos.xyz );
            vec3 vSigmaY = dFdy( surf_pos.xyz );
            vec3 vN = surf_norm;
            vec3 R1 = cross( vSigmaY, vN );
            vec3 R2 = cross( vN, vSigmaX );
            float fDet = dot( vSigmaX, R1 ) * faceDirection;
            vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 ) * smoothstep(0.02, 0.2, abs(dot(vN, normalize(surf_pos))));
            return normalize( abs( fDet ) * surf_norm - vGrad );
          }
        #endif`
      );
  };
  mat.customProgramCacheKey = () => `tp${scale}_${bumpScale}`;
  return mat;
}

// ================================================================ textures

/**
 * The sponge, as a height map that tiles: pores of three sizes, each with a
 * raised lip, their sides falling away; ridges winding between them; grain.
 */
function spongePixels(S: number): Float32Array {
  const out = new Float32Array(S * S);
  for (const [P, size, deep, seed] of [[9, 0.44, 0.62, 3], [23, 0.4, 0.4, 41], [58, 0.38, 0.2, 97]]) {
    // (cells of a grid that wraps, a pore somewhere in most of them)
    const px = new Float32Array(P * P);
    const py = new Float32Array(P * P);
    const pr = new Float32Array(P * P);
    for (let k = 0; k < P * P; k++) {
      px[k] = hash(k, seed);
      py[k] = hash(k, seed + 1);
      const h = hash(k, seed + 2);
      pr[k] = h < 0.22 ? 0 : size * (0.35 + 0.65 * hash(k, seed + 5));
    }
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        const u = (i / S) * P;
        const v = (j / S) * P;
        const ci = Math.floor(u);
        const cj = Math.floor(v);
        let best = 9;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            const k = ((cj + b + P) % P) * P + ((ci + a + P) % P);
            if (!pr[k]) continue;
            const dx = ci + a + px[k] - u;
            const dy = cj + b + py[k] - v;
            const d = Math.sqrt(dx * dx + dy * dy * 1.5) / pr[k];
            if (d < best) best = d;
          }
        if (best < 1.5) out[j * S + i] += best < 1 ? -deep * (1 - best * best * best) : deep * 0.28 * Math.sin(((best - 1) / 0.5) * Math.PI);
      }
  }
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const u = (i / S) * 8;
      const v = (j / S) * 8;
      const big = periodicFbm(u, v, 8, 4);
      const ridge = 1 - Math.abs(periodicFbm(u + big * 1.5, v, 8, 2) * 2 - 1);
      out[j * S + i] = Math.max(0, Math.min(1, 0.62 + out[j * S + i] * 0.75 + (big - 0.5) * 0.25 + ridge * ridge * 0.1 + (hash(i, j) - 0.5) * 0.05));
    }
  return out;
}
let spongePx: Float32Array | null = null;
function spongeCanvas(put: (h: number, i: number, j: number, d: Uint8ClampedArray, k: number) => void): THREE.CanvasTexture {
  const S = 512;
  spongePx ??= spongePixels(S);
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const d = img.data; // (asked for once: the asking's slow)
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) put(spongePx[j * S + i], i, j, d, (j * S + i) * 4);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function spongeTexture(): THREE.CanvasTexture {
  const t = spongeCanvas((h, _i, _j, d, k) => {
    // Down in the pores dark and violet; the lips pale
    const v = Math.pow(h, 0.9);
    d[k] = 40 + v * 205;
    d[k + 1] = 34 + v * 205;
    d[k + 2] = 58 + v * 172;
    d[k + 3] = 255;
  });
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}
function spongeBump(): THREE.CanvasTexture {
  return spongeCanvas((h, _i, _j, d, k) => {
    d[k] = d[k + 1] = d[k + 2] = h * 255;
    d[k + 3] = 255;
  });
}

/** Value noise that wraps every `P` cells: a texture made from it tiles with no seam. */
function periodicNoise(x: number, y: number, P: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const m = (a: number): number => ((a % P) + P) % P;
  const a = corner(m(xi), m(yi));
  const b = corner(m(xi + 1), m(yi));
  const c = corner(m(xi), m(yi + 1));
  const d = corner(m(xi + 1), m(yi + 1));
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function periodicFbm(x: number, y: number, P: number, oct = 5): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += periodicNoise(x * f, y * f, P * f) * amp;
    f *= 2;
    amp *= 0.5;
  }
  return s;
}

/** Rock: seamless, strata and grain and lichen-ish blotches — a height map of it for its bump. */
function rockPixels(S: number): Float32Array {
  const out = new Float32Array(S * S);
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const u = (i / S) * 8;
      const v = (j / S) * 8;
      const big = periodicFbm(u, v, 8);
      const strata = Math.sin((j / S) * Math.PI * 2 * 6 + big * 5) * 0.5 + 0.5;
      const grain = periodicFbm(u * 4, v * 4, 32, 3);
      out[j * S + i] = big * 0.55 + strata * 0.2 + grain * 0.3;
    }
  return out;
}
let rockPx: Float32Array | null = null;
function rockTexture(): THREE.CanvasTexture {
  const S = 256;
  rockPx ??= rockPixels(S);
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  for (let k = 0; k < S * S; k++) {
    const h = rockPx[k];
    const v = 70 + h * 120;
    img.data[k * 4] = v * 1.02;
    img.data[k * 4 + 1] = v * 0.97;
    img.data[k * 4 + 2] = v * 0.86;
    img.data[k * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}

// ================================================================ data

export interface TreeTrunk {
  x: number;
  z: number;
  r: number;
  /** How high it stands off the ground. */
  h: number;
}

export interface Level16Data extends CombatLevel {
  start: { pos: THREE.Vector3; yaw: number };
  door: { slab: THREE.Object3D; collider: Collider; button: THREE.Vector3; buttonMat: THREE.MeshStandardMaterial; light: THREE.PointLight; open: (k: number) => void };
  tablet: { obj: THREE.Object3D; at: THREE.Vector3; beacon: THREE.MeshStandardMaterial };
  portal: { group: THREE.Group; disc: THREE.ShaderMaterial; at: THREE.Vector3 };
  trunks: TreeTrunk[];
  water: THREE.ShaderMaterial;
  bubbleSpots: { x: number; z: number; y: number; r: number }[];
  sky: THREE.ShaderMaterial;
  planets: THREE.Object3D[];
  terrain: THREE.Mesh;
  mapCanvas: HTMLCanvasElement;
  mapBounds: { x0: number; x1: number; z0: number; z1: number };
  specimens: THREE.Object3D[];
  /** The station's moving parts: the receiver settling, the console's screen, the steam off the coffee. */
  station: StationAnim;
  /** The station room itself (walls, door, everything in it): all that can be seen while it's sealed. Not in the cave. */
  stationRoom?: THREE.Group;
  /** Its inside, for knowing when the eye is in it. */
  stationBox?: { x0: number; x1: number; z0: number; z1: number };
  /** Something only worth drawing from within `r` of `at` (the cave's return room, round bends of rock from anywhere further). */
  roomFar?: { obj: THREE.Object3D; at: THREE.Vector3; r: number };
  /** The forest's instanced chunks and the ground's tiles: each drawn from `lo` to `hi` metres off (to its nearest edge). */
  chunks: { mesh: THREE.Mesh; lo: number; hi: number; z0?: number; z1?: number }[];
  /** Things on their own, not drawn from further off than `r` (the haze has them by then). */
  far: { obj: THREE.Object3D; at: THREE.Vector3; r: number }[];
  /** Every frame, where he is and which way he's facing: what's near drawn in full, what's far simply. */
  lod?: (x: number, z: number, yaw: number) => void;
  /** The glow map and its like, let go of when he leaves. */
  dispose?: () => void;
  /** Where the maws lie in wait. */
  trapSpots: THREE.Vector3[];
  /** The dead explorer's note, on the ground by his hand; and where his cologne lies. */
  note: { at: THREE.Vector3; obj: THREE.Object3D; cologne: THREE.Vector3 };
  /** Trees standing round the big one's clearing, on their own (not instanced): it can rip them up. */
  arenaTrees: { group: THREE.Group; x: number; z: number }[];
  /** The low fog lying along the canyon floor (its clock, and the colour it's tinted). */
  groundFog: THREE.ShaderMaterial;
  /** Across the cave's mouth, till the gate's been opened. */
  caveGate: Collider;
  /** The gate itself (in the cave, its back: shut behind him). */
  gate?: AlienGate;
  /** By it, the one who had the card: where they sit and which way they face, and the card. */
  scout?: { at: THREE.Vector3; yaw: number; card: ReturnType<typeof keycard> };
  /** The cave's rock: only drawn once he's near the north end. */
  /** Glowing things (fungus, bulbs, crystals) whose light pulses. */
  glowMats: THREE.MeshStandardMaterial[];
}

interface Inst {
  m: THREE.Matrix4;
  c?: THREE.Color;
}

// ================================================================ builder

export class Level16Builder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private trunks: TreeTrunk[] = [];
  private bubbleSpots: Level16Data['bubbleSpots'] = [];
  private specimens: THREE.Object3D[] = [];
  private stationAnim: StationAnim = { update: () => {} };
  private stationRoom?: THREE.Group;
  private stationIn?: THREE.Group;
  private rockMat!: THREE.MeshStandardMaterial;
  /** The rock of the big faces: the same, each corner its own colour (beds of it, dark in the cracks). */
  private faceMat!: THREE.MeshStandardMaterial;
  private chunks: Level16Data['chunks'] = [];
  private far: Level16Data['far'] = [];
  private lod: Level16Data['lod'];
  /** Everything that glows, for the map of it (see AlienAir). */
  private glows: Glow[] = [];
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private traps: THREE.Vector3[] = [];
  private caveGate: Collider | null = null;
  private gate!: AlienGate;
  private scout!: Level16Data['scout'];
  private stainMat: THREE.MeshStandardMaterial | null = null;
  private arenaTrees: Level16Data['arenaTrees'] = [];

  build(): Level16Data {
    asking = true;
    try {
      return this.buildAll();
    } finally {
      asking = false;
    }
  }

  private buildAll(): Level16Data {
    const rt = rockTexture();
    this.rockMat = air(triplanar(new THREE.MeshStandardMaterial({ map: rt, bumpMap: rockBump(), bumpScale: 3.2, color: 0xc4bed0, roughness: 0.82 }), 0.22, 1.0), { moss: new THREE.Color(0x2f6a58) });
    this.faceMat = air(triplanar(new THREE.MeshStandardMaterial({ map: rt, bumpMap: this.rockMat.bumpMap, bumpScale: 3.2, vertexColors: true, roughness: 0.86 }), 0.16, 1.0), { moss: new THREE.Color(0x2c5e50) });
    this.traps = this.trapSpots();
    const terrain = this.buildTerrain();
    const water = this.buildWater();
    for (const f of canyonFaces({ w: GATE.fw - 0.2, h: GATE.fh - 0.45 })) {
      const m = new THREE.Mesh(f.geo, this.faceMat);
      this.group.add(m);
      this.shootables.push(m);
      this.chunks.push({ mesh: m, lo: 0, hi: 118, z0: f.z0, z1: f.z1 });
    }
    this.buildMassif();
    this.buildRocks();
    this.buildForest();
    const sky = this.buildSky();
    const door = this.buildStation();
    {
      // The station's not drawn from the other end of the canyon; its lights stay where they are (turning one
      // off by hiding it would have every material in the level made again)
      const room = this.stationRoom!;
      this.group.updateMatrixWorld(true);
      const lights: THREE.Object3D[] = [];
      room.traverse((o) => void ((o as THREE.Light).isLight && lights.push(o)));
      for (const l of lights) this.group.attach(l);
      this.far.push({ obj: room, at: new THREE.Vector3(0, 1, 134.5), r: 90 });
    }
    const tablet = this.buildDrone();
    const portal = this.buildCaveMouth();
    this.buildChasm();
    this.buildDens();
    const note = this.buildExplorer();
    this.buildBones();
    this.buildBigGrowth();
    this.buildAir();
    const map = (trackerMap ??= this.buildMap());
    // The ground glows round the water, the way the light in it would throw
    for (const p of PONDS) this.glows.push({ x: p.x, z: p.z, r: p.r * 3.1, color: 0x5cff3a, k: 0.95, veins: 12 }, { x: p.x, z: p.z, r: p.r * 1.7, color: 0x8cff4a, k: 0.6 });
    for (const p of [POOL_A, POOL_B])
      for (const u of [0.1, 0.5, 0.9]) this.glows.push({ x: p.x0 + (p.x1 - p.x0) * u, z: (p.z0 + p.z1) / 2, r: 17, color: 0x5cff3a, k: 0.6, veins: 5 });
    this.glows.push({ x: 1.5, z: CAVE_MOUTH_Z + 1, r: 11, color: 0xffc890, k: 0.5 });
    const unpaint = paintGlow({ x0: -75, x1: 75, z0: -212, z1: 150 }, this.glows, groundY);
    airOn(this.group);
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      // On the receiver's pad, where the warp put him
      start: { pos: new THREE.Vector3(RECEIVER.x, groundY(RECEIVER.x, RECEIVER.z) + 0.13, RECEIVER.z), yaw: 0 },
      door,
      tablet,
      portal,
      trunks: this.trunks,
      water,
      bubbleSpots: this.bubbleSpots,
      sky: sky.mat,
      planets: sky.planets,
      terrain,
      mapCanvas: map,
      mapBounds: { x0: -70, x1: 70, z0: -212, z1: 150 },
      specimens: this.specimens,
      station: this.stationAnim,
      stationRoom: this.stationRoom,
      stationBox: { x0: BUILDING.x0, x1: BUILDING.x1, z0: BUILDING.z0, z1: BUILDING.z1 },
      roomFar: { obj: this.stationIn!, at: new THREE.Vector3(0, this.stationRoom!.position.y + 1.5, 134.5), r: 62 },
      chunks: this.chunks,
      far: this.far,
      lod: this.lod,
      dispose: unpaint,
      trapSpots: this.traps,
      note,
      caveGate: this.caveGate!,
      gate: this.gate,
      scout: this.scout,
      arenaTrees: this.arenaTrees,
      groundFog: this.buildGroundFog(),
      glowMats: this.glowMats
    };
  }

  /**
   * Instances, in cells 34 m long and half the canyon wide, each with its
   * own bounds: what's behind him or off to the side isn't drawn, and the
   * scene shows each from `lo` to `hi` metres off (near and far versions).
   */
  private placed(cells: Map<Inst, { im: THREE.InstancedMesh; i: number }>, it: Inst, m: THREE.Matrix4): void {
    const c = cells.get(it)!;
    c.im.setMatrixAt(c.i, m);
    c.im.instanceMatrix.needsUpdate = true;
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: Inst[], lo = 0, hi = 105): Map<Inst, { im: THREE.InstancedMesh; i: number }> {
    const where = new Map<Inst, { im: THREE.InstancedMesh; i: number }>();
    const cells = new Map<string, Inst[]>();
    for (const it of items) {
      const e = it.m.elements;
      const k = `${Math.floor(e[14] / 34)},${e[12] < valleyX(e[14]) ? 0 : 1}`;
      let l = cells.get(k);
      if (!l) cells.set(k, (l = []));
      l.push(it);
    }
    for (const list of cells.values()) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        im.setMatrixAt(i, it.m);
        if (it.c) im.setColorAt(i, it.c);
        where.set(it, { im, i });
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
      this.chunks.push({ mesh: im, lo, hi });
    }
    return where;
  }

  private collide(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c: Collider = { box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)) };
    this.colliders.push(c);
    return c;
  }

  /** Where the maws lie: on the way, in among the trees and in the open, none where he has to stand still. */
  private trapSpots(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const zs = [118, 104, 84, 70, 58, 46, 40, 22, 16, -66, -78, -90, -122, -134];
    zs.forEach((z, i) => {
      const x = valleyX(z) + (hash(i, 9) - 0.5) * 16;
      if (Math.hypot(x - MEADOW.x, z - MEADOW.z) < 14 || Math.hypot(x, z - 134) < 14) return;
      if (Math.hypot(x - HILL.x, z - HILL.z) < HILL.r + 2) return;
      if (DENS.some((d) => Math.hypot(d.mouth.x - x, d.mouth.z - z) < 6)) return;
      if (OUTCROPS.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 2)) return;
      if (PONDS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 2)) return;
      if (bonesD(x, z) < 7) return;
      out.push(new THREE.Vector3(x, groundY(x, z), z));
    });
    return out;
  }

  // ------------------------------------------------------------- terrain

  private buildTerrain(): THREE.Mesh {
    const X0 = -150;
    const X1 = 150;
    const Z0 = -232;
    const Z1 = 165;
    const step = 1.25;
    const nx = Math.round((X1 - X0) / step);
    const nz = Math.round((Z1 - Z0) / step);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
    const col = new Float32Array((nx + 1) * (nz + 1) * 3);
    const heights: number[] = [];
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) heights.push(groundY(X0 + i * step, Z0 + j * step));
    const H = (i: number, j: number): number => heights[Math.min(nz, Math.max(0, j)) * (nx + 1) + Math.min(nx, Math.max(0, i))];
    const sponge = new THREE.Color(0xa9a2ae);
    const moss = new THREE.Color(0x3f8a74);
    const damp = new THREE.Color(0x4a3c62);
    const rock = new THREE.Color(0x77707c);
    const rockDark = new THREE.Color(0x4a4452);
    const bed = new THREE.Color(0x3d6a2a);
    const c = new THREE.Color();
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        const x = X0 + i * step;
        const z = Z0 + j * step;
        const y = H(i, j);
        pos[k * 3] = x;
        pos[k * 3 + 1] = y;
        pos[k * 3 + 2] = z;
        // Moss in the hollows, bare rock where it's steep (and darker up the walls), stained green under water
        const slope = Math.hypot(H(i + 1, j) - H(i - 1, j), H(i, j + 1) - H(i, j - 1)) / (2 * step);
        const m = Math.max(0, Math.min(1, 0.5 + fbm(x * 0.05, z * 0.05) * 1.4));
        c.copy(sponge).lerp(moss, m * 0.75);
        // Damp in the low places, violet with it; a paler track worn down the middle of the canyon
        c.lerp(damp, Math.max(0, Math.min(1, 0.45 + fbm(x * 0.11 + 9, z * 0.11 - 4) * 2.2)) * 0.6);
        c.lerp(sponge, (1 - smoothstep(1.5, 5, Math.abs(x - valleyX(z) - fbm(z * 0.05, 5) * 7))) * 0.45);
        c.lerp(rock, smoothstep(0.35, 1.5, slope + fbm(x * 0.15, z * 0.15) * 0.45));
        c.lerp(rockDark, smoothstep(2, 14, outside(x, z)) * 0.7);
        if (y < WATER_Y - 0.3 && inLake(x, z)) c.lerp(bed, 0.8);
        if (y < 0 && z < CHASM.z1 && z > CHASM.z0) c.lerp(rockDark, 0.7);
        for (const p of PONDS) if (Math.hypot(x - p.x, z - p.z) < p.r) c.lerp(bed, 0.6);
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // (up behind the walls' faces, where it shows over them, it's rock)
    const up = new Uint8Array((nx + 1) * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) up[j * (nx + 1) + i] = outside(X0 + i * step, Z0 + j * step) > 0.2 ? 1 : 0;
    const index = (j0: number, j1: number, rocky?: boolean): number[] => {
      const idx: number[] = [];
      for (let j = j0; j < j1; j++)
        for (let i = 0; i < nx; i++) {
          const a = j * (nx + 1) + i;
          const d = a + nx + 1;
          if (rocky !== undefined && rocky !== !!(up[a] || up[a + 1] || up[d] || up[d + 1])) continue;
          idx.push(a, d, a + 1, a + 1, d, d + 1);
        }
      return idx;
    };
    geo.setIndex(index(0, nz));
    geo.computeVertexNormals();
    const mat = air(triplanar(new THREE.MeshStandardMaterial({ map: spongeTexture(), bumpMap: spongeBump(), bumpScale: 2.3, vertexColors: true, roughness: 0.86 }), 0.21, 1));
    // In strips across the canyon, off the one set of corners: only those ahead of him and short of the haze are drawn
    const root = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.group.add(root);
    const n = 24;
    const box = new THREE.Box3();
    const at = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const j0 = Math.floor((k * nz) / n);
      const j1 = Math.floor(((k + 1) * nz) / n);
      box.makeEmpty();
      for (let j = j0; j <= j1; j++) for (let i = 0; i <= nx; i++) box.expandByPoint(at.fromArray(pos, (j * (nx + 1) + i) * 3));
      for (const rocky of [false, true]) {
        const g = new THREE.BufferGeometry();
        for (const a of ['position', 'color', 'normal']) g.setAttribute(a, geo.getAttribute(a));
        g.setIndex(index(j0, j1, rocky));
        g.boundingBox = box.clone();
        g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        const m = new THREE.Mesh(g, rocky ? this.faceMat : mat);
        this.group.add(m);
        this.chunks.push({ mesh: m, lo: 0, hi: 118, z0: box.min.z, z1: box.max.z });
      }
    }
    // (not shootable as a mesh: far too many triangles to raycast; the scene marches groundY instead)
    return root;
  }

  // ------------------------------------------------------------- water

  private buildWater(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uT: { value: 0 },
        fogColor: { value: new THREE.Color() },
        fogDensity: { value: 0 },
        ...AIR
      },
      vertexShader: `
        varying vec3 vW; varying float vDepth;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        uniform float uT; uniform vec3 fogColor; uniform float fogDensity; uniform float uAirOn;
        varying vec3 vW; varying float vDepth;
        ${AIR_TINT}
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float hgt(vec2 p){ return n(p + vec2(uT * 0.25, uT * 0.18)) * 0.6 + n(p * 2.3 - vec2(uT * 0.3, -uT * 0.2)) * 0.4; }
        void main(){
          vec2 p = vW.xz * 0.55;
          float a = hgt(p);
          // The surface's slope, for what it mirrors
          vec3 nr = normalize(vec3((a - hgt(p + vec2(0.12, 0.0))) * 1.1, 1.0, (a - hgt(p + vec2(0.0, 0.12))) * 1.1));
          vec3 vd = normalize(cameraPosition - vW);
          if (vd.y < 0.0) nr.y = -nr.y;
          float fr = pow(1.0 - clamp(dot(nr, vd), 0.0, 1.0), 4.0);
          // Bubbles: domes swelling up and bursting into rings
          vec2 cell = floor(vW.xz * 1.3);
          vec2 f = fract(vW.xz * 1.3) - 0.5 - (vec2(h(cell + 3.1), h(cell + 7.7)) - 0.5) * 0.4;
          float r = h(cell);
          float life = fract(uT * (0.25 + r * 0.35) + r * 7.0);
          float on = step(0.66, r);
          float grow = smoothstep(0.0, 0.55, life) * step(life, 0.58);
          float dome = (1.0 - smoothstep(0.13 * grow, 0.17 * grow + 0.001, length(f))) * grow * on;
          float ring = (1.0 - smoothstep(0.0, 0.045, abs(length(f) - 0.12 - (life - 0.58) * 0.7))) * on * step(0.58, life) * (1.0 - life) * 2.2;
          // Lit from down in it: bright veins drifting through the dark
          float vein = pow(1.0 - abs(n(p * 1.9 + a * 1.6 - uT * 0.05) * 2.0 - 1.0), 7.0) * n(p * 0.6 + uT * 0.04);
          vec3 c = mix(vec3(0.03, 0.26, 0.10), vec3(0.22, 0.82, 0.16), smoothstep(0.3, 0.85, a));
          c += vec3(0.45, 0.9, 0.2) * vein * 0.6;
          c = mix(c, vec3(0.62, 1.0, 0.42), dome * (0.35 + 0.65 * smoothstep(0.0, 0.16, length(f))));
          c += vec3(0.7, 1.0, 0.5) * ring * 0.8;
          // The sky in it, and the star's glitter
          vec3 rd = reflect(-vd, nr);
          c = mix(c, fogColor + airTint(rd), fr * 0.75 * uAirOn);
          c += uAirStar * 2.6 * pow(max(dot(rd, uAirSun), 0.0), 320.0) * uAirOn;
          float fog = 1.0 - exp(-fogDensity * fogDensity * vDepth * vDepth);
          vec3 far = fogColor + airTint(-vd) * uAirOn;
          gl_FragColor = vec4(mix(c * 1.15, far, fog * 0.85), 0.92);
        }`,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    // The lake: pool A, pool B
    for (const p of [POOL_A, POOL_B]) {
      const w = p.x1 - p.x0 + 10;
      const d = p.z1 - p.z0 + 9;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((p.x0 + p.x1) / 2, WATER_Y, (p.z0 + p.z1) / 2 + (p === POOL_A ? 0.5 : -0.5));
      m.renderOrder = 2;
      this.group.add(m);
      for (let k = 0; k < 6; k++) this.bubbleSpots.push({ x: p.x0 + Math.random() * (p.x1 - p.x0), z: p.z0 + Math.random() * (p.z1 - p.z0), y: WATER_Y, r: 1.2 });
    }
    // The ponds
    for (const p of PONDS) {
      const y = pondLevel(p);
      const m = new THREE.Mesh(new THREE.CircleGeometry(p.r + 0.6, 40), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(p.x, y, p.z);
      m.renderOrder = 2;
      this.group.add(m);
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * p.r * 0.7;
        this.bubbleSpots.push({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r, y, r: 0.8 });
      }
    }
    return mat;
  }

  /** How far the massif's face stands out at (x, y). */
  private bulge(x: number, y: number, z: number): number {
    return Math.max(0, 1.7 + crag(x + z * 7, y).out * 0.85);
  }

  /** A place on the massif's face (`z`, looking `out`), or on the cliff's, and which way the rock looks there. */
  private onFace(at: (x: number, y: number) => number, out: 1 | -1, x: number, y: number): { p: THREE.Vector3; n: THREE.Vector3 } {
    const e = 0.3;
    const dx = (at(x + e, y) - at(x - e, y)) / (2 * e);
    const dy = (at(x, y + e) - at(x, y - e)) / (2 * e);
    return { p: new THREE.Vector3(x, y, at(x, y)), n: new THREE.Vector3(-dx * out, -dy * out, out).normalize() };
  }

  /** The cliff's face: how far south the rock comes at (x, y). */
  private cliffZ(x: number, y: number): number {
    return CLIFF_Z - fbm(x * 0.08, 3) * 1.2 + 0.5 + Math.max(-0.35, crag(x + 2300, y * 1.3).out * 0.3);
  }

  // ------------------------------------------------------------- the massif and its passage

  /**
   * The massif: its south and north faces (rough walls, holes where the
   * passage opens into each pool, under the water), a broken top, and the
   * passage under it — walls and a ceiling of rock round a winding way, the
   * lake bed for its floor.
   */
  private buildMassif(): void {
    const { x0, x1, z0, z1, top } = MASSIF;
    const rock = this.rockMat;
    // ---- The faces: a displaced grid, the mouth cut out of it
    const face = (z: number, out: 1 | -1): void => {
      const w = x1 - x0;
      const hgt = top - (LAKE_BED - 1);
      const sx = 0.5;
      const nx = Math.round(w / sx);
      const ny = Math.round(hgt / 0.5);
      const pos: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      const at = new THREE.Vector3();
      const tint = new THREE.Color();
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const x = x0 + i * sx;
          const y = LAKE_BED - 1 + (j / ny) * hgt;
          const nearMouth = Math.abs(x) < 6 && y < CEIL_Y + 3 ? 1 - Math.max(smoothstep(2.2, 6, Math.abs(x)), smoothstep(CEIL_Y, CEIL_Y + 3, y)) : 0;
          at.set(x, y, z + out * (0.6 + this.bulge(x, y, z) * (1 - nearMouth)));
          pos.push(at.x, at.y, at.z);
          stone(at, crag(x + z * 7, y).ao, tint);
          col.push(tint.r, tint.g, tint.b);
        }
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const cx = x0 + (i + 0.5) * sx;
          const cy = LAKE_BED - 1 + ((j + 0.5) / ny) * hgt;
          // The passage's mouth: open
          if (Math.abs(cx) < PATH_HALF + 0.2 && cy < CEIL_Y) continue;
          const a = j * (nx + 1) + i;
          const b = a + 1;
          const c = a + nx + 1;
          const d = c + 1;
          if (out > 0) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      const m = new THREE.Mesh(hard(geo), this.faceMat);
      this.group.add(m);
      this.shootables.push(m);
      // Collision: either side of the mouth, and over it
      const zz0 = out > 0 ? z - 0.2 : z - 1.5;
      const zz1 = out > 0 ? z + 1.5 : z + 0.2;
      this.collide(x0, LAKE_BED - 2, Math.min(zz0, zz1), -PATH_HALF, top, Math.max(zz0, zz1));
      this.collide(PATH_HALF, LAKE_BED - 2, Math.min(zz0, zz1), x1, top, Math.max(zz0, zz1));
      this.collide(-PATH_HALF, CEIL_Y, Math.min(zz0, zz1), PATH_HALF, top, Math.max(zz0, zz1));
    };
    face(z1, 1);
    face(z0, -1);
    this.buildCliffFace();
    this.collide(x0, CEIL_Y + 1.2, z0, x1, top - 1, z1);
    // ---- The top: a broken plateau of rock
    {
      const n = 48;
      const geo = new THREE.PlaneGeometry(x1 - x0 + 6, z1 - z0 + 6, n, 24);
      geo.rotateX(-Math.PI / 2);
      const p = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const z = p.getZ(i) + (z0 + z1) / 2;
        p.setY(i, top - 1 + fbm(x * 0.06, z * 0.06) * 6 + Math.abs(fbm(x * 0.2, z * 0.2)) * 3);
        p.setZ(i, z);
      }
      const uvs = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        uvs[i * 2] = p.getX(i);
        uvs[i * 2 + 1] = p.getZ(i);
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      this.group.add(new THREE.Mesh(geo, rock));
    }
    // ---- The passage: a grid of 1 m cells; walls round the path, a ceiling over it
    const cells = new Map<string, boolean>();
    const key = (i: number, j: number): string => `${i},${j}`;
    const gx0 = -20;
    const gx1 = 20;
    const gz0 = z0 - 2;
    const gz1 = z1 + 1;
    for (let i = gx0; i < gx1; i++) for (let j = gz0; j < gz1; j++) if (pathDist(i + 0.5, j + 0.5) < PATH_HALF) cells.set(key(i, j), true);
    const wallGeos: THREE.BufferGeometry[] = [];
    const ceilGeos: THREE.BufferGeometry[] = [];
    const wallBottom = LAKE_BED - 1.5;
    const wallTop = CEIL_Y + 1.2;
    for (let j = gz0; j < gz1; j++) {
      // (null, not -1, for "no run": the cells west of x = 0 have negative indices)
      let run: number | null = null;
      const flush = (iEnd: number): void => {
        if (run === null) return;
        const g = new THREE.BoxGeometry(iEnd - run, wallTop - wallBottom, 1, Math.max(1, (iEnd - run) * 2), 6, 2);
        g.translate((run + iEnd) / 2, (wallTop + wallBottom) / 2, j + 0.5);
        wallGeos.push(g);
        this.collide(run, wallBottom, j, iEnd, wallTop, j + 1);
        run = null;
      };
      for (let i = gx0; i <= gx1; i++) {
        const z = j + 0.5;
        const isWall =
          i < gx1 &&
          !cells.get(key(i, j)) &&
          z > z0 - 0.5 &&
          z < z1 + 0.5 &&
          [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].some(([a, b]) => cells.get(key(i + a, j + b)));
        if (isWall && run === null) run = i;
        if (!isWall) flush(i);
      }
      // The ceiling over this row's path cells
      let cr: number | null = null;
      for (let i = gx0; i <= gx1; i++) {
        const on = i < gx1 && cells.get(key(i, j)) && j + 0.5 < z1 && j + 0.5 > z0;
        if (on && cr === null) cr = i;
        if (!on && cr !== null) {
          const g = new THREE.BoxGeometry(i - cr, 1.2, 1, Math.max(1, (i - cr) * 2), 2, 2);
          g.translate((cr + i) / 2, CEIL_Y + 0.6, j + 0.5);
          ceilGeos.push(g);
          this.collide(cr, CEIL_Y, j, i, CEIL_Y + 1.2, j + 1);
          cr = null;
        }
      }
    }
    // Rough them up: displace by world-position noise (shared vertices move together, so no cracks)
    const rough = (geos: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      const g = mergeGeometries(geos.map((x) => x.toNonIndexed()), false)!;
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const d = fbm(x * 0.7 + y * 0.3, z * 0.7 - y * 0.2) * 0.32;
        p.setXYZ(i, x + d, y + d * 0.6, z - d);
      }
      const uvs = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        uvs[i * 2] = p.getX(i) + p.getZ(i);
        uvs[i * 2 + 1] = p.getY(i);
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      return g;
    };
    const walls = new THREE.Mesh(rough(wallGeos), rock);
    const ceil = new THREE.Mesh(rough(ceilGeos), rock);
    this.group.add(walls, ceil);
    // Glowing growths on the passage walls: something to see by besides the torch
    const glowMat = new THREE.MeshStandardMaterial({ color: 0x0a2a10, emissive: 0x70ff90, emissiveIntensity: 1.2 });
    const growths = new THREE.Group();
    this.group.add(growths);
    for (let k = 0; k < 40; k++) {
      const seg = Math.floor(Math.random() * (PATH.length - 1));
      const [ax, az] = PATH[seg];
      const [bx, bz] = PATH[seg + 1];
      const t = Math.random();
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      if (z > z1 || z < z0) continue;
      const along = new THREE.Vector2(bx - ax, bz - az).normalize();
      const side = Math.random() < 0.5 ? 1 : -1;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05 + Math.random() * 0.08, 6, 5), glowMat);
      m.position.set(x - along.y * side * (PATH_HALF - 0.05), LAKE_BED + 0.3 + Math.random() * 2.2, z + along.x * side * (PATH_HALF - 0.05));
      growths.add(m);
      if (k % 2) this.glows.push({ x: m.position.x, z: m.position.z, r: 3, color: 0x70ff90, k: 0.5 });
    }
    fold(growths);
    this.far.push({ obj: growths, at: new THREE.Vector3(0, LAKE_BED, -28), r: 60 });
  }

  /**
   * The cliff across the canyon: broken rock over the steep part of the
   * ground, strata running sideways, ledges, overhangs, slabs fallen away.
   * Only to look at: the ground's own slope is what stops him.
   */
  private buildCliffFace(): void {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const at = new THREE.Vector3();
    const tint = new THREE.Color();
    const X0 = -70;
    const X1 = 80;
    const nx = Math.round((X1 - X0) / 0.5);
    const ny = 16;
    for (let i = 0; i <= nx; i++) {
      const x = X0 + (i / nx) * (X1 - X0);
      const zc = CLIFF_Z - fbm(x * 0.08, 3) * 1.2;
      const bot = groundY(x, zc + 1.6) - 0.7;
      const top = groundY(x, zc - 1.6) + 0.15;
      for (let j = 0; j <= ny; j++) {
        const v = j / ny;
        const y = bot + (top - bot) * v;
        // (its top row laid back into the ground behind the lip)
        at.set(x, y - (j === ny ? 0.1 : 0), j === ny ? zc - 0.9 : this.cliffZ(x, y) - Math.max(0, v - 0.85) * 1.2);
        pos.push(at.x, at.y, at.z);
        stone(at, crag(x + 2300, y * 1.3).ao, tint);
        col.push(tint.r, tint.g, tint.b);
      }
    }
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const a = i * (ny + 1) + j;
        const b = a + ny + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(hard(geo), this.faceMat);
    this.group.add(m);
    this.shootables.push(m);
  }

  // ------------------------------------------------------------- rock

  /**
   * Broken rock: what's come down off the canyon's walls lying along their
   * foot, boulders out on the floor, a fringe along the cliff's lip. Three
   * shapes, instanced. And the outcrops, each a crag of its own.
   */
  private buildRocks(): void {
    const shapes = [0, 1, 2].map((v) => {
      let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1.3, 4);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      g = mergeVertices(g);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      const q = new THREE.Vector3();
      const H = 1.5 + v * 0.45;
      // Struck off it all round: flat faces, meeting in edges
      const cuts = Array.from({ length: 15 }, (_, k) => ({
        n: new THREE.Vector3(hash(k, v * 7 + 1) - 0.5, (hash(k, v * 7 + 2) - 0.5) * 0.9, hash(k, v * 7 + 3) - 0.5).normalize(),
        o: 0.62 + hash(k, v * 7 + 4) * 0.4
      }));
      for (let i = 0; i < p.count; i++) {
        q.fromBufferAttribute(p, i);
        // Lumpy, with flattish faces broken off it; taller than wide, broad at the foot
        const n = 1 + fbm(q.x * 0.9 + v * 5, q.z * 0.9 + q.y * 0.7) * 0.35 + (ridged(q.x * 1.6 + v, q.y * 1.6 + q.z) - 0.5) * 0.16;
        q.multiplyScalar(n);
        for (const c of cuts) {
          const over = q.dot(c.n) - c.o;
          if (over > 0) q.addScaledVector(c.n, -over * 0.94);
        }
        const foot = 1 + Math.max(0, -q.y) * 0.25;
        q.x *= foot;
        q.z *= foot * (0.75 + v * 0.1);
        q.y = q.y * H + 1.3 * H * 0.75;
        q.x += Math.max(0, q.y) * 0.08 * (v - 1);
        p.setXYZ(i, q.x, q.y, q.z);
      }
      // Its edges kept hard, its rounds round
      return mergeVertices(toCreasedNormals(g, 0.42), 1e-4);
    });
    const items: Inst[][] = [[], [], []];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const put = (x: number, z: number, s: number, tilt = 0.25, tall = 1): void => {
      // (none in the pools, nor on the beaches he comes out up: they had him walled in)
      if (nearPool(x, z, SHORE + 3)) return;
      const y = groundY(x, z);
      q.setFromEuler(new THREE.Euler((Math.random() - 0.5) * tilt, Math.random() * 6.28, (Math.random() - 0.5) * tilt));
      m4.compose(new THREE.Vector3(x, y - 0.3 * s, z), q, new THREE.Vector3(s, s * (0.7 + Math.random() * 0.8) * tall, s));
      items[Math.floor(Math.random() * 3)].push({ m: m4.clone() });
      this.trunks.push({ x, z, r: 0.9 * s, h: 4 * s * tall });
    };
    // Come down off the walls, both sides: heaps of it at their foot, a big block here and there with small round it
    for (let z = -140; z < 148; z += 3 + Math.random() * 6) {
      for (const side of [-1, 1]) {
        if (Math.random() < 0.35 || (z < MASSIF.z1 + 4 && z > MASSIF.z0 - 6)) continue;
        if (DENS.some((d) => Math.abs(z - d.mouth.z) < 5.5 && Math.sign(d.mouth.x - valleyX(d.mouth.z)) === side)) continue;
        const big = 0.45 + Math.pow(Math.random(), 2) * 0.75;
        const n = 2 + Math.floor(Math.random() * 4);
        for (let k = 0; k < n; k++) {
          const zz = z + (k ? (Math.random() - 0.5) * 4.5 : 0);
          const foot = wallSpot(side, zz, 0.3).p;
          const s = k ? big * (0.2 + Math.random() * 0.35) : big;
          const x = foot.x - side * (k ? 0.2 + Math.random() * 1.8 : 0.35 + s * 0.5);
          if (this.traps.some((t) => Math.hypot(t.x - x, t.z - zz) < 3)) continue;
          put(x, zz, s, 1.1, 0.5);
        }
      }
    }
    // Out on the floor: clusters of fallen boulders, here and there across the way
    for (let z = 120; z > -140; z -= 9) {
      if (hash(z, 31) < 0.45) continue;
      const hw = halfWidth(z);
      const off = (hash(z, 32) - 0.5) * 2 * Math.max(0, hw - 7);
      const cx = valleyX(z) + off;
      const cz = z + (hash(z, 33) - 0.5) * 5;
      const clear = (x: number, zz: number): boolean =>
        Math.hypot(x, zz - 134.5) > 16 &&
        Math.hypot(x - MEADOW.x, zz - MEADOW.z) > 16 &&
        Math.hypot(x - ARENA.x, zz - ARENA.z) > 30 &&
        bonesD(x, zz) > 7.5 &&
        Math.hypot(x - HILL.x, zz - HILL.z) > HILL.r + 3 &&
        Math.abs(zz - CLIFF_Z) > 10 &&
        !(zz < MASSIF.z1 + 6 && zz > MASSIF.z0 - 8) &&
        !PONDS.some((p) => Math.hypot(x - p.x, zz - p.z) < p.r + 3) &&
        !DENS.some((d) => Math.hypot(x - d.mouth.x, zz - d.mouth.z) < 7) &&
        !this.traps.some((t) => Math.hypot(t.x - x, t.z - zz) < 3.5) &&
        outside(x, zz) < -3;
      const n = 2 + Math.floor(hash(z, 34) * 3);
      for (let k = 0; k < n; k++) {
        const x = cx + (hash(z + k, 35) - 0.5) * 4;
        const zz = cz + (hash(z + k, 36) - 0.5) * 4;
        if (!clear(x, zz)) continue;
        put(x, zz, 0.7 + hash(z + k, 37) * (k === 0 ? 1.4 : 0.7), 0.35);
      }
    }
    for (const o of OUTCROPS) this.buildOutcrop(o);
    // A broken fringe along the cliff's lip
    for (let x = -50; x < 60; x += 3 + Math.random() * 4) {
      const z = CLIFF_Z - fbm(x * 0.08, 3) * 1.2 - 1.2;
      if (outside(x, z) > 2) continue;
      put(x, z, 0.35 + Math.random() * 0.45, 0.6);
    }
    shapes.forEach((g, i) => this.instanced(g, this.rockMat, items[i]));
  }

  /** One outcrop: a crag of rock standing up out of the floor, sheer-sided, its top broken. (The ground's own hump is inside it.) */
  private buildOutcrop(o: { x: number; z: number; r: number; h: number }): void {
    const H = o.h * 1.3;
    const na = 100;
    const side = 30;
    const cap = 6;
    const base = groundY(o.x + o.r * 1.3, o.z);
    // (round it once, and back to where it began without a seam)
    const rock = (a: number, up: number): { out: number; ao: number } => {
      const u = (a / (Math.PI * 2)) % 1;
      const c = { ...crag(u * 6.283 * o.r + o.x * 13, up * 1.2) };
      const k = smoothstep(0.86, 1, u);
      if (k <= 0) return c;
      const d = crag((u - 1) * 6.283 * o.r + o.x * 13, up * 1.2);
      return { out: c.out + (d.out - c.out) * k, ao: c.ao + (d.ao - c.ao) * k };
    };
    const R = (a: number, up: number): number => {
      // Not round: long one way, cornered; standing in as it goes up, in steps
      const lobe = 1 + 0.15 * Math.sin(2 * a + o.x) + 0.1 * Math.sin(3 * a + o.z) + 0.05 * Math.sin(5 * a + o.x);
      const t = Math.max(0, up / H);
      return o.r * lobe * (1.04 - 0.42 * Math.pow(t, 1.15)) + rock(a, up).out * (0.45 + 0.35 * smoothstep(0, 3, up));
    };
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    const rows = side + cap;
    for (let i = 0; i <= na; i++) {
      const a = ((i % na) / na) * Math.PI * 2;
      const rim = H * (0.52 + 0.62 * ridged(Math.cos(a) * 1.3 + o.x, Math.sin(a) * 1.3 + o.z));
      for (let j = 0; j <= rows; j++) {
        let ao = 0.9;
        if (j <= side) {
          const up = -1.6 + (j / side) * (rim + 1.6);
          const r = R(a, up);
          p.set(o.x + Math.cos(a) * r, 0, o.z + Math.sin(a) * r);
          const g = Math.min(base, groundY(o.x + Math.cos(a) * o.r * 1.25, o.z + Math.sin(a) * o.r * 1.25));
          p.y = g + up + (base - g) * smoothstep(0, H, up);
          ao = rock(a, up).ao * (0.7 + 0.3 * smoothstep(-0.5, 2.5, up));
        } else {
          // Over the top, in to the middle
          const k = 1 - (j - side) / cap;
          const r = R(a, rim) * k;
          p.set(o.x + Math.cos(a) * r, 0, o.z + Math.sin(a) * r);
          p.y = base + rim * k + H * 1.02 * (1 - k) + (ridged(p.x * 0.45, p.z * 0.45) - 0.45) * 4.2 * (1 - k * 0.7);
        }
        pos.push(p.x, p.y, p.z);
        stone(p, ao, c);
        col.push(c.r, c.g, c.b);
      }
    }
    const n = rows + 1;
    for (let i = 0; i < na; i++)
      for (let j = 0; j < rows; j++) {
        const a = i * n + j;
        const b = a + n;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    let geo: THREE.BufferGeometry = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo = hard(mergeVertices(geo, 1e-3));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, this.faceMat);
    this.group.add(m);
    this.shootables.push(m);
    this.far.push({ obj: m, at: new THREE.Vector3(o.x, base, o.z), r: 122 });
    // (what stops him: a ring of it, near enough the shape it is)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const r = R(a, 1);
      const w = o.r * 0.26;
      this.trunks.push({ x: o.x + Math.cos(a) * (r - w * 0.92), z: o.z + Math.sin(a) * (r - w * 0.92), r: w, h: H });
    }
  }

  // ------------------------------------------------------------- the forest

  /**
   * The trees: a flared, twisting trunk with roots; branches growing up and
   * out of its upper half; at the end of each, a cluster of round, lumpy
   * crowns of foliage, leafy in texture; vines hanging under them. Purple
   * and green. Four shapes, each in a near version and a far one with much
   * less in it. Then the undergrowth: fronds, leafy mounds, glowing bulbs
   * on stalks, tufts of spiky grass.
   */
  private buildForest(): void {
    const clear = (x: number, z: number): boolean => {
      if (Math.hypot(x, z - 134) < 16) return false;
      if (bonesD(x, z) < 6.5) return false;
      if (Math.hypot(x - HILL.x, z - HILL.z) < HILL.r * 0.9) return false;
      // The view from the station door up to the hill: nothing in the way when the pack shows itself
      {
        const ax = 0;
        const az = 130;
        const bx = HILL.x - ax;
        const bz = HILL.z - az;
        const u = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz)));
        if (Math.hypot(x - ax - bx * u, z - az - bz * u) < 8) return false;
      }
      if (DENS.some((d) => Math.hypot(d.mouth.x - x, d.mouth.z - z) < 5)) return false;
      if (Math.hypot(x - EXPLORER.x, z - EXPLORER.z) < 3) return false;
      if (Math.hypot(x - MEADOW.x, z - MEADOW.z) < 21) return false;
      if (Math.hypot(x - ARENA.x, z - ARENA.z) < 31) return false;
      // (a clear strip along the foot of the cliff, so it can be seen and got at)
      if (z > CLIFF_Z - 3.5 && z < CLIFF_Z + 9) return false;
      if (this.traps.some((t) => Math.hypot(t.x - x, t.z - z) < 2.6)) return false;
      if (z < MASSIF.z1 + 4 && z > MASSIF.z0 - 4 && Math.abs(x) < 42) return false;
      if (x > POOL_B.x0 - 4 && x < POOL_B.x1 + 4 && z > POOL_B.z0 - 6 && z < POOL_B.z1) return false;
      if (x > POOL_A.x0 - 3 && x < POOL_A.x1 + 3 && z > POOL_A.z0 && z < POOL_A.z1 + 3) return false;
      if (z < -142) return false;
      for (const p of PONDS) if (Math.hypot(x - p.x, z - p.z) < p.r + 2) return false;
      for (const o of OUTCROPS) if (Math.hypot(x - o.x, z - o.z) < o.r * 1.2 + 0.4) return false;
      if (outside(x, z) > -1.3) return false;
      return true;
    };
    this.clear = clear;
    const leaf = leafTexture();
    const barkT = barkTexture();
    // One material for all of it, wood and leaf: so each tree's one draw, not four
    const flora = air(triplanar(new THREE.MeshStandardMaterial({ map: leaf, bumpMap: leaf, bumpScale: 1.3, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), 0.62, 1), { bark: barkT, lum: true, back: 0.9, sway: 0.006 });
    const shapes = [0, 1, 2, 3].map((v) => buildTree(v));
    // ---- Round the clearing: trees standing on their own, for the big one to tear up
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.5;
      const r = 24 + (k % 2) * 3;
      const x = ARENA.x + Math.cos(a) * r;
      const z = ARENA.z + Math.sin(a) * r;
      const m = new THREE.InstancedMesh(shapes[k % 4].near, flora, 1);
      m.setMatrixAt(0, new THREE.Matrix4());
      m.setColorAt(0, new THREE.Color(k % 2 ? 0x4f9a54 : 0xa24cd0));
      const g = new THREE.Group();
      g.add(m);
      g.position.set(x, groundY(x, z) - 0.15, z);
      g.rotation.y = k * 1.3;
      g.scale.setScalar(1.15);
      this.group.add(g);
      this.arenaTrees.push({ group: g, x, z });
    }
    // ---- Placement
    const spots: { x: number; z: number; s: number; ry: number; p: boolean; v: number }[] = [];
    for (let k = 0; k < 9000 && spots.length < 1000; k++) {
      const z = -160 + Math.random() * 310;
      const x = valleyX(z) + (Math.random() - 0.5) * 2 * (halfWidth(z) + 4);
      if (!clear(x, z)) continue;
      if (fbm(x * 0.03, z * 0.03) < -0.22) continue;
      // (nothing takes root on a bank as steep as a roof)
      if (Math.hypot(groundY(x + 0.8, z) - groundY(x - 0.8, z), groundY(x, z + 0.8) - groundY(x, z - 0.8)) > 1.5) continue;
      if (spots.some((s) => Math.abs(s.x - x) < 2.8 && Math.abs(s.z - z) < 2.8)) continue;
      const s = 0.8 + Math.random() * 0.7;
      // (its crown clear of the walls: none growing into the rock)
      if (outside(x, z) > -5 && !(roomFor(x, groundY(x, z) + 3.2 * s, z, 1.7 * s) && roomFor(x, groundY(x, z) + 5 * s, z, 1.9 * s))) continue;
      spots.push({ x, z, s, ry: Math.random() * 6.28, p: Math.random() < 0.58, v: Math.floor(Math.random() * 4) });
    }
    const q = new THREE.Quaternion();
    const by: Inst[][] = shapes.map(() => []);
    for (const s of spots) {
      // (on a slope, down to where its roots are in the ground all the way round)
      let y = groundY(s.x, s.z);
      for (let a = 0; a < 6; a++) y = Math.min(y, groundY(s.x + Math.cos(a * 1.05) * 0.8 * s.s, s.z + Math.sin(a * 1.05) * 0.8 * s.s) + 0.12);
      y -= 0.15;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.ry);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, y, s.z), q, new THREE.Vector3(s.s, s.s * (0.9 + Math.random() * 0.3), s.s));
      // Violet to magenta, or teal to green; here and there one gone red
      const c = new THREE.Color().setHSL(Math.random() < 0.07 ? 0.97 : s.p ? 0.76 + Math.random() * 0.12 : 0.36 + Math.random() * 0.14, 0.55 + Math.random() * 0.25, s.p ? 0.52 + Math.random() * 0.12 : 0.42 + Math.random() * 0.1);
      by[s.v].push({ m, c });
      this.trunks.push({ x: s.x, z: s.z, r: 0.34 * s.s, h: 4.5 * s.s });
    }
    // Far trees in their blocks; the ones he's among, and facing, in full: each tree picked for itself, so
    // there are never more than a couple of dozen of the heavy ones
    const lods = shapes.map((sh, v) => {
      const cells = this.instanced(sh.far, flora, by[v], 0, 105);
      const im = new THREE.InstancedMesh(sh.near, flora, 48);
      im.setColorAt(0, new THREE.Color());
      im.count = 0;
      im.frustumCulled = false;
      this.group.add(im);
      return { im, cells, near: new Set<Inst>() };
    });
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    let ax = Infinity;
    let az = 0;
    let ayaw = 0;
    this.lod = (x, z, yaw) => {
      if (Math.hypot(x - ax, z - az) < 1 && Math.abs(yaw - ayaw) < 0.2) return;
      ax = x;
      az = z;
      ayaw = yaw;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      lods.forEach((l, v) => {
        const now = new Set<Inst>();
        let n = 0;
        for (const it of by[v]) {
          const e = it.m.elements;
          const dx = e[12] - x;
          const dz = e[14] - z;
          const d = Math.hypot(dx, dz);
          if (d > 21) continue;
          now.add(it);
          // (behind him, and not over him: there, but not drawn)
          if ((d > 7 && (dx * fx + dz * fz) / d < 0.2) || n >= 48) continue;
          l.im.setMatrixAt(n, it.m);
          l.im.setColorAt(n++, it.c!);
        }
        l.im.count = n;
        l.im.visible = n > 0;
        l.im.instanceMatrix.needsUpdate = l.im.instanceColor!.needsUpdate = true;
        for (const it of l.near) if (!now.has(it)) this.placed(l.cells, it, it.m);
        for (const it of now) if (!l.near.has(it)) this.placed(l.cells, it, gone);
        l.near = now;
      });
    };
    // ---- Undergrowth
    const frondMat = air(new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, vertexColors: true }), { sway: 0.05, fade: 46, back: 2 });
    const leafy = air(triplanar(new THREE.MeshStandardMaterial({ map: leaf, bumpMap: leaf, bumpScale: 1.3, vertexColors: true, roughness: 0.85 }), 0.8, 1), { back: 0.8, sway: 0.01 });
    // Everything small that glows, or bends: its own colours, its own light
    this.bio = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, side: THREE.DoubleSide }), { lum: true, own: true, sway: 0.03, back: 0.8 });
    this.bioNear = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }), { lum: true, sway: 0.09, fade: 40, back: 2.2 });
    const fern = fernGeometry();
    const mound = moundGeometry();
    const tuft = tuftGeometry();
    const stalk = bulbStalk();
    const ferns: Inst[] = [];
    const mounds: Inst[] = [];
    const tufts: Inst[] = [];
    const bulbs: Inst[] = [];
    const reeds: Inst[] = [];
    const m4 = new THREE.Matrix4();
    const at = (x: number, z: number, s: number, sink = 0.05): THREE.Matrix4 =>
      m4.compose(new THREE.Vector3(x, groundY(x, z) - sink, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28), new THREE.Vector3(s, s * (0.8 + Math.random() * 0.4), s)).clone();
    const scatter = (n: number, f: (x: number, z: number) => void, nearTrees = 0): void => {
      for (let k = 0; k < n * 4 && n > 0; k++) {
        let x: number;
        let z: number;
        if (nearTrees && Math.random() < nearTrees && spots.length) {
          const s = spots[Math.floor(Math.random() * spots.length)];
          const a = Math.random() * 6.28;
          const r = 1 + Math.random() * 3;
          x = s.x + Math.cos(a) * r;
          z = s.z + Math.sin(a) * r;
        } else {
          z = -160 + Math.random() * 310;
          x = valleyX(z) + (Math.random() - 0.5) * 2 * (halfWidth(z) + 3);
        }
        if (!clear(x, z) && !(Math.hypot(x - MEADOW.x, z - MEADOW.z) > 15 && Math.hypot(x - MEADOW.x, z - MEADOW.z) < 21)) continue;
        f(x, z);
        n--;
      }
    };
    scatter(1500, (x, z) => ferns.push({ m: at(x, z, 0.7 + Math.random() * 0.8), c: new THREE.Color().setHSL(Math.random() < 0.55 ? 0.78 + Math.random() * 0.1 : 0.38 + Math.random() * 0.12, 0.65, 0.46 + Math.random() * 0.12) }), 0.6);
    scatter(900, (x, z) => mounds.push({ m: at(x, z, 0.5 + Math.random() * 0.8, 0.1), c: new THREE.Color().setHSL(Math.random() < 0.6 ? 0.8 : 0.42, 0.55, 0.4 + Math.random() * 0.12) }), 0.5);
    // (grass in patches, thick in some places and none in others)
    scatter(3000, (x, z) => {
      if (fbm(x * 0.09 + 20, z * 0.09) < -0.05 && Math.random() < 0.8) return;
      tufts.push({ m: at(x, z, 0.7 + Math.random() * 0.9, 0.02), c: new THREE.Color().setHSL(Math.random() < 0.5 ? 0.8 + Math.random() * 0.06 : 0.42 + Math.random() * 0.1, 0.55, 0.42 + Math.random() * 0.14) });
    });
    const BULB = [0x48e8ff, 0xff52cc, 0x48e8ff, 0xffb04a];
    scatter(420, (x, z) => {
      const c = BULB[Math.floor(Math.random() * 4)];
      const s = 0.7 + Math.random() * 0.8;
      bulbs.push({ m: at(x, z, s, 0), c: new THREE.Color(c) });
      this.glows.push({ x, z, r: 3.1 * s, color: c, k: 0.5 });
    }, 0.4);
    // Round every bit of water, tufts and fronds
    for (const p of PONDS)
      for (let k = 0; k < 26; k++) {
        const a = Math.random() * 6.28;
        const r = p.r + (Math.random() - 0.3) * 2.2;
        tufts.push({ m: at(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 0.7 + Math.random() * 0.6, 0.02), c: new THREE.Color().setHSL(0.36, 0.55, 0.42) });
        if (k < 13) reeds.push({ m: at(p.x + Math.cos(a) * (p.r + 0.4), p.z + Math.sin(a) * (p.r + 0.4), 0.7 + Math.random() * 0.6, 0.05), c: new THREE.Color(k % 3 ? 0xa8ff5a : 0x5affc8) });
      }
    for (const [p, zz] of [[POOL_A, POOL_A.z1], [POOL_B, POOL_B.z0]] as const)
      for (let k = 0; k < 16; k++) {
        const x = p.x0 - 1 + ((k + Math.random()) / 16) * (p.x1 - p.x0 + 2);
        // (none across the middle, where he wades in and comes out)
        if (Math.abs(x) < 3.5) continue;
        reeds.push({ m: at(x, zz + Math.random() * 1.2 * (zz === POOL_A.z1 ? 1 : -1), 0.7 + Math.random() * 0.6, 0.05), c: new THREE.Color(k % 3 ? 0xa8ff5a : 0x5affc8) });
      }
    this.instanced(fern, frondMat, ferns, 0, 42);
    this.instanced(mound, leafy, mounds, 0, 70);
    this.instanced(tuft, this.bioNear, tufts, 0, 36);
    this.instanced(stalk, this.bio, bulbs, 0, 80);
    this.instanced(reedGeometry(), this.bio, reeds, 0, 70);
    // ---- On the ground: pebbles and stones, old bones, clusters of glowing fungus caps
    {
      const pebble = new THREE.DodecahedronGeometry(0.12, 0);
      const pebbles: Inst[] = [];
      const bones: Inst[] = [];
      const caps: Inst[] = [];
      for (let k = 0; k < 4000; k++) {
        const z = -160 + Math.random() * 310;
        const x = valleyX(z) + (Math.random() - 0.5) * 2 * (halfWidth(z) + 2);
        if (inLake(x, z) || outside(x, z) > 1 || Math.hypot(x, z - 134.5) < 9) continue;
        const y = groundY(x, z);
        const s = 0.4 + Math.pow(Math.random(), 2) * 2.2;
        pebbles.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.02 * s, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3)), new THREE.Vector3(s, s * 0.6, s * (0.7 + Math.random() * 0.5))) });
        if (k % 14 === 0) {
          const b = new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, y + 0.03, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + (Math.random() - 0.5) * 0.3, 0, Math.random() * 6.28)), new THREE.Vector3(1, 0.6 + Math.random() * 0.8, 1));
          bones.push({ m: b });
        }
        if (k % 9 === 0 && clear(x, z)) {
          const cc = this.hue(z);
          this.glows.push({ x, z, r: 1.9, color: cc, k: 0.5 });
          for (let c = 0; c < 5; c++) {
            const cx = x + (Math.random() - 0.5) * 0.5;
            const cz = z + (Math.random() - 0.5) * 0.5;
            const cs = 0.7 + Math.random() * 1.5;
            caps.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(cx, groundY(cx, cz), cz), new THREE.Quaternion(), new THREE.Vector3(cs, cs * (0.8 + Math.random() * 0.7), cs)), c: new THREE.Color(cc) });
          }
        }
      }
      this.instanced(pebble, this.rockMat, pebbles, 0, 24);
      const bone = new THREE.CapsuleGeometry(0.03, 0.35, 3, 8);
      const boneMat = air(new THREE.MeshStandardMaterial({ color: 0xd8d0b8, roughness: 0.6 }));
      this.instanced(bone, boneMat, bones, 0, 24);
      // A fungus cap: a stem and a domed cap, bright at its rim and underneath
      const stem = new THREE.CylinderGeometry(0.012, 0.02, 0.12, 6);
      stem.translate(0, 0.06, 0);
      const cap = new THREE.LatheGeometry([[0.001, 0.155], [0.028, 0.148], [0.048, 0.125], [0.055, 0.105], [0.045, 0.106], [0.012, 0.115]].map(([a, b]) => new THREE.Vector2(a, b)), 12);
      const fungus = whole([part(stem, 0x9a8ab0, 0.12), part(cap, (p, c) => void c.setScalar(p.y < 0.12 ? 0.9 : 0.45), (p) => (p.y < 0.12 ? 0.6 : 0.1))]);
      this.instanced(fungus, this.bio, caps, 0, 34);
    }
  }

  private clear: (x: number, z: number) => boolean = () => true;
  private bio!: THREE.MeshStandardMaterial;
  private bioNear!: THREE.MeshStandardMaterial;

  // ------------------------------------------------------------- what stands out on the way

  /** The great skeleton: its ribs to be walked through, not into. */
  private buildBones(): void {
    const g = new THREE.Group();
    g.position.set(BONES.x, 0, BONES.z);
    g.rotation.y = BONES.yaw;
    const s = Math.sin(BONES.yaw);
    const c = Math.cos(BONES.yaw);
    const out = (x: number, z: number): [number, number] => [BONES.x + x * c + z * s, BONES.z - x * s + z * c];
    const b = leviathan((x, z) => groundY(...out(x, z)));
    const mat = air(triplanar(new THREE.MeshStandardMaterial({ map: this.rockMat.map, bumpMap: this.rockMat.bumpMap, bumpScale: 1.6, vertexColors: true, color: new THREE.Color(2.1, 2.1, 2.1), roughness: 0.72 }), 0.5, 1));
    const m = new THREE.Mesh(b.geo, mat);
    g.add(m);
    this.group.add(g);
    this.far.push({ obj: g, at: new THREE.Vector3(...((p) => [p[0], 3, p[1]] as const)(out(0, -b.length / 2))), r: 112 });
    for (const f of b.feet) {
      const [x, z] = out(f.x, f.z);
      this.trunks.push({ x, z, r: f.r, h: f.h });
    }
    // What's fed on it all this while still glows in the ground under it
    for (let k = 0; k < 5; k++) {
      const [x, z] = out((hash(k, 51) - 0.5) * 5, -k * 4 + 2);
      this.glows.push({ x, z, r: 5.5, color: k % 2 ? 0x48e8ff : 0x9a50ff, k: 0.5, veins: 7 });
    }
  }

  /** Which colour things glow in, by where he's got to: cool at first, green round the lake, hot round the big one, cold again at the chasm. */
  private hue(z: number): number {
    const pick = (...c: number[]): number => c[Math.floor(Math.random() * c.length)];
    if (z > 32) return pick(0x48e8ff, 0x6a8cff, 0xc060ff, 0x48e8ff);
    if (z > -62) return pick(0x5affb0, 0x48e8ff, 0xa8ff5a);
    if (z > -138) return pick(0xff4a8c, 0xff7a3a, 0xc050ff);
    return pick(0x48e8ff, 0x5affc0, 0x6a8cff);
  }

  /** The great mushrooms, in stands of a few; and crystals broken out along the foot of the walls and up their ledges. */
  private buildBigGrowth(): void {
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const shapes = [0, 1, 2].map((v) => giantMushroom(v));
    const items: Inst[][] = [[], [], []];
    const stood: { x: number; z: number; r: number; top: number }[] = [];
    /** One grown at (x, z), if there's room: its cap clear of the walls, the ground, the trees and the other caps. */
    const grow = (x: number, z: number, v: number, s: number): boolean => {
      if (!this.clear(x, z)) return false;
      const y = groundY(x, z);
      const tall = 0.9 + Math.random() * 0.25;
      const r = shapes[v].r * s * 1.08;
      const top = y + shapes[v].h * s * tall;
      for (let a = 0; a < 6; a++) if (Math.abs(groundY(x + Math.cos(a * 1.05) * 1.3 * s, z + Math.sin(a * 1.05) * 1.3 * s) - y) > 0.55) return false;
      if (!roomFor(x, top - r * 0.35, z, r + 0.3)) return false;
      if (this.trunks.some((t) => Math.hypot(t.x - x, t.z - z) < r + t.r + 0.5)) return false;
      if (stood.some((t) => {
        const d = Math.hypot(t.x - x, t.z - z);
        return d < (t.top < top ? t.r : r) + 0.45 || (d < t.r + r && Math.abs(t.top - top) < 0.45 * (t.r + r));
      })) return false;
      const c = this.hue(z);
      q.setFromEuler(e.set((Math.random() - 0.5) * 0.1, Math.random() * 6.28, (Math.random() - 0.5) * 0.1));
      items[v].push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.12, z), q, new THREE.Vector3(s, s * tall, s)), c: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.12) });
      this.glows.push({ x, z, r: shapes[v].r * s * 3.4, color: c, k: 0.75, veins: 3 });
      stood.push({ x, z, r, top });
      return true;
    };
    for (let k = 0, n = 0; k < 4000 && n < 30; k++) {
      const z = -138 + Math.random() * 270;
      const x = valleyX(z) + (Math.random() - 0.5) * 2 * (halfWidth(z) - 2);
      if (stood.some((t) => Math.hypot(t.x - x, t.z - z) < 11)) continue;
      if (!grow(x, z, Math.random() < 0.6 ? 1 : 0, 0.85 + Math.random() * 0.45)) continue;
      n++;
      for (let j = 0; j < 8; j++) {
        const a = Math.random() * 6.28;
        const d = 2.4 + Math.random() * 2.6;
        grow(x + Math.cos(a) * d, z + Math.sin(a) * d, j % 3 ? 2 : 0, 0.55 + Math.random() * 0.45);
      }
    }
    // (their stems stop him; pushed after, so one's own stand isn't kept off by it)
    items.forEach((l, v) => l.forEach((it) => {
      const m = it.m.elements;
      const s = Math.hypot(m[0], m[1], m[2]);
      this.trunks.push({ x: m[12], z: m[14], r: shapes[v].stem * s, h: shapes[v].h * s });
    }));
    shapes.forEach((s, v) => this.instanced(s.geo, this.bio, items[v], 0, 105));
    // ---- Crystals
    const crystal = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.15 }), { lum: true, own: true });
    const cl = [crystalCluster(0), crystalCluster(1)];
    const cs: Inst[][] = [[], []];
    /** Broken out of the rock at `p`, the way it faces. */
    const set = (p: THREE.Vector3, n: THREE.Vector3, s: number, c = this.hue(p.z)): void => {
      const up = n.clone().lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28));
      cs[Math.random() < 0.5 ? 0 : 1].push({ m: new THREE.Matrix4().compose(p.clone().addScaledVector(up, -0.14 * s), q, new THREE.Vector3(s, s, s)), c: new THREE.Color(c) });
      this.glows.push({ x: p.x + n.x * 0.8, z: p.z + n.z * 0.8, r: 3.6 * s + 1.5, color: c, k: 0.7 });
    };
    for (let z = -200; z < 142; z += 5 + Math.random() * 5)
      for (const side of [-1, 1]) {
        if (Math.random() < 0.4 || (z < MASSIF.z1 + 4 && z > MASSIF.z0 - 6)) continue;
        if (z < CHASM.z1 + 2 && z > CHASM.z0 - 2) continue;
        if (DENS.some((d) => Math.abs(d.mouth.z - z) < 4.5)) continue;
        const { p, n } = wallSpot(side, z, Math.random() < 0.6 ? 0.1 + Math.random() * 0.5 : 2.5 + Math.random() * 8);
        if (n.y < -0.4) continue;
        set(p, n, 0.5 + Math.random() * 0.9);
      }
    for (const o of OUTCROPS)
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * 6.28;
        const x = o.x + Math.cos(a) * o.r * 1.12;
        const z = o.z + Math.sin(a) * o.r * 1.12;
        set(new THREE.Vector3(x, groundY(x, z), z), new THREE.Vector3(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6), 0.5 + Math.random() * 0.6);
      }
    cl.forEach((g, v) => this.instanced(g, crystal, cs[v], 0, 105));
    // ---- On the rock: shelves of fungus let into it. Every plate's put on the face where that one is, so
    // there's nothing hanging off nothing
    const plates: Inst[][] = [[], [], [], [], []];
    const clump = (probe: Probe, s: number, z: number, low: boolean): void => {
      const c = this.hue(z);
      const l = shelfClump(probe, s);
      for (const it of l) plates[it.v].push({ m: it.m, c: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.1) });
      if (low && l.length) {
        const m = l[0].m.elements;
        this.glows.push({ x: m[12] + m[8] * 1.6, z: m[14] + m[10] * 1.6, r: 5 * s, color: c, k: 0.6 });
      }
    };
    for (const [z, out] of [[MASSIF.z1, 1], [MASSIF.z0, -1]] as const) {
      const at = (x: number, y: number): number => z + out * (0.6 + this.bulge(x, y, z));
      for (let k = 0; k < 44; k++) {
        const x = MASSIF.x0 + 8 + Math.random() * (MASSIF.x1 - MASSIF.x0 - 16);
        const y = WATER_Y + 1.8 + Math.pow(Math.random(), 1.4) * 20;
        if (Math.abs(x) < 7.5 && y < CEIL_Y + 5.5) continue;
        const probe: Probe = (du, dv) => (y + dv < WATER_Y + 0.7 ? null : this.onFace(at, out, x + du, y + dv));
        if (k % 4) clump(probe, 0.6 + Math.random() * 1.1, z, y < WATER_Y + 7);
      }
    }
    // The canyon's walls
    for (let z = -138; z < 140; z += 2.5 + Math.random() * 4)
      for (const side of [-1, 1]) {
        if (Math.random() < 0.35 || (z < MASSIF.z1 + 4 && z > MASSIF.z0 - 4) || DENS.some((d) => Math.abs(d.mouth.z - z) < 5)) continue;
        const up = 2.2 + Math.pow(Math.random(), 1.5) * 12;
        const probe: Probe = (du, dv) => (up + dv < 0.5 ? null : wallSpot(side, z + du, up + dv));
        if (Math.random() < 0.75) clump(probe, 0.45 + Math.random() * 0.9, z, up < 6);
      }
    // The cliff across it
    for (let x = -30; x < 45; x += 3 + Math.random() * 5) {
      const zc = CLIFF_Z - fbm(x * 0.08, 3) * 1.2;
      if (outside(x, zc) > -1.5) continue;
      const top = groundY(x, zc - 1.6);
      if (Math.random() < 0.6) clump((du, dv) => this.onFace((a, b) => this.cliffZ(a, b), 1, x + du, top - 1.6 - Math.min(1.2, Math.abs(x) * 0.05) + dv), 0.4 + Math.random() * 0.4, CLIFF_Z + 4, true);
    }
    const wall = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide }), { lum: true, own: true, back: 0.8 });
    plates.forEach((l, v) => l.length && this.instanced(shelf(v), wall, l, 0, 105));
  }

  /** In the air: specks adrift, the star's beams between the walls. */
  private buildAir(): void {
    this.group.add(spores(520, 46, 15, [0x7af0ff, 0xc08aff, 0xa8ff7a, 0xffb86a], 0.9));
    const bs: { x: number; y: number; z: number; w: number; l: number }[] = [];
    for (let k = 0; k < 30; k++) {
      const z = -140 + ((k + Math.random()) / 30) * 275;
      if (z < MASSIF.z1 + 2 && z > MASSIF.z0 - 2) continue;
      const x = valleyX(z) + (Math.random() - 0.5) * 1.5 * halfWidth(z);
      bs.push({ x, y: groundY(x, z) - 1, z, w: 1.6 + Math.random() * 3.4, l: 30 + Math.random() * 16 });
    }
    this.group.add(beams(bs, 0.34));
  }

  // ------------------------------------------------------------- the survey station

  /**
   * A small prefab station: panelled walls, a grated floor, a light; specimen
   * jars of alien parts in green fluid, rock samples on shelves, a bench with a
   * microscope and a screen, a generator, crates, pipes; the door in the north
   * wall and its release button.
   */
  private buildStation(): Level16Data['door'] {
    const { x0, x1, z0, z1, h } = BUILDING;
    const fy = groundY(0, 134.5);
    const room = new THREE.Group();
    room.position.y = fy;
    this.group.add(room);
    this.stationRoom = room;
    // (what's in it, apart from its outside: not drawn once he's well off down the canyon)
    const g = new THREE.Group();
    room.add(g);
    this.stationIn = g;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xc8ccc8, roughness: 0.6, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2e3338, roughness: 0.5, metalness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8e979e, roughness: 0.35, metalness: 0.8 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd8b21c, roughness: 0.55 });
    const box = (w: number, hh: number, d: number, x: number, y: number, z: number, m: THREE.Material, solid = false): THREE.Mesh => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
      o.position.set(x, y, z);
      g.add(o);
      if (solid) this.collide(x - w / 2, fy + y - hh / 2, z - d / 2, x + w / 2, fy + y + hh / 2, z + d / 2);
      return o;
    };
    // Floor, ceiling, walls (the north one round the door)
    {
      const gc = makeCanvas(256, 256);
      const gg = gc.getContext('2d')!;
      gg.fillStyle = '#2a2f34';
      gg.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 256; i += 16) {
        gg.fillStyle = 'rgba(0,0,0,0.55)';
        gg.fillRect(i, 0, 3, 256);
        gg.fillRect(0, i, 256, 3);
        gg.fillStyle = 'rgba(160,170,180,0.18)';
        gg.fillRect(i + 3, 0, 1, 256);
      }
      for (let k = 0; k < 400; k++) {
        gg.fillStyle = `rgba(${120 + Math.random() * 60},${110 + Math.random() * 40},90,0.12)`;
        gg.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 6, 1 + Math.random() * 2);
      }
      const gt = new THREE.CanvasTexture(gc);
      gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
      gt.repeat.set(4, 3.5);
      gt.colorSpace = THREE.SRGBColorSpace;
      roomShell(g, BUILDING, wallMat, new THREE.MeshStandardMaterial({ map: gt, roughness: 0.55, metalness: 0.6 }));
    }
    const wall = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => void this.collide(ax, fy + ay, az, bx, fy + by, bz);
    wall(x0 - 0.2, 0, z0, x0, h, z1);
    wall(x1, 0, z0, x1 + 0.2, h, z1);
    wall(x0 - 0.2, 0, z1, x1 + 0.2, h, z1 + 0.2);
    wall(x0, 0, z0 - 0.2, x0 + 3, h, z0);
    wall(x1 - 3, 0, z0 - 0.2, x1, h, z0);
    wall(-1, 2.5, z0 - 0.2, 1, h, z0);
    // Panel seams and ribs inside
    for (let x = x0 + 1; x < x1; x += 2) {
      box(0.06, h, 0.04, x, h / 2, z1 - 0.02, dark);
    }
    for (let z = z0 + 1; z < z1; z += 2) {
      box(0.04, h, 0.06, x0 + 0.02, h / 2, z, dark);
      box(0.04, h, 0.06, x1 - 0.02, h / 2, z, dark);
    }
    // The room's light (its fitting is the furniture's)
    const light = new THREE.PointLight(0xdfeeff, 6, 10, 1.4);
    light.position.set(0, fy + h - 0.4, (z0 + z1) / 2);
    this.group.add(light);
    // ---- The door: an airlock — two leaves sliding apart into a housing on the inside of the wall; the button by it
    const slab = new THREE.Group();
    const door = airlock(g, (ax, ay, az, bx, by, bz) => this.collide(ax, fy + ay, az, bx, fy + by, bz), { z0, h });
    const collider = this.collide(-1, fy, z0 - 0.2, 1, fy + 2.5, z0 + 0.3);
    // The button: a yellow box on the wall to the door's right, a big red mushroom on it
    box(0.3, 0.42, 0.1, 2.55, 1.3, z0 + 0.06, yellow);
    const buttonMat = new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff2a1a, emissiveIntensity: 1.2 });
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.06, 18), buttonMat);
    btn.rotation.x = Math.PI / 2;
    btn.position.set(2.55, 1.34, z0 + 0.13);
    g.add(btn);
    const plateC = makeCanvas(256, 64);
    {
      const pg = plateC.getContext('2d')!;
      pg.fillStyle = '#111';
      pg.fillRect(0, 0, 256, 64);
      pg.fillStyle = '#f2c400';
      pg.font = 'bold 26px Arial';
      pg.textAlign = 'center';
      pg.fillText('DOOR RELEASE', 128, 42);
    }
    const pt = new THREE.CanvasTexture(plateC);
    pt.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.07), new THREE.MeshBasicMaterial({ map: pt }));
    plate.position.set(2.55, 1.58, z0 + 0.115);
    g.add(plate);
    // ---- Everything in it: the receiver he arrives on, the console, the furniture, the meal
    const furn = furnishStation(
      g,
      (ax, ay, az, bx, by, bz) => this.collide(ax, fy + ay, az, bx, fy + by, bz),
      BUILDING
    );
    this.specimens.push(...furn.specimens);
    this.stationAnim = furn.anim;
    // (its hundreds of pieces that never move, drawn as a few dozen)
    const still = [...furn.moving, ...door.leaves, btn];
    const solid = pack(g, still);
    for (const o of still) pack(o);
    oneOfEach(g);
    fold(g, still);
    foldNodes(g, new Set([...furn.moving, btn]));
    if (solid) quickRay(solid);
    // The pad he stands on, a step up
    this.collide(RECEIVER.x - 1.05, fy - 0.1, RECEIVER.z - 1.05, RECEIVER.x + 1.05, fy + 0.122, RECEIVER.z + 1.05);
    // ---- Outside: a roof unit, an antenna mast, a beacon
    const hull = stationHull(BUILDING, (m) => air(m));
    oneOfEach(hull.group);
    fold(hull.group, [hull.dish, hull.fan]);
    fold(hull.dish);
    fold(hull.fan);
    room.add(hull.group);
    const inside = this.stationAnim;
    this.stationAnim = {
      update: (t, dt, ...rest) => {
        inside.update(t, dt, ...rest);
        hull.fan.rotation.y += dt * 9;
        hull.dish.rotation.y = 2.6 + Math.sin(t * 0.11) * 1.1;
      }
    };
    for (const l of hull.lamps) this.glows.push({ x: l.x, z: l.z - 0.6, r: 3.6, color: 0xffb060, k: 0.75 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3, 8), steel);
    mast.position.set(-3.6, h + 1.6, 132.1);
    room.add(mast);
    const bea = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2010, emissiveIntensity: 2.5 }));
    bea.position.set(-3.6, h + 3.15, 132.1);
    room.add(bea);
    room.traverse((o) => {
      // (a shot goes through what's only light or glass in there)
      if ((o as THREE.Mesh).isMesh && !((o as THREE.Mesh).material as THREE.Material).transparent) this.shootables.push(o);
    });
    return { slab, collider, button: new THREE.Vector3(2.55, fy + 1.34, z0 + 0.13), buttonMat, light, open: door.open };
  }

  /**
   * The dens: a hole in the foot of the wall, a ragged arch of rock round it,
   * black inside; gnawed bones strewn in front, the ground there churned.
   */
  private buildDens(): void {
    const dark = new THREE.MeshBasicMaterial({ color: 0x020103, side: THREE.BackSide });
    const boneMat = new THREE.MeshStandardMaterial({ color: 0xd2c8ac, roughness: 0.6 });
    for (const d of DENS) {
      const g = new THREE.Group();
      const y = groundY(d.mouth.x, d.mouth.z);
      g.position.set(d.mouth.x, y - 0.3, d.mouth.z);
      g.rotation.y = d.yaw;
      this.group.add(g);
      // Into the wall is local −Z
      const arch = new THREE.TorusGeometry(1.9, 0.75, 12, 30, Math.PI);
      const ap = arch.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < ap.count; i++) {
        const x = ap.getX(i);
        const yy = ap.getY(i);
        const z = ap.getZ(i);
        const k = 1 + (ridged(x * 0.7 + d.mouth.z, yy * 0.7 + z) - 0.45) * 0.7;
        ap.setXYZ(i, x * (0.95 + 0.08 * k), yy * k, z * k * 1.5);
      }
      arch.deleteAttribute('uv');
      arch.computeVertexNormals();
      const am = new THREE.Mesh(arch, this.rockMat);
      am.scale.set(1, 1.15, 1);
      g.add(am);
      this.shootables.push(am);
      const hole = new THREE.Mesh(new THREE.SphereGeometry(1.75, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), dark);
      hole.rotation.x = -Math.PI / 2;
      hole.scale.set(1, 1.4, 1.15);
      hole.position.set(0, 0.2, -0.3);
      g.add(hole);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 20), new THREE.MeshBasicMaterial({ color: 0x030204 }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0, 0.32, -1.0);
      floor.scale.set(1, 1.6, 1);
      g.add(floor);
      for (let k = 0; k < 9; k++) {
        const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.3 + Math.random() * 0.3, 3, 8), boneMat);
        const bx = (Math.random() - 0.5) * 3;
        const bz = 0.6 + Math.random() * 2.2;
        const wp = new THREE.Vector3(bx, 0, bz).applyAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw).add(d.mouth);
        b.position.set(bx, groundY(wp.x, wp.z) - y + 0.33, bz);
        b.rotation.set(Math.PI / 2, Math.random() * 3, Math.random() * 3);
        g.add(b);
      }
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), boneMat);
      skull.scale.set(1, 0.8, 1.3);
      skull.position.set(0.6, 0.42, 1.0);
      g.add(skull);
      fold(g, [am]);
      this.far.push({ obj: g, at: d.mouth.clone(), r: 95 });
      this.glows.push({ x: d.mouth.x, z: d.mouth.z, r: 6, color: 0xff3a2a, k: 0.35, veins: 6 });
      // Not a way in for him: a block just inside the arch
      const inside = d.mouth.clone().add(new THREE.Vector3(0, 0, -0.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw));
      this.collide(inside.x - 1.4, y - 1, inside.z - 1.4, inside.x + 1.4, y + 3.5, inside.z + 1.4);
    }
  }

  /**
   * Someone who came through before him: a body in a suit like his, on its
   * back on the sponge, the visor cracked, dried blood under it, things from
   * its pack scattered — and a sheet of paper by its hand.
   */
  private buildExplorer(): Level16Data['note'] {
    const x = EXPLORER.x;
    const z = EXPLORER.z;
    const y = groundY(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = 0.9;
    this.group.add(g);
    const body = suitModel([]);
    // On his back, one knee up a little, rolled slightly
    body.rotation.set(-Math.PI / 2 + 0.06, 0, 0.12);
    body.position.set(0, 0.16, 0.9);
    g.add(body);
    body.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.shootables.push(o);
    });
    // Dried blood under him, dark and spread
    this.stain(x + 0.1, z + 0.1, 1.05);
    // Things from his pack: a torch, a canteen, a cracked tablet, a flare burnt out
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6, metalness: 0.4 });
    const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.5 }));
    torch.rotation.set(Math.PI / 2, 0, 0.7);
    torch.position.set(0.8, 0.05, -0.2);
    const canteen = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.18, 16), dark);
    canteen.rotation.set(Math.PI / 2, 0, -0.4);
    canteen.position.set(-0.7, 0.07, 0.6);
    const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x8a1a10, roughness: 0.7 }));
    flare.rotation.set(Math.PI / 2, 0, 1.4);
    flare.position.set(0.3, 0.03, 1.9);
    g.add(torch, canteen, flare);
    // The note: a sheet of paper, weighted with a stone
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.29), new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.9, side: THREE.DoubleSide }));
    paper.rotation.set(-Math.PI / 2, 0, 0.4);
    paper.position.set(0.65, 0.05, 0.55);
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.06, 0), this.rockMat);
    stone.position.set(0.7, 0.08, 0.5);
    g.add(paper, stone);
    fold(g, [paper], this.shootables);
    this.far.push({ obj: g, at: new THREE.Vector3(x, y, z), r: 60 });
    // Someone set a lamp down by him, once; the fungus has it now
    this.glows.push({ x, z, r: 5, color: 0x48e8ff, k: 0.4, veins: 7 });
    g.updateMatrixWorld(true);
    return { at: paper.getWorldPosition(new THREE.Vector3()), obj: paper, cologne: new THREE.Vector3(-0.55, 0.04, -0.15).applyMatrix4(g.matrixWorld) };
  }

  // ------------------------------------------------------------- the crashed drone and its tablet

  private buildDrone(): Level16Data['tablet'] {
    // (all of it on one node, folded together at the end: a hundred-odd clods, embers and bits drawn as a dozen)
    const all = this.group;
    const site = new THREE.Group();
    this.group = site;
    const t = this.droneSite();
    this.group = all;
    all.add(site);
    fold(site, [t.obj]);
    this.far.push({ obj: site, at: MEADOW.clone(), r: 95 });
    this.glows.push({ x: MEADOW.x + 2.4, z: MEADOW.z + 0.6, r: 5, color: 0xff7a2a, k: 0.55 }, { x: MEADOW.x, z: MEADOW.z, r: 2.2, color: 0x46d0ff, k: 0.8 });
    return t;
  }
  private droneSite(): Level16Data['tablet'] {
    const V = (a: number, b: number, c: number): THREE.Vector3 => new THREE.Vector3(a, b, c);
    const x = MEADOW.x;
    const z = MEADOW.z;
    const y = groundY(x, z);
    // Where it ended up, and the way it came in (from the +x+z side, ploughing toward −x−z)
    const dx = x + 1.6;
    const dz = z - 0.8;
    const dirX = 0.555;
    const dirZ = 0.832;
    const g = new THREE.Group();
    g.position.set(dx, groundY(dx, dz) + 0.08, dz);
    g.rotation.set(0.14, 0.6, 0.2);
    this.group.add(g);

    // ---- materials
    const decal = (() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const x2 = c.getContext('2d')!;
      x2.fillStyle = '#dfe3e0';
      x2.fillRect(0, 0, 256, 128);
      x2.fillStyle = '#e8641c';
      x2.fillRect(0, 74, 256, 16);
      x2.fillStyle = '#23272b';
      x2.font = 'bold 34px "Courier New", monospace';
      x2.fillText('SURVEY-07', 26, 50);
      x2.font = 'bold 14px "Courier New", monospace';
      x2.fillText('DEEP FIELD RECON  //  DO NOT TOUCH', 18, 112);
      // Scorched and scraped
      for (let i = 0; i < 26; i++) {
        x2.fillStyle = `rgba(20, 16, 12, ${0.15 + Math.random() * 0.4})`;
        x2.beginPath();
        x2.ellipse(150 + Math.random() * 110, Math.random() * 128, 6 + Math.random() * 30, 3 + Math.random() * 12, Math.random() * 3, 0, Math.PI * 2);
        x2.fill();
      }
      x2.strokeStyle = 'rgba(40,40,40,0.6)';
      x2.lineWidth = 1.5;
      for (let i = 0; i < 12; i++) {
        x2.beginPath();
        const sx = Math.random() * 256;
        x2.moveTo(sx, Math.random() * 128);
        x2.lineTo(sx + 30 + Math.random() * 40, Math.random() * 128);
        x2.stroke();
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const shell = new THREE.MeshStandardMaterial({ color: 0xffffff, map: decal, roughness: 0.42, metalness: 0.25 });
    const white = new THREE.MeshStandardMaterial({ color: 0xd8dcd8, roughness: 0.42, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.45, metalness: 0.6 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.4 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xe8641c, roughness: 0.5, metalness: 0.2 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x0b1a2a, roughness: 0.05, metalness: 0.8, emissive: 0x05121e });
    const burnt = new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.9, metalness: 0.1 });
    const add = (m: THREE.Mesh, parent: THREE.Object3D = g): THREE.Mesh => {
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    // ---- the fuselage: a rounded body, darker belly, a stripe round it, a sensor dome (cracked) on top
    const body = add(new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 18), shell));
    body.scale.set(1.35, 0.5, 0.95);
    body.position.y = 0.26;
    body.rotation.y = Math.PI / 2;
    const belly = add(new THREE.Mesh(new THREE.SphereGeometry(0.47, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), dark));
    belly.scale.set(1.32, 0.42, 0.92);
    belly.position.y = 0.24;
    const stripe = add(new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 8, 40), orange));
    stripe.rotation.x = Math.PI / 2;
    stripe.scale.set(1.35, 0.95, 1);
    stripe.position.y = 0.25;
    const dome = add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), glassM));
    dome.position.set(0.12, 0.47, 0);
    // The crack across it, and the hole punched in the shell beside it
    const crack = add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.006, 0.012), new THREE.MeshBasicMaterial({ color: 0xbfe8ff })));
    crack.position.set(0.12, 0.6, 0.02);
    crack.rotation.set(0, 0.7, 0.3);
    const hole = add(new THREE.Mesh(new THREE.CircleGeometry(0.11, 10), burnt));
    hole.position.set(-0.32, 0.45, 0.12);
    hole.rotation.set(-Math.PI / 2 + 0.4, 0, 0.3);
    // Wires hanging out of it, still sparking (the beacon is on the tail fin)
    const wireMat = [new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6 }), new THREE.MeshStandardMaterial({ color: 0xf1c40f, roughness: 0.6 })];
    for (let i = 0; i < 4; i++) {
      const pts = [V(-0.32, 0.45, 0.12), V(-0.36 - i * 0.03, 0.52 + i * 0.02, 0.18 + i * 0.03), V(-0.42 - i * 0.05, 0.4, 0.26 + i * 0.04)];
      add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.006, 5), wireMat[i % 2]));
    }
    // A tail fin with the beacon on it
    const fin = add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.3), white));
    fin.position.set(-0.62, 0.42, 0);
    fin.rotation.z = -0.25;
    const beacon = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff3020, emissiveIntensity: 2.5 });
    const bl = add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), beacon));
    bl.position.set(-0.66, 0.55, 0);
    // Antenna whip, bent
    const ant = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.4, 0.4, -0.1), V(0.48, 0.7, -0.14), V(0.62, 0.86, -0.08)]), 10, 0.008, 5), dark));
    ant.castShadow = false;

    // ---- four arms with motors, props and guards; one snapped off
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const ax = Math.cos(a);
      const az = Math.sin(a);
      const snapped = k === 1;
      const len = snapped ? 0.42 : 0.82;
      const arm = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, len, 10), carbon));
      arm.position.set(ax * (0.42 + len / 2), 0.28, az * (0.42 + len / 2));
      arm.rotation.set(0, -a, Math.PI / 2);
      if (snapped) {
        // The splintered end
        const end = add(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 6), carbon));
        end.position.set(ax * (0.42 + len + 0.03), 0.28, az * (0.42 + len + 0.03));
        end.rotation.set(0, -a, -Math.PI / 2);
        continue;
      }
      const mx = ax * 1.28;
      const mz = az * 1.28;
      const motor = add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.13, 16), dark));
      motor.position.set(mx, 0.33, mz);
      const cap = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 12), orange));
      cap.position.set(mx, 0.41, mz);
      // Two-blade prop, one of them bent down
      for (const s of [0, 1]) {
        const blade = add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.008, 0.055), carbon));
        const ba = a * 1.7 + s * Math.PI;
        blade.position.set(mx + Math.cos(ba) * 0.17, 0.43, mz + Math.sin(ba) * 0.17);
        blade.rotation.set(k === 2 && s ? 0.5 : 0.08, -ba, k === 2 && s ? -0.35 : 0);
      }
      // The guard ring (squashed on the one that hit first)
      const guard = add(new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.016, 6, 36), white));
      guard.rotation.x = Math.PI / 2;
      guard.position.set(mx, 0.36, mz);
      if (k === 0) guard.scale.set(1, 0.7, 1);
    }
    // ---- landing skids
    for (const s of [-1, 1]) {
      const skid = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-0.45, -0.02, s * 0.38), V(0, -0.05, s * 0.4), V(0.5, 0.02, s * 0.36)]), 12, 0.022, 6), dark));
      skid.castShadow = true;
      for (const u of [-0.25, 0.25]) {
        const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), dark));
        leg.position.set(u, 0.08, s * 0.32);
        leg.rotation.x = s * 0.35;
      }
    }
    // ---- the camera gimbal, torn half off and hanging under the nose
    const gimbal = add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), dark));
    gimbal.position.set(0.55, 0.06, 0.12);
    const lens = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 14), glassM));
    lens.position.set(0.63, 0.04, 0.16);
    lens.rotation.z = Math.PI / 2 - 0.4;

    // ---- the furrow it ploughed: dark scorched soil, banks of churned earth both sides
    const trailLen = 17;
    const segs = 44;
    // Across the furrow: outer edge, bank top, furrow side, floor, floor, side, bank, edge
    const across = [-1.5, -1.0, -0.62, -0.2, 0.2, 0.62, 1.0, 1.5];
    const lift = [0.01, 0.32, 0.07, 0.025, 0.025, 0.07, 0.32, 0.01];
    const cols = [0x8a7c52, 0x8e6a42, 0x5c412a, 0x33251a, 0x33251a, 0x5c412a, 0x8e6a42, 0x8a7c52].map((h) => new THREE.Color(h));
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const sideX = dirZ;
    const sideZ = -dirX;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const along = 0.6 + t * trailLen;
      // Wide and deep where it came to rest, a skid mark where it first touched
      const w = 0.95 * (1 - t * 0.62) + 0.05 * Math.sin(t * 23);
      const deep = 1 - t * 0.7;
      const cxp = dx + dirX * along + Math.sin(t * 9) * 0.12 * t;
      const czp = dz + dirZ * along;
      for (let j = 0; j < across.length; j++) {
        const o = across[j] * w;
        const px = cxp + sideX * o;
        const pz = czp + sideZ * o;
        const bank = j === 1 || j === 6 ? lift[j] * deep * (0.75 + 0.5 * Math.abs(Math.sin(t * 31 + j))) : lift[j];
        pos.push(px, groundY(px, pz) + bank, pz);
        const c = cols[j].clone();
        // Fading out toward the far (first-touch) end
        c.lerp(cols[0], (j === 0 || j === 7 ? 0 : t * 0.5) + Math.random() * 0.08);
        col.push(c.r, c.g, c.b);
        uv.push(j / (across.length - 1), along / 2);
      }
    }
    const row = across.length;
    for (let i = 0; i < segs; i++)
      for (let j = 0; j < row - 1; j++) {
        const a0 = i * row + j;
        const b0 = a0 + row;
        idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
      }
    const furrowGeo = new THREE.BufferGeometry();
    furrowGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    furrowGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    furrowGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    furrowGeo.setIndex(idx);
    furrowGeo.computeVertexNormals();
    // Grain in the soil: clods and streaks along the line of travel
    const soil = (() => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 256;
      const x2 = c.getContext('2d')!;
      x2.fillStyle = '#c8c8c8';
      x2.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 900; i++) {
        const v = 120 + Math.floor(Math.random() * 120);
        x2.fillStyle = `rgb(${v},${v},${v})`;
        x2.fillRect(Math.random() * 128, Math.random() * 256, 1 + Math.random() * 3, 2 + Math.random() * 9);
      }
      x2.strokeStyle = 'rgba(40,40,40,0.5)';
      for (let i = 0; i < 26; i++) {
        x2.lineWidth = 1 + Math.random() * 2;
        const sx = Math.random() * 128;
        x2.beginPath();
        x2.moveTo(sx, 0);
        x2.lineTo(sx + (Math.random() - 0.5) * 10, 256);
        x2.stroke();
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    })();
    const furrow = new THREE.Mesh(furrowGeo, new THREE.MeshStandardMaterial({ vertexColors: true, map: soil, bumpMap: soil, bumpScale: 0.6, roughness: 0.95 }));
    furrow.receiveShadow = true;
    this.group.add(furrow);
    // A burn under where it lies
    const burn = new THREE.Mesh(
      new THREE.CircleGeometry(1.9, 28),
      new THREE.MeshBasicMaterial({ color: 0x0c0907, transparent: true, opacity: 0.4, depthWrite: false })
    );
    burn.rotation.x = -Math.PI / 2;
    burn.position.set(dx, groundY(dx, dz) + 0.03, dz);
    this.group.add(burn);
    // Clods thrown out along the banks, bigger near the end of it
    const clodMat = new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 1, flatShading: true });
    const clodGeo = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < 70; i++) {
      const t = Math.pow(Math.random(), 1.4);
      const along = 0.4 + t * trailLen;
      const side = (Math.random() < 0.5 ? -1 : 1) * (1.0 + Math.random() * 1.2) * (1 - t * 0.5);
      const px = dx + dirX * along + sideX * side;
      const pz = dz + dirZ * along + sideZ * side;
      const s = (0.05 + Math.random() * 0.13) * (1.2 - t * 0.6);
      const clod = new THREE.Mesh(clodGeo, clodMat);
      clod.scale.set(s, s * 0.7, s * (0.8 + Math.random() * 0.5));
      clod.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      clod.position.set(px, groundY(px, pz) + s * 0.4, pz);
      clod.castShadow = true;
      this.group.add(clod);
    }
    // Embers still glowing in the deepest part of it
    const ember = new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff5a10, emissiveIntensity: 1.6 });
    for (let i = 0; i < 12; i++) {
      const along = 0.5 + Math.random() * 3.5;
      const side = (Math.random() - 0.5) * 0.8;
      const px = dx + dirX * along + sideX * side;
      const pz = dz + dirZ * along + sideZ * side;
      const e = new THREE.Mesh(clodGeo, ember);
      e.scale.setScalar(0.01 + Math.random() * 0.014);
      e.position.set(px, groundY(px, pz) + 0.05, pz);
      this.group.add(e);
    }
    // Bits of it along the way: the snapped arm with its motor, a guard ring, a blade, a panel
    const bits = new THREE.Group();
    this.group.add(bits);
    const bit = (m: THREE.Mesh, along: number, side: number, h: number, rot: [number, number, number]): void => {
      const px = dx + dirX * along + sideX * side;
      const pz = dz + dirZ * along + sideZ * side;
      m.position.set(px, groundY(px, pz) + h, pz);
      m.rotation.set(...rot);
      m.castShadow = true;
      bits.add(m);
    };
    bit(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.45, 10), carbon), 6.5, 1.1, 0.05, [Math.PI / 2, 0.3, 0.6]);
    bit(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.13, 16), dark), 6.8, 1.35, 0.07, [0.4, 0, 1.2]);
    bit(new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.016, 6, 36), white), 10.5, -1.4, 0.1, [1.2, 0.4, 0.2]);
    bit(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.008, 0.055), carbon), 3.2, -1.2, 0.02, [0, 1.1, 0]);
    bit(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.008, 0.055), carbon), 13.5, 0.9, 0.02, [0, -0.4, 0.1]);
    const panel = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8, 0, 1.4, 0, 1.0), white);
    panel.material = white;
    bit(panel, 8.4, 0.3, 0.05, [2.2, 0.5, 0.3]);

    // ---- the tablet, face up in the sponge beside it, its screen lit
    const tab = new THREE.Group();
    tab.position.set(x, y + 0.03, z);
    tab.rotation.set(-Math.PI / 2 + 0.1, 0, 0.5);
    this.group.add(tab);
    tab.add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.015), dark));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.23, 0.15), new THREE.MeshBasicMaterial({ color: 0x46d0ff }));
    scr.position.z = 0.008;
    tab.add(scr);
    this.collide(x + 0.6, y, z - 1.8, x + 2.6, y + 0.6, z + 0.2);
    return { obj: tab, at: new THREE.Vector3(x, y, z), beacon };
  }

  /**
   * Fog lying low along the canyon floor: big soft billows a few metres off
   * the ground, drifting, thickest in the hollows, fading out as he comes
   * up close to one so he walks into the haze rather than through a card.
   */
  private buildGroundFog(): THREE.ShaderMaterial {
    const pts: number[] = [];
    const sizes: number[] = [];
    const seeds: number[] = [];
    for (let k = 0; k < 460; k++) {
      const z = -205 + Math.random() * 355;
      const x = valleyX(z) + (Math.random() - 0.5) * 2 * (halfWidth(z) + 6);
      if (inCave(x, z)) continue;
      const y = groundY(x, z) + 0.6 + Math.random() * 2.2;
      pts.push(x, y, z);
      sizes.push(9 + Math.random() * 12);
      seeds.push(Math.random() * 100);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
    geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uScale: { value: 600 }, uAlpha: { value: 0.16 }, ...AIR },
      vertexShader: `
        attribute float size; attribute float seed;
        uniform float uT; uniform float uScale;
        uniform sampler2D uGlowMap; uniform vec4 uGlowBox;
        varying float vA; varying float vSeed; varying vec3 vC; varying vec3 vD;
        void main(){
          vec3 p = position + vec3(sin(uT * 0.05 + seed) * 2.0, sin(uT * 0.13 + seed * 2.0) * 0.3, cos(uT * 0.04 + seed) * 2.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vA = smoothstep(2.0, 9.0, d) * (1.0 - smoothstep(110.0, 170.0, d));
          vSeed = seed;
          // Lit by whatever's glowing under it
          vC = pow(texture2D(uGlowMap, (p.xz - uGlowBox.xy) * uGlowBox.zw).rgb, vec3(0.6)) * 0.5;
          vD = p - cameraPosition;
          gl_PointSize = min(size * uScale / max(d, 0.1), 1024.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uHaze; uniform float uAlpha; uniform float uT;
        varying float vA; varying float vSeed; varying vec3 vC; varying vec3 vD;
        ${AIR_TINT}
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r = length(q);
          if (r > 1.0) discard;
          float wisp = n(q * 2.5 + vSeed + uT * 0.03) * 0.6 + n(q * 5.0 - vSeed) * 0.4;
          float a = (1.0 - smoothstep(0.2, 1.0, r)) * (0.5 + 0.5 * wisp) * uAlpha * vA;
          gl_FragColor = vec4((uHaze + airTint(normalize(vD))) * 1.35 + vC, a);
        }`,
      transparent: true,
      depthWrite: false,
      fog: false
    });
    const fog = new THREE.Points(geo, mat);
    fog.frustumCulled = false;
    fog.renderOrder = 5;
    this.group.add(fog);
    return mat;
  }

  // ------------------------------------------------------------- the sky

  /**
   * Deep blue-black overhead, a river of dim gas and stars across it; cloud
   * banks low down, lit at their edges by the star, which hangs low up the
   * canyon; curtains of aurora; the horizon the haze's own colour, so the
   * walls go into it. `uFlash` lights the clouds from inside (lightning,
   * far off). Drawn after everything solid: only where it can be seen.
   */
  private buildSky(): { mat: THREE.ShaderMaterial; planets: THREE.Object3D[] } {
    const NOISE = `
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float fb(vec2 p){ float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += n(p) * a; p = p * 2.1 + 1.7; a *= 0.5; } return s; }`;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2(0.4, -0.9) }, ...AIR },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform float uT; uniform float uFlash; uniform vec2 uFlashDir; uniform vec3 uHaze; varying vec3 vD;
        ${AIR_TINT}
        ${NOISE}
        void main(){
          vec3 d = normalize(vD);
          float up = max(d.y, 0.0);
          float s = max(dot(d, uAirSun), 0.0);
          vec3 hor = uHaze + airTint(d);
          vec3 c = airUp(hor, d, 1.0);
          vec2 p = d.xz / (d.y + 0.22);
          // The river of gas, right across
          vec3 bn = normalize(vec3(0.62, 0.42, 0.45));
          float across = dot(d, bn);
          float g1 = fb(p * 1.3 + 4.0);
          float g2 = fb(p * 2.9 - 2.0);
          float band = exp(-pow((across + (g1 - 0.5) * 0.35) * 3.6, 2.0)) * smoothstep(0.08, 0.4, up);
          vec3 gas = mix(vec3(0.20, 0.06, 0.30), vec3(0.04, 0.24, 0.32), smoothstep(0.35, 0.65, g1));
          c += gas * band * (0.25 + g2 * 1.1) * 0.9;
          c *= 1.0 - band * smoothstep(0.52, 0.7, g2) * 0.45;
          // Cloud banks, their edges toward the star lit
          float cl = fb(p * 0.8 + vec2(uT * 0.006, uT * 0.002));
          float cl2 = fb((p + uAirSun.xz * 0.16) * 0.8 + vec2(uT * 0.006, uT * 0.002));
          float bank = smoothstep(0.42, 0.72, cl) * (1.0 - smoothstep(0.08, 0.6, up));
          c = mix(c, hor * 0.55, bank * 0.75);
          c += (uAirStar * 0.8 + vec3(0.06, 0.02, 0.08)) * bank * clamp((cl - cl2) * 5.0, 0.0, 1.0) * (0.25 + s);
          // Lightning inside them, in one part of the sky
          float near = smoothstep(0.6, 1.0, dot(normalize(d.xz + 1e-4), normalize(uFlashDir)));
          c += vec3(0.55, 0.45, 0.85) * uFlash * near * (0.3 + bank) * (1.0 - smoothstep(0.0, 0.6, up));
          // The aurora: two hanging curtains, in rays
          for (int i = 0; i < 2; i++) {
            float fi = float(i);
            float a = atan(d.x, -d.z) + fi * 1.9;
            float line = 0.34 + fi * 0.12 + sin(a * 3.0 + uT * 0.05 + fi) * 0.07 + sin(a * 7.0 - uT * 0.04) * 0.025;
            float over = d.y - line;
            float cur = smoothstep(0.0, 0.02, over) * exp(-max(over, 0.0) * 6.5);
            float ray = 0.35 + 0.65 * n(vec2(a * 34.0, uT * 0.12 + fi * 9.0));
            float part = smoothstep(0.35, 0.7, n(vec2(a * 1.6 + fi * 4.0, uT * 0.02)));
            c += mix(vec3(0.05, 0.60, 0.42), vec3(0.42, 0.12, 0.60), clamp(over * 4.0, 0.0, 1.0)) * cur * ray * part * 0.62;
          }
          // Stars, of a few colours, thick in the river
          for (int i = 0; i < 2; i++) {
            vec3 sq = d * (i == 0 ? 150.0 : 290.0);
            float sr = fract(sin(dot(floor(sq), vec3(127.1, 311.7, 74.7))) * 43758.5453);
            float sd = length(fract(sq) - 0.5);
            float st = step(i == 0 ? 0.9975 : 0.996 - band * 0.012, sr) * (1.0 - smoothstep(0.04, 0.34, sd)) * smoothstep(0.04, 0.3, up) * (1.0 - bank);
            float k = fract(sr * 971.0);
            c += mix(vec3(0.7, 0.85, 1.0), vec3(1.0, 0.8, 0.6), step(0.75, k)) * st * (0.35 + 0.65 * k) * (0.8 + 0.2 * sin(uT * (1.0 + k * 3.0) + sr * 900.0)) * (i == 0 ? 1.15 : 0.6);
          }
          // The star itself: small, white-blue, a wide glare round it
          c += vec3(0.80, 0.92, 1.0) * (smoothstep(0.99962, 0.99985, s) * 1.2 + pow(s, 900.0) * 0.5 + pow(s, 90.0) * 0.28 + pow(s, 16.0) * 0.14);
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
    sky.renderOrder = 20;
    sky.frustumCulled = false;
    this.group.add(sky);
    const planets: THREE.Object3D[] = [];
    // Each planet: banded, blotched or cratered, in its own light; the air round it bright along the lit edge
    const planet = (kind: number, r: number, dir: THREE.Vector3, colors: [number, number, number], ring = false): void => {
      dir.normalize();
      const lit = AIR.uAirSun.value.clone().addScaledVector(dir, -1.15).normalize();
      const C = colors.map((c) => new THREE.Color(c).convertLinearToSRGB());
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(r, 56, 36),
        new THREE.ShaderMaterial({
          uniforms: { uL: { value: lit }, uA: { value: C[0] }, uB: { value: C[1] }, uC: { value: C[2] }, uKind: { value: kind }, uSeed: { value: r }, uHaze: AIR.uHaze, uAirSun: AIR.uAirSun, uAirStar: AIR.uAirStar, uAirLow: AIR.uAirLow },
          vertexShader: 'varying vec3 vN; varying vec3 vO; varying vec3 vW; void main(){ vO = normalize(position); vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
          fragmentShader: `
            uniform vec3 uL; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform int uKind; uniform float uSeed; uniform vec3 uHaze;
            varying vec3 vN; varying vec3 vO; varying vec3 vW;
            ${AIR_TINT}
            ${NOISE}
            void main(){
              vec3 V = normalize(cameraPosition - vW);
              float lon = atan(vO.z, vO.x);
              vec3 c; float rough = 0.0;
              if (uKind == 0) {
                float w = fb(vec2(lon * 2.0 + uSeed, vO.y * 5.0)) * 0.9;
                float b = vO.y * 9.0 + w + fb(vec2(lon * 5.0, vO.y * 16.0)) * 0.5;
                c = mix(uA, uB, 0.5 + 0.5 * sin(b * 2.2));
                c = mix(c, uC, smoothstep(0.55, 0.95, sin(b * 5.0 + w * 3.0)) * 0.55);
                float spot = length(vec2((lon - 0.7) * 1.6, (vO.y + 0.28) * 4.2));
                c = mix(c, uC * 1.1, (1.0 - smoothstep(0.3, 0.55, spot)));
              } else if (uKind == 1) {
                float a = fb(vO.xy * 4.0 + uSeed) * 0.6 + fb(vO.zy * 9.0) * 0.4;
                c = mix(uA, uB, smoothstep(0.3, 0.65, a));
                rough = a - 0.5;
              } else {
                float a = fb(vec2(lon * 1.6 + uSeed, vO.y * 3.0) + fb(vO.xz * 3.0));
                c = mix(uA, uB, smoothstep(0.45, 0.6, a));
                c = mix(c, uC, smoothstep(0.5, 0.75, fb(vec2(lon * 3.0, vO.y * 9.0) + 7.0)) * 0.7);
              }
              float l = dot(vN, uL) + rough * 0.25;
              float day = smoothstep(-0.12, 0.7, l);
              float rim = pow(1.0 - max(dot(vN, V), 0.0), 2.6);
              vec3 o = c * (0.03 + day * 0.95) + mix(uC, vec3(0.5, 0.75, 1.0), 0.6) * rim * smoothstep(-0.25, 0.5, l) * 0.9;
              vec3 d = -V;
              o = mix(uHaze + airTint(d), o, smoothstep(0.02, 0.36, d.y) * 0.86);
              gl_FragColor = vec4(o, 1.0);
            }`,
          fog: false
        })
      );
      const g = new THREE.Group();
      g.add(m);
      if (ring) {
        const rg = new THREE.Mesh(
          new THREE.RingGeometry(r * 1.3, r * 2.35, 128, 1),
          new THREE.ShaderMaterial({
            uniforms: { uR: { value: r }, uL: { value: lit }, uAt: { value: dir.clone().multiplyScalar(820) } },
            vertexShader: 'varying float vR; varying vec3 vW; void main(){ vR = length(position.xy); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
            fragmentShader: `
              uniform float uR; uniform vec3 uL; uniform vec3 uAt; varying float vR; varying vec3 vW;
              ${NOISE}
              void main(){
                float t = (vR / uR - 1.3) / 1.05;
                float b = 0.35 + 0.65 * n(vec2(t * 26.0, 1.0)) * (0.6 + 0.4 * n(vec2(t * 90.0, 3.0)));
                b *= smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.9, 1.0, t)) * (1.0 - 0.9 * (1.0 - smoothstep(0.0, 0.02, abs(t - 0.56))));
                // The planet's shadow across it
                vec3 q = vW - uAt; float along = dot(q, uL);
                float sh = along < 0.0 ? smoothstep(uR * 0.96, uR * 1.04, length(q - uL * along)) : 1.0;
                gl_FragColor = vec4(mix(vec3(0.72, 0.56, 0.62), vec3(0.62, 0.70, 0.86), t), b * (0.08 + sh * 0.62));
              }`,
            transparent: true,
            side: THREE.DoubleSide,
            depthWrite: false,
            fog: false
          })
        );
        rg.rotation.x = Math.PI / 2 - 0.42;
        rg.rotation.y = 0.35;
        rg.renderOrder = -8;
        g.add(rg);
      }
      g.position.copy(dir).multiplyScalar(820);
      g.traverse((o) => (o.frustumCulled = false));
      this.group.add(g);
      planets.push(g);
    };
    planet(0, 150, new THREE.Vector3(-0.62, 0.4, -0.68), [0xc06a6a, 0x5a2c56, 0xf0b080], true);
    planet(1, 45, new THREE.Vector3(0.6, 0.55, -0.5), [0x8a8a98, 0x4c4a5c, 0xc8d0e0]);
    planet(2, 30, new THREE.Vector3(0.3, 0.42, -0.86), [0x1c4a9a, 0x2f8a78, 0xe8f4ff]);
    planet(1, 12, new THREE.Vector3(-0.1, 0.72, -0.6), [0xa88878, 0x5c4438, 0xd8c8b8]);
    planet(2, 24, new THREE.Vector3(0.8, 0.3, 0.4), [0x7a2c4a, 0xb8604a, 0xffd8b8]);
    return { mat, planets };
  }

  // ------------------------------------------------------------- the chasm and the cave's mouth

  /**
   * The pillars, as rock: tall columns from far down in the chasm up to
   * their tops (the ground's own slope does the standing on); a mist lying
   * in the chasm so it looks as deep as it is.
   */
  private chasmGlow = new THREE.MeshStandardMaterial({ color: 0x2a6a5a, emissive: 0x5affc0, emissiveIntensity: 2.2, roughness: 0.5 });

  private buildChasm(): void {
    this.glowMats.push(this.chasmGlow);
    const loose = new THREE.Group();
    this.group.add(loose);
    this.far.push({ obj: loose, at: new THREE.Vector3(valleyX(-168), 0, -168), r: 125 });
    // Each pillar: a spire of rock up out of the dark, wider below, banded, its top broken and uneven
    for (const p of PILLARS) {
      const H = p.y - CHASM.floor + 2;
      const geo = new THREE.CylinderGeometry(1, 1, H, 56, 46, false);
      const pa = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i);
        const y = pa.getY(i);
        const z = pa.getZ(i);
        const rr = Math.hypot(x, z);
        const a = Math.atan2(z, x);
        const edge = pillarEdge(p, a);
        if (y > H / 2 - 1e-3) {
          // The top (the cap's ring and its middle): the outline, and the surface he stands on
          const wx = p.x + Math.cos(a) * edge * rr;
          const wz = p.z + Math.sin(a) * edge * rr;
          pa.setXYZ(i, Math.cos(a) * edge * rr, pillarTop(p, wx, wz) - (p.y + 0.07) + H / 2, Math.sin(a) * edge * rr);
          continue;
        }
        const below = H / 2 - y;
        const rough = smoothstep(0.2, 1.6, below);
        // Wider toward its foot, lumpy, banded in strata, chunks broken out of it
        let k = 1 + below * 0.01 + 0.22 * smoothstep(0.6, 7, below) - 0.1 * smoothstep(9, 22, below) + (fbm(a * 2.2 + p.z, y * 0.18) * 0.22 + (ridged(a * 1.6 + p.x, y * 0.32) - 0.5) * 0.16 + Math.sin(y * 2.1 + a) * 0.025) * rough;
        if (below < 0.25) k *= 0.96 + below * 0.16;
        const wx = p.x + Math.cos(a) * edge;
        const wz = p.z + Math.sin(a) * edge;
        const topHere = pillarTop(p, wx, wz) - (p.y + 0.07) + H / 2;
        const yy = below < 0.25 ? Math.min(y, topHere - (0.25 - below) * 0.3) : y;
        pa.setXYZ(i, Math.cos(a) * edge * k, yy, Math.sin(a) * edge * k);
      }
      geo.deleteAttribute('uv');
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.rockMat);
      m.position.set(p.x, p.y + 0.07 - H / 2, p.z);
      this.group.add(m);
      this.shootables.push(m);
      // On top: a few loose stones, and glowing fungus in the cracks near its edge (something to aim for in the dark)
      const capGeo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      const n = 14;
      const caps = new THREE.InstancedMesh(capGeo, this.chasmGlow, n);
      const m4 = new THREE.Matrix4();
      for (let k = 0; k < n; k++) {
        const a = hash(k, p.z) * Math.PI * 2;
        const rr = pillarEdge(p, a) * (0.7 + hash(k, 3) * 0.24);
        const x = p.x + Math.cos(a) * rr;
        const z = p.z + Math.sin(a) * rr;
        const s = 0.05 + hash(k, 5) * 0.1;
        m4.compose(new THREE.Vector3(x, pillarTop(p, x, z) - 0.01, z), new THREE.Quaternion(), new THREE.Vector3(s * 1.4, s * 0.7, s * 1.4));
        caps.setMatrixAt(k, m4);
      }
      this.group.add(caps);
      for (let k = 0; k < 5; k++) {
        const a = hash(k + 20, p.x) * Math.PI * 2;
        const rr = pillarEdge(p, a) * hash(k, 9) * 0.8;
        const x = p.x + Math.cos(a) * rr;
        const z = p.z + Math.sin(a) * rr;
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08 + hash(k, 11) * 0.12, 1), this.rockMat);
        st.position.set(x, pillarTop(p, x, z) + 0.03, z);
        st.rotation.set(hash(k, 1) * 3, hash(k, 2) * 3, 0);
        st.scale.y = 0.6;
        loose.add(st);
      }
    }
    // Spires that never made it up: broken stumps and needles of rock out of the dark below, well under the pillars' tops
    for (let k = 0; k < 16; k++) {
      const z = CHASM.z1 - 3 - hash(k, 1) * (CHASM.z1 - CHASM.z0 - 6);
      const x = valleyX(z) + (hash(k, 2) - 0.5) * halfWidth(z) * 1.6;
      if (PILLARS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 2.5)) continue;
      const top = -12 + hash(k, 3) * 8;
      const H = top - CHASM.floor + 1;
      const r = 0.8 + hash(k, 4) * 1.6;
      const geo = new THREE.CylinderGeometry(r * 0.25, r, H, 18, 16, false);
      const pa = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pa.count; i++) {
        const xx = pa.getX(i);
        const y = pa.getY(i);
        const zz = pa.getZ(i);
        const a = Math.atan2(zz, xx);
        const kk = 1 + fbm(a * 2 + k, y * 0.2) * 0.3 + (ridged(a * 1.4, y * 0.3 + k) - 0.5) * 0.2;
        pa.setXYZ(i, xx * kk, y + (y > H / 2 - 1e-3 ? (hash(i, k) - 0.5) * 0.8 : 0), zz * kk);
      }
      geo.deleteAttribute('uv');
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.rockMat);
      m.position.set(x, CHASM.floor + H / 2 - 0.5, z);
      m.rotation.set((hash(k, 5) - 0.5) * 0.25, hash(k, 6) * 6, (hash(k, 7) - 0.5) * 0.25);
      loose.add(m);
    }
    fold(loose);
    for (const p of PILLARS) this.glows.push({ x: p.x, z: p.z, r: p.r * 2.2, color: 0x5affc0, k: 0.8, veins: 5 });
    // The mist down in it
    const mist = new THREE.Mesh(
      new THREE.PlaneGeometry(90, CHASM.z1 - CHASM.z0 + 6),
      new THREE.MeshBasicMaterial({ color: 0x1c2a44, transparent: true, opacity: 0.82, depthWrite: false })
    );
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(valleyX((CHASM.z0 + CHASM.z1) / 2), -8, (CHASM.z0 + CHASM.z1) / 2);
    this.group.add(mist);
  }

  /**
   * The cave's mouth in the canyon's end wall: the survey company's gate set
   * in the rock across it (AlienGate), shut. Part two is behind it.
   */
  private buildCaveMouth(): Level16Data['portal'] {
    const y = CAVE_Y + 0.02;
    const gate = buildGate();
    gate.group.position.set(CAVE_X, y, CAVE_MOUTH_Z);
    this.group.add(gate.group);
    this.gate = gate;
    this.far.push({ obj: gate.group, at: gate.group.position.clone(), r: 118 });
    // (what's only light in it, a shot goes through)
    gate.group.traverse((o) => void ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !((o as THREE.Mesh).material as THREE.Material).transparent && this.shootables.push(o)));
    const { w, fw, fh, deep } = GATE;
    const z = CAVE_MOUTH_Z;
    // The posts, the walls of the way in, its end; the leaves across it
    for (const s of [-1, 1]) {
      const [a, b] = s < 0 ? [CAVE_X - fw, CAVE_X - w] : [CAVE_X + w, CAVE_X + fw];
      this.collide(a, y - 1, z - 0.7, b, y + fh, z + 0.78);
      this.collide(s < 0 ? CAVE_X - w - 1 : CAVE_X + w, y - 1, z - deep - 1, s < 0 ? CAVE_X - w : CAVE_X + w + 1, y + fh, z - 0.6);
    }
    this.collide(CAVE_X - w - 1, y - 1, z - deep - 2, CAVE_X + w + 1, y + fh, z - deep - 0.5);
    this.caveGate = this.collide(CAVE_X - w - 0.1, y - 1, z - 0.5, CAVE_X + w + 0.1, y + fh, z - 0.1);
    // (the scene's portal hooks: a disc to drive, nothing to show)
    const disc = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uK: { value: 0 } } });
    this.buildCamp();
    return { group: gate.group, disc, at: new THREE.Vector3(CAVE_X, y + 0.5, z - 3.4) };
  }

  /**
   * By the gate: the last camp of whoever ran it. A work light on a tripod,
   * long dead; two crates, one he's sat down against and not got up from (the
   * scene puts him there, in his suit); a bedroll, a lamp, an oxygen bottle.
   */
  private buildCamp(): void {
    const g = new THREE.Group();
    const at = new THREE.Vector3(CAVE_X + 8.2, 0, CAVE_MOUTH_Z + 4.6);
    at.y = groundY(at.x, at.z);
    g.position.copy(at);
    // Facing back along the canyon and in toward the gate
    g.rotation.y = -0.7;
    this.group.add(g);
    g.updateMatrixWorld(true);
    /** The ground under a spot in the camp, in the camp's own frame. */
    const lie = (x: number, z: number): number => {
      const p = new THREE.Vector3(x, 0, z).applyMatrix4(g.matrixWorld);
      return groundY(p.x, p.z) - at.y;
    };
    const M = (color: number, roughness = 0.6, metalness = 0.2): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const shell = M(0x5a5f52, 0.7, 0.15);
    const dark = M(0x232528, 0.65, 0.4);
    const metal = M(0x8a8f94, 0.4, 0.75);
    const cloth = M(0x7a3f22, 0.95, 0);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, rz);
      g.add(o);
      return o;
    };
    /** An equipment case: ribbed, latched, its corners capped. */
    const crate = (x: number, z: number, w: number, h: number, d: number, ry: number, lift = 0): void => {
      const y = lie(x, z) + h / 2 - 0.02 + lift;
      const c = new THREE.Group();
      c.position.set(x, y, z);
      c.rotation.y = ry;
      g.add(c);
      const b = (sx: number, sy: number, sz: number, px: number, py: number, pz: number, m: THREE.Material): void => {
        const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
        o.position.set(px, py, pz);
        c.add(o);
      };
      b(w, h * 0.62, d, 0, -h * 0.19, 0, shell);
      b(w, h * 0.35, d, 0, h * 0.325, 0, shell);
      b(w * 0.97, h * 0.05, d * 0.97, 0, h * 0.135, 0, dark);
      for (const px of [-0.36, 0, 0.36]) for (const s of [-1, 1]) b(w * 0.07, h * 0.9, 0.03, px * w, 0, s * (d / 2 + 0.008), shell);
      for (const px of [-0.2, 0.2]) b(0.07, 0.12, 0.03, px * w, h * 0.13, d / 2 + 0.03, metal);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) b(0.07, 0.07, 0.07, (sx * (w - 0.05)) / 2, (sy * (h - 0.05)) / 2, (sz * (d - 0.05)) / 2, dark);
      for (const s of [-1, 1]) b(0.03, 0.035, d * 0.34, s * (w / 2 + 0.025), h * 0.02, 0, metal);
    };
    crate(0, -0.42, 1.15, 0.62, 0.6, 0);
    crate(1.25, -0.2, 0.75, 0.46, 0.5, 0.5);
    // Work light: a tripod, its head tipped over, the glass broken
    {
      const x = -1.7;
      const z = -0.5;
      const y = lie(x, z);
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + 0.4;
        const foot = new THREE.Vector3(x + Math.cos(a) * 0.55, y, z + Math.sin(a) * 0.55);
        const head = new THREE.Vector3(x, y + 1.25, z);
        const d = foot.clone().sub(head);
        const leg = add(new THREE.CylinderGeometry(0.016, 0.02, d.length(), 8), metal, 0, 0, 0);
        leg.position.copy(head).addScaledVector(d, 0.5);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      }
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 8), metal, x, y + 1.55, z);
      add(new THREE.BoxGeometry(0.44, 0.3, 0.12), dark, x, y + 1.86, z, 0.75, 0.3);
      add(new THREE.BoxGeometry(0.36, 0.22, 0.01), M(0x50565a, 0.2, 0.5), x + 0.015, y + 1.815, z + 0.052, 0.75, 0.3);
    }
    // Bedroll, laid out and never slept in again; an oxygen bottle; a mug; wrappers
    {
      const roll = new THREE.BoxGeometry(0.62, 0.05, 1.7, 8, 1, 18);
      const p = roll.getAttribute('position');
      const x0 = 2.1;
      const z0 = 1.35;
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + lie(x0 + p.getX(i), z0 + p.getZ(i)) + 0.04 + fbm(p.getX(i) * 4, p.getZ(i) * 3) * 0.05);
      roll.computeVertexNormals();
      add(roll, cloth, x0, 0, z0);
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.58, 20), cloth, x0, lie(x0, z0 - 0.75) + 0.16, z0 - 0.78, 0, 0, Math.PI / 2);
    }
    add(new THREE.CapsuleGeometry(0.085, 0.42, 6, 20), M(0xb7b2a2, 0.45, 0.3), -0.95, lie(-0.95, 0.35) + 0.08, 0.35, Math.PI / 2, 0, 0.7);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 12), metal, -0.78, lie(-0.78, 0.15) + 0.09, 0.15, Math.PI / 2, 0, 0.7);
    add(new THREE.CylinderGeometry(0.04, 0.036, 0.09, 18, 1, true), metal, 0.42, lie(0, -0.42) + 0.65, -0.4);
    // The lantern: still going, just
    {
      const x = -0.36;
      const y = lie(0, -0.42) + 0.6;
      add(new THREE.CylinderGeometry(0.07, 0.08, 0.04, 16), dark, x, y + 0.02, -0.42);
      add(new THREE.CylinderGeometry(0.055, 0.055, 0.13, 16), new THREE.MeshStandardMaterial({ color: 0x3a2508, emissive: 0xffa040, emissiveIntensity: 2.2 }), x, y + 0.105, -0.42);
      add(new THREE.CylinderGeometry(0.045, 0.07, 0.04, 16), dark, x, y + 0.19, -0.42);
      this.glows.push({ x: at.x, z: at.z + 0.4, r: 4.4, color: 0xffa050, k: 0.5, veins: 0 });
    }
    fold(g, [], this.shootables);
    this.far.push({ obj: g, at, r: 90 });
    const c = new THREE.Vector3(0.3, 0, -0.42).applyMatrix4(g.matrixWorld);
    this.collide(c.x - 0.75, at.y - 1, c.z - 0.65, c.x + 0.75, at.y + 0.65, c.z + 0.65);
    this.stain(at.x - 0.1, at.z + 0.35, 0.75);
    // Sat on the ground, his back to the crate, looking out the way the camp faces
    const sit = new THREE.Vector3(0.05, 0, 0.12).applyMatrix4(g.matrixWorld);
    this.scout = { at: sit.setY(groundY(sit.x, sit.z)), yaw: g.rotation.y, card: keycard() };
  }

  /** Blood long dried into the ground: a ragged patch lying on it, whatever way it slopes. */
  private stain(x: number, z: number, r: number): void {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const A = 40;
    const N = 6;
    for (let i = 0; i < A; i++)
      for (let j = 0; j <= N; j++) {
        const a = (i / A) * Math.PI * 2;
        const e = r * (0.75 + fbm(Math.cos(a) * 1.4 + x, Math.sin(a) * 1.4 + z) * 0.9 + 0.12 * Math.sin(a * 7 + x)) * (j / N);
        const px = x + Math.cos(a) * e;
        const pz = z + Math.sin(a) * e * 1.3;
        pos.push(px, groundY(px, pz) + 0.022, pz);
        col.push(1, 1, 1, 0.8 * (1 - smoothstep(0.7, 1, j / N)));
      }
    for (let i = 0; i < A; i++)
      for (let j = 0; j < N; j++) {
        const a = i * (N + 1) + j;
        const b = ((i + 1) % A) * (N + 1) + j;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    this.stainMat ??= new THREE.MeshStandardMaterial({ color: 0x1a0506, roughness: 0.95, envMapIntensity: 0, transparent: true, vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, this.stainMat);
    this.group.add(m);
    this.far.push({ obj: m, at: new THREE.Vector3(x, 0, z), r: 60 });
  }

  // ------------------------------------------------------------- the tracker's map

  private buildMap(): HTMLCanvasElement {
    const X0 = -70;
    const X1 = 70;
    const Z0 = -212;
    const Z1 = 150;
    const W = 360;
    const H = Math.round((W * (Z1 - Z0)) / (X1 - X0));
    const c = makeCanvas(W, H);
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const x = X0 + ((i + 0.5) / W) * (X1 - X0);
        const z = Z0 + ((j + 0.5) / H) * (Z1 - Z0);
        let r: number;
        let gg: number;
        let b: number;
        if (inCave(x, z)) [r, gg, b] = [40, 60, 90];
        else if (inChasm(x, z) && groundY(x, z) < 0) [r, gg, b] = [8, 6, 12];
        else if (inLake(x, z) && groundY(x, z) < WATER_Y) [r, gg, b] = [60, 240, 90];
        else if (z < MASSIF.z1 && z > MASSIF.z0 && Math.abs(x) < 40) [r, gg, b] = [120, 112, 104];
        else {
          const y = groundY(x, z);
          const out = outside(x, z);
          if (out > 0) {
            const k = Math.min(1, out / 30);
            [r, gg, b] = [70 - k * 40, 66 - k * 40, 64 - k * 36];
          } else {
            const k = Math.max(0, Math.min(1, (y + 2) / 16));
            r = 60 + k * 90;
            gg = 100 + k * 90;
            b = 70 + k * 70;
            if (Math.abs(((y + 100) % 2) - 1) < 0.1) {
              r += 25;
              gg += 30;
              b += 30;
            }
          }
        }
        for (const p of PONDS) if (Math.hypot(x - p.x, z - p.z) < p.r) [r, gg, b] = [40, 200, 60];
        const o = (j * W + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = gg;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    return c;
  }
}

// ================================================================ more textures

/** Foliage: a mass of small overlapping leaves, each lit along its middle. Grey: the instances tint it. */
export function leafTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  g.fillStyle = '#6a6a6a';
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 1400; k++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const a = Math.random() * Math.PI * 2;
    const l = 5 + Math.random() * 9;
    const w = l * (0.35 + Math.random() * 0.2);
    const v = 120 + Math.random() * 120;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = `rgb(${v * 0.55},${v * 0.55},${v * 0.55})`;
    g.beginPath();
    g.ellipse(0, 0, l, w, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    g.ellipse(-l * 0.1, -w * 0.15, l * 0.8, w * 0.55, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(40,40,40,0.5)';
    g.lineWidth = 0.7;
    g.beginPath();
    g.moveTo(-l, 0);
    g.lineTo(l, 0);
    g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Bark: long fibres and cracks running up it. */
function barkTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  g.fillStyle = '#8a8080';
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 500; k++) {
    const x = Math.random() * S;
    const v = 80 + Math.random() * 110;
    g.strokeStyle = `rgba(${v},${v * 0.95},${v * 0.95},0.5)`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(x, 0);
    let xx = x;
    for (let y = 0; y <= S; y += 16) g.lineTo((xx += (Math.random() - 0.5) * 4), y);
    g.stroke();
  }
  for (let k = 0; k < 60; k++) {
    g.strokeStyle = 'rgba(20,16,16,0.7)';
    g.lineWidth = 1 + Math.random() * 2;
    const x = Math.random() * S;
    const y = Math.random() * S;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 6, y + 20 + Math.random() * 40);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A fern frond on transparent: a central rib, paired leaflets curving out along it. */
export function frondTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  for (let k = 0; k < 26; k++) {
    const t = k / 26;
    const y = H - 20 - t * (H - 40);
    const l = (W / 2 - 4) * Math.sin(Math.min(1, (1 - t) * 1.25) * Math.PI * 0.55 + 0.35) * (1 - t * 0.6);
    for (const s of [-1, 1]) {
      g.fillStyle = `rgb(${190 + Math.random() * 40},${190 + Math.random() * 40},${190 + Math.random() * 40})`;
      g.beginPath();
      g.moveTo(W / 2, y);
      g.quadraticCurveTo(W / 2 + s * l * 0.6, y - 14, W / 2 + s * l, y - 22);
      g.quadraticCurveTo(W / 2 + s * l * 0.5, y - 2, W / 2, y + 6);
      g.fill();
      g.strokeStyle = 'rgba(60,60,60,0.6)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(W / 2, y);
      g.lineTo(W / 2 + s * l * 0.8, y - 16);
      g.stroke();
    }
  }
  g.strokeStyle = '#555';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(W / 2, H);
  g.lineTo(W / 2, 10);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Rock's bump: cracks and grain. */
function rockBump(): THREE.CanvasTexture {
  const S = 256;
  rockPx ??= rockPixels(S);
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  for (let k = 0; k < S * S; k++) {
    const v = rockPx[k] * 255;
    img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = v;
    img.data[k * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
