import { V, shoot, heli, kit, type Rig } from './studio';
import { port, type Frame } from './cast';
import { canvas, sky, grad, glow, finish, lettering, tint, embers, mist, palm, fadeFoot, type C2, type Word } from './art';
import { rng } from './paint';

/** Poster 2: all of them, heaped up against the sun. */
export const W = 2160, H = 3840;
const INK = { brush: 7, line: 2.3, outline: 8, inkBias: 0.012, steps: 6, shadow: 0x3a0c4a, shadowAmt: 0.42, light: 0xffc890, lightAmt: 0.3, sat: 1.2 };
/** The sun's behind them all: gold down both edges, sky from the front. */
const R = (o: Partial<Rig> = {}): Rig => ({
  key: [0xffdcc4, 2.7, V(0.45, 0.45, 1)], rimL: [0xff8a3a, 7, V(-1, 0.5, -0.75)], rimR: [0xffb850, 7, V(1, 0.55, -0.8)], sky: [0x8fd0e0, 0xb04a7a, 1.7], env: 0.45, ...o
});

const LX = [728, 1412], LY = 2772;
export async function poster2(): Promise<HTMLCanvasElement> {
  const [cv, g] = canvas(W, H);
  const SX = W * 0.5, SY = 1090, SR = 0.375;
  g.drawImage(sky(W, H, { c: [0x0c2c78, 0xe0406e, 0xffb84e], hor: 0.42, over: 0.8, sun: [0.5, 1 - SY / H], sunR: SR, sunC: [0xfff6c8, 0xff9440], lit: 0xffb27a, dark: 0x7a2c6a, cloud: 0.9, size: 2.0, seed: 52, rays: 0.3, glow: 0.42, bars: 1 }), 0, 0);
  glow(g, SX, SY, 1500, 0xffa040, 0.15);
  // Birds a long way off
  const q = rng(8);
  g.strokeStyle = 'rgba(60,12,50,0.75)';
  g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x = 300 + q() * 420, y = 520 + q() * 260, s = 14 + q() * 16;
    g.lineWidth = s * 0.16;
    g.beginPath();
    g.moveTo(x - s, y - s * 0.35);
    g.quadraticCurveTo(x - s * 0.4, y - s * 0.5, x, y);
    g.quadraticCurveTo(x + s * 0.4, y - s * 0.5, x + s, y - s * 0.3);
    g.stroke();
  }
  // Palms, the far ones hazy
  palm(g, 60, 2500, 1500, 0.2, 3, '#c0406a');
  palm(g, 2130, 2500, 1300, -0.22, 4, '#c0406a');
  palm(g, 420, 2500, 1250, -0.1, 7, '#8a2462', '#ffb05a');
  palm(g, 1800, 2500, 1560, 0.06, 8, '#8a2462', '#ffb05a');
  palm(g, -150, 2700, 2280, 0.13, 5, '#38103f', '#ffa04a');
  palm(g, 2330, 2700, 2120, -0.1, 6, '#38103f', '#ffa04a');

  const vr: Rig = { key: [0xffe0c8, 3.4, V(0.4, 0.9, 1)], rimL: [0xff9a40, 7, V(-1, 0.6, -0.6)], rimR: [0xffc060, 7, V(1, 0.6, -0.8)], sky: [0x80c0d8, 0x903a60, 1.3], env: 1.2 };
  g.drawImage(shoot([kit.bossWidebody().group], { w: W, h: 1000, at: V(-52, -20, -70), to: V(8, -3, 0), fov: 46, roll: -0.16, shift: [0.27, 0.16], rig: vr, reach: 45, ink: { ...INK, brush: 5, outline: 5, line: 1.8 } }), 0, 0);
  g.drawImage(shoot([heli(0x0f8a94)], { w: W, h: 1100, at: V(8.2, -2.4, -9.8), to: V(0, 1.6, 1), fov: 62, roll: -0.12, shift: [-0.28, 0.0], rig: vr, reach: 8, ink: { ...INK, brush: 5, outline: 6 } }), 0, 0);

  const faces: [number, number, number][] = [];
  /** One of them: his head at (x, y) px, `head` px tall. */
  const put = (n: string, x: number, y: number, head: number, f: Partial<Frame>, foot: [number, number], haze = 0): void => {
    faces.push([x, y + head * 0.1, head * 0.75]);
    const c = port(n, { w: W, h: H, span: (0.26 / head) * H, x: x / W - 0.5, y: 0.5 - y / H, dist: 2, pitch: -4, rig: R(), ink: INK, ...f });
    fadeFoot(c, foot[0], foot[1]);
    tint(c, [[0, `rgba(255,120,90,${haze * 0.6})`], [0.45, `rgba(240,90,100,${haze})`], [0.72, 'rgba(150,20,90,0.55)'], [1, 'rgba(60,6,60,0.9)']]);
    g.drawImage(c, 0, 0);
  };
  put('roar', 1640, 1330, 540, { yaw: -20, dist: 1.9, pitch: -6 }, [2350, 2800], 0.06);
  put('dark', 262, 1480, 410, { yaw: 16, pitch: 0, ink: { ...INK, posterise: 0.45 } }, [2000, 2350], 0.05);
  put('gun', 1090, 960, 640, { yaw: 12, dist: 1.8, pitch: -7, rig: R({ key: [0xffe2cc, 3.2, V(0.4, 0.4, 1)] }) }, [2400, 2900]);
  g.drawImage(mist(W, H, 0xff8a6a, { size: 3, seed: 3, amt: 0.35, low: 0.4, top: 0.5 }), 0, 0);
  put('marcus', 1270, 2030, 290, { yaw: -12 }, [2700, 3000], 0.12);
  put('owen', 820, 2060, 290, { yaw: 10 }, [2700, 3000], 0.12);
  put('blonde', 1600, 2190, 420, { yaw: 14, pitch: 0, ink: { ...INK, posterise: 0.45 } }, [2560, 2830]);
  put('dev', 500, 2200, 360, { yaw: 14 }, [2850, 3100]);
  put('sanjay', 1115, 2250, 385, { yaw: -22 }, [2850, 3100]);
  put('ag2', 230, 2540, 370, { yaw: 8 }, [2900, 3300]);
  put('ag1', 1950, 2560, 370, { yaw: 0 }, [2900, 3300]);
  g.drawImage(mist(W, H, 0xff5a78, { size: 4, seed: 13, amt: 0.5, low: 1, top: 0.32 }), 0, 0);
  // His car, out in front, lamps on
  const cw = W, ch = 1300, cy = 2110;
  g.drawImage(tint(shoot([kit.bossCar().group], { w: cw, h: ch, at: V(-0.9, 0.62, -6.4), to: V(0, 0.72, 0), fov: 34, rig: vr, reach: 4, ink: { ...INK, brush: 5 } }), [[0, 'rgba(255,120,90,0)'], [0.6, 'rgba(120,10,80,0.15)'], [0.85, 'rgba(60,6,60,0.75)']]), 170, cy);
  // Down into the dark under the title
  g.fillStyle = grad(g, 0, 2960, 0, H, [[0, 'rgba(48,6,58,0)'], [0.3, 'rgba(48,6,58,0.85)'], [1, 'rgba(18,2,30,1)']]);
  g.fillRect(0, 2960, W, H - 2960);
  g.drawImage(mist(W, H, 0xff4a7a, { size: 5, seed: 23, amt: 0.55, low: 0, top: 0.27 }), 0, 0);
  embers(g, W, H, 260, 5, [0xffc060, 0xff7a30, 0xffe8a0, 0xff5a7a], { size: 5, from: 0.95, big: 0.05, clear: faces });
  // Its lamps
  for (const x of LX) {
    glow(g, x, LY, 150, 0xfff4d0, 1);
    glow(g, x, LY, 560, 0xffb070, 0.5);
    glow(g, x, LY, 900, 0xffd0a0, 0.55, 'screen', 0.05);
  }
  title2(g);
  return finish(cv, { bloom: 0.55, grain: 0.045, vig: 0.45, vigC: 0x1a0428, ca: 0.004, thresh: 0.74, contrast: 1.06, sat: 1.08 });
}

/** Round and heavy, running gold to pink, chrome down the middle of it. */
function title2(g: C2): void {
  const f = 'Bauhaus 93';
  const ws: Word[] = [
    { t: "ravi's", x: W / 2, y: 3330, s: 430, font: f, sx: 1.02 },
    { t: 'day off', x: W / 2, y: 3672, s: 500, font: f, sx: 1.04 }
  ];
  g.save();
  g.shadowColor = 'rgba(255,60,120,0.9)';
  g.shadowBlur = 160;
  lettering(g, ws, [[104, '#1c0430']], () => '#1c0430');
  g.restore();
  lettering(g, ws, [[104, '#1c0430'], [64, '#ffd27a'], [44, '#1c0430']], (w) => grad(g, 0, -w.s * 0.72, 0, w.s * 0.12, [[0, '#fffbe0'], [0.3, '#ffe07a'], [0.52, '#ff9a3c'], [0.53, '#e8366a'], [0.8, '#ff6a8a'], [1, '#ffd0a0']]), (q, w) => {
    q.lineWidth = 6;
    q.strokeStyle = 'rgba(255,255,240,0.85)';
    q.strokeText(w.t, 0, 0);
  });
}
Object.assign((window as unknown as { P: object }).P, { poster2 });
