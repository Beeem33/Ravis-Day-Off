import * as THREE from 'three';

/**
 * What's painted on them for the posters: stubble, creases, lids and lashes,
 * the boss's beard, the run of their hair, and blood that looks thrown.
 * Drawn on canvases laid over the face and the chest square on, in metres on
 * the body at rest (y up; the canvas flips it).
 */
export type G = CanvasRenderingContext2D;
export type Win = [number, number, number, number]; // x0, y0, w, h
export const FACE: Win = [-0.15, 1.45, 0.3, 0.3];
export const CHEST: Win = [-0.3, 0.85, 0.6, 0.65];

export function rng(seed: number): () => number {
  let s = seed * 7919 + 13;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function sheet(win: Win, px: number, draw: (g: G) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = Math.round((px * win[3]) / win[2]);
  const g = c.getContext('2d')!;
  const k = px / win[2];
  g.setTransform(k, 0, 0, -k, -win[0] * k, (win[1] + win[3]) * k);
  g.lineCap = g.lineJoin = 'round';
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

type Pt = [number, number];
/** A brush stroke through `pts`, `w` wide in the middle and thinning to nothing at its ends. */
export function stroke(g: G, pts: Pt[], w: number, col: string, taper = 1): void {
  const n = 28;
  const at = (u: number): Pt => {
    const f = u * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), t = f - i;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c = (a: number, b: number, d: number, e: number): number => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
    return [c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])];
  };
  const L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, p = at(u), a = at(Math.max(0, u - 0.01)), b = at(Math.min(1, u + 0.01));
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
    const h = (w / 2) * (taper ? Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.96 + 0.02))), 0.7) : 1);
    L.push([p[0] + nx * h, p[1] + ny * h]);
    R.push([p[0] - nx * h, p[1] - ny * h]);
  }
  g.fillStyle = col;
  g.beginPath();
  L.concat(R.reverse()).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.fill();
}
const both = (g: G, pts: Pt[], w: number, col: string): void => {
  stroke(g, pts, w, col);
  stroke(g, pts.map(([x, y]) => [-x, y] as Pt), w, col);
};
/** A soft patch of colour. */
export function glow(g: G, x: number, y: number, rx: number, ry: number, col: string, a: number): void {
  g.save();
  g.translate(x, y);
  g.scale(rx, ry);
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  r.addColorStop(0, `rgba(${col},${a})`);
  r.addColorStop(0.5, `rgba(${col},${a * 0.55})`);
  r.addColorStop(1, `rgba(${col},0)`);
  g.fillStyle = r;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

/** Blood flung from (x, y) along `dir`: teardrops thinning out the further they flew, a mist of specks round them. */
export function spatter(g: G, x: number, y: number, dir: number, reach: number, spread: number, n: number, r: number, seed: number, a = 0.95): void {
  const q = rng(seed);
  for (let i = 0; i < n; i++) {
    const t = Math.pow(q(), 0.7);
    const an = dir + (q() + q() - 1) * spread;
    const px = x + Math.cos(an) * t * reach, py = y + Math.sin(an) * t * reach;
    const big = Math.pow(q(), 5);
    const rr = r * (0.08 + 0.92 * big) * (1.15 - 0.7 * t);
    const st = 1 + q() * 2.4 * t + (big > 0.3 ? 0.4 : 0);
    g.save();
    g.translate(px, py);
    g.rotate(an);
    g.fillStyle = `rgba(${88 + q() * 42 | 0},${3 + q() * 7 | 0},${6 + q() * 8 | 0},${a})`;
    g.beginPath();
    g.moveTo(rr * 0.9, 0);
    g.bezierCurveTo(rr * 0.9, rr * 0.8, -rr * 0.6, rr * 0.8, -rr * st * 1.9, 0);
    g.bezierCurveTo(-rr * 0.6, -rr * 0.8, rr * 0.9, -rr * 0.8, rr * 0.9, 0);
    g.fill();
    g.restore();
  }
}
/** A run of it down from (x, y), a bead at the end. */
export function run(g: G, x: number, y: number, len: number, w: number, seed: number, down = -1): void {
  const q = rng(seed);
  g.fillStyle = 'rgba(96,5,9,0.96)';
  const n = 40;
  const L: Pt[] = [], R: Pt[] = [];
  const f1 = q() * 9, f2 = q() * 9;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const cx = x + w * 1.1 * (Math.sin(u * 5 + f1) * 0.5 + Math.sin(u * 11 + f2) * 0.25);
    const b = (u - 0.95) / 0.05;
    const h = w * (0.85 - 0.45 * u + 0.35 * Math.exp(-b * b)) * (0.85 + 0.3 * Math.sin(u * 17 + f2));
    L.push([cx - h / 2, y + down * u * len]);
    R.push([cx + h / 2, y + down * u * len]);
  }
  g.beginPath();
  L.concat(R.reverse()).forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
  g.fill();
  g.beginPath();
  g.arc(L[n][0] + w * 0.25, y + down * len, w * 0.5, 0, 7);
  g.fill();
}
/** Soaked in: a ragged dark patch, paler where the cloth has wicked it. */
export function soak(g: G, x: number, y: number, rx: number, ry: number, seed: number): void {
  const q = rng(seed);
  const ph = Array.from({ length: 6 }, () => q() * 6.28);
  for (const [k, col] of [[1.16, 'rgba(150,40,40,0.35)'], [1.05, 'rgba(128,14,18,0.75)'], [0.95, 'rgba(104,6,10,0.97)'], [0.6, 'rgba(66,2,6,0.7)']] as const) {
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i <= 160; i++) {
      const a = (i / 160) * Math.PI * 2;
      let w = 1;
      ph.forEach((p, j) => (w += Math.sin(a * (2 + j * 2.6 | 0) + p) * 0.09 / (1 + j * 0.5)));
      const px = x + Math.cos(a) * rx * w * k, py = y + Math.sin(a) * ry * w * k;
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.fill();
  }
}

const hairs = (g: G, n: number, seed: number, col: string, w: number, len: number, where: (q: () => number) => [number, number, number] | null): void => {
  const q = rng(seed);
  g.strokeStyle = col;
  for (let i = 0; i < n; i++) {
    const p = where(q);
    if (!p) continue;
    const l = len * (0.6 + 0.8 * q());
    g.lineWidth = w * (0.6 + 0.8 * q());
    g.beginPath();
    g.moveTo(p[0], p[1]);
    g.lineTo(p[0] + Math.cos(p[2]) * l, p[1] + Math.sin(p[2]) * l);
    g.stroke();
  }
};

/** Ravi: a man who's not slept. */
export function raviFace(clean = false): THREE.CanvasTexture {
  return sheet(FACE, 3072, (g) => {
    const ink = 'rgba(38,14,10,0.62)', soft = 'rgba(52,20,12,0.4)', lit = 'rgba(255,190,140,0.32)';
    // Under the cheekbones, round the sockets, either side of the nose
    for (const s of [-1, 1]) {
      glow(g, s * 0.052, 1.577, 0.022, 0.03, '60,22,14', 0.34);
      glow(g, s * 0.032, 1.606, 0.02, 0.009, '64,22,26', 0.4);
      glow(g, s * 0.045, 1.6, 0.017, 0.012, '255,176,120', 0.3);
      glow(g, s * 0.014, 1.6, 0.005, 0.022, '60,20,14', 0.35);
    }
    glow(g, 0, 1.672, 0.045, 0.014, '255,180,128', 0.22);
    glow(g, 0, 1.598, 0.0045, 0.026, '255,196,150', 0.4);
    // The frown, the forehead, the bags, the folds down from his nose
    stroke(g, [[-0.0055, 1.668], [-0.007, 1.654], [-0.0045, 1.638]], 0.0018, ink);
    stroke(g, [[0.0065, 1.664], [0.0075, 1.652], [0.005, 1.638]], 0.0016, ink);
    stroke(g, [[-0.04, 1.669], [-0.018, 1.675], [0.004, 1.671], [0.028, 1.676], [0.043, 1.67]], 0.0013, soft);
    stroke(g, [[-0.032, 1.681], [-0.008, 1.684], [0.02, 1.682]], 0.0011, soft);
    stroke(g, [[-0.036, 1.6665], [-0.015, 1.6722], [0.004, 1.668]], 0.0011, lit);
    both(g, [[0.013, 1.612], [0.022, 1.6045], [0.034, 1.604], [0.046, 1.6095]], 0.0016, ink);
    both(g, [[0.016, 1.606], [0.027, 1.5985], [0.04, 1.599]], 0.0011, soft);
    both(g, [[0.021, 1.578], [0.027, 1.567], [0.031, 1.553], [0.032, 1.54]], 0.0022, ink);
    both(g, [[0.024, 1.579], [0.0305, 1.567], [0.0345, 1.553]], 0.0014, lit);
    both(g, [[0.05, 1.627], [0.058, 1.632], [0.064, 1.64]], 0.0011, soft);
    both(g, [[0.051, 1.622], [0.06, 1.622], [0.067, 1.625]], 0.0011, soft);
    both(g, [[0.049, 1.617], [0.057, 1.612], [0.064, 1.61]], 0.001, soft);
    // Lids
    both(g, [[0.0165, 1.6195], [0.022, 1.6285], [0.033, 1.632], [0.043, 1.628], [0.049, 1.6215]], 0.0026, 'rgba(16,6,6,0.9)');
    both(g, [[0.018, 1.6285], [0.03, 1.6375], [0.045, 1.6335]], 0.0012, ink);
    both(g, [[0.021, 1.6148], [0.032, 1.6118], [0.045, 1.6165]], 0.0014, 'rgba(24,8,8,0.6)');
    // Mouth: the line of it, its corners, the lower lip's shadow
    stroke(g, [[-0.028, 1.5445], [-0.012, 1.5468], [0, 1.545], [0.012, 1.5468], [0.028, 1.5445]], 0.0021, 'rgba(28,8,8,0.85)');
    both(g, [[0.026, 1.547], [0.031, 1.5435], [0.033, 1.538]], 0.0018, ink);
    glow(g, 0, 1.531, 0.018, 0.005, '46,16,10', 0.45);
    stroke(g, [[-0.012, 1.5385], [0, 1.5372], [0.012, 1.5385]], 0.0018, 'rgba(230,150,130,0.35)');
    // Stubble
    const jaw = (q: () => number): [number, number, number] | null => {
      const x = (q() * 2 - 1) * 0.074, y = 1.492 + q() * 0.085;
      const top = 1.535 + 0.045 * Math.pow(Math.abs(x) / 0.07, 1.6);
      const lip = Math.abs(x) < 0.031 && y > 1.532 && y < 1.5545;
      const tash = Math.abs(x) < 0.031 && y >= 1.5545 && y < 1.567;
      if (lip || (y > top && !tash) || q() < (tash ? 0.3 : 0.15)) return null;
      return [x, y, -Math.PI / 2 + x * 8 + (q() - 0.5) * 0.9];
    };
    hairs(g, 5200, 5, 'rgba(18,9,9,0.5)', 0.00042, 0.0028, jaw);
    // Hair: broken over the hairline, and brow hairs
    hairs(g, 420, 9, 'rgba(12,8,9,0.8)', 0.00055, 0.0075, (q) => {
      const x = (q() * 2 - 1) * 0.056;
      const y = 1.6905 - 0.021 * Math.pow(Math.abs(x) / 0.056, 3);
      return [x, y + 0.003, -Math.PI / 2 + (x < 0.02 ? -0.5 : 0.4) + (q() - 0.5) * 0.8];
    });
    for (const s of [-1, 1]) hairs(g, 260, 21 + s, 'rgba(10,6,7,0.85)', 0.0006, 0.0055, (q) => {
      const t = q();
      return [s * (0.01 + t * 0.042), 1.6335 + 0.0085 * Math.sin(t * 2.2) + (q() - 0.5) * 0.004, s > 0 ? 0.5 - t * 0.7 : Math.PI - 0.5 + t * 0.7];
    });
    if (clean) return;
    // A cut over the cheekbone and one through the brow
    stroke(g, [[0.041, 1.6015], [0.049, 1.5985], [0.0565, 1.5925]], 0.0028, 'rgba(120,8,12,0.95)');
    stroke(g, [[0.043, 1.6005], [0.049, 1.5985], [0.055, 1.5945]], 0.001, 'rgba(30,0,2,0.95)');
    run(g, 0.0525, 1.596, 0.026, 0.0021, 4);
    run(g, 0.0475, 1.5985, 0.011, 0.0016, 8);
    spatter(g, -0.05, 1.575, 1.0, 0.1, 0.6, 46, 0.0024, 12);
    stroke(g, [[-0.021, 1.5475], [-0.0215, 1.541]], 0.0022, 'rgba(110,6,10,0.9)');
    run(g, -0.0215, 1.543, 0.021, 0.0019, 31);
  });
}

/** The man they're all built from: `age` how lined, `beard` dark stubble. The boss is him at his worst. */
export function manFace(o: { age: number; stubble: number; seed: number; boss?: boolean }): THREE.CanvasTexture {
  return sheet(FACE, 3072, (g) => {
    const ink = `rgba(48,16,12,${0.35 + 0.35 * o.age})`, soft = `rgba(60,22,14,${0.2 + 0.3 * o.age})`, lit = 'rgba(255,214,180,0.35)';
    for (const s of [-1, 1]) {
      glow(g, s * 0.046, 1.572, 0.02, 0.028, '86,32,22', 0.3);
      glow(g, s * 0.032, 1.634, 0.021, 0.016, '74,26,28', 0.45);
      glow(g, s * 0.041, 1.601, 0.017, 0.012, '255,196,160', 0.32);
      glow(g, s * 0.012, 1.594, 0.005, 0.026, '80,28,20', 0.38);
      glow(g, s * 0.0075, 1.5665, 0.003, 0.002, '20,4,4', 0.95);
    }
    glow(g, 0, 1.596, 0.0045, 0.026, '255,216,186', 0.42);
    glow(g, 0, 1.684, 0.045, 0.02, '255,206,170', 0.2);
    both(g, [[0.0125, 1.5765], [0.0165, 1.569], [0.0125, 1.5635]], 0.0016, ink);
    both(g, [[0.015, 1.574], [0.0235, 1.562], [0.0285, 1.545], [0.028, 1.53]], 0.0026 * (0.5 + o.age * 0.6), ink);
    both(g, [[0.018, 1.5755], [0.027, 1.562], [0.032, 1.545]], 0.0013, lit);
    both(g, [[0.0165, 1.6225], [0.025, 1.6175], [0.036, 1.617], [0.047, 1.6225]], 0.0018, ink);
    both(g, [[0.019, 1.6165], [0.03, 1.6105], [0.044, 1.6135]], 0.0013, soft);
    both(g, [[0.05, 1.637], [0.058, 1.641], [0.064, 1.648]], 0.0012, soft);
    both(g, [[0.051, 1.633], [0.059, 1.632], [0.066, 1.634]], 0.0012, soft);
    both(g, [[0.05, 1.629], [0.057, 1.624], [0.063, 1.621]], 0.0012, soft);
    if (o.age > 0.3) {
      stroke(g, [[-0.045, 1.678], [-0.02, 1.685], [0.005, 1.68], [0.03, 1.686], [0.047, 1.679]], 0.0017, soft);
      stroke(g, [[-0.04, 1.692], [-0.012, 1.697], [0.018, 1.694], [0.042, 1.697]], 0.0014, soft);
    }
    glow(g, 0, 1.5255, 0.016, 0.005, '70,26,18', 0.4);
    stroke(g, [[-0.003, 1.5665], [-0.0035, 1.556]], 0.0012, soft);
    stroke(g, [[0.003, 1.5665], [0.0035, 1.556]], 0.0012, soft);
    hairs(g, Math.round(4200 * o.stubble), 5 + o.seed, 'rgba(26,16,14,0.5)', 0.00042, 0.0026, (q) => {
      const x = (q() * 2 - 1) * 0.066, y = 1.495 + q() * 0.08;
      const top = 1.53 + 0.05 * Math.pow(Math.abs(x) / 0.066, 1.6);
      const lip = Math.abs(x) < 0.022 && y > 1.53 && y < 1.555, tash = Math.abs(x) < 0.026 && y >= 1.555 && y < 1.566;
      if (lip || (y > top && !tash)) return null;
      return [x, y, -Math.PI / 2 + x * 8 + (q() - 0.5) * 0.9];
    });
    if (!o.boss) return;
    // Veins at his temples, and what Ravi's done to him
    stroke(g, [[0.05, 1.69], [0.056, 1.68], [0.053, 1.671], [0.06, 1.66]], 0.0022, 'rgba(110,40,50,0.4)');
    stroke(g, [[-0.05, 1.688], [-0.057, 1.677], [-0.055, 1.667], [-0.062, 1.658]], 0.0022, 'rgba(110,40,50,0.4)');
    glow(g, 0.037, 1.612, 0.024, 0.017, '92,16,52', 0.62);
    glow(g, 0.05, 1.597, 0.02, 0.02, '128,26,40', 0.5);
    glow(g, -0.048, 1.585, 0.018, 0.02, '120,24,44', 0.42);
    glow(g, 0.033, 1.662, 0.018, 0.012, '120,20,30', 0.6);
    // Split brow, split cheek, split lip, and the blood off each
    stroke(g, [[0.027, 1.672], [0.0335, 1.664], [0.038, 1.654]], 0.005, 'rgba(120,8,12,0.97)');
    stroke(g, [[0.0285, 1.67], [0.0335, 1.664], [0.037, 1.6565]], 0.0018, 'rgba(24,0,2,0.97)');
    run(g, 0.0395, 1.655, 0.115, 0.0044, 41);
    run(g, 0.0455, 1.652, 0.05, 0.0028, 43);
    run(g, 0.0305, 1.661, 0.02, 0.003, 45);
    stroke(g, [[-0.057, 1.604], [-0.049, 1.599], [-0.04, 1.5985]], 0.0042, 'rgba(120,8,12,0.97)');
    stroke(g, [[-0.055, 1.6035], [-0.049, 1.5995], [-0.042, 1.599]], 0.0014, 'rgba(24,0,2,0.97)');
    run(g, -0.0505, 1.599, 0.06, 0.0033, 51);
    run(g, -0.0445, 1.598, 0.03, 0.0026, 53);
    run(g, 0.0075, 1.567, 0.05, 0.0048, 61);
    run(g, -0.0075, 1.567, 0.034, 0.0042, 63);
    run(g, 0.013, 1.553, 0.055, 0.0034, 65);
    run(g, -0.018, 1.54, 0.05, 0.0034, 67);
    glow(g, 0.002, 1.558, 0.016, 0.006, '110,6,10', 0.85);
    spatter(g, 0.0, 1.57, 0.6, 0.085, 2.6, 150, 0.0024, 71);
    spatter(g, 0.04, 1.65, 1.2, 0.07, 1.2, 60, 0.0024, 73);
  });
}

/** The front desk's faces: made up properly. */
export function herFace(skin: 'fair' | 'deep'): THREE.CanvasTexture {
  return sheet(FACE, 3072, (g) => {
    const d = skin === 'deep';
    const sh = d ? '78,34,20' : '176,92,64';
    for (const s of [-1, 1]) {
      glow(g, s * 0.05, 1.57, 0.014, 0.034, sh, 0.12);
      glow(g, s * 0.04, 1.6, 0.015, 0.011, d ? '255,170,120' : '255,226,204', 0.4);
      glow(g, s * 0.0105, 1.6, 0.0042, 0.026, sh, 0.42);
      glow(g, s * 0.033, 1.641, 0.019, 0.011, d ? '70,24,20' : '146,74,62', 0.5);
      glow(g, s * 0.0062, 1.5745, 0.0026, 0.0016, '50,12,10', 0.9);
      glow(g, s * 0.032, 1.6505, 0.014, 0.004, d ? '236,160,120' : '255,232,214', 0.4);
    }
    glow(g, 0, 1.598, 0.0036, 0.024, d ? '255,190,146' : '255,240,226', 0.55);
    glow(g, 0, 1.68, 0.03, 0.015, d ? '236,160,116' : '255,234,214', 0.3);
    glow(g, 0, 1.532, 0.011, 0.0035, sh, 0.5);
    glow(g, 0, 1.5205, 0.012, 0.006, d ? '230,150,110' : '255,232,214', 0.3);
    both(g, [[0.0085, 1.579], [0.0112, 1.5755], [0.0085, 1.5718]], 0.0011, `rgba(${sh},0.75)`);
    stroke(g, [[-0.0021, 1.571], [-0.0024, 1.559]], 0.0009, `rgba(${sh},0.5)`);
    stroke(g, [[0.0021, 1.571], [0.0024, 1.559]], 0.0009, `rgba(${sh},0.5)`);
    both(g, [[0.0152, 1.5475], [0.0178, 1.5492], [0.019, 1.552]], 0.0011, `rgba(${sh},0.7)`);
    both(g, [[0.0195, 1.6225], [0.026, 1.6165], [0.034, 1.6155], [0.043, 1.6195], [0.0495, 1.628]], 0.0017, d ? 'rgba(60,22,14,0.75)' : 'rgba(150,84,66,0.75)');
    // Liner, out to a wing, and the crease above it
    both(g, [[0.0165, 1.634], [0.024, 1.6425], [0.034, 1.6455], [0.044, 1.6425], [0.0515, 1.639], [0.057, 1.6425]], 0.0032, 'rgba(20,8,10,0.92)');
    both(g, [[0.0195, 1.6445], [0.033, 1.6505], [0.0475, 1.6475]], 0.0014, `rgba(${sh},0.8)`);
    // Brows, hair by hair, over the thin ones she has
    for (const s of [-1, 1]) hairs(g, 520, 31 + s, d ? 'rgba(22,10,8,0.75)' : 'rgba(110,66,30,0.72)', 0.0006, 0.0052, (q) => {
      const t = q();
      const thick = 0.0046 * (1 - 0.7 * t);
      return [s * (0.0155 + t * 0.043), 1.6605 + 0.0068 * Math.sin(Math.min(1, t * 1.25) * 1.7) - (t > 0.75 ? (t - 0.75) * 0.018 : 0) + (q() - 0.5) * thick, s > 0 ? 0.65 - t * 0.9 : Math.PI - 0.65 + t * 0.9];
    });
  });
}

/** Blood down the front of a shirt. `x` is as the model has it. */
export function chest(draw: (g: G) => void): THREE.CanvasTexture {
  return sheet(CHEST, 4096, draw);
}

// ------------------------------------------------------------------ shape

const gs = (x: number, y: number, cx: number, cy: number, sx: number, sy: number): number => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
const ss = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const nz = (x: number, y: number, z: number): number => {
  const h = (a: number, b: number, c: number): number => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t: number): number => t * t * (3 - 2 * t);
  const u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const L = (a: number, b: number, t: number): number => a + (b - a) * t;
  return L(L(L(h(xi, yi, zi), h(xi + 1, yi, zi), u), L(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v), L(L(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), L(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
};
/** Distance from (x, y) to a run of points. */
const near = (x: number, y: number, pts: Pt[]): number => {
  let d = 9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
  }
  return d;
};

/** How much beard there is at a point on the boss (rest; his front −z). */
export function beardAt(x: number, y: number, z: number): number {
  if (y > 1.635 || y < 1.478) return 0;
  const ax = Math.abs(x);
  const rag = (nz(x * 260, y * 90, z * 260) - 0.5) * 0.007;
  // Down from the sideburns, along under the cheekbone, to the corner of the mouth
  const side = ss(0.02, -0.02, z) * 0 + (z > 0.012 ? ss(0.034, 0.014, z) : 1);
  const top = 1.541 + 0.088 * Math.pow(ss(0.024, 0.072, ax), 1.5) + rag;
  let m = ss(top + 0.003, top - 0.005, y) * side;
  // Not on the lips, nor just under the lower one either side of the tuft
  const mouth = Math.max(0, 1 - Math.hypot(x / 0.0255, (y - 1.5435) / 0.0155));
  m *= 1 - ss(0.0, 0.14, mouth);
  m = Math.max(m, ss(0.0068, 0.0035, near(ax, y, [[0, 1.5605], [0.014, 1.5615], [0.0255, 1.553], [0.03, 1.538], [0.029, 1.522]]) + rag * 0.4) * (z < -0.03 ? 1 : 0));
  // (nor on his ears)
  return m * ss(1.478, 1.496, y) * (y > 1.572 ? ss(0.0755, 0.0725, ax) : 1);
}

/** Bone and muscle under the hitman's plain egg of a face (his front −z). */
export function manSculpt(o: { heavy?: boolean; her?: boolean; beard?: boolean } = {}): (x: number, y: number, z: number, nx: number, ny: number, nzz: number) => number {
  const k = o.her ? 0.4 : 1;
  return (x, y, z, _nx, _ny, n) => {
    if (y < 1.47) return 0;
    const ax = Math.abs(x);
    const f = ss(0.05, 0.6, -n) * (z < -0.02 ? 1 : 0);
    let d = 0;
    // Brow, sockets, cheekbones, the hollows under them
    d += f * k * (o.her ? 0 : 0.0042) * gs(ax, y, 0.03, 1.6545, 0.024, 0.0075);
    d -= f * k * 0.0042 * gs(ax, y, 0.022, 1.637, 0.012, 0.012);
    d -= f * k * 0.0032 * gs(ax, y, 0.045, 1.632, 0.012, 0.012);
    d += f * (o.her ? 0.0024 : 0.0052) * gs(ax, y, 0.044, 1.603, o.her ? 0.02 : 0.016, o.her ? 0.017 : 0.0115);
    d -= f * (o.her ? 0.0009 : 0.0056) * gs(ax, y, 0.049, 1.567, 0.013, 0.021);
    // Nose: a bridge, wings, the tip
    d += f * k * 0.0052 * gs(ax, y, 0, 1.622, 0.0065, 0.026);
    d += f * (o.her ? 0.0022 : 0.0068) * gs(ax, y, 0.0115, 1.5715, 0.0052, 0.0055);
    d += f * k * 0.003 * gs(ax, y, 0, 1.574, 0.009, 0.007);
    // The folds, the muzzle, the chin
    const fold = near(ax, y, [[0.0165, 1.573], [0.0245, 1.562], [0.029, 1.545], [0.0285, 1.53]]);
    d -= f * (o.her ? 0.0007 : 0.0032) * Math.exp(-((fold / 0.0032) ** 2));
    d += f * (o.her ? 0.0005 : 0.003) * gs(ax, y, 0.037, 1.553, 0.009, 0.016);
    d += f * k * 0.0035 * gs(ax, y, 0, 1.56, 0.014, 0.006);
    d -= f * k * 0.003 * gs(ax, y, 0, 1.5275, 0.018, 0.0045);
    d += f * (o.her ? 0.0025 : 0.0062) * gs(ax, y, 0, 1.514, 0.017, 0.011);
    if (!o.her) d += 0.0035 * gs(ax, y, 0.064, 1.535, 0.014, 0.018) * (o.heavy ? 1.4 : 0.6);
    if (!o.her) d -= f * 0.0022 * (gs(ax, y, 0.0062, 1.652, 0.0016, 0.009));
    if (o.beard) {
      const b = beardAt(x, y, z);
      d += b * (0.0052 + 0.0032 * (nz(x * 170, y * 60, z * 170) - 0.5) + 0.002 * (nz(x * 420, y * 120, z * 420) - 0.5) + 0.004 * ss(1.54, 1.5, y));
    }
    return d;
  };
}
/** The front desk: cheeks filled, the jaw brought in, the nose made less of a blade (front −z). */
export function herSculpt(x: number, y: number, z: number, _nx: number, _ny: number, n: number): number {
  if (y < 1.485) return 0;
  const ax = Math.abs(x);
  const f = ss(0.05, 0.6, -n) * (z < -0.02 ? 1 : 0);
  let d = 0;
  // Nose: its bridge lowered, soft wings and a round tip put on it
  d -= f * 0.0036 * gs(ax, y, 0, 1.606, 0.014, 0.018);
  d += f * 0.0044 * gs(ax, y, 0.0095, 1.5765, 0.0052, 0.0062);
  d += f * 0.0014 * gs(ax, y, 0, 1.5785, 0.008, 0.006);
  // High cheeks, a full lower lip's shadow, a small chin
  d += f * 0.0034 * gs(ax, y, 0.041, 1.598, 0.02, 0.016);
  d += f * 0.0022 * gs(ax, y, 0, 1.512, 0.012, 0.009);
  d -= f * 0.0016 * gs(ax, y, 0, 1.529, 0.014, 0.004);
  // The sides of the jaw drawn in
  d -= 0.0045 * gs(ax, y, 0.06, 1.535, 0.018, 0.034) * (z < 0.02 ? 1 : 0);
  return d;
}
/** Ravi's own (his front +z): only sharpened. */
export function raviSculpt(x: number, y: number, z: number, _nx: number, _ny: number, n: number): number {
  if (y < 1.49) return 0;
  const ax = Math.abs(x), f = ss(0.05, 0.6, n) * (z > 0.02 ? 1 : 0);
  let d = 0;
  d += f * 0.0022 * gs(ax, y, 0.05, 1.6, 0.014, 0.01);
  d -= f * 0.003 * gs(ax, y, 0.052, 1.57, 0.012, 0.02);
  d -= f * 0.0016 * Math.exp(-((near(ax, y, [[0.021, 1.578], [0.027, 1.567], [0.031, 1.553], [0.032, 1.54]]) / 0.0028) ** 2));
  d += f * 0.0025 * gs(ax, y, 0, 1.512, 0.016, 0.01);
  return d;
}
/** Combed: locks standing off the hair, along the way it lies. */
export function hairSculpt(amt: number): (x: number, y: number, z: number, nx: number) => number {
  return (x, y, z, nx) => {
    const s = Math.abs(nx) > 0.75 ? y * 1.1 + 5 : x + (nz(z * 22, y * 22, 1) - 0.5) * 0.012;
    return amt * ((nz(s * 130, 0.5, z * 9) - 0.5) * 1.4 + (nz(s * 340, 3.5, z * 14) - 0.5) * 0.7);
  };
}

// ------------------------------------------------------------------ on the material

export interface Coat { face?: THREE.Texture; chest?: THREE.Texture; front: 1 | -1; beard?: boolean; hair?: [number, number]; pores?: number; tie?: boolean }
let coats = 0;
/** Lay paint over a material (after `bake`, which gives the points it goes by). */
export function coat(m: THREE.Material, c: Coat): THREE.Material {
  const o = m.clone() as THREE.MeshStandardMaterial;
  const was = m.onBeforeCompile;
  const key = `coat${coats++}`;
  o.onBeforeCompile = (sh, r) => {
    was.call(m, sh, r);
    sh.uniforms.pFace = { value: c.face ?? null };
    sh.uniforms.pChest = { value: c.chest ?? null };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aRestN;\nattribute float aMask;\nvarying vec3 pR;\nvarying vec3 pN;\nvarying float pM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npR = aRest;\npN = aRestN;\npM = aMask;');
    if (!/attribute vec3 aRest;/.test(sh.vertexShader)) sh.vertexShader = 'attribute vec3 aRest;\n' + sh.vertexShader;
    sh.vertexShader = sh.vertexShader.replace(/(\bv\w+)\s*=\s*position\s*;/g, '$1 = aRest;');
    const W = (w: Win): string => `vec2((pR.x-(${w[0].toFixed(3)}))/${w[2].toFixed(3)}, (pR.y-${w[1].toFixed(3)})/${w[3].toFixed(3)})`;
    let add = `
{ float fr = smoothstep(0.02,0.35,pN.z*${c.front.toFixed(1)});
`;
    if (c.pores) add += `diffuseColor.rgb *= 1.0 + ${c.pores.toFixed(3)}*(pn3(pR*900.0)-0.5) + ${(c.pores * 0.8).toFixed(3)}*(pn3(pR*240.0)-0.5);\n`;
    if (c.hair) add += `
  float s = mix(pR.x + (pn3(pR*22.0)-0.5)*0.012, pR.y*1.1 + (pn3(pR*18.0)-0.5)*0.01, smoothstep(0.6,0.85,abs(pN.x)));
  float st = pn3(vec3(s*900.0, pR.z*18.0, 2.0))*0.6 + pn3(vec3(s*2600.0, pR.z*30.0, 7.0))*0.4;
  vec3 A = vec3(${new THREE.Color(c.hair[0]).toArray().map((v) => v.toFixed(4)).join()}), Bc = vec3(${new THREE.Color(c.hair[1]).toArray().map((v) => v.toFixed(4)).join()});
  diffuseColor.rgb = mix(A, Bc, smoothstep(0.5,0.85,st));
`;
    if (c.tie) add += `if (abs(pR.x) < 0.07) { float s = fract((pR.y-pR.x)*30.0); diffuseColor.rgb = s<0.36 ? vec3(0.62,0.36,0.03) : (s<0.42||s>0.96) ? vec3(0.03,0.003,0.004) : vec3(0.36,0.01,0.015); }\n`;
    if (c.beard) add += `
  float hs = pn3(vec3((pR.x+pR.z*0.7)*1500.0 + pn3(pR*60.0)*6.0, pR.y*110.0, pR.z*300.0));
  vec3 bd = mix(vec3(0.010,0.007,0.006), vec3(0.075,0.045,0.03), smoothstep(0.55,0.95,hs));
  diffuseColor.rgb = mix(diffuseColor.rgb, bd, smoothstep(0.25,0.6,pM + (hs-0.5)*0.35));
`;
    if (c.face) add += `
  vec2 u = ${W(FACE)}; if (u.x>0.0&&u.x<1.0&&u.y>0.0&&u.y<1.0) { vec4 t = texture2D(pFace,u); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb, t.a*fr); }
`;
    if (c.chest) add += `
  vec2 w = ${W(CHEST)}; if (w.x>0.0&&w.x<1.0&&w.y>0.0&&w.y<1.0) { vec4 t = texture2D(pChest,w); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb, t.a*fr); }
`;
    add += '}\n';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 pR; varying vec3 pN; varying float pM; uniform sampler2D pFace; uniform sampler2D pChest;
float ph3(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float pn3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(ph3(i),ph3(i+vec3(1,0,0)),f.x),mix(ph3(i+vec3(0,1,0)),ph3(i+vec3(1,1,0)),f.x),f.y),mix(mix(ph3(i+vec3(0,0,1)),ph3(i+vec3(1,0,1)),f.x),mix(ph3(i+vec3(0,1,1)),ph3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', '#include <color_fragment>' + add);
  };
  o.customProgramCacheKey = () => key;
  return o;
}
