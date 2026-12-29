import { drawHelmet, visorOutline } from './HelmetModel';

/**
 * Looking out through a space-suit helmet.
 *
 * Round the edge of what he sees, the inside of the helmet itself (a real
 * model, lit: HelmetModel), near enough to his eye to be a little soft, and
 * softer the nearer it comes. In front of him the glass, which has its own
 * life: darker where it curves away, the daylight sliding over it, a ghost
 * of the helmet's own ring thrown back off the inside of it, hairline
 * scratches, dust and a smudge, his breath misting it from the bottom, and
 * water running down it in drops after he comes up out of the lake. The
 * helmet sways a touch against the way he looks and moves, like a head
 * inside a helmet, and what's reflected in the glass slides the other way.
 *
 * Canvases over the game, under the HUD: the helmet and glass are drawn once
 * per window size; only the drops, the breath and the sway change per frame.
 */
interface Drop {
  x: number;
  y: number;
  r: number;
  v: number;
  trail: number;
}

/**
 * `src` blurred by about `px` pixels: shrunk by halves and brought back up.
 * (The canvas's own blur filter would do, but Safari hasn't got one, and
 * drew all of this hard-edged.)
 */
function blurred(src: HTMLCanvasElement, px: number): HTMLCanvasElement {
  const n = Math.max(1, Math.round(Math.log2(Math.max(1, px)) + 0.6));
  const at = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    return [c, g];
  };
  const sizes: [number, number][] = [[src.width, src.height]];
  for (let i = 0; i < n; i++) sizes.push([Math.ceil(sizes[i][0] / 2), Math.ceil(sizes[i][1] / 2)]);
  let c = src;
  const go = ([w, h]: [number, number]): void => {
    const [d, g] = at(w, h);
    g.drawImage(c, 0, 0, w, h);
    c = d;
  };
  for (let i = 1; i <= n; i++) go(sizes[i]);
  for (let i = n - 1; i >= 0; i--) go(sizes[i]);
  return c;
}

export class HelmetVisor {
  private el: HTMLDivElement;
  private frame: HTMLCanvasElement;
  private glass: HTMLCanvasElement;
  private wet: HTMLCanvasElement;
  private fog: HTMLDivElement;
  private mist = -1;
  private swayX = 0;
  private swayY = 0;
  private drops: Drop[] = [];
  private wetT = 0;
  /** Blood on the outside of the glass: the canvas it's on, what's running down it, and how long till it's worn off. */
  private gore: HTMLCanvasElement | null = null;
  private runs: { x: number; y: number; r: number; v: number; left: number }[] = [];
  private goreT = 0;
  private goreStep = 0;
  private redraw = 0;
  private onResize = (): void => {
    // (once it's stopped changing size: a window dragged bigger fires this all the way)
    window.clearTimeout(this.redraw);
    this.redraw = window.setTimeout(() => this.draw(), 120);
  };

  /** `readouts`: what the suit has to say, at the top of the glass, left and right. */
  constructor(uiRoot: HTMLElement, private readouts: [string[], string[]] = [['O₂  ████████░░  84%', 'SUIT PRESSURE  NOMINAL'], ['EXT  −41 °C', 'ATMOS  TOXIC']]) {
    this.el = document.createElement('div');
    this.el.className = 'helmet-visor';
    this.frame = document.createElement('canvas');
    this.glass = document.createElement('canvas');
    this.wet = document.createElement('canvas');
    this.wet.className = 'hv-wet';
    this.fog = document.createElement('div');
    this.fog.className = 'hv-fog';
    this.el.append(this.wet, this.fog, this.glass, this.frame);
    // Under the HUD, so the health and prompts stay on top
    uiRoot.prepend(this.el);
    window.addEventListener('resize', this.onResize);
    this.draw();
  }

  /**
   * One frame. `mist` how much of his breath is on the glass, 0..1; `lookX/Y` how fast he's
   * turning (mouse delta this frame); `bob` his stride, for the sway.
   */
  update(dt: number, mist = 0, lookX = 0, lookY = 0, bob = 0): void {
    if (Math.abs(mist - this.mist) > 0.004) {
      this.mist = mist;
      this.fog.style.opacity = (0.05 + 0.4 * mist).toFixed(3);
      // (it spreads up the glass as he breathes out, and draws back in as it clears)
      this.fog.style.transform = `scale(${(0.86 + 0.16 * mist).toFixed(3)})`;
    }
    // The helmet lags the head a little: turn right and it slides left a few pixels, then settles
    const tx = Math.max(-14, Math.min(14, -lookX * 0.35)) + Math.sin(bob) * 2.5;
    const ty = Math.max(-10, Math.min(10, -lookY * 0.25)) + Math.abs(Math.cos(bob)) * 2;
    this.swayX += (tx - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (ty - this.swayY) * Math.min(1, dt * 8);
    this.frame.style.transform = `translate(${this.swayX.toFixed(1)}px, ${this.swayY.toFixed(1)}px)`;
    this.glass.style.transform = `translate(${(-this.swayX * 0.55).toFixed(1)}px, ${(-this.swayY * 0.55).toFixed(1)}px)`;
    this.stepDrops(dt);
    this.stepGore(dt);
  }

  /** Just out of the water: drops on the glass for a few seconds. */
  splash(): void {
    this.wetT = 5;
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (let i = 0; i < 70; i++) this.drops.push({ x: Math.random() * W, y: Math.random() * H * 0.9, r: 2 + Math.random() * 7, v: 0, trail: 0 });
  }

  /**
   * Blood thrown over the glass: `n` splats of it round (x, y) (0..1 across and down it), and what runs off
   * them. It stays a good while; the last of it goes slowly.
   */
  bleed(n: number, x = 0.5, y = 0.5, spread = 0.35): void {
    if (!this.gore) {
      this.gore = document.createElement('canvas');
      this.gore.width = 960;
      this.gore.height = 540;
      this.gore.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
      this.el.insertBefore(this.gore, this.fog);
    }
    this.goreT = 16;
    this.gore.style.opacity = '1';
    const g = this.gore.getContext('2d')!;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.pow(Math.random(), 0.7) * spread;
      const cx = (x + Math.cos(a) * d) * 960;
      const cy = (y + Math.sin(a) * d * 0.9) * 540;
      const r = 6 + Math.pow(Math.random(), 2.2) * 46;
      this.splat(g, cx, cy, r, a);
      if (r > 14 && Math.random() < 0.7) this.runs.push({ x: cx + (Math.random() - 0.5) * r, y: cy + r * 0.4, r: 2 + Math.random() * r * 0.13, v: 20 + Math.random() * 60, left: 60 + Math.random() * 300 });
    }
  }
  /** One of them: a blot with a ragged edge thrown out one way, thick (dark) in the middle and at its rim. */
  private splat(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, way: number): void {
    const N = 64;
    const fingers = Array.from({ length: 6 }, (_, i) => ({ a: i < 2 ? way + (Math.random() - 0.5) * 0.7 : Math.random() * 6.28, k: (i < 2 ? 0.5 : 0.15) + Math.random() * 0.45, n: 24 + Math.random() * 60 }));
    const path = (k: number): void => {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        let q = 0.74 + 0.08 * Math.sin(a * 2 + cx) + 0.05 * Math.sin(a * 5 + cy) + 0.025 * Math.sin(a * 13 + cx);
        for (const f of fingers) q += Math.pow(Math.max(0, Math.cos(a - f.a)), f.n) * f.k;
        q *= r * k;
        const px = cx + Math.cos(a) * q;
        const py = cy + Math.sin(a) * q;
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.closePath();
    };
    g.fillStyle = 'rgba(58, 0, 6, 0.86)';
    path(1);
    g.fill();
    const gr = g.createRadialGradient(cx - r * 0.2, cy - r * 0.25, 0, cx, cy, r);
    gr.addColorStop(0, 'rgba(168, 10, 18, 0.75)');
    gr.addColorStop(0.7, 'rgba(120, 4, 12, 0.7)');
    gr.addColorStop(1, 'rgba(70, 0, 8, 0)');
    g.fillStyle = gr;
    path(0.86);
    g.fill();
    // Wet: a light on it
    g.fillStyle = 'rgba(255, 190, 180, 0.35)';
    g.beginPath();
    g.ellipse(cx - r * 0.3, cy - r * 0.36, r * 0.16, r * 0.07, -0.6, 0, Math.PI * 2);
    g.fill();
    // Flecks thrown off it
    g.fillStyle = 'rgba(96, 2, 10, 0.9)';
    for (let i = 0; i < 9; i++) {
      const a = way + (Math.random() - 0.5) * 1.5;
      const d = r * (1.1 + Math.random() * 2.1);
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.8 + Math.random() * r * 0.08, 0.7 + Math.random() * r * 0.05, a, 0, Math.PI * 2);
      g.fill();
    }
  }
  private stepGore(dt: number): void {
    if (!this.gore || this.goreT <= 0) return;
    this.goreT -= dt;
    this.goreStep += dt;
    if (this.goreT <= 0) {
      this.gore.getContext('2d')!.clearRect(0, 0, 960, 540);
      this.gore.style.opacity = '0';
      this.runs.length = 0;
      return;
    }
    if (this.goreT < 9) this.gore.style.opacity = (this.goreT / 9).toFixed(2);
    if (this.goreStep < 1 / 30) return;
    const s = Math.min(0.1, this.goreStep);
    this.goreStep = 0;
    const g = this.gore.getContext('2d')!;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const d = this.runs[i];
      // (it goes in fits: held up, then away)
      const go = d.v * s * (0.25 + 1.1 * Math.max(0, Math.sin(d.y * 0.05 + d.x)));
      g.strokeStyle = 'rgba(104, 3, 12, 0.8)';
      g.lineWidth = d.r;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(d.x, d.y);
      d.x += Math.sin(d.y * 0.03 + d.r * 9) * 0.5;
      d.y += go;
      g.lineTo(d.x, d.y);
      g.stroke();
      d.left -= go;
      d.r *= 1 - s * 0.12;
      if (d.left <= 0 || d.y > 545) this.runs.splice(i, 1);
    }
  }

  /** Faded in as it's put on, out as it's taken off (seconds). */
  fade(on: boolean, seconds = 1): void {
    this.el.style.transition = `opacity ${seconds}s`;
    this.el.style.opacity = on ? '1' : '0';
  }

  private shown = true;
  set visible(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    this.el.style.display = on ? '' : 'none';
  }
  get visible(): boolean {
    return this.shown;
  }

  dispose(): void {
    window.clearTimeout(this.redraw);
    window.removeEventListener('resize', this.onResize);
    this.el.remove();
  }

  // ---------------------------------------------------------------- drops

  private stepDrops(dt: number): void {
    if (!this.drops.length && this.wetT <= 0) return;
    const c = this.wet;
    const g = c.getContext('2d')!;
    this.wetT = Math.max(0, this.wetT - dt);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = c.width / Math.max(1, W);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      // Big ones slide; small ones sit, then go
      if (d.r > 4.5 && Math.random() < dt * 2) d.v = 40 + d.r * 18;
      d.y += d.v * dt;
      d.v *= Math.max(0, 1 - dt * 1.5);
      d.trail = Math.min(60, d.trail + d.v * dt);
      d.r -= dt * (this.wetT > 0 ? 0.25 : 1.2);
      if (d.r <= 0.4 || d.y > H + 10) {
        this.drops.splice(i, 1);
        continue;
      }
      const a = Math.min(1, d.r / 4);
      if (d.trail > 2) {
        g.strokeStyle = `rgba(210, 240, 255, ${0.12 * a})`;
        g.lineWidth = d.r * 0.7;
        g.beginPath();
        g.moveTo(d.x, d.y - d.trail);
        g.lineTo(d.x, d.y);
        g.stroke();
      }
      const gr = g.createRadialGradient(d.x - d.r * 0.3, d.y - d.r * 0.3, 0, d.x, d.y, d.r);
      gr.addColorStop(0, `rgba(255, 255, 255, ${0.55 * a})`);
      gr.addColorStop(0.5, `rgba(190, 230, 255, ${0.18 * a})`);
      gr.addColorStop(1, `rgba(20, 40, 60, ${0.3 * a})`);
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(d.x, d.y, d.r * 0.85, d.r, 0, 0, Math.PI * 2);
      g.fill();
    }
    if (!this.drops.length) g.clearRect(0, 0, W, H);
  }

  // ---------------------------------------------------------------- draw

  private draw(): void {
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (!W || !H) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    // The helmet and the glass run a little past the screen, so their sway never shows an edge
    const pad = 24;
    for (const c of [this.frame, this.glass, this.wet]) {
      const p = c === this.wet ? 0 : pad;
      c.width = Math.round((W + p * 2) * dpr);
      c.height = Math.round((H + p * 2) * dpr);
      c.style.left = `${-p}px`;
      c.style.top = `${-p}px`;
      c.style.width = `${W + p * 2}px`;
      c.style.height = `${H + p * 2}px`;
    }
    const line = visorOutline(W / H, 360);
    /** The opening, on a canvas scaled to the screen, `o` half-heights bigger all round. */
    const opening = (g: CanvasRenderingContext2D, o = 0): void => {
      g.beginPath();
      line.forEach((p, i) => {
        const x = W / 2 + ((p.x + p.nx * o) * H) / 2;
        const y = H / 2 - ((p.y + p.ny * o) * H) / 2;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.closePath();
    };
    const helmet = drawHelmet(this.frame.width, this.frame.height, W / H, pad / H);
    this.drawFrame(helmet, W, H, dpr, pad, opening);
    this.drawGlass(helmet, W, H, dpr, pad, opening);
  }

  /** The helmet's inside, as an eye looking past it sees it. */
  private drawFrame(helmet: HTMLCanvasElement | null, W: number, H: number, dpr: number, pad: number, opening: (g: CanvasRenderingContext2D, o?: number) => void): void {
    const c = this.frame;
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    if (!helmet) {
      // (it couldn't be drawn: plain dark round the opening)
      g.setTransform(dpr, 0, 0, dpr, dpr * pad, dpr * pad);
      g.fillStyle = '#101215';
      g.fillRect(-pad, -pad, W + pad * 2, H + pad * 2);
      g.globalCompositeOperation = 'destination-out';
      opening(g);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      return;
    }
    // Too near to be sharp: the ring a hair out, the lining well out
    const px = (H / 1080) * dpr;
    g.drawImage(helmet, 0, 0);
    g.globalAlpha = 0.5;
    g.drawImage(blurred(helmet, 1.2 * px), 0, 0);
    g.globalAlpha = 1;
    const soft = blurred(helmet, 5 * px);
    const near = document.createElement('canvas');
    near.width = c.width;
    near.height = c.height;
    const m = near.getContext('2d')!;
    m.setTransform(dpr, 0, 0, dpr, dpr * pad, dpr * pad);
    opening(m, 0.16);
    m.fill();
    const s = soft.getContext('2d')!;
    s.globalCompositeOperation = 'destination-out';
    s.drawImage(blurred(near, 16 * px), 0, 0);
    g.drawImage(soft, 0, 0);
    // Darker the further round him it goes
    g.globalCompositeOperation = 'source-atop';
    g.setTransform(dpr, 0, 0, dpr, dpr * pad, dpr * pad);
    const R = Math.hypot(W, H) / 2;
    const dark = g.createRadialGradient(W / 2, H / 2, R * 0.8, W / 2, H / 2, R * 1.04);
    dark.addColorStop(0, 'rgba(0, 0, 0, 0)');
    dark.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    g.fillStyle = dark;
    g.fillRect(-pad, -pad, W + pad * 2, H + pad * 2);
    g.globalCompositeOperation = 'source-over';
  }

  private drawGlass(helmet: HTMLCanvasElement | null, W: number, H: number, dpr: number, pad: number, opening: (g: CanvasRenderingContext2D, o?: number) => void): void {
    const c = this.glass;
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(dpr, 0, 0, dpr, dpr * pad, dpr * pad);
    g.save();
    // (on under the ring, so its sway doesn't show where it stops)
    opening(g, 0.04);
    g.clip();
    const cx = W / 2;
    const u = H / 1080;
    /** Something soft: drawn on its own, blurred by `blur`, and laid on. */
    const soft = (blur: number, alpha: number, draw: (q: CanvasRenderingContext2D) => void): void => {
      const q = document.createElement('canvas');
      q.width = c.width;
      q.height = c.height;
      const x = q.getContext('2d')!;
      x.setTransform(dpr, 0, 0, dpr, dpr * pad, dpr * pad);
      draw(x);
      g.globalAlpha = alpha;
      g.drawImage(blurred(q, blur * u * dpr), -pad, -pad, W + pad * 2, H + pad * 2);
      g.globalAlpha = 1;
    };
    // Thicker to look through where it curves away: a shade at its edge, close in under the seal
    for (const [w, a] of [[190, 0.1], [90, 0.16], [30, 0.34]] as const)
      soft(w * 0.4, a, (q) => {
        q.strokeStyle = 'rgb(2, 8, 14)';
        q.lineWidth = w * u;
        opening(q, 0.01);
        q.stroke();
      });
    const tint = g.createLinearGradient(0, 0, 0, H);
    tint.addColorStop(0, 'rgba(70, 120, 170, 0.06)');
    tint.addColorStop(0.45, 'rgba(120, 180, 220, 0.01)');
    tint.addColorStop(1, 'rgba(60, 90, 90, 0.04)');
    g.fillStyle = tint;
    g.fillRect(-pad, -pad, W + pad * 2, H + pad * 2);
    g.globalCompositeOperation = 'lighter';
    // The helmet's ring, thrown back faintly off the inside of the glass, further in and out of focus
    if (helmet)
      for (const [k, a, blur] of [[0.9, 0.09, 5], [0.81, 0.04, 11]] as const)
        soft(blur, a, (q) => {
          q.translate(cx, H * 0.5);
          q.scale(k, k);
          q.translate(-cx, -H * 0.5);
          // (only the ring's bright enough to show)
          opening(q, 0.075);
          q.clip();
          q.drawImage(helmet, -pad, -pad, W + pad * 2, H + pad * 2);
        });
    // Daylight on the bulge of it: soft crescents following its edge, tapering away at both ends
    const line = visorOutline(W / H, 360);
    const crescent = (from: number, to: number, inset: number, w: number, alpha: number, blur: number): void =>
      soft(blur, alpha, (q) => {
        const N = 60;
        q.fillStyle = 'rgb(222, 236, 255)';
        q.beginPath();
        for (let i = 0; i <= N * 2 + 1; i++) {
          const back = i > N;
          const t = (back ? N * 2 + 1 - i : i) / N;
          const p = line[(Math.round((from + (to - from) * t) * 360) + 720) % 360];
          const k = inset - (back ? 1 : 0) * w * Math.sin(t * Math.PI) ** 1.2;
          const x = cx + (p.x * k * H) / 2;
          const y = H / 2 - (p.y * k * H) / 2;
          if (i) q.lineTo(x, y);
          else q.moveTo(x, y);
        }
        q.fill();
      });
    // (round from the right-hand side, anticlockwise: the brow, left of the middle, is about a third of the way)
    crescent(0.29, 0.45, 0.91, 0.07, 0.07, 16);
    crescent(0.32, 0.43, 0.9, 0.014, 0.16, 4);
    crescent(0.08, 0.16, 0.9, 0.035, 0.06, 9);
    crescent(0.84, 0.92, 0.9, 0.04, 0.035, 12);
    // Hairline scratches: seen where the light catches them, up by the brow, and hardly anywhere else
    let seed = 7;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x = rnd() * W;
      const y = rnd() ** 1.6 * H;
      const l = (8 + rnd() * 70) * u;
      const a = rnd() * Math.PI;
      const lit = Math.exp(-(((x / W - 0.25) / 0.22) ** 2) - (((y / H - 0.2) / 0.22) ** 2));
      g.strokeStyle = `rgba(226, 236, 250, ${0.018 + 0.09 * lit * rnd()})`;
      g.lineWidth = (0.5 + rnd() * 0.5) * u + 0.2;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rnd() - 0.5) * 10 * u, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    // Dust, too near to be anything but soft specks, more of it down by the seal
    for (let i = 0; i < 150; i++) {
      const low = i % 3 === 0;
      const x = rnd() * W;
      const y = low ? H * (0.8 + rnd() * 0.18) : rnd() * H;
      const r = (0.8 + rnd() * 2) * u;
      const d = g.createRadialGradient(x, y, 0, x, y, r * 1.6);
      d.addColorStop(0, `rgba(226, 230, 232, ${0.03 + rnd() * 0.07})`);
      d.addColorStop(1, 'rgba(226, 230, 232, 0)');
      g.fillStyle = d;
      g.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
    }
    // A smudge, low on the left, where a glove wiped it
    soft(8, 1, (q) => {
      q.translate(W * 0.2, H * 0.72);
      q.rotate(-0.5);
      for (let i = 0; i < 9; i++) {
        q.fillStyle = `rgba(214, 224, 232, ${0.012 + rnd() * 0.014})`;
        q.beginPath();
        q.ellipse((rnd() - 0.5) * 40 * u, (i - 4) * 13 * u, (90 + rnd() * 50) * u, (5 + rnd() * 6) * u, 0, 0, Math.PI * 2);
        q.fill();
      }
    });
    g.globalCompositeOperation = 'source-over';
    g.restore();

    // ---- the suit's readouts, small, projected in the glass at the top corners
    const font = Math.max(10, Math.round(H * 0.0155));
    g.font = `${font}px "Courier New", monospace`;
    g.fillStyle = 'rgba(130, 255, 198, 0.5)';
    g.shadowColor = 'rgba(80, 255, 170, 0.55)';
    g.shadowBlur = 6 * dpr;
    g.textBaseline = 'top';
    this.readouts.forEach((rows, side) => {
      g.textAlign = side ? 'right' : 'left';
      rows.forEach((r, i) => g.fillText(r, cx + (side ? 1 : -1) * W * 0.31, H * 0.085 + i * font * 1.4));
    });
    g.shadowBlur = 0;
  }
}
