import { ramp } from '../entities/sculpt';

/**
 * Bullet holes, painted a pixel at a time from a little height field: what a
 * round leaves in plaster or concrete (a small black hole in a chipped, pale,
 * lopsided crater, dust round it, perhaps a hairline crack), in sheet metal
 * (a clean hole punched through a dent, the paint flaked off it) and in wood
 * (a hole with the grain torn out either side of it); and what one leaves in
 * a man. Nothing in them is evenly spaced round the middle: that's what makes
 * a bullet hole look like a flower.
 */
export type HoleKind = 'plaster' | 'metal' | 'wood';

const N = 192;
const cache = new Map<string, HTMLCanvasElement>();

/** Smooth lumpy noise, its own for each seed: 0..1. */
function noiseOf(seed: number): { n: (x: number, y: number) => number; fbm: (x: number, y: number) => number; rnd: () => number } {
  const h = (x: number, y: number): number => {
    let k = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed + 7, 982451653)) | 0;
    k = Math.imul(k ^ (k >>> 13), 1274126177);
    return ((k ^ (k >>> 16)) >>> 0) / 4294967296;
  };
  const n = (x: number, y: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  let i = 0;
  return { n, fbm: (x, y) => n(x, y) * 0.55 + n(x * 2.1 + 9, y * 2.1 - 4) * 0.28 + n(x * 4.3 - 3, y * 4.3 + 6) * 0.17, rnd: () => h(1000 + i++, 77) };
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Each pixel's colour and alpha from `f(x, y)`, x and y from -1 to 1 (y up). */
function paint(f: (x: number, y: number, i: number, j: number) => [RGB, number]): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const im = g.createImageData(N, N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * 2 - 1;
      const y = 1 - ((j + 0.5) / N) * 2;
      const [col, a] = f(x, y, i, j);
      const k = (j * N + i) * 4;
      im.data[k] = col[0];
      im.data[k + 1] = col[1];
      im.data[k + 2] = col[2];
      // (nothing at the very edge, whatever it says: the card's own outline must never show)
      im.data[k + 3] = 255 * Math.min(1, a) * ramp(1, 0.86, Math.max(Math.abs(x), Math.abs(y)));
    }
  }
  g.putImageData(im, 0, 0);
  return { c, g };
}

/** A bullet hole in `kind` of surface. Lit from above: put it up the right way on a wall. */
export function bulletHoleCanvas(kind: HoleKind, seed: number): HTMLCanvasElement {
  const key = `${kind}${seed}`;
  const old = cache.get(key);
  if (old) return old;
  const { n, fbm, rnd } = noiseOf(seed * 31 + kind.length * 101);
  // The hole: small, and not quite round
  const R = (kind === 'metal' ? 0.115 : 0.1) * (0.9 + rnd() * 0.25);
  const oval = 1 + rnd() * 0.22;
  const tilt = rnd() * Math.PI;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const rag = kind === 'metal' ? 0.02 : 0.055;
  const toHole = (x: number, y: number): number => {
    const u = (x * ct + y * st) * oval, v = -x * st + y * ct;
    return Math.hypot(u, v) + (fbm(x * 13, y * 13) - 0.5) * rag * 2 - R;
  };
  // What's come away round it: off to one side of the hole, never centred on it
  const off = rnd() * Math.PI * 2;
  const ox = Math.cos(off) * 0.08, oy = Math.sin(off) * 0.08;
  const Rc = kind === 'plaster' ? 0.33 + rnd() * 0.1 : 0.24 + rnd() * 0.06;
  const sq = kind === 'wood' ? 2.1 : 1.1 + rnd() * 0.35;
  const cc = kind === 'wood' ? 0 : Math.cos(off + 0.9), cs = kind === 'wood' ? 1 : Math.sin(off + 0.9);
  const toChip = (x: number, y: number): number => {
    const px = x - ox, py = y - oy;
    // (long way of it along (cc, cs))
    const u = (px * cc + py * cs) / Math.sqrt(sq), v = (-px * cs + py * cc) * Math.sqrt(sq);
    const lump = kind === 'wood' ? (n(x * 26, y * 3.2) - 0.5) * 0.34 : (fbm(x * 4.5, y * 4.5) - 0.5) * 0.42 + (n(x * 17, y * 17) - 0.5) * 0.06;
    return Math.hypot(u, v) + lump - Rc;
  };
  const height = (x: number, y: number): number => {
    const chip = -toChip(x, y);
    let h = 0;
    if (kind === 'metal') {
      // The sheet's dished in round it, smooth
      h -= 0.16 * Math.exp(-((Math.hypot(x, y) / 0.3) ** 2));
    } else if (chip > 0) h -= 0.03 * Math.min(1, chip / 0.012) + 0.42 * Math.min(chip, 0.3) + (kind === 'wood' ? (n(x * 40, y * 4) - 0.5) * 0.05 : (fbm(x * 8, y * 8) - 0.5) * 0.075 + (n(x * 40, y * 40) - 0.5) * 0.008) * Math.min(1, chip / 0.05);
    return h;
  };
  // (worked out once over the whole of it, a pixel more all round)
  const W = N + 2;
  const H = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] = height(((i - 0.5) / N) * 2 - 1, 1 - ((j - 0.5) / N) * 2);
  const e = 2 / N;
  const raw: RGB = kind === 'metal' ? [172, 175, 178] : kind === 'wood' ? [186, 146, 96] : [204, 196, 183];
  const { c, g } = paint((x, y, i, j) => {
    const hole = toHole(x, y);
    const chip = toChip(x, y);
    const at = (j + 1) * W + i + 1;
    const gx = (H[at + 1] - H[at - 1]) / (2 * e);
    const gy = (H[at - W] - H[at + W]) / (2 * e);
    // Light from up and a little to the left
    const ndl = (gx * 0.3 - gy * 0.8 + 0.62) / Math.sqrt(gx * gx + gy * gy + 1);
    const shade = kind === 'plaster' ? 0.6 + 0.62 * Math.max(0, ndl) : 0.42 + 0.9 * Math.max(0, ndl);
    const r = Math.hypot(x, y);
    // Dust and burnt lead round it, blown more one way than another, in patches
    const smut = Math.exp(-((Math.hypot(x - ox * 1.6, y - oy * 1.6) / 0.44) ** 2)) * (0.2 + 0.9 * ramp(0.3, 0.75, fbm(x * 4.2 + 40, y * 4.2)));
    let col: RGB = kind === 'plaster' ? [96, 91, 84] : [44, 40, 36];
    let a = smut * (kind === 'plaster' ? 0.55 : 0.5);
    if (kind === 'metal') {
      // The dent, seen by its shading alone; the paint flaked off the middle of it
      const dent = Math.exp(-((r / 0.34) ** 2));
      const s = (shade - (0.42 + 0.9 * 0.62)) * 1.6;
      const k = Math.min(0.5, Math.abs(s) * dent * 1.4);
      const b = a + (1 - a) * k;
      col = mix(col, s > 0 ? [225, 227, 230] : [16, 17, 20], b > 0 ? k / b : 0);
      a = b;
    }
    const on = ramp(0.012, -0.006, chip);
    if (on > 0) {
      const grit = 0.9 + 0.2 * n(x * 46, y * 46);
      const k = shade * grit;
      // Greyed with lead by the hole
      const lead = 0.62 * Math.exp(-((Math.max(0, hole) / 0.07) ** 2));
      const m = mix([raw[0] * k, raw[1] * k, raw[2] * k], [40, 38, 37], lead);
      col = mix(col, m, on);
      a = a + (1 - a) * on * (kind === 'metal' ? 0.88 : 0.96);
    }
    // The hole itself: black, a grey edge to it lit at the bottom
    const inn = ramp(0.014, -0.012, hole);
    if (inn > 0) {
      const lip = ramp(-0.05, 0, hole) * ramp(0.2, -0.9, y / R);
      col = mix(col, mix([9, 8, 8], [70, 66, 62], lip * 0.7), inn);
      a = a + (1 - a) * inn;
    }
    return [col, a];
  });
  // A hairline crack or two in plaster, now and then: wandering, each its own length
  if (kind === 'plaster') {
    const cracks = Math.floor(rnd() * 2.6);
    let dir = rnd() * 6.28;
    for (let i = 0; i < cracks; i++) {
      dir += 1.3 + rnd() * 2.6;
      let a = dir;
      let r = Rc * 0.8;
      let x = ox + Math.cos(a) * r, y = oy + Math.sin(a) * r;
      const steps = 6 + Math.floor(rnd() * 14);
      for (let k = 0; k < steps; k++) {
        a += (rnd() - 0.5) * 1.1;
        r = 0.022 + rnd() * 0.02;
        const nx = x + Math.cos(a) * r, ny = y + Math.sin(a) * r;
        if (Math.hypot(nx, ny) > 0.85) break;
        g.strokeStyle = `rgba(38,35,31,${0.62 * (1 - k / steps)})`;
        g.lineWidth = 1.1 - 0.5 * (k / steps);
        g.beginPath();
        g.moveTo((x * 0.5 + 0.5) * N, (0.5 - y * 0.5) * N);
        g.lineTo((nx * 0.5 + 0.5) * N, (0.5 - ny * 0.5) * N);
        g.stroke();
        x = nx;
        y = ny;
      }
    }
  }
  cache.set(key, c);
  return c;
}

/** Where a round went into somebody: a small torn hole, and the blood that's soaked out round it. */
export function woundCanvas(seed: number): HTMLCanvasElement {
  const { n, fbm, rnd } = noiseOf(seed * 53 + 900);
  const dir = rnd() * 6.28;
  const ox = Math.cos(dir) * 0.13, oy = Math.sin(dir) * 0.13;
  const R = 0.075 + rnd() * 0.02;
  const S = 0.36 + rnd() * 0.12;
  const flecks = Array.from({ length: 5 + Math.floor(rnd() * 8) }, () => {
    const a = rnd() * 6.28, d = S + 0.06 + rnd() * rnd() * 0.36;
    return [Math.cos(a) * d + ox, Math.sin(a) * d + oy, 0.008 + rnd() * rnd() * 0.03];
  });
  return paint((x, y) => {
    const hole = Math.hypot(x * 1.15, y) + (fbm(x * 15, y * 15) - 0.5) * 0.09 - R;
    // Soaked out through the cloth: further one way, its edge feathered into the weave
    const px = x - ox, py = y - oy;
    const u = (px * Math.cos(dir) + py * Math.sin(dir)) / 1.25, v = (-px * Math.sin(dir) + py * Math.cos(dir)) * 1.12;
    const edge = Math.hypot(u, v) + (fbm(x * 3.6, y * 3.6) - 0.5) * 0.5 + (n(x * 30, y * 30) - 0.5) * 0.035 - S;
    const thin = ramp(0.05, -0.02, edge);
    const thick = ramp(-0.02, -0.3, edge);
    let col = mix([92, 9, 10], [42, 2, 4], thick);
    let a = thin * (0.6 + 0.36 * thick);
    // Specks thrown clear of it
    for (const [fx, fy, fr] of flecks) a = Math.max(a, 0.85 * ramp(fr + 0.012, fr - 0.004, Math.hypot(x - fx, y - fy) + (n(x * 40, y * 40) - 0.5) * 0.02));
    const flesh = ramp(0.05, 0, hole);
    col = mix(col, [70, 14, 13], flesh * 0.8);
    a = Math.max(a, flesh);
    const inn = ramp(0.012, -0.014, hole);
    col = mix(col, [7, 1, 2], inn);
    a = Math.max(a, inn);
    return [col, a];
  }).c;
}
