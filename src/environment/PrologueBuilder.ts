import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';
import { ceilingTileCanvas, spreadsheetCanvas } from './OfficeLevelBuilder';
import { officeChair, trashCan, paperStack, fileCabinet, flowerPot, printer, wallArt, deskPhone, officeDesk, coffeeTable, waterCooler, pcTower, namePlate, roomSign } from './OfficeProps';
import { blindWindow, wallBoard, wallClock, fireExtinguisher, rug } from './Dressing';
import { cardboardBox, wetFloorSign, mopBucket, mop, janitorCart, headset, stickyNotes, penCup, ecMug, doorSign } from './Level13Props';
import { mergeStatic, foldRig } from './mergeStatic';
import { marketStall, bunting, streetLamp, bench, streetBin, streetTree, bikeRack, newsKiosk, car, shopfront, type Goods } from './MarketProps';
import type { StreetLayout } from './StreetLife';

/**
 * The prologue: the way in to work, east of the office the story opens in.
 *
 *  - The lobby (x 74..96): a double-height entrance hall, the glass front
 *    onto the street, reception under the company's name, a bank of lifts,
 *    the waiting sofas, and the security gates through to the back.
 *  - The back corridor (x 44..74): offices off it, the fire shutter jammed
 *    half down, and a delivery left on a pallet right across it.
 *  - The call floor (x 14..44): four long rows of desks either side of an
 *    aisle, staff on their headsets, the boards, the printers and the cooler.
 *
 * At x = 14 it meets the corridor of IntroOfficeBuilder, built alongside it
 * by the scene: Ravi's own office is the end of the walk.
 *
 * Same conventions as the other builders: a box's `y` is its base.
 */

export interface Seat {
  pos: THREE.Vector3;
  yaw: number;
  kind: 'desk' | 'reception' | 'sofa';
  /** The desk's chair, swivelled with whoever's in it. */
  chair?: THREE.Object3D;
}

/**
 * The desk by the office door whose man loses it on a call: what's on it, each its own object
 * (not folded into the floor's meshes) so it can jump when he hits the desk and go flying when he
 * clears it; and the desk top's footprint. Each item's `userData.kind` says what it is.
 */
export interface RagerDesk {
  items: THREE.Object3D[];
  top: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
/** Which desk that is (row, pod, place). */
const RAGER_DESK = 'S0-2';
/** And the one with two feet of call lists on it (its right-hand end clear for them). */
const PAPER_DESK = 'N2-2';
/** In this morning, on top of who's there later. */
const EARLY = new Set(['N1-1', 'N3-1', 'N3-2', 'F1-2', 'S1-0', 'S2-1', 'S3-0', 'T1-0']);

export interface Gate {
  /** The two glass flaps, hinged at the cabinets: closed at scale 1 along their length. */
  flaps: THREE.Object3D[];
  collider: Collider;
  open: number;
  target: number;
  /** Where the card reader is (on the cabinet beside the lane). */
  reader: THREE.Vector3;
  /** Middle of the lane, on the lobby side. */
  mouth: THREE.Vector3;
  led: THREE.MeshBasicMaterial;
}

export interface Lift {
  doors: THREE.Object3D[];
  shut: number[];
  open: number;
  target: number;
  at: THREE.Vector3;
}

export interface PrologueData {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  glassPanes: [];
  playerSpawn: THREE.Vector3;
  playerSpawnYaw: number;
  gates: { a: Gate; b: Gate };
  lifts: Lift[];
  /** Everyone sitting down, and where. */
  seats: Seat[];
  /** Desk phones: where the rings come from. */
  phones: THREE.Vector3[];
  /** The fire shutter (its bottom edge at SHUTTER_Y) and the pallet, as x. */
  shutterX: number;
  palletX0: number;
  palletX1: number;
  /** Where a chat by the cooler, the printer queue and the team lead's beat are. */
  cooler: THREE.Vector3;
  copier: THREE.Vector3;
  /** Outside: where the market's stalls and benches are, for the people on the street (StreetLife). */
  street: StreetLayout;
  /** The doors at either end of the corridor (the double doors stand open). */
  floorDoorX: number;
  /** The fire stairs off the corridor's north side, up to the first floor. */
  stairs: Stairs;
  /** The shutter as one piece (curtain, bottom bar, the notice), and its collider. */
  shutter: THREE.Object3D;
  shutterCollider: Collider;
  /** The lobby's glass front, pane by pane (z of each pane's middle in userData.z). */
  frontPanes: THREE.Mesh[];
  ragerDesk: RagerDesk;
  /** The desk with the pile of call lists on it, by the fan (this morning only). */
  paperDesk: { pile: THREE.Vector3; fan: THREE.Vector3; seat: Seat } | null;
}

export interface Stairs {
  /** The door off the corridor: hinged at its west edge, swings in (north). */
  pivot: THREE.Group;
  collider: Collider;
  /** Middle of that doorway, on the corridor's side. */
  door: THREE.Vector3;
  /** The door at the top (hinged at its west edge, swings out, north), and the middle of it. */
  topPivot: THREE.Group;
  top: THREE.Vector3;
  /** Height of the steps and landings under (x, z); null outside the stairwell. */
  ground: (x: number, z: number) => number | null;
}

/** How far either side of the middle of the front desk the two on it sit. */
const RECEPTION_X = 1.1;
export const SHUTTER_Y = 1.3;
/** The stairwell: its inside, the flight's foot and head (z), and the door off the corridor (x). */
export const STAIR = { x0: 49.2, x1: 52.2, z0: -1.71, foot: -3.5, head: -7.9, z1: -9.7, rise: 3.2, top: 6.0, doorX0: 49.9, doorX1: 51.0 };
const T = 0.22;
const CORR_Z = 1.6;
const LOBBY = { x0: 74, x1: 96, z0: -10, z1: 10, h: 6 };
const CORR = { x0: 44, x1: 74, h: 3 };
const FLOOR = { x0: 14, x1: 44, z0: -10, z1: 10, h: 3.2 };

const std = (color: number, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const lam = (color: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color });

function cv(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}
function tex(c: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}
/** A seeded random, so the floor dresses the same every time. */
function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// ------------------------------------------------------------------ canvases

/** Cream stone, 60 cm tiles: a soft cloud through each, a vein or two, the grout. */
export function marbleCanvas(): HTMLCanvasElement {
  const r = rng(7);
  return cv(512, 512, (g) => {
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const x0 = tx * 256;
        const y0 = ty * 256;
        const k = 0.94 + r() * 0.06;
        g.fillStyle = `rgb(${Math.round(232 * k)},${Math.round(226 * k)},${Math.round(212 * k)})`;
        g.fillRect(x0, y0, 256, 256);
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `rgba(${r() < 0.5 ? '255,255,250' : '190,180,160'},${0.05 + r() * 0.08})`;
          g.beginPath();
          g.arc(x0 + r() * 256, y0 + r() * 256, 10 + r() * 40, 0, Math.PI * 2);
          g.fill();
        }
        for (let v = 0; v < 2; v++) {
          g.strokeStyle = `rgba(140,128,108,${0.18 + r() * 0.2})`;
          g.lineWidth = 0.8 + r() * 1.4;
          g.beginPath();
          let x = x0 + r() * 256;
          let y = y0;
          g.moveTo(x, y);
          while (y < y0 + 256) {
            x += (r() - 0.5) * 26;
            y += 8 + r() * 14;
            g.lineTo(x, y);
          }
          g.stroke();
        }
      }
    g.strokeStyle = 'rgba(120,112,98,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i <= 2; i++) {
      g.beginPath();
      g.moveTo(i * 256, 0);
      g.lineTo(i * 256, 512);
      g.moveTo(0, i * 256);
      g.lineTo(512, i * 256);
      g.stroke();
    }
  });
}

/** Carpet tiles, each laid at a quarter turn to the next so the pile reads as squares. */
function carpetCanvas(): HTMLCanvasElement {
  const r = rng(3);
  return cv(256, 256, (g) => {
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const k = 0.9 + r() * 0.12;
        g.fillStyle = `rgb(${Math.round(74 * k)},${Math.round(82 * k)},${Math.round(98 * k)})`;
        g.fillRect(tx * 128, ty * 128, 128, 128);
        const across = (tx + ty) % 2 === 0;
        g.strokeStyle = 'rgba(30,34,44,0.35)';
        g.lineWidth = 1;
        for (let i = 0; i < 128; i += 4) {
          g.beginPath();
          if (across) {
            g.moveTo(tx * 128, ty * 128 + i);
            g.lineTo(tx * 128 + 128, ty * 128 + i);
          } else {
            g.moveTo(tx * 128 + i, ty * 128);
            g.lineTo(tx * 128 + i, ty * 128 + 128);
          }
          g.stroke();
        }
      }
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '120,130,150' : '20,22,30'},${r() * 0.25})`;
      g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
    }
    g.strokeStyle = 'rgba(20,22,28,0.5)';
    g.strokeRect(0.5, 0.5, 127, 127);
    g.strokeRect(128.5, 128.5, 127, 127);
  });
}

/** Grey-flecked vinyl for the back corridor, with the sheet's seams. */
function linoCanvas(): HTMLCanvasElement {
  const r = rng(11);
  return cv(256, 256, (g) => {
    g.fillStyle = '#b9b9b2';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4000; i++) {
      const c = r() < 0.5 ? '80,80,76' : r() < 0.5 ? '230,230,224' : '150,140,120';
      g.fillStyle = `rgba(${c},${0.2 + r() * 0.5})`;
      g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
    }
    g.fillStyle = 'rgba(60,60,56,0.35)';
    g.fillRect(0, 127, 256, 2);
  });
}

/** Walnut slats, floor to ceiling, for the wall behind reception. */
function slatCanvas(): HTMLCanvasElement {
  const r = rng(5);
  return cv(256, 256, (g) => {
    g.fillStyle = '#1a120c';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) {
      const k = 0.85 + r() * 0.25;
      g.fillStyle = `rgb(${Math.round(120 * k)},${Math.round(80 * k)},${Math.round(50 * k)})`;
      g.fillRect(i * 32 + 4, 0, 24, 256);
      for (let j = 0; j < 14; j++) {
        g.strokeStyle = `rgba(60,36,20,${0.2 + r() * 0.3})`;
        g.lineWidth = 0.6 + r();
        g.beginPath();
        const x = i * 32 + 6 + r() * 20;
        g.moveTo(x, 0);
        g.bezierCurveTo(x + (r() - 0.5) * 6, 90, x + (r() - 0.5) * 6, 170, x + (r() - 0.5) * 4, 256);
        g.stroke();
      }
    }
  });
}

/** The company's name, in brushed letters lit from behind, and its mark. */
function logoCanvas(): HTMLCanvasElement {
  return cv(1024, 256, (g) => {
    g.clearRect(0, 0, 1024, 256);
    // The mark: a handset inside a ring
    g.strokeStyle = '#e8d9b0';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(128, 128, 86, 0, Math.PI * 2);
    g.stroke();
    g.save();
    g.translate(128, 128);
    g.rotate(-0.6);
    g.fillStyle = '#e8d9b0';
    g.beginPath();
    g.roundRect(-58, -16, 116, 32, 14);
    g.fill();
    g.beginPath();
    g.roundRect(-64, -34, 34, 46, 12);
    g.roundRect(30, -34, 34, 46, 12);
    g.fill();
    g.restore();
    g.fillStyle = '#f2e6c6';
    g.font = 'bold 118px "Arial Black", Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillText('RAVI-CALL', 250, 108);
    g.font = '42px Arial, sans-serif';
    g.fillStyle = '#cdbb90';
    g.fillText('S Y S T E M S', 256, 196);
  });
}

function directoryCanvas(): HTMLCanvasElement {
  return cv(512, 640, (g) => {
    g.fillStyle = '#1b1f26';
    g.fillRect(0, 0, 512, 640);
    g.fillStyle = '#d8c48e';
    g.font = 'bold 34px Arial';
    g.fillText('DIRECTORY', 34, 62);
    g.fillRect(34, 80, 444, 3);
    const rows: [string, string][] = [
      ['G', 'Reception · Security'],
      ['1', 'Ravi-Call Systems — Call Floor'],
      ['1', 'Ravi-Call Systems — Back Office'],
      ['2', 'Ravi-Call Systems — Floor 2'],
      ['3', 'Meridian Freight Brokers'],
      ['4', 'Halverson & Pike LLP'],
      ['5', 'Let to: —'],
      ['6', 'Management Suite']
    ];
    rows.forEach(([f, name], i) => {
      const y = 140 + i * 60;
      g.fillStyle = '#d8c48e';
      g.font = 'bold 30px Arial';
      g.fillText(f, 40, y);
      g.fillStyle = '#e9e6de';
      g.font = '24px Arial';
      g.fillText(name, 92, y);
      g.fillStyle = 'rgba(216,196,142,0.2)';
      g.fillRect(34, y + 20, 444, 1);
    });
  });
}

/** What's up on the floor's monitors: the dialler, the script, the queue, a spreadsheet. */
type ScreenKind = 'dialer' | 'script' | 'queue' | 'sheet' | 'cctv' | 'mail';
const screenCache = new Map<string, THREE.MeshBasicMaterial>();
function screenMat(kind: ScreenKind, variant = 0): THREE.MeshBasicMaterial {
  const key = `${kind}${variant}`;
  const hit = screenCache.get(key);
  if (hit) return hit;
  const r = rng(31 + variant * 17);
  let c: HTMLCanvasElement;
  if (kind === 'sheet') c = spreadsheetCanvas();
  else
    c = cv(320, 200, (g) => {
      if (kind === 'cctv') {
        for (let q = 0; q < 4; q++) {
          const x = (q % 2) * 160;
          const y = Math.floor(q / 2) * 100;
          const grd = g.createLinearGradient(x, y, x, y + 100);
          grd.addColorStop(0, '#5a6066');
          grd.addColorStop(1, '#2a2e32');
          g.fillStyle = grd;
          g.fillRect(x, y, 160, 100);
          g.fillStyle = 'rgba(0,0,0,0.35)';
          g.fillRect(x + 20 + r() * 60, y + 40, 50, 40);
          g.fillRect(x + r() * 120, y + 60 + r() * 20, 14, 30);
          g.fillStyle = '#e8e8e8';
          g.font = '9px monospace';
          g.fillText(`CAM 0${q + 1 + variant * 4}`, x + 6, y + 12);
          g.fillText('08:52:14', x + 104, y + 94);
          g.strokeStyle = '#111';
          g.strokeRect(x + 0.5, y + 0.5, 159, 99);
        }
        return;
      }
      g.fillStyle = '#eef1f5';
      g.fillRect(0, 0, 320, 200);
      g.fillStyle = '#23436d';
      g.fillRect(0, 0, 320, 18);
      g.fillStyle = '#fff';
      g.font = 'bold 10px Arial';
      const title = kind === 'dialer' ? 'RC DIALLER 4.2' : kind === 'script' ? 'CUSTOMER SUPPORT · SCRIPT v9' : kind === 'queue' ? 'QUEUE · LINES 1–24' : 'MAIL';
      g.fillText(title, 6, 13);
      g.fillStyle = '#c9d3df';
      g.fillRect(0, 18, 70, 182);
      g.fillStyle = '#5d6c80';
      g.font = '8px Arial';
      ['Home', 'Leads', 'Callbacks', 'Scripts', 'Payments', 'Reports'].forEach((s, i) => g.fillText(s, 8, 36 + i * 16));
      g.fillStyle = '#1c2633';
      if (kind === 'dialer') {
        g.font = 'bold 13px Arial';
        g.fillText('CONNECTED', 84, 42);
        g.fillStyle = '#1e8a44';
        g.font = 'bold 22px monospace';
        g.fillText(`0${Math.floor(r() * 9)}:${10 + Math.floor(r() * 49)}`, 84, 70);
        g.fillStyle = '#1c2633';
        g.font = '10px Arial';
        g.fillText(`+1 (${200 + Math.floor(r() * 700)}) 555-0${100 + Math.floor(r() * 899)}`, 84, 90);
        for (let i = 0; i < 12; i++) {
          g.fillStyle = '#d7dde5';
          g.fillRect(84 + (i % 3) * 30, 104 + Math.floor(i / 3) * 22, 26, 18);
        }
        g.fillStyle = '#c0392b';
        g.fillRect(190, 104, 110, 26);
        g.fillStyle = '#fff';
        g.font = 'bold 11px Arial';
        g.fillText('END CALL', 218, 121);
        g.fillStyle = '#e6ebf1';
        g.fillRect(190, 138, 110, 50);
        g.fillStyle = '#5d6c80';
        g.font = '8px Arial';
        g.fillText('Notes:', 196, 150);
        g.fillText('says grandson handles', 196, 162);
        g.fillText('the computer. call back', 196, 172);
      } else if (kind === 'script') {
        g.font = 'bold 10px Arial';
        g.fillText('STEP 3 — VERIFY', 84, 36);
        g.font = '9px Arial';
        const lines = [
          '"For your security I need to confirm',
          'the card ending in ____ is still yours."',
          '',
          'IF CALLER HESITATES → go to 3b',
          'IF CALLER ASKS WHO → "Account Services"',
          '',
          '"There have been charges we flagged',
          'this morning — I can reverse them for',
          'you right now while you\'re on the line."'
        ];
        lines.forEach((l, i) => g.fillText(l, 84, 54 + i * 13));
        g.fillStyle = '#f6c84a';
        g.fillRect(84, 176, 80, 16);
        g.fillStyle = '#1c2633';
        g.fillText('NEXT ›', 108, 188);
      } else if (kind === 'queue') {
        g.font = 'bold 9px Arial';
        g.fillText('LINE   AGENT        STATUS     TIME', 80, 34);
        g.font = '9px monospace';
        for (let i = 0; i < 11; i++) {
          const st = r();
          g.fillStyle = st < 0.55 ? '#1e8a44' : st < 0.8 ? '#c07a12' : '#8a93a0';
          const s = st < 0.55 ? 'TALKING' : st < 0.8 ? 'RINGING' : 'WRAP-UP';
          g.fillText(`${String(i + 1).padStart(2, '0')}     ${['DESMOND', 'GARETH', 'PRIYA', 'ANIL', 'MEERA', 'JOE', 'TARIQ', 'SUNIL', 'NEHA', 'KIRAN', 'DEV'][i].padEnd(11)}  ${s.padEnd(9)}  0${Math.floor(r() * 9)}:${10 + Math.floor(r() * 49)}`, 80, 50 + i * 13);
        }
      } else {
        g.font = '9px Arial';
        for (let i = 0; i < 9; i++) {
          g.fillStyle = i === 1 ? '#dfe9f7' : '#eef1f5';
          g.fillRect(74, 24 + i * 19, 244, 18);
          g.fillStyle = '#1c2633';
          g.font = i < 3 ? 'bold 9px Arial' : '9px Arial';
          g.fillText(['Floor Manager', 'IT', 'Floor Manager', 'HR', 'Maheer', 'Facilities', 'Floor Manager', 'Payroll', 'IT'][i], 80, 36 + i * 19);
          g.fillStyle = '#5d6c80';
          g.fillText(['Targets — this week', 'Password reset', 'NEW TERMS — sign today', 'Leave request', 'look at this', 'Shutter, corridor B', 'Briefing 9:00', 'Payslips', 'Headset returns'][i], 170, 36 + i * 19);
        }
      }
    });
  const m = new THREE.MeshBasicMaterial({ map: tex(c) });
  screenCache.set(key, m);
  return m;
}

// -------------------------------------------------------------------- builder

export class PrologueBuilder {
  private group = new THREE.Group();
  /** Static dressing, folded into a few meshes at the end. */
  private props = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private seats: Seat[] = [];
  private phones: THREE.Vector3[] = [];
  private lifts: Lift[] = [];
  private stairs!: Stairs;
  private shutter = new THREE.Group();
  private shutterCollider!: Collider;
  private frontPanes: THREE.Mesh[] = [];
  private ragerGroup = new THREE.Group();
  private ragerDesk: RagerDesk = { items: [], top: 0.745, x0: 0, x1: 0, z0: 0, z1: 0 };

  /** `aftermath`: the same floor later that morning, on the way back out (the delivery's been shoved aside). */
  constructor(private readonly aftermath = false) {}

  private M = {
    wall: lam(0xd9d5cc),
    wallWarm: lam(0xcfc6b6),
    corrWall: lam(0xd8dad4),
    skirting: lam(0x4a4b4f),
    ceiling: (() => {
      const t = tex(ceilingTileCanvas(), 15, 10);
      return new THREE.MeshLambertMaterial({ map: t, emissive: 0x6a6a66, emissiveMap: t });
    })(),
    plaster: lam(0xf1efe9),
    marble: std(0xffffff, 0.32, 0, { map: tex(marbleCanvas(), 18, 17) }),
    carpet: new THREE.MeshLambertMaterial({ map: tex(carpetCanvas(), 15, 10) }),
    lino: new THREE.MeshLambertMaterial({ map: tex(linoCanvas(), 15, 1.6) }),
    slats: std(0xffffff, 0.6, 0, { map: tex(slatCanvas(), 3, 1) }),
    steel: std(0xb9bec4, 0.3, 0.85),
    darkSteel: std(0x3a3e44, 0.45, 0.6),
    black: std(0x17181b, 0.5, 0.1),
    glass: new THREE.MeshStandardMaterial({ color: 0xbcd6e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false }),
    paddle: new THREE.MeshStandardMaterial({ color: 0xcfe7ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35, depthWrite: false }),
    desk: lam(0xc9c3b6),
    deskEdge: lam(0x3b3d41),
    screenFabric: lam(0x55616d),
    door: lam(0x8b6c4c),
    doorFrame: lam(0x5b5e63),
    sofa: std(0x34404c, 0.95),
    sofaArm: std(0x2b343e, 0.95),
    counter: std(0xeae6de, 0.4),
    counterTop: std(0x22201e, 0.25, 0.1),
    led: new THREE.MeshBasicMaterial({ color: 0xfff7e6 }),
    ledCool: new THREE.MeshBasicMaterial({ color: 0xeef6ff }),
    plantPot: std(0x2b2b2b, 0.6)
  };

  private paperDesk: PrologueData['paperDesk'] = null;
  private street: StreetLayout = { x0: LOBBY.x1, stalls: [], seats: [] };

  build(): PrologueData {
    this.group.add(this.props);
    this.group.add(this.ragerGroup);
    this.buildLobby();
    this.buildStreet();
    this.buildCorridor();
    this.buildStairs();
    this.buildFloor();
    const gates = this.buildGates();
    this.buildLights();
    this.shootables = mergeStatic(this.group, [this.props], this.shootables, { cell: 16 });
    this.ragerDesk.items = this.ragerGroup.children.slice();
    // The chairs people sit in swivel and roll, so they stay their own objects: each folded into a few meshes in its own frame
    for (const s of this.seats) if (s.chair) foldRig([s.chair]);
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      ragerDesk: this.ragerDesk,
      paperDesk: this.paperDesk,
      playerSpawn: new THREE.Vector3(92.6, 0, 0.4),
      playerSpawnYaw: Math.PI / 2,
      gates,
      lifts: this.lifts,
      seats: this.seats,
      phones: this.phones,
      shutterX: 61,
      palletX0: 51.4,
      palletX1: 52.6,
      cooler: new THREE.Vector3(30.2, 0, -8.9),
      copier: new THREE.Vector3(35.5, 0, 9.1),
      street: this.street,
      floorDoorX: CORR.x0,
      stairs: this.stairs,
      shutter: this.shutter,
      shutterCollider: this.shutterCollider,
      frontPanes: this.frontPanes
    };
  }

  // ------------------------------------------------------------------ helpers

  /** A box that is drawn, collided with and shot at. */
  private solid(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, opts: { collide?: boolean; surface?: string; into?: THREE.Object3D } = {}): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.userData.surface = opts.surface ?? 'concrete';
    (opts.into ?? this.group).add(m);
    this.shootables.push(m);
    if (opts.collide !== false) this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2)) });
    return m;
  }

  /** Dressing: drawn only (folded in with the rest). */
  private box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, ry = 0): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = ry;
    this.props.add(m);
    return m;
  }

  /**
   * The stop round a door opening (x0..x1, y0 up `h`, in a wall along X): a lip on the
   * jambs and the head, on the `side` (+1/-1 in Z) of the leaf's face at `faceZ`, that
   * overlaps the leaf's edges so the gaps round a shut door are never see-through.
   */
  private doorStops(x0: number, x1: number, y0: number, h: number, faceZ: number, side: number, mat: THREE.Material): void {
    const z = faceZ + side * 0.015;
    for (const x of [x0 + 0.02, x1 - 0.02]) this.box(0.04, h, 0.03, x, y0, z, mat);
    this.box(x1 - x0, 0.06, 0.03, (x0 + x1) / 2, y0 + h - 0.06, z, mat);
    // and a low steel threshold across the foot of it
    this.box(x1 - x0, 0.015, 0.12, (x0 + x1) / 2, y0, faceZ - 0.025, this.M.steel);
  }

  private place(o: THREE.Object3D, x: number, y: number, z: number, ry = 0, into: THREE.Object3D = this.props): THREE.Object3D {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    into.add(o);
    return o;
  }

  private block(x0: number, z0: number, x1: number, z1: number, h: number, y = 0): void {
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(Math.min(x0, x1), y, Math.min(z0, z1)), new THREE.Vector3(Math.max(x0, x1), y + h, Math.max(z0, z1))) });
  }

  /** A wall along x at z, with a skirting board on the side facing `face` (±1 in z). */
  private wallX(x0: number, x1: number, z: number, h: number, mat: THREE.Material, face: number, y = 0): void {
    this.solid(x1 - x0, h, T, (x0 + x1) / 2, y, z, mat);
    if (face) this.box(x1 - x0, 0.1, 0.02, (x0 + x1) / 2, y, z + face * (T / 2 + 0.01), this.M.skirting);
  }
  private wallZ(z0: number, z1: number, x: number, h: number, mat: THREE.Material, face: number, y = 0): void {
    this.solid(T, h, z1 - z0, x, y, (z0 + z1) / 2, mat);
    if (face) this.box(0.02, 0.1, z1 - z0, x + face * (T / 2 + 0.01), y, (z0 + z1) / 2, this.M.skirting);
  }

  /** A monitor, lit: shell, face and stand; front toward +Z of `ry`. */
  private monitor(x: number, y: number, z: number, ry: number, kind: ScreenKind, variant = 0, w = 0.54, h = 0.32, into: THREE.Object3D = this.props): void {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.035), this.M.black);
    shell.position.set(0, 0.16 + h / 2, 0);
    g.add(shell);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMat(kind, variant));
    face.position.set(0, 0.16 + h / 2, 0.0185);
    g.add(face);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.17, 0.03), this.M.darkSteel);
    stem.position.set(0, 0.085, -0.03);
    g.add(stem);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.14), this.M.darkSteel);
    foot.position.set(0, 0.006, -0.03);
    g.add(foot);
    g.userData.kind = 'monitor';
    this.place(g, x, y, z, ry, into);
  }

  // -------------------------------------------------------------------- lobby

  private buildLobby(): void {
    const L = LOBBY;
    const M = this.M;
    const cx = (L.x0 + L.x1) / 2;
    const cz = (L.z0 + L.z1) / 2;
    // Floor, a dark stone border inlaid round it, and the ceiling
    this.solid(L.x1 - L.x0, 0.3, L.z1 - L.z0, cx, -0.3, cz, M.marble, { surface: 'concrete' });
    const border = std(0x2f2c29, 0.3);
    this.box(L.x1 - L.x0 - 1.6, 0.004, 0.18, cx, 0, L.z0 + 0.9, border);
    this.box(L.x1 - L.x0 - 1.6, 0.004, 0.18, cx, 0, L.z1 - 0.9, border);
    this.box(0.18, 0.004, L.z1 - L.z0 - 1.6, L.x0 + 0.9, 0, cz, border);
    this.box(0.18, 0.004, L.z1 - L.z0 - 1.6, L.x1 - 0.9, 0, cz, border);
    this.solid(L.x1 - L.x0, 0.3, L.z1 - L.z0, cx, L.h, cz, M.plaster);
    // A coffer down the middle of the ceiling, a lit strip round its edge
    this.box(14, 0.25, 0.5, 86, L.h - 0.25, -4.5, M.plaster);
    this.box(14, 0.25, 0.5, 86, L.h - 0.25, 4.5, M.plaster);
    this.box(0.5, 0.25, 9.5, 79, L.h - 0.25, 0, M.plaster);
    this.box(0.5, 0.25, 9.5, 93, L.h - 0.25, 0, M.plaster);
    for (const s of [-1, 1]) {
      this.box(13.0, 0.03, 0.05, 86, L.h - 0.26, s * 4.22, M.ledCool);
      this.box(0.05, 0.03, 8.4, 86 + s * 6.72, L.h - 0.26, 0, M.ledCool);
    }
    // The company's mark set into the floor in the middle of it
    {
      const inlay = new THREE.Mesh(new THREE.CircleGeometry(2.0, 48), new THREE.MeshStandardMaterial({ map: tex(cv(512, 512, (g) => {
        g.fillStyle = '#2f2c29';
        g.beginPath();
        g.arc(256, 256, 254, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#b89a5e';
        g.lineWidth = 10;
        g.beginPath();
        g.arc(256, 256, 236, 0, Math.PI * 2);
        g.stroke();
        g.lineWidth = 3;
        g.beginPath();
        g.arc(256, 256, 216, 0, Math.PI * 2);
        g.stroke();
        g.save();
        g.translate(256, 256);
        g.rotate(-0.6);
        g.fillStyle = '#c9ab6a';
        g.beginPath();
        g.roundRect(-110, -30, 220, 60, 26);
        g.fill();
        g.beginPath();
        g.roundRect(-122, -64, 64, 88, 22);
        g.roundRect(58, -64, 64, 88, 22);
        g.fill();
        g.restore();
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          g.fillStyle = '#b89a5e';
          g.beginPath();
          g.moveTo(256 + Math.cos(a) * 196, 256 + Math.sin(a) * 196);
          g.lineTo(256 + Math.cos(a + 0.05) * 176, 256 + Math.sin(a + 0.05) * 176);
          g.lineTo(256 + Math.cos(a - 0.05) * 176, 256 + Math.sin(a - 0.05) * 176);
          g.fill();
        }
      })), roughness: 0.28, polygonOffset: true, polygonOffsetFactor: -2 }));
      inlay.rotation.x = -Math.PI / 2;
      inlay.position.set(86, 0.003, 0);
      this.group.add(inlay);
    }
    // Downlights
    for (let x = 77; x < 95; x += 3)
      for (const z of [-8, -5, 5, 8]) {
        const d = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), M.led);
        d.position.set(x, L.h - 0.01, z);
        this.props.add(d);
      }

    // Walls: north (reception), south (lifts), west (through to the back, with the gates)
    this.wallX(L.x0, L.x1, L.z0, L.h, M.wallWarm, 1);
    {
      const lifts = [79.5, 83.5, 87.5];
      let x = L.x0;
      for (const lx of lifts) {
        this.wallX(x, lx - 0.55, L.z1, L.h, M.wallWarm, -1);
        this.solid(1.1, L.h - 2.3, T, lx, 2.3, L.z1, M.wallWarm);
        this.block(lx - 0.55, L.z1 - T / 2, lx + 0.55, L.z1 + T / 2, 2.3);
        x = lx + 0.55;
      }
      this.wallX(x, L.x1, L.z1, L.h, M.wallWarm, -1);
    }
    this.wallZ(L.z0, -CORR_Z, L.x0, L.h, M.wallWarm, 1);
    this.wallZ(CORR_Z, L.z1, L.x0, L.h, M.wallWarm, 1);
    this.solid(T, L.h - CORR.h, CORR_Z * 2, L.x0, CORR.h, 0, M.wallWarm, { collide: false });
    // Stone cladding up the west wall either side of the gates
    const stone = std(0x8e877b, 0.75, 0, { map: tex(marbleCanvas(), 2, 3) });
    stone.color.setHex(0x9a9283);
    this.box(0.04, L.h, 7.6, L.x0 + 0.13, 0, -5.8, stone);
    this.box(0.04, L.h, 7.6, L.x0 + 0.13, 0, 5.8, stone);

    // ---- The glass front (east), mullions every 2 m, the doors in the middle
    const gx = L.x1;
    for (let z = L.z0; z < L.z1 - 0.01; z += 2) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2, L.h), M.glass);
      pane.rotation.y = -Math.PI / 2;
      pane.position.set(gx, L.h / 2, z + 1);
      pane.userData.z = z + 1;
      this.group.add(pane);
      this.frontPanes.push(pane);
    }
    for (let z = L.z0; z <= L.z1 + 0.01; z += 2) this.box(0.12, L.h, 0.1, gx, 0, z, M.darkSteel);
    this.box(0.12, 0.12, L.z1 - L.z0, gx, 3.2, 0, M.darkSteel);
    this.box(0.14, 0.08, L.z1 - L.z0, gx, 0, 0, M.darkSteel);
    this.block(gx - 0.08, L.z0, gx + 0.08, L.z1, L.h);
    // The sliding doors, shut behind him, and the frame they run in
    this.box(0.18, 0.22, 3.4, gx - 0.15, 2.4, 0, M.darkSteel);
    for (const s of [-1, 1]) {
      this.box(0.06, 2.4, 1.48, gx - 0.12, 0, s * 0.76, M.glass);
      this.box(0.08, 2.4, 0.06, gx - 0.12, 0, s * 1.49, M.darkSteel);
      this.box(0.1, 0.9, 0.04, gx - 0.2, 0.7, s * 0.12, M.steel);
    }
    // The mat inside the doors
    this.place(rug(3.2, 2.2, '#2a2b2e', '#141416'), gx - 1.4, 0.002, 0);

    // ---- Reception, under the name
    const slats = this.box(12, L.h - 0.3, 0.08, 86, 0, L.z0 + T / 2 + 0.04, M.slats);
    slats.userData.surface = 'wood';
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), new THREE.MeshBasicMaterial({ map: tex(logoCanvas()), transparent: true }));
    logo.position.set(86, 3.9, L.z0 + T / 2 + 0.1);
    this.group.add(logo);
    // The glow it throws on the slats behind it
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 2.4), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.position.set(86, 3.9, L.z0 + T / 2 + 0.09);
    this.group.add(halo);
    // The desk: a long counter front, raised ledge, and the work surface behind
    // (low enough to see who's sat at it)
    const dz = -6.3;
    const ch = 0.86;
    this.solid(6.2, ch, 0.5, 86, 0, dz, M.counter, { surface: 'wood' });
    this.box(6.3, 0.05, 0.62, 86, ch, dz + 0.04, M.counterTop);
    this.box(6.2, 0.06, 0.04, 86, 0.1, dz + 0.27, M.ledCool);
    for (const s of [-1, 1]) this.solid(0.5, ch, 1.9, 86 + s * 3.35, 0, dz - 0.7, M.counter, { surface: 'wood' });
    this.box(6.2, 0.04, 0.7, 86, 0.74, dz - 0.6, M.counterTop);
    // On it: the screens, a phone, the visitors' book, a bell, flowers, a card stand
    // A screen each, off to the outside of them, and a keyboard and mouse at the front of the work surface
    for (const s of [-1, 1]) {
      const x = 86 + s * RECEPTION_X;
      this.monitor(x + s * 0.66, 0.78, dz - 0.6, Math.PI + s * 0.62, s < 0 ? 'mail' : 'cctv', s < 0 ? 0 : 1);
      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.14), M.black);
      kb.position.set(x, 0.79, dz - 0.87);
      this.props.add(kb);
      const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.1), M.black);
      mouse.position.set(x - 0.32, 0.792, dz - 0.85);
      this.props.add(mouse);
    }
    this.place(deskPhone(), 86.0, 0.78, dz - 0.6, Math.PI + 0.1);
    {
      const book = new THREE.Group();
      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.32), lam(0x2a1d14));
      cover.position.y = 0.015;
      const pages = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.032, 0.3), lam(0xf1ece0));
      pages.position.y = 0.017;
      book.add(cover, pages);
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 6), M.black);
      pen.rotation.set(0, 0.4, Math.PI / 2);
      pen.position.set(0.12, 0.04, 0.05);
      book.add(pen);
      this.place(book, 86.0, ch + 0.05, dz + 0.05, 0.08);
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.steel);
      bell.position.set(86.55, ch + 0.05, dz + 0.08);
      this.props.add(bell);
      const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.3, 14), new THREE.MeshStandardMaterial({ color: 0x9fc6c4, roughness: 0.05, transparent: true, opacity: 0.55 }));
      vase.position.set(88.75, ch + 0.2, dz + 0.02);
      this.group.add(vase);
      for (let i = 0; i < 7; i++) {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.42, 4), lam(0x3f6b2e));
        const a = (i / 7) * Math.PI * 2;
        stem.position.set(88.75 + Math.cos(a) * 0.03, ch + 0.4, dz + 0.02 + Math.sin(a) * 0.03);
        stem.rotation.set(Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2);
        this.props.add(stem);
        const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), lam([0xf2f0ea, 0xe8b4c2, 0xf6e7a8][i % 3]));
        bloom.position.set(88.75 + Math.cos(a) * 0.07, ch + 0.6 + (i % 2) * 0.04, dz + 0.02 + Math.sin(a) * 0.07);
        this.props.add(bloom);
      }
    }
    // Their chairs, turned to face the desk, and the seats
    for (const s of [-1, 1]) {
      const rc = officeChair(0.46, lam(0x1e2226));
      this.place(rc, 86 + s * RECEPTION_X, 0, dz - 1.3, Math.PI, this.group);
      this.seats.push({ pos: new THREE.Vector3(86 + s * RECEPTION_X, 0, dz - 1.3), yaw: Math.PI, kind: 'reception', chair: rc });
    }

    // ---- The directory, and a clock, by the gates
    this.place(wallBoard(directoryCanvas(), 1.2, 1.5, { frame: 0x111111, depth: 0.04 }), L.x0 + T / 2 + 0.17, 1.55, -3.4, Math.PI / 2);
    this.place(wallClock(0.32), L.x0 + T / 2 + 0.17, 4.2, -5.8, Math.PI / 2);

    // ---- The lifts, south wall
    for (const lx of [79.5, 83.5, 87.5]) this.lift(lx, L.z1);
    // ---- The waiting area: two sofas across a table, on a rug, in the corner by the glass
    this.place(rug(4.2, 3.2, '#5a5048', '#3a332d'), 91.2, 0.002, 6.2);
    this.sofa(91.2, 4.55, 0);
    this.sofa(91.2, 7.85, Math.PI);
    this.place(coffeeTable(), 91.2, 0, 6.2, 0);
    this.block(90.7, 5.92, 91.7, 6.48, 0.42);
    for (let i = 0; i < 3; i++) {
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.006, 0.28), lam([0xc23b2e, 0x2e6bc2, 0xe8e2d2][i]));
      mag.position.set(90.9 + i * 0.22, 0.43 + i * 0.006, 6.15 + (i - 1) * 0.05);
      mag.rotation.y = (i - 1) * 0.3;
      this.props.add(mag);
    }
    // Big plants in the corners, and either side of the doors
    for (const [x, z] of [[94.6, 9.1], [94.6, -9.1], [94.7, 2.4], [94.7, -2.4], [75.1, 9.1], [75.1, -9.1]] as const) {
      this.planter(x, z);
    }
    // Columns, clad to match the wall
    for (const z of [-5.2, 5.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, L.h, 24), stone);
      col.position.set(80.5, L.h / 2, z);
      this.group.add(col);
      this.shootables.push(col);
      this.block(80.08, z - 0.42, 80.92, z + 0.42, L.h);
    }
    // The security desk by the gates: a podium of screens, the guard's
    this.solid(1.6, 1.05, 0.7, 77.2, 0, -3.6, M.counter, { surface: 'wood' });
    this.box(1.7, 0.04, 0.8, 77.2, 1.05, -3.6, M.counterTop);
    this.monitor(76.8, 1.09, -3.75, Math.PI / 2 + 0.25, 'cctv', 0, 0.42, 0.26);
    this.monitor(77.55, 1.09, -3.8, Math.PI / 2 - 0.1, 'cctv', 1, 0.42, 0.26);
    // A sign on the counter, and the bins
    this.place(trashCan(), 78.3, 0, -3.1);
    // A cleaner's cart and a wet floor sign by the lifts
    this.place(janitorCart(), 90.8, 0, 9.0, Math.PI);
    this.block(90.1, 8.6, 91.5, 9.5, 1.1);
    this.place(wetFloorSign(), 86.0, 0, 7.0, 0.5);
    this.place(mopBucket(), 89.6, 0, 8.4, 0.2);
    this.place(mop(0, 0, -0.12), 89.6, 0, 8.4, 0.2);
    // A wet sheen where it's been mopped
    const wet = new THREE.Mesh(new THREE.CircleGeometry(1.6, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0.6, transparent: true, opacity: 0.12, depthWrite: false }));
    wet.rotation.x = -Math.PI / 2;
    wet.position.set(87.3, 0.004, 7.6);
    wet.scale.set(1.4, 0.8, 1);
    this.group.add(wet);
  }

  /** One lift: stainless frame and doors, the button plate, the floor display, the car behind. */
  private lift(x: number, wallZ: number): void {
    const M = this.M;
    const W = 1.1;
    const H = 2.3;
    const fz = wallZ - T / 2;
    // Frame round the opening
    this.box(W + 0.36, 0.18, 0.08, x, H, fz - 0.04, M.steel);
    for (const s of [-1, 1]) this.box(0.18, H, 0.08, x + s * (W / 2 + 0.09), 0, fz - 0.04, M.steel);
    // Behind it: the car, lit
    const car = new THREE.Group();
    car.position.set(x, 0, wallZ + 1.1);
    this.group.add(car);
    const carMat = lam(0x8d8a84);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.6, H + 0.3, 0.05), carMat);
    back.position.set(0, (H + 0.3) / 2, 1.0);
    car.add(back);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.05, H + 0.3, 2.0), carMat);
      side.position.set(s * 0.8, (H + 0.3) / 2, 0);
      car.add(side);
    }
    const carFloor = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 2.0), lam(0x3a3633));
    carFloor.position.y = -0.02;
    car.add(carFloor);
    const carTop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 2.0), M.ledCool);
    carTop.position.y = H + 0.3;
    car.add(carTop);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 0.04), M.steel);
    rail.position.set(0, 0.95, 0.95);
    car.add(rail);
    // The doors themselves: two leaves that slide apart along x
    const doors: THREE.Object3D[] = [];
    const shut: number[] = [];
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(W / 2, H, 0.04), M.steel);
      d.position.set(x + (s * W) / 4, H / 2, fz + T / 2);
      this.group.add(d);
      doors.push(d);
      shut.push(d.position.x);
    }
    // The button plate and the floor display over the doors
    const plate = new THREE.Group();
    const pb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.015), M.steel);
    plate.add(pb);
    for (const y of [0.05, -0.05]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 14), M.ledCool);
      b.rotation.x = Math.PI / 2;
      b.position.set(0, y, 0.01);
      plate.add(b);
    }
    this.place(plate, x + W / 2 + 0.36, 1.1, fz - 0.01, Math.PI);
    const disp = cv(128, 48, (g) => {
      g.fillStyle = '#0b0d10';
      g.fillRect(0, 0, 128, 48);
      g.fillStyle = '#ff9c3a';
      g.font = 'bold 30px monospace';
      g.fillText('G', 54, 36);
      g.font = 'bold 20px monospace';
      g.fillText('▲', 92, 33);
    });
    const dm = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.13), new THREE.MeshBasicMaterial({ map: tex(disp) }));
    dm.position.set(x, H + 0.36, fz - 0.03);
    dm.rotation.y = Math.PI;
    this.group.add(dm);
    this.lifts.push({ doors, shut, open: 0, target: 0, at: new THREE.Vector3(x, 0, fz - 0.6) });
  }

  /** A low modern sofa, 2 m long, facing +Z of `ry`. */
  private sofa(x: number, z: number, ry: number): void {
    const g = new THREE.Group();
    const M = this.M;
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.24, 0.86), M.sofaArm);
    base.position.y = 0.16;
    g.add(base);
    for (const s of [-1, 1]) {
      const cush = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.14, 0.7), M.sofa);
      cush.position.set(s * 0.44, 0.35, 0.06);
      g.add(cush);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.18), M.sofa);
      back.position.set(s * 0.44, 0.58, -0.32);
      back.rotation.x = -0.12;
      g.add(back);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.86), M.sofaArm);
      arm.position.set(s * 0.97, 0.43, 0);
      g.add(arm);
      for (const fz of [-0.35, 0.35]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.015, 0.05, 6), M.steel);
        leg.position.set(s * 0.9, 0.025, fz);
        g.add(leg);
      }
    }
    this.place(g, x, 0, z, ry);
    const c = Math.abs(Math.cos(ry)) > 0.5;
    this.block(x - (c ? 1.04 : 0.43), z - (c ? 0.43 : 1.04), x + (c ? 1.04 : 0.43), z + (c ? 0.43 : 1.04), 0.8);
    // Somebody waiting on it, at the end nearer the doors
    const fwd = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const seat = new THREE.Vector3(x, 0, z).addScaledVector(fwd, 0.1).addScaledVector(right, ry === 0 ? 0.48 : -0.48);
    this.seats.push({ pos: seat, yaw: ry === 0 ? Math.PI : 0, kind: 'sofa' });
  }

  /** A tall plant in a square stone planter. */
  private planter(x: number, z: number): void {
    const pot = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.7), std(0x3b3936, 0.8));
    pot.position.set(x, 0.31, z);
    this.props.add(pot);
    const soil = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.02, 0.62), lam(0x2b2118));
    soil.position.set(x, 0.6, z);
    this.props.add(soil);
    const p = flowerPot('tall');
    p.scale.setScalar(1.7);
    this.place(p, x, 0.34, z, x * 1.7);
    this.block(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 1.6);
  }

  // -------------------------------------------------------------------- the gates

  private buildGates(): { a: Gate; b: Gate } {
    const M = this.M;
    const gx = LOBBY.x0 + 0.85;
    const cab = (z: number, w: number): void => {
      this.solid(1.1, 1.0, w, gx, 0, z, M.steel, { collide: false, surface: 'metal' });
      this.box(1.12, 0.03, w + 0.02, gx, 1.0, z, M.black);
      // Not a thing to climb over: the collider goes to head height
      this.block(gx - 0.55, z - w / 2, gx + 0.55, z + w / 2, 1.9);
    };
    cab(-1.45, 0.3);
    cab(0, 0.3);
    cab(1.45, 0.3);
    const gate = (z0: number, z1: number): Gate => {
      const flaps: THREE.Object3D[] = [];
      const len = (z1 - z0) / 2 - 0.02;
      for (const [hz, dir] of [[z0, 1], [z1, -1]] as const) {
        const hinge = new THREE.Group();
        hinge.position.set(gx, 0, hz);
        this.group.add(hinge);
        const pane = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.85, len), M.paddle);
        pane.position.set(0, 0.95, (dir * len) / 2);
        hinge.add(pane);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.85, 0.02), M.steel);
        edge.position.set(0, 0.95, dir * len);
        hinge.add(edge);
        flaps.push(hinge);
      }
      const collider: Collider = { box: new THREE.Box3(new THREE.Vector3(gx - 0.05, 0, z0), new THREE.Vector3(gx + 0.05, 1.9, z1)) };
      this.colliders.push(collider);
      // The reader: a dark plate on the cabinet on the lane's right as you walk in (west), and its LED
      const rz = z0 - 0.0;
      const led = new THREE.MeshBasicMaterial({ color: 0xff3a2a });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.12), M.black);
      plate.position.set(gx + 0.3, 1.02, rz - 0.15 + 0.15 * 0);
      this.group.add(plate);
      const dot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.02), led);
      dot.position.set(gx + 0.36, 1.022, rz - 0.15);
      this.group.add(dot);
      return { flaps, collider, open: 0, target: 0, reader: new THREE.Vector3(gx + 0.3, 1.02, rz - 0.15), mouth: new THREE.Vector3(gx + 1.2, 0, (z0 + z1) / 2), led };
    };
    return { a: gate(-1.3, -0.15), b: gate(0.15, 1.3) };
  }

  // -------------------------------------------------------------------- outside

  /** The street through the glass: pavement, the road, the block opposite, a morning sky. */
  private buildStreet(): void {
    const x0 = LOBBY.x1;
    const pave = new THREE.MeshLambertMaterial({ map: tex(cv(128, 128, (g) => {
      g.fillStyle = '#a7a39a';
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#8a867d';
      g.lineWidth = 2;
      g.strokeRect(1, 1, 126, 126);
      for (let i = 0; i < 400; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '70,70,70' : '200,200,190'},0.2)`;
        g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
      }
    }), 12, 160) });
    // (it all runs on a good way past anywhere that can be seen from inside)
    const LONG = 320;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, LONG), pave);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(x0 + 7, -0.01, 0);
    this.group.add(ground);
    this.solid(14, 0.3, LONG, x0 + 7, -0.31, 0, pave, { collide: false });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(14, LONG), lam(0x3c3d40));
    road.rotation.x = -Math.PI / 2;
    road.position.set(x0 + 21, -0.12, 0);
    this.group.add(road);
    for (let z = -156; z < 156; z += 6) if (Math.abs(z) > 4) this.box(0.15, 0.005, 3, x0 + 21, -0.115, z, lam(0xe8e4d6));
    // Edge lines along both kerbs
    for (const ex of [x0 + 14.35, x0 + 27.65]) this.box(0.1, 0.005, LONG, ex, -0.116, 0, lam(0xd8d4c6));
    this.box(0.3, 0.12, LONG, x0 + 14.05, -0.12, 0, lam(0x8b8780));
    // Bollards along the front
    for (let z = -8; z <= 8; z += 2.2) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 12), this.M.darkSteel);
      b.position.set(x0 + 3.2, 0.45, z);
      this.props.add(b);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), this.M.darkSteel);
      cap.position.set(x0 + 3.2, 0.9, z);
      this.props.add(cap);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.103, 0.103, 0.05, 12), lam(0xc8c4b8));
      band.position.set(x0 + 3.2, 0.74, z);
      this.props.add(band);
    }
    this.buildMarket(x0);
    // The block across the road: brick, rows of windows, shopfronts at the bottom
    const facade = tex(cv(256, 256, (g) => {
      g.fillStyle = '#8c6a55';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '60,40,30' : '170,130,110'},0.25)`;
        g.fillRect(Math.random() * 256, Math.random() * 256, 6, 3);
      }
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          g.fillStyle = '#e8e2d6';
          g.fillRect(x * 64 + 14, y * 64 + 12, 36, 42);
          const sky = g.createLinearGradient(0, y * 64 + 14, 0, y * 64 + 54);
          sky.addColorStop(0, '#a9c3d8');
          sky.addColorStop(1, '#4e5e6c');
          g.fillStyle = sky;
          g.fillRect(x * 64 + 17, y * 64 + 15, 30, 36);
          g.fillStyle = '#e8e2d6';
          g.fillRect(x * 64 + 31, y * 64 + 15, 2, 36);
        }
    }), 1, 1);
    // One building after another the whole length of the street, each its own
    // height and brick (a window every 3.75 m along, 6.5 m of wall to four of
    // them up), and at both ends one across it, so there's no seeing past
    const wall = (len: number, h: number, tint: number, x: number, z: number, ry: number): void => {
      const w = Math.round(len / 15) || 1;
      const m = facade.clone();
      m.repeat.set(w, h / 13);
      m.needsUpdate = true;
      const front = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshLambertMaterial({ map: m, color: tint }));
      front.rotation.y = ry;
      front.position.set(x, h / 2, z);
      this.group.add(front);
      // The cornice along the top, and the side and roof behind it
      const deep = 14;
      const back = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      const side = lam(new THREE.Color(0x8c6a55).multiply(new THREE.Color(tint)).getHex());
      const bulk = this.box(len, h + 0.6, deep, x + back.x * (deep / 2 + 0.05), 0, z + back.z * (deep / 2 + 0.05), side, ry);
      bulk.name = 'block';
      this.box(len, 0.7, 0.7, x - back.x * 0.2, h - 0.2, z - back.z * 0.2, lam(0xcfc6b4), ry);
    };
    const run: [number, number, number, number][] = [
      // [from z, to z, height, brick]
      [-165, -112.5, 32.5, 0xd8c8b8], [-112.5, -67.5, 26, 0xffe6cc], [-67.5, -22.5, 39, 0xe8dcd0], [-22.5, 22.5, 29.25, 0xffffff],
      [22.5, 60, 35.75, 0xd6c2ae], [60, 112.5, 26, 0xffeedd], [112.5, 165, 39, 0xe0d0c4]
    ];
    for (const [a, b, h, tint] of run) wall(b - a, h, tint, x0 + 32, (a + b) / 2, -Math.PI / 2);
    for (const s of [-1, 1]) wall(75, 32.5, 0xd8c8b8, x0 + 16, s * 158, s > 0 ? Math.PI : 0);
    // Taller ones a street or two back, over the roofs
    for (const [z, w, h, c] of [[-128, 26, 62, 0x9a8f86], [-84, 18, 74, 0x8b8f96], [-41, 24, 58, 0xa39684], [6, 20, 66, 0x8f8a86], [47, 28, 56, 0x9a8f80], [92, 18, 78, 0x878d94], [131, 24, 60, 0xa0948a]] as const)
      this.box(20, h, w, x0 + 74, 0, z, lam(c));
    // Their shopfronts, all the way along, and the pavement in front
    for (let i = 0; i < 40; i++) this.place(shopfront((i + 10) % 20, 7.5), x0 + 31.6, 0, -150 + 3.75 + i * 7.5, -Math.PI / 2);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(4.4, LONG), pave);
    far.rotation.x = -Math.PI / 2;
    far.position.set(x0 + 30.2, -0.005, 0);
    this.group.add(far);
    this.box(0.3, 0.12, LONG, x0 + 27.95, -0.12, 0, lam(0x8b8780));
  }

  /**
   * The morning market on the pavement out front: two rows of stalls either
   * side of the way in from the doors, facing the glass, bunting strung along
   * and across; trees, lamps, benches and bins along the kerb; a news kiosk,
   * bikes in a rack; a zebra crossing, cars parked across the road.
   */
  private buildMarket(x0: number): void {
    const goods: Goods[] = ['fruit', 'flowers', 'bread', 'tea', 'spice', 'veg', 'fabric', 'fruit'];
    const zs = [-15, -11.8, -8.6, -5.4, 5.4, 8.6, 11.8, 15];
    zs.forEach((z, i) => {
      this.place(marketStall(goods[i], i + 1), x0 + 7.6, 0, z, -Math.PI / 2);
      this.street.stalls.push({ front: new THREE.Vector3(x0 + 5.85, 0, z), back: new THREE.Vector3(x0 + 7.95, 0, z) });
    });
    // Bunting along the awnings' fronts, across the way in, and out to the lamps
    const by = 2.36;
    for (const s of [-1, 1]) {
      this.props.add(bunting(new THREE.Vector3(x0 + 6.25, by, s * 3.95), new THREE.Vector3(x0 + 6.25, by, s * 16.4), 0.25, s > 0 ? 1 : 3));
      this.props.add(bunting(new THREE.Vector3(x0 + 6.25, by, s * 16.4), new THREE.Vector3(x0 + 13.4, 4.1, s * 16), 0.45, 2));
    }
    this.props.add(bunting(new THREE.Vector3(x0 + 6.25, by + 0.2, -3.95), new THREE.Vector3(x0 + 6.25, by + 0.2, 3.95), 0.4, 4));
    this.props.add(bunting(new THREE.Vector3(x0 + 13.4, 4.1, -16), new THREE.Vector3(x0 + 13.4, 4.1, 0), 0.6, 5));
    this.props.add(bunting(new THREE.Vector3(x0 + 13.4, 4.1, 0), new THREE.Vector3(x0 + 13.4, 4.1, 16), 0.6, 0));
    // A stack of crates and a sack trolley behind the row, the vans' business
    for (const z of [-17.6, 17.6]) {
      for (let k = 0; k < 3; k++) this.box(0.55, 0.32, 0.4, x0 + 8.2, k * 0.32, z + (k % 2) * 0.05, lam(k % 2 ? 0x9a744a : 0xa8804e), k * 0.1);
    }
    // Along the kerb: trees in grates, lamps, benches with bins beside them, a kiosk, the bikes
    for (const z of [-34, -22, -10, 10, 22, 34]) this.place(streetTree(Math.abs(z) + (z < 0 ? 1 : 0)), x0 + 12.6, 0, z, z * 0.3);
    for (const z of [-32, -16, 0, 16, 32]) this.place(streetLamp(), x0 + 13.4, 0, z, Math.PI / 2);
    for (const z of [-6, 6]) {
      this.place(bench(), x0 + 12.35, 0, z, -Math.PI / 2);
      this.street.seats.push({ at: new THREE.Vector3(x0 + 12.35, 0, z + (z < 0 ? 0.35 : -0.35)), yaw: Math.PI / 2 });
      this.place(streetBin(), x0 + 12.45, 0, z + (z < 0 ? -1.4 : 1.4));
    }
    this.place(newsKiosk(), x0 + 12.8, 0, -27, -Math.PI / 2);
    this.place(bikeRack(), x0 + 12.7, 0, 27.5, Math.PI / 2);
    // The crossing over to the shops: stripes, and a lit globe on a striped pole each side
    for (let x = x0 + 14.5; x < x0 + 27.6; x += 1.0) this.box(0.5, 0.006, 3, x, -0.118, 0, lam(0xeeeae0));
    for (const [x, z] of [[x0 + 13.6, -2], [x0 + 28.3, 2]]) {
      for (let k = 0; k < 6; k++) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 8), lam(k % 2 ? 0x1a1a1a : 0xeeeae0));
        band.position.set(x, 0.225 + k * 0.45, z);
        this.props.add(band);
      }
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), new THREE.MeshBasicMaterial({ color: 0xf0a030 }));
      globe.position.set(x, 2.9, z);
      this.props.add(globe);
    }
    // Parked across the road, and one this side, down past the stalls
    const parked: [number, number, number, number][] = [
      [x0 + 26.8, -36, 0x8a2a2a, Math.PI], [x0 + 26.8, -24, 0xe8e6df, Math.PI], [x0 + 26.8, 21, 0x2a3b5a, Math.PI],
      [x0 + 26.8, 33, 0x5a6a5a, Math.PI], [x0 + 15.2, -30, 0xd8a03a, 0], [x0 + 15.2, 26, 0x3a3d40, 0]
    ];
    for (const [x, z, c, ry] of parked) this.place(car(c), x, -0.12, z, ry);
  }

  // -------------------------------------------------------------------- back corridor

  private buildCorridor(): void {
    const M = this.M;
    const C = CORR;
    const cx = (C.x0 + C.x1) / 2;
    this.solid(C.x1 - C.x0, 0.3, CORR_Z * 2 + T, cx, -0.3, 0, M.lino, { surface: 'concrete' });
    this.solid(C.x1 - C.x0, 0.3, CORR_Z * 2 + T, cx, C.h, 0, new THREE.MeshLambertMaterial({ map: tex(ceilingTileCanvas(), 15, 1.7) }));
    this.wallX(C.x0, STAIR.doorX0, -CORR_Z, C.h, M.corrWall, 1);
    this.wallX(STAIR.doorX1, C.x1, -CORR_Z, C.h, M.corrWall, 1);
    this.solid(STAIR.doorX1 - STAIR.doorX0, C.h - 2.2, T, (STAIR.doorX0 + STAIR.doorX1) / 2, 2.2, -CORR_Z, M.corrWall, { collide: false });
    this.wallX(C.x0, C.x1, CORR_Z, C.h, M.corrWall, -1);
    // A dado rail along both walls
    // (the north one stops either side of the stair door)
    const dado = lam(0x9aa0a6);
    this.box(C.x1 - C.x0, 0.05, 0.03, cx, 0.95, CORR_Z - T / 2 - 0.015, dado);
    for (const [a, b] of [[C.x0, STAIR.doorX0 - 0.08], [STAIR.doorX1 + 0.08, C.x1]]) this.box(b - a, 0.05, 0.03, (a + b) / 2, 0.95, -(CORR_Z - T / 2 - 0.015), dado);
    // Ceiling panels, lit
    for (let x = C.x0 + 3; x < C.x1; x += 4) this.box(1.2, 0.02, 0.6, x, C.h - 0.02, 0, M.led);

    // Offices off it: doors in frames, a plaque beside each
    const doors: [number, number, string, string][] = [
      [70.5, -1, 'SECURITY', 'Staff only'],
      [67.0, 1, 'MEETING 1', ''],
      [56.5, -1, 'IT', 'Ext. 204'],
      [55.0, 1, 'MEETING 2', ''],
      [47.5, -1, 'STORE', ''],
      [46.5, 1, 'WC', '']
    ];
    for (const [x, side, label, sub] of doors) {
      const wz = side * (CORR_Z - T / 2);
      this.box(1.0, 2.15, 0.04, x, 0, wz - side * 0.025, M.door).userData.surface = 'wood';
      this.box(1.12, 0.07, 0.06, x, 2.15, wz - side * 0.03, M.doorFrame);
      for (const s of [-1, 1]) this.box(0.06, 2.15, 0.06, x + s * 0.53, 0, wz - side * 0.03, M.doorFrame);
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.04), M.steel);
      h.position.set(x + 0.35, 1.02, wz - side * 0.06);
      this.props.add(h);
      this.place(roomSign(label, sub), x - 0.85, 1.5, wz - side * 0.012, side < 0 ? 0 : Math.PI);
    }
    // Along the walls: art, an extinguisher, a noticeboard, a bench and a fountain
    this.place(wallArt('dunes'), 63.0, 1.65, -CORR_Z + T / 2 + 0.03, 0);
    this.place(wallArt('peaks'), 59.0, 1.65, CORR_Z - T / 2 - 0.03, Math.PI);
    this.place(wallArt('coast'), 54.0, 1.65, -CORR_Z + T / 2 + 0.03, 0);
    this.place(fireExtinguisher(), 62.2, 0, CORR_Z - T / 2, Math.PI);
    this.place(fireExtinguisher(), 45.2, 0, -CORR_Z + T / 2, 0);
    {
      const c = cv(384, 256, (g) => {
        g.fillStyle = '#9a6a3e';
        g.fillRect(0, 0, 384, 256);
        for (let i = 0; i < 500; i++) {
          g.fillStyle = `rgba(60,30,10,${Math.random() * 0.25})`;
          g.fillRect(Math.random() * 384, Math.random() * 256, 2, 2);
        }
        const notes: [number, number, number, number, string, string][] = [
          [16, 16, 120, 96, '#f4f2ec', 'FIRE SHUTTER\nCORRIDOR B\nreported x3'],
          [150, 24, 96, 70, '#f6e27a', 'CAR PARK\nLEVEL -1\nCLOSED FRI'],
          [262, 14, 104, 104, '#cfe6f6', 'BRIEFING\nMON 9:00\nALL FLOOR'],
          [40, 130, 130, 104, '#f4f2ec', 'HEADSETS\nsign out at\nsecurity'],
          [200, 136, 150, 96, '#f6c6c6', 'BADGES MUST\nBE WORN\nAT ALL TIMES']
        ];
        for (const [x, y, w, h, col, text] of notes) {
          g.save();
          g.translate(x + w / 2, y + h / 2);
          g.rotate((Math.random() - 0.5) * 0.1);
          g.fillStyle = col;
          g.fillRect(-w / 2, -h / 2, w, h);
          g.fillStyle = '#222';
          g.font = '14px Arial';
          text.split('\n').forEach((l, i) => g.fillText(l, -w / 2 + 8, -h / 2 + 24 + i * 18));
          g.fillStyle = '#c62828';
          g.beginPath();
          g.arc(0, -h / 2 + 6, 4, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      });
      this.place(wallBoard(c, 1.3, 0.85, { frame: 0x5a3a20 }), 68.6, 1.55, -CORR_Z + T / 2 + 0.01, 0);
    }
    // A bench by the meeting room
    this.box(1.6, 0.06, 0.42, 64.6, 0.44, CORR_Z - T / 2 - 0.24, lam(0x6b5440));
    for (const s of [-1, 1]) this.box(0.06, 0.44, 0.38, 64.6 + s * 0.72, 0, CORR_Z - T / 2 - 0.24, M.darkSteel);
    this.block(63.8, CORR_Z - 0.55, 65.4, CORR_Z, 0.5);
    this.place(waterCooler(), 58.4, 0, -CORR_Z + T / 2 + 0.28, 0);
    this.block(58.15, -CORR_Z, 58.65, -CORR_Z + 0.6, 1.4);

    // ---- The fire shutter, jammed at SHUTTER_Y
    const sx = 61;
    const slats = tex(cv(64, 256, (g) => {
      for (let y = 0; y < 256; y += 16) {
        const grd = g.createLinearGradient(0, y, 0, y + 16);
        grd.addColorStop(0, '#a9adb0');
        grd.addColorStop(0.5, '#cfd3d5');
        grd.addColorStop(1, '#7d8285');
        g.fillStyle = grd;
        g.fillRect(0, y, 64, 16);
      }
    }), 6, 2.2);
    this.group.add(this.shutter);
    // (by the way back out it's come the rest of the way down, all the way to the floor)
    const sy = this.aftermath ? 0 : SHUTTER_Y;
    const curtain = this.solid(0.06, C.h - sy - 0.3, CORR_Z * 2, sx, sy, 0, new THREE.MeshStandardMaterial({ map: slats, roughness: 0.45, metalness: 0.6 }), { surface: 'metal', into: this.shutter });
    curtain.userData.surface = 'metal';
    this.shutterCollider = this.colliders[this.colliders.length - 1];
    {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, CORR_Z * 2), M.darkSteel);
      bar.position.set(sx, sy + (this.aftermath ? 0.04 : 0), 0);
      this.shutter.add(bar);
      // A handle on each face of the bar, to get your fingers under
      if (this.aftermath) for (const f of [-1, 1]) for (const z of [-0.38, 0.38]) {
        // A D-handle: a round grip stood off the face of the bar on two lugs
        const g = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.15, 8), M.darkSteel);
        g.rotation.x = Math.PI / 2;
        g.position.set(sx + f * 0.115, 0.05, z);
        this.shutter.add(g);
        for (const dz of [-0.065, 0.065]) {
          const lug = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.022, 0.016), M.darkSteel);
          lug.position.set(sx + f * 0.085, 0.05, z + dz);
          this.shutter.add(lug);
        }
      }
    }
    this.box(0.4, 0.3, CORR_Z * 2, sx, C.h - 0.3, 0, lam(0x9a9ea2));
    for (const s of [-1, 1]) {
      this.box(0.14, C.h, 0.08, sx, 0, s * (CORR_Z - T / 2 - 0.04), M.darkSteel);
      // Hazard tape up the channels
      const tape = tex(cv(32, 128, (g) => {
        for (let i = -4; i < 12; i++) {
          g.fillStyle = i % 2 ? '#141414' : '#f2c414';
          g.beginPath();
          g.moveTo(0, i * 16);
          g.lineTo(32, i * 16 - 16);
          g.lineTo(32, i * 16);
          g.lineTo(0, i * 16 + 16);
          g.fill();
        }
      }), 1, 4);
      this.box(0.15, 1.2, 0.002, sx + 0.08, 0.05, s * (CORR_Z - T / 2 - 0.08), new THREE.MeshLambertMaterial({ map: tape }));
    }
    // The notice taped to it, at eye level as you come
    const note = cv(256, 330, (g) => {
      g.fillStyle = '#fbfaf6';
      g.fillRect(0, 0, 256, 330);
      g.fillStyle = '#b4281e';
      g.font = 'bold 30px Arial';
      g.fillText('OUT OF', 24, 60);
      g.fillText('ORDER', 24, 98);
      g.fillStyle = '#222';
      g.font = '17px Arial';
      ['Shutter jammed.', 'Do not force.', 'Facilities notified', '(again).', '', '— Building Mgmt'].forEach((l, i) => g.fillText(l, 24, 146 + i * 26));
      g.fillStyle = 'rgba(240,230,170,0.7)';
      g.fillRect(90, 0, 76, 16);
    });
    const nm = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.27), new THREE.MeshLambertMaterial({ map: tex(note) }));
    nm.rotation.y = Math.PI / 2;
    nm.position.set(sx + 0.035, 2.05, -0.35);
    this.shutter.add(nm);
    if (this.aftermath) {
      // And on his side of it, coming the other way
      const nw = nm.clone();
      nw.rotation.y = -Math.PI / 2;
      nw.position.set(sx - 0.035, 1.55, 0.3);
      this.shutter.add(nw);
    }
    // A stepladder folded against the wall beside it, a toolbox
    this.box(0.08, 1.7, 0.5, sx + 0.9, 0, CORR_Z - T / 2 - 0.12, lam(0xc8c9c4));

    // ---- The delivery: a pallet of boxed chairs right across the corridor
    // (by the way back out, somebody's finally dragged the boxes off it, up against the wall)
    if (this.aftermath) this.shovedDelivery();
    else this.delivery();
    // ---- The doors through to the call floor: glass, both standing open
    const ex = C.x0;
    this.wallZ(-CORR_Z, -1.2, ex, C.h, M.corrWall, 0);
    this.wallZ(1.2, CORR_Z, ex, C.h, M.corrWall, 0);
    this.solid(T, C.h - 2.3, 2.4, ex, 2.3, 0, M.corrWall, { collide: false });
    for (const s of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.28, 0.03), M.glass);
      leaf.position.set(ex + 0.62, 1.14, s * 1.24);
      this.group.add(leaf);
      this.box(1.18, 0.06, 0.05, ex + 0.62, 2.22, s * 1.24, M.darkSteel);
      this.box(1.18, 0.1, 0.05, ex + 0.62, 0, s * 1.24, M.darkSteel);
      this.box(0.05, 0.9, 0.04, ex + 1.0, 0.65, s * 1.2, M.steel);
    }
    const sign = cv(512, 96, (g) => {
      g.fillStyle = '#1b1f26';
      g.fillRect(0, 0, 512, 96);
      g.fillStyle = '#d8c48e';
      g.font = 'bold 44px Arial';
      g.fillText('CALL FLOOR  ·  1', 40, 64);
    });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.3), new THREE.MeshBasicMaterial({ map: tex(sign) }));
    sm.rotation.y = Math.PI / 2;
    sm.position.set(ex + T / 2 + 0.01, 2.6, 0);
    this.props.add(sm);
  }

  /** Later: the chairs' boxes pulled off the pallet and stacked along the south wall, the pallet on its edge. */
  private shovedDelivery(): void {
    const r = rng(23);
    const z = CORR_Z - T / 2 - 0.39;
    for (let i = 0; i < 4; i++) {
      const b = cardboardBox(1.1, 0.8, 0.74);
      this.place(b, 66.4 + (i % 2) * 1.16 + (r() - 0.5) * 0.06, i < 2 ? 0 : 0.8, z, (r() - 0.5) * 0.12);
    }
    this.block(65.8, z - 0.42, 68.1, z + 0.42, 1.6);
    // One of them opened: the chair inside half out of its wrapping
    this.place(cardboardBox(0.74, 0.5, 0.6), 64.9, 0, CORR_Z - T / 2 - 0.36, 0.3);
    this.block(64.5, CORR_Z - 0.75, 65.3, CORR_Z, 0.5);
  }

  private delivery(): void {
    const M = this.M;
    const px0 = 51.4;
    const px1 = 52.6;
    const pallet = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.025, 0.12), lam(0xb08a5a));
      slat.position.set(0, 0.13, -CORR_Z + 0.2 + i * 0.7);
      pallet.add(slat);
    }
    for (const z of [-1.3, 0, 1.3]) {
      const runner = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.11, 0.1), lam(0x9a7448));
      runner.position.set(0, 0.06, z);
      pallet.add(runner);
    }
    this.place(pallet, (px0 + px1) / 2, 0, 0);
    const r = rng(19);
    for (let i = 0; i < 4; i++) {
      const bw = 1.1;
      const bd = 0.74;
      const b = cardboardBox(bw, 0.8, bd);
      this.place(b, (px0 + px1) / 2 + (r() - 0.5) * 0.06, 0.145, -CORR_Z + 0.42 + i * 0.79, (r() - 0.5) * 0.06);
    }
    // Shrink wrap over the lot, and the delivery note on top
    const wrap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.82, CORR_Z * 2 - 0.25), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, transparent: true, opacity: 0.12, depthWrite: false }));
    wrap.position.set((px0 + px1) / 2, 0.55, 0);
    this.group.add(wrap);
    const dn = cv(128, 160, (g) => {
      g.fillStyle = '#f7f3e8';
      g.fillRect(0, 0, 128, 160);
      g.fillStyle = '#222';
      g.font = 'bold 14px Arial';
      g.fillText('DELIVERY', 10, 22);
      g.font = '11px Arial';
      ['8x TASK CHAIR', '(flat-pack)', 'FLOOR 1', 'Sign: ______', '', 'LEAVE AT', 'RECEPTION'].forEach((l, i) => g.fillText(l, 10, 46 + i * 15));
      g.strokeStyle = '#b4281e';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(8, 138);
      g.lineTo(104, 112);
      g.stroke();
    });
    const dm = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.25), new THREE.MeshLambertMaterial({ map: tex(dn) }));
    dm.rotation.x = -Math.PI / 2;
    dm.rotation.z = 0.3;
    dm.position.set((px0 + px1) / 2, 0.96, 0.3);
    this.props.add(dm);
    this.block(px0, -CORR_Z, px1, CORR_Z, 0.95);
    // The pallet truck it came on, still under the end of it
    {
      const g = new THREE.Group();
      const red = lam(0xb4281e);
      for (const s of [-1, 1]) {
        const fork = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.16), red);
        fork.position.set(0, 0.05, s * 0.26);
        g.add(fork);
      }
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.68), red);
      body.position.set(0.7, 0.2, 0);
      g.add(body);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8), this.M.black);
      handle.position.set(0.95, 0.7, 0);
      handle.rotation.z = 0.5;
      g.add(handle);
      this.place(g, (px0 + px1) / 2 - 0.15, 0, 0.6, 0);
    }
  }

  // -------------------------------------------------------------------- the fire stairs

  /**
   * Stair B: a painted-block well off the corridor's north side, one straight
   * flight up to the first floor. Its door off the corridor is a fire door,
   * shut (and on the way in, the delivery's parked right in front of it).
   */
  private buildStairs(): void {
    const M = this.M;
    const S = STAIR;
    const cx = (S.x0 + S.x1) / 2;
    const len = S.z0 - S.z1;
    const cz = (S.z0 + S.z1) / 2;
    const block = lam(0xc4c6c0);
    const green = lam(0x3d5a4a);
    const concrete = new THREE.MeshLambertMaterial({ map: tex(cv(128, 128, (g) => {
      g.fillStyle = '#8d8e8a';
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 900; i++) {
        const v = 110 + Math.random() * 60;
        g.fillStyle = `rgba(${v},${v},${v - 4},0.25)`;
        g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
      }
    }), 3, 6) });
    const nosing = lam(0xe2b52a);
    // Floor, ceiling, the three walls (the corridor's is the fourth)
    this.solid(S.x1 - S.x0 + T * 2, 0.3, len, cx, -0.3, cz, concrete);
    this.solid(S.x1 - S.x0 + T * 2, 0.3, len + T, cx, S.top, cz - T / 2, block);
    this.solid(T, S.top, len, S.x0 - T / 2, 0, cz, block);
    this.solid(T, S.top, len, S.x1 + T / 2, 0, cz, block);
    // The north wall, with the top door in it
    const tx0 = 50.2;
    const tx1 = 51.3;
    const nz = S.z1 - T / 2;
    this.solid(S.x1 - S.x0 + T * 2, S.rise, T, cx, 0, nz, block);
    this.solid(tx0 - S.x0 + T, S.top - S.rise, T, (S.x0 - T + tx0) / 2, S.rise, nz, block);
    this.solid(S.x1 + T - tx1, S.top - S.rise, T, (tx1 + S.x1 + T) / 2, S.rise, nz, block);
    this.solid(tx1 - tx0, S.top - S.rise - 2.2, T, (tx0 + tx1) / 2, S.rise + 2.2, nz, block, { collide: false });
    // A green band round the walls at hand height, the floor numbers painted big
    for (const [x, ry] of [[S.x0 + 0.005, Math.PI / 2], [S.x1 - 0.005, -Math.PI / 2]] as [number, number][]) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.12), green);
      band.position.set(x, 1.0, cz);
      band.rotation.y = ry;
      this.props.add(band);
    }
    const num = (text: string, sub: string): HTMLCanvasElement => cv(256, 256, (g) => {
      g.fillStyle = '#3d5a4a';
      g.font = 'bold 190px Arial';
      g.textAlign = 'center';
      g.fillText(text, 128, 190);
      g.font = 'bold 26px Arial';
      g.fillText(sub, 128, 240);
    });
    const n0 = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshLambertMaterial({ map: tex(num('G', 'STAIR B · GROUND')), transparent: true }));
    n0.position.set(S.x1 - 0.006, 1.7, -2.6);
    n0.rotation.y = -Math.PI / 2;
    this.props.add(n0);
    const n1 = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshLambertMaterial({ map: tex(num('1', 'GALLERY · ATRIUM')), transparent: true }));
    n1.position.set(S.x0 + 0.006, S.rise + 1.7, -8.8);
    n1.rotation.y = Math.PI / 2;
    this.props.add(n1);

    // The flight: sixteen risers, a yellow nosing on every tread
    const n = 16;
    const run = (S.foot - S.head) / n;
    const rise = S.rise / n;
    for (let i = 0; i < n; i++) {
      const z0 = S.foot - i * run;
      const h = (i + 1) * rise;
      this.box(S.x1 - S.x0 - 0.06, h, run, cx, 0, z0 - run / 2, concrete);
      this.box(S.x1 - S.x0 - 0.06, 0.012, 0.05, cx, h, z0 - 0.03, nosing);
    }
    // The top landing, its edge marked
    this.box(S.x1 - S.x0 - 0.06, S.rise, S.head - S.z1, cx, 0, (S.head + S.z1) / 2, concrete);
    this.box(S.x1 - S.x0 - 0.06, 0.012, 0.06, cx, S.rise, S.head - 0.03, nosing);
    // Handrails up both walls, on brackets
    const slope = Math.atan2(S.rise, S.foot - S.head);
    const railLen = Math.hypot(S.rise, S.foot - S.head) + 0.5;
    for (const x of [S.x0 + 0.07, S.x1 - 0.07]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, railLen, 8), M.steel);
      rail.rotation.x = Math.PI / 2 + slope;
      rail.position.set(x, 0.92 + S.rise / 2, (S.foot + S.head) / 2);
      this.props.add(rail);
      for (let k = 0.1; k < 1; k += 0.27) {
        const br = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.02), M.darkSteel);
        br.position.set(x + (x < cx ? -0.03 : 0.03), 0.92 + S.rise * k, S.foot - (S.foot - S.head) * k);
        this.props.add(br);
      }
    }
    // Bulkhead lamps on each landing, an extinguisher, the hose reel's cabinet, a fire point
    for (const [x, y, z] of [[S.x1 - 0.06, 2.5, -2.4], [S.x0 + 0.06, S.rise + 2.4, -8.6]] as [number, number, number][]) {
      this.box(0.1, 0.14, 0.32, x, y, z, M.ledCool);
      const l = new THREE.PointLight(0xe8f0ff, 3.5, 8, 1.5);
      l.position.set(x + (x < cx ? 0.4 : -0.4), y, z);
      this.group.add(l);
    }
    this.place(fireExtinguisher(), S.x0, 0, -2.2, Math.PI / 2);
    this.box(0.12, 0.7, 0.55, S.x1 - 0.06, S.rise + 0.9, -9.0, lam(0xb4281e));
    this.place(doorSign('FIRE POINT', 'Break glass · Call 999', 0.46, 0.16), S.x1 - 0.005, S.rise + 1.75, -9.0, -Math.PI / 2);
    // Exit signs: over the top door, and pointing up from the bottom
    const exitC = cv(256, 96, (g) => {
      g.fillStyle = '#12a250';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#fff';
      g.font = 'bold 50px Arial';
      g.fillText('EXIT', 112, 66);
      g.beginPath();
      g.moveTo(56, 18);
      g.lineTo(84, 52);
      g.lineTo(66, 52);
      g.lineTo(66, 80);
      g.lineTo(46, 80);
      g.lineTo(46, 52);
      g.lineTo(28, 52);
      g.closePath();
      g.fill();
    });
    const exitMat = new THREE.MeshBasicMaterial({ map: tex(exitC) });
    const e0 = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), exitMat);
    e0.position.set((tx0 + tx1) / 2, S.rise + 2.45, S.z1 + 0.01);
    this.props.add(e0);
    const e1 = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), exitMat);
    e1.position.set(cx, 2.6, S.foot + 0.2);
    e1.rotation.y = Math.PI;
    this.props.add(e1);

    // ---- The door off the corridor: a steel fire door, hinged at the west jamb, opening in
    const dx0 = S.doorX0;
    const dx1 = S.doorX1;
    const steel = std(0x7d8a86, 0.55, 0.35);
    const pivot = new THREE.Group();
    pivot.position.set(dx0 + 0.004, 0, -CORR_Z);
    this.group.add(pivot);
    const w = dx1 - dx0 - 0.008;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, 2.194, 0.05), steel);
    leaf.position.set(w / 2, 1.097, 0);
    leaf.userData.surface = 'metal';
    pivot.add(leaf);
    this.shootables.push(leaf);
    // Wired glass in a narrow panel, the pull handle, the push bar on the far side, the round blue sign
    const wired = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.6, 0.055), new THREE.MeshStandardMaterial({ color: 0xa8c0c8, roughness: 0.2, transparent: true, opacity: 0.55 }));
    wired.position.set(w - 0.24, 1.5, 0);
    pivot.add(wired);
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.32, 0.04), M.steel);
    pull.position.set(w - 0.12, 1.05, 0.06);
    pivot.add(pull);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.75, 0.05, 0.05), M.steel);
    bar.position.set(w / 2, 1.0, -0.06);
    pivot.add(bar);
    const keep = new THREE.Mesh(new THREE.CircleGeometry(0.1, 24), new THREE.MeshBasicMaterial({ map: tex(cv(128, 128, (g) => {
      g.fillStyle = '#1d4f9a';
      g.beginPath();
      g.arc(64, 64, 63, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 17px Arial';
      g.textAlign = 'center';
      ['FIRE DOOR', 'KEEP', 'SHUT'].forEach((t, i) => g.fillText(t, 64, 46 + i * 22));
    })) }));
    keep.position.set(w / 2 - 0.15, 1.55, 0.027);
    pivot.add(keep);
    // Frame, a closer arm, and the signs either side
    // (3 mm proud of the wall's cut faces all round, or the two fight over the same plane)
    this.box(dx1 - dx0 + 0.12, 0.073, T + 0.04, (dx0 + dx1) / 2, 2.197, -CORR_Z, M.doorFrame);
    for (const x of [dx0 - 0.0285, dx1 + 0.0285]) this.box(0.063, 2.2, T + 0.04, x, 0, -CORR_Z, M.doorFrame);
    // The stops: a lip round the frame on the corridor side that the leaf shuts against, so
    // there's no daylight down the edges of it (it swings away from them, into the stairwell)
    this.doorStops(dx0, dx1, 0, 2.2, -CORR_Z + 0.025, 1, steel);
    this.box(0.4, 0.05, 0.06, dx0 + 0.3, 2.1, -CORR_Z - 0.14, M.darkSteel);
    this.place(doorSign('STAIRS B', 'Fire exit · Keep clear', 0.6, 0.2), dx1 + 0.48, 1.55, -CORR_Z + T / 2 + 0.012, 0);
    {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), exitMat);
      s.position.set((dx0 + dx1) / 2, 2.42, -CORR_Z + T / 2 + 0.02);
      this.props.add(s);
    }
    const collider: Collider = { box: new THREE.Box3(new THREE.Vector3(dx0, 0, -CORR_Z - T / 2), new THREE.Vector3(dx1, 2.2, -CORR_Z + T / 2)) };
    this.colliders.push(collider);

    // ---- The door at the top: the same, opening out onto the gallery
    const topPivot = new THREE.Group();
    topPivot.position.set(tx0 + 0.004, S.rise, nz);
    this.group.add(topPivot);
    const tw = tx1 - tx0 - 0.008;
    const tl = new THREE.Mesh(new THREE.BoxGeometry(tw, 2.194, 0.05), steel);
    tl.position.set(tw / 2, 1.097, 0);
    topPivot.add(tl);
    const tb = bar.clone();
    tb.position.set(tw / 2, 1.0, 0.06);
    topPivot.add(tb);
    const tg = wired.clone();
    tg.position.set(tw - 0.24, 1.5, 0);
    topPivot.add(tg);
    this.box(tx1 - tx0 + 0.12, 0.073, T + 0.04, (tx0 + tx1) / 2, S.rise + 2.197, nz, M.doorFrame);
    for (const x of [tx0 - 0.0285, tx1 + 0.0285]) this.box(0.063, 2.2, T + 0.04, x, S.rise, nz, M.doorFrame);
    this.doorStops(tx0, tx1, S.rise, 2.2, nz + 0.025, 1, steel);
    // Daylight round the edge of it: the gallery's bright beyond
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(tx1 - tx0, 2.2), new THREE.MeshBasicMaterial({ color: 0xf2efe6 }));
    glow.position.set((tx0 + tx1) / 2, S.rise + 1.1, nz - T / 2 - 0.02);
    this.group.add(glow);

    this.stairs = {
      pivot,
      collider,
      door: new THREE.Vector3((dx0 + dx1) / 2, 0, -CORR_Z + 0.3),
      topPivot,
      top: new THREE.Vector3((tx0 + tx1) / 2, S.rise, S.z1 + 0.3),
      ground: (x: number, z: number): number | null => {
        if (x < S.x0 - 0.3 || x > S.x1 + 0.3 || z > S.z0 - 0.1) return null;
        if (z >= S.foot) return 0;
        if (z <= S.head) return S.rise;
        return ((S.foot - z) / (S.foot - S.head)) * S.rise;
      }
    };
  }

  // -------------------------------------------------------------------- the call floor

  private buildFloor(): void {
    const M = this.M;
    const F = FLOOR;
    const cx = (F.x0 + F.x1) / 2;
    this.solid(F.x1 - F.x0, 0.3, F.z1 - F.z0, cx, -0.3, 0, M.carpet, { surface: 'concrete' });
    this.solid(F.x1 - F.x0, 0.3, F.z1 - F.z0, cx, F.h, 0, M.ceiling);
    // East wall either side of the corridor; west wall either side of the door to the back office
    this.wallZ(F.z0, -CORR_Z, F.x1, F.h, M.wall, -1);
    this.wallZ(CORR_Z, F.z1, F.x1, F.h, M.wall, -1);
    this.solid(T, F.h - CORR.h, CORR_Z * 2, F.x1, CORR.h, 0, M.wall, { collide: false });
    // (the west wall is thin and set just east of the office building's own, so no face is shared)
    const wx = F.x0 + 0.15;
    this.solid(0.1, F.h, -0.9 - F.z0, wx, 0, (F.z0 - 0.9) / 2, M.wall);
    this.solid(0.1, F.h, F.z1 - 0.9, wx, 0, (F.z1 + 0.9) / 2, M.wall);
    this.solid(0.1, F.h - 2.2, 1.8, wx, 2.2, 0, M.wall, { collide: false });
    this.box(0.02, 0.1, -0.9 - F.z0, wx + 0.06, 0, (F.z0 - 0.9) / 2, M.skirting);
    this.box(0.02, 0.1, F.z1 - 0.9, wx + 0.06, 0, (F.z1 + 0.9) / 2, M.skirting);
    // A frame round that door
    this.box(0.08, 0.08, 1.96, wx + 0.06, 2.2, 0, M.doorFrame);
    for (const s of [-1, 1]) this.box(0.08, 2.2, 0.08, wx + 0.06, 0, s * 0.94, M.doorFrame);
    // North and south: the outside walls, windows the length of them
    this.wallX(F.x0, F.x1, F.z0, F.h, M.wall, 1);
    this.wallX(F.x0, F.x1, F.z1, F.h, M.wall, -1);
    for (const x of [20.4, 26.0, 35.4, 41.0]) this.place(blindWindow(2.2, 1.5), x, 1.0, F.z0 + T / 2 + 0.005, 0);
    for (const x of [20.4, 28.4, 33.8, 41.6]) this.place(blindWindow(2.2, 1.5), x, 1.0, F.z1 - T / 2 - 0.005, Math.PI);
    // Ceiling: the light panels in their grid
    for (let x = 16.5; x < F.x1; x += 3)
      for (const z of [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]) this.box(1.2, 0.02, 0.6, x, F.h - 0.02, z, M.led);
    // Columns
    for (const x of [22.2, 29.6, 37.0])
      for (const z of [-8.6, 8.6]) {
        this.solid(0.5, F.h, 0.5, x, 0, z, M.wall);
        this.box(0.52, 0.1, 0.52, x, 0, z, M.skirting);
      }

    // ---- The desks: four rows, in pods of three either side of a low screen
    const r = rng(41);
    const groups = [19.2, 25.9, 32.6, 39.3];
    // Who's in today: by desk (row, group, place). Lots of them; a few empties.
    const occupied = new Set<string>([
      'N0-0', 'N0-1', 'N0-2', 'N1-0', 'N1-2', 'N2-1', 'N2-2', 'N3-0',
      'F0-1', 'F1-0', 'F1-1', 'F2-0', 'F2-2', 'F3-1', 'F3-2',
      'S0-0', 'S0-2', 'S1-1', 'S1-2', 'S2-0', 'S3-1', 'S3-2',
      'T0-0', 'T1-2', 'T2-1', 'T3-0', 'T3-2'
    ]);
    const kinds: ScreenKind[] = ['dialer', 'script', 'queue', 'sheet', 'mail'];
    // rows: [id, divider z, side of the divider the desk is on (toward the aisle = +1)]
    const rows: [string, number, number][] = [
      ['N', -4.2, 1],
      ['F', -4.2, -1],
      ['S', 4.2, 1],
      ['T', 4.2, -1]
    ];
    for (const [id, divZ, toAisle] of rows) {
      // Which way the desk's user faces: toward the divider
      const aisleSign = divZ < 0 ? 1 : -1; // +z is toward the aisle on the north side
      const dir = toAisle * aisleSign; // +1: desk on the aisle side of the divider (z larger on north)
      const deskZ = divZ + dir * 0.42;
      // (close enough in to the desk to reach the keyboard)
      const userZ = divZ + dir * 1.2;
      // Facing -Z means yaw 0; the user faces the divider: from userZ toward divZ
      const userYaw = userZ > divZ ? 0 : Math.PI;
      const deskYaw = userYaw === 0 ? 0 : Math.PI; // the desk's +Z (its user side) toward the user
      groups.forEach((gx, gi) => {
        for (let k = 0; k < 3; k++) {
          const x = gx + (k - 1) * 1.42;
          const desk = officeDesk(1.4);
          this.place(desk, x, 0, deskZ, deskYaw);
          const key = `${id}${gi}-${k}`;
          const later = occupied.has(key);
          const occ = later || (!this.aftermath && EARLY.has(key));
          const pile = key === PAPER_DESK && !this.aftermath;
          // (his desk's things kept loose, each tagged with what it is)
          const rager = key === RAGER_DESK;
          const into = rager ? this.ragerGroup : this.props;
          // (the end of the desk the pile's on is kept clear for it)
          const right = pile ? new THREE.Group() : into;
          const tag = (o: THREE.Object3D, kind: string): void => {
            if (rager) o.userData.kind = kind;
          };
          if (rager) Object.assign(this.ragerDesk, { x0: x - 0.7, x1: x + 0.7, z0: deskZ - 0.375, z1: deskZ + 0.375 });
          const fwd = userYaw === 0 ? -1 : 1; // the user's facing, in z
          // On the desk (desk top at 0.745): two screens or one, keyboard, mouse, phone, odds and ends
          const sz = deskZ + fwd * 0.17;
          const screenYaw = userYaw === 0 ? 0 : Math.PI;
          const kind = kinds[Math.floor(r() * kinds.length)];
          if (later || r() < 0.5) {
            this.monitor(x - 0.18, 0.745, sz, screenYaw + 0.12, kind, Math.floor(r() * 3), undefined, undefined, into);
            if (r() < 0.6) this.monitor(x + 0.36, 0.745, sz + fwd * -0.04, screenYaw - 0.25, kinds[Math.floor(r() * kinds.length)], Math.floor(r() * 3), undefined, undefined, right);
          } else {
            this.monitor(x, 0.745, sz, screenYaw, 'sheet', 0, undefined, undefined, into);
          }
          // Keyboard square in front of the chair near the front edge, the mouse to the right of it
          const rs = userYaw === 0 ? 1 : -1;
          const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.14), M.black);
          kb.position.set(x - rs * 0.02, 0.755, deskZ - fwd * 0.22);
          into.add(kb);
          tag(kb, 'keyboard');
          const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.1), M.black);
          mouse.position.set(x + rs * 0.3, 0.757, deskZ - fwd * 0.2);
          into.add(mouse);
          tag(mouse, 'mouse');
          if (r() < 0.75) {
            const ph = deskPhone();
            this.place(ph, x - 0.55, 0.745, deskZ - fwd * 0.02, screenYaw + Math.PI + 0.4, into);
            tag(ph, 'phone');
            this.phones.push(new THREE.Vector3(x - 0.55, 0.8, deskZ));
          }
          if (!occ) {
            // An empty desk: the headset left on the keyboard, the chair pushed in
            const hs = headset();
            this.place(hs, x + 0.05, 0.77, deskZ - fwd * 0.1, r() * 3);
          }
          if (r() < 0.5) tag(this.place(paperStack(4 + Math.floor(r() * 5)), x + 0.5, 0.745, deskZ - fwd * 0.05, r() * 6, right), 'papers');
          if (r() < 0.45) tag(this.place(ecMug(r() < 0.5), x + 0.58, 0.745, deskZ - fwd * 0.22, r() * 6, right), 'mug');
          if (r() < 0.35) tag(this.place(penCup(), x - 0.6, 0.745, deskZ + fwd * 0.2, 0, into), 'pens');
          if (r() < 0.3) tag(this.place(flowerPot(r() < 0.5 ? 'bushy' : 'dying'), x + 0.58, 0.745, deskZ + fwd * 0.22, r() * 6, right), 'plant');
          if (r() < 0.6) this.place(pcTower(), x + 0.48, 0, deskZ + fwd * 0.05, screenYaw);
          if (r() < 0.25) tag(this.place(namePlate(['DESMOND', 'GARETH', 'ANIL', 'MEERA', 'JOE', 'TARIQ', 'NEHA', 'KIRAN'][Math.floor(r() * 8)]), x - 0.35, 0.745, deskZ - fwd * 0.3, screenYaw, into), 'plate');
          // The chair: pulled out where someone's sat in it, pushed in where not
          const chair = officeChair(0.46, lam([0x2b2f36, 0x33302c, 0x2a3340][Math.floor(r() * 3)]));
          const cz = occ ? userZ : deskZ + (userZ - deskZ) * 0.62;
          const askew = later ? 0 : (r() - 0.5) * 0.8;
          const cyaw = userYaw + (occ ? 0 : askew);
          this.place(chair, x, 0, cz, cyaw, occ ? this.group : this.props);
          if (occ) this.seats.push({ pos: new THREE.Vector3(x, 0, userZ), yaw: userYaw, kind: 'desk', chair });
          if (pile) {
            const fan = new THREE.Vector3(x + 1.42, 0, divZ - 0.6);
            this.paperDesk = { pile: new THREE.Vector3(x + 0.53, 0.745, deskZ + 0.1), fan, seat: this.seats[this.seats.length - 1] };
            this.block(fan.x - 0.22, fan.z - 0.22, fan.x + 0.22, fan.z + 0.22, 1.5);
          }
        }
      });
    }
    // The screens down the middle of each pod, with their pinned-up papers, and the colliders
    for (const divZ of [-4.2, 4.2])
      for (const gx of groups) {
        this.solid(4.3, 1.18, 0.06, gx, 0, divZ, M.screenFabric, { collide: false, surface: 'wood' });
        this.box(4.32, 0.03, 0.08, gx, 1.18, divZ, M.deskEdge);
        for (let i = 0; i < 5; i++) {
          const sn = stickyNotes(1 + Math.floor(r() * 3));
          this.place(sn, gx - 1.8 + i * 0.85 + r() * 0.3, 0.9 + r() * 0.18, divZ + (i % 2 ? 0.035 : -0.035), i % 2 ? 0 : Math.PI);
        }
        this.block(gx - 2.15, divZ - 0.85, gx + 2.15, divZ + 0.85, 1.2);
      }

    if (!this.aftermath) this.litter();

    // ---- Round the walls
    // The cooler and the kitchen corner, north wall
    this.place(waterCooler(), 30.2, 0, F.z0 + T / 2 + 0.3, 0);
    this.block(29.9, F.z0, 30.5, F.z0 + 0.6, 1.4);
    // The copier and a printer, south wall
    this.place(printer(), 35.5, 0, F.z1 - T / 2 - 0.5, 0);
    this.block(35.1, F.z1 - 0.95, 35.9, F.z1, 1.2);
    this.place(printer(), 17.4, 0, F.z0 + T / 2 + 0.5, Math.PI);
    this.block(17.0, F.z0, 17.8, F.z0 + 0.95, 1.2);
    // Filing along the walls
    for (const x of [18.5, 22.9, 23.6]) {
      this.place(fileCabinet(0.6, 1.3, 0.7, 3), x, 0, F.z0 + T / 2 + 0.38, 0);
      this.block(x - 0.3, F.z0, x + 0.3, F.z0 + 0.75, 1.3);
    }
    for (const x of [30.8, 31.5, 37.8, 38.5]) {
      this.place(fileCabinet(0.6, 1.3, 0.7, 3), x, 0, F.z1 - T / 2 - 0.38, Math.PI);
      this.block(x - 0.3, F.z1 - 0.75, x + 0.3, F.z1, 1.3);
    }
    for (const [x, z] of [[43.2, -9.2], [43.4, 9.3], [15.0, 9.2], [15.0, -9.2]] as const) {
      this.place(flowerPot('tall'), x, 0, z, x);
      this.block(x - 0.25, z - 0.25, x + 0.25, z + 0.25, 1.1);
    }
    this.place(trashCan(), 26.6, 0, F.z0 + T / 2 + 0.25);
    this.place(trashCan(), 36.6, 0, F.z1 - T / 2 - 0.25);

    // ---- The boards on the west wall, facing the floor as you come down it
    const stats = cv(640, 360, (g) => {
      g.fillStyle = '#0b1424';
      g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#e8a33a';
      g.font = 'bold 30px Arial';
      g.fillText('FLOOR 1  ·  LIVE', 26, 46);
      g.fillStyle = '#9fb0c8';
      g.font = '22px Arial';
      g.fillText('CALLS TODAY', 26, 104);
      g.fillText('CONVERTED', 26, 200);
      g.fillText('ON HOLD', 360, 104);
      g.fillText('AVG HANDLE', 360, 200);
      g.fillStyle = '#3aff7a';
      g.font = 'bold 58px Arial';
      g.fillText('214', 26, 160);
      g.fillText('31%', 26, 256);
      g.fillStyle = '#ffcf4a';
      g.fillText('7', 360, 160);
      g.fillStyle = '#3aff7a';
      g.fillText('6:42', 360, 256);
      for (let i = 0; i < 16; i++) {
        const h = 12 + ((i * 29) % 50);
        g.fillStyle = i === 15 ? '#e8a33a' : '#2f6f9e';
        g.fillRect(26 + i * 36, 340 - h, 26, h);
      }
    });
    this.place(wallBoard(stats, 1.9, 1.07, { frame: 0x111111, lit: true, depth: 0.05 }), wx + 0.07, 1.95, -4.2, Math.PI / 2);
    const board = cv(640, 360, (g) => {
      g.fillStyle = '#f4f5f2';
      g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#1d3f6e';
      g.fillRect(0, 0, 640, 56);
      g.fillStyle = '#fff';
      g.font = 'bold 32px Arial';
      g.textAlign = 'center';
      g.fillText('TOP CLOSERS — WEEK 49', 320, 40);
      g.textAlign = 'left';
      [['1.', 'RAVI', '198'], ['2.', 'PRIYA', '160'], ['3.', 'DESMOND', '142'], ['4.', 'MAHEER', '120'], ['5.', 'GARETH', '88']].forEach(([n, name, s], i) => {
        const y = 108 + i * 50;
        g.fillStyle = i === 0 ? '#b4281e' : '#1c2a3c';
        g.font = (i === 0 ? 'bold ' : '') + '30px Arial';
        g.fillText(n, 40, y);
        g.fillText(name, 90, y);
        g.fillText(s, 470, y);
      });
    });
    this.place(wallBoard(board, 1.9, 1.07, { frame: 0x111111, lit: true, depth: 0.05 }), wx + 0.07, 1.95, 4.2, Math.PI / 2);
    this.place(wallClock(0.24), wx + 0.07, 2.65, 0, Math.PI / 2);
    // Pictures and the floor's targets on the whiteboard
    this.place(wallArt('together'), 25.9, 1.7, F.z1 - T / 2 - 0.03, Math.PI);
    this.place(wallArt('dial'), 32.6, 1.7, F.z0 + T / 2 + 0.03, 0);
    const wb = cv(512, 300, (g) => {
      g.fillStyle = '#fbfbf9';
      g.fillRect(0, 0, 512, 300);
      g.fillStyle = '#1e5fb4';
      g.font = 'bold 30px "Comic Sans MS", cursive';
      g.fillText('THIS WEEK', 24, 46);
      g.font = '24px "Comic Sans MS", cursive';
      g.fillStyle = '#222';
      ['Mon — new terms (EVERYONE signs)', 'Tue — callback list B', 'Wed — refunds script v9', 'Thu — fire drill'].forEach((l, i) => g.fillText(l, 24, 100 + i * 44));
      g.strokeStyle = '#c62828';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(160, 92, 150, 22, 0, 0, Math.PI * 2);
      g.stroke();
    });
    this.place(wallBoard(wb, 1.6, 0.94, { frame: 0xb0b4b8 }), 38.2, 1.5, F.z0 + T / 2 + 0.01, 0);
    this.place(fireExtinguisher(), 43.6 - 0.3, 0, -2.4, -Math.PI / 2);
    // Coats on hooks by the door, and a rug under the cooler chat
    this.place(rug(2.4, 1.6, '#3b4a5a', '#283340'), 30.2, 0.003, -8.4);
    // The kitchenette end: a fridge-height cupboard and a coffee machine on the counter
    this.solid(2.4, 0.9, 0.6, 22.0 + 2.9, 0, F.z1 - T / 2 - 0.3, lam(0xe9e5dc), { surface: 'wood' });
    this.box(2.44, 0.04, 0.64, 24.9, 0.9, F.z1 - T / 2 - 0.3, M.counterTop);
    {
      const cm = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.36), M.black);
      body.position.y = 0.21;
      cm.add(body);
      const drip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.12), M.steel);
      drip.position.set(0, 0.03, 0.14);
      cm.add(drip);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.005), new THREE.MeshBasicMaterial({ color: 0x46b0ff }));
      panel.position.set(0, 0.34, 0.181);
      cm.add(panel);
      this.place(cm, 24.2, 0.94, F.z1 - T / 2 - 0.32, Math.PI);
      for (let i = 0; i < 4; i++) this.place(ecMug(i % 2 === 0), 25.0 + i * 0.16, 0.94, F.z1 - T / 2 - 0.2, i);
    }
  }

  /** How the floor's carpet and desks look by half past nine: lists dropped, balled up, piled anywhere there's room. */
  private litter(): void {
    const r = rng(977);
    const paper = [lam(0xf4f2ea), lam(0xe9e6da), lam(0xf3e9b8)];
    // (kept off the way down the middle, and from where the pile's sheets come down)
    for (let i = 0; i < 90; i++) {
      const x = 15.5 + r() * 27.5;
      const z = (r() < 0.5 ? -1 : 1) * (r() < 0.45 ? 1.5 + r() * 1.7 : 5.6 + r() * 2.6);
      if (x > 33.4 && x < 36.2 && z < -1 && z > -3.4) continue;
      if (r() < 0.72) this.box(0.21, 0.0015, 0.29, x, 0.001 + i * 0.00012, z, paper[Math.floor(r() * 3)], r() * 6);
      else {
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.03 + r() * 0.012, 1), paper[Math.floor(r() * 2)]);
        b.position.set(x, 0.03, z);
        b.rotation.set(r() * 6, r() * 6, 0);
        b.scale.set(1, 0.85, 1.1);
        this.props.add(b);
      }
    }
    // Boxes of more of them, one with its lid off
    for (const [x, z, ry] of [[28.6, -4.5, 0.2], [29.0, 4.6, -0.3], [29.35, 5.2, 0.5], [22.75, 5.0, 0.1], [42.6, -5.2, 0.4]]) {
      this.place(cardboardBox(0.42, 0.3, 0.34), x, 0, z, ry);
      this.block(x - 0.26, z - 0.26, x + 0.26, z + 0.26, 0.35);
      this.place(paperStack(9, 0.05), x, 0.302, z, ry);
    }
    // And piles of them stood on the floor at the ends of the desks, going over a bit
    const edge = lam(0xe2ddce);
    for (const [x, z, h] of [[21.6, -4.35, 0.5], [30.15, -4.05, 0.62], [21.65, 4.5, 0.36], [36.95, 4.1, 0.55], [23.55, -3.9, 0.3], [41.75, 4.4, 0.48]]) {
      for (let y = 0; y < h; y += 0.05) this.box(0.215, 0.05, 0.28, x + 0.02 * Math.sin(y * 9 + x), y, z + 0.018 * Math.cos(y * 7 + x), r() < 0.4 ? paper[0] : edge, (r() - 0.5) * 0.16);
      this.block(x - 0.16, z - 0.18, x + 0.16, z + 0.18, h);
    }
  }

  // -------------------------------------------------------------------- lights

  private buildLights(): void {
    const g = this.group;
    // Daylight through the front, and a fill everywhere
    // (this morning's comes through a sandstorm)
    const storm = !this.aftermath;
    g.add(new THREE.HemisphereLight(storm ? 0xeddcc2 : 0xdfe8f2, 0x4a4238, 0.75));
    const sun = new THREE.DirectionalLight(storm ? 0xffd093 : 0xfff1d8, storm ? 0.85 : 1.1);
    sun.position.set(140, 40, -30);
    sun.target.position.set(80, 0, 0);
    g.add(sun, sun.target);
    const lamp = (x: number, y: number, z: number, i: number, d: number, c = 0xfff4e2): void => {
      const l = new THREE.PointLight(c, i, d, 1.5);
      l.position.set(x, y, z);
      g.add(l);
    };
    // Lobby
    lamp(86, 5.2, 0, 14, 18, 0xf4f7ff);
    lamp(86, 4.4, -7.2, 10, 10, 0xffe2b8);
    // (a soft one over the front desk, on the two behind it)
    lamp(86, 2.5, -4.9, 3.2, 6, 0xffeedd);
    lamp(79, 5.0, 6.5, 8, 12);
    lamp(91, 4.6, 6, 8, 11);
    lamp(78, 3.6, -3, 6, 8);
    // Corridor
    for (const x of [70, 63, 56, 49]) lamp(x, 2.7, 0, 6, 9);
    // Call floor
    for (const x of [18, 25, 32, 39])
      for (const z of [-5, 5]) lamp(x, 2.9, z, 7, 11);
    lamp(28, 2.9, 0, 6, 10);
  }
}
