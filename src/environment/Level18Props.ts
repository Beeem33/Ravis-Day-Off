import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeStatic } from './mergeStatic';

/**
 * Level 18's set pieces: the open cage lifts that fill the atrium, the
 * industrial laser, the pintle gun, the crew's disco rig, the explosive
 * barrel, and the canvas textures the tower is dressed with.
 */

const std = (color: number, roughness = 0.6, metalness = 0.2, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export function canvasTex(c: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}

function cv(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Steel diamond plate: the raised lozenges catching the light, scuffs and grime. */
export function diamondPlateCanvas(): HTMLCanvasElement {
  const [c, g] = cv(256, 256);
  g.fillStyle = '#6d7278';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '30,30,30' : '200,200,200'},${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  for (let y = 0; y < 256; y += 16)
    for (let x = 0; x < 256; x += 16) {
      const ox = (y / 16) % 2 ? 8 : 0;
      const cx = x + ox;
      const cy = y + 8;
      const a = ((x + y) / 16) % 2 ? 0.6 : -0.6;
      g.save();
      g.translate(cx, cy);
      g.rotate(a);
      g.fillStyle = '#9aa0a6';
      g.fillRect(-6, -1.5, 12, 3);
      g.fillStyle = '#3f4348';
      g.fillRect(-6, 1.5, 12, 1);
      g.restore();
    }
  // grime toward the edges
  const grd = g.createRadialGradient(128, 128, 60, 128, 128, 190);
  grd.addColorStop(0, 'rgba(0,0,0,0)');
  grd.addColorStop(1, 'rgba(20,16,10,0.35)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return c;
}

/** Yellow and black diagonal hazard stripes. */
export function hazardCanvas(): HTMLCanvasElement {
  const [c, g] = cv(128, 32);
  g.fillStyle = '#e8b81a';
  g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#141414';
  for (let x = -32; x < 160; x += 24) {
    g.beginPath();
    g.moveTo(x, 32);
    g.lineTo(x + 12, 32);
    g.lineTo(x + 44, 0);
    g.lineTo(x + 32, 0);
    g.fill();
  }
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`;
    g.fillRect(Math.random() * 128, Math.random() * 32, 2, 2);
  }
  return c;
}

/** The courtyard's paving: big pale slabs, a darker band every so often, the joints. */
export function pavingCanvas(): HTMLCanvasElement {
  const [c, g] = cv(256, 256);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const s = 168 + Math.floor(Math.random() * 22);
      g.fillStyle = (x + y) % 5 === 0 ? `rgb(${s - 50},${s - 54},${s - 58})` : `rgb(${s},${s - 4},${s - 12})`;
      g.fillRect(x * 64, y * 64, 64, 64);
      for (let i = 0; i < 120; i++) {
        g.fillStyle = `rgba(0,0,0,${Math.random() * 0.07})`;
        g.fillRect(x * 64 + Math.random() * 64, y * 64 + Math.random() * 64, 2, 2);
      }
    }
  g.strokeStyle = 'rgba(40,36,30,0.7)';
  g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 256);
    g.moveTo(0, i);
    g.lineTo(256, i);
    g.stroke();
  }
  return c;
}

/** An office tower's face at dusk: rows of windows, some lit warm, most dark and reflecting the sky. */
export function facadeCanvas(lit = 0.35, seed = 1): HTMLCanvasElement {
  const [c, g] = cv(256, 256);
  g.fillStyle = '#2b2f36';
  g.fillRect(0, 0, 256, 256);
  let s = seed;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const on = r() < lit;
      if (on) {
        const k = 0.7 + r() * 0.3;
        g.fillStyle = `rgb(${Math.round(250 * k)},${Math.round(206 * k)},${Math.round(140 * k)})`;
      } else {
        const sky = g.createLinearGradient(0, y * 32, 0, y * 32 + 28);
        sky.addColorStop(0, '#3b4d6e');
        sky.addColorStop(1, '#6a5a6e');
        g.fillStyle = sky;
      }
      g.fillRect(x * 32 + 3, y * 32 + 4, 26, 24);
      if (on && r() < 0.5) {
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(x * 32 + 3 + r() * 14, y * 32 + 16, 8, 12);
      }
    }
  return c;
}

/** The sky at dusk: deep blue overhead, through violet to a burnt orange band at the horizon. */
export function skyCanvas(): HTMLCanvasElement {
  const [c, g] = cv(16, 512);
  const grd = g.createLinearGradient(0, 0, 0, 512);
  // (an industrial dusk: smog overhead, a dirty orange band where the sun's going down)
  grd.addColorStop(0, '#181a20');
  grd.addColorStop(0.35, '#2e2e36');
  grd.addColorStop(0.55, '#4e4644');
  grd.addColorStop(0.68, '#8a5e46');
  grd.addColorStop(0.75, '#c4804a');
  grd.addColorStop(0.8, '#d8a066');
  grd.addColorStop(1, '#2e2824');
  g.fillStyle = grd;
  g.fillRect(0, 0, 16, 512);
  return c;
}

/** A painted floor number for the balconies: "FLOOR 3", big. */
export function floorSignCanvas(n: number | string): HTMLCanvasElement {
  const [c, g] = cv(256, 128);
  g.fillStyle = '#1d232b';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#e8b81a';
  g.fillRect(0, 0, 256, 8);
  g.fillRect(0, 120, 256, 8);
  g.fillStyle = '#f2f2ee';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 22px Arial';
  g.fillText('FLOOR', 64, 64);
  g.font = 'bold 92px Arial';
  g.fillText(String(n), 180, 68);
  return c;
}

/** The helipad: the H in its circle, the yellow ring, the touchdown markings. */
export function helipadCanvas(): HTMLCanvasElement {
  const [c, g] = cv(512, 512);
  g.fillStyle = '#3a3e44';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  g.strokeStyle = '#e8b81a';
  g.lineWidth = 22;
  g.beginPath();
  g.arc(256, 256, 200, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#f2f2ee';
  g.lineWidth = 8;
  g.strokeRect(30, 30, 452, 452);
  g.fillStyle = '#f2f2ee';
  g.fillRect(170, 140, 44, 232);
  g.fillRect(298, 140, 44, 232);
  g.fillRect(214, 234, 84, 44);
  g.font = 'bold 26px Arial';
  g.textAlign = 'center';
  g.fillText('6.5', 256, 100);
  return c;
}

/** Board-marked concrete: the shuttering's panel lines, tie holes, rust and water streaks down from them. */
export function concreteCanvas(seed = 1, dark = 0): HTMLCanvasElement {
  const [c, g] = cv(512, 512);
  let s = seed * 7919;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  const base = 128 - dark;
  g.fillStyle = `rgb(${base},${base},${base - 2})`;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = (r() - 0.5) * 26;
    g.fillStyle = `rgba(${v > 0 ? '255,255,255' : '0,0,0'},${Math.abs(v) / 260})`;
    g.fillRect(r() * 512, r() * 512, 2 + r() * 3, 2 + r() * 3);
  }
  for (let i = 0; i < 30; i++) {
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 40 + r() * 60);
    grd.addColorStop(0, `rgba(${r() < 0.5 ? '40,38,34' : '170,168,160'},0.12)`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.save();
    g.translate(r() * 512, r() * 512);
    g.fillStyle = grd;
    g.fillRect(-100, -100, 200, 200);
    g.restore();
  }
  g.strokeStyle = 'rgba(50,50,50,0.5)';
  g.lineWidth = 2;
  for (const y of [0, 170, 341]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(256, 0);
  g.lineTo(256, 512);
  g.stroke();
  for (const y of [85, 255, 425])
    for (const x of [64, 192, 320, 448]) {
      g.fillStyle = 'rgba(30,30,30,0.7)';
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
      if (r() < 0.6) {
        const len = 60 + r() * 200;
        const grd = g.createLinearGradient(0, y, 0, y + len);
        grd.addColorStop(0, r() < 0.5 ? 'rgba(120,60,20,0.45)' : 'rgba(30,30,28,0.35)');
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.fillRect(x - 3, y, 6 + r() * 4, len);
      }
    }
  return c;
}

/** Perforated steel plate for the catwalks: round holes (cut out), the plate grey and scuffed. */
export function gratingCanvas(): HTMLCanvasElement {
  const [c, g] = cv(256, 256);
  g.fillStyle = '#7a7e82';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.1})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  g.globalCompositeOperation = 'destination-out';
  for (let y = 8; y < 256; y += 16)
    for (let x = 8 + ((y / 16) % 2) * 8; x < 256; x += 16) {
      g.beginPath();
      g.arc(x, y, 4.6, 0, Math.PI * 2);
      g.fill();
    }
  g.globalCompositeOperation = 'source-over';
  return c;
}

/** Wired safety glass: a faint green tint with the wire mesh in it. */
export function wiredGlassCanvas(): HTMLCanvasElement {
  const [c, g] = cv(128, 128);
  g.fillStyle = 'rgba(150,180,170,0.55)';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(40,46,44,0.8)';
  g.lineWidth = 1.2;
  for (let i = 0; i <= 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 128);
    g.moveTo(0, i);
    g.lineTo(128, i);
    g.stroke();
  }
  return c;
}

/** A floor number stencilled on concrete: "LEVEL 05", yellow, with a hazard bar. */
export function stencilCanvas(n: number): HTMLCanvasElement {
  const [c, g] = cv(256, 128);
  g.clearRect(0, 0, 256, 128);
  g.fillStyle = 'rgba(214,170,30,0.92)';
  g.font = 'bold 20px Courier New, monospace';
  g.textAlign = 'center';
  g.fillText('LEVEL', 128, 26);
  g.font = 'bold 84px Courier New, monospace';
  g.fillText(String(n).padStart(2, '0'), 128, 104);
  for (let i = 0; i < 500; i++) {
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.6})`;
    g.fillRect(Math.random() * 256, Math.random() * 128, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}

// ---------------------------------------------------------------- the lifts

export const LIFT_W = 2.7;
/** Height of the hand rail round the deck. */
export const RAIL_H = 1.1;

export type GateSide = 'n' | 's' | 'e' | 'w';

export interface LiftModel {
  group: THREE.Group;
  /** The green and the red mushrooms. */
  up: THREE.Mesh;
  down: THREE.Mesh;
  upMat: THREE.MeshStandardMaterial;
  downMat: THREE.MeshStandardMaterial;
  /** The little screen on the control box: arrow and level. */
  screen: { c: HTMLCanvasElement; tex: THREE.CanvasTexture };
  /** The keypad under the box, on a lift that has one. */
  keypad: THREE.Mesh | null;
  /** Where the four hoist wires leave the deck's corners (local). */
  wires: THREE.Vector3[];
  /** Where the work lamp is (local): on top of the control box. */
  lampAt: THREE.Vector3;
  /** Fixed solids, in the deck's frame (the deck itself included). */
  solids: THREE.Box3[];
}

/**
 * Where the rails stop him: well over the rail itself (which he can't jump
 * anyway), so there's no getting up on it from the control post or a crate
 * and over. A lift's way on and off is a gap in its rail, and only that.
 */
const WALL_TOP = 2.4;
/** Half the width of a gap in the rail. */
const GAP_HW = 0.95;

/**
 * An open works lift: a diamond-plate deck on a channel frame, the motor
 * slung under it, a yellow hand rail round it with a gap in it where you get
 * on and off (`openings`: which sides), the control post in one corner
 * (green UP, red DOWN, a screen, a keypad if it's locked by one), and a
 * shackle at each corner for the four hoist wires. No cage, no guide rails:
 * it hangs on its wires.
 */
export function liftModel(opts: { crates?: number; panelCorner?: 1 | -1 | [number, number]; openings?: GateSide[]; keypad?: boolean } = {}): LiftModel {
  const g = new THREE.Group();
  const H = LIFT_W / 2;
  const plate = std(0xffffff, 0.45, 0.75, { map: canvasTex(diamondPlateCanvas(), 2, 2) });
  const frame = std(0x2d3238, 0.5, 0.6);
  const yellow = std(0xc8a020, 0.55, 0.3);
  const steel = std(0x8c939a, 0.35, 0.8);
  // (the rails are their own material: thin bars you see and shoot past)
  const rail = std(0xd0a826, 0.5, 0.35);
  const hazard = std(0xffffff, 0.6, 0.2, { map: canvasTex(hazardCanvas(), 1, 1) });
  const statics = new THREE.Group();
  g.add(statics);
  const bx = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = statics): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  // ---- Deck, frame, the motor under it
  bx(LIFT_W, 0.05, LIFT_W, 0, -0.025, 0, plate);
  for (const s of [-1, 1]) {
    bx(LIFT_W, 0.2, 0.09, 0, -0.15, s * (H - 0.045), frame);
    bx(0.09, 0.2, LIFT_W, s * (H - 0.045), -0.15, 0, frame);
    bx(LIFT_W - 0.2, 0.12, 0.08, 0, -0.16, s * 0.45, frame);
  }
  bx(0.8, 0.36, 0.55, 0.25, -0.4, -0.15, std(0x3a4450, 0.5, 0.5));
  const solids: THREE.Box3[] = [new THREE.Box3(new THREE.Vector3(-H, -0.3, -H), new THREE.Vector3(H, 0, H))];
  // ---- Corner posts and shackles: the wires come off these
  const wires: THREE.Vector3[] = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const px = sx * (H - 0.05);
      const pz = sz * (H - 0.05);
      bx(0.07, RAIL_H, 0.07, px, RAIL_H / 2, pz, rail);
      bx(0.16, 0.1, 0.16, px, RAIL_H + 0.05, pz, steel);
      bx(0.05, 0.12, 0.05, px, RAIL_H + 0.16, pz, steel);
      wires.push(new THREE.Vector3(px, RAIL_H + 0.22, pz));
    }
  // ---- The rail: whole along a side, or in two either side of the gap where you get on
  const open = new Set(opts.openings ?? []);
  const sides: [GateSide, number, number][] = [['n', 0, -1], ['s', 0, 1], ['e', 1, 0], ['w', -1, 0]];
  const e = H - 0.05;
  for (const [name, sx, sz] of sides) {
    const alongX = sx === 0;
    const at = (u: number): [number, number] => (alongX ? [u, sz * e] : [sx * e, u]);
    const runs: [number, number][] = open.has(name) ? [[-e, -GAP_HW], [GAP_HW, e]] : [[-e, e]];
    for (const [u0, u1] of runs) {
      const [cx, cz] = at((u0 + u1) / 2);
      const len = u1 - u0;
      for (const [y, t] of [[RAIL_H, 0.06], [RAIL_H * 0.5, 0.04], [0.06, 0.12]] as const) bx(alongX ? len : t, t, alongX ? t : len, cx, y, cz, rail);
      solids.push(
        alongX
          ? new THREE.Box3(new THREE.Vector3(cx - len / 2, 0, cz - 0.05), new THREE.Vector3(cx + len / 2, WALL_TOP, cz + 0.05))
          : new THREE.Box3(new THREE.Vector3(cx - 0.05, 0, cz - len / 2), new THREE.Vector3(cx + 0.05, WALL_TOP, cz + len / 2))
      );
    }
    if (open.has(name)) {
      // posts either side of the gap, hazard-striped, and a striped edge on the deck across it
      for (const k of [-1, 1]) {
        const [px, pz] = at(k * GAP_HW);
        bx(0.08, RAIL_H, 0.08, px, RAIL_H / 2, pz, hazard);
      }
      const [mx, mz] = at(0);
      bx(alongX ? GAP_HW * 2 : 0.12, 0.006, alongX ? 0.12 : GAP_HW * 2, mx, 0.003, mz, hazard);
    }
  }
  // ---- Control post, in a corner, its buttons toward the middle of the deck
  const pcOpt = opts.panelCorner ?? 1;
  const [psx, psz] = Array.isArray(pcOpt) ? pcOpt : [pcOpt, pcOpt];
  const panelAt = new THREE.Vector3(psx * (H - 0.3), 0, psz * (H - 0.3));
  const post = new THREE.Group();
  post.position.copy(panelAt);
  post.rotation.y = Math.atan2(-psx, -psz);
  statics.add(post);
  bx(0.1, 1.0, 0.1, 0, 0.5, 0, frame, post);
  const boxG = new THREE.Group();
  boxG.position.set(0, 1.12, -0.02);
  boxG.rotation.x = -0.5;
  post.add(boxG);
  bx(0.46, 0.34, 0.16, 0, 0, 0, yellow, boxG);
  const upMat = std(0x0a4a14, 0.4, 0.1, { emissive: 0x2aff55, emissiveIntensity: 0.6 });
  const downMat = std(0x4a0a0a, 0.4, 0.1, { emissive: 0xff2a1a, emissiveIntensity: 0.6 });
  const btn = (x: number, m: THREE.Material): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 18), m);
    o.rotation.x = Math.PI / 2;
    o.position.set(x, 0, 0.09);
    boxG.add(o);
    return o;
  };
  const up = btn(-0.12, upMat);
  const down = btn(0.12, downMat);
  const [sc] = cv(128, 64);
  const tex = new THREE.CanvasTexture(sc);
  tex.colorSpace = THREE.SRGBColorSpace;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.08), new THREE.MeshBasicMaterial({ map: tex }));
  scr.position.set(0, -0.11, 0.081);
  boxG.add(scr);
  // A keypad, on a plate bolted under the box, its label above the keys
  let keypad: THREE.Mesh | null = null;
  if (opts.keypad) {
    const kpG = new THREE.Group();
    kpG.position.set(0, 0.8, 0.07);
    kpG.rotation.x = -0.35;
    post.add(kpG);
    bx(0.24, 0.3, 0.04, 0, 0, 0, std(0x3a3e44, 0.5, 0.6), kpG);
    keypad = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.27), new THREE.MeshStandardMaterial({ map: canvasTex(keypadCanvas()), roughness: 0.6 }));
    keypad.position.set(0, 0, 0.021);
    kpG.add(keypad);
  }
  // (a work lamp on top of the box)
  bx(0.3, 0.05, 0.1, 0, 1.36, -0.06, frame, post);
  const lampAt = panelAt.clone().add(new THREE.Vector3(0, 1.4, 0));
  solids.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(panelAt.x, WALL_TOP / 2, panelAt.z), new THREE.Vector3(0.36, WALL_TOP, 0.36)));
  // ---- Cargo: crates to get behind
  const crates = opts.crates ?? 0;
  const wood = std(0x6e5a3e, 0.85, 0.0);
  for (let i = 0; i < crates; i++) {
    // (against the west rail: clear of the post, the gaps in the rail and the way to the buttons)
    const cx = i === 0 ? -0.8 : -0.85;
    const cz = i === 0 ? -0.05 : 0.8;
    const s = i === 0 ? 0.8 : 0.6;
    bx(s, s, s, cx, s / 2, cz, wood);
    bx(s + 0.01, 0.06, s + 0.01, cx, s * 0.8, cz, frame);
    solids.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(cx, s / 2, cz), new THREE.Vector3(s, s, s)));
  }
  g.updateMatrixWorld(true);
  for (const o of [up, down, scr, ...(keypad ? [keypad] : [])]) g.attach(o);
  mergeStatic(g, [statics], []);
  for (const c of g.children) {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      m.userData.surface = 'metal';
      m.userData.noDecal = true;
      if (m.material === rail) m.userData.seeThrough = true;
    }
  }
  return { group: g, up, down, upMat, downMat, screen: { c: sc, tex }, keypad, wires, lampAt, solids };
}

/** A lift keypad's face: a label strip, then twelve keys. */
function keypadCanvas(): HTMLCanvasElement {
  const [c, g] = cv(168, 216);
  g.fillStyle = '#2a2e33';
  g.fillRect(0, 0, 168, 216);
  g.fillStyle = '#e8c23a';
  g.fillRect(6, 6, 156, 30);
  g.fillStyle = '#111';
  g.font = 'bold 15px Arial';
  g.textAlign = 'center';
  g.fillText('ACCESS CODE', 84, 27);
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
  keys.forEach((k, i) => {
    const x = 14 + (i % 3) * 50;
    const y = 46 + Math.floor(i / 3) * 42;
    g.fillStyle = '#c9ccd0';
    g.fillRect(x, y, 40, 34);
    g.fillStyle = '#9a9ea4';
    g.fillRect(x, y + 30, 40, 4);
    g.fillStyle = '#16181a';
    g.font = 'bold 22px Arial';
    g.fillText(k, x + 20, y + 25);
  });
  return c;
}

/** Draw a lift's display: the arrow it's going, the floor it's at. */
export function drawLiftScreen(c: HTMLCanvasElement, dir: number, floor: string, fault = false): void {
  const g = c.getContext('2d')!;
  g.fillStyle = '#05100a';
  g.fillRect(0, 0, 128, 64);
  if (fault) {
    g.fillStyle = Math.floor(performance.now() / 300) % 2 ? '#ff3a2a' : '#5a0a0a';
    g.font = 'bold 30px monospace';
    g.textAlign = 'center';
    g.fillText('FAULT', 64, 44);
    return;
  }
  g.fillStyle = '#5aff7a';
  g.font = 'bold 40px monospace';
  g.textAlign = 'center';
  g.fillText(floor, 82, 48);
  if (dir) {
    g.beginPath();
    const y = dir > 0 ? 14 : 50;
    g.moveTo(24, y);
    g.lineTo(38, 64 - y);
    g.lineTo(10, 64 - y);
    g.fill();
  }
}

// ---------------------------------------------------------------- the barrel

/** A red drum of something that goes up: ribbed, lidded, the flame diamond on its side. Origin at its base. */
/** Draw a line of text on a lift's screen: a locked keypad lift's prompt, what's been keyed. */
export function drawScreenText(c: HTMLCanvasElement, text: string, color = '#5aff7a'): void {
  const g = c.getContext('2d')!;
  g.fillStyle = '#05100a';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = color;
  g.font = `bold ${text.length > 5 ? 24 : 34}px monospace`;
  g.textAlign = 'center';
  g.fillText(text, 64, 44);
}

/**
 * The site office whiteboard: a scrawl of a rota and a few figures, and in
 * the middle, ringed, the north lift's code.
 */
export function codeBoardCanvas(code: string): HTMLCanvasElement {
  const [c, g] = cv(512, 320);
  g.fillStyle = '#f2f2ee';
  g.fillRect(0, 0, 512, 320);
  g.strokeStyle = '#9aa0a6';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 502, 310);
  g.fillStyle = '#1a3a8a';
  g.font = 'italic bold 28px Arial';
  g.textAlign = 'left';
  g.fillText('N. LIFT (LV 11) — KEYPAD', 30, 58);
  g.font = 'italic 20px Arial';
  g.fillStyle = '#3a3a3a';
  g.fillText('nights: D. / K. / M.', 30, 270);
  g.fillText('NO RIDING THE CREW LIFT!!', 250, 296);
  g.fillStyle = '#b01818';
  g.font = 'bold 96px Arial';
  g.textAlign = 'center';
  g.fillText(code.split('').join(' '), 256, 180);
  g.strokeStyle = '#b01818';
  g.lineWidth = 5;
  g.beginPath();
  g.ellipse(256, 148, 170, 66, -0.04, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** A painted sign: white letters on blue, a smaller line under them. */
export function signCanvas(text: string, sub = ''): HTMLCanvasElement {
  const [c, g] = cv(512, 160);
  g.fillStyle = '#1c3f7a';
  g.fillRect(0, 0, 512, 160);
  g.strokeStyle = '#e8e8e8';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 144);
  g.fillStyle = '#f0f0f0';
  g.textAlign = 'center';
  g.font = 'bold 60px Arial';
  g.fillText(text, 256, sub ? 82 : 100);
  if (sub) {
    g.font = 'bold 30px Arial';
    g.fillText(sub, 256, 128);
  }
  return c;
}

export function explosiveBarrel(): THREE.Group {
  const g = new THREE.Group();
  const red = std(0xa81a12, 0.5, 0.35);
  const dark = std(0x4a0c08, 0.5, 0.4);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 20), red);
  body.position.y = 0.44;
  g.add(body);
  for (const y of [0.04, 0.3, 0.58, 0.84]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.018, 6, 24), dark);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = y;
    g.add(rib);
  }
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 20), dark);
  lid.position.y = 0.885;
  g.add(lid);
  const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), std(0x777777, 0.4, 0.8));
  bung.position.set(0.14, 0.9, 0.05);
  g.add(bung);
  const [c, x] = cv(128, 128);
  x.fillStyle = '#e8b81a';
  x.translate(64, 64);
  x.rotate(Math.PI / 4);
  x.fillRect(-40, -40, 80, 80);
  x.rotate(-Math.PI / 4);
  x.fillStyle = '#111';
  x.font = 'bold 18px Arial';
  x.textAlign = 'center';
  x.fillText('FLAMMABLE', 0, 30);
  x.beginPath();
  x.moveTo(0, -30);
  x.quadraticCurveTo(16, -8, 6, 10);
  x.quadraticCurveTo(0, 0, -6, 10);
  x.quadraticCurveTo(-16, -8, 0, -30);
  x.fill();
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), new THREE.MeshStandardMaterial({ map: canvasTex(c), transparent: true, roughness: 0.7 }));
  label.position.set(0, 0.48, 0.292);
  g.add(label);
  return g;
}

// ---------------------------------------------------------------- the laser

export interface LaserModel {
  group: THREE.Group;
  /** Turned to aim: yaw on `yaw`, pitch on `pitch`. */
  yaw: THREE.Group;
  pitch: THREE.Group;
  /** The front of the lens (local to `pitch`). */
  muzzle: THREE.Object3D;
  coilMat: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
  /** The cabinet's dials and screen, lit up while it charges. */
  consoleMat: THREE.MeshStandardMaterial;
}

/**
 * An industrial cutting laser on a heavy wheeled carriage: a long emitter
 * barrel ringed with cooling fins and copper induction coils, a stepped
 * lens housing at the front, slung in a yoke on a slewing ring; a
 * capacitor cabinet behind it, fat cables between the two. Faces -Z.
 */
export function laserModel(): LaserModel {
  const g = new THREE.Group();
  const yellow = std(0xd8a818, 0.55, 0.3);
  const steel = std(0x6a7078, 0.35, 0.8);
  const dark = std(0x1c1f23, 0.5, 0.5);
  const copper = std(0xb06a30, 0.3, 0.9);
  const coilMat = std(0x401010, 0.35, 0.6, { emissive: 0xff3020, emissiveIntensity: 0 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  // Carriage: a deck on four wheels, outriggers down to pads
  add(new THREE.BoxGeometry(2.0, 0.3, 2.4), yellow, 0, 0.45, 0);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const w = add(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 16), dark, sx * 0.85, 0.28, sz * 0.85);
      w.rotation.z = Math.PI / 2;
      const arm = add(new THREE.BoxGeometry(0.7, 0.12, 0.14), yellow, sx * 1.25, 0.42, sz * 1.0);
      arm.rotation.z = sx * 0.25;
      add(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 12), dark, sx * 1.55, 0.03, sz * 1.0);
      add(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8), steel, sx * 1.55, 0.25, sz * 1.0);
    }
  // hazard stripe round the deck
  const hz = new THREE.MeshStandardMaterial({ map: canvasTex(hazardCanvas(), 6, 1) });
  for (const sz of [-1, 1]) add(new THREE.BoxGeometry(2.02, 0.1, 0.01), hz, 0, 0.5, sz * 1.205);
  // Slewing ring and yoke
  const yaw = new THREE.Group();
  yaw.position.set(0, 0.6, -0.2);
  g.add(yaw);
  add(new THREE.CylinderGeometry(0.7, 0.75, 0.2, 24), steel, 0, 0.1, 0, yaw);
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.16, 1.3, 0.5), yellow, sx * 0.72, 0.85, 0, yaw);
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 16), steel, sx * 0.72, 1.35, 0, yaw).rotation.z = Math.PI / 2;
  }
  const pitch = new THREE.Group();
  pitch.position.set(0, 1.35, 0);
  yaw.add(pitch);
  // The emitter
  const barrel = add(new THREE.CylinderGeometry(0.42, 0.46, 2.6, 28), dark, 0, 0, -0.2, pitch);
  barrel.rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) {
    const fin = add(new THREE.CylinderGeometry(0.56, 0.56, 0.04, 28), steel, 0, 0, 0.8 - i * 0.09, pitch);
    fin.rotation.x = Math.PI / 2;
  }
  for (let i = 0; i < 4; i++) {
    const coil = add(new THREE.TorusGeometry(0.47, 0.05, 8, 28), i % 2 ? copper : coilMat, 0, 0, -0.35 - i * 0.22, pitch);
    void coil;
  }
  // lens housing, stepped down to the aperture
  for (const [r, z, l] of [[0.4, -1.6, 0.3], [0.32, -1.85, 0.24], [0.24, -2.05, 0.2]] as const) {
    const s = add(new THREE.CylinderGeometry(r, r + 0.04, l, 24), steel, 0, 0, z, pitch);
    s.rotation.x = Math.PI / 2;
  }
  const lens = add(new THREE.CircleGeometry(0.16, 24), new THREE.MeshBasicMaterial({ color: 0xff5a3a }), 0, 0, -2.152, pitch);
  lens.rotation.y = Math.PI;
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, -2.2);
  pitch.add(muzzle);
  // the rear: a heat-sink block, handles for the operator
  add(new THREE.BoxGeometry(0.7, 0.7, 0.4), dark, 0, 0, 1.25, pitch);
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.72, 0.03, 0.42), steel, 0, -0.3 + i * 0.12, 1.25, pitch);
  for (const sx of [-1, 1]) {
    const h = add(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), dark, sx * 0.3, -0.1, 1.6, pitch);
    h.rotation.x = Math.PI / 2;
  }
  // The capacitor cabinet behind, and the cables
  const consoleMat = std(0x0a1a10, 0.4, 0.2, { emissive: 0x30ff70, emissiveIntensity: 0.3 });
  add(new THREE.BoxGeometry(1.0, 1.6, 0.7), std(0x3a4450, 0.55, 0.4), 0, 0.8, 2.1);
  add(new THREE.BoxGeometry(0.6, 0.35, 0.02), consoleMat, 0, 1.2, 1.74);
  for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16), copper, -0.3 + i * 0.3, 0.75, 1.745).rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 14), std(0x2a3240, 0.4, 0.5), -0.3 + i * 0.2, 1.85, 2.1);
  for (const sx of [-0.25, 0.25]) {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(sx, 0.9, 1.75), new THREE.Vector3(sx * 1.4, 0.55, 1.2), new THREE.Vector3(sx, 1.4, 0.6), new THREE.Vector3(sx * 0.6, 1.95, 0.9)]);
    add(new THREE.TubeGeometry(curve, 24, 0.045, 8, false), dark, 0, 0, 0);
  }
  // The charge's glow at the lens
  const [gc, gg] = cv(64, 64);
  const grd = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,120,80,0.6)');
  grd.addColorStop(1, 'rgba(255,40,20,0)');
  gg.fillStyle = grd;
  gg.fillRect(0, 0, 64, 64);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  glow.scale.setScalar(0.1);
  muzzle.add(glow);
  return { group: g, yaw, pitch, muzzle, coilMat, glow, consoleMat };
}

// ---------------------------------------------------------------- the pintle gun

export interface MountedGun {
  group: THREE.Group;
  yaw: THREE.Group;
  pitch: THREE.Group;
  /** Muzzle, local to `pitch`. */
  muzzle: THREE.Vector3;
  /** Where the gunner stands (local to the group), facing -Z when yaw is 0. */
  stand: THREE.Vector3;
}

/** A belt-fed machine gun on a tripod pintle, a steel shield on it, the ammo can, the belt. Faces -Z. */
export function mountedGun(): MountedGun {
  const g = new THREE.Group();
  const dark = std(0x1a1c20, 0.45, 0.6);
  const steel = std(0x3a3f46, 0.5, 0.5);
  const olive = std(0x3c4630, 0.7, 0.2);
  const brass = std(0xc9a040, 0.3, 0.9);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  // Tripod
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = add(new THREE.CylinderGeometry(0.03, 0.035, 1.05, 8), steel, Math.sin(a) * 0.3, 0.48, Math.cos(a) * 0.3);
    leg.rotation.set(Math.cos(a) * 0.55, 0, -Math.sin(a) * 0.55);
    add(new THREE.BoxGeometry(0.1, 0.03, 0.1), steel, Math.sin(a) * 0.58, 0.015, Math.cos(a) * 0.58);
  }
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 10), steel, 0, 0.95, 0);
  const yaw = new THREE.Group();
  yaw.position.set(0, 1.1, 0);
  g.add(yaw);
  add(new THREE.BoxGeometry(0.12, 0.12, 0.2), steel, 0, 0, 0, yaw);
  const pitch = new THREE.Group();
  pitch.position.set(0, 0.08, 0);
  yaw.add(pitch);
  add(new THREE.BoxGeometry(0.13, 0.15, 0.78), dark, 0, 0.02, 0.0, pitch);
  add(new THREE.BoxGeometry(0.1, 0.04, 0.6), steel, 0, 0.11, -0.02, pitch);
  const barrel = add(new THREE.CylinderGeometry(0.03, 0.035, 0.9, 12), dark, 0, 0.0, -0.82, pitch);
  barrel.rotation.x = Math.PI / 2;
  const jacket = add(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 12), steel, 0, 0.0, -0.58, pitch);
  jacket.rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) add(new THREE.BoxGeometry(0.02, 0.02, 0.02), dark, Math.cos(i) * 0.056, Math.sin(i) * 0.056, -0.58, pitch);
  const flash = add(new THREE.CylinderGeometry(0.04, 0.03, 0.1, 10), dark, 0, 0, -1.3, pitch);
  flash.rotation.x = Math.PI / 2;
  // spade grips and the butterfly trigger
  for (const sx of [-1, 1]) {
    const gr = add(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8), olive, sx * 0.1, -0.02, 0.44, pitch);
    gr.rotation.x = -0.3;
  }
  add(new THREE.BoxGeometry(0.22, 0.03, 0.03), steel, 0, 0.04, 0.42, pitch);
  // the shield, a little dished
  const shield = add(new THREE.BoxGeometry(0.85, 0.5, 0.04), std(0x2f353c, 0.6, 0.5), 0, 0.12, -0.36, pitch);
  shield.rotation.x = -0.08;
  shield.userData.surface = 'metal';
  add(new THREE.BoxGeometry(0.16, 0.1, 0.05), dark, 0, 0.0, -0.37, pitch);
  // ammo can and belt
  add(new THREE.BoxGeometry(0.26, 0.2, 0.16), olive, 0.22, -0.08, 0.0, pitch);
  for (let i = 0; i < 8; i++) {
    const r = add(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 6), brass, 0.12 - i * 0.012, -0.0 - i * 0.004, -0.04 + i * 0.002, pitch);
    r.rotation.z = Math.PI / 2;
  }
  return { group: g, yaw, pitch, muzzle: new THREE.Vector3(0, 0, -1.36), stand: new THREE.Vector3(0, 0, 0.85) };
}

// ---------------------------------------------------------------- the disco

export interface DiscoHead {
  /** Turns about Y (the yoke), then `tilt` about X: the beam leaves the lens along -Y. */
  pan: THREE.Object3D;
  tilt: THREE.Object3D;
  beam: THREE.Mesh;
  /** Where the beam lands on the deck: a pool of its colour. */
  spot: THREE.Mesh;
  lens: THREE.MeshBasicMaterial;
  color: THREE.Color;
}

export interface DiscoRig {
  group: THREE.Group;
  ball: THREE.Object3D;
  /** The moving heads on the truss, swung by the scene. */
  heads: DiscoHead[];
  /** The mirror ball's light thrown round the deck: turned with it. */
  glints: THREE.Points;
  /** The speakers' woofers, pumped in time. */
  woofers: THREE.Object3D[];
  /** Fairy lights, their material flashed. */
  bulbs: THREE.MeshBasicMaterial[];
  /** The rocket launcher, leant against a speaker (local). */
  launcher: THREE.Object3D;
  /** Where each of the crew stands on the deck (local): the DJ second. */
  spots: THREE.Vector3[];
}

/** Box truss: two silver chords down each face and a zigzag between, the rest see-through. */
function trussCanvas(): HTMLCanvasElement {
  const [c, g] = cv(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = '#c8ccd2';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(4, 0);
  g.lineTo(4, 64);
  g.moveTo(60, 0);
  g.lineTo(60, 64);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(4, 0);
  g.lineTo(60, 32);
  g.lineTo(4, 64);
  g.stroke();
  return c;
}

/** A soft pool of light, white in the middle to nothing at the edge. */
function poolCanvas(): HTMLCanvasElement {
  const [c, g] = cv(64, 64);
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** A beam's falloff: bright at the lens, nothing by the deck. */
function beamCanvas(): HTMLCanvasElement {
  const [c, g] = cv(4, 64);
  const r = g.createLinearGradient(0, 0, 0, 64);
  r.addColorStop(0, '#ffffff');
  r.addColorStop(0.35, '#7a7a7a');
  r.addColorStop(1, '#000000');
  g.fillStyle = r;
  g.fillRect(0, 0, 4, 64);
  return c;
}

/**
 * The crew's party on their lift. Truss stands up off three corners of the
 * deck (the fourth is the lift's control post) with a top chord along the
 * east and south sides and one corner to corner across the middle: the
 * mirror ball hangs off that on a chain, four moving heads hang under the
 * others, their beams landing as pools of colour on the deck. Speaker stacks
 * against the east rail, the DJ's table against the south one, the beer
 * between the speakers, fairy lights round the rail; the north and west
 * gaps in the rail, the way on and off, left clear. And, leant on a
 * speaker, the rocket launcher they took off Calamity Company's armoury.
 */
export function discoRig(launcherModel: THREE.Object3D): DiscoRig {
  const g = new THREE.Group();
  const black = std(0x111214, 0.6, 0.2);
  const grille = std(0x26282c, 0.8, 0.3);
  const alu = std(0xb8bcc2, 0.35, 0.85);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  // ---- Truss: three towers, three top chords (all one mesh)
  const T = 0.22;
  const TOP = 2.95;
  const trussMat = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(trussCanvas()), color: 0xffffff, roughness: 0.35, metalness: 0.8, alphaTest: 0.5, side: THREE.DoubleSide });
  const parts: THREE.BufferGeometry[] = [];
  /** A truss length from a to b, its texture repeating every quarter metre along it. */
  const truss = (a: THREE.Vector3, b: THREE.Vector3): void => {
    const len = a.distanceTo(b);
    const geo = new THREE.BoxGeometry(T, len, T);
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const across = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
      uv.setXY(i, across / T + 0.5, p.getY(i) / 0.25);
    }
    const dir = b.clone().sub(a).normalize();
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(geo);
  };
  const C = 1.1;
  const NE = new THREE.Vector3(C, 0, -C);
  const SE = new THREE.Vector3(C, 0, C);
  const SW = new THREE.Vector3(-C, 0, C);
  for (const p of [NE, SE, SW]) {
    truss(p.clone(), p.clone().setY(TOP + T / 2));
    add(new THREE.BoxGeometry(0.4, 0.03, 0.4), alu, p.x, 0.015, p.z);
  }
  const top = (p: THREE.Vector3): THREE.Vector3 => p.clone().setY(TOP);
  truss(top(NE), top(SE));
  truss(top(SE), top(SW));
  truss(top(SW), top(NE));
  const tm = new THREE.Mesh(mergeGeometries(parts, false)!, trussMat);
  tm.userData.seeThrough = true;
  g.add(tm);
  // ---- The mirror ball, on a chain off the diagonal chord
  const ball = new THREE.Group();
  ball.position.set(0, TOP - 0.62, 0);
  g.add(ball);
  add(new THREE.BoxGeometry(0.12, 0.06, 0.12), alu, 0, TOP - T / 2 - 0.03, 0);
  add(new THREE.CylinderGeometry(0.01, 0.01, 0.36, 4), std(0x999999, 0.3, 0.9), 0, TOP - 0.32, 0);
  const facets = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.2, 2),
    new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.08, metalness: 1, flatShading: true, emissive: 0x556070, emissiveIntensity: 0.7 })
  );
  ball.add(facets);
  // Its glints round the deck and the crew: points turned with the ball
  const gp: number[] = [];
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.3 + Math.random() * 1.0;
    gp.push(Math.cos(a) * r, 0.02 + Math.random() * 1.9, Math.sin(a) * r);
  }
  const glintGeo = new THREE.BufferGeometry();
  glintGeo.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
  const glints = new THREE.Points(
    glintGeo,
    new THREE.PointsMaterial({ size: 0.06, map: new THREE.CanvasTexture(poolCanvas()), color: 0xdfe8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
  );
  glints.position.y = 0;
  g.add(glints);
  // ---- Moving heads, clamped under the chords, each throwing a coloured beam onto the deck
  const beamTex = new THREE.CanvasTexture(beamCanvas());
  const poolTex = new THREE.CanvasTexture(poolCanvas());
  const beamGeo = new THREE.ConeGeometry(0.3, 1, 18, 1, true);
  beamGeo.translate(0, -0.5, 0);
  const heads: DiscoHead[] = [];
  const mounts = [
    new THREE.Vector3(C, TOP - T / 2, -0.4),
    new THREE.Vector3(C, TOP - T / 2, 0.45),
    new THREE.Vector3(0.35, TOP - T / 2, C),
    new THREE.Vector3(-0.5, TOP - T / 2, C)
  ];
  const cols = [0xff2a8a, 0x2affd0, 0xffd02a, 0x8a3aff];
  mounts.forEach((m, i) => {
    add(new THREE.BoxGeometry(0.1, 0.06, 0.26), black, m.x, m.y - 0.03, m.z);
    const pan = new THREE.Group();
    pan.position.set(m.x, m.y - 0.06, m.z);
    g.add(pan);
    // the yoke: a base, two arms
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 14), black, 0, -0.035, 0, pan);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.025, 0.2, 0.06), black, s * 0.1, -0.16, 0, pan);
    const tilt = new THREE.Group();
    tilt.position.set(0, -0.22, 0);
    pan.add(tilt);
    // the head: a can, its lens at the bottom
    const can = add(new THREE.CylinderGeometry(0.075, 0.09, 0.2, 14), grille, 0, 0, 0, tilt);
    void can;
    const lens = new THREE.MeshBasicMaterial({ color: cols[i] });
    add(new THREE.CircleGeometry(0.068, 14).rotateX(Math.PI / 2), lens, 0, -0.101, 0, tilt);
    const color = new THREE.Color(cols[i]);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, map: beamTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    beam.position.y = -0.1;
    beam.userData.seeThrough = true;
    tilt.add(beam);
    const spot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, map: poolTex, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    spot.renderOrder = 2;
    spot.userData.seeThrough = true;
    g.add(spot);
    heads.push({ pan, tilt, beam, spot, lens, color });
  });
  // ---- Speaker stacks against the east rail, facing in
  const woofers: THREE.Object3D[] = [];
  for (const z of [-0.45, 0.5]) {
    const stack = new THREE.Group();
    stack.position.set(0.92, 0, z);
    stack.rotation.y = Math.PI / 2;
    g.add(stack);
    add(new THREE.BoxGeometry(0.6, 1.2, 0.5), black, 0, 0.6, 0, stack);
    add(new THREE.BoxGeometry(0.54, 1.1, 0.02), grille, 0, 0.6, -0.255, stack);
    for (const [y, r] of [[0.38, 0.19], [0.85, 0.11]] as const) {
      const cone = add(new THREE.CylinderGeometry(r, r * 0.6, 0.06, 20), std(0x0a0a0a, 0.7, 0.1), 0, y, -0.275, stack);
      cone.rotation.x = Math.PI / 2;
      woofers.push(cone);
      add(new THREE.TorusGeometry(r, 0.015, 6, 20), std(0x666666, 0.3, 0.8), 0, y, -0.27, stack);
    }
    add(new THREE.BoxGeometry(0.48, 0.38, 0.42), black, 0, 1.39, 0, stack);
    const tw = add(new THREE.CylinderGeometry(0.08, 0.05, 0.06, 16), grille, 0, 1.39, -0.22, stack);
    tw.rotation.x = Math.PI / 2;
  }
  // The beer, between them
  add(new THREE.BoxGeometry(0.32, 0.28, 0.3), std(0x1d5a2a, 0.7, 0.1), 0.98, 0.14, 0.03);
  for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8), std(0x5a3a10, 0.15, 0.1, { transparent: true, opacity: 0.85 }), 0.9 + (i % 2) * 0.12, 0.36, -0.06 + Math.floor(i / 2) * 0.09);
  // ---- The DJ's table against the south rail: decks and a laptop
  const tz = 0.98;
  add(new THREE.BoxGeometry(1.1, 0.05, 0.46), std(0x2a2a2a, 0.5, 0.4), -0.1, 0.95, tz);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.95, 0.42), std(0x2a2a2a, 0.5, 0.4), -0.1 + sx * 0.51, 0.475, tz);
  for (const sx of [-0.4, 0.2]) {
    add(new THREE.BoxGeometry(0.34, 0.06, 0.32), black, sx, 1.0, tz);
    const plat = add(new THREE.CylinderGeometry(0.12, 0.12, 0.015, 24), std(0x111111, 0.2, 0.3), sx, 1.04, tz);
    plat.userData.spin = true;
  }
  add(new THREE.BoxGeometry(0.2, 0.05, 0.28), std(0x333333, 0.4, 0.5), -0.1, 1.0, tz);
  const lap = add(new THREE.BoxGeometry(0.3, 0.2, 0.01), std(0x777777, 0.3, 0.7), -0.1, 1.12, tz + 0.12);
  lap.rotation.x = -0.3;
  // ---- Party lights round the top rail
  const bulbs: THREE.MeshBasicMaterial[] = [0xff4a4a, 0x4aff7a, 0x4a9aff, 0xffd24a].map((c) => new THREE.MeshBasicMaterial({ color: c }));
  const H = LIFT_W / 2 - 0.04;
  for (let i = 0; i < 28; i++) {
    const t = i / 28;
    const side = Math.floor(t * 4);
    const u = (t * 4 - side) * 2 - 1;
    const p = side === 0 ? [u * H, -H] : side === 1 ? [H, u * H] : side === 2 ? [-u * H, H] : [-H, -u * H];
    add(new THREE.SphereGeometry(0.03, 6, 4), bulbs[i % 4], p[0], 1.12 + Math.sin(t * Math.PI * 8) * 0.03, p[1]);
  }
  // ---- The launcher, leant on the north speaker
  launcherModel.position.set(0.55, 0.5, -0.9);
  launcherModel.rotation.set(0, Math.PI / 2, 0);
  launcherModel.rotateX(1.15);
  g.add(launcherModel);
  // (the rocket man by the launcher; the DJ at the decks; three dancing round them toward the east and south,
  // the north-west quarter left clear: from the way on in the north rail to the one in the west, and the buttons)
  const spots = [new THREE.Vector3(0.55, 0, -0.72), new THREE.Vector3(-0.1, 0, 0.45), new THREE.Vector3(0.56, 0, -0.02), new THREE.Vector3(-0.62, 0, 0.5), new THREE.Vector3(0.48, 0, 0.56)];
  return { group: g, ball, heads, glints, woofers, bulbs, launcher: launcherModel, spots };
}
