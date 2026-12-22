import * as THREE from 'three';
import { Kit, M, std } from './WorkstationProps';

/**
 * Trim — the joinery and the ceiling fittings of a plain office, worked out
 * from its wall boxes: skirting round the foot of every wall, the angle
 * where it meets the ceiling, casings and stops round the doorways, frames
 * and boards round the windows, switches by the doors and sockets along the
 * skirting. A level hands over the boxes it built its walls from and folds
 * what comes back into its dressing (one mesh per wall, so a shot only has
 * to try the ones it's near).
 */

export interface TrimLook {
  /** Ceiling height. */
  h: number;
  /** Colours: skirting, casing/frames, the ceiling angle. */
  skirting?: number;
  casing?: number;
  angle?: number;
  /** Which walls to leave alone (tiled ones, ones behind something). */
  skip?: (w: THREE.Box3) => boolean;
  /** Which doorways to leave without a casing: they've a frame of their own. */
  bare?: (x: number, z: number) => boolean;
}

/** Trim for the walls in `walls`: see above. */
export function trimWalls(walls: THREE.Box3[], look: TrimLook): THREE.Group {
  const g = new THREE.Group();
  const { h } = look;
  const skirt = std(look.skirting ?? 0x33363b, 0.6);
  const cap = std(new THREE.Color(look.skirting ?? 0x33363b).multiplyScalar(1.35).getHex(), 0.55);
  const wood = std(look.casing ?? 0xcfcabd, 0.55);
  const angle = std(look.angle ?? 0xd9d9d4, 0.6);
  const white = std(0xe9e8e2, 0.45);
  const dark = M.black();
  const S = new THREE.Vector3();
  const O = new THREE.Vector3();

  for (const w of walls) {
    w.getSize(S);
    w.getCenter(O);
    if (look.skip?.(w)) continue;
    const k = new Kit();
    const low = w.min.y < 0.02;
    const high = w.max.y > h - 0.05;
    // Which way it runs: along its longer side
    const alongX = S.x >= S.z;
    const L = alongX ? S.x : S.z;
    const D = alongX ? S.z : S.x;
    /** A box `l` long at `a` along the wall, `d` through it at `c` off its middle. */
    const bar = (mat: THREE.Material, a: number, y: number, c: number, l: number, hh: number, d: number): void => {
      if (alongX) k.box(l, hh, d, mat, O.x + a, y, O.z + c);
      else k.box(d, hh, l, mat, O.x + c, y, O.z + a);
    };

    if (low) {
      k.box(S.x + 0.026, 0.09, S.z + 0.026, skirt, O.x, 0.045, O.z);
      k.box(S.x + 0.014, 0.014, S.z + 0.014, cap, O.x, 0.096, O.z);
    }
    if (high) {
      k.box(S.x + 0.044, 0.012, S.z + 0.044, angle, O.x, h - 0.006, O.z);
      k.box(S.x + 0.008, 0.03, S.z + 0.008, angle, O.x, h - 0.02, O.z);
    }
    // Sockets along the long ones
    if (low && high && L > 2.6) {
      for (let a = -L / 2 + 1.1; a < L / 2 - 0.6; a += 4.2) {
        for (const s of [-1, 1]) {
          const f = s * (D / 2 + 0.004);
          bar(white, a, 0.3, f, 0.15, 0.09, 0.008);
          for (const e of [-0.035, 0.035]) {
            bar(dark, a + e, 0.312, f + s * 0.0045, 0.006, 0.014, 0.001);
            for (const q of [-0.011, 0.011]) bar(dark, a + e + q, 0.292, f + s * 0.0045, 0.009, 0.005, 0.001);
          }
        }
      }
    }

    // A header with nothing under it is a doorway; with a wall under it, a window
    if (!low && high && L > 0.5 && L < 6) {
      const under = walls.find((o) => o.min.y < 0.02 && o.max.y < w.min.y && Math.abs(o.min.x - w.min.x) + Math.abs(o.max.x - w.max.x) + Math.abs(o.min.z - w.min.z) + Math.abs(o.max.z - w.max.z) < 0.05);
      const foot = under ? under.max.y : 0;
      const top = w.min.y;
      if (!under && look.bare?.(O.x, O.z)) {
        g.add(k.build());
        continue;
      }
      const c = 0.075; // how wide the casing is
      for (const s of [-1, 1]) {
        const f = s * (D / 2 + 0.009);
        for (const e of [-1, 1]) {
          bar(wood, e * (L / 2 + c / 2 - 0.012), (foot + top + c) / 2, f, c, top + c - foot, 0.018);
          bar(wood, e * (L / 2 + c - 0.02), (foot + top + c) / 2, f + s * 0.006, 0.014, top + c - foot, 0.018);
        }
        bar(wood, 0, top + c / 2 - 0.012, f, L + c * 2 - 0.024, c, 0.018);
        bar(wood, 0, top + c - 0.02, f + s * 0.006, L + c * 2 - 0.026, 0.014, 0.018);
        // A sill board under a window, its nose out past the casing
        if (under) {
          bar(wood, 0, foot + 0.012, s * (D / 2 + 0.02), L + c * 2 + 0.04, 0.026, 0.09);
          bar(wood, 0, foot - 0.04, f, L + c * 2 - 0.02, 0.07, 0.014);
        }
      }
      // The lining, and a stop down the middle of it (a glazing bead, for a window)
      for (const e of [-1, 1]) {
        bar(wood, e * (L / 2 - 0.009), (foot + top) / 2, 0, 0.018, top - foot, D + 0.032);
        bar(wood, e * (L / 2 - 0.025), (foot + top) / 2, under ? 0.03 : 0, 0.018, top - foot, under ? 0.016 : 0.035);
      }
      bar(wood, 0, top - 0.006, 0, L, 0.012, D + 0.032);
      bar(wood, 0, top - 0.02, under ? 0.03 : 0, L - 0.03, 0.018, under ? 0.016 : 0.035);
      if (under) bar(wood, 0, foot + 0.02, 0.03, L - 0.03, 0.02, 0.016);
      else {
        // A light switch by it each side, and the strike plate the lock goes into
        for (const s of [-1, 1]) {
          const f = s * (D / 2 + 0.005);
          bar(white, s * (L / 2 + 0.24), 1.2, f, 0.08, 0.12, 0.01);
          bar(white, s * (L / 2 + 0.24), 1.2, f + s * 0.008, 0.026, 0.05, 0.008);
        }
        bar(M.steel(), L / 2 - 0.0185, 1.02, D / 4, 0.002, 0.12, 0.03);
        for (const y of [0.25, 1.1, 1.95]) bar(M.steel(), -L / 2 + 0.019, y, D / 4, 0.003, 0.1, 0.034);
      }
    }
    g.add(k.build());
  }
  return g;
}

/**
 * The fitting round a ceiling light's glowing panel (`w` × `d`, its long
 * side along X, the panel's middle at the origin): a pressed-steel tray up
 * to the tiles, its lipped rim, louvre blades across under the tubes.
 */
export function lightTray(w: number, d: number, up = 0.08): THREE.Group {
  const k = new Kit();
  const tray = std(0xd4d6d6, 0.45, 0.15);
  const blade = std(0xb9bdc0, 0.35, 0.5);
  const lip = 0.035;
  for (const s of [-1, 1]) {
    k.box(w + lip * 2, up + 0.05, lip, tray, 0, up / 2 - 0.025, s * (d / 2 + lip / 2));
    k.box(lip, up + 0.05, d, tray, s * (w / 2 + lip / 2), up / 2 - 0.025, 0);
    k.box(w + lip * 2 + 0.05, 0.012, 0.03, tray, 0, up - 0.006, s * (d / 2 + lip + 0.01));
    k.box(0.03, 0.012, d + lip * 2, tray, s * (w / 2 + lip + 0.01), up - 0.006, 0);
  }
  const n = Math.max(3, Math.round(w / 0.1));
  for (let i = 1; i < n; i++) k.box(0.004, 0.028, d, blade, -w / 2 + (i * w) / n, -0.036, 0);
  k.box(w, 0.028, 0.008, blade, 0, -0.036, 0);
  return k.build();
}

/** A sprinkler head on its rose, hanging from y = 0. */
export function sprinklerHead(): THREE.Group {
  const k = new Kit();
  const brass = std(0xb49a5a, 0.35, 0.75);
  k.cyl(0.042, 0.048, 0.01, std(0xe4e4e0, 0.5), 0, -0.005, 0, 0, 0, 0, 16);
  k.cyl(0.011, 0.011, 0.03, brass, 0, -0.022, 0, 0, 0, 0, 8);
  for (const s of [-1, 1]) k.box(0.004, 0.034, 0.006, brass, s * 0.012, -0.05, 0, 0, 0, s * 0.12);
  k.cyl(0.003, 0.003, 0.028, std(0xb8231c, 0.2), 0, -0.05, 0, 0, 0, 0, 6);
  k.cyl(0.021, 0.021, 0.003, brass, 0, -0.069, 0, 0, 0, 0, 14);
  return k.build();
}

/** A smoke detector, hanging from y = 0. */
export function smokeDetector(): THREE.Group {
  const k = new Kit();
  const white = std(0xe9e8e2, 0.45);
  k.cyl(0.058, 0.058, 0.014, white, 0, -0.007, 0, 0, 0, 0, 20);
  k.cyl(0.052, 0.04, 0.026, white, 0, -0.027, 0, 0, 0, 0, 20);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    k.box(0.012, 0.012, 0.004, std(0x3a3d42, 0.7), Math.sin(a) * 0.0475, -0.024, Math.cos(a) * 0.0475, 0, a, 0);
  }
  k.box(0.006, 0.003, 0.006, std(0x3a0806, 0.4, 0, { emissive: 0xff2a1a, emissiveIntensity: 1.5 }), 0.022, -0.041, 0);
  return k.build();
}

/** A square ceiling diffuser, its vanes stepping in: hanging from y = 0. */
export function airDiffuser(size = 0.56): THREE.Group {
  const k = new Kit();
  const white = std(0xd9dad6, 0.5);
  k.box(size * 0.94, 0.006, size * 0.94, std(0x1c1e20, 0.9), 0, -0.004, 0);
  for (let i = 0; i < 4; i++) {
    const s = size * (1 - i * 0.24);
    for (const e of [-1, 1]) {
      k.box(s, 0.005, 0.04, white, 0, -0.014, e * (s / 2 - 0.02), e * 0.5);
      k.box(0.04, 0.005, s, white, e * (s / 2 - 0.02), -0.014, 0, 0, 0, e * -0.5);
    }
  }
  return k.build();
}
