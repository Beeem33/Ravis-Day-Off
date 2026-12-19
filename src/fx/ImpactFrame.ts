import * as THREE from 'three';

/**
 * An impact frame: the instant a big blow lands the picture goes stark, the
 * way a hand-drawn fight cuts to one — everything close to the lens (the
 * man, the fist, the blood) flat black on white, then flipped, white on
 * black, the room gone behind it; focus lines driven in at the point where
 * it landed. Then colour back, and the lines thrown out and thinning away.
 *
 * A lighter blow gets the lines alone.
 *
 * It runs on the wall clock (a hit stop doesn't hold it — it's meant to
 * play inside one), but every stage is drawn for at least one rendered
 * frame, so a slow device still sees each of them. The 3D view only: the
 * lines are under the HUD, and the HUD is left as it is.
 */
type Stage = 'ink' | 'chalk' | 'lines';

interface Line {
  /** Its angle round the point (rad), how far in toward it it reaches (0..1 of the way from the edge), and how wide its outer end is (px at 1x). */
  a: number;
  reach: number;
  w: number;
}

const BIG: [Stage, number][] = [
  ['ink', 65],
  ['chalk', 65],
  ['lines', 240]
];
const SMALL: [Stage, number][] = [['lines', 170]];

/** How near the lens a thing is drawn as a silhouette (m, view depth): in to `NEAR` fully, gone into the ground by `FAR`. */
const NEAR = 2.6;
const FAR = 3.6;

export class ImpactFrame {
  /** Tests: stay on the stage it's on. */
  hold = false;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private plan: [Stage, number][] = [];
  private i = -1;
  private at = 0;
  private frames = 0;
  private x = 0.5;
  private y = 0.5;
  private lines: Line[] = [];
  private seeded = -1;
  private drawn = false;
  // What a stylised draw swaps out of the scene, to put back
  private saved: { bg: THREE.Scene['background']; fog: THREE.Scene['fog']; over: THREE.Material | null; hid: THREE.Object3D[] } | null = null;
  private ink = new THREE.MeshBasicMaterial({ color: 0x000000, fog: true, toneMapped: false, side: THREE.DoubleSide });
  private chalk = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true, toneMapped: false, side: THREE.DoubleSide });
  private white = new THREE.Color(0xffffff);
  private black = new THREE.Color(0x000000);
  private inkFog = new THREE.Fog(0xffffff, NEAR, FAR);
  private chalkFog = new THREE.Fog(0x000000, NEAR, FAR);

  constructor(root: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0';
    // (under everything else in the HUD)
    root.prepend(this.canvas);
    this.g = this.canvas.getContext('2d')!;
  }

  /** A blow landed at (x, y) on the screen (0..1, from the top left). `big`: the whole frame; otherwise the lines alone. */
  fire(x: number, y: number, big: boolean): void {
    this.x = THREE.MathUtils.clamp(x, 0.05, 0.95);
    this.y = THREE.MathUtils.clamp(y, 0.05, 0.95);
    this.plan = big ? BIG : SMALL;
    this.i = 0;
    this.at = performance.now();
    this.frames = 0;
    this.seeded = -1;
  }

  /** What stage it's on now (null: nothing showing). */
  get stage(): Stage | null {
    return this.i >= 0 ? this.plan[this.i][0] : null;
  }

  /** Once a rendered frame, before the draw: on to the next stage when this one's had its time (and been seen), and the lines drawn. */
  frame(): void {
    const now = performance.now();
    if (this.i >= 0 && !this.hold && this.frames > 0 && now - this.at >= this.plan[this.i][1]) {
      this.i++;
      this.at = now;
      this.frames = 0;
      if (this.i >= this.plan.length) this.i = -1;
    }
    if (this.i < 0) {
      if (this.drawn) this.clear();
      return;
    }
    this.frames++;
    this.draw(now);
  }

  /**
   * Into the scene for this draw, if it's a stark stage: everything but the
   * people in it (`keep`: the scene's own children to leave in — the men,
   * the camera with Ravi's arms on it) taken out, and those drawn in one
   * flat colour, faded by distance into the other. Returns whether it did
   * (then `end` after the draw).
   */
  begin(scene: THREE.Scene, keep: ReadonlySet<THREE.Object3D>): boolean {
    const s = this.stage;
    if (s !== 'ink' && s !== 'chalk') return false;
    const ink = s === 'ink';
    this.saved = { bg: scene.background, fog: scene.fog, over: scene.overrideMaterial, hid: [] };
    scene.background = ink ? this.white : this.black;
    scene.fog = ink ? this.inkFog : this.chalkFog;
    scene.overrideMaterial = ink ? this.ink : this.chalk;
    const hid = this.saved.hid;
    for (const o of scene.children) {
      if (!o.visible) continue;
      if (!keep.has(o)) {
        o.visible = false;
        hid.push(o);
        continue;
      }
      // (one flat material over everything would draw what's never drawn: hit boxes, stand-ins switched off, anything see-through to nothing)
      o.traverseVisible((c) => {
        const m = (c as THREE.Mesh).material;
        if (!m || c === o) return;
        const mats = Array.isArray(m) ? m : [m];
        if (mats.every((x) => !x.visible || !x.colorWrite || (x.transparent && x.opacity < 0.05))) {
          c.visible = false;
          hid.push(c);
        }
      });
    }
    return true;
  }

  end(scene: THREE.Scene): void {
    const s = this.saved;
    if (!s) return;
    scene.background = s.bg;
    scene.fog = s.fog;
    scene.overrideMaterial = s.over;
    for (const o of s.hid) o.visible = true;
    this.saved = null;
  }

  destroy(): void {
    this.canvas.remove();
    this.ink.dispose();
    this.chalk.dispose();
  }

  // ------------------------------------------------------------- the lines

  private clear(): void {
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawn = false;
  }

  private draw(now: number): void {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const W = Math.round(window.innerWidth * dpr);
    const H = Math.round(window.innerHeight * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const g = this.g;
    g.clearRect(0, 0, W, H);
    this.drawn = true;
    const stage = this.plan[this.i][0];
    const big = this.plan === BIG;
    // New lines each stage: they jump, the way drawn ones do
    if (this.seeded !== this.i) {
      this.seeded = this.i;
      const n = big ? 64 : 40;
      this.lines = [];
      for (let k = 0; k < n; k++) {
        this.lines.push({
          a: ((k + Math.random() * 0.8) / n) * Math.PI * 2,
          reach: (big ? 0.5 : 0.36) + Math.random() * (big ? 0.32 : 0.26),
          w: (big ? 5 : 3) + Math.random() * (big ? 11 : 6)
        });
      }
    }
    // The lines' colour against what's behind them; and, once colour's back, thrown out and thinning
    const k = stage === 'lines' ? THREE.MathUtils.clamp((now - this.at) / this.plan[this.i][1], 0, 1) : 0;
    const alpha = stage === 'lines' ? (big ? 0.85 : 0.7) * Math.pow(1 - k, 1.4) : 1;
    g.fillStyle = stage === 'ink' ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    const cx = this.x * W;
    const cy = this.y * H;
    // From past the farthest corner, in toward the point
    const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.05;
    g.beginPath();
    for (const l of this.lines) {
      const inner = R * (1 - l.reach * (1 - 0.55 * k));
      const w = l.w * dpr * (1 - 0.5 * k);
      const ca = Math.cos(l.a);
      const sa = Math.sin(l.a);
      const half = w / 2 / R;
      g.moveTo(cx + Math.cos(l.a - half) * R, cy + Math.sin(l.a - half) * R);
      g.lineTo(cx + Math.cos(l.a + half) * R, cy + Math.sin(l.a + half) * R);
      g.lineTo(cx + ca * inner, cy + sa * inner);
      g.closePath();
    }
    g.fill();
  }
}
