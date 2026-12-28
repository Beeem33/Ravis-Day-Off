import * as THREE from 'three';

/**
 * The sky over the staff car park: broken cloud lit from one side by a low
 * sun, warm round it and cool away from it, worked out once a pixel into the
 * picture the sky sphere wears.
 */

const SIZE = 128;
let lattice: Float32Array | null = null;

/** Smooth noise, 0..1, wrapping every 128. */
function noise(x: number, y: number): number {
  const n = lattice!;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = xi & (SIZE - 1);
  const x1 = (xi + 1) & (SIZE - 1);
  const y0 = (yi & (SIZE - 1)) * SIZE;
  const y1 = ((yi + 1) & (SIZE - 1)) * SIZE;
  const a = n[y0 + x0] + (n[y0 + x1] - n[y0 + x0]) * fx;
  const b = n[y1 + x0] + (n[y1 + x1] - n[y1 + x0]) * fx;
  return a + (b - a) * fy;
}

function fbm(x: number, y: number, octaves: number): number {
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < octaves; i++) {
    v += a * noise(x, y);
    x = x * 2.03 + 17.3;
    y = y * 2.03 + 9.1;
    a *= 0.5;
  }
  return v;
}

const step = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Laid out for a SphereGeometry seen from inside, `sun` the way to the sun. */
export function cloudSky(sun: THREE.Vector3): HTMLCanvasElement {
  if (!lattice) {
    let s = 4711;
    lattice = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < lattice.length; i++) lattice[i] = (s = (s * 9301 + 49297) % 233280) / 233280;
  }
  const W = 2048;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cfc6b2';
  g.fillRect(0, 0, W, H);
  // The top half only, and a little over: under the horizon there's always something in the way
  const rows = H / 2 + 8;
  const im = g.createImageData(W, rows);
  const d = im.data;
  const sunFlat = Math.hypot(sun.x, sun.z);
  const sx = sun.x / sunFlat;
  const sz = sun.z / sunFlat;
  for (let j = 0; j < rows; j++) {
    const th = ((j + 0.5) / H) * Math.PI;
    const dy = Math.cos(th);
    const r = Math.sin(th);
    const up = Math.max(0, dy);
    const high = Math.pow(up, 0.55);
    for (let i = 0; i < W; i++) {
      const ph = ((i + 0.5) / W) * Math.PI * 2;
      const dx = -Math.cos(ph) * r;
      const dz = Math.sin(ph) * r;
      const toSun = dx * sun.x + dy * sun.y + dz * sun.z;
      const near = Math.max(0, toSun);
      const side = 0.5 + 0.5 * (dx * sx + dz * sz) / Math.max(0.001, r);
      // Clear air: deep blue overhead, pale at the horizon, peach on the sun's side of it
      const glow = Math.pow(near, 6);
      let R = 196 + 48 * side - (196 + 48 * side - 58) * high;
      let G = 208 + 4 * side - (208 + 4 * side - 104) * high;
      let B = 220 - 44 * side - (220 - 44 * side - 170) * high;
      R += glow * 60;
      G += glow * 38;
      B += glow * 4;
      if (up > 0.012) {
        // Clouds on a flat ceiling, so they close up toward the horizon
        const k = 1.5 / (up + 0.13);
        const u = dx * k + 40;
        const v = dz * k + 40;
        const warp = noise(u * 0.7, v * 0.7) * 1.3;
        const m = fbm(u * 1.25 + warp, v * 1.25, 6);
        const cover = step(0.5, 0.66, m) * step(0.012, 0.1, up);
        // High thin streaks behind them
        const wisp = step(0.5, 0.85, fbm(u * 0.5 + 9, v * 2.1 + warp, 4)) * 0.22 * step(0.05, 0.3, up) * (1 - cover);
        if (wisp > 0) {
          R += (250 - R) * wisp;
          G += (243 - G) * wisp;
          B += (236 - B) * wisp;
        }
        if (cover > 0) {
          // How much thicker it is a little way toward the sun: that side of it is bright, the other in its own shade
          const m2 = fbm((u + sx * 0.22) * 1.25 + warp, (v + sz * 0.22) * 1.25, 4);
          const lit = Math.min(1, Math.max(0, 0.62 - (m2 - m) * 5.5 - Math.max(0, m - 0.62) * 1.7));
          const edge = Math.pow(near, 10) * (1 - step(0.62, 0.74, m));
          const cr = 128 + 127 * lit + edge * 60;
          const cg = 134 + 107 * lit + edge * 40;
          const cb = 156 + 66 * lit;
          const a = cover * 0.94;
          R += (cr - R) * a;
          G += (cg - G) * a;
          B += (cb - B) * a;
        }
      }
      const n = Math.random() * 2 - 1;
      const o = (j * W + i) * 4;
      d[o] = R + n;
      d[o + 1] = G + n;
      d[o + 2] = B + n;
      d[o + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  return c;
}
