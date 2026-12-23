import { V, shoot, kit, spot, type Rig, type Shot } from './studio';
import { port, shotOf, type Frame } from './cast';
import { canvas, sky, grad, glow, finish, lettering, tint, embers, mist, palm, fadeFoot, type C2, type Word } from './art';
import { chopper } from './props';
import { rng } from './paint';

/** Poster 2 again, in teal and gold: fewer of them, Ravi with a gun in each hand, and things in the air that are flying. */
export const W = 2160, H = 3840;
const INK = { brush: 7, line: 2.3, outline: 8, inkBias: 0.012, steps: 6, shadow: 0x06283a, shadowAmt: 0.42, light: 0xffdca0, lightAmt: 0.26, sat: 1.18 };
const R = (o: Partial<Rig> = {}): Rig => ({
  key: [0xffe6cc, 2.8, V(0.45, 0.45, 1)], rimL: [0xffa03a, 7, V(-1, 0.5, -0.75)], rimR: [0xffb850, 7, V(1, 0.55, -0.8)], sky: [0x9fdce4, 0x1c5a66, 1.6], env: 0.45, ...o
});
const LX = [728, 1412], LY = 2862;

/** Something moving fast: itself, dragged out behind it along (dx, dy) and going soft. */
function swept(g: C2, c: HTMLCanvasElement, dx: number, dy: number, n = 26, a = 0.055): void {
  g.save();
  g.filter = 'blur(5px)';
  for (let i = n; i > 0; i--) {
    g.globalAlpha = a * (1 - i / (n + 1));
    g.drawImage(c, (dx * i) / n, (dy * i) / n);
  }
  g.restore();
  g.drawImage(c, 0, 0);
}
/** A vapour trail from (x, y) back toward (x1, y1), spreading and breaking up. */
function trail(g: C2, x: number, y: number, x1: number, y1: number, w0: number, w1: number, a: number, seed: number): void {
  const q = rng(seed), n = 150;
  g.save();
  g.filter = 'blur(4px)';
  for (let i = 0; i < n; i++) {
    const t = Math.pow(i / n, 1.15), r = w0 + (w1 - w0) * t;
    const px = x + (x1 - x) * t + (q() - 0.5) * r * 0.7, py = y + (y1 - y) * t + (q() - 0.5) * r * 0.7;
    const k = a * (1 - t) * Math.min(1, i / 6) * (0.6 + q() * 0.6);
    const gr = g.createRadialGradient(px, py, 0, px, py, r * 1.4);
    gr.addColorStop(0, `rgba(255,240,214,${k})`);
    gr.addColorStop(1, 'rgba(255,240,214,0)');
    g.fillStyle = gr;
    g.fillRect(px - r * 1.5, py - r * 1.5, r * 3, r * 3);
  }
  g.restore();
}
/** A muzzle flash at (x, y), blown out along `a`. */
function flash(g: C2, x: number, y: number, a: number, s: number, seed: number): void {
  const q = rng(seed);
  glow(g, x, y, s * 3.4, 0xff9a30, 0.55);
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalCompositeOperation = 'screen';
  const star = (k: number, c: string, blur: number): void => {
    g.filter = `blur(${blur}px)`;
    g.fillStyle = c;
    const spikes: [number, number][] = [[0, 1.9], [0.55, 0.95], [-0.5, 1.05], [1.25, 0.8], [-1.3, 0.75], [2.4, 0.4], [-2.3, 0.42]];
    for (const [t, l] of spikes) {
      const L = l * s * k * (0.9 + q() * 0.2), wd = 0.2 * s * k;
      g.beginPath();
      g.moveTo(Math.cos(t + 1.57) * wd, Math.sin(t + 1.57) * wd);
      g.quadraticCurveTo(Math.cos(t + 0.16) * L * 0.5, Math.sin(t + 0.16) * L * 0.5, Math.cos(t) * L, Math.sin(t) * L);
      g.quadraticCurveTo(Math.cos(t - 0.16) * L * 0.5, Math.sin(t - 0.16) * L * 0.5, Math.cos(t - 1.57) * wd, Math.sin(t - 1.57) * wd);
      g.fill();
    }
  };
  star(1.1, 'rgba(255,120,20,0.85)', 14);
  star(0.86, 'rgba(255,196,70,0.95)', 5);
  star(0.52, 'rgba(255,252,230,1)', 2);
  g.restore();
  glow(g, x, y, s * 0.8, 0xfff2cc, 0.95);
}
/** Smoke curling up off (x, y). */
function wisp(g: C2, x: number, y: number, h: number, seed: number): void {
  const q = rng(seed);
  g.save();
  g.globalCompositeOperation = 'screen';
  g.lineCap = 'round';
  for (let k = 0; k < 16; k++) {
    const p1 = q() * 6.28, amp = 0.05 + q() * 0.06, off = (q() - 0.5) * 0.12;
    let px = x, py = y;
    for (let i = 1; i <= 90; i++) {
      const t = i / 90;
      const nx = x + h * (t * 0.2 + Math.sin(t * 7.5 + p1 * 0.25) * amp * t * 1.7 + off * t * t), ny = y - h * t;
      g.filter = `blur(${(2 + t * 16).toFixed(1)}px)`;
      g.strokeStyle = `rgba(226,232,226,${0.1 * Math.pow(1 - t, 1.2) * Math.min(1, t * 14)})`;
      g.lineWidth = 7 + t * 54;
      if (i % 2) { g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); px = nx; py = ny; }
    }
  }
  g.restore();
}

export async function poster4(): Promise<HTMLCanvasElement> {
  const [cv, g] = canvas(W, H);
  const SX = W * 0.5, SY = 1180, SR = 0.375;
  g.drawImage(sky(W, H, { c: [0x06405e, 0x1c97a0, 0xffc861], hor: 0.4, over: 0.8, sun: [0.5, 1 - SY / H], sunR: SR, sunC: [0xfff6cc, 0xffa23a], lit: 0xffe6ba, dark: 0x1a7080, cloud: 0.7, size: 2.0, seed: 52, rays: 0.2, glow: 0.3, bars: 1 }), 0, 0);
  glow(g, SX, SY, 1300, 0xffb040, 0.06);
  const [pc, pg] = canvas(W, H);
  palm(pg, 60, 2500, 1500, 0.2, 3, '#2a8f94');
  palm(pg, 2130, 2500, 1300, -0.22, 4, '#2a8f94');
  palm(pg, 420, 2500, 1250, -0.1, 7, '#10606c', '#ffc25a');
  palm(pg, 1800, 2500, 1560, 0.06, 8, '#10606c', '#ffc25a');
  g.drawImage(fadeFoot(pc, 1650, 2440), 0, 0);

  const vr: Rig = { key: [0xffe8cc, 3.2, V(0.4, 0.9, 1)], rimL: [0xffa840, 8, V(-1, 0.6, -0.6)], rimR: [0xffc868, 8, V(1, 0.6, -0.8)], sky: [0x8fd4dc, 0x1a5660, 1.3], env: 1.2 };
  // The jet: high up, a long way off, on its way over us and into a turn, its engines and wingtips drawing lines on the sky
  const js: Shot = { w: W, h: 1200, at: V(-32, -27, -66), to: V(0, 0, 0), fov: 52, roll: -0.46, shift: [0.075, 0.18], rig: vr, reach: 45, ink: { ...INK, brush: 4, outline: 0, line: 1.1 } };
  const jet = kit.bossWidebody().group;
  const jc = tint(shoot([jet], js), [[0, 'rgba(60,160,170,0.2)'], [1, 'rgba(255,200,120,0.3)']]);
  for (const x of [-11.5, 11.5]) {
    const a = spot(js, V(x, 0, 6)), b = spot(js, V(x, 0, 130));
    trail(g, a[0], a[1], b[0], b[1], 6, 40, 0.5, 40 + x);
  }
  swept(g, jc, 70, -34, 22, 0.04);
  // Cloud between us and it
  g.drawImage(mist(W, 1500, 0xffe2b0, { size: 3.4, seed: 61, amt: 0.16, low: 0.2, top: 0.7 }), 0, 0);
  palm(g, -150, 2700, 2280, 0.13, 5, '#07303c', '#ffb44a');
  palm(g, 2330, 2700, 2120, -0.1, 6, '#07303c', '#ffb44a');
  // The helicopter: close, nose down and leaning hard into it, rotors a blur, its lamp on us
  const hs: Shot = { w: W, h: 1500, at: V(-5.6, -3.4, -10.5), to: V(0, 1.9, 0.6), fov: 66, roll: -0.36, shift: [-0.27, 0.1], rig: vr, reach: 8, ink: { ...INK, brush: 5, outline: 4, line: 1.6 } };
  const ch = chopper('#0d3a44', '#ffae2a');
  const hc = shoot([ch], hs);
  swept(g, hc, 150, -70, 30, 0.05);
  const lamp = spot(hs, V(0, 1.02, -2.6));
  g.save();
  g.globalCompositeOperation = 'screen';
  g.filter = 'blur(26px)';
  const lx = lamp[0] - 900, ly = lamp[1] + 1500;
  g.fillStyle = grad(g, lamp[0], lamp[1], lx, ly, [[0, 'rgba(255,240,200,0.45)'], [0.3, 'rgba(255,232,180,0.12)'], [0.7, 'rgba(255,232,180,0)']]);
  g.beginPath();
  g.moveTo(lamp[0] - 8, lamp[1]);
  g.lineTo(lx - 260, ly);
  g.lineTo(lx + 330, ly + 120);
  g.lineTo(lamp[0] + 8, lamp[1]);
  g.fill();
  g.restore();
  glow(g, lamp[0], lamp[1], 210, 0xfff2cc, 0.95);

  const faces: [number, number, number][] = [];
  /** One of them: his head at (x, y) px, `head` px tall. Gives back the shot, to find things in it. */
  const put = (n: string, x: number, y: number, head: number, f: Partial<Frame>, foot: [number, number], haze = 0, deep = 1): { shot: Shot; at: (p: import('three').Vector3) => [number, number]; tip?: [number, number] } => {
    faces.push([x, y + head * 0.1, head * 0.75]);
    const fr: Frame = { w: W, h: H, span: (0.26 / head) * H, x: x / W - 0.5, y: 0.5 - y / H, dist: 2, pitch: -4, rig: R(), ink: INK, ...f };
    const c = port(n, fr);
    fadeFoot(c, foot[0], foot[1]);
    tint(c, [[0, `rgba(255,190,110,${haze * 0.6})`], [0.45, `rgba(70,170,176,${haze})`], [0.72, `rgba(8,74,88,${0.5 * deep})`], [0.84, `rgba(4,48,62,${0.72 * deep})`], [1, 'rgba(2,26,40,0.92)']]);
    g.drawImage(c, 0, 0);
    const [s, shot] = shotOf(n, fr);
    return { shot, at: (p) => spot(shot, p), tip: s.tip && spot(shot, s.tip) };
  };
  put('charge', 1610, 1235, 385, { yaw: -8, dist: 1.9, pitch: -6 }, [2350, 2800], 0.06);
  const rv = put('both', 985, 1210, 475, { yaw: -4, dist: 1.9, pitch: -7, rig: R({ key: [0xffecd8, 3.2, V(0.4, 0.4, 1)] }) }, [2500, 3000]);
  g.drawImage(mist(W, H, 0xffb45a, { size: 3, seed: 3, amt: 0.16, low: 0.5, top: 0.45 }), 0, 0);
  // Haze for them to go off into
  for (const [x, y] of [[230, 2580], [1600, 2680]]) {
    const r = g.createRadialGradient(x, y, 60, x, y, 430);
    r.addColorStop(0, 'rgba(122,170,158,0.95)');
    r.addColorStop(1, 'rgba(122,170,158,0)');
    g.fillStyle = r;
    g.fillRect(x - 430, y - 430, 860, 860);
  }
  put('dark', 255, 2120, 350, { yaw: 16, pitch: 0, ink: { ...INK, posterise: 0.45 } }, [2350, 2520], 0.03, 0.6);
  put('blonde', 1590, 2215, 365, { yaw: 14, pitch: 0, ink: { ...INK, posterise: 0.45 } }, [2430, 2610], 0, 0.6);
  put('dev2', 770, 2400, 280, { yaw: 12 }, [2850, 3100], 0.05);
  put('sanjay', 1290, 2440, 295, { yaw: -18 }, [2850, 3100]);
  g.drawImage(mist(W, H, 0x2fb0b0, { size: 4, seed: 13, amt: 0.4, low: 1, top: 0.3 }), 0, 0);
  const a1 = put('hip', 350, 2600, 340, { yaw: 14, pitch: -3 }, [3130, 3400], 0, 0.12);
  const a2 = put('spray', 1740, 2600, 340, { yaw: -16, pitch: -3 }, [3130, 3400], 0, 0.12);
  const cw = W, ch2 = 1300, cy = 2200;
  g.drawImage(tint(shoot([kit.bossCar().group], { w: cw, h: ch2, at: V(-0.9, 0.62, -6.4), to: V(0, 0.72, 0), fov: 34, rig: vr, reach: 4, ink: { ...INK, brush: 5 } }), [[0, 'rgba(255,190,110,0)'], [0.6, 'rgba(4,60,74,0.15)'], [0.85, 'rgba(2,26,40,0.75)']]), 170, cy);
  g.fillStyle = grad(g, 0, 3040, 0, H, [[0, 'rgba(3,30,44,0)'], [0.34, 'rgba(3,30,44,0.85)'], [1, 'rgba(1,12,22,1)']]);
  g.fillRect(0, 3020, W, H - 3020);
  g.drawImage(mist(W, H, 0x20a0a4, { size: 5, seed: 23, amt: 0.5, low: 0, top: 0.27 }), 0, 0);
  if (a1.tip) flash(g, a1.tip[0], a1.tip[1], 2.6, 150, 5);
  if (a2.tip) flash(g, Math.min(W - 30, a2.tip[0]), a2.tip[1], 0.15, 150, 9);
  if (rv.tip) {
    glow(g, rv.tip[0], rv.tip[1], 70, 0xff5a10, 0.4);
    wisp(g, rv.tip[0], rv.tip[1] - 8, 620, 4);
  }
  embers(g, W, H, 230, 5, [0xffc060, 0xff8a30, 0xffe8a0, 0xffa040], { size: 5, from: 0.95, big: 0.05, clear: faces });
  for (const x of LX) {
    glow(g, x, LY, 150, 0xfff4d0, 1);
    glow(g, x, LY, 560, 0xffc070, 0.5);
    glow(g, x, LY, 900, 0xffe0a0, 0.55, 'screen', 0.05);
  }
  title4(g);
  return finish(cv, { bloom: 0.55, grain: 0.045, vig: 0.45, vigC: 0x011824, ca: 0.004, thresh: 0.76, contrast: 1.06, sat: 1.08 });
}

/** The same heavy round letters: gold down to orange, then sea. */
function title4(g: C2): void {
  const f = 'Bauhaus 93';
  const ws: Word[] = [
    { t: "ravi's", x: W / 2, y: 3330, s: 430, font: f, sx: 1.02 },
    { t: 'day off', x: W / 2, y: 3672, s: 500, font: f, sx: 1.04 }
  ];
  g.save();
  g.shadowColor = 'rgba(40,210,210,0.8)';
  g.shadowBlur = 160;
  lettering(g, ws, [[104, '#02202e']], () => '#02202e');
  g.restore();
  lettering(g, ws, [[104, '#02202e'], [64, '#ffd27a'], [44, '#02202e']], (w) => grad(g, 0, -w.s * 0.72, 0, w.s * 0.12, [[0, '#fffbe0'], [0.3, '#ffe07a'], [0.52, '#ff9a2c'], [0.53, '#0a7f8c'], [0.8, '#35c4c0'], [1, '#d6fff0']]), (q, w) => {
    q.lineWidth = 6;
    q.strokeStyle = 'rgba(255,255,240,0.85)';
    q.strokeText(w.t, 0, 0);
  });
}
Object.assign((window as unknown as { P: object }).P, { poster4 });
