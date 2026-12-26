import * as THREE from 'three';
import type { Curl3, Grip, HandShape } from './RaviVisual';

/**
 * HandTrack — a hand (or a gun, or anything that's a row of numbers) taken
 * through a set of places at set times on one smooth line: it's never at a
 * corner, and only ever stops where it's told to, because it's got hold of
 * something there.
 */

export interface Key {
  t: number;
  v: number[];
  /** Come to rest here (it's touching something); otherwise straight on through. */
  stop?: boolean;
}

/** Where a row of numbers has got to: a cubic through the keys, level at the stops and at both ends. */
export function along(keys: Key[], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0].t) return keys[0].v.slice();
  if (t >= keys[n - 1].t) return keys[n - 1].v.slice();
  let i = 0;
  while (t > keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const h = b.t - a.t;
  const u = (t - a.t) / h;
  const slope = (j: number, k: number): number => {
    const o = keys[j];
    if (o.stop || j === 0 || j === n - 1) return 0;
    const p = keys[j - 1];
    const q = keys[j + 1];
    // (weighted to the nearer side, so an uneven gap doesn't throw it past where it's going)
    const s0 = (o.v[k] - p.v[k]) / (o.t - p.t);
    const s1 = (q.v[k] - o.v[k]) / (q.t - o.t);
    return (s0 * (q.t - o.t) + s1 * (o.t - p.t)) / (q.t - p.t);
  };
  const u2 = u * u;
  const u3 = u2 * u;
  return a.v.map((x, k) => (2 * u3 - 3 * u2 + 1) * x + (u3 - 2 * u2 + u) * h * slope(i, k) + (3 * u2 - 2 * u3) * b.v[k] + (u3 - u2) * h * slope(i + 1, k));
}

export function gripKey(t: number, g: Grip, stop = false): Key {
  const s = g.shape;
  return {
    t,
    stop,
    v: [...g.wrist.toArray(), ...g.along.toArray(), ...g.palm.toArray(), ...g.toward.toArray(), ...s.fingers.flat(), ...s.thumb, s.spread ?? 0, ...(s.splay ?? [0, 0, 0, 0])]
  };
}

/** The grip part way along a set of gripKeys. */
export function gripAlong(keys: Key[], t: number): Grip {
  const v = along(keys, t);
  const v3 = (i: number): THREE.Vector3 => new THREE.Vector3(v[i], v[i + 1], v[i + 2]);
  const c = (i: number): Curl3 => [v[i], v[i + 1], v[i + 2]];
  const dir = v3(3).normalize();
  const palm = v3(6);
  palm.addScaledVector(dir, -palm.dot(dir)).normalize();
  const shape: HandShape = { fingers: [c(12), c(15), c(18), c(21)], thumb: c(24), spread: v[27], splay: [v[28], v[29], v[30], v[31]] };
  return { wrist: v3(0), along: dir, palm, toward: v3(9).normalize(), shape };
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const ease = (x: number): number => {
  const k = clamp01(x);
  return k * k * k * (k * (k * 6 - 15) + 10);
};
/** A knock at `t0`, ringing away: 0 before it, nothing left after about a third of a second. */
export const knock = (t: number, t0: number, hz = 7, die = 15): number => (t <= t0 ? 0 : Math.sin((t - t0) * hz * Math.PI * 2) * Math.exp(-(t - t0) * die));
