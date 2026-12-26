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
  }

  /** Just out of the water: drops on the glass for a few seconds. */
  splash(): void {
    this.wetT = 5;
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (let i = 0; i < 70; i++) this.drops.push({ x: Math.random() * W, y: Math.random() * H * 0.9, r: 2 + Math.random() * 7, v: 0, trail: 0 });
  }

  /** Faded in as it's put on, out as it's taken off (seconds). */
  fade(on: boolean, seconds = 1): void {
    this.el.style.transition = `opacity ${seconds}s`;
    this.el.style.opacity = on ? '1' : '0';
  }

  set visible(on: boolean) {
    this.el.style.display = on ? '' : 'none';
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
    g.filter = `blur(${(0.7 * px).toFixed(2)}px)`;
    g.drawImage(helmet, 0, 0);
    const soft = document.createElement('canvas');
    soft.width = c.width;
    soft.height = c.height;
    const s = soft.getContext('2d')!;
    s.filter = `blur(${(5 * px).toFixed(2)}px)`;
    s.drawImage(helmet, 0, 0);
    s.filter = `blur(${(16 * px).toFixed(2)}px)`;
    s.globalCompositeOperation = 'destination-out';
    s.setTransform(dpr, 0, 0, dpr, dpr * pad, dpr * pad);
    opening(s, 0.16);
    s.fill();
    g.filter = 'none';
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
    // Thicker to look through where it curves away: a shade at its edge, close in under the seal
    for (const [w, a] of [[230, 0.05], [130, 0.07], [60, 0.11], [24, 0.2]] as const) {
      g.filter = `blur(${w * u * 0.45}px)`;
      g.strokeStyle = `rgba(2, 8, 14, ${a * 2})`;
      g.lineWidth = w * u;
      opening(g, 0.01);
      g.stroke();
    }
    g.filter = 'none';
    const tint = g.createLinearGradient(0, 0, 0, H);
    tint.addColorStop(0, 'rgba(70, 120, 170, 0.075)');
    tint.addColorStop(0.45, 'rgba(120, 180, 220, 0.015)');
    tint.addColorStop(1, 'rgba(60, 90, 90, 0.05)');
    g.fillStyle = tint;
    g.fillRect(-pad, -pad, W + pad * 2, H + pad * 2);
    // The helmet's ring, thrown back faintly off the inside of the glass, further in and out of focus
    g.globalCompositeOperation = 'lighter';
    if (helmet) {
      for (const [k, a, b] of [[0.9, 0.1, 5], [0.82, 0.045, 11]] as const) {
        g.save();
        g.globalAlpha = a;
        g.filter = `blur(${b * u}px)`;
        g.translate(cx, H * 0.5);
        g.scale(k, k);
        g.translate(-cx, -H * 0.5);
        // (only the ring's bright enough to show)
        opening(g, 0.075);
        g.clip();
        g.drawImage(helmet, -pad, -pad, W + pad * 2, H + pad * 2);
        g.restore();
      }
    }
    // Daylight on the curve of it: long soft crescents hugging the brow, brightest in the middle of their length
    const crescent = (r: number, a0: number, a1: number, w: number, alpha: number, blur: number): void => {
      const N = 40;
      g.filter = `blur(${blur * u}px)`;
      g.fillStyle = `rgba(222, 236, 255, ${alpha})`;
      g.beginPath();
      for (let i = 0; i <= N * 2; i++) {
        const back = i > N;
        const t = (back ? N * 2 - i : i) / N;
        const a = a0 + (a1 - a0) * t;
        const q = r + ((back ? -1 : 1) * w * u * Math.sin(t * Math.PI) ** 0.8) / H;
        const x = cx + Math.cos(a) * W * 0.5 * q;
        const y = H * 0.56 + Math.sin(a) * H * 0.58 * q;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.fill();
    };
    crescent(0.87, Math.PI * 1.07, Math.PI * 1.4, 34, 0.05, 16);
    crescent(0.885, Math.PI * 1.12, Math.PI * 1.33, 5, 0.12, 2.5);
    crescent(0.845, Math.PI * 1.15, Math.PI * 1.25, 2.5, 0.07, 1.5);
    crescent(0.88, Math.PI * 1.66, Math.PI * 1.82, 14, 0.045, 7);
    crescent(0.86, Math.PI * 0.08, Math.PI * 0.2, 18, 0.03, 10);
    g.filter = 'none';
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
    g.save();
    g.translate(W * 0.2, H * 0.72);
    g.rotate(-0.5);
    g.filter = `blur(${7 * u}px)`;
    for (let i = 0; i < 9; i++) {
      g.fillStyle = `rgba(214, 224, 232, ${0.012 + rnd() * 0.014})`;
      g.beginPath();
      g.ellipse((rnd() - 0.5) * 40 * u, (i - 4) * 13 * u, (90 + rnd() * 50) * u, (5 + rnd() * 6) * u, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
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
