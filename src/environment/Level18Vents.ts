import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';
import { controlConsole, warningSign, barrel, electricalBox } from './MechanicalProps';
import { canvasTex, signCanvas } from './Level18Props';
import { mergeStatic } from './mergeStatic';

/**
 * Level 18's way round the bridge. They're hanging a footbridge right across
 * the shaft over level 20, and no lift gets past it: off onto a gangway, in
 * at the north wall's door to the bridge gang's store, whose own way out
 * won't budge; out through the vent low in its wall; along the duct into the
 * tower's main air shaft, where the updraft holds him up and, if he hangs
 * about in it, carries him into the exhaust fans; out at the far end into
 * the fan control room behind the east wall, one level up, and from its door
 * onto the east lift. By then the bridge has been hauled up out of the way.
 */

/** The gangway and the store: level 20. The fan room: level 21. */
export const Y20 = 110;
export const Y21 = 115.5;

export interface AnnexKit {
  M: Record<string, THREE.Material>;
  group: THREE.Group;
  shootables: THREE.Object3D[];
  mat(name: string, m: THREE.Material, f?: { shoot?: boolean; occlude?: boolean; surface?: string; tile?: number }): THREE.Material;
  add(m: THREE.Material, g: THREE.BufferGeometry): void;
  solid(m: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, collide?: boolean): void;
  block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider;
  place(o: THREE.Object3D, x: number, y: number, z: number, yaw?: number, merge?: boolean): THREE.Object3D;
  crownY: number;
}

export interface Grille {
  mesh: THREE.Group;
  collider: Collider;
  /** Its middle, and which way it comes off (into the room). */
  at: THREE.Vector3;
  out: THREE.Vector3;
}

export interface Annex {
  /** The gangway door and the fan room's: where he stands to open each. */
  northDoor: THREE.Vector3;
  eastDoor: THREE.Vector3;
  /** The store's own way out: its leaf (it shifts in its frame, no more), and where he tries it from. */
  stuck: { leaf: THREE.Group; at: THREE.Vector3 };
  grilleA: Grille;
  grilleB: Grille;
  span: { group: THREE.Group; cables: THREE.Mesh; welds: THREE.Vector3[]; light: THREE.PointLight };
  air: {
    x0: number;
    x1: number;
    z0: number;
    z1: number;
    /** The wall down the middle: up one side of it, round its end, back down the other. */
    wallZ: number;
    wallX: number;
    baffleX: [number, number];
    /** The exhaust fans' blades. */
    topY: number;
    ledges: { x0: number; x1: number; z0: number; z1: number; y: number }[];
    intakes: THREE.Group[];
    exhausts: THREE.Group[];
    alarms: THREE.PointLight[];
    alarmMat: THREE.MeshStandardMaterial;
    /** What's caught in the air with him. */
    litter: THREE.Object3D[];
  };
  fanGuards: { pos: THREE.Vector3; yaw: number }[];
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
};
/** A round bar between two points. */
export const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number, n = 8): THREE.BufferGeometry => {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), n);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
};

function cv(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Galvanised sheet: spangled, brushed, a folded seam and its rivets every so often. */
function sheetCanvas(): HTMLCanvasElement {
  const [c, g] = cv(512, 512);
  g.fillStyle = '#8f979c';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const v = 120 + Math.random() * 70;
    g.fillStyle = `rgba(${v},${v + 6},${v + 10},0.16)`;
    g.beginPath();
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    for (let k = 0; k < 5; k++) g.lineTo(x + (Math.random() - 0.5) * 46, y + (Math.random() - 0.5) * 46);
    g.fill();
  }
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 512;
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, 'rgba(70,50,34,0)');
    gr.addColorStop(0.5, `rgba(70,50,34,${0.1 + Math.random() * 0.12})`);
    gr.addColorStop(1, 'rgba(70,50,34,0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 2 + Math.random() * 9, 512);
  }
  for (const y of [0, 256]) {
    g.fillStyle = '#4d5357';
    g.fillRect(0, y, 512, 9);
    g.fillStyle = '#c2c9cd';
    g.fillRect(0, y + 9, 512, 5);
    for (let x = 16; x < 512; x += 32) {
      g.fillStyle = '#5d6468';
      g.beginPath();
      g.arc(x, y + 24, 4.5, 0, 7);
      g.fill();
      g.fillStyle = '#c9d0d4';
      g.beginPath();
      g.arc(x - 1, y + 23, 2.4, 0, 7);
      g.fill();
    }
  }
  return c;
}

/** The bridge gang's drawing: the span across the shaft, its cables, its measurements. */
function planCanvas(): HTMLCanvasElement {
  const [c, g] = cv(640, 420);
  g.fillStyle = '#1d4a86';
  g.fillRect(0, 0, 640, 420);
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.lineWidth = 1;
  for (let i = 0; i < 640; i += 20) g.strokeRect(i, 0, 20, 420);
  for (let i = 0; i < 420; i += 20) g.strokeRect(0, i, 640, 20);
  g.strokeStyle = '#eaf2ff';
  g.fillStyle = '#eaf2ff';
  g.lineWidth = 3;
  g.strokeRect(14, 14, 612, 392);
  // the shaft's walls, the span between them, its cables up to the crown
  g.fillRect(90, 60, 14, 300);
  g.fillRect(536, 60, 14, 300);
  g.fillRect(90, 60, 460, 10);
  g.strokeRect(110, 210, 420, 22);
  g.beginPath();
  for (let x = 110; x < 530; x += 30) {
    g.moveTo(x, 232);
    g.lineTo(x + 15, 210);
    g.lineTo(x + 30, 232);
  }
  for (const x of [230, 410]) {
    g.moveTo(x, 210);
    g.lineTo(x, 70);
  }
  g.stroke();
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(110, 262);
  g.lineTo(530, 262);
  g.stroke();
  g.font = 'bold 17px Arial';
  g.textAlign = 'center';
  g.fillText('17.6 m', 320, 282);
  g.font = 'bold 24px Arial';
  g.fillText('CROSS-SHAFT FOOTBRIDGE — LEVEL 20', 320, 45);
  g.font = 'bold 15px Arial';
  g.textAlign = 'left';
  g.fillText('ALL LIFTS HELD BELOW UNTIL SPAN IS HOISTED', 120, 330);
  g.fillText('STORE DOOR B STILL SEIZED — DO NOT USE', 120, 352);
  return c;
}

/** The fan room's mimic board: air in at the bottom, up, out at the top. */
function mimicCanvas(): HTMLCanvasElement {
  const [c, g] = cv(512, 384);
  g.fillStyle = '#10161a';
  g.fillRect(0, 0, 512, 384);
  g.strokeStyle = '#3ad0ff';
  g.lineWidth = 4;
  g.strokeRect(150, 60, 210, 260);
  g.beginPath();
  g.moveTo(150, 190);
  g.lineTo(290, 190);
  g.stroke();
  const fan = (x: number, y: number, col: string): void => {
    g.strokeStyle = col;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(x, y, 20, 0, 7);
    g.stroke();
    g.fillStyle = col;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.moveTo(x, y);
      g.arc(x, y, 17, (k * Math.PI) / 2, (k * Math.PI) / 2 + 0.7);
      g.fill();
    }
  };
  for (const x of [190, 255, 320]) {
    fan(x, 88, '#ff5a3a');
    fan(x, 292, '#4aff8a');
  }
  g.fillStyle = '#3ad0ff';
  for (const [x, y] of [[190, 235], [255, 235], [325, 235], [325, 150], [255, 150], [190, 150]] as const) {
    g.beginPath();
    g.moveTo(x, y - 14);
    g.lineTo(x + 11, y + 6);
    g.lineTo(x - 11, y + 6);
    g.fill();
  }
  g.font = 'bold 22px Arial';
  g.textAlign = 'center';
  g.fillStyle = '#dfe8ec';
  g.fillText('MAIN AIR SHAFT', 256, 34);
  g.font = 'bold 15px Arial';
  g.fillStyle = '#ff8a6a';
  g.fillText('EXHAUST — 100%', 430, 92);
  g.fillStyle = '#7affb0';
  g.fillText('INTAKE — 100%', 430, 296);
  g.fillStyle = '#dfe8ec';
  g.fillText('PERSONNEL IN SHAFT: 0', 256, 362);
  return c;
}

/** Builders' netting: green mesh, frayed. */
export function nettingCanvas(): HTMLCanvasElement {
  const [c, g] = cv(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(70,150,96,0.95)';
  g.lineWidth = 2.2;
  for (let i = 0; i <= 256; i += 9) {
    g.beginPath();
    g.moveTo(i + Math.sin(i) * 1.5, 0);
    g.lineTo(i, 256);
    g.moveTo(0, i);
    g.lineTo(256, i + Math.sin(i * 2) * 1.5);
    g.stroke();
  }
  return c;
}

/** A slatted steel cover for a vent `w` × `h`, facing +Z, its middle at the origin. */
function grilleModel(w: number, h: number, steel: THREE.Material, dark: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const b = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: THREE.Material): THREE.Mesh => {
    const o = new THREE.Mesh(box(x0, y0, z0, x1, y1, z1), m);
    o.userData.surface = 'metal';
    g.add(o);
    return o;
  };
  const t = 0.07;
  b(-w / 2 - t, h / 2 - 0.02, -0.02, w / 2 + t, h / 2 + t, 0.04, steel);
  b(-w / 2 - t, -h / 2, -0.02, w / 2 + t, -h / 2 + t, 0.04, steel);
  for (const s of [-1, 1]) b(s * (w / 2 + t), -h / 2, -0.02, s * (w / 2 - 0.02), h / 2, 0.04, steel);
  const n = Math.round(h / 0.1);
  for (let i = 1; i < n; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, 0.09), dark);
    s.position.set(0, -h / 2 + (i / n) * h, 0);
    s.rotation.x = 0.7;
    s.userData.surface = 'metal';
    g.add(s);
  }
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 6), dark);
      s.rotation.x = Math.PI / 2;
      s.position.set(sx * (w / 2 + t / 2), sy * (h / 2 - 0.05), 0.05);
      g.add(s);
    }
  return g;
}

/**
 * What's behind a fan's blades: its housing going away into the dark, ring
 * inside ring of it, rivets round each, a little light of `c`'s colour caught
 * on the near ones, a cross of struts, nothing to be seen at the end of it.
 */
function wellCanvas(c: [number, number, number], sky?: [string, string]): HTMLCanvasElement {
  const [cn, g] = cv(512, 512);
  g.fillStyle = '#050607';
  g.fillRect(0, 0, 512, 512);
  const rgb = (k: number): string => `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;
  const N = 8;
  for (let i = 0; i < N; i++) {
    const r = 256 * Math.pow(0.79, i);
    const k = Math.pow(1 - i / N, 2.1);
    // the length of duct between two flanges: lit on one side more than the other
    const grd = g.createLinearGradient(256 - r, 256 - r, 256 + r, 256 + r);
    grd.addColorStop(0, rgb(0.62 * k));
    grd.addColorStop(0.5, rgb(0.26 * k));
    grd.addColorStop(1, rgb(0.4 * k));
    g.fillStyle = grd;
    g.beginPath();
    g.arc(256, 256, r, 0, Math.PI * 2);
    g.fill();
    // the flange, its shadow, its rivets
    g.lineWidth = Math.max(1, 9 * (r / 256));
    g.strokeStyle = rgb(0.95 * k);
    g.beginPath();
    g.arc(256, 256, r * 0.96, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = `rgba(0,0,0,0.6)`;
    g.beginPath();
    g.arc(256, 256, r * 0.91, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = rgb(0.4 * k);
    for (let a = 0; a < 24; a++) {
      g.beginPath();
      g.arc(256 + Math.cos((a / 24) * Math.PI * 2) * r * 0.96, 256 + Math.sin((a / 24) * Math.PI * 2) * r * 0.96, 2.6 * (r / 256), 0, Math.PI * 2);
      g.fill();
    }
  }
  g.fillStyle = '#030404';
  g.beginPath();
  g.arc(256, 256, 256 * Math.pow(0.79, N), 0, Math.PI * 2);
  g.fill();
  // the light at the far end of it, and what it does to the dirty air on the way
  if (sky) {
    const gl = g.createRadialGradient(256, 256, 10, 256, 256, 250);
    gl.addColorStop(0, sky[0]);
    gl.addColorStop(0.34, sky[1]);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = gl;
    g.fillRect(0, 0, 512, 512);
    g.fillRect(0, 0, 512, 512);
    g.globalCompositeOperation = 'source-over';
  }
  g.strokeStyle = sky ? '#0a0706' : rgb(0.16);
  g.lineWidth = sky ? 11 : 7;
  for (const a of [0.6, 0.6 + Math.PI / 2]) {
    g.beginPath();
    g.moveTo(256 + Math.cos(a) * 118, 256 + Math.sin(a) * 118);
    g.lineTo(256 - Math.cos(a) * 118, 256 - Math.sin(a) * 118);
    g.stroke();
  }
  return cn;
}

/** A big axial fan lying flat, `r` across its blades, a motor in the middle: its blades turn about Y. */
function fanModel(r: number, blade: THREE.Material, steel: THREE.Material, hot: boolean): THREE.Group {
  const rotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.24, 0.5, 18), steel);
  rotor.add(hub);
  const n = hot ? 7 : 5;
  for (let k = 0; k < n; k++) {
    const g = new THREE.BoxGeometry(r * 0.8, 0.035, r * 0.34, 6, 1, 1);
    const p = g.getAttribute('position');
    // Twisted along its length, wider at the tip
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / (r * 0.8) + 0.5;
      const a = 0.75 - u * 0.45;
      const z = p.getZ(i) * (0.7 + u * 0.6);
      const y = p.getY(i);
      p.setXYZ(i, p.getX(i) + r * 0.58, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a));
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, blade);
    m.rotation.y = (k / n) * Math.PI * 2;
    rotor.add(m);
  }
  return rotor;
}

export function buildAnnex(K: AnnexKit): Annex {
  const M = K.M;
  K.mat('duct', new THREE.MeshStandardMaterial({ map: canvasTex(sheetCanvas()), color: 0xb4bcc2, roughness: 0.42, metalness: 0.55 }), { surface: 'metal', tile: 1.6 });
  K.mat('glowGreen', new THREE.MeshStandardMaterial({ color: 0x0a2a14, emissive: 0x2aff7a, emissiveIntensity: 1.6 }), { shoot: false, occlude: false });
  K.mat('sack', new THREE.MeshStandardMaterial({ color: 0x9a9284, roughness: 0.95 }));
  K.mat('wood', new THREE.MeshStandardMaterial({ color: 0x7a5c38, roughness: 0.85 }), { surface: 'wood' });
  K.mat('orange', new THREE.MeshStandardMaterial({ color: 0xd8581a, roughness: 0.6 }), { surface: 'metal' });
  const light = (x: number, y: number, z: number, k = 9, d = 9, c = 0xeef3ff): THREE.PointLight => {
    const l = new THREE.PointLight(c, k, d, 1.4);
    l.position.set(x, y, z);
    K.group.add(l);
    return l;
  };
  const lampAt = (x: number, y: number, z: number, w = 0.3): void => K.add(M.lamp, box(x - w, y - 0.05, z - 0.12, x + w, y, z + 0.12));
  const poster = (c: HTMLCanvasElement, w: number, h: number, x: number, y: number, z: number, yaw: number, glow = 0): void => {
    const map = canvasTex(c);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.7, ...(glow ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow } : {}) }));
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    K.group.add(m);
  };
  const collide = (x: number, y: number, z: number, r: number, h: number): void => void K.block(x - r, y, z - r, x + r, y + h, z + r);

  // ================================================================ the gangway: off the middle lift, over the north shaft, to the wall
  {
    const y = Y20;
    const z0 = -1.33;
    const z1 = -9;
    K.solid(M.grating, -0.9, y - 0.05, z1, 0.9, y, z0, false);
    K.block(-0.9, y - 0.3, z1, 0.9, y, z0);
    for (const s of [-1, 1]) {
      K.add(M.steel, box(s * 0.9, y - 0.25, z1, s * 0.8, y - 0.05, z0));
      for (const yy of [1.05, 0.55]) K.add(M.yellow, box(s * 0.9 - 0.03, y + yy - 0.03, z1, s * 0.9 + 0.03, y + yy + 0.03, z0));
      K.add(M.yellow, box(s * 0.9 - 0.015, y, z1, s * 0.9 + 0.015, y + 0.12, z0));
      for (let i = 0; i <= 6; i++) {
        const z = z0 + ((z1 - z0) * i) / 6 + (i === 0 ? -0.03 : i === 6 ? 0.03 : 0);
        K.add(M.yellow, box(s * 0.9 - 0.03, y, z - 0.03, s * 0.9 + 0.03, y + 1.08, z + 0.03));
      }
      K.block(s * 0.9 - 0.05, y, z1, s * 0.9 + 0.05, y + 2.4, z0);
      // propped off the wall below
      K.add(M.steel, bar(V(s * 0.8, y - 0.2, -5.2), V(s * 0.8, y - 3.4, -8.95), 0.06));
    }
    for (let i = 0; i <= 8; i++) K.add(M.steel, box(-0.85, y - 0.16, z0 - i * 0.93 - 0.04, 0.85, y - 0.06, z0 - i * 0.93 + 0.04));
    K.add(M.hazard, box(-0.9, y + 0.002, z0 - 0.3, 0.9, y + 0.008, z0));
    // caution tape's posts and a lamp or two along it
    for (const z of [-3.6, -7]) {
      const at = V(-0.9, y + 1.08, z);
      K.add(M.steel, bar(at, at.clone().add(V(0, 0.95, 0)), 0.02));
      K.add(M.lamp, box(-0.98, y + 2.0, z - 0.14, -0.82, y + 2.08, z + 0.14));
    }
    light(-0.7, y + 2.0, -5.2, 8, 9);
    poster(signCanvas('BRIDGE WORKS', 'LEVEL 20 — GANG ONLY'), 1.9, 0.6, 0, y + 3.35, -8.72, 0);
  }

  // ================================================================ the store, whose own door won't budge
  const VENT_H = 1.25;
  const stuck: Annex['stuck'] = { leaf: new THREE.Group(), at: V(-2.5, Y20 + 1.2, -12.2) };
  let grilleA: Grille;
  {
    const y = Y20;
    const [x0, x1, zf, zb, h] = [-3, 3, -9.5, -15, 3.2];
    K.solid(M.floor, x0 - 0.3, y - 0.4, zb - 0.3, x1 + 0.3, y, -9);
    K.solid(M.darkConcrete, x0 - 0.3, y + h, zb - 0.3, x1 + 0.3, y + h + 0.3, zf);
    K.solid(M.wall, x0 - 0.3, y, zb - 0.3, x1 + 0.3, y + h, zb);
    K.solid(M.wall, x0 - 0.3, y, zb, x0, y + h, zf);
    K.solid(M.wall, x1, y, zb, x1 + 0.3, y + h, -13.6);
    K.solid(M.wall, x1, y, -12.4, x1 + 0.3, y + h, zf);
    K.solid(M.wall, x1, y + VENT_H, -13.6, x1 + 0.3, y + h, -12.4);
    // painted to shoulder height, a line along the top of it
    for (const [a, b, c, d] of [[x0, zb, x0 + 0.012, zf], [x0, zb, x1, zb + 0.012]] as const) {
      K.add(M.pipe, box(a, y, b, c, y + 1.15, d));
      K.add(M.yellow, box(a, y + 1.15, b, c + 0.002, y + 1.2, d + 0.002));
    }
    lampAt(-1, y + h, -12.2, 0.6);
    lampAt(1.4, y + h, -12.2, 0.6);
    light(0, y + 2.7, -12, 16, 11);
    // pipes over the ceiling, a duct along the back (to where the vent goes)
    for (const [z, r] of [[-10.2, 0.07], [-10.5, 0.05], [-10.75, 0.05]] as const) K.add(M.pipe, bar(V(x0, y + h - 0.18, z), V(x1, y + h - 0.18, z), r));
    K.solid(M.duct, x0, y + h - 0.6, zb + 0.05, x1, y + h - 0.08, zb + 0.6, false);

    // ---- the door out: a frame, a steel leaf, a bar across it that doesn't do anything
    const dz = -12.2;
    const dx = x0;
    for (const s of [-1, 1]) K.add(M.steel, box(dx, y, dz + s * 0.62, dx + 0.1, y + 2.3, dz + s * 0.72));
    K.add(M.steel, box(dx, y + 2.2, dz - 0.72, dx + 0.1, y + 2.3, dz + 0.72));
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x7a2a22, roughness: 0.6, metalness: 0.35 });
    const lf = stuck.leaf;
    const lb = (a: number, b: number, c: number, d: number, e: number, f: number, m: THREE.Material): void => {
      const o = new THREE.Mesh(box(a, b, c, d, e, f), m);
      o.userData.surface = 'metal';
      lf.add(o);
      K.shootables.push(o);
    };
    lb(0, 0.02, -0.6, 0.05, 2.18, 0.6, leafMat);
    lb(0.05, 0.95, -0.5, 0.1, 1.05, 0.5, M.steel);
    lb(0.05, 0.9, 0.42, 0.13, 1.1, 0.5, M.steel);
    lb(0.05, 0.9, -0.5, 0.13, 1.1, -0.42, M.steel);
    lb(0.05, 1.45, -0.22, 0.056, 1.85, 0.22, M.wired);
    lb(0.05, 0.05, -0.55, 0.056, 0.3, 0.55, M.hazard);
    lf.position.set(dx + 0.02, y, dz);
    K.group.add(lf);
    // (buckled into its frame at the top, a weld run down the lock side)
    K.add(M.rust, box(dx + 0.06, y + 1.9, dz + 0.5, dx + 0.11, y + 2.26, dz + 0.68));
    poster(signCanvas('STAIR B', 'WAY OUT'), 0.8, 0.25, dx + 0.02, y + 2.5, dz, Math.PI / 2, 0.35);

    // ---- the gang's things
    // the bench along the back wall, the drawing over it, tools and helmets on it
    K.solid(M.wood, -2.3, y + 0.84, -14.95, 0.6, y + 0.9, -14.2);
    K.add(M.steel, box(-2.2, y + 0.3, -14.9, 0.5, y + 0.34, -14.3));
    for (const [px, pz] of [[-2.2, -14.85], [-2.2, -14.3], [0.5, -14.85], [0.5, -14.3]] as const) K.add(M.steel, box(px - 0.03, y, pz - 0.03, px + 0.03, y + 0.84, pz + 0.03));
    poster(planCanvas(), 1.7, 1.1, -0.9, y + 1.75, -14.98, 0);
    const hat = (x: number, yy: number, z: number, m: THREE.Material, yaw: number): void => {
      const d = new THREE.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      d.scale(1, 0.9, 1.15);
      d.rotateY(yaw);
      d.translate(x, yy, z);
      K.add(m, d);
      const brim = new THREE.CylinderGeometry(0.16, 0.165, 0.015, 18);
      brim.scale(1, 1, 1.2);
      brim.rotateY(yaw);
      brim.translate(x, yy + 0.008, z);
      K.add(m, brim);
    };
    hat(-1.9, y + 0.9, -14.5, M.yellow, 0.4);
    hat(-1.5, y + 0.9, -14.62, M.orange, -0.6);
    hat(0.2, y + 0.9, -14.6, M.yellow, 1.2);
    K.add(M.orange, box(-0.9, y + 0.9, -14.7, -0.4, y + 1.12, -14.42));
    K.add(M.steel, box(-0.86, y + 1.12, -14.6, -0.44, y + 1.16, -14.54));
    for (let i = 0; i < 4; i++) K.add(M.steel, box(-0.25 + i * 0.09, y + 0.9, -14.6, -0.21 + i * 0.09, y + 0.92, -14.28 + (i % 2) * 0.05));
    // cement, a pallet of it
    K.solid(M.wood, 1.2, y, -14.9, 2.7, y + 0.14, -13.95, false);
    for (let r = 0; r < 4; r++)
      for (let i = 0; i < 2; i++) {
        const s = new THREE.BoxGeometry(0.68, 0.15, 0.86, 3, 1, 3);
        const p = s.getAttribute('position');
        for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) * (Math.abs(p.getX(k)) > 0.3 || Math.abs(p.getZ(k)) > 0.4 ? 0.55 : 1.05));
        s.computeVertexNormals();
        s.rotateY((r % 2 ? 0.04 : -0.05) + i * 0.03);
        s.translate(1.58 + i * 0.73, y + 0.22 + r * 0.14, -14.42);
        K.add(M.sack, s);
      }
    K.block(1.2, y, -14.9, 2.7, y + 0.75, -13.95);
    // gas bottles chained to the wall by the door, a cable drum, girders on trestles, cones
    for (const [x, m] of [[-2.72, M.orange], [-2.42, M.pipe]] as const) {
      const c = new THREE.CylinderGeometry(0.13, 0.13, 1.25, 14);
      c.translate(x, y + 0.63, -10.0);
      K.add(m, c);
      const n = new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      n.translate(x, y + 1.25, -10.0);
      K.add(m, n);
      K.add(M.steel, box(x - 0.03, y + 1.36, -10.03, x + 0.03, y + 1.5, -9.97));
    }
    K.block(-2.9, y, -10.2, -2.25, y + 1.4, -9.8);
    {
      const [cx, cz] = [2.25, -10.7];
      for (const s of [-1, 1]) {
        const d = new THREE.CylinderGeometry(0.5, 0.5, 0.05, 24);
        d.rotateZ(Math.PI / 2);
        d.translate(cx + s * 0.3, y + 0.5, cz);
        K.add(M.wood, d);
      }
      const core = new THREE.CylinderGeometry(0.34, 0.34, 0.56, 24, 5);
      const p = core.getAttribute('position');
      for (let k = 0; k < p.count; k++) if (Math.hypot(p.getX(k), p.getZ(k)) > 0.3) p.setX(k, p.getX(k) * (1 + 0.04 * (Math.round(p.getY(k) * 9) % 2)));
      core.rotateZ(Math.PI / 2);
      core.translate(cx, y + 0.5, cz);
      K.add(M.rail, core);
      K.block(cx - 0.33, y, cz - 0.5, cx + 0.33, y + 1.0, cz + 0.5);
    }
    K.place(warningSign(['CAUTION', 'OVERHEAD HOIST'], 0.7, 0.42), 1.9, y + 2.0, zf - 0.02, Math.PI);
    for (const [x, z] of [[-1.4, -10.1], [-1.75, -10.35]] as const) cone(K, x, y, z);

    // ---- the vent, low in the east wall
    const mesh = grilleModel(1.2, VENT_H, M.steel, M.rail);
    mesh.position.set(x1 - 0.03, y + VENT_H / 2, -13);
    mesh.rotation.y = -Math.PI / 2;
    K.group.add(mesh);
    grilleA = { mesh, collider: K.block(x1 - 0.05, y, -13.6, x1 + 0.1, y + VENT_H, -12.4), at: V(x1 - 0.05, y + 0.7, -13), out: V(-1, 0, 0) };
  }

  // ================================================================ the ducts
  /** Sheet along a line in plan: a wall of the duct, `t` thick to its outside. */
  const wallX = (x0: number, x1: number, z: number, out: number, y: number, h = VENT_H): void => K.solid(M.duct, x0, y - 0.1, z, x1, y + h + 0.1, z + out * 0.12);
  const wallZ = (z0: number, z1: number, x: number, out: number, y: number, h = VENT_H): void => K.solid(M.duct, x, y - 0.1, z0, x + out * 0.12, y + h + 0.1, z1);
  const slab = (x0: number, x1: number, z0: number, z1: number, y: number, h = VENT_H): void => {
    K.solid(M.duct, x0, y - 0.12, z0, x1, y, z1);
    K.solid(M.duct, x0, y + h, z0, x1, y + h + 0.12, z1);
  };
  /** A flange round the inside of it, where two lengths are bolted together. */
  const flange = (axis: 'x' | 'z', at: number, c: number, y: number, w = 1.2, h = VENT_H): void => {
    const t = 0.035;
    const put = (u0: number, u1: number, y0: number, y1: number): void =>
      axis === 'x' ? K.add(M.rail, box(at - 0.03, y0, c + u0, at + 0.03, y1, c + u1)) : K.add(M.rail, box(c + u0, y0, at - 0.03, c + u1, y1, at + 0.03));
    put(-w / 2, w / 2, y + h - t, y + h);
    put(-w / 2, w / 2, y, y + 0.012);
    put(-w / 2, -w / 2 + t, y, y + h);
    put(w / 2 - t, w / 2, y, y + h);
  };
  {
    const y = Y20;
    slab(3.3, 8.1, -13.6, -12.4, y);
    slab(6.9, 8.1, -18.4, -13.6, y);
    slab(6.9, 12, -19.6, -18.4, y);
    wallX(3.3, 8.1, -12.4, 1, y);
    wallX(3.3, 6.9, -13.6, -1, y);
    wallZ(-19.6, -13.6, 6.9, -1, y);
    wallZ(-18.4, -12.4, 8.1, 1, y);
    wallX(8.1, 12, -18.4, 1, y);
    wallX(6.9, 12, -19.6, -1, y);
    for (const x of [4.2, 5.6]) flange('x', x, -13, y);
    for (const z of [-14.6, -16, -17.4]) flange('z', z, 7.5, y);
    for (const x of [9.1, 10.4, 11.7]) flange('x', x, -19, y);
    // light through a grating overhead at each bend; cable clipped along one side; what the wind's left in the corners
    for (const [x, z] of [[7.5, -13], [7.5, -19]] as const) {
      K.add(M.lamp, box(x - 0.25, y + VENT_H - 0.012, z - 0.25, x + 0.25, y + VENT_H - 0.004, z + 0.25));
      for (let i = 0; i < 7; i++) K.add(M.rail, box(x - 0.27, y + VENT_H - 0.03, z - 0.25 + i * 0.083 - 0.012, x + 0.27, y + VENT_H - 0.012, z - 0.25 + i * 0.083 + 0.012));
      light(x, y + 0.95, z, 3.2, 5.5, 0xffe2b8);
    }
    K.add(M.rail, bar(V(3.4, y + 1.05, -13.56), V(6.95, y + 1.05, -13.56), 0.016));
    K.add(M.rail, bar(V(6.94, y + 1.05, -13.5), V(6.94, y + 1.05, -19.4), 0.016));
    K.add(M.orange, bar(V(3.4, y + 0.98, -13.57), V(6.95, y + 0.98, -13.57), 0.011));
    for (let i = 0; i < 16; i++) {
      const u = i / 16;
      const at = i % 2 ? V(6.98 + u * 0.3, y + 0.004, -19.5 + u * 1.2) : V(7.75 + u * 0.3, y + 0.004, -12.5 - u * 0.5);
      const g = new THREE.BoxGeometry(0.05 + (i % 3) * 0.05, 0.006, 0.04 + (i % 4) * 0.03);
      g.rotateY(i * 1.7);
      g.translate(at.x, at.y, at.z);
      K.add(i % 3 ? M.sack : M.rail, g);
    }
  }

  // ================================================================ the air shaft
  const AIR = { x0: 12, x1: 28, z0: -22, z1: -7, y0: 97, y1: 122, wallZ: -14.5, wallX: 22.5, topY: 121 };
  const intakes: THREE.Group[] = [];
  const exhausts: THREE.Group[] = [];
  const alarmMat = new THREE.MeshStandardMaterial({ color: 0x2a0505, emissive: 0xff1a08, emissiveIntensity: 0.2 });
  const alarms: THREE.PointLight[] = [];
  const litter: THREE.Object3D[] = [];
  {
    const { x0, x1, z0, z1, y0, y1 } = AIR;
    const W = 0.4;
    const y = Y20;
    // West wall with the way in, south wall with the way out; the other two whole
    K.solid(M.wall, x0 - W, y0, z0 - W, x0, y1, -19.6);
    K.solid(M.wall, x0 - W, y0, -18.4, x0, y1, z1 + W);
    K.solid(M.wall, x0 - W, y0, -19.6, x0, y, -18.4);
    K.solid(M.wall, x0 - W, y + VENT_H, -19.6, x0, y1, -18.4);
    const [ex0, ex1, eh] = [13.2, 14.8, 2.2];
    K.solid(M.wall, x0, y0, z1, ex0, y1, z1 + W);
    K.solid(M.wall, ex1, y0, z1, x1, y1, z1 + W);
    K.solid(M.wall, ex0, y0, z1, ex1, Y21, z1 + W);
    K.solid(M.wall, ex0, Y21 + eh, z1, ex1, y1, z1 + W);
    K.solid(M.wall, x1, y0, z0 - W, x1 + W, y1, z1 + W);
    K.solid(M.wall, x0, y0, z0 - W, x1, y1, z0);
    // the wall down the middle, a rounded end on it
    K.solid(M.darkConcrete, x0, y0, AIR.wallZ - 0.2, AIR.wallX, y1, AIR.wallZ + 0.2);
    {
      const c = new THREE.CylinderGeometry(0.32, 0.32, y1 - y0, 16);
      c.translate(AIR.wallX, (y0 + y1) / 2, AIR.wallZ);
      K.add(M.steel, c);
      K.block(AIR.wallX, y0, AIR.wallZ - 0.3, AIR.wallX + 0.3, y1, AIR.wallZ + 0.3);
      for (let k = 0; k < 6; k++) {
        const r = new THREE.CylinderGeometry(0.335, 0.335, 0.5, 16, 1, true);
        r.translate(AIR.wallX, 105 + k * 3, AIR.wallZ);
        K.add(k % 2 ? M.yellow : M.black, r);
      }
    }
    // Ribs up the walls, ring beams round, level marks, pipes across
    for (let x = x0 + 2; x < x1; x += 4) {
      K.add(M.steel, box(x - 0.12, y0, z0, x + 0.12, y1, z0 + 0.22));
      if (x < ex0 - 0.3 || x > ex1 + 0.3) K.add(M.steel, box(x - 0.12, y0, z1 - 0.22, x + 0.12, y1, z1));
    }
    for (let z = z0 + 2.5; z < z1; z += 5) K.add(M.steel, box(x1 - 0.22, y0, z - 0.12, x1, y1, z + 0.12));
    for (const by of [102, 106, 109, 114, 118.4]) {
      K.add(M.rust, box(x0, by - 0.12, z0, x1, by + 0.12, z0 + 0.16));
      K.add(M.rust, box(x1 - 0.16, by - 0.12, z0, x1, by + 0.12, z1));
      K.add(M.rust, box(by > 115 && by < 118 ? ex1 + 0.5 : x0, by - 0.12, z1 - 0.16, x1, by + 0.12, z1));
      K.add(M.rust, box(x0, by - 0.1, AIR.wallZ - 0.32, AIR.wallX, by + 0.1, AIR.wallZ + 0.32));
    }
    for (const [a, b, r] of [[V(x0, 107, -21.2), V(x1, 107, -21.2), 0.22], [V(24.5, 104.5, z0), V(24.5, 104.5, z1), 0.3], [V(26.9, y0, -8.2), V(26.9, y1, -8.2), 0.26], [V(26.3, y0, -8.0), V(26.3, y1, -8.0), 0.12]] as const) K.add(M.pipe, bar(a, b, r, 14));
    // The danger line: striped, on every wall, a little under the blades
    for (const [a, b, c, d] of [[x0, z0, x1, z0 + 0.03], [x0, z1 - 0.03, x1, z1], [x1 - 0.03, z0, x1, z1], [x0, AIR.wallZ - 0.23, AIR.wallX, AIR.wallZ + 0.23]] as const) K.add(M.hazard, box(a, 119.1, b, c, 119.5, d));

    // ---- Two plates across it: under the first, over the second
    K.solid(M.steel, 18.2, 113.4, z0, 18.5, y1, AIR.wallZ);
    K.add(M.hazard, box(18.15, 113.38, z0, 18.55, 113.75, AIR.wallZ - 0.2));
    K.solid(M.steel, 19.8, y0, AIR.wallZ, 20.1, 114.2, z1);
    K.add(M.hazard, box(19.75, 113.85, AIR.wallZ + 0.2, 20.15, 114.22, z1));
    for (let i = 0; i < 4; i++) {
      const z = z0 + 0.9 + i * 1.9;
      K.add(M.rust, box(18.1, 113.8, z, 18.6, y1, z + 0.12));
      K.add(M.rust, box(19.7, y0, AIR.wallZ + 0.9 + i * 1.9, 20.2, 113.8, AIR.wallZ + 1.02 + i * 1.9));
    }

    // ---- Fans: three in at the bottom each side, three out at the top
    const pale = new THREE.MeshBasicMaterial({ map: canvasTex(wellCanvas([84, 130, 150], ['rgba(170,240,255,0.95)', 'rgba(40,130,160,0.5)'])), fog: false });
    const hot = new THREE.MeshBasicMaterial({ map: canvasTex(wellCanvas([190, 92, 44], ['rgba(255,226,170,1)', 'rgba(255,120,40,0.62)'])), fog: false });
    // (bright enough steel to be seen turning against the dark behind them)
    const blade = new THREE.MeshStandardMaterial({ color: 0x76828a, roughness: 0.5, metalness: 0.45, side: THREE.DoubleSide });
    const sharp = new THREE.MeshStandardMaterial({ color: 0x868a8c, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide });
    K.solid(M.black, x0, y0 - 0.5, z0, x1, y0 - 0.3, z1);
    K.solid(M.steel, x0, y1, z0, x1, y1 + 0.3, z1);
    const R = 2.45;
    for (const z of [-18.35, -10.7])
      for (const x of [15, 20, 25]) {
        for (const top of [false, true]) {
          const fy = top ? AIR.topY : y0 + 1.2;
          const f = fanModel(R, top ? sharp : blade, M.rust, top);
          f.position.set(x, fy, z);
          K.group.add(f);
          (top ? exhausts : intakes).push(f);
          const disc = new THREE.Mesh(new THREE.CircleGeometry(R + 0.1, 40), top ? hot : pale);
          disc.rotation.x = top ? Math.PI / 2 : -Math.PI / 2;
          disc.position.set(x, top ? y1 - 0.02 : y0 - 0.28, z);
          K.group.add(disc);
          const ring = new THREE.CylinderGeometry(R + 0.16, R + 0.16, 0.7, 40, 1, true);
          ring.translate(x, fy, z);
          K.add(top ? M.orange : M.steel, ring);
          const ringIn = new THREE.TorusGeometry(R + 0.14, 0.07, 8, 40);
          ringIn.rotateX(Math.PI / 2);
          ringIn.translate(x, fy + (top ? -0.35 : 0.35), z);
          K.add(M.yellow, ringIn);
          for (const a of [0, Math.PI / 2]) {
            const arm = box(-R, fy + (top ? 0.3 : -0.36), -0.06, R, fy + (top ? 0.42 : -0.24), 0.06);
            arm.translate(0, 0, 0);
            const g = arm.clone();
            g.translate(0, -fy, 0);
            g.rotateY(a + 0.4);
            g.translate(x, fy, z);
            K.add(M.rail, g);
          }
        }
      }
    // between the fans up there, plate
    K.add(M.steel, box(x0, AIR.topY + 0.36, AIR.wallZ - 1.4, x1, AIR.topY + 0.42, AIR.wallZ + 1.4));

    // ---- The ledges in and out
    for (const [a, b, c, d, ly] of [[12, -20.1, 13.4, -17.9, y], [12.9, -8.9, 15.1, z1, Y21]] as const) {
      K.solid(M.grating, a, ly - 0.05, b, c, ly, d, false);
      K.block(a, ly - 0.25, b, c, ly, d);
      K.add(M.steel, box(a, ly - 0.25, b, c, ly - 0.06, b + 0.08));
      K.add(M.steel, box(a, ly - 0.25, d - 0.08, c, ly - 0.06, d));
    }
    K.add(M.hazard, box(13.2, y + 0.002, -20.1, 13.4, y + 0.008, -17.9));
    K.add(M.hazard, box(12.9, Y21 + 0.002, -8.9, 15.1, Y21 + 0.008, -8.7));
    // the way out, marked so he can find it from across the shaft
    for (const s of [-1, 1]) K.add(M.glowGreen, box(14 + s * 0.88 - 0.05, Y21, z1 - 0.05, 14 + s * 0.88 + 0.05, Y21 + eh + 0.1, z1 - 0.01));
    K.add(M.glowGreen, box(13.07, Y21 + eh + 0.05, z1 - 0.05, 14.93, Y21 + eh + 0.15, z1 - 0.01));
    poster(signCanvas('FAN CONTROL', 'MAINTENANCE ACCESS'), 1.7, 0.53, 14, Y21 + eh + 0.55, z1 - 0.03, Math.PI, 0.7);
    K.place(warningSign(['DANGER', 'EXHAUST FANS'], 1.3, 0.8), 14.6, y + 2.6, AIR.wallZ - 0.36, Math.PI);
    K.place(warningSign(['DANGER', 'EXHAUST FANS'], 1.3, 0.8), 25.6, 114.6, z0 + 0.2, 0);

    // ---- Lamps: the way through it lit from the sides, the tops red when it's got him
    for (const [x, ly, z, k, c] of [[14, 113.2, -21.4, 9, 0xbfd6ea], [21.4, 113, -21.4, 10, 0xbfd6ea], [27.3, 113.6, -14.5, 14, 0xbfd6ea], [23.4, 115, -7.6, 11, 0xbfd6ea], [16.8, 116.6, -7.6, 11, 0xd8ffe4], [20, 100.6, -18, 26, 0x4ab8e0], [20, 100.6, -11, 26, 0x4ab8e0], [15.6, 119.2, -18.2, 30, 0xff8a42], [24, 119.2, -17.6, 30, 0xff8a42], [18, 119.2, -11, 30, 0xff8a42]] as const) light(x, ly, z, k, 17, c);
    // Bead lamps round each fan's rim, so its edge can be seen from right across the shaft; amber over, cold under
    {
      const amber = new THREE.MeshBasicMaterial({ color: 0xffa040, fog: false });
      const cold = new THREE.MeshBasicMaterial({ color: 0x6ae0ff, fog: false });
      const bead = new THREE.SphereGeometry(0.05, 8, 6);
      const m4 = new THREE.Matrix4();
      for (const top of [true, false]) {
        const im = new THREE.InstancedMesh(bead, top ? amber : cold, 6 * 12);
        let n = 0;
        for (const z of [-18.35, -10.7])
          for (const x of [15, 20, 25])
            for (let k = 0; k < 12; k++) {
              const a = (k / 12) * Math.PI * 2;
              im.setMatrixAt(n++, m4.makeTranslation(x + Math.cos(a) * (R + 0.14), top ? AIR.topY - 0.44 : y0 + 1.64, z + Math.sin(a) * (R + 0.14)));
            }
        im.frustumCulled = false;
        K.group.add(im);
      }
    }
    for (const [x, z] of [[15.6, -21.7], [22, -21.7], [22, -7.3], [17, -7.3]] as const) {
      const face = z < -14 ? 1 : -1;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 12), alarmMat);
      m.rotation.x = (face * Math.PI) / 2;
      m.position.set(x, 118.7, z + face * 0.1);
      K.group.add(m);
    }
    for (const z of [-18.3, -10.8]) {
      const l = light(20, 118, z, 0, 16, 0xff2a10);
      l.userData.priority = 3;
      alarms.push(l);
    }

    // ---- What's going round and round in it
    const paper = new THREE.MeshStandardMaterial({ color: 0xe8e6dc, roughness: 0.9, side: THREE.DoubleSide });
    const at = (o: THREE.Object3D, x: number, ly: number, z: number): void => {
      o.position.set(x, ly, z);
      o.userData.home = o.position.clone();
      K.group.add(o);
      litter.push(o);
    };
    for (const [x, ly, z] of [[14.8, 112, -20.6], [16.4, 111, -16.4], [17.2, 116, -19], [21, 112.4, -17], [23.6, 113.5, -19.6], [26.6, 112.6, -16], [25.4, 114.8, -11.4], [22, 115.6, -9], [17.4, 117, -12.6], [15.6, 116.2, -11.5]] as const) at(new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.3), paper), x, ly, z);
    for (const [x, ly, z, m] of [[16.6, 112.4, -20.7, M.yellow], [24.8, 112.2, -20.4, M.orange], [23.2, 116.3, -11.9, M.yellow]] as const) {
      const h = new THREE.Group();
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.015, 18), m);
      h.add(d, b);
      at(h, x, ly, z);
    }
    {
      const c = new THREE.Group();
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 16), M.orange);
      m.position.y = 0.26;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.4), M.orange);
      c.add(m, b);
      at(c, 21.6, 114.4, -12.8);
    }
  }

  // ================================================================ out: the throat, the last of the duct
  let grilleB: Grille;
  {
    const y = Y21;
    // the throat (he can stand in it), then down to the duct's own size
    K.solid(M.duct, 13.2, y - 0.12, -6.6, 14.8, y, -5.5);
    K.solid(M.duct, 13.2, y + 2.2, -6.6, 14.8, y + 2.32, -5.5);
    K.solid(M.duct, 13.08, y - 0.1, -6.6, 13.2, y + 2.3, -5.5);
    K.solid(M.duct, 14.8, y - 0.1, -6.6, 14.92, y + 2.3, -5.5);
    K.solid(M.duct, 13.2, y + VENT_H, -5.5, 14.8, y + 2.3, -5.38);
    K.solid(M.duct, 13.2, y - 0.1, -5.5, 13.4, y + VENT_H, -5.38);
    K.solid(M.duct, 14.6, y - 0.1, -5.5, 14.8, y + VENT_H, -5.38);
    slab(13.4, 14.6, -5.38, -2.9, y);
    wallZ(-5.38, -2.9, 13.4, -1, y);
    wallZ(-5.38, -2.9, 14.6, 1, y);
    for (const z of [-5.1, -4, -3.05]) flange('z', z, 14, y);
    light(14, y + 1.0, -4.4, 3, 5, 0xffe2b8);

    // ============================================================== the fan control room
    const [x0, x1, z0, z1, h] = [9.5, 15.5, -2.6, 3.2, 3.2];
    K.solid(M.floor, 9, y - 0.4, z0 - 0.3, x1 + 0.3, y, z1 + 0.3);
    K.solid(M.darkConcrete, x0, y + h, z0 - 0.3, x1 + 0.3, y + h + 0.3, z1 + 0.3);
    K.solid(M.wall, x1, y, z0 - 0.3, x1 + 0.3, y + h, z1 + 0.3);
    K.solid(M.wall, x0, y, z1, x1, y + h, z1 + 0.3);
    K.solid(M.wall, x0, y, z0 - 0.3, 13.4, y + h, z0);
    K.solid(M.wall, 14.6, y, z0 - 0.3, x1, y + h, z0);
    K.solid(M.wall, 13.4, y + VENT_H, z0 - 0.3, 14.6, y + h, z0);
    // the window by the door, onto the shaft
    K.solid(M.wired, 9.22, y + 1.1, 1.25, 9.28, y + 2.4, 2.55);
    lampAt(11.3, y + h, 0.2, 0.6);
    lampAt(13.9, y + h, 0.2, 0.6);
    light(12.4, y + 2.7, 0.2, 15, 11);
    for (const [z, r] of [[2.7, 0.09], [2.45, 0.06]] as const) K.add(M.pipe, bar(V(x0, y + h - 0.2, z), V(x1, y + h - 0.2, z), r));
    // the consoles under the mimic board, on the far wall
    for (const z of [-0.9, 1.0]) {
      const c = controlConsole();
      c.scale.setScalar(0.85);
      K.place(c, x1 - 0.5, y, z, -Math.PI / 2);
      K.block(x1 - 0.85, y, z - 0.75, x1, y + 1.2, z + 0.75);
    }
    poster(mimicCanvas(), 1.9, 1.42, x1 - 0.03, y + 2.2, 0.05, -Math.PI / 2, 0.85);
    const eb = electricalBox(1.0, 1.6);
    K.place(eb, 11.2, y, z1 - 0.28, Math.PI);
    K.block(10.7, y, z1 - 0.5, 11.7, y + 1.6, z1);
    for (let i = 0; i < 3; i++) K.solid(M.pipe, 12.4 + i * 0.52, y, z1 - 0.52, 12.88 + i * 0.52, y + 1.9, z1, i === 1);
    K.block(12.4, y, z1 - 0.52, 13.9, y + 1.9, z1);
    for (let i = 0; i < 3; i++) K.add(M.rail, box(12.78 + i * 0.52, y + 0.95, z1 - 0.55, 12.82 + i * 0.52, y + 1.15, z1 - 0.52));
    // a table with somebody's tea and the hoist's box on it
    K.solid(M.wood, 10.2, y + 0.72, -2.45, 11.7, y + 0.77, -1.75);
    for (const [px, pz] of [[10.27, -2.38], [11.63, -2.38], [10.27, -1.82], [11.63, -1.82]] as const) K.add(M.steel, box(px - 0.025, y, pz - 0.025, px + 0.025, y + 0.72, pz + 0.025));
    K.block(10.2, y, -2.45, 11.7, y + 0.77, -1.75);
    K.add(M.yellow, box(10.4, y + 0.77, -2.3, 10.75, y + 0.95, -2.05));
    for (const [i, m] of [M.glowGreen, M.orange, M.black].entries()) K.add(m, box(10.45 + i * 0.09, y + 0.95, -2.2, 10.51 + i * 0.09, y + 0.97, -2.14));
    for (const x of [11.1, 11.4]) {
      const c = new THREE.CylinderGeometry(0.04, 0.035, 0.09, 12);
      c.translate(x, y + 0.815, -2.05);
      K.add(M.sack, c);
    }
    poster(signCanvas('EAST LIFT', 'LEVEL 21'), 1.2, 0.37, x0 + 0.03, y + 2.95, 0, Math.PI / 2, 0.3);
    K.place(barrel('blue'), 12.6, y, -2.2, 0.7);
    collide(12.6, y, -2.2, 0.3, 0.9);

    const mesh = grilleModel(1.2, VENT_H, M.steel, M.rail);
    mesh.position.set(14, y + VENT_H / 2, z0 + 0.03);
    K.group.add(mesh);
    grilleB = { mesh, collider: K.block(13.4, y, z0 - 0.1, 14.6, y + VENT_H, z0 + 0.05), at: V(14, y + 0.7, z0), out: V(0, 0, 1) };
  }

  // ================================================================ the bridge itself, hung across the shaft
  const span = new THREE.Group();
  const welds: THREE.Vector3[] = [];
  let cables: THREE.Mesh;
  {
    const s = (a: number, b: number, c: number, d: number, e: number, f: number, m: THREE.Material): void => {
      const o = new THREE.Mesh(box(a, b, c, d, e, f), m);
      o.userData.surface = 'metal';
      span.add(o);
    };
    const X = 8.75;
    for (const z of [-0.62, 0.62]) {
      s(-X, 0, z - 0.08, X, 0.06, z + 0.08, M.orange);
      s(-X, 0.06, z - 0.015, X, 0.44, z + 0.015, M.orange);
      s(-X, 0.44, z - 0.08, X, 0.5, z + 0.08, M.orange);
      for (let x = -X + 0.6; x < X; x += 1.2) s(x - 0.02, 0.06, z - 0.07, x + 0.02, 0.44, z + 0.07, M.orange);
    }
    for (let i = 0; i <= 14; i++) {
      const x = -X + 0.15 + (i * (2 * X - 0.3)) / 14;
      s(x - 0.05, 0.14, -0.62, x + 0.05, 0.24, 0.62, M.rust);
    }
    for (let i = 0; i < 14; i++) {
      const x = -X + 0.15 + (i * (2 * X - 0.3)) / 14;
      const w = (2 * X - 0.3) / 14;
      const o = new THREE.Mesh(bar(V(x, 0.18, i % 2 ? -0.6 : 0.6), V(x + w, 0.18, i % 2 ? 0.6 : -0.6), 0.022, 6), M.rail);
      span.add(o);
    }
    // decked at the two ends so far, the middle still open; a few boards across it
    s(-X, 0.5, -0.66, -3.4, 0.54, 0.66, M.grating);
    s(4.4, 0.5, -0.66, X, 0.54, 0.66, M.grating);
    for (const [x, r] of [[-2.7, 0.1], [-2.1, -0.06], [0.6, 0.18], [2.9, -0.1]] as const) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 1.5), M.wood);
      o.position.set(x, 0.525, 0);
      o.rotation.y = r;
      span.add(o);
    }
    // the handrail begun along one side, stubs along the other
    for (let x = -X + 0.1; x < X; x += 1.45) {
      s(x - 0.025, 0.5, -0.67, x + 0.025, 1.5, -0.62, M.yellow);
      if (x < -3) s(x - 0.025, 0.5, 0.62, x + 0.025, 1.5, 0.67, M.yellow);
    }
    s(-X, 1.46, -0.675, 1.2, 1.52, -0.615, M.yellow);
    s(-X, 1.46, 0.615, -3.4, 1.52, 0.675, M.yellow);
    s(-X, 0.0, -0.72, -X + 0.03, 0.6, 0.72, M.hazard);
    s(X - 0.03, 0.0, -0.72, X, 0.6, 0.72, M.hazard);
    // netting under the open middle, a toolbox, a gas bottle, lamps strung along it
    const net = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 1.5, 14, 4), new THREE.MeshStandardMaterial({ map: canvasTex(nettingCanvas(), 5, 1), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }));
    {
      const p = net.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setZ(i, -0.35 * Math.cos((p.getX(i) / 7.4) * Math.PI) * Math.cos((p.getY(i) / 1.5) * Math.PI * 0.8));
      net.geometry.computeVertexNormals();
      net.rotation.x = -Math.PI / 2;
      net.position.set(0.5, 0.02, 0);
    }
    span.add(net);
    s(-4.6, 0.54, -0.3, -4.1, 0.78, -0.05, M.orange);
    for (const x of [-6.2, -2.6, 2.2, 6.4]) {
      s(x - 0.12, -0.12, -0.12, x + 0.12, 0, 0.12, M.steel);
      s(x - 0.1, -0.16, -0.1, x + 0.1, -0.12, 0.1, M.lamp);
    }
    // the slings: up off it to a spreader, and the hoist's wires to the crown
    for (const x of [-3.2, 3.2]) for (const z of [-0.62, 0.62]) span.add(new THREE.Mesh(bar(V(x, 0.5, z), V(x * 0.94, 2.4, 0), 0.025, 6), M.rail));
    for (const x of [-3, 3]) {
      s(x - 0.14, 2.3, -0.14, x + 0.14, 2.62, 0.14, M.yellow);
      s(x - 0.05, 2.62, -0.05, x + 0.05, 2.8, 0.05, M.steel);
    }
    const c0 = new THREE.CylinderGeometry(0.03, 0.03, 1, 8, 1, true);
    c0.translate(-3, 0.5, 0);
    const c1 = new THREE.CylinderGeometry(0.03, 0.03, 1, 8, 1, true);
    c1.translate(3, 0.5, 0);
    cables = new THREE.Mesh(c0, M.rail);
    cables.add(new THREE.Mesh(c1, M.rail));
    cables.position.y = 2.8;
    span.add(cables);
    welds.push(V(-X + 0.05, 0.3, 0.5), V(X - 0.05, 0.3, -0.5));
    // (a hundred-odd pieces of it, that only ever move together: one mesh a material)
    mergeStatic(span, span.children.filter((o) => o !== net && o !== cables), []);
    span.userData.roams = true;
    span.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o !== net) K.shootables.push(o);
    });
    K.group.add(span);
  }
  const spanLight = light(0, 0, 0, 11, 11, 0xfff0d8);

  return {
    northDoor: V(0, Y20 + 1.2, -9),
    eastDoor: V(9.5, Y21 + 1.2, 0),
    stuck,
    grilleA,
    grilleB,
    span: { group: span, cables, welds, light: spanLight },
    air: {
      x0: AIR.x0, x1: AIR.x1, z0: AIR.z0, z1: AIR.z1, wallZ: AIR.wallZ, wallX: AIR.wallX, baffleX: [18.35, 19.95], topY: AIR.topY,
      ledges: [
        { x0: 12, x1: 13.4, z0: -20.1, z1: -17.9, y: Y20 },
        { x0: 12.9, x1: 15.1, z0: -8.9, z1: -7, y: Y21 }
      ],
      intakes, exhausts, alarms, alarmMat, litter
    },
    fanGuards: [
      { pos: V(13.0, Y21, 1.6), yaw: 0.3 },
      { pos: V(10.8, Y21, -0.2), yaw: -0.9 }
    ]
  };
}

/** A traffic cone, stood there. */
export function cone(K: Pick<AnnexKit, 'add' | 'M'>, x: number, y: number, z: number): void {
  const c = new THREE.ConeGeometry(0.15, 0.55, 16, 1, true);
  c.translate(x, y + 0.3, z);
  K.add(K.M.orange, c);
  const b = new THREE.CylinderGeometry(0.095, 0.12, 0.12, 16, 1, true);
  b.translate(x, y + 0.3, z);
  K.add(K.M.sack, b);
  K.add(K.M.orange, box(x - 0.2, y, z - 0.2, x + 0.2, y + 0.035, z + 0.2));
}
