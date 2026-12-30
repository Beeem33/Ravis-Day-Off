import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';
import type { CombatLevel } from '../scenes/CombatScene';
import { makeCanvas, tiling } from './Level8Builder';
import { mergeStatic } from './mergeStatic';
import { quadShotgunModel } from '../entities/QuadShotgun';
import type { TankSpec } from './LabTanks';
import { LabKit, bakeGlow, reflects, reorder, takesGlow, weld, type GlowLamp } from './LabKit';
import {
  C, bench, brokenHole, cableTray, camera, canopy, ceilingLight, chain, corkboard, cryoChest, deadArm, deskClutter, dewar, dice, doorFrame, doorPanel, drape, ductRun, emergencyShower,
  extinguisher, firstAid, gasCylinder, hazardSuits, instrumentRack, island, ivStand, labDoor, lightBox, mayoStand, microscope, operatingTable, pipeRun, plate, podFigure, podRig, posterFrame,
  reactor, ringScanner, rubble, sampleFridge, screenArm, specimen, steelDesk, stool, surgicalLamp, swivelChair, tankFrame, trolley, vitalsCart, whiteboard
} from './LabProps';

/**
 * Level14Builder — the laboratory behind the blast door.
 *
 *  The lab (x −12..12, z −9..9, floor at 0): Ravi comes in through the
 *  smoking breach in the west wall. Benches of flasks and microscopes, a desk
 *  with a typed report on it, operating tables under surgical lamps, tanks of
 *  green fluid with things floating in them, posters of organs nobody has
 *  heard of, giant machines along the east wall. An open weapons crate in
 *  the middle with a quad-barrel shotgun in it. Double doors in the north
 *  wall (the scientists come through those), a single door in the south wall
 *  (the last one, with the launcher).
 *
 *  The hallway (x 4..8, z 9..62) runs north from behind the north wall; a
 *  plug of wall hides its mouth until the rocket takes it out. Its walls and
 *  ceiling come in as separate pieces so the scene can cave them in. At its
 *  end the floor drops away into a pit of purple mist, the portal hung over it.
 */

export const ROOM = { x0: -12, x1: 12, z0: -9, z1: 9, h: 4.6 };
export const HALL = { x0: 4, x1: 8, z0: 9, z1: 46, h: 3.8, pit: 46 };
/** Where he stands to take the gun out of the crate (facing −Z), and the crate. */
export const STAND = new THREE.Vector3(0.5, 0, -1.02);
export const CRATE = new THREE.Vector3(0.5, 0, -1.75);

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export interface HallPiece {
  /** Pivot group: a wall's along its foot, the ceiling's at its middle. */
  obj: THREE.Group;
  kind: 'wallL' | 'wallR' | 'ceil';
  z: number;
  /** Shut off until it's down, then it blocks the way. */
  collider: Collider;
  fallen: boolean;
}

export interface Level14Data extends CombatLevel {
  start: { pos: THREE.Vector3; yaw: number };
  paper: { mesh: THREE.Mesh; front: THREE.Vector3 };
  crate: { gun: THREE.Group; gunPump: THREE.Group };
  sciDoor: { leaves: THREE.Group[]; collider: Collider; at: THREE.Vector3 };
  rocketDoor: { leaf: THREE.Group; collider: Collider; at: THREE.Vector3 };
  plug: { obj: THREE.Group; collider: Collider; at: THREE.Vector3; edges: THREE.Group };
  hallPieces: HallPiece[];
  /** The fire door at the hallway's end: its leaf (hinged on its left), what blocks it, its middle. */
  exit: { leaf: THREE.Group; collider: Collider; at: THREE.Vector3 };
  lights: { lamps: THREE.PointLight[]; hall: THREE.PointLight[]; red: THREE.PointLight[] };
  /** The ceiling fittings, which come down with the room. */
  fixtures: THREE.Object3D[];
  tankGlow: THREE.MeshStandardMaterial[];
  /** The glass tanks: shot, they drain. */
  tanks: TankSpec[];
  screens: { tex: THREE.CanvasTexture; draw: (t: number) => void }[];
  breach: THREE.Vector3;
}

// ----------------------------------------------------------------- textures

function floorTex(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d')!;
  g.fillStyle = '#8d9690';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const v = 128 + Math.floor((Math.random() - 0.5) * 16);
      g.fillStyle = `rgb(${v + 8},${v + 16},${v + 10})`;
      g.fillRect(i * 128 + 2, j * 128 + 2, 124, 124);
    }
  for (let k = 0; k < 2600; k++) {
    const v = Math.floor(Math.random() * 60 + 60);
    g.fillStyle = `rgba(${v},${v + 4},${v},${Math.random() * 0.18})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  // Grime in the grout and blooms of old stains
  for (let k = 0; k < 14; k++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 20 + Math.random() * 60;
    const gr = g.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, `rgba(${60 + Math.random() * 30},${50 + Math.random() * 20},40,0.22)`);
    gr.addColorStop(1, 'rgba(60,50,40,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.strokeStyle = 'rgba(40,44,40,0.8)';
  g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    g.beginPath();
    g.moveTo(i * 128, 0);
    g.lineTo(i * 128, 512);
    g.moveTo(0, i * 128);
    g.lineTo(512, i * 128);
    g.stroke();
  }
  return tiling(c);
}

function wallTex(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d')!;
  // Upper half painted, lower half small ceramic tiles
  g.fillStyle = '#7f8c86';
  g.fillRect(0, 0, 512, 256);
  for (let k = 0; k < 1800; k++) {
    g.fillStyle = `rgba(40,50,45,${Math.random() * 0.08})`;
    g.fillRect(Math.random() * 512, Math.random() * 256, 3, 3);
  }
  // Drips of something down the paint
  for (let k = 0; k < 7; k++) {
    const x = Math.random() * 512;
    const len = 30 + Math.random() * 140;
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, 'rgba(70,60,30,0.25)');
    gr.addColorStop(1, 'rgba(70,60,30,0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 2 + Math.random() * 4, len);
  }
  g.fillStyle = '#3f4a46';
  g.fillRect(0, 250, 512, 10);
  for (let i = 0; i < 16; i++)
    for (let j = 0; j < 8; j++) {
      const v = 190 + Math.floor(Math.random() * 20);
      g.fillStyle = `rgb(${v - 20},${v},${v - 8})`;
      g.fillRect(i * 32 + 1, 260 + j * 32 + 1, 30, 30);
    }
  for (let k = 0; k < 900; k++) {
    g.fillStyle = `rgba(60,70,60,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * 512, 260 + Math.random() * 252, 3, 3);
  }
  return tiling(c);
}

function ceilTex(): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d')!;
  g.fillStyle = '#4b514f';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#5d6462';
  g.fillRect(4, 4, 120, 120);
  g.fillRect(132, 4, 120, 120);
  g.fillRect(4, 132, 120, 120);
  g.fillRect(132, 132, 120, 120);
  for (let k = 0; k < 600; k++) {
    g.fillStyle = `rgba(20,20,20,${Math.random() * 0.15})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  return tiling(c);
}

/** Wraps `text` to lines no wider than `w` pixels in the context's current font. */
function wrap(g: CanvasRenderingContext2D, text: string, w: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > w && line) {
      out.push(line);
      line = word;
    } else line = t;
  }
  if (line) out.push(line);
  return out;
}

/** The typed report on the desk. */
export function paperTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 1448;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d')!;
  // Aged paper: off-white, fibres, a darker edge, a coffee ring
  g.fillStyle = '#ebe3cd';
  g.fillRect(0, 0, W, H);
  for (let k = 0; k < 9000; k++) {
    const v = 190 + Math.random() * 50;
    g.fillStyle = `rgba(${v},${v - 8},${v - 30},${Math.random() * 0.1})`;
    g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 3, 1);
  }
  const edge = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  edge.addColorStop(0, 'rgba(120,90,40,0)');
  edge.addColorStop(1, 'rgba(120,90,40,0.28)');
  g.fillStyle = edge;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(120,80,40,0.22)';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(W * 0.78, H * 0.83, 110, 0.3, Math.PI * 1.85);
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(W * 0.78, H * 0.83, 98, 0, Math.PI * 2);
  g.stroke();
  // A fold across the middle
  g.fillStyle = 'rgba(90,70,40,0.08)';
  g.fillRect(0, H * 0.48, W, 4);
  // Letterhead
  g.fillStyle = '#2a2a2a';
  g.font = 'bold 30px "Courier New", Courier, monospace';
  g.fillText('CALAMITY COMPANY — BIOLOGICAL DIVISION', 80, 110);
  g.fillRect(80, 128, W - 160, 3);
  g.font = '24px "Courier New", Courier, monospace';
  g.fillText('INTERNAL — NOT FOR DISTRIBUTION', 80, 165);
  // The body, typed: slightly uneven ink, each character on its own
  const type = (s: string, x: number, y: number, size: number, bold = false): void => {
    g.font = `${bold ? 'bold ' : ''}${size}px "Courier New", Courier, monospace`;
    let cx = x;
    for (const ch of s) {
      g.fillStyle = `rgba(25,22,20,${0.78 + Math.random() * 0.22})`;
      g.fillText(ch, cx + (Math.random() - 0.5) * 1.2, y + (Math.random() - 0.5) * 1.6);
      cx += g.measureText(ch).width;
    }
  };
  let y = 290;
  type('-Documentation Day-1006', 80, y, 46, true);
  y += 120;
  g.font = '40px "Courier New", Courier, monospace';
  const para = (text: string): void => {
    for (const l of wrap(g, text, W - 170)) {
      type(l, 80, y, 40);
      y += 58;
    }
    y += 40;
  };
  para('Subject 54 - new class assigned - lethal: piercing properties');
  para('Subject 102 - Updated Trait: elastic ability increased');
  y += 40;
  para('Subjects unready for unregulated public release');
  para('[Command leash still ineffective].');
  // A stamp, crooked, and a scrawled initial
  g.save();
  g.translate(W * 0.66, H * 0.2);
  g.rotate(-0.18);
  g.strokeStyle = 'rgba(170,30,30,0.75)';
  g.lineWidth = 7;
  g.strokeRect(-170, -48, 340, 96);
  g.fillStyle = 'rgba(170,30,30,0.75)';
  g.font = 'bold 54px Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText('CLASSIFIED', 0, 20);
  g.restore();
  g.strokeStyle = 'rgba(20,30,90,0.8)';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(640, 1270);
  g.bezierCurveTo(680, 1210, 700, 1300, 740, 1240);
  g.bezierCurveTo(760, 1220, 780, 1290, 860, 1250);
  g.stroke();
  type('Dr. ', 560, 1262, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A biology wall chart: the title, a drawing of an organ (or a chart of
 * subjects) made by `draw`, callouts, and the division's footer. Organs
 * nobody has heard of, drawn the way a textbook draws a liver.
 */
function poster(title: string, sub: string, draw: (g: CanvasRenderingContext2D, label: (x: number, y: number, tx: number, ty: number, s: string) => void) => void, tint = '#e9e4d4'): THREE.CanvasTexture {
  const W = 512;
  const H = 720;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d')!;
  g.fillStyle = tint;
  g.fillRect(0, 0, W, H);
  for (let k = 0; k < 2500; k++) {
    g.fillStyle = `rgba(120,100,70,${Math.random() * 0.06})`;
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  g.fillStyle = '#22312c';
  g.fillRect(0, 0, W, 92);
  g.fillStyle = '#e8efe9';
  g.font = 'bold 34px Georgia, serif';
  g.textAlign = 'center';
  g.fillText(title, W / 2, 48);
  g.font = 'italic 18px Georgia, serif';
  g.fillText(sub, W / 2, 76);
  g.textAlign = 'left';
  const label = (x: number, y: number, tx: number, ty: number, s: string): void => {
    g.strokeStyle = '#222';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(tx, ty);
    g.stroke();
    g.fillStyle = '#222';
    g.beginPath();
    g.arc(x, y, 3, 0, Math.PI * 2);
    g.fill();
    g.font = 'bold 15px Arial, sans-serif';
    const right = tx > W / 2;
    g.textAlign = right ? 'left' : 'right';
    g.fillText(s, tx + (right ? 4 : -4), ty + 5);
    g.textAlign = 'left';
  };
  draw(g, label);
  g.fillStyle = '#22312c';
  g.fillRect(0, H - 46, W, 46);
  g.fillStyle = '#b8c8bf';
  g.font = '13px Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText('CALAMITY BIOLOGICAL DIVISION  •  REFERENCE ' + (100 + Math.floor(Math.random() * 800)) + '  •  RESTRICTED', W / 2, H - 18);
  // Wear: a torn corner, tape at the top
  g.fillStyle = 'rgba(220,210,170,0.7)';
  g.fillRect(W / 2 - 40, -6, 80, 22);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A fleshy blob: a closed curve wobbling round (cx, cy), filled with a shaded gradient. */
function blob(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, wob: number, col: [string, string], seed: number): void {
  g.beginPath();
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const k = 1 + wob * (Math.sin(a * 3 + seed) * 0.6 + Math.sin(a * 5 + seed * 2) * 0.4);
    const x = cx + Math.cos(a) * rx * k;
    const y = cy + Math.sin(a) * ry * k;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  const gr = g.createRadialGradient(cx - rx * 0.3, cy - ry * 0.3, 4, cx, cy, Math.max(rx, ry) * 1.1);
  gr.addColorStop(0, col[0]);
  gr.addColorStop(1, col[1]);
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = 'rgba(60,20,20,0.7)';
  g.lineWidth = 2;
  g.stroke();
}

function veins(g: CanvasRenderingContext2D, x: number, y: number, n: number, len: number, col: string): void {
  g.strokeStyle = col;
  for (let i = 0; i < n; i++) {
    g.lineWidth = 1 + Math.random() * 1.5;
    g.beginPath();
    let px = x;
    let py = y;
    g.moveTo(px, py);
    let a = Math.random() * Math.PI * 2;
    for (let s = 0; s < 6; s++) {
      a += (Math.random() - 0.5) * 0.9;
      px += Math.cos(a) * len / 6;
      py += Math.sin(a) * len / 6;
      g.lineTo(px, py);
    }
    g.stroke();
  }
}

function posterTextures(): THREE.CanvasTexture[] {
  const spitter = poster('THE SPITTER', 'Ventral projection gland — cross section', (g, label) => {
    // The sac, its lining, the duct up to a ring of nozzles
    blob(g, 250, 400, 120, 150, 0.08, ['#d79a7c', '#8a3f35'], 1);
    blob(g, 250, 410, 80, 105, 0.1, ['#c9d27a', '#6f7a28'], 2);
    for (let i = 0; i < 9; i++) blob(g, 200 + Math.random() * 100, 360 + Math.random() * 110, 9, 7, 0.2, ['#eef5b0', '#9aa63c'], i);
    g.fillStyle = '#a8524a';
    g.beginPath();
    g.moveTo(232, 260);
    g.bezierCurveTo(226, 210, 246, 180, 238, 140);
    g.lineTo(266, 140);
    g.bezierCurveTo(272, 180, 262, 220, 270, 260);
    g.fill();
    g.stroke();
    for (let i = -2; i <= 2; i++) {
      g.fillStyle = '#5a2420';
      g.beginPath();
      g.ellipse(252 + i * 13, 134, 5, 9, i * 0.25, 0, Math.PI * 2);
      g.fill();
    }
    veins(g, 250, 400, 10, 150, 'rgba(120,30,40,0.6)');
    label(240, 140, 90, 130, 'EJECTION RING');
    label(252, 220, 410, 200, 'PRESSURE DUCT');
    label(250, 420, 410, 470, 'CAUSTIC RESERVOIR');
    label(150, 380, 70, 330, 'MUSCLE WALL');
    label(220, 500, 90, 580, 'SECRETION NODES');
    g.fillStyle = '#333';
    g.font = '14px Georgia, serif';
    g.fillText('Fig. 3 — Range under load: 11–14 m. See Appendix C.', 60, 640);
  });
  const sponge = poster('SPINAL SPONGES', 'Dorsal absorption tissue — lateral view', (g, label) => {
    // A column of vertebrae with spongy pads swelling out between them
    for (let i = 0; i < 8; i++) {
      const y = 150 + i * 58;
      g.fillStyle = '#e8dcc0';
      g.strokeStyle = '#6d6250';
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(190, y, 90, 34, 8);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(280, y + 8);
      g.lineTo(330, y - 6);
      g.lineTo(334, y + 8);
      g.lineTo(280, y + 26);
      g.fill();
      g.stroke();
      if (i < 7) {
        blob(g, 238, y + 46, 62 + Math.sin(i) * 10, 14, 0.25, ['#f0c3a0', '#b8604e'], i * 1.7);
        for (let p = 0; p < 14; p++) {
          g.fillStyle = 'rgba(110,40,30,0.55)';
          g.beginPath();
          g.arc(190 + Math.random() * 100, y + 40 + Math.random() * 12, 1.5 + Math.random() * 2, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    label(190, 223, 80, 200, 'DORSAL SPONGE');
    label(300, 290, 420, 270, 'MARROW WICK');
    label(240, 380, 420, 410, 'FLUID RESERVOIR');
    label(200, 495, 80, 520, 'EXPANSION SEAM');
    g.fillStyle = '#333';
    g.font = '14px Georgia, serif';
    g.fillText('Volume at full saturation: approx. x3.6 resting.', 70, 640);
  });
  const heart = poster('THE HOLLOW HEART', 'Six-chamber circulatory pump', (g, label) => {
    blob(g, 256, 380, 130, 150, 0.06, ['#c55a50', '#6a1f22'], 4);
    const ch: [number, number][] = [[205, 320], [305, 320], [190, 420], [320, 420], [255, 480], [255, 370]];
    ch.forEach(([x, y], i) => blob(g, x, y, 34, 38, 0.15, ['#e3958a', '#8f3330'], i * 2));
    g.strokeStyle = '#4a6fa0';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(230, 240);
    g.bezierCurveTo(220, 180, 170, 170, 150, 140);
    g.moveTo(290, 240);
    g.bezierCurveTo(300, 170, 360, 180, 380, 130);
    g.stroke();
    label(205, 320, 70, 280, 'FORE-ATRIUM');
    label(305, 320, 430, 280, 'ECHO CHAMBER');
    label(255, 480, 420, 560, '6th VENTRICLE');
    label(190, 420, 70, 470, 'REFLUX VALVE');
    label(150, 145, 70, 120, 'COLD RETURN');
  });
  const quill = poster('QUILL GLAND', 'Keratin lance formation — stages I–IV', (g, label) => {
    for (let s = 0; s < 4; s++) {
      const x = 90 + s * 112;
      blob(g, x, 470, 40, 34, 0.1, ['#d9a58e', '#8a4a3c'], s);
      const L = 40 + s * 70;
      g.fillStyle = '#e6e1cf';
      g.strokeStyle = '#555';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x - 7, 450);
      g.lineTo(x, 450 - L);
      g.lineTo(x + 7, 450);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#333';
      g.font = 'bold 16px Arial';
      g.textAlign = 'center';
      g.fillText(['I', 'II', 'III', 'IV'][s], x, 540);
      g.textAlign = 'left';
    }
    label(426, 200, 300, 150, 'TIP: MINERALISED');
    label(90, 470, 60, 600, 'ROOT SAC');
    g.fillStyle = '#333';
    g.font = '14px Georgia, serif';
    g.fillText('Penetration test: 6 mm steel plate — PASS', 70, 640);
  });
  const chart = poster('SUBJECT TRAIT INDEX', 'Quarterly assessment — class assignments', (g) => {
    const rows = [['S-17', 'REGEN', 0.4], ['S-31', 'DENSITY', 0.62], ['S-54', 'PIERCING', 0.93], ['S-77', 'ACID', 0.55], ['S-102', 'ELASTIC', 0.88], ['S-118', 'MIMIC', 0.21]] as const;
    rows.forEach(([id, trait, v], i) => {
      const y = 150 + i * 72;
      // A silhouette, more wrong the higher the score
      g.fillStyle = '#3a3a3a';
      g.beginPath();
      g.arc(70, y + 10, 12, 0, Math.PI * 2);
      g.fill();
      g.fillRect(62 + (v > 0.8 ? -6 : 0), y + 22, 16 + (v > 0.8 ? 12 : 0), 30);
      g.font = 'bold 16px Arial';
      g.fillStyle = '#222';
      g.fillText(id, 100, y + 22);
      g.font = '14px Arial';
      g.fillText(trait, 100, y + 42);
      g.fillStyle = '#cfcab8';
      g.fillRect(200, y + 18, 260, 22);
      g.fillStyle = v > 0.8 ? '#9a2a22' : '#3d6b55';
      g.fillRect(200, y + 18, 260 * v, 22);
      g.strokeStyle = '#555';
      g.strokeRect(200, y + 18, 260, 22);
    });
    g.fillStyle = '#9a2a22';
    g.font = 'bold 15px Arial';
    g.fillText('RED: EXCEEDS CONTAINMENT RATING', 70, 610);
  }, '#ece8da');
  const cell = poster('CELL DIVISION', 'Accelerated mitosis under compound K-6', (g, label) => {
    for (let i = 0; i < 4; i++) {
      const x = 130 + (i % 2) * 250;
      const y = 230 + Math.floor(i / 2) * 230;
      blob(g, x, y, 80 + i * 4, 70, 0.05, ['#cfe3d6', '#6f9a86'], i);
      blob(g, x - 20 + i * 8, y, 22, 20, 0.1, ['#7b5ea0', '#3a2a5a'], i + 3);
      if (i > 1) blob(g, x + 26, y + 6, 18, 16, 0.1, ['#7b5ea0', '#3a2a5a'], i + 5);
      g.fillStyle = '#333';
      g.font = 'bold 15px Arial';
      g.fillText(['00:00', '00:40', '01:10', '01:25'][i], x - 22, y + 100);
    }
    label(130, 230, 60, 130, 'NUCLEUS (ENLARGED)');
  });
  return [spitter, sponge, heart, quill, chart, cell];
}

/** A screen's face: a waveform, a readout, scrolling numbers. */
function screen(kind: number): { tex: THREE.CanvasTexture; draw: (t: number) => void } {
  const c = makeCanvas(256, 160);
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const col = ['#5dff9a', '#6fd8ff', '#ffb050'][kind % 3];
  const draw = (t: number): void => {
    g.fillStyle = '#04100a';
    g.fillRect(0, 0, 256, 160);
    g.strokeStyle = 'rgba(80,140,100,0.25)';
    g.lineWidth = 1;
    for (let x = 0; x < 256; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 160);
      g.stroke();
    }
    g.strokeStyle = col;
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x < 256; x += 2) {
      const u = x / 256 + t * 0.4;
      const y = kind % 2
        ? 80 + Math.sin(u * 30) * 18 * Math.sin(u * 3) + (Math.sin(u * 97) > 0.97 ? -40 : 0)
        : 90 - Math.max(0, Math.sin(u * 14) ** 30) * 60 + Math.sin(u * 60) * 3;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = col;
    g.font = 'bold 14px monospace';
    g.fillText(['SUBJ 54  VITALS', 'SUBJ 102 ELAST.', 'CHAMBER 3 TEMP'][kind % 3], 8, 18);
    g.fillText((Math.sin(t * 0.7 + kind) * 40 + 120).toFixed(1), 190, 150);
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, draw };
}

// ----------------------------------------------------------------- builder

export class Level14Builder {
  private group = new THREE.Group();
  private props = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private M = {
    floor: takesGlow(new THREE.MeshStandardMaterial({ roughness: 0.62 })),
    wall: takesGlow(new THREE.MeshStandardMaterial({ roughness: 0.8 })),
    ceil: takesGlow(new THREE.MeshStandardMaterial({ roughness: 0.9 })),
    glass: reflects(new THREE.MeshStandardMaterial({ color: 0xcfeef0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false }), 1.3),
    sheet: new THREE.MeshStandardMaterial({ color: 0xc9d6d2, roughness: 0.6 })
  };
  /** The lab's models, each folded in with the rest of its corner of the room. */
  private sets: THREE.Group[] = [];
  /** What's lit without a light (see bakeGlow). */
  private glows: GlowLamp[] = [];
  private tankGlow: THREE.MeshStandardMaterial[] = [];
  private tanks: TankSpec[] = [];
  private fixtures: THREE.Object3D[] = [];
  private screens: { tex: THREE.CanvasTexture; draw: (t: number) => void }[] = [];
  private lamps: THREE.PointLight[] = [];
  private red: THREE.PointLight[] = [];

  build(): Level14Data {
    const M = this.M;
    const ft = floorTex();
    M.floor.map = ft;
    ft.repeat.set(12, 9);
    const wt = wallTex();
    M.wall.map = wt;
    const ct = ceilTex();
    M.ceil.map = ct;
    ct.repeat.set(10, 8);
    this.group.add(this.props);

    this.buildRoom();
    const paper = this.buildDesk();
    this.buildBenches();
    this.buildOperatingTables();
    this.buildTanks();
    this.buildMachines();
    this.buildPosters();
    this.buildWalls();
    const crate = this.buildCrate();
    const sciDoor = this.buildSciDoor();
    const rocketDoor = this.buildRocketDoor();
    const plug = this.buildPlug();
    const hall = this.buildHall();
    this.buildBreach();
    this.buildLights();

    this.shootables = mergeStatic(this.group, [this.props], this.shootables);
    // (folded a quarter of the room at a time: what's behind him isn't drawn)
    this.shootables = mergeStatic(this.group, this.sets, this.shootables, { cell: 12 });
    reorder(this.group);
    weld(this.group);
    bakeGlow(this.group, this.glows);

    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      start: { pos: V(-11.2, 0, 0.2), yaw: -Math.PI / 2 },
      paper,
      crate,
      sciDoor,
      rocketDoor,
      plug,
      hallPieces: hall.pieces,
      exit: hall.exit,
      lights: { lamps: this.lamps, hall: hall.lights, red: this.red },
      fixtures: this.fixtures,
      tankGlow: this.tankGlow,
      tanks: this.tanks,
      screens: this.screens,
      breach: V(ROOM.x0, 0, 0)
    };
  }

  // ------------------------------------------------------------- helpers

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.props): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /** A model of the lab's, put together by `fn` and stood here: solid to a bullet, folded in with the rest. */
  private put(x: number, y: number, z: number, ry: number, fn: (k: LabKit) => void): void {
    const k = new LabKit();
    fn(k);
    const g = k.build(new THREE.Group(), 0.7);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    this.sets.push(g);
  }

  /** Light on what's round it, from something that isn't one of the real lights: how strong, how far. */
  private glow(x: number, y: number, z: number, hex: number, k: number, r: number): void {
    this.glows.push({ p: V(x, y, z), c: new THREE.Color(hex).multiplyScalar(k), r });
  }

  private collide(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c: Collider = { box: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)) };
    this.colliders.push(c);
    return c;
  }

  /** A wall slab `h` high from `y0` up, cut up fine, its UVs in the room's own metres so the tiles run on from one to the next. */
  private wall(x: number, z: number, len: number, alongX: boolean, h = ROOM.h, mat: THREE.Material = this.M.wall, parent: THREE.Object3D = this.props, y0 = 0): THREE.Mesh {
    const T = 0.3;
    const n = Math.max(1, Math.round(len / 0.34));
    const geo = new THREE.BoxGeometry(alongX ? len : T, h, alongX ? T : len, alongX ? n : 1, Math.max(1, Math.round(h / 0.36)), alongX ? 1 : n);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const a = alongX ? x + pos.getX(i) : z + pos.getZ(i);
      uv.setXY(i, a / 2.3, (pos.getY(i) + h / 2 + y0) / 2.3);
    }
    const m = this.mesh(geo, mat, x, y0 + h / 2, z, parent);
    this.shootables.push(m);
    return m;
  }

  // ------------------------------------------------------------- the room

  private buildRoom(): void {
    const { x0, x1, z0, z1, h } = ROOM;
    const M = this.M;
    // (floor, walls and ceiling cut up finely enough to take what the tanks and strips throw on them)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, 72, 54), M.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 0);
    this.props.add(floor);
    this.shootables.push(floor);
    this.collide(x0 - 1, -1, z0 - 1, x1 + 1, 0, z1 + 1);
    // The ceiling, and over the doors and the hole: a pressure shot would have him out through the lot
    this.collide(x0 - 1, h, z0 - 1, x1 + 1, h + 1, z1 + 1);
    this.collide(-4.65, 2.3, z0 - 0.5, -3.35, h, z0 + 0.15);
    this.collide(-5.3, 2.6, z1 - 0.15, -2.7, h, z1 + 0.5);
    this.collide(x0 - 0.5, 3.1, -1.3, x0 + 0.15, h, 1.3);
    this.collide(4, HALL.h, z1 - 0.15, 8, h, z1 + 0.5);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, 30, 22), M.ceil);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, h, 0);
    this.props.add(ceil);
    // West wall round the breach (z −1.3..1.3, up to 3.1)
    this.wall(x0, (z0 - 1.3) / 2, -1.3 - z0, false);
    this.wall(x0, (z1 + 1.3) / 2, z1 - 1.3, false);
    this.wall(x0, 0, 2.6, false, h - 3.1, M.wall, this.props, 3.1);
    this.collide(x0 - 0.5, 0, z0, x0 + 0.15, h, -1.3);
    this.collide(x0 - 0.5, 0, 1.3, x0 + 0.15, h, z1);
    // East wall
    this.wall(x1, 0, z1 - z0, false);
    this.collide(x1 - 0.15, 0, z0, x1 + 0.5, h, z1);
    // South wall round its door (x −4.65..−3.35, 2.3 high)
    this.wall((x0 - 4.65) / 2, z0, -4.65 - x0, true);
    this.wall((x1 - 3.35) / 2, z0, x1 + 3.35, true);
    this.wall(-4, z0, 1.3, true, h - 2.3, M.wall, this.props, 2.3);
    this.collide(x0, 0, z0 - 0.5, -4.65, h, z0 + 0.15);
    this.collide(-3.35, 0, z0 - 0.5, x1, h, z0 + 0.15);
    // North wall: round the double doors (x −5.3..−2.7, 2.6 high) and the plug (x 4..8)
    this.wall((x0 - 5.3) / 2, z1, -5.3 - x0, true);
    this.wall(-4, z1, 2.6, true, h - 2.6, M.wall, this.props, 2.6);
    this.wall(0.65, z1, 6.7, true);
    this.wall(10, z1, 4, true);
    this.wall(6, z1, 4, true, h - HALL.h, M.wall, this.props, HALL.h);
    this.collide(x0, 0, z1 - 0.15, -5.3, h, z1 + 0.5);
    this.collide(-2.7, 0, z1 - 0.15, 4, h, z1 + 0.5);
    this.collide(8, 0, z1 - 0.15, x1, h, z1 + 0.5);
    // Skirting: a coved rubber base with a steel cap, broken at the doors, the breach and the plug
    const skirt = (x: number, z: number, len: number, alongX: boolean, out: number): void =>
      this.put(x, 0, z, 0, (k) => {
        if (alongX) {
          k.slab('satin', C.dark, len, 0.13, 0.025, 0, 0.065, out * 0.012, 0.35);
          k.slab('metal', C.gun, len, 0.012, 0.03, 0, 0.134, out * 0.014, 0.5);
        } else {
          k.slab('satin', C.dark, 0.025, 0.13, len, out * 0.012, 0.065, 0, 0.35);
          k.slab('metal', C.gun, 0.03, 0.012, len, out * 0.014, 0.134, 0, 0.5);
        }
      });
    skirt(-8.4, z0 + 0.15, 6.9, true, 1);
    skirt(4.3, z0 + 0.15, 15.1, true, 1);
    skirt(-8.7, z1 - 0.15, 6.4, true, -1);
    skirt(0.65, z1 - 0.15, 6.4, true, -1);
    skirt(9.95, z1 - 0.15, 3.8, true, -1);
    skirt(x0 + 0.15, -5.2, 7.3, false, 1);
    skirt(x0 + 0.15, 5.2, 7.3, false, 1);
    skirt(x1 - 0.15, 0, z1 - z0 - 0.3, false, -1);
    // Pipes along the tops of the walls
    const L = x1 - x0 - 0.4;
    this.put(0, h - 0.35, z0 + 0.32, 0, (k) => {
      pipeRun(k, L, 0.055, 0x9aa5aa, C.green, -0.17);
      k.in(0, -0.17, 0.01, 0, 0, 0, () => pipeRun(k, L, 0.032, C.copper, C.blue, -0.18));
    });
    this.put(0, h - 0.35, z1 - 0.32, 0, (k) => {
      pipeRun(k, L, 0.055, 0x9aa5aa, C.yellow, 0.17);
      k.in(0, -0.16, -0.01, 0, 0, 0, () => pipeRun(k, L, 0.03, C.red, C.white, 0.18));
    });
    for (const s of [-1, 1])
      this.put(s * (x1 - 0.3), h - 0.28, 0, Math.PI / 2, (k) => {
        pipeRun(k, z1 - z0 - 0.8, 0.04, 0x7c868b, C.orange, s * 0.15);
        k.in(0, -0.13, 0, 0, 0, 0, () => pipeRun(k, z1 - z0 - 0.8, 0.026, C.copper, C.white, s * 0.15));
      });
    // Conduit dropped off them to boxes on the wall
    const drop = (x: number, z: number, ry: number, to: number): void =>
      this.put(x, 0, z, ry, (k) => {
        k.rod('metal', 0x8b959a, [0, to, 0.03], [0, h - 0.4, 0.03], 0.013, 7);
        for (let y = to + 0.4; y < h - 0.5; y += 0.8) k.box('metal', C.gun, 0.05, 0.02, 0.035, 0, y, 0.02, 0, 0, 0, 0);
        k.box('metal', 0x8b959a, 0.13, 0.16, 0.06, 0, to, 0.03, 0, 0, 0, 0.006);
        for (const a of [-1, 1]) for (const b of [-1, 1]) k.bolt(a * 0.05, to + b * 0.065, 0.061, 0.006);
      });
    drop(-5.95, z0 + 0.15, 0, 1.55);
    drop(-3.0, z0 + 0.15, 0, 1.75);
    drop(3.35, z0 + 0.15, 0, 1.6);
    drop(-5.75, z1 - 0.15, Math.PI, 1.55);
    drop(8.3, z1 - 0.15, Math.PI, 2.35);
    drop(x0 + 0.15, -3.05, Math.PI / 2, 2.6);
    drop(x0 + 0.15, 2.8, Math.PI / 2, 2.4);
    drop(x1 - 0.15, 0.28, -Math.PI / 2, 2.7);
    // The cable tray down the middle, sprinklers, a camera in two corners, a speaker
    this.put(0, h - 0.5, 0, 0, (k) => cableTray(k, z1 - z0 - 0.4, 0.5));
    for (const [x, z] of [[-6, -1], [-6, 6.6], [4.6, 1.2], [4.6, 6.4], [10, -2]])
      this.put(x, h, z, 0, (k) => {
        k.cyl('satin', C.white, 0.05, 0.055, 0.018, 0, -0.009, 0, 0, 0, 0, 14);
        k.cyl('metal', C.brass, 0.012, 0.012, 0.05, 0, -0.04, 0);
        for (const s of [-1, 1]) k.rod('metal', C.brass, [s * 0.012, -0.05, 0], [s * 0.006, -0.085, 0], 0.003, 5);
        k.cyl('glow', 0xff3020, 0.004, 0.004, 0.025, 0, -0.066, 0, 0, 0, 0, 6);
        k.cyl('metal', C.brass, 0.022, 0.022, 0.003, 0, -0.088, 0, 0, 0, 0, 10);
      });
    this.put(-6.4, 3.75, z1 - 0.15, Math.PI, (k) => camera(k));
    this.put(x1 - 0.15, 3.85, 4.4, -Math.PI / 2, (k) => camera(k));
    for (const [x, z, ry] of [[1.9, z1 - 0.15, Math.PI], [-9.2, z0 + 0.15, 0]] as const)
      this.put(x, 3.7, z, ry, (k) => {
        k.box('satin', C.white, 0.34, 0.24, 0.16, 0, 0, 0.08, 0, 0, 0, 0.02);
        k.box('matte', 0x23292b, 0.3, 0.2, 0.006, 0, 0, 0.161, 0, 0, 0, 0);
        for (let i = 0; i < 7; i++) k.box('satin', C.white, 0.3, 0.008, 0.008, 0, -0.084 + i * 0.028, 0.163, 0, 0, 0, 0);
      });
    // The drain in the floor and the fall round it, hazard lines round the middle, worn through in places
    this.put(2.5, 0, 1.5, 0, (k) => {
      k.print('drain', 0.44, 0.44, 0, 0.005, 0, -Math.PI / 2);
      k.ring('metal', C.gun, 0.225, 0.008, 0, 0.002, 0, Math.PI / 2, 0, 0, 26, 5);
    });
    const r = dice(3);
    for (const [x, z, w, d] of [[0.5, -4.2, 9, 0.08], [0.5, 4.2, 9, 0.08], [-4, 0, 0.08, 8.4], [5, 0, 0.08, 8.4]] as const)
      this.put(x, 0, z, 0, (k) => {
        const long = Math.max(w, d);
        for (let u = -long / 2; u < long / 2 - 0.05; ) {
          const l = Math.min(0.35 + r() * 0.8, long / 2 - u);
          k.box('matte', r() < 0.3 ? 0x8a7430 : C.yellow, w > d ? l : 0.08, 0.004, w > d ? 0.08 : l, w > d ? u + l / 2 : 0, 0.002, w > d ? 0 : u + l / 2, 0, 0, 0, 0);
          u += l + (r() < 0.3 ? 0.02 + r() * 0.06 : 0);
        }
      });
  }

  // ------------------------------------------------------------- the desk and the report

  private buildDesk(): Level14Data['paper'] {
    const x = -7.6;
    const z = -3.3;
    this.put(x, 0, z, 0, (k) => {
      steelDesk(k);
      k.in(0, 0.905, 0, 0, 0, 0, () => deskClutter(k));
      k.in(-0.55, 0.905, -0.17, 0, 0.6, 0, () => microscope(k));
    });
    this.collide(x - 0.9, 0, z - 0.43, x + 0.9, 0.9, z + 0.43);
    // His chair, shoved back and round, as he left it
    this.put(x - 1.3, 0, z + 0.55, 0.9, (k) => swivelChair(k));
    // A wire bin by it, balls of paper in and round it
    this.put(x + 1.2, 0, z + 0.1, 0, (k) => {
      k.turn('metal', C.gun, [[0, 0.004], [0.12, 0.004], [0.15, 0.3], [0.145, 0.3], [0.117, 0.01]], 0, 0, 0, 16);
      const r = dice(12);
      for (let i = 0; i < 9; i++) k.add('matte', C.paper, new THREE.IcosahedronGeometry(0.036 + r() * 0.012, 0), i < 6 ? (r() - 0.5) * 0.15 : -0.3 + r() * 0.9, i < 6 ? 0.26 + r() * 0.06 : 0.036, i < 6 ? (r() - 0.5) * 0.15 : 0.2 + r() * 0.2, r() * 3, r() * 3, r() * 3);
    });
    // The report, face up, angled toward whoever comes in
    const mat = new THREE.MeshStandardMaterial({ map: paperTexture(), roughness: 0.9, emissive: 0x302a20, emissiveIntensity: 0.25 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.297), mat);
    mesh.rotation.set(-Math.PI / 2, 0, -0.35 - Math.PI / 2);
    mesh.position.set(x - 0.05, 0.9115, z + 0.12);
    this.group.add(mesh);
    // A small warm pool of light on it
    const l = new THREE.PointLight(0xffd8a0, 3.5, 3, 1.6);
    l.position.set(x + 0.4, 1.35, z);
    this.group.add(l);
    return { mesh, front: V(x - 0.05, 0, z + 1.1) };
  }

  /** A screen's picture, which the scene keeps redrawing, on a face `w` × `h` (added to `to`, at its own place in it). */
  private face(w: number, h: number, to: THREE.Object3D, x: number, y: number, z: number, rx = 0): void {
    const sc = screen(this.screens.length);
    this.screens.push(sc);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sc.tex }));
    m.position.set(x, y, z);
    m.rotation.x = rx;
    to.add(m);
  }

  /** A place to hang things that aren't folded in: `x, y, z`, turned `ry`. */
  private spot(x: number, y: number, z: number, ry = 0): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    return g;
  }

  private buildBenches(): void {
    // Against the south wall and the north, either side of the doors: what's on each, west to east as you face it
    const back = 0.415;
    const benches: { x: number; len: number; north: boolean; items: string[]; sink?: number; screen: number }[] = [
      { x: -8.4, len: 5.4, north: false, sink: 0.55, screen: 1.75, items: ['microscope', 'rack', 'hotplate', 'conical', 'bottles', 'burette', 'notebook', 'petri', 'pipettes', 'beaker', 'centrifuge', 'round', 'cylinder', 'gloves'] },
      { x: 5.9, len: 3.0, north: false, screen: 0.55, items: ['incubator', 'microscope', 'rack', 'bunsen', 'conical', 'balance', 'sharps', 'round', 'cylinder'] },
      { x: -8.6, len: 5.2, north: true, sink: -0.6, screen: 1.5, items: ['balance', 'notebook', 'burette', 'rack', 'ice', 'bottles', 'hotplate', 'cylinder', 'microscope', 'conical', 'petri', 'centrifuge', 'gloves', 'beaker'] },
      { x: 0.4, len: 4.6, north: true, screen: -1.2, items: ['rack', 'beaker', 'microscope', 'round', 'bottles', 'hotplate', 'incubator', 'notebook', 'petri', 'sharps', 'cylinder', 'pipettes', 'rack', 'conical'] }
    ];
    benches.forEach(({ x, len, north, items, sink, screen: at }, i) => {
      const z = north ? ROOM.z1 - 0.15 - back : ROOM.z0 + 0.15 + back;
      const ry = north ? Math.PI : 0;
      const s = north ? -1 : 1;
      this.put(x, 0, z, ry, (k) => {
        bench(k, len, 11 + i * 7, items, { sink });
        // The screen's housing, on an arm off the wall
        k.rod('metal', C.steel, [at, 1.45, -0.4], [at, 1.45, -0.26], 0.018, 9);
        k.box('metal', C.gun, 0.1, 0.12, 0.02, at, 1.45, -0.4);
        k.box('satin', 0x1e2325, 0.58, 0.38, 0.035, at, 1.45, -0.235, 0, 0, 0, 0.009);
        for (let b = 0; b < 4; b++) k.box('satin', 0x4a5357, 0.012, 0.005, 0.004, at + 0.18 + b * 0.022, 1.272, -0.217, 0, 0, 0, 0);
      });
      this.face(0.53, 0.33, this.spot(x, 0, z, ry), at, 1.455, -0.2165);
      this.collide(x - len / 2, 0, z - 0.42, x + len / 2, 0.95, z + 0.42);
      for (let u = -len / 2 + 0.35; u < len / 2; u += 0.62) this.glow(x + u, 1.62, z - s * 0.08, 0xdff2ff, 0.17, 1.5);
      this.glow(x + s * at, 1.45, z + s * 0.1, [0x5dff9a, 0x6fd8ff, 0xffb050][i % 3], 0.05, 1.1);
    });
    // Stools, one pushed back
    for (const [x, z] of [[-9.55, -7.35], [5.5, -7.25], [-7.4, 7.35], [-10.2, 7.45]]) {
      this.put(x, 0, z, x * 1.7, (k) => stool(k));
      this.collide(x - 0.18, 0, z - 0.18, x + 0.18, 0.7, z + 0.18);
    }
  }

  private buildOperatingTables(): void {
    const tables: [number, number, number][] = [
      [8.2, -4.6, 0.15],
      [-8.6, 4.4, -0.1]
    ];
    tables.forEach(([x, z, ry], ti) => {
      this.put(x, 0, z, ry, (k) => {
        operatingTable(k, ti === 1);
        if (ti === 0) {
          // A sheet over something, its shape wrong: too long, a knee too many, and an arm that's got out
          const seg = (a: number, b: number, x0: number, z0: number, x1: number, z1: number): number => {
            const dx = x1 - x0;
            const dz = z1 - z0;
            const u = Math.max(0, Math.min(1, ((a - x0) * dx + (b - z0) * dz) / Math.max(1e-6, dx * dx + dz * dz)));
            return Math.hypot(a - x0 - dx * u, b - z0 - dz * u);
          };
          const ridge = (d: number, w: number, h: number): number => h * Math.sqrt(Math.max(0, 1 - (d / w) ** 2));
          const hill = (d: number, w: number, h: number): number => h * Math.exp(-((d / w) ** 2));
          drape(k, 0xc2d0ca, 0.375, 1.0, 0.962, (a, b) =>
            Math.max(
              // Head (long), shoulders, trunk
              ridge(seg(a, b, 0.03, -0.86, 0.02, -0.72), 0.115, 0.165),
              ridge(seg(a, b, -0.2, -0.5, 0.2, -0.52), 0.12, 0.125),
              ridge(seg(a, b, 0, -0.5, 0, 0), 0.2, 0.16),
              // Three legs, two of them bent; feet
              ridge(seg(a, b, -0.09, 0, -0.17, 0.84), 0.09, 0.1),
              ridge(seg(a, b, 0.05, 0, 0.0, 0.84), 0.085, 0.09),
              ridge(seg(a, b, 0.12, 0, 0.21, 0.8), 0.09, 0.1),
              hill(seg(a, b, -0.15, 0.36, -0.16, 0.42), 0.13, 0.27),
              hill(seg(a, b, 0.17, 0.46, 0.18, 0.52), 0.12, 0.21),
              hill(seg(a, b, -0.18, 0.88, -0.17, 0.88), 0.07, 0.19),
              hill(seg(a, b, 0.0, 0.89, 0.02, 0.89), 0.065, 0.17),
              hill(seg(a, b, 0.21, 0.86, 0.22, 0.86), 0.07, 0.19),
              0.012
            ), 0.27);
          k.in(-0.4, 0.93, -0.22, 0, Math.PI, 0.1, () => deadArm(k));
        } else {
          // Bare, the straps undone, what ran off it still there
          for (const [a, b, s] of [[0.05, 0.2, 0.17], [-0.12, 0.42, 0.1], [0.2, -0.1, 0.08], [0.15, 0.4, 0.07]]) k.add('satin', 0x3c0d0b, new THREE.CircleGeometry(s, 14), a, 0.9575 + s * 0.004, b, -Math.PI / 2, 0, 0, 1, 1.25, 1);
          for (const [a, l] of [[0.1, 0.3], [0.16, 0.42], [0.24, 0.2]]) k.box('satin', 0x3c0d0b, 0.002, l, 0.02, 0.352, 0.94 - l / 2, a, 0, 0, 0, 0);
          k.add('satin', 0x2c0a09, new THREE.CircleGeometry(0.19, 16), 0.5, 0.004, 0.18, -Math.PI / 2, 0, 0, 1, 1.5, 1);
        }
        k.in(ti === 0 ? 0.8 : -0.82, 0, -0.35, 0, ti === 0 ? Math.PI : 0, 0, () => mayoStand(k, true));
        k.in(ti === 0 ? -0.66 : 0.62, 0, -0.85, 0, 0, 0, () => ivStand(k, [ti === 0 ? 0.36 : -0.3, 0.99, 0.32], ti === 0 ? 0xa04cff : 0x4cff70));
        k.in(0, 2.55, 0, 0, ti ? 0.7 : 0.2, 0, () => surgicalLamp(k, ROOM.h - 2.55));
      });
      this.glow(x, 2.3, z, 0xf2f8ff, 0.75, 3.1);
      this.collide(x - 0.45, 0, z - 1.1, x + 0.45, 0.98, z + 1.1);
      // (the instruments' stand and the drip's)
      for (const [a, b, r, h] of [[ti === 0 ? 0.8 : -0.82, -0.35, 0.2, 1.05], [ti === 0 ? -0.66 : 0.62, -0.85, 0.09, 1.9]]) {
        const p = V(a, 0, b).applyAxisAngle(V(0, 1, 0), ry);
        this.collide(x + p.x - r, 0, z + p.z - r, x + p.x + r, h, z + p.z + r);
      }
    });
    this.put(6.95, 0, -5.75, 0.55, (k) => vitalsCart(k));
    this.collide(6.7, 0, -6.0, 7.2, 1.35, -5.5);
    this.glow(6.95 + 0.2, 1.25, -5.4, 0x5dffb0, 0.05, 1.2);
  }

  /** Specimen tanks: tall glass cylinders of lit green fluid, each with something floating in it. */
  private buildTanks(): void {
    const spots: [number, number][] = [[-10.6, -6.6], [-10.6, 6.6], [10.9, 7.4], [2.2, -7.9], [3.3, 7.6]];
    // (the way into each: its panel's there, and no rod across it; the last one's where a man's kicked through)
    const open = [Math.PI * 0.27, Math.PI * 0.72, -Math.PI * 0.75, 0.12, Math.atan2(-3.3, -6)];
    spots.forEach(([x, z], i) => {
      const glow = new THREE.MeshStandardMaterial({ color: 0x2c8a3a, emissive: 0x42ff6a, emissiveIntensity: 0.9, transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false });
      this.tankGlow.push(glow);
      this.put(x, 0, z, 0, (k) => {
        tankFrame(k, 0.47, 0.35, 2.5, 2.82, 0x58ff86, open[i], (['temp', 'bar', 'psi'] as const)[i % 3]);
        // Pipes up into the ceiling, a flange on each
        for (const s of [-1, 1]) {
          k.rod('metal', s < 0 ? C.copper : 0x98a3a8, [s * 0.24, 2.78, 0], [s * 0.24, ROOM.h, 0], 0.036, 10);
          for (const y of [2.88, 3.7]) k.cyl('metal', C.gun, 0.062, 0.062, 0.035, s * 0.24, y, 0, 0, 0, 0, 12);
          k.cyl('metal', C.gun, 0.075, 0.075, 0.02, s * 0.24, ROOM.h - 0.01, 0, 0, 0, 0, 12);
        }
      });
      const { glass, fluid } = this.tankGlass(x, z, 0.47, 0.45, 1.4, 22, glow);
      const body = new THREE.Group();
      body.position.set(x, 1.4, z);
      this.group.add(body);
      const skin = new THREE.MeshStandardMaterial({ color: [0xb8685c, 0xc8c0a2, 0xc09a8c, 0xc99a94, 0xa0907a][i], vertexColors: true, roughness: 0.3, emissive: [0x3a100c, 0x2c2a1c, 0x30201a, 0x34201e, 0x241c10][i], emissiveIntensity: 1 });
      const thing = new THREE.Mesh(specimen(i), skin);
      thing.rotation.y = open[i];
      body.add(thing);
      const on: THREE.Vector3[] = [
        [V(0, 0.24, 0), V(0.11, 0.26, 0.02), V(-0.05, 0.25, 0.07)],
        [V(0, 0.38, 0.02), V(-0.03, 0.2, -0.05), V(0.03, 0.1, -0.06)],
        [V(-0.05, 0.22, 0.02), V(0.05, 0.22, 0.02), V(0, 0.0, -0.13)],
        [V(-0.06, 0.2, 0), V(0.06, 0.2, 0), V(0, 0.18, -0.08)],
        [V(-0.06, 0.12, 0), V(0.06, 0.12, 0), V(0, 0.13, -0.05)]
      ][i];
      const tubes = on.map((p, t) => this.tankTube(0.007, p.applyAxisAngle(V(0, 1, 0), open[i]), V(x + (t - 1) * 0.11, 2.5, z)));
      this.tanks.push({ x, z, glass, fluid, r: 0.47, rf: 0.45, y0: 0.395, y1: 2.345, cap: 2.5, rim: { r: 0.55, y: 0.35 }, body, home: 1.4, draft: 0.05, lie: 1.0, tubes, color: new THREE.Color(0x3fdc62) });
      this.collide(x - 0.62, 0, z - 0.62, x + 0.62, 2.8, z + 0.62);
      this.tankLight(x, z, 0x4cff7c);
    });
  }

  /** What a tank throws on the floor and the walls round it. */
  private tankLight(x: number, z: number, hex: number): void {
    for (const y of [0.55, 1.35, 2.15]) this.glow(x, y, z, hex, 0.18, 2.7);
  }

  /** A tank's glass (a round's to hit it) and the fluid in it, standing on its own bottom so its level can go down. */
  private tankGlass(x: number, z: number, r: number, rf: number, mid: number, seg: number, mat: THREE.Material): { glass: THREE.Mesh; fluid: THREE.Mesh } {
    const glass = this.mesh(new THREE.CylinderGeometry(r, r, 2.1, seg * 2, 1, true), this.M.glass, x, mid, z, this.group);
    this.shootables.push(glass);
    const fluid = new THREE.Mesh(new THREE.CylinderGeometry(rf, rf, 1, seg * 2).translate(0, 0.5, 0), mat);
    fluid.position.set(x, mid - 1, z);
    fluid.renderOrder = 2;
    glass.renderOrder = 3;
    this.group.add(fluid);
    return { glass, fluid };
  }

  /** One of the tubes to what's in a tank: from `on` it (its own frame) to `top`, on the cap. */
  private tankTube(r: number, on: THREE.Vector3, top: THREE.Vector3): TankSpec['tubes'][number] {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 6), this.M.sheet);
    this.group.add(mesh);
    return { mesh, on, top };
  }

  /** The big apparatus along the east wall: a scanner ring, a reactor drum, cabinets of lights. */
  private buildMachines(): void {
    this.put(9.6, 0, 2.0, 0, (k) => ringScanner(k));
    this.collide(7.3, 0, 0.6, 12, 3.4, 3.4);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.glow(9.6 - 0.62, 1.66 + Math.sin(a) * 1.24, 2.0 + Math.cos(a) * 1.24, 0xff7038, 0.075, 1.7);
    }
    // The reactor in the south-east corner
    const dx = 10.2;
    const dz = -7.0;
    this.put(dx, 0, dz, 0, (k) => reactor(k, ROOM.h));
    this.collide(dx - 1.3, 0, dz - 1.3, dx + 1.3, 3.3, dz + 1.3);
    this.glow(dx - 1.55, 1.62, dz, 0x9cff60, 0.42, 2.8);
    // Racks of instruments along the east wall, their cables up to the ceiling
    for (let i = 0; i < 4; i++) {
      const z = -3.8 + i * 1.1;
      let at = { x: 0, y: 0, z: 0, w: 0, h: 0 };
      this.put(11.47, 0, z, -Math.PI / 2, (k) => {
        at = instrumentRack(k, i);
        for (let c = 0; c < 5; c++) k.hose('matte', [C.rubber, 0x6a2418, 0x243a5c, C.rubber, 0x3a4044][c], [[-0.3 + c * 0.14, 2.24, -0.1], [-0.28 + c * 0.12, 2.5, -0.12 + (c % 2) * 0.1], [-0.15 + c * 0.06, 3.1, -0.2], [-0.1 + c * 0.045, ROOM.h - 0.4, -0.22], [-0.1 + c * 0.045, ROOM.h - 0.1, -0.22]], 0.018 + (c % 2) * 0.008, 18, 6);
      });
      this.face(at.w, at.h, this.spot(11.47, 0, z, -Math.PI / 2), at.x, at.y, at.z);
      this.collide(11.1, 0, z - 0.5, 11.85, 2.3, z + 0.5);
      this.glow(10.85, 1.7, z, [0x6fffb0, 0x8fd8ff][i % 2], 0.07, 1.6);
    }
    // Gas cylinders chained in the north-east
    this.put(11.85, 0, 5.1, -Math.PI / 2, (k) => {
      const kinds: [number, 'oxygen' | 'nitrogen' | 'saline', boolean][] = [[C.white, 'oxygen', true], [C.black, 'nitrogen', false], [C.yellow, 'nitrogen', true], [C.white, 'oxygen', false]];
      kinds.forEach(([c, n, reg], i) => k.in(-0.5 + i * 0.33, 0, 0.24 + (i % 2) * 0.05, 0, (i - 1.5) * 0.12, 0, () => gasCylinder(k, c, n, reg)));
      k.box('metal', C.gun, 1.5, 0.06, 0.04, 0, 1.05, 0.03);
      chain(k, [-0.72, 1.05, 0.06], [0.72, 1.05, 0.06], -0.0, 2);
      chain(k, [-0.72, 1.04, 0.4], [0.72, 1.04, 0.44], 0.05, 48);
      for (const s of [-1, 1]) chain(k, [s * 0.72, 1.05, 0.05], [s * 0.721, 1.04, 0.41], 0.02, 12);
      k.box('satin', C.dark, 1.5, 0.04, 0.5, 0, 0.0, 0.26, 0, 0, 0, 0);
    });
    this.collide(11.3, 0, 4.35, 12, 1.6, 5.85);
  }

  private buildPosters(): void {
    const tex = posterTextures();
    // On the walls, at eye height, clear of the doors and the shelves, framed
    const spots: [number, number, number, number][] = [
      [-11.85, 1.9, -2.2, Math.PI / 2],
      [-11.85, 1.9, 3.35, Math.PI / 2],
      [-7.0, 2.65, 8.85, Math.PI],
      [-0.55, 2.45, -8.85, 0],
      [3.6, 2.45, -8.85, 0],
      [11.85, 3.25, -1.05, -Math.PI / 2]
    ];
    spots.forEach(([x, y, z, ry], i) => {
      this.put(x, y, z, ry, (k) => posterFrame(k, 0.85, 1.2));
      const mat = new THREE.MeshStandardMaterial({ map: tex[i % tex.length], roughness: 0.8 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.2), mat);
      m.position.set(0, 0, 0.0095);
      this.spot(x, y, z, ry).add(m);
    });
    // Warning plates
    for (const [n, w, h, x, y, z, ry] of [
      ['bio', 0.6, 0.4, -4, 3.42, 8.85, Math.PI],
      ['food', 0.42, 0.28, -2.2, 1.95, 8.85, Math.PI],
      ['bio', 0.42, 0.28, -2.75, 2.62, -8.85, 0],
      ['volt', 0.42, 0.28, 11.85, 2.75, -2.7, -Math.PI / 2],
      ['rad', 0.6, 0.4, 11.85, 3.55, 2.0, -Math.PI / 2],
      ['volt', 0.3, 0.2, -5.95, 2.0, -8.85, 0],
      ['bio', 0.45, 0.3, 9.2, 2.5, 8.85, Math.PI]
    ] as const)
      this.put(x, y, z, ry, (k) => plate(k, n, w, h));
  }

  /** What's along the walls between the big things. */
  private buildWalls(): void {
    const W = -11.85;
    // West wall, north of the hole: an extinguisher, dressings, films on a light box, a board of notes
    this.put(W, 0.62, 1.75, Math.PI / 2, (k) => extinguisher(k));
    this.put(W, 1.55, 2.4, Math.PI / 2, (k) => firstAid(k));
    this.put(W, 1.72, 4.55, Math.PI / 2, (k) => lightBox(k));
    this.glow(W + 0.35, 1.72, 4.55, 0xbfe6f8, 0.3, 2.4);
    this.put(W, 1.75, 5.62, Math.PI / 2, (k) => corkboard(k));
    // South wall, between the last door and the tank: a shower, a dewar, a chest of something frozen, a cabinet of samples
    const S = -8.85;
    this.put(-2.5, 0, S + 0.32, 0, (k) => emergencyShower(k));
    this.collide(-2.68, 0, S, -2.32, 1.1, S + 0.5);
    this.put(-1.5, 0, S + 0.42, 0.4, (k) => dewar(k));
    this.put(-0.5, 0, S + 0.37, 0, (k) => cryoChest(k));
    this.collide(-1.75, 0, S, 0.06, 0.95, S + 0.72);
    this.put(0.78, 0, S + 0.36, 0, (k) => sampleFridge(k));
    this.collide(0.41, 0, S, 1.15, 2.0, S + 0.7);
    this.glow(0.78, 1.2, S + 0.85, 0xbfeaff, 0.2, 2.0);
    this.glow(0.62, 1.6, S + 0.3, 0xbfeaff, 0.1, 0.8);
    this.glow(0.9, 0.8, S + 0.3, 0xbfeaff, 0.1, 0.8);
    // North wall: the board over the bench; suits on a rail east of the way through
    this.put(0.4, 2.7, 8.85, Math.PI, (k) => whiteboard(k));
    this.put(9.2, 0, 8.85, Math.PI, (k) => hazardSuits(k));
    this.collide(8.42, 0, 8.25, 9.98, 2.0, 9);
    // By the doors: card readers
    this.put(-2.4, 1.3, 8.85, Math.PI, (k) => doorPanel(k));
    this.put(-3.02, 1.3, -8.85, 0, (k) => doorPanel(k));
  }

  // ------------------------------------------------------------- the crate

  /**
   * The middle of the lab, where the crate used to be: a long island (sink,
   * centrifuge, racks of samples, two screens on arms), a canopy hung over
   * it with its duct up into a main run across the ceiling, a specimen pod
   * at each end with a figure in the fluid, gas bottles behind, a trolley,
   * cables in a cover across the floor. The gun data is kept (an empty
   * group, never shown): the scene's restart paths still ask for it.
   */
  private buildCrate(): Level14Data['crate'] {
    // East of where he stands: the line from there to the south door stays open (the rocket comes through it)
    const x = 2.0;
    const z = -2.95;
    this.put(x, 0, z, 0, (k) => {
      island(k);
      for (const sx of [-0.55, 0.75]) k.in(sx, 0, -0.48, 0, 0, 0, () => screenArm(k));
    });
    this.collide(x - 1.85, 0, z - 0.66, x + 1.85, 0.92, z + 0.66);
    for (const sx of [-0.55, 0.75]) this.face(0.56, 0.34, this.spot(x + sx, 1.62, z - 0.48), 0, 0.0005, 0.0045, -0.12);
    // ---- The canopy over it, and the main duct across the room, west to east
    const hy = 2.85;
    this.put(x, hy, z, 0, (k) => canopy(k, ROOM.h - hy));
    this.put(0, ROOM.h - 0.35, z, 0, (k) => ductRun(k, ROOM.x1 - ROOM.x0 - 0.6, 0.35));
    for (let i = 0; i < 7; i++) this.glow(x - 1.35 + i * 0.45, hy - 0.35, z, 0xf0f8ff, 0.4, 2.9);
    // ---- A pod at each end: a man-sized glass cylinder, someone curled up in blue fluid
    const podFluid = new THREE.MeshStandardMaterial({ color: 0x1a4a7a, emissive: 0x2a8cff, emissiveIntensity: 0.9, transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false });
    this.tankGlow.push(podFluid);
    const skin = new THREE.MeshStandardMaterial({ color: 0xa9bcc4, roughness: 0.36, vertexColors: true, emissive: 0x142a3a, emissiveIntensity: 1 });
    for (const px of [-3.9, x + 2.9]) {
      const open = px < x ? 0.5 : -0.4;
      this.put(px, 0, z, 0, (k) => {
        tankFrame(k, 0.55, 0.4, 2.55, 3.02, 0x5ab4ff, open, px < x ? 'temp' : 'bar');
        // Hoses up out of its cap into the underside of the duct (not through it)
        for (const a of [0.6, 2.2, 3.9, 5.4]) k.hose('matte', a < 1 ? 0x6a2418 : C.rubber, [[Math.cos(a) * 0.3, 2.95, Math.sin(a) * 0.3], [Math.cos(a) * 0.33, 3.25, Math.sin(a) * 0.3], [Math.cos(a) * 0.24, 3.65, Math.sin(a) * 0.2], [Math.cos(a) * 0.22, 4.04, Math.sin(a) * 0.12]], 0.042, 14, 8);
        for (const a of [0.6, 2.2, 3.9, 5.4]) k.cyl('metal', C.gun, 0.06, 0.06, 0.04, Math.cos(a) * 0.3, 2.97, Math.sin(a) * 0.3, 0, 0, 0, 12);
        k.box('metal', C.gun, 0.74, 0.05, 0.46, 0, 4.015, 0, 0, 0, 0, 0.006);
      });
      const { glass, fluid } = this.tankGlass(px, z, 0.55, 0.53, 1.45, 26, podFluid);
      const fig = new THREE.Group();
      fig.position.set(px, 1.35, z);
      fig.rotation.y = px < x ? 0.9 : -0.75;
      this.group.add(fig);
      fig.add(new THREE.Mesh(podFigure(), skin));
      const rig = new LabKit();
      podRig(rig);
      rig.build(fig);
      const turn = V(0, 1, 0);
      const tubes = ([[V(0.04, 0.68, 0.09), 0], [V(0.045, 0.485, 0.09), 1], [V(-0.05, 0.48, 0.06), 2], [V(0, 0.1, -0.185), 3]] as [THREE.Vector3, number][]).map(([on, i]) => {
        const to = on.clone().applyAxisAngle(turn, fig.rotation.y);
        return this.tankTube(i ? 0.006 : 0.013, on, V(px + to.x * 1.4, 2.55, z + to.z * 1.4));
      });
      this.tanks.push({ x: px, z, glass, fluid, r: 0.55, rf: 0.53, y0: 0.42, y1: 2.42, cap: 2.55, rim: { r: 0.62, y: 0.4 }, body: fig, home: 1.35, draft: 0.4, lie: 0.24, tubes, color: new THREE.Color(0x3f9cff) });
      this.collide(px - 0.72, 0, z - 0.72, px + 0.72, 3.0, z + 0.72);
      this.tankLight(px, z, 0x3f9cff);
    }
    // ---- Behind the island: gas bottles chained to a post, a drip stand
    this.put(x - 0.45, 0, z - 1.18, Math.PI, (k) => {
      const kinds: [number, 'oxygen' | 'nitrogen', boolean][] = [[C.white, 'oxygen', true], [C.black, 'nitrogen', true], [C.yellow, 'nitrogen', false]];
      kinds.forEach(([c, n, reg], i) => k.in(-0.31 + i * 0.31, 0, 0, 0, (i - 1) * 0.2, 0, () => gasCylinder(k, c, n, reg)));
      for (const s of [-1, 1]) k.box('satin', C.dark, 0.05, 1.3, 0.05, s * 0.5, 0.65, -0.1, 0, 0, 0, 0.006);
      k.box('satin', C.dark, 1.05, 0.05, 0.04, 0, 1.05, -0.155, 0, 0, 0, 0.006);
      k.box('satin', C.dark, 1.1, 0.03, 0.4, 0, 0.0, 0, 0, 0, 0, 0);
      chain(k, [-0.5, 1.02, -0.07], [0.5, 1.02, -0.07], 0, 1);
      chain(k, [-0.5, 1.03, 0.12], [0.5, 1.03, 0.14], 0.03, 34);
    });
    this.collide(x - 0.95, 0, z - 1.35, x + 0.1, 1.6, z - 1.0);
    this.put(x + 1.6, 0, z - 1.2, Math.PI, (k) => ivStand(k, null, 0x38c0ff));
    this.collide(x + 1.51, 0, z - 1.29, x + 1.69, 1.9, z - 1.11);
    // ---- Floor: a hazard band behind the island, and a cable run across to the racks in a ramp
    this.put(x, 0, z - 1.55, 0, (k) => {
      for (let i = 0; i < 26; i++) k.box('matte', i % 2 ? C.yellow : 0x1a1c1d, 0.29, 0.004, 0.15, -3.75 + i * 0.29, 0.002, 0, 0, 0, 0, 0);
    });
    this.put(8.35, 0, z + 0.35, 0, (k) => {
      for (let i = 0; i < 9; i++) {
        const cx = -2.35 + i * 0.589;
        for (const s of [-1, 1]) k.box('satin', C.yellow, 0.58, 0.03, 0.12, cx, 0.012, s * 0.125, s * 0.2, 0, 0, 0.003);
        k.box('satin', 0x1c2022, 0.58, 0.036, 0.15, cx, 0.02, 0, 0, 0, 0, 0.004);
        for (let j = 0; j < 6; j++) k.box('satin', 0x2b3134, 0.05, 0.004, 0.12, cx - 0.23 + j * 0.092, 0.0395, 0, 0, 0.5, 0, 0);
      }
      for (let c = 0; c < 3; c++) {
        k.hose('matte', [C.rubber, 0x6a2418, 0x243a5c][c], [[-2.6, 0.02, -0.05 + c * 0.05], [-2.95, 0.02, -0.1 + c * 0.09], [-3.35, 0.1, -0.2 + c * 0.06]], 0.017, 12, 6);
        k.hose('matte', [C.rubber, 0x6a2418, 0x243a5c][c], [[2.6, 0.02, -0.05 + c * 0.05], [2.75, 0.03, -0.05 + c * 0.05], [2.85, 0.12, -0.05 + c * 0.05]], 0.017, 10, 6);
      }
    });
    // ---- A steel trolley by the machines
    const tx = 6.3;
    const tz = -0.6;
    this.put(tx, 0, tz, 0, (k) => trolley(k));
    this.collide(tx - 0.46, 0, tz - 0.26, tx + 0.46, 0.9, tz + 0.26);
    // (the old crate's gun, never placed: kept only so the scene's data stays the same shape)
    const q = quadShotgunModel();
    q.group.visible = false;
    return { gun: q.group, gunPump: q.pump };
  }

  // ------------------------------------------------------------- doors

  private doorLeaf(w: number, h: number, colour: number): THREE.Group {
    const k = new LabKit();
    labDoor(k, w, h, colour, true);
    const leaf = k.build();
    this.shootables.push(...leaf.children);
    return leaf;
  }

  private buildSciDoor(): Level14Data['sciDoor'] {
    const z = ROOM.z1;
    this.put(-4, 0, z, 0, (k) => doorFrame(k, 2.6, 2.6));
    this.passage(-4, z, 1, 3.0, 3.2, 0x6a7a72);
    const l = this.doorLeaf(1.28, 2.58, 0x6a7a72);
    l.position.set(-5.3, 0, z);
    const r = this.doorLeaf(1.28, 2.58, 0x6a7a72);
    r.position.set(-2.7, 0, z);
    r.rotation.y = Math.PI;
    // Its hinge on the right: the right leaf is the left one turned round its own hinge
    this.group.add(l, r);
    const c = this.collide(-5.3, 0, z - 0.15, -2.7, 2.6, z + 0.15);
    // A caged red lamp over it
    this.put(-4, 2.98, z - 0.15, Math.PI, (k) => {
      k.box('satin', C.dark, 0.34, 0.16, 0.05, 0, 0, 0.025, 0, 0, 0, 0.008);
      k.box('glow', 0xff3a20, 0.26, 0.09, 0.07, 0, 0, 0.075, 0, 0, 0, 0.02);
      for (let i = 0; i < 5; i++) k.hose('metal', C.steel, [[-0.13 + i * 0.065, -0.07, 0.04], [-0.13 + i * 0.065, -0.06, 0.13], [-0.13 + i * 0.065, 0.06, 0.13], [-0.13 + i * 0.065, 0.07, 0.04]], 0.004, 10, 5);
      k.rod('metal', C.steel, [-0.15, 0, 0.134], [0.15, 0, 0.134], 0.004, 5);
    });
    this.glow(-4, 2.95, z - 0.45, 0xff4a28, 0.14, 1.7);
    // The alarm's light: one, in the middle of the ceiling, reaching the whole room
    const red = new THREE.PointLight(0xff2a1a, 0, 16, 1.3);
    red.position.set(-1, ROOM.h - 0.6, 1);
    this.group.add(red);
    this.red.push(red);
    return { leaves: [l, r], collider: c, at: V(-4, 0, z) };
  }

  private buildRocketDoor(): Level14Data['rocketDoor'] {
    const z = ROOM.z0;
    this.put(-4, 0, z, 0, (k) => doorFrame(k, 1.3, 2.3));
    this.passage(-4, z, -1, 2.8, 3.0, 0x56645e);
    const leaf = this.doorLeaf(1.28, 2.28, 0x56645e);
    leaf.position.set(-4.64, 0, z);
    this.group.add(leaf);
    const c = this.collide(-4.65, 0, z - 0.15, -3.35, 2.3, z + 0.15);
    return { leaf, collider: c, at: V(-4, 0, z) };
  }

  /** A few metres of passage behind a door in the north or south wall (`out`: which way), so it opens on somewhere. */
  private passage(x: number, z: number, out: 1 | -1, w: number, h: number, colour: number): void {
    const D = 5;
    const from = z + out * 0.15;
    const mid = from + (out * D) / 2;
    const end = from + out * D;
    for (const s of [-1, 1]) {
      this.wall(x + s * (w / 2 + 0.15), mid, D, false, h);
      const a = x + s * (w / 2);
      this.collide(Math.min(a, a + s * 0.4), 0, Math.min(from, end), Math.max(a, a + s * 0.4), h, Math.max(from, end));
    }
    this.wall(x, end + out * 0.15, w + 0.6, true, h);
    this.collide(x - w / 2, 0, Math.min(end, end + out * 0.4), x + w / 2, h, Math.max(end, end + out * 0.4));
    this.collide(x - w / 2 - 0.5, -1, Math.min(z, end), x + w / 2 + 0.5, 0, Math.max(z, end));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, D + 0.15, 9, 15), this.M.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(x, -0.001, z + (out * (D + 0.15)) / 2);
    const uv = floor.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const pos = floor.geometry.getAttribute('position') as THREE.BufferAttribute;
    // (the lab's own floor, carried on)
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + pos.getX(i) - ROOM.x0) / (ROOM.x1 - ROOM.x0), (ROOM.z1 - (floor.position.z - pos.getY(i))) / (ROOM.z1 - ROOM.z0));
    this.props.add(floor);
    this.shootables.push(floor);
    this.put(x, 0, from, out > 0 ? 0 : Math.PI, (k) => {
      k.slab('matte', 0x3a4246, w + 0.3, 0.1, D, 0, h + 0.05, D / 2, 0.4);
      for (const s of [-1, 1]) {
        k.slab('satin', C.dark, 0.025, 0.13, D, s * (w / 2 - 0.012), 0.065, D / 2, 0.4);
        k.slab('satin', 0x59655f, 0.05, 0.15, D, s * (w / 2 - 0.03), 0.92, D / 2, 0.4);
        k.rod('metal', 0x8a959a, [s * (w / 2 - 0.13), h - 0.3, 0.05], [s * (w / 2 - 0.13), h - 0.3, D], 0.045, 10);
        k.rod('metal', C.copper, [s * (w / 2 - 0.1), h - 0.45, 0.05], [s * (w / 2 - 0.1), h - 0.45, D], 0.022, 8);
        for (let i = 0; i < 3; i++) k.box('satin', C.gun, 0.16, 0.24, 0.03, s * (w / 2 - 0.08), h - 0.36, 0.6 + i * 1.8, 0, 0, 0, 0);
      }
      k.in(0, h, 2.2, 0, Math.PI / 2, 0, () => ceilingLight(k, 'on'));
      // What's at the end of it: another door, shut, its number; an extinguisher
      k.in(0, 0, D, 0, 0, 0, () => {
        doorFrame(k, 1.1, 2.25);
        k.in(-0.545, 0, -0.17, 0, 0, 0, () => labDoor(k, 1.09, 2.23, colour, true));
      });
      k.in(0, 2.62, D, 0, Math.PI, 0, () => plate(k, out > 0 ? 'bio' : 'volt', 0.5, 0.33));
      k.in(w / 2, 0.62, D - 1.2, 0, -Math.PI / 2, 0, () => extinguisher(k));
      k.in(-w / 2, 1.7, D - 1.7, 0, Math.PI / 2, 0, () => plate(k, out > 0 ? 'rad' : 'bio', 0.54, 0.36));
    });
    this.glow(x, h - 0.35, from + out * 2.2, 0xe4f1ff, 1.1, 3.8);
    this.glow(x, h - 0.35, from + out * 4.2, 0xe4f1ff, 0.5, 2.8);
  }

  /** The wall in front of the hallway's mouth — whole until the rocket — and the ragged edge it leaves. */
  private buildPlug(): Level14Data['plug'] {
    const obj = new THREE.Group();
    this.group.add(obj);
    this.wall(6, ROOM.z1, 4, true, HALL.h, this.M.wall, obj);
    // What's on it, the last things it'll have: skirting, a trunk of conduit, a plate
    const on = new LabKit();
    on.in(6, 0, ROOM.z1 - 0.15, 0, Math.PI, 0, () => {
      on.slab('satin', C.dark, 4, 0.13, 0.025, 0, 0.065, 0.012, 0.35);
      on.slab('metal', C.gun, 4, 0.012, 0.03, 0, 0.134, 0.014, 0.5);
      on.in(-0.95, 1.75, 0, 0, 0, 0, () => corkboard(on));
      on.in(0.95, 1.85, 0, 0, 0, 0, () => plate(on, 'rad', 0.6, 0.4));
      on.rod('metal', 0x8b959a, [0.0, 0.5, 0.03], [0.0, HALL.h, 0.03], 0.014, 7);
      on.box('metal', 0x8b959a, 0.2, 0.26, 0.08, 0.0, 0.5, 0.04);
      on.print('volt', 0.15, 0.1, 0.0, 0.52, 0.0815);
    });
    on.build(obj);
    const c = this.collide(4, 0, ROOM.z1 - 0.15, 8, HALL.h, ROOM.z1 + 0.5);
    // The torn edge round the hole: broken blocks, rebar, hidden till then
    const edges = new THREE.Group();
    edges.visible = false;
    this.group.add(edges);
    const k = new LabKit();
    const r = dice(23);
    const zz = ROOM.z1;
    k.in(6, 0, zz, 0, Math.PI / 2, 0, () => brokenHole(k, 23, 1.9, HALL.h - 0.06));
    // Rubble heaped on the floor either side of the gap
    for (let i = 0; i < 34; i++) {
      const sx = r() < 0.5 ? 4.2 + r() * 0.75 : 7.05 + r() * 0.75;
      const s = 0.06 + r() * r() * 0.3;
      rubble(k, s, i + 60, sx, s * 0.35, zz + (r() - 0.45) * 2.4);
    }
    k.build(edges);
    return { obj, collider: c, at: V(6, 1.6, ROOM.z1), edges };
  }

  // ------------------------------------------------------------- the hallway and the portal

  private buildHall(): { pieces: HallPiece[]; exit: Level14Data['exit']; lights: THREE.PointLight[] } {
    const M = this.M;
    const { x0, x1, z0, z1, h } = HALL;
    const pit = z1;
    const cx = (x0 + x1) / 2;
    const hall = new THREE.Group();
    this.group.add(hall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, pit - z0), M.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0.001, (z0 + pit) / 2);
    const fuv = floor.geometry.getAttribute('uv') as THREE.BufferAttribute;
    // (the lab's floor has its texture over the whole room: the same size of tile here)
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, (fuv.getX(i) * (x1 - x0)) / 24, (fuv.getY(i) * (pit - z0)) / 18);
    hall.add(floor);
    this.shootables.push(floor);
    this.collide(x0, -1, z0 - 0.5, x1, 0, pit);
    this.collide(x0, h, z0, x1, h + 1, z1);
    // The hall's sides (solid colliders behind the pieces that cave in)
    this.collide(x0 - 0.5, -10, z0, x0 + 0.1, h + 2, z1);
    this.collide(x1 - 0.1, -10, z0, x1 + 0.5, h + 2, z1);
    // The walls and the ceiling in 2.5 m pieces, each on its own pivot. What's on each is all
    // one finish and its lights, so a piece is three or four things to draw
    const pieces: HallPiece[] = [];
    const SEG = 2.5;
    let n = 0;
    for (let z = z0; z < z1 - 0.1; z += SEG, n++) {
      const len = Math.min(SEG, z1 - z);
      const mid = z + len / 2;
      for (const kind of ['wallL', 'wallR'] as const) {
        const left = kind === 'wallL';
        const g = new THREE.Group();
        g.position.set(left ? x0 : x1, 0, mid);
        hall.add(g);
        const geo = new THREE.BoxGeometry(0.25, h, len - 0.02);
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getZ(i) + mid) / 2.3, (pos.getY(i) + h / 2) / 2.3);
        const w = new THREE.Mesh(geo, M.wall);
        w.position.set(0, h / 2, 0);
        g.add(w);
        const k = new LabKit();
        // (its own frame: the wall's face at z = 0, looking out along +Z)
        k.in(left ? 0.125 : -0.125, 0, 0, 0, left ? Math.PI / 2 : -Math.PI / 2, 0, () => {
          const l = len - 0.02;
          // Coved skirting, a crash rail, a rib at the joint
          k.box('satin', C.dark, l, 0.14, 0.028, 0, 0.07, 0.014, 0, 0, 0, 0.005);
          k.box('satin', 0x59655f, l, 0.15, 0.05, 0, 0.92, 0.04, 0, 0, 0, 0.014);
          k.box('satin', C.black, l, 0.03, 0.02, 0, 0.92, 0.068, 0, 0, 0, 0);
          k.box('satin', C.enamelDark, 0.12, h, 0.05, -l / 2 + 0.06, h / 2, 0.025, 0, 0, 0, 0.01);
          for (const y of [0.35, 1.6, 2.9]) for (const s of [-1, 1]) k.cyl('satin', C.gun, 0.012, 0.014, 0.012, -l / 2 + 0.06 + s * 0.035, y, 0.055, Math.PI / 2, 0, 0, 6);
          // Pipes, their clips and couplings
          for (const [y, r, c] of [[h - 0.5, 0.06, 0x8a959a], [h - 0.68, 0.034, C.copper], [h - 0.79, 0.022, C.red]] as const) {
            k.cyl('satin', c, r, r, len, 0, y, 0.12, 0, 0, Math.PI / 2, 10);
            k.cyl('satin', C.gun, r * 1.25, r * 1.25, 0.06, l * 0.3 * (left ? 1 : -1), y, 0.12, 0, 0, Math.PI / 2, 10);
          }
          k.box('satin', C.gun, 0.03, 0.46, 0.02, l * 0.1, h - 0.64, 0.02, 0, 0, 0, 0);
          k.box('satin', C.gun, 0.03, 0.02, 0.2, l * 0.1, h - 0.44, 0.1, 0, 0, 0, 0);
          k.box('satin', C.gun, 0.03, 0.02, 0.17, l * 0.1, h - 0.83, 0.08, 0, 0, 0, 0);
          if (n % 2 === 0) {
            // The strip: a housing, end caps, the tube
            k.box('satin', C.white, len * 0.64, 0.09, 0.05, 0, h - 0.24, 0.025, 0, 0, 0, 0.008);
            k.box('glow', 0xe8f4ff, len * 0.6, 0.05, 0.03, 0, h - 0.245, 0.05, 0, 0, 0, 0.01);
            for (const s of [-1, 1]) k.box('satin', C.dark, 0.04, 0.1, 0.07, s * len * 0.32, h - 0.24, 0.035, 0, 0, 0, 0.006);
          }
          // Something different on each
          const what = (n * 2 + (left ? 0 : 5)) % 9;
          if (what === 1) k.in(0.3, 0.62, 0, 0, 0, 0, () => extinguisher(k));
          else if (what === 4) k.in(0.1, 1.75, 0, 0, 0, 0, () => plate(k, n % 2 ? 'volt' : 'bio', 0.54, 0.36));
          else if (what === 6) {
            k.box('satin', C.enamel, 0.62, 0.86, 0.12, 0.2, 1.62, 0.06, 0, 0, 0, 0.012);
            k.box('satin', C.enamelDark, 0.54, 0.78, 0.012, 0.2, 1.62, 0.122, 0, 0, 0, 0.004);
            k.leds([0x5dff7a, 0x5dff7a, 0xff4030], 0.05, 1.93, 0.1295, 0.05, 0.02, 0.014);
            k.box('satin', C.black, 0.03, 0.12, 0.03, 0.42, 1.6, 0.138, 0, 0, 0, 0.006);
          } else if (what === 8) {
            k.box('satin', C.gun, 0.9, 0.5, 0.02, 0.1, 2.35, 0.01, 0, 0, 0, 0.004);
            for (let i = 0; i < 9; i++) k.box('satin', 0x9aa5aa, 0.82, 0.012, 0.03, 0.1, 2.16 + i * 0.047, 0.026, 0.7, 0, 0, 0);
          } else if (what === 3) {
            k.box('satin', 0x8b959a, 0.03, h - 0.9, 0.03, 0.35, 0.95 + (h - 1.85) / 2, 0.02, 0, 0, 0, 0);
            k.box('satin', 0x8b959a, 0.16, 0.2, 0.07, 0.35, 1.45, 0.035, 0, 0, 0, 0.008);
          }
        });
        k.build(g);
        if (mid > pit) continue;
        const c: Collider = { box: new THREE.Box3(), disabled: true };
        this.colliders.push(c);
        pieces.push({ obj: g, kind, z: mid, collider: c, fallen: false });
      }
      const cg = new THREE.Group();
      cg.position.set(cx, h, mid);
      hall.add(cg);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.2, len - 0.02), M.ceil);
      slab.position.y = 0.1;
      cg.add(slab);
      const k = new LabKit();
      // An I-beam across, a duct, a tray of cable, and on some a fitting hung under it
      const W = x1 - x0 - 0.25;
      k.box('satin', C.dark, W, 0.2, 0.03, 0, -0.12, -len / 2 + 0.12, 0, 0, 0, 0);
      for (const y of [-0.02, -0.225]) k.box('satin', C.dark, W, 0.025, 0.16, 0, y, -len / 2 + 0.12, 0, 0, 0, 0);
      for (let i = 0; i < 6; i++) k.box('satin', C.dark, 0.02, 0.18, 0.13, -W / 2 + 0.3 + i * 0.63, -0.12, -len / 2 + 0.12, 0, 0, 0, 0);
      k.box('satin', 0x7f8a90, 0.5, 0.3, len, -0.95, -0.2, 0, 0, 0, 0, 0.01);
      k.box('satin', C.gun, 0.56, 0.36, 0.05, -0.95, -0.2, len / 2 - 0.05, 0, 0, 0, 0.006);
      k.box('satin', C.gun, 0.4, 0.02, 0.012, 0.95, -0.18, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('satin', 0x7d878c, 0.012, 0.06, len, 0.95 + s * 0.2, -0.16, 0, 0, 0, 0, 0);
      for (let i = 0; i < 4; i++) k.cyl('satin', [C.rubber, 0x6a2418, C.rubber, 0x243a5c][i], 0.018, 0.018, len, 0.84 + i * 0.07, -0.16, 0, Math.PI / 2, 0, 0, 6);
      if (n % 2 === 0) k.in(0, -0.06, 0.2, 0, Math.PI / 2, 0, () => ceilingLight(k, n % 4 ? 'half' : 'on'));
      k.build(cg);
      if (mid < pit) {
        const c: Collider = { box: new THREE.Box3(), disabled: true };
        this.colliders.push(c);
        pieces.push({ obj: cg, kind: 'ceil', z: mid, collider: c, fallen: false });
      }
    }
    // On the floor: a worn line down each side, arrows to the way out, a drain
    {
      const k = new LabKit();
      const r = dice(8);
      for (const x of [x0 + 0.55, x1 - 0.55])
        for (let z = z0 + 0.6; z < pit - 1; ) {
          const l = 0.6 + r() * 1.4;
          k.box('matte', r() < 0.3 ? 0x8a7430 : C.yellow, 0.07, 0.004, l, x, 0.003, z + l / 2, 0, 0, 0, 0);
          z += l + (r() < 0.4 ? 0.05 : 0);
        }
      for (let z = z0 + 4; z < pit - 3; z += 7) {
        k.box('matte', 0x3f9a5c, 0.12, 0.004, 0.8, cx, 0.003, z, 0, 0, 0, 0);
        for (const s of [-1, 1]) k.box('matte', 0x3f9a5c, 0.12, 0.004, 0.42, cx + s * 0.12, 0.003, z + 0.32, 0, -s * 0.75, 0, 0);
      }
      const g = k.build();
      hall.add(g);
    }
    // Lights down the hall: three, long reach
    const lights: THREE.PointLight[] = [];
    for (const z of [z0 + 5, z0 + 17, z0 + 29]) {
      const l = new THREE.PointLight(0xc8dcff, 7, 15, 1.4);
      l.position.set(cx, h - 0.4, z);
      this.group.add(l);
      lights.push(l);
    }
    // ---- The way out: a fire door in the end wall, light under it, EXIT over it
    const dw = 1.3;
    const dh = 2.3;
    const wallH = (w: number, x: number, y: number, hh: number): void => {
      this.wall(x, z1, w, true, hh, M.wall, this.props, y);
    };
    wallH((x1 - x0 - dw) / 2 + 0.3, x0 + ((x1 - x0 - dw) / 2 + 0.3) / 2 - 0.3, 0, h);
    wallH((x1 - x0 - dw) / 2 + 0.3, x1 - ((x1 - x0 - dw) / 2 + 0.3) / 2 + 0.3, 0, h);
    wallH(dw, cx, dh, h - dh);
    this.collide(x0, -10, z1 - 0.15, cx - dw / 2, h + 2, z1 + 0.5);
    this.collide(cx + dw / 2, -10, z1 - 0.15, x1, h + 2, z1 + 0.5);
    const doorC = this.collide(cx - dw / 2, 0, z1 - 0.15, cx + dw / 2, dh, z1 + 0.5);
    this.put(cx, 0, z1, 0, (k) => {
      doorFrame(k, dw, dh);
      k.in(-1.25, 0.62, -0.15, 0, Math.PI, 0, () => extinguisher(k));
      k.in(-0.95, 1.3, -0.15, 0, Math.PI, 0, () => doorPanel(k));
    });
    const leaf = new THREE.Group();
    leaf.position.set(cx - dw / 2, 0, z1 - 0.05);
    this.group.add(leaf);
    {
      // A steel fire door: its face toward the hall is −Z
      const k = new LabKit();
      const paint = 0x9a2e22;
      k.box('satin', paint, dw - 0.02, dh - 0.02, 0.06, dw / 2, dh / 2, 0, 0, 0, 0, 0.007);
      k.in(dw / 2, 0, -0.03, 0, Math.PI, 0, () => {
        k.box('satin', 0x842619, dw - 0.24, 0.62, 0.008, 0, 0.62, 0.003, 0, 0, 0, 0.004);
        k.box('satin', 0x842619, dw - 0.24, 0.5, 0.008, 0, 1.94, 0.003, 0, 0, 0, 0.004);
        k.box('metal', 0xa2acb1, dw - 0.08, 0.24, 0.006, 0, 0.15, 0.003, 0, 0, 0, 0.002);
        // The panic bar in its two boxes
        for (const s of [-1, 1]) {
          k.box('metal', C.gun, 0.09, 0.13, 0.06, s * dw * 0.41, 1.05, 0.03, 0, 0, 0, 0.012);
          k.box('metal', C.gun, 0.03, 0.05, 0.07, s * dw * 0.37, 1.05, 0.055, 0, 0, 0, 0.006);
        }
        k.box('metal', C.steel, dw * 0.76, 0.055, 0.03, 0, 1.05, 0.085, 0, 0, 0, 0.012);
        k.box('metal', C.gun, 0.3, 0.06, 0.05, -0.36, dh - 0.08, 0.025, 0, 0, 0, 0.008);
        k.rod('metal', C.steel, [-0.3, dh - 0.05, 0.05], [0.05, dh - 0.03, 0.09], 0.008, 6);
        for (const y of [0.3, 1.15, 2.0]) k.cyl('metal', C.gun, 0.014, 0.014, 0.13, dw / 2 - 0.004, y, 0.01, 0, 0, 0, 8);
      });
      k.build(leaf);
    }
    const plateC = makeCanvas(256, 96);
    {
      const g = plateC.getContext('2d')!;
      g.fillStyle = '#f2f2ee';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#1b6e2e';
      g.fillRect(6, 6, 244, 84);
      g.fillStyle = '#fff';
      g.font = 'bold 30px Arial';
      g.textAlign = 'center';
      g.fillText('FIRE EXIT', 128, 44);
      g.font = 'bold 18px Arial';
      g.fillText('PUSH BAR TO OPEN', 128, 74);
    }
    const pt = new THREE.CanvasTexture(plateC);
    pt.colorSpace = THREE.SRGBColorSpace;
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.23), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.6 }));
    pm.position.set(dw / 2, 1.42, -0.0355);
    pm.rotation.y = Math.PI;
    leaf.add(pm);
    // The green running-man sign over it, lit
    const ex = makeCanvas(256, 96);
    {
      const g = ex.getContext('2d')!;
      g.fillStyle = '#0b8a34';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#eafff0';
      g.font = 'bold 54px Arial';
      g.textAlign = 'left';
      g.fillText('EXIT', 108, 68);
      // The running man
      g.beginPath();
      g.arc(62, 22, 9, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 9;
      g.strokeStyle = '#eafff0';
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(58, 34);
      g.lineTo(48, 58);
      g.moveTo(48, 58);
      g.lineTo(66, 80);
      g.moveTo(48, 58);
      g.lineTo(30, 76);
      g.moveTo(56, 40);
      g.lineTo(76, 50);
      g.moveTo(56, 40);
      g.lineTo(36, 44);
      g.stroke();
    }
    const et = new THREE.CanvasTexture(ex);
    et.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.26), new THREE.MeshBasicMaterial({ map: et, toneMapped: false }));
    sign.position.set(cx, dh + 0.42, z1 - 0.242);
    sign.rotation.y = Math.PI;
    this.group.add(sign);
    this.put(cx, dh + 0.42, z1 - 0.2, 0, (k) => {
      k.box('satin', C.white, 0.75, 0.31, 0.08, 0, 0, 0.0, 0, 0, 0, 0.012);
      for (const s of [-1, 1]) k.rod('metal', C.steel, [s * 0.25, 0.15, 0], [s * 0.25, 0.5, 0.04], 0.008, 6);
    });
    this.glow(cx, dh + 0.4, z1 - 0.6, 0x3cff80, 0.2, 1.8);
    // Daylight under the door, and the bright stairwell behind it
    const day = new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false });
    const under = new THREE.Mesh(new THREE.PlaneGeometry(dw - 0.1, 0.12), day);
    under.rotation.x = -Math.PI / 2;
    under.position.set(cx, 0.003, z1 - 0.2);
    this.group.add(under);
    const beyond = new THREE.Mesh(new THREE.BoxGeometry(dw + 1.2, dh + 1, 4), new THREE.MeshBasicMaterial({ color: 0xf4efe2, side: THREE.BackSide, toneMapped: false }));
    beyond.position.set(cx, (dh + 1) / 2, z1 + 2.2);
    this.group.add(beyond);
    return { pieces, exit: { leaf, collider: doorC, at: V(cx, 1.6, z1) }, lights };
  }

  /** The way in: a blown-through hole in the west wall, its door bent on the floor, rubble. */
  private buildBreach(): void {
    const x = ROOM.x0;
    this.put(x + 0.15, 0, 0, 0, (k) => {
      const r = dice(41);
      k.in(-0.15, 0, 0, 0, 0, 0, () => brokenHole(k, 41, 1.3, 3.1));
      // What came out of it, over the floor: big lumps by the wall, chips further out
      for (let i = 0; i < 44; i++) {
        const far = r();
        const s = 0.03 + (1 - far) * r() * 0.22;
        const z = (r() - 0.5) * 3.6;
        // (the way in's kept clear of the big ones)
        if (s > 0.09 && Math.abs(z) < 0.75) continue;
        rubble(k, s, i + 80, 0.3 + far * 2.7, s * 0.35, z);
      }
      // Tiles off the wall, face up and face down
      for (let i = 0; i < 26; i++) k.box('satin', i % 3 ? 0xa9b7ae : 0x8c8a80, 0.13, 0.008, 0.13, 0.3 + r() * 2.8, 0.006 + r() * 0.01, (r() - 0.5) * 4.2, (r() - 0.5) * 0.15, r() * 3, (r() - 0.5) * 0.15, 0);
    });
    // Scorch round the hole (none of it over the hole itself), and on the floor inside it
    const burn = (hole: boolean): THREE.MeshBasicMaterial => {
      const sc = makeCanvas(256, 256);
      const g = sc.getContext('2d')!;
      const gr = g.createRadialGradient(128, 128, 30, 128, 128, 128);
      gr.addColorStop(0, 'rgba(9,8,7,0.95)');
      gr.addColorStop(hole ? 0.55 : 0.3, 'rgba(9,8,7,0.85)');
      gr.addColorStop(1, 'rgba(9,8,7,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
      if (hole) g.clearRect(128 - (1.3 / 5) * 256, ((3.8 - 3.1) / 4.4) * 256, (2.6 / 5) * 256, 256);
      const st = new THREE.CanvasTexture(sc);
      st.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false });
    };
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(5, 4.4), burn(true));
    scorch.position.set(x + 0.16, 1.6, 0);
    scorch.rotation.y = Math.PI / 2;
    this.group.add(scorch);
    const floorScorch = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), burn(false));
    floorScorch.rotation.x = -Math.PI / 2;
    floorScorch.position.set(x + 1.4, 0.006, 0);
    this.group.add(floorScorch);
    // The end of Level 13's passage, through it: bare block, a rail each side, a lamp still going a way back
    this.put(x - 0.15, 0, 0, -Math.PI / 2, (k) => {
      k.slab('matte', 0x3a3f40, 2.7, 0.02, 5.3, 0, -0.012, 2.35, 0.5);
      k.slab('matte', 0x2b3032, 2.7, 0.1, 5, 0, 3.15, 2.5, 0.5);
      for (const s of [-1, 1]) {
        k.slab('matte', 0x454b4c, 0.1, 3.15, 5, s * 1.35, 1.57, 2.5, 0.5);
        k.rod('metal', 0x59636a, [s * 1.2, 2.7, 0.3], [s * 1.2, 2.7, 5], 0.05, 10);
        k.rod('metal', 0x6a3a20, [s * 1.22, 2.5, 0.42], [s * 1.22, 2.5, 5], 0.03, 8);
        for (let i = 0; i < 3; i++) k.box('satin', C.dark, 0.06, 3.1, 0.14, s * 1.29, 1.55, 0.7 + i * 1.7, 0, 0, 0, 0.01);
      }
      k.slab('matte', 0x343a3b, 2.7, 3.15, 0.1, 0, 1.57, 5, 0.5);
      k.box('satin', C.dark, 1.2, 2.2, 0.06, 0, 1.1, 4.94, 0, 0, 0, 0.01);
      k.box('satin', C.dark, 0.3, 0.12, 0.1, 0, 2.55, 4.92);
      k.box('glow', 0xff5a30, 0.24, 0.07, 0.05, 0, 2.55, 4.85, 0, 0, 0, 0.012);
    });
    this.glow(x - 4.6, 2.45, 0, 0xff5a30, 0.9, 4.6);
    // The blast door from Level 13, on its back on the floor, buckled: ribs, the wheel, what's left of its hinges
    this.put(x + 3.6, 0.1, 2.6, 0.6, (k) => {
      k.in(0, 0, 0, 0.03, 0, 0.05, () => {
        k.slab('metal', 0x4a5257, 2.0, 0.1, 2.6, 0, 0, 0, 0.3);
        for (const s of [-1, 1]) {
          k.box('metal', 0x5b656b, 0.12, 0.18, 2.6, s * 0.95, 0.01, 0, 0, 0, s * 0.05, 0.02);
          k.box('metal', 0x5b656b, 2.0, 0.18, 0.12, 0, 0.01, s * 1.25, s * 0.04, 0, 0, 0.02);
          for (let i = 0; i < 9; i++) k.cyl('metal', C.steel, 0.026, 0.026, 0.03, s * 0.95, 0.11, -1.1 + i * 0.275, 0, 0, 0, 6);
          for (let i = 0; i < 6; i++) k.cyl('metal', C.steel, 0.026, 0.026, 0.03, -0.75 + i * 0.3, 0.11, s * 1.25, 0, 0, 0, 6);
          k.cyl('metal', C.gun, 0.07, 0.07, 0.3, -1.03, 0.02, s * 0.8, Math.PI / 2, 0, 0, 14);
        }
        for (const z of [-0.55, 0.55]) k.box('metal', 0x5b656b, 1.8, 0.09, 0.1, 0, 0.07, z, 0, 0.05, 0.02, 0.015);
        for (let i = 0; i < 8; i++) k.box('matte', i % 2 ? 0xb8952a : 0x16181a, 0.19, 0.003, 0.17, -0.7 + i * 0.2, 0.0515, -0.95, 0, 0.5, 0, 0);
        k.cyl('metal', C.gun, 0.1, 0.12, 0.09, 0, 0.09, 0, 0, 0, 0, 16);
        k.ring('metal', 0x8b2a1e, 0.27, 0.021, 0, 0.17, 0, Math.PI / 2 + 0.12, 0, 0, 28, 7);
        for (let i = 0; i < 4; i++) k.rod('metal', 0x8b2a1e, [0, 0.15, 0], [Math.cos(i * 1.571 + 0.4) * 0.265, 0.17 + Math.sin(i * 1.571 + 0.4) * 0.03, Math.sin(i * 1.571 + 0.4) * 0.265], 0.014, 7);
        k.add('matte', 0x0c0d0e, new THREE.CircleGeometry(0.42, 18), 0.4, 0.0525, 0.75, -Math.PI / 2, 0, 0, 1, 0.7, 1);
      });
    });
  }

  private buildLights(): void {
    // Strip fittings in rows; a few dead, one half gone, the rest dim and cold
    const rows: [number, number][] = [];
    for (const x of [-8, -2.5, 3, 8.5]) for (const z of [-4.5, 0.2, 4.6]) rows.push([x, x === -8 && z > 4 ? 5.6 : x === 8.5 && z < -4 ? -5.5 : z]);
    const dead = new Set([2, 7, 10]);
    // Four lights between the twelve fittings (thirty-odd lights made the room crawl): each
    // tied to a fitting near it, which can come down and take it out
    const lamps = ([[-5.3, -2.2], [-5.3, 3.4], [5.8, -2.2], [5.8, 3.4]] as const).map(([x, z]) => {
      const l = new THREE.PointLight(0xcfe2ff, 6.5, 13, 1.35);
      l.position.set(x, ROOM.h - 0.5, z);
      this.group.add(l);
      this.lamps.push(l);
      return l;
    });
    const near = (l: THREE.PointLight): number => rows.map((r, i) => [Math.hypot(r[0] - l.position.x, r[1] - l.position.z) + (dead.has(i) ? 99 : 0), i]).sort((a, b) => a[0] - b[0])[0][1];
    const tied = lamps.map(near);
    rows.forEach(([x, z], i) => {
      const how = dead.has(i) ? 'dead' : i === 4 ? 'half' : 'on';
      const which = tied.indexOf(i);
      if (which < 0) {
        this.put(x, ROOM.h, z, 0, (k) => ceilingLight(k, how));
        return;
      }
      const k = new LabKit();
      ceilingLight(k, how);
      const fit = k.build();
      fit.position.set(x, ROOM.h, z);
      this.group.add(fit);
      this.fixtures.push(fit);
      tied.forEach((t, j) => {
        if (t === i) lamps[j].userData.fit = fit;
      });
    });
    // (the tubes on the ceiling round them)
    rows.forEach(([x, z], i) => {
      if (!dead.has(i)) this.glow(x, ROOM.h - 0.42, z, 0xdcecff, 0.12, 1.7);
    });
  }
}
