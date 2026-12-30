import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeStatic } from './mergeStatic';
import { BreakableGlass } from './BreakableGlass';
import { fixedBlinds, LiftingBlinds, type BlindOpts } from './Blinds';
import { FlickeringLight } from './FlickeringLight';
import { marbleCanvas } from './PrologueBuilder';
import type { Collider } from './OfficeLevelBuilder';
import { WaterLeak } from '../fx/WaterLeak';
import { wallBoard, wallClock, coatStand, fireExtinguisher } from './Dressing';
import {
  officeChair, trashCan, scatteredPaper, rubblePile, fireAlarm, fileCabinet, officeDesk, roomSign, wallArt, flowerPot,
  deskMonitor, deskPhone, pcTower, sodaCan, book, spilledCoffee, paperStack, printer, vent, waterCooler, chipsBox
} from './OfficeProps';
import { cardboardBox, janitorCart, mopBucket, wetFloorSign, cleanerJug, shelfUnit, shelfTops, broom, rollPack, binderShelf, whiteboardStand, poster, headset, stickyNotes, warnPlate } from './Level13Props';
import { pipeRoute, pipeHanger, duct, cable, electricalBox } from './MechanicalProps';
import { doorLeaf, mug, taskChair, sideboard } from './WorkstationProps';

/**
 * The way in to level two: the back corridors between the lift lobby and the
 * call floor, in the head office's white stone tile, after Calamity Company
 * have been through them.
 *
 *   A   west to east from the fire doors, the split pipe half way along it
 *   B   north off the end of A, the lights failing, the store cupboard
 *   C   east again, blood on the tiles, to the door of the call floor
 *
 * Rooms with blinded windows look on to all three, and the staff who didn't
 * get out are in them in the dark, with the chairs piled against the doors.
 *
 * Everything's in one group west of the call floor (x < −18.4) so the scene
 * can stop drawing it once he's through.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
type Axis = 'x' | 'z';

/** Clear height, and how far the walls go on up behind the ceiling tiles. */
const H = 2.75;
const PLENUM = 0.62;
const T = 0.15;
const TILE = 0.6;

export const HALL = {
  A: { x0: -55, x1: -33.6, z0: 14, z1: 16.4 },
  B: { x0: -36, x1: -33.6, z0: -1.1, z1: 14 },
  C: { x0: -33.6, x1: -18.41, z0: -1.1, z1: 1.3 }
};
/** The store cupboard's door, in B's west wall. */
export const STORE = { z0: 3.05, z1: 4.0, x: -36 };

/** Somebody in one of the rooms (or the hallway): what they're at, and where. */
export interface StaffSpot {
  job: 'peek' | 'brace' | 'under' | 'shush' | 'huddle' | 'phone' | 'dive' | 'wounded' | 'pace';
  pos: THREE.Vector3;
  yaw: number;
  /** What they're watching the hallway through, if anything: the middle of their window, on the hallway's side. */
  window?: THREE.Vector3;
}

export interface HallwayData {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  flickering: FlickeringLight[];
  leaks: WaterLeak[];
  spawn: THREE.Vector3;
  spawnYaw: number;
  staff: StaffSpot[];
  /** The blinds somebody's looking out under: he works them by their cord. */
  peekBlinds: LiftingBlinds;
  /** The rooms' lights, such as they are. */
  rooms: RoomLight[];
  /** The store cupboard's door: turn it about y to swing it out into the hall. */
  storeDoor: THREE.Group;
  storeCollider: Collider;
  /** Cable ends that spit. */
  sparks: THREE.Vector3[];
  /** The shadow going back and forth behind the lit blinds (moves along x between these). */
  shadow: { mesh: THREE.Mesh; x0: number; x1: number };
  /** The one room with its light on: the glow behind its blinds, what of it comes through the slats, and its window. */
  glow: THREE.MeshBasicMaterial;
  glowSlats: THREE.MeshLambertMaterial;
  glowAt: THREE.Vector3;
  /** A light hanging by one end. */
  swing: THREE.Object3D;
}

/**
 * A room off the hallway and how dark it is. The dark is real enough to look
 * into: sheets of it one behind another from the window back, so whoever's at
 * the glass can be made out and whoever's at the back can hardly be. `shade`
 * is what they're all drawn with: thin it and the light's on in there.
 */
export interface RoomLight {
  /** Off for good; or a tube that keeps trying. */
  kind: 'dark' | 'failing';
  window: THREE.Vector3;
  shade: THREE.MeshBasicMaterial;
  /** How thick each sheet of it is with the light off, and on. */
  off: number;
  on: number;
  lamp: THREE.PointLight;
  lampOff: number;
  lampOn: number;
  /** The tube in its fitting, if it's one that comes on. */
  tube: THREE.MeshBasicMaterial | null;
  /** 0 off .. 1 on, as of now. The scene keeps this. */
  k: number;
}

interface Opening {
  a0: number;
  a1: number;
  /** Bottom and top; a door's bottom is 0. */
  y0: number;
  y1: number;
}

// ---------------------------------------------------------------- textures

function cv(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}
function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Four metres of corridor wall, floor to ceiling: cream over grey-green, scuffed at trolley height, grubby at the foot. */
function wallCanvas(): HTMLCanvasElement {
  const r = rng(19);
  return cv(1024, 704, (g) => {
    const y = (m: number): number => 704 - (m / H) * 704;
    g.fillStyle = '#d3d1c4';
    g.fillRect(0, 0, 1024, 704);
    g.fillStyle = '#8b9a94';
    g.fillRect(0, y(1.0), 1024, 704);
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,245' : '40,44,40'},${r() * 0.055})`;
      g.fillRect(r() * 1024, r() * 704, 2 + r() * 3, 2 + r() * 3);
    }
    // Soft old damp, and the runs it has left
    for (let i = 0; i < 7; i++) {
      const x = r() * 1024;
      const w = 8 + r() * 34;
      const len = 90 + r() * 300;
      const grd = g.createLinearGradient(0, 0, 0, len);
      grd.addColorStop(0, `rgba(120,98,58,${0.14 + r() * 0.12})`);
      grd.addColorStop(1, 'rgba(120,98,58,0)');
      g.fillStyle = grd;
      g.fillRect(x, 0, w, len);
    }
    // Trolleys, chairs and heels
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(28,30,28,${0.08 + r() * 0.2})`;
      g.lineWidth = 0.8 + r() * 2.2;
      const x = r() * 1024;
      const yy = y(0.12 + r() * 0.75);
      g.beginPath();
      g.moveTo(x, yy);
      g.lineTo(x + 14 + r() * 70, yy + (r() - 0.5) * 8);
      g.stroke();
    }
    for (let i = 0; i < 14; i++) {
      // Paint gone to the plaster
      g.fillStyle = `rgba(226,222,208,${0.5 + r() * 0.3})`;
      g.beginPath();
      g.ellipse(r() * 1024, y(0.2 + r() * 0.8), 2 + r() * 7, 2 + r() * 4, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    const foot = g.createLinearGradient(0, y(0.45), 0, 704);
    foot.addColorStop(0, 'rgba(30,28,22,0)');
    foot.addColorStop(1, 'rgba(30,28,22,0.42)');
    g.fillStyle = foot;
    g.fillRect(0, y(0.45), 1024, 704);
  });
}

/** One 60 cm mineral-fibre tile. `stain`: brown rings where it's been wet. */
function tileCanvas(stain: boolean): HTMLCanvasElement {
  const r = rng(stain ? 31 : 5);
  return cv(128, 128, (g) => {
    g.fillStyle = stain ? '#b9b19a' : '#c9cbc4';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 420; i++) {
      g.fillStyle = `rgba(90,92,88,${0.15 + r() * 0.4})`;
      g.fillRect(r() * 128, r() * 128, 1 + r() * 1.6, 1 + r());
    }
    if (stain) {
      for (let k = 0; k < 4; k++) {
        const x = 40 + r() * 48;
        const y = 40 + r() * 48;
        const R = 20 + r() * 34;
        const grd = g.createRadialGradient(x, y, R * 0.3, x, y, R);
        grd.addColorStop(0, 'rgba(110,74,30,0.28)');
        grd.addColorStop(0.86, 'rgba(96,60,22,0.42)');
        grd.addColorStop(0.93, 'rgba(74,44,14,0.6)');
        grd.addColorStop(1, 'rgba(110,74,30,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 128, 128);
      }
    }
    g.strokeStyle = 'rgba(70,72,70,0.6)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 128, 128);
  });
}

const decalMats = new Map<string, THREE.MeshLambertMaterial>();
type Decal = 'dirt' | 'steps' | 'drag' | 'hand' | 'spray' | 'damp' | 'crack' | 'hole' | 'wetrun' | 'smear' | 'shut' | 'help';
function decalMat(kind: Decal): THREE.MeshLambertMaterial {
  let m = decalMats.get(kind);
  if (m) return m;
  const r = rng(kind.length * 97 + kind.charCodeAt(0));
  const c = cv(256, 256, (g) => {
    if (kind === 'dirt') {
      for (let i = 0; i < 60; i++) {
        const x = 128 + (r() - 0.5) * 190;
        const y = 128 + (r() - 0.5) * 190;
        const R = 8 + r() * 40;
        const grd = g.createRadialGradient(x, y, 0, x, y, R);
        grd.addColorStop(0, `rgba(52,46,36,${0.08 + r() * 0.12})`);
        grd.addColorStop(1, 'rgba(52,46,36,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 256, 256);
      }
      for (let i = 0; i < 160; i++) {
        g.fillStyle = `rgba(30,26,20,${0.3 + r() * 0.5})`;
        g.fillRect(30 + r() * 196, 30 + r() * 196, 1 + r() * 2.5, 1 + r() * 2);
      }
    } else if (kind === 'steps') {
      // Boots, wet and then drying, off up the hallway
      for (let i = 0; i < 6; i++) {
        const s = i % 2 ? 1 : -1;
        g.fillStyle = `rgba(48,42,34,${0.5 - i * 0.055})`;
        g.save();
        g.translate(128 + s * 24, 236 - i * 40);
        g.rotate(s * 0.12);
        g.beginPath();
        g.ellipse(0, -7, 8, 13, 0, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.ellipse(0, 13, 6.5, 7, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    } else if (kind === 'drag') {
      // Somebody pulled along the floor by the arms
      for (let i = 0; i < 46; i++) {
        g.strokeStyle = `rgba(${96 + r() * 30},6,6,${0.18 + r() * 0.35})`;
        g.lineWidth = 2 + r() * 12;
        g.lineCap = 'round';
        const x = 96 + r() * 64;
        g.beginPath();
        g.moveTo(x, 6 + r() * 40);
        g.bezierCurveTo(x + (r() - 0.5) * 30, 90, x + (r() - 0.5) * 30, 170, x + (r() - 0.5) * 24, 200 + r() * 50);
        g.stroke();
      }
    } else if (kind === 'hand' || kind === 'smear') {
      const palm = (x: number, y: number, k: number): void => {
        g.fillStyle = `rgba(112,8,8,${k})`;
        g.beginPath();
        g.ellipse(x, y, 25, 28, 0, 0, Math.PI * 2);
        g.fill();
        for (let f = 0; f < 4; f++) {
          g.save();
          g.translate(x - 24 + f * 16, y - 22);
          g.rotate((f - 1.5) * 0.13);
          g.beginPath();
          g.ellipse(0, -26 - (f === 1 || f === 2 ? 7 : 0), 6.5, 23, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
        g.save();
        g.translate(x + 28, y + 4);
        g.rotate(0.9);
        g.beginPath();
        g.ellipse(0, -16, 7, 20, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      };
      palm(120, 92, 0.86);
      const n = kind === 'smear' ? 16 : 5;
      for (let i = 0; i < n; i++) {
        const x = 92 + r() * 56;
        g.fillStyle = `rgba(112,8,8,${0.25 + r() * 0.4})`;
        g.fillRect(x, 108, 2 + r() * (kind === 'smear' ? 9 : 2.5), 30 + r() * 106);
      }
    } else if (kind === 'spray') {
      for (let i = 0; i < 150; i++) {
        const a = -0.6 + r() * 1.2;
        const d = r() * r() * 170;
        g.fillStyle = `rgba(${96 + r() * 34},6,6,${0.55 + r() * 0.4})`;
        g.beginPath();
        g.ellipse(50 + Math.cos(a) * d, 128 + Math.sin(a) * d, 1 + r() * 6 * (1 - d / 220), 1 + r() * 4, a, 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 6; i++) {
        g.fillStyle = 'rgba(100,6,6,0.6)';
        g.fillRect(50 + r() * 60, 128, 2 + r() * 2, 30 + r() * 80);
      }
    } else if (kind === 'damp') {
      for (let k = 0; k < 6; k++) {
        const x = 60 + r() * 136;
        const R = 40 + r() * 50;
        const grd = g.createRadialGradient(x, 70 + r() * 60, 6, x, 90, R);
        grd.addColorStop(0, 'rgba(122,98,58,0.24)');
        grd.addColorStop(0.85, 'rgba(112,86,46,0.2)');
        grd.addColorStop(1, 'rgba(112,86,46,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 256, 256);
      }
    } else if (kind === 'wetrun') {
      for (let i = 0; i < 26; i++) {
        const x = 20 + r() * 216;
        const w = 2 + r() * 13;
        const len = 110 + r() * 146;
        const grd = g.createLinearGradient(0, 0, 0, len);
        grd.addColorStop(0, `rgba(92,82,58,${0.16 + r() * 0.16})`);
        grd.addColorStop(1, 'rgba(92,82,58,0)');
        g.fillStyle = grd;
        g.fillRect(x, 0, w, len);
      }
    } else if (kind === 'crack') {
      const go = (x: number, y: number, a: number, w: number, n: number): void => {
        g.strokeStyle = 'rgba(38,34,28,0.75)';
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);
        for (let i = 0; i < n; i++) {
          a += (r() - 0.5) * 0.9;
          x += Math.cos(a) * 14;
          y += Math.sin(a) * 14;
          g.lineTo(x, y);
          if (w > 1 && r() < 0.22) {
            g.stroke();
            go(x, y, a + (r() - 0.5) * 2, w * 0.55, 6);
            g.strokeStyle = 'rgba(38,34,28,0.75)';
            g.lineWidth = w;
            g.beginPath();
            g.moveTo(x, y);
          }
        }
        g.stroke();
      };
      go(20, 40, 0.7, 2.6, 17);
    } else if (kind === 'hole') {
      const grd = g.createRadialGradient(128, 128, 14, 128, 128, 70);
      grd.addColorStop(0, 'rgba(12,10,8,1)');
      grd.addColorStop(0.24, 'rgba(18,16,12,1)');
      grd.addColorStop(0.3, 'rgba(206,200,186,0.95)');
      grd.addColorStop(0.62, 'rgba(190,184,170,0.75)');
      grd.addColorStop(1, 'rgba(190,184,170,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
    } else {
      // A sheet of paper, felt pen
      g.fillStyle = '#f1efe6';
      g.fillRect(28, 8, 200, 240);
      g.fillStyle = 'rgba(232,222,160,0.8)';
      g.fillRect(98, 0, 60, 20);
      g.fillStyle = '#17181c';
      g.textAlign = 'center';
      g.font = 'bold 40px "Comic Sans MS", "Segoe Print", cursive';
      const lines = kind === 'shut' ? ['NOBODY', 'IS IN', 'HERE'] : ['3 OF US', 'IN HERE', 'PLS HELP'];
      lines.forEach((l, i) => g.fillText(l, 128, 84 + i * 52));
    }
  });
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  m = new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  decalMats.set(kind, m);
  return m;
}

/** Across one slat: a lit front edge, falling into the shadow of the one above. */
function slatCanvas(): HTMLCanvasElement {
  return cv(8, 64, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 64);
    grd.addColorStop(0, '#6d6d66');
    grd.addColorStop(0.35, '#b9b9ae');
    grd.addColorStop(0.8, '#ffffff');
    grd.addColorStop(1, '#8f8f86');
    g.fillStyle = grd;
    g.fillRect(0, 0, 8, 64);
  });
}

// ------------------------------------------------------------------ builder

export class OfficeHallwayBuilder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private flickering: FlickeringLight[] = [];
  private leaks: WaterLeak[] = [];
  private sparks: THREE.Vector3[] = [];
  private staff: StaffSpot[] = [];
  /** Left out of the fold: the scene moves them, or they're already one mesh. */
  private live = new Set<THREE.Object3D>();
  private peekBlinds!: LiftingBlinds;
  private rooms: RoomLight[] = [];
  private glowAt = V(0, 0, 0);
  private storeDoor!: THREE.Group;
  private storeCollider!: Collider;
  private shadow!: HallwayData['shadow'];
  private glow!: THREE.MeshBasicMaterial;
  private swing!: THREE.Object3D;
  private r = rng(4021);

  private M = {
    wall: new THREE.MeshLambertMaterial({ map: tex(wallCanvas()) }),
    floor: new THREE.MeshStandardMaterial({ map: tex(marbleCanvas()), color: 0xdcd9d0, roughness: 0.3 }),
    tile: new THREE.MeshLambertMaterial({ map: tex(tileCanvas(false)) }),
    stained: new THREE.MeshLambertMaterial({ map: tex(tileCanvas(true)) }),
    grid: new THREE.MeshLambertMaterial({ color: 0xa9aca8 }),
    skirt: new THREE.MeshLambertMaterial({ color: 0x4a4f50 }),
    dado: new THREE.MeshLambertMaterial({ color: 0x6d4f36 }),
    frame: new THREE.MeshLambertMaterial({ color: 0x3e4347 }),
    alu: new THREE.MeshLambertMaterial({ color: 0x8c9296 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.35, metalness: 0.7 }),
    dark: new THREE.MeshLambertMaterial({ color: 0x23272a }),
    plenum: new THREE.MeshLambertMaterial({ color: 0x17191a }),
    roomWall: new THREE.MeshLambertMaterial({ color: 0x5a5d58 }),
    roomFloor: new THREE.MeshLambertMaterial({ color: 0x23282e }),
    slat: new THREE.MeshLambertMaterial({ color: 0xd8d8cc, map: tex(slatCanvas()), side: THREE.DoubleSide }),
    slatLit: new THREE.MeshLambertMaterial({ color: 0xd8d8cc, map: tex(slatCanvas()), side: THREE.DoubleSide, emissive: 0x6a4a22 }),
    lit: new THREE.MeshStandardMaterial({ color: 0xdfe6e6, emissive: 0xf0f6ff, emissiveIntensity: 1.25 }),
    dead: new THREE.MeshLambertMaterial({ color: 0x8d9290 }),
    wood: new THREE.MeshLambertMaterial({ color: 0x7a6146 }),
    paper: new THREE.MeshLambertMaterial({ color: 0xe4e1d6 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc79a3a, roughness: 0.35, metalness: 0.85 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xbfe3ea, roughness: 0.1, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
  };

  build(): HallwayData {
    this.buildFloors();
    this.buildCeilings();
    this.buildWalls();
    this.buildRooms();
    this.buildStore();
    this.dressA();
    this.dressB();
    this.dressC();
    this.fold();
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      occluders: this.occluders,
      glassPanes: this.glassPanes,
      flickering: this.flickering,
      leaks: this.leaks,
      spawn: V(-53.6, 0, 15.2),
      spawnYaw: -Math.PI / 2,
      staff: this.staff,
      peekBlinds: this.peekBlinds,
      rooms: this.rooms,
      storeDoor: this.storeDoor,
      storeCollider: this.storeCollider,
      sparks: this.sparks,
      shadow: this.shadow,
      glow: this.glow,
      glowSlats: this.M.slatLit,
      glowAt: this.glowAt,
      swing: this.swing
    };
  }

  // --------------------------------------------------------------- helpers

  /** A box in world space whose texture runs in metres (`su` across, `sv` up), so walls of any size match up. `y` is its base. */
  private solid(
    w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material,
    o: { uv?: [number, number]; collide?: boolean; occlude?: boolean; surface?: string } = {}
  ): THREE.Mesh {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(x, y + h / 2, z);
    if (o.uv) {
      const p = geo.attributes.position as THREE.BufferAttribute;
      const n = geo.attributes.normal as THREE.BufferAttribute;
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const a = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
        const b = Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) : p.getY(i);
        uv.setXY(i, a / o.uv[0], b / o.uv[1]);
      }
    }
    const m = new THREE.Mesh(geo, mat);
    m.userData.surface = o.surface ?? 'concrete';
    this.group.add(m);
    this.shootables.push(m);
    if (o.occlude) this.occluders.push(m);
    if (o.collide !== false) this.block(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
    return m;
  }

  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c: Collider = { box: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)) };
    this.colliders.push(c);
    return c;
  }

  /** Trim: a box nothing collides with. `y` is its base. */
  private box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = this.group): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    parent.add(m);
    return m;
  }

  /** Stand a prop somewhere; `size` (w, h, d as it stands, before the yaw) to make it solid and shootable. */
  private put(o: THREE.Object3D, x: number, y: number, z: number, yaw = 0, size?: [number, number, number]): THREE.Object3D {
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    this.group.add(o);
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh && !((c as THREE.Mesh).material as THREE.Material).transparent) this.shootables.push(c);
    });
    if (size) {
      const s = Math.abs(Math.sin(yaw));
      const c = Math.abs(Math.cos(yaw));
      const hw = (size[0] * c + size[2] * s) / 2;
      const hd = (size[0] * s + size[2] * c) / 2;
      this.block(x - hw, y, z - hd, x + hw, y + size[1], z + hd);
    }
    return o;
  }

  /** The same, tumbled: any rotation, no collider. */
  private toss(o: THREE.Object3D, x: number, y: number, z: number, rx: number, ry: number, rz: number): THREE.Object3D {
    this.put(o, x, y, z);
    o.rotation.set(rx, ry, rz);
    return o;
  }

  /** A mark on a surface: `face` is the way the surface looks. */
  private mark(kind: Decal, w: number, h: number, x: number, y: number, z: number, face: 'up' | 'n' | 's' | 'e' | 'w', turn = 0): void {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), decalMat(kind));
    m.position.set(x, y, z);
    if (face === 'up') m.rotation.set(-Math.PI / 2, 0, turn);
    else m.rotation.set(0, { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }[face], turn, 'YXZ');
    this.group.add(m);
  }

  /** A run of wall with its openings: `face` is the plane the hallway sees, `out` which way the wall goes back from it. */
  private wall(axis: Axis, face: number, out: 1 | -1, a0: number, a1: number, openings: Opening[] = []): void {
    const c = face + (out * T) / 2;
    const top = H + PLENUM;
    const piece = (p0: number, p1: number, y0: number, y1: number, collide: boolean): void => {
      if (p1 - p0 < 0.01 || y1 - y0 < 0.01) return;
      const mid = (p0 + p1) / 2;
      if (axis === 'x') this.solid(p1 - p0, y1 - y0, T, mid, y0, c, this.M.wall, { uv: [4, H], occlude: true, collide });
      else this.solid(T, y1 - y0, p1 - p0, c, y0, mid, this.M.wall, { uv: [4, H], occlude: true, collide });
    };
    const trim = (p0: number, p1: number): void => {
      if (p1 - p0 < 0.02) return;
      const mid = (p0 + p1) / 2;
      for (const [y, h, d, m] of [[0, 0.12, 0.018, this.M.skirt], [0.97, 0.09, 0.024, this.M.dado]] as const) {
        const at = face - (out * d) / 2;
        if (axis === 'x') this.box(p1 - p0, h, d, mid, y, at, m);
        else this.box(d, h, p1 - p0, at, y, mid, m);
      }
    };
    let at = a0;
    for (const o of [...openings].sort((p, q) => p.a0 - q.a0)) {
      piece(at, o.a0, 0, top, true);
      trim(at, o.a0);
      piece(o.a0, o.a1, 0, o.y0, false);
      piece(o.a0, o.a1, o.y1, top, false);
      if (o.y0 > 0) {
        // Under a window: skirting only, the sill does for a rail; and nobody gets through it, glass or no glass
        const mid = (o.a0 + o.a1) / 2;
        if (axis === 'x') {
          this.box(o.a1 - o.a0, 0.12, 0.018, mid, 0, face - out * 0.009, this.M.skirt);
          this.block(o.a0, 0, c - T / 2, o.a1, H, c + T / 2);
        } else {
          this.box(0.018, 0.12, o.a1 - o.a0, face - out * 0.009, 0, mid, this.M.skirt);
          this.block(c - T / 2, 0, o.a0, c + T / 2, H, o.a1);
        }
      }
      at = o.a1;
    }
    piece(at, a1, 0, top, true);
    trim(at, a1);
  }

  /** World position of something `along` the wall, `y` up, `back` behind its hallway face. */
  private on(axis: Axis, face: number, out: 1 | -1, along: number, y: number, back: number): THREE.Vector3 {
    return axis === 'x' ? V(along, y, face + out * back) : V(face + out * back, y, along);
  }

  /** The yaw that turns something's +Z out of a wall, into the hallway. */
  private facing(axis: Axis, out: 1 | -1): number {
    return axis === 'x' ? (out > 0 ? Math.PI : 0) : out > 0 ? -Math.PI / 2 : Math.PI / 2;
  }

  /** A window on to a room: frame, mullions, panes, and its blinds (`cord`: ones somebody's going to work, and how far along the window they pull them from). */
  private window(
    axis: Axis, face: number, out: 1 | -1, o: Opening,
    opts: { blinds?: Omit<BlindOpts, 'full'>; lit?: boolean; panes?: number; cord?: number } = {}
  ): LiftingBlinds | null {
    const M = this.M;
    const w = o.a1 - o.a0;
    const h = o.y1 - o.y0;
    const mid = (o.a0 + o.a1) / 2;
    const yaw = this.facing(axis, out);
    const g = new THREE.Group();
    g.position.copy(this.on(axis, face, out, mid, o.y0, T / 2));
    g.rotation.y = yaw;
    this.group.add(g);
    const bar = (bw: number, bh: number, bd: number, x: number, y: number, z: number, m: THREE.Material): void => {
      this.box(bw, bh, bd, x, y, z, m, g);
    };
    // Local: +Z is the hallway
    bar(w, 0.05, T + 0.05, 0, 0, 0, M.frame);
    bar(w, 0.05, T + 0.05, 0, h - 0.05, 0, M.frame);
    for (const s of [-1, 1]) bar(0.05, h, T + 0.05, s * (w / 2 - 0.025), 0, 0, M.frame);
    bar(w + 0.14, 0.035, 0.13, 0, -0.035, T / 2 + 0.045, M.alu);
    const n = opts.panes ?? Math.max(2, Math.round(w / 0.85));
    const cell = (w - 0.1) / n;
    for (let i = 1; i < n; i++) bar(0.045, h - 0.1, 0.07, -w / 2 + 0.05 + cell * i, 0.05, 0, M.frame);
    for (let i = 0; i < n; i++) {
      const pane = new BreakableGlass(cell - 0.05, h - 0.1, axis, false);
      pane.group.position.copy(this.on(axis, face, out, 0, o.y0 + h / 2, T / 2 - 0.01));
      const along = o.a0 + 0.05 + cell * (i + 0.5);
      if (axis === 'x') pane.group.position.x = along;
      else pane.group.position.z = along;
      this.group.add(pane.group);
      this.live.add(pane.group);
      this.shootables.push(pane.mesh);
      this.glassPanes.push(pane);
    }
    // The blinds: a headrail, and the slats hung off it, just inside the frame
    bar(w - 0.12, 0.05, 0.06, 0, h - 0.1, -0.055, M.frame);
    const top = V(0, h - 0.08, -0.06);
    const full = h - 0.145;
    const looks = { slat: opts.lit ? M.slatLit : M.slat, rail: M.alu, tape: M.paper, cord: M.paper };
    if (opts.cord !== undefined) {
      const lift = new LiftingBlinds(w - 0.14, full, opts.blinds?.tilt ?? 1.16, looks, opts.cord, 0.45);
      lift.group.position.copy(top);
      g.add(lift.group);
      this.live.add(g);
      return lift;
    }
    if (opts.blinds) {
      const b = fixedBlinds(w - 0.14, { ...opts.blinds, full }, looks);
      b.position.copy(top);
      g.add(b);
    }
    return null;
  }

  /**
   * The dark in a room: a sheet at the window (`film`), then more of them
   * going back, `depths` metres in from the wall. See RoomLight.
   */
  private darken(
    axis: Axis, face: number, out: 1 | -1, o: Opening, a0: number, a1: number, depths: number[],
    lamp: THREE.PointLight, how: { off: number; on?: number; film?: boolean; kind?: RoomLight['kind']; lampOn?: number; tube?: THREE.MeshBasicMaterial }
  ): void {
    const yaw = this.facing(axis, out);
    const geos: THREE.BufferGeometry[] = [];
    const sheet = (w: number, h: number, along: number, y: number, back: number): void => {
      const p = this.on(axis, face, out, along, y, back);
      geos.push(new THREE.PlaneGeometry(w, h).rotateY(yaw).translate(p.x, p.y, p.z));
    };
    if (how.film !== false) sheet(o.a1 - o.a0 - 0.06, o.y1 - o.y0 - 0.06, (o.a0 + o.a1) / 2, (o.y0 + o.y1) / 2, T / 2 + 0.125);
    for (const d of depths) sheet(a1 - a0 - 0.1, H, (a0 + a1) / 2, H / 2, T + d);
    const shade = new THREE.MeshBasicMaterial({ color: 0x030508, transparent: true, opacity: how.off, depthWrite: false });
    const m = new THREE.Mesh(mergeGeometries(geos, false)!, shade);
    // First of everything see-through: a lit screen or a lamp in there, drawn after, shines through it
    m.renderOrder = -1;
    m.userData.film = true;
    this.group.add(m);
    this.live.add(m);
    this.rooms.push({
      kind: how.kind ?? 'dark', window: this.on(axis, face, out, (o.a0 + o.a1) / 2, 1.55, 0), shade, off: how.off, on: how.on ?? how.off,
      lamp, lampOff: lamp.intensity, lampOn: how.lampOn ?? lamp.intensity, tube: how.tube ?? null, k: 0
    });
  }

  /** A strip light on a room's ceiling: dead, or (`works`) one with a tube the scene can bring on. */
  private strip(x: number, z: number, yaw: number, works = false): THREE.MeshBasicMaterial | undefined {
    const g = new THREE.Group();
    this.box(1.3, 0.06, 0.3, 0, -0.06, 0, this.M.alu, g);
    for (const s of [-1, 1]) this.box(1.3, 0.05, 0.012, 0, -0.1, s * 0.14, this.M.alu, g);
    if (!works) this.box(1.2, 0.03, 0.05, 0, -0.095, 0, this.M.dead, g);
    this.put(g, x, H, z, yaw);
    if (!works) return undefined;
    const mat = new THREE.MeshBasicMaterial({ color: 0x20262a, transparent: true });
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 8).rotateZ(Math.PI / 2), mat);
    t.position.set(x, H - 0.085, z);
    t.rotation.y = yaw;
    this.group.add(t);
    this.live.add(t);
    return mat;
  }

  /** A shut door in a wall's opening: leaf, frame, plaque, a notice taped to it if there is one. */
  private door(axis: Axis, face: number, out: 1 | -1, o: Opening, label: string, sub = '', note?: 'shut' | 'help', shut = true): void {
    const M = this.M;
    const w = o.a1 - o.a0;
    const mid = (o.a0 + o.a1) / 2;
    const yaw = this.facing(axis, out);
    const g = new THREE.Group();
    g.position.copy(this.on(axis, face, out, mid, 0, T / 2));
    g.rotation.y = yaw;
    this.group.add(g);
    for (const s of [-1, 1]) this.box(0.07, o.y1 + 0.05, T + 0.06, s * (w / 2 - 0.005), 0, 0, M.frame, g);
    this.box(w + 0.13, 0.08, T + 0.06, 0, o.y1 - 0.02, 0, M.frame, g);
    if (shut) {
      const leaf = doorLeaf(w - 0.08, o.y1 - 0.04, 0x7d674c);
      leaf.rotation.y = Math.PI / 2;
      leaf.position.set(0, 0.01, 0.01);
      g.add(leaf);
      leaf.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          c.userData.surface = 'wood';
          this.shootables.push(c);
        }
      });
      const c = this.on(axis, face, out, mid, 0, T / 2);
      if (axis === 'x') this.block(c.x - w / 2, 0, c.z - T / 2, c.x + w / 2, o.y1, c.z + T / 2);
      else this.block(c.x - T / 2, 0, c.z - w / 2, c.x + T / 2, o.y1, c.z + w / 2);
    }
    // The plaque goes on whichever side hasn't a window in the way (local +x runs along the wall this way)
    const run = axis === 'x' ? -out : out;
    const clear = !Object.values(this.O).some((q: Opening) => q.y0 > 0 && q !== o && this.wallOf(q) === this.wallOf(o) && mid + run * (w / 2 + 0.3) > q.a0 - 0.3 && mid + run * (w / 2 + 0.3) < q.a1 + 0.3);
    const sign = roomSign(label, sub);
    sign.position.set((clear ? 1 : -1) * (w / 2 + 0.3), 1.62, T / 2 + 0.012);
    g.add(sign);
    if (note) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), decalMat(note));
      m.position.set(0.04, 1.55, T / 2 - 0.022);
      m.rotation.z = 0.05;
      g.add(m);
    }
  }

  // --------------------------------------------------------- floors, ceilings

  private buildFloors(): void {
    // The tiles run through all three; under everything, one slab for bodies to land on
    for (const h of [HALL.A, HALL.B, HALL.C]) {
      this.solid(h.x1 - h.x0, 0.12, h.z1 - h.z0, (h.x0 + h.x1) / 2, -0.12, (h.z0 + h.z1) / 2, this.M.floor, { uv: [1.2, 1.2], collide: false });
    }
    this.block(-57, -0.3, -7, -18.4, 0, 22);
    for (let i = 0; i < 26; i++) {
      const a = i < 11;
      const b = !a && i < 18;
      const x = a ? -54 + this.r() * 20 : b ? -35.6 + this.r() * 1.6 : -33 + this.r() * 14;
      const z = a ? 14.4 + this.r() * 1.6 : b ? 0 + this.r() * 13 : -0.8 + this.r() * 1.7;
      this.mark('dirt', 1 + this.r() * 1.3, 1 + this.r() * 1.3, x, 0.003, z, 'up', this.r() * 6);
    }
    for (const [x, z, t] of [[-49.5, 15.4, -Math.PI / 2], [-46.6, 15.1, -Math.PI / 2 + 0.12], [-38.8, 15.5, -Math.PI / 2], [-34.9, 11.2, 0], [-34.6, 7.4, 0.08], [-30.5, 0.3, -Math.PI / 2], [-25.8, -0.2, -Math.PI / 2]]) {
      this.mark('steps', 0.95, 2.1, x, 0.004, z, 'up', t);
    }
  }

  /** Mineral-fibre tiles in a T-bar grid, some down, some stained; the void over them, and what's in it. */
  private buildCeilings(): void {
    const M = this.M;
    const flat: THREE.BufferGeometry[] = [];
    const wet: THREE.BufferGeometry[] = [];
    const lay = (
      h: { x0: number; x1: number; z0: number; z1: number },
      gone: [number, number][], stained: [number, number][], lamps: [number, number, 'on' | 'dead' | 'out'][]
    ): void => {
      const nx = Math.ceil((h.x1 - h.x0) / TILE - 0.01);
      const nz = Math.ceil((h.z1 - h.z0) / TILE - 0.01);
      const key = (i: number, j: number): string => i + ',' + j;
      const out = new Set(gone.map(([i, j]) => key(i, j)));
      const st = new Set(stained.map(([i, j]) => key(i, j)));
      const along = h.x1 - h.x0 > h.z1 - h.z0;
      for (const [i, j, state] of lamps) {
        // A panel over two tiles, along the hall
        const i2 = along ? i + 1 : i;
        const j2 = along ? j : j + 1;
        out.add(key(i, j)).add(key(i2, j2));
        const x = h.x0 + ((i + i2 + 1) / 2) * TILE;
        const z = h.z0 + ((j + j2 + 1) / 2) * TILE;
        const pw = along ? TILE * 2 - 0.06 : TILE - 0.06;
        const pd = along ? TILE - 0.06 : TILE * 2 - 0.06;
        if (state === 'out') continue;
        this.box(pw, 0.05, pd, x, H - 0.01, z, state === 'on' ? M.lit : M.dead);
        for (let k = 1; k < 4; k++) this.box(along ? 0.012 : pw, 0.02, along ? pd : 0.012, x + (along ? (k - 2) * 0.28 : 0), H - 0.025, z + (along ? 0 : (k - 2) * 0.28), M.alu);
        if (state === 'on') this.lamp(x, z);
      }
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          if (out.has(key(i, j))) continue;
          const x0 = h.x0 + i * TILE;
          const z0 = h.z0 + j * TILE;
          const w = Math.min(TILE, h.x1 - x0);
          const d = Math.min(TILE, h.z1 - z0);
          const g = new THREE.PlaneGeometry(w, d);
          g.rotateX(Math.PI / 2);
          g.translate(x0 + w / 2, H, z0 + d / 2);
          (st.has(key(i, j)) ? wet : flat).push(g);
        }
      // The grid itself, which stays up when the tiles don't
      for (let i = 1; i < nx; i++) this.box(0.024, 0.03, h.z1 - h.z0, h.x0 + i * TILE, H - 0.004, (h.z0 + h.z1) / 2, M.grid);
      for (let j = 1; j < nz; j++) this.box(h.x1 - h.x0, 0.03, 0.024, (h.x0 + h.x1) / 2, H - 0.004, h.z0 + j * TILE, M.grid);
      // Soffit over the void
      this.solid(h.x1 - h.x0, 0.1, h.z1 - h.z0, (h.x0 + h.x1) / 2, H + PLENUM, (h.z0 + h.z1) / 2, M.plenum, { collide: false });
      this.block(h.x0, H, h.z0, h.x1, H + 0.3, h.z1);
    };
    // Grid coordinates: A is 36 by 4 from its west end, B 4 by 26 from its north, C 26 by 4 from its west
    lay(HALL.A, [[13, 1], [22, 1], [22, 2], [23, 1], [23, 2], [24, 2], [32, 0]], [[21, 1], [21, 2], [22, 0], [23, 0], [23, 3], [24, 1], [25, 2], [12, 1], [4, 2], [33, 0]], [[2, 1, 'on'], [9, 1, 'on'], [16, 1, 'dead'], [28, 1, 'on']]);
    lay(HALL.B, [[1, 16], [2, 16], [1, 17], [2, 9], [0, 21], [2, 21]], [[1, 15], [2, 17], [2, 15], [0, 16], [1, 21], [3, 6]], [[1, 12, 'dead'], [1, 4, 'dead'], [1, 22, 'out']]);
    lay(HALL.C, [[5, 0], [6, 0], [14, 2], [20, 1]], [[4, 0], [5, 1], [6, 1], [7, 0], [13, 2], [21, 1]], [[10, 1, 'dead'], [22, 1, 'on']]);
    for (const [gs, m] of [[flat, M.tile], [wet, M.stained]] as const) {
      const mesh = new THREE.Mesh(mergeGeometries([...gs], false)!, m);
      mesh.userData.surface = 'concrete';
      this.group.add(mesh);
      this.live.add(mesh);
      this.shootables.push(mesh);
    }
    // Up in the void: a duct, the sprinkler main, the wiring
    const y = H + 0.36;
    this.put(duct(20.5, 0.62, 0.34), -44.5, y, 14.62);
    this.put(duct(15.5, 0.62, 0.34), -26.0, y, 0.72);
    const db = duct(13.5, 0.62, 0.34);
    this.put(db, -35.45, y, 6.6, Math.PI / 2);
    this.group.add(pipeRoute([V(-54.9, y, 15.8), V(-34.25, y, 15.8), V(-34.25, y, 0.0), V(-18.5, y, 0.0)], 0.045, 'rust', { start: false, end: false }));
    for (let x = -53; x < -36; x += 3) {
      const hng = pipeHanger(0.045, V(1, 0, 0), 0.2);
      hng.position.set(x, y, 15.8);
      this.group.add(hng);
    }
    for (const [a, b] of [[V(-54, y - 0.1, 15.3), V(-34.6, y - 0.12, 15.3)], [V(-34.8, y - 0.1, 15), V(-34.8, y - 0.1, 0.5)], [V(-33.5, y - 0.1, -0.5), V(-18.6, y - 0.1, -0.5)]]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) pts.push(a.clone().lerp(b, i / 10).add(V(0, i % 2 ? -0.06 : 0, (this.r() - 0.5) * 0.08)));
      this.group.add(cable(pts, 0.014));
      this.group.add(cable(pts.map((p) => p.clone().add(V(0.05, -0.02, 0.05))), 0.01));
    }
  }

  /** The light a panel gives. */
  private lamp(x: number, z: number, intensity = 7.5, dist = 9.5, color = 0xeef4f6): void {
    const l = new THREE.PointLight(color, intensity, dist, 1.6);
    l.position.set(x, H - 0.3, z);
    this.group.add(l);
  }

  /** A battery emergency light: a box and two spots, the only thing up there still working. */
  private emergency(x: number, z: number, yaw: number): void {
    const g = new THREE.Group();
    this.box(0.3, 0.13, 0.07, 0, 0, 0.035, this.M.alu, g);
    const lens = new THREE.MeshBasicMaterial({ color: 0xffe6b0 });
    for (const s of [-1, 1]) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.07, 14), this.M.dark);
      head.rotation.set(1.1, 0, -s * 0.35);
      head.position.set(s * 0.11, 0.18, 0.06);
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.036, 14), lens);
      l.rotation.x = -Math.PI / 2;
      l.position.y = 0.0365;
      head.add(l);
      g.add(head);
    }
    g.position.set(x, 2.32, z);
    g.rotation.y = yaw;
    this.group.add(g);
    const l = new THREE.PointLight(0xffdcae, 4.6, 7.5, 1.5);
    l.position.set(x + Math.sin(yaw) * 0.5, 2.3, z + Math.cos(yaw) * 0.5);
    this.group.add(l);
  }

  /** What little there is in a room with the lights off: a screen left on, the street. */
  private gloom(x: number, z: number, color = 0x9dbcd8, k = 6.5): THREE.PointLight {
    const l = new THREE.PointLight(color, k, 6, 1.2);
    l.position.set(x, 1.9, z);
    this.group.add(l);
    return l;
  }

  // ------------------------------------------------------------------ walls

  private O = {
    // A, south side: the man at the blinds; the lit room
    a1Win: { a0: -50.8, a1: -48.5, y0: 0.95, y1: 2.15 },
    a1Door: { a0: -47.7, a1: -46.8, y0: 0, y1: 2.1 },
    a3Win: { a0: -40.6, a1: -38.0, y0: 0.95, y1: 2.15 },
    a3Door: { a0: -42.4, a1: -41.5, y0: 0, y1: 2.1 },
    // A, north side: the meeting room they've barricaded
    a2Win: { a0: -45.0, a1: -42.0, y0: 0.9, y1: 2.15 },
    a2Door: { a0: -41.2, a1: -40.3, y0: 0, y1: 2.1 },
    // B, west: a small office
    b1Win: { a0: 7.0, a1: 9.3, y0: 0.95, y1: 2.15 },
    b1Door: { a0: 5.75, a1: 6.65, y0: 0, y1: 2.1 },
    store: { a0: STORE.z0, a1: STORE.z1, y0: 0, y1: 2.1 },
    // B, east: the big meeting room
    b2Win: { a0: 6.2, a1: 9.6, y0: 0.9, y1: 2.15 },
    b2Door: { a0: 10.1, a1: 11.0, y0: 0, y1: 2.1 },
    // C, north: IT; south: accounts
    c1Win: { a0: -31.0, a1: -28.2, y0: 0.95, y1: 2.15 },
    c1Door: { a0: -27.3, a1: -26.4, y0: 0, y1: 2.1 },
    c2Win: { a0: -27.6, a1: -25.0, y0: 0.95, y1: 2.15 },
    c2Door: { a0: -24.2, a1: -23.3, y0: 0, y1: 2.1 }
  } satisfies Record<string, Opening>;

  /** Which wall an opening's in, by its name: a1Win and a1Door go together, a1 and a3 share a side. */
  private wallOf(o: Opening): string {
    const k = Object.entries(this.O).find(([, v]) => v === o)?.[0] ?? '';
    return { a1: 'as', a3: 'as', a2: 'an', b1: 'bw', st: 'bw', b2: 'be', c1: 'cn', c2: 'cs' }[k.slice(0, 2)] ?? k;
  }

  private buildWalls(): void {
    const { A, B, C } = HALL;
    const O = this.O;
    this.wall('x', A.z1, 1, A.x0 - T, A.x1 + T, [O.a1Win, O.a1Door, O.a3Win, O.a3Door]);
    this.wall('x', A.z0, -1, A.x0 - T, B.x0, [O.a2Win, O.a2Door]);
    this.wall('z', A.x0, -1, A.z0, A.z1, [{ a0: 14.3, a1: 16.1, y0: 0, y1: 2.15 }]);
    this.wall('z', B.x0, -1, B.z0 - T, A.z0, [O.b1Win, O.b1Door, O.store]);
    this.wall('z', B.x1, 1, C.z1, A.z1, [O.b2Win, O.b2Door]);
    this.wall('x', C.z0, -1, B.x0, C.x1, [O.c1Win, O.c1Door]);
    this.wall('x', C.z1, 1, B.x1, C.x1, [O.c2Win, O.c2Door]);
    // Behind him: the fire doors off the stairs, shut and chained
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const leaf = doorLeaf(0.87, 2.1, 0x5f6b66, -s);
      leaf.position.set(-55.04, 0.01, 15.2 + s * 0.445);
      g.add(leaf);
      this.box(0.05, 0.05, 0.7, -54.95, 1.0, 15.2 + s * 0.45, this.M.steel, g);
      this.box(0.02, 0.5, 0.16, -55.01, 1.35, 15.2 + s * 0.3, this.M.dark, g);
    }
    for (let i = 0; i < 9; i++) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 5, 10), this.M.steel);
      link.position.set(-54.91, 1.0 - Math.sin((i / 8) * Math.PI) * 0.12, 15.2 + (i - 4) * 0.045);
      link.rotation.set(i % 2 ? 1.2 : 0, i % 2 ? 0 : Math.PI / 2, 0.4);
      g.add(link);
    }
    this.group.add(g);
    for (const s of [-1, 1]) this.box(T + 0.06, 2.2, 0.07, -55.075, 0, 15.2 + s * 0.9, this.M.frame);
    this.box(T + 0.06, 0.08, 1.87, -55.075, 2.13, 15.2, this.M.frame);
    this.block(-55.2, 0, 14.2, -54.99, 2.2, 16.2);
    this.exitSign(-54.96, 2.42, 15.2, Math.PI / 2);
  }

  private exitSign(x: number, y: number, z: number, yaw: number): void {
    const c = cv(256, 96, (g) => {
      g.fillStyle = '#0c5a30';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#eafff2';
      g.font = 'bold 58px Arial';
      g.textAlign = 'center';
      g.fillText('EXIT', 128, 68);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshBasicMaterial({ map: tex(c) }));
    const g = new THREE.Group();
    this.box(0.46, 0.2, 0.05, 0, -0.1, -0.03, this.M.dark, g);
    g.add(m);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);
  }

  /** A sign on two rods across the hallway, the same both sides. */
  private hangSign(lines: string[], x: number, z: number, yaw: number, w = 1.5): void {
    const c = cv(512, 160, (g) => {
      g.fillStyle = '#1d2a3c';
      g.fillRect(0, 0, 512, 160);
      g.fillStyle = '#e98b2a';
      g.fillRect(0, 150, 512, 10);
      g.fillStyle = '#f2efe6';
      g.font = 'bold 42px Arial';
      lines.forEach((l, i) => g.fillText(l, 26, 60 + i * 60));
    });
    const mat = new THREE.MeshLambertMaterial({ map: tex(c), emissive: 0x20242a });
    const g = new THREE.Group();
    const h = w * 0.3125;
    this.box(w + 0.04, h + 0.04, 0.03, 0, -h / 2 - 0.02, 0, this.M.alu, g);
    for (const s of [0, Math.PI]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.rotation.y = s;
      m.position.z = s ? -0.017 : 0.017;
      g.add(m);
    }
    for (const s of [-1, 1]) this.box(0.01, 0.2, 0.01, s * w * 0.4, h / 2, 0, this.M.steel, g);
    g.position.set(x, H - 0.17 - h / 2, z);
    g.rotation.y = yaw;
    this.group.add(g);
  }

  // ------------------------------------------------------------------ rooms

  /** The shell of a room behind a wall: floor, three walls, a lid. All dark: nobody in there wants to be seen. */
  private room(x0: number, x1: number, z0: number, z1: number, open: 'n' | 's' | 'e' | 'w'): void {
    const M = this.M;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    this.solid(x1 - x0, 0.08, z1 - z0, cx, -0.08, cz, M.roomFloor, { collide: false });
    this.solid(x1 - x0, 0.08, z1 - z0, cx, H, cz, M.roomWall, { collide: false });
    if (open !== 'n') this.solid(x1 - x0, H, 0.08, cx, 0, z0 + 0.04, M.roomWall);
    if (open !== 's') this.solid(x1 - x0, H, 0.08, cx, 0, z1 - 0.04, M.roomWall);
    if (open !== 'w') this.solid(0.08, H, z1 - z0, x0 + 0.04, 0, cz, M.roomWall);
    if (open !== 'e') this.solid(0.08, H, z1 - z0, x1 - 0.04, 0, cz, M.roomWall);
  }

  /**
   * Everything they could drag, against the door: a desk across it, chairs
   * thrown on that any way up, a cabinet, a printer. Built facing +Z (into
   * the room), the door at its back. `held`: somebody's stood in front of it
   * with their weight on the desk, so nothing's been left there.
   */
  private barricade(seed: number, side: 1 | -1, held = false): THREE.Group {
    const wide = 1.3;
    const r = rng(seed);
    const g = new THREE.Group();
    const add = (o: THREE.Object3D, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, rz);
      g.add(o);
    };
    add(officeDesk(wide), 0, 0, 0.46, 0, Math.PI, 0);
    // On the desk, seats down, legs in the air
    add(officeChair(), -0.3 * side, 1.68, 0.42, Math.PI, 0.4 + r(), 0.06);
    add(taskChair(0x5a3434), 0.34 * side, 1.7, 0.5, Math.PI - 0.12, 1.9 + r(), -0.1);
    add(officeChair(), 0.02, 1.7, 0.34, 0.5, 2.4, 1.35);
    // In front of it
    const turn = r();
    if (!held) {
      add(taskChair(), -0.52 * side, 0, 1.12, 0, 3.4 + turn * 0.4, 0);
      add(officeChair(), 0.42 * side, 0.28, 1.1, -0.3, 0.6, 1.45);
    }
    // The heap of them beside it, where the desk ran out: one stood up, one on its head on that, one thrown on top
    const hx = side * (wide / 2 + 0.44);
    add(taskChair(0x33506a), hx, 0, 0.5, 0, 2.6 + r(), 0);
    add(officeChair(), hx + side * 0.03, 1.42, 0.52, Math.PI, r() * 3, 0.1);
    add(taskChair(0x6a3a34), hx - side * 0.1, 1.62, 0.56, 0.3, 1.1 + r(), 1.2 * side);
    add(officeChair(), hx + side * 0.56, 0.27, 0.62, 0, 0.5 + r(), 1.5);
    add(taskChair(0x3f4a3c), hx + side * 0.5, 0.92, 0.52, 2.6, 0.4 + r(), 0.35 * side);
    add(fileCabinet(0.46, 1.32, 0.6, 4), -side * (wide / 2 + 0.26), 0, 0.36, 0, -Math.PI / 2, 0);
    add(cardboardBox(0.42, 0.3, 0.34), -side * (wide / 2 + 0.24), 1.33, 0.36, 0, 0.3, 0);
    add(printer(), -0.34 * side, 0.75, 0.44, 0, 0.3, 0);
    add(trashCan(), hx + side * 0.1, 0, 1.15, 0, 0, 0);
    return g;
  }

  private desk(x: number, z: number, yaw: number, screen: number | null = null): void {
    this.put(officeDesk(1.5), x, 0, z, yaw);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const at = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    this.put(deskMonitor(), ...at(-0.15, 0.745, -0.12), yaw);
    if (screen !== null) {
      // Left on: the only light in there
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.25), new THREE.MeshBasicMaterial({ color: screen, transparent: true }));
      m.position.set(...at(-0.15, 1.03, -0.062));
      m.rotation.y = yaw;
      this.group.add(m);
    }
    this.put(pcTower(), ...at(-0.5, 0, 0.08), yaw);
    this.put(deskPhone(), ...at(0.45, 0.745, 0.05), yaw + 0.2);
    this.put(paperStack(6, 0.05), ...at(0.2, 0.745, 0.18), yaw + 0.4);
    this.put(mug([0xb4463c, 0x2f6f9e, 0xd8a13a][Math.floor(this.r() * 3)]), ...at(0.1, 0.745, -0.2), yaw);
  }

  private buildRooms(): void {
    const { A, B, C } = HALL;
    const O = this.O;


    // ---- A1: one man, shut in, looking out through the blinds
    this.room(-51.6, -46.4, 16.4 + T, 20.4, 'n');
    // (the blinds face the hall, −Z, so their +x is the hall's −x: the cord's by the left end, seen from in there)
    this.peekBlinds = this.window('x', A.z1, 1, O.a1Win, { cord: 0.99 })!;
    this.staff.push({ job: 'peek', pos: V(-50.3, 0, 16.99), yaw: 0, window: V(-50.3, 1.5, 16.4) });
    this.darken('x', A.z1, 1, O.a1Win, -51.6, -46.4, [0.85, 1.2, 1.6, 2.1, 2.7, 3.3], this.gloom(-49.0, 19.0, 0x6f9fd8, 1.6), { off: 0.36, film: false });
    this.strip(-49.2, 18.6, 0);
    this.door('x', A.z1, 1, O.a1Door, 'PAYROLL', 'Ext. 212', 'shut');
    this.desk(-48.2, 19.6, Math.PI, 0x23405e);
    this.put(taskChair(), -48.3, 0, 18.8, 0.6);
    this.put(fileCabinet(0.5, 1.3, 0.62, 4), -51.2, 0, 19.7, Math.PI / 2);
    const b1 = this.barricade(5, -1);
    this.put(b1, -47.25, 0, 16.6, 0);

    // ---- A2: the meeting room. The blinds are half up and hanging; two of them are in there behind it all
    this.room(-46.2, -39.4, 9.95, 14 - T, 's');
    this.window('x', A.z0, -1, O.a2Win, { blinds: { drop: 0.42, tilt: 0.75, wreck: 0.3, crooked: 0.24, seed: 11 } });
    this.door('x', A.z0, -1, O.a2Door, 'MEETING 3', 'Seats 8', 'help');
    this.put(this.barricade(9, 1, true), -40.75, 0, 13.8, Math.PI);
    this.darken('x', A.z0, -1, O.a2Win, -46.2, -39.4, [0.45, 0.95, 1.5, 2.1, 2.8], this.gloom(-43.4, 12.2, 0xcfe0e6, 1.4), { off: 0.38, on: 0.03, kind: 'failing', lampOn: 9, tube: this.strip(-43.4, 12.2, 0, true) });
    // The table, on its side for a wall
    const table = new THREE.Group();
    this.box(2.3, 0.05, 1.05, 0, 0.72, 0, this.M.wood, table);
    for (const x of [-1, 1]) for (const z of [-0.42, 0.42]) this.box(0.06, 0.72, 0.06, x, 0, z, this.M.dark, table);
    this.toss(table, -44.1, 0.53, 11.75, Math.PI / 2, 0, 0);
    for (const [x, z, y] of [[-45.6, 13.2, 0.4], [-42.3, 12.6, 2.2], [-45.5, 11.2, 1.2]]) this.put(officeChair(), x, 0, z, y);
    this.toss(officeChair(), -42.9, 0.26, 13.2, 0, 0.7, 1.5);
    this.put(whiteboardStand(), -45.2, 0, 10.6, 0.5);
    this.put(scatteredPaper(9, 1.1), -43.4, 0.005, 12.9);
    this.staff.push({ job: 'under', pos: V(-44.4, 0, 12.02), yaw: Math.PI, window: V(-43.5, 1.5, 14) });
    this.staff.push({ job: 'brace', pos: V(-40.86, 0, 12.42), yaw: Math.PI, window: V(-42.4, 1.5, 14) });

    // ---- A3: lights on behind shut blinds, and somebody walking up and down in there
    this.room(-43.2, -36.5, 16.4 + T, 19.6, 'n');
    this.window('x', A.z1, 1, O.a3Win, { lit: true, blinds: { drop: 1.055, tilt: 1.02, wreck: 0.05, seed: 23 } });
    this.glowAt = V(-39.3, 1.55, 16.4);
    this.glow = new THREE.MeshBasicMaterial({ color: 0xe8c48a });
    const lit = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.2), this.glow);
    lit.position.set(-39.3, 1.55, 16.4 + T + 0.34);
    lit.rotation.y = Math.PI;
    this.group.add(lit);
    this.live.add(lit);
    const sil = cv(256, 256, (g) => {
      g.fillStyle = '#0a0806';
      g.filter = 'blur(3px)';
      g.beginPath();
      g.ellipse(128, 62, 27, 34, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(115, 88, 26, 26);
      g.beginPath();
      g.moveTo(70, 256);
      g.bezierCurveTo(62, 150, 66, 118, 112, 106);
      g.lineTo(146, 106);
      g.bezierCurveTo(190, 118, 196, 150, 188, 256);
      g.fill();
      // An arm up, hand to the back of the head
      g.lineWidth = 24;
      g.lineCap = 'round';
      g.strokeStyle = '#0a0806';
      g.beginPath();
      g.moveTo(178, 128);
      g.lineTo(208, 84);
      g.lineTo(158, 50);
      g.stroke();
    });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05), new THREE.MeshBasicMaterial({ map: tex(sil), transparent: true, opacity: 0.86, depthWrite: false }));
    sm.position.set(-39.3, 1.5, 16.4 + T + 0.3);
    sm.rotation.y = Math.PI;
    this.group.add(sm);
    this.live.add(sm);
    // ...and what of it falls on the slats themselves
    const on = new THREE.Mesh(sm.geometry, sm.material.clone());
    (on.material as THREE.MeshBasicMaterial).opacity = 0.4;
    on.position.z = 0.262;
    sm.add(on);
    this.shadow = { mesh: sm, x0: -40.4, x1: -38.2 };
    this.door('x', A.z1, 1, O.a3Door, 'HR', 'By appointment');

    // ---- B1: a small office, west. The door's blocked; one at the glass wanting him to be quiet
    this.room(-40.2, -36 - T, 5.45, 9.75, 'e');
    this.window('z', B.x0, -1, O.b1Win, { blinds: { drop: 0.3, tilt: 0.5, wreck: 0.18, seed: 41 } });
    this.door('z', B.x0, -1, O.b1Door, 'FACILITIES', '');
    this.darken('z', B.x0, -1, O.b1Win, 5.45, 9.75, [0.85, 1.3, 1.9, 2.6, 3.4], this.gloom(-38.4, 7.6, 0x9ad0b4, 2.6), { off: 0.24, film: false });
    this.strip(-38.2, 7.6, Math.PI / 2);
    const bb = this.barricade(21, 1);
    this.put(bb, -36.2, 0, 6.2, -Math.PI / 2);
    this.desk(-39.5, 8.4, Math.PI / 2, 0x1f4a3a);
    this.put(binderShelf(1.3, 1.2), -38.9, 0, 9.55, Math.PI);
    this.staff.push({ job: 'shush', pos: V(-36.72, 0, 8.25), yaw: -Math.PI / 2, window: V(-36, 1.4, 8.25) });

    // ---- B2: the big meeting room, east: three of them under the far wall, a phone's light
    this.room(-33.6 + T, -28.4, 5.1, 11.3, 'w');
    this.window('z', B.x1, 1, O.b2Win, { blinds: { drop: 0.42, tilt: 0.85, wreck: 0.2, crooked: -0.16, seed: 55 } });
    this.door('z', B.x1, 1, O.b2Door, 'BOARDROOM', 'Booked all day');
    this.put(this.barricade(33, 1), -33.4, 0, 10.55, Math.PI / 2);
    this.darken('z', B.x1, 1, O.b2Win, 5.1, 11.3, [0.6, 1.3, 2.1, 4.4], this.gloom(-31.4, 8.2, 0x7f9ac0, 1.0), { off: 0.3 });
    this.strip(-31.2, 7.9, Math.PI / 2);
    // The phone they've got between them: the one light in there
    const phone = this.gloom(-30.05, 7.9, 0xa8d4ff, 7);
    phone.position.y = 1.15;
    phone.distance = 3.4;
    this.put(sideboard(1.8, 0.8, 0.5), -28.8, 0, 9.6, -Math.PI / 2);
    this.toss(officeChair(), -31.6, 0.26, 6.3, 0, 0.2, 1.5);
    for (const [x, z, y] of [[-32.4, 9.3, 1.9], [-30.2, 5.9, 0.2]]) this.put(taskChair(0x33302c), x, 0, z, y);
    const long = new THREE.Group();
    this.box(1.2, 0.06, 2.6, 0, 0.7, 0, this.M.wood, long);
    this.box(0.5, 0.7, 1.4, 0, 0, 0, this.M.dark, long);
    this.put(long, -31.2, 0, 7.9, 0.12);
    this.put(scatteredPaper(7, 0.7), -31.1, 0.765, 7.8);
    this.put(headset(), -31.4, 0.77, 7.1, 0.6);
    this.staff.push({ job: 'huddle', pos: V(-29.6, 0, 8.7), yaw: Math.PI / 2, window: V(-33.6, 1.5, 7.9) });
    this.staff.push({ job: 'phone', pos: V(-29.55, 0, 7.6), yaw: Math.PI / 2, window: V(-33.6, 1.5, 7.9) });

    // ---- C1: IT, north. Racks winking away in the dark, and one who ducks when he comes round the corner
    this.room(-32.2, -25.6, -4.9, -1.1 - T, 's');
    this.window('x', C.z0, -1, O.c1Win, { blinds: { drop: 0.27, tilt: 0.6, wreck: 0.3, crooked: 0.14, seed: 67 } });
    this.door('x', C.z0, -1, O.c1Door, 'IT', 'Turn it off and on');
    this.put(this.barricade(45, 1), -26.85, 0, -1.3, Math.PI);
    this.darken('x', C.z0, -1, O.c1Win, -32.2, -25.6, [0.9, 1.3, 1.8, 2.4], this.gloom(-29.2, -2.9, 0x86aee0, 2.2), { off: 0.32, film: false });
    this.strip(-29.0, -3.0, 0);
    for (let i = 0; i < 3; i++) {
      const x = -31.4 + i * 0.95;
      this.box(0.8, 2.0, 0.8, x, 0, -4.4, this.M.dark);
      for (let k = 0; k < 9; k++) {
        this.box(0.7, 0.14, 0.02, x, 0.18 + k * 0.2, -3.99, this.M.frame);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.012), new THREE.MeshBasicMaterial({ color: [0x3aff7a, 0x39b0ff, 0xffb02e, 0xff3a2a][Math.floor(this.r() * 3.6)], transparent: true }));
        for (let q = 0; q < 4; q++) {
          const l = led.clone();
          l.position.set(x - 0.26 + q * 0.06 + (this.r() < 0.3 ? 0.2 : 0), 0.25 + k * 0.2, -3.975);
          this.group.add(l);
        }
      }
    }
    this.desk(-28.6, -4.3, 0, 0x163a5c);
    this.staff.push({ job: 'dive', pos: V(-29.6, 0, -1.84), yaw: Math.PI, window: V(-29.6, 1.5, -1.1) });

    // ---- C2: accounts, south. Nobody left in there; the blinds torn down, a hand's been dragged across the glass
    this.room(-28.9, -22.2, 1.3 + T, 4.8, 'n');
    this.darken('x', C.z1, 1, O.c2Win, -28.9, -22.2, [0.6, 1.2, 1.9, 2.6], this.gloom(-25.9, 3.0, 0xcfe0e6, 0.8), { off: 0.42, on: 0.06, kind: 'failing', lampOn: 7, tube: this.strip(-25.9, 3.0, 0, true) });
    this.window('x', C.z1, 1, O.c2Win, { blinds: { drop: 0.7, tilt: 0.9, wreck: 0.6, crooked: 0.42, seed: 71 } });
    this.mark('smear', 0.42, 0.52, -25.75, 1.5, 1.3 + T / 2 - 0.02, 'n');
    this.mark('hand', 0.3, 0.34, -26.7, 1.42, 1.3 + T / 2 - 0.02, 'n', 0.25);
    this.door('x', C.z1, 1, O.c2Door, 'ACCOUNTS', 'Receivable');
    this.desk(-25.2, 4.2, Math.PI);
    this.toss(officeChair(), -26.4, 0.26, 3.2, 0, 1.2, 1.5);
    this.put(fileCabinet(0.5, 1.3, 0.62, 4), -28.5, 0, 4.2, Math.PI / 2);
  }

  /** The store cupboard off B, where the man's waiting: shelves, the cleaner's things, a bulb that's gone. */
  private buildStore(): void {
    const M = this.M;
    this.room(-38.2, -36 - T, 2.5, 4.6, 'e');
    this.door('z', HALL.B.x0, -1, this.O.store, 'STORE', 'Keep locked', undefined, false);
    const sh = shelfUnit(1.9, 0.4, 2.0, 4);
    this.put(sh, -37.95, 0, 3.55, Math.PI / 2);
    const tops = shelfTops(2.0, 4);
    for (let i = 0; i < 4; i++) {
      this.put(i % 2 ? rollPack() : cardboardBox(0.36, 0.26, 0.3), -37.95, tops[i] ?? 0.4, 2.95 + i * 0.12, 0.2);
      this.put(cleanerJug([0xf2d22a, 0x2a8ad8, 0xd8302a, 0x2ab84a][i]), -37.95, tops[i] ?? 0.4, 3.9 + (i % 2) * 0.2, i);
    }
    this.put(broom(), -37.9, 0, 4.42, 0.4);
    // Its door, hinged at the north edge, opening out into the hallway
    const w = STORE.z1 - STORE.z0 - 0.08;
    const pivot = new THREE.Group();
    pivot.position.set(STORE.x - 0.03, 0.01, STORE.z0 + 0.04);
    const leaf = doorLeaf(w, 2.06, 0x7d674c, 1);
    leaf.position.set(0, 0, w / 2);
    pivot.add(leaf);
    this.group.add(pivot);
    this.live.add(pivot);
    leaf.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.userData.surface = 'wood';
        this.shootables.push(c);
      }
    });
    this.storeDoor = pivot;
    this.storeCollider = this.block(STORE.x - 0.12, 0, STORE.z0, STORE.x, 2.1, STORE.z1);
    void M;
  }

  // --------------------------------------------------------------- hallway A

  /** Lumps of a tile that's come down, and the dust off it. */
  private fallenTile(x: number, z: number, n = 5): void {
    for (let i = 0; i < n; i++) {
      const w = 0.12 + this.r() * 0.32;
      const d = 0.1 + this.r() * 0.26;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.018, d), this.r() < 0.4 ? this.M.stained : this.M.tile);
      m.position.set(x + (this.r() - 0.5) * 0.9, 0.012 + i * 0.006, z + (this.r() - 0.5) * 0.7);
      m.rotation.set((this.r() - 0.5) * 0.16, this.r() * 3, (this.r() - 0.5) * 0.16);
      this.group.add(m);
    }
    this.mark('dirt', 1.5, 1.5, x, 0.005, z, 'up', this.r() * 6);
  }

  private shells(x: number, z: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.024, 7), this.M.brass);
      c.position.set(x + (this.r() - 0.5) * 1.1, 0.007, z + (this.r() - 0.5) * 0.7);
      c.rotation.set(Math.PI / 2, 0, this.r() * 6);
      this.group.add(c);
    }
  }

  private shards(x: number, z: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const g = new THREE.CircleGeometry(0.02 + this.r() * 0.05, 3);
      const m = new THREE.Mesh(g, this.M.glass);
      m.position.set(x + (this.r() - 0.5) * 1.0, 0.008 + this.r() * 0.004, z + (this.r() - 0.5) * 0.5);
      m.rotation.set(-Math.PI / 2 + (this.r() - 0.5) * 0.2, 0, this.r() * 6);
      this.group.add(m);
    }
  }

  private notices(): HTMLCanvasElement {
    return cv(384, 256, (g) => {
      const r = rng(77);
      g.fillStyle = '#92643b';
      g.fillRect(0, 0, 384, 256);
      for (let i = 0; i < 600; i++) {
        g.fillStyle = `rgba(50,26,8,${r() * 0.28})`;
        g.fillRect(r() * 384, r() * 256, 2, 2);
      }
      const bits: [number, number, number, number, string, string][] = [
        [14, 16, 112, 92, '#f3f1ea', 'IN CASE OF\nRAID: PLEASE\nREMAIN ON\nYOUR CALL'],
        [142, 20, 98, 74, '#f6e27a', 'WHO KEEPS\nTAKING MY\nLUNCH\n- Priya'],
        [256, 14, 112, 108, '#cfe6f6', 'LEAK IN\nCORRIDOR A\nreported x9\nreported x10'],
        [34, 124, 134, 110, '#f3f1ea', 'TARGETS WK 32\nTeam A  41%\nTeam B  38%\nRavi   212%'],
        [196, 134, 150, 100, '#f6c6c6', 'LOST: one\nheadset, blue\nREWARD:\none samosa']
      ];
      for (const [x, y, w, h, col, text] of bits) {
        g.save();
        g.translate(x + w / 2, y + h / 2);
        g.rotate((r() - 0.5) * 0.12);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(-w / 2 + 3, -h / 2 + 3, w, h);
        g.fillStyle = col;
        g.fillRect(-w / 2, -h / 2, w, h);
        g.fillStyle = '#20222a';
        g.font = 'bold 14px Arial';
        text.split('\n').forEach((l, i) => g.fillText(l, -w / 2 + 8, -h / 2 + 25 + i * 19));
        g.fillStyle = '#c62828';
        g.beginPath();
        g.arc(0, -h / 2 + 6, 4, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    });
  }

  private dressA(): void {
    const N = 14; // the north wall's face
    const S = 16.4;
    this.hangSign(['CALL FLOOR 2   →', '←   LIFTS · STAIRS'], -51.9, 15.2, -Math.PI / 2, 1.7);
    this.put(wallBoard(this.notices(), 1.3, 0.86, { frame: 0x5a3a20 }), -52.6, 1.6, N + 0.01, 0);
    this.put(fireExtinguisher(), -54.4, 0, S - 0.02, Math.PI);
    this.put(fireAlarm(), -53.8, 1.45, S - 0.03, Math.PI);
    this.put(wallArt('thumbsup'), -49.9, 1.62, N + 0.03, 0);
    this.put(wallArt('coast'), -47.2, 1.62, N + 0.03, 0).rotation.z = 0.19;
    this.put(wallClock(), -45.4, 2.32, S - 0.01, Math.PI);
    this.put(poster('teamwork'), -37.4, 1.6, N + 0.012, 0);
    this.put(flowerPot('bushy'), -53.9, 0, N + 0.34, 0, [0.45, 0.6, 0.45]);
    // The other of the pair, over on its side with its soil out
    this.toss(flowerPot('dying'), -48.4, 0.2, N + 0.42, 0, 0.7, 1.45);
    this.mark('dirt', 1.0, 0.8, -48.9, 0.005, N + 0.6, 'up', 0.4);
    // A row of chairs for people waiting, one of them on its back
    for (let i = 0; i < 3; i++) this.put(taskChair(0x3d4d5c), -46.5 + i * 0.02 - i * 0.72, 0, N + 0.38, Math.PI + (this.r() - 0.5) * 0.7, i === 1 ? undefined : [0.5, 0.9, 0.5]);
    this.toss(officeChair(), -44.4, 0.27, 15.75, 0, 0.8, 1.52);
    this.block(-44.85, 0, 15.5, -43.95, 0.55, 16.05);
    this.put(trashCan(), -52.1, 0, S - 0.24);
    this.toss(trashCan(), -45.9, 0.15, 15.3, 0, 0.5, Math.PI / 2);
    this.put(scatteredPaper(10, 0.9), -45.5, 0.004, 15.4);
    this.put(scatteredPaper(7, 1.2), -51.0, 0.004, 15.1, 1);
    this.put(scatteredPaper(8, 1.0), -36.6, 0.004, 15.3, 2);
    this.toss(sodaCan(), -46.4, 0.034, 15.05, 0, 0.3, Math.PI / 2);
    this.toss(deskPhone(), -50.3, 0.04, 14.7, 0, 1.1, 0);
    this.group.add(cable([V(-50.3, 0.03, 14.7), V(-50.6, 0.012, 14.95), V(-51.0, 0.012, 14.8), V(-51.3, 0.012, 15.05)], 0.006));
    this.toss(headset(), -47.8, 0.03, 15.7, 0, 0.8, 0.3);
    this.toss(mug(0xb4463c), -43.6, 0.045, 14.6, 0, 0.4, Math.PI / 2);
    this.put(spilledCoffee(), -43.45, 0.004, 14.75, 0.5);

    // ---- The split pipe: tiles down, water coming through, everything anybody's put under it
    this.leaks.push(new WaterLeak(this.group, { x: -41.35, z: 15.32, top: H + 0.32, kind: 'stream', radius: 1.15 }));
    this.leaks.push(new WaterLeak(this.group, { x: -40.7, z: 14.75, top: H, kind: 'drip', radius: 0.55, every: 0.9 }));
    this.leaks.push(new WaterLeak(this.group, { x: -42.45, z: 15.8, top: H, kind: 'drip', radius: 0, floor: 0.39, every: 0.7 }));
    this.put(mopBucket(), -42.45, 0, 15.8, 0.5, [0.44, 0.45, 0.36]);
    this.put(wetFloorSign(), -43.35, 0, 14.95, -Math.PI / 2 + 0.3);
    this.toss(wetFloorSign(), -39.7, 0.06, 15.9, Math.PI / 2, 0, 0.7);
    this.put(janitorCart(), -39.3, 0, N + 0.32, 0.06, [1.35, 0.95, 0.5]);
    this.mark('wetrun', 1.6, 2.3, -41.6, 1.55, N + 0.004, 's');
    this.mark('wetrun', 1.2, 2.4, -41.2, 1.5, S - 0.004, 'n');
    this.mark('damp', 1.8, 1.2, -42.1, 2.1, N + 0.005, 's');
    this.fallenTile(-41.0, 15.0, 8);
    this.fallenTile(-42.1, 14.6, 5);
    this.fallenTile(-46.9, 15.0, 4);
    // Wiring let down through the hole
    const drop = V(-40.75, 1.72, 15.66);
    this.group.add(cable([V(-40.6, H + 0.3, 15.5), V(-40.7, H - 0.1, 15.6), V(-40.68, 2.1, 15.72), drop], 0.011));
    this.group.add(cable([V(-40.4, H + 0.3, 15.4), V(-40.38, H - 0.3, 15.45), V(-40.5, 2.2, 15.5), V(-40.45, 1.95, 15.42)], 0.009));
    this.sparks.push(drop);
    const hung = new THREE.Mesh(new THREE.BoxGeometry(TILE - 0.05, 0.016, TILE - 0.05), this.M.stained);
    hung.position.set(-41.95, H - 0.22, 15.05);
    hung.rotation.z = 1.05;
    this.group.add(hung);
    // Boxes, a toolbox's worth of a repair nobody finished
    for (const [x, y, z, w, t] of [[-36.9, 0, 15.98, 0.55, 0.1], [-36.35, 0, 15.95, 0.5, -0.2], [-36.62, 0.42, 15.97, 0.5, 0.3]]) this.put(cardboardBox(w, 0.42, 0.4), x, y, z, t);
    this.block(-37.2, 0, 15.72, -36.05, 0.8, 16.25);
    // The corner: which way
    this.hangSign(['CALL FLOOR 2', '←  THIS WAY'], -36.3, 15.2, -Math.PI / 2, 1.4);
    this.put(wallArt('upperfloor'), -34.6, 1.62, S - 0.03, Math.PI);
    this.put(flowerPot('tall'), -34.0, 0, S - 0.42, 0, [0.5, 0.7, 0.5]);
    this.put(vent(0.7, 0.3), -48.6, 2.45, N + 0.02, 0);
    this.mark('crack', 1.2, 1.2, -38.6, 2.1, N + 0.004, 's');
    this.lamp(-39.3, 17.4, 2.2, 5, 0xffd9a0);
    this.emergency(-43.6, N, 0);
    this.emergency(-35.0, S, Math.PI);
  }

  // --------------------------------------------------------------- hallway B

  private dressB(): void {
    const W = -36;
    const E = -33.6;
    // One tube on the blink over the middle of it, and that's all there is
    this.flickering.push(new FlickeringLight(this.group, V(-34.8, H - 0.12, 9.2), 6.5, 8.5));
    this.live.add(this.flickering[0].fixture);
    this.flickering.push(new FlickeringLight(this.group, V(-34.8, H - 0.12, 2.6), 5.5, 7.5, 0xe8d8c0));
    this.live.add(this.flickering[1].fixture);
    // A panel down off its wires at one end, swinging
    const hang = new THREE.Group();
    hang.position.set(-35.55, H + 0.12, 12.4);
    const panel = new THREE.Group();
    this.box(0.54, 0.06, 1.14, 0, -0.5, 0.5, this.M.dead, panel);
    this.box(0.46, 0.01, 1.05, 0, -0.508, 0.5, this.M.alu, panel);
    panel.rotation.x = 0.4;
    hang.add(panel);
    for (const s of [-0.2, 0.2]) hang.add(cable([V(s, 0.3, 0), V(s * 1.1, -0.1, 0.12), V(s, -0.38, 0.25)], 0.008));
    this.group.add(hang);
    this.live.add(hang);
    this.swing = hang;
    this.sparks.push(V(-35.5, H - 0.2, 12.6));
    // The cabinet somebody tipped over to slow them down: round it, or over
    const cab = fileCabinet(0.5, 1.5, 0.66, 4);
    this.toss(cab, -33.62, 0.28, 12.15, 0, 0.1, Math.PI / 2);
    this.block(-35.1, 0, 11.78, -33.6, 0.56, 12.5);
    this.put(scatteredPaper(14, 1.0), -35.0, 0.005, 11.3);
    this.put(paperStack(10, 0.25), -34.6, 0.005, 11.5, 0.6);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.32), new THREE.MeshLambertMaterial({ color: [0xc9a15a, 0x8fa9b8, 0xb86a5a, 0xc9a15a][i] }));
      f.position.set(-35.3 + i * 0.36, 0.012 + i * 0.002, 11.55 - (i % 2) * 0.4);
      f.rotation.y = this.r() * 3;
      this.group.add(f);
    }
    // Drips, all the way along
    this.leaks.push(new WaterLeak(this.group, { x: -34.95, z: 8.75, top: H, kind: 'drip', radius: 0.75, every: 1.3 }));
    this.leaks.push(new WaterLeak(this.group, { x: -35.6, z: 11.9, top: H, kind: 'drip', radius: 0.45, every: 1.9 }));
    this.mark('wetrun', 1.1, 2.2, E - 0.004, 1.6, 5.4, 'w');
    this.mark('damp', 1.4, 1.1, W + 0.005, 2.1, 10.6, 'e');
    this.mark('crack', 1.4, 1.4, W + 0.004, 1.9, 12.3, 'e');
    this.fallenTile(-34.9, 8.6, 6);
    this.fallenTile(-34.6, 1.6, 4);
    this.toss(taskChair(0x3a2c2c), -35.55, 0.28, 10.35, 0, 1.9, 1.5);
    this.block(-35.95, 0, 10.05, -35.2, 0.5, 10.7);
    this.put(waterCooler(), E - 0.27, 0, 12.95, -Math.PI / 2, [0.4, 1.3, 0.4]);
    this.put(wallArt('together'), E - 0.03, 1.62, 4.0, -Math.PI / 2).rotation.z = -0.24;
    this.put(electricalBox(0.6, 0.8), W, 1.5, 11.3, Math.PI / 2);
    this.put(fireExtinguisher(), W + 0.02, 0, 10.0, Math.PI / 2);
    this.put(poster('safety'), W + 0.012, 1.6, 1.9, Math.PI / 2);
    this.put(coatStand(), -35.7, 0, 0.55, 0.5, [0.4, 1.6, 0.4]);
    this.put(book('persuade'), -34.2, 0.005, 9.9, 0.7);
    this.toss(chipsBox(), -35.5, 0.0, 9.0, 0, 0.9, 0);
    for (const [x, z] of [[-34.5, 6.0], [-34.2, 5.2]]) this.shells(x, z, 6);
    for (const [y, z] of [[1.7, 4.9], [1.45, 4.62], [1.9, 5.3]]) this.mark('hole', 0.09, 0.09, E - 0.005, y, z, 'w');
    this.hangSign(['CALL FLOOR 2   →', '←   STORE'], -34.8, 1.15, 0, 1.5);
    this.emergency(W, 6.75, Math.PI / 2);
    this.emergency(E, 2.0, -Math.PI / 2);
  }

  // --------------------------------------------------------------- hallway C

  private dressC(): void {
    const N = -1.1;
    const S = 1.3;
    this.flickering.push(new FlickeringLight(this.group, V(-27.0, H - 0.12, 0.1), 6.5, 8.5, 0xe2e8dd));
    this.live.add(this.flickering[2].fixture);
    this.emergency(-31.7, S, Math.PI);
    // Water down the wall and out across the tiles
    this.leaks.push(new WaterLeak(this.group, { x: -30.4, z: -0.72, top: H + 0.2, kind: 'stream', radius: 0.95 }));
    this.leaks.push(new WaterLeak(this.group, { x: -25.0, z: 0.35, top: H, kind: 'drip', radius: 0.6, every: 1.5 }));
    this.mark('wetrun', 1.7, 2.6, -32.4, 1.45, N + 0.004, 's');
    this.mark('damp', 1.8, 1.4, -32.5, 2.0, N + 0.005, 's');
    this.mark('wetrun', 0.7, 2.2, -28.05, 1.6, N + 0.004, 's');
    this.fallenTile(-30.1, -0.2, 7);
    this.fallenTile(-25.2, 0.2, 4);
    // Blood: a trail of it, dragged off toward the call floor
    this.mark('drag', 1.0, 2.9, -26.2, 0.006, 0.45, 'up', -Math.PI / 2 + 0.06);
    this.mark('drag', 0.9, 2.6, -23.5, 0.006, 0.32, 'up', -Math.PI / 2 - 0.05);
    this.mark('spray', 0.9, 0.9, -24.7, 1.35, S - 0.004, 'n');
    this.mark('hand', 0.24, 0.27, -22.6, 1.18, S - 0.004, 'n', -0.4);
    this.mark('smear', 0.36, 0.5, -21.9, 1.05, S - 0.004, 'n', -0.9);
    for (const [x, y] of [[-24.9, 1.6], [-24.5, 1.25], [-22.9, 1.7], [-21.4, 1.5], [-21.1, 1.95]]) this.mark('hole', 0.09, 0.09, x, y, S - 0.005, 'n');
    for (const [x, y] of [[-24.8, 1.8], [-22.3, 1.4], [-21.7, 1.62]]) this.mark('hole', 0.09, 0.09, x, y, N + 0.005, 's');
    this.mark('crack', 1.5, 1.5, -23.6, 1.9, N + 0.004, 's');
    this.shells(-22.6, 0.4, 9);
    this.shells(-24.6, -0.1, 7);
    this.shards(-26.2, 0.98, 16);
    // What they tried to stop them with: a desk on its side, shot through, a cabinet
    const d = officeDesk(1.5);
    this.toss(d, -21.35, 0.375, -0.64, Math.PI / 2, 0.22, 0);
    this.block(-22.1, 0, -1.1, -20.6, 0.8, -0.32);
    this.put(fileCabinet(0.5, 1.3, 0.62, 4), -20.25, 0, -0.76, 0, [0.5, 1.3, 0.62]);
    this.toss(officeChair(), -22.6, 0.27, -0.72, 0, 2.2, 1.52);
    this.toss(printer(), -20.0, 0.02, 0.95, 0.1, 0.8, 0);
    this.put(scatteredPaper(12, 1.1), -22.6, 0.007, 0.3);
    this.put(scatteredPaper(8, 0.9), -29.0, 0.005, 0.4, 0.6);
    this.put(rubblePile(0.5), -31.6, 0, 0.98, 0.4);
    this.put(poster('employee'), -29.6, 1.6, S - 0.012, Math.PI);
    this.put(poster('hang'), -31.4, 1.6, S - 0.012, Math.PI).rotation.z = 0.12;
    this.put(wallArt('dial'), -24.7, 1.62, N + 0.03, 0);
    this.put(stickyNotes(3), -27.95, 1.4, N + 0.01, 0);
    this.put(flowerPot('dying'), -33.1, 0, S - 0.36, 0, [0.45, 0.6, 0.45]);
    this.put(fireAlarm(), -19.4, 1.45, S - 0.03, Math.PI);
    this.put(warnPlate('AUTHORISED STAFF ONLY', 0.6, 0.2), -19.5, 1.75, N + 0.012, 0);
    this.hangSign(['CALL FLOOR 2', 'QUIET PLEASE'], -20.6, 0.1, Math.PI / 2, 1.5);
    // Somebody who got this far
    this.staff.push({ job: 'wounded', pos: V(-22.4, 0, 1.12), yaw: 0 });
  }

  // ------------------------------------------------------------------- fold

  /** Bake everything fixed down to a mesh per look per stretch of hallway. */
  private fold(): void {
    for (const l of this.leaks) this.live.add(l.group);
    const roots: THREE.Object3D[] = [];
    for (const c of [...this.group.children]) {
      if (this.live.has(c) || (c as THREE.Light).isLight) continue;
      roots.push(c);
    }
    // Walls and floors are built in world space (origin at zero): give the fold somewhere to put them by
    for (const o of roots) {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.position.lengthSq() > 0) continue;
      m.geometry.computeBoundingBox();
      const c = m.geometry.boundingBox!.getCenter(new THREE.Vector3());
      m.geometry.translate(-c.x, -c.y, -c.z);
      m.position.copy(c);
    }
    const occ = new Set(this.occluders);
    this.shootables = mergeStatic(this.group, roots, this.shootables, { cell: 20 });
    // (vision tests want the walls: the folded pieces made of them stand in for the ones that went)
    this.occluders = occ.size ? this.group.children.filter((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === this.M.wall) : [];
  }
}
