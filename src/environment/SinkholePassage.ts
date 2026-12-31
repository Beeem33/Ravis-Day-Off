import * as THREE from 'three';
import { capCluster, dripstone, rng, shelf as shelfPlate } from './AlienFlora';
import { paintGlow, type Glow } from './AlienAir';
import { shelfClump, type Probe } from './AlienCrag';
import { CaveRockwork, type Inst } from './CaveRockwork';
import type { Level16Data } from './Level16Builder';
import { SEALED, WAY_IN } from './SinkholeWorld';

/**
 * SinkholePassage — the last of the cave, that comes out into the sinkhole:
 * the cave's own rock, made the cave's own way (CaveRockwork), with the same
 * things growing on it in the same blue. Its far end's fallen in; from there
 * it goes round a bend, the night coming in round it, and opens in the foot
 * of the shaft's wall.
 */

export interface WayIn {
  group: THREE.Group;
  /** Cut in lengths, for leaving out what's out of sight. */
  chunks: Level16Data['chunks'];
  shootables: THREE.Object3D[];
  tri: { pos: Float32Array; idx: Uint32Array };
  lightAt: (p: THREE.Vector3, out: THREE.Color, dir?: THREE.Vector3) => THREE.Color;
  dispose: () => void;
}

const HUES = [0x44a4e0, 0x54c0dc];
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export class SinkholePassage extends CaveRockwork {
  private R = rng(1616);

  constructor() {
    super(WAY_IN);
  }

  build(): WayIn {
    this.materials(true);
    this.tube();
    for (const m of this.shootables) m.updateMatrixWorld(true);
    // ---- The night, in at the mouth of it and round the bend
    this.shine(V(0, 3.4, 33), 0x8f9cf0, 13, 2.6);
    this.shine(V(0.5, 2.4, 39.5), 0x93aaf6, 13, 2.4);
    this.shine(V(4.6, 1.8, 46.4), 0x86a0f0, 10, 1.3);
    this.shine(V(11, 1.5, 49.4), 0x7a96e6, 8, 0.6);
    this.grow();
    this.seal();
    this.layLight();
    const z = this.way.samples.map((s) => s.p.z);
    const x = this.way.samples.map((s) => s.p.x);
    const box = { x0: Math.min(...x) - 14, x1: Math.max(...x) + 14, z0: Math.min(...z) - 14, z1: Math.max(...z) + 14 };
    const unmap = paintGlow(box, this.glows as Glow[], (a, b) => this.way.floor(a, b));
    return {
      group: this.group,
      chunks: this.chunks,
      shootables: this.shootables,
      tri: this.caveTri,
      lightAt: (p, out, dir) => this.lightAt(p, null, out, dir),
      dispose: () => {
        unmap();
        this.rockT.dispose();
      }
    };
  }

  /** What was growing on the other side of the fall: shelves up the walls, caps at their feet, the rock's own points overhead. */
  private grow(): void {
    const { way, R } = this;
    const up = V(0, 1, 0);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const put = (p: THREE.Vector3, x: number, y = x, z = x): THREE.Matrix4 => new THREE.Matrix4().compose(p, q.clone(), V(x, y, z));
    const hue = (): number => HUES[R() < 0.5 ? 0 : 1];
    const n = way.samples.length;
    const shelf: Inst[][] = [[], [], [], [], []];
    const caps: Inst[][] = [[], []];
    const drip: Inst[][] = [[], [], []];
    const stones: Inst[] = [];
    for (let i = SEALED + 5, k = 0; i < n - 11; i += 6 + Math.floor(R() * 4), k++) {
      const side = k % 2 ? 1 : -1;
      const w = way.wallPoint(i, side, 0.7 + R() * 1.9);
      const r = this.findRock(w.p, w.n, -0.04);
      if (r) {
        const c = hue();
        const s = 0.26 + R() * 0.3;
        const f = V(r.n.x, 0, r.n.z).normalize();
        const x = V(0, 0, 0).crossVectors(up, f).normalize();
        const probe: Probe = (du, dv) => this.findRock(r.p.clone().addScaledVector(x, du).add(V(0, dv, 0)), f);
        const l = shelfClump(probe, s);
        for (const it of l) shelf[it.v].push({ m: it.m, c: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.08) });
        if (l.length) this.shine(r.p.clone().addScaledVector(f, 0.75 * s + 0.35).add(V(0, -0.15, 0)), c, 3.6 + s * 4.5, 0.75 + s * 1.3);
      }
      const p = way.floorAt(i + 3, -side * (0.6 + R() * 0.06));
      const s = 0.6 + R() * 0.7;
      const c = hue();
      q.setFromEuler(e.set((R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3));
      caps[k % 2].push({ m: put(p, s), c: new THREE.Color(c) });
      this.shine(p.clone().add(V(0, 0.22 * s, 0)), c, 2.4 * s, 0.5 * s);
    }
    for (let k = 0; k < 44; k++) {
      const f = way.floorAt(SEALED + Math.floor(R() * (n - SEALED - 10)), (R() + R() - 1) * 0.9);
      const r = this.roofOver(f.x, f.z);
      if (!r) continue;
      const l = Math.min(0.2 + R() ** 2 * 1.3, r.p.y - f.y - 2.35);
      if (l < 0.12) continue;
      q.setFromEuler(e.set((R() - 0.5) * 0.08, R() * 6.28, (R() - 0.5) * 0.08));
      const w = 0.45 + l * 0.42;
      drip[k % 3].push({ m: put(r.p, w, l, w), at: r.p.clone().add(V(0, -l * 0.5, 0)) });
    }
    for (let k = 0; k < 70; k++) {
      const edge = k % 3 !== 0;
      const i = SEALED + Math.floor(R() * (n - SEALED - 5));
      const p = way.floorAt(i, edge ? (R() < 0.5 ? -1 : 1) * (0.6 + R() * 0.12) : (R() - 0.5) * 1.1);
      const s = edge ? 0.1 + R() ** 2 * 0.4 : 0.03 + R() * 0.06;
      q.setFromEuler(e.set(R() * 6, R() * 6, R() * 6));
      stones.push({ m: put(p, s, s, s * (0.8 + R() * 0.5)), at: p.clone().add(V(0, s, 0)) });
    }
    drip.forEach((l, v) => {
      if (!l.length) return;
      const g = dripstone(v);
      const gp = g.getAttribute('position');
      const col = new Float32Array(gp.count * 3);
      for (let k = 0; k < gp.count; k++) col.fill(0.15 + 0.19 * THREE.MathUtils.smoothstep(-gp.getY(k), 0, 0.5), k * 3, k * 3 + 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.instanced(g, this.loosen, l);
    });
    this.instanced(this.rubble(), this.loosen, stones);
    shelf.forEach((l, v) => l.length && this.instanced(shelfPlate(v), this.bio, l));
    caps.forEach((l, v) => this.instanced(capCluster(v), this.bio, l, 36));
  }

  /** Where the roof came down behind him: heaped to the top, spilling toward him. */
  private seal(): void {
    const { way, R } = this;
    const q = new THREE.Quaternion();
    const list: Inst[] = [];
    for (let k = 0; k < 150; k++) {
      const back = R();
      const i = SEALED - 1 - Math.round(back * 9) + (k % 5 === 0 ? 1 + Math.floor(R() * 5) : 0);
      const S = way.samples[i];
      const off = (R() * 2 - 1) * 0.95;
      const p = way.floorAt(i, off);
      const top = S.h * Math.sqrt(Math.max(0.1, 1 - off * off * 0.8));
      const s = i >= SEALED ? 0.12 + R() * 0.4 : 0.45 + R() ** 1.5 * 1.1;
      p.y += i >= SEALED ? s * 0.25 : R() * top * Math.min(1, 0.35 + back * 1.5);
      q.setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6));
      list.push({ m: new THREE.Matrix4().compose(p, q, V(s, s, s)), at: p.clone().addScaledVector(S.t, s).add(V(0, 0.2, 0)) });
    }
    this.instanced(this.rubble(0.17), this.loosen, list);
  }
}
