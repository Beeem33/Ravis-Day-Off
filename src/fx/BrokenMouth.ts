import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HitmanVisual } from '../entities/HitmanVisual';
import type { Debris } from './Debris';

/**
 * A mouth with a bat gone through it: what's left standing in it (built in
 * the model's rest frame, half with his skull and half with his jaw, so it goes
 * wherever they do) and what isn't, out in the air.
 */

const ENAMEL = new THREE.Color(0xf1e6c8);
const NECK = new THREE.Color(0xd9c08c);
const ROOT = new THREE.Color(0xc99a6c);
const RAW = new THREE.Color(0x6d0508);

/**
 * One tooth: its biting edge at the origin, the crown up +Y to 1, then the
 * root, bloody, tapering to nothing at `1 + root`. 1 wide, `deep` through.
 */
export function tooth(root: number, deep: number, molar: boolean, seed: number): THREE.BufferGeometry {
  const RING = 14;
  const rows: [number, number, number, THREE.Color][] = [
    // y, half width, half depth, colour
    [0, molar ? 0.34 : 0.4, molar ? 0.3 * deep : 0.1 * deep, ENAMEL],
    [0.05, molar ? 0.44 : 0.47, molar ? 0.42 * deep : 0.2 * deep, ENAMEL],
    [0.3, 0.5, 0.42 * deep, ENAMEL],
    [0.68, 0.48, 0.5 * deep, ENAMEL.clone().lerp(NECK, 0.35)],
    [0.95, 0.4, 0.45 * deep, NECK],
    [1.06, 0.37, 0.4 * deep, ROOT]
  ];
  for (const k of [0.3, 0.6, 0.85]) rows.push([1.06 + (root - 0.06) * k, 0.37 * (1 - k * 0.72), 0.4 * deep * (1 - k * 0.7), ROOT.clone().lerp(RAW, 0.35 + k * 0.6)]);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const s = Math.sin(seed * 7.3) * 0.12;
  rows.forEach(([y, w, d, c]) => {
    for (let i = 0; i < RING; i++) {
      const a = (i / RING) * Math.PI * 2;
      // (squarer than round)
      const e = 0.62;
      const cx = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), e);
      const cz = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), e);
      const cusp = molar && y < 0.1 ? Math.cos(a * 4) * 0.06 : 0;
      pos.push(cx * w + s * Math.max(0, y - 1) * 0.6, y + cusp, cz * d);
      col.push(c.r, c.g, c.b);
    }
  });
  const cap = (y: number, c: THREE.Color): number => {
    pos.push(s * Math.max(0, y - 1) * 0.6, y, 0);
    col.push(c.r, c.g, c.b);
    return pos.length / 3 - 1;
  };
  for (let r = 0; r < rows.length - 1; r++)
    for (let i = 0; i < RING; i++) {
      const a = r * RING + i;
      const b = r * RING + ((i + 1) % RING);
      idx.push(a, a + RING, b, b, a + RING, b + RING);
    }
  const lo = cap(molar ? 0.07 : -0.01, ENAMEL);
  const hi = cap(1 + root, RAW);
  const last = (rows.length - 1) * RING;
  for (let i = 0; i < RING; i++) {
    idx.push(lo, i, (i + 1) % RING);
    idx.push(hi, last + ((i + 1) % RING), last + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Where a row of teeth runs, in the model's rest frame: how far back it is `x` out from the middle. */
const arch = (x: number): number => -0.0738 + x * x * 26;

/** Upper row, left to right as he has them (his left −X, where it was hit): 1 whole, 0 gone, less than 1 snapped off that far down. */
const UPPER = [0, 0.5, 0, 0.4, 1, 0, 0.7, 1];
const LOWER = [0.4, 0, 0.5, 0, 1, 1, 0, 1];
const PITCH = 0.0044;

export class BrokenMouth {
  /** Everything that's flown out of it. */
  readonly loose: THREE.Object3D[] = [];
  /** The one with the money in it. */
  gold: THREE.Object3D | null = null;
  private skull = new THREE.Group();
  private jaw = new THREE.Group();
  private geos: THREE.BufferGeometry[];
  private enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16 });
  private metal = new THREE.MeshStandardMaterial({ color: 0xf2b526, roughness: 0.18, metalness: 0.75, emissive: 0x6b4200, emissiveIntensity: 0.55 });

  constructor(hv: HitmanVisual) {
    this.geos = [tooth(0.95, 0.75, false, 1), tooth(1.25, 0.8, false, 2), tooth(0.8, 1.05, true, 3), tooth(0.12, 0.7, false, 4)];
    const wet = new THREE.MeshStandardMaterial({ color: 0x5e0a0c, roughness: 0.18 });
    const gum = (y: number, flip: number): THREE.Mesh => {
      // (a ridge along the row, a hump over each socket)
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const x = (i / 10 - 0.5) * PITCH * 8.6;
        pts.push(new THREE.Vector3(x, y, arch(x) + 0.0006));
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0021, 7);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = (p.getX(i) / PITCH + 4) * Math.PI;
        p.setY(i, p.getY(i) + flip * 0.0009 * Math.abs(Math.sin(u)));
      }
      g.computeVertexNormals();
      return new THREE.Mesh(g, wet);
    };
    const row = (into: THREE.Group, have: number[], yRoot: number, dir: number): void => {
      const parts: THREE.BufferGeometry[] = [];
      have.forEach((h, i) => {
        if (h <= 0) return;
        const x = (i - 3.5) * PITCH;
        const L = 0.0125;
        const g = this.geos[h < 1 ? 3 : 0].clone();
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, x * 45, (((i * 37) % 7) - 3) * 0.05 + (h < 1 ? 0.12 : 0)));
        // (biting edge away from the gum; a broken one's stump sunk further in it)
        const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dir > 0 ? Math.PI : 0);
        m.compose(new THREE.Vector3(x, yRoot + dir * L * h, arch(x)), q.multiply(flip), new THREE.Vector3(PITCH * 0.96, L, PITCH));
        g.applyMatrix4(m);
        parts.push(g);
      });
      into.add(new THREE.Mesh(mergeGeometries(parts, false)!, this.enamel));
    };
    row(this.skull, UPPER, 1.5525, -1);
    this.skull.add(gum(1.5522, -1));
    row(this.jaw, LOWER, 1.5368, 1);
    this.jaw.add(gum(1.5371, 1));
    // The dark behind them: the back of his mouth, half going with each
    const throat = new THREE.MeshStandardMaterial({ color: 0x3a0507, roughness: 0.3, side: THREE.DoubleSide });
    const bowl = new THREE.SphereGeometry(1, 28, 20, 0, Math.PI);
    bowl.scale(0.034, 0.034, 0.03).translate(0, 1.541, -0.0625);
    const back = new THREE.Mesh(bowl, throat);
    back.name = 'throat';
    this.skull.add(back);
    // His tongue, lying over to where the jaw's gone
    const t = new THREE.SphereGeometry(1, 18, 12);
    const p = t.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) * (1 - 0.45 * Math.exp(-((p.getX(i) / 0.22) ** 2))));
    t.computeVertexNormals();
    t.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0.0035, 1.5415, -0.0605), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, -0.25, -0.1)), new THREE.Vector3(0.0105, 0.0038, 0.012)));
    t.computeVertexNormals();
    const tongue = new THREE.Mesh(t, new THREE.MeshStandardMaterial({ color: 0x9a3436, roughness: 0.3 }));
    this.jaw.add(tongue);
    this.skull.visible = this.jaw.visible = false;
    hv.fillMouth(this.skull, this.jaw);
  }

  show(on: boolean): void {
    this.skull.visible = this.jaw.visible = on;
  }

  /** `n` of them out of `at`, most along `dir`; each told to `onLand` where it comes down. */
  burst(scene: THREE.Object3D, bits: Debris, at: THREE.Vector3, dir: THREE.Vector3, n: number, onLand: (o: THREE.Object3D, gold: boolean) => void): void {
    const r = (): number => Math.random() - 0.5;
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    for (let i = 0; i < n; i++) {
      const gold = i === 1;
      const chip = !gold && i % 5 === 4;
      const m = new THREE.Mesh(this.geos[gold ? 2 : chip ? 3 : i % 3], gold ? this.metal : this.enamel);
      const s = chip ? 0.0045 + Math.random() * 0.002 : 0.0072 + Math.random() * 0.0018;
      m.scale.set(s * (chip ? 0.8 : 0.92), s * (chip ? 0.7 : 1.15), s);
      m.position.copy(at).add(new THREE.Vector3(r() * 0.03, r() * 0.016, r() * 0.03));
      m.quaternion.set(r(), r(), r(), r()).normalize();
      const fast = 0.9 + 3.4 * Math.pow((i + 0.5) / n, 1.2);
      const vel = dir.clone().multiplyScalar(fast).addScaledVector(side, r() * (1.1 + fast * 0.55));
      vel.y += 0.25 + Math.random() * 1.5 + r() * 0.8;
      scene.add(m);
      this.loose.push(m);
      if (gold) this.gold = m;
      bits.add({
        obj: m,
        vel,
        spin: new THREE.Vector3(r(), r(), r()).multiplyScalar(gold ? 26 : 50),
        size: 0.008,
        dull: true,
        keep: true,
        // (into soft sand: it stops where it lands)
        onLand: () => {
          onLand(m, gold);
          return true;
        }
      });
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    this.enamel.dispose();
    this.metal.dispose();
  }
}
