import * as THREE from 'three';

/** The white the cloud goes to, close up (the plane's door fades to it, and the freefall comes up out of it). */
export const CLOUD_WHITE = '#f4f8fb';

let tex: THREE.CanvasTexture | null = null;
/** One soft, lumpy puff (a few overlapping blobs, no hard edge). */
function wispTexture(): THREE.CanvasTexture {
  if (tex) return tex;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  let s = 7;
  const rnd = (): number => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * S * 0.16;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const r = S * (0.22 + rnd() * 0.16);
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.22)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  tex = new THREE.CanvasTexture(cv);
  return tex;
}

interface Wisp {
  s: THREE.Sprite;
  rel: THREE.Vector3;
  size: number;
  on: boolean;
}

/**
 * Cloud close round him as he falls through it: soft puffs below him that
 * come up past him (and fade as they reach the lens, so nothing slices past
 * it), as thick as `density` says. Kept round the eye in the world, so a
 * tumbling view sees them all round it.
 */
export class CloudWisps {
  readonly group = new THREE.Group();
  /** 0 — none spawning; 1 — thick. */
  density = 0;
  private wisps: Wisp[] = [];
  private spawnAcc = 0;

  constructor(count = 46, private tint = new THREE.Color(CLOUD_WHITE)) {
    const map = wispTexture();
    for (let i = 0; i < count; i++) {
      const m = new THREE.SpriteMaterial({ map, color: this.tint, transparent: true, depthWrite: false, depthTest: false, fog: false, opacity: 0 });
      const s = new THREE.Sprite(m);
      s.visible = false;
      s.renderOrder = 50;
      s.material.rotation = Math.random() * Math.PI * 2;
      this.group.add(s);
      this.wisps.push({ s, rel: new THREE.Vector3(), size: 1, on: false });
    }
  }

  /** `rise`: how fast (m/s) the cloud comes up past him — his fall speed, near enough. */
  update(dt: number, eye: THREE.Vector3, rise: number): void {
    this.spawnAcc += dt * this.density * 40;
    for (const w of this.wisps) {
      if (!w.on && this.spawnAcc >= 1) {
        this.spawnAcc -= 1;
        w.on = true;
        const a = Math.random() * Math.PI * 2;
        const r = 0.8 + Math.random() * 5.5;
        w.rel.set(Math.cos(a) * r, -6 - Math.random() * 10, Math.sin(a) * r);
        w.size = 3 + Math.random() * 5;
        w.s.scale.setScalar(w.size);
        w.s.visible = true;
      }
      if (!w.on) continue;
      w.rel.y += (rise + 3) * dt;
      // A little turbulence: they don't come straight up
      w.rel.x += Math.sin(w.rel.y * 0.7 + w.size) * dt * 0.8;
      w.s.position.copy(eye).add(w.rel);
      // In out of the white below him; gone as they reach his face, and away above
      const d = w.rel.length();
      const fadeIn = 1 - THREE.MathUtils.smoothstep(-w.rel.y, 10, 16);
      const near = THREE.MathUtils.smoothstep(d, w.size * 0.25, w.size * 0.8);
      const away = 1 - THREE.MathUtils.smoothstep(w.rel.y, 2, 9);
      w.s.material.opacity = 0.85 * fadeIn * near * away;
      if (w.rel.y > 9) {
        w.on = false;
        w.s.visible = false;
      }
    }
    this.spawnAcc = Math.min(this.spawnAcc, 3);
  }

  dispose(): void {
    for (const w of this.wisps) w.s.material.dispose();
    this.group.removeFromParent();
  }
}
