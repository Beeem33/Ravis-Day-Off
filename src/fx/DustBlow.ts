import * as THREE from 'three';

/**
 * DustBlow — the dust storm close to: great soft clouds of brown dust
 * streaming across the road on the wind, all round him, thick as the storm
 * comes over and blowing on inside it. A fixed crowd of big billboards kept
 * in a box round the camera: each one carried on the wind, and once it's
 * blown out of the box it's put back in on the side the wind is coming from.
 */

const N = 70;
/** The box round him: across the wind, along it, and up. */
const HALF_ACROSS = 90;
const HALF_ALONG = 80;
const TOP = 7;

function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 9; i++) {
    const x = 64 + (Math.random() - 0.5) * 50;
    const y = 64 + (Math.random() - 0.5) * 40;
    const r = 26 + Math.random() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.5)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.2)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Cloud {
  s: THREE.Sprite;
  /** Where it is relative to him, in the wind's frame: across (+ downwind), along, up. */
  x: number;
  z: number;
  y: number;
  size: number;
  speed: number;
  spin: number;
}

export class DustBlow {
  readonly group = new THREE.Group();
  private clouds: Cloud[] = [];
  private wind = new THREE.Vector3(1, 0, 0);
  private side = new THREE.Vector3(0, 0, 1);
  private last: THREE.Vector3 | null = null;

  constructor(color = 0xa27e57) {
    const tex = puffTexture();
    for (let i = 0; i < N; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, opacity: 0, fog: true }));
      s.frustumCulled = false;
      s.visible = false;
      s.material.rotation = Math.random() * Math.PI * 2;
      this.group.add(s);
      this.clouds.push({
        s,
        x: (Math.random() * 2 - 1) * HALF_ACROSS,
        z: (Math.random() * 2 - 1) * HALF_ALONG,
        y: Math.random() * TOP,
        size: 9 + Math.random() * 14,
        speed: 0.75 + Math.random() * 0.5,
        spin: (Math.random() - 0.5) * 0.3
      });
    }
  }

  /** Which way it's blowing (world, flat). */
  setWind(dir: THREE.Vector3): void {
    this.wind.set(dir.x, 0, dir.z).normalize();
    this.side.set(-this.wind.z, 0, this.wind.x);
  }

  /** One frame: round `at` (the camera), on the ground at `groundY`, blowing at `speed` m/s; `amount` 0 none … 1 thick. */
  update(dt: number, at: THREE.Vector3, groundY: number, speed: number, amount: number): void {
    const on = amount > 0.01;
    // They stay where they are in the world as he drives through them (the box goes with him, not they)
    const mx = this.last ? at.x - this.last.x : 0;
    const mz = this.last ? at.z - this.last.z : 0;
    this.last = (this.last ?? new THREE.Vector3()).copy(at);
    const big = Math.hypot(mx, mz) > 50;
    for (const c of this.clouds) {
      c.s.visible = on;
      if (!on) continue;
      c.x += speed * c.speed * dt - (big ? 0 : mx * this.wind.x + mz * this.wind.z);
      c.z -= big ? 0 : mx * this.side.x + mz * this.side.z;
      if (c.z > HALF_ALONG) c.z -= 2 * HALF_ALONG;
      else if (c.z < -HALF_ALONG) c.z += 2 * HALF_ALONG;
      if (c.x < -HALF_ACROSS) c.x += 2 * HALF_ACROSS;
      if (c.x > HALF_ACROSS) {
        // Out the far side: back in upwind
        c.x -= 2 * HALF_ACROSS;
        c.z = (Math.random() * 2 - 1) * HALF_ALONG;
        c.y = Math.random() * TOP;
      }
      c.s.material.rotation += c.spin * dt;
      const w = this.wind;
      const sd = this.side;
      c.s.position.set(at.x + w.x * c.x + sd.x * c.z, groundY + c.y + c.size * 0.1, at.z + w.z * c.x + sd.z * c.z);
      c.s.scale.setScalar(c.size);
      // (thin out right in his face, and at the box's edges, so none of them pops in or out)
      const d = Math.hypot(c.x, c.z);
      const near = THREE.MathUtils.smoothstep(d, 4, 14);
      const rim = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(c.x) / HALF_ACROSS, Math.abs(c.z) / HALF_ALONG), 0.75, 1);
      c.s.material.opacity = Math.min(1, amount * 0.95 * near * rim);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
