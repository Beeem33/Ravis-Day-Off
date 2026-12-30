import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit, M, std } from './WorkstationProps';
import { canPieces, type DrinkKind } from './DrinkCans';
import { Tumble, type Tumbler } from '../fx/Tumble';

/**
 * SodaMachine — a Frenzy Cola machine with real cans on its shelves, behind a
 * real glass door: it can be kicked, it can go wrong, the door can come open
 * and everything in it can come out on the floor. Front +Z; stood at its own
 * origin, on the floor.
 */
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const W = 1.06;
const H = 1.96;
const D = 0.78;
/** Where its front is, from its middle. */
export const SODA_FRONT = D / 2;
const ROWS = [0.53, 0.8, 1.07, 1.34, 1.61];
const COLS = 6;
const GLOW = 5;

function lettering(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const red = (g: CanvasRenderingContext2D, w: number, h: number): void => {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#8d0c13');
  bg.addColorStop(0.5, '#d61f28');
  bg.addColorStop(1, '#7d0a10');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
};

/** The can as it's drawn here: the label and the metal, each one piece, with no more sides to it than show. */
function canGeometry(kind: DrinkKind): { label: THREE.BufferGeometry; metal: THREE.BufferGeometry; mats: [THREE.Material, THREE.Material] } {
  const R = 0.033;
  const P = (x: number, y: number): THREE.Vector2 => new THREE.Vector2(x, y);
  const wall = new THREE.CylinderGeometry(R, R, 0.095, 14, 1, true);
  wall.rotateY(-Math.PI / 2);
  wall.translate(0, 0.0585 - 0.061, 0);
  const top = new THREE.LatheGeometry([P(R, 0.106), P(R * 0.9, 0.1155), P(R * 0.81, 0.1195), P(R * 0.83, 0.1222), P(R * 0.75, 0.1195), P(0, 0.1188)], 14);
  const base = new THREE.LatheGeometry([P(0, 0.006), P(R * 0.7, 0.0005), P(R * 0.88, 0.0012), P(R, 0.011)], 14);
  const metal = mergeGeometries([top, base], false)!;
  metal.translate(0, -0.061, 0);
  const parts = canPieces(kind);
  return { label: wall, metal, mats: [parts[0].material, parts[1].material] };
}

export class SodaMachine {
  readonly group = new THREE.Group();
  /** The cans, in the world (not the machine's own). */
  readonly cans = new THREE.Group();
  readonly tumble = new Tumble();
  /** 0 dead .. 1 as it should be .. over that, too much going through it. */
  power = 1;
  readonly light: THREE.PointLight;
  private readonly door = new THREE.Group();
  private readonly pane: THREE.Mesh;
  private readonly broken: THREE.Mesh;
  private readonly sign: THREE.MeshStandardMaterial;
  private readonly inner: THREE.MeshStandardMaterial;
  private readonly shown: { mesh: THREE.InstancedMesh; ids: number[] }[] = [];
  private readonly slots: { b: Tumbler; kind: DrinkKind; go: number; v: THREE.Vector3; w: THREE.Vector3 }[] = [];
  private rock = 0;
  private rockV = 0;
  private open = 0;
  private openV = 0;
  private burstT = -1;
  private dirty = true;
  private readonly at: THREE.Vector3;

  constructor(at: THREE.Vector3) {
    this.at = at.clone();
    this.group.position.copy(at);
    const enamel = std(0xa8161c, 0.34, 0.15);
    const dark = std(0x15171a, 0.6, 0.2);
    const chrome = std(0xb9bec4, 0.25, 0.85);
    this.inner = new THREE.MeshStandardMaterial({ color: 0xcfd8de, emissive: 0xbcd4e6, emissiveIntensity: 0.55, roughness: 0.6 });
    // ---- The cabinet, open at the front
    const k = new Kit();
    k.box(W, H, 0.03, dark, 0, H / 2, -D / 2 + 0.015);
    for (const s of [-1, 1]) k.box(0.04, H, D, enamel, s * (W / 2 - 0.02), H / 2, 0);
    k.box(W - 0.08, 0.05, D, enamel, 0, H - 0.025, 0);
    k.box(W - 0.08, 0.42, D, enamel, 0, 0.24, 0);
    k.box(W - 0.1, 0.05, D - 0.08, dark, 0, 0.025, 0);
    // Where they're meant to come out
    k.box(0.62, 0.2, 0.012, dark, -0.13, 0.25, D / 2 + 0.002);
    k.box(0.66, 0.02, 0.05, chrome, -0.13, 0.36, D / 2 + 0.02);
    for (const s of [-1, 1]) k.box(0.02, 0.22, 0.03, chrome, -0.13 + s * 0.32, 0.25, D / 2 + 0.01);
    // Inside: the liner, a wire shelf to each row with its strip
    k.box(W - 0.08, H - 0.52, 0.01, this.inner, 0, H / 2 + 0.2, -D / 2 + 0.036);
    for (const s of [-1, 1]) k.box(0.008, H - 0.52, D - 0.1, this.inner, s * (W / 2 - 0.045), H / 2 + 0.2, 0);
    for (const y of ROWS) {
      k.box(W - 0.09, 0.012, D - 0.14, chrome, 0, y - 0.007, -0.03);
      k.box(W - 0.09, 0.034, 0.008, std(0xe9e4da, 0.6), 0, y - 0.012, D / 2 - 0.1);
    }
    this.group.add(k.build());
    // ---- Its sides, and what's written up them
    const side = lettering(384, 960, (g) => {
      red(g, 384, 960);
      g.fillStyle = '#f7f3ef';
      g.beginPath();
      g.moveTo(0, 640);
      g.bezierCurveTo(140, 520, 230, 800, 384, 660);
      g.lineTo(384, 760);
      g.bezierCurveTo(230, 900, 140, 620, 0, 740);
      g.fill();
      g.translate(192, 330);
      g.rotate(-Math.PI / 2);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'italic 900 150px "Arial Black", Arial, sans-serif';
      g.lineWidth = 14;
      g.strokeStyle = '#4a0408';
      g.strokeText('FRENZY', 0, 0, 600);
      g.fillStyle = '#fff';
      g.fillText('FRENZY', 0, 0, 600);
    });
    const sideMat = new THREE.MeshStandardMaterial({ map: side, roughness: 0.4 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.06, H - 0.1), sideMat);
      p.position.set(s * (W / 2 + 0.002), H / 2 + 0.02, 0);
      p.rotation.y = (s * Math.PI) / 2;
      this.group.add(p);
    }
    // ---- The door: hung on its left side
    this.door.position.set(-W / 2, 0, D / 2);
    const d = new Kit();
    const mid = W / 2;
    const y0 = 0.46;
    const y1 = H;
    for (const x of [0.025, W - 0.025]) d.box(0.05, y1 - y0, 0.045, enamel, x, (y0 + y1) / 2, 0.022);
    d.box(W, 0.05, 0.045, enamel, mid, y0 + 0.025, 0.022);
    d.box(W, 0.03, 0.045, enamel, mid, y1 - 0.015, 0.022);
    d.box(W - 0.06, 0.03, 0.04, chrome, mid, 1.755, 0.022);
    // The panel with the buttons on it
    d.box(0.22, 1.28, 0.04, dark, W - 0.15, 1.11, 0.024);
    for (let i = 0; i < 6; i++) d.round(0.15, 0.05, 0.016, 0.008, std(i % 2 ? 0x2c8fb0 : 0xc4252d, 0.4), W - 0.15, 1.52 - i * 0.075, 0.05);
    d.box(0.02, 0.07, 0.014, chrome, W - 0.1, 0.95, 0.05);
    d.box(0.1, 0.05, 0.014, chrome, W - 0.17, 0.95, 0.05);
    d.box(0.13, 0.06, 0.02, M.black(), W - 0.15, 0.72, 0.05);
    this.door.add(d.build());
    const read = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), new THREE.MeshBasicMaterial({ map: lettering(160, 50, (g) => {
      g.fillStyle = '#16060a';
      g.fillRect(0, 0, 160, 50);
      g.fillStyle = '#ff5a48';
      g.font = 'bold 26px monospace';
      g.textAlign = 'center';
      g.fillText('SOLD OUT', 80, 34, 150);
    }) }));
    read.position.set(W - 0.15, 1.62, 0.046);
    this.door.add(read);
    const banner = lettering(1024, 176, (g) => {
      red(g, 1024, 176);
      g.fillStyle = '#f7f3ef';
      g.beginPath();
      g.moveTo(0, 150);
      g.bezierCurveTo(300, 90, 640, 200, 1024, 120);
      g.lineTo(1024, 142);
      g.bezierCurveTo(640, 220, 300, 112, 0, 170);
      g.fill();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'italic 900 118px "Arial Black", Arial, sans-serif';
      g.lineWidth = 14;
      g.strokeStyle = '#4a0408';
      g.strokeText('FRENZY COLA', 512, 78, 960);
      g.fillStyle = '#fff';
      g.fillText('FRENZY COLA', 512, 78, 960);
    });
    this.sign = new THREE.MeshStandardMaterial({ map: banner, emissiveMap: banner, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.07, 0.175), this.sign);
    sg.position.set(mid, 1.858, 0.034);
    this.door.add(sg);
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfd6e6, transparent: true, opacity: 0.13, roughness: 0.05, metalness: 0.1, depthWrite: false });
    this.pane = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.24), glass);
    this.pane.position.set(0.43, 1.125, 0.02);
    this.door.add(this.pane);
    // What's left in the frame when it's gone
    const jag: number[] = [];
    let s = 11;
    const rnd = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
    const edge = (x0: number, y0_: number, x1: number, y1_: number, ix: number, iy: number): void => {
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = i / n;
        const b = (i + 1) / n;
        const l = 0.03 + rnd() * rnd() * 0.16;
        const m = (a + b) / 2 + (rnd() - 0.5) * 0.08;
        jag.push(x0 + (x1 - x0) * a, y0_ + (y1_ - y0_) * a, 0.02, x0 + (x1 - x0) * b, y0_ + (y1_ - y0_) * b, 0.02, x0 + (x1 - x0) * m + ix * l, y0_ + (y1_ - y0_) * m + iy * l, 0.02);
      }
    };
    edge(0.05, 0.51, 0.81, 0.51, 0, 1);
    edge(0.05, 1.74, 0.81, 1.74, 0, -1);
    edge(0.05, 0.51, 0.05, 1.74, 1, 0);
    edge(0.81, 0.51, 0.81, 1.74, -1, 0);
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.Float32BufferAttribute(jag, 3));
    jg.computeVertexNormals();
    this.broken = new THREE.Mesh(jg, new THREE.MeshStandardMaterial({ color: 0xd3e6f0, transparent: true, opacity: 0.4, roughness: 0.08, side: THREE.DoubleSide, depthWrite: false }));
    this.broken.visible = false;
    this.door.add(this.broken);
    this.group.add(this.door);
    this.light = new THREE.PointLight(0xffd8cc, GLOW, 10, 1.35);
    this.light.position.set(at.x, 1.35, at.z + D / 2 + 0.55);
    // ---- What's in it
    for (const kind of ['frenzy', 'amped'] as const) {
      const ids: number[] = [];
      ROWS.forEach((y, r) => {
        if ((r === 1 || r === 3 ? 'amped' : 'frenzy') !== kind) return;
        for (let i = 0; i < COLS; i++)
          for (const z of [0.2, 0.08]) {
            const b = this.tumble.can(V(at.x - 0.4 + i * 0.118, y + 0.061, at.z + z));
            b.q.setFromAxisAngle(V(0, 1, 0), (rnd() - 0.5) * 0.7);
            ids.push(this.slots.length);
            // Lowest first, and what's behind after what's in front of it
            this.slots.push({ b, kind, go: 0.05 + r * 0.17 + rnd() * 0.75 + (z < 0.1 ? 0.5 : 0), v: V((rnd() - 0.35) * 0.7, 0.1 + rnd() * 0.9, 0.9 + rnd() * 1.7), w: V((rnd() - 0.2) * 14, (rnd() - 0.5) * 6, (rnd() - 0.5) * 12) });
          }
      });
      const G = canGeometry(kind);
      for (const [geo, mat] of [[G.label, G.mats[0]], [G.metal, G.mats[1]]] as const) {
        const im = new THREE.InstancedMesh(geo, mat, ids.length);
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.cans.add(im);
        this.shown.push({ mesh: im, ids });
      }
    }
    // (it's out with the first of them)
    const one = this.slots.find((s) => s.kind === 'frenzy' && s.b.p.y > 1 && s.b.p.z > at.z + 0.15)!;
    one.go = 0.04;
    one.v.set(0.5, 0.5, 2.6);
    this.pick = one.b;
    this.draw();
  }

  /** The can somebody'll want: one of the reds, out of the front of the middle row. */
  readonly pick: Tumbler;

  kick(k = 1): void {
    this.rockV += 1.1 * k;
  }

  /** The door goes, and everything behind it. */
  burst(): void {
    if (this.burstT >= 0) return;
    this.burstT = 0;
    this.pane.visible = false;
    this.broken.visible = true;
    this.openV = 7.5;
    this.rockV += 2.2;
    this.tumble.boxes.push(
      new THREE.Box3(V(this.at.x - W / 2, 0, this.at.z - D / 2), V(this.at.x + W / 2, H, this.at.z + D / 2)),
      // (the door, stood open)
      new THREE.Box3(V(this.at.x - W / 2 - 0.02, 0.44, this.at.z + D / 2), V(this.at.x - W / 2 + 0.24, H, this.at.z + D / 2 + W))
    );
  }
  get out(): boolean {
    return this.burstT > 0;
  }

  update(dt: number): void {
    // Rocked back on its heels, and down
    this.rockV += (-this.rock * 170 - this.rockV * 7) * dt;
    this.rock += this.rockV * dt;
    this.group.rotation.x = -this.rock * 0.32;
    if (this.burstT >= 0) {
      const was = this.burstT;
      this.burstT += dt;
      for (const s of this.slots) {
        if (!s.b.off || s.go < was || s.go >= this.burstT) continue;
        s.b.outAt = this.at.z + D / 2 + 0.03;
        this.tumble.let(s.b, s.v, s.w);
      }
      // As far as its stay lets it, back off that, and hanging there
      if (this.open < 1.32 || Math.abs(this.openV) > 0.02) {
        this.openV *= Math.exp(-dt * 1.1);
        this.open += this.openV * dt;
        if (this.open > 1.4) {
          this.open = 1.4;
          this.openV *= -0.3;
        }
        this.door.rotation.set(0, -this.open, -0.035 * Math.min(1, this.open));
      }
    }
    const p = this.power;
    this.sign.emissiveIntensity = 0.9 * p;
    this.inner.emissiveIntensity = 0.55 * p;
    this.light.intensity = GLOW * p;
    this.tumble.update(dt);
    if (this.tumble.moving) this.dirty = true;
    if (this.dirty) this.draw();
  }

  /** One of them's been taken (or put back down). */
  redraw(): void {
    this.dirty = true;
  }
  /** Not drawn here: it's in somebody's hand. */
  readonly held = new Set<Tumbler>();

  private draw(): void {
    this.dirty = false;
    const m = new THREE.Matrix4();
    const one = V(1, 1, 1);
    for (const { mesh, ids } of this.shown) {
      ids.forEach((id, i) => {
        const b = this.slots[id].b;
        if (this.held.has(b)) m.makeScale(0, 0, 0);
        else m.compose(b.p, b.q, one);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
