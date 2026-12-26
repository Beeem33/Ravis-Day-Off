import { V, type Rig } from './studio';
import { port, type Frame, type Still } from './cast';
import { canvas, sky, grad, glow, type C2 } from './art';
import { hero } from './hero';

/**
 * The app icon: Ravi's head coming up out of a sunset badge, cigar and all.
 *
 * Two drawings, not one shrunk down. `big` is what Explorer shows from 64 px
 * up. `small` is the one on the taskbar and in a list: closer in on his face,
 * lit harder, the lines round him thicker for the size, and no cigar smoke or
 * sun bars, which are only dirt at sixteen pixels across.
 */
const who = new Map<boolean, Still>();
const S = 1024;

const RIG: Rig = {
  key: [0xffe8d2, 3.5, V(0.55, 0.45, 1)], rimL: [0xff9a3a, 5.5, V(-1, 0.5, -0.75)], rimR: [0xffc868, 6, V(1, 0.6, -0.8)], sky: [0xcfeef0, 0x7a4a4a, 1.8], env: 0.5
};
function round(g: C2, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export interface IconLook { frame: Partial<Frame>; badge: [number, number, number, number, number]; edge: number; ring: number; sunR: number; sunY: number; bars: boolean; outline: number; line: number; brush: number; lift: number; clean: boolean }
export const BIG: IconLook = {
  frame: { span: 0.43, x: -0.035, y: 0.088, yaw: -21, pitch: -3, dist: 2.2 }, badge: [48, 160, 928, 838, 196], edge: 26, ring: 16, sunR: 0.33, sunY: 0.5, bars: true, outline: 14, line: 3, brush: 7, lift: 1, clean: false
};
export const SMALL: IconLook = {
  frame: { span: 0.33, x: -0.03, y: 0.0, yaw: -17, pitch: -2, dist: 2.2 }, badge: [22, 90, 980, 918, 210], edge: 34, ring: 0, sunR: 0.36, sunY: 0.5, bars: false, outline: 26, line: 6, brush: 13, lift: 1.25, clean: true
};
/** Twenty-four and under: nothing but his face. */
export const TINY: IconLook = {
  frame: { span: 0.285, x: -0.02, y: -0.035, yaw: -12, pitch: -1, dist: 2.2 }, badge: [0, 40, 1024, 984, 190], edge: 30, ring: 0, sunR: 0.4, sunY: 0.52, bars: false, outline: 40, line: 9, brush: 16, lift: 1.45, clean: true
};

export function icon(o: IconLook = BIG): HTMLCanvasElement {
  let me = who.get(o.clean);
  if (!me) who.set(o.clean, (me = hero(null, true, o.clean)));
  const [c, g] = canvas(S, S);
  const [x, y, w, h, r] = o.badge;
  // ---- the badge
  g.save();
  g.shadowColor = 'rgba(0,10,18,0.55)';
  g.shadowBlur = 26;
  g.shadowOffsetY = 12;
  round(g, x, y, w, h, r);
  g.fillStyle = '#04202c';
  g.fill();
  g.restore();
  const in1 = o.edge, in2 = o.edge + o.ring;
  if (o.ring) {
    round(g, x + in1, y + in1, w - in1 * 2, h - in1 * 2, r - in1);
    g.fillStyle = grad(g, 0, y, 0, y + h, [[0, '#fff0b8'], [0.5, '#ffc45a'], [1, '#ff7a3a']]);
    g.fill();
  }
  g.save();
  round(g, x + in2, y + in2, w - in2 * 2, h - in2 * 2, r - in2);
  g.clip();
  g.drawImage(sky(S, S, { c: [0x063c58, 0x0d8f9a, 0x4fd0c4], hor: 0.05, sun: [0.5, 1 - o.sunY], sunR: o.sunR, sunC: [0xfffbe0, 0xffc24a], lit: 0xffe6ba, dark: 0x1a7080, cloud: 0, size: 2, seed: 3, glow: 0.12, bars: o.bars ? 1 : 0 }), 0, 0);
  glow(g, S * 0.5, S * o.sunY, S * 0.55, 0xffe08a, 0.12);
  g.restore();

  // ---- him
  const him = port(me, { w: S, h: S, rig: { ...RIG, key: [RIG.key![0], RIG.key![1] * o.lift, RIG.key![2]] }, ink: { brush: o.brush, line: o.line, outline: o.outline, inkBias: 0.012, steps: 6, shadow: 0x2a1420, shadowAmt: 0.34, light: 0xffdca8, lightAmt: 0.24, sat: 1.22 }, span: 0.5, ...o.frame });
  const [m, q] = canvas(S, S);
  // Kept inside the badge from the shoulders down, let out of the top of it above
  q.beginPath();
  q.roundRect(x + in1 * 0.5, y + in1 * 0.5, w - in1, h - in1, r - in1 * 0.5);
  q.rect(0, 0, S, S * 0.66);
  q.fill();
  q.globalCompositeOperation = 'source-in';
  q.drawImage(him, 0, 0);
  g.drawImage(m, 0, 0);
  // The badge's own edge over the front of his shoulders
  g.save();
  g.beginPath();
  g.rect(0, S * 0.66, S, S * 0.34);
  g.clip();
  g.lineWidth = o.edge;
  g.strokeStyle = '#04202c';
  round(g, x + o.edge / 2, y + o.edge / 2, w - o.edge, h - o.edge, r - o.edge / 2);
  g.stroke();
  if (o.ring) {
    g.lineWidth = o.ring;
    g.strokeStyle = grad(g, 0, y, 0, y + h, [[0, '#fff0b8'], [0.5, '#ffc45a'], [1, '#ff7a3a']]);
    round(g, x + in1 + o.ring / 2, y + in1 + o.ring / 2, w - in1 * 2 - o.ring, h - in1 * 2 - o.ring, r - in1 - o.ring / 2);
    g.stroke();
  }
  g.restore();
  return c;
}
/** Down to `n` px, halving as it goes so nothing's skipped, then a touch of bite back. */
export function shrink(c: HTMLCanvasElement, n: number, sharp = 0.35): HTMLCanvasElement {
  let a = c;
  while (a.width / 2 >= n) {
    const [b, g] = canvas(a.width / 2, a.height / 2);
    g.drawImage(a, 0, 0, b.width, b.height);
    a = b;
  }
  if (a.width !== n) {
    const [b, g] = canvas(n, n);
    g.drawImage(a, 0, 0, n, n);
    a = b;
  }
  const g = a.getContext('2d')!;
  const d = g.getImageData(0, 0, n, n), s = d.data.slice();
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = (y * n + x) * 4;
    if (s[i + 3] < 250) continue;
    for (let k = 0; k < 3; k++) d.data[i + k] = s[i + k] + sharp * (s[i + k] - (s[i + k - 4] + s[i + k + 4] + s[i + k - n * 4] + s[i + k + n * 4]) / 4);
  }
  g.putImageData(d, 0, 0);
  return a;
}
/** Every size Windows asks for, each off the drawing made for it. */
export const SIZES = [256, 128, 96, 72, 64, 60, 48, 40, 36, 32, 30, 24, 20, 16];
export function sized(): Map<number, HTMLCanvasElement> {
  const a = icon(BIG), b = icon(SMALL), t = icon(TINY);
  return new Map(SIZES.map((n) => [n, shrink(n >= 64 ? a : n > 24 ? b : t, n, n >= 64 ? 0.15 : n > 24 ? 0.35 : 0.5)]));
}
/** The lot in one .ico: the 256 as a PNG, the rest as plain 32-bit pictures, which everything can read. */
export async function ico(m = sized()): Promise<Uint8Array> {
  const parts: [number, Uint8Array][] = [];
  for (const [n, c] of m) {
    if (n === 256) {
      const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
      parts.push([n, new Uint8Array(await b.arrayBuffer())]);
      continue;
    }
    const px = c.getContext('2d')!.getImageData(0, 0, n, n).data;
    const row = Math.ceil(n / 32) * 4, d = new DataView(new ArrayBuffer(40 + n * n * 4 + row * n));
    d.setUint32(0, 40, true);
    d.setInt32(4, n, true);
    d.setInt32(8, n * 2, true);
    d.setUint16(12, 1, true);
    d.setUint16(14, 32, true);
    d.setUint32(20, n * n * 4 + row * n, true);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = ((n - 1 - y) * n + x) * 4, o = 40 + (y * n + x) * 4;
      d.setUint8(o, px[i + 2]);
      d.setUint8(o + 1, px[i + 1]);
      d.setUint8(o + 2, px[i]);
      d.setUint8(o + 3, px[i + 3]);
      if (px[i + 3] < 128) {
        const k = 40 + n * n * 4 + y * row + (x >> 3);
        d.setUint8(k, d.getUint8(k) | (0x80 >> (x & 7)));
      }
    }
    parts.push([n, new Uint8Array(d.buffer)]);
  }
  const head = 6 + parts.length * 16, out = new Uint8Array(head + parts.reduce((a, [, p]) => a + p.length, 0)), v = new DataView(out.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, parts.length, true);
  let at = head;
  parts.forEach(([n, p], i) => {
    const o = 6 + i * 16;
    v.setUint8(o, n & 255);
    v.setUint8(o + 1, n & 255);
    v.setUint16(o + 4, 1, true);
    v.setUint16(o + 6, 32, true);
    v.setUint32(o + 8, p.length, true);
    v.setUint32(o + 12, at, true);
    out.set(p, at);
    at += p.length;
  });
  return out;
}
Object.assign((window as unknown as { P: object }).P, { icon, shrink, ICON_BIG: BIG, ICON_SMALL: SMALL, ICON_TINY: TINY, sized, ico });
