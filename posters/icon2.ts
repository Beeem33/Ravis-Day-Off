import { V, type Rig } from './studio';
import { port, type Still } from './cast';
import { canvas, grad, glow, path, type C2 } from './art';
import { hero } from './hero';
import { shrink, SIZES, ico } from './icon';

/** Three more goes at the icon. Each comes in two cuts: `s` 0 for 64 px and up, 1 for what's on the taskbar. */
const S = 1024;
type Cut = 0 | 1;
const stills = new Map<string, Still>();
const keep = (k: string, f: () => Still): Still => {
  let s = stills.get(k);
  if (!s) stills.set(k, (s = f()));
  return s;
};
const INK = { inkBias: 0.012, steps: 6, sat: 1.22 };
const box = (g: C2, i: number, r: number): void => { g.beginPath(); g.roundRect(i, i, S - i * 2, S - i * 2, r); };

/** At work: the headset on, square to us, and not happy to help. */
export function calling(s: Cut): HTMLCanvasElement {
  const him = keep('call', () => hero(null, false, false, true, [0, 2, 3, 1, -1, -3]));
  const [c, g] = canvas(S, S);
  const cx = S / 2, cy = S * 0.54, R = S * (s ? 0.455 : 0.44);
  g.save();
  g.shadowColor = 'rgba(30,0,6,0.5)';
  g.shadowBlur = 26;
  g.shadowOffsetY = 10;
  g.fillStyle = '#26060c';
  g.beginPath();
  g.arc(cx, cy, R, 0, 7);
  g.fill();
  g.restore();
  const r = R - (s ? 34 : 24);
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, 7);
  g.clip();
  g.fillStyle = grad(g, 0, cy - r, 0, cy + r, [[0, '#ffc62e'], [1, '#ff8a1c']]);
  g.fillRect(0, 0, S, S);
  if (!s) {
    g.fillStyle = 'rgba(232,52,28,0.9)';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.1, w = Math.PI / 16;
      path(g, [[cx, cy], [cx + Math.cos(a) * S, cy + Math.sin(a) * S], [cx + Math.cos(a + w) * S, cy + Math.sin(a + w) * S]]);
      g.fill();
    }
    glow(g, cx, cy, r * 0.9, 0xffd040, 0.75, 'source-over');
  }
  g.restore();
  const rig: Rig = { key: [0xfff0e0, s ? 4.2 : 3.5, V(-0.25, 0.7, 1)], rimL: [0xffb040, 5, V(-1, 0.5, -0.8)], rimR: [0xff7a30, 6, V(1, 0.5, -0.8)], sky: [0xd8eef4, 0x8a4a3a, 1.9], env: 0.35 };
  const p = port(him, { w: S, h: S, span: s ? 0.35 : 0.4, x: 0, y: s ? 0.0 : 0.045, yaw: 16, pitch: 2, dist: 2.2, rig, ink: { ...INK, brush: s ? 13 : 7, line: s ? 6 : 3, outline: s ? 26 : 15, shadow: 0x3a0c14, shadowAmt: 0.32, light: 0xffe4b8, lightAmt: 0.22 } });
  const [m, q] = canvas(S, S);
  q.beginPath();
  q.arc(cx, cy, r, 0, 7);
  q.rect(0, 0, S, cy + S * 0.04);
  q.fill();
  q.globalCompositeOperation = 'source-in';
  q.drawImage(p, 0, 0);
  g.drawImage(m, 0, 0);
  return c;
}

/** Printed: three inks, nothing between them. Half of him's gone into the black. */
export function stencil(s: Cut): HTMLCanvasElement {
  const him = keep('plain', () => hero(null));
  const N = S * 2;
  const rig: Rig = { key: [0xffffff, 5.2, V(1, 0.42, 0.42)], rimL: [0xffffff, 0.001, V(-1, 0, 0)], sky: [0xffffff, 0x777777, 0.42], env: 0 };
  const p = port(him, { w: N, h: N, span: s ? 0.335 : 0.375, x: -0.03, y: s ? -0.005 : 0.025, yaw: -10, pitch: -3, dist: 2.2, rig, ink: { ...INK, brush: s ? 16 : 13, line: 4, ink: 0, outline: 0, shadowAmt: 0, lightAmt: 0, posterise: 0, sat: 0 } });
  const [b, q] = canvas(N, N);
  q.filter = `blur(${s ? 9 : 5}px)`;
  q.drawImage(p, 0, 0);
  const d = q.getImageData(0, 0, N, N), a = d.data;
  // black, red, cream; a soft edge a couple of pixels wide so it comes down clean
  const K = [16, 12, 16], M = [226, 40, 30], L = [255, 240, 214];
  const st = (x: number, e: number): number => Math.min(1, Math.max(0, (x - e) / 5 + 0.5));
  for (let i = 0; i < a.length; i += 4) {
    const l = a[i], u = st(l, s ? 62 : 58), v = st(l, s ? 120 : 126);
    for (let k = 0; k < 3; k++) a[i + k] = K[k] + (M[k] - K[k]) * u + (L[k] - M[k]) * v;
    a[i + 3] = 255 * st(a[i + 3], 128);
  }
  q.filter = 'none';
  q.putImageData(d, 0, 0);
  const [c, g] = canvas(S, S);
  box(g, s ? 0 : 20, s ? 190 : 200);
  g.clip();
  g.fillStyle = '#ffb21c';
  g.fillRect(0, 0, S, S);
  g.drawImage(b, 0, 0, S, S);
  return c;
}

/** Too close: from his brow to his chin, fire on one side of him and the night on the other. */
export function close(s: Cut): HTMLCanvasElement {
  const him = keep('bare', () => hero(null, false));
  const [c, g] = canvas(S, S);
  g.save();
  box(g, s ? 0 : 20, s ? 180 : 200);
  g.clip();
  g.fillStyle = grad(g, 0, 0, S, 0, [[0, '#ff4a1c'], [0.5, '#4a1030'], [1, '#062a44']]);
  g.fillRect(0, 0, S, S);
  const rig: Rig = { key: [0xffd8c0, s ? 2.6 : 2.0, V(0.1, 0.6, 1)], rimL: [0xff4210, 13, V(-1, 0.25, 0.12)], rimR: [0x18b8ff, 12, V(1, 0.3, 0.1)], sky: [0x8090c0, 0x301830, 0.9], env: 0.25 };
  g.drawImage(port(him, { w: S, h: S, span: s ? 0.235 : 0.245, x: -0.01, y: -0.045, yaw: -8, pitch: -2, dist: 2.0, roll: 0.05, rig, ink: { ...INK, brush: s ? 14 : 9, line: s ? 6.5 : 3.6, outline: 14, shadow: 0x12061e, shadowAmt: 0.45, light: 0xffe0c0, lightAmt: 0.15, sat: 1.35 } }), 0, 0);
  g.restore();
  g.save();
  const e = s ? 26 : 22;
  g.lineWidth = e;
  g.strokeStyle = '#0c0612';
  box(g, (s ? 0 : 20) + e / 2, (s ? 180 : 200) - e / 2);
  g.stroke();
  g.restore();
  return c;
}
export const DESIGNS = { headset: calling, stencil, closeup: close };
/** Every size of one of them, and the .ico. */
export function set(f: (s: Cut) => HTMLCanvasElement): Map<number, HTMLCanvasElement> {
  const a = f(0), b = f(1);
  return new Map(SIZES.map((n) => [n, shrink(n >= 64 ? a : b, n, n >= 64 ? 0.15 : n > 24 ? 0.35 : 0.5)]));
}
/** All of them side by side as they'd sit on a dark desktop and a light one. */
export function sheet(): HTMLCanvasElement {
  const fs = Object.values(DESIGNS), [c, g] = canvas(1620, 1100);
  g.fillStyle = '#e9ecef';
  g.fillRect(0, 0, 1620, 1100);
  g.fillStyle = '#16375e';
  g.fillRect(0, 0, 1620, 640);
  fs.forEach((f, i) => {
    const x = i * 540, m = set(f), big = f(0), t = f(1);
    g.drawImage(big, x + 20, 10, 500, 500);
    for (const y of [520, 650]) { let u = x + 24; for (const n of [96, 64, 48, 32, 24, 16]) { g.drawImage(m.get(n)!, u, y); u += n + 18; } }
    g.drawImage(t, x + 20, 780, 300, 300);
    g.imageSmoothingEnabled = false;
    g.drawImage(m.get(16)!, x + 335, 790, 128, 128);
    g.drawImage(m.get(32)!, x + 335, 930, 160, 160);
    g.imageSmoothingEnabled = true;
  });
  return c;
}
Object.assign((window as unknown as { P: object }).P, { DESIGNS, iconSet: set, iconSheet: sheet, ico });
