import * as THREE from 'three';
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

export const LIFT_W = 3.2;
/** Height of the overhead crosshead above the deck. */
export const LIFT_HEAD = 2.7;

export interface LiftModel {
  group: THREE.Group;
  /** The green and the red mushrooms, and the stop. */
  up: THREE.Mesh;
  down: THREE.Mesh;
  upMat: THREE.MeshStandardMaterial;
  downMat: THREE.MeshStandardMaterial;
  /** The little screen on the control box: arrow and floor. */
  screen: { c: HTMLCanvasElement; tex: THREE.CanvasTexture };
  beaconMat: THREE.MeshStandardMaterial;
  beaconSpin: THREE.Object3D;
  /** The flashing lamps either side of the open sides, lit when the lift's waiting for him. */
  gateMat: THREE.MeshStandardMaterial;
  /** Where the hoist ropes leave the crosshead (local). */
  shackle: THREE.Vector3;
  /** Solid bits, in the deck's frame (the deck itself included). */
  solids: THREE.Box3[];
  /** What's on it that a scene might want: the control post's position (local). */
  panelAt: THREE.Vector3;
}

/**
 * An open construction-style cage lift: a diamond-plate deck on a C-channel
 * frame, short corner runs of railing (the middle of each side is open, a
 * hazard chain slung across it), two masts up the guide-rail corners to an
 * overhead crosshead with the hoist shackle and an amber beacon, guide
 * shoes on the rails, a motor box slung under the deck, and the control
 * post: green UP, red DOWN, a stop and a little display.
 *
 * The local origin is the middle of the deck's top. Static parts are folded
 * into a handful of meshes (see mergeStatic); what the scene drives is left
 * as it is.
 */
export function liftModel(opts: { crates?: number; seed?: number; panelCorner?: 1 | -1 } = {}): LiftModel {
  const g = new THREE.Group();
  const H = LIFT_W / 2;
  const plate = std(0xffffff, 0.45, 0.75, { map: canvasTex(diamondPlateCanvas(), 2, 2) });
  const frame = std(0x2d3238, 0.5, 0.6);
  const yellow = std(0xe0b21c, 0.55, 0.25);
  const hazard = new THREE.MeshStandardMaterial({ map: canvasTex(hazardCanvas(), 4, 1), roughness: 0.6 });
  const steel = std(0x8c939a, 0.35, 0.8);
  const black = std(0x16181b, 0.6, 0.3);
  const statics = new THREE.Group();
  g.add(statics);
  const bx = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = statics): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, m: THREE.Material, seg = 12, parent: THREE.Object3D = statics): THREE.Mesh => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  // ---- Deck and frame
  bx(LIFT_W, 0.05, LIFT_W, 0, -0.025, 0, plate);
  for (const s of [-1, 1]) {
    bx(LIFT_W, 0.2, 0.1, 0, -0.15, s * (H - 0.05), frame);
    bx(0.1, 0.2, LIFT_W, s * (H - 0.05), -0.15, 0, frame);
    // cross members
    bx(LIFT_W - 0.2, 0.12, 0.08, 0, -0.12, s * 0.55, frame);
  }
  bx(0.08, 0.12, LIFT_W - 0.2, 0, -0.12, 0, frame);
  // hazard edging round the deck's lip
  for (const s of [-1, 1]) {
    bx(LIFT_W, 0.012, 0.12, 0, 0.006, s * (H - 0.06), hazard);
    const side = bx(LIFT_W - 0.24, 0.012, 0.12, s * (H - 0.06), 0.006, 0, hazard);
    side.rotation.y = Math.PI / 2;
  }
  // Motor box slung underneath, and its drive
  bx(1.0, 0.5, 0.7, 0.3, -0.5, -0.2, std(0x3a4a5a, 0.5, 0.5));
  bx(0.9, 0.06, 0.6, 0.3, -0.22, -0.2, frame);
  cyl(0.18, 0.18, 0.5, -0.35, -0.45, -0.2, black, 14).rotation.z = Math.PI / 2;
  for (let i = 0; i < 5; i++) bx(0.02, 0.4, 0.6, 0.02 + i * 0.12, -0.5, -0.2, frame);
  // ---- Corner railings: short L-runs at every corner, the middle of each side left open
  const RAIL_H = 1.05;
  const RUN = 0.78;
  const solids: THREE.Box3[] = [];
  solids.push(new THREE.Box3(new THREE.Vector3(-H, -0.3, -H), new THREE.Vector3(H, 0, H)));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const cx = sx * (H - 0.04);
      const cz = sz * (H - 0.04);
      cyl(0.03, 0.03, RAIL_H, cx, RAIL_H / 2, cz, yellow, 8);
      cyl(0.03, 0.03, RAIL_H, cx - sx * RUN, RAIL_H / 2, cz, yellow, 8);
      cyl(0.03, 0.03, RAIL_H, cx, RAIL_H / 2, cz - sz * RUN, yellow, 8);
      for (const y of [RAIL_H, RAIL_H * 0.52]) {
        bx(RUN, 0.045, 0.045, cx - sx * RUN / 2, y, cz, yellow);
        bx(0.045, 0.045, RUN, cx, y, cz - sz * RUN / 2, yellow);
      }
      bx(RUN, 0.12, 0.02, cx - sx * RUN / 2, 0.06, cz, yellow);
      bx(0.02, 0.12, RUN, cx, 0.06, cz - sz * RUN / 2, yellow);
      solids.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(cx - sx * RUN / 2, RAIL_H / 2, cz), new THREE.Vector3(RUN + 0.06, RAIL_H, 0.1)));
      solids.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(cx, RAIL_H / 2, cz - sz * RUN / 2), new THREE.Vector3(0.1, RAIL_H, RUN + 0.06)));
    }
  // Hazard chains slung across the open middles (just to look at: a man can step through)
  const chainY = black.clone();
  chainY.color.setHex(0xd8a818);
  for (let side = 0; side < 4; side++) {
    const span = LIFT_W - 2 * RUN - 0.08;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const sag = Math.sin(t * Math.PI) * 0.16;
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 4, 8), i % 2 ? black : chainY);
      const u = -span / 2 + t * span;
      const y = RAIL_H - 0.12 - sag;
      if (side < 2) link.position.set(u, y, (side ? 1 : -1) * (H - 0.04));
      else {
        link.position.set((side === 3 ? 1 : -1) * (H - 0.04), y, u);
        link.rotation.y = Math.PI / 2;
      }
      link.rotation.x = i % 2 ? Math.PI / 2 : 0;
      statics.add(link);
    }
  }
  // ---- Masts up the rail corners (+x,-z and -x,+z) to the crosshead
  const masts: [number, number][] = [[H - 0.04, -(H - 0.04)], [-(H - 0.04), H - 0.04]];
  for (const [mx, mz] of masts) {
    bx(0.12, LIFT_HEAD, 0.12, mx, LIFT_HEAD / 2, mz, frame);
    // guide shoes, top and bottom, reaching out to the rail
    for (const y of [0.05, LIFT_HEAD - 0.2]) {
      bx(0.2, 0.16, 0.2, mx + Math.sign(mx) * 0.1, y, mz + Math.sign(mz) * 0.1, steel);
      cyl(0.05, 0.05, 0.16, mx + Math.sign(mx) * 0.17, y, mz + Math.sign(mz) * 0.17, black, 10);
    }
    // knee braces
    const brace = bx(0.06, 0.9, 0.06, mx * 0.82, 0.38, mz * 0.82, frame);
    brace.rotation.set(Math.sign(mz) * -0.5, 0, Math.sign(mx) * 0.5);
  }
  // The crosshead: a box girder corner to corner, the shackle in its middle
  const len = Math.hypot(2 * (H - 0.04), 2 * (H - 0.04));
  const head = bx(len, 0.22, 0.16, 0, LIFT_HEAD, 0, frame);
  head.rotation.y = Math.PI / 4;
  const headTop = bx(len, 0.03, 0.22, 0, LIFT_HEAD + 0.12, 0, yellow);
  headTop.rotation.y = Math.PI / 4;
  bx(0.24, 0.3, 0.24, 0, LIFT_HEAD + 0.25, 0, steel);
  const shackle = new THREE.Vector3(0, LIFT_HEAD + 0.4, 0);
  cyl(0.06, 0.06, 0.2, 0, LIFT_HEAD + 0.45, 0, steel, 10);
  // ---- Control post
  const pc = opts.panelCorner ?? 1;
  const panelAt = new THREE.Vector3(pc * (H - 0.38), 0, pc * (H - 0.38));
  const post = new THREE.Group();
  post.position.copy(panelAt);
  post.rotation.y = pc > 0 ? (-3 * Math.PI) / 4 : Math.PI / 4; // its buttons (+Z) toward the middle of the deck
  statics.add(post);
  bx(0.1, 1.0, 0.1, 0, 0.5, 0, frame, post);
  bx(0.32, 0.03, 0.28, 0, 0.015, 0, frame, post);
  const boxG = new THREE.Group();
  boxG.position.set(0, 1.12, -0.02);
  boxG.rotation.x = -0.5;
  post.add(boxG);
  bx(0.46, 0.34, 0.16, 0, 0, 0, yellow, boxG);
  bx(0.48, 0.02, 0.18, 0, 0.18, 0, frame, boxG);
  const upMat = std(0x0a4a14, 0.4, 0.1, { emissive: 0x2aff55, emissiveIntensity: 0.6 });
  const downMat = std(0x4a0a0a, 0.4, 0.1, { emissive: 0xff2a1a, emissiveIntensity: 0.6 });
  const up = cyl(0.065, 0.065, 0.06, -0.12, 0.0, 0.09, upMat, 18, boxG);
  up.rotation.x = Math.PI / 2;
  const down = cyl(0.065, 0.065, 0.06, 0.12, 0.0, 0.09, downMat, 18, boxG);
  down.rotation.x = Math.PI / 2;
  for (const x of [-0.12, 0.12]) {
    const collar = cyl(0.08, 0.08, 0.02, x, 0, 0.085, black, 18, boxG);
    collar.rotation.x = Math.PI / 2;
  }
  // arrows above the buttons
  const arrow = (x: number, upward: boolean): void => {
    const s = new THREE.Shape();
    const d = upward ? 1 : -1;
    s.moveTo(0, 0.035 * d);
    s.lineTo(0.03, -0.01 * d);
    s.lineTo(-0.03, -0.01 * d);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: upward ? 0x2aff55 : 0xff3a2a }));
    m.position.set(x, 0.12, 0.081);
    boxG.add(m);
  };
  arrow(-0.12, true);
  arrow(0.12, false);
  // the screen
  const [sc] = cv(128, 64);
  const tex = new THREE.CanvasTexture(sc);
  tex.colorSpace = THREE.SRGBColorSpace;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.08), new THREE.MeshBasicMaterial({ map: tex }));
  scr.position.set(0, -0.1, 0.081);
  boxG.add(scr);
  // the stop: red mushroom on a yellow collar, on the side
  const stop = cyl(0.04, 0.04, 0.05, 0.25, 0, 0.0, std(0xb81a14, 0.4), 14, boxG);
  stop.rotation.z = Math.PI / 2;
  solids.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(panelAt.x, 0.6, panelAt.z), new THREE.Vector3(0.36, 1.2, 0.36)));
  // ---- The beacon on the crosshead, and the gate lamps on the masts
  const beaconMat = std(0x553300, 0.4, 0.1, { emissive: 0xffa21a, emissiveIntensity: 0.4, transparent: true, opacity: 0.85 });
  cyl(0.07, 0.08, 0.06, 0, LIFT_HEAD + 0.14, 0.32, black, 12);
  const dome = cyl(0.06, 0.06, 0.1, 0, LIFT_HEAD + 0.22, 0.32, beaconMat, 12, g);
  void dome;
  const beaconSpin = new THREE.Group();
  beaconSpin.position.set(0, LIFT_HEAD + 0.22, 0.32);
  g.add(beaconSpin);
  bx(0.02, 0.07, 0.09, 0, 0, 0, std(0xdddddd, 0.1, 1), beaconSpin);
  const gateMat = std(0x0a2a12, 0.4, 0.1, { emissive: 0x2aff55, emissiveIntensity: 0 });
  for (const [mx, mz] of masts) cyl(0.05, 0.05, 0.12, mx, 1.9, mz, gateMat, 10, g);
  // ---- Cargo: a crate or two for cover
  const crates = opts.crates ?? 0;
  const wood = std(0x8a6a42, 0.85, 0.0);
  const strap = std(0x2c2c2c, 0.5, 0.4);
  for (let i = 0; i < crates; i++) {
    const cx = i === 0 ? 0.55 : -0.6;
    const cz = i === 0 ? -0.75 : 0.55;
    const s = i === 0 ? 0.95 : 0.8;
    bx(s, s, s, cx, s / 2, cz, wood);
    for (const k of [-1, 1]) bx(s + 0.01, 0.06, s + 0.01, cx, s / 2 + k * s * 0.3, cz, strap);
    // stencil
    const [lc, lg] = cv(128, 64);
    lg.fillStyle = 'rgba(0,0,0,0)';
    lg.clearRect(0, 0, 128, 64);
    lg.fillStyle = '#1a1a1a';
    lg.font = 'bold 26px Arial';
    lg.textAlign = 'center';
    lg.fillText(i ? 'EC-217' : 'FRAGILE', 64, 40);
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(s * 0.7, s * 0.35), new THREE.MeshStandardMaterial({ map: canvasTex(lc), transparent: true, roughness: 0.9 }));
    lbl.position.set(cx, s * 0.55, cz + s / 2 + 0.004);
    statics.add(lbl);
    solids.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(cx, s / 2, cz), new THREE.Vector3(s, s, s)));
  }
  // Fold the static parts down: all but what the scene drives (the buttons, the screen), lifted out first
  g.updateMatrixWorld(true);
  for (const o of [up, down, scr]) g.attach(o);
  mergeStatic(g, [statics], []);
  for (const c of g.children) {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      m.userData.surface = 'metal';
      m.userData.noDecal = true;
    }
  }
  return { group: g, up, down, upMat, downMat, screen: { c: sc, tex }, beaconMat, beaconSpin, gateMat, shackle, solids, panelAt };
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

export interface DiscoRig {
  group: THREE.Group;
  ball: THREE.Object3D;
  /** The coloured spot beams (cones), swung by the scene. */
  beams: THREE.Mesh[];
  /** The speakers' woofers, pumped in time. */
  woofers: THREE.Object3D[];
  /** Fairy lights, their material flashed. */
  bulbs: THREE.MeshBasicMaterial[];
  /** The rocket launcher, leant against a speaker (local). */
  launcher: THREE.Object3D;
}

/**
 * The crew's party on a lift: a mirror ball off the crosshead, two big
 * speaker stacks, a DJ table with decks, a crate of beer, coloured spots
 * swinging and a string of party lights round the rails. And, leant on a
 * speaker, the rocket launcher they took off the Collective's armoury.
 */
export function discoRig(launcherModel: THREE.Object3D): DiscoRig {
  const g = new THREE.Group();
  const black = std(0x111214, 0.6, 0.2);
  const grille = std(0x26282c, 0.8, 0.3);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  // Mirror ball, on a chain from the crosshead
  const ball = new THREE.Group();
  ball.position.set(0, 2.05, 0);
  g.add(ball);
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.45, 4), std(0x888888, 0.3, 0.9), 0, 2.45, 0);
  const facets = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 2), new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.05, metalness: 1, flatShading: true, emissive: 0x334455, emissiveIntensity: 0.6 }));
  ball.add(facets);
  // Speaker stacks, facing into the deck
  const woofers: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const stack = new THREE.Group();
    stack.position.set(sx * 1.05, 0, 0.85);
    stack.rotation.y = sx * 0.5 + Math.PI;
    g.add(stack);
    add(new THREE.BoxGeometry(0.62, 1.2, 0.55), black, 0, 0.6, 0, stack);
    add(new THREE.BoxGeometry(0.56, 1.1, 0.02), grille, 0, 0.6, -0.28, stack);
    for (const [y, r] of [[0.38, 0.2], [0.85, 0.11]] as const) {
      const cone = add(new THREE.CylinderGeometry(r, r * 0.6, 0.06, 20), std(0x0a0a0a, 0.7, 0.1), 0, y, -0.3, stack);
      cone.rotation.x = Math.PI / 2;
      woofers.push(cone);
      const ring = add(new THREE.TorusGeometry(r, 0.015, 6, 20), std(0x666666, 0.3, 0.8), 0, y, -0.295, stack);
      void ring;
    }
    add(new THREE.BoxGeometry(0.5, 0.4, 0.45), black, 0, 1.4, 0, stack);
    const tw = add(new THREE.CylinderGeometry(0.08, 0.05, 0.06, 16), grille, 0, 1.4, -0.24, stack);
    tw.rotation.x = Math.PI / 2;
  }
  // DJ table, decks and a laptop
  add(new THREE.BoxGeometry(1.2, 0.05, 0.55), std(0x2a2a2a, 0.5, 0.4), 0, 0.95, -0.95);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.95, 0.5), std(0x2a2a2a, 0.5, 0.4), sx * 0.56, 0.475, -0.95);
  for (const sx of [-0.33, 0.33]) {
    add(new THREE.BoxGeometry(0.36, 0.06, 0.34), black, sx, 1.0, -0.95);
    const plat = add(new THREE.CylinderGeometry(0.13, 0.13, 0.015, 24), std(0x111111, 0.2, 0.3), sx, 1.04, -0.95);
    plat.userData.spin = true;
  }
  add(new THREE.BoxGeometry(0.22, 0.05, 0.3), std(0x333333, 0.4, 0.5), 0, 1.0, -0.95);
  const lap = add(new THREE.BoxGeometry(0.3, 0.2, 0.01), std(0x777777, 0.3, 0.7), 0, 1.12, -0.82);
  lap.rotation.x = 0.3;
  // A crate of beer, bottles in it
  add(new THREE.BoxGeometry(0.45, 0.28, 0.32), std(0x1d5a2a, 0.7, 0.1), 0.9, 0.14, -0.7);
  for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8), std(0x5a3a10, 0.15, 0.1, { transparent: true, opacity: 0.85 }), 0.78 + (i % 3) * 0.12, 0.36, -0.76 + Math.floor(i / 3) * 0.12);
  // Coloured spots on the masts' tops, their beams
  const beams: THREE.Mesh[] = [];
  const cols = [0xff2a8a, 0x2affd0, 0xffe02a, 0x7a2aff];
  cols.forEach((c, i) => {
    const pivot = new THREE.Group();
    const a = (i / cols.length) * Math.PI * 2;
    pivot.position.set(Math.cos(a) * 1.2, 2.55, Math.sin(a) * 1.2);
    g.add(pivot);
    add(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 12), black, 0, 0, 0, pivot);
    const geo = new THREE.ConeGeometry(0.6, 4, 16, 1, true);
    geo.translate(0, -2, 0);
    const beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    pivot.add(beam);
    beams.push(beam);
  });
  // Party lights round the top rails
  const bulbs: THREE.MeshBasicMaterial[] = [0xff4a4a, 0x4aff7a, 0x4a9aff, 0xffd24a].map((c) => new THREE.MeshBasicMaterial({ color: c }));
  const H = LIFT_W / 2 - 0.04;
  for (let i = 0; i < 28; i++) {
    const t = i / 28;
    const side = Math.floor(t * 4);
    const u = (t * 4 - side) * 2 - 1;
    const p = side === 0 ? [u * H, -H] : side === 1 ? [H, u * H] : side === 2 ? [-u * H, H] : [-H, -u * H];
    add(new THREE.SphereGeometry(0.03, 6, 4), bulbs[i % 4], p[0], 1.12 + Math.sin(t * Math.PI * 8) * 0.03, p[1]);
  }
  // The launcher, leant on the left speaker
  launcherModel.position.set(-1.3, 0.62, 0.25);
  launcherModel.rotation.set(0.15, 0.4, 1.2);
  g.add(launcherModel);
  return { group: g, ball, beams, woofers, bulbs, launcher: launcherModel };
}
