import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Kit, M, flatMonitor, keyboardSet, std } from './WorkstationProps';

/**
 * OfficeModels — the furniture every office floor in the game is full of
 * (OfficeProps hands these out under its old names, same sizes, same
 * origins, same way round): chairs, cabinets, desks, phones, the kitchen's
 * and the washrooms' fittings. Each is folded into one mesh per material.
 */

/** A padded panel, `bow` metres of curve in it: the edges come forward (−Z) of the middle, like a chair's back. */
function bent(w: number, h: number, t: number, r: number, bow: number, arch = 0): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, t, 3, r);
  // (more columns than a rounded box has across its flats, or it can't bend)
  const flat = new THREE.BoxGeometry(w - 0.002, h - r * 1.6, t * 0.94, 10, 6, 1);
  const p = flat.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2);
    const y = p.getY(i) / (h / 2);
    // Thinner to its edges, so it reads as stuffed
    const round = Math.sqrt(Math.max(0, 1 - Math.max(Math.abs(x) ** 6, Math.abs(y) ** 6)));
    p.setZ(i, p.getZ(i) * (0.45 + 0.55 * round) - bow * x * x + arch * (1 - y * y));
    p.setX(i, p.getX(i) * (1 - 0.05 * y * y));
    p.setY(i, p.getY(i) * (1 - 0.05 * x * x) * 1.06);
  }
  flat.computeVertexNormals();
  g.dispose();
  return flat;
}

const wood = (c = 0x7d6a52): THREE.MeshStandardMaterial => std(c, 0.62);

/** A chair for a desk: see OfficeProps.officeChair. The sitter faces −Z. */
export function chairModel(seatH: number, fabric: THREE.Material): THREE.Group {
  const k = new Kit();
  const P = M.plastic();
  const B = M.black();
  const S = seatH;
  // Seat: a cushion with a waterfall front edge, on its pan, and the piping round it
  k.round(0.47, 0.075, 0.4, 0.034, fabric, 0, S - 0.038, 0.02);
  k.add(new THREE.CylinderGeometry(0.036, 0.036, 0.45, 14), fabric, 0, S - 0.043, -0.185, 0, 0, Math.PI / 2);
  k.round(0.43, 0.026, 0.4, 0.012, P, 0, S - 0.084, 0.01);
  for (const s of [-1, 1]) k.box(0.005, 0.004, 0.36, B, s * 0.13, S + 0.0005, 0.02);
  // Back: curved round him, on a shell, its spine bent up out of the mechanism
  k.add(bent(0.45, 0.48, 0.062, 0.02, 0.05, 0.012), fabric, 0, S + 0.3, 0.225, -0.13);
  k.add(bent(0.43, 0.46, 0.022, 0.008, 0.045, 0.012), P, 0, S + 0.3, 0.262, -0.13);
  k.box(0.065, 0.3, 0.022, P, 0, S + 0.12, 0.262, -0.1);
  k.box(0.065, 0.025, 0.2, P, 0, S - 0.09, 0.19, 0.12);
  k.box(0.3, 0.03, 0.02, P, 0, S + 0.2, 0.268, -0.13);
  // Armrests: a loop up from under the seat, the pad on top
  for (const s of [-1, 1]) {
    k.box(0.09, 0.02, 0.04, P, s * 0.225, S - 0.086, 0.04);
    k.box(0.02, 0.23, 0.045, P, s * 0.262, S + 0.02, 0.04, 0, 0, s * -0.05);
    k.round(0.062, 0.028, 0.25, 0.012, B, s * 0.262, S + 0.148, 0.01);
  }
  // Mechanism, its lever, the gas lift in its shroud
  k.box(0.16, 0.045, 0.18, M.frame(), 0, S - 0.115, 0.02);
  k.cyl(0.006, 0.006, 0.15, B, 0.14, S - 0.11, -0.03, 0, 0, Math.PI / 2 - 0.2, 6);
  k.round(0.05, 0.016, 0.026, 0.006, B, 0.215, S - 0.094, -0.03);
  const lift = S - 0.14;
  k.cyl(0.019, 0.019, lift, M.steel(), 0, lift / 2 + 0.05, 0, 0, 0, 0, 10);
  k.cyl(0.028, 0.034, lift * 0.55, B, 0, lift * 0.36 + 0.06, 0, 0, 0, 0, 12);
  // Five arms tapering out to twin-wheel castors
  k.cyl(0.05, 0.056, 0.05, P, 0, 0.082, 0, 0, 0, 0, 14);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    k.add(new THREE.CylinderGeometry(0.016, 0.03, 0.26, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2 + 0.08).rotateY(a), P, x * 0.14, 0.07, z * 0.14);
    k.cyl(0.006, 0.006, 0.03, M.steel(), x * 0.262, 0.052, z * 0.262, 0, 0, 0, 6);
    for (const s of [-1, 1]) k.cyl(0.023, 0.023, 0.012, B, x * 0.262 + z * s * 0.011, 0.024, z * 0.262 - x * s * 0.011, 0, a, Math.PI / 2, 10);
  }
  return k.build();
}

/** Lateral cabinet, its drawers on −X: see OfficeProps.fileCabinet. Wide ones are two banks side by side. */
export function cabinetModel(w: number, h: number, d: number, drawers: number): THREE.Group {
  const k = new Kit();
  const shell = std(0x3f444b, 0.5, 0.35);
  const face = std(0x4a5058, 0.45, 0.35);
  const dark = std(0x17191c, 0.8);
  const steel = M.steel();
  k.box(w - 0.05, 0.06, d - 0.05, dark, 0.01, 0.03, 0);
  k.box(w, h - 0.06, d, shell, 0, 0.06 + (h - 0.06) / 2, 0);
  k.round(w + 0.03, 0.026, d + 0.03, 0.008, std(0x33383e, 0.45, 0.35), 0, h + 0.008, 0);
  // Side panels pressed in, with a seam up the back edge
  for (const s of [-1, 1]) {
    k.box(w - 0.12, h - 0.24, 0.006, face, 0, h / 2 + 0.02, s * (d / 2 + 0.001));
    k.box(0.006, h - 0.08, 0.004, dark, w / 2 - 0.03, h / 2 + 0.02, s * (d / 2 + 0.001));
  }
  const banks = d > 1.45 ? 2 : 1;
  const bw = (d - 0.05) / banks;
  const gap = 0.012;
  const dh = (h - 0.11) / drawers - gap;
  const x = -w / 2;
  for (let b = 0; b < banks; b++) {
    const z = -d / 2 + 0.025 + bw * (b + 0.5);
    k.box(0.004, h - 0.1, bw - 0.004, dark, x - 0.001, 0.075 + (h - 0.1) / 2, z);
    for (let i = 0; i < drawers; i++) {
      const y = 0.08 + dh / 2 + i * (dh + gap);
      k.round(0.022, dh, bw - 0.014, 0.006, face, x - 0.009, y, z);
      // The pull: a scoop pressed into the top of the front, a bright lip along it
      k.box(0.003, 0.034, bw * 0.42, dark, x - 0.0205, y + dh * 0.27, z);
      k.round(0.016, 0.012, bw * 0.42, 0.004, steel, x - 0.026, y + dh * 0.27 + 0.019, z);
      for (const s of [-1, 1]) k.box(0.01, 0.034, 0.008, steel, x - 0.023, y + dh * 0.27, z + s * bw * 0.21);
      // Label holder with its card, nearer the top one than the others are
      k.box(0.004, 0.046, 0.13, steel, x - 0.0215, y - dh * 0.2, z);
      k.box(0.004, 0.034, 0.114, std(0xe7e2d0, 0.9), x - 0.0235, y - dh * 0.2, z);
      k.box(0.004, 0.004, 0.07, std(0x3a3f46, 0.9), x - 0.0255, y - dh * 0.2 + 0.006, z - 0.012);
      k.box(0.004, 0.003, 0.05, std(0x3a3f46, 0.9), x - 0.0255, y - dh * 0.2 - 0.006, z - 0.022);
    }
    // The lock, top corner
    k.cyl(0.011, 0.011, 0.01, steel, x - 0.022, h - 0.07, z + bw / 2 - 0.05, 0, 0, Math.PI / 2, 12);
    k.box(0.004, 0.012, 0.003, dark, x - 0.028, h - 0.07, z + bw / 2 - 0.05);
  }
  return k.build();
}

/** A pedestal's drawers facing +Z: fronts, pulls, a lock. */
function drawers(k: Kit, x: number, z: number, w: number, base: number, top: number, n: number, mat: THREE.Material): void {
  const H = top - base;
  // The bottom one's a filing drawer: twice the others
  const unit = H / (n + 1);
  let y = top;
  for (let i = 0; i < n; i++) {
    const h = i === n - 1 ? unit * 2 : unit;
    k.box(w - 0.004, h - 0.004, 0.004, M.black(), x, y - h / 2, z + 0.001);
    k.round(w - 0.014, h - 0.012, 0.018, 0.004, mat, x, y - h / 2, z + 0.01);
    k.cyl(0.006, 0.006, w * 0.42, M.steel(), x, y - 0.045, z + 0.042, 0, 0, Math.PI / 2, 8);
    for (const s of [-1, 1]) k.cyl(0.005, 0.005, 0.028, M.steel(), x + s * w * 0.17, y - 0.045, z + 0.03, Math.PI / 2, 0, 0, 8);
    y -= h;
  }
  k.cyl(0.008, 0.008, 0.008, M.steel(), x + w / 2 - 0.045, top - 0.03, z + 0.02, Math.PI / 2, 0, 0, 10);
}

/** A steel desk leg: a square tube with a cap and a levelling foot. */
function leg(k: Kit, x: number, z: number, h: number): void {
  k.box(0.048, h - 0.02, 0.048, M.frame(), x, 0.02 + (h - 0.02) / 2, z);
  k.box(0.07, 0.012, 0.07, M.frame(), x, h - 0.006, z);
  k.cyl(0.02, 0.026, 0.02, M.black(), x, 0.01, z, 0, 0, 0, 10);
}

/** A desk top: the board, its edge banding, a cable grommet at the back (−Z). */
function board(k: Kit, x: number, z: number, w: number, d: number, top: number, grommet: number | null): void {
  const t = 0.036;
  const y = top - t / 2;
  k.box(w, t, d, wood(), x, y, z);
  for (const s of [-1, 1]) {
    k.box(w + 0.003, t + 0.002, 0.005, std(0x54473a, 0.55), x, y, z + s * (d / 2));
    k.box(0.005, t + 0.002, d + 0.003, std(0x54473a, 0.55), x + s * (w / 2), y, z);
  }
  if (grommet === null) return;
  k.cyl(0.032, 0.032, 0.004, M.black(), grommet, top + 0.001, z - d / 2 + 0.09, 0, 0, 0, 16);
  k.cyl(0.021, 0.021, 0.002, std(0x050506, 0.9), grommet, top + 0.004, z - d / 2 + 0.09, 0, 0, 0, 14);
}

/** See OfficeProps.officeDesk: `w` wide, `d` deep, its top at `top`, drawers on +X facing the sitter on +Z. */
export function deskModel(w: number, d = 0.75, top = 0.745): THREE.Group {
  const k = new Kit();
  const dark = wood(0x6b5a45);
  const hh = top - 0.036;
  const e = d / 2 - 0.045;
  board(k, 0, 0, w, d, top, -w / 2 + 0.24);
  k.box(w - 0.14, 0.42, 0.018, dark, 0, top - 0.255, -e);
  for (let i = 0; i < 9; i++) k.box(0.05, 0.008, 0.003, M.black(), -w / 2 + 0.24 + (i * (w - 0.48)) / 8, top - 0.125, -e - 0.01);
  const px = w / 2 - 0.26;
  k.box(0.4, hh - 0.05, d - 0.15, wood(), px, 0.05 + (hh - 0.05) / 2, 0);
  k.box(0.37, 0.05, d - 0.19, M.black(), px, 0.025, 0);
  drawers(k, px, d / 2 - 0.075, 0.4, 0.055, hh - 0.014, 3, wood(0x84705a));
  for (const z of [-e + 0.03, e - 0.03]) leg(k, -w / 2 + 0.08, z, hh);
  k.box(0.03, 0.03, d - 0.19, M.frame(), -w / 2 + 0.08, 0.1, 0);
  k.box(w - 0.56, 0.035, 0.03, M.frame(), -0.16, hh - 0.019, e - 0.03);
  // The cable tray under the back edge, with its cables down to the floor
  k.box(w - 0.7, 0.01, 0.1, M.frame(), -0.1, top - 0.125, -e + 0.07);
  k.cyl(0.005, 0.005, 0.6, M.black(), -w / 2 + 0.24, 0.33, -e + 0.03, 0.05, 0, 0.03, 6);
  return k.build();
}

/** See OfficeProps.deskWithReturn. */
export function returnDeskModel(w: number, retLen: number, side: 1 | -1): THREE.Group {
  const k = new Kit();
  const dark = wood(0x6b5a45);
  const D = 0.85;
  board(k, 0, 0, w, D, 0.76, -side * (w / 2 - 0.7));
  k.box(w - 0.14, 0.46, 0.018, dark, 0, 0.5, -D / 2 + 0.05);
  for (let i = 0; i < 11; i++) k.box(0.05, 0.008, 0.003, M.black(), -w / 2 + 0.24 + (i * (w - 0.48)) / 10, 0.64, -D / 2 + 0.04);
  const rx = side * (w / 2 - D / 2);
  const rz = D / 2 + retLen / 2 - 0.02;
  board(k, rx, rz, D, retLen, 0.7605, null);
  k.box(0.018, 0.46, retLen - 0.1, dark, rx + side * (D / 2 - 0.05), 0.5, rz);
  const px = -side * (w / 2 - 0.24);
  k.box(0.42, 0.655, D - 0.12, wood(), px, 0.382, 0);
  k.box(0.39, 0.055, D - 0.16, M.black(), px, 0.027, 0);
  drawers(k, px, D / 2 - 0.06, 0.42, 0.06, 0.705, 3, wood(0x84705a));
  for (const [x, z] of [[side * (w / 2 - 0.07), -D / 2 + 0.08], [rx + side * (D / 2 - 0.07), D / 2 + retLen - 0.12], [rx - side * (D / 2 - 0.07), D / 2 + retLen - 0.12]] as const) leg(k, x, z, 0.724);
  k.box(w - 0.6, 0.035, 0.03, M.frame(), side * 0.2, 0.7, 0.25);
  // A knee-hole shelf under the return, a couple of box files on it
  k.box(D - 0.16, 0.018, retLen * 0.5, wood(), rx, 0.34, rz + retLen * 0.18);
  for (const [i, c] of [0x2f4a7a, 0x7a2f2f, 0x2f6a4a].entries()) {
    k.box(0.26, 0.3, 0.075, std(c, 0.8), rx, 0.5, rz + 0.02 + i * 0.09);
    k.box(0.004, 0.09, 0.05, M.paper(), rx - side * 0.131, 0.53, rz + 0.02 + i * 0.09);
  }
  return k.build();
}

let dead: THREE.MeshStandardMaterial | null = null;
/** A monitor that's off, its keyboard and mouse in front: see OfficeProps.deskMonitor (faces +Z). */
export function monitorModel(): THREE.Group {
  const g = new THREE.Group();
  dead ??= std(0x10141a, 0.16, 0.45);
  const m = flatMonitor(dead, 0.5, 0.3, 0.33);
  m.position.y = 0.33;
  g.add(m);
  const kb = keyboardSet(-1);
  kb.rotation.y = Math.PI;
  kb.position.z = 0.28;
  g.add(kb);
  return g;
}

/** Desk phone, facing +Z: display, keys, a handset on its cradle and the cord curling back round to the base. */
export function phoneModel(): THREE.Group {
  const k = new Kit();
  const P = M.plastic();
  const H = std(0x33373d, 0.5);
  const key = std(0xb9bec4, 0.6);
  const tip = 0.14;
  k.round(0.2, 0.034, 0.22, 0.01, P, 0, 0.026, 0, tip);
  k.box(0.17, 0.014, 0.03, M.black(), 0, 0.007, 0.08);
  k.box(0.17, 0.03, 0.02, M.black(), 0, 0.015, -0.09);
  // The face of it: a display, the twelve keys, a row of line buttons
  const up = (z: number): number => 0.044 - z * Math.tan(tip);
  k.box(0.1, 0.006, 0.04, std(0x8fa79a, 0.25), 0.036, up(-0.066) + 0.002, -0.066, tip);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) k.add(new THREE.CylinderGeometry(0.0125, 0.0148, 0.008, 4).rotateY(Math.PI / 4), key, 0.01 + c * 0.027, up(-0.026 + r * 0.021) + 0.002, -0.026 + r * 0.021, tip, 0, 0, 1, 1, 0.7);
  for (let r = 0; r < 4; r++) k.box(0.01, 0.006, 0.01, std(r === 1 ? 0xb03a30 : 0x5b6169, 0.5), 0.088, up(-0.026 + r * 0.021) + 0.001, -0.026 + r * 0.021, tip);
  // The handset, across its rests
  k.round(0.046, 0.026, 0.19, 0.012, H, -0.065, 0.08, 0, tip * 0.8);
  for (const s of [-1, 1]) k.cyl(0.028, 0.025, 0.03, H, -0.065, 0.062 - s * 0.012, s * 0.078, tip * 0.8, 0, 0, 14);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 60; i++) {
    const u = i / 60;
    const a = i * 0.95;
    pts.push(new THREE.Vector3(-0.112 - 0.02 * Math.sin(u * Math.PI) + Math.cos(a) * 0.006, 0.012 + Math.sin(a) * 0.006 + (u < 0.12 ? (0.12 - u) * 0.35 : 0), 0.09 - u * 0.18));
  }
  k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.0022, 3), M.black());
  return k.build();
}

/** See OfficeProps.fridge: doors on +Z. */
export function fridgeModel(): THREE.Group {
  const k = new Kit();
  const shell = std(0xc6cace, 0.38, 0.45);
  const dark = std(0x26292d, 0.8);
  k.round(0.66, 1.66, 0.58, 0.012, std(0x9ea3a8, 0.5, 0.35), 0, 0.87, -0.04);
  k.box(0.62, 0.07, 0.6, dark, 0, 0.035, -0.02);
  for (let i = 0; i < 12; i++) k.box(0.02, 0.04, 0.006, std(0x4c5157, 0.6), -0.253 + i * 0.046, 0.04, 0.283);
  // Two doors on their gaskets, a handle and its brackets on each, hinges at the other side
  for (const [y, h] of [[1.47, 0.44], [0.665, 1.14]] as const) {
    k.box(0.64, h - 0.01, 0.014, dark, 0, y, 0.256);
    k.round(0.68, h, 0.07, 0.016, shell, 0, y, 0.298);
    const hy = y > 1 ? y - 0.06 : y + 0.3;
    k.cyl(0.011, 0.011, 0.3, M.steel(), 0.27, hy, 0.375, 0, 0, 0, 10);
    for (const s of [-1, 1]) k.box(0.02, 0.022, 0.045, M.steel(), 0.27, hy + s * 0.13, 0.35);
  }
  for (const y of [1.7, 1.245, 0.09]) k.box(0.07, 0.014, 0.05, M.steel(), -0.29, y, 0.28);
  k.box(0.09, 0.022, 0.004, M.steel(), -0.22, 1.64, 0.335);
  // What's stuck on it: a rota, a takeaway menu, a note, magnets
  k.box(0.15, 0.2, 0.002, M.paper(), -0.14, 0.98, 0.334, 0, 0, 0.03);
  for (let i = 0; i < 6; i++) k.box(0.11, 0.004, 0.002, std(0x7d8794, 0.9), -0.142, 1.04 - i * 0.024, 0.3355, 0, 0, 0.03);
  k.box(0.1, 0.14, 0.002, std(0xd9772c, 0.9), 0.05, 1.03, 0.334, 0, 0, -0.06);
  k.box(0.07, 0.07, 0.002, std(0xf2d94a, 0.9), -0.02, 1.42, 0.334, 0, 0, 0.08);
  for (const [x, y, c] of [[-0.14, 1.07, 0xb83227], [0.052, 1.09, 0x2b6cb0], [-0.02, 1.447, 0x2f8f4e]] as const) k.cyl(0.011, 0.011, 0.008, std(c, 0.4), x, y, 0.338, Math.PI / 2, 0, 0, 12);
  return k.build();
}

/** A door in the shaker style lying in x–y, its face to `s` along Z: a frame round a set-back panel, and a bar handle. */
function shaker(k: Kit, x: number, y: number, z: number, w: number, h: number, s: number, mat: THREE.Material, panel: THREE.Material, handle: number, high: boolean): void {
  const r = 0.055;
  k.box(w, h, 0.012, panel, x, y, z);
  for (const d of [-1, 1]) {
    k.box(r, h, 0.02, mat, x + d * (w / 2 - r / 2), y, z + s * 0.004);
    k.box(w, r, 0.0195, mat, x, y + d * (h / 2 - r / 2), z + s * 0.004);
  }
  const hx = x + handle * (w / 2 - r / 2);
  const hy = y + (high ? 1 : -1) * (h / 2 - 0.12);
  k.cyl(0.0055, 0.0055, 0.13, M.steel(), hx, hy, z + s * 0.038, 0, 0, 0, 8);
  for (const d of [-1, 1]) k.cyl(0.0045, 0.0045, 0.026, M.steel(), hx, hy + d * 0.05, z + s * 0.026, Math.PI / 2, 0, 0, 6);
}

/** See OfficeProps.wallCupboards: doors on −Z, centred on its own middle. */
export function cupboardModel(width: number): THREE.Group {
  const k = new Kit();
  const body = std(0x9a8a70, 0.65);
  const door = std(0xb3a389, 0.6);
  k.box(width, 0.58, 0.32, body, 0, 0, 0.01);
  k.box(width + 0.04, 0.03, 0.37, door, 0, 0.3, -0.005);
  k.box(width + 0.06, 0.016, 0.39, door, 0, 0.322, -0.005);
  k.box(width - 0.02, 0.03, 0.014, door, 0, -0.295, -0.15);
  const n = Math.max(2, Math.round(width / 0.6));
  const dw = (width - 0.02) / n;
  for (let i = 0; i < n; i++) {
    const x = -width / 2 + 0.01 + dw * (i + 0.5);
    k.box(0.004, 0.55, 0.004, std(0x2a251d, 0.9), x - dw / 2, 0, -0.152);
    shaker(k, x, 0, -0.164, dw - 0.01, 0.55, -1, door, std(0xa8987d, 0.65), i % 2 ? -1 : 1, false);
  }
  return k.build();
}

/** A run of base units under a worktop (its top at .91), doors on −Z: a drawer over a door, `w` split into about .6 m units. */
export function baseUnits(w: number, d = 0.6): THREE.Group {
  const k = new Kit();
  const door = std(0x9c8767, 0.6);
  const top = std(0x2f333a, 0.3, 0.05);
  const n = Math.max(1, Math.round(w / 0.62));
  const uw = w / n;
  const f = -d / 2;
  k.box(w, 0.76, d - 0.03, std(0x8a7457, 0.65), 0, 0.48, 0.015);
  k.box(w - 0.02, 0.1, d - 0.1, M.black(), 0, 0.05, 0.03);
  k.round(w + 0.06, 0.04, d + 0.05, 0.012, top, 0, 0.89, -0.005);
  k.box(w + 0.06, 0.1, 0.02, top, 0, 0.96, d / 2 - 0.01);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + uw * (i + 0.5);
    k.box(0.004, 0.75, 0.004, std(0x2a251d, 0.9), x - uw / 2, 0.48, f + 0.013);
    k.box(uw - 0.01, 0.14, 0.018, door, x, 0.785, f + 0.006);
    k.cyl(0.0055, 0.0055, 0.13, M.steel(), x, 0.785, f - 0.03, 0, 0, Math.PI / 2, 8);
    for (const s of [-1, 1]) k.cyl(0.0045, 0.0045, 0.026, M.steel(), x + s * 0.05, 0.785, f - 0.017, Math.PI / 2, 0, 0, 6);
    shaker(k, x, 0.405, f + 0.006, uw - 0.01, 0.59, -1, door, std(0x917d5f, 0.65), i % 2 ? -1 : 1, true);
  }
  return k.build();
}

/** See OfficeProps.bathroomVanity: local −Z is the wall. */
export function vanityModel(width: number, basins: number): THREE.Group {
  const k = new Kit();
  const stone = std(0x3b3f45, 0.28, 0.05);
  const body = std(0x6d5f4c, 0.65);
  const door = std(0x7c6d59, 0.6);
  const white = std(0xf1f0ec, 0.18, 0.04);
  const steel = std(0xb8bdc2, 0.25, 0.85);
  const D = 0.52;
  k.box(width - 0.08, 0.09, 0.4, M.black(), 0, 0.045, -0.03);
  // The cabinet stops under the bowls
  k.box(width - 0.06, 0.6, 0.46, body, 0, 0.39, -0.02);
  k.box(width - 0.06, 0.14, 0.02, body, 0, 0.75, 0.2);
  for (const s of [-1, 1]) k.box(0.02, 0.14, 0.46, body, s * (width / 2 - 0.04), 0.75, -0.02);
  // The counter, cut round each basin (strips either side and before and behind)
  const at = Array.from({ length: basins }, (_, i) => (basins === 1 ? 0 : -width / 2 + width * ((i + 0.5) / basins)));
  const R = 0.165;
  const zc = 0.03;
  const front = D / 2 - (zc + R);
  const rear = zc - R + D / 2;
  k.box(width, 0.05, front, stone, 0, 0.855, D / 2 - front / 2);
  k.box(width, 0.05, rear, stone, 0, 0.855, -D / 2 + rear / 2);
  let x0 = -width / 2;
  for (const x of [...at, width / 2 + R]) {
    k.box(x - R - x0, 0.05, R * 2, stone, (x - R + x0) / 2, 0.855, zc);
    x0 = x + R;
  }
  k.box(width, 0.09, 0.018, stone, 0, 0.925, -D / 2 + 0.009);
  for (const x of at) {
    const bowl = new THREE.LatheGeometry([[0.022, 0], [0.09, 0.006], [0.14, 0.05], [0.158, 0.11], [0.168, 0.132], [0.24, 0.134]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
    // (squared off out to the counter's cut, under its top)
    k.add(bowl, white, x, 0.746, zc);
    k.add(new THREE.TorusGeometry(0.166, 0.009, 8, 30), white, x, 0.882, zc, Math.PI / 2);
    k.cyl(0.024, 0.024, 0.006, steel, x, 0.75, zc, 0, 0, 0, 14);
    // Mixer tap: a base, the body, the spout over, a lever
    k.cyl(0.026, 0.028, 0.014, steel, x, 0.888, -0.18, 0, 0, 0, 14);
    k.cyl(0.017, 0.019, 0.12, steel, x, 0.945, -0.18, 0, 0, 0, 12);
    k.cyl(0.012, 0.014, 0.14, steel, x, 1.0, -0.115, Math.PI / 2 + 0.12, 0, 0, 12);
    k.cyl(0.011, 0.011, 0.02, steel, x, 0.982, -0.05, 0, 0, 0, 10);
    k.box(0.016, 0.01, 0.075, steel, x, 1.03, -0.16, 0.35);
    // Soap by it
    k.cyl(0.026, 0.028, 0.1, std(0x9fd0c0, 0.3), x + 0.24, 0.93, -0.16, 0, 0, 0, 14);
    k.cyl(0.008, 0.008, 0.035, white, x + 0.24, 0.997, -0.16, 0, 0, 0, 8);
    k.box(0.012, 0.01, 0.045, white, x + 0.24, 1.014, -0.145);
  }
  const n = basins * 2;
  const dw = (width - 0.1) / n;
  for (let i = 0; i < n; i++) shaker(k, -width / 2 + 0.05 + dw * (i + 0.5), 0.41, 0.216, dw - 0.01, 0.58, 1, door, std(0x73644f, 0.65), i % 2 ? -1 : 1, true);
  return k.build();
}

let fireTex: THREE.CanvasTexture | null = null;
/** See OfficeProps.fireAlarm: on a wall, facing +Z. */
export function pullStation(): THREE.Group {
  if (!fireTex) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 40;
    const g = c.getContext('2d')!;
    g.fillStyle = '#b01c14';
    g.fillRect(0, 0, 128, 40);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.font = 'bold 32px Arial, sans-serif';
    g.fillText('FIRE', 64, 32);
    fireTex = new THREE.CanvasTexture(c);
    fireTex.colorSpace = THREE.SRGBColorSpace;
  }
  const k = new Kit();
  const red = std(0xb01c14, 0.4);
  const white = std(0xf0efe9, 0.5);
  k.box(0.145, 0.205, 0.012, std(0x8d1610, 0.5), 0, 0, -0.018);
  k.round(0.13, 0.19, 0.045, 0.01, red, 0, 0, 0.004);
  // The T to pull, in its slot
  k.box(0.1, 0.075, 0.006, std(0x6d0f0a, 0.6), 0, -0.032, 0.026);
  k.round(0.092, 0.026, 0.02, 0.006, white, 0, -0.014, 0.036);
  k.round(0.026, 0.05, 0.014, 0.005, white, 0, -0.042, 0.034);
  k.box(0.012, 0.018, 0.002, red, 0, -0.046, 0.042);
  k.box(0.05, 0.012, 0.012, std(0x3a0a08, 0.3, 0, { emissive: 0xff3020, emissiveIntensity: 0.7 }), 0, 0.08, 0.026);
  for (const s of [-1, 1]) k.cyl(0.005, 0.005, 0.004, M.steel(), s * 0.05, -0.082, 0.027, Math.PI / 2, 0, 0, 8);
  // Conduit up the wall from it
  k.cyl(0.009, 0.009, 0.16, M.steel(), 0, 0.18, -0.006, 0, 0, 0, 8);
  const g = k.build();
  const t = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.031), std(0xffffff, 0.5, 0, { map: fireTex }));
  t.position.set(0, 0.042, 0.0275);
  g.add(t);
  return g;
}

/** See OfficeProps.microwave: door on −Z. */
export function microwaveModel(): THREE.Group {
  const k = new Kit();
  const W = 0.52;
  const H = 0.31;
  const D = 0.38;
  const f = -D / 2;
  const shell = std(0xd3d6d1, 0.4, 0.1);
  const trim = std(0xbfc3be, 0.4, 0.1);
  k.round(W, H - 0.014, D, 0.014, shell, 0, H / 2 + 0.007, 0);
  for (const x of [-0.2, 0.2]) for (const z of [-0.14, 0.14]) k.cyl(0.014, 0.017, 0.016, M.black(), x, 0.008, z, 0, 0, 0, 10);
  // Door: its frame round the dark window, the screen's dots, a lit cavity behind them
  const dx = -W * 0.13;
  const dw = W * 0.68;
  k.round(dw, H - 0.04, 0.026, 0.01, trim, dx, H / 2 + 0.006, f - 0.008);
  k.box(dw - 0.07, H - 0.11, 0.004, std(0x0b0d0f, 0.12, 0.3), dx - 0.012, H / 2 + 0.008, f - 0.021);
  for (let i = 0; i < 9; i++) k.box(dw - 0.1, 0.0025, 0.002, std(0x2e3438, 0.5), dx - 0.012, H / 2 - 0.066 + i * 0.0185, f - 0.0235);
  // A bar handle on its two posts
  const hx = dx + dw / 2 - 0.022;
  k.cyl(0.009, 0.009, H - 0.09, M.steel(), hx, H / 2 + 0.006, f - 0.052, 0, 0, 0, 10);
  for (const s of [-1, 1]) k.cyl(0.006, 0.006, 0.036, M.steel(), hx, H / 2 + 0.006 + s * 0.085, f - 0.034, Math.PI / 2, 0, 0, 8);
  // Panel: a clock, its keys, start and stop, the door button
  const px = W * 0.355;
  k.box(W * 0.23, H - 0.05, 0.012, std(0x24282d, 0.35), px, H / 2 + 0.006, f - 0.004);
  k.box(W * 0.17, 0.034, 0.004, std(0x0a1a10, 0.3, 0, { emissive: 0x35d86a, emissiveIntensity: 1 }), px, H * 0.79, f - 0.0115);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) k.box(0.021, 0.014, 0.004, std(0x9aa1a8, 0.5), px + (c - 1) * 0.029, H * 0.64 - r * 0.021, f - 0.0115);
  k.box(0.036, 0.018, 0.004, std(0x3a8a4a, 0.5), px - 0.021, H * 0.33, f - 0.0115);
  k.box(0.036, 0.018, 0.004, std(0xa83a30, 0.5), px + 0.021, H * 0.33, f - 0.0115);
  k.round(0.08, 0.034, 0.01, 0.004, trim, px, H * 0.19, f - 0.012);
  // Vents down its side, the flex out of the back
  for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) k.box(0.003, 0.03, 0.005, std(0x3a3f44, 0.8), W / 2, 0.1 + r * 0.05, 0.03 + i * 0.013);
  k.cyl(0.004, 0.004, 0.2, M.black(), 0.16, 0.04, D / 2 + 0.01, 0, 0, 0.5, 6);
  return k.build();
}

/** A canteen chair: one moulded shell on a tube frame. The sitter faces −Z. */
export function stackChair(color = 0x46505c): THREE.Group {
  const k = new Kit();
  const shell = std(color, 0.55);
  const tube = M.steel();
  // The shell: up the front, across the seat and up the back in one curve
  const side = [[-0.21, 0.435], [-0.17, 0.455], [-0.05, 0.445], [0.09, 0.438], [0.165, 0.46], [0.19, 0.54], [0.2, 0.66], [0.225, 0.84]];
  const pts = new THREE.SplineCurve(side.map(([z, y]) => new THREE.Vector2(z, y))).getPoints(18);
  const geo = new THREE.PlaneGeometry(1, 1, 8, 18);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const row = Math.round((0.5 - p.getY(i)) * 18);
    const u = p.getX(i) * 2;
    const c = pts[row];
    const v = row / 18;
    const half = 0.2 * (1 - 0.1 * v) * (1 - 0.1 * (Math.abs(v - 0.5) * 2) ** 4);
    const back = clamp((v - 0.5) * 3);
    p.setXYZ(i, u * half, c.y + 0.018 * u * u * (1 - back), c.x - 0.035 * u * u * back);
  }
  geo.computeVertexNormals();
  const under = geo.clone().scale(1, 1, 1);
  const idx = under.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    idx.setX(i, idx.getX(i + 1));
    idx.setX(i + 1, a);
  }
  under.translate(0, -0.012, 0.004);
  under.computeVertexNormals();
  k.add(geo, shell);
  k.add(under, shell);
  k.box(0.09, 0.03, 0.008, M.black(), 0, 0.77, 0.205, -0.12);
  for (const s of [-1, 1]) {
    for (const z of [-1, 1]) {
      k.cyl(0.009, 0.009, 0.44, tube, s * 0.18, 0.22, z * 0.165, z * -0.09, 0, s * 0.06, 8);
      k.cyl(0.012, 0.013, 0.018, M.black(), s * 0.194, 0.009, z * 0.185, 0, 0, 0, 8);
    }
    k.cyl(0.008, 0.008, 0.3, tube, s * 0.165, 0.43, 0, Math.PI / 2, 0, 0, 8);
  }
  k.cyl(0.008, 0.008, 0.34, tube, 0, 0.428, -0.13, 0, 0, Math.PI / 2, 8);
  k.cyl(0.008, 0.008, 0.34, tube, 0, 0.428, 0.12, 0, 0, Math.PI / 2, 8);
  return k.build();
}
const clamp = (x: number): number => Math.min(1, Math.max(0, x));

/** The canteen's round table: a laminate top with its edge band, a column and a dished foot. */
export function roundTable(): THREE.Group {
  const k = new Kit();
  k.cyl(0.62, 0.62, 0.03, std(0xb9a888, 0.5), 0, 0.74, 0, 0, 0, 0, 36);
  k.cyl(0.624, 0.624, 0.024, std(0x55504a, 0.5), 0, 0.738, 0, 0, 0, 0, 36);
  k.cyl(0.16, 0.2, 0.02, M.frame(), 0, 0.715, 0, 0, 0, 0, 16);
  k.cyl(0.036, 0.036, 0.66, M.steel(), 0, 0.38, 0, 0, 0, 0, 16);
  k.cyl(0.05, 0.07, 0.04, M.frame(), 0, 0.06, 0, 0, 0, 0, 16);
  k.cyl(0.07, 0.34, 0.03, M.frame(), 0, 0.03, 0, 0, 0, 0, 28);
  k.cyl(0.34, 0.35, 0.016, M.frame(), 0, 0.008, 0, 0, 0, 0, 28);
  // Left on it: a ring from a mug, a napkin holder, salt and pepper
  k.add(new THREE.RingGeometry(0.032, 0.036, 20), std(0x6b5030, 0.7), 0.25, 0.7565, 0.18, -Math.PI / 2);
  k.box(0.11, 0.09, 0.04, M.steel(), -0.02, 0.8, 0.02);
  k.box(0.1, 0.095, 0.026, M.paper(), -0.02, 0.808, 0.02);
  for (const [x, c] of [[0.08, 0xf0efe9], [0.115, 0x3a3a3c]] as const) {
    k.cyl(0.012, 0.016, 0.055, std(c, 0.4), x, 0.782, 0.03, 0, 0, 0, 10);
    k.cyl(0.0125, 0.0125, 0.012, M.steel(), x, 0.815, 0.03, 0, 0, 0, 10);
  }
  return k.build();
}

/** See OfficeProps.trashCan: a round bin with its liner turned out over the rim, and what's in it. */
export function binModel(): THREE.Group {
  const k = new Kit();
  const tin = std(0x44494f, 0.55, 0.3, { side: THREE.DoubleSide });
  const bag = std(0x1b1d20, 0.35, 0.05, { side: THREE.DoubleSide });
  k.add(new THREE.CylinderGeometry(0.155, 0.125, 0.35, 20, 1, true), tin, 0, 0.18, 0);
  k.cyl(0.127, 0.127, 0.012, tin, 0, 0.008, 0, 0, 0, 0, 20);
  for (const [y, r] of [[0.03, 0.1295], [0.3, 0.151]]) k.add(new THREE.TorusGeometry(r, 0.004, 5, 24), tin, 0, y, 0, Math.PI / 2);
  // The liner, gathered in uneven folds over the edge
  const skirt = new THREE.CylinderGeometry(0.163, 0.168, 0.085, 26, 1, true);
  const p = skirt.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const low = p.getY(i) < 0;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const f = 1 + (low ? 0.05 : 0.015) * Math.sin(a * 9) + (low ? 0.03 : 0) * Math.sin(a * 4 + 1);
    p.setX(i, p.getX(i) * f);
    p.setZ(i, p.getZ(i) * f);
    if (low) p.setY(i, p.getY(i) + 0.018 * Math.sin(a * 5));
  }
  skirt.computeVertexNormals();
  k.add(skirt, bag, 0, 0.325, 0);
  k.add(new THREE.TorusGeometry(0.16, 0.009, 6, 26), bag, 0, 0.367, 0, Math.PI / 2);
  k.add(new THREE.CylinderGeometry(0.155, 0.13, 0.1, 20, 1, true), bag, 0, 0.32, 0);
  const r = Math.random;
  k.cyl(0.14, 0.14, 0.004, bag, 0, 0.28, 0, 0, 0, 0, 20);
  for (let i = 0; i < 6; i++) {
    const ball = new THREE.IcosahedronGeometry(0.034 + r() * 0.024, 1);
    const q = ball.attributes.position;
    // (the same point is in several faces: move them all together)
    for (let j = 0; j < q.count; j++) {
      const n = 1 + 0.26 * Math.sin(q.getX(j) * 170 + i) * Math.cos(q.getY(j) * 150 + q.getZ(j) * 190);
      q.setXYZ(j, q.getX(j) * n, q.getY(j) * n, q.getZ(j) * n);
    }
    ball.computeVertexNormals();
    const a = i * 2.4;
    const d = i ? 0.075 : 0;
    k.add(ball, i % 2 ? M.paper() : std(0xd8d5c8, 0.95), Math.cos(a) * d, 0.32 + (i ? 0 : 0.045) + r() * 0.025, Math.sin(a) * d, r() * 3, r() * 3, 0);
  }
  return k.build();
}

/**
 * A lift's landing doors, facing −Z off a wall at z = 0: a steel architrave,
 * two brushed leaves meeting in the middle on their sill, the arrows and
 * floor number over them, the call buttons on the right. `pried` leaves a
 * gap somebody's had a bar in.
 */
export function liftDoors(pried = false): THREE.Group {
  const k = new Kit();
  const steel = std(0x8b9197, 0.32, 0.75);
  const trim = std(0x6a7077, 0.35, 0.75);
  const dark = std(0x0c0d0f, 0.9);
  const W = 1.28;
  const H = 2.12;
  k.box(W, H, 0.01, dark, 0, H / 2, -0.006);
  for (const s of [-1, 1]) {
    k.box(0.14, H + 0.16, 0.07, trim, s * (W / 2 + 0.06), (H + 0.16) / 2, -0.035);
    k.box(0.02, H, 0.09, steel, s * (W / 2 - 0.004), H / 2, -0.045);
  }
  k.box(W + 0.26, 0.16, 0.07, trim, 0, H + 0.08, -0.035);
  k.box(W, 0.02, 0.09, steel, 0, H - 0.004, -0.045);
  // The sill and its tracks
  k.box(W, 0.012, 0.13, steel, 0, 0.006, -0.065);
  for (let i = 0; i < 3; i++) k.box(W - 0.02, 0.003, 0.012, dark, 0, 0.013, -0.03 - i * 0.03);
  for (const s of [-1, 1]) {
    const off = pried ? (s > 0 ? 0.09 : 0.02) : 0.003;
    const w = W / 2 - off - 0.012;
    const x = s * (off + w / 2);
    const tilt = pried && s > 0 ? 0.03 : 0;
    k.box(w, H - 0.03, 0.026, steel, x, H / 2, -0.026, tilt, 0, tilt * 0.4);
    // Pressed panels, and the brush marks' worth of lines down them
    for (const e of [-1, 1]) k.box(0.006, H - 0.3, 0.004, trim, x + e * (w / 2 - 0.07), H / 2, -0.041, tilt, 0, 0);
    for (const y of [0.16, H - 0.16]) k.box(w - 0.14, 0.006, 0.004, trim, x, y, -0.041, tilt, 0, 0);
    k.box(0.012, H - 0.03, 0.02, M.black(), s * (off + 0.004), H / 2, -0.032, tilt, 0, 0);
  }
  if (pried) {
    k.box(0.05, 0.07, 0.012, M.black(), 0.12, 1.15, -0.046, 0, 0, 0.4);
    k.box(0.03, 0.05, 0.012, M.black(), 0.13, 0.98, -0.046, 0, 0, -0.3);
  }
  // Which floor, and going which way
  k.box(0.5, 0.17, 0.03, M.black(), 0, H + 0.3, -0.015);
  k.add(new THREE.CylinderGeometry(0.036, 0.036, 0.006, 3), std(0x2a0d04, 0.4, 0, { emissive: 0xff5a1a, emissiveIntensity: 1.3 }), -0.14, H + 0.3, -0.032, -Math.PI / 2, 0, 0);
  for (const [x, y, w, h] of [[0.02, 0.05, 0.05, 0.012], [0.02, 0, 0.05, 0.012], [-0.011, 0.025, 0.012, 0.05], [-0.011, -0.025, 0.012, 0.05], [0.051, 0.025, 0.012, 0.05], [0.02, -0.05, 0.05, 0.012]] as const) {
    k.box(w, h, 0.004, std(0x2a0d04, 0.4, 0, { emissive: 0xff5a1a, emissiveIntensity: 1.3 }), x + 0.08, H + 0.3 + y, -0.032);
  }
  // Call plate
  k.round(0.11, 0.26, 0.016, 0.006, steel, W / 2 + 0.34, 1.15, -0.01);
  for (const [y, lit] of [[1.2, false], [1.1, true]] as const) {
    k.cyl(0.022, 0.022, 0.01, trim, W / 2 + 0.34, y, -0.02, Math.PI / 2, 0, 0, 18);
    k.cyl(0.015, 0.015, 0.012, lit ? std(0x2a1a04, 0.4, 0, { emissive: 0xffa62a, emissiveIntensity: 1.2 }) : std(0xd8d6cc, 0.4), W / 2 + 0.34, y, -0.022, Math.PI / 2, 0, 0, 16);
  }
  return k.build();
}

/**
 * The metalwork of a cubicle's three fabric screens (`w` along X with its
 * back at z = `back`, sides `d` deep about z = 0, `h` tall, .08 thick), to
 * go over the plain panels: capping, corner posts, a cable duct along the
 * foot with its cut-outs, the joints between the panels, a coat hook and a
 * shelf on brackets over the desk. The opening's on the other side from the back.
 */
export function cubicleFrame(w: number, d: number, h: number, back: number): THREE.Group {
  const k = new Kit();
  const alu = std(0x8d949b, 0.4, 0.6);
  const duct = std(0x2b2f35, 0.55, 0.2);
  const s = Math.sign(back);
  const f = back - s * 0.041; // the inside face of the back
  k.round(w + 0.1, 0.03, 0.1, 0.01, alu, 0, h + 0.008, back);
  k.box(w + 0.086, 0.1, 0.092, duct, 0, 0.05, back);
  for (let i = 0; i < 4; i++) k.box(0.07, 0.045, 0.004, M.black(), -w / 2 + 0.45 + (i * (w - 0.9)) / 3, 0.055, f - s * 0.0065);
  const n = Math.round(w / 0.75);
  for (let i = 1; i < n; i++) k.box(0.012, h - 0.12, 0.086, alu, -w / 2 + (i * w) / n, 0.1 + (h - 0.12) / 2, back);
  k.box(w, 0.012, 0.086, alu, 0, 0.92, back);
  for (const e of [-1, 1]) {
    const x = (e * w) / 2;
    k.round(0.1, 0.03, d + 0.02, 0.01, alu, x, h + 0.008, 0);
    k.box(0.092, 0.1, d + 0.01, duct, x, 0.05, 0);
    k.box(0.086, h - 0.12, 0.012, alu, x, 0.1 + (h - 0.12) / 2, 0);
    k.box(0.086, 0.012, d, alu, x, 0.92, 0);
    for (const z of [-1, 1]) {
      k.round(0.094, h + 0.01, 0.05, 0.01, alu, x, (h + 0.01) / 2, z * (d / 2 - 0.01));
      k.cyl(0.026, 0.03, 0.012, M.black(), x, 0.006, z * (d / 2 - 0.01), 0, 0, 0, 10);
    }
    k.cyl(0.006, 0.006, 0.06, M.steel(), x - e * 0.07, 1.36, -s * (d / 2 - 0.3), 0, 0, Math.PI / 2, 8);
    k.add(new THREE.SphereGeometry(0.011, 8, 6), M.steel(), x - e * 0.1, 1.363, -s * (d / 2 - 0.3));
  }
  // The shelf, its brackets, and box files on it
  const sx = w * 0.22;
  k.box(1.1, 0.02, 0.24, std(0x8a7358, 0.6), sx, 1.24, f - s * 0.12);
  for (const e of [-1, 1]) {
    k.box(0.012, 0.03, 0.22, alu, sx + e * 0.5, 1.215, f - s * 0.12);
    k.box(0.012, 0.14, 0.02, alu, sx + e * 0.5, 1.16, f - s * 0.01);
  }
  const files = [0x2f4a7a, 0x2f4a7a, 0x7a2f2f, 0x2f6a4a, 0x3a3d42];
  files.forEach((c, i) => {
    const x = sx - 0.44 + i * 0.082;
    k.box(0.074, 0.3, 0.22, std(c, 0.8), x, 1.4, f - s * 0.125);
    k.box(0.05, 0.1, 0.002, M.paper(), x, 1.44, f - s * 0.236);
    k.cyl(0.011, 0.011, 0.004, M.black(), x, 1.31, f - s * 0.236, Math.PI / 2, 0, 0, 10);
  });
  return k.build();
}

/** A desk fan, its cage tipped up a little, blowing towards −Z. */
export function deskFan(): THREE.Group {
  const k = new Kit();
  const body = std(0xd8d6cc, 0.45);
  const wire = std(0x8d949b, 0.35, 0.7);
  k.cyl(0.075, 0.085, 0.022, body, 0, 0.011, 0, 0, 0, 0, 20);
  k.cyl(0.011, 0.014, 0.13, body, 0, 0.085, 0.01, 0, 0, 0, 10);
  k.cyl(0.03, 0.036, 0.07, body, 0, 0.2, 0.035, Math.PI / 2, 0, 0, 14);
  for (const z of [-0.035, 0.012]) for (const r of [0.04, 0.075, 0.108]) k.add(new THREE.TorusGeometry(r, 0.0016, 4, 26), wire, 0, 0.2, z + (0.108 - r) * (z < 0 ? -0.15 : 0.1));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (const z of [-0.04, 0.014]) k.box(0.108, 0.0022, 0.0022, wire, Math.cos(a) * 0.054, 0.2 + Math.sin(a) * 0.054, z, 0, 0, a);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    k.add(new THREE.CircleGeometry(0.046, 12), std(0x6fa0c0, 0.3, 0, { side: THREE.DoubleSide }), Math.cos(a) * 0.048, 0.2 + Math.sin(a) * 0.048, -0.012, 0.35 * Math.sin(a), 0.35 * Math.cos(a), a, 1.05, 0.7, 1);
  }
  k.cyl(0.018, 0.018, 0.016, body, 0, 0.2, -0.02, Math.PI / 2, 0, 0, 14);
  return k.build();
}

/** A sofa along X, seat facing +Z (OfficeLevelBuilder's lounges): plump cushions, piping, rolled arms, turned feet. */
export function sofaModel(len: number, color: number): THREE.Group {
  const k = new Kit();
  const cloth = std(color, 0.92);
  const dark = std(new THREE.Color(color).multiplyScalar(0.72).getHex(), 0.92);
  const pipe = std(new THREE.Color(color).multiplyScalar(0.5).getHex(), 0.85);
  k.round(len, 0.27, 0.8, 0.03, dark, 0, 0.215, 0);
  k.box(len - 0.06, 0.004, 0.004, pipe, 0, 0.1, 0.401);
  k.round(len - 0.3, 0.52, 0.18, 0.05, dark, 0, 0.6, -0.32, -0.06);
  for (const s of [-1, 1]) {
    k.round(0.18, 0.5, 0.82, 0.05, dark, s * (len / 2 - 0.09), 0.33, 0);
    k.cyl(0.095, 0.095, 0.8, dark, s * (len / 2 - 0.095), 0.57, 0, Math.PI / 2, 0, 0, 18);
    k.add(new THREE.TorusGeometry(0.094, 0.006, 6, 22), pipe, s * (len / 2 - 0.095), 0.57, 0.4);
    for (const z of [-1, 1]) k.cyl(0.03, 0.02, 0.085, std(0x3a2718, 0.5), s * (len / 2 - 0.11), 0.042, z * 0.32, 0, 0, 0, 10);
  }
  const n = Math.max(2, Math.round((len - 0.36) / 0.62));
  const cw = (len - 0.36) / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + 0.18 + cw * (i + 0.5);
    k.round(cw - 0.012, 0.15, 0.62, 0.05, cloth, x, 0.42, 0.08, -0.03);
    k.round(cw - 0.03, 0.4, 0.17, 0.07, cloth, x, 0.66, -0.2, -0.17);
    for (const y of [-0.028, 0.028]) k.box(cw - 0.06, 0.006, 0.006, pipe, x, 0.411 + y, 0.391);
    k.cyl(0.011, 0.011, 0.006, pipe, x, 0.675, -0.112, Math.PI / 2 - 0.17, 0, 0, 10);
  }
  return k.build();
}

/**
 * The joinery on the call floor's reception counter, over its plain boxes
 * (`w` wide at z = 0, .9 deep, `h` tall, wings back along +Z at either end):
 * a slatted front, the plinth, the counter top with its nose out over it.
 */
export function receptionFront(w: number, h: number): THREE.Group {
  const k = new Kit();
  const slat = std(0x9a8264, 0.55);
  const groove = std(0x4c3d2c, 0.8);
  const top = std(0x2f333a, 0.25, 0.08);
  const W = w + 0.9;
  k.box(W - 0.02, h - 0.14, 0.02, groove, 0, 0.12 + (h - 0.14) / 2, -0.455);
  const n = Math.round(W / 0.085);
  for (let i = 0; i < n; i++) k.box(0.06, h - 0.15, 0.024, slat, -W / 2 + ((i + 0.5) * W) / n, 0.12 + (h - 0.15) / 2, -0.472);
  k.box(W + 0.01, 0.11, 0.03, M.steel(), 0, 0.055, -0.45);
  k.round(W + 0.08, 0.045, 1.0, 0.014, top, 0, h + 0.022, 0);
  for (const s of [-1, 1]) {
    k.round(0.98, 0.045, 1.42, 0.014, top, (s * w) / 2, h + 0.0215, 0.84);
    for (let i = 0; i < 18; i++) k.box(0.024, h - 0.15, 0.06, slat, s * (W / 2 + 0.012), 0.12 + (h - 0.15) / 2, -0.42 + i * 0.109);
    k.box(0.02, 0.11, 1.95, M.steel(), s * (W / 2 + 0.005), 0.055, 0.525);
  }
  return k.build();
}
