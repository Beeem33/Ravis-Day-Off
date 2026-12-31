import * as THREE from 'three';
import { fbm } from './Level16Builder';

/**
 * CavePassage — the shape of a passage through the rock: a curve, and how
 * wide and high it is along it. The ground, the walls (for the player and
 * the hounds and every shot) and the roof are worked out from the nearest
 * point on the curve: no boxes, no heightfield to sample. The cave's one, and
 * so is the bit of it that comes out into the sinkhole, so they're the same
 * rock on both sides of the join.
 */
export interface Sample {
  p: THREE.Vector3;
  t: THREE.Vector3;
  w: number;
  h: number;
}
export interface PassageShape {
  path: [number, number, number][];
  /** Where it opens out: a chamber's middle (z) and how wide and high. */
  chambers?: { z: number; w: number; h: number }[];
  /** Where it closes in: a squeeze's middle (z), its half-length, and how narrow and low it gets there. */
  squeezes?: { z: number; len: number; w: number; h: number }[];
  /** Its last few metres, spread out to this. */
  mouth?: { len: number; w: number; h: number };
}
export const STEP = 0.5;
const NONE: number[] = [];
const cell = (i: number, j: number): number => (i + 1000) * 4000 + j + 1000;

export class Passage {
  readonly samples: Sample[] = [];
  /** Its samples by 4 m cell, for finding the nearest quickly. */
  private grid = new Map<number, number[]>();

  constructor(o: PassageShape) {
    const curve = new THREE.CatmullRomCurve3(o.path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const len = curve.getLength();
    const n = Math.ceil(len / STEP);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u).setY(0).normalize();
      let w = 3.7 + fbm(i * 0.03, 3) * 0.8;
      let h = 4.4 + fbm(i * 0.025, 9) * 0.8;
      for (const c of o.chambers ?? []) {
        const k = Math.max(0, 1 - Math.abs(p.z - c.z) / 11);
        const s = k * k * (3 - 2 * k);
        w = Math.max(w, w + (c.w - w) * s);
        h = Math.max(h, h + (c.h - h) * s);
      }
      for (const q of o.squeezes ?? []) {
        const k = Math.max(0, 1 - Math.max(0, Math.abs(p.z - q.z) - q.len * 0.5) / (q.len * 0.6));
        const s = k * k * (3 - 2 * k);
        w = Math.min(w, w + (q.w - w) * s);
        h = Math.min(h, h + (q.h - h) * s);
      }
      if (o.mouth) {
        const m = THREE.MathUtils.smoothstep(u * len, len - o.mouth.len, len);
        w += (o.mouth.w - w) * m;
        h += (o.mouth.h - h) * m;
      }
      this.samples.push({ p, t, w, h });
    }
    this.samples.forEach((s, i) => {
      const k = cell(Math.floor(s.p.x / 4), Math.floor(s.p.z / 4));
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(i);
    });
  }

  /** The nearest point on its middle (horizontally), and how far off it (x, z) is. */
  nearest(x: number, z: number): { s: Sample; d: number; i: number } {
    const cx = Math.floor(x / 4);
    const cz = Math.floor(z / 4);
    let best = -1;
    let bd = Infinity;
    for (let r = 1; r <= 4 && best < 0; r++)
      for (let i = cx - r; i <= cx + r; i++)
        for (let j = cz - r; j <= cz + r; j++)
          for (const k of this.grid.get(cell(i, j)) ?? NONE) {
            const s = this.samples[k];
            const d = (s.p.x - x) ** 2 + (s.p.z - z) ** 2;
            if (d < bd) {
              bd = d;
              best = k;
            }
          }
    if (best < 0) return { s: this.samples[0], d: 999, i: 0 };
    return { s: this.samples[best], d: Math.sqrt(bd), i: best };
  }

  /** The floor's height at (x, z) as if it ran on under the walls (no step up the rock). */
  floor(x: number, z: number): number {
    return this.nearest(x, z).s.p.y + fbm(x * 0.35, z * 0.35) * 0.08;
  }

  /** How far (x, z) is off its middle, and its half-width there. */
  offAxis(x: number, z: number): { d: number; w: number; cx: number; cz: number } {
    const { s, d } = this.nearest(x, z);
    return { d, w: s.w, cx: s.p.x, cz: s.p.z };
  }

  /** The roof's middle near (x, z) (its smooth outline; the rock itself bulges about it). */
  roof(x: number, z: number): number {
    const { s } = this.nearest(x, z);
    return s.p.y + s.h;
  }
  /** ...and the arch of it right over (x, z), coming down to the walls. */
  arch(x: number, z: number): number {
    const { s, d } = this.nearest(x, z);
    const k = Math.min(1, d / s.w);
    return s.p.y + s.h * (0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - Math.pow(k, 2 / 0.7))));
  }

  /** The floor at (x, z); up the wall, somewhere he can't stand. */
  ground(x: number, z: number): number {
    const { s, d } = this.nearest(x, z);
    const f = s.p.y + fbm(x * 0.35, z * 0.35) * 0.08;
    return d < s.w * 0.7 ? f : f + 12;
  }

  /** Inside the rock: past the wall at that height, or above the roof. */
  solid(x: number, y: number, z: number): boolean {
    const { s, d } = this.nearest(x, z);
    const yy = y - (s.p.y + s.h * 0.45);
    if (yy > s.h * 0.55 - 0.1) return true;
    const half = s.w * Math.pow(Math.sqrt(Math.max(0, 1 - (yy / (s.h * 0.55)) ** 2)), 0.7);
    return d > Math.max(half, s.w * 0.68) - 0.05;
  }

  /** Which way the rock faces at a point on it: the floor up, a wall in toward the middle, the roof down. */
  normal(x: number, y: number, z: number): THREE.Vector3 {
    const { s, d } = this.nearest(x, z);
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

  /** Kept inside the walls (`r` his own radius): true if he had to be moved. */
  confine(p: THREE.Vector3, r: number): boolean {
    const { s, d } = this.nearest(p.x, p.z);
    const max = s.w * 0.66 - r;
    if (d <= max) return false;
    const k = max / d;
    p.x = s.p.x + (p.x - s.p.x) * k;
    p.z = s.p.z + (p.z - s.p.z) * k;
    return true;
  }

  /** A point on the floor at sample i, `off` half-widths to one side. */
  floorAt(i: number, off: number): THREE.Vector3 {
    const s = this.samples[THREE.MathUtils.clamp(i, 0, this.samples.length - 1)];
    const x = s.p.x - s.t.z * off * s.w;
    const z = s.p.z + s.t.x * off * s.w;
    return new THREE.Vector3(x, this.floor(x, z), z);
  }

  /** A point on the wall at sample i, `side` ±1, `up` metres off the floor, pushed `into` the rock. */
  wallPoint(i: number, side: number, up: number, into = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
    const s = this.samples[Math.min(this.samples.length - 1, Math.max(0, i))];
    const sd = new THREE.Vector3(-s.t.z, 0, s.t.x).multiplyScalar(side);
    const yy = up - s.h * 0.45;
    const half = s.w * Math.pow(Math.sqrt(Math.max(0, 1 - (yy / (s.h * 0.55)) ** 2)), 0.7);
    const p = s.p.clone().addScaledVector(sd, Math.max(half, s.w * 0.68) + into);
    p.y += up;
    return { p, n: sd.clone().negate() };
  }
}

/**
 * The rock over every point of the passage, as drawn: the lowest of its
 * triangles over (x, z) that's clear of the floor there — the roof, the
 * arch of the walls coming in toward it, every fold and hanging lump of it.
 * Worked out once, on a 0.2 m grid. Infinity where there's none.
 */
export function roofMap(way: Passage, tri: { pos: Float32Array; idx: Uint32Array }): (x: number, z: number) => number {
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
        if (Number.isNaN(f)) f = floor[k] = way.floor(x, z);
        // The floor itself (and anything lying low on it) isn't over his head
        if (y > f + 0.6) roof[k] = y;
      }
    }
  }
  return (x: number, z: number): number => {
    const i = Math.round((x - x0) / C);
    const j = Math.round((z - z0) / C);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return Infinity;
    return roof[i * nz + j];
  };
}
