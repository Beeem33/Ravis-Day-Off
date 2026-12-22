import * as THREE from 'three';
import type { Rockets } from './Rockets';
import type { RainPattern } from '../scenes/Level8Contracts';

/** How far round a landing it hurts: the ring on the ground is this wide. */
export const RAIN_RADIUS = 2.7;
const MARKS = 48;
/** They come down from here, this fast, a little out of the direction they went up in. */
const DROP_FROM = 52;
const DROP_SPEED = 58;
const SLANT = 9;
const PARK = new THREE.Matrix4().makeTranslation(0, -300, 0).scale(new THREE.Vector3(1e-4, 1e-4, 1e-4));

interface Drop {
  at: THREE.Vector3;
  /** Seconds till its ring shows; then, till it lands. */
  wait: number;
  warn: number;
  left: number;
  fired: boolean;
  /** Where it goes is only settled as its ring appears. */
  aim: (() => THREE.Vector3) | null;
}

/** What the rain needs to know about the lot. */
export interface RainWorld {
  ravi: () => { pos: THREE.Vector3; vel: THREE.Vector3 };
  /** Where they went up from. */
  from: () => THREE.Vector3;
  arena: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** One's about to come down, this far from Ravi. */
  whistle: (dist: number) => void;
}

/**
 * RocketRain — the General's launcher emptied at the sky, and what comes of
 * it a second and a half later. Every rocket's landing is marked on the
 * ground first, a red ring that fills up from the middle: full, it lands.
 *
 *  chase    one after another where Ravi is now: keep moving
 *  scatter  all about him, some of them where he's going to be
 *  creep    rows of them walking across the lot over him, one gap in each
 *  ring     a circle of them round him closing in, open on one side
 *
 * The rockets themselves are Rockets' (what they hit, what going off does).
 */
export class RocketRain {
  private readonly drops: Drop[] = [];
  private readonly rings: THREE.InstancedMesh;
  private readonly fills: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private t = 0;

  constructor(
    private scene: THREE.Scene,
    private rockets: Rockets,
    private world: RainWorld
  ) {
    const mat = (map: THREE.Texture | null, color: number, opacity: number): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(plane, mat(ringTexture(), 0xff2a14, 0.9), MARKS);
    this.fills = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), mat(null, 0xff3a1c, 0.34), MARKS);
    for (const im of [this.rings, this.fills]) {
      im.frustumCulled = false;
      im.renderOrder = 2;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < MARKS; i++) im.setMatrixAt(i, PARK);
      scene.add(im);
    }
  }

  /** Any still to land? */
  get falling(): boolean {
    return this.drops.length > 0;
  }

  /** `delay` till the first ring shows; `warn`, how long each is up before it lands; `n`, about how many. */
  start(pattern: RainPattern, n: number, delay: number, warn: number): void {
    const add = (wait: number, aim: () => THREE.Vector3, w = warn): void => {
      if (this.drops.length < MARKS) this.drops.push({ at: new THREE.Vector3(), wait: delay + wait, warn: w, left: w, fired: false, aim });
    };
    const ravi = this.world.ravi;
    const rnd = Math.random;
    switch (pattern) {
      case 'chase':
        for (let i = 0; i < n; i++) {
          add(i * 0.3, () => {
            const { pos, vel } = ravi();
            const wob = i % 3 ? 0.8 : 0;
            return new THREE.Vector3(pos.x + vel.x * 0.25 + (rnd() - 0.5) * wob, 0, pos.z + vel.z * 0.25 + (rnd() - 0.5) * wob);
          });
        }
        break;
      case 'scatter':
        for (let i = 0; i < n; i++) {
          add(i * 0.15, () => {
            const { pos, vel } = ravi();
            // Every fourth where he'll be if he carries on as he is; the rest round about, not on top of each other
            if (i % 4 === 1) return new THREE.Vector3(pos.x + vel.x * warn * 0.85, 0, pos.z + vel.z * warn * 0.85);
            const a = i * 2.4 + rnd() * 0.8;
            const d = 3.4 + rnd() * 8;
            return new THREE.Vector3(pos.x + Math.cos(a) * d, 0, pos.z + Math.sin(a) * d);
          });
        }
        break;
      case 'creep': {
        // Out from him to Ravi and past, five abreast with one missing
        const { pos } = ravi();
        const o = this.world.from();
        const dir = new THREE.Vector3(pos.x - o.x, 0, pos.z - o.z).normalize();
        const side = new THREE.Vector3(-dir.z, 0, dir.x);
        const rows = Math.max(4, Math.round(n / 4));
        const start = pos.clone().addScaledVector(dir, -4.6 * Math.min(rows - 2, Math.max(1, (pos.distanceTo(o) - 7) / 4.6)));
        let gap = 1 + Math.floor(rnd() * 3);
        for (let r = 0; r < rows; r++) {
          gap = THREE.MathUtils.clamp(gap + (rnd() < 0.5 ? -1 : 1), 0, 4);
          for (let c = 0; c < 5; c++) {
            if (c === gap) continue;
            const at = start.clone().addScaledVector(dir, r * 4.6).addScaledVector(side, (c - 2) * 5);
            add(r * 0.42 + rnd() * 0.05, () => at, warn + 0.15);
          }
        }
        break;
      }
      case 'ring': {
        const { pos } = ravi();
        const c = pos.clone();
        const open = rnd() * Math.PI * 2;
        const hoops = n >= 24 ? [12, 8, 4] : [9, 4.5];
        hoops.forEach((R, h) => {
          const k = Math.max(5, Math.round((2 * Math.PI * R) / 5.2));
          for (let i = 0; i < k; i++) {
            const a = open + ((i + 0.5) / k) * Math.PI * 2;
            // (the way out: the same side of every hoop, wide enough to run through)
            let off = a - open;
            off = Math.min(off, Math.PI * 2 - off);
            if (off * R < 3.6 + 0.4 * h) continue;
            add(h * 0.75, () => new THREE.Vector3(c.x + Math.cos(a) * R, 0, c.z + Math.sin(a) * R), warn + 0.25);
          }
        });
        add(hoops.length * 0.75, () => c, warn + 0.25);
        break;
      }
    }
  }

  clear(): void {
    this.drops.length = 0;
    this.park(0);
  }

  update(dt: number): void {
    if (!this.drops.length) return;
    this.t += dt;
    const A = this.world.arena;
    const fall = DROP_FROM / DROP_SPEED;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.wait > 0) {
        d.wait -= dt;
        if (d.wait > 0) continue;
      }
      if (d.aim) {
        d.at.copy(d.aim());
        d.at.x = THREE.MathUtils.clamp(d.at.x, A.minX + 1, A.maxX - 1);
        d.at.z = THREE.MathUtils.clamp(d.at.z, A.minZ + 1, A.maxZ - 1);
        d.aim = null;
      }
      d.left -= dt;
      if (!d.fired && d.left <= fall) {
        d.fired = true;
        const o = this.world.from();
        const back = this.p.set(o.x - d.at.x, 0, o.z - d.at.z);
        if (back.lengthSq() > 1) back.normalize();
        const from = new THREE.Vector3(d.at.x + back.x * SLANT, 0, d.at.z + back.z * SLANT);
        from.y = Math.sqrt(Math.max(1, (d.left * DROP_SPEED) ** 2 - SLANT * SLANT * back.lengthSq()));
        this.rockets.fire(from, d.at.clone().sub(from).normalize(), DROP_SPEED);
        this.world.whistle(d.at.distanceTo(this.world.ravi().pos));
      }
      if (d.left <= 0) this.drops.splice(i, 1);
    }
    // The marks
    let k = 0;
    for (const d of this.drops) {
      if (d.aim || k >= MARKS) continue;
      const u = 1 - d.left / d.warn;
      const pop = 1 + 0.5 * Math.max(0, 1 - u * 7);
      const beat = u > 0.6 ? 1 + 0.05 * Math.sin(this.t * 34) : 1;
      this.p.set(d.at.x, 0.075 + k * 0.0006, d.at.z);
      this.q.setFromAxisAngle(UP, this.t * 0.9 + k);
      this.rings.setMatrixAt(k, this.m.compose(this.p, this.q, this.s.set(RAIN_RADIUS * pop * beat, 1, RAIN_RADIUS * pop * beat)));
      const f = Math.max(0.02, u) * RAIN_RADIUS * 0.93;
      this.p.y -= 0.0003;
      this.fills.setMatrixAt(k, this.m.compose(this.p, this.q, this.s.set(f, 1, f)));
      k++;
    }
    this.park(k);
  }

  private park(from: number): void {
    for (let i = from; i < MARKS; i++) {
      this.rings.setMatrixAt(i, PARK);
      this.fills.setMatrixAt(i, PARK);
    }
    this.rings.instanceMatrix.needsUpdate = true;
    this.fills.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const im of [this.rings, this.fills]) {
      this.scene.remove(im);
      im.geometry.dispose();
      const mt = im.material as THREE.MeshBasicMaterial;
      mt.map?.dispose();
      mt.dispose();
      im.dispose();
    }
  }
}
const UP = new THREE.Vector3(0, 1, 0);

/** The mark: a heavy ring, a thin one inside it, and four ticks in toward the middle. */
function ringTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 13;
  g.beginPath();
  g.arc(128, 128, 119, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.arc(128, 128, 98, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 10;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
    g.lineTo(128 + Math.cos(a) * 70, 128 + Math.sin(a) * 70);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}
