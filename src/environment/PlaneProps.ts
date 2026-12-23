import * as THREE from 'three';
import { flesh, smoothed, type P3 } from './LabKit';
import { dice } from './GalleryProps';
import { buttons, cutout, fade, plump, soft, tufted, type PK, type PlanePrint } from './PlaneKit';

/**
 * PlaneProps — everything stood, hung or fixed in the boss's plane, part by
 * part. Each is a function that puts itself together in its own space out of
 * a PlaneKit: something on the floor has its foot at y = 0, and a seat faces
 * −Z; something on a wall has the wall at z = 0 and faces +Z; something on
 * the ceiling has the ceiling at y = 0.
 */

const HP = Math.PI / 2;

export const A = {
  walnut: 0x4b2d1a,
  walnutDark: 0x2c1a10,
  cream: 0xdccfb4,
  cognac: 0x8a5330,
  oxblood: 0x4a1d16,
  navy: 0x1d2742,
  brass: 0xc8a050,
  steel: 0xb9bec4,
  gun: 0x5b6168,
  alu: 0xaab0b6,
  black: 0x15171b,
  dark: 0x25282d,
  linen: 0xefeae0,
  marble: 0xe6e2d9,
  warm: 0xffbe72,
  cool: 0xeaf2ff,
  red: 0xb3202a,
  green: 0x2f8a4a
};

const shade = (c: number, k: number): number => {
  const s = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return (s((c >> 16) & 255) << 16) | (s((c >> 8) & 255) << 8) | s(c & 255);
};

/** Walnut veneer over a face w × h (looking along +Z till it's turned), the grain at its own scale; `run`: the way it runs. */
export function veneer(k: PK, w: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, across = false): void {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // (a sheet of it's a metre and a bit: a piece no bigger is cut out of one, its place in it by where it goes)
  const s = Math.min(1, 1 / Math.max(w, h)) * Math.min(1, Math.max(w, h) / 1.1);
  const u0 = Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7)) * Math.max(0, 1 - (across ? h : w) * s);
  const v0 = Math.abs(Math.sin(x * 39.3 + y * 11.1 + z * 53.1)) * Math.max(0, 1 - (across ? w : h) * s);
  for (let i = 0; i < uv.count; i++) {
    const a = uv.getX(i) * w * s;
    const b = uv.getY(i) * h * s;
    uv.setXY(i, Math.min(1, u0 + (across ? b : a)), Math.min(1, v0 + (across ? a : b)));
  }
  k.add('label', 0xffffff, k.cut(g, 'grain'), x, y, z, rx, ry, rz);
}

/** A piece of joinery: walnut all round, veneered on its front (+Z), and its top if asked. */
function board(k: PK, w: number, h: number, d: number, x: number, y: number, z: number, o: { top?: boolean; across?: boolean; c?: number } = {}): void {
  k.box('satin', A.walnut, w, h, d, x, y, z, 0, 0, 0, o.c);
  veneer(k, w - 0.012, h - 0.012, x, y, z + d / 2 + 0.0006, 0, 0, 0, o.across);
  if (o.top) veneer(k, w - 0.012, d - 0.012, x, y + h / 2 + 0.0006, z, -HP, 0, 0, w > d);
}

/** A flush brass pull. */
function pull(k: PK, x: number, y: number, z: number, len = 0.12, upright = false): void {
  const a: P3 = upright ? [x, y - len / 2, z + 0.022] : [x - len / 2, y, z + 0.022];
  const b: P3 = upright ? [x, y + len / 2, z + 0.022] : [x + len / 2, y, z + 0.022];
  k.rod('metal', A.brass, a, b, 0.005, 8);
  for (const p of [a, b]) k.rod('metal', A.brass, [p[0], p[1], z], p, 0.004, 6);
}

/** Piping: a cord round a cushion's edge. */
const cord = (k: PK, c: number, pts: P3[], r = 0.005): PK => k.hose('satin', c, pts, r, Math.max(8, pts.length * 4), 5) as PK;

/** Piping round the front of a plump() cushion (its own w, h, d, n; its middle at `at`), `y` up or down from its middle. */
function piping(k: PK, c: number, [w, h, d]: P3, n: number, y: number, at: P3, r = 0.0052): void {
  const s = (1 - Math.abs((2 * y) / h) ** n) ** (1 / n);
  const pts: P3[] = [];
  for (let i = -9; i <= 9; i++) {
    const t = (i / 9) * 1.45;
    pts.push([at[0] + (Math.sign(t) * Math.abs(Math.sin(t)) ** (2 / n) * s * w) / 2, at[1] + y, at[2] - (Math.cos(t) ** (2 / n) * s * d) / 2]);
  }
  k.hose('satin', c, pts, r, 34, 5);
}

// ------------------------------------------------------------------- seats

/** A long low sofa of n seats, facing −Z: cream leather on a walnut plinth, corded in tan. */
export function sofa(k: PK, n: number, c = A.cream): void {
  const W = n * 0.72;
  const tan = A.cognac;
  const under = shade(c, 0.86);
  k.box('satin', A.walnutDark, W + 0.22, 0.09, 0.7, 0, 0.045, 0.02, 0, 0, 0, 0.004);
  k.box('metal', A.brass, W + 0.3, 0.012, 0.8, 0, 0.094, 0, 0, 0, 0, 0.003);
  k.box('glow', A.warm, W + 0.1, 0.006, 0.006, 0, 0.084, -0.355, 0, 0, 0, 0);
  k.add('satin', under, soft(W + 0.06, 0.22, 0.82, 0.04), 0, 0.21, 0);
  k.add('satin', under, soft(W + 0.06, 0.56, 0.12, 0.05), 0, 0.52, 0.355, 0.1);
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + 0.36 + i * 0.72;
    k.add('satin', c, plump(0.71, 0.17, 0.7, { crown: 0.28 }), x, 0.392, -0.06);
    k.in(x, 0.64, 0.235, 0.17, 0, 0, () => {
      k.add('satin', c, plump(0.69, 0.42, 0.19, { n: 5 }));
      for (const s of [-1, 1]) k.ball('satin', tan, 0.013, s * 0.16, 0.02, -0.094, 1, 1, 0.5, 8);
    });
    for (const y of [0.052, -0.052]) piping(k, tan, [0.71, 0.17, 0.7], 6, y, [x, 0.392, -0.06]);
  }
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.09);
    k.add('satin', c, soft(0.17, 0.46, 0.86, 0.065, 4), x, 0.33, 0);
    cord(k, tan, [[x - 0.06, 0.13, -0.43], [x - 0.066, 0.5, -0.428], [x - 0.04, 0.545, -0.424], [x + 0.04, 0.545, -0.424], [x + 0.066, 0.5, -0.428], [x + 0.06, 0.13, -0.43]], 0.0045);
  }
}

/** The plan of a tub chair's shell: arms and back in one run, `t` thick, open at −Z. */
function tubPlan(w: number, d: number, t: number): THREE.Shape {
  // (the plan's y is away from the front: laid flat it's −z, so the back is at −y here)
  const s = new THREE.Shape();
  const x = w / 2;
  const f = d / 2;
  s.moveTo(-x, f);
  s.lineTo(-x, -f * 0.2);
  s.bezierCurveTo(-x, -f * 0.86, -x * 0.7, -f, 0, -f);
  s.bezierCurveTo(x * 0.7, -f, x, -f * 0.86, x, -f * 0.2);
  s.lineTo(x, f);
  s.lineTo(x - t, f);
  s.lineTo(x - t, -f * 0.16);
  s.bezierCurveTo(x - t, -f * 0.68, x * 0.52, -f + t, 0, -f + t);
  s.bezierCurveTo(-x * 0.52, -f + t, -x + t, -f * 0.68, -x + t, -f * 0.16);
  s.lineTo(-x + t, f);
  s.closePath();
  return s;
}

/** A tub armchair facing −Z, 0.84 wide: arms and back one curve of leather, a loose seat, turned legs shod in brass. */
export function club(k: PK, c = A.cognac): void {
  const deep = shade(c, 0.78);
  for (const s of [-1, 1]) for (const t of [-1, 1]) {
    k.turn('satin', A.walnutDark, [[0, 0.03], [0.014, 0.03], [0.024, 0.15], [0, 0.15]], s * 0.3, 0, t * 0.27, 10);
    k.turn('metal', A.brass, [[0, 0], [0.011, 0], [0.0145, 0.036], [0, 0.036]], s * 0.3, 0, t * 0.27, 10);
  }
  k.add('satin', deep, soft(0.7, 0.16, 0.66, 0.05), 0, 0.21, -0.02);
  k.add('satin', c, smoothed(cutout(tubPlan(0.84, 0.78, 0.14), 0.46, 0.045)), 0, 0.14, 0);
  k.add('satin', c, plump(0.56, 0.17, 0.6, { crown: 0.3 }), 0, 0.37, -0.08);
  k.in(0, 0.6, 0.22, 0.2, 0, 0, () => {
    k.add('satin', c, plump(0.54, 0.42, 0.18, { n: 4.4 }));
    k.ball('satin', deep, 0.013, 0, 0.02, -0.09, 1, 1, 0.5, 8);
  });
  for (const y of [0.052, -0.052]) piping(k, deep, [0.56, 0.17, 0.6], 6, y, [0, 0.37, -0.08]);
  for (const s of [-1, 1]) for (const y of [0.18, 0.56]) k.ball('metal', A.brass, 0.007, s * 0.35, y, -0.392, 1, 1, 0.5, 7);
}

/** The boss's own: a wing chair, deep-buttoned oxblood, a gold edge to it. Facing −Z, 0.9 wide, 1.25 high. */
export function throne(k: PK, c = A.oxblood): void {
  const deep = shade(c, 0.72);
  // Legs: gold, lion-footed at the front
  for (const s of [-1, 1]) {
    k.hose('metal', A.brass, [[s * 0.33, 0.2, -0.33], [s * 0.36, 0.12, -0.36], [s * 0.35, 0.05, -0.36], [s * 0.37, 0.015, -0.385]], 0.019, 12, 8);
    k.ball('metal', A.brass, 0.032, s * 0.37, 0.024, -0.385, 1, 0.8, 1.2, 10);
    k.hose('metal', A.brass, [[s * 0.33, 0.2, 0.32], [s * 0.35, 0.1, 0.36], [s * 0.37, 0.0, 0.42]], 0.016, 10, 8);
  }
  k.add('satin', deep, soft(0.84, 0.2, 0.8, 0.05), 0, 0.27, 0);
  k.box('metal', A.brass, 0.86, 0.014, 0.82, 0, 0.176, 0, 0, 0, 0, 0.004);
  // Its nails, along the front
  for (let i = 0; i < 26; i++) k.ball('metal', A.brass, 0.0068, -0.375 + i * 0.03, 0.2, -0.402, 1, 1, 0.5, 6);
  k.add('satin', c, plump(0.6, 0.2, 0.66, { crown: 0.3 }), 0, 0.44, -0.07);
  piping(k, A.brass, [0.6, 0.2, 0.66], 6, 0.058, [0, 0.44, -0.07], 0.0045);
  // Arms: scrolled over at the front
  for (const s of [-1, 1]) {
    k.add('satin', c, soft(0.13, 0.36, 0.72, 0.05, 4), s * 0.37, 0.48, -0.02);
    k.cyl('satin', c, 0.082, 0.082, 0.72, s * 0.385, 0.655, -0.03, HP, 0, 0, 20);
    k.cyl('metal', A.brass, 0.07, 0.07, 0.01, s * 0.385, 0.655, -0.392, HP, 0, 0, 20);
    k.cyl('satin', deep, 0.056, 0.056, 0.012, s * 0.385, 0.655, -0.394, HP, 0, 0, 20);
    k.ball('metal', A.brass, 0.015, s * 0.385, 0.655, -0.4, 1, 1, 0.5, 9);
  }
  // The back: buttoned in front, its wings coming round, a gold crest
  k.in(0, 0.86, 0.3, 0.14, 0, 0, () => {
    k.add('satin', c, soft(0.76, 0.86, 0.15, 0.06, 4), 0, 0, 0.03);
    k.add('satin', c, tufted(0.6, 0.72, 0.055, 0.15), 0, 0.02, -0.046, 0, Math.PI);
    for (const [x, y] of buttons(0.6, 0.72, 0.15)) k.ball('metal', A.brass, 0.0095, -x, y + 0.02, -0.066, 1, 1, 0.6, 7);
    for (const s of [-1, 1]) k.add('satin', c, plump(0.11, 0.56, 0.32, { n: 3.6 }), s * 0.37, 0.1, -0.1, 0, s * 0.22, 0);
    k.hose('metal', A.brass, [[-0.36, 0.33, -0.05], [-0.33, 0.425, -0.05], [-0.16, 0.446, -0.05], [0, 0.462, -0.05], [0.16, 0.446, -0.05], [0.33, 0.425, -0.05], [0.36, 0.33, -0.05]], 0.0095, 40, 7);
    k.ball('metal', A.brass, 0.034, 0, 0.485, -0.03, 1.3, 1, 0.7, 12);
    for (const s of [-1, 1]) k.hose('metal', A.brass, [[0, 0.47, -0.035], [s * 0.06, 0.5, -0.035], [s * 0.11, 0.48, -0.035], [s * 0.1, 0.455, -0.035]], 0.008, 12, 6);
  });
}

/** A boardroom chair facing −Z: a high ribbed back wrapped round the sitter, padded arms on steel loops, a disc foot. */
export function boardChair(k: PK, c = A.cream): void {
  const deep = shade(c, 0.74);
  k.turn('metal', A.steel, [[0, 0], [0.235, 0], [0.238, 0.008], [0.226, 0.016], [0.05, 0.034], [0.034, 0.05], [0.032, 0.36], [0.06, 0.385], [0, 0.386]], 0, 0, 0, 26);
  k.add('satin', A.walnutDark, soft(0.46, 0.035, 0.46, 0.014), 0, 0.4, 0);
  k.add('satin', c, plump(0.49, 0.12, 0.5, { crown: 0.24 }), 0, 0.465, -0.02);
  piping(k, deep, [0.49, 0.12, 0.5], 6, 0, [0, 0.465, -0.02], 0.004);
  // The back, bent round
  const bend = (g: THREE.BufferGeometry, by: number): THREE.BufferGeometry => {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - by * p.getX(i) ** 2);
    g.computeVertexNormals();
    return g;
  };
  k.in(0, 0.8, 0.26, 0.13, 0, 0, () => {
    k.add('satin', A.walnut, bend(soft(0.47, 0.62, 0.02, 0.009), 0.95), 0, 0, 0.048);
    // Five fat ribs of leather, one over the other
    for (let i = 0; i < 5; i++) k.add('satin', c, bend(plump(0.465, 0.128, 0.085, { n: 3.4, seg: [10, 4, 3] }), 0.95), 0, -0.246 + i * 0.123, 0);
  });
  for (const s of [-1, 1]) {
    k.hose('metal', A.steel, [[s * 0.2, 0.4, 0.05], [s * 0.285, 0.42, 0.05], [s * 0.292, 0.52, 0.05], [s * 0.288, 0.64, 0.03]], 0.011, 14, 7);
    k.add('satin', A.walnutDark, soft(0.052, 0.024, 0.29, 0.011), s * 0.288, 0.652, 0);
  }
}

/** One fold-down crew seat on a wall: its pad down, its harness done up across it. */
export function jumpSeat(k: PK, c = A.navy): void {
  k.add('satin', A.alu, soft(0.45, 1.02, 0.045, 0.014), 0, 0.86, 0.022);
  for (const [x, y] of [[-0.19, 0.4], [0.19, 0.4], [-0.19, 1.32], [0.19, 1.32]]) k.bolt(x, y, 0.045, 0.009);
  k.add('satin', c, plump(0.4, 0.5, 0.08, { n: 7 }), 0, 0.86, 0.08);
  k.add('satin', c, plump(0.27, 0.15, 0.08, { n: 5 }), 0, 1.24, 0.085);
  for (const y of [0.76, 0.94]) k.box('satin', shade(c, 0.6), 0.37, 0.004, 0.004, 0, y, 0.1195, 0, 0, 0, 0);
  // The seat, down, on its two arms
  k.add('satin', A.alu, soft(0.42, 0.025, 0.37, 0.01), 0, 0.47, 0.235);
  k.add('satin', c, plump(0.4, 0.075, 0.36, { n: 7, crown: 0.2 }), 0, 0.515, 0.245);
  for (const s of [-1, 1]) {
    k.rod('metal', A.steel, [s * 0.2, 0.3, 0.045], [s * 0.2, 0.46, 0.33], 0.009, 7);
    k.cyl('metal', A.steel, 0.022, 0.022, 0.03, s * 0.2, 0.47, 0.055, 0, 0, HP, 12);
    // Harness: down from the shoulders and up from the lap, to the one buckle
    const strap = (a: P3, b: P3, w = 0.034): void => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      k.in((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, -Math.atan2(dz, Math.hypot(dx, dy)) * Math.sign(dy || 1), 0, Math.atan2(dy, dx) - HP, () => k.box('matte', 0x33373d, w, Math.hypot(dx, dy, dz), 0.0035, 0, 0, 0, 0, 0, 0, 0));
    };
    strap([s * 0.1, 1.14, 0.1], [s * 0.02, 0.7, 0.132]);
    strap([s * 0.2, 0.57, 0.12], [s * 0.02, 0.68, 0.135]);
  }
  k.cyl('metal', A.steel, 0.032, 0.032, 0.016, 0, 0.69, 0.138, HP, 0, 0, 18);
  k.cyl('satin', A.red, 0.021, 0.021, 0.008, 0, 0.69, 0.149, HP, 0, 0, 16);
}

/** A pilot's seat facing −Z, inside the block the pilots' bodies know: sheepskin on a grey shell, on its rail. */
export function pilotSeat(k: PK): void {
  const fleece = 0x4a3a30;
  k.box('satin', A.dark, 0.24, 0.3, 0.32, 0, 0.17, 0, 0, 0, 0, 0.02);
  for (const s of [-1, 1]) k.box('metal', A.gun, 0.03, 0.03, 0.7, s * 0.09, 0.015, 0.02, 0, 0, 0, 0.004);
  k.add('satin', A.gun, soft(0.55, 0.05, 0.55, 0.02), 0, 0.345, 0);
  k.add('matte', fleece, plump(0.52, 0.12, 0.54, { n: 6, crown: 0.1 }), 0, 0.415, 0);
  k.in(0, 0.79, 0.36, 0.12, 0, 0, () => {
    k.add('satin', A.gun, soft(0.55, 0.64, 0.05, 0.022), 0, 0, 0.045);
    k.add('matte', fleece, plump(0.51, 0.6, 0.11, { n: 6 }), 0, 0, -0.005);
    for (const s of [-1, 1]) k.box('metal', A.steel, 0.014, 0.12, 0.014, s * 0.07, 0.36, 0.03, 0, 0, 0, 0.003);
    k.add('matte', fleece, plump(0.27, 0.15, 0.09, { n: 5 }), 0, 0.445, 0.0);
    k.box('satin', 0x2e6fc0, 0.12, 0.05, 0.004, 0, 0.12, 0.072, 0, 0, 0, 0);
  });
}

// ------------------------------------------------------------------ tables

/** A round low table, marble in a brass rim on a fluted walnut drum. Its top at 0.45. */
export function lowTable(k: PK, r = 0.42): void {
  k.turn('satin', A.walnutDark, [[0, 0], [r * 0.52, 0], [r * 0.52, 0.02], [r * 0.48, 0.03], [r * 0.48, 0.4], [r * 0.7, 0.42], [0, 0.42]], 0, 0, 0, 28);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    k.cyl('satin', A.walnut, 0.0235, 0.0235, 0.35, Math.cos(a) * r * 0.49, 0.215, Math.sin(a) * r * 0.49, 0, 0, 0, 7, true);
  }
  for (const y of [0.034, 0.4]) k.ring('metal', A.brass, r * 0.545, 0.006, 0, y, 0, HP, 0, 0, 32, 5);
  k.turn('satin', A.marble, [[0, 0.42], [r - 0.006, 0.42], [r - 0.004, 0.424], [r - 0.004, 0.446], [r - 0.008, 0.45], [0, 0.45]], 0, 0, 0, 44);
  k.add('label', 0xffffff, k.cut(new THREE.CircleGeometry(r - 0.01, 44), 'slab'), 0, 0.4506, 0, -HP, 0, 0);
  k.turn('metal', A.brass, [[r - 0.004, 0.418], [r + 0.006, 0.418], [r + 0.007, 0.436], [r + 0.006, 0.452], [r - 0.005, 0.452]], 0, 0, 0, 44);
}

/** A little round table for a lamp, at a sofa's end. Its top at 0.5. */
export function endTable(k: PK, r = 0.19): void {
  k.turn('metal', A.brass, [[0, 0], [0.13, 0], [0.132, 0.008], [0.03, 0.02], [0.013, 0.05], [0.013, 0.46], [0.05, 0.478], [0, 0.478]], 0, 0, 0, 22);
  k.turn('satin', A.walnut, [[0, 0.478], [r, 0.478], [r + 0.002, 0.49], [r - 0.002, 0.5], [0, 0.5]], 0, 0, 0, 30);
  k.ring('metal', A.brass, r + 0.001, 0.004, 0, 0.49, 0, HP, 0, 0, 30, 5);
}

/** A table lamp: a ribbed ceramic body, a brass neck, a drum shade alight. Its foot at y = 0, 0.46 tall. */
export function tableLamp(k: PK, c = A.navy): void {
  k.turn('metal', A.brass, [[0, 0], [0.066, 0], [0.066, 0.012], [0, 0.012]], 0, 0, 0, 24);
  k.turn('satin', c, [[0.05, 0.012], [0.076, 0.05], [0.082, 0.1], [0.066, 0.16], [0.032, 0.2], [0.026, 0.215], [0, 0.215]], 0, 0, 0, 24);
  k.rod('metal', A.brass, [0, 0.21, 0], [0, 0.3, 0], 0.007, 8);
  lampshade(k, 0.112, 0.138, 0.19, 0.255);
}

/** A cloth shade, alight from inside: `r1` at the foot, `r0` at the top. */
export function lampshade(k: PK, r0: number, r1: number, h: number, y: number): void {
  k.add('glow', 0xffffff, fade(new THREE.CylinderGeometry(r0, r1, h, 26, 4, true), 0xffcf8c, 0xe09a54), 0, y + h / 2, 0);
  const inside = new THREE.CylinderGeometry(r0 - 0.002, r1 - 0.002, h, 26, 1, true);
  inside.scale(-1, 1, 1);
  k.add('glow', 0xffffff, fade(inside, 0xfff0cc, 0xffdca0), 0, y + h / 2, 0);
  for (const [r, at] of [[r1, y], [r0, y + h]]) k.ring('metal', A.brass, r + 0.001, 0.003, 0, at, 0, HP, 0, 0, 26, 5);
}

// --------------------------------------------------------------------- bar

/**
 * The bar, along Z, its public side at −X, `len` long, the middle of its body
 * at x = 0 (0.55 deep, 1.08 high): fluted walnut between brass posts, lit
 * from under the lip of its top, a rail for the feet. (Its top's the
 * builder's.)
 */
export function barFront(k: PK, len: number): void {
  k.box('satin', A.walnutDark, 0.5, 1.06, len - 0.02, 0.02, 0.53, 0, 0, 0, 0, 0);
  k.box('metal', A.brass, 0.02, 0.1, len - 0.04, -0.235, 0.052, 0, 0, 0, 0, 0.003);
  const bays = 4;
  const bl = len / bays;
  for (let b = 0; b < bays; b++) {
    const z0 = -len / 2 + b * bl;
    const n = 12;
    for (let i = 0; i < n; i++) {
      const z = z0 + 0.06 + ((i + 0.5) * (bl - 0.12)) / n;
      const w = (bl - 0.12) / n / 2;
      k.add('satin', i % 2 ? A.walnut : shade(A.walnut, 1.12), new THREE.CylinderGeometry(w, w, 0.86, 9, 5, true, Math.PI, Math.PI), -0.235, 0.555, z);
    }
  }
  for (let b = 0; b <= bays; b++) {
    const z = -len / 2 + Math.min(len - 0.03, Math.max(0.03, b * bl));
    k.box('metal', A.brass, 0.035, 0.94, 0.05, -0.25, 0.57, z, 0, 0, 0, 0.006);
    k.box('satin', A.walnutDark, 0.012, 0.86, 0.026, -0.267, 0.57, z, 0, 0, 0, 0);
  }
  for (const y of [0.118, 1.0]) k.box('metal', A.brass, 0.03, 0.022, len, -0.25, y, 0, 0, 0, 0, 0.004);
  k.box('glow', A.warm, 0.012, 0.012, len - 0.1, -0.272, 1.045, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.in(0.0, 0.53, s * (len / 2), 0, s > 0 ? 0 : Math.PI, 0, () => {
      k.box('satin', A.walnut, 0.54, 1.06, 0.02, 0, 0, 0, 0, 0, 0, 0.004);
      veneer(k, 0.5, 1.0, 0, 0, 0.0106);
    });
  }
  // The foot rail
  k.rod('metal', A.brass, [-0.4, 0.2, -len / 2 + 0.06], [-0.4, 0.2, len / 2 - 0.06], 0.019, 14);
  for (const s of [-1, 1]) k.ball('metal', A.brass, 0.027, -0.4, 0.2, s * (len / 2 - 0.05), 1, 1, 1, 12);
  for (let i = 0; i <= 4; i++) {
    const z = -len / 2 + 0.3 + (i * (len - 0.6)) / 4;
    k.hose('metal', A.brass, [[-0.26, 0.11, z], [-0.34, 0.11, z], [-0.39, 0.14, z], [-0.4, 0.2, z]], 0.011, 12, 7);
  }
}

/**
 * Behind the bar, along Z, `len` long, its back on x = 0 and all of it at −x:
 * cupboards, a stone top, the onyx lit through, shelves of smoked glass
 * edged in brass, a cornice. Shelf tops at `ys`.
 */
export function backBar(k: PK, len: number, ys: number[]): void {
  k.box('satin', A.walnutDark, 0.3, 0.88, len, -0.15, 0.44, 0, 0, 0, 0, 0);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const w = (len - 0.06) / n;
    const z = -len / 2 + 0.03 + (i + 0.5) * w;
    k.in(-0.302, 0.45, z, 0, -HP, 0, () => {
      board(k, w - 0.012, 0.72, 0.018, 0, 0, 0.006);
      k.box('satin', A.walnutDark, w - 0.1, 0.6, 0.004, 0, 0, 0.0145, 0, 0, 0, 0);
      veneer(k, w - 0.11, 0.59, 0, 0, 0.0172);
      pull(k, i % 2 ? -w / 2 + 0.035 : w / 2 - 0.035, 0.1, 0.015, 0.14, true);
    });
  }
  k.box('metal', A.brass, 0.02, 0.06, len, -0.3, 0.035, 0, 0, 0, 0, 0.003);
  k.box('satin', A.marble, 0.36, 0.03, len + 0.02, -0.18, 0.905, 0, 0, 0, 0, 0.005);
  // The stone, lit from behind
  k.print('onyx', len - 0.2, 1.06, -0.16, 1.45, 0, 0, -HP, 0, true);
  // Frame: posts at the ends and the thirds, the cornice over
  for (const z of [-len / 2 + 0.05, -len / 6, len / 6, len / 2 - 0.05]) {
    k.box('satin', A.walnut, 0.16, 1.1, 0.07, -0.21, 1.46, z, 0, 0, 0, 0.006);
    k.box('metal', A.brass, 0.012, 1.1, 0.014, -0.294, 1.46, z, 0, 0, 0, 0.003);
  }
  k.box('satin', A.walnut, 0.18, 0.26, len, -0.2, 2.12, 0, 0, 0, 0, 0.012);
  for (const y of [1.995, 2.245]) k.box('metal', A.brass, 0.2, 0.016, len + 0.02, -0.2, y, 0, 0, 0, 0, 0.004);
  for (const y of ys) {
    k.box('satin', 0x2b2622, 0.2, 0.016, len - 0.16, -0.25, y - 0.008, 0, 0, 0, 0, 0);
    k.box('metal', A.brass, 0.01, 0.024, len - 0.16, -0.352, y - 0.008, 0, 0, 0, 0, 0.002);
    k.box('metal', A.brass, 0.006, 0.006, len - 0.16, -0.349, y + 0.045, 0, 0, 0, 0, 0);
    k.box('glow', A.warm, 0.008, 0.006, len - 0.2, -0.33, y - 0.019, 0, 0, 0, 0, 0);
  }
}

/** A bar stool: a buttoned round seat in leather, a low rail of a back, on a brass post. Facing −Z. */
export function stool(k: PK, c = A.cognac): void {
  k.turn('metal', A.brass, [[0, 0], [0.2, 0], [0.203, 0.008], [0.19, 0.018], [0.05, 0.034], [0.028, 0.06], [0.024, 0.6], [0.05, 0.655], [0, 0.656]], 0, 0, 0, 28);
  k.ring('metal', A.brass, 0.15, 0.0095, 0, 0.27, 0, HP, 0, 0, 28, 7);
  for (let i = 0; i < 3; i++) k.rod('metal', A.brass, [Math.cos(i * 2.094) * 0.025, 0.27, Math.sin(i * 2.094) * 0.025], [Math.cos(i * 2.094) * 0.15, 0.27, Math.sin(i * 2.094) * 0.15], 0.006, 6);
  k.turn('satin', c, [[0, 0.655], [0.17, 0.655], [0.19, 0.67], [0.196, 0.7], [0.186, 0.735], [0.15, 0.752], [0.06, 0.756], [0.012, 0.748], [0, 0.746]], 0, 0, 0, 28);
  k.ring('satin', shade(c, 0.6), 0.192, 0.005, 0, 0.678, 0, HP, 0, 0, 28, 5);
  k.ball('satin', shade(c, 0.6), 0.011, 0, 0.75, 0, 1, 0.5, 1, 8);
  // The back: a padded band on two posts, a third of the way round
  for (const a of [HP - 0.6, HP + 0.6]) k.rod('metal', A.brass, [Math.cos(a) * 0.178, 0.7, Math.sin(a) * 0.178], [Math.cos(a) * 0.205, 0.93, Math.sin(a) * 0.205], 0.007, 7);
  k.ring('satin', c, 0.2, 0.028, 0, 0.93, 0, HP, 0, -0.78 - Math.PI / 2 + Math.PI, 16, 9, 1.56);
}

/** What stands about on a bar: a shaker, a jigger, a bowl of lemons, cloth napkins in their holder, a tray of glasses face down. */
export function barThings(k: PK): void {
  k.turn('metal', A.steel, [[0, 0], [0.034, 0], [0.043, 0.14], [0.04, 0.146], [0.036, 0.17], [0.022, 0.2], [0.02, 0.215], [0.016, 0.232], [0, 0.234]], 0, 0, 0, 18);
  k.turn('metal', A.steel, [[0.02, 0], [0.006, 0.034], [0.024, 0.08], [0.021, 0.08], [0.004, 0.036]], 0.02, 0, 0.12, 14);
  k.turn('satin', A.linen, [[0, 0], [0.05, 0], [0.09, 0.04], [0.1, 0.062], [0.095, 0.062], [0.08, 0.036], [0, 0.014]], 0, 0, 0.36, 22);
  for (let i = 0; i < 6; i++) k.ball('satin', i % 3 ? 0xe8c22a : 0x6f9a2c, 0.03, Math.cos(i * 1.05) * 0.044 * (i ? 1 : 0), 0.05 + (i ? 0 : 0.026), 0.36 + Math.sin(i * 1.05) * 0.044 * (i ? 1 : 0), 1.2, 1, 1, 10);
  k.box('satin', A.walnutDark, 0.24, 0.014, 0.34, 0, 0.007, 0.72, 0, 0, 0, 0.005);
  k.box('matte', 0x2a2d31, 0.22, 0.002, 0.32, 0, 0.0145, 0.72, 0, 0, 0, 0);
  for (let i = 0; i < 6; i++) k.turn('glass', 0, [[0.036, 0], [0.033, 0.09], [0, 0.092]], -0.05 + (i % 2) * 0.1, 0.016, 0.61 + Math.floor(i / 2) * 0.105, 14);
}

/** A champagne bucket: hammered steel, ring handles, full of ice. The bottle in it's its own. */
export function iceBucket(k: PK): void {
  k.turn('metal', A.steel, [[0, 0], [0.075, 0], [0.08, 0.006], [0.105, 0.2], [0.116, 0.206], [0.116, 0.214], [0.1, 0.214], [0.076, 0.02]], 0, 0, 0, 26);
  for (const s of [-1, 1]) k.ring('metal', A.steel, 0.026, 0.0045, s * 0.118, 0.15, 0, 0, HP, 0, 16, 6);
  const r = dice(5);
  for (let i = 0; i < 26; i++) {
    const a = r() * 6.28;
    const d = Math.sqrt(r()) * 0.078;
    k.box('satin', [0xe6f1f6, 0xcfe2ec, 0xf6fbfd][i % 3], 0.03, 0.03, 0.03, Math.cos(a) * d, 0.182 + r() * 0.024, Math.sin(a) * d, r() * 3, r() * 3, 0, 0.005);
  }
}

/** The bottles' outlines, [radius, height] up to a height of 1. */
const BOTTLES: [number, number][][] = [
  // Claret: straight sides, high shoulders
  [[0, 0], [0.034, 0], [0.037, 0.012], [0.037, 0.62], [0.034, 0.7], [0.016, 0.78], [0.0135, 0.82], [0.0135, 0.93]],
  // Burgundy, champagne: sloping
  [[0, 0], [0.038, 0], [0.042, 0.014], [0.042, 0.46], [0.036, 0.6], [0.018, 0.78], [0.0145, 0.86], [0.0145, 0.92]],
  // Whisky: short and square-shouldered
  [[0, 0], [0.043, 0], [0.047, 0.012], [0.047, 0.56], [0.044, 0.64], [0.02, 0.7], [0.0165, 0.74], [0.0165, 0.88]],
  // Gin: tall, straight, a short neck
  [[0, 0], [0.032, 0], [0.036, 0.01], [0.036, 0.74], [0.032, 0.79], [0.017, 0.83], [0.0165, 0.92]],
  // A decanter: a wide foot, a long neck, a ball of a stopper
  [[0, 0], [0.052, 0], [0.06, 0.03], [0.054, 0.3], [0.03, 0.5], [0.016, 0.62], [0.015, 0.76], [0.021, 0.8]]
];

/** One bottle, `h` tall, as its own thing: the glass and what's in it, the label round it, its cork or cap. */
export function bottle(k: PK, kind: number, h: number, tint: number, label: PlanePrint | null): void {
  const pts = BOTTLES[kind % BOTTLES.length];
  k.turn('fluid', tint, pts.map(([r, y]) => [r, y * h] as [number, number]), 0, 0, 0, 14);
  const [tr, ty] = pts[pts.length - 1];
  if (kind === 4) {
    k.ball('fluid', 0xe8e0d0, 0.021, 0, ty * h + 0.022, 0, 1, 1, 1, 10);
    k.ring('metal', A.brass, 0.034, 0.003, 0, 0.47 * h, 0, HP, 0, 0, 16, 5);
    return;
  }
  k.turn(kind === 1 ? 'metal' : 'satin', kind === 1 ? A.brass : [0x7a1420, 0, 0x1a1a1c, 0xd8d8d4][kind], [[tr + 0.0016, ty * h - (kind === 1 ? 0.05 : 0.02)], [tr + 0.0022, ty * h], [tr + 0.0018, h], [0, h]], 0, 0, 0, 12);
  if (label) k.wrap(label, pts[2][0] + 0.0012, h * 0.26, 2.5, 0, h * 0.3, 0, -HP);
}

// ------------------------------------------------------------------ people

/** The man himself, in gold: cap, beard, the lot, from the chest up, on a turned socle. Facing −Z, his socle's foot at y = 0; 0.6 tall. */
export function bust(k: PK): void {
  const gold = 0xe0b450;
  const old = 0xc09440;
  const dark = 0x5e4218;
  k.turn('satin', A.black, [[0, 0], [0.12, 0], [0.12, 0.02], [0.085, 0.034], [0.07, 0.05], [0.07, 0.062], [0.1, 0.075], [0, 0.076]], 0, 0, 0, 28);
  k.ring('metal', gold, 0.077, 0.006, 0, 0.055, 0, HP, 0, 0, 24, 6);
  // His shoulders, cut off at the arms, coming in to the foot under his chest
  k.add('metal', old, flesh([
    { a: [0, 0.2, 0.012], ra: 0.1, s: [1.75, 1.0, 0.9], k: 0.03 },
    { a: [-0.165, 0.215, 0.015], ra: 0.062, s: [0.8, 1.05, 1], k: 0.05 },
    { a: [0.165, 0.215, 0.015], ra: 0.062, s: [0.8, 1.05, 1], k: 0.05 },
    { a: [0, 0.11, 0.0], ra: 0.075, s: [1.15, 0.8, 0.95], k: 0.05 },
    { a: [0, 0.27, 0.018], b: [0, 0.35, 0.008], ra: 0.05, k: 0.03 }
  ], 0.009));
  // His shirt, his tie, his lapels
  k.in(0, 0.2, -0.088, -0.28, 0, 0, () => {
    k.box('metal', gold, 0.09, 0.15, 0.014, 0, 0.035, 0.004, 0, 0, 0, 0.004);
    k.box('metal', dark, 0.026, 0.12, 0.012, 0, 0.012, -0.007, 0, 0, 0, 0.004);
    k.box('metal', dark, 0.03, 0.024, 0.018, 0, 0.086, -0.008, 0, 0, 0, 0.007);
    for (const s of [-1, 1]) {
      k.box('metal', old, 0.044, 0.16, 0.016, s * 0.052, 0.028, -0.004, 0, 0, s * -0.3, 0.005);
      k.box('metal', gold, 0.036, 0.034, 0.018, s * 0.028, 0.104, -0.002, 0, 0, s * 0.6, 0.005);
    }
  });
  // His face: broad, a heavy brow, cheeks
  k.add('metal', gold, flesh([
    { a: [0, 0.445, 0.004], ra: 0.088, s: [0.95, 1.14, 1.0], k: 0.02 },
    { a: [0, 0.392, -0.024], ra: 0.062, s: [1.1, 0.8, 1], k: 0.03 },
    { a: [-0.046, 0.428, -0.056], ra: 0.024, k: 0.018 },
    { a: [0.046, 0.428, -0.056], ra: 0.024, k: 0.018 },
    { a: [0, 0.462, -0.08], b: [0, 0.432, -0.102], ra: 0.011, rb: 0.02, k: 0.01 },
    { a: [-0.018, 0.428, -0.09], ra: 0.011, k: 0.008 },
    { a: [0.018, 0.428, -0.09], ra: 0.011, k: 0.008 },
    { a: [-0.09, 0.44, 0.008], ra: 0.023, s: [0.5, 1.25, 0.85], k: 0.008 },
    { a: [0.09, 0.44, 0.008], ra: 0.023, s: [0.5, 1.25, 0.85], k: 0.008 }
  ], 0.0075));
  // The beard, ear to ear, and the moustache over it; brows like two caterpillars; eyes under them
  k.add('metal', dark, flesh([
    { a: [-0.082, 0.415, -0.002], b: [-0.055, 0.365, -0.05], ra: 0.016, rb: 0.026, k: 0.02 },
    { a: [0.082, 0.415, -0.002], b: [0.055, 0.365, -0.05], ra: 0.016, rb: 0.026, k: 0.02 },
    { a: [-0.045, 0.358, -0.062], b: [0.045, 0.358, -0.062], ra: 0.029, k: 0.02 },
    { a: [0, 0.335, -0.066], ra: 0.03, s: [1.2, 1, 0.9], k: 0.02 },
    { a: [-0.004, 0.408, -0.1], b: [-0.042, 0.392, -0.08], ra: 0.0125, rb: 0.008, k: 0.006 },
    { a: [0.004, 0.408, -0.1], b: [0.042, 0.392, -0.08], ra: 0.0125, rb: 0.008, k: 0.006 }
  ], 0.0065));
  for (const s of [-1, 1]) {
    k.rod('metal', dark, [s * 0.012, 0.474, -0.093], [s * 0.054, 0.487, -0.074], 0.0085, 8, 0.006);
    k.ball('metal', 0xf6e2a8, 0.0125, s * 0.032, 0.459, -0.078, 1.1, 0.9, 0.7, 12);
    k.ball('metal', 0x140e06, 0.0062, s * 0.031, 0.458, -0.0862, 1, 1, 0.6, 9);
  }
  // The cap: its band, its crown stood up in front, its badge, the peak out over his eyes
  k.in(0, 0.5, 0.002, -0.06, 0, 0, () => {
    const oval = (f: 'metal' | 'satin', c: number, pts: [number, number][]): void => {
      const l = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 30);
      k.add(f, c, l, 0, 0, 0, 0, 0, 0, 0.95, 1, 1.04);
    };
    oval('metal', dark, [[0.094, 0], [0.099, 0.004], [0.099, 0.032], [0.094, 0.036]]);
    oval('metal', old, [[0.096, 0.035], [0.108, 0.05], [0.124, 0.068], [0.122, 0.078], [0.09, 0.09], [0, 0.094]]);
    k.ball('metal', gold, 0.017, 0, 0.044, -0.108, 1, 1.15, 0.5, 12);
    const peak = new THREE.Shape();
    peak.moveTo(-0.088, 0.03);
    peak.bezierCurveTo(-0.085, 0.135, 0.085, 0.135, 0.088, 0.03);
    peak.bezierCurveTo(0.05, 0.095, -0.05, 0.095, -0.088, 0.03);
    k.add('metal', dark, cutout(peak, 0.009, 0.003, 12), 0, 0.0, -0.032, -0.2, 0, 0);
  });
}

/** A plinth, square, `h` high: black, a brass line top and foot. */
export function plinth(k: PK, w: number, h: number): void {
  k.box('satin', A.black, w, h - 0.12, w, 0, h / 2, 0, 0, 0, 0, 0.004);
  k.box('satin', A.black, w + 0.05, 0.06, w + 0.05, 0, 0.03, 0, 0, 0, 0, 0.01);
  k.box('satin', A.black, w + 0.04, 0.05, w + 0.04, 0, h - 0.025, 0, 0, 0, 0, 0.012);
  for (const y of [0.068, h - 0.058]) k.box('metal', A.brass, w + 0.014, 0.012, w + 0.014, 0, y, 0, 0, 0, 0, 0.003);
}

// ------------------------------------------------------------------ galley

/** The front of a galley cart, 0.38 × 0.78, on z = 0: its door, the red latch, louvres, the airline's crest. */
export function cartFace(k: PK): void {
  k.box('satin', A.alu, 0.38, 0.78, 0.014, 0, 0.39, 0.0, 0, 0, 0, 0.005);
  k.box('satin', shade(A.alu, 1.12), 0.33, 0.62, 0.008, 0, 0.4, 0.009, 0, 0, 0, 0.004);
  k.box('metal', A.steel, 0.36, 0.02, 0.02, 0, 0.752, 0.012, 0, 0, 0, 0.005);
  k.box('satin', A.dark, 0.085, 0.05, 0.014, 0.1, 0.665, 0.013, 0, 0, 0, 0.005);
  k.box('satin', A.red, 0.05, 0.022, 0.012, 0.1, 0.665, 0.024, 0, 0, 0, 0.004);
  for (let i = 0; i < 4; i++) k.box('satin', A.dark, 0.16, 0.006, 0.004, -0.06, 0.13 + i * 0.016, 0.0135, 0, 0, 0, 0);
  k.box('satin', A.navy, 0.1, 0.1, 0.002, -0.06, 0.44, 0.0138, 0, 0, HP / 2, 0);
  k.box('metal', A.brass, 0.05, 0.05, 0.002, -0.06, 0.44, 0.0152, 0, 0, HP / 2, 0);
}

/** A cart out on the floor, 0.4 × 0.8 and 1.0 high, its door at +Z: on four castors, a tray of cups and a pot on it. */
export function cart(k: PK, laid: boolean): void {
  k.box('satin', A.alu, 0.38, 0.86, 0.78, 0, 0.54, 0, 0, 0, 0, 0.012);
  k.in(0, 0.13, 0.392, 0, 0, 0, () => cartFace(k));
  k.in(0, 0.13, -0.392, 0, Math.PI, 0, () => cartFace(k));
  for (const s of [-1, 1]) {
    for (const y of [0.3, 0.55, 0.8]) k.box('satin', shade(A.alu, 0.88), 0.004, 0.012, 0.7, s * 0.191, y, 0, 0, 0, 0, 0);
    k.box('satin', A.dark, 0.012, 0.04, 0.8, s * 0.194, 0.16, 0, 0, 0, 0, 0.004);
    for (const t of [-1, 1]) {
      k.cyl('satin', 0x101113, 0.042, 0.042, 0.026, s * 0.15, 0.043, t * 0.31, 0, 0, HP, 16);
      k.cyl('metal', A.steel, 0.018, 0.018, 0.03, s * 0.15, 0.043, t * 0.31, 0, 0, HP, 10);
      k.box('metal', A.steel, 0.045, 0.06, 0.05, s * 0.15, 0.09, t * 0.31, 0, 0, 0, 0.006);
    }
  }
  // Brake and go, along the foot
  k.box('satin', A.red, 0.07, 0.014, 0.045, -0.05, 0.105, 0.41, 0.2, 0, 0, 0.004);
  k.box('satin', A.green, 0.07, 0.014, 0.045, 0.05, 0.105, 0.41, 0.2, 0, 0, 0.004);
  // The top: a lip all round
  k.box('satin', A.navy, 0.36, 0.01, 0.76, 0, 0.975, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('satin', A.alu, 0.014, 0.034, 0.8, s * 0.194, 0.985, 0, 0, 0, 0, 0.005);
    k.box('satin', A.alu, 0.4, 0.034, 0.014, 0, 0.985, s * 0.394, 0, 0, 0, 0.005);
  }
  if (!laid) {
    k.box('matte', A.linen, 0.3, 0.05, 0.4, 0, 1.005, -0.08, 0, 0.04, 0, 0.012);
    return;
  }
  k.turn('metal', A.steel, [[0, 0], [0.055, 0], [0.062, 0.02], [0.058, 0.17], [0.04, 0.2], [0.036, 0.215], [0, 0.22]], 0.05, 0.98, -0.24, 20);
  k.hose('satin', A.black, [[0.1, 1.15, -0.24], [0.15, 1.14, -0.24], [0.155, 1.06, -0.24], [0.108, 1.03, -0.24]], 0.009, 12, 7);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) k.turn('satin', A.linen, [[0.022, 0], [0.034, 0.062], [0.031, 0.062], [0.02, 0.006]], -0.1 + (i % 2) * 0.085, 0.98 + j * 0.02, -0.05 + i * 0.09, 12);
  k.box('satin', 0xe28a1c, 0.09, 0.2, 0.075, 0.09, 1.08, 0.1, 0, 0.2, 0, 0.006);
  k.box('satin', 0xf2f2ec, 0.092, 0.05, 0.077, 0.09, 1.1, 0.1, 0, 0.2, 0, 0);
  k.box('matte', A.linen, 0.12, 0.03, 0.12, -0.08, 0.995, 0.28, 0, 0.1, 0, 0.006);
}

/** A worktop unit against a wall (its back z = 0, its front +Z), `w` wide, `d` deep, 0.95 high, with bays for `n` carts, and the carts in them. */
export function galleyBase(k: PK, w: number, d: number, n: number): void {
  k.box('satin', A.gun, w, 0.93, d - 0.03, 0, 0.465, (d - 0.03) / 2, 0, 0, 0, 0);
  k.box('satin', A.black, w - 0.02, 0.1, 0.01, 0, 0.05, d - 0.028, 0, 0, 0, 0);
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * bw;
    k.box('satin', 0x0c0d0f, bw - 0.05, 0.84, 0.006, x, 0.46, d - 0.028, 0, 0, 0, 0);
    // (two to a bay where there's room for two)
    const pair = bw > 0.8;
    for (const dx of pair ? [-0.2, 0.2] : [0]) k.in(x + dx, 0.05, d - 0.018, 0, 0, 0, () => cartFace(k));
    // The quarter-turn catches that hold them in
    for (const s of pair ? [-0.2, 0.2] : [0]) k.box('satin', A.red, 0.05, 0.018, 0.02, x + s, 0.875, d - 0.012, 0, 0, 0, 0.005);
  }
  for (let i = 0; i <= n; i++) k.box('satin', A.alu, 0.04, 0.93, 0.035, -w / 2 + Math.min(w - 0.02, Math.max(0.02, i * bw)), 0.465, d - 0.016, 0, 0, 0, 0.006);
  k.box('satin', A.alu, w, 0.035, 0.035, 0, 0.915, d - 0.016, 0, 0, 0, 0.006);
}

/** An oven's front, 0.52 × 0.5, on z = 0: its window with the light on in it, its bar of a handle, its controls. */
export function oven(k: PK, hot: boolean): void {
  k.box('satin', A.dark, 0.52, 0.5, 0.02, 0, 0, 0.0, 0, 0, 0, 0.008);
  k.print('oven', 0.4, 0.075, 0, 0.195, 0.0108, 0, 0, 0, true);
  k.box('metal', A.steel, 0.5, 0.35, 0.012, 0, -0.05, 0.012, 0, 0, 0, 0.01);
  k.box('satin', 0x08090a, 0.42, 0.25, 0.006, 0, -0.07, 0.017, 0, 0, 0, 0.004);
  if (hot) {
    k.add('glow', 0xffffff, fade(new THREE.PlaneGeometry(0.38, 0.2, 1, 4), 0x7a2c08, 0xffb050), 0, -0.07, 0.0206);
    for (const y of [-0.12, -0.05]) k.box('satin', 0x1a120c, 0.38, 0.006, 0.002, 0, y, 0.0216, 0, 0, 0, 0);
  }
  k.rod('metal', A.steel, [-0.2, 0.09, 0.05], [0.2, 0.09, 0.05], 0.009, 10);
  for (const s of [-1, 1]) k.rod('metal', A.steel, [s * 0.18, 0.09, 0.015], [s * 0.18, 0.09, 0.05], 0.007, 7);
}

/** A locker door on a galley's upper row, w × h on z = 0. */
export function lockerDoor(k: PK, w: number, h: number): void {
  k.box('satin', shade(A.alu, 1.06), w, h, 0.016, 0, 0, 0, 0, 0, 0, 0.006);
  k.box('satin', A.dark, 0.09, 0.034, 0.008, 0, -h / 2 + 0.05, 0.01, 0, 0, 0, 0.004);
  k.box('metal', A.steel, 0.07, 0.014, 0.012, 0, -h / 2 + 0.05, 0.016, 0, 0, 0, 0.004);
}

/** An aircraft's coffee maker, let into a wall, its front +Z: a pot under its spout. 0.3 wide, 0.42 high, foot at y = 0. */
export function brewer(k: PK): void {
  k.box('satin', A.dark, 0.3, 0.42, 0.2, 0, 0.21, 0.1, 0, 0, 0, 0.012);
  k.box('satin', 0x090a0b, 0.22, 0.2, 0.01, 0, 0.14, 0.199, 0, 0, 0, 0);
  k.box('metal', A.steel, 0.26, 0.02, 0.17, 0, 0.012, 0.25, 0, 0, 0, 0.005);
  k.box('metal', A.steel, 0.12, 0.05, 0.12, 0, 0.255, 0.24, 0, 0, 0, 0.01);
  k.turn('glass', 0, [[0.05, 0], [0.072, 0.03], [0.07, 0.09], [0.045, 0.14], [0.048, 0.15]], 0, 0.024, 0.26, 18);
  k.turn('satin', 0x24130a, [[0, 0.004], [0.049, 0.004], [0.069, 0.03], [0.067, 0.082], [0, 0.082]], 0, 0.024, 0.26, 18);
  k.hose('satin', A.black, [[0.065, 0.13, 0.26], [0.115, 0.12, 0.27], [0.11, 0.06, 0.27], [0.07, 0.05, 0.265]], 0.0075, 12, 6);
  k.leds([0x6dffa8, 0xffb83a, 0xffffff], -0.05, 0.36, 0.2008, 0.05, 0.02, 0.012, 0);
}

// ----------------------------------------------------------------- bedroom

/** A bed, its head at −Z against a buttoned headboard: `w` × `len`, its duvet turned back, a throw across its foot. Its top at 0.62. */
export function bed(k: PK, w: number, len: number, head: number, c = A.navy): void {
  const h = len / 2;
  k.box('satin', A.walnutDark, w - 0.16, 0.1, len - 0.16, 0, 0.05, 0.02, 0, 0, 0, 0);
  k.box('glow', A.warm, w - 0.14, 0.006, 0.006, 0, 0.094, h - 0.06, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('glow', A.warm, 0.006, 0.006, len - 0.16, s * (w / 2 - 0.076), 0.094, 0.02, 0, 0, 0, 0);
  k.box('satin', A.walnut, w, 0.24, len, 0, 0.22, 0, 0, 0, 0, 0.014);
  veneer(k, w - 0.04, 0.2, 0, 0.22, h + 0.0006, 0, 0, 0, true);
  for (const s of [-1, 1]) veneer(k, len - 0.04, 0.2, s * (w / 2 + 0.0006), 0.22, 0, 0, s * HP, 0, true);
  k.add('matte', A.linen, soft(w - 0.05, 0.22, len - 0.06, 0.07), 0, 0.44, 0.01);
  // The duvet, over the sides; its turned-back edge; the throw
  k.add('matte', 0xe6e0d4, plump(w + 0.05, 0.3, len * 0.7, { n: 7, crown: 0.12, seg: [14, 4, 14] }), 0, 0.46, len * 0.15);
  k.add('matte', A.linen, plump(w + 0.06, 0.16, 0.3, { n: 5, crown: 0.08, seg: [14, 4, 8] }), 0, 0.555, -len * 0.16);
  k.add('satin', c, plump(w + 0.09, 0.3, 0.52, { n: 7, crown: 0.13, seg: [14, 4, 10] }), 0, 0.472, len * 0.33);
  for (const z of [len * 0.33 - 0.25, len * 0.33 + 0.25]) k.box('metal', A.brass, w * 0.9, 0.003, 0.016, 0, 0.6235, z, 0, 0, 0, 0);
  // Pillows: a pair stood up against the headboard in silk
  for (const s of [-1, 1]) {
    k.add('matte', A.linen, plump(w * 0.44, 0.15, 0.36, { n: 3.2, seg: [10, 4, 8] }), s * w * 0.235, 0.6, -h + 0.42, 0.12, s * 0.04, 0);
    k.add('satin', s < 0 ? c : A.cognac, plump(w * 0.36, 0.3, 0.11, { n: 3.2, seg: [9, 7, 4] }), s * w * 0.22, 0.72, -h + 0.19, -0.3, 0, s * 0.05);
  }
  // The headboard
  k.box('satin', A.walnut, w + 0.12, head, 0.05, 0, head / 2, -h - 0.02, 0, 0, 0, 0.01);
  k.add('satin', A.cream, tufted(w + 0.02, head - 0.42, 0.06, 0.17), 0, 0.38 + (head - 0.42) / 2, -h + 0.006);
  for (const [x, y] of buttons(w + 0.02, head - 0.42, 0.17)) k.ball('satin', A.cognac, 0.01, x, y + 0.38 + (head - 0.42) / 2, -h + 0.03, 1, 1, 0.6, 7);
  k.box('metal', A.brass, w + 0.13, 0.014, 0.07, 0, head, -h - 0.015, 0, 0, 0, 0.004);
  for (const s of [-1, 1]) k.box('metal', A.brass, 0.014, head - 0.36, 0.07, s * (w / 2 + 0.055), 0.36 + (head - 0.36) / 2, -h - 0.015, 0, 0, 0, 0.004);
}

/** A long buttoned stool for a bed's foot, along X. */
export function bedBench(k: PK, w: number, c = A.cognac): void {
  for (const s of [-1, 1]) for (const t of [-1, 1]) k.turn('metal', A.brass, [[0, 0], [0.012, 0], [0.019, 0.24], [0, 0.24]], s * (w / 2 - 0.07), 0, t * 0.13, 10);
  k.box('satin', A.walnut, w, 0.05, 0.38, 0, 0.255, 0, 0, 0, 0, 0.008);
  k.add('satin', c, plump(w, 0.15, 0.4, { n: 8, crown: 0.16, seg: [14, 4, 8] }), 0, 0.345, 0);
  for (let i = 0; i < 5; i++) k.ball('satin', shade(c, 0.6), 0.012, (i - 2) * (w / 5.4), 0.427, 0, 1, 0.5, 1, 8);
}

/** A wardrobe, its back on z = 0: `w` wide, `d` deep, `h` high, panelled doors, long pulls, a lamp under its cornice. */
export function wardrobe(k: PK, w: number, d: number, h: number, doors: number): void {
  k.box('satin', A.walnutDark, w - 0.04, 0.08, d - 0.05, 0, 0.04, (d - 0.05) / 2, 0, 0, 0, 0);
  k.box('satin', A.walnut, w, h - 0.14, d - 0.024, 0, 0.08 + (h - 0.14) / 2, (d - 0.024) / 2, 0, 0, 0, 0.005);
  for (const s of [-1, 1]) veneer(k, d - 0.04, h - 0.18, s * (w / 2 + 0.0006), h / 2, d / 2 - 0.012, 0, s * HP);
  k.box('satin', A.walnut, w + 0.03, 0.06, d + 0.03, 0, h - 0.03, d / 2 + 0.005, 0, 0, 0, 0.014);
  k.box('metal', A.brass, w + 0.01, 0.01, d + 0.012, 0, h - 0.066, d / 2, 0, 0, 0, 0.003);
  const dw = w / doors;
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + (i + 0.5) * dw;
    const hh = h - 0.18;
    const y = 0.09 + hh / 2;
    board(k, dw - 0.006, hh, 0.022, x, y, d - 0.012);
    // Two raised panels to a door, brass let in round each
    for (const [py, ph] of [[y + hh * 0.21, hh * 0.5], [y - hh * 0.27, hh * 0.36]]) {
      k.box('metal', A.brass, dw - 0.09, ph, 0.003, x, py, d + 0.0005, 0, 0, 0, 0);
      k.box('satin', A.walnut, dw - 0.104, ph - 0.014, 0.007, x, py, d + 0.0014, 0, 0, 0, 0.002);
      veneer(k, dw - 0.112, ph - 0.022, x, py, d + 0.0055);
    }
    pull(k, x + (i % 2 ? -1 : 1) * (dw / 2 - 0.028), 1.05, d, 0.42, true);
  }
}

/** A basin in a cupboard along X, its back on z = 0: `w` wide, 0.58 deep; a mirror over it with light round it. */
export function vanity(k: PK, w: number): void {
  k.box('satin', A.walnutDark, w - 0.06, 0.1, 0.48, 0, 0.05, 0.25, 0, 0, 0, 0);
  k.box('satin', A.walnut, w - 0.02, 0.7, 0.54, 0, 0.45, 0.27, 0, 0, 0, 0.004);
  for (const s of [-1, 1]) {
    k.in(s * (w / 4 - 0.004), 0.45, 0.552, 0, 0, 0, () => {
      board(k, w / 2 - 0.024, 0.66, 0.02, 0, 0, 0);
      pull(k, -s * (w / 4 - 0.05), 0.12, 0.01, 0.16, true);
    });
    veneer(k, 0.52, 0.68, s * (w / 2 - 0.0094), 0.45, 0.27, 0, s * HP);
  }
  k.box('satin', A.marble, w, 0.045, 0.6, 0, 0.8275, 0.3, 0, 0, 0, 0.007);
  k.add('label', 0xffffff, k.cut(new THREE.PlaneGeometry(w - 0.02, 0.58), 'slab'), 0, 0.8508, 0.3, -HP);
  k.box('satin', A.marble, w, 0.1, 0.02, 0, 0.9, 0.012, 0, 0, 0, 0.004);
  // The basin: a bowl stood on the top
  k.turn('satin', 0xf4f2ec, [[0, 0.004], [0.1, 0.004], [0.17, 0.05], [0.205, 0.115], [0.198, 0.118], [0.16, 0.06], [0.09, 0.02], [0, 0.016]], 0, 0.85, 0.31, 32);
  k.cyl('metal', A.brass, 0.018, 0.018, 0.004, 0, 0.8685, 0.31, 0, 0, 0, 14);
  k.turn('metal', A.brass, [[0.026, 0], [0.022, 0.01], [0.014, 0.02], [0.012, 0.2]], 0, 0.85, 0.075, 14);
  k.hose('metal', A.brass, [[0, 1.03, 0.075], [0, 1.09, 0.09], [0, 1.1, 0.15], [0, 1.075, 0.21], [0, 1.04, 0.225]], 0.011, 18, 8);
  for (const s of [-1, 1]) {
    k.turn('metal', A.brass, [[0.022, 0], [0.018, 0.01], [0.012, 0.04], [0, 0.044]], s * 0.13, 0.85, 0.08, 12);
    k.rod('metal', A.brass, [s * 0.13 - 0.03, 0.9, 0.08], [s * 0.13 + 0.03, 0.9, 0.08], 0.006, 7);
  }
  // Soap in its dish, a rolled towel or three
  k.box('satin', A.brass, 0.1, 0.012, 0.07, -w / 2 + 0.16, 0.857, 0.3, 0, 0.2, 0, 0.004);
  k.add('satin', 0xe8d6c0, plump(0.07, 0.024, 0.045, { n: 4 }), -w / 2 + 0.16, 0.874, 0.3, 0, 0.2);
  for (const [x, y] of [[0, 0], [0.09, 0], [0.045, 0.074]]) k.cyl('matte', A.linen, 0.042, 0.042, 0.26, w / 2 - 0.2 + x, 0.893 + y, 0.3, HP, 0, 0, 16);
  // The mirror
  k.box('metal', A.brass, w - 0.14, 0.78, 0.014, 0, 1.42, 0.02, 0, 0, 0, 0.004);
  k.box('glow', 0xfff0d6, w - 0.17, 0.75, 0.004, 0, 1.42, 0.028, 0, 0, 0, 0);
  k.box('metal', 0xe8eef2, w - 0.24, 0.68, 0.006, 0, 1.42, 0.032, 0, 0, 0, 0.002);
}

/** The gold lavatory, its cistern's back on z = 0. */
export function lavatory(k: PK): void {
  const g = A.brass;
  // Foot, bowl and rim: rounds, drawn out front to back
  const oval = (pts: [number, number][], c: number, f: 'metal' | 'satin' = 'metal'): void => {
    k.in(0, 0, 0.41, 0, 0, 0, () => {
      const v = pts.map(([r, y]) => new THREE.Vector2(r, y));
      const l = new THREE.LatheGeometry(v, 26);
      k.add(f, c, l, 0, 0, 0, 0, 0, 0, 0.86, 1, 1.16);
    });
  };
  oval([[0.13, 0], [0.13, 0.02], [0.1, 0.06], [0.095, 0.14], [0.14, 0.24], [0.195, 0.34], [0.205, 0.385], [0.2, 0.4], [0.16, 0.4], [0.14, 0.33], [0.06, 0.22], [0, 0.2]], g);
  k.in(0, 0, 0.41, 0, 0, 0, () => {
    k.add('satin', 0xf4f0e6, new THREE.TorusGeometry(0.178, 0.026, 8, 30), 0, 0.41, 0, HP, 0, 0, 0.88, 1.16, 0.5);
  });
  k.in(0, 0.42, 0.18, -0.12, 0, 0, () => k.add('satin', 0xf4f0e6, soft(0.35, 0.44, 0.026, 0.012), 0, 0.22, 0));
  k.box('metal', g, 0.16, 0.34, 0.16, 0, 0.17, 0.12, 0, 0, 0, 0.03);
  k.add('metal', g, soft(0.42, 0.38, 0.15, 0.03), 0, 0.61, 0.08);
  k.add('metal', g, soft(0.44, 0.035, 0.17, 0.012), 0, 0.815, 0.082);
  k.cyl('satin', 0xf4f0e6, 0.028, 0.028, 0.01, 0, 0.836, 0.085, 0, 0, 0, 18);
  // Paper on its holder, on the wall beside it
  k.rod('metal', g, [0.32, 0.72, 0.0], [0.32, 0.72, 0.06], 0.007, 7);
  k.rod('metal', g, [0.32, 0.72, 0.06], [0.45, 0.72, 0.06], 0.006, 7);
  k.cyl('matte', A.linen, 0.052, 0.052, 0.1, 0.385, 0.72, 0.06, 0, 0, HP, 20);
  k.box('matte', A.linen, 0.1, 0.1, 0.0015, 0.385, 0.67, 0.112, 0.02, 0, 0, 0);
}

/** A glass shower across a corner: w (x) × d (z), a rose, a tray, its door ajar. Its walls at −X and −Z. */
export function shower(k: PK, w: number, d: number): void {
  const H = 2.0;
  k.box('satin', A.marble, w, 0.05, d, 0, 0.025, 0, 0, 0, 0, 0.01);
  k.cyl('metal', A.brass, 0.045, 0.045, 0.004, 0, 0.052, 0, 0, 0, 0, 18);
  k.box('glass', 0, 0.01, H - 0.05, d, w / 2, H / 2 + 0.02, 0, 0, 0, 0, 0);
  k.box('glass', 0, w - 0.58, H - 0.05, 0.01, -w / 2 + (w - 0.58) / 2, H / 2 + 0.02, d / 2, 0, 0, 0, 0);
  k.box('glass', 0, 0.56, H - 0.07, 0.01, w / 2 - 0.28, H / 2 + 0.02, d / 2 + 0.004, 0, 0, 0, 0);
  for (const y of [0.055, H]) {
    k.box('metal', A.brass, 0.022, 0.022, d + 0.02, w / 2, y, 0, 0, 0, 0, 0.004);
    k.box('metal', A.brass, w, 0.022, 0.022, 0, y, d / 2, 0, 0, 0, 0.004);
  }
  k.box('metal', A.brass, 0.022, H, 0.022, w / 2, H / 2, d / 2, 0, 0, 0, 0.004);
  pull(k, w / 2 - 0.5, 1.05, d / 2 + 0.01, 0.3, true);
  k.rod('metal', A.brass, [-w / 2 + 0.06, 1.0, -d / 2 + 0.06], [-w / 2 + 0.06, 2.05, -d / 2 + 0.06], 0.011, 9);
  k.hose('metal', A.brass, [[-w / 2 + 0.06, 2.05, -d / 2 + 0.06], [-w / 2 + 0.12, 2.12, -d / 2 + 0.12], [-w / 2 + 0.26, 2.12, -d / 2 + 0.26], [-w / 2 + 0.3, 2.08, -d / 2 + 0.3]], 0.011, 16, 8);
  k.turn('metal', A.brass, [[0, 0], [0.11, 0], [0.112, 0.01], [0.02, 0.026], [0, 0.028]], -w / 2 + 0.3, 2.05, -d / 2 + 0.3, 26);
  for (const y of [1.0, 1.16]) k.cyl('metal', A.brass, 0.028, 0.028, 0.03, -w / 2 + 0.06, y, -d / 2 + 0.085, HP, 0, 0, 16);
}

// ----------------------------------------------------------------- the desk

/** A pedestal desk along X, its sitter at +Z: `w` × `d`, 0.75 high, drawers each side of the kneehole, leather let into its top. */
export function desk(k: PK, w: number, d: number): void {
  const pw = 0.4;
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - pw / 2 - 0.02);
    k.box('satin', A.walnutDark, pw - 0.03, 0.06, d - 0.08, x, 0.03, 0, 0, 0, 0, 0);
    k.box('satin', A.walnut, pw, 0.63, d - 0.05, x, 0.375, 0, 0, 0, 0, 0.004);
    veneer(k, d - 0.07, 0.61, x + s * (pw / 2 + 0.0006), 0.375, 0, 0, s * HP);
    for (let i = 0; i < 3; i++) {
      board(k, pw - 0.03, 0.186, 0.016, x, 0.165 + i * 0.202, d / 2 - 0.02, { across: true });
      pull(k, x, 0.165 + i * 0.202, d / 2 - 0.012, 0.11);
    }
  }
  k.box('satin', A.walnut, w - 0.82, 0.4, 0.02, 0, 0.48, -d / 2 + 0.06, 0, 0, 0, 0);
  k.box('satin', A.walnut, w, 0.055, d, 0, 0.7225, 0, 0, 0, 0, 0.01);
  veneer(k, w - 0.03, d - 0.03, 0, 0.7506, 0, -HP, 0, 0, true);
  k.box('metal', A.brass, w * 0.62, 0.0012, d * 0.66, 0, 0.7512, 0.02, 0, 0, 0, 0);
  k.box('satin', 0x24402f, w * 0.62 - 0.014, 0.0016, d * 0.66 - 0.014, 0, 0.7516, 0.02, 0, 0, 0, 0);
}

/** A banker's lamp: brass, a green glass hood, light under it. Along X. */
export function bankersLamp(k: PK): void {
  k.turn('metal', A.brass, [[0, 0], [0.085, 0], [0.088, 0.008], [0.07, 0.02], [0.02, 0.03], [0.011, 0.05], [0.011, 0.24], [0, 0.245]], 0, 0, 0, 24);
  for (const s of [-1, 1]) k.hose('metal', A.brass, [[0, 0.24, 0], [s * 0.06, 0.27, 0], [s * 0.115, 0.3, 0], [s * 0.12, 0.325, 0.02]], 0.006, 12, 6);
  k.in(0, 0.315, 0.03, 0, 0, HP, () => {
    k.add('satin', 0x1f6b43, new THREE.CylinderGeometry(0.07, 0.07, 0.25, 18, 1, true, -0.2, Math.PI), 0, 0, 0);
    const lit = new THREE.CylinderGeometry(0.067, 0.067, 0.248, 18, 1, true, -0.2, Math.PI);
    lit.scale(-1, 1, 1);
    lit.rotateY(Math.PI);
    k.add('glow', 0xfff2cc, lit, 0, 0, 0);
  });
  k.rod('glow', 0xfffbe8, [-0.08, 0.32, 0.035], [0.08, 0.32, 0.035], 0.012, 8);
  k.hose('metal', A.brass, [[0.05, 0.3, 0.06], [0.052, 0.25, 0.064], [0.05, 0.22, 0.062]], 0.0015, 6, 4);
}

/** A laptop, open, its screen lit, facing whoever's at +Z. */
export function laptop(k: PK, print: PlanePrint = 'laptop'): void {
  k.box('satin', 0x3b3f45, 0.33, 0.014, 0.23, 0, 0.007, 0, 0, 0, 0, 0.004);
  k.box('satin', 0x1a1c1f, 0.28, 0.0012, 0.1, 0, 0.0146, -0.03, 0, 0, 0, 0);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 12; i++) k.box('satin', 0x2c3035, 0.019, 0.0014, 0.019, -0.126 + i * 0.0229, 0.0156, -0.066 + r * 0.024, 0, 0, 0, 0);
  k.box('satin', 0x2f3338, 0.1, 0.0012, 0.06, 0, 0.0146, 0.068, 0, 0, 0, 0);
  k.in(0, 0.012, -0.115, -0.24, 0, 0, () => {
    k.box('satin', 0x3b3f45, 0.33, 0.22, 0.008, 0, 0.11, 0, 0, 0, 0, 0.003);
    k.box('satin', 0x08090a, 0.32, 0.21, 0.001, 0, 0.11, 0.0043, 0, 0, 0, 0);
    k.print(print, 0.304, 0.19, 0, 0.113, 0.0052, 0, 0, 0, true);
  });
}

/** A safe, its back on z = 0, `w` × `h` × `d`: a thick door, its dial, a wheel to swing it, hinges you could moor a boat to. */
export function safe(k: PK, w: number, h: number, d: number): void {
  k.box('satin', 0x2b3430, w, h - 0.04, d - 0.05, 0, h / 2 + 0.02, (d - 0.05) / 2, 0, 0, 0, 0.02);
  for (const s of [-1, 1]) for (const z of [0.08, d - 0.14]) k.cyl('satin', A.black, 0.03, 0.035, 0.04, s * (w / 2 - 0.06), 0.02, z, 0, 0, 0, 12);
  k.box('satin', 0x33403a, w - 0.08, h - 0.13, 0.045, 0, h / 2 + 0.02, d - 0.035, 0, 0, 0, 0.012);
  k.box('metal', A.brass, w - 0.14, h - 0.19, 0.003, 0, h / 2 + 0.02, d - 0.012, 0, 0, 0, 0);
  k.box('satin', 0x33403a, w - 0.152, h - 0.202, 0.005, 0, h / 2 + 0.02, d - 0.0105, 0, 0, 0, 0);
  const y = h / 2 + 0.08;
  k.cyl('metal', A.steel, 0.06, 0.064, 0.022, 0.1, y, d, HP, 0, 0, 28);
  k.cyl('satin', A.black, 0.045, 0.045, 0.012, 0.1, y, d + 0.012, HP, 0, 0, 28);
  for (let i = 0; i < 20; i++) k.box('satin', A.linen, 0.0018, 0.008, 0.001, 0.1 + Math.sin(i * 0.314) * 0.039, y + Math.cos(i * 0.314) * 0.039, d + 0.0185, 0, 0, -i * 0.314, 0);
  k.cyl('metal', A.steel, 0.02, 0.024, 0.03, 0.1, y, d + 0.02, HP, 0, 0, 18);
  // The wheel: five spokes, knobbed
  k.cyl('metal', A.brass, 0.026, 0.026, 0.05, -0.1, y - 0.02, d + 0.02, HP, 0, 0, 16);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.2566 + 0.3;
    k.rod('metal', A.brass, [-0.1, y - 0.02, d + 0.034], [-0.1 + Math.cos(a) * 0.085, y - 0.02 + Math.sin(a) * 0.085, d + 0.034], 0.007, 7);
    k.ball('metal', A.brass, 0.013, -0.1 + Math.cos(a) * 0.09, y - 0.02 + Math.sin(a) * 0.09, d + 0.034, 1, 1, 1, 9);
  }
  for (const v of [0.24, h - 0.16]) k.cyl('metal', A.steel, 0.018, 0.018, 0.1, w / 2 - 0.028, v, d - 0.012, 0, 0, 0, 12);
}

/** A shredder, its back on z = 0: a bin with a window full of shreds, a sheet half way in, the last of it hanging out. */
export function shredder(k: PK): void {
  const r = dice(77);
  k.box('satin', A.dark, 0.4, 0.44, 0.28, 0, 0.23, 0.14, 0, 0, 0, 0.012);
  k.box('satin', A.linen, 0.26, 0.24, 0.004, 0, 0.2, 0.2805, 0, 0, 0, 0);
  for (let i = 0; i < 40; i++) k.box('matte', [0xf4f1ea, 0xd8d4c8, 0xc0c8d4][i % 3], 0.006, 0.06 + r() * 0.07, 0.003, (r() - 0.5) * 0.23, 0.12 + r() * 0.16, 0.283, 0, 0, (r() - 0.5) * 2.6, 0);
  k.box('glass', 0, 0.28, 0.26, 0.004, 0, 0.2, 0.287, 0, 0, 0, 0);
  k.box('satin', A.black, 0.42, 0.13, 0.3, 0, 0.51, 0.15, 0, 0, 0, 0.02);
  k.box('metal', A.gun, 0.28, 0.004, 0.02, 0, 0.576, 0.14, 0, 0, 0, 0);
  k.box('matte', 0xf5f3ee, 0.2, 0.17, 0.0012, 0, 0.655, 0.14, 0.05, 0, 0.03, 0);
  for (let i = 0; i < 9; i++) k.box('satin', 0x6a7078, 0.1 + r() * 0.05, 0.003, 0.0004, -0.02, 0.6 + i * 0.014, 0.1412, 0.05, 0, 0.03, 0);
  k.leds([0x40ff80, 0xffb83a], 0.12, 0.53, 0.3008, 0.03, 0.014, 0.008, 0.6);
}

// --------------------------------------------------------------- boardroom

/** A long table's plan: straight-sided, a little fuller in the middle, its ends round. Along Z. */
export function boatPlan(w: number, len: number, inset = 0): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2 - inset;
  const e = len / 2 - inset;
  const n = x * 0.86;
  s.moveTo(-n, -e + 0.3);
  s.quadraticCurveTo(-x * 1.06, 0, -n, e - 0.3);
  s.bezierCurveTo(-n * 0.94, e - 0.04, -n * 0.5, e, 0, e);
  s.bezierCurveTo(n * 0.5, e, n * 0.94, e - 0.04, n, e - 0.3);
  s.quadraticCurveTo(x * 1.06, 0, n, -e + 0.3);
  s.bezierCurveTo(n * 0.94, -e + 0.04, n * 0.5, -e, 0, -e);
  s.bezierCurveTo(-n * 0.5, -e, -n * 0.94, -e + 0.04, -n, -e + 0.3);
  return s;
}

/** What holds the long table up and runs down its middle: drums of black and brass; the leather runner with its sockets, a microphone to each pair of places. */
export function boardTableParts(k: PK, w: number, len: number, places: number[], z0: number): void {
  for (const z of [-len * 0.34, 0, len * 0.34]) {
    k.box('satin', A.black, 0.4, 0.7, 0.8, 0, 0.36, z, 0, 0, 0, 0.05);
    k.box('metal', A.brass, 0.47, 0.018, 0.87, 0, 0.01, z, 0, 0, 0, 0.006);
    k.box('metal', A.brass, 0.41, 0.014, 0.81, 0, 0.14, z, 0, 0, 0, 0.004);
    k.box('satin', A.walnut, 0.7, 0.04, 1.2, 0, 0.72, z, 0, 0, 0, 0.01);
  }
  // The line of brass let in all round
  const pts = boatPlan(w, len, 0.075).getPoints(16).map((p) => [p.x, 0.7906, p.y] as P3);
  k.hose('metal', A.brass, [...pts, pts[0]], 0.0045, 260, 5);
  k.box('satin', A.black, 0.19, 0.004, len - 1.3, 0, 0.7915, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('metal', A.brass, 0.005, 0.006, len - 1.3, s * 0.097, 0.7915, 0, 0, 0, 0, 0);
  places.forEach((pz, i) => {
    const z = pz - z0;
    if (i % 2) {
      // A flip-up of sockets
      k.box('metal', A.gun, 0.12, 0.004, 0.16, 0, 0.7945, z, 0, 0, 0, 0.0015);
      for (const d of [-0.04, 0.04]) k.cyl('satin', A.black, 0.022, 0.022, 0.003, 0, 0.797, z + d, 0, 0, 0, 16);
    } else {
      k.turn('satin', A.dark, [[0, 0], [0.036, 0], [0.038, 0.01], [0.02, 0.018], [0, 0.018]], 0, 0.793, z, 18);
      k.hose('metal', A.gun, [[0, 0.81, z], [0, 0.9, z], [-0.03, 0.98, z], [-0.075, 1.02, z]], 0.0035, 14, 5);
      k.rod('satin', A.black, [-0.075, 1.02, z], [-0.115, 1.035, z], 0.008, 8);
      k.leds([0xff4030], 0.02, 0.812, z, 0.01, 0.007, 0.007, 0);
    }
  });
}

/** A place at the table, whoever sits there at −X: a leather folder and its pen, a glass on its coaster, his card. */
export function place(k: PK, name: PlanePrint | null): void {
  k.box('satin', A.navy, 0.23, 0.012, 0.31, -0.02, 0.006, 0, 0, 0, 0, 0.004);
  k.box('matte', 0xf2efe6, 0.222, 0.006, 0.302, -0.02, 0.0065, 0, 0, 0, 0, 0);
  k.box('metal', A.brass, 0.05, 0.0012, 0.05, -0.02, 0.0125, 0, 0, HP / 2, 0, 0);
  k.rod('satin', A.black, [0.11, 0.006, -0.07], [0.11, 0.006, 0.07], 0.005, 8);
  k.rod('metal', A.brass, [0.11, 0.006, 0.045], [0.11, 0.006, 0.078], 0.0053, 8);
  k.cyl('satin', A.walnutDark, 0.045, 0.045, 0.005, 0.06, 0.0025, 0.23, 0, 0, 0, 20);
  k.turn('glass', 0, [[0, 0.004], [0.03, 0.004], [0.034, 0.1], [0.032, 0.1], [0.028, 0.012], [0, 0.012]], 0.06, 0.005, 0.23, 16);
  if (name) for (const s of [-1, 1]) k.in(0.17 + s * 0.012, 0.028, 0, 0, s * HP, 0, () => k.in(0, 0, 0, -0.4, 0, 0, () => {
    k.box('matte', 0xfdfbf4, 0.17, 0.062, 0.0014, 0, 0, 0, 0, 0, 0, 0);
    k.print(name, 0.16, 0.054, 0, 0, 0.0014);
  }));
}

/** A television on a wall, w × h, light spilling round it from behind. */
export function screen(k: PK, print: PlanePrint, w: number, h: number): void {
  k.box('glow', 0x5a86c8, w - 0.12, h - 0.12, 0.012, 0, 0, 0.012, 0, 0, 0, 0);
  k.box('satin', 0x0c0d0f, w, h, 0.028, 0, 0, 0.036, 0, 0, 0, 0.006);
  k.print(print, w - 0.03, h - 0.03, 0, 0, 0.0508, 0, 0, 0, true);
  k.box('metal', A.gun, w, 0.006, 0.03, 0, -h / 2, 0.036, 0, 0, 0, 0);
}

/** The security post: a console along X, its man at +Z, `w` long, 0.55 deep, its back on z = 0; keys, a stick, radios charging. */
export function console(k: PK, w: number): void {
  k.box('satin', A.black, w - 0.06, 0.1, 0.5, 0, 0.05, 0.3, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('satin', A.dark, 0.44, 0.68, 0.62, s * (w / 2 - 0.24), 0.42, 0.33, 0, 0, 0, 0.006);
    for (let i = 0; i < 2; i++) {
      k.box('satin', 0x30343a, 0.4, 0.3, 0.014, s * (w / 2 - 0.24), 0.25 + i * 0.32, 0.645, 0, 0, 0, 0.005);
      k.box('metal', A.steel, 0.14, 0.012, 0.014, s * (w / 2 - 0.24), 0.36 + i * 0.32, 0.656, 0, 0, 0, 0.003);
    }
  }
  k.box('satin', A.dark, w - 0.9, 0.5, 0.02, 0, 0.5, 0.12, 0, 0, 0, 0);
  k.box('satin', A.walnut, w, 0.035, 0.72, 0, 0.7925, 0.36, 0, 0, 0, 0.008);
  veneer(k, w - 0.02, 0.7, 0, 0.8106, 0.36, -HP, 0, 0, true);
  // A keyboard, its near edge to him; the stick that steers the cameras; a mug
  k.in(0.05, 0.812, 0.5, 0, 0, 0, () => {
    k.box('satin', A.black, 0.42, 0.014, 0.14, 0, 0.007, 0, 0.05, 0, 0, 0.004);
    for (let r = 0; r < 4; r++) for (let i = 0; i < 14; i++) k.box('satin', 0x3a3f46, 0.022, 0.007, 0.022, -0.182 + i * 0.028, 0.018 + (1.5 - r) * 0.0014, -0.042 + r * 0.028, 0.05, 0, 0, 0.002);
  });
  k.in(0.45, 0.81, 0.46, 0, 0, 0, () => {
    k.box('satin', A.black, 0.16, 0.04, 0.16, 0, 0.02, 0, 0, 0, 0, 0.01);
    k.turn('satin', 0x26292e, [[0.034, 0], [0.012, 0.03], [0.009, 0.08], [0, 0.082]], 0, 0.04, 0.01, 14);
    k.ball('satin', A.red, 0.018, 0, 0.128, 0.01, 1, 1, 1, 12);
    k.leds([0x40ff80, 0xffb83a, 0xff4030], -0.03, 0.03, 0.0806, 0.03, 0.012, 0.008, 0.8);
  });
  k.turn('satin', A.linen, [[0, 0], [0.036, 0], [0.04, 0.008], [0.04, 0.095], [0.036, 0.095], [0.035, 0.012], [0, 0.01]], -0.45, 0.81, 0.5, 18);
  k.cyl('satin', 0x2a160c, 0.0355, 0.0355, 0.002, -0.45, 0.885, 0.5, 0, 0, 0, 18);
  k.ring('satin', A.linen, 0.026, 0.006, -0.495, 0.86, 0.5, 0, 0, 0, 14, 6);
  // Radios, stood in their charger
  k.box('satin', A.dark, 0.44, 0.05, 0.12, -w / 2 + 0.32, 0.835, 0.26, 0, 0, 0, 0.01);
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + 0.17 + i * 0.1;
    k.box('satin', A.black, 0.056, 0.13, 0.036, x, 0.905, 0.26, -0.08, 0, 0, 0.008);
    k.cyl('satin', A.black, 0.005, 0.007, 0.1, x - 0.016, 1.015, 0.252, 0, 0, 0, 7);
    k.cyl('satin', A.gun, 0.008, 0.008, 0.016, x + 0.012, 0.976, 0.255, 0, 0, 0, 9);
    k.leds([i === 2 ? 0xff4030 : 0x40ff80], x, 0.94, 0.2795, 0.01, 0.008, 0.008, 0);
  }
}

/** Four camera feeds on a panel, on a wall: each `w` × `h` in its bezel. */
export function monitorWall(k: PK, w: number, h: number): void {
  k.box('satin', 0x1b1d21, w * 2 + 0.2, h * 2 + 0.2, 0.03, 0, 0, 0.015, 0, 0, 0, 0.006);
  k.box('metal', A.brass, w * 2 + 0.22, h * 2 + 0.22, 0.012, 0, 0, 0.006, 0, 0, 0, 0.003);
  (['cam0', 'cam1', 'cam2', 'cam3'] as PlanePrint[]).forEach((p, i) => {
    const x = (i % 2 ? 1 : -1) * (w / 2 + 0.025);
    const y = (i < 2 ? 1 : -1) * (h / 2 + 0.025);
    k.box('satin', 0x08090a, w, h, 0.04, x, y, 0.045, 0, 0, 0, 0.007);
    k.print(p, w - 0.04, h - 0.04, x, y, 0.0656, 0, 0, 0, true);
    k.leds([0x40ff80], x + w / 2 - 0.03, y - h / 2 + 0.009, 0.0657, 0.01, 0.008, 0.005, 0);
  });
}

/** A long low cupboard, its back on z = 0: `w` × `d`, 0.8 high. */
export function credenza(k: PK, w: number, d: number): void {
  for (const s of [-1, 1]) for (const z of [0.07, d - 0.07]) k.turn('metal', A.brass, [[0, 0], [0.012, 0], [0.018, 0.12], [0, 0.12]], s * (w / 2 - 0.08), 0, z, 10);
  k.box('satin', A.walnut, w, 0.65, d - 0.02, 0, 0.445, (d - 0.02) / 2, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) veneer(k, d - 0.04, 0.62, s * (w / 2 + 0.0006), 0.445, d / 2 - 0.01, 0, s * HP);
  const n = 4;
  const dw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * dw;
    board(k, dw - 0.008, 0.62, 0.02, x, 0.445, d - 0.01);
    pull(k, x + (i % 2 ? -1 : 1) * (dw / 2 - 0.04), 0.5, d, 0.18, true);
  }
  k.box('metal', A.brass, w + 0.004, 0.008, d + 0.004, 0, 0.772, d / 2, 0, 0, 0, 0.002);
  k.box('satin', A.marble, w + 0.02, 0.026, d + 0.02, 0, 0.788, d / 2, 0, 0, 0, 0.005);
  k.add('label', 0xffffff, k.cut(new THREE.PlaneGeometry(w, d), 'slab'), 0, 0.8016, d / 2, -HP);
}

/** This plane, in little, on a brass stand: 0.62 long, nose along −Z, climbing. */
export function planeModel(k: PK): void {
  k.turn('satin', A.walnutDark, [[0, 0], [0.11, 0], [0.11, 0.016], [0.095, 0.026], [0, 0.026]], 0, 0, 0, 26);
  k.hose('metal', A.brass, [[0, 0.02, 0.03], [0, 0.1, 0.05], [0, 0.17, 0.01]], 0.006, 12, 7);
  k.in(0, 0.2, 0, 0.16, 0, 0, () => {
    const white = 0xf2f2ee;
    const hull = (from: number, to: number, c: number, r: number): void => {
      const v = [[0, -0.31], [0.011, -0.302], [0.022, -0.284], [0.031, -0.25], [0.034, -0.21], [0.034, 0.12], [0.03, 0.19], [0.018, 0.27], [0.008, 0.31], [0, 0.312]].map(([a, b]) => new THREE.Vector2(a * r, b));
      k.add('satin', c, new THREE.LatheGeometry(v, 18, from, to - from), 0, 0, 0, HP, 0, 0);
    };
    hull(0, Math.PI * 2, white, 1);
    hull(-1.0, 1.0, A.navy, 1.012);
    for (const s of [-1, 1]) k.box('metal', A.brass, 0.0014, 0.003, 0.4, s * 0.0342, -0.004, -0.04, 0, 0, 0, 0);
    // Windows, a windscreen
    for (const s of [-1, 1]) for (let i = 0; i < 16; i++) k.box('satin', 0x22303e, 0.0012, 0.006, 0.0055, s * 0.0335, 0.0085, -0.2 + i * 0.022, 0, 0, 0, 0);
    k.box('satin', 0x1a242e, 0.034, 0.011, 0.016, 0, 0.014, -0.272, 0.5, 0, 0, 0.003);
    const vane = (pts: [number, number][], t: number): THREE.BufferGeometry => {
      const sh = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
      g.translate(0, 0, -t / 2);
      return g;
    };
    // Laid flat, a plan's own up is −Z: the nose
    for (const s of [-1, 1]) {
      const m = (p: [number, number][]): [number, number][] => (s > 0 ? p : p.map(([a, b]) => [-a, b] as [number, number]).reverse());
      k.add('satin', white, vane(m([[0.02, 0.05], [0.3, -0.12], [0.3, -0.15], [0.1, -0.075], [0.02, -0.07]]), 0.006), 0, -0.014, 0, -HP, s * -0.06, 0);
      k.add('satin', white, vane(m([[0.005, -0.215], [0.11, -0.28], [0.11, -0.3], [0.005, -0.28]]), 0.004), 0, 0.012, 0, -HP);
      k.box('satin', A.navy, 0.003, 0.03, 0.026, s * 0.302, 0.0, 0.142, 0.3, 0, 0, 0);
      k.turn('satin', white, [[0.009, -0.032], [0.0165, -0.026], [0.017, 0.006], [0.009, 0.034], [0, 0.034]], s * 0.108, -0.034, 0.0, 14, HP);
      k.cyl('metal', A.gun, 0.013, 0.013, 0.004, s * 0.108, -0.034, -0.028, HP, 0, 0, 14);
      k.box('satin', white, 0.004, 0.018, 0.03, s * 0.108, -0.022, 0.014, 0, 0, 0, 0);
    }
    k.add('satin', A.navy, vane([[0.19, 0.02], [0.27, 0.125], [0.305, 0.125], [0.285, 0.015]], 0.005), 0, 0, 0, 0, -HP, 0);
    k.box('metal', A.brass, 0.0066, 0.024, 0.024, 0, 0.09, 0.273, HP / 2, 0, 0, 0);
  });
}

// ------------------------------------------------------------ walls, ceiling

/** A picture in a gilt frame, w × h over all its picture, on a wall; `lamp`: a little brass light over it. */
export function framed(k: PK, print: PlanePrint, w: number, h: number, o: { c?: number; lamp?: boolean; f?: 'metal' | 'satin' } = {}): void {
  const f = o.f ?? 'metal';
  const c = o.c ?? A.brass;
  const t = Math.min(0.04, w * 0.09);
  for (const s of [-1, 1]) {
    k.box(f, c, t, h + t * 2, 0.026, s * (w / 2 + t / 2), 0, 0.013, 0, 0, 0, 0.008);
    k.box(f, c, w, t, 0.026, 0, s * (h / 2 + t / 2), 0.013, 0, 0, 0, 0.008);
  }
  k.print(print, w, h, 0, 0, 0.0105);
  if (o.lamp) {
    k.hose('metal', A.brass, [[0, h / 2 + t, 0.02], [0, h / 2 + t + 0.05, 0.04], [0, h / 2 + t + 0.055, 0.1]], 0.004, 10, 6);
    k.cyl('metal', A.brass, 0.013, 0.013, w * 0.55, 0, h / 2 + t + 0.05, 0.11, 0, 0, HP, 12);
    k.box('glow', A.warm, w * 0.5, 0.006, 0.012, 0, h / 2 + t + 0.038, 0.108, 0, 0, 0, 0);
  }
}

/** A sign: a thin plate, the print on it, on a wall. */
export function plate(k: PK, print: PlanePrint, w: number, h: number): void {
  k.box('metal', A.brass, w + 0.02, h + 0.02, 0.01, 0, 0, 0.005, 0, 0, 0, 0.003);
  k.print(print, w, h, 0, 0, 0.0108);
}

/** A wall light: a brass back, a tall shade alight, 0.26 high. */
export function sconce(k: PK): void {
  k.box('metal', A.brass, 0.06, 0.2, 0.012, 0, 0, 0.006, 0, 0, 0, 0.004);
  k.hose('metal', A.brass, [[0, -0.07, 0.01], [0, -0.09, 0.04], [0, -0.075, 0.062]], 0.006, 10, 6);
  k.cyl('metal', A.brass, 0.028, 0.02, 0.014, 0, -0.07, 0.062, 0, 0, 0, 16);
  k.add('glow', 0xffffff, fade(new THREE.CylinderGeometry(0.034, 0.03, 0.2, 18, 4, true), 0xffdc9c, 0xffb868), 0, 0.04, 0.062);
  k.cyl('glow', 0xfff4d8, 0.03, 0.03, 0.002, 0, 0.138, 0.062, 0, 0, 0, 16);
  k.ring('metal', A.brass, 0.034, 0.003, 0, 0.14, 0.062, HP, 0, 0, 18, 5);
}

/** A light in the ceiling: a brass rim, its lens in it. */
export function downlight(k: PK, c = A.warm): void {
  k.turn('metal', A.brass, [[0.032, 0], [0.034, -0.008], [0.05, -0.008], [0.054, 0]], 0, 0, 0, 20);
  k.cyl('glow', c, 0.033, 0.033, 0.002, 0, -0.003, 0, 0, 0, 0, 18);
}

/** The panel over a seat: a reading light each side of an air nozzle. */
export function reader(k: PK): void {
  k.add('satin', 0xcfc6b4, soft(0.09, 0.02, 0.24, 0.009), 0, -0.006, 0);
  k.turn('metal', A.steel, [[0.026, -0.014], [0.024, -0.026], [0.012, -0.03], [0.01, -0.02], [0, -0.02]], 0, 0, 0, 16);
  for (const s of [-1, 1]) k.cyl('glow', A.warm, 0.014, 0.014, 0.003, 0, -0.017, s * 0.075, 0, 0, 0, 12);
}

/** A window's surround, on the lining (z = 0): the moulding, a brass bead round the glass. The hole: 0.42 × 0.57. */
export function windowTrim(k: PK): void {
  const s = new THREE.Shape();
  const X = 0.29;
  const Y = 0.37;
  const R = 0.2;
  s.moveTo(-X + R, -Y);
  s.lineTo(X - R, -Y);
  s.absarc(X - R, -Y + R, R, -HP, 0, false);
  s.lineTo(X, Y - R);
  s.absarc(X - R, Y - R, R, 0, HP, false);
  s.lineTo(-X + R, Y);
  s.absarc(-X + R, Y - R, R, HP, Math.PI, false);
  s.lineTo(-X, -Y + R);
  s.absarc(-X + R, -Y + R, R, Math.PI, Math.PI * 1.5, false);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, 0.222, 0.297, 0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelOffset: -0.014, bevelSegments: 1, curveSegments: 6 });
  k.add('satin', 0xd9cfbc, g, 0, 0, 0);
  const ring = (r: number, dz: number, c: number, f: 'metal' | 'satin'): void => {
    const pts: P3[] = [];
    for (let i = 0; i <= 24; i++) pts.push([Math.cos((i / 24) * Math.PI * 2) * (0.21 + dz * 0.5), Math.sin((i / 24) * Math.PI * 2) * (0.285 + dz * 0.5), dz]);
    k.hose(f, c, pts, r, 30, 5);
  };
  ring(0.0085, 0.016, A.brass, 'metal');
  ring(0.0125, 0.002, 0x14161a, 'satin');
}

/** The red beacon on the ceiling: its cage. (Its lamp's the alarm's.) */
export function beacon(k: PK): void {
  k.turn('satin', A.dark, [[0.085, 0], [0.082, -0.02], [0, -0.02]], 0, 0, 0, 22);
  k.ring('metal', A.steel, 0.074, 0.005, 0, -0.022, 0, HP, 0, 0, 24, 6);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    k.hose('metal', A.steel, [[Math.cos(a) * 0.072, -0.02, Math.sin(a) * 0.072], [Math.cos(a) * 0.064, -0.055, Math.sin(a) * 0.064], [Math.cos(a) * 0.03, -0.084, Math.sin(a) * 0.03], [0, -0.088, 0]], 0.0021, 9, 4);
  }
}

/** The mirror ball's mirrors, as one: little tiles in rows, `r` across. */
export function mirrorBall(k: PK, r: number): void {
  k.ball('satin', A.black, r * 0.975, 0, 0, 0, 1, 1, 1, 20);
  const rows = 15;
  for (let i = 0; i < rows; i++) {
    const e = ((i + 0.5) / rows - 0.5) * Math.PI;
    const n = Math.max(4, Math.round(Math.cos(e) * 30));
    const w = ((Math.PI * 2 * Math.cos(e)) / n) * r * 0.9;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      k.add('metal', [0xffffff, 0xe6ecf4, 0xd4dce8][(i * 7 + j * 3) % 3], new THREE.PlaneGeometry(w, (Math.PI / rows) * r * 0.9), Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r, Math.cos(a) * Math.cos(e) * r, -e + ((i * 5 + j * 11) % 7) * 0.008 - 0.024, a, 0);
    }
  }
  k.cyl('metal', A.steel, 0.022, 0.028, 0.03, 0, r + 0.008, 0, 0, 0, 0, 14);
}

// ------------------------------------------------------------- flight deck

/** The panel across the front, its own middle at x = 0, its face at z = 0 looking +Z and leaning back: bezels, clocks, knobs. (Its big screens are the scene's: they change.) */
export function mainPanel(k: PK, w: number): void {
  k.box('satin', 0x33383f, w, 0.42, 0.04, 0, 0, -0.022, 0, 0, 0, 0.01);
  k.box('satin', A.black, w - 0.1, 0.36, 0.012, 0, 0, 0.0, 0, 0, 0, 0.004);
  for (let i = 0; i < 5; i++) k.box('satin', 0x4a5058, 0.014, 0.35, 0.02, -w / 2 + 0.05 + (i * (w - 0.1)) / 4, 0, 0.006, 0, 0, 0, 0.003);
  for (let i = 0; i < 18; i++) k.cyl('satin', 0x4a5058, 0.008, 0.009, 0.014, -w / 2 + 0.12 + i * ((w - 0.24) / 17), -0.188, 0.008, HP, 0, 0, 10);
}

/** The throttle quadrant and what's behind it, 0.36 wide, 1.1 long, its top at 0.7. */
export function pedestal(k: PK): void {
  k.box('satin', 0x33383f, 0.36, 0.68, 1.1, 0, 0.34, 0, 0, 0, 0, 0.02);
  k.box('satin', 0x4a5058, 0.32, 0.03, 0.36, 0, 0.69, -0.32, 0, 0, 0, 0.012);
  k.add('satin', 0x24282d, new THREE.CylinderGeometry(0.15, 0.15, 0.22, 24, 1, false, -HP, Math.PI), 0, 0.6, -0.3, 0, 0, HP);
  for (const s of [-1, 1]) {
    // Thrust levers, white-knobbed; the trim wheel each side, its white line
    k.rod('metal', A.steel, [s * 0.045, 0.7, -0.3], [s * 0.045, 0.86, -0.38], 0.009, 8);
    k.box('satin', 0xe6e6e2, 0.064, 0.036, 0.042, s * 0.045, 0.868, -0.384, 0.45, 0, 0, 0.01);
    k.cyl('satin', A.black, 0.13, 0.13, 0.02, s * 0.165, 0.62, -0.3, 0, 0, HP, 28);
    k.box('satin', 0xf2f2ee, 0.021, 0.07, 0.012, s * 0.165, 0.72, -0.3, 0, 0, 0, 0);
    k.print('fms', 0.14, 0.175, s * 0.078, 0.6825, -0.03, -HP, 0, 0, true);
    k.box('satin', 0x15171a, 0.15, 0.006, 0.185, s * 0.078, 0.679, -0.03, 0, 0, 0, 0);
  }
  k.rod('metal', A.steel, [0.1, 0.7, -0.24], [0.1, 0.8, -0.27], 0.007, 7);
  k.cyl('satin', 0xe6e6e2, 0.018, 0.018, 0.05, 0.1, 0.8, -0.27, 0, 0, HP, 12);
  k.print('sidePanel', 0.32, 0.1, 0, 0.6812, 0.14, -HP);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.cyl('satin', A.black, 0.014, 0.016, 0.022, s * 0.09 + (i - 1) * 0.04, 0.69, 0.42, 0, 0, 0, 12);
}

/** The panel over their heads, facing down, `w` × `d`: rows of switches, some of them standing out from it. */
export function overhead(k: PK, w: number, d: number): void {
  k.box('satin', 0x33383f, w, 0.05, d, 0, 0.025, 0, 0, 0, 0, 0.014);
  k.print('overhead', w - 0.05, d - 0.05, 0, -0.0008, 0, HP, 0, 0, false);
  const r = dice(9);
  for (let i = 0; i < 46; i++) {
    const x = (r() - 0.5) * (w - 0.14);
    const z = (r() - 0.5) * (d - 0.14);
    if (i % 3) k.rod('metal', A.steel, [x, 0, z], [x, -0.022, z + 0.006], 0.0036, 6);
    else k.cyl('satin', A.black, 0.012, 0.014, 0.018, x, -0.009, z, 0, 0, 0, 10);
  }
  for (const s of [-1, 1]) k.leds([0x5fe08a, 0xffb83a, 0x5fe08a, 0xeaf2ff], s * w * 0.25 - 0.06, -0.0014, d * 0.38, 0.04, 0.018, 0.01, 0.4);
}

/** A control column's wheel, about its middle, facing whoever's at +Z: horns, grips, the button on his thumb. */
export function yokeWheel(k: PK): void {
  k.add('satin', A.dark, soft(0.17, 0.075, 0.05, 0.02), 0, 0, 0);
  k.box('metal', A.brass, 0.05, 0.02, 0.004, 0, 0, 0.0255, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.hose('satin', A.black, [[s * 0.06, 0, 0], [s * 0.12, -0.012, 0], [s * 0.158, 0.02, 0.004], [s * 0.172, 0.08, 0.008], [s * 0.16, 0.145, 0.012]], 0.0165, 18, 9);
    k.ball('satin', A.black, 0.019, s * 0.158, 0.15, 0.012, 1, 1, 1, 10);
    k.cyl('satin', A.red, 0.007, 0.007, 0.008, s * 0.15, 0.15, 0.03, HP, 0, 0, 9);
  }
}
