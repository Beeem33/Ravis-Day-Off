import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from '../core/RoundedBoxGeometry';

/**
 * WorkstationProps — the call floor's furniture at the detail the newer
 * levels are built to: a bench desk on a steel frame with its pedestal and
 * cable tray, a padded task chair, a slim monitor on its stand, a keyboard
 * with keys on it, a tower, a water cooler, a filter coffee machine, a
 * multifunction printer, a sideboard, a panelled door.
 *
 * Every prop is put together part by part and then folded into one mesh
 * per material (see Kit), so a prop costs a handful of draw calls wherever
 * it is used, baked or not. Materials are cached by look, so a floor of the
 * same desk shares them and a bake (mergeStatic) folds them further.
 */

const mats = new Map<string, THREE.Material>();

/** One standard material per look. */
export function std(color: number, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}|${JSON.stringify(extra)}`;
  let m = mats.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    mats.set(key, m);
  }
  return m;
}

export const M = {
  frame: () => std(0x34383e, 0.5, 0.6),
  steel: () => std(0x9aa0a8, 0.35, 0.8),
  black: () => std(0x17181b, 0.55),
  plastic: () => std(0x24272c, 0.6),
  midPlastic: () => std(0x3c4148, 0.6),
  edge: () => std(0x4c4a46, 0.5),
  ivory: () => std(0xdcdcd6, 0.55),
  paper: () => std(0xeeece4, 0.9)
};

/** Strip a geometry to what every part shares (position, normal, uv), non-indexed, so parts merge. */
function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(a)) n.deleteAttribute(a);
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
  return n;
}

/**
 * Parts placed in a prop's own space, folded into one mesh per material
 * when it's done.
 */
export class Kit {
  private byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private o = new THREE.Object3D();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    this.o.position.set(x, y, z);
    this.o.rotation.set(rx, ry, rz);
    this.o.scale.set(sx, sy, sz);
    this.o.updateMatrix();
    const g = plain(geo.clone()).applyMatrix4(this.o.matrix);
    let list = this.byMat.get(mat);
    if (!list) this.byMat.set(mat, (list = []));
    list.push(g);
    return this;
  }

  box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
  }

  round(w: number, h: number, d: number, r: number, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    return this.add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999), mat, x, y, z, rx, ry, rz);
  }

  cyl(rt: number, rb: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12): this {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, rx, ry, rz);
  }

  build(into = new THREE.Group()): THREE.Group {
    for (const [mat, list] of this.byMat) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, mat);
      into.add(mesh);
    }
    this.byMat.clear();
    return into;
  }
}

// ------------------------------------------------------------------ chair

/**
 * A padded task chair (sitter faces −Z, the back on +Z, as officeChair):
 * a rounded seat cushion on its pan, a curved back on a spine with a
 * lumbar roll, armrests on posts, the gas lift in its shroud and the
 * mechanism with its lever, and a five-star base on castors.
 */
export function taskChair(fabric = 0x2b3138): THREE.Group {
  const k = new Kit();
  const cloth = std(fabric, 0.95);
  const P = M.plastic();
  const B = M.black();
  k.round(0.5, 0.085, 0.48, 0.035, cloth, 0, 0.465, 0);
  k.box(0.42, 0.03, 0.4, P, 0, 0.415, 0);
  // The back: spine up out of the mechanism, the shell, its cushion, a lumbar roll
  k.box(0.07, 0.05, 0.3, P, 0, 0.43, 0.2);
  k.box(0.07, 0.34, 0.035, P, 0, 0.6, 0.33, -0.08);
  k.round(0.46, 0.54, 0.05, 0.02, P, 0, 0.85, 0.33, -0.1);
  k.round(0.44, 0.5, 0.07, 0.03, cloth, 0, 0.85, 0.3, -0.1);
  k.round(0.4, 0.12, 0.05, 0.02, cloth, 0, 0.71, 0.26, -0.1);
  // Seams down the back cushion
  for (const s of [-1, 1]) k.box(0.006, 0.42, 0.004, B, s * 0.11, 0.86, 0.264, -0.1);
  // Armrests
  for (const s of [-1, 1]) {
    k.box(0.03, 0.22, 0.05, P, s * 0.24, 0.55, 0.02);
    k.box(0.03, 0.025, 0.28, P, s * 0.24, 0.44, 0.02);
    k.round(0.065, 0.03, 0.25, 0.012, B, s * 0.24, 0.67, 0.0);
  }
  // Gas lift and mechanism
  k.cyl(0.026, 0.026, 0.16, M.steel(), 0, 0.14, 0, 0, 0, 0, 10);
  k.cyl(0.036, 0.042, 0.2, B, 0, 0.3, 0, 0, 0, 0, 12);
  k.box(0.17, 0.05, 0.19, M.frame(), 0, 0.385, 0);
  k.cyl(0.007, 0.007, 0.16, B, 0.13, 0.385, -0.04, 0, 0, Math.PI / 2 - 0.2, 6);
  k.add(new THREE.SphereGeometry(0.014, 8, 6), B, 0.205, 0.4, -0.04);
  // Five-star base
  k.cyl(0.05, 0.055, 0.05, B, 0, 0.09, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    k.box(0.045, 0.035, 0.3, B, Math.sin(a) * 0.15, 0.075, Math.cos(a) * 0.15, 0.12, a, 0);
    k.cyl(0.007, 0.007, 0.04, M.steel(), Math.sin(a) * 0.29, 0.055, Math.cos(a) * 0.29, 0, 0, 0, 6);
    k.cyl(0.024, 0.024, 0.032, B, Math.sin(a) * 0.3, 0.025, Math.cos(a) * 0.3, 0, a, Math.PI / 2, 12);
  }
  return k.build();
}

// ------------------------------------------------------------------- desk

/**
 * A bench desk on a steel frame, the sitter on −Z: a top with edge banding
 * and a cable grommet, a T-leg at each end on a foot bar with levelling
 * pads, a beam between them, a slotted modesty panel and a cable tray
 * along the back (+Z), and a pedestal of drawers on castors at +X. The
 * working surface is at `top`.
 */
export function workDesk(w = 1.9, d = 0.85, top = 0.72, wood = 0x8f7a5e): THREE.Group {
  const k = new Kit();
  const surf = std(wood, 0.62);
  const F = M.frame();
  const B = M.black();
  const E = M.edge();
  const t = 0.032;
  k.box(w, t, d, surf, 0, top - t / 2, 0);
  for (const s of [-1, 1]) {
    k.box(w + 0.004, t + 0.002, 0.006, E, 0, top - t / 2, s * (d / 2));
    k.box(0.006, t + 0.002, d, E, s * (w / 2), top - t / 2, 0);
  }
  k.cyl(0.032, 0.032, t + 0.004, B, -w / 2 + 0.2, top - t / 2, d / 2 - 0.1, 0, 0, 0, 14);
  k.cyl(0.024, 0.024, t + 0.006, std(0x0b0b0c, 0.9), -w / 2 + 0.2, top - t / 2, d / 2 - 0.1, 0, 0, 0, 12);
  const legH = top - t;
  for (const s of [-1, 1]) {
    const lx = s * (w / 2 - 0.09);
    k.box(0.07, legH - 0.04, 0.05, F, lx, 0.04 + (legH - 0.04) / 2, 0);
    k.box(0.07, 0.04, d - 0.08, F, lx, 0.02, 0);
    k.box(0.06, 0.05, d - 0.16, F, lx, legH - 0.025, 0);
    for (const z of [-1, 1]) k.cyl(0.024, 0.028, 0.012, B, lx, 0.006, z * (d / 2 - 0.07), 0, 0, 0, 10);
    // the welds where the post meets the foot and the bracket
    k.box(0.08, 0.02, 0.07, F, lx, 0.05, 0);
  }
  k.box(w - 0.24, 0.05, 0.04, F, 0, legH - 0.035, d / 2 - 0.14);
  // Modesty panel, slotted, and the cable tray hung under the back edge
  k.box(w - 0.26, 0.36, 0.014, F, 0, legH - 0.24, d / 2 - 0.07);
  for (let i = 0; i < 11; i++) k.box(0.07, 0.01, 0.004, B, -w / 2 + 0.32 + i * ((w - 0.64) / 10), legH - 0.2, d / 2 - 0.078);
  k.box(w - 0.5, 0.012, 0.11, F, 0, legH - 0.1, d / 2 - 0.2);
  k.box(w - 0.5, 0.06, 0.008, F, 0, legH - 0.07, d / 2 - 0.255);
  k.cyl(0.006, 0.006, w - 0.6, B, 0, legH - 0.085, d / 2 - 0.2, 0, 0, Math.PI / 2, 6);
  // The pedestal: carcass, three fronts, a pull each, a lock, castors
  const px = w / 2 - 0.34;
  const pd = d - 0.24;
  const pz = -0.02;
  const ph = legH - 0.1;
  const body = std(0x4b4f55, 0.55, 0.2);
  k.box(0.4, ph - 0.05, pd, body, px, 0.05 + (ph - 0.05) / 2, pz);
  const fronts = [0.13, 0.13, ph - 0.05 - 0.13 * 2 - 0.03];
  let fy = ph;
  for (const fh of fronts) {
    fy -= 0.008;
    const cy = fy - fh / 2;
    k.box(0.385, fh, 0.016, body, px, cy, pz - pd / 2 - 0.006);
    k.box(0.15, 0.016, 0.018, M.steel(), px, cy + fh / 2 - 0.035, pz - pd / 2 - 0.022);
    for (const s of [-1, 1]) k.box(0.012, 0.03, 0.012, M.steel(), px + s * 0.07, cy + fh / 2 - 0.035, pz - pd / 2 - 0.013);
    fy -= fh + 0.002;
  }
  k.cyl(0.009, 0.009, 0.02, M.steel(), px + 0.15, ph - 0.03, pz - pd / 2 - 0.012, Math.PI / 2, 0, 0, 8);
  for (const cx of [-0.15, 0.15]) for (const cz of [-1, 1]) k.cyl(0.022, 0.022, 0.02, B, px + cx, 0.026, pz + cz * (pd / 2 - 0.06), 0, 0, Math.PI / 2, 10);
  return k.build();
}

// ---------------------------------------------------------------- monitor

/**
 * A slim monitor, screen centred on the origin facing +Z: a thin bezel with
 * a chin and its buttons and power light, a housing on the back, the neck
 * down to an oval foot `stand` below the screen's centre.
 */
export function flatMonitor(face: THREE.Material, w = 0.56, h = 0.34, stand = 0.235): THREE.Group {
  const k = new Kit();
  const P = M.plastic();
  k.round(w + 0.022, h + 0.03, 0.02, 0.006, P, 0, -0.004, -0.004);
  k.box(w + 0.02, 0.026, 0.024, P, 0, -h / 2 - 0.012, -0.002);
  k.round(w * 0.7, h * 0.66, 0.04, 0.012, P, 0, 0, -0.03);
  for (let i = 0; i < 4; i++) k.box(0.012, 0.005, 0.004, M.black(), w / 2 - 0.06 - i * 0.022, -h / 2 - 0.022, 0.011);
  // the neck: a clamp onto the back, a column, the foot it stands on
  k.box(0.1, 0.1, 0.02, P, 0, -0.02, -0.055);
  k.box(0.05, stand - 0.02, 0.026, P, 0, -stand / 2 - 0.02, -0.068, 0.06);
  k.add(new THREE.CylinderGeometry(0.11, 0.115, 0.014, 22), P, 0, -stand + 0.007, -0.05, 0, 0, 0, 1, 1, 0.68);
  k.box(0.06, 0.016, 0.05, P, 0, -stand + 0.018, -0.065);
  const g = k.build();
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), face);
  screen.position.z = 0.0065;
  g.add(screen);
  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.006, 0.004), std(0x0a1a2a, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.5 }));
  led.position.set(w / 2 - 0.02, -h / 2 - 0.022, 0.0125);
  g.add(led);
  return g;
}

// --------------------------------------------------------------- keyboard

let keyTex: THREE.CanvasTexture | null = null;
function keyCaps(): THREE.CanvasTexture {
  if (keyTex) return keyTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 84;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1c1d20';
  g.fillRect(0, 0, 256, 84);
  const rows = [15, 14, 13, 12];
  const kw = 256 / 15.4;
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const x = 3 + i * kw + r * 4;
      const y = 3 + r * 15.5;
      g.fillStyle = '#36383d';
      g.fillRect(x, y, kw - 2.5, 12.5);
      g.fillStyle = '#4b4e54';
      g.fillRect(x, y, kw - 2.5, 2);
      g.fillStyle = 'rgba(210,214,220,0.55)';
      g.fillRect(x + 3, y + 4, 3, 3);
    }
  });
  g.fillStyle = '#36383d';
  g.fillRect(64, 66, 118, 14);
  g.fillStyle = '#4b4e54';
  g.fillRect(64, 66, 118, 2);
  keyTex = new THREE.CanvasTexture(c);
  keyTex.colorSpace = THREE.SRGBColorSpace;
  return keyTex;
}

/**
 * Keyboard, mouse and mat, on a desk top at y = 0, for whoever sits on −Z
 * looking +Z: a case tipped up at the far side on its feet, the space bar
 * nearest them and the number row furthest, the mouse (a squashed egg, its
 * buttons and wheel away from the hand) on a mat by their right hand, −X.
 */
export function keyboardSet(): THREE.Group {
  const k = new Kit();
  const P = M.plastic();
  k.round(0.45, 0.022, 0.155, 0.006, P, 0, 0.013, 0, -0.06);
  k.box(0.43, 0.004, 0.02, M.black(), 0, 0.018, 0.07);
  for (const s of [-1, 1]) k.box(0.03, 0.012, 0.015, M.black(), s * 0.19, 0.006, 0.065);
  // the mat, its rounded corners, and the mouse
  const mx = -0.36;
  k.round(0.23, 0.004, 0.2, 0.0019, std(0x1d2a3c, 0.95), mx, 0.002, 0.01);
  k.add(new THREE.SphereGeometry(0.032, 14, 10), P, mx, 0.013, 0.0, 0, 0, 0, 0.66, 0.42, 1);
  k.box(0.002, 0.004, 0.03, M.black(), mx, 0.026, 0.018);
  k.cyl(0.004, 0.004, 0.008, M.black(), mx, 0.027, 0.02, 0, 0, Math.PI / 2, 8);
  const g = k.build();
  // (the picture of the keys is the right way up for them: its top edge away, its left on their left, +X)
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.425, 0.135).rotateX(-Math.PI / 2).rotateY(Math.PI), std(0xffffff, 0.6, 0, { map: keyCaps() }));
  keys.rotation.x = -0.06;
  keys.position.set(0, 0.0245, 0.002);
  g.add(keys);
  return g;
}

/** A tower case, front on +X: a mesh front with a drive bay, the power button lit, ports, feet. */
export function towerCase(): THREE.Group {
  const k = new Kit();
  const shell = std(0x2b2f35, 0.45, 0.35);
  k.round(0.2, 0.43, 0.46, 0.012, shell, 0, 0.235, 0);
  k.box(0.012, 0.4, 0.42, std(0x1a1c20, 0.8), 0.101, 0.235, 0);
  for (let i = 0; i < 12; i++) k.box(0.004, 0.004, 0.36, M.black(), 0.108, 0.07 + i * 0.022, 0);
  k.box(0.006, 0.03, 0.3, std(0x3a3e45, 0.5), 0.109, 0.39, 0);
  for (let i = 0; i < 2; i++) k.box(0.006, 0.008, 0.014, M.black(), 0.109, 0.36, -0.08 + i * 0.024);
  k.cyl(0.014, 0.014, 0.006, std(0x3a3e45, 0.5), 0.109, 0.42, 0.15, 0, 0, Math.PI / 2, 14);
  for (const x of [-0.07, 0.07]) for (const z of [-0.18, 0.18]) k.cyl(0.016, 0.018, 0.022, M.black(), x, 0.011, z, 0, 0, 0, 8);
  const g = k.build();
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.003, 10), std(0x0a1a2a, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.8 }));
  lamp.rotation.z = Math.PI / 2;
  lamp.position.set(0.113, 0.42, 0.15);
  g.add(lamp);
  return g;
}

/** An office shredder, the big sort: a cabinet with a window full of shreds, a feed tray on top with a sheet going in. Faces +Z. */
export function officeShredder(): THREE.Group {
  const k = new Kit();
  const shell = std(0xc9ccce, 0.5, 0.1);
  const lid = std(0x2b2f35, 0.45, 0.2);
  k.round(0.68, 0.82, 0.52, 0.02, shell, 0, 0.47, 0);
  k.box(0.6, 0.06, 0.44, M.black(), 0, 0.035, 0);
  k.round(0.7, 0.24, 0.54, 0.03, lid, 0, 1.0, 0);
  // The mouth, the tray up behind it, a sheet half way in
  k.box(0.46, 0.012, 0.035, M.black(), 0, 1.119, 0.02);
  for (const s of [-1, 1]) k.box(0.48, 0.008, 0.006, M.steel(), 0, 1.123, 0.02 + s * 0.021);
  k.box(0.5, 0.2, 0.012, lid, 0, 1.2, -0.17, -0.35);
  const paper = std(0xf3f1ea, 0.9);
  k.box(0.21, 0.14, 0.0015, paper, -0.02, 1.185, 0.014, -0.16, 0, 0.03);
  for (let i = 0; i < 6; i++) k.box(0.13, 0.003, 0.0006, std(0x6a7078, 0.9), -0.02, 1.15 + i * 0.016, 0.0155 - i * 0.0026, -0.16, 0, 0.03);
  // The window, and what's behind it
  k.box(0.44, 0.44, 0.004, std(0x15181b, 0.3), 0, 0.5, 0.2605);
  const bits = [paper, std(0xdcd8cb, 0.9), std(0xb9c4d2, 0.9)];
  for (let i = 0; i < 90; i++) {
    const a = (i * 2.399) % 6.283;
    k.box(0.005, 0.07 + ((i * 37) % 50) / 1000, 0.002, bits[i % 3], Math.sin(i * 12.9) * 0.2, 0.3 + (((i * 61) % 100) / 100) * 0.27, 0.2635, 0, 0, a);
  }
  for (const s of [-1, 1]) {
    k.box(0.47, 0.016, 0.012, lid, 0, 0.5 + s * 0.227, 0.264);
    k.box(0.016, 0.47, 0.012, lid, s * 0.227, 0.5, 0.264);
  }
  k.box(0.1, 0.05, 0.006, M.black(), 0.24, 1.0, 0.271);
  const g = k.build();
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.004), std(0x0a2a12, 0.4, 0, { emissive: 0x38ff74, emissiveIntensity: 1.8 }));
  lamp.position.set(0.24, 1.0, 0.275);
  g.add(lamp);
  return g;
}

/** A hard drive out of a PC, flat on the floor; `broken`, it's had the hammer. */
export function hardDrive(broken = false): THREE.Group {
  const k = new Kit();
  const alloy = std(0xa9aeb2, 0.35, 0.7);
  const board = std(0x1f5a38, 0.6);
  const H = 0.026;
  k.box(0.1, 0.004, 0.146, board, 0, 0.002, 0);
  if (!broken) {
    k.round(0.1, H - 0.004, 0.146, 0.004, alloy, 0, 0.004 + (H - 0.004) / 2, 0);
    k.box(0.07, 0.0008, 0.07, std(0xf0eee6, 0.9), 0, H + 0.0002, 0.02);
    k.box(0.05, 0.001, 0.012, std(0x1d3f7a, 0.8), 0, H + 0.0006, 0.045);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl(0.003, 0.003, 0.001, M.black(), sx * 0.043, H + 0.0002, sz * 0.066, 0, 0, 0, 6);
  } else {
    // The lid stove in and sprung at one corner, the platter bent and showing
    k.box(0.1, 0.014, 0.05, alloy, 0, 0.011, 0.048, 0.05);
    k.box(0.1, 0.003, 0.1, alloy, 0.012, 0.02, -0.022, -0.16, 0.12, 0.22);
    k.cyl(0.042, 0.042, 0.002, M.steel(), -0.008, 0.014, -0.02, 0.1, 0, -0.14, 18);
    for (const [x, z, r] of [[0.075, -0.05, 0.4], [-0.08, 0.03, 1.2], [0.06, 0.1, 2.1], [-0.05, -0.1, 0.9]] as const) k.box(0.016, 0.003, 0.01, r > 1 ? board : alloy, x, 0.0016, z, 0, r, 0);
  }
  return k.build();
}

/** A cardboard archive box, lid on or (`open`) off, with the files stood up in it. */
export function archiveBox(open = false): THREE.Group {
  const k = new Kit();
  const card = std(0xb08d5c, 0.95);
  const inner = std(0x7d6238, 0.95);
  const [w, h, d] = [0.38, 0.26, 0.31];
  k.box(w, 0.006, d, inner, 0, 0.003, 0);
  for (const s of [-1, 1]) {
    k.box(w, h, 0.006, card, 0, h / 2, s * (d / 2));
    k.box(0.006, h, d, card, s * (w / 2), h / 2, 0);
    k.box(0.0066, 0.03, 0.085, std(0x2a2118, 0.95), s * (w / 2), h * 0.68, 0);
  }
  k.box(0.13, 0.07, 0.0066, std(0xefece2, 0.9), 0, h * 0.5, d / 2);
  k.box(0.09, 0.006, 0.0072, std(0x22252b, 0.9), 0, h * 0.54, d / 2);
  if (open) {
    const tabs = [0xd9c48a, 0xc9b276, 0x8fa9c4, 0xd9c48a, 0xc77f6a, 0xd9c48a, 0xa8bf8e];
    for (let i = 0; i < 11; i++) {
      const c = std(tabs[i % tabs.length], 0.9);
      k.box(0.007, 0.235, d - 0.05, c, -w / 2 + 0.045 + i * 0.028, 0.124, 0, 0, 0, (i % 3) * 0.04 - 0.04);
      k.box(0.007, 0.02, 0.06, c, -w / 2 + 0.045 + i * 0.028, 0.25, -0.08 + ((i * 5) % 4) * 0.05);
    }
  } else {
    k.round(w + 0.016, 0.05, d + 0.016, 0.004, card, 0, h - 0.018, 0);
  }
  return k.build();
}

/** A claw hammer, its handle along X with the head at the far (+X) end, its face to +Z: for a fist (Enemy.holdProp). */
export function clawHammer(): THREE.Group {
  const k = new Kit();
  const grip = std(0x1c1e22, 0.85);
  const steel = M.steel();
  k.round(0.14, 0.03, 0.034, 0.012, grip, 0.01, 0, 0);
  k.cyl(0.0095, 0.011, 0.15, steel, 0.15, 0, 0, 0, 0, Math.PI / 2, 10);
  k.box(0.034, 0.024, 0.05, steel, 0.235, 0, 0.01);
  k.cyl(0.0165, 0.0165, 0.03, steel, 0.235, 0, 0.048, Math.PI / 2, 0, 0, 14);
  for (const s of [-1, 1]) k.box(0.026, 0.007, 0.07, steel, 0.24, s * 0.009, -0.042, 0, s * 0.02, 0);
  return k.build();
}

/** A mug, its handle on +X. */
export function mug(color: number): THREE.Group {
  const k = new Kit();
  const glaze = std(color, 0.35);
  const lathe = new THREE.LatheGeometry(
    [new THREE.Vector2(0, 0), new THREE.Vector2(0.036, 0), new THREE.Vector2(0.04, 0.006), new THREE.Vector2(0.041, 0.095), new THREE.Vector2(0.037, 0.095), new THREE.Vector2(0.036, 0.012), new THREE.Vector2(0, 0.012)],
    18
  );
  k.add(lathe, glaze);
  k.add(new THREE.TorusGeometry(0.024, 0.006, 6, 12, Math.PI), glaze, 0.04, 0.05, 0, 0, 0, -Math.PI / 2);
  k.add(new THREE.CircleGeometry(0.035, 14), std(0x2a1a10, 0.2), 0, 0.075, 0, -Math.PI / 2);
  return k.build();
}

// ----------------------------------------------------------------- cooler

/**
 * A floor-standing water cooler, taps facing +Z: a rounded cabinet with its
 * recessed tap bay, hot and cold paddles, the drip tray and grille, a cup
 * dispenser on the side, and the ridged bottle upended in its collar.
 */
export function waterCoolerDetailed(): THREE.Group {
  const k = new Kit();
  const white = std(0xe2e5e8, 0.45);
  const grey = std(0x9ba1a8, 0.5);
  k.round(0.36, 0.98, 0.36, 0.03, white, 0, 0.49, 0);
  k.box(0.38, 0.05, 0.38, grey, 0, 0.025, 0);
  // the tap bay: a dark recess, the paddles, the tray and its grille
  k.box(0.26, 0.26, 0.02, std(0x2a2e33, 0.6), 0, 0.68, 0.172);
  k.box(0.26, 0.03, 0.04, white, 0, 0.82, 0.182);
  for (const [x, c] of [[-0.065, 0x2d6fb4], [0.065, 0xc0392b]] as const) {
    k.box(0.05, 0.05, 0.05, std(0xd0d4d8, 0.4), x, 0.77, 0.19);
    k.box(0.04, 0.06, 0.012, std(c, 0.4), x, 0.765, 0.22, -0.25);
    k.cyl(0.008, 0.006, 0.02, grey, x, 0.735, 0.2, 0, 0, 0, 8);
  }
  k.box(0.24, 0.02, 0.1, grey, 0, 0.56, 0.21);
  for (let i = 0; i < 7; i++) k.box(0.004, 0.006, 0.08, std(0x3c4148, 0.5), -0.09 + i * 0.03, 0.572, 0.21);
  // vents low down on the front, the label plate
  for (let i = 0; i < 6; i++) k.box(0.22, 0.008, 0.006, grey, 0, 0.12 + i * 0.03, 0.182);
  k.box(0.12, 0.04, 0.004, std(0x2d6fb4, 0.5), 0, 0.9, 0.182);
  // the collar the bottle sits in
  k.cyl(0.13, 0.16, 0.06, white, 0, 1.0, 0, 0, 0, 0, 22);
  // cup dispenser on the right-hand side, a stack of cups in it
  k.cyl(0.04, 0.04, 0.3, std(0xcfd3d7, 0.4), 0.215, 0.62, 0.05, 0, 0, 0, 14);
  k.cyl(0.036, 0.028, 0.035, std(0xf4f4ee, 0.8), 0.215, 0.455, 0.05, 0, 0, 0, 12);
  const g = k.build();
  // the bottle: ridged, its shoulder down into the collar
  const profile: THREE.Vector2[] = [new THREE.Vector2(0.035, 0)];
  profile.push(new THREE.Vector2(0.06, 0.05), new THREE.Vector2(0.15, 0.11));
  for (let i = 0; i <= 6; i++) profile.push(new THREE.Vector2(i % 2 ? 0.158 : 0.152, 0.13 + i * 0.05));
  profile.push(new THREE.Vector2(0.14, 0.47), new THREE.Vector2(0.05, 0.5), new THREE.Vector2(0, 0.5));
  const bottle = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 24),
    std(0x7fc4e8, 0.1, 0, { transparent: true, opacity: 0.62, depthWrite: false })
  );
  bottle.position.y = 0.98;
  g.add(bottle);
  return g;
}

// ----------------------------------------------------------------- coffee

/**
 * A filter coffee machine, front on +Z: the tower with its water tank and
 * lid, the filter basket, a glass jug half full on the hot plate, a
 * switch with its lamp, a second jug warming on the top plate.
 */
export function coffeeMachine(): THREE.Group {
  const k = new Kit();
  const body = std(0x1c1e21, 0.45);
  const steel = M.steel();
  k.round(0.24, 0.42, 0.24, 0.02, body, 0, 0.21, -0.04);
  k.round(0.26, 0.04, 0.32, 0.015, body, 0, 0.02, 0.0);
  k.round(0.26, 0.08, 0.32, 0.02, body, 0, 0.4, 0.0);
  k.cyl(0.08, 0.08, 0.01, steel, 0, 0.045, 0.06, 0, 0, 0, 20);
  k.add(new THREE.CylinderGeometry(0.075, 0.05, 0.07, 18, 1, true), body, 0, 0.32, 0.06);
  k.box(0.1, 0.03, 0.02, std(0x2e3135, 0.5), 0, 0.3, 0.16);
  k.box(0.03, 0.018, 0.008, std(0x7a0c08, 0.4, 0, { emissive: 0xff3a1a, emissiveIntensity: 1.2 }), 0.08, 0.09, 0.18);
  k.box(0.19, 0.15, 0.004, std(0x30343a, 0.2, 0.2), 0, 0.22, 0.081);
  const g = k.build();
  const glass = std(0xcfe2ea, 0.05, 0, { transparent: true, opacity: 0.35, depthWrite: false });
  const coffee = std(0x2a160c, 0.3);
  const jug = (x: number, y: number, z: number, fill: number): void => {
    const j = new Kit();
    j.add(new THREE.LatheGeometry([new THREE.Vector2(0.0, 0), new THREE.Vector2(0.07, 0.0), new THREE.Vector2(0.082, 0.05), new THREE.Vector2(0.07, 0.11), new THREE.Vector2(0.055, 0.14)], 20), glass);
    j.add(new THREE.CylinderGeometry(0.073, 0.07, fill, 18), coffee, 0, fill / 2 + 0.004, 0);
    j.add(new THREE.CylinderGeometry(0.06, 0.056, 0.03, 18), M.black(), 0, 0.15, 0);
    j.add(new THREE.TorusGeometry(0.04, 0.01, 6, 12, Math.PI), M.black(), 0.09, 0.08, 0, 0, 0, -Math.PI / 2);
    const m = j.build();
    m.position.set(x, y, z);
    g.add(m);
  };
  jug(0, 0.05, 0.06, 0.06);
  jug(0, 0.44, -0.02, 0.03);
  return g;
}

// ---------------------------------------------------------------- printer

/**
 * A multifunction printer on its cabinet, front on −Z (as printer()): the
 * scanner lid on top, output tray scooped into the body with paper in it,
 * a tilted touch panel, the paper drawers with their pulls and gauges, the
 * cabinet with its door and castors.
 */
export function mfp(): THREE.Group {
  const k = new Kit();
  const shell = std(0xd9dbd6, 0.5);
  const grey = std(0x8f949a, 0.5);
  const dark = std(0x2f3338, 0.55);
  // cabinet
  k.round(0.68, 0.56, 0.6, 0.015, dark, 0, 0.32, 0);
  k.box(0.6, 0.46, 0.012, std(0x3a3f46, 0.55), 0, 0.32, -0.304);
  k.box(0.012, 0.12, 0.02, M.steel(), 0.26, 0.38, -0.316);
  for (const x of [-0.28, 0.28]) for (const z of [-0.24, 0.24]) k.cyl(0.022, 0.022, 0.022, M.black(), x, 0.022, z, 0, 0, Math.PI / 2, 10);
  // body, two drawers with pulls and paper gauges
  k.round(0.74, 0.46, 0.64, 0.02, shell, 0, 0.83, 0);
  for (let i = 0; i < 2; i++) {
    const y = 0.66 + i * 0.12;
    k.box(0.7, 0.1, 0.014, shell, 0, y, -0.322);
    k.box(0.22, 0.016, 0.02, grey, 0, y + 0.02, -0.334);
    k.box(0.05, 0.02, 0.004, std(0x30343a, 0.4), 0.26, y, -0.33);
    k.box(0.68, 0.004, 0.012, grey, 0, y - 0.055, -0.328);
  }
  // the output tray, paper in it, the scanner deck and its lid
  k.box(0.56, 0.1, 0.4, std(0xb9bcb7, 0.6), -0.03, 1.0, -0.04);
  k.box(0.22, 0.016, 0.3, M.paper(), -0.04, 0.96, -0.06);
  k.round(0.74, 0.08, 0.64, 0.015, shell, 0, 1.1, 0);
  k.round(0.7, 0.035, 0.56, 0.012, std(0xe6e7e2, 0.5), 0, 1.16, 0.02);
  k.box(0.3, 0.012, 0.012, grey, 0, 1.165, -0.25);
  // the touch panel, tipped up at the front right
  k.round(0.26, 0.03, 0.14, 0.008, dark, 0.2, 1.1, -0.35, 0.45);
  const g = k.build();
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.09), std(0x08131f, 0.3, 0, { emissive: 0x3a86c8, emissiveIntensity: 0.9 }));
  scr.position.set(0.18, 1.118, -0.352);
  scr.rotation.x = -Math.PI / 2 + 0.45;
  g.add(scr);
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.012), std(0x0a2a12, 0.4, 0, { emissive: 0x35ff6a, emissiveIntensity: 1.4 }));
  lamp.position.set(0.3, 1.112, -0.36);
  lamp.rotation.x = -Math.PI / 2 + 0.45;
  g.add(lamp);
  return g;
}

// -------------------------------------------------------------- sideboard

/**
 * A low sideboard, doors on −Z: the carcass on a recessed plinth, a top
 * that overhangs, a pair of doors (or `doors` of them) with bar pulls.
 */
export function sideboard(w: number, h: number, d: number, wood = 0x8f7a5e, doors = 2): THREE.Group {
  const k = new Kit();
  const W = std(wood, 0.62);
  const E = M.edge();
  k.box(w - 0.06, 0.06, d - 0.06, M.black(), 0, 0.03, 0.01);
  k.box(w, h - 0.09, d - 0.02, W, 0, 0.06 + (h - 0.09) / 2, 0.01);
  k.box(w + 0.03, 0.03, d + 0.02, W, 0, h - 0.015, 0);
  k.box(w + 0.034, 0.032, 0.006, E, 0, h - 0.015, -d / 2 - 0.011);
  const dw = (w - 0.02) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + 0.01 + dw * (i + 0.5);
    k.box(dw - 0.008, h - 0.13, 0.016, W, x, 0.065 + (h - 0.13) / 2 + 0.01, -d / 2 - 0.004);
    const side = i % 2 === 0 ? 1 : -1;
    k.box(0.014, 0.14, 0.016, M.steel(), x + side * (dw / 2 - 0.05), h - 0.16, -d / 2 - 0.02);
  }
  return k.build();
}

// ------------------------------------------------------------------- door

/**
 * A door leaf in the plane x = 0, `w` wide along Z and `h` tall: two raised
 * panels each face, a kick plate, a lever handle and escutcheon on each
 * side at `handleZ`, three hinges at the other edge, a vision strip.
 */
export function doorLeaf(w: number, h: number, wood = 0x8f7a5e, handleZ = 1): THREE.Group {
  const k = new Kit();
  const W = std(wood, 0.6);
  const dark = std(new THREE.Color(wood).multiplyScalar(0.78).getHex(), 0.65);
  const t = 0.05;
  k.box(t, h, w, W, 0, h / 2, 0);
  const steel = M.steel();
  for (const s of [-1, 1]) {
    const fx = s * (t / 2 + 0.004);
    // raised panels, a top and a bottom
    for (const [py, ph] of [[h * 0.71, h * 0.42], [h * 0.25, h * 0.34]] as const) {
      k.box(0.008, ph, w - 0.24, dark, fx, py, 0);
      k.box(0.01, ph - 0.05, w - 0.3, W, fx + s * 0.002, py, 0);
    }
    k.box(0.004, 0.22, w - 0.04, steel, s * (t / 2 + 0.002), 0.12, 0);
    // the lever and its rose
    const hz = handleZ * (w / 2 - 0.08);
    k.round(0.012, 0.16, 0.05, 0.005, steel, s * (t / 2 + 0.006), 1.02, hz);
    k.cyl(0.009, 0.009, 0.05, steel, s * (t / 2 + 0.03), 1.05, hz, 0, 0, Math.PI / 2, 8);
    k.cyl(0.009, 0.009, 0.12, steel, s * (t / 2 + 0.055), 1.05, hz - handleZ * 0.05, Math.PI / 2, 0, 0, 8);
  }
  for (const y of [0.25, h / 2 + 0.1, h - 0.25]) k.cyl(0.011, 0.011, 0.1, steel, 0, y, -handleZ * (w / 2 + 0.006), 0, 0, 0, 8);
  return k.build();
}
