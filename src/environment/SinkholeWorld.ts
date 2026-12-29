import * as THREE from 'three';
import { fbm, ridged } from './Level16Builder';
import { crag } from './AlienCrag';

/**
 * SinkholeWorld — the shape of the great sinkhole (the test level past the
 * cave): a shaft of rock near seventy metres deep, more than half roofed over
 * at the top, ledges round its walls one above another, a pool in its floor.
 * Everything's worked out by asking here — the rock that's drawn, what he
 * stands on and is stopped by, where the creatures walk — so it all agrees.
 *
 * Round the shaft, an angle in degrees (0 is +x, 90 is +z, where he comes in
 * from the cave). The way up goes back from 90 through 0 and round.
 */

/** The surface; the roof's underside. */
export const TOP = 68;
export const ROOF = 62;
export const POOL = { x: 3, z: -13, r: 10.5, y: -0.16 };
/** The way in from the cave: along +z, out through the wall. */
export const TUNNEL = { w: 2.5, h: 4.4, z0: 27, z1: 54 };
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
  { a: 27, y: 11.8, w: 2.3, deep: 5 },
  { a: 271, y: 25.0, w: 1.9, deep: 4.5 },
  { a: 160, y: 47.9, w: 2.4, deep: 5 },
  // (out of reach: only eyes in them)
  { a: 340, y: 30.5, w: 1.4, deep: 3 },
  { a: 232, y: 12, w: 1.8, deep: 3 },
  { a: 120, y: 24, w: 1.5, deep: 3 },
  { a: 66, y: 31, w: 1.6, deep: 3 },
  { a: 290, y: 41, w: 1.5, deep: 3 },
  { a: 205, y: 56, w: 1.3, deep: 2.5 }
];

const RING = 32;
/** The rock's own relief at `deg` round the shaft and `y` up it (AlienCrag's), joined up with itself where it comes round. */
function ring(deg: number, y: number, seed = 0): { out: number; ao: number } {
  const u = deg * D2R * RING + seed;
  const c = crag(u, y);
  const w = smooth(346, 360, deg);
  if (w <= 0) return { out: c.out, ao: c.ao };
  const { out, ao } = c;
  const d = crag(u - Math.PI * 2 * RING, y);
  return { out: out + (d.out - out) * w, ao: ao + (d.ao - ao) * w };
}
/** Beds of harder rock standing out of the wall one over another, each undercut: how far out at `y`. */
function beds(deg: number, y: number): number {
  const c = Math.cos(deg * D2R);
  const s = Math.sin(deg * D2R);
  const q = (y + fbm(c * 3.1 + 9, s * 3.1) * 5) / 6.4;
  const f = q - Math.floor(q);
  const k = 0.55 + 0.45 * Math.sin(Math.floor(q) * 2.7 + deg * 0.05);
  // (out further and further toward the top of each, then sheer back in)
  return (f < 0.86 ? f / 0.86 : 1 - (f - 0.86) / 0.14) * 1.5 * k - 0.6;
}

/** The shaft's radius, its broad shape only: a bell, wider in the middle, drawing in under the surface. */
export function wallMean(deg: number, y: number): number {
  const c = Math.cos(deg * D2R);
  const s = Math.sin(deg * D2R);
  return 32.6 + 2.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, y / 52))) - 5.4 * smooth(46, 64, y) + fbm(c * 1.7 + 5, s * 1.7) * 3.2;
}

/** The rock's face: how far from the middle at `deg`, `y`, as drawn; and the light that gets to it. */
export function wallFace(deg: number, y: number): { r: number; ao: number } {
  const k = ring(deg, y);
  const amp = 0.3 + 0.7 * smooth(0.5, 5, y);
  let r = wallMean(deg, y) - k.out * amp - beds(deg, y) * smooth(2, 7, y) * (1 - smooth(60, 66, y));
  let ao = k.ao;
  for (const d of DENS) {
    let da = Math.abs(deg - d.a);
    if (da > 180) da = 360 - da;
    if (da > 12 || Math.abs(y - d.y) > d.w * 2) continue;
    const off = Math.hypot(da * D2R * RING, (y - d.y) * 1.05) + fbm(da * 0.9 + d.a, y * 0.8) * 0.5;
    const g = 1 - smooth(d.w * 0.72, d.w * 1.08, off);
    r += (Math.max(r, wallMean(deg, y) + d.deep) - r) * g;
    ao *= 1 - 0.94 * g;
    // (its lip, standing proud)
    r -= 0.5 * smooth(d.w * 0.95, d.w * 1.15, off) * (1 - smooth(d.w * 1.2, d.w * 1.7, off));
  }
  return { r, ao };
}

/** In the way in from the cave (its mouth cut through the wall). */
export const inTunnel = (x: number, z: number): boolean => z > TUNNEL.z0 && Math.abs(x) < TUNNEL.w + 0.6;

// ================================================================ the ledges

export interface Ledge {
  a0: number;
  a1: number;
  /** How near the middle it comes. */
  r: number;
  y: number;
  /** Solid down to here (below the floor: all the way). */
  under: number;
  /** How far round (degrees) its ends take to run back into the wall. */
  taper: number;
  seed: number;
}
export const LEDGES: Ledge[] = [
  { a0: 6, a1: 54, r: 21.5, y: 10.2, under: -9, taper: 8, seed: 11 },
  { a0: 303, a1: 350, r: 20.5, y: 21, under: -9, taper: 7, seed: 23 },
  { a0: 295, a1: 308, r: 24.5, y: 22.15, under: -9, taper: 4, seed: 37 },
  { a0: 254, a1: 302, r: 22.5, y: 23.3, under: -9, taper: 7, seed: 41 },
  { a0: 206, a1: 250, r: 21.5, y: 35, under: -9, taper: 7, seed: 53 },
  { a0: 140, a1: 186, r: 21.8, y: 46, under: -9, taper: 7, seed: 67 },
  { a0: 1, a1: 60, r: 20.5, y: 50, under: 44.6, taper: 8, seed: 71 }
];

/** The ledge's edge at `deg`, its broad line: how near the middle; past its ends, nowhere. */
export function ledgeMean(l: Ledge, deg: number): number {
  const t = Math.min(deg - l.a0, l.a1 - deg);
  if (t <= 0) return Infinity;
  const e = 1 - Math.min(1, t / l.taper);
  return l.r + fbm(deg * 0.13 + l.seed, 2.2) * 2.6 + e * e * (35.5 - l.r);
}
/** ...as the rock is at height `y` on its face (1 out: standing out over the drop). */
export function ledgeFace(l: Ledge, deg: number, y: number): { r: number; ao: number } {
  const k = crag(deg * D2R * 26 + l.seed * 31, y);
  const down = l.y - y;
  // Near its mean line up at the lip (that's walked on), broken further down, and drawing back under
  const amp = 0.28 + 0.6 * smooth(0.6, 4, down);
  let r = ledgeMean(l, deg) - k.out * amp - 0.25;
  if (l.under > 0) r += Math.pow(Math.max(0, down) / (l.y - l.under), 2) * 9;
  else r += 0.8 * smooth(0.6, 3, down) - 1.6 * smooth(l.y * 0.55, l.y, down);
  return { r, ao: k.ao };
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
  const k = crag(s * 0.8 + 700, d * 0.8 + 40);
  const e = smooth(-9, 0, d - roofEdge(s));
  return { y: ROOF + 0.8 - k.out * 0.9 - 1.6 * (1 - smooth(-30, -8, d)) + e * 2.4, ao: k.ao };
}
export const roofOverAt = (x: number, z: number): number => (roofed(x, z) ? roofUnder(edgeS(x, z), edgeD(x, z)).y : Infinity);

/** The hole in the roof the mat of roots stops up; the flesh far under it that only opens in the light. */
export const SHY = polar(176, 20.2, 54.6);
export const HOLE = SHY.clone().addScaledVector(SUN, (ROOF + 2.6 - SHY.y) / SUN.y);
export const HOLE_R = 2.1;
/** How far off the hole's line (it's bored through slantwise, the way the light comes) a point is. */
export function offHole(p: THREE.Vector3): number {
  const v = p.clone().sub(HOLE);
  return v.addScaledVector(SUN, -v.dot(SUN)).length();
}

/** The surface: over the rim and off across it. */
export function surfaceY(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const far = smooth(34, 62, r);
  return TOP + fbm(x * 0.08, z * 0.08) * (0.8 + far * 3.4) + fbm(x * 0.35, z * 0.35, 2) * 0.2 + far * far * 3 - 0.7 * (1 - smooth(0, 3.5, r - 26.5)) + smooth(60, 78, r) * 9;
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
  if (inTunnel(x, z) && r > 27) return fbm(x * 0.5, z * 0.5) * 0.12;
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
    const s = surfaceY(x, z);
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
  for (const l of LEDGES) if (l.under > 0 && REF.y < l.under && deg > l.a0 && deg < l.a1 && r > ledgeFace(l, deg, l.under + 0.4).r) c = Math.min(c, l.under + 0.1);
  if (inTunnel(x, z) && r > 31 && REF.y < 8) c = Math.min(c, TUNNEL.h - 0.35);
  return c;
}

/** Kept in off the walls, `r` clear of them: true if he had to be. */
export function sinkConfine(p: THREE.Vector3, r: number): boolean {
  if (p.y > TOP - 3.5) {
    const d = Math.hypot(p.x, p.z);
    if (d < 58) return false;
    p.x *= 58 / d;
    p.z *= 58 / d;
    return true;
  }
  const deg = angleOf(p.x, p.z);
  const d = Math.hypot(p.x, p.z);
  if (d < 20) return false;
  if (inTunnel(p.x, p.z) && p.y < 4 && p.z > 0) {
    if (d < 30.5 && Math.abs(p.x) > TUNNEL.w - r) {
      /* (at its mouth: the wall's own business) */
    } else {
      const was = p.x;
      p.x = THREE.MathUtils.clamp(p.x, -(TUNNEL.w - r), TUNNEL.w - r);
      const z = p.z;
      p.z = Math.min(p.z, TUNNEL.z1 - 5 - r);
      return p.x !== was || p.z !== z;
    }
  }
  let lim = Infinity;
  for (const h of [0.35, 1, 1.75]) lim = Math.min(lim, wallFace(deg, p.y + h).r);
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
