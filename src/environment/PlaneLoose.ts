import * as THREE from 'three';
import { CabinLight, cutout, pkit, plump, type PK, type PlanePrint } from './PlaneKit';
import { boatPlan, A } from './PlaneProps';

/**
 * PlaneLoose — the small things aboard, put away where they'd be put away:
 * papers squared up on the desks, magazines fanned on the low tables, a hand
 * of cards dealt, cups in the galleys, books in a pile. And what isn't seen
 * till she drops her nose: the rest of the paper aboard, the pillows, the
 * packs of cards, shaken out of wherever they were.
 *
 * Every one is its own Object3D for the scene to fly about; they're drawn a
 * kind at a time, as instances (`sync`, whenever they've moved).
 */

interface Kind {
  meshes: THREE.InstancedMesh[];
  items: THREE.Object3D[];
}

export interface LooseThing {
  o: THREE.Object3D;
  /** Goes where the wind goes. */
  light: boolean;
}

/** Where, and which way round: x, y, z, turned about y, and tipped. */
type Spot = [number, number, number, number?, number?, number?];

export class PlaneLoose {
  readonly group = new THREE.Group();
  readonly things: LooseThing[] = [];
  private kinds: Kind[] = [];
  /** What's put away out of sight till the dive. */
  private stowed: THREE.Object3D[] = [];
  private seed = 4;

  constructor(private light: CabinLight) {
    this.papers();
    this.reading();
    this.table();
    this.crockery();
    this.stow();
    this.sync();
  }

  private r = (): number => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;

  /** A kind of thing: how it's made, everywhere there's one. `stowed` from `from` on. */
  private kind(make: (k: PK) => void, at: Spot[], light: boolean, o: { stowedFrom?: number; tints?: number[] } = {}): void {
    const k = pkit();
    make(k);
    const items = at.map(([x, y, z, ry = 0, rx = 0, rz = 0], i) => {
      const t = new THREE.Object3D();
      t.position.set(x, y, z);
      t.rotation.set(rx, ry, rz, 'YXZ');
      if (i >= (o.stowedFrom ?? Infinity)) {
        t.visible = false;
        this.stowed.push(t);
      }
      this.things.push({ o: t, light });
      return t;
    });
    // What the lamps come to where each of them lies: one light for the whole of it
    const bake = new Float32Array(items.length * 3);
    const red = new Float32Array(items.length);
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    items.forEach((t, i) => {
      const l = this.light.at(p.copy(t.position).setY(t.position.y + 0.02), up);
      bake.set([l.r, l.g, l.b], i * 3);
      red[i] = l.red;
    });
    const c = new THREE.Color();
    const meshes = (k.build().children as THREE.Mesh[]).map((m) => {
      const g = m.geometry;
      g.setAttribute('bake', new THREE.InstancedBufferAttribute(bake, 3));
      g.setAttribute('red', new THREE.InstancedBufferAttribute(red, 1));
      const im = new THREE.InstancedMesh(g, m.material, items.length);
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.renderOrder = m.renderOrder;
      if (o.tints) items.forEach((_, i) => im.setColorAt(i, c.setHex(o.tints![i % o.tints!.length])));
      const f = (m.material as THREE.Material).userData.kit as string;
      im.renderOrder = f === 'label' ? -4 : f === 'fluid' ? -3 : f === 'glass' ? -2 : 0;
      this.group.add(im);
      return im;
    });
    this.kinds.push({ meshes, items });
  }

  /** Where they all are now, to the drawing of them. */
  sync(): void {
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { meshes, items } of this.kinds) {
      items.forEach((t, i) => {
        if (t.visible) t.updateMatrix();
        for (const m of meshes) m.setMatrixAt(i, t.visible ? t.matrix : none);
      });
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    }
  }

  /** She's going down: out it all comes. */
  shake(): void {
    for (const t of this.stowed) t.visible = true;
    this.stowed.length = 0;
    this.sync();
  }

  dispose(): void {
    for (const { meshes } of this.kinds) for (const m of meshes) {
      m.geometry.dispose();
      m.dispose();
    }
  }

  // -------------------------------------------------------------- what there is

  /** Clear of the suite's corridor walls, of every bulkhead. */
  private about(): [number, number] {
    let z = -26 + this.r() * 54;
    let x = (this.r() - 0.5) * 4.2;
    if (z > 8 && z < 23.5 && Math.abs(Math.abs(x) - 0.72) < 0.2) x = Math.sign(x || 1) * 0.4;
    for (const b of [23.5, 15.6, 12.6, 8, -6, -22]) if (Math.abs(z - b) < 0.25) z = b + 0.4;
    return [x, z];
  }

  private papers(): void {
    const at: Spot[] = [];
    // A pile of so many, squared up but not quite
    const pile = (x: number, y: number, z: number, ry: number, n: number): void => {
      for (let i = 0; i < n; i++) at.push([x + (this.r() - 0.5) * 0.006, y + 0.001 + i * 0.0016, z + (this.r() - 0.5) * 0.006, ry + (this.r() - 0.5) * 0.05]);
    };
    // The study's desk (its sitter looks to starboard), the security desk, the boardroom's end, the credenza
    pile(2.22, 0.753, 11.92, HP + 0.06, 12);
    pile(2.36, 0.753, 13.02, HP - 0.1, 5);
    pile(2.34, 0.811, 6.62, HP + 0.1, 7);
    pile(0.0, 0.795, 4.42, 0.08, 9);
    pile(-2.5, 0.803, 3.62, -HP, 6);
    // One he was in the middle of, pushed across; one under it
    at.push([1.98, 0.753, 12.25, HP + 0.35], [2.0, 0.7545, 12.36, HP - 0.2]);
    const seen = at.length;
    for (let i = 0; i < 84; i++) {
      const [x, z] = this.about();
      at.push([x, 0.4 + this.r() * 1.3, z, this.r() * 6.3, this.r() * 0.9, this.r() * 0.9]);
    }
    this.kind((k) => {
      // A letter: its head, its lines, both sides of it
      for (const s of [1, -1]) {
        k.in(0, s * 0.0003, 0, s > 0 ? -HP : HP, 0, 0, () => {
          k.add('matte', 0xf4f1e8, new THREE.PlaneGeometry(0.21, 0.297));
          if (s < 0) return;
          k.add('matte', 0x2a3a66, new THREE.PlaneGeometry(0.07, 0.012), -0.05, 0.12, 0.0004);
          for (let i = 0; i < 9; i++) k.add('matte', 0x9aa0a8, new THREE.PlaneGeometry(0.16 - (i % 4 === 3 ? 0.07 : 0), 0.0045), i % 4 === 3 ? -0.035 : 0, 0.085 - i * 0.021, 0.0004);
        });
      }
    }, at, true, { stowedFrom: seen });
  }

  /** Magazines fanned out on the low tables; books, on the credenza and by the beds. */
  private reading(): void {
    const covers: PlanePrint[] = ['magA', 'magB', 'magC', 'magD'];
    covers.forEach((c, n) => {
      const at: Spot[] = [];
      for (const [x, z, a] of [[-1.24, -9.72, 0.5], [-1.2, -16.96, -2.2]] as const) {
        const t = a + n * 0.32;
        at.push([x + Math.sin(t) * 0.06, 0.4555 + n * 0.0065, z - Math.cos(t) * 0.06, -t]);
      }
      const [x, z] = this.about();
      at.push([x, 0.6, z, 1, 0.4, 0.3]);
      this.kind((k) => {
        k.box('satin', 0xe9e4d8, 0.21, 0.0055, 0.28, 0, 0, 0, 0, 0, 0, 0);
        k.box('satin', 0x8a8478, 0.004, 0.006, 0.281, -0.1035, 0, 0, 0, 0, 0, 0);
        k.print(c, 0.206, 0.276, 0, 0.0031, 0, -HP);
      }, at, true, { stowedFrom: 2 });
    });
    const books: Spot[] = [];
    const heap = (x: number, y: number, z: number, ry: number, n: number): void => {
      for (let i = 0; i < n; i++) books.push([x, y + 0.017 + i * 0.034, z, ry + (this.r() - 0.5) * 0.4]);
    };
    heap(-2.5, 0.802, 3.98, HP + 0.2, 3);
    heap(2.42, 0.752, 13.0 - 0.42, HP - 0.1, 0);
    heap(2.52, 0.5, 18.84, 0.4, 2);
    heap(2.46, 0.753, 11.72, HP, 2);
    this.kind((k) => {
      k.box('matte', 0xefe8d6, 0.152, 0.026, 0.222, 0.003, 0, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('satin', 0xffffff, 0.162, 0.0035, 0.234, 0, s * 0.0148, 0, 0, 0, 0, 0);
      k.box('satin', 0xffffff, 0.005, 0.03, 0.234, -0.08, 0, 0, 0, 0, 0, 0.002);
      for (const z of [-0.07, 0.07]) k.box('metal', A.brass, 0.0058, 0.0305, 0.004, -0.0802, 0, z, 0, 0, 0, 0);
    }, books, false, { tints: [0x7a1a1a, 0x1f3f70, 0x2a5232, 0x6a5228] });
  }

  /** A game of cards on the lounge's forward table: two hands down, the pack between them, a few chips. */
  private table(): void {
    const X = -1.05;
    const Z = -16.72;
    const at: Spot[] = [];
    for (let i = 0; i < 16; i++) at.push([X - 0.02, 0.4518 + i * 0.0006, Z, 0.3]);
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) at.push([X + 0.09 + i * 0.03, 0.4518 + i * 0.0006, Z + s * 0.17, s * 0.25 + i * 0.25]);
    const seen = at.length;
    for (let i = 0; i < 26; i++) {
      const [x, z] = this.about();
      at.push([x, 0.4 + this.r(), z, this.r() * 6, this.r(), this.r()]);
    }
    this.kind((k) => {
      k.box('satin', 0xf8f6f0, 0.062, 0.0005, 0.089, 0, 0, 0, 0, 0, 0, 0);
      k.add('satin', 0xa01820, new THREE.PlaneGeometry(0.054, 0.081), 0, 0.0004, 0, -HP);
      k.add('satin', 0xd8b060, new THREE.PlaneGeometry(0.02, 0.02), 0, 0.0005, 0, -HP, 0, HP / 2);
    }, at, true, { stowedFrom: seen });
    const chips: Spot[] = [];
    for (const [x, z, n] of [[0.1, 0.05, 5], [0.135, 0.02, 3], [0.1, -0.02, 2], [0.02, 0.24, 4], [0.03, -0.25, 6]] as const) for (let i = 0; i < n; i++) chips.push([X + x, 0.4535 + i * 0.0036, Z + z, this.r() * 3]);
    this.kind((k) => {
      k.cyl('satin', 0xffffff, 0.0165, 0.0165, 0.0034, 0, 0, 0, 0, 0, 0, 14);
      for (let i = 0; i < 6; i++) k.box('satin', 0xe8e4da, 0.003, 0.0036, 0.008, Math.cos(i * 1.047) * 0.0156, 0, Math.sin(i * 1.047) * 0.0156, 0, -i * 1.047, 0, 0);
    }, chips, false, { tints: [0xb01c22, 0x1c2a5c, 0x1c7a40, 0xb01c22, 0x202020] });
  }

  /** Cups on their saucers in the galleys, phones on the boardroom table, his men's coffee. */
  private crockery(): void {
    const cups: Spot[] = [];
    for (let i = 0; i < 3; i++) cups.push([0.72 + i * 0.19, 0.99, 29.42, 2.2 + i * 0.3]);
    for (let i = 0; i < 3; i++) cups.push([-2.3, 0.99, -25.5 + i * 0.2, 0.4 + i * 0.2]);
    cups.push([-0.3, 0.7955, -0.02, 1], [0.32, 0.7955, 3.34, 4.2]);
    this.kind((k) => {
      k.turn('satin', 0xf4f1ea, [[0, 0], [0.035, 0], [0.066, 0.01], [0.065, 0.013], [0.03, 0.005], [0, 0.005]], 0, 0, 0, 22);
      k.turn('satin', 0xf4f1ea, [[0, 0.006], [0.02, 0.006], [0.022, 0.012], [0.036, 0.034], [0.04, 0.062], [0.037, 0.062], [0.032, 0.034], [0.018, 0.016], [0, 0.015]], 0, 0, 0, 20);
      k.ring('satin', 0xf4f1ea, 0.0165, 0.0042, 0.048, 0.042, 0, 0, 0, 0, 14, 6);
      k.cyl('satin', 0x2c170c, 0.0355, 0.0355, 0.001, 0, 0.052, 0, 0, 0, 0, 16);
      k.ring('metal', A.brass, 0.0385, 0.0014, 0, 0.0622, 0, HP, 0, 0, 22, 4);
    }, cups, false);
    this.kind((k) => {
      k.box('satin', 0x17181b, 0.074, 0.009, 0.15, 0, 0.0045, 0, 0, 0, 0, 0.004);
      k.box('satin', 0x07080a, 0.067, 0.0006, 0.142, 0, 0.0092, 0, 0, 0, 0, 0);
      k.box('metal', A.gun, 0.026, 0.002, 0.026, -0.018, -0.0002, -0.052, 0, 0, 0, 0);
    }, [[-0.29, 0.791, -0.98, 0.15], [0.29, 0.791, 1.66, 3.3], [-0.29, 0.791, 3.9, -0.1], [2.2, 0.8105, 5.18, HP]], false);
  }

  /** What comes out of the lockers, off the beds, out from under everything. */
  private stow(): void {
    const somewhere = (n: number, y: number): Spot[] => Array.from({ length: n }, () => {
      const [x, z] = this.about();
      return [x, y + this.r() * 0.9, z, this.r() * 6, this.r(), this.r()] as Spot;
    });
    this.kind((k) => k.add('matte', 0xffffff, plump(0.5, 0.14, 0.34, { n: 3.2, seg: [8, 4, 6] })), [[-2.1, 0.8, 17.0], [1.9, 0.8, 21.0], ...somewhere(7, 0.4)], true, { stowedFrom: 0, tints: [0xf4f0e6, 0xf4f0e6, A.cognac, A.navy, A.cream] });
    this.kind((k) => k.add('matte', 0xf6f3ec, new THREE.BoxGeometry(0.2, 0.002, 0.2)), somewhere(14, 0.4), true, { stowedFrom: 0 });
    // The boardroom's folders, his headset, a tray
    this.kind((k) => {
      k.hose('satin', A.dark, [[-0.085, 0, 0], [-0.075, 0.075, 0], [0, 0.112, 0], [0.075, 0.075, 0], [0.085, 0, 0]], 0.0075, 20, 6);
      for (const s of [-1, 1]) {
        k.cyl('satin', A.dark, 0.036, 0.04, 0.024, s * 0.088, -0.02, 0, 0, 0, HP, 18);
        k.cyl('matte', A.cognac, 0.033, 0.033, 0.018, s * 0.07, -0.02, 0, 0, 0, HP, 18);
      }
    }, somewhere(5, 0.5), false, { stowedFrom: 0 });
    this.kind((k) => {
      k.add('metal', A.steel, cutout(boatPlan(0.26, 0.44), 0.008, 0.002, 6));
    }, somewhere(4, 0.5), false, { stowedFrom: 0 });
  }
}

const HP = Math.PI / 2;
