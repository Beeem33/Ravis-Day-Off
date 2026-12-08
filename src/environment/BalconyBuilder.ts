import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';
import { ceilingTileCanvas } from './OfficeLevelBuilder';
import { BreakableGlass } from './BreakableGlass';
import {
  officeChair, trashCan, paperStack, flowerPot, wallArt, officeDesk, coffeeTable, waterCooler, pcTower, roomSign,
  deskMonitor, scatteredPaper, spilledCoffee, fireAlarm, deskPhone, sodaCan
} from './OfficeProps';
import { wallBoard, wallClock, fireExtinguisher } from './Dressing';
import { cardboardBox, hoseReel, doorSign, ecMug } from './Level13Props';
import { mergeStatic } from './mergeStatic';

/**
 * The gallery: the first floor's walkway along the top of the atrium, the
 * morning they come in through the front. Between the call floor (Level 1)
 * and the office proper (Level 2).
 *
 *  - The way in (x ±1.25, z 1.8..6.6): a short passage from the call floor's
 *    exit, straight out onto the gallery. One of them is leaning on the rail
 *    dead ahead, watching the floor below.
 *  - The gallery (x -7..40, z -1.4..1.8, floor y 0): carpet, office doors
 *    along the back wall, a glass balustrade along the front. The door at
 *    the east end is the way on.
 *  - The atrium (floor y -5.4): the café, the reception island, the
 *    escalators up to the far gallery, the lounge round the big planter and
 *    the open desks — overrun. A skylight over the lot.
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
  /** Floor level down in the atrium. */
  lowerY: number;
  /** The door at the end of the gallery: its leaf (hinged), and where it is. */
  exitPivot: THREE.Object3D;
  exitAt: THREE.Vector3;
  /** Where the grenade comes up from below. */
  blastX: number;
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
const GX1 = 40;
const RAIL_Z = -1.4;
const BACK_Z = 1.8;
const GH = 3.2; // gallery ceiling
const FAR_GAL = -19.5; // far gallery's edge
const FAR_Z = -26;
const ROOF = 9.6;
const ENTRY = { x0: -1.25, x1: 1.25, z1: 6.6 };
const BLAST_X = 14;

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

/** The hanging banners: the company's stripe and mark. */
function bannerCanvas(i: number): HTMLCanvasElement {
  return cv(128, 512, (g) => {
    g.fillStyle = ['#1d3d5c', '#e9e4d8', '#1d3d5c'][i % 3];
    g.fillRect(0, 0, 128, 512);
    g.fillStyle = i % 3 === 1 ? '#1d3d5c' : '#e9b23a';
    g.fillRect(0, 380, 128, 14);
    g.fillRect(0, 400, 128, 4);
    g.fillStyle = i % 3 === 1 ? '#1d3d5c' : '#f2f0ea';
    g.font = 'bold 30px Arial, sans-serif';
    g.textAlign = 'center';
    g.save();
    g.translate(64, 190);
    g.rotate(-Math.PI / 2);
    g.fillText('RAVI-CALL', 0, 10);
    g.restore();
    g.beginPath();
    g.arc(64, 440, 18, 0, Math.PI * 2);
    g.lineWidth = 5;
    g.strokeStyle = g.fillStyle as string;
    g.stroke();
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
  private exitPivot = new THREE.Group();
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
    this.buildEscalators();
    this.buildCafe();
    this.buildReception();
    this.buildLounge();
    this.buildDesks();
    this.buildMess();
    this.buildLights();
    this.shootables = mergeStatic(this.group, [this.props], this.shootables, { cell: 14 });
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: this.glassPanes,
      guards: this.guards,
      playerSpawn: V(0, 0, 5.6),
      playerSpawnYaw: 0,
      lookout: { pos: V(0.1, 0, -0.8), yaw: 0 },
      kickPane: this.kickPane,
      lowerY: L,
      exitPivot: this.exitPivot,
      exitAt: V(GX1 - 0.3, 0, 0.2),
      blastX: BLAST_X,
      fires: this.fires,
      strobes: this.strobes,
      sparkAt: V(29.6, 2.55, -0.3),
      screen: this.screenMat,
      runnerPaths: [
        [V(8, L, 1.1), V(8, L, -3.6), V(5.2, L, -14.4), V(-2, L, -16.6), V(GX0 + 0.4, L, -16)],
        [V(20, L, 1.1), V(17.4, L, -4), V(17.6, L, -15.4), V(8, L, -17), V(GX0 + 0.4, L, -16)],
        [V(32, L, 1.1), V(30.6, L, -2.6), V(30.4, L, -17.8), V(GX1 - 0.4, L, -16)],
        [V(20, L, 1.1), V(23.6, L, -3.6), V(23.4, L, -17), V(GX1 - 0.4, L, -16)],
        [V(8, L, 1.1), V(10.5, L, -4.4), V(17.2, L, -4.6), V(17.6, L, -16.2), V(GX1 - 0.4, L, -16)]
      ],
      hostageGuard: { pos: V(12.6, L, -13.4), yaw: Math.PI },
      hostages: [
        { pos: V(11.4, L, -10.6), yaw: Math.PI },
        { pos: V(12.6, L, -10.4), yaw: Math.PI },
        { pos: V(13.8, L, -10.7), yaw: Math.PI }
      ],
      hunters: [
        [V(2.5, L, -15.5), V(5.5, L, -9.5), V(-1.5, L, -14.5)],
        [V(28.5, L, -14.5), V(27, L, -4.2), V(33, L, -12.5)]
      ],
      thrower: { pos: V(15.6, L, -4.6), yaw: Math.PI * 0.85 },
      corpses: [
        { pos: V(-2.6, L, -9.6), yaw: 0.4 },
        { pos: V(14.8, L, -3.9), yaw: 2.2 },
        { pos: V(26.2, L, -6.4), yaw: -1.1 },
        { pos: V(34.2, L, -15.6), yaw: 1.9 },
        { pos: V(9.4, L, -17), yaw: -2.4 },
        { pos: V(24.6, 0, 0.9), yaw: -1.6 }
      ],
      cowering: [
        { pos: V(-5.3, L, -7.4), yaw: -Math.PI / 2 },
        { pos: V(-5.4, L, -9.6), yaw: -Math.PI / 2 },
        { pos: V(26.4, L, -11.3), yaw: 0.3 },
        { pos: V(37.6, L, -6.6), yaw: Math.PI / 2 }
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

    // Back wall of the gallery, either side of the way in
    this.wallX(GX0, ENTRY.x0, BACK_Z + T / 2, 0, GH, M.wall, -1);
    this.wallX(ENTRY.x1, GX1, BACK_Z + T / 2, 0, GH, M.wall, -1);
    this.solid(ENTRY.x1 - ENTRY.x0, GH - 2.4, T, 0, 2.4, BACK_Z + T / 2, M.wall);
    // Under the gallery: the arcade's back wall, the doors staff come out of
    this.wallX(GX0, GX1, BACK_Z + T / 2, L, -0.44 - L, M.wallCool, -1);
    for (const x of [8, 20, 32]) {
      this.box(1.8, 2.3, 0.05, x, L, BACK_Z - 0.03, M.black);
      this.box(2.0, 0.08, 0.08, x, L + 2.3, BACK_Z - 0.06, M.doorFrame);
      this.box(0.08, 2.3, 0.08, x - 0.94, L, BACK_Z - 0.06, M.doorFrame);
      this.box(0.08, 2.3, 0.08, x + 0.94, L, BACK_Z - 0.06, M.doorFrame);
      // Propped open: one leaf swung back against the wall
      this.box(0.04, 2.22, 0.88, x - 0.88, L, BACK_Z - 0.5, M.frosted, 0);
    }
    // Shopfront under the gallery: the café's back office, a print shop
    this.box(5, 2.6, 0.04, 26, L, BACK_Z - 0.03, M.windowWarm);
    this.box(4, 2.6, 0.04, 14, L, BACK_Z - 0.03, M.windowWarm);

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
    for (let x = GX0 + 2.5; x < GX1 - 1; x += 4.5) {
      this.box(3.2, 1.4, 0.04, x, GH + 1.3, RAIL_Z - 0.34, this.rand() < 0.75 ? M.window : M.black);
      this.box(3.3, 0.08, 0.14, x, GH + 1.22, RAIL_Z - 0.38, M.darkSteel);
    }

    // The skylight: a steel grid over glass, and the sky through it
    const sx = GX1 - GX0;
    const sz = RAIL_Z - FAR_GAL;
    this.plane(sx, sz, M.sky, (GX0 + GX1) / 2, ROOF, (RAIL_Z + FAR_GAL) / 2, Math.PI / 2);
    for (let x = GX0; x <= GX1 + 0.01; x += 2.35) this.box(0.12, 0.22, sz, x, ROOF - 0.22, (RAIL_Z + FAR_GAL) / 2, M.darkSteel);
    for (let z = FAR_GAL; z <= RAIL_Z + 0.01; z += 3.6) this.box(sx, 0.22, 0.12, (GX0 + GX1) / 2, ROOF - 0.22, z, M.darkSteel);
    // Two trusses across under it
    for (const z of [-13.2, -7.6]) {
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
    for (const x of [3.2, 13.2, 23.2, 33.2]) {
      this.column(x, RAIL_Z + 0.35, L, -0.44);
      this.column(x, FAR_GAL - 0.35, L, -0.44);
    }

    // The banners, hung from the trusses
    // (clear of the lockdown screen behind, at x 12..20)
    [2.5, 27.5, 35.5].forEach((bx, i) => {
      this.plane(1.3, 5.2, new THREE.MeshLambertMaterial({ map: tex(bannerCanvas(i)), side: THREE.DoubleSide }), bx, ROOF - 4.2, -10.4, 0, 0.12 * (i - 1));
      this.box(1.45, 0.06, 0.06, bx, ROOF - 1.6, -10.4, M.darkSteel);
    });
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
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, GX1 - GX0, 10), M.steel);
    rail.rotation.z = Math.PI / 2;
    rail.position.set((GX0 + GX1) / 2, H + 0.02, RAIL_Z);
    this.props.add(rail);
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
      [5.2, 'FINANCE', 'Accounts · Payroll'],
      [9.6, 'PRINT ROOM', ''],
      [19.2, 'HR', 'People Team'],
      [27.8, 'MEETING 4', ''],
      [35.2, 'TRAINING', 'Room 1.12']
    ];
    for (const [x, label, sub] of doors) {
      this.box(1.06, 2.2, 0.06, x, 0, wallFace - 0.03, M.door);
      this.box(1.22, 0.07, 0.1, x, 2.2, wallFace - 0.05, M.doorFrame);
      this.box(0.07, 2.2, 0.1, x - 0.58, 0, wallFace - 0.05, M.doorFrame);
      this.box(0.07, 2.2, 0.1, x + 0.58, 0, wallFace - 0.05, M.doorFrame);
      this.box(0.04, 0.04, 0.12, x + 0.38, 1.02, wallFace - 0.1, M.steel);
      this.box(0.5, 2.1, 0.03, x + 0.95, 0.05, wallFace - 0.02, M.frosted);
      this.place(roomSign(label, sub), x - 0.98, 1.5, wallFace - 0.02, Math.PI);
    }
    // Bullet holes and a kicked-in look on the HR door: it's open a crack, dark behind
    this.box(0.9, 2.15, 0.04, 19.05, 0, wallFace - 0.42, M.door, -0.6);

    // Art, boards, a clock, the alarm point
    this.place(wallArt('peaks'), 2.6, 1.6, wallFace, Math.PI);
    this.place(wallArt('coast'), 14.4, 1.6, wallFace, Math.PI);
    this.place(wallArt('dunes'), 31.6, 1.6, wallFace, Math.PI);
    this.place(wallArt('together'), -2.9, 1.55, wallFace, Math.PI);
    this.place(wallClock(), 23.4, 2.5, wallFace, Math.PI);
    this.place(fireAlarm(), 7.4, 1.4, wallFace, Math.PI);
    this.place(fireAlarm(), 33.4, 1.4, wallFace, Math.PI);
    this.place(hoseReel(), 25.9, 0.9, wallFace - 0.12, Math.PI);
    this.place(fireExtinguisher(), 33.9, 0, wallFace - 0.15, Math.PI);
    const dir = wallBoard(directoryCanvas(), 0.5, 1.0, { lit: true });
    this.place(dir, 12.2, 1.55, wallFace - 0.01, Math.PI);

    // Bench, plants, bins
    this.bench(16.6, wallFace - 0.32);
    this.block(15.75, 0, wallFace - 0.55, 17.45, 0.45, wallFace);
    for (const [x, k] of [[3.6, 'tall'], [21.2, 'bushy'], [30.8, 'tall'], [38.6, 'bushy'], [-6.2, 'tall']] as [number, 'tall' | 'bushy'][]) {
      this.place(flowerPot(k), x, 0, wallFace - 0.4);
      this.block(x - 0.3, 0, wallFace - 0.7, x + 0.3, 1, wallFace);
    }
    this.place(trashCan(), 11.2, 0, wallFace - 0.25);
    this.place(trashCan(), 29.4, 0, wallFace - 0.25);

    // The water cooler, knocked flat, its bottle rolled off and the water out across the carpet
    const cooler = waterCooler();
    cooler.rotation.set(0, 0.3, -Math.PI / 2);
    cooler.position.set(22.3, 0.17, 1.0);
    this.props.add(cooler);
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.9, 28), M.water);
    puddle.scale.set(1.5, 1, 1);
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(21.4, 0.006, 0.6);
    this.props.add(puddle);
    this.block(21.5, 0, 0.55, 23.1, 0.4, 1.45);

    // Papers off someone's desk, a laptop bag, a lanyard, coffee
    for (const [x, z, n] of [[4.5, 0.4, 8], [11.4, -0.2, 6], [18.1, 0.2, 9], [26.6, -0.4, 7], [34, 0.5, 6]]) this.place(scatteredPaper(n, 1.1), x, 0.003, z, this.rand() * 6);
    const bag = this.box(0.42, 0.3, 0.12, 10.6, 0, 0.9, lam(0x2a2a2c), 0.7);
    void bag;
    this.place(spilledCoffee(), 7.8, 0.004, -0.3, 1.2);
    this.place(ecMug(false), 7.95, 0, -0.1).rotation.z = Math.PI / 2;

    // The ceiling panel over x 29.6 has come down at one end and hangs off its wires
    const panel = this.box(1.2, 0.03, 0.6, 29.6, 2.4, -0.3, M.led);
    panel.rotation.set(0, 0, 0.55);
    panel.position.set(29.3, 2.7, -0.3);
    this.box(0.01, 0.6, 0.01, 30.1, 2.6, -0.45, M.black);
    this.box(0.01, 0.4, 0.01, 30.1, 2.8, -0.15, M.black);
    this.box(1.2, 0.02, 0.6, 29.6, GH - 0.03, -0.3, M.black);

    // Ceiling lights over the walk
    for (let x = GX0 + 2; x < GX1; x += 4) {
      if (Math.abs(x - 29) < 1) continue;
      this.box(1.2, 0.03, 0.6, x, GH - 0.035, 0.2, M.led);
    }
    // Exit signs
    for (const x of [8, 26]) this.exitSign(x, GH - 0.35, 0.2, 0);
  }

  private bench(x: number, z: number): void {
    const M = this.M;
    this.box(1.6, 0.06, 0.42, x, 0.42, z, M.wood);
    this.box(1.6, 0.06, 0.06, x, 0.8, z + 0.19, M.wood);
    for (const dx of [-0.7, 0.7]) {
      this.box(0.05, 0.42, 0.38, x + dx, 0, z, M.darkSteel);
      this.box(0.05, 0.4, 0.05, x + dx, 0.45, z + 0.19, M.darkSteel);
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
    this.solid(ENTRY.x1 - ENTRY.x0, 0.4, ENTRY.z1 - BACK_Z, 0, -0.4, (BACK_Z + ENTRY.z1) / 2, M.soffit);
    this.plane(ENTRY.x1 - ENTRY.x0, ENTRY.z1 - BACK_Z, M.carpetEntry, 0, 0.003, (BACK_Z + ENTRY.z1) / 2, -Math.PI / 2);
    this.wallZ(BACK_Z, ENTRY.z1, ENTRY.x0 - T / 2, 0, 2.6, M.wall, 1);
    this.wallZ(BACK_Z, ENTRY.z1, ENTRY.x1 + T / 2, 0, 2.6, M.wall, -1);
    this.wallX(ENTRY.x0 - T, ENTRY.x1 + T, ENTRY.z1 + T / 2, 0, 2.6, M.wall, -1);
    this.plane(ENTRY.x1 - ENTRY.x0, ENTRY.z1 - BACK_Z, M.soffit, 0, 2.6, (BACK_Z + ENTRY.z1) / 2, Math.PI / 2);
    // The door he came through, shut behind him
    this.box(1.06, 2.2, 0.06, 0, 0, ENTRY.z1 - 0.04, M.door);
    this.box(1.2, 0.07, 0.08, 0, 2.2, ENTRY.z1 - 0.05, M.doorFrame);
    this.box(0.24, 0.04, 0.04, 0.32, 1.02, ENTRY.z1 - 0.1, M.steel);
    this.box(0.9, 0.03, 0.45, 0, 2.565, 4.2, M.led);
    this.place(doorSign('GALLERY', 'Level 1 · Atrium', 0.7, 0.24), ENTRY.x1 + 0.005, 1.7, 3.2, -Math.PI / 2);
    this.place(wallArt('dial'), ENTRY.x0 + 0.01, 1.55, 4.3, Math.PI / 2);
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
      this.box(4.2, 2.4, 0.04, x + 2, 0, FAR_Z + 0.2, this.rand() < 0.6 ? M.window : M.windowWarm);
      this.box(0.08, 2.6, 0.1, x, 0, FAR_Z + 0.22, M.darkSteel);
    }
    for (let x = GX0 + 3; x < GX1 - 2; x += 4) this.box(1.2, 0.03, 0.6, x, GH - 0.035, (FAR_GAL + FAR_Z) / 2, M.led);
    // Upper floor windows, the other side
    for (let x = GX0 + 2.5; x < GX1 - 1; x += 4.5) this.box(3.2, 1.4, 0.04, x, GH + 1.3, FAR_GAL + 0.3, this.rand() < 0.7 ? M.window : M.black);

    // The lockdown notice on a big screen above the far gallery, facing him
    this.screenMat = new THREE.MeshBasicMaterial({ map: tex(lockdownCanvas()), color: 0xffffff });
    const scr = this.plane(8, 3, this.screenMat, 16, GH + 3.1, FAR_GAL + 0.3, 0, 0, this.group);
    void scr;
    this.box(8.3, 3.3, 0.18, 16, GH + 1.45, FAR_GAL + 0.18, M.black);

    // Under the far gallery: the lift lobby, doors shut, and the exits either end
    for (const x of [10, 14, 18]) {
      this.box(1.4, 2.4, 0.06, x, L, FAR_Z + 0.04, M.steel);
      this.box(1.6, 0.12, 0.08, x, L + 2.45, FAR_Z + 0.06, M.darkSteel);
    }
    for (const [x, ry] of [[GX0 + 0.02, Math.PI / 2], [GX1 - 0.02, -Math.PI / 2]] as [number, number][]) {
      const s = Math.sign(-ry);
      this.box(0.06, 2.4, 2.2, x - s * 0.02, L, -16, M.black);
      this.exitSign(x - s * 0.08, L + 2.65, -16, ry);
    }
    // Café menu and the clock on the west wall
    this.place(wallBoard(menuCanvas(), 2.2, 1.1, { lit: false }), GX0 + 0.12, L + 2.3, -8.4, Math.PI / 2);
    this.place(wallClock(0.3), GX0 + 0.12, L + 3.6, -8.4, Math.PI / 2);
  }

  // ------------------------------------------------------------- escalators

  private buildEscalators(): void {
    const M = this.M;
    const z0 = -9.6; // bottom
    const z1 = FAR_GAL; // top
    const run = z0 - z1;
    const rise = -L;
    const len = Math.hypot(run, rise);
    const ang = Math.atan2(rise, run);
    for (const x of [19.9, 21.5]) {
      const g = new THREE.Group();
      g.position.set(x, L / 2, (z0 + z1) / 2);
      g.rotation.x = ang;
      this.group.add(g);
      const steps = new THREE.Mesh(new THREE.PlaneGeometry(1.0, len), M.tread);
      steps.rotation.x = -Math.PI / 2;
      steps.position.y = 0.05;
      g.add(steps);
      const truss = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, len + 0.6), M.steel);
      truss.position.y = -0.33;
      g.add(truss);
      for (const s of [-1, 1]) {
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.9, len), M.glassVis);
        side.position.set(s * 0.58, 0.5, 0);
        g.add(side);
        const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, len + 0.4), M.rubber);
        hand.position.set(s * 0.58, 0.98, 0);
        g.add(hand);
      }
    }
    // Landings and the plates at the foot
    this.box(3.4, 0.04, 1.4, 20.7, L, z0 + 0.6, M.darkSteel);
    this.box(3.4, 0.04, 1.4, 20.7, 0, z1 - 0.6, M.darkSteel);
    this.block(19.1, L, z1, 22.3, 0, z0);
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
    }
    this.place(machine, cx, L + 1.1, -6.2);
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
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 22), M.tableTop);
    top.position.y = 0.74;
    g.add(top);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8), M.darkSteel);
    stem.position.y = 0.37;
    g.add(stem);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.03, 16), M.darkSteel);
    foot.position.y = 0.015;
    g.add(foot);
    if (knocked) {
      // Over on its side, the top rolled a step away from where it stood
      g.rotation.set(0, this.rand() * 6, Math.PI / 2 - 0.08);
      g.position.set(x + 0.4, L + 0.42, z);
      this.props.add(g);
      this.block(x - 0.1, L, z - 0.45, x + 0.85, L + 0.85, z + 0.45);
    } else {
      this.place(g, x, L, z);
      this.block(x - 0.42, L, z - 0.42, x + 0.42, L + 0.76, z + 0.42);
      if (this.rand() < 0.7) this.place(ecMug(true), x + 0.12, L + 0.76, z - 0.05);
      if (this.rand() < 0.5) this.place(paperStack(3, 0.08), x - 0.15, L + 0.76, z + 0.1, this.rand() * 3);
    }
    for (const a of [0.5, 0.5 + Math.PI]) {
      const ch = this.cafeChair();
      const fallen = knocked || this.rand() < 0.45;
      const r = 0.72 + (fallen ? this.rand() * 0.6 : 0);
      ch.position.set(x + Math.cos(a) * r, L, z + Math.sin(a) * r);
      ch.rotation.y = -a - Math.PI / 2 + (this.rand() - 0.5) * 0.8;
      if (fallen) {
        ch.rotation.x = -Math.PI / 2 + 0.12;
        ch.position.y = L + 0.22;
      }
      this.props.add(ch);
    }
  }

  private cafeChair(): THREE.Group {
    const M = this.M;
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.42), M.wood);
    seat.position.y = 0.45;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.03), M.wood);
    back.position.set(0, 0.66, -0.2);
    back.rotation.x = -0.12;
    g.add(back);
    for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.45, 0.03), M.darkSteel);
      leg.position.set(dx, 0.225, dz);
      g.add(leg);
    }
    return g;
  }

  // ------------------------------------------------------------- reception

  private buildReception(): void {
    const M = this.M;
    // A long reception island, its front to the gallery
    this.solid(6.2, 1.1, 0.7, 12.6, L, -7.2, M.counter, { surface: 'wood' });
    this.box(6.4, 0.05, 0.9, 12.6, L + 1.1, -7.2, M.counterTop);
    this.box(6.2, 0.12, 0.02, 12.6, L + 0.85, -6.84, M.ledCool);
    for (const x of [10.6, 12.6, 14.6]) {
      const m = deskMonitor();
      this.place(m, x, L + 1.12, -7.35, Math.PI);
    }
    this.place(deskPhone(), 11.6, L + 1.12, -7.5, Math.PI);
    // A monitor knocked off onto the floor, a chair rolled out into the open
    const fallen = deskMonitor();
    fallen.rotation.set(-Math.PI / 2, 0, 0.4);
    fallen.position.set(15.9, L + 0.05, -8.4);
    this.props.add(fallen);
    const ch = officeChair();
    ch.rotation.set(0, 0.8, Math.PI / 2 - 0.1);
    ch.position.set(9.0, L + 0.32, -8.6);
    this.props.add(ch);
    // A visitors' rope line, half of it down
    for (const [x, z, down] of [[8.4, -5.6, false], [8.4, -4.2, true], [16.8, -5.6, false]] as [number, number, boolean][]) {
      const p = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 8), M.steel);
      pole.position.y = 0.475;
      p.add(pole);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 14), M.steel);
      base.position.y = 0.02;
      p.add(base);
      if (down) p.rotation.z = Math.PI / 2 - 0.1;
      this.place(p, x, L + (down ? 0.16 : 0), z);
    }
  }

  // ---------------------------------------------------------------- lounge

  private buildLounge(): void {
    const M = this.M;
    // The planter island: a ring of stone, earth, and a tree up toward the skylight
    const px = 27.2;
    const pz = -9.6;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.75, 0.55, 30), M.planter);
    ring.position.set(px, L + 0.275, pz);
    this.group.add(ring);
    this.shootables.push(ring);
    this.block(px - 1.7, L, pz - 1.7, px + 1.7, L + 0.55, pz + 1.7);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.04, 30), M.soil);
    soil.position.set(px, L + 0.54, pz);
    this.props.add(soil);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 4.2, 10), M.trunk);
    trunk.position.set(px, L + 2.6, pz);
    this.props.add(trunk);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = 0.6 + this.rand() * 0.6;
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 + this.rand() * 0.5, 1), i % 2 ? M.leaf : M.leafDark);
      blob.position.set(px + Math.cos(a) * r, L + 4.3 + this.rand() * 1.4, pz + Math.sin(a) * r);
      this.props.add(blob);
    }
    // Sofas round it, one shoved askew; a coffee table with the magazines everywhere
    this.sofa(px - 2.6, pz + 3.2, 0.2, M.sofaB);
    this.sofa(px + 2.9, pz + 2.6, -0.5, M.sofa);
    this.sofa(px + 2.6, pz - 3.4, Math.PI + 0.25, M.sofaB);
    this.place(coffeeTable(), px - 0.6, L, pz + 3.6, 0.1);
    this.block(px - 1.2, L, pz + 3.2, px, L + 0.45, pz + 4.0);
    this.place(scatteredPaper(8, 1.4), px - 0.4, L + 0.004, pz + 4.4);
  }

  private sofa(x: number, z: number, ry: number, mat: THREE.Material): void {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.85), mat);
    seat.position.y = 0.21;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.2), mat);
    back.position.set(0, 0.6, -0.33);
    g.add(back);
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, 0.85), mat);
      arm.position.set(s * 0.95, 0.52, 0);
      g.add(arm);
    }
    this.place(g, x, L, z, ry);
    this.block(x - 1, L, z - 0.6, x + 1, L + 0.6, z + 0.6);
  }

  // ----------------------------------------------------------------- desks

  private buildDesks(): void {
    const M = this.M;
    // Three rows of hot desks at the east end, a screen between each pair
    for (const z of [-5.2, -9.8, -14.4]) {
      for (const x of [32.4, 34.2, 36.0, 37.8]) {
        const knocked = this.rand() < 0.2;
        const d = officeDesk(1.6);
        this.place(d, x, L, z, 0);
        this.block(x - 0.8, L, z - 0.38, x + 0.8, L + 0.76, z + 0.38);
        if (!knocked) {
          const m = deskMonitor();
          this.place(m, x - 0.1, L + 0.745, z - 0.16);
          this.place(pcTower(), x + 0.55, L, z - 0.1);
        }
        if (this.rand() < 0.5) this.place(paperStack(6, 0.05), x + 0.35, L + 0.745, z + 0.1, this.rand());
        if (this.rand() < 0.4) this.place(sodaCan(), x - 0.5, L + 0.745, z + 0.15);
        // The chair: pushed back, spun, or over
        const ch = officeChair();
        const r = this.rand();
        if (r < 0.35) {
          ch.rotation.set(0, this.rand() * 6, Math.PI / 2 - 0.15);
          ch.position.set(x + (this.rand() - 0.5), L + 0.3, z + 1.1 + this.rand() * 0.4);
        } else {
          ch.rotation.y = Math.PI + (this.rand() - 0.5) * 1.6;
          ch.position.set(x + (this.rand() - 0.5) * 0.6, L, z + 0.8 + this.rand() * 0.6);
        }
        this.props.add(ch);
      }
      // The screen down the middle of the row
      this.box(7.4, 0.45, 0.04, 35.1, L + 0.75, z - 0.4, lam(0x55616d));
    }
    // A monitor and its tower on the floor where somebody dragged the cable
    const m = deskMonitor();
    m.rotation.set(Math.PI / 2, 0, 0.3);
    m.position.set(33.4, L + 0.04, -7.4);
    this.props.add(m);
    // Boxes of someone's leaving do, dropped
    this.place(cardboardBox(0.5, 0.35, 0.4), 39.2, L, -3.4, 0.3);
    this.place(cardboardBox(0.45, 0.3, 0.35), 38.7, L, -2.6, 1.1);
    // A burning desk: the papers on it went up, then the desk
    const burnt = this.box(1.6, 0.05, 0.75, 34.2, L + 0.72, -9.8, M.woodDark);
    void burnt;
    const fl = new THREE.PointLight(0xff8a3a, 6, 9, 1.6);
    fl.position.set(34.2, L + 1.4, -9.2);
    this.group.add(fl);
    this.fires.push({ at: V(34.2, L + 0.78, -9.8), size: 0.8, light: fl });
    // And a bin fire by the café, where a flash-bang went off in it
    const fl2 = new THREE.PointLight(0xff8a3a, 3, 6, 1.6);
    fl2.position.set(6.6, L + 1.0, -14.8);
    this.group.add(fl2);
    this.place(trashCan(), 6.6, L, -15.2);
    this.fires.push({ at: V(6.6, L + 0.55, -15.2), size: 0.45, light: fl2 });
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
      this.box(0.4 + this.rand() * 0.15, 0.28, 0.12, x, L, z, lam([0x2a2a2c, 0x5a3a24, 0x1f2a3a][i % 3]), this.rand() * 6).rotation.z = this.rand() < 0.5 ? Math.PI / 2 : 0;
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
      this.plane(s, s * 0.6, M.shard, 8 + this.rand() * 10, L + 0.005, -18.4 + this.rand() * 2.5, -Math.PI / 2, this.rand() * 6);
    }
    // A wet floor sign somebody's knocked flat, and a lanyard
    this.box(0.3, 0.02, 0.62, 2.6, L, -2.8, lam(0xf2c414), 0.4);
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
    for (const x of [-3, 5, 13, 21, 29, 37]) lamp(x, 2.9, 0.2, 5, 9);
    lamp(0, 2.4, 4.2, 4, 6);
    // On the man at the rail, from behind: he's what the passage frames
    lamp(0.2, 2.6, 1.2, 4, 5);
    // The stairs door at the end
    lamp(38.4, 2.8, 0.2, 5, 7);
    // High in the atrium: the upper walls and the far side
    for (const x of [4, 20, 34]) lamp(x, 6.5, -10, 8, 22, 0xf0f2f6);
    // The atrium floor
    for (const x of [0, 12, 24, 35])
      for (const z of [-5, -14]) lamp(x, L + 4, z, 6, 14, 0xf2f4f8);
    // The far gallery
    for (const x of [4, 20, 34]) lamp(x, 2.9, -22.5, 4, 10);
    // Alarm beacons: a red lamp each, on the columns and the walls
    const beacons: [number, number, number][] = [[3.2, L + 3.6, RAIL_Z - 0.05], [23.2, L + 3.6, RAIL_Z - 0.05], [GX0 + 0.15, L + 3.2, -12], [GX1 - 0.15, L + 3.2, -8], [16, GH + 0.2, FAR_GAL + 0.35]];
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
