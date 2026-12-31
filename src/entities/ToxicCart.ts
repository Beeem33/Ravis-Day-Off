import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeCanvas } from '../environment/Level8Builder';

/**
 * ToxicCart — a mine trolley of the Calamity Company's: a steel bed on four
 * wheels, a push bar at the back, and strapped down on it seven drums of
 * whatever it is they're digging up out here. It shines through the slots in
 * them, and it's very unstable.
 *
 * Stood on its wheels at the group's origin, going toward +Z; the bar's at −Z.
 */

/** From its middle back to the bar, and how high that is. */
export const BAR = { z: -0.74, y: 1.02 };
const WHEEL = 0.15;

const paint = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0, ry = 0): THREE.BufferGeometry =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, rz = 0): THREE.BufferGeometry => paint(new THREE.BoxGeometry(w, h, d), x, y, z, rx, rz);
const bar = (r: number, l: number, x: number, y: number, z: number, rx = 0, rz = 0): THREE.BufferGeometry => paint(new THREE.CylinderGeometry(r, r, l, 10), x, y, z, rx, rz);

/** Round a drum: yellow, scuffed, a black and yellow band, the warning on it. */
function drumPicture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 256);
  const g = c.getContext('2d')!;
  g.fillStyle = '#b8901c';
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,30,12' : '225,190,90'},${Math.random() * 0.13})`;
    g.fillRect(Math.random() * 512, Math.random() * 256, 4 + Math.random() * 46, 1 + Math.random() * 5);
  }
  for (const y of [0, 224]) {
    g.save();
    g.beginPath();
    g.rect(0, y, 512, 32);
    g.clip();
    g.fillStyle = '#15130e';
    g.fillRect(0, y, 512, 32);
    g.fillStyle = '#d8a81e';
    for (let x = -40; x < 540; x += 42.67) {
      g.beginPath();
      g.moveTo(x, y + 32);
      g.lineTo(x + 32, y);
      g.lineTo(x + 53, y);
      g.lineTo(x + 21, y + 32);
      g.fill();
    }
    g.restore();
  }
  // Twice round, so there's one to be seen from anywhere
  for (const x of [128, 384]) {
    g.fillStyle = '#15130e';
    g.beginPath();
    g.moveTo(x, 58);
    g.lineTo(x + 44, 134);
    g.lineTo(x - 44, 134);
    g.fill();
    g.fillStyle = '#e8bc2e';
    g.beginPath();
    g.moveTo(x, 73);
    g.lineTo(x + 32, 128);
    g.lineTo(x - 32, 128);
    g.fill();
    g.fillStyle = '#15130e';
    g.fillRect(x - 4, 88, 8, 22);
    g.fillRect(x - 4, 114, 8, 8);
    g.textAlign = 'center';
    g.font = 'bold 26px "Courier New", monospace';
    g.fillText('EXPLOSIVE', x, 168);
    g.font = 'bold 15px "Courier New", monospace';
    g.fillText('CALAMITY COMPANY', x, 192);
  }
  // Rust run down from the rim
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 512;
    const l = 20 + Math.random() * 90;
    const f = g.createLinearGradient(0, 30, 0, 30 + l);
    f.addColorStop(0, 'rgba(74,38,14,0.4)');
    f.addColorStop(1, 'rgba(74,38,14,0)');
    g.fillStyle = f;
    g.fillRect(x, 30, 2 + Math.random() * 7, l);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class ToxicCart {
  readonly group = new THREE.Group();
  /** The cart as it was, and what's left of it. */
  readonly whole = new THREE.Group();
  readonly wreck = new THREE.Group();
  /** What a shot at it finds: a bit bigger all round than it is. */
  readonly hit: THREE.Mesh;
  private wheels: THREE.Mesh[] = [];
  private glow: THREE.MeshStandardMaterial;
  private picture = drumPicture();
  private t = 0;

  constructor() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a4f52, roughness: 0.55, metalness: 0.65 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.8, metalness: 0.2 });
    const drum = new THREE.MeshStandardMaterial({ map: this.picture, roughness: 0.5, metalness: 0.35 });
    this.glow = new THREE.MeshStandardMaterial({ color: 0x1c3a06, emissive: 0x8dff2a, emissiveIntensity: 2.4, roughness: 0.3 });
    const add = (to: THREE.Object3D, m: THREE.Material, gs: THREE.BufferGeometry[]): THREE.Mesh => {
      const mesh = new THREE.Mesh(gs.length > 1 ? mergeGeometries(gs, false)! : gs[0], m);
      to.add(mesh);
      return mesh;
    };
    // ---- The bed, its rails, the bar he pushes it by
    add(this.whole, steel, [
      box(0.84, 0.05, 1.36, 0, 0.36, 0),
      box(0.05, 0.12, 1.4, -0.42, 0.34, 0),
      box(0.05, 0.12, 1.4, 0.42, 0.34, 0),
      box(0.9, 0.12, 0.05, 0, 0.34, 0.69),
      box(0.9, 0.12, 0.05, 0, 0.34, -0.69),
      ...[-1, 1].flatMap((s) => [
        ...[-0.62, 0, 0.62].map((z) => bar(0.016, 0.4, s * 0.42, 0.58, z)),
        bar(0.018, 1.28, s * 0.42, 0.78, 0, Math.PI / 2),
        bar(0.022, 0.72, s * 0.3, 0.7, BAR.z + 0.02, 0.06)
      ]),
      bar(0.018, 0.84, 0, 0.78, 0.63, 0, Math.PI / 2),
      bar(0.022, 0.64, 0, BAR.y, BAR.z, 0, Math.PI / 2)
    ]);
    // ---- The drums, bands of it showing between their ribs
    const at: [number, number][] = [];
    for (const z of [-0.42, 0, 0.42]) for (const x of [-0.2, 0.2]) at.push([x, z]);
    add(this.whole, drum, at.map(([x, z], i) => paint(new THREE.CylinderGeometry(0.178, 0.178, 0.5, 20, 1), x, 0.64, z, 0, 0, i * 1.9)));
    add(this.whole, dark, [
      ...at.flatMap(([x, z]) => [0.392, 0.888].map((y) => paint(new THREE.CylinderGeometry(0.187, 0.187, 0.022, 20), x, y, z))),
      ...at.map(([x, z]) => paint(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 10), x + 0.07, 0.915, z)),
      // (the straps over the lot)
      ...[-0.24, 0.24].flatMap((z) => [box(0.8, 0.012, 0.05, 0, 0.905, z), box(0.012, 0.52, 0.05, -0.395, 0.65, z), box(0.012, 0.52, 0.05, 0.395, 0.65, z)]),
      // (axles and forks)
      ...[-0.46, 0.46].map((z) => bar(0.022, 0.86, 0, WHEEL, z, 0, Math.PI / 2)),
      ...[-1, 1].flatMap((s) => [-0.46, 0.46].map((z) => box(0.03, 0.2, 0.08, s * 0.34, 0.25, z)))
    ]);
    add(this.whole, this.glow, [
      ...at.flatMap(([x, z]) => [0.5, 0.78].map((y) => paint(new THREE.CylinderGeometry(0.1815, 0.1815, 0.034, 20, 1, true), x, y, z))),
      // One laid across the top, all glass: the worst of it
      paint(new THREE.CapsuleGeometry(0.11, 0.42, 6, 16), 0, 1.03, 0.02, 0, Math.PI / 2)
    ]);
    add(this.whole, steel, [
      ...[-0.24, 0, 0.24].map((x) => paint(new THREE.TorusGeometry(0.114, 0.012, 6, 20), x, 1.03, 0.02, 0, 0, Math.PI / 2)),
      ...[-1, 1].map((s) => paint(new THREE.CylinderGeometry(0.118, 0.118, 0.07, 16), s * 0.3, 1.03, 0.02, 0, Math.PI / 2))
    ]);
    // ---- Its wheels, that go round
    const wheel = mergeGeometries([
      paint(new THREE.TorusGeometry(WHEEL - 0.03, 0.03, 8, 20), 0, 0, 0, 0, 0, Math.PI / 2),
      paint(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 10), 0, 0, 0, 0, Math.PI / 2),
      ...[0, 1, 2].map((k) => paint(new THREE.BoxGeometry(0.02, (WHEEL - 0.03) * 2, 0.035), 0, 0, 0, (k * Math.PI) / 3))
    ], false)!;
    for (const x of [-0.4, 0.4])
      for (const z of [-0.46, 0.46]) {
        const w = new THREE.Mesh(wheel, dark);
        w.position.set(x, WHEEL, z);
        this.whole.add(w);
        this.wheels.push(w);
      }
    // ---- What's left: the bed blown open, burst drums, all of it black
    const burnt = new THREE.MeshStandardMaterial({ color: 0x0f0f10, roughness: 0.95, metalness: 0.2, side: THREE.DoubleSide });
    const petal = (x: number, z: number, a: number): THREE.BufferGeometry => paint(new THREE.CylinderGeometry(0.19, 0.26, 0.34, 9, 1, true, a, 3.9), x, 0.17, z, 0.5 * Math.sin(a), 0.6 * Math.cos(a));
    add(this.wreck, burnt, [
      box(0.5, 0.04, 0.8, -0.32, 0.14, 0.2, 0.3, 0.4),
      box(0.4, 0.04, 0.7, 0.4, 0.1, -0.2, -0.2, -0.5),
      bar(0.022, 1.1, 0.1, 0.32, 0.5, 1.1, 0.5),
      bar(0.018, 0.9, -0.5, 0.3, -0.3, 0.5, -0.9),
      petal(-0.7, 0.6, 1),
      petal(0.75, 0.4, 3.6),
      petal(0.25, -0.7, 5)
    ]);
    this.wreck.visible = false;
    this.group.add(this.whole, this.wreck);
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.5, 1.8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hit.position.y = 0.72;
    this.hit.userData.cart = true;
    this.group.add(this.hit);
  }

  /** Rolled `d` metres on. */
  roll(d: number): void {
    for (const w of this.wheels) w.rotation.x += d / WHEEL;
  }
  /** What's in it, seething: `k` 1 as it comes, more the nearer it is to going. */
  update(dt: number, k = 1): void {
    this.t += dt;
    this.glow.emissiveIntensity = (2.1 + 0.7 * Math.sin(this.t * 5.1) + 0.4 * Math.sin(this.t * 13)) * k;
  }
  blow(): void {
    this.whole.visible = false;
    this.wreck.visible = true;
  }
  dispose(): void {
    this.picture.dispose();
  }
}
