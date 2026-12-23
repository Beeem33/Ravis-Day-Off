import { V, shoot, heli, kit, type Rig } from './studio';
import { port, type Frame } from './cast';
import { canvas, sky, grad, glow, finish, tint, embers, mist, palm, css, type C2 } from './art';
import { rng, run, spatter } from './paint';

/**
 * Poster 3: the clean one. Sea fog, wet sand like a mirror, the title standing
 * in it the size of a building with Level 20's sunset inside the letters, and
 * the two of them in front of it.
 */
const W = 2160, H = 3840;
/** Where the sand starts. */
const HOR = 2560;
const INK = { brush: 6, line: 2.1, outline: 7, inkBias: 0.012, steps: 6, shadow: 0x12303c, shadowAmt: 0.35, light: 0xfff0e0, lightAmt: 0.25, sat: 1.12 };
const FOG = 0xe4ece6, FOG_LO = 0xf4d9c4;
const R: Rig = { key: [0xfff2e6, 2.9, V(0.5, 0.6, 1)], rimL: [0xff9a6a, 5, V(-1, 0.6, -0.8)], rimR: [0x9af0f0, 5, V(1, 0.6, -0.8)], sky: [0xe0f4f4, 0xb08a80, 1.6], env: 0.6 };

export async function poster3(): Promise<HTMLCanvasElement> {
  const [cv, g] = canvas(W, H);
  // The air: cool above, warm low down where the light's coming through
  g.fillStyle = grad(g, 0, 0, 0, H, [[0, '#9fcfd0'], [0.22, '#cfe4dc'], [0.5, '#f6e6d2'], [HOR / H, '#ffd9b8'], [HOR / H + 0.002, '#f0c3a4'], [0.76, '#c2a89c'], [0.87, '#5f7c84'], [1, '#1f4a58']]);
  g.fillRect(0, 0, W, H);
  glow(g, W / 2, 1900, 1900, 0xffe2b8, 0.75, 'screen');
  g.drawImage(mist(W, H, 0xffffff, { size: 2.2, seed: 5, amt: 0.55, low: 0, top: 1.4 }), 0, 0);

  // Far off in it: the hill's palms
  palm(g, 150, HOR + 10, 1250, 0.08, 11, css(0xb9cfc8));
  palm(g, 2010, HOR + 10, 1120, -0.1, 12, css(0xb9cfc8));
  g.drawImage(mist(W, H, FOG, { size: 2.6, seed: 9, amt: 0.6, low: 0, top: 1.2 }), 0, 0);

  // ---- the letters
  const L = letters();
  const reflect = (c: HTMLCanvasElement, line: number, a: number, len: number): void => {
    const m = ripple(c, line, a, len);
    g.drawImage(m, 0, 0);
  };
  reflect(L, HOR + 16, 0.6, 1500);
  g.drawImage(L, 0, 0);
  // (their feet in the fog)
  g.drawImage(mist(W, H, FOG_LO, { size: 3, seed: 17, amt: 0.75, low: 0, top: 1 }), 0, 0, W, H, 0, 0, W, H);
  g.fillStyle = grad(g, 0, HOR - 520, 0, HOR + 60, [[0, css(0xffe6cf, 0)], [0.85, css(0xffe6cf, 0.6)], [1, css(0xffe6cf, 0)]]);
  g.fillRect(0, HOR - 520, W, 580);

  // The light coming in low along the water
  glow(g, W / 2, HOR - 10, 1300, 0xffc890, 0.75, 'screen', 0.12);
  const vr: Rig = { ...R, key: [0xfff0e4, 3.4, V(0.4, 0.9, 1)], env: 1.4 };
  g.drawImage(tint(shoot([heli(0x0d7f86)], { w: W, h: 1000, at: V(-8.4, -3.4, -9.6), to: V(0, 1.6, 1), fov: 60, roll: 0.13, shift: [-0.3, 0.1], rig: vr, reach: 8, ink: { ...INK, brush: 4, outline: 5 } }), [[0, css(FOG, 0.12)], [1, css(FOG, 0.2)]]), 540, 1030, W * 0.82, 820);

  /** Stand somebody on the sand: his feet at (x, y), `m` px to the metre. */
  const stand = (n: string, x: number, y: number, m: number, f: Partial<Frame>, fog = 0, refl = 0.5): (() => void) => {
    const headUp = 1.62;
    // (taken at twice the size, so his face is painted with a finer brush)
    const bw = m * 1.9, bh = m * 2.45, up = m * 0.58, k = Math.min(2, 4000 / bh);
    const [c, cg] = canvas(W, H);
    const big = port(n, { w: Math.round(bw * k), h: Math.round(bh * k), span: bh / m, x: 0, y: 0.5 - up / bh, dist: 6.5, pitch: -5, rig: R, ink: { ...INK, outline: 11, line: 2.4 }, ...f });
    cg.drawImage(big, x - bw / 2, y - headUp * m - up, bw, bh);
    if (fog) tint(c, [[0, css(0xf0e2d4, fog)], [1, css(0xf6dcc8, Math.min(1, fog * 1.15))]]);
    ground(g, x, y, m * 0.55, 0.42 * (1 - fog));
    reflect(c, y - m * 0.03, refl, m * 1.3);
    return () => {
      ground(g, x, y, m * 0.5, 0.4 * (1 - fog));
      g.drawImage(c, 0, 0);
    };
  };
  // The floor and the suits, only shapes in it yet
  stand('marcus', 250, HOR + 50, 270, { yaw: 14 }, 0.74, 0.25)();
  stand('owen', 470, HOR + 30, 262, { yaw: 10 }, 0.8, 0.25)();
  stand('dev', 90, HOR + 70, 285, { yaw: 16 }, 0.72, 0.25)();
  stand('ag3', 1720, HOR + 40, 268, { yaw: 24 }, 0.78, 0.25)();
  stand('ag2', 1900, HOR + 60, 282, { yaw: 20 }, 0.72, 0.25)();
  stand('ag1', 2090, HOR + 75, 290, { yaw: 24 }, 0.7, 0.25)();

  // ---- the cars
  const car = (o: THREEGroup, x: number, y: number, w: number, at: [number, number, number], shiftY: number, fog: number): void => {
    const h = Math.round(w * 0.62);
    const c = shoot([o], { w, h, at: V(...at), to: V(0, 0.62, 0), fov: 30, rig: vr, reach: 3.6, ink: { ...INK, brush: 5 } });
    tint(c, [[0, css(0xf0e2d4, fog)], [1, css(0xf4dccb, fog)]]);
    const [big, q] = canvas(W, H);
    q.drawImage(c, x - w / 2, y - h * shiftY);
    ground(g, x, y - h * 0.03, w * 0.42, 0.5, 0.16);
    reflect(big, y, 0.5, h * 0.7);
    g.drawImage(big, 0, 0);
  };
  car(kit.civic().group, 400, 2880, 1180, [3.9, 0.95, -8.2], 0.66, 0.1);
  car(kit.bossCar().group, 1790, 2880, 1300, [-3.9, 0.95, -8.2], 0.674, 0.1);
  g.drawImage(mist(W, H, 0xfff2e6, { size: 3.4, seed: 27, amt: 0.4, low: 0, top: 0.42 }), 0, 0);

  // ---- and the two of them
  const RX = 700, BX = 1560, M = 900, FY = 3440;
  const b = stand('square', BX, FY - 70, 855, { yaw: -22, pitch: -7 }, 0, 0.6);
  const r = stand('walk', RX, FY, M, { yaw: 14, pitch: -7 }, 0, 0.6);
  b();
  r();
  // What's come off LUCILLE
  const tx = RX - 0.624 * M, ty = FY - 0.172 * M;
  g.save();
  spatter(g, tx, ty + 95, 0.2, 170, 3.1, 60, 13, 4);
  g.translate(0, ty + 100);
  g.scale(1, 0.3);
  g.fillStyle = 'rgba(104,4,10,0.95)';
  g.beginPath();
  g.ellipse(tx + 4, 0, 66, 60, 0, 0, 7);
  g.ellipse(tx + 62, 14, 34, 30, 0, 0, 7);
  g.fill();
  g.restore();
  run(g, tx - 8, ty - 12, 62, 11, 3, 1);
  run(g, tx + 16, ty - 16, 34, 9, 7, 1);

  g.drawImage(mist(W, H, 0xfff4ea, { size: 4, seed: 33, amt: 0.5, low: 0, top: 0.2 }), 0, 0);
  embers(g, W, H, 70, 15, [0xff9a5a, 0xffd0a0, 0xff6a5a], { size: 4, from: 0.8, big: 0.12, clear: [[RX, 2500, 640], [BX, 2500, 640], [RX, 3200, 500], [BX, 3200, 500], [180, 3340, 260]] });
  return finish(cv, { bloom: 0.3, grain: 0.04, vig: 0.32, vigC: 0x123038, ca: 0.004, thresh: 0.88, contrast: 1.08, sat: 1.1 });
}
type THREEGroup = ReturnType<typeof kit.civic>['group'];

/** DAY over OFF, to the width of the sheet, the beach at sundown showing through them. */
function letters(): HTMLCanvasElement {
  const [c, g] = canvas(W, H);
  const f = 'Impact';
  const line = (t: string, y: number, h: number): void => {
    g.save();
    g.font = `1000px "${f}"`;
    g.textAlign = 'left';
    const b = g.measureText(t);
    const w = b.actualBoundingBoxRight + b.actualBoundingBoxLeft, a = b.actualBoundingBoxAscent;
    g.translate(110, y);
    g.scale((W - 220) / w, h / a);
    g.fillText(t, b.actualBoundingBoxLeft, 0);
    g.restore();
  };
  g.fillStyle = '#fff';
  line("RAVI'S", 690, 520);
  line('DAY', 1490, 720);
  line('OFF', HOR + 16, 1010);
  // What's in them
  g.globalCompositeOperation = 'source-atop';
  g.drawImage(sky(W, H, { c: [0x0e4a6a, 0xe83a5e, 0xffb03a], hor: 0.33, sun: [0.5, 0.52], sunR: 0.36, sunC: [0xfff4b8, 0xff7a38], lit: 0xffa66a, dark: 0x8a2462, cloud: 0.95, size: 2.2, seed: 71, rays: 0.7, glow: 0.7, over: 0.75 }), 0, 0);
  palm(g, 200, HOR + 60, 2050, 0.1, 31, '#3a0c40', '#ffb060');
  palm(g, 1960, HOR + 60, 1850, -0.06, 32, '#3a0c40', '#ffb060');
  palm(g, 1180, HOR + 60, 900, 0.12, 33, '#6a1850', '#ffb060');
  // lighter down where the fog has them, a hard light along the edges
  g.fillStyle = grad(g, 0, 380, 0, HOR, [[0, 'rgba(255,240,225,0)'], [0.7, 'rgba(255,236,216,0.02)'], [0.88, 'rgba(255,234,212,0.25)'], [1, 'rgba(255,232,210,0.8)']]);
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  return c;
}

/** `c` turned over about `line`, broken up by what's moving on the water, going off with depth. */
function ripple(c: HTMLCanvasElement, line: number, a: number, len: number): HTMLCanvasElement {
  const [o, q] = canvas(W, H);
  const r = rng(Math.round(line));
  const step = 3, ph = r() * 6;
  for (let d = 0; d < len && line + d < H; d += step) {
    const k = d / len;
    const w = (Math.sin(d * 0.06 + ph) * 4 + Math.sin(d * 0.021) * 8 + Math.sin(d * 0.17 + ph * 2) * 2) * (0.25 + k * 1.9);
    q.globalAlpha = a * Math.pow(1 - k, 1.2) * (0.86 + 0.14 * Math.sin(d * 0.09));
    const sy = Math.round(line - d - step);
    if (sy < 0) break;
    q.drawImage(c, 0, sy, W, step, w, line + d, W, step + 0.6);
  }
  const [o2, q2] = canvas(W, H);
  q2.filter = 'blur(4px)';
  q2.drawImage(o, 0, 0);
  return o2;
}
/** The dark under something standing on the sand. */
function ground(g: C2, x: number, y: number, r: number, a: number, sy = 0.14): void {
  glow(g, x, y, r, 0x4a3a40, a, 'multiply', sy);
  glow(g, x, y, r * 0.6, 0x2a1c28, a, 'multiply', sy * 0.8);
}

Object.assign((window as unknown as { P: object }).P, { poster3 });
