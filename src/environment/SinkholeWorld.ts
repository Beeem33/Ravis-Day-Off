import * as THREE from 'three';
import { fbm, ridged } from './Level16Builder';
import { Passage, STEP } from './CavePassage';

/**
 * SinkholeWorld — the shape of the great sinkhole (Level 16, part 3, past the
 * cave): a shaft of rock a hundred and twelve metres deep, more than half roofed over
 * at the top, ledges round its walls one above another, a pool in its floor.
 * Everything's worked out by asking here — the rock that's drawn, what he
 * stands on and is stopped by, where the creatures walk — so it all agrees.
 * Over the rim there's the surface, and a trail across it to the way home.
 *
 * Round the shaft, an angle in degrees (0 is +x, 90 is +z, where he comes in
 * from the cave). The way up goes back from 90 through 0 and round.
 */

/** The surface; the roof's underside. */
export const TOP = 112;
export const ROOF = 106;
export const POOL = { x: 3, z: -13, r: 10.5, y: -0.16 };
/** The way in from the cave, where it's come out through the wall (z0 on: his way kept clear in front of it). */
export const TUNNEL = { w: 2.5, h: 4.4, z0: 27 };
/** ...and the last of the cave itself, from where it's fallen in, round the bend and out: he comes in still going the way he was. */
export const WAY_IN = new Passage({
  path: [
    [31, 0, 58],
    [24, 0, 54],
    [17, 0, 51],
    [9.5, 0, 49],
    [3.6, 0, 45.8],
    [0.6, 0, 41],
    [0, 0, 37],
    [0, -0.04, 34.8],
    [0, -0.4, 32.4]
  ],
  mouth: { len: 5.5, w: 5.7, h: 6.6 }
});
/** The sample the fall comes down to. */
export const SEALED = WAY_IN.nearest(20.5, 52.4).i;
/** Which way the sky is open (the rest's roofed), and which way the star is, up through it. */
export const OPEN = THREE.MathUtils.degToRad(-60);
export const SUN = new THREE.Vector3(Math.cos(OPEN) * Math.cos(0.908), Math.sin(0.908), Math.sin(OPEN) * Math.cos(0.908)).normalize();
const OX = Math.cos(OPEN);
const OZ = Math.sin(OPEN);

const D2R = Math.PI / 180;
export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The angle (x, z) is at, 0..360. */
export const angleOf = (x: number, z: number): number => {
  const a = Math.atan2(z, x) / D2R;
  return a < 0 ? a + 360 : a;
};
export const polar = (deg: number, r: number, y = 0): THREE.Vector3 => new THREE.Vector3(Math.cos(deg * D2R) * r, y, Math.sin(deg * D2R) * r);

// ================================================================ the walls

/** The holes in the walls: what lives in them looks out, or comes out. Angle, height of its middle, how wide. */
export interface Den {
  a: number;
  y: number;
  w: number;
  deep: number;
}
export const DENS: Den[] = [
  { a: 27, y: 18.6, w: 2.3, deep: 5 },
  { a: 271, y: 39.0, w: 1.9, deep: 4.5 },
  { a: 160, y: 91.9, w: 2.4, deep: 5 },
  { a: 178, y: 59.3, w: 2.6, deep: 5.5 },
  // (out of reach: only eyes in them)
  { a: 340, y: 47, w: 1.6, deep: 3 },
  { a: 232, y: 21, w: 1.9, deep: 3 },
  { a: 120, y: 36, w: 1.7, deep: 3 },
  { a: 66, y: 50, w: 1.8, deep: 3 },
  { a: 290, y: 66, w: 1.7, deep: 3 },
  { a: 205, y: 100, w: 1.5, deep: 2.5 }
];

export const RING = 32;
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---- The beds it's made of, one over another: thick hard ones that stand out, thin soft ones worn back between them
export interface Bed {
  y: number;
  t: number;
  /** How far it stands out of the wall (or, soft, is worn back into it). */
  p: number;
  hard: boolean;
  /** How wide the blocks it breaks up into are. */
  w: number;
}
const LOW = -16;
export const BEDS: Bed[] = [];
for (let y = LOW, k = 0; y < 134; k++) {
  const hard = k % 2 === 0;
  const a = hash(k, 3.1);
  const t = hard ? 2.3 + a * a * 5.2 : 0.45 + a * 0.95;
  BEDS.push({ y, t, p: hard ? 0.25 + hash(k, 7.7) * 1.05 : 0.15 + hash(k, 9.2) * 0.5, hard, w: 3.4 + hash(k, 5.5) * 5.5 });
  y += t;
}
const AT = new Int16Array(150 * 4);
for (let i = 0, b = 0; i < AT.length; i++) {
  while (b + 1 < BEDS.length && BEDS[b + 1].y <= LOW + i / 4) b++;
  AT[i] = b;
}
/** Which of them `q` (a height, once the beds' tilt's been taken off) is in. */
export function bedAt(q: number): number {
  let b = AT[Math.min(AT.length - 1, Math.max(0, Math.floor((q - LOW) * 4)))];
  while (b + 1 < BEDS.length && BEDS[b + 1].y <= q) b++;
  return b;
}
/** They don't lie level: how much higher they're found at `deg`; and none of that at the floor or the rim. */
let dips: Float32Array | null = null;
export const dip = (deg: number): number => {
  if (!dips) dips = Float32Array.from({ length: 361 }, (_, d) => Math.max(-3, Math.min(3, fbm(Math.cos(d * D2R) * 0.95 + 2, Math.sin(d * D2R) * 0.95 + 6, 2) * 8)));
  const i = Math.min(359, Math.max(0, Math.floor(deg)));
  return dips[i] + (dips[i + 1] - dips[i]) * (deg - i);
};
const dipK = (y: number): number => smooth(-1, 11, y) * (1 - smooth(TOP - 17, TOP - 2, y));
export const bedQ = (deg: number, y: number): number => y - dip(deg) * dipK(y);
/** ...and the height a bed `q` is at there. */
export function bedY(deg: number, q: number): number {
  const d = dip(deg);
  let y = q;
  for (let i = 0; i < 6; i++) y = q + d * dipK(y);
  return y;
}

const F = { out: 0, ao: 0 };
function face(u: number, y: number, q: number): typeof F {
  const k = bedAt(q);
  const b = BEDS[k];
  // Buttresses the height of it, and clefts between them
  const but = (ridged(u * 0.043 + 1.7, y * 0.006) - 0.47) * 4.6;
  const cleft = Math.pow(1 - Math.min(1, Math.abs(fbm(u * 0.055 + 20, y * 0.009, 2)) * 4.6), 2);
  // The bed's blocks, each standing out or back a bit, a joint between
  const bu = u / b.w + k * 0.37;
  const bi = Math.floor(bu);
  const bf = bu - bi;
  const h = hash(bi, k);
  const joint = b.hard ? 1 - smooth(0.1, 0.95, Math.min(bf, 1 - bf) * b.w) : 0;
  const up = q - b.y;
  let o: number;
  if (b.hard) o = b.p * (0.7 + 0.3 * (up / b.t)) + (h - 0.5) * 1.15 + (hash(bi, k + 50) - 0.5) * (bf - 0.5) * 1.3 - joint * 0.6 - 0.22 * (1 - smooth(0, 0.6, up));
  else o = -b.p + (h - 0.5) * 0.3;
  o *= 1 - 0.65 * cleft;
  F.out = Math.max(-3.1, Math.min(3.3, but + o - cleft * 2.5 + fbm(u * 0.31, y * 0.31 + 4, 2) * 0.4));
  F.ao = Math.max(0.2, Math.min(1.2, 0.82 + but * 0.05 + (b.hard ? (h - 0.5) * 0.3 + b.p * 0.1 : -0.24) - joint * 0.34 - cleft * 0.46));
  return F;
}
/** The rock's own relief at `deg` round the shaft and `y` up it, joined up with itself where it comes round. `seed`: a face of its own. */
function relief(deg: number, y: number, q: number, seed = 0): { out: number; ao: number } {
  const u = deg * D2R * RING + seed * 57;
  const a = face(u, y, q);
  const w = seed ? 0 : smooth(344, 360, deg);
  if (w <= 0) return a;
  const { out, ao } = a;
  const d = face(u - Math.PI * 2 * RING, y, q);
  F.out = out + (d.out - out) * w;
  F.ao = ao + (d.ao - ao) * w;
  return F;
}

/** The shaft's radius, its broad shape only: a bell, wider in the middle, drawing in under the surface. (Worked out once, and looked up.) */
const MA = 720;
const MY0 = -4;
const MH = 134;
let means: Float32Array | null = null;
function broad(): Float32Array {
  const out = new Float32Array((MA + 1) * MH);
  for (let i = 0; i <= MA; i++) {
    const c = Math.cos((i / MA) * Math.PI * 2);
    const s = Math.sin((i / MA) * Math.PI * 2);
    const all = fbm(c * 1.7 + 5, s * 1.7) * 3.2;
    for (let j = 0; j < MH; j++) {
      const y = MY0 + j;
      const low = smooth(4, 16, y) * (1 - smooth(TOP - 24, TOP - 12, y));
      out[i * MH + j] = 32.6 + 2.4 * Math.sin(Math.PI * Math.min(1, Math.max(0, y / 96))) - 5.4 * smooth(TOP - 22, TOP - 4, y) + all + (low > 0 ? fbm(c * 1.9 + 11, s * 1.9 + y * 0.045, 3) * 3.4 * low : 0);
    }
  }
  return out;
}
export function wallMean(deg: number, y: number): number {
  means ??= broad();
  const a = Math.min(MA - 0.001, Math.max(0, deg * (MA / 360)));
  const b = Math.min(MH - 1.001, Math.max(0, y - MY0));
  const i = Math.floor(a);
  const j = Math.floor(b);
  const k = i * MH + j;
  const v = b - j;
  const p = means[k] + (means[k + 1] - means[k]) * v;
  const q = means[k + MH] + (means[k + MH + 1] - means[k + MH]) * v;
  return p + (q - p) * (a - i);
}

/** The rock's face: how far from the middle at `deg`, `y`, as drawn; and the light that gets to it. (`q`: which bed, if that's known.) */
export function wallFace(deg: number, y: number, q = bedQ(deg, y)): { r: number; ao: number } {
  const k = relief(deg, y, q);
  const m = wallMean(deg, y);
  let r = m - k.out * (0.3 + 0.7 * smooth(0.5, 5, y)) * (1 - 0.55 * smooth(TOP - 8, TOP - 2, y));
  let ao = k.ao;
  for (const d of DENS) {
    let da = Math.abs(deg - d.a);
    if (da > 180) da = 360 - da;
    if (da > 12 || Math.abs(y - d.y) > d.w * 2) continue;
    const off = Math.hypot(da * D2R * RING, (y - d.y) * 1.05) + fbm(da * 0.9 + d.a, y * 0.8) * 0.5;
    const g = 1 - smooth(d.w * 0.72, d.w * 1.08, off);
    r += (Math.max(r, m + d.deep) - r) * g;
    ao *= 1 - 0.94 * g;
    // (its lip, standing proud)
    r -= 0.5 * smooth(d.w * 0.95, d.w * 1.15, off) * (1 - smooth(d.w * 1.2, d.w * 1.7, off));
  }
  return { r, ao };
}

/** In the way in from the cave (its mouth cut through the wall). */
export const inTunnel = (x: number, z: number): boolean => {
  if (z <= TUNNEL.z0) return false;
  if (z < 33) return Math.abs(x) < (z > 30.5 ? 3.7 : TUNNEL.w + 0.6);
  const { s, d } = WAY_IN.nearest(x, z);
  return d < s.w + 0.4;
};
/** How far in from its mouth he is, metres along it (0 outside). */
export const upTunnel = (x: number, y: number, z: number): number => (y < 8 && z > 32.4 && inTunnel(x, z) ? (WAY_IN.samples.length - 1 - WAY_IN.nearest(x, z).i) * STEP : 0);

// ================================================================ the ledges

export interface Ledge {
  a0: number;
  a1: number;
  /** How near the middle it comes. */
  r: number;
  y: number;
  /** Built out from the wall as far down as here (below the floor: all the way). */
  under: number;
  /** How far round (degrees) its ends take to run back into the wall. */
  taper: number;
  seed: number;
}
export const LEDGES: Ledge[] = [
  { a0: 6, a1: 54, r: 21.5, y: 17, under: -9, taper: 8, seed: 11 },
  { a0: 303, a1: 350, r: 20.5, y: 35, under: 21, taper: 7, seed: 23 },
  { a0: 295, a1: 308, r: 24.5, y: 36.15, under: 24, taper: 4, seed: 37 },
  { a0: 254, a1: 302, r: 22.5, y: 37.3, under: 24, taper: 7, seed: 41 },
  { a0: 160, a1: 200, r: 21.6, y: 57, under: 43, taper: 7, seed: 47 },
  { a0: 206, a1: 250, r: 21.5, y: 79, under: 66, taper: 7, seed: 53 },
  { a0: 140, a1: 186, r: 21.8, y: 90, under: 77, taper: 7, seed: 67 },
  { a0: 1, a1: 60, r: 20.5, y: 94, under: 84, taper: 8, seed: 71 }
];

/** The ledge's edge at `deg`, its broad line: how near the middle; past its ends, nowhere. */
export function ledgeMean(l: Ledge, deg: number): number {
  const t = Math.min(deg - l.a0, l.a1 - deg);
  if (t <= 0) return Infinity;
  const e = 1 - Math.min(1, t / l.taper);
  return l.r + fbm(deg * 0.13 + l.seed, 2.2) * 2.6 + e * e * (35.5 - l.r);
}
/** How far down it goes there: thick where it's rooted, worn away to nothing much toward its ends, and ragged all along. */
export function ledgeLow(l: Ledge, deg: number): number {
  if (l.under <= 0) return -1.2;
  const t = Math.min(deg - l.a0, l.a1 - deg);
  const k = 0.3 + 0.7 * smooth(0, (l.a1 - l.a0) * 0.42, t + fbm(deg * 0.21 + l.seed, 8.1, 2) * 5);
  return l.y - (l.y - l.under) * Math.min(1, k * (0.84 + 0.42 * ridged(deg * 0.085 + l.seed, 3.3)));
}
/** One that hangs: sheer for this far under its lip, then back in under itself, course by course, to the wall. */
const SHEER = 2.4;
const BACK = 13.5;
const BOW = 1.2;
/** ...as the rock is at height `y` on its face (1 out: standing out over the drop). */
export function ledgeFace(l: Ledge, deg: number, y: number, q = bedQ(deg, y)): { r: number; ao: number } {
  const k = relief(deg, y, q, l.seed);
  const down = l.y - y;
  // Near its mean line up at the lip (that's walked on), broken further down
  const deep = smooth(0.6, 4, down);
  let r = ledgeMean(l, deg) - k.out * (0.22 + 0.62 * deep) - 0.25;
  // (ribs of it standing down out of the underside, and the hollows between)
  if (l.under > 0) {
    const w = deg * D2R * RING * 0.13 + l.seed;
    r += (0.55 - ridged(w + y * 0.02, 1.7 + y * 0.03)) * 3.4 * smooth(0.8, 5, down);
    r += Math.pow(Math.max(0, down - SHEER) / (l.y - ledgeLow(l, deg) - SHEER), BOW) * BACK;
  }
  else r += 0.8 * smooth(0.6, 3, down) - 1.8 * smooth(l.y * 0.55, l.y, down);
  return { r, ao: k.ao };
}
/** The underside of it at (deg, r): how high (nowhere: nothing over that). */
function ledgeUnder(l: Ledge, deg: number, r: number): number {
  const x = (r - ledgeMean(l, deg) + 0.3) / BACK;
  return x <= 0 || x > 1 ? Infinity : l.y - SHEER - (l.y - ledgeLow(l, deg) - SHEER) * Math.pow(x, 1 / BOW);
}
/** Its top there. */
export function ledgeTop(l: Ledge, x: number, z: number): number {
  const rad = Math.hypot(x, z);
  return l.y + fbm(x * 0.28 + l.seed, z * 0.28) * 0.34 + fbm(x * 0.9, z * 0.9 + l.seed, 2) * 0.09 + smooth(28.5, 34, rad) * 0.9;
}

// ================================================================ the roof, and the surface

/** Along the broken edge of the roof, and out from it toward the open side. */
export const edgeS = (x: number, z: number): number => -x * OZ + z * OX;
export const edgeD = (x: number, z: number): number => x * OX + z * OZ;
export const edgeAt = (s: number, d: number, y = 0): THREE.Vector3 => new THREE.Vector3(d * OX - s * OZ, y, d * OZ + s * OX);
/** Where the roof stops, `s` along: ragged, a tongue of it left here and there. */
export function roofEdge(s: number): number {
  return 4.2 + fbm(s * 0.09 + 3, 1.5) * 6 + fbm(s * 0.5, 7, 3) * 2.2 + 2.4 * smooth(0.6, 0.95, ridged(s * 0.07 + 5, 2)) - 6 * smooth(11, 18, s);
}
/** Under the roof at (x, z). */
export const roofed = (x: number, z: number): boolean => edgeD(x, z) < roofEdge(edgeS(x, z));
/** Its underside. */
export function roofUnder(s: number, d: number): { y: number; ao: number } {
  const k = ridged(s * 0.075 + 7, d * 0.075 + 4);
  const f = fbm(s * 0.3, d * 0.3, 3);
  const e = smooth(-9, 0, d - roofEdge(s));
  return { y: ROOF + 1.6 - k * 2.6 + f * 0.7 - 1.6 * (1 - smooth(-30, -8, d)) + e * 2.4, ao: 0.45 + k * 0.6 + f * 0.3 };
}
export const roofOverAt = (x: number, z: number): number => (roofed(x, z) ? roofUnder(edgeS(x, z), edgeD(x, z)).y : Infinity);

/** The hole in the roof the mat of roots stops up; the flesh far under it that only opens in the light. */
export const SHY = polar(176, 20.2, 98.6);
export const HOLE = SHY.clone().addScaledVector(SUN, (ROOF + 2.6 - SHY.y) / SUN.y);
export const HOLE_R = 2.1;
/** How far off the hole's line (it's bored through slantwise, the way the light comes) a point is. */
export function offHole(p: THREE.Vector3): number {
  const v = p.clone().sub(HOLE);
  return v.addScaledVector(SUN, -v.dot(SUN)).length();
}

/** Which way down the light goes; how much of the moon gets to a place, in at the open mouth (0..1, soft at the edge of it). */
export function moonAt(p: THREE.Vector3): number {
  if (p.y > TOP + 0.5) return gateShade(p) ? 0 : 1;
  let k = 1;
  for (const h of [ROOF, TOP - 0.4]) {
    if (p.y > h) continue;
    const t = (h - p.y) / SUN.y;
    const x = p.x + SUN.x * t;
    const z = p.z + SUN.z * t;
    k = Math.min(k, smooth(-0.7, 1.3, edgeD(x, z) - roofEdge(edgeS(x, z))), smooth(1.2, -0.8, Math.hypot(x, z) - wallMean(angleOf(x, z), h)));
    if (k <= 0) return 0;
  }
  return k * way(p);
}
/** ...and in at the hole, once there is one. */
export function holeAt(p: THREE.Vector3): number {
  if (p.y > HOLE.y) return 0;
  const k = 1 - smooth(HOLE_R - 0.9, HOLE_R + 0.45, offHole(p));
  return k <= 0 ? 0 : k * way(p);
}
/** What there is in the way of it, up to the roof: ledges, the wall. */
function way(p: THREE.Vector3): number {
  let k = 1;
  for (const l of LEDGES) {
    for (const down of [0, 2.2, 5]) {
      const h = l.y - down;
      if (h < p.y + 0.8) break;
      const t = (h - p.y) / SUN.y;
      const x = p.x + SUN.x * t;
      const z = p.z + SUN.z * t;
      const a = angleOf(x, z);
      if (a <= l.a0 || a >= l.a1) continue;
      k *= 1 - smooth(-0.5, 0.9, Math.hypot(x, z) - ledgeMean(l, a) - Math.max(0, down - 2.4) * 1.1);
    }
    if (k < 0.01) return 0;
  }
  for (let h = p.y + 4; h < ROOF; h += 9) {
    const t = (h - p.y) / SUN.y;
    const x = p.x + SUN.x * t;
    const z = p.z + SUN.z * t;
    if (Math.hypot(x, z) > wallMean(angleOf(x, z), h) + 0.8) return 0;
  }
  return k;
}

/** The way home: its shed (its middle, half its length along x and its width along z, the level it's built at), its door toward the hole. */
export const GATE = { x: 78, z: 15, hx: 8, hz: 6.5, y: TOP + 1.3 };
/** The trail out to it from the rim. */
export const TRAIL: [number, number][] = [[33, 7], [42, 5.6], [52, 7.4], [60, 11.6], [66.5, 15], [78, 15]];
const LANE = 3.6;
/** The nearest of the trail's middle to (x, z), and how far off it is. */
export function trailAt(x: number, z: number): { d: number; x: number; z: number } {
  let d = Infinity;
  let bx = 0;
  let bz = 0;
  for (let i = 0; i + 1 < TRAIL.length; i++) {
    const [ax, az] = TRAIL[i];
    const ex = TRAIL[i + 1][0] - ax;
    const ez = TRAIL[i + 1][1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    const q = Math.hypot(ax + ex * t - x, az + ez * t - z);
    if (q >= d) continue;
    d = q;
    bx = ax + ex * t;
    bz = az + ez * t;
  }
  return { d, x: bx, z: bz };
}
/** How far (x, z) is outside the shed's walls (less than 0: in it). */
export const offGate = (x: number, z: number): number => Math.max(Math.abs(x - GATE.x) - GATE.hx, Math.abs(z - GATE.z) - GATE.hz);
/** The dais its ring stands on: how far in from the shed's middle, how big, how high; the floor's height. */
export const DAIS = { x: 3.7, r: 2.35, h: 0.34, floor: 0.12 };
/** What's been built there to stand on, over the ground's own level: the apron, the floor, the ramp and the dais. */
export function gateFloor(x: number, z: number): number {
  const lx = x - GATE.x;
  const lz = z - GATE.z;
  if (Math.abs(lz) > GATE.hz || lx > GATE.hx || lx < -10.4) return 0;
  if (lx < -8.9) return Math.abs(lz) < 2.2 ? DAIS.floor * ((lx + 10.4) / 1.5) : 0;
  const foot = DAIS.x - DAIS.r + 0.12;
  let up = Math.hypot(lx - DAIS.x, lz) < DAIS.r ? 1 : 0;
  if (Math.abs(lz) < 1.25 && lx > foot - 1.5 && lx < DAIS.x) up = Math.max(up, Math.min(1, (lx - foot + 1.5) / 1.5));
  return DAIS.floor + DAIS.h * up;
}
/** Under its arched roof: how high that is, `lz` off its middle. */
export const archY = (lz: number, a = 6.1, b = 4.1): number => 1.5 + b * Math.sqrt(Math.max(0, 1 - (lz / a) ** 2));

/** The surface: over the rim and off across it, broken higher the further it goes; a cutting through that for the trail, and a level place to build on. */
export function surfaceY(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const far = smooth(34, 62, r);
  const y = TOP + fbm(x * 0.08, z * 0.08) * (0.8 + far * 3.4) + fbm(x * 0.35, z * 0.35, 2) * 0.2 + far * far * 3 - 0.7 * (1 - smooth(0, 3.5, r - 26.5)) + smooth(60, 78, r) * 9 + (r > 56 ? (ridged(x * 0.06 + 7, z * 0.06 + 2) - 0.45) * 5 * smooth(56, 76, r) : 0);
  if (x < 34 || z < -16 || z > 46) return y;
  const pad = offGate(x, z);
  const k = (1 - smooth(0, 10, Math.min(trailAt(x, z).d - LANE, pad - 4))) * smooth(35, 54, r);
  if (k <= 0) return y;
  return y + (GATE.y + (pad > 0.4 ? fbm(x * 0.35, z * 0.35, 2) * 0.14 : 0) - y) * k;
}
/** Does the shed stand between (x, y, z) and the moon. */
export function gateShade(p: THREE.Vector3): boolean {
  if (p.x < GATE.x - 16 || p.x > GATE.x + 10 || p.y > GATE.y + 5.8) return false;
  for (let h = Math.max(0.3, p.y - GATE.y + 0.1); h < 5.6; h += 0.7) {
    const t = (GATE.y + h - p.y) / SUN.y;
    const lz = p.z + SUN.z * t - GATE.z;
    if (Math.abs(p.x + SUN.x * t - GATE.x) < GATE.hx + 0.2 && Math.abs(lz) < 6.3 && h < archY(lz) + 0.2) return true;
  }
  return false;
}
/** Is there surface at (x, z) (not the open mouth of it, nor the hole). */
export function onSurface(x: number, z: number): boolean {
  const a = angleOf(x, z);
  const r = Math.hypot(x, z);
  if (r > wallFace(a, TOP - 0.6).r - 0.15) return true;
  return roofed(x, z) && Math.hypot(x - HOLE.x, z - HOLE.z) > HOLE_R + 0.2;
}

// ================================================================ what's asked every frame

/** The height he's at: which of what's over and under each other at a place is meant. */
export const REF = { y: 0 };

export function floorY(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (inTunnel(x, z) && r > 27) {
    const y = fbm(x * 0.5, z * 0.5) * 0.12;
    return z < 33.2 ? y : THREE.MathUtils.lerp(y, WAY_IN.floor(x, z), smooth(33.2, 34.6, z));
  }
  const d = Math.hypot(x - POOL.x, z - POOL.z) + fbm(x * 0.2, z * 0.2) * 2.4;
  const pool = 1 - smooth(POOL.r * 0.45, POOL.r, d);
  // Broken rock heaped up against the foot of the walls, but clear in front of the way in
  const heap = smooth(23, 31, r) * (1 - smooth(6, 3.4, Math.abs(x)) * (z > 0 ? 1 : 0));
  return fbm(x * 0.11, z * 0.11) * 0.5 + fbm(x * 0.5, z * 0.5, 2) * 0.14 + 0.12 - pool * 0.95 + heap * (0.6 + ridged(x * 0.16, z * 0.16) * 1.1);
}

/** What there is to stand on at (x, z), for something at height REF.y. */
export function sinkGround(x: number, z: number): number {
  const ref = REF.y;
  if (ref > TOP - 5 && onSurface(x, z)) {
    const s = surfaceY(x, z) + (x > GATE.x - 10.5 ? gateFloor(x, z) : 0);
    if (s < ref + 3.4) return s;
  }
  let y = floorY(x, z);
  const deg = angleOf(x, z);
  const r = Math.hypot(x, z);
  for (const l of LEDGES) {
    if (deg <= l.a0 || deg >= l.a1 || r < l.r - 3.5) continue;
    if (l.under > 0 && ref < l.y - 2.2) continue;
    // (its face at the height he's at: rock lower down stands out further, or falls back)
    const at = Math.min(l.y, Math.max(l.y - 6, ref + 0.9));
    if (r < ledgeFace(l, deg, at).r + 0.12) continue;
    const t = ledgeTop(l, x, z);
    if (t > y) y = t;
  }
  return y;
}
/** Rock over his head at (x, z). */
export function sinkCeiling(x: number, z: number): number {
  const deg = angleOf(x, z);
  const r = Math.hypot(x, z);
  let c = REF.y < TOP - 2 ? roofOverAt(x, z) - 0.15 : Infinity;
  if (c < Infinity && Math.hypot(x - HOLE.x, z - HOLE.z) < HOLE_R) c = Infinity;
  for (const l of LEDGES) {
    if (l.under < 0 || REF.y > l.y - SHEER || deg <= l.a0 || deg >= l.a1) continue;
    const u = ledgeUnder(l, deg, r);
    if (REF.y < u) c = Math.min(c, u + 0.1);
  }
  if (REF.y > TOP - 2 && offGate(x, z) < 0) c = Math.min(c, GATE.y + archY(z - GATE.z) - 0.25);
  if (inTunnel(x, z) && r > 33 && REF.y < 8) c = Math.min(c, WAY_IN.arch(x, z) - 0.7);
  return c;
}

/** Kept in off the walls, `r` clear of them: true if he had to be. */
export function sinkConfine(p: THREE.Vector3, r: number): boolean {
  if (p.y > TOP - 3.5) {
    // Up top: so far from the hole any way but the trail's, and along that to the shed (whose own walls stop him)
    const d = Math.hypot(p.x, p.z);
    if (d < 58 || offGate(p.x, p.z) < 0) return false;
    const q = trailAt(p.x, p.z);
    const w = LANE + 0.6;
    if (q.d <= w) return false;
    if (d - 58 < q.d - w) {
      p.x *= 58 / d;
      p.z *= 58 / d;
    } else {
      p.x = q.x + ((p.x - q.x) * w) / q.d;
      p.z = q.z + ((p.z - q.z) * w) / q.d;
    }
    return true;
  }
  const deg = angleOf(p.x, p.z);
  const d = Math.hypot(p.x, p.z);
  if (d < 18) return false;
  if (p.y < 5 && inTunnel(p.x, p.z)) {
    if (p.z < 32) return false; // (at its mouth, and out in the open)
    let moved = WAY_IN.confine(p, r);
    // The far end of it's under the roof of it
    if (WAY_IN.nearest(p.x, p.z).i < SEALED) {
      const s = WAY_IN.samples[SEALED];
      const back = (p.x - s.p.x) * s.t.x + (p.z - s.p.z) * s.t.z;
      if (back < 0) {
        p.x -= s.t.x * back;
        p.z -= s.t.z * back;
        moved = true;
      }
    }
    return moved;
  }
  let lim = Infinity;
  for (const h of [0.35, 1, 1.75]) lim = Math.min(lim, wallFace(deg, p.y + h).r);
  // The face of a ledge, and in under it (not in reach of the top of it: he can get up over that)
  for (const l of LEDGES) {
    if (l.under < 0 || deg <= l.a0 || deg >= l.a1 || p.y > l.y - 1.3 || p.y + 1.75 < l.under) continue;
    for (const h of [0.35, 1, 1.75]) if (p.y + h > l.under && p.y + h < l.y - 0.1) lim = Math.min(lim, ledgeFace(l, deg, p.y + h).r);
  }
  lim -= r;
  if (d <= lim) return false;
  p.x *= lim / d;
  p.z *= lim / d;
  return true;
}

/** Which way the ground lies. */
export function sinkNormal(x: number, _y: number, z: number): THREE.Vector3 {
  const e = 0.3;
  return new THREE.Vector3(sinkGround(x - e, z) - sinkGround(x + e, z), 2 * e, sinkGround(x, z - e) - sinkGround(x, z + e)).normalize();
}
