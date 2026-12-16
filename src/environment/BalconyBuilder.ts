import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Collider } from './OfficeLevelBuilder';
import { ceilingTileCanvas } from './OfficeLevelBuilder';
import { BreakableGlass } from './BreakableGlass';
import {
  officeChair, trashCan, paperStack, flowerPot, wallArt, coffeeTable, waterCooler, roomSign,
  scatteredPaper, spilledCoffee, fireAlarm
} from './OfficeProps';
import { wallBoard, wallClock, fireExtinguisher } from './Dressing';
import { hoseReel, doorSign, ecMug } from './Level13Props';
import { mergeStatic } from './mergeStatic';
import { atriumTree, droppedBag } from './AtriumTree';

/**
 * The gallery: the first floor's walkway along the top of the atrium, the
 * morning they come in through the front. Between the call floor (Level 1)
 * and the office proper (Level 2).
 *
 *  - The way in (x ±1.25, z 1.8..6.6): the top landing of stairwell B, up
 *    from the ground-floor corridor, and its fire door out onto the gallery.
 *    One of them is leaning on the rail dead ahead, watching the floor below.
 *  - The gallery (x -7..24, z -1.4..1.8, floor y 0): carpet, office doors
 *    along the back wall, a glass balustrade along the front. The door at
 *    the east end is the way on.
 *  - The atrium (floor y -5.4): the café, the reception island, the lift
 *    lobby under the far gallery and the lounge round the big planter —
 *    overrun. A skylight over the lot.
 *
 * Same conventions as the other builders: a box's `y` is its base.
 */

export interface Post {
  pos: THREE.Vector3;
  yaw: number;
}

export interface BalconyData {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  /** Kept out of the physics: walls only Ravi meets (the balustrade's full height, so he can't vault it). */
  guards: Collider[];
  playerSpawn: THREE.Vector3;
  playerSpawnYaw: number;
  /** The one leaning on the rail, and the pane in front of him. */
  lookout: Post;
  kickPane: BreakableGlass;
  /**
   * The top rail over that pane, in two halves each hung off its post (x = -1 and x = 1,
   * the rail's height): the kick tears them out of the middle and they're wrenched out
   * over the drop. Each half runs from its post toward the other (+x for the first).
   */
  kickRail: THREE.Object3D[];
  /** Floor level down in the atrium. */
  lowerY: number;
  /** The door at the end of the gallery: its leaf (hinged), and where it is. */
  exitPivot: THREE.Object3D;
  exitAt: THREE.Vector3;
  /** The stairwell's fire door he comes out of (hinged at its west edge, swings out onto the gallery). */
  entryPivot: THREE.Object3D;
  /** The arcade door under the gallery the staff come out of to rush the man at its foot. */
  rushFrom: THREE.Vector3;
  /** Fires burning below, and the lights that go with them. */
  fires: { at: THREE.Vector3; size: number; light: THREE.PointLight }[];
  /** The alarm beacons. */
  strobes: { light: THREE.PointLight; mat: THREE.MeshBasicMaterial; phase: number }[];
  /** The ceiling panel hanging off its wires over the gallery. */
  sparkAt: THREE.Vector3;
  /** The atrium's lockdown screen (its emissive pulses). */
  screen: THREE.MeshBasicMaterial;
  /** Below: the doors staff come out of, the routes they run, the exits. */
  runnerPaths: THREE.Vector3[][];
  /** Below: the men in it, where they stand. */
  hostageGuard: Post;
  hostages: Post[];
  hunters: THREE.Vector3[][];
  thrower: Post;
  /** Below and on the gallery: the ones already dead, and the ones hiding. */
  corpses: Post[];
  cowering: Post[];
}

const T = 0.22;
const L = -5.4; // atrium floor
const GX0 = -7;
const GX1 = 24;
const RAIL_Z = -1.4;
const BACK_Z = 1.8;
const GH = 3.2; // gallery ceiling
const FAR_GAL = -14; // far gallery's edge
const FAR_Z = -20;
const ROOF = 9.6;
const ENTRY = { x0: -1.25, x1: 1.25, z1: 6.6 };
/** The fire door out of the stairwell: its opening in the gallery's back wall. */
const FD = { x0: -0.58, x1: 0.58, h: 2.2 };

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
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
function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// ------------------------------------------------------------------ canvases

/** Pale porcelain, 80 cm tiles, each a shade off its neighbours, the grout fine. */
function stoneCanvas(): HTMLCanvasElement {
  const r = rng(91);
  return cv(512, 512, (g) => {
    const n = 4;
    const s = 512 / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const v = 196 + Math.floor(r() * 14);
        g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
        g.fillRect(i * s, j * s, s, s);
        for (let k = 0; k < 40; k++) {
          g.fillStyle = `rgba(${120 + r() * 60},${118 + r() * 60},${112 + r() * 60},0.08)`;
          g.beginPath();
          g.arc(i * s + r() * s, j * s + r() * s, 2 + r() * 10, 0, Math.PI * 2);
          g.fill();
        }
      }
    g.strokeStyle = 'rgba(90,88,84,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      g.beginPath();
      g.moveTo(i * s, 0);
      g.lineTo(i * s, 512);
      g.moveTo(0, i * s);
      g.lineTo(512, i * s);
      g.stroke();
    }
  });
}

/** Charcoal loop pile with a faint blue fleck. */
function carpetCanvas(): HTMLCanvasElement {
  const r = rng(17);
  return cv(256, 256, (g) => {
    g.fillStyle = 'rgb(58,62,72)';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5000; i++) {
      const v = 40 + r() * 50;
      g.fillStyle = `rgba(${v},${v + 4},${v + 14},0.5)`;
      g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
    }
    // A runner stripe every so often
    g.fillStyle = 'rgba(30,34,42,0.35)';
    g.fillRect(0, 120, 256, 16);
  });
}

/** Escalator treads: the grooves, and the yellow edge on each. */
function treadCanvas(): HTMLCanvasElement {
  return cv(128, 128, (g) => {
    g.fillStyle = '#5a5e64';
    g.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 6) {
      g.fillStyle = '#3c3f44';
      g.fillRect(x, 0, 3, 128);
    }
    g.fillStyle = '#e8c23a';
    g.fillRect(0, 0, 128, 10);
    g.fillRect(0, 0, 8, 128);
    g.fillRect(120, 0, 8, 128);
  });
}

/** The lockdown notice on the atrium screen: white on red, no flourishes. */
function lockdownCanvas(): HTMLCanvasElement {
  return cv(1024, 384, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 384);
    grd.addColorStop(0, '#b3121b');
    grd.addColorStop(1, '#6e0a10');
    g.fillStyle = grd;
    g.fillRect(0, 0, 1024, 384);
    // Warning triangle
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(150, 80);
    g.lineTo(250, 260);
    g.lineTo(50, 260);
    g.closePath();
    g.fill();
    g.fillStyle = '#b3121b';
    g.fillRect(142, 130, 16, 80);
    g.fillRect(142, 222, 16, 18);
    g.fillStyle = '#fff';
    g.font = 'bold 120px Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillText('LOCKDOWN', 300, 150);
    g.font = 'bold 44px Arial, sans-serif';
    g.fillText('SHELTER IN PLACE  ·  DO NOT USE LIFTS', 300, 262);
    // LED pitch
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let x = 0; x < 1024; x += 4) g.fillRect(x, 0, 1, 384);
    for (let y = 0; y < 384; y += 4) g.fillRect(0, y, 1024, 1);
  });
}

/** Café menu board: chalk on black. */
function menuCanvas(): HTMLCanvasElement {
  return cv(512, 256, (g) => {
    g.fillStyle = '#1b1c1d';
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#efe9dc';
    g.font = 'bold 34px Georgia, serif';
    g.fillText('THE DAILY GRIND', 24, 46);
    g.font = '22px Georgia, serif';
    const items = [['Flat white', '2.80'], ['Americano', '2.40'], ['Chai latte', '3.10'], ['Masala chai', '2.60'], ['Toastie', '4.50'], ['Samosa (2)', '2.20']];
    items.forEach(([a, b], i) => {
      const x = i < 3 ? 24 : 270;
      const y = 96 + (i % 3) * 48;
      g.fillText(a, x, y);
      g.fillText(b, x + 168, y);
    });
  });
}

/** A floor plan of the building for the directory pillar. */
/**
 * An office seen through its window from across the atrium: the ceiling's
 * light panels, the far wall, partitions and monitors, the blinds part down.
 * Dark: the same with the lights off and the blinds nearly shut.
 */
function officeWindowCanvas(lit: boolean, seed: number): HTMLCanvasElement {
  const r = rng(seed);
  return cv(256, 112, (g) => {
    const wall = lit ? '#d9d4c6' : '#2a2c30';
    g.fillStyle = wall;
    g.fillRect(0, 0, 256, 112);
    // ceiling band and its light panels
    g.fillStyle = lit ? '#efece4' : '#22242a';
    g.fillRect(0, 0, 256, 22);
    for (let x = 12; x < 256; x += 64) {
      g.fillStyle = lit ? '#fffef6' : '#3a3d44';
      g.fillRect(x, 6, 40, 8);
    }
    // the floor beyond, and desks with partitions and screens
    g.fillStyle = lit ? '#9fa3a6' : '#1b1c20';
    g.fillRect(0, 80, 256, 32);
    for (let x = 6; x < 256; x += 48 + Math.floor(r() * 10)) {
      g.fillStyle = lit ? '#7d8a96' : '#24262b';
      g.fillRect(x, 58, 40, 24);
      g.fillStyle = lit ? '#e8e2d4' : '#303238';
      g.fillRect(x - 2, 76, 46, 4);
      g.fillStyle = lit ? '#1f2a36' : '#111216';
      g.fillRect(x + 10, 64, 16, 11);
      if (lit && r() < 0.6) {
        g.fillStyle = '#6f9fd0';
        g.fillRect(x + 11, 65, 14, 9);
      }
    }
    // a door on the far wall now and then
    if (r() < 0.5) {
      g.fillStyle = lit ? '#8a6a48' : '#1d1712';
      g.fillRect(180 + r() * 40, 30, 18, 50);
    }
    // blinds: down some way, the slats
    const down = (lit ? 0.15 + r() * 0.45 : 0.75 + r() * 0.2) * 112;
    g.fillStyle = lit ? '#c9c4b5' : '#3a3c40';
    g.fillRect(0, 0, 256, down);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 3; y < down; y += 4) g.fillRect(0, y, 256, 1);
    g.fillStyle = lit ? '#a8a294' : '#2a2c30';
    g.fillRect(0, down - 2, 256, 3);
    // a sheen on the glass
    const sheen = g.createLinearGradient(0, 0, 256, 112);
    sheen.addColorStop(0, 'rgba(255,255,255,0.0)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0.16)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, 256, 112);
  });
}

function directoryCanvas(): HTMLCanvasElement {
  return cv(256, 512, (g) => {
    g.fillStyle = '#20252c';
    g.fillRect(0, 0, 256, 512);
    g.fillStyle = '#e9b23a';
    g.font = 'bold 26px Arial';
    g.fillText('DIRECTORY', 20, 44);
    g.fillStyle = '#d8dde3';
    g.font = '18px Arial';
    const rows = ['4  Executive', '3  Operations', '2  Call Floor B', '1  Call Floor A', '1  Gallery', 'G  Atrium · Café', 'G  Reception', 'B  Parking'];
    rows.forEach((t, i) => {
      g.fillText(t, 20, 96 + i * 46);
      g.fillStyle = 'rgba(216,221,227,0.2)';
      g.fillRect(20, 108 + i * 46, 216, 1);
      g.fillStyle = '#d8dde3';
    });
  });
}

/** Soot: a blackened ring for where something burnt. */
export function scorchTexture(): THREE.CanvasTexture {
  const c = cv(256, 256, (g) => {
    const grd = g.createRadialGradient(128, 128, 8, 128, 128, 126);
    grd.addColorStop(0, 'rgba(8,6,5,0.95)');
    grd.addColorStop(0.45, 'rgba(18,14,12,0.8)');
    grd.addColorStop(1, 'rgba(30,26,22,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const r = rng(5);
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(10,8,6,${0.25 + r() * 0.4})`;
      g.lineWidth = 1 + r() * 3;
      const a = r() * Math.PI * 2;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 30, 128 + Math.sin(a) * 30);
      g.lineTo(128 + Math.cos(a) * (70 + r() * 55), 128 + Math.sin(a) * (70 + r() * 55));
      g.stroke();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ builder

export class BalconyBuilder {
  private group = new THREE.Group();
  private props = new THREE.Group();
  private colliders: Collider[] = [];
  private guards: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private fires: BalconyData['fires'] = [];
  private strobes: BalconyData['strobes'] = [];
  private kickPane!: BreakableGlass;
  private kickRail: THREE.Object3D[] = [];
  private exitPivot = new THREE.Group();
  private entryPivot = new THREE.Group();
  private screenMat!: THREE.MeshBasicMaterial;
  private rand = rng(4242);

  private M = {
    wall: lam(0xdcd7cd),
    wallCool: lam(0xc9ccd0),
    cladding: lam(0xd2cdc3),
    skirting: lam(0x3e4045),
    ceiling: (() => {
      const t = tex(ceilingTileCanvas(), 24, 2);
      return new THREE.MeshLambertMaterial({ map: t, emissive: 0x5c5c58, emissiveMap: t });
    })(),
    soffit: lam(0xeeece6),
    stone: std(0xffffff, 0.28, 0.05, { map: tex(stoneCanvas(), 12, 7) }),
    carpet: new THREE.MeshLambertMaterial({ map: tex(carpetCanvas(), 24, 2) }),
    carpetEntry: new THREE.MeshLambertMaterial({ map: tex(carpetCanvas(), 2, 3) }),
    steel: std(0xc3c8ce, 0.25, 0.9),
    darkSteel: std(0x34383e, 0.45, 0.6),
    black: std(0x17181b, 0.5, 0.1),
    rubber: std(0x111113, 0.8),
    tread: std(0xffffff, 0.5, 0.4, { map: tex(treadCanvas(), 1, 14) }),
    glassVis: new THREE.MeshStandardMaterial({ color: 0xbcd6e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false }),
    frosted: new THREE.MeshStandardMaterial({ color: 0xe8eef0, roughness: 0.6, transparent: true, opacity: 0.75 }),
    door: lam(0x7a5f45),
    doorFrame: lam(0x5b5e63),
    fireDoor: lam(0x9a3a2f),
    wood: lam(0x8a6a48),
    woodDark: lam(0x4b3626),
    counter: std(0xe9e4da, 0.35),
    counterTop: std(0x26231f, 0.2, 0.1),
    tableTop: std(0xf0ede6, 0.3),
    sofa: std(0x6b2f2a, 0.95),
    sofaB: std(0x2f4a5c, 0.95),
    planter: std(0x3a3d40, 0.7),
    soil: lam(0x3b2a1e),
    leaf: lam(0x3f6b34),
    leafDark: lam(0x2c5126),
    trunk: lam(0x5a4330),
    led: new THREE.MeshBasicMaterial({ color: 0xfff7e6 }),
    ledCool: new THREE.MeshBasicMaterial({ color: 0xeef6ff }),
    window: new THREE.MeshBasicMaterial({ color: 0xcfd8de }),
    windowWarm: new THREE.MeshBasicMaterial({ color: 0xe8dcc0 }),
    sky: new THREE.MeshBasicMaterial({ color: 0xc7d3dc, transparent: true, opacity: 0.55, depthWrite: false }),
    exitGreen: new THREE.MeshBasicMaterial({ color: 0x18c060 }),
    water: new THREE.MeshStandardMaterial({ color: 0x9fb8c8, roughness: 0.02, metalness: 0.2, transparent: true, opacity: 0.45, depthWrite: false }),
    paper: lam(0xf2f0ea),
    shard: new THREE.MeshStandardMaterial({ color: 0xd6eef4, roughness: 0.05, transparent: true, opacity: 0.5, depthWrite: false })
  };

  build(): BalconyData {
    this.group.add(this.props);
    this.buildShell();
    this.buildBalustrade();
    this.buildGallery();
    this.buildEntry();
    this.buildExit();
    this.buildFarSide();
    this.buildCafe();
    this.buildReception();
    this.buildLounge();
    this.buildMess();
    this.buildDetail();
    this.buildLights();
    this.shootables = mergeStatic(this.group, [this.props], this.shootables, { cell: 14 });
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: this.glassPanes,
      guards: this.guards,
      playerSpawn: V(0, 0, 4.0),
      playerSpawnYaw: 0,
      lookout: { pos: V(0.1, 0, -0.8), yaw: 0 },
      kickPane: this.kickPane,
      kickRail: this.kickRail,
      lowerY: L,
      exitPivot: this.exitPivot,
      exitAt: V(GX1 - 0.3, 0, 0.2),
      entryPivot: this.entryPivot,
      rushFrom: V(12, L, 1.1),
      fires: this.fires,
      strobes: this.strobes,
      sparkAt: V(18.2, 2.55, -0.3),
      screen: this.screenMat,
      runnerPaths: [
        [V(4, L, 1.1), V(4, L, -3.6), V(2.4, L, -14.6), V(GX0 + 0.4, L, -17)],
        [V(12, L, 1.1), V(9.0, L, -4.2), V(8.2, L, -15.4), V(GX0 + 0.4, L, -17)],
        [V(20, L, 1.1), V(22.8, L, -3.6), V(22.8, L, -15.8), V(GX1 - 0.4, L, -17)],
        [V(12, L, 1.1), V(16.4, L, -4.0), V(16.8, L, -15.4), V(GX1 - 0.4, L, -17)],
        [V(4, L, 1.1), V(6.8, L, -4.6), V(16.2, L, -4.6), V(16.8, L, -15.6), V(GX1 - 0.4, L, -17)]
      ],
      hostageGuard: { pos: V(12.6, L, -13.4), yaw: Math.PI },
      hostages: [
        { pos: V(11.4, L, -10.6), yaw: Math.PI },
        { pos: V(12.6, L, -10.4), yaw: Math.PI },
        { pos: V(13.8, L, -10.7), yaw: Math.PI }
      ],
      hunters: [
        [V(2.5, L, -15.2), V(5.0, L, -10.2), V(-1.5, L, -14.2)],
        [V(21.8, L, -14.2), V(22.6, L, -4.4), V(16.8, L, -12.8)]
      ],
      thrower: { pos: V(15.6, L, -4.6), yaw: Math.PI * 0.85 },
      corpses: [
        { pos: V(-2.6, L, -9.6), yaw: 0.4 },
        { pos: V(13.6, L, -3.1), yaw: 2.2 },
        { pos: V(22.0, L, -11.0), yaw: -1.1 },
        { pos: V(4.6, L, -17.2), yaw: 1.9 },
        { pos: V(9.6, L, -18.2), yaw: -2.4 },
        { pos: V(15.4, 0, 0.9), yaw: -1.6 }
      ],
      cowering: [
        { pos: V(-5.3, L, -7.4), yaw: -Math.PI / 2 },
        { pos: V(-5.4, L, -9.6), yaw: -Math.PI / 2 },
        { pos: V(19.6, L, -11.4), yaw: 0.3 },
        { pos: V(23.2, L, -2.6), yaw: Math.PI / 2 }
      ]
    };
  }

  // ------------------------------------------------------------------ helpers

  private solid(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, opts: { collide?: boolean; surface?: string } = {}): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.userData.surface = opts.surface ?? 'concrete';
    this.group.add(m);
    this.shootables.push(m);
    if (opts.collide !== false) this.colliders.push({ box: new THREE.Box3(V(x - w / 2, y, z - d / 2), V(x + w / 2, y + h, z + d / 2)) });
    return m;
  }

  private box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, ry = 0, into: THREE.Object3D = this.props): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = ry;
    into.add(m);
    return m;
  }

  private place<O extends THREE.Object3D>(o: O, x: number, y: number, z: number, ry = 0, into: THREE.Object3D = this.props): O {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    into.add(o);
    return o;
  }

  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.colliders.push({ box: new THREE.Box3(V(Math.min(x0, x1), y0, Math.min(z0, z1)), V(Math.max(x0, x1), y1, Math.max(z0, z1))) });
  }

  private plane(w: number, h: number, mat: THREE.Material, x: number, y: number, z: number, rx: number, ry = 0, into: THREE.Object3D = this.props): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0, 'YXZ');
    into.add(m);
    return m;
  }

  // -------------------------------------------------------------------- shell

  private buildShell(): void {
    const M = this.M;
    // Gallery slab: the floor he walks on, its edge a white fascia over the drop
    this.solid(GX1 - GX0, 0.4, BACK_Z - RAIL_Z + 0.1, (GX0 + GX1) / 2, -0.4, (BACK_Z + RAIL_Z - 0.1) / 2, M.soffit);
    this.plane(GX1 - GX0, BACK_Z - RAIL_Z + 0.1, M.carpet, (GX0 + GX1) / 2, 0.002, (BACK_Z + RAIL_Z - 0.1) / 2, -Math.PI / 2);
    // Its underside, lit from below by the atrium
    this.box(GX1 - GX0, 0.02, BACK_Z - RAIL_Z, (GX0 + GX1) / 2, -0.44, (BACK_Z + RAIL_Z) / 2, M.soffit);

    // Atrium floor
    this.solid(GX1 - GX0, 0.4, BACK_Z - FAR_Z, (GX0 + GX1) / 2, L - 0.4, (BACK_Z + FAR_Z) / 2, M.cladding);
    this.plane(GX1 - GX0, BACK_Z - FAR_Z, M.stone, (GX0 + GX1) / 2, L + 0.002, (BACK_Z + FAR_Z) / 2, -Math.PI / 2);

    // Back wall of the gallery, either side of the stairwell's fire door
    this.wallX(GX0, FD.x0, BACK_Z + T / 2, 0, GH, M.wall, -1);
    this.wallX(FD.x1, GX1, BACK_Z + T / 2, 0, GH, M.wall, -1);
    this.solid(FD.x1 - FD.x0, GH - FD.h, T, 0, FD.h, BACK_Z + T / 2, M.wall);
    // Under the gallery: the arcade's back wall, the doors staff come out of
    this.wallX(GX0, GX1, BACK_Z + T / 2, L, -0.44 - L, M.wallCool, -1);
    for (const x of [4, 12, 20]) {
      this.box(1.8, 2.3, 0.05, x, L, BACK_Z - 0.03, M.black);
      this.box(2.0, 0.08, 0.08, x, L + 2.3, BACK_Z - 0.06, M.doorFrame);
      this.box(0.08, 2.3, 0.08, x - 0.94, L, BACK_Z - 0.06, M.doorFrame);
      this.box(0.08, 2.3, 0.08, x + 0.94, L, BACK_Z - 0.06, M.doorFrame);
      // Propped open: one leaf swung back against the wall
      this.box(0.04, 2.22, 0.88, x - 0.88, L, BACK_Z - 0.5, M.frosted, 0);
    }
    // Shopfront under the gallery: the café's back office, a print shop
    for (const [x, w, name] of [[8, 3.2, 'PRINT & POST'], [16, 3.2, 'THE DAILY GRIND · STORE']] as [number, number, string][]) {
      this.box(w, 2.5, 0.04, x, L, BACK_Z - 0.03, M.windowWarm);
      // Mullions, a stall riser, and the name over it
      for (let i = 0; i <= 3; i++) this.box(0.06, 2.6, 0.08, x - w / 2 + (i * w) / 3, L, BACK_Z - 0.06, M.darkSteel);
      this.box(w + 0.1, 0.32, 0.1, x, L, BACK_Z - 0.07, M.darkSteel);
      const sign = cv(512, 64, (g) => {
        g.fillStyle = '#262a2f';
        g.fillRect(0, 0, 512, 64);
        g.fillStyle = '#f0e6cf';
        g.font = 'bold 30px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(name, 256, 34);
      });
      this.plane(w, w / 8, new THREE.MeshBasicMaterial({ map: tex(sign) }), x, L + 2.85, BACK_Z - 0.04, 0, Math.PI);
    }

    // End walls, full height
    this.wallZ(FAR_Z, BACK_Z + T, GX0 - T / 2, L, ROOF - L, M.wall, 1);
    this.wallZ(FAR_Z, BACK_Z + T, GX1 + T / 2, L, ROOF - L, M.wall, -1);
    // The far wall
    this.wallX(GX0, GX1, FAR_Z - T / 2, L, ROOF - L, M.wall, 1);

    // Above the gallery: its ceiling, and the wall going on up to the roof
    this.plane(GX1 - GX0, BACK_Z - RAIL_Z + 0.2, M.ceiling, (GX0 + GX1) / 2, GH, (BACK_Z + RAIL_Z - 0.2) / 2, Math.PI / 2);
    this.box(GX1 - GX0, 0.5, 0.3, (GX0 + GX1) / 2, GH - 0.2, RAIL_Z - 0.15, M.soffit);
    this.box(GX1 - GX0, ROOF - GH - 0.3, 0.25, (GX0 + GX1) / 2, GH + 0.3, RAIL_Z - 0.2, M.cladding);
    // The second floor's windows onto the atrium, lit
    for (let x = GX0 + 2.5; x < GX1 - 1; x += 4.5) this.upperWindow(x, RAIL_Z - 0.34, -1, this.rand() < 0.75);

    // The skylight: a steel grid over glass, and the sky through it
    const sx = GX1 - GX0;
    const sz = RAIL_Z - FAR_GAL;
    this.plane(sx, sz, M.sky, (GX0 + GX1) / 2, ROOF, (RAIL_Z + FAR_GAL) / 2, Math.PI / 2);
    for (let x = GX0; x <= GX1 + 0.01; x += 2.35) this.box(0.12, 0.22, sz, x, ROOF - 0.22, (RAIL_Z + FAR_GAL) / 2, M.darkSteel);
    for (let z = FAR_GAL; z <= RAIL_Z + 0.01; z += 3.6) this.box(sx, 0.22, 0.12, (GX0 + GX1) / 2, ROOF - 0.22, z, M.darkSteel);
    // Two trusses across under it
    for (const z of [-10.2, -5.4]) {
      this.box(sx, 0.16, 0.16, (GX0 + GX1) / 2, ROOF - 1.2, z, M.darkSteel);
      for (let x = GX0 + 1; x < GX1; x += 2) {
        const d = this.box(0.06, 1.3, 0.06, x, ROOF - 1.25, z, M.darkSteel);
        d.rotation.z = (x % 4 < 2 ? 1 : -1) * 0.6;
      }
    }
    // Solid roof over the two galleries
    this.box(sx, 0.3, BACK_Z - RAIL_Z + 0.5, (GX0 + GX1) / 2, ROOF, (BACK_Z + RAIL_Z) / 2, M.cladding);
    this.box(sx, 0.3, FAR_GAL - FAR_Z, (GX0 + GX1) / 2, ROOF, (FAR_GAL + FAR_Z) / 2, M.cladding);

    // Columns under the gallery edge, and under the far one
    for (const x of [2.6, 11.2, 19.8]) {
      this.column(x, RAIL_Z + 0.35, L, -0.44);
      this.column(x, FAR_GAL - 0.35, L, -0.44);
    }
  }

  private wallX(x0: number, x1: number, z: number, y: number, h: number, mat: THREE.Material, face: number): void {
    this.solid(x1 - x0, h, T, (x0 + x1) / 2, y, z, mat);
    if (face) this.box(x1 - x0, 0.1, 0.02, (x0 + x1) / 2, y, z + face * (T / 2 + 0.01), this.M.skirting);
  }
  private wallZ(z0: number, z1: number, x: number, y: number, h: number, mat: THREE.Material, face: number): void {
    this.solid(T, h, z1 - z0, x, y, (z0 + z1) / 2, mat);
    if (face) this.box(0.02, 0.1, z1 - z0, x + face * (T / 2 + 0.01), y, (z0 + z1) / 2, this.M.skirting);
  }

  private column(x: number, z: number, y0: number, y1: number): void {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, y1 - y0, 20), this.M.cladding);
    c.position.set(x, (y0 + y1) / 2, z);
    this.group.add(c);
    this.shootables.push(c);
    this.block(x - 0.32, y0, z - 0.32, x + 0.32, y1, z + 0.32);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 20), this.M.darkSteel);
    ring.position.set(x, y0 + 0.06, z);
    this.props.add(ring);
    const cap = ring.clone();
    cap.position.y = y1 - 0.06;
    this.props.add(cap);
  }

  // --------------------------------------------------------------- balustrade

  private buildBalustrade(): void {
    const M = this.M;
    const H = 1.08;
    for (let x = GX0; x < GX1 - 0.01; x += 2) {
      const x1 = Math.min(GX1, x + 2);
      const pane = new BreakableGlass(x1 - x - 0.06, H - 0.1, 'x', false);
      pane.group.position.set((x + x1) / 2, 0.06 + (H - 0.1) / 2, RAIL_Z);
      this.group.add(pane.group);
      this.shootables.push(pane.mesh);
      this.glassPanes.push(pane);
      pane.colliderIndex = this.colliders.length;
      this.colliders.push({ box: new THREE.Box3(V(x, 0, RAIL_Z - 0.06), V(x1, H, RAIL_Z + 0.06)), glass: pane });
      if (x === -1) this.kickPane = pane;
      // Posts between the panes
      this.box(0.05, H, 0.05, x, 0, RAIL_Z, M.steel);
    }
    this.box(0.05, H, 0.05, GX1 - 0.03, 0, RAIL_Z, M.steel);
    // The shoe the glass stands in, and the rail along the top
    this.box(GX1 - GX0, 0.08, 0.1, (GX0 + GX1) / 2, 0, RAIL_Z, M.darkSteel);
    // (in three: either side of the kick pane, merged with the rest; over it, two halves
    // on their own, hung off the posts, so the kick can tear them out)
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, GX1 - GX0, 10), M.steel);
    rail.rotation.z = Math.PI / 2;
    rail.position.set((GX0 + GX1) / 2, H + 0.02, RAIL_Z);
    for (const [a, b] of [[GX0, -1], [1, GX1]]) {
      const part = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, b - a, 10), M.steel);
      part.rotation.z = Math.PI / 2;
      part.position.set((a + b) / 2, H + 0.02, RAIL_Z);
      this.props.add(part);
    }
    for (const s of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(-s, H + 0.02, RAIL_Z);
      const half = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.0, 10), M.steel);
      half.rotation.z = Math.PI / 2;
      half.position.x = s * 0.5;
      pivot.add(half);
      // the torn end: a ragged sleeve where the two halves were joined
      const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.06, 10), M.darkSteel);
      joint.rotation.z = Math.PI / 2;
      joint.position.x = s * 0.97;
      pivot.add(joint);
      this.group.add(pivot);
      this.kickRail.push(pivot);
    }
    // Ravi meets it full height: nobody vaults a balcony rail by accident
    this.guards.push({ box: new THREE.Box3(V(GX0, 0, RAIL_Z - 0.08), V(GX1, 2.6, RAIL_Z + 0.08)) });

    // The far gallery's balustrade: drawn only
    this.box(GX1 - GX0, 1.05, 0.03, (GX0 + GX1) / 2, 0, FAR_GAL, M.glassVis);
    const rail2 = rail.clone();
    rail2.position.z = FAR_GAL;
    this.props.add(rail2);
  }

  // ----------------------------------------------------------------- gallery

  private buildGallery(): void {
    const M = this.M;
    const wallFace = BACK_Z - 0.01;
    // Office doors along the back wall: closed, frosted sidelights, a sign each
    const doors: [number, string, string][] = [
      [-4.6, 'MEETING 3', ''],
      [4.4, 'FINANCE', 'Accounts · Payroll'],
      [8.8, 'PRINT ROOM', ''],
      [13.8, 'HR', 'People Team'],
      [19.0, 'MEETING 4', '']
    ];
    for (const [x, label, sub] of doors) {
      this.box(1.06, 2.2, 0.06, x, 0, wallFace - 0.03, M.door);
      this.box(1.22, 0.07, 0.1, x, 2.2, wallFace - 0.05, M.doorFrame);
      this.box(0.07, 2.2, 0.1, x - 0.58, 0, wallFace - 0.05, M.doorFrame);
      this.box(0.07, 2.2, 0.1, x + 0.58, 0, wallFace - 0.05, M.doorFrame);
      // Lever handle on a rose, a kick plate, the vision strip
      this.box(0.04, 0.04, 0.12, x + 0.38, 1.02, wallFace - 0.1, M.steel);
      this.box(0.16, 0.03, 0.03, x + 0.32, 1.04, wallFace - 0.16, M.steel);
      this.box(0.9, 0.22, 0.01, x, 0.03, wallFace - 0.065, M.steel);
      this.box(0.12, 0.7, 0.01, x - 0.28, 1.1, wallFace - 0.065, M.glassVis);
      this.box(0.5, 2.1, 0.03, x + 0.95, 0.05, wallFace - 0.02, M.frosted);
      this.box(0.06, 2.2, 0.08, x + 0.67, 0, wallFace - 0.04, M.doorFrame);
      this.box(0.06, 2.2, 0.08, x + 1.23, 0, wallFace - 0.04, M.doorFrame);
      this.box(0.62, 0.06, 0.08, x + 0.95, 2.15, wallFace - 0.04, M.doorFrame);
      this.box(0.5, 0.1, 0.01, x + 0.95, 1.0, wallFace - 0.04, lam(0x8e959c));
      this.box(0.5, 0.06, 0.01, x + 0.95, 1.5, wallFace - 0.04, lam(0xa9b0b6));
      this.place(roomSign(label, sub), x - 0.98, 1.5, wallFace - 0.02, Math.PI);
    }
    // Kicked in, the HR door: open a crack, dark behind, the frame split at the lock
    this.box(0.9, 2.15, 0.04, 13.65, 0, wallFace - 0.42, M.door, -0.6);
    this.box(0.08, 0.5, 0.12, 14.4, 0.8, wallFace - 0.06, M.woodDark, 0.3);

    // Art, boards, a clock, the alarm points, the hose reel
    this.place(wallArt('together'), -2.2, 1.55, wallFace, Math.PI);
    this.place(wallArt('peaks'), 2.4, 1.6, wallFace, Math.PI);
    this.place(wallArt('coast'), 11.4, 1.7, wallFace, Math.PI);
    this.place(wallClock(), 16.6, 2.45, wallFace, Math.PI);
    this.place(fireAlarm(), 7.5, 1.4, wallFace, Math.PI);
    this.place(fireAlarm(), 22.7, 1.4, wallFace, Math.PI);
    this.place(hoseReel(), 21.2, 0.9, wallFace - 0.12, Math.PI);
    this.place(fireExtinguisher(), 22.1, 0, wallFace, Math.PI);
    const dir = wallBoard(directoryCanvas(), 0.5, 1.0, { lit: true });
    this.place(dir, 6.75, 1.55, wallFace - 0.01, Math.PI);

    // Bench, plants, bins
    this.bench(11.4, wallFace - 0.32);
    this.block(10.55, 0, wallFace - 0.55, 12.25, 0.45, wallFace);
    for (const [x, k] of [[-6.2, 'tall'], [6.0, 'bushy'], [12.8, 'tall'], [23.3, 'bushy']] as [number, 'tall' | 'bushy'][]) {
      this.place(flowerPot(k), x, 0, wallFace - 0.4);
      this.block(x - 0.3, 0, wallFace - 0.7, x + 0.3, 1, wallFace);
    }
    this.place(trashCan(), 10.4, 0, wallFace - 0.25);
    this.place(trashCan(), 17.6, 0, wallFace - 0.25);

    // The water cooler, knocked flat, its bottle rolled off and the water out across the carpet
    const cooler = waterCooler();
    cooler.rotation.set(0, 0.3, -Math.PI / 2);
    cooler.position.set(16.9, 0.17, 1.0);
    this.props.add(cooler);
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.9, 28), M.water);
    puddle.scale.set(1.5, 1, 1);
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(16.0, 0.006, 0.6);
    this.props.add(puddle);
    this.block(16.1, 0, 0.55, 17.7, 0.4, 1.45);

    // Papers off someone's desk, a laptop bag, a lanyard, coffee
    for (const [x, z, n] of [[4.5, 0.4, 8], [9.8, -0.2, 6], [14.6, 0.2, 9], [20.6, -0.4, 7]]) this.place(scatteredPaper(n, 1.1), x, 0.003, z, this.rand() * 6);
    this.place(droppedBag(2, 0x2a2a2c), 9.6, 0, 0.9, 0.7);
    this.box(0.36, 0.01, 0.02, 9.2, 0.002, 0.3, lam(0xc0392b), 1.1);
    this.place(spilledCoffee(), 7.8, 0.004, -0.3, 1.2);
    this.place(ecMug(false), 7.95, 0, -0.1).rotation.z = Math.PI / 2;

    // The ceiling panel over x 18.2 has come down at one end and hangs off its wires
    const panel = this.box(1.2, 0.03, 0.6, 18.2, 2.4, -0.3, M.led);
    panel.rotation.set(0, 0, 0.55);
    panel.position.set(17.9, 2.7, -0.3);
    this.box(0.01, 0.6, 0.01, 18.7, 2.6, -0.45, M.black);
    this.box(0.01, 0.4, 0.01, 18.7, 2.8, -0.15, M.black);
    this.box(1.2, 0.02, 0.6, 18.2, GH - 0.03, -0.3, M.black);

    // Ceiling lights over the walk, and the sprinkler heads and smoke heads between them
    for (let x = GX0 + 2; x < GX1; x += 4) {
      if (Math.abs(x - 18) < 1) continue;
      this.box(1.2, 0.03, 0.6, x, GH - 0.035, 0.2, M.led);
    }
    for (let x = GX0 + 4; x < GX1; x += 4) {
      this.box(0.05, 0.06, 0.05, x, GH - 0.06, 0.9, M.steel);
      const smoke = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.04, 14), M.soffit);
      smoke.position.set(x, GH - 0.02, -0.5);
      this.props.add(smoke);
    }
    // Exit signs
    for (const x of [6, 17]) this.exitSign(x, GH - 0.35, 0.2, 0);
  }

  private bench(x: number, z: number): void {
    const M = this.M;
    // Five slats on the seat, three up the back, cast ends with armrests
    for (let i = 0; i < 5; i++) this.box(1.6, 0.035, 0.075, x, 0.42, z - 0.17 + i * 0.085, M.wood);
    for (let i = 0; i < 3; i++) this.box(1.6, 0.075, 0.03, x, 0.6 + i * 0.1, z + 0.2 + i * 0.012, M.wood);
    for (const dx of [-0.72, 0.72]) {
      this.box(0.05, 0.42, 0.05, x + dx, 0, z - 0.16, M.darkSteel);
      this.box(0.05, 0.86, 0.05, x + dx, 0, z + 0.19, M.darkSteel);
      this.box(0.05, 0.04, 0.4, x + dx, 0.38, z, M.darkSteel);
      this.box(0.06, 0.03, 0.42, x + dx, 0.66, z - 0.01, M.darkSteel);
      this.box(0.04, 0.24, 0.04, x + dx, 0.42, z - 0.17, M.darkSteel);
    }
  }

  private exitSign(x: number, y: number, z: number, ry: number): void {
    const g = new THREE.Group();
    const c = cv(256, 96, (gg) => {
      gg.fillStyle = '#12a250';
      gg.fillRect(0, 0, 256, 96);
      gg.fillStyle = '#fff';
      gg.font = 'bold 54px Arial';
      gg.fillText('EXIT', 110, 68);
      // The running man and his arrow, roughly
      gg.fillRect(36, 22, 14, 14);
      gg.fillRect(32, 38, 14, 30);
      gg.fillRect(46, 50, 22, 8);
      gg.fillRect(22, 64, 10, 22);
      gg.fillRect(44, 64, 10, 22);
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshBasicMaterial({ map: tex(c) }));
    g.add(face);
    const back = face.clone();
    back.rotation.y = Math.PI;
    g.add(back);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.03), this.M.soffit);
    frame.position.z = -0.02;
    frame.scale.z = 0.5;
    g.add(frame);
    this.place(g, x, y, z, ry);
  }

  // ---------------------------------------------------------------- the way in

  private buildEntry(): void {
    const M = this.M;
    const LAND = 4.3; // where the landing ends and the flight goes down
    const DROP = 1.6;
    const concrete = lam(0xa9a8a2);
    const block = lam(0xd8d4c8);
    // The landing, and the flight he came up, dropping away behind him
    this.solid(ENTRY.x1 - ENTRY.x0, 0.4, LAND - BACK_Z - T, 0, -0.4, (BACK_Z + T + LAND) / 2, concrete);
    // The flight down to a half landing, and the door off it to the floor below
    const FOOT = ENTRY.z1 - 1.0;
    const n = 6;
    const run = (FOOT - LAND) / n;
    const nosing = lam(0xd9b21c);
    for (let i = 0; i < n; i++) {
      // each tread's top is the next one's nosing: the step below starts where this one stops
      const top = -i * (DROP / n);
      const z = LAND + (i + 0.5) * run;
      this.box(ENTRY.x1 - ENTRY.x0, top + DROP - DROP / n, run, 0, -DROP, z, concrete);
      this.box(ENTRY.x1 - ENTRY.x0 - 0.1, 0.006, 0.05, 0, top - DROP / n, z - run / 2 + 0.025, nosing);
    }
    this.box(ENTRY.x1 - ENTRY.x0, 0.006, 0.05, 0, 0, LAND - 0.025, nosing);
    // the half landing at the foot of it
    this.box(ENTRY.x1 - ENTRY.x0, 0.2, ENTRY.z1 - FOOT, 0, -DROP - 0.2, (FOOT + ENTRY.z1) / 2, concrete);
    {
      // A steel door in the east wall of it, shut: the floor below
      const dz = (FOOT + ENTRY.z1) / 2;
      const wx = ENTRY.x1;
      const steel = lam(0x6d747b);
      this.box(0.04, 2.05, 0.9, wx - 0.02, -DROP, dz, steel);
      this.box(0.07, 0.07, 1.06, wx - 0.035, -DROP + 2.05, dz, M.doorFrame);
      for (const s of [-1, 1]) this.box(0.07, 2.05, 0.08, wx - 0.035, -DROP, dz + s * 0.49, M.doorFrame);
      this.box(0.05, 0.03, 0.16, wx - 0.065, -DROP + 1.0, dz + 0.3, M.steel);
      this.box(0.03, 0.12, 0.05, wx - 0.055, -DROP + 0.94, dz + 0.36, M.steel);
      this.place(doorSign('STAIRS B', 'Ground floor', 0.4, 0.14), wx - 0.045, -DROP + 1.6, dz, -Math.PI / 2);
    }
    // Nobody's going back down: a rail across the head of the flight (and a wall he meets)
    this.block(ENTRY.x0, 0, LAND + 0.1, ENTRY.x1, 2.6, LAND + 0.2);
    // Block walls, painted, a green dado band; the wall at the bottom of the flight
    this.wallZ(BACK_Z, ENTRY.z1, ENTRY.x0 - T / 2, -DROP, 2.6 + DROP, block, 0);
    this.wallZ(BACK_Z, ENTRY.z1, ENTRY.x1 + T / 2, -DROP, 2.6 + DROP, block, 0);
    this.wallX(ENTRY.x0 - T, ENTRY.x1 + T, ENTRY.z1 + T / 2, -DROP, 2.6 + DROP, block, 0);
    const band = lam(0x2f5d3a);
    for (const s of [-1, 1]) this.box(0.01, 0.12, LAND - BACK_Z - T, s * (ENTRY.x1 - 0.005), 0.9, (BACK_Z + T + LAND) / 2, band);
    this.plane(ENTRY.x1 - ENTRY.x0, ENTRY.z1 - BACK_Z, M.soffit, 0, 2.6, (BACK_Z + ENTRY.z1) / 2, Math.PI / 2);
    // The handrails, down both walls with the flight (falling away from him, as it does), on
    // brackets off the wall, and round across the head of it
    const slope = Math.atan2(DROP, FOOT - LAND);
    const len = Math.hypot(DROP, FOOT - LAND);
    for (const s of [-1, 1]) {
      const x = s * (ENTRY.x1 - 0.07);
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len + 0.3, 8), M.steel);
      r.rotation.x = Math.PI / 2 + slope;
      r.position.set(x, 0.92 - DROP / 2, (LAND + FOOT) / 2);
      this.props.add(r);
      for (const f of [0.15, 0.85]) {
        const bz = LAND + (FOOT - LAND) * f;
        this.box(0.06, 0.02, 0.02, s * (ENTRY.x1 - 0.03), 0.92 - DROP * f - 0.03, bz, M.steel);
      }
    }
    const across = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, ENTRY.x1 - ENTRY.x0 - 0.1, 8), M.steel);
    across.rotation.z = Math.PI / 2;
    across.position.set(0, 0.95, LAND + 0.15);
    this.props.add(across);
    for (const x of [-0.6, 0, 0.6]) this.box(0.03, 0.95, 0.03, x, 0, LAND + 0.15, M.steel);
    // A bulkhead over the landing, the floor's number painted big, the extinguisher, the exit sign
    const bulk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 16), M.led);
    bulk.rotation.x = Math.PI / 2;
    bulk.position.set(0, 2.25, ENTRY.z1 + 0.03 - 0.06);
    this.props.add(bulk);
    this.box(0.5, 0.03, 0.4, 0, 2.565, 3.2, M.led);
    const num = cv(256, 256, (g) => {
      g.fillStyle = '#2f5d3a';
      g.font = 'bold 200px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('1', 128, 140);
    });
    this.plane(0.9, 0.9, new THREE.MeshLambertMaterial({ map: tex(num), transparent: true }), ENTRY.x1 - 0.006, 1.7, 3.4, 0, -Math.PI / 2);
    this.place(doorSign('STAIRS B', 'Gallery · Level 1', 0.62, 0.22), ENTRY.x0 + 0.006, 1.6, 3.3, Math.PI / 2);
    this.place(fireExtinguisher(), ENTRY.x0, 0, 3.9, Math.PI / 2);
    this.exitSign(0, 2.42, BACK_Z + T + 0.04, 0);

    // The fire door itself: a steel leaf with wired glass, hinged at its west edge, swinging out over the carpet
    const w = FD.x1 - FD.x0 - 0.008;
    // (3 mm proud of the wall's cut faces, so the two never fight over one plane)
    this.box(0.083, FD.h, T + 0.04, FD.x0 - 0.0385, 0, BACK_Z + T / 2, M.doorFrame);
    this.box(0.083, FD.h, T + 0.04, FD.x1 + 0.0385, 0, BACK_Z + T / 2, M.doorFrame);
    this.box(FD.x1 - FD.x0 + 0.16, 0.083, T + 0.04, 0, FD.h - 0.003, BACK_Z + T / 2, M.doorFrame);
    // The stops it shuts against, on his side (it swings away from them, out over the carpet):
    // no gaps to see through round the edges of it
    for (const x of [FD.x0 + 0.02, FD.x1 - 0.02]) this.box(0.04, FD.h, 0.03, x, 0, BACK_Z + 0.09, M.doorFrame);
    this.box(FD.x1 - FD.x0, 0.06, 0.03, 0, FD.h - 0.06, BACK_Z + 0.09, M.doorFrame);
    this.entryPivot.position.set(FD.x0 + 0.004, 0, BACK_Z + 0.05);
    this.group.add(this.entryPivot);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, FD.h - 0.006, 0.05), lam(0x5f6e66));
    leaf.position.set(w / 2, (FD.h - 0.006) / 2, 0);
    this.entryPivot.add(leaf);
    const wired = cv(64, 128, (g) => {
      g.fillStyle = '#c8d6d8';
      g.fillRect(0, 0, 64, 128);
      g.strokeStyle = 'rgba(70,80,84,0.6)';
      g.lineWidth = 1;
      for (let i = 0; i < 128; i += 8) {
        g.beginPath();
        g.moveTo(0, i);
        g.lineTo(64, i);
        g.stroke();
      }
      for (let i = 0; i < 64; i += 8) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, 128);
        g.stroke();
      }
    });
    const vision = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.055), new THREE.MeshLambertMaterial({ map: tex(wired), transparent: true, opacity: 0.75 }));
    vision.position.set(w * 0.72, 1.45, 0);
    this.entryPivot.add(vision);
    // His side: the push bar. The gallery's side: a pull handle and the roundel
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.05, 0.05), M.steel);
    bar.position.set(w / 2, 1.0, 0.07);
    this.entryPivot.add(bar);
    for (const dx of [0.14, w - 0.14]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.06), M.darkSteel);
      st.position.set(dx, 1.0, 0.05);
      this.entryPivot.add(st);
    }
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.03), M.steel);
    pull.position.set(w - 0.1, 1.05, -0.06);
    this.entryPivot.add(pull);
    const roundel = cv(128, 128, (g) => {
      g.fillStyle = '#1e5bb8';
      g.beginPath();
      g.arc(64, 64, 62, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 19px Arial';
      g.textAlign = 'center';
      g.fillText('FIRE DOOR', 64, 50);
      g.fillText('KEEP', 64, 72);
      g.fillText('SHUT', 64, 94);
    });
    for (const side of [1, -1]) {
      const r = new THREE.Mesh(new THREE.CircleGeometry(0.1, 24), new THREE.MeshBasicMaterial({ map: tex(roundel) }));
      r.position.set(w * 0.32, 1.5, side * 0.027);
      if (side < 0) r.rotation.y = Math.PI;
      this.entryPivot.add(r);
    }
    // Its closer arm, top corner
    const closer = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), M.darkSteel);
    closer.position.set(0.22, FD.h - 0.12, 0.06);
    this.entryPivot.add(closer);
    // From the gallery side: the sign beside it
    this.place(doorSign('STAIRS B', 'Fire exit · Keep clear', 0.6, 0.2), FD.x1 + 0.62, 1.55, BACK_Z - 0.012, Math.PI);
  }

  // -------------------------------------------------------------------- exit

  private buildExit(): void {
    const M = this.M;
    const x = GX1 - 0.02;
    const z0 = -0.36;
    const w = 1.12;
    // Frame
    this.box(0.1, 0.08, w + 0.16, x - 0.05, 2.2, z0 + w / 2, M.doorFrame);
    this.box(0.1, 2.2, 0.08, x - 0.05, 0, z0 - 0.04, M.doorFrame);
    this.box(0.1, 2.2, 0.08, x - 0.05, 0, z0 + w + 0.04, M.doorFrame);
    // The leaf, hinged at its north edge, a push bar across it and a vision panel
    this.exitPivot.position.set(x - 0.06, 0, z0);
    this.group.add(this.exitPivot);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.18, w), M.fireDoor);
    leaf.position.set(0, 1.09, w / 2);
    this.exitPivot.add(leaf);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, w * 0.8), M.steel);
    bar.position.set(-0.07, 1.02, w / 2);
    this.exitPivot.add(bar);
    const vision = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.5, 0.18), M.glassVis);
    vision.position.set(0, 1.5, w * 0.7);
    this.exitPivot.add(vision);
    // What's behind it: the stairwell's landing, lit
    this.box(2.4, 0.04, 2.6, x + 1.3, 0, z0 + w / 2, M.cladding);
    this.box(2.4, 2.6, 0.1, x + 1.3, 0, z0 - 0.75, M.wallCool);
    this.box(2.4, 2.6, 0.1, x + 1.3, 0, z0 + w + 0.75, M.wallCool);
    this.box(0.1, 2.6, 2.6, x + 2.5, 0, z0 + w / 2, M.wallCool);
    this.box(0.5, 0.03, 0.5, x + 1.3, 2.55, z0 + w / 2, M.led);
    this.place(doorSign('STAIRS', 'Call Floor 2 →', 0.6, 0.22), x - 0.01, 1.55, z0 + w + 0.45, -Math.PI / 2);
    this.exitSign(x - 0.1, 2.42, z0 + w / 2, -Math.PI / 2);
  }

  // ---------------------------------------------------------------- far side

  private buildFarSide(): void {
    const M = this.M;
    // The far gallery's slab, its fascia, its ceiling, and the floor above
    this.solid(GX1 - GX0, 0.4, FAR_GAL - FAR_Z, (GX0 + GX1) / 2, -0.4, (FAR_GAL + FAR_Z) / 2, M.soffit);
    this.plane(GX1 - GX0, FAR_GAL - FAR_Z, M.carpet, (GX0 + GX1) / 2, 0.003, (FAR_GAL + FAR_Z) / 2, -Math.PI / 2);
    this.box(GX1 - GX0, ROOF - GH - 0.3, 0.25, (GX0 + GX1) / 2, GH + 0.3, FAR_GAL + 0.15, M.cladding);
    this.box(GX1 - GX0, 0.5, 0.3, (GX0 + GX1) / 2, GH - 0.2, FAR_GAL + 0.1, M.soffit);
    this.plane(GX1 - GX0, FAR_GAL - FAR_Z, M.soffit, (GX0 + GX1) / 2, GH, (FAR_GAL + FAR_Z) / 2, Math.PI / 2);
    // Offices behind it: glass fronts, lit, desks dimly through them
    for (let x = GX0 + 1.5; x < GX1 - 1; x += 5) {
      const lit = this.rand() < 0.6;
      this.plane(4.2, 2.4, new THREE.MeshBasicMaterial({ map: tex(officeWindowCanvas(lit || this.rand() < 0.7, 300 + x * 7)), color: lit ? 0xffffff : 0xe8dcc0 }), x + 2, 1.2, FAR_Z + 0.22, 0);
      this.box(4.2, 0.06, 0.08, x + 2, 2.38, FAR_Z + 0.24, M.darkSteel);
      this.box(0.08, 2.6, 0.1, x, 0, FAR_Z + 0.22, M.darkSteel);
    }
    for (let x = GX0 + 3; x < GX1 - 2; x += 4) this.box(1.2, 0.03, 0.6, x, GH - 0.035, (FAR_GAL + FAR_Z) / 2, M.led);
    // Upper floor windows, the other side
    for (let x = GX0 + 2.5; x < GX1 - 1; x += 4.5) if (Math.abs(x - (GX0 + GX1) / 2) > 5.4) this.upperWindow(x, FAR_GAL + 0.3, 1, this.rand() < 0.7);

    // The lockdown notice on a big screen above the far gallery, facing him
    const SX = (GX0 + GX1) / 2;
    this.screenMat = new THREE.MeshBasicMaterial({ map: tex(lockdownCanvas()), color: 0xffffff });
    this.plane(7.2, 2.7, this.screenMat, SX, GH + 3.1, FAR_GAL + 0.3, 0, 0, this.group);
    this.box(7.5, 3.0, 0.18, SX, GH + 1.6, FAR_GAL + 0.18, M.black);
    for (const dx of [-3.2, 3.2]) this.box(0.08, ROOF - GH - 4.6, 0.08, SX + dx, GH + 4.6, FAR_GAL + 0.2, M.darkSteel);

    // Under the far gallery: the lift lobby, doors shut, each with its call panel and the floor it's stuck on
    for (const [x, fl] of [[5.2, 'G'], [8.5, '3'], [11.8, '1']] as [number, string][]) {
      this.box(1.4, 2.4, 0.06, x, L, FAR_Z + 0.04, M.steel);
      this.box(0.01, 2.4, 0.07, x, L, FAR_Z + 0.04, M.darkSteel);
      this.box(1.7, 0.12, 0.1, x, L + 2.45, FAR_Z + 0.06, M.darkSteel);
      this.box(0.1, 2.5, 0.1, x - 0.82, L, FAR_Z + 0.06, M.darkSteel);
      this.box(0.1, 2.5, 0.1, x + 0.82, L, FAR_Z + 0.06, M.darkSteel);
      const ind = cv(128, 48, (g) => {
        g.fillStyle = '#0b0c0d';
        g.fillRect(0, 0, 128, 48);
        g.fillStyle = '#ff5a2a';
        g.font = 'bold 34px monospace';
        g.textAlign = 'center';
        g.fillText(fl, 64, 37);
      });
      this.plane(0.36, 0.14, new THREE.MeshBasicMaterial({ map: tex(ind) }), x, L + 2.72, FAR_Z + 0.12, 0);
      this.box(0.1, 0.24, 0.02, x + 1.05, L + 1.0, FAR_Z + 0.02, M.steel);
      for (const dy of [0.06, 0.16]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 12), M.window);
        b.rotation.x = Math.PI / 2;
        b.position.set(x + 1.05, L + 1.0 + dy, FAR_Z + 0.04);
        this.props.add(b);
      }
    }
    // "DO NOT USE LIFTS", taped across them
    for (const x of [5.2, 8.5, 11.8]) {
      const tape = this.box(1.6, 0.08, 0.01, x, L + 1.3, FAR_Z + 0.08, lam(0xe8c21a));
      tape.rotation.z = 0.25;
    }
    for (const [x, ry] of [[GX0 + 0.02, Math.PI / 2], [GX1 - 0.02, -Math.PI / 2]] as [number, number][]) {
      const s = Math.sign(-ry);
      this.box(0.06, 2.4, 2.2, x - s * 0.02, L, -17, M.black);
      this.box(0.1, 0.1, 2.4, x - s * 0.04, L + 2.4, -17, M.doorFrame);
      this.exitSign(x - s * 0.08, L + 2.65, -17, ry);
    }
    // Café menu and the clock on the west wall
    this.place(wallBoard(menuCanvas(), 2.2, 1.1, { lit: false }), GX0 + 0.12, L + 2.3, -8.4, Math.PI / 2);
    this.place(wallClock(0.3), GX0 + 0.12, L + 3.6, -8.4, Math.PI / 2);
  }

  // --------------------------------------------------------------- the café

  private buildCafe(): void {
    const M = this.M;
    // The counter along the west wall: coffee machine, the glass case smashed, cups everywhere
    const cx = GX0 + 0.75;
    this.solid(0.8, 1.05, 7, cx, L, -8.5, M.counter, { surface: 'wood' });
    this.box(0.9, 0.05, 7.1, cx, L + 1.05, -8.5, M.counterTop);
    const machine = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.7), M.steel);
    body.position.y = 0.225;
    machine.add(body);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.72), M.black);
    top.position.y = 0.48;
    machine.add(top);
    for (const dz of [-0.18, 0.18]) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.08, 10), M.black);
      head.position.set(0.24, 0.22, dz);
      machine.add(head);
      // The portafilter locked in, its handle out to the front
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.04, 12), M.steel);
      basket.position.set(0.28, 0.16, dz);
      machine.add(basket);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.16, 8), M.black);
      handle.rotation.z = Math.PI / 2 - 0.2;
      handle.position.set(0.38, 0.14, dz);
      machine.add(handle);
    }
    // The drip tray and its grille, the steam wand, the pressure gauge, a stack of cups warming on top
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.62), M.steel);
    tray.position.set(0.3, 0.015, 0);
    machine.add(tray);
    for (let k = 0; k < 8; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.005, 0.01), M.black);
      bar.position.set(0.3, 0.032, -0.27 + k * 0.077);
      machine.add(bar);
    }
    const wand = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 6), M.steel);
    wand.position.set(0.28, 0.22, 0.31);
    wand.rotation.x = 0.25;
    machine.add(wand);
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 14), lam(0xf2f0e8));
    gauge.rotation.z = Math.PI / 2;
    gauge.position.set(0.255, 0.38, 0);
    machine.add(gauge);
    for (let k = 0; k < 6; k++) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.06, 10), lam(0xf4f2ec));
      cup.position.set(-0.05 + (k % 3) * 0.08, 0.54 + Math.floor(k / 3) * 0.06, -0.2 + (k % 2) * 0.08);
      machine.add(cup);
    }
    this.place(machine, cx, L + 1.1, -6.2);
    // The grinder beside it: a hopper of beans on its motor
    const grinder = new THREE.Group();
    const gb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, 0.2), M.black);
    gb.position.y = 0.15;
    grinder.add(gb);
    const hop = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.05, 0.2, 14), M.shard);
    hop.position.y = 0.4;
    grinder.add(hop);
    const beans = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.12, 14), lam(0x3a2414));
    beans.position.y = 0.36;
    grinder.add(beans);
    this.place(grinder, cx, L + 1.1, -5.55);
    // The pastry case, shot through: the frame, and glass on the floor in front
    this.box(0.7, 0.5, 1.4, cx, L + 1.1, -10.4, M.darkSteel).scale.set(1, 0.1, 1);
    this.box(0.04, 0.5, 1.4, cx + 0.33, L + 1.15, -10.4, M.shard);
    for (let i = 0; i < 18; i++) {
      const s = 0.04 + this.rand() * 0.08;
      const sh = this.plane(s, s * 0.7, M.shard, cx + 0.7 + this.rand() * 1.3, L + 0.006, -10.4 + (this.rand() - 0.5) * 2, -Math.PI / 2, this.rand() * 6);
      void sh;
    }
    for (let i = 0; i < 7; i++) this.place(ecMug(this.rand() < 0.5), cx + (this.rand() - 0.5) * 0.4, L + 1.08, -11.4 + this.rand() * 6, this.rand() * 6);
    this.place(spilledCoffee(), cx + 1.1, L + 0.004, -7.2, 0.4);

    // Round tables, two chairs each: some of them where they were left, most of them not
    const tables: [number, number, boolean][] = [
      [0.4, -4.7, true], [-3.6, -4.8, false], [3.6, -5.2, false],
      [-1.6, -8.3, true], [2.0, -8.6, false], [5.4, -9.6, true],
      [-3.4, -12.2, false], [0.6, -12.6, true], [4.0, -13.4, false]
    ];
    for (const [x, z, knocked] of tables) this.cafeTable(x, z, knocked);
  }

  private cafeTable(x: number, z: number, knocked: boolean): void {
    const M = this.M;
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 28), M.tableTop);
    top.position.y = 0.74;
    g.add(top);
    // A brushed steel band round the edge of the top, its bracket underneath
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.012, 6, 32), M.steel);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.74;
    g.add(band);
    const spider = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.03, 12), M.darkSteel);
    spider.position.y = 0.705;
    g.add(spider);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.68, 10), M.darkSteel);
    stem.position.y = 0.36;
    g.add(stem);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.06, 12), M.darkSteel);
    collar.position.y = 0.06;
    g.add(collar);
    // A cross foot, levellers on its ends
    for (const a of [0, Math.PI / 2]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.05), M.darkSteel);
      arm.position.y = 0.03;
      arm.rotation.y = a + 0.4;
      g.add(arm);
    }
    for (let k = 0; k < 4; k++) {
      const a = 0.4 + (k * Math.PI) / 2;
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 10), M.black);
      pad.position.set(Math.cos(a) * 0.27, 0.007, -Math.sin(a) * 0.27);
      g.add(pad);
    }
    if (knocked) {
      // Over on its side, the top rolled a step away from where it stood
      // (the top's rim and the foot's both on the floor: the stem rises toward the bigger top)
      const yaw = this.rand() * 6;
      g.rotation.set(0, yaw, Math.PI / 2 - 0.22, 'YXZ');
      g.position.set(x, L + 0.255, z);
      this.props.add(g);
      const ex = Math.abs(Math.cos(yaw)) * 0.78;
      const ez = Math.abs(Math.sin(yaw)) * 0.78;
      // the stem runs out along -x in the table's frame, turned by its yaw
      const cx = x - Math.cos(yaw) * 0.39;
      const cz = z + Math.sin(yaw) * 0.39;
      this.block(cx - ex / 2 - 0.3, L, cz - ez / 2 - 0.3, cx + ex / 2 + 0.3, L + 0.85, cz + ez / 2 + 0.3);
    } else {
      this.place(g, x, L, z);
      this.block(x - 0.42, L, z - 0.42, x + 0.42, L + 0.76, z + 0.42);
      if (this.rand() < 0.7) this.place(ecMug(true), x + 0.12, L + 0.76, z - 0.05);
      if (this.rand() < 0.5) this.place(paperStack(3, 0.08), x - 0.15, L + 0.76, z + 0.1, this.rand() * 3);
      // The napkin box and the sugar, in the middle
      const nb = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.08), M.steel);
      box.position.y = 0.045;
      nb.add(box);
      const nap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.06), lam(0xf4f2ec));
      nap.position.y = 0.095;
      nb.add(nap);
      const sugar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.1, 12), M.shard);
      sugar.position.set(0.11, 0.05, 0);
      nb.add(sugar);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.032, 0.03, 12), M.steel);
      lid.position.set(0.11, 0.115, 0);
      nb.add(lid);
      this.place(nb, x - 0.05, L + 0.76, z - 0.15, this.rand() * 3);
    }
    for (const a of [0.5, 0.5 + Math.PI]) {
      const ch = this.cafeChair();
      const fallen = knocked || this.rand() < 0.45;
      const r = 0.72 + (fallen ? this.rand() * 0.6 : 0);
      ch.position.set(x + Math.cos(a) * r, L, z + Math.sin(a) * r);
      ch.rotation.y = -a - Math.PI / 2 + (this.rand() - 0.5) * 0.8;
      if (fallen) {
        // Over on its side: seat edge and two legs on the floor
        ch.rotation.set(0, ch.rotation.y, (this.rand() < 0.5 ? 1 : -1) * Math.PI / 2, 'YXZ');
        ch.position.y = L + 0.215;
      }
      this.props.add(ch);
      this.block(ch.position.x - 0.28, L, ch.position.z - 0.28, ch.position.x + 0.28, L + 0.9, ch.position.z + 0.28);
    }
  }

  /**
   * A bistro chair: a round seat with a rolled rim, bentwood legs splayed a
   * little and tied by a ring, the back a bent hoop with spindles in it.
   * Seat at 0.45, its back towards −z.
   */
  private cafeChair(): THREE.Group {
    const M = this.M;
    const g = new THREE.Group();
    const wood = M.wood;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.205, 0.04, 20), wood);
    seat.position.y = 0.45;
    g.add(seat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.212, 0.014, 6, 24), wood);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.435;
    g.add(rim);
    // Cane weave on the seat: a slightly sunk disc, lighter
    const cane = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.004, 20), lam(0xc8a46a));
    cane.position.y = 0.471;
    g.add(cane);
    // Four legs, splayed, and the ring between them
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.46, 8), wood);
      leg.position.set(dx * 0.15, 0.225, dz * 0.15);
      leg.rotation.set(-dz * 0.08, 0, dx * 0.08);
      g.add(leg);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.01, 6, 20), wood);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.17;
    g.add(ring);
    // The back: two uprights rising from the back legs into a bent hoop, three spindles
    for (const dx of [-1, 1]) {
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.44, 8), wood);
      up.position.set(dx * 0.16, 0.66, -0.19);
      up.rotation.x = -0.12;
      g.add(up);
    }
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.016, 6, 16, Math.PI), wood);
    hoop.position.set(0, 0.86, -0.215);
    hoop.rotation.x = -0.12;
    g.add(hoop);
    for (const dx of [-0.06, 0, 0.06]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), wood);
      sp.position.set(dx, 0.7 + (dx === 0 ? 0.04 : 0), -0.2);
      sp.rotation.x = -0.12;
      g.add(sp);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.02), wood);
    rail.position.set(0, 0.55, -0.195);
    g.add(rail);
    return g;
  }

  // ------------------------------------------------------------- reception

  private buildReception(): void {
    const M = this.M;
    // A long reception island, its front to the gallery: stone-topped, a strip of light under its lip, fluted
    this.solid(6.2, 1.1, 0.7, 12.6, L, -7.2, M.counter, { surface: 'wood' });
    this.box(6.4, 0.05, 0.9, 12.6, L + 1.1, -7.2, M.counterTop);
    this.box(6.2, 0.12, 0.02, 12.6, L + 0.85, -6.84, M.ledCool);
    for (let x = 9.8; x < 15.5; x += 0.3) this.box(0.08, 0.78, 0.02, x, L + 0.04, -6.84, lam(0xd9d3c6));
    this.box(6.2, 0.06, 0.74, 12.6, L, -7.2, M.black);
    // On top: the visitors' book open, its pen on a chain, a bell, a tray of lanyards, flowers
    this.box(0.42, 0.02, 0.3, 11.2, L + 1.125, -7.05, M.paper, 0.1);
    this.box(0.01, 0.024, 0.3, 11.2, L + 1.126, -7.05, lam(0x7a1f1f), 0.1);
    this.box(0.14, 0.01, 0.01, 11.5, L + 1.14, -7.0, M.black, 0.5);
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.steel);
    bell.position.set(12.3, L + 1.125, -6.98);
    this.props.add(bell);
    this.box(0.36, 0.05, 0.22, 13.3, L + 1.125, -7.1, M.black);
    for (let i = 0; i < 5; i++) this.box(0.03, 0.012, 0.18, 13.16 + i * 0.07, L + 1.17, -7.1, lam([0xc0392b, 0x2a6fb8, 0x2e8b57][i % 3]));
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.28, 14), M.glassVis);
    vase.position.set(14.6, L + 1.265, -7.3);
    this.props.add(vase);
    for (let i = 0; i < 7; i++) {
      const stem = this.box(0.008, 0.34, 0.008, 14.6 + (this.rand() - 0.5) * 0.08, L + 1.3, -7.3 + (this.rand() - 0.5) * 0.08, M.leafDark);
      stem.rotation.set((this.rand() - 0.5) * 0.5, 0, (this.rand() - 0.5) * 0.5);
      const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), lam([0xf2d14a, 0xffffff, 0xe0607e][i % 3]));
      bloom.position.set(stem.position.x + (this.rand() - 0.5) * 0.1, L + 1.66 + this.rand() * 0.06, stem.position.z + (this.rand() - 0.5) * 0.1);
      this.props.add(bloom);
    }
    // The sign hung over it (the visitors' instructions, no names)
    const vis = cv(512, 96, (g) => {
      g.fillStyle = '#1d2a36';
      g.fillRect(0, 0, 512, 96);
      g.fillStyle = '#f4efe2';
      g.font = 'bold 40px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText('RECEPTION', 256, 48);
      g.font = '20px Arial, sans-serif';
      g.fillText('All visitors please sign in', 256, 80);
    });
    this.plane(2.6, 0.48, new THREE.MeshBasicMaterial({ map: tex(vis), side: THREE.DoubleSide }), 12.6, L + 3.2, -7.2, 0);
    for (const dx of [-1.2, 1.2]) this.box(0.01, ROOF - L - 3.5, 0.01, 12.6 + dx, L + 3.44, -7.2, M.black);
    // A brochure stand knocked over, its leaflets everywhere
    // (a leaflet rack: a back panel and four clear pockets, flat on its back)
    const stand = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 0.03), std(0xb8bcc2, 0.5, 0.3));
    panel.position.y = 0.65;
    stand.add(panel);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.36), M.darkSteel);
    foot.position.set(0, 0.02, 0.08);
    stand.add(foot);
    const leafletCols = [0x2a6fb8, 0xe0a030, 0x2e8b57, 0xc0392b];
    for (let i = 0; i < 4; i++) {
      const y = 0.3 + i * 0.28;
      const leaflet = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.012), lam(leafletCols[i]));
      leaflet.position.set(-0.11, y + 0.04, 0.03);
      stand.add(leaflet);
      if (i !== 2) {
        const leaflet2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.012), lam(leafletCols[(i + 2) % 4]));
        leaflet2.position.set(0.11, y + 0.04, 0.03);
        stand.add(leaflet2);
      }
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.04), M.glassVis);
      pocket.position.set(0, y - 0.02, 0.045);
      stand.add(pocket);
    }
    stand.rotation.set(-Math.PI / 2, 0.8, 0, 'YXZ');
    stand.position.set(16.0, L + 0.03, -5.4);
    this.props.add(stand);
    this.block(15.4, L, -6.2, 16.6, L + 0.4, -4.9);
    this.place(scatteredPaper(10, 1.2), 16.6, L + 0.004, -6.4, 0.4);
    // A chair rolled out into the open
    const ch = officeChair();
    ch.rotation.set(0, 0.8, Math.PI / 2 - 0.1);
    ch.position.set(16.0, L + 0.32, -8.3);
    this.props.add(ch);
    this.block(15.4, L, -8.9, 16.6, L + 0.8, -7.7);
    // The visitors' rope line along the front of the desk, the end of it knocked down
    const rope = lam(0x7a1f2a);
    const stanchion = (x: number, z: number, down = 0): THREE.Group => {
      const p = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.92, 10), M.steel);
      pole.position.y = 0.48;
      p.add(pole);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), M.steel);
      knob.position.y = 0.96;
      p.add(knob);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.04, 18), M.steel);
      base.position.y = 0.02;
      p.add(base);
      if (down) {
        // over, onto the side of its base: pole along the floor
        p.rotation.set(0, down, Math.PI / 2 - 0.02, 'YXZ');
        p.position.set(x, L + 0.17, z);
        this.props.add(p);
      } else this.place(p, x, L, z);
      return p;
    };
    const ropeZ = -5.75;
    const xs = [10.0, 11.6, 13.2, 14.8];
    xs.forEach((x, i) => {
      if (i < 3) stanchion(x, ropeZ);
    });
    // Ropes between the standing ones, sagging
    for (let i = 0; i < 2; i++) {
      const a = V(xs[i] + 0.03, L + 0.9, ropeZ);
      const b = V(xs[i + 1] - 0.03, L + 0.9, ropeZ);
      const mid = a.clone().lerp(b, 0.5).add(V(0, -0.22, 0));
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.018, 6, false), rope);
      this.props.add(m);
    }
    // The fourth over on the floor, its rope still hooked to the third and trailing
    // (yawed so its top lies back toward the line, where the rope still hooks on)
    stanchion(15.0, ropeZ + 0.5, -0.47);
    {
      const a = V(xs[2] + 0.03, L + 0.9, ropeZ);
      const b = V(14.12, L + 0.17, ropeZ + 0.07);
      const curve = new THREE.CatmullRomCurve3([a, V(13.55, L + 0.42, ropeZ + 0.02), V(13.85, L + 0.2, ropeZ + 0.04), b]);
      this.props.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.018, 6, false), rope));
    }
    this.block(9.8, L, ropeZ - 0.2, 13.4, L + 1, ropeZ + 0.2);
  }

  // ---------------------------------------------------------------- lounge

  private buildLounge(): void {
    const M = this.M;
    // The planter island: a ring of stone, earth, and a tree up toward the skylight
    const px = 19.5;
    const pz = -7.6;
    // (straight into the level, not the merged props: its leaves are one instanced draw)
    const tree = atriumTree(9);
    tree.position.set(px, L, pz);
    this.group.add(tree);
    this.shootables.push(tree.children[0]);
    // Round, near enough: an octagon of boxes so nobody cuts the corners of a square through it
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI;
      const hw = 1.9 * Math.cos(Math.PI / 8);
      const hd = 1.9 * Math.sin(Math.PI / 8);
      const ca = Math.abs(Math.cos(a));
      const sa = Math.abs(Math.sin(a));
      const ex = hw * ca + hd * sa;
      const ez = hw * sa + hd * ca;
      this.block(px - Math.min(ex, 1.35), L, pz - Math.min(ez, 1.35), px + Math.min(ex, 1.35), L + 0.55, pz + Math.min(ez, 1.35));
    }
    this.block(px - 1.9, L, pz - 0.75, px + 1.9, L + 0.55, pz + 0.75);
    this.block(px - 0.75, L, pz - 1.9, px + 0.75, L + 0.55, pz + 1.9);
    // Sofas round it, one shoved askew; a coffee table with the magazines everywhere
    this.sofa(px - 2.6, pz + 3.2, 0.2, M.sofaB);
    this.sofa(px + 2.9, pz + 2.6, -0.5, M.sofa);
    this.sofa(px + 2.6, pz - 3.4, Math.PI + 0.25, M.sofaB);
    this.place(coffeeTable(), px - 0.6, L, pz + 3.6, 0.1);
    this.block(px - 1.2, L, pz + 3.2, px, L + 0.45, pz + 4.0);
    this.place(scatteredPaper(8, 1.4), px - 0.4, L + 0.004, pz + 4.4);
    // A rug under it all, rucked up where someone went over it
    const rug = cv(256, 256, (g) => {
      g.fillStyle = '#7a3e2c';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#d9b98a';
      g.lineWidth = 10;
      g.strokeRect(18, 18, 220, 220);
      g.lineWidth = 3;
      g.strokeRect(40, 40, 176, 176);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < 400; i++) g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    });
    this.plane(3.4, 2.4, new THREE.MeshLambertMaterial({ map: tex(rug) }), px - 0.8, L + 0.004, pz + 3.8, -Math.PI / 2, 0.1);
    // Magazines on the table, a cup knocked over, a phone left face down
    for (let i = 0; i < 3; i++) this.box(0.22, 0.01, 0.3, px - 0.7 + i * 0.18, L + 0.46, pz + 3.6 + (this.rand() - 0.5) * 0.2, lam([0xc8452c, 0x2c6ac8, 0xe8d24a][i]), this.rand());
    this.place(ecMug(false), px - 0.2, L + 0.46, pz + 3.5).rotation.z = Math.PI / 2;
    this.box(0.07, 0.01, 0.15, px - 1.0, L + 0.46, pz + 3.8, M.black, 0.6);
    // A floor lamp at the end of a sofa, over on its side
    const lamp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 8), M.darkSteel);
    pole.position.y = 0.75;
    lamp.add(pole);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.3, 16, 1, true), lam(0xefe6d2));
    shade.position.y = 1.55;
    lamp.add(shade);
    const lbase = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.03, 18), M.darkSteel);
    lbase.position.y = 0.015;
    lamp.add(lbase);
    for (const y of [1.41, 1.69]) {
      const trim = new THREE.Mesh(new THREE.TorusGeometry(y < 1.5 ? 0.24 : 0.16, 0.006, 4, 20), M.darkSteel);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = y;
      lamp.add(trim);
    }
    lamp.rotation.set(0, 0.4, Math.PI / 2 - 0.04);
    lamp.position.set(px - 4.0, L + 0.2, pz + 2.4);
    this.props.add(lamp);
    // The sofa nearest the doors on fire: somebody's flare, or a round through a phone
    const fl = new THREE.PointLight(0xff8a3a, 6, 9, 1.6);
    fl.position.set(px + 2.9, L + 1.3, pz + 2.6);
    this.group.add(fl);
    this.fires.push({ at: V(px + 2.9, L + 0.5, pz + 2.6), size: 0.8, light: fl });
  }

  /** A window of the floor above onto the atrium: framed, mullioned, a sill, an office behind it. */
  private upperWindow(x: number, z: number, face: number, lit: boolean): void {
    const M = this.M;
    const y = GH + 1.3;
    const mat = new THREE.MeshBasicMaterial({ map: tex(officeWindowCanvas(lit, Math.floor(x * 13 + z * 7 + 99))) });
    this.plane(3.2, 1.4, mat, x, y + 0.7, z, 0, face > 0 ? 0 : Math.PI);
    const fz = z + face * 0.03;
    this.box(3.32, 0.06, 0.07, x, y + 1.4, fz, M.darkSteel);
    this.box(3.32, 0.06, 0.07, x, y - 0.06, fz, M.darkSteel);
    for (const dx of [-1.63, -0.55, 0.55, 1.63]) this.box(0.05, 1.4, 0.07, x + dx, y, fz, M.darkSteel);
    this.box(3.4, 0.05, 0.18, x, y - 0.12, z + face * 0.06, M.soffit);
  }

  private sofa(x: number, z: number, ry: number, mat: THREE.Material): void {
    const g = new THREE.Group();
    const col = (mat as THREE.MeshStandardMaterial).color;
    const cushion = std(col.getHex(), 0.95);
    cushion.color.multiplyScalar(1.12);
    const seam = std(col.getHex(), 0.95);
    seam.color.multiplyScalar(0.7);
    // The base, on four short dark feet
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.24, 0.84), mat);
    base.position.y = 0.2;
    g.add(base);
    for (const [fx, fz] of [[-0.85, -0.34], [0.85, -0.34], [-0.85, 0.34], [0.85, 0.34]]) {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.08, 8), this.M.woodDark);
      foot.position.set(fx, 0.04, fz);
      g.add(foot);
    }
    // Two seat cushions, a little apart, rounded off by a bevel strip
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new RoundedBoxGeometry(0.78, 0.17, 0.72, 3, 0.06), cushion);
      c.position.set(s * 0.39, 0.4, 0.06);
      g.add(c);
      // and the back cushions, plump, leant back a little
      const bc = new THREE.Mesh(new RoundedBoxGeometry(0.78, 0.46, 0.2, 3, 0.08), cushion);
      bc.position.set(s * 0.39, 0.68, -0.22);
      bc.rotation.x = -0.14;
      g.add(bc);
      // Piping round the seat cushion's front edge
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6), seam);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(s * 0.39, 0.485, 0.41);
      g.add(pipe);
    }
    // Two throw pillows tucked into the corners
    for (const s of [-1, 1]) {
      const pil = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.38, 0.12, 3, 0.06), std(s > 0 ? 0xd8c8a0 : 0x8a4a3a, 0.95));
      pil.position.set(s * 0.68, 0.66, -0.06);
      pil.rotation.set(-0.3, s * -0.5, s * 0.15);
      g.add(pil);
    }
    const back = new THREE.Mesh(new RoundedBoxGeometry(1.9, 0.58, 0.18, 2, 0.05), mat);
    back.position.set(0, 0.6, -0.36);
    g.add(back);
    // Rolled arms
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.32, 0.86, 2, 0.04), mat);
      arm.position.set(s * 0.95, 0.43, 0);
      g.add(arm);
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.84, 16), mat);
      roll.rotation.x = Math.PI / 2;
      roll.position.set(s * 0.95, 0.6, 0);
      g.add(roll);
      // The roll's end: a pleated button face
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.012, 16), seam);
      face.rotation.x = Math.PI / 2;
      face.position.set(s * 0.95, 0.6, 0.425);
      g.add(face);
    }
    this.place(g, x, L, z, ry);
    this.block(x - 1, L, z - 0.6, x + 1, L + 0.6, z + 0.6);
  }

  // ------------------------------------------------------------------ mess

  private buildMess(): void {
    const M = this.M;
    // Papers everywhere down there: the floor's worth of in-trays
    for (let i = 0; i < 34; i++) {
      const x = GX0 + 1 + this.rand() * (GX1 - GX0 - 2);
      const z = -18 + this.rand() * 17;
      this.place(scatteredPaper(4 + Math.floor(this.rand() * 6), 0.9), x, L + 0.003, z, this.rand() * 6);
    }
    // Bags and briefcases where people dropped them and ran
    for (let i = 0; i < 9; i++) {
      const x = GX0 + 2 + this.rand() * (GX1 - GX0 - 4);
      const z = -17 + this.rand() * 14;
      this.place(droppedBag(i % 3, [0x2a2a2c, 0x5a3a24, 0x1f2a3a, 0x6a2a2a][i % 4]), x, L, z, this.rand() * 6);
    }
    // A toppled planter, its earth across the stone
    const pot = flowerPot('bushy');
    pot.rotation.set(0, 0.6, Math.PI / 2);
    pot.position.set(17.6, L + 0.25, -2.4);
    this.props.add(pot);
    const dirt = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), M.soil);
    dirt.rotation.x = -Math.PI / 2;
    dirt.scale.set(1.6, 1, 1);
    dirt.position.set(18.3, L + 0.004, -2.2);
    this.props.add(dirt);
    // Glass from the shot-out panes up on the far gallery
    for (let i = 0; i < 40; i++) {
      const s = 0.05 + this.rand() * 0.1;
      this.plane(s, s * 0.6, M.shard, 3 + this.rand() * 12, L + 0.005, -14.6 + this.rand() * 2.5, -Math.PI / 2, this.rand() * 6);
    }
    // And a bin fire by the café, where a flash-bang went off in it
    const fl2 = new THREE.PointLight(0xff8a3a, 3, 6, 1.6);
    fl2.position.set(6.6, L + 1.0, -15.2);
    this.group.add(fl2);
    this.place(trashCan(), 6.6, L, -15.2);
    this.fires.push({ at: V(6.6, L + 0.55, -15.2), size: 0.45, light: fl2 });
    // A wet floor sign somebody's knocked flat, and a lanyard
    {
      const sign = cv(128, 256, (g) => {
        g.fillStyle = '#f2c414';
        g.fillRect(0, 0, 128, 256);
        g.fillStyle = '#1a1a1a';
        g.beginPath();
        g.moveTo(64, 30);
        g.lineTo(104, 100);
        g.lineTo(24, 100);
        g.closePath();
        g.fill();
        g.fillStyle = '#f2c414';
        g.font = 'bold 44px Arial';
        g.textAlign = 'center';
        g.fillText('!', 64, 94);
        g.fillStyle = '#1a1a1a';
        g.font = 'bold 22px Arial';
        g.fillText('CAUTION', 64, 140);
        g.font = 'bold 18px Arial';
        g.fillText('WET', 64, 172);
        g.fillText('FLOOR', 64, 196);
      });
      const wet = new THREE.Group();
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.6), new THREE.MeshLambertMaterial({ map: tex(sign) }));
      face.rotation.x = -Math.PI / 2;
      face.position.y = 0.036;
      wet.add(face);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.6), lam(0xe0b210));
      body.position.y = 0.017;
      wet.add(body);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.04), M.black);
      grip.position.set(0, 0.04, -0.27);
      wet.add(grip);
      this.place(wet, 2.6, L, -2.8, 0.4);
    }
  }

  // ------------------------------------------------------------------ detail

  /** The finishing: ring lights hung in the void, the café's fridge and stools, cameras, bins, a kiosk. */
  private buildDetail(): void {
    const M = this.M;
    // Two big ring lights hung on cables from the trusses, level with the gallery
    for (const [x, z] of [[4.2, -7.8], [14.2, -7.8]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.07, 10, 48), M.darkSteel);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 2.6, z);
      this.props.add(ring);
      const glow = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.035, 8, 48), M.led);
      glow.rotation.x = Math.PI / 2;
      glow.position.set(x, 2.55, z);
      this.props.add(glow);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        this.box(0.012, ROOF - 1.2 - 2.62, 0.012, x + Math.cos(a) * 1.25, 2.62, z + Math.sin(a) * 1.25, M.black);
      }
    }
    // The café's fridge, full of the stuff, at the end of the counter
    const fx = GX0 + 0.5;
    const fz = -4.3;
    this.box(0.8, 1.95, 0.75, fx, L, fz, lam(0x1a1c20), Math.PI / 2);
    this.box(0.02, 1.7, 0.66, fx + 0.39, L + 0.12, fz, M.glassVis);
    const fridgeGlow = this.box(0.01, 1.7, 0.64, fx + 0.36, L + 0.12, fz, M.ledCool);
    void fridgeGlow;
    for (let r = 0; r < 4; r++) {
      this.box(0.6, 0.015, 0.62, fx, L + 0.35 + r * 0.42, fz, M.steel, Math.PI / 2);
      for (let c = 0; c < 5; c++) {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 10), lam(c % 2 ? 0x1d3f8a : 0xc9ced7));
        can.position.set(fx + 0.2, L + 0.44 + r * 0.42, fz - 0.24 + c * 0.12);
        this.props.add(can);
      }
    }
    const brand = cv(256, 64, (g) => {
      g.fillStyle = '#1d3f8a';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#e8343a';
      g.font = 'bold 40px Arial Black, Arial';
      g.textAlign = 'center';
      g.fillText('DEADBULL', 128, 47);
    });
    this.plane(0.66, 0.16, new THREE.MeshBasicMaterial({ map: tex(brand) }), fx + 0.4, L + 1.98, fz, 0, Math.PI / 2);
    this.block(fx - 0.4, L, fz - 0.4, fx + 0.4, L + 2, fz + 0.4);
    // Stools along the counter: two where they were, one over
    for (const [z, over] of [[-5.6, false], [-8.4, true], [-11.2, false]] as [number, boolean][]) {
      const st = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16), lam(0x2a2a2c));
      seat.position.y = 0.76;
      st.add(seat);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.74, 8), M.steel);
      leg.position.y = 0.37;
      st.add(leg);
      const foot = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 18), M.steel);
      foot.rotation.x = Math.PI / 2;
      foot.position.y = 0.28;
      st.add(foot);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 16), M.steel);
      st.add(base);
      if (over) {
        st.rotation.set(0, 1.2, Math.PI / 2);
        st.position.set(GX0 + 1.9, L + 0.2, z);
        this.props.add(st);
      } else this.place(st, GX0 + 1.45, L, z);
    }
    // The chalk board out front, OPEN, and a cup of pens spilled off the counter
    const aboard = cv(128, 192, (g) => {
      g.fillStyle = '#1b1c1d';
      g.fillRect(0, 0, 128, 192);
      g.fillStyle = '#efe9dc';
      g.font = 'bold 26px Georgia';
      g.textAlign = 'center';
      g.fillText('OPEN', 64, 46);
      g.font = '16px Georgia';
      g.fillText('Fresh chai', 64, 92);
      g.fillText('Toasties', 64, 118);
      g.fillText('from 7am', 64, 144);
    });
    const board = new THREE.Group();
    for (const s of [-1, 1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.75), new THREE.MeshLambertMaterial({ map: tex(aboard), side: THREE.DoubleSide }));
      face.position.set(0, 0.36, s * 0.12);
      face.rotation.x = s * 0.17;
      board.add(face);
    }
    this.place(board, 1.6, L, -3.2, 0.5);
    // Recycling bins, the café's, by the counter's far end
    [0x2a6fb8, 0x2e8b57, 0x3a3d40].forEach((c, i) => {
      this.box(0.4, 0.8, 0.45, GX0 + 0.35, L, -12.9 - i * 0.48, lam(c));
      this.box(0.42, 0.04, 0.47, GX0 + 0.35, L + 0.8, -12.9 - i * 0.48, M.black);
    });
    this.block(GX0, L, -14.2, GX0 + 0.6, L + 0.85, -12.6);
    // Cameras up on the columns, watching the floor (they've seen it all)
    for (const x of [2.6, 11.2, 19.8]) {
      const cam = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.24), M.soffit);
      arm.position.z = -0.12;
      cam.add(arm);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.11, 0.26), M.soffit);
      body.position.set(0, -0.04, -0.3);
      body.rotation.x = 0.35;
      cam.add(body);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 10), M.black);
      lens.rotation.x = Math.PI / 2 + 0.35;
      lens.position.set(0, -0.08, -0.43);
      cam.add(lens);
      this.place(cam, x, -1.1, RAIL_Z + 0.03);
    }
    // A wayfinding kiosk by the arcade: its screen gone to the red notice
    const kx = 7.2;
    const kz = -2.4;
    // A totem: a plinth, a brushed body, a lit header, a screen each side
    this.box(0.66, 0.06, 0.4, kx, L, kz, M.black);
    this.box(0.56, 1.78, 0.26, kx, L + 0.06, kz, std(0xaeb4ba, 0.45, 0.25));
    for (const s of [-1, 1]) {
      this.box(0.5, 0.86, 0.012, kx, L + 0.84, kz + s * 0.131, M.black);
      this.box(0.5, 0.1, 0.012, kx, L + 1.72, kz + s * 0.131, M.ledCool);
      this.box(0.3, 0.12, 0.012, kx, L + 0.3, kz + s * 0.131, M.darkSteel);
    }
    this.box(0.58, 0.03, 0.28, kx, L + 1.84, kz, M.darkSteel);
    const kiosk = cv(128, 192, (g) => {
      g.fillStyle = '#9e1018';
      g.fillRect(0, 0, 128, 192);
      g.fillStyle = '#fff';
      g.font = 'bold 22px Arial';
      g.textAlign = 'center';
      g.fillText('LOCKDOWN', 64, 80);
      g.font = '13px Arial';
      g.fillText('Shelter in place', 64, 110);
      g.fillText('Do not use lifts', 64, 130);
    });
    const kioskMat = new THREE.MeshBasicMaterial({ map: tex(kiosk) });
    this.plane(0.46, 0.8, kioskMat, kx, L + 1.27, kz - 0.139, 0, Math.PI);
    this.plane(0.46, 0.8, kioskMat, kx, L + 1.27, kz + 0.139, 0, 0);
    this.block(kx - 0.36, L, kz - 0.22, kx + 0.36, L + 1.9, kz + 0.22);
  }

  // ------------------------------------------------------------------ lights

  private buildLights(): void {
    const g = this.group;
    // Daylight down through the skylight; a grey morning
    g.add(new THREE.HemisphereLight(0xdde6ee, 0x5a5046, 1.2));
    const sun = new THREE.DirectionalLight(0xf4f0e8, 1.1);
    sun.position.set(20, 40, -6);
    sun.target.position.set(16, L, -10);
    g.add(sun, sun.target);
    const lamp = (x: number, y: number, z: number, i: number, d: number, c = 0xfff4e2): void => {
      const l = new THREE.PointLight(c, i, d, 1.5);
      l.position.set(x, y, z);
      g.add(l);
    };
    // The gallery
    for (const x of [-3, 5, 13, 21]) lamp(x, 2.9, 0.2, 5, 9);
    // The stairwell landing, cold and bright
    lamp(0, 2.3, 3.6, 4, 6, 0xeef4ff);
    // On the man at the rail, from behind: he's what the door frames
    lamp(0.2, 2.6, 1.0, 4, 5);
    // The stairs door at the end
    lamp(22.4, 2.8, 0.2, 5, 7);
    // High in the atrium: the upper walls and the far side
    for (const x of [2, 12, 21]) lamp(x, 6.5, -7.6, 8, 20, 0xf0f2f6);
    // The atrium floor
    for (const x of [0, 9, 18])
      for (const z of [-5, -13]) lamp(x, L + 4, z, 6, 14, 0xf2f4f8);
    // The far gallery
    for (const x of [2, 12, 21]) lamp(x, 2.9, -17, 4, 10);
    // Alarm beacons: a red lamp each, on the columns and the walls
    const beacons: [number, number, number][] = [[2.6, L + 3.6, RAIL_Z - 0.05], [19.8, L + 3.6, RAIL_Z - 0.05], [GX0 + 0.15, L + 3.2, -10], [GX1 - 0.15, L + 3.2, -7], [8.5, GH + 0.2, FAR_GAL + 0.35]];
    beacons.forEach(([x, y, z], i) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0x400404 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 12), mat);
      cap.position.set(x, y, z);
      g.add(cap);
      const l = new THREE.PointLight(0xff1a10, 0, 9, 1.6);
      l.position.set(x, y, z);
      g.add(l);
      this.strobes.push({ light: l, mat, phase: i * 0.37 });
    });
  }
}
