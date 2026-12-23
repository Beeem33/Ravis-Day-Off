import * as THREE from 'three';
import { V, shoot, duskBeach, heli, kit, type Rig } from './studio';
import { port, still } from './cast';
import { canvas, sky, path, grad, glow, dots, finish, css, lettering, tint, embers, mist, type C2, type Pt, type Word, type Sky } from './art';
import { rng, run, spatter } from './paint';

/** Poster 1: the box. Eight panels, black between them, the title over the middle. */
export const W1 = 2880, H1 = 3840;
const LAMPS: [number, number, number][] = [];
const INK = { brush: 7, line: 2.3, outline: 9, inkBias: 0.012, steps: 6 };
const rig = (key: number, l: number, r: number, o: Partial<Rig> & { k?: number; kl?: number; kr?: number } = {}): Rig => ({
  key: [key, o.k ?? 3, V(0.55, 0.5, 1)], rimL: [l, o.kl ?? 5, V(-1, 0.35, -0.7)], rimR: [r, o.kr ?? 4.5, V(1, 0.5, -0.9)], sky: [0x9098d8, 0x80406a, 1.5], ...o
});

export async function poster1(only?: string): Promise<HTMLCanvasElement> {
  const [cv, g] = canvas(W1, H1);
  g.fillStyle = '#08040c';
  g.fillRect(0, 0, W1, H1);

  /** One panel: its corners, what's painted in it (in its own box), and what's allowed out over its edge. */
  const panel = (name: string, p: Pt[], paint: (q: C2, w: number, h: number) => void): void => {
    if (only && only !== name) return;
    const xs = p.map((a) => a[0]), ys = p.map((a) => a[1]);
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const [c, q] = canvas(w, h);
    paint(q, w, h);
    // Pulled in from its neighbours by half the gutter, the outer edges of the sheet by a whole one
    const cx = xs.reduce((a, b) => a + b) / p.length, cy = ys.reduce((a, b) => a + b) / p.length;
    void cx; void cy;
    g.save();
    path(g, p);
    g.clip();
    g.drawImage(c, x, y);
    // darker toward its corners
    g.fillStyle = grad(g, 0, y, 0, y + h, [[0, 'rgba(10,2,24,0.22)'], [0.25, 'rgba(10,2,24,0)'], [0.7, 'rgba(10,2,24,0)'], [1, 'rgba(10,2,24,0.42)']]);
    g.fillRect(x, y, w, h);
    g.restore();
    g.save();
    path(g, p);
    g.strokeStyle = '#08040c';
    g.lineWidth = 34;
    g.lineJoin = 'miter';
    g.stroke();
    g.restore();
  };
  const bg = (q: C2, w: number, h: number, s: Sky): void => q.drawImage(sky(Math.round(w), Math.round(h), s), 0, 0);

  const TL: Pt = [0, 0], T1: Pt = [880, 0], T2: Pt = [2030, 0], TR: Pt = [W1, 0];
  const A0: Pt = [0, 1110], A1: Pt = [765, 985], A2: Pt = [2150, 1250], A3: Pt = [W1, 1120];
  const M1: Pt = [800, 1560], M2: Pt = [2120, 1560];
  const B0: Pt = [0, 2500], B1: Pt = [845, 2330], B2: Pt = [2035, 2420], B3: Pt = [W1, 2290];
  const D0: Pt = [0, H1], D1: Pt = [1010, H1], D2: Pt = [1900, H1], D3: Pt = [W1, H1];

  // --- the helicopter over the hill
  panel('heli', [TL, T1, A1, A0], (q, w, h) => {
    const s = duskBeach({ zenith: 0x0a62b8, hor: 0x9fe4f4, sea: [0x6fe0c8, 0x1fa0a8, 0x0c5a80], sun: 0xffe0a0, sunAt: V(0.4, 0.5, 0.8), sky: 0x8fd8ea, skyK: 1.8, sunK: 3.6, far: 500 });
    q.drawImage(shoot([], { w, h, at: V(-34, 1.5, 6), to: V(-6, 9.5, -22), fov: 52, rig: { sky: [0, 0, 0] }, scene: s, ink: { ...INK, brush: 6, outline: 0, sat: 1.25 } }), 0, 0);
    glow(q, w * 0.1, h * 0.1, w * 0.9, 0xfff0c0, 0.35);
    q.drawImage(shoot([heli(0xd8391f)], { w, h, at: V(-6.8, -1.2, -9.4), to: V(0.3, 0.3, 1), fov: 62, roll: 0.16, rig: { key: [0xffecc8, 4.5, V(0.4, 0.9, 1)], rimL: [0xffc070, 5, V(-1, 0.6, -0.6)], rimR: [0x40d8ff, 4, V(1, 0.4, -0.8)], sky: [0x90d0f0, 0x506080, 1.4], env: 1 }, reach: 8, ink: { ...INK, brush: 5 } }), 0, -h * 0.06);
  });
  // --- the front desk, dark
  panel('dark', [T2, TR, A3, A2], (q, w, h) => {
    bg(q, w, h, { c: [0xd0246e, 0xff6a5a, 0xffc65c], sun: [0.24, 0.5], sunR: 0.3, sunC: [0xfff0b0, 0xffa94a], lit: 0xffd08a, dark: 0xe04a6a, cloud: 0.8, size: 2.2, seed: 4, hor: -0.1 });
    dots(q, 0, h * 0.35, w, h * 0.65, 26, 'rgba(180,20,90,0.35)', [0, 1]);
    q.drawImage(port('dark', { w, h, span: 0.5, yaw: -10, pitch: 2, dist: 1.9, x: 0.03, y: 0.03, rig: rig(0xffe0c0, 0xffb060, 0xff4a90, { key: [0xffe0c0, 3, V(0.15, 0.45, 1)], sky: [0xffd0c0, 0xb06060, 2.4] }), ink: { ...INK, posterise: 0.45 } }), 0, 0);
  });
  // --- the boss
  panel('boss', [A0, A1, M1, B1, B0], (q, w, h) => {
    bg(q, w, h, { c: [0x2a0a2c, 0x8a1030, 0xff5a22], sun: [0.5, 0.55], sunR: 0.5, sunC: [0xff9a3a, 0xff3c1c], glow: 1, lit: 0xff7a3a, dark: 0x5a0c2c, cloud: 1.05, size: 2, seed: 9, rays: 0.8, hor: -0.1 });
    const b = port('roar', { w, h, span: 0.86, yaw: 20, pitch: -7, dist: 1.5, x: -0.1, y: 0.17, roll: -0.05, rig: rig(0xffe2c4, 0xff5a20, 0xffb040, { k: 3.6, kl: 6, kr: 6 }), ink: INK });
    q.drawImage(b, 0, 0);
    q.save();
    spatterPx(q, w * 0.1, h * 0.92, -0.9, w * 0.7, 0.5, 60, w * 0.02, 5);
    q.restore();
  });
  // --- his car, and his plane going over
  panel('car', [A2, A3, B3, B2, M2], (q, w, h) => {
    const s = duskBeach({ zenith: 0x3b1e78, hor: 0xff8fb0, sea: [0xff9ec0, 0x9a5ac8, 0x3a2a88], sun: 0xffc0a0, sunAt: V(-0.6, 0.35, 0.7), sky: 0xc8a0ff, skyK: 1.7, sunK: 3.2 });
    q.drawImage(shoot([], { w, h, at: V(-52, 1.4, 1.5), to: V(0, 9.4, -3.5), fov: 46, rig: { sky: [0, 0, 0] }, scene: s, ink: { ...INK, brush: 6, outline: 0, sat: 1.2 } }), 0, 0);
    const vr: Rig = { key: [0xffe4cc, 4, V(0.4, 0.9, 1)], rimL: [0xff5aa8, 6, V(-1, 0.6, -0.6)], rimR: [0x6ad0ff, 5, V(1, 0.6, -0.8)], sky: [0xa080f0, 0x603060, 1.3], env: 1.3 };
    q.drawImage(shoot([kit.bossWidebody().group], { w, h, at: V(-46, -18, -56), to: V(-4, -21, 0), fov: 68, roll: -0.12, rig: vr, reach: 45, ink: { ...INK, brush: 5, outline: 6 } }), 0, 0);
    q.drawImage(shoot([kit.bossCar().group], { w, h, at: V(-3.0, 0.5, -6.0), to: V(0, 1.0, 0), fov: 58, roll: 0.07, shift: [-0.1, -0.16], rig: vr, reach: 4, ink: { ...INK, brush: 5 } }), 0, 0);
    // sand thrown up behind the wheels
    q.drawImage(mist(Math.round(w), Math.round(h), 0xffd0c0, { size: 4, seed: 6, amt: 0.9, top: 0.22, low: 1 }), 0, 0);
    // the headlamps
    for (const [x, y, r] of LAMPS) {
      glow(q, w * x, h * y, w * r, 0xfff0c8, 0.95);
      glow(q, w * x, h * y, w * r * 2.6, 0xffb0a0, 0.5, 'screen', 0.16);
    }
  });
  // --- the suits
  panel('suits', [B0, B1, D1, D0], (q, w, h) => {
    bg(q, w, h, { c: [0x06303a, 0x0c6a70, 0x7ad8b0], sun: [0.75, 0.75], sunR: 0.12, sunC: [0xf4fff0, 0xc8ffd8], lit: 0x9af0d0, dark: 0x0a4a56, cloud: 1, size: 2.4, seed: 14, glow: 0.8, rays: 0.7, hor: -0.1 });
    const r = rig(0xe8f4ff, 0x30ffd0, 0xffc060, { k: 3.6, kl: 5, kr: 5 });
    const back = port('ag3', { w, h, span: 1.25, yaw: 26, pitch: -2, dist: 2.2, x: 0.24, y: 0.3, rig: r, ink: INK });
    q.drawImage(tint(back, [[0, 'rgba(12,90,98,0.35)'], [1, 'rgba(12,90,98,0.5)']]), 0, 0);
    q.drawImage(port('ag1', { w, h, span: 1.05, yaw: 10, pitch: -3, dist: 1.7, x: 0.04, y: 0.12, rig: r, ink: INK }), 0, 0);
  });
  // --- the floor
  panel('floor', [B1, B2, D2, D1], (q, w, h) => {
    bg(q, w, h, { c: [0xf0a020, 0xffc83a, 0xfff0a8], sun: [0.5, 0.5], sunR: 0.32, sunC: [0xffffe8, 0xfff0a0], lit: 0xfff0b8, dark: 0xf09a28, cloud: 0.6, size: 2, seed: 21, rays: 1.2, glow: 1, hor: -0.1 });
    dots(q, 0, 0, w, h * 0.6, 28, 'rgba(230,110,10,0.4)', [0, -1]);
    const r = rig(0xffecd0, 0xff7a30, 0xffffff, { k: 3.6 });
    const put = (n: string, x: number, y: number, span: number, yaw: number, t = 0): void => {
      const c = port(n, { w, h, span, yaw, pitch: -4, dist: 2.2, x, y, rig: r, ink: INK });
      q.drawImage(t ? tint(c, [[0, `rgba(255,170,40,${t})`], [1, `rgba(240,120,20,${t})`]]) : c, 0, 0);
    };
    put('marcus', -0.05, 0.08, 1.7, -10, 0.25);
    put('owen', 0.24, 0.13, 1.7, 10, 0.25);
    put('dev', 0.33, -0.06, 1.5, 14);
    put('sanjay', 0.05, -0.17, 1.55, -20);
  });
  // --- the front desk, fair
  panel('blonde', [B2, B3, D3, D2], (q, w, h) => {
    bg(q, w, h, { c: [0x0a6ab8, 0x2ab8d8, 0xb8f4e0], sun: [0.8, 0.8], sunR: 0.14, sunC: [0xffffff, 0xfff4c0], lit: 0xffffff, dark: 0x5ac0dc, cloud: 1.05, size: 2.3, seed: 31, hor: -0.1 });
    dots(q, 0, h * 0.3, w, h * 0.7, 28, 'rgba(10,90,180,0.3)', [0, 1]);
    q.drawImage(port('blonde', { w, h, span: 0.6, yaw: 12, pitch: 2, dist: 1.9, x: 0.0, y: 0.03, rig: rig(0xfff0dc, 0x50f0ff, 0xffe080, { k: 2.7, sky: [0xffffff, 0xc09080, 2.2] }), ink: { ...INK, posterise: 0.45 } }), 0, 0);
  });
  // --- Ravi, over the sun, in the biggest one
  panel('ravi', [T1, T2, A2, M2, B2, B1, M1, A1], (q, w, h) => {
    bg(q, w, h, { c: [0x10204a, 0x1c6a8a, 0xffb84a], sun: [0.5, 0.72], sunR: 0.36, sunC: [0xfff4c4, 0xffa03a], lit: 0xffc27a, dark: 0x2a5a80, cloud: 0.95, size: 2.1, seed: 40, rays: 0.9, glow: 1, hor: 0.25 });
    const s = duskBeach({ zenith: 0x1c6a8a, hor: 0xffb84a, sea: [0xffb060, 0xb06a60, 0x2a4a70], sun: 0xffb060, sunAt: V(-0.8, 0.25, -0.5), sky: 0x6090c0, skyK: 0.9, sunK: 2.4 });
    void s;
    q.drawImage(port('aim', { w, h: Math.round(h * 0.72), span: 0.94, yaw: -24, pitch: -5, dist: 1.55, x: -0.04, y: 0.2, rig: rig(0xffe6c8, 0xffa050, 0x40d8ff, { k: 3.6, kl: 2.6, kr: 5 }), ink: INK }), 0, 0);
  });
  if (!only) title1(g);
  return finish(cv, { bloom: 0.35, grain: 0.04, vig: 0.12, ca: 0.002, thresh: 0.8, contrast: 1.06, sat: 1.08 });
}

/** `spatter` in pixels, y down. */
export function spatterPx(q: C2, x: number, y: number, dir: number, reach: number, spread: number, n: number, r: number, seed: number): void {
  spatter(q, x, y, dir, reach, spread, n, r, seed);
}

/** Our own lettering: fat showcard capitals, ringed black, white, black, blood off the bottom of them. */
export function title1(g: C2, cx = 1470, y = 1870): void {
  const f = 'Showcard Gothic';
  const ws: Word[] = [
    { t: "RAVI'S", x: cx - 10, y, s: 500, font: f, rot: -0.035, sx: 0.98 },
    { t: 'DAY OFF', x: cx, y: y + 408, s: 480, font: f, rot: -0.035, sx: 0.86 }
  ];
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.65)';
  g.shadowBlur = 90;
  g.shadowOffsetY = 40;
  lettering(g, ws, [[134, '#0a0410']], () => '#0a0410');
  g.restore();
  lettering(g, ws, [[134, '#0a0410'], [86, '#fff8ec'], [56, '#0a0410']], (_w, i) => (i ? grad(g, 0, -400, 0, 20, [[0, '#ffe27a'], [0.45, '#ff9a3a'], [0.75, '#ff4a4a'], [1, '#d81e6a']]) : '#fffaf0'), (q, w, i) => {
    // a lit edge along the tops, shade along the bottoms
    q.save();
    q.globalCompositeOperation = 'source-over';
    q.lineWidth = 7;
    q.strokeStyle = i ? 'rgba(255,246,200,0.9)' : 'rgba(255,255,255,0.9)';
    q.strokeText(w.t, 0, 0);
    q.restore();
  });
}
Object.assign((window as unknown as { P: object }).P, { poster1, title1, still, THREE2: THREE, css, run, rng, embers });
