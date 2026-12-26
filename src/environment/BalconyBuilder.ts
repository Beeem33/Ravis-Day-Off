import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';
import { BreakableGlass } from './BreakableGlass';
import { officeChair, trashCan, paperStack, flowerPot, wallArt, spilledCoffee } from './OfficeProps';
import { mergeStatic } from './mergeStatic';
import { atriumTree, droppedBag } from './AtriumTree';
import { bakeGlow, reorder, takesGlow, weld } from './LabKit';
import type { GlowLamp, P3 } from './LabKit';
import {
  AMBER, NAVY, atriumReflection, blockCanvas, carpetCanvas, concreteCanvas, galleryCeilingCanvas, gkit, mark, panelCanvas, plasterCanvas, shiny,
  skyCanvas, stoneCanvas, tex
} from './GalleryKit';
import type { GK, GPrint } from './GalleryKit';
import * as P from './GalleryProps';
import { STAIR_B, fireFrame, stairB } from './StairB';
import type { EscalatorShape } from './GalleryProps';

/**
 * The gallery: the first floor's walkway along the top of the atrium, the
 * morning they come in through the front. Between the call floor (Level 1)
 * and the office proper (Level 2).
 *
 *  - The way in (x ±1.5, z 2..10, see StairB): the top landing of stairwell B, up
 *    from the ground-floor corridor, and its fire door out onto the gallery.
 *    One of them is leaning on the rail dead ahead, watching the floor below.
 *  - The gallery (x -7..24, z -1.4..1.8, floor y 0): carpet, office doors
 *    along the back wall, a glass balustrade along the front. The door at
 *    the east end is the way on.
 *  - The atrium (floor y -5.4): the café, the reception island, the lift
 *    lobby under the far gallery, the lounge round the big planter and the
 *    escalator down the east side, still running — overrun. A skylight over
 *    the lot.
 *
 * What's in it is made in GalleryProps, out of GalleryKit's finishes and
 * its one sheet of prints; it's folded here into a few meshes for each part
 * of the place, with the light of everything lit in it baked on. What moves
 * is kept apart, for GalleryFx.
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
  /** What GalleryFx keeps moving, and what it breaks. */
  live: GalleryLive;
}

/** The parts of the place that move, flicker or can be broken. */
export interface GalleryLive {
  /** The strip under the balustrade's rail, one length per pane: its instances' colours are how bright. */
  led: THREE.InstancedMesh;
  /** The atrium's banners: one mesh, waving and (one of them) burning in its shader. */
  banners: { uniforms: { uT: { value: number }; uBurn: { value: number }; uWho: { value: number } }; at: { foot: THREE.Vector3; w: number; h: number; face: THREE.Vector3 }[] };
  /** The lockdown screen's shader: its time, how badly it's glitching, the modules shot out of it (x, y, radius in its own metres). */
  screen: { uScr: { value: number }; uGlitch: { value: number }; uDead: { value: THREE.Vector3[] } };
  /** Where that screen is: its middle, half its size. */
  screenAt: THREE.Vector3;
  leaves: { uT: { value: number }; uGust: { value: number } };
  treeAt: THREE.Vector3;
  sky: THREE.Texture;
  /** The sun on the atrium's floor. */
  sunlight: THREE.MeshBasicMaterial;
  steps: THREE.InstancedMesh;
  stepShape: EscalatorShape;
  /** The foot of the escalator, where its steps go in. */
  stepFoot: THREE.Vector3;
  /** The lift whose doors keep trying to shut on what's in them. */
  liftDoors: [THREE.Object3D, THREE.Object3D];
  liftAt: THREE.Vector3;
  /** The neon over the café. */
  neon: THREE.MeshBasicMaterial;
  neonAt: THREE.Vector3;
  /** The ring light that comes down: hung from its middle at the top. */
  ring: THREE.Group;
  /** The ring itself, in that (`ringDrop` under it), and the cables, which stay up. */
  ringBody: THREE.Object3D;
  ringCables: THREE.Object3D;
  ringGlow: THREE.MeshBasicMaterial;
  /** Its own size, and how far under where it's hung it is. */
  ringR: number;
  ringDrop: number;
  /** Where the other one hangs. */
  ring2At: THREE.Vector3;
  /** The ceiling panel by its wires, hung from its one good corner. */
  panel: THREE.Object3D;
  panelGlow: THREE.MeshBasicMaterial;
  /** The skylight: the pane that goes, and what's drawn there once it has. */
  hole: THREE.Object3D;
  holeAt: THREE.Vector3;
  /** Things that do something of their own when they're hit. */
  touch: { kind: TouchKind; box: THREE.Box3; at: THREE.Vector3 }[];
}
export type TouchKind = 'espresso' | 'fridge' | 'extinguisher' | 'glass' | 'screen' | 'ring' | 'lamp' | 'neon' | 'tree' | 'sofa' | 'riser' | 'hose' | 'panel' | 'led' | 'pastry' | 'tablet' | 'plant';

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
const RAIL_H = 1.1;
const MID = (GX0 + GX1) / 2;
const HP = Math.PI / 2;
/** The fire door out of the stairwell: its opening in the gallery's back wall. */
const FD = { x0: -0.55, x1: 0.55, h: 2.2 };
/** The door at the end: its opening in the east wall. */
const XD = { z0: -0.36, z1: 0.76, h: 2.2 };
/** The offices along the gallery: where each one's door is, the sign by it, its booking screen, what's to be seen through the glass beside it. */
const OFFICES: { x: number; sign: GPrint; tab?: GPrint; side: GPrint; leaf: boolean }[] = [
  { x: -4.6, sign: 'sMeet3', tab: 'tabA', side: 'sideLit', leaf: true },
  { x: 4.4, sign: 'sFinance', tab: 'tabB', side: 'sideDark', leaf: true },
  { x: 8.8, sign: 'sPrint', side: 'sideLit', leaf: true },
  { x: 13.8, sign: 'sHr', tab: 'tabC', side: 'sideDark', leaf: false },
  { x: 19.0, sign: 'sMeet4', tab: 'tabD', side: 'sideLit', leaf: true }
];
/** The escalator: down the east side, off the far gallery. */
const ESC = { x: 23.05, z: -3.0, shape: { rise: -L, run: 9.35, flat: 1.0, width: 1.0 } as EscalatorShape };
/** The lifts under the far gallery; the last one's doors are stuck on a suitcase. */
const LIFTS: [number, GPrint][] = [[5.2, 'fG'], [8.5, 'f3'], [11.8, 'fErr']];
const LIFT = { w: 1.4, h: 2.4 };
const SCREEN = { x: MID, y: GH + 3.1, z: FAR_GAL + 0.5, w: 7.2, h: 2.7 };
const TREE = { x: 19.3, z: -7.6 };

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const lam = (color: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color });

function cv(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

// ------------------------------------------------------------------ canvases

/** The lockdown notice on the atrium's screen. Its bottom ninth is the ticker: it goes round and round on its own (see the shader). */
function lockdownCanvas(): HTMLCanvasElement {
  const W = 1536;
  const H = 576;
  const TK = 64;
  return cv(W, H, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#c4141d');
    grd.addColorStop(0.6, '#8e0d15');
    grd.addColorStop(1, '#5c070c');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    // Chevrons, faint, behind it all
    g.fillStyle = 'rgba(255,255,255,0.035)';
    for (let x = -H; x < W; x += 120) {
      g.beginPath();
      g.moveTo(x, H);
      g.lineTo(x + H, 0);
      g.lineTo(x + H + 56, 0);
      g.lineTo(x + 56, H);
      g.fill();
    }
    // Whose it is, along the top
    g.fillStyle = NAVY;
    g.fillRect(0, 0, W, 74);
    mark(g, 52, 37, 26, AMBER, '#ffffff');
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = 'bold 34px Arial, sans-serif';
    g.fillText('RAVI-CALL SYSTEMS', 96, 39);
    g.font = '26px Arial, sans-serif';
    g.fillStyle = '#b8c4d8';
    g.textAlign = 'right';
    g.fillText('Building security  ·  09:07', W - 30, 39);
    // The triangle
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(214, 116);
    g.lineTo(370, 390);
    g.lineTo(58, 390);
    g.closePath();
    g.fill();
    g.fillStyle = '#a81119';
    g.beginPath();
    g.moveTo(200, 206);
    g.lineTo(228, 206);
    g.lineTo(222, 312);
    g.lineTo(206, 312);
    g.fill();
    g.beginPath();
    g.arc(214, 346, 16, 0, 7);
    g.fill();
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    g.font = 'bold 190px Arial, sans-serif';
    g.fillText('LOCKDOWN', 412, 206, 1080);
    g.font = 'bold 62px Arial, sans-serif';
    g.fillText('SHELTER IN PLACE  ·  DO NOT USE LIFTS', 418, 340, 1070);
    // Which way not to go
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(40, 416, W - 80, 74);
    g.font = '34px Arial, sans-serif';
    g.fillStyle = '#ffd9a0';
    g.fillText('MAIN ENTRANCE  ✕     LIFTS  ✕     STAIRS A  ✕     STAIRS B  ?', 70, 454, W - 140);
    // The ticker
    g.fillStyle = '#120506';
    g.fillRect(0, H - TK, W, TK);
    g.fillStyle = '#ffc63a';
    g.font = 'bold 36px Arial, sans-serif';
    g.fillText('THIS IS NOT A DRILL   ///   AGENTS: STAY ON YOUR CALLS   ///   LOCK DOORS, LIGHTS OFF   ///', 12, H - TK / 2 + 2, W - 24);
    // LED pitch
    g.fillStyle = 'rgba(0,0,0,0.2)';
    for (let x = 0; x < W; x += 4) g.fillRect(x, 0, 1, H);
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
  });
}

/** The skylight's grid thrown on the floor by a weak sun: drawn small, so its edges are soft. */
function sunCanvas(): HTMLCanvasElement {
  const small = cv(248, 176, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 248, 176);
    const m = 8; // pixels to the metre
    const X = (x: number): number => (x - GX0) * m;
    const Z = (z: number): number => (z - FAR_Z) * m;
    const grid: [number, number][] = [];
    for (let i = 0; i < 13; i++) for (let j = 0; j < 4; j++) grid.push([i, j]);
    for (const [i, j] of grid) {
      const x = GX0 + 0.25 + i * 2.35;
      const z = FAR_GAL + 0.3 + j * 3.15;
      const v = 0.45 + 0.4 * Math.abs(Math.sin(i * 1.9 + j * 2.7));
      g.fillStyle = `rgba(255,240,208,${v})`;
      g.beginPath();
      g.moveTo(X(x), Z(z));
      g.lineTo(X(x + 1.95), Z(z));
      g.lineTo(X(x + 1.95) - 9, Z(z + 2.7));
      g.lineTo(X(x) - 9, Z(z + 2.7));
      g.fill();
    }
  });
  const half = cv(124, 88, (g) => {
    g.imageSmoothingQuality = 'high';
    g.drawImage(small, 0, 0, 124, 88);
  });
  return cv(496, 352, (g) => {
    g.imageSmoothingQuality = 'high';
    g.drawImage(half, 0, 0, 496, 352);
    // It fades out toward the walls, and under the galleries
    const a = g.createLinearGradient(0, 0, 0, 352);
    a.addColorStop(0, 'rgba(0,0,0,1)');
    a.addColorStop(0.27, 'rgba(0,0,0,1)');
    a.addColorStop(0.36, 'rgba(0,0,0,0)');
    a.addColorStop(0.8, 'rgba(0,0,0,0)');
    a.addColorStop(0.9, 'rgba(0,0,0,1)');
    g.fillStyle = a;
    g.fillRect(0, 0, 496, 352);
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
    const r = P.dice(5);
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

type Part = 'walk' | 'stairs' | 'floor' | 'far';
/** What a finish is made of, for what a round does to it. */
const SURFACE: Record<string, string> = { matte: 'wood', satin: 'wood', metal: 'metal', glass: 'glass', label: 'wood', lit: 'glass', glow: 'glass', fluid: 'glass' };

export class BalconyBuilder {
  private group = new THREE.Group();
  /** The dressing, a part of the place at a time: each folds up into its own few meshes, drawn only when that part's in view. */
  private parts: Record<Part, THREE.Group> = { walk: new THREE.Group(), stairs: new THREE.Group(), floor: new THREE.Group(), far: new THREE.Group() };
  private colliders: Collider[] = [];
  private guards: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private fires: BalconyData['fires'] = [];
  private strobes: BalconyData['strobes'] = [];
  private glows: GlowLamp[] = [];
  private touch: GalleryLive['touch'] = [];
  private kickPane!: BreakableGlass;
  private kickRail: THREE.Object3D[] = [];
  private exitPivot = new THREE.Group();
  private entryPivot = new THREE.Group();
  private screenMat!: THREE.MeshBasicMaterial;
  private live = {} as GalleryLive;
  private rand = P.dice(4242);

  private M = {
    plaster: takesGlow(new THREE.MeshLambertMaterial({ map: tex(plasterCanvas()), color: 0xf4efe4 })),
    panel: takesGlow(new THREE.MeshLambertMaterial({ map: tex(panelCanvas()), color: 0xf2e9d8 })),
    block: takesGlow(new THREE.MeshLambertMaterial({ map: tex(blockCanvas()) })),
    concrete: takesGlow(new THREE.MeshLambertMaterial({ map: tex(concreteCanvas()) })),
    carpet: takesGlow(new THREE.MeshLambertMaterial({ map: tex(carpetCanvas()) })),
    ceiling: (() => {
      const t = tex(galleryCeilingCanvas());
      return takesGlow(new THREE.MeshLambertMaterial({ map: t, emissive: 0x4c4c48, emissiveMap: t }));
    })(),
    stone: takesGlow(new THREE.MeshStandardMaterial({ map: tex(stoneCanvas()), color: 0xa59e92, roughness: 0.24, metalness: 0.04, envMap: atriumReflection(), envMapIntensity: 0.4 })),
    water: new THREE.MeshStandardMaterial({ color: 0x9fb8c8, roughness: 0.02, metalness: 0.2, transparent: true, opacity: 0.45, depthWrite: false, envMap: atriumReflection(), envMapIntensity: 1.2 }),
    paper: lam(0xf2f0ea)
  };

  build(): BalconyData {
    for (const g of Object.values(this.parts)) this.group.add(g);
    this.live.touch = this.touch;
    this.buildShell();
    this.buildSkylight();
    this.buildBalustrade();
    this.buildGallery();
    this.buildCeiling();
    this.buildEntry();
    this.buildExit();
    this.buildWalls();
    this.buildFarSide();
    this.buildScreen();
    this.buildLifts();
    this.buildEscalator();
    this.buildCafe();
    this.buildReception();
    this.buildLounge();
    this.buildMess();
    this.buildRings();
    this.buildLights();
    for (const g of Object.values(this.parts)) this.shootables = mergeStatic(this.group, [g], this.shootables, { cell: 100 });
    for (const o of this.shootables) {
      const kit = ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.kit as string | undefined;
      if (kit) o.userData.surface = SURFACE[kit];
    }
    reorder(this.group);
    weld(this.group);
    bakeGlow(this.group, this.glows);
    // Everything of the place's own that blends (prints, water, glass) goes down before anything in the air:
    // fire and smoke in front of a window are in front of it. (Merged as it is, it can't be sorted by distance.)
    const first: Record<string, number> = { label: -4, lit: -4, fluid: -3, glass: -2 };
    this.group.traverse((o) => {
      const k = first[((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.kit as string];
      if (k) o.renderOrder = k;
    });
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: this.glassPanes,
      guards: this.guards,
      playerSpawn: V(0, 0, 3.4),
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
        [V(4, L, 1.1), V(4, L, -3.6), V(1.7, L, -15.3), V(GX0 + 0.4, L, -17)],
        [V(12, L, 1.1), V(9.0, L, -4.2), V(8.2, L, -15.4), V(GX0 + 0.4, L, -17)],
        [V(20, L, 1.1), V(21.6, L, -2.2), V(21.75, L, -9.6), V(21.9, L, -15.8), V(GX1 - 0.4, L, -17)],
        [V(12, L, 1.1), V(16.4, L, -3.0), V(16.8, L, -15.4), V(GX1 - 0.4, L, -17)],
        [V(4, L, 1.1), V(6.8, L, -4.6), V(16.2, L, -3.2), V(16.8, L, -15.6), V(GX1 - 0.4, L, -17)]
      ],
      hostageGuard: { pos: V(12.6, L, -13.4), yaw: Math.PI },
      hostages: [
        { pos: V(11.4, L, -10.6), yaw: Math.PI },
        { pos: V(12.6, L, -10.4), yaw: Math.PI },
        { pos: V(13.8, L, -10.7), yaw: Math.PI }
      ],
      hunters: [
        [V(2.5, L, -15.2), V(6.7, L, -10.9), V(-1.5, L, -14.2)],
        [V(21.8, L, -14.2), V(21.75, L, -3.4), V(16.8, L, -12.8)]
      ],
      thrower: { pos: V(15.2, L, -4.2), yaw: Math.PI * 0.85 },
      corpses: [
        { pos: V(-2.6, L, -9.6), yaw: 0.4 },
        { pos: V(13.6, L, -3.1), yaw: 2.2 },
        { pos: V(18.4, L, -13.2), yaw: -1.1 },
        { pos: V(4.6, L, -18.6), yaw: 1.9 },
        { pos: V(9.6, L, -18.2), yaw: -2.4 },
        { pos: V(15.4, 0, 0.9), yaw: -1.6 }
      ],
      cowering: [
        { pos: V(-5.3, L, -7.4), yaw: -Math.PI / 2 },
        { pos: V(-5.4, L, -9.6), yaw: -Math.PI / 2 },
        { pos: V(18.6, L, -11.0), yaw: 0.3 },
        { pos: V(23.4, L, -1.2), yaw: Math.PI / 2 }
      ],
      live: this.live
    };
  }

  // ------------------------------------------------------------------ helpers

  /** Something made of the kit, stood in a part of the place. */
  private kit(part: Part | THREE.Object3D, x: number, y: number, z: number, ry: number, fn: (k: GK) => void, rx = 0, rz = 0, split = 0): THREE.Group {
    const k = gkit();
    fn(k);
    const g = k.build(undefined, split);
    g.position.set(x, y, z);
    g.rotation.set(rx, ry, rz, 'YXZ');
    (typeof part === 'string' ? this.parts[part] : part).add(g);
    return g;
  }
  /** The meshes of something that's left to move: shot at like the rest. */
  private loose(o: THREE.Object3D): void {
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      const kit = (mesh.material as THREE.Material).userData.kit as string | undefined;
      mesh.userData.surface = kit ? SURFACE[kit] : 'metal';
      this.shootables.push(mesh);
    });
  }
  /** Something from the other levels' stock of props. */
  private place<O extends THREE.Object3D>(part: Part, o: O, x: number, y: number, z: number, ry = 0): O {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    this.parts[part].add(o);
    return o;
  }

  /** Paper over the floor: pages with something on them, a few face down, each lying a little its own way. */
  private sheets(part: Part, n: number, radius: number, x: number, y: number, z: number, ry = 0): void {
    this.kit(part, x, y, z, ry, (k) => {
      for (let i = 0; i < n; i++) {
        const a = this.rand() * 6.28;
        const r = Math.sqrt(this.rand()) * radius;
        const wide = i % 4 === 3;
        const face = (['memoA', 'memoB', 'memoC', 'memoD', 'memoB', 'memoC', 'memoA', 'memoE'] as GPrint[])[Math.floor(this.rand() * 4) + (wide ? 4 : 0)];
        const [w, h] = face === 'memoD' || face === 'memoE' ? [0.27, 0.19] : [0.21, 0.27];
        const px = Math.cos(a) * r;
        const pz = Math.sin(a) * r;
        const py = 0.0015 + i * 0.0007;
        const turn = this.rand() * 6.28;
        if (this.rand() < 0.34) k.add('matte', 0xe9e6dc, new THREE.PlaneGeometry(0.21, 0.29), px, py, pz, -HP, 0, turn);
        else k.print(face, w, h, px, py, pz, -HP, 0, turn);
      }
    });
  }

  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.colliders.push({ box: new THREE.Box3(V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) });
  }
  /** A block turned: near enough, by its corners. */
  private turned(x: number, z: number, hw: number, hd: number, ry: number, y0: number, y1: number): void {
    const c = Math.abs(Math.cos(ry));
    const s = Math.abs(Math.sin(ry));
    this.block(x - hw * c - hd * s, y0, z - hw * s - hd * c, x + hw * c + hd * s, y1, z + hw * s + hd * c);
  }

  /**
   * A flat piece of wall, floor or ceiling, its map laid on it in metres
   * (`per`: how much of the place one turn of the map covers), cut up every
   * `cell` so the light baked on it shows. It faces `n`; for a floor or a
   * ceiling `w` is along x and `h` along z.
   */
  private face(part: Part, mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, n: 'x' | '-x' | 'y' | '-y' | 'z' | '-z', per: [number, number], cell = 0.5, from: P3 = [0, 0, 0]): THREE.Mesh {
    const g = new THREE.PlaneGeometry(w, h, Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(h / cell)));
    if (n === 'x') g.rotateY(HP);
    else if (n === '-x') g.rotateY(-HP);
    else if (n === 'y') g.rotateX(-HP);
    else if (n === '-y') g.rotateX(HP);
    else if (n === '-z') g.rotateY(Math.PI);
    g.translate(x, y, z);
    const p = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const flat = n === 'y' || n === '-y';
    const side = n === 'x' || n === '-x';
    for (let i = 0; i < p.count; i++) uv.setXY(i, ((side ? p.getZ(i) - from[2] : p.getX(i) - from[0]) * (n === '-z' || n === 'x' ? -1 : 1)) / per[0], (flat ? p.getZ(i) - from[2] : p.getY(i) - from[1]) / per[1]);
    const m = new THREE.Mesh(g, mat);
    m.userData.surface = mat === this.M.carpet ? 'wood' : 'concrete';
    this.parts[part].add(m);
    return m;
  }

  /** Lit, somewhere: its light on what's round it. */
  private glow(x: number, y: number, z: number, hex: number, k: number, r: number): void {
    this.glows.push({ p: V(x, y, z), c: new THREE.Color(hex).multiplyScalar(k), r });
  }
  private feel(kind: TouchKind, x: number, y: number, z: number, hx: number, hy: number, hz: number): void {
    this.touch.push({ kind, box: new THREE.Box3(V(x - hx, y - hy, z - hz), V(x + hx, y + hy, z + hz)), at: V(x, y, z) });
  }

  // -------------------------------------------------------------------- shell

  private buildShell(): void {
    const M = this.M;
    const W = GX1 - GX0;
    // The gallery's slab and its carpet
    this.block(GX0, -0.4, RAIL_Z - 0.1, GX1, 0, BACK_Z + T);
    this.face('walk', M.carpet, W, BACK_Z - RAIL_Z + 0.1, MID, 0, (BACK_Z + RAIL_Z - 0.1) / 2, 'y', [2, 2], 0.4);
    // Its edge over the drop, and its underside
    this.kit('walk', MID, 0, RAIL_Z - 0.1, 0, (k) => {
      k.box('satin', 0xe6e2d8, W, 0.44, 0.03, 0, -0.22, -0.002, 0, 0, 0, 0);
      k.box('metal', P.G.steel, W, 0.03, 0.05, 0, -0.01, 0.0, 0, 0, 0, 0.004);
      k.box('metal', P.G.gun, W, 0.02, 0.045, 0, -0.43, 0.0, 0, 0, 0, 0);
    });
    this.face('walk', M.panel, W, BACK_Z - RAIL_Z, MID, -0.44, (BACK_Z + RAIL_Z) / 2, '-y', [2.4, 1.2], 3);

    // The atrium's floor
    this.block(GX0, L - 0.4, FAR_Z, GX1, L, BACK_Z);
    this.face('floor', M.stone, W, BACK_Z - FAR_Z, MID, L, (BACK_Z + FAR_Z) / 2, 'y', [3.2, 3.2], 0.5);
    const sun = new THREE.Mesh(
      new THREE.PlaneGeometry(W, BACK_Z - FAR_Z),
      new THREE.MeshBasicMaterial({ map: tex(sunCanvas()), transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
    );
    sun.rotation.x = -HP;
    sun.position.set(MID, L + 0.004, (BACK_Z + FAR_Z) / 2);
    sun.renderOrder = 1;
    this.group.add(sun);
    this.live.sunlight = sun.material as THREE.MeshBasicMaterial;

    // The gallery's back wall: a piece either side of every opening, a piece over it, the board at the back of it
    const holes = [...OFFICES.map((o) => [o.x - 0.6, o.x + 1.26, 2.27]), [FD.x0 - 0.02, FD.x1 + 0.02, FD.h]].sort((a, b) => a[0] - b[0]);
    let x = GX0;
    for (const [a, b, h] of [...holes, [GX1, GX1, 0]]) {
      this.face('walk', M.plaster, a - x, GH, (x + a) / 2, GH / 2, BACK_Z, '-z', [2.4, 2.4], 0.4);
      this.dado(x, a);
      if (b > a) this.face('walk', M.plaster, b - a, GH - h, (a + b) / 2, (GH + h) / 2, BACK_Z, '-z', [2.4, 2.4], 0.4);
      x = b;
    }
    this.block(GX0, 0, BACK_Z, FD.x0, GH, BACK_Z + T);
    this.block(FD.x1, 0, BACK_Z, GX1, GH, BACK_Z + T);
    this.block(FD.x0, FD.h, BACK_Z, FD.x1, GH, BACK_Z + T);
    // Shading where it meets the ceiling and the floor
    this.kit('walk', 0, 0, 0, 0, (k) => {
      for (let i = 0; i < 16; i++) {
        const cx = GX0 + ((i + 0.5) * W) / 16;
        k.print('ao', W / 16, 0.5, cx, GH - 0.25, BACK_Z - 0.003, 0, Math.PI, Math.PI);
        k.print('ao', W / 16, 0.55, cx, 0.003, BACK_Z - 0.275, HP, Math.PI, 0);
        k.print('ao', W / 16, 0.3, cx, 0.003, RAIL_Z + 0.15, -HP, 0, 0);
      }
    });

    // Under the gallery (hardly to be seen from up on it): the arcade's back wall, the doors staff come out of, two shopfronts
    this.face('floor', M.panel, W, -0.44 - L, MID, (L - 0.44) / 2, BACK_Z, '-z', [2.4, 1.2], 2, [0, L, 0]);
    this.block(GX0, L, BACK_Z, GX1, -0.44, BACK_Z + T);
    for (const dx of [4, 12, 20]) this.kit('floor', dx, L, BACK_Z, Math.PI, (k) => {
      k.box('matte', 0x121316, 1.8, 2.3, 0.02, 0, 1.15, 0.01, 0, 0, 0, 0);
      k.box('satin', P.G.trim, 2.0, 0.09, 0.1, 0, 2.34, 0.05);
      for (const s of [-1, 1]) k.box('satin', P.G.trim, 0.09, 2.3, 0.1, s * 0.94, 1.15, 0.05);
      k.box('satin', 0xd8dcde, 0.04, 2.22, 0.88, 0.88, 1.12, 0.5);
      k.print('sideLit', 0.8, 2.0, 0.858, 1.15, 0.5, 0, -HP);
    });
    for (const [sx, name] of [[8, 'printPost'], [16, 'grindStore']] as [number, GPrint][]) this.kit('floor', sx, L, BACK_Z, Math.PI, (k) => {
      k.print('offA', 3.2, 2.4, 0, 1.25, 0.012, 0, 0, 0, true);
      for (let i = 0; i <= 3; i++) k.box('satin', P.G.dark, 0.06, 2.6, 0.08, -1.6 + i * 1.066, 1.3, 0.05);
      k.box('satin', P.G.dark, 3.3, 0.32, 0.1, 0, 0.16, 0.06);
      k.box('satin', P.G.dark, 3.4, 0.46, 0.08, 0, 2.84, 0.05);
      k.print(name, 3.2, 0.4, 0, 2.84, 0.092, 0, 0, 0, true);
    });

    // The end walls: solid, but for the door out
    this.block(GX0 - T, L, FAR_Z, GX0, ROOF, BACK_Z + T);
    this.block(GX1, L, FAR_Z, GX1 + T, ROOF, BACK_Z + T);
    this.block(GX0, L, FAR_Z - T, GX1, ROOF, FAR_Z);

    // Over the gallery: its ceiling, the beam along its edge with a line of light in it, the storey above
    this.face('walk', M.ceiling, W, BACK_Z - RAIL_Z + 0.1, MID, GH, (BACK_Z + RAIL_Z - 0.1) / 2, '-y', [1.2, 1.2], 0.6);
    this.kit('walk', MID, 0, RAIL_Z - 0.15, 0, (k) => {
      k.slab('matte', 0xeae7df, W, 0.52, 0.3, 0, GH + 0.06, 0, 0.5);
      k.box('satin', P.G.trim, W, 0.018, 0.31, 0, GH - 0.196, 0, 0, 0, 0, 0);
      k.box('glow', 0xfff0d2, W, 0.018, 0.016, 0, GH - 0.03, 0.166, 0, 0, 0, 0);
      k.box('satin', 0xdedad0, W, 0.05, 0.05, 0, GH - 0.06, 0.17, 0, 0, 0, 0.006);
    });
    for (let gx = GX0 + 1; gx < GX1; gx += 1.6) this.glow(gx, GH - 0.03, RAIL_Z + 0.12, 0xffe6bc, 0.05, 1.3);
    this.face('walk', M.panel, W, ROOF - GH - 0.3, MID, (ROOF + GH + 0.3) / 2, RAIL_Z - 0.3, '-z', [2.4, 1.2], 3, [0, GH + 0.3, 0]);
    // The roof over the two galleries
    this.face('walk', M.panel, W, 0.8, MID, ROOF, RAIL_Z - 0.1, '-y', [2.4, 1.2], 3);
    this.face('far', M.panel, W, FAR_GAL - FAR_Z, MID, ROOF, (FAR_GAL + FAR_Z) / 2, '-y', [2.4, 1.2], 3);

    // The columns that carry it, under this side's edge and the far one's, a camera on each of these
    for (const cx of [2.6, 11.2, 19.8]) {
      for (const z of [RAIL_Z + 0.35, FAR_GAL - 0.35]) {
        this.kit(z > -5 ? 'walk' : 'far', cx, L, z, 0, (k) => P.columnClad(k, -0.44 - L));
        this.block(cx - 0.32, L, z - 0.32, cx + 0.32, -0.44, z + 0.32);
        this.kit('floor', cx, L, z, 0, (k) => k.print('blob', 1.3, 1.3, 0, 0.004, 0, -HP));
        this.glow(cx, -0.44 - 0.9, z - 0.5, 0xffdca8, 0.09, 1.6);
      }
      this.kit('walk', cx, -0.75, RAIL_Z - 0.02, Math.PI, (k) => {
        k.box('satin', P.G.white, 0.1, 0.1, 0.03, 0, 0, 0.0);
        k.rod('satin', P.G.white, [0, 0, 0], [0, 0.02, 0.16], 0.018, 10);
        k.in(0, 0, 0.24, 0.35, 0, 0, () => {
          k.box('satin', P.G.white, 0.11, 0.1, 0.27, 0, 0, 0, 0, 0, 0, 0.014);
          k.box('satin', P.G.white, 0.13, 0.008, 0.31, 0, 0.056, 0.02);
          k.cyl('satin', P.G.black, 0.04, 0.04, 0.03, 0, 0, 0.14, HP, 0, 0, 16);
          k.add('glass', 0, new THREE.CircleGeometry(0.032, 14), 0, 0, 0.157);
          k.leds([0xff2a1a], 0.036, -0.036, 0.137, 0.01, 0.006, 0.006, 0.7);
        });
      });
    }
  }

  /** The foot of the gallery's wall between two openings: skirting, a painted dado in panels, an oak rail to take the trolleys. */
  private dado(x0: number, x1: number): void {
    const w = x1 - x0;
    if (w < 0.1) return;
    this.kit('walk', (x0 + x1) / 2, 0, BACK_Z, Math.PI, (k) => {
      k.slab('matte', 0x33415a, w, 0.82, 0.014, 0, 0.52, 0.007, 0.3);
      const n = Math.max(1, Math.round(w / 0.9));
      for (let i = 0; i < n; i++) k.slab('matte', 0x3a4964, w / n - 0.05, 0.66, 0.01, -w / 2 + (i + 0.5) * (w / n), 0.52, 0.018, 0.33);
      k.box('satin', 0x23262c, w, 0.11, 0.022, 0, 0.055, 0.011, 0, 0, 0, 0.004);
      k.box('metal', P.G.steel, w, 0.006, 0.026, 0, 0.113, 0.013, 0, 0, 0, 0);
      const m = Math.max(1, Math.round(w / 1.6));
      for (let i = 0; i < m; i++) P.board(k, 'oak', w / m - 0.002, 0.11, 0.036, -w / 2 + (i + 0.5) * (w / m), 0.975, 0.018, { across: true });
      k.box('metal', P.G.steel, w, 0.008, 0.04, 0, 0.916, 0.02, 0, 0, 0, 0);
      k.box('metal', P.G.steel, w, 0.008, 0.04, 0, 1.034, 0.02, 0, 0, 0, 0);
    });
  }

  // ----------------------------------------------------------------- skylight

  private buildSkylight(): void {
    const sx = GX1 - GX0;
    const z0 = FAR_GAL;
    const z1 = RAIL_Z - 0.3;
    // The sky, a long way up past the glass: anything that goes over goes over under it
    const sky = tex(skyCanvas(), 1.6, 1.6);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(190, 150), new THREE.MeshBasicMaterial({ map: sky, color: 0xe4ebf0, fog: false }));
    s.rotation.x = HP;
    s.position.set(MID, ROOF + 26, -12);
    this.group.add(s);
    this.live.sky = sky;
    this.kit('far', MID, ROOF, (z0 + z1) / 2, 0, (k) => {
      const c = 0x343a42;
      const d = z1 - z0;
      // The glass: every pane its own, a shade off flat, so they don't all shine at once
      for (let i = 0; i < 13; i++) for (let j = 0; j < 4; j++) {
        const x = -sx / 2 + 1.2 + i * 2.35;
        const z = -d / 2 + (j + 0.5) * (d / 4);
        if (i === 6 && j === 2) continue;
        k.add('glass', 0, new THREE.PlaneGeometry(2.2, d / 4 - 0.12), x, 0.04, z, HP + Math.sin(i * 3 + j) * 0.02, Math.cos(i + j * 5) * 0.02, 0);
      }
      for (let i = 0; i <= 13; i++) {
        const x = Math.min(sx / 2, -sx / 2 + i * 2.35 + 0.02);
        k.box('satin', c, 0.07, 0.24, d, x, -0.05, 0, 0, 0, 0, 0);
        k.box('satin', P.shade(c, 1.4), 0.13, 0.03, d, x, -0.17, 0, 0, 0, 0, 0);
      }
      for (let j = 0; j <= 4; j++) {
        const z = -d / 2 + (j * d) / 4;
        k.box('satin', c, sx, 0.16, 0.06, 0, -0.01, z, 0, 0, 0, 0);
        k.box('satin', P.shade(c, 1.4), sx, 0.02, 0.11, 0, -0.1, z, 0, 0, 0, 0);
      }
      // The kerb it sits on, the gutter round it
      for (const e of [-1, 1]) {
        k.box('satin', 0xd6d2c8, sx, 0.34, 0.12, 0, -0.17, e * (d / 2 + 0.05), 0, 0, 0, 0);
        k.box('metal', P.G.gun, sx, 0.07, 0.16, 0, -0.35, e * (d / 2 - 0.02), 0, 0, 0, 0.01);
      }
    }, 0, 0, 8);
    // Two trusses across under it, their shoes on the end walls
    for (const z of [-10.2, -5.4]) this.kit('far', MID, ROOF - 0.86, z, 0, (k) => {
      P.truss(k, sx - 0.1, 1.05);
      for (const e of [-1, 1]) {
        k.box('satin', 0x2a2f36, 0.06, 1.5, 0.5, e * (sx / 2 - 0.03), 0, 0, 0, 0, 0, 0.01);
        for (const y of [-0.6, 0.6]) for (const dz of [-0.18, 0.18]) k.bolt(e * (sx / 2 - 0.065), y, dz, 0.02, 0, -e * HP, true);
      }
      // Struts up to the glazing bars
      for (let x = -13; x <= 13; x += 4.7) k.rod('satin', 0x3a4048, [x, 0.52, 0], [x, 0.72, 0], 0.03, 8);
    }, 0, 0, 8);
    // The pane that comes in: where it was, once it has. Open sky, teeth of glass round it.
    const hole = new THREE.Group();
    const d4 = (z1 - z0) / 4;
    const hx = GX0 + 1.2 + 6 * 2.35;
    const hz = z0 + 2.5 * d4;
    hole.position.set(hx, ROOF + 0.03, hz);
    this.group.add(hole);
    const pane = gkit();
    pane.add('glass', 0, new THREE.PlaneGeometry(2.2, d4 - 0.12), 0, 0.01, 0, HP);
    const whole = pane.build();
    whole.name = 'whole';
    hole.add(whole);
    const r = P.dice(88);
    const teeth = gkit();
    for (let i = 0; i < 44; i++) {
      const u = (i / 44) * 4;
      const e = Math.floor(u);
      const f = (u - e - 0.5) * 2;
      const [x, z] = e === 0 ? [f * 1.1, -d4 / 2 + 0.06] : e === 1 ? [1.1, f * (d4 / 2 - 0.06)] : e === 2 ? [-f * 1.1, d4 / 2 - 0.06] : [-1.1, -f * (d4 / 2 - 0.06)];
      teeth.add('glass', 0, new THREE.CircleGeometry(0.12 + r() * 0.24, 3), x * 0.97, 0, z * 0.97, HP, 0, r() * 6, 1, 0.7 + r(), 1);
    }
    const left = teeth.build();
    left.name = 'teeth';
    left.visible = false;
    hole.add(left);
    this.live.hole = hole;
    this.live.holeAt = V(hx, ROOF, hz);
  }

  // --------------------------------------------------------------- balustrade

  private buildBalustrade(): void {
    const H = RAIL_H;
    const glass = shiny(new THREE.MeshPhysicalMaterial({ color: 0xc4e4ea, transparent: true, opacity: 0.17, roughness: 0.04, metalness: 0.05, side: THREE.DoubleSide, depthWrite: false }), 1.15);
    const led: number[] = [];
    for (let x = GX0; x < GX1 - 0.01; x += 2) {
      const x1 = Math.min(GX1, x + 2);
      const pane = new BreakableGlass(x1 - x - 0.09, 0.92, 'x', false);
      pane.mesh.material = glass;
      pane.floorAt = (p) => (p.z < RAIL_Z - 0.12 ? L : 0);
      pane.group.position.set((x + x1) / 2, 0.09 + 0.46, RAIL_Z);
      this.group.add(pane.group);
      this.shootables.push(pane.mesh);
      this.glassPanes.push(pane);
      pane.colliderIndex = this.colliders.length;
      this.colliders.push({ box: new THREE.Box3(V(x, 0, RAIL_Z - 0.06), V(x1, 1.08, RAIL_Z + 0.06)), glass: pane });
      if (x === -1) this.kickPane = pane;
      this.kit('walk', x + (x === GX0 ? 0.05 : 0), 0, RAIL_Z, 0, (k) => P.railPost(k, H, x !== GX0));
      led.push((x + x1) / 2);
    }
    this.kit('walk', GX1 - 0.05, 0, RAIL_Z, Math.PI, (k) => P.railPost(k, H, false));
    // The shoe the glass stands in: a channel with its gasket, screwed down between the posts
    this.kit('walk', MID, 0, RAIL_Z, 0, (k) => {
      const W = GX1 - GX0;
      for (const s of [-1, 1]) k.box('metal', 0x8a9097, W, 0.085, 0.02, 0, 0.043, s * 0.026, 0, 0, 0, 0.004);
      k.box('matte', P.G.rubber, W, 0.02, 0.034, 0, 0.08, 0, 0, 0, 0, 0);
      for (let x = -W / 2 + 0.5; x < W / 2; x += 1) k.bolt(x, 0.045, 0.036, 0.0075, 0, 0, true);
    }, 0, 0, 8);
    // The rail, in three: either side of the kick pane; over it, two halves on their own hung off
    // the posts, so the kick can tear them out of the middle
    for (const [a, b] of [[GX0, -1], [1, GX1]]) this.kit('walk', a, H, RAIL_Z, 0, (k) => P.railTube(k, b - a, [a === GX0, b === GX1]), 0, 0, 8);
    for (const s of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(-s, H, RAIL_Z);
      this.kit(pivot, 0, 0, 0, s > 0 ? 0 : Math.PI, (k) => {
        k.cyl('metal', P.G.steel, 0.028, 0.028, 0.97, 0.485, 0, 0, 0, 0, HP, 16, true);
        // The sleeve that joined them, burst: a ragged end, the spigot sticking out of one of them, the strip's flex hanging
        const g = new THREE.CylinderGeometry(0.0335, 0.0335, 0.09, 14, 2, true);
        const p = g.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.03) {
          const a = Math.atan2(p.getZ(i), p.getX(i));
          p.setY(i, 0.03 + 0.04 * Math.abs(Math.sin(a * 3.5 + s)));
          p.setX(i, p.getX(i) * (1 + 0.24 * Math.sin(a * 5)));
          p.setZ(i, p.getZ(i) * (1 + 0.24 * Math.cos(a * 4)));
        }
        g.computeVertexNormals();
        k.add('metal', P.G.gun, g, 0.955, 0, 0, 0, 0, -HP);
        if (s > 0) k.cyl('metal', P.G.gun, 0.023, 0.023, 0.09, 0.985, 0, 0, 0, 0, HP, 12);
        k.hose('satin', 0xd8d4c8, [[0.9, -0.03, 0], [0.98, -0.05, 0.01], [1.0, -0.12, 0.02], [0.97, -0.19, 0.0]], 0.004, 12, 5);
        k.add('metal', P.G.gun, new THREE.CylinderGeometry(0.0315, 0.0315, 0.03, 14, 1, true), 0.05, 0, 0, 0, 0, HP);
      });
      this.group.add(pivot);
      this.loose(pivot);
      this.kickRail.push(pivot);
    }
    // The strip of light under the rail: a length for every pane, each its own brightness
    const strip = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.009, 0.018), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), led.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color(0xffdfae);
    led.forEach((x, i) => {
      strip.setMatrixAt(i, m.makeTranslation(x, H - 0.033, RAIL_Z));
      strip.setColorAt(i, c);
      this.glow(x - 0.5, 0.75, RAIL_Z + 0.06, 0xffd9a0, 0.16, 1.7);
      this.glow(x + 0.5, 0.75, RAIL_Z + 0.06, 0xffd9a0, 0.16, 1.7);
      this.feel('led', x, H, RAIL_Z, 0.97, 0.05, 0.06);
    });
    strip.frustumCulled = false;
    this.group.add(strip);
    this.live.led = strip;
    // Ravi meets it full height: nobody vaults a balcony rail by accident
    this.guards.push({ box: new THREE.Box3(V(GX0, 0, RAIL_Z - 0.08), V(GX1, 2.6, RAIL_Z + 0.08)) });
    // The far gallery's: drawn only, stopping short where the escalator comes up
    this.kit('far', GX0, 0, FAR_GAL, 0, (k) => P.farRail(k, ESC.x - 0.8 - GX0), 0, 0, 8);
  }

  // ----------------------------------------------------------------- gallery

  /** On the gallery's back wall. */
  private onWall(x: number, y: number, fn: (k: GK) => void): void {
    this.kit('walk', x, y, BACK_Z, Math.PI, fn);
  }

  private buildGallery(): void {
    const Z = BACK_Z;
    for (const o of OFFICES) {
      this.kit('walk', o.x, 0, Z, Math.PI, (k) => P.officeFront(k, o.side, 0.16, o.leaf));
      this.kit('walk', o.x - 0.98, 1.58, Z, Math.PI, (k) => P.signPlate(k, o.sign, 0.36, 0.138));
      if (o.tab) {
        this.onWall(o.x - 0.98, 1.36, (k) => P.tablet(k, o.tab!));
        this.feel('tablet', o.x - 0.98, 1.36, Z - 0.02, 0.12, 0.08, 0.05);
        this.glow(o.x - 0.98, 1.36, Z - 0.12, 0xff2a1c, 0.05, 0.6);
      } else this.onWall(o.x - 0.98, 1.3, (k) => P.cardReader(k));
      // Light out of the offices that have any, across the carpet
      if (o.side !== 'sideDark') this.glow(o.x + 0.9, 1.0, Z - 0.35, 0xffe9c4, o.side === 'sideLit' ? 0.16 : 0.09, 1.7);
      this.kit('walk', o.x + 0.33, 0, 0, 0, (k) => k.print('ao', 1.9, 0.3, 0, 0.0035, Z - 0.16, HP, Math.PI, 0));
    }
    this.brokenDoor(13.8);

    // Pictures under their lamps, the clock, the boards
    for (const [kind, x, y, w] of [['together', -2.2, 1.72, 0.7], ['peaks', 2.4, 1.72, 0.5], ['coast', 11.25, 1.76, 0.5]] as ['together' | 'peaks' | 'coast', number, number, number][]) {
      this.place('walk', wallArt(kind), x, y, Z - 0.01, Math.PI);
      const top = y + (kind === 'together' ? 0.6 : 0.48);
      this.onWall(x, top, (k) => P.pictureLight(k, w));
      this.glow(x, top - 0.02, Z - 0.16, 0xffd8a0, 0.16, 1.2);
    }
    this.onWall(16.6, 2.5, (k) => P.wallClock(k, 0.19));
    this.onWall(16.35, 1.66, (k) => P.noticeBoard(k));
    this.onWall(6.75, 1.62, (k) => P.directoryPanel(k));
    this.glow(6.75, 1.62, Z - 0.2, 0xffc890, 0.07, 1.0);
    this.onWall(12.27, 1.62, (k) => {
      k.box('satin', P.G.black, 0.48, 0.36, 0.02, 0, 0, 0.01);
      k.print('plan', 0.43, 0.31, 0, 0, 0.0212);
      k.box('glass', 0, 0.44, 0.32, 0.003, 0, 0, 0.024, 0, 0, 0, 0);
    });
    // Alarms, the reel, the powder, the paddles
    for (const x of [7.5, 22.72]) {
      this.onWall(x, 1.36, (k) => P.callPoint(k));
      this.onWall(x, 2.35, (k) => P.sounder(k));
      this.glow(x, 2.35, Z - 0.16, 0xff2010, 0.05, 0.9);
    }
    this.onWall(21.2, 1.02, (k) => P.hoseReel(k));
    this.feel('hose', 21.2, 1.02, Z - 0.17, 0.32, 0.34, 0.18);
    this.onWall(22.12, 0, (k) => P.extinguisher(k, 1.32));
    this.feel('extinguisher', 22.12, 0.36, Z - 0.12, 0.13, 0.34, 0.13);
    this.onWall(17.4, 1.6, (k) => P.aedCabinet(k));
    this.glow(17.4, 1.7, Z - 0.3, 0x30ff80, 0.03, 0.8);
    for (const x of [-3.0, 3.15, 10.35, 17.85, 20.55]) this.onWall(x, 0.3, (k) => k.in(0, 0, 0.021, 0, 0, 0, () => P.socket(k)));
    for (const x of [-5.42, 3.2, 7.98, 12.98, 18.2]) this.onWall(x, 1.2, (k) => P.lightSwitch(k, 2));
    this.onWall(1.28, 1.66, (k) => P.signPlate(k, 'sStairsF', 0.6, 0.21));

    // The bench, what's stood along the wall
    this.kit('walk', 11.4, 0, Z - 0.4, Math.PI, (k) => {
      P.bench(k, 1.7);
      k.print('blob', 2.3, 1.1, 0, 0.0042, 0, -HP);
    });
    this.block(10.55, 0, Z - 0.65, 12.25, 0.45, Z);
    for (const [x, kind] of [[-6.2, 'tall'], [6.0, 'bushy'], [12.8, 'tall'], [23.3, 'bushy']] as [number, 'tall' | 'bushy'][]) {
      this.place('walk', flowerPot(kind), x, 0, Z - 0.4);
      this.block(x - 0.3, 0, Z - 0.7, x + 0.3, 1, Z);
      this.feel('plant', x, 0.9, Z - 0.4, 0.4, 0.6, 0.4);
      this.shadow('walk', x, 0, Z - 0.4, 1.0);
    }
    for (const x of [10.2, 17.6]) {
      this.place('walk', trashCan(), x, 0, Z - 0.25);
      this.shadow('walk', x, 0, Z - 0.25, 0.65);
    }

    // The water cooler, knocked flat, its bottle rolled off and the water out across the carpet
    this.kit('walk', 17.4, 0.165, 0.92, Math.PI + 0.3, (k) => P.cooler(k), 0, -HP);
    this.kit('walk', 17.86, 0.136, 0.36, 0.9, (k) => P.coolerBottle(k), 0, -HP);
    this.shadow('walk', 16.8, 0, 1.0, 1.6, 0.8, 0.3);
    this.shadow('walk', 17.98, 0, 0.2, 0.8, 0.6, 0.9);
    this.kit('walk', 0, 0, 0, 0, (k) => {
      for (const [x, z, a] of [[17.0, 0.35, 0.4], [16.7, 0.1, 2.1], [17.3, 0.62, 3.9]]) k.in(x, 0.034, z, HP, 0, a, () => k.turn('satin', 0xf6f4ee, [[0, 0], [0.024, 0], [0.036, 0.085], [0.033, 0.085], [0.022, 0.006], [0, 0.006]], 0, 0, 0, 14));
    });
    // Out in tongues along the way the floor falls, not a circle of it
    const edge = new THREE.Shape();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 0.82 + 0.17 * Math.sin(a * 3 + 1) + 0.1 * Math.sin(a * 5 + 2.2) + 0.07 * Math.sin(a * 9) + 0.03 * Math.sin(a * 17);
      if (i) edge.lineTo(Math.cos(a) * r * 1.5, Math.sin(a) * r * 0.82);
      else edge.moveTo(Math.cos(a) * r * 1.5, Math.sin(a) * r * 0.82);
    }
    const puddle = new THREE.Mesh(new THREE.ShapeGeometry(edge), this.M.water);
    puddle.rotation.x = -HP;
    puddle.position.set(16.0, 0.008, 0.5);
    this.parts.walk.add(puddle);
    this.block(16.1, 0, 0.55, 17.7, 0.4, 1.45);

    // Papers off someone's desk, a bag, a lanyard, coffee, somebody's lunch
    for (const [x, z, n] of [[4.5, 0.4, 8], [9.8, -0.2, 6], [14.6, 0.2, 9], [20.6, -0.4, 7]]) this.sheets('walk', n, 1.1, x, 0.004, z, this.rand() * 6);
    this.place('walk', droppedBag(2, 0x2a2a2c), 9.6, 0, 0.9, 0.7);
    this.place('walk', spilledCoffee(), 7.8, 0.005, -0.3, 1.2);
    this.kit('walk', 0, 0, 0, 0, (k) => {
      // A lanyard and its badge, a heeled shoe that came off, a phone still ringing
      k.hose('matte', 0xc0392b, [[9.1, 0.006, 0.1], [9.0, 0.006, 0.36], [9.25, 0.006, 0.5], [9.42, 0.006, 0.32], [9.2, 0.006, 0.12], [9.26, 0.006, -0.02]], 0.005, 26, 4);
      k.print('badge', 0.06, 0.084, 9.27, 0.008, -0.07, -HP, 0, 0.4);
      k.in(13.2, 0.006, -0.35, 0, 0.8, 0, () => {
        k.box('satin', P.G.black, 0.075, 0.01, 0.155, 0, 0.005, 0, 0, 0, 0, 0.003);
        k.add('glow', 0x5a9af0, new THREE.PlaneGeometry(0.066, 0.14), 0, 0.0106, 0, -HP, 0, 0, 1, 1, 1, 0.52);
      });
      for (const [x, z, a] of [[5.2, 0.9, 0.4], [5.75, 1.05, 2.3]]) k.in(x, 0, z, 0, a, a > 1 ? HP - 0.15 : 0, () => {
        k.add('satin', 0x8a1f2a, new THREE.CapsuleGeometry(0.036, 0.1, 4, 10), 0, 0.035, 0.05, HP, 0, 0, 1, 1, 0.75);
        k.hose('satin', 0x8a1f2a, [[-0.03, 0.05, 0.04], [-0.038, 0.075, -0.05], [0, 0.09, -0.09], [0.038, 0.075, -0.05], [0.03, 0.05, 0.04]], 0.008, 14, 5);
        k.rod('satin', 0x14100f, [0, 0.07, -0.085], [0, 0.0, -0.09], 0.012, 7, 0.005);
        k.box('satin', 0xd8b890, 0.05, 0.006, 0.17, 0, 0.055, -0.02, 0.28);
      });
      // Shell cases: somebody's already been along here
      for (let i = 0; i < 26; i++) {
        const a = this.rand() * 6;
        k.cyl('metal', P.G.brass, 0.0055, 0.0055, 0.034, 14.4 + (this.rand() - 0.5) * 3.2, 0.0065, -0.2 + (this.rand() - 0.5) * 1.6, HP, 0, a, 7);
      }
    });
  }

  /** A soft shadow on the floor under something. */
  private shadow(part: Part, x: number, y: number, z: number, w: number, d = w, ry = 0): void {
    this.kit(part, x, y, z, ry, (k) => k.print('blob', w, d, 0, 0.0045, 0, -HP));
  }

  /** The HR door: kicked in. The leaf hung off its bottom hinge, the frame split where the lock was, the office dark behind it. */
  private brokenDoor(x: number): void {
    const Z = BACK_Z;
    this.kit('walk', x, 0, Z, Math.PI, (k) => {
      // The leaf, swung in and down on one hinge
      k.in(-0.5, 0.0, -0.13, 0, 0.62, 0.045, () => {
        P.officeLeaf(k, 1.05, 2.16);
        // where the boot went: the veneer stove in, split wood round it
        k.print('scorch', 0.34, 0.34, 0.74, 0.92, 0.0012);
        const r = P.dice(31);
        for (let i = 0; i < 16; i++) k.box('matte', [0xd8b888, 0xb8905a, 0x8a6438][i % 3], 0.008 + r() * 0.014, 0.07 + r() * 0.14, 0.006, 0.72 + (r() - 0.5) * 0.24, 0.92 + (r() - 0.5) * 0.24, 0.012, (r() - 0.5) * 0.9, (r() - 0.5) * 0.9, r() * 6, 0);
      });
      // The frame at the lock: long splinters, the keep hanging by a screw
      const r = P.dice(17);
      for (let i = 0; i < 14; i++) k.box('matte', [0xd8b888, 0xc49a62, 0x9a7244][i % 3], 0.01 + r() * 0.02, 0.1 + r() * 0.3, 0.012, 0.52 - r() * 0.05, 1.02 + (r() - 0.5) * 0.44, 0.012 + r() * 0.03, r() * 0.3, (r() - 0.5) * 0.7, (r() - 0.4) * 0.5, 0);
      k.box('metal', P.G.steel, 0.03, 0.16, 0.004, 0.5, 0.98, 0.03, 0.2, 0.3, 0.5);
      for (let i = 0; i < 12; i++) k.box('matte', [0xd8b888, 0xb8905a][i % 2], 0.012, 0.006, 0.05 + r() * 0.1, 0.1 + (r() - 0.5) * 0.9, 0.006, 0.1 + r() * 0.5, 0, r() * 6, 0, 0);
      // The office: walls lost in the dark, a desk, its screen the only thing on, blinds with the morning behind them
      const w = 3.4;
      k.slab('matte', 0x2c2e34, w, 2.6, 0.02, -0.3, 1.3, -2.7, 0.4);
      for (const s of [-1, 1]) k.slab('matte', 0x26282e, 0.02, 2.6, 2.6, -0.3 + (s * w) / 2, 1.3, -1.5, 0.4);
      k.slab('matte', 0x1d1f24, w, 0.02, 2.6, -0.3, 0.0, -1.5, 0.4);
      k.box('matte', 0x18191c, w, 0.02, 2.6, -0.3, 2.5, -1.5, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('matte', 0x202228, 1.2, 2.6, 0.02, -0.33 + s * 1.53, 1.3, -0.2, 0, 0, 0, 0);
      for (let i = 0; i < 18; i++) k.box(i % 5 === 3 ? 'matte' : 'glow', i % 5 === 3 ? 0x30343a : 0x3a4650, 1.0, 0.03, 0.004, 0.6, 1.2 + i * 0.052, -2.68, 0.3, 0, i === 9 ? 0.05 : 0, 0);
      P.board(k, 'walnut', 1.5, 0.04, 0.7, -0.5, 0.74, -1.9, { across: true, top: true });
      for (const s of [-1, 1]) k.box('satin', 0x2a2d33, 0.04, 0.72, 0.6, -0.5 + s * 0.68, 0.36, -1.9);
      k.in(-0.55, 0.98, -1.95, -0.08, 0.35, 0.12, () => {
        k.box('satin', P.G.black, 0.52, 0.33, 0.02, 0, 0, 0);
        k.print('queue', 0.49, 0.3, 0, 0, 0.0112, 0, 0, 0, true);
      });
      k.print('memoA', 0.2, 0.26, -1.1, 1.5, -2.685);
      k.print('memoC', 0.2, 0.26, -0.8, 1.46, -2.685, 0, 0, 0.06);
      // A filing cabinet over on its side in the doorway to the room
      k.in(0.45, 0.24, -1.15, 0, 0.4, HP, () => {
        k.box('satin', 0x7d848b, 0.46, 1.2, 0.5, 0, 0, 0, 0, 0, 0, 0.008);
        for (let i = 0; i < 4; i++) {
          k.box('satin', 0x8b9299, 0.42, 0.27, 0.012, 0, -0.44 + i * 0.29, 0.254 + (i === 2 ? 0.22 : 0), 0, 0, 0, 0.004);
          k.box('metal', P.G.steel, 0.12, 0.018, 0.02, 0, -0.38 + i * 0.29, 0.268 + (i === 2 ? 0.22 : 0));
        }
      });
    });
    this.glow(x + 0.55, 1.0, Z + 1.7, 0x5a90ff, 0.24, 2.4);
    this.glow(x - 0.6, 1.6, Z + 2.4, 0x8aa0b0, 0.05, 1.6);
    this.sheets('walk', 9, 0.8, x + 0.2, 0.006, Z + 0.9, 1.1);
    this.sheets('walk', 7, 0.7, x + 0.1, 0.005, Z - 0.5, 0.3);
  }

  private buildCeiling(): void {
    const up = (x: number, z: number, fn: (k: GK) => void): void => void this.kit('walk', x, GH, z, 0, fn);
    for (let x = GX0 + 2; x < GX1; x += 4) {
      if (Math.abs(x - 18.2) < 1.2) continue;
      up(x, 0.2, (k) => P.troffer(k));
      this.glow(x, GH - 0.25, 0.2, 0xfff2dc, 0.1, 2.0);
    }
    for (let x = GX0 + 4; x < GX1; x += 4) {
      up(x, 0.9, (k) => P.sprinkler(k));
      up(x, -0.55, (k) => P.smokeHead(k));
      if (Math.abs(x - 17) > 0.5) up(x + 0.8, 0.2, (k) => P.diffuser(k));
      up(x - 0.9, 0.55, (k) => P.speaker(k));
    }
    for (const x of [-6, 8.2, 21.8]) up(x, -0.6, (k) => P.dome(k));
    for (const x of [6, 15.4]) {
      up(x, 0.1, (k) => k.in(0, 0, 0, 0, HP, 0, () => P.exitBlade(k)));
      this.glow(x, GH - 0.32, 0.1, 0x20ff70, 0.07, 1.2);
    }
    // Two bays with their tiles down: one of them where the light's hanging from
    up(18.2, -0.3, (k) => P.openBay(k, 1.2, 0.6, 4));
    up(9.0, -0.65, (k) => P.openBay(k, 0.6, 0.6, 9));
    for (const [x, z, a] of [[8.7, -0.7, 0.4], [18.9, -0.9, 1.2]]) this.kit('walk', x, 0.012, z, a, (k) => {
      const r = P.dice(Math.round(x * 10));
      for (let i = 0; i < 7; i++) k.box('matte', i % 2 ? 0xd8d5cb : 0xc6c2b6, 0.1 + r() * 0.24, 0.016, 0.08 + r() * 0.2, (r() - 0.5) * 0.7, r() * 0.012, (r() - 0.5) * 0.6, 0, r() * 3, 0, 0);
    });
    // The light, by one end of it, off its last two wires: it swings
    const pivot = new THREE.Group();
    pivot.position.set(18.72, GH - 0.18, -0.3);
    this.group.add(pivot);
    const glow = new THREE.MeshBasicMaterial({ color: 0xfff6e4, toneMapped: false });
    this.kit(pivot, 0, 0, 0, 0, (k) => {
      for (const s of [-1, 1]) k.hose('satin', P.G.black, [[-0.02, 0.6, s * 0.12], [0.01, 0.3, s * 0.16], [0, 0, s * 0.22]], 0.004, 8, 5);
      k.in(0, 0, 0, 0, 0, 0.62, () => k.in(-0.6, 0, 0, 0, 0, 0, () => {
        for (const s of [-1, 1]) {
          k.box('satin', P.G.white, 1.22, 0.05, 0.03, 0, 0, s * 0.3);
          k.box('satin', P.G.white, 0.03, 0.05, 0.6, s * 0.6, 0, 0);
        }
        k.box('satin', P.G.white, 1.18, 0.006, 0.58, 0, 0.022, 0, 0, 0, 0, 0);
        k.box('satin', 0x9aa0a4, 0.34, 0.05, 0.1, -0.2, 0.05, 0);
        k.box('satin', P.G.white, 1.18, 0.014, 0.025, 0, -0.012, 0);
        k.hose('satin', 0xc8a02a, [[-0.38, 0.06, 0.02], [-0.55, 0.12, 0.05], [-0.7, 0.03, 0.02], [-0.74, -0.12, 0.05]], 0.005, 14, 5);
      }));
    });
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.56), glow);
    lamp.rotation.x = HP;
    const tilt = new THREE.Group();
    tilt.rotation.z = 0.62;
    lamp.position.set(-0.6, -0.008, 0);
    tilt.add(lamp);
    pivot.add(tilt);
    this.loose(pivot);
    this.live.panel = pivot;
    this.live.panelGlow = glow;
    this.feel('panel', 18.25, 2.75, -0.3, 0.7, 0.5, 0.4);
  }

  // ---------------------------------------------------------------- the way in

  private buildEntry(): void {
    // Stairwell B, the way he's just come up: the very same one (see StairB)
    const well = stairB();
    const at = V(0, 0, BACK_Z + T);
    well.group.position.copy(at);
    this.parts.stairs.add(well.group);
    for (const l of well.glows) this.glows.push({ ...l, p: l.p.clone().add(at) });
    for (const b of well.solid) this.colliders.push({ box: b.clone().translate(at) });
    for (const e of well.extinguishers) this.feel('extinguisher', e.x, e.y, e.z + at.z, 0.13, 0.34, 0.13);
    this.feel('riser', STAIR_B.x1 - 0.1, 1.3, at.z + 0.32, 0.14, 1.3, 0.28);
    // The door at the foot of it, hanging where his boot left it; and the corridor beyond, what's left of that
    {
      const D = STAIR_B.door;
      const lo = -STAIR_B.drop;
      const z = at.z + STAIR_B.end;
      this.kit('stairs', D.x, lo, z + T / 2, 0, (k) => fireFrame(k, D.w, D.h, T, 0.05));
      this.kit('stairs', D.x - D.w / 2 + 0.004, lo, z + 0.02, 1.85, (k) => P.fireLeaf(k, D.w - 0.008, D.h - 0.006, STAIR_B.colour));
      this.kit('stairs', D.x, lo, z + T, 0, (k) => {
        const r = P.dice(77);
        k.box('matte', 0x16130f, 2.6, 2.8, 0.02, 0, 1.4, 1.3, 0, 0, 0, 0);
        for (const s of [-1, 1]) k.box('matte', 0x2a2622, 0.02, 2.8, 1.3, s * 0.95, 1.4, 0.65, 0, 0, 0, 0);
        k.box('matte', 0x1c1916, 2.6, 0.02, 1.3, 0, 2.6, 0.65, 0, 0, 0, 0);
        k.box('matte', 0x3a3630, 2.6, 0.02, 1.3, 0, -0.01, 0.65, 0, 0, 0, 0);
        for (let i = 0; i < 46; i++) {
          const s = 0.1 + r() * 0.34;
          const u = r();
          k.add('matte', P.shade(0x6b645a, 0.5 + r() * 0.5), new THREE.DodecahedronGeometry(s, 0), (r() - 0.5) * 1.7, u * 1.9 * r() + s * 0.3, 0.45 + r() * 0.7 + u * 0.2, r() * 6, r() * 6, r() * 6, 1, 0.6 + r() * 0.5, 0.8 + r() * 0.5);
        }
        for (let i = 0; i < 5; i++) k.rod('metal', 0x5a3a2a, [(r() - 0.5) * 1.4, 0.3 + r(), 0.9], [(r() - 0.5) * 1.6, 0.8 + r() * 1.4, 0.2], 0.008, 5);
      });
      this.block(D.x - 1, lo, z + 0.12, D.x + 1, lo + 3, z + 0.5);
      this.block(STAIR_B.x0, lo, z, D.x - D.w / 2, STAIR_B.top, z + T);
      this.block(D.x + D.w / 2, lo, z, STAIR_B.x1, STAIR_B.top, z + T);
      this.block(D.x - 1, lo + D.h, z, D.x + 1, STAIR_B.top, z + T);
      this.glow(D.x, lo + 0.8, z + 0.2, 0xff7a30, 0.1, 1.6);
    }

    // The fire door: a steel leaf hinged at its west edge, swinging out over the carpet; its frame, the stops it shuts on
    const w = FD.x1 - FD.x0 - 0.008;
    this.kit('stairs', 0, 0, BACK_Z + T / 2, 0, (k) => fireFrame(k, FD.x1 - FD.x0, FD.h, T, 0.1 - T / 2));
    this.entryPivot.position.set(FD.x0 + 0.004, 0, BACK_Z + 0.05);
    this.group.add(this.entryPivot);
    this.kit(this.entryPivot, 0, 0, 0, 0, (k) => P.fireLeaf(k, w, FD.h - 0.006, STAIR_B.colour));
    this.loose(this.entryPivot);
  }

  // -------------------------------------------------------------------- exit

  private buildExit(): void {
    const M = this.M;
    const x = GX1;
    const w = XD.z1 - XD.z0;
    const zc = (XD.z0 + XD.z1) / 2;
    // The frame, and the leaf hinged at its north edge: the bar on his side
    this.kit('walk', x, 0, 0, 0, (k) => {
      for (const z of [XD.z0 - 0.04, XD.z1 + 0.04]) k.box('satin', P.G.trim, 0.26, XD.h + 0.08, 0.083, 0.07, (XD.h + 0.08) / 2, z, 0, 0, 0, 0.008);
      k.box('satin', P.G.trim, 0.26, 0.083, w + 0.16, 0.07, XD.h + 0.0385, zc, 0, 0, 0, 0.008);
      k.box('metal', P.G.steel, 0.2, 0.008, w, 0.08, 0.004, zc);
      k.print('ao', 1.5, 0.3, -0.15, 0.0035, zc, -HP, 0, -HP);
    });
    this.exitPivot.position.set(x - 0.03, 0.006, XD.z0 + 0.004);
    this.group.add(this.exitPivot);
    this.kit(this.exitPivot, 0, 0, 0, -HP, (k) => P.fireLeaf(k, w - 0.008, XD.h - 0.012, 0x9a3a2f));
    this.loose(this.exitPivot);
    this.block(x, 0, XD.z0, x + T, XD.h, XD.z1);
    // What's behind it: the next stairwell's landing, lit
    const z0 = zc - 1.3;
    const z1 = zc + 1.3;
    this.face('walk', M.concrete, 2.6, 2.6, x + 1.4, 0, zc, 'y', [2, 2], 0.5);
    this.face('walk', M.block, 2.6, 2.7, x + 1.4, 1.35, z0, 'z', [0.9, 0.4], 0.5);
    this.face('walk', M.block, 2.6, 2.7, x + 1.4, 1.35, z1, '-z', [0.9, 0.4], 0.5);
    this.face('walk', M.block, 2.6, 2.7, x + 2.7, 1.35, zc, '-x', [0.9, 0.4], 0.5);
    this.kit('walk', x + 1.4, 0, zc, 0, (k) => {
      k.box('glow', 0xf4f8ff, 0.5, 0.03, 0.12, 0, 2.6, 0, 0, 0, 0, 0);
      k.box('matte', 0xd8d5cb, 2.6, 0.02, 2.6, 0, 2.7, 0, 0, 0, 0, 0);
      k.print('one', 0.8, 0.93, 1.29, 1.5, 0.2, 0, -HP);
      k.hose('satin', 0x8a2f26, [[1.23, 0.95, -1.2], [1.23, 0.95, 1.2]], 0.022, 4, 8);
    });
    this.glow(x + 1.4, 2.4, zc, 0xe6f0ff, 0.6, 3.4);
    this.kit('walk', x, 1.62, XD.z1 + 0.46, -HP, (k) => P.signPlate(k, 'sStairs2', 0.56, 0.196));
    this.kit('walk', x, 2.5, zc, -HP, (k) => {
      k.box('satin', P.G.white, 0.46, 0.2, 0.05, 0, 0, 0.025, 0, 0, 0, 0.008);
      k.print('exit', 0.44, 0.165, 0, 0, 0.0512, 0, 0, 0, true);
    });
    this.glow(x - 0.2, 2.5, zc, 0x20ff70, 0.14, 1.5);
    this.kit('walk', x, 1.3, -0.72, -HP, (k) => P.cardReader(k));
  }

  // ---------------------------------------------------- the atrium's walls

  /** Slats of oak on a dark board: the warm part of a big pale wall. Its middle at x = 0, its foot at y = 0. */
  private slats(k: GK, w: number, h: number): void {
    k.box('matte', 0x1f1812, w, h, 0.03, 0, h / 2, 0.015, 0, 0, 0, 0);
    const n = Math.round(w / 0.15);
    for (let i = 0; i < n; i++) k.slab('satin', P.shade(0x9a6f42, 0.82 + ((i * 29) % 13) * 0.028), 0.085, h, 0.05, -w / 2 + (i + 0.5) * (w / n), h / 2, 0.052, 1.2);
    for (const y of [0, h]) k.box('satin', P.G.black, w + 0.06, 0.04, 0.09, 0, y, 0.045, 0, 0, 0, 0);
  }
  /** A window of a floor above onto the atrium: a deep reveal, mullions, the office in it. */
  private window(k: GK, name: GPrint): void {
    // Its blinds are down: slats, one bent, the light on behind some of them, the cords
    const lit = name !== 'offB' && name !== 'offD';
    k.box(lit ? 'glow' : 'matte', lit ? 0xd8b878 : 0x23282d, 3.2, 1.44, 0.004, 0, 0, 0.004, 0, 0, 0, 0);
    for (let j = 0; j < 3; j++) {
      const down = [1.4, 1.4, 1.12][(j + (lit ? 1 : 0)) % 3];
      const rows = Math.round(down / 0.052);
      for (let i = 0; i < rows; i++) k.box('satin', P.shade(lit ? 0xe8e0cc : 0x8e949a, 0.93 + ((i * 7) % 5) * 0.03), 1.02, 0.046, 0.003, -1.1 + j * 1.1, 0.69 - i * 0.052, 0.024, 0.42, 0, i === 9 && j === 1 ? 0.03 : 0, 0);
      k.box('satin', P.G.white, 1.03, 0.022, 0.026, -1.1 + j * 1.1, 0.7 - down, 0.024, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('satin', P.G.white, 0.004, down, 0.002, -1.1 + j * 1.1 + s * 0.36, 0.71 - down / 2, 0.041, 0, 0, 0, 0);
    }
    k.box('glass', 0, 3.2, 1.44, 0.006, 0, 0, 0.05, 0, 0, 0, 0);
    for (const s of [-1, 1]) {
      k.box('satin', P.G.dark, 3.36, 0.07, 0.11, 0, s * 0.745, 0.055, 0, 0, 0, 0.008);
      k.box('satin', P.G.dark, 0.07, 1.5, 0.11, s * 1.64, 0, 0.055, 0, 0, 0, 0.008);
      k.box('satin', P.G.dark, 0.05, 1.44, 0.09, s * 0.55, 0, 0.045, 0, 0, 0, 0);
    }
    k.box('satin', P.G.dark, 3.2, 0.035, 0.08, 0, 0.36, 0.045, 0, 0, 0, 0);
    k.box('satin', 0xdedad0, 3.5, 0.05, 0.2, 0, -0.81, 0.1, 0, 0, 0, 0.008);
  }

  private buildWalls(): void {
    const M = this.M;
    const D = BACK_Z - FAR_Z;
    const zc = (BACK_Z + FAR_Z) / 2;
    const per: [number, number] = [2.4, 1.2];
    // West, whole; east, round the door out of the gallery
    this.face('far', M.panel, D, ROOF - L, GX0, (ROOF + L) / 2, zc, 'x', per, 0.7, [0, L, 0]);
    this.face('far', M.panel, D, ROOF - XD.h, GX1, (ROOF + XD.h) / 2, zc, '-x', per, 0.7, [0, L, 0]);
    this.face('far', M.panel, D, -L, GX1, L / 2, zc, '-x', per, 0.7, [0, L, 0]);
    this.face('far', M.panel, XD.z0 - FAR_Z, XD.h, GX1, XD.h / 2, (XD.z0 + FAR_Z) / 2, '-x', per, 0.6, [0, L, 0]);
    this.face('far', M.panel, BACK_Z - XD.z1, XD.h, GX1, XD.h / 2, (BACK_Z + XD.z1) / 2, '-x', per, 0.6, [0, L, 0]);
    for (const [x, ry] of [[GX0, HP], [GX1, -HP]] as [number, number][]) {
      this.kit('far', x, L, zc, ry, (k) => {
        k.box('satin', 0x46433e, D, 0.16, 0.03, 0, 0.08, 0.015, 0, 0, 0, 0);
        for (let i = 0; i < 8; i++) {
          k.print('ao', D / 8, 0.8, -D / 2 + (i + 0.5) * (D / 8), 0.4, 0.004);
          k.print('ao', D / 8, 0.7, -D / 2 + (i + 0.5) * (D / 8), 0.004, 0.35, -HP, 0, Math.PI);
        }
      }, 0, 0, 7);
      // Slats up the middle of it, the name across them in steel letters lit from behind, windows either side
      this.kit('far', x, 0, 0, ry, (k) => {
        const s = ry > 0 ? 1 : -1;
        const at = (z: number, y: number, fn: () => void): void => void k.in(-z * s, y, 0, 0, 0, 0, fn);
        at(-7.7, 3.4, () => this.slats(k, 7.4, 5.1));
        at(-7.7, 6.1, () => {
          k.box('satin', P.G.navy, 5.6, 1.12, 0.06, 0, 0, 0.13, 0, 0, 0, 0.02);
          k.box('glow', 0xffb060, 5.68, 0.03, 0.02, 0, -0.58, 0.11, 0, 0, 0, 0);
          k.box('glow', 0xffb060, 5.68, 0.03, 0.02, 0, 0.58, 0.11, 0, 0, 0, 0);
          k.print('wordmark', 5.3, 0.994, 0, 0, 0.1615, 0, 0, 0, true);
        });
        at(-16.9, 4.7, () => this.window(k, s > 0 ? 'offB' : 'offD'));
        at(-16.9, 7.4, () => this.window(k, s > 0 ? 'offE' : 'offC'));
        // Uplights on brackets under the slats
        for (const z of [-10.6, -7.7, -4.8]) at(z, 3.2, () => {
          k.box('satin', P.G.black, 0.5, 0.07, 0.14, 0, 0, 0.12, 0, 0, 0, 0.012);
          k.box('glow', P.G.warm, 0.44, 0.01, 0.08, 0, 0.037, 0.12, 0, 0, 0, 0);
        });
      }, 0, 0, 7);
      const s = ry > 0 ? 1 : -1;
      for (const z of [-10.6, -7.7, -4.8]) for (const dy of [0.45, 1.5]) this.glow(x + s * 0.45, 3.2 + dy, z, 0xffb868, dy < 1 ? 0.5 : 0.36, 2.6);
    }
  }

  // ---------------------------------------------------------------- far side

  private buildFarSide(): void {
    const M = this.M;
    const W = GX1 - GX0;
    const fz = FAR_GAL + 0.28;
    // The far gallery: its slab, its edge, its ceiling and the wall over it
    this.block(GX0, -0.4, FAR_Z, GX1, 0, FAR_GAL);
    this.face('far', M.carpet, W, FAR_GAL - FAR_Z, MID, 0, (FAR_GAL + FAR_Z) / 2, 'y', [2, 2], 3);
    this.face('far', M.panel, W, FAR_GAL - FAR_Z, MID, -0.42, (FAR_GAL + FAR_Z) / 2, '-y', [2.4, 1.2], 2);
    this.face('far', M.ceiling, W, FAR_GAL - FAR_Z, MID, GH, (FAR_GAL + FAR_Z) / 2, '-y', [1.2, 1.2], 3);
    this.face('far', M.panel, W, ROOF - GH, MID, (ROOF + GH) / 2, fz, 'z', [2.4, 1.2], 0.7, [0, GH - 0.1, 0]);
    this.kit('far', MID, 0, FAR_GAL, 0, (k) => {
      k.slab('satin', 0xe6e2d8, W, 0.42, 0.06, 0, -0.21, 0.03, 1.5);
      k.box('glow', 0xffe0b0, W, 0.025, 0.02, 0, -0.44, 0.02, 0, 0, 0, 0);
      k.box('metal', P.G.gun, W, 0.03, 0.08, 0, -0.005, 0.03, 0, 0, 0, 0);
      k.slab('matte', 0xeae7df, W, 0.36, 0.42, 0, GH - 0.02, 0.1, 1.5);
      k.box('satin', P.G.trim, W, 0.02, 0.44, 0, GH - 0.21, 0.1, 0, 0, 0, 0);
    }, 0, 0, 8);
    this.farHallway();
    for (let x = GX0 + 3; x < GX1 - 2; x += 4) {
      this.kit('far', x, GH, -16.6, 0, (k) => P.troffer(k));
      this.kit('far', x + 2, GH, -16.6, 0, (k) => P.diffuser(k));
    }
    // A pot here and there along it, a trolley left where it was
    for (const x of [-4, 7.4, 16.6]) this.place('far', flowerPot('bushy'), x, 0, FAR_GAL - 0.6);
    for (let x = GX0 + 3; x < GX1 - 2; x += 4) this.glow(x, GH - 0.5, -17.6, 0xfff0d8, 0.3, 3.6);

    // The wall over it: windows, slats either side of the screen, banners (they're their own mesh, see below)
    ([[-4.6, 'offC'], [0, 'offA'], [17, 'offB'], [21.6, 'offE']] as [number, GPrint][]).forEach(([x, n]) => {
      this.kit('far', x, GH + 2.15, fz, 0, (k) => this.window(k, n));
      this.kit('far', x, GH + 3.6, fz, 0, (k) => this.slats(k, 3.4, 2.2));
    });

    // Six banners, hung off steel arms: down the far wall, and down the two ends of the place
    const hang: [GPrint, number, number, number, number][] = [
      ['bannerA', 3.35, 8.5, fz, 0], ['bannerB', 13.65, 8.5, fz, 0],
      ['bannerC', GX0, 8.7, -13.0, HP], ['bannerB', GX0, 8.7, -2.9, HP],
      ['bannerA', GX1, 8.7, -13.0, -HP], ['bannerC', GX1, 8.7, -2.9, -HP]
    ];
    const bw = 1.3;
    const bh = 3.9;
    const cloth: THREE.BufferGeometry[] = [];
    this.live.banners = { uniforms: { uT: { value: 0 }, uBurn: { value: 0 }, uWho: { value: 1 } }, at: [] };
    const k0 = gkit();
    hang.forEach(([name, x, y, z, ry], i) => {
      this.kit('far', x, y, z, ry, (k) => {
        for (const s of [-1, 1]) {
          k.rod('metal', P.G.gun, [s * 0.5, 0.02, 0], [s * 0.5, 0.02, 0.34], 0.018, 8);
          k.box('metal', P.G.gun, 0.1, 0.14, 0.02, s * 0.5, 0.02, 0.01);
        }
        k.rod('metal', P.G.steel, [-0.72, 0.02, 0.32], [0.72, 0.02, 0.32], 0.02, 10);
        for (const s of [-1, 1]) k.ball('metal', P.G.brass, 0.032, s * 0.73, 0.02, 0.32);
      });
      const g = k0.cut(new THREE.PlaneGeometry(bw, bh, 8, 20), name);
      const n = g.attributes.position.count;
      const p = g.attributes.position as THREE.BufferAttribute;
      const sway = new Float32Array(n * 3);
      for (let j = 0; j < n; j++) {
        sway[j * 3] = (bh / 2 - p.getY(j)) / bh;
        sway[j * 3 + 1] = p.getX(j);
        sway[j * 3 + 2] = i;
      }
      g.setAttribute('sway', new THREE.BufferAttribute(sway, 3));
      g.translate(0, -bh / 2, 0.32);
      g.rotateY(ry);
      g.translate(x, y, z);
      cloth.push(g.toNonIndexed());
      const face = V(Math.sin(ry), 0, Math.cos(ry));
      this.live.banners.at.push({ foot: V(x, y - bh, z).addScaledVector(face, 0.32), w: bw, h: bh, face });
    });
    this.group.add(new THREE.Mesh(joined(cloth), bannerMaterial(k0, this.live.banners.uniforms)));

    // Under it, either end: the ways out, their doors standing open on nothing good
    for (const [x, ry] of [[GX0, HP], [GX1, -HP]] as [number, number][]) {
      this.kit('far', x, L, -17, ry, (k) => {
        k.box('matte', 0x0d0e10, 2.2, 2.4, 0.02, 0, 1.2, 0.012, 0, 0, 0, 0);
        k.box('satin', P.G.trim, 2.4, 0.1, 0.12, 0, 2.45, 0.06);
        for (const s of [-1, 1]) {
          k.box('satin', P.G.trim, 0.1, 2.4, 0.12, s * 1.15, 1.2, 0.06);
          k.in(s * 1.1, 0, 0.1, 0, s * -1.25 + (s > 0 ? Math.PI : 0), 0, () => P.fireLeaf(k, 1.04, 2.36, 0x5f6e66));
        }
        k.box('satin', P.G.white, 0.6, 0.24, 0.05, 0, 2.72, 0.03);
        k.print('exit', 0.58, 0.217, 0, 2.72, 0.0562, 0, 0, 0, true);
      });
      this.glow(x + Math.sin(ry) * 0.3, L + 2.7, -17, 0x20ff70, 0.2, 2.2);
    }
    // The lobby's ceiling lights: downlighters in a row
    for (let x = GX0 + 1.5; x < GX1; x += 2.4) {
      this.kit('far', x, -0.42, -17.6, 0, (k) => {
        k.ring('metal', P.G.steel, 0.09, 0.012, 0, 0, 0, HP, 0, 0, 18, 5);
        k.add('glow', 0xffecc8, new THREE.CircleGeometry(0.08, 14), 0, -0.004, 0, HP);
      });
      this.glow(x, -1.5, -17.6, 0xffe2b0, 0.4, 4.2);
    }
  }

  /**
   * The far gallery's corridor: the same as this side's. Office doors let
   * into a plastered wall with their signs beside them, a pair of fire doors
   * in the middle of it, and all that hangs on a corridor's walls and stands
   * against them.
   */
  private farHallway(): void {
    const M = this.M;
    const Z = FAR_Z;
    const on = (x: number, y: number, fn: (k: GK) => void): void => {
      this.kit('far', x, y, Z, 0, fn);
    };
    const doors: { x: number; sign: GPrint; side: GPrint }[] = [
      { x: -4.4, sign: 'sMeet4', side: 'sideLit' },
      { x: -0.4, sign: 'sPrint', side: 'sideDark' },
      { x: 3.6, sign: 'sMeet3', side: 'sideLit' },
      { x: 12.6, sign: 'sHr', side: 'sideLit' },
      { x: 16.6, sign: 'sFinance', side: 'sideDark' },
      { x: 20.8, sign: 'sMeet4', side: 'sideLit' }
    ];
    // The double doors through to the next wing
    const F = { x: MID, w: 2.0, h: 2.27 };
    // The wall, a piece either side of every opening and one over it: a hole for each, so the doors sit back in it
    const holes = [...doors.map((d) => [d.x - 1.26, d.x + 0.6, 2.27]), [F.x - F.w / 2 - 0.06, F.x + F.w / 2 + 0.06, F.h]].sort((a, b) => a[0] - b[0]);
    let x = GX0;
    for (const [a, b, h] of [...holes, [GX1, GX1, 0]]) {
      this.face('far', M.plaster, a - x, GH, (x + a) / 2, GH / 2, Z, 'z', [2.4, 2.4], 0.6);
      if (a - x > 0.02) this.kit('far', (x + a) / 2, 0, Z, 0, (k) => {
        const w = a - x;
        // The board at its foot, the rail along it at hip height
        k.box('satin', P.G.trim, w, 0.12, 0.018, 0, 0.06, 0.009, 0, 0, 0, 0);
        k.box('satin', P.G.oak, w, 0.1, 0.022, 0, 0.94, 0.011, 0, 0, 0, 0.004);
        k.print('ao', w, 0.4, 0, GH - 0.2, 0.004, 0, 0, Math.PI);
        k.print('ao', w, 0.5, 0, 0.004, 0.25, -HP, 0, Math.PI);
      });
      if (b > a) this.face('far', M.plaster, b - a, GH - h, (a + b) / 2, (GH + h) / 2, Z, 'z', [2.4, 2.4], 0.6);
      x = b;
    }
    for (const d of doors) {
      on(d.x, 0, (k) => P.officeFront(k, d.side, 0.16, true));
      on(d.x + 0.98, 1.58, (k) => P.signPlate(k, d.sign, 0.36, 0.138));
      on(d.x + 0.98, 1.3, (k) => P.cardReader(k));
      if (d.side === 'sideLit') this.glow(d.x - 0.9, 1.0, Z + 0.35, 0xffe9c4, 0.2, 1.9);
      on(d.x, 0, (k) => k.print('blob', 1.5, 0.7, 0, 0.0042, 0.4, -HP));
    }
    on(F.x, 0, (k) => {
      const w = F.w / 2;
      for (const s of [-1, 1]) {
        k.box('satin', P.G.trim, 0.08, F.h + 0.05, 0.16, s * (w + 0.03), (F.h + 0.05) / 2, -0.06, 0, 0, 0, 0.006);
        k.in(s * (w - 0.005), 0.01, -0.06, 0, s > 0 ? Math.PI : 0, 0, () => P.fireLeaf(k, w - 0.012, F.h - 0.05, 0x46585a));
        k.box('metal', P.G.steel, 0.05, 0.9, 0.012, s * 0.09, 1.1, -0.01, 0, 0, 0, 0.004);
      }
      k.box('satin', P.G.trim, F.w + 0.14, 0.08, 0.16, 0, F.h + 0.01, -0.06, 0, 0, 0, 0.006);
      k.box('satin', P.G.white, 0.6, 0.24, 0.05, 0, 2.62, 0.03);
      k.print('exit', 0.58, 0.217, 0, 2.62, 0.0562, 0, 0, 0, true);
      // Held by magnets either side, when it isn't a day like today
      for (const s of [-1, 1]) k.box('satin', P.G.white, 0.08, 0.08, 0.05, s * (w + 0.4), 2.0, 0.025, 0, 0, 0, 0.01);
    });
    this.glow(F.x, 2.6, Z + 0.3, 0x20ff70, 0.18, 1.9);
    // On the wall
    on(1.65, 1.66, (k) => P.noticeBoard(k));
    on(14.55, 1.66, (k) => P.noticeBoard(k, 1.1, 0.8));
    on(6.35, 1.62, (k) => P.directoryPanel(k));
    this.glow(6.35, 1.62, Z + 0.25, 0xffc890, 0.12, 1.3);
    on(MID, 2.94, (k) => P.wallClock(k, 0.15));
    on(10.65, 1.36, (k) => P.callPoint(k));
    on(10.65, 2.35, (k) => P.sounder(k));
    on(10.3, 0, (k) => P.extinguisher(k, 1.32));
    on(18.55, 1.02, (k) => P.hoseReel(k));
    on(-2.4, 1.6, (k) => P.aedCabinet(k));
    for (const [kind, px] of [['peaks', -6.2], ['coast', 22.7]] as ['peaks' | 'coast', number][]) {
      this.place('far', wallArt(kind), px, 1.72, Z + 0.01);
      on(px, 2.2, (k) => P.pictureLight(k, 0.5));
      this.glow(px, 2.18, Z + 0.18, 0xffd8a0, 0.2, 1.3);
    }
    for (const px of [-2.0, 5.4, 11.1, 14.9, 18.9]) on(px, 0.3, (k) => k.in(0, 0, 0.021, 0, 0, 0, () => P.socket(k)));
    // Lamps up the wall between the doors
    for (const px of [-2.4, 1.65, 5.35, 10.65, 14.55, 18.55]) {
      on(px, 2.62, (k) => {
        k.box('satin', P.G.black, 0.13, 0.26, 0.02, 0, 0, 0.01, 0, 0, 0, 0.004);
        k.cyl('glow', 0xffe0b0, 0.045, 0.045, 0.2, 0, 0, 0.07, 0, 0, 0, 12);
        for (const e of [-1, 1]) k.cyl('metal', P.G.brass, 0.05, 0.05, 0.014, 0, e * 0.105, 0.07, 0, 0, 0, 14);
      });
      this.glow(px, 2.6, Z + 0.3, 0xffd8a0, 0.3, 2.0);
    }
    // Stood along it: benches, the cooler, bins, a floor sign, a trolley of post, boxes nobody's put away
    this.kit('far', 1.65, 0, Z + 0.36, 0, (k) => P.bench(k, 1.5));
    this.kit('far', 14.55, 0, Z + 0.36, 0, (k) => P.bench(k, 1.5));
    this.kit('far', 5.3, 0, Z + 0.24, 0, (k) => P.cooler(k));
    this.kit('far', 5.3, 1.02, Z + 0.24, 0, (k) => P.coolerBottle(k));
    this.kit('far', 11.5, 0, Z + 0.24, 0, (k) => P.recyclers(k));
    this.kit('far', 8.4, 0, -17.3, 0.5, (k) => P.aBoard(k));
    this.kit('far', 18.7, 0, Z + 0.5, 0.1, (k) => {
      for (const s of [-1, 1]) for (const e of [-1, 1]) {
        k.rod('metal', P.G.steel, [s * 0.4, 0.08, e * 0.22], [s * 0.4, 0.95, e * 0.22], 0.012, 6);
        k.cyl('matte', P.G.rubber, 0.05, 0.05, 0.03, s * 0.4, 0.05, e * 0.22, 0, 0, HP, 12);
      }
      for (const y of [0.2, 0.56, 0.9]) k.box('metal', 0x9aa1a7, 0.84, 0.02, 0.48, 0, y, 0, 0, 0, 0, 0.003);
      const r = P.dice(9);
      for (let i = 0; i < 9; i++) k.box('matte', [0xb08a5a, 0xe9e6dc, 0xc9a26a][i % 3], 0.16 + r() * 0.1, 0.05 + r() * 0.14, 0.24, -0.28 + (i % 3) * 0.28, [0.27, 0.63, 0.97][Math.floor(i / 3)], 0, 0, (r() - 0.5) * 0.4, 0, 0.002);
    });
    this.kit('far', -2.9, 0, Z + 0.35, 0.2, (k) => {
      k.box('matte', 0xb08a5a, 0.46, 0.34, 0.36, 0, 0.17, 0);
      k.box('matte', 0xb8925f, 0.4, 0.28, 0.32, 0.04, 0.48, 0, 0, 0.3);
      k.box('matte', 0xa9834f, 0.36, 0.26, 0.3, 0.5, 0.13, 0.05, 0, -0.3);
    });
    for (const [px, kind] of [[-6.6, 'tall'], [9.7 - 2.8, 'tall'], [19.6, 'bushy'], [23.4, 'tall']] as [number, 'tall' | 'bushy'][]) this.place('far', flowerPot(kind), px, 0, Z + 0.4);
    this.place('far', trashCan(), 12.0 - 1.1, 0, Z + 0.9);
  }

  // --------------------------------------------------------------- the screen

  private buildScreen(): void {
    const { x, y, z, w, h } = SCREEN;
    const u = { uScr: { value: 0 }, uGlitch: { value: 0 }, uDead: { value: Array.from({ length: 10 }, () => V(0, 0, -1)) } };
    this.screenMat = new THREE.MeshBasicMaterial({ map: tex(lockdownCanvas()), color: 0xffffff });
    this.screenMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.fragmentShader =
        `uniform float uScr;\nuniform float uGlitch;\nuniform vec3 uDead[10];\nfloat hh(float n) { return fract(sin(n * 91.345) * 47453.5453); }\n` +
        s.fragmentShader.replace(
          '#include <map_fragment>',
          `vec2 su = vMapUv;
  float beat = floor(uScr * 13.0);
  float row = floor(su.y * 54.0);
  float tear = step(1.0 - uGlitch * 0.5, hh(row * 0.37 + beat * 3.1));
  float slip = step(0.985 - uGlitch * 0.2, hh(floor(su.y * 9.0) + floor(uScr * 5.0) * 1.7));
  if (su.y < 0.111) su.x = fract(su.x + uScr * 0.05);
  su.x += tear * (hh(row + beat) - 0.5) * 0.22 + slip * 0.012;
  float fringe = 0.0014 + uGlitch * 0.009 * hh(beat);
  vec4 sampledDiffuseColor = texture2D(map, su);
  sampledDiffuseColor.r = texture2D(map, su + vec2(fringe, 0.0)).r;
  sampledDiffuseColor.b = texture2D(map, su - vec2(fringe, 0.0)).b;
  // A bar of brightness going down it, the seams between its modules
  sampledDiffuseColor.rgb *= 0.9 + 0.16 * smoothstep(0.88, 1.0, fract(vMapUv.y + uScr * 0.23));
  vec2 mod16 = vMapUv * vec2(16.0, 6.0);
  vec2 cell = floor(mod16);
  vec2 fr = fract(mod16);
  sampledDiffuseColor.rgb *= 1.0 - 0.3 * step(0.985, max(fr.x, fr.y));
  // Modules that have gone, and the ones where a round went in
  vec2 mid = (cell + 0.5) / vec2(16.0, 6.0) * vec2(${w.toFixed(2)}, ${h.toFixed(2)});
  float dead = step(0.976, hh(cell.x * 3.7 + cell.y * 17.3));
  for (int i = 0; i < 10; i++) if (uDead[i].z > 0.0 && distance(mid, uDead[i].xy) < uDead[i].z) dead = 1.0;
  float spit = step(0.9, hh(cell.x + cell.y * 7.0 + floor(uScr * 9.0)));
  sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.02, 0.02, 0.03) + spit * vec3(0.1, 0.5, 0.7) * step(0.7, fr.y), dead);
  for (int i = 0; i < 10; i++) if (uDead[i].z > 0.0 && distance(vMapUv * vec2(${w.toFixed(2)}, ${h.toFixed(2)}), uDead[i].xy) < 0.035) sampledDiffuseColor.rgb = vec3(0.0);
  diffuseColor *= sampledDiffuseColor;`
        );
    };
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.screenMat);
    face.position.set(x, y, z);
    this.group.add(face);
    face.userData.surface = 'glass';
    this.shootables.push(face);
    this.live.screen = u;
    this.live.screenAt = V(x, y, z);
    this.kit('far', x, y, z, 0, (k) => {
      k.box('satin', 0x17191d, w + 0.02, h + 0.02, 0.16, 0, 0, -0.085, 0, 0, 0, 0);
      for (const s of [-1, 1]) {
        k.box('satin', P.G.black, w + 0.32, 0.15, 0.24, 0, s * (h / 2 + 0.075), -0.06, 0, 0, 0, 0.014);
        k.box('satin', P.G.black, 0.15, h, 0.24, s * (w / 2 + 0.075), 0, -0.06, 0, 0, 0, 0.014);
        for (const dx of [-2.4, 0, 2.4]) k.bolt(dx, s * (h / 2 + 0.075), 0.062, 0.016);
        // Hung off the roof on two rods; brackets back to the wall; its feed coming down one side
        k.rod('metal', P.G.gun, [s * 3.0, h / 2 + 0.15, -0.06], [s * 3.0, ROOF - y - 0.05, -0.06], 0.02, 8);
        k.box('metal', P.G.gun, 0.16, 0.05, 0.2, s * 3.0, h / 2 + 0.17, -0.06);
      }
      k.hose('satin', P.G.black, [[2.2, h / 2 + 0.12, -0.1], [2.24, h / 2 + 0.5, -0.14], [2.1, 2.2, -0.12], [2.15, ROOF - y, -0.12]], 0.022, 20, 7);
      k.hose('satin', 0x2a5ca6, [[2.3, h / 2 + 0.12, -0.1], [2.38, h / 2 + 0.6, -0.14], [2.24, 2.3, -0.12], [2.25, ROOF - y, -0.12]], 0.012, 20, 6);
      // The walkway behind it for whoever changes its modules, a pair of speakers slung under
      for (const s of [-1, 1]) k.in(s * 2.5, -h / 2 - 0.34, 0, 0.3, 0, 0, () => {
        k.box('satin', P.G.black, 0.62, 0.3, 0.26, 0, 0, 0, 0, 0, 0, 0.02);
        k.box('satin', 0x24272c, 0.57, 0.25, 0.01, 0, 0, 0.13);
        for (const dx of [-0.15, 0.15]) k.cyl('satin', 0x0d0e10, 0.09, 0.09, 0.012, dx, 0, 0.134, HP, 0, 0, 16);
      });
    });
    // Red on everything round it
    for (const dx of [-3, 0, 3]) this.glow(x + dx, y - 1.9, z + 0.8, 0xff2a20, 0.55, 4.0);
    this.glow(x, L + 1.6, FAR_GAL + 3.4, 0xff2a20, 0.35, 5.0);
  }

  // --------------------------------------------------------------- the lifts

  private buildLifts(): void {
    const M = this.M;
    const { w, h } = LIFT;
    const z = FAR_Z;
    const jam = LIFTS[2][0];
    // The lobby's back wall, with a way through it into the one that's stuck open
    const per: [number, number] = [2.4, 1.2];
    const H = -0.42 - L;
    this.face('far', M.panel, jam - w / 2 - GX0, H, (jam - w / 2 + GX0) / 2, L + H / 2, z, 'z', per, 0.7, [0, L, 0]);
    this.face('far', M.panel, GX1 - jam - w / 2, H, (GX1 + jam + w / 2) / 2, L + H / 2, z, 'z', per, 0.7, [0, L, 0]);
    this.face('far', M.panel, w, H - h, jam, L + h + (H - h) / 2, z, 'z', per, 0.7, [0, L, 0]);
    LIFTS.forEach(([x, fl], i) => {
      this.kit('far', x, L, z, 0, (k) => {
        P.liftPortal(k, w, h, fl);
        if (i < 2) {
          k.in(-w / 2, 0.012, 0.028, 0, 0, 0, () => P.liftLeaf(k, w / 2 - 0.002, h - 0.014, 1));
          k.in(0.002, 0.012, 0.028, 0, 0, 0, () => P.liftLeaf(k, w / 2 - 0.002, h - 0.014, -1));
          k.in(0, 1.35, 0.1, 0, 0, 0, () => P.tapeRun(k, w + 0.5, i ? 0.4 : -0.4));
          k.in(0, 1.0, 0.105, 0, 0, 0, () => P.tapeRun(k, w + 0.4, i ? -0.3 : 0.2));
        }
      });
      this.glow(x + 0.1, L + h + 0.12, z + 0.3, 0xff5020, 0.08, 1.4);
    });
    // The car: mirror at the back, a rail, buttons, a suitcase where the doors want to be
    this.kit('far', jam, L, z, 0, (k) => {
      const d = 1.35;
      k.slab('metal', 0x8b9197, w + 0.1, h + 0.1, 0.02, 0, h / 2, -d, 0.4);
      for (const s of [-1, 1]) {
        k.slab('satin', 0x8a6a4a, 0.02, h + 0.1, d, s * (w / 2 + 0.05), h / 2, -d / 2, 0.4);
        k.rod('metal', P.G.steel, [s * (w / 2 - 0.02), 0.95, -d + 0.1], [s * (w / 2 - 0.02), 0.95, -0.2], 0.016, 8);
      }
      k.box('metal', 0xd6e2ea, w - 0.1, 1.2, 0.01, 0, 1.55, -d + 0.02, 0, 0, 0, 0);
      k.slab('matte', 0x3a3d44, w + 0.1, 0.02, d, 0, 0, -d / 2, 0.4);
      k.box('satin', 0xd6d2c8, w + 0.1, 0.02, d, 0, h, -d / 2, 0, 0, 0, 0);
      for (const dx of [-0.35, 0.35]) for (const dz of [-0.35, -0.95]) k.cyl('glow', 0xfff2dc, 0.07, 0.07, 0.02, dx, h - 0.015, dz, 0, 0, 0, 14);
      k.box('metal', P.G.steel, 0.012, 0.6, 0.22, w / 2 + 0.03, 1.2, -0.45);
      for (let i = 0; i < 6; i++) k.cyl('glow', i === 2 ? 0xffb040 : 0xe8e4d8, 0.016, 0.016, 0.012, w / 2 + 0.02, 0.98 + i * 0.075, -0.45, 0, 0, HP, 12);
      // The case: hard shell, ribbed, on its side across the sill; clothes out of it
      k.in(0.05, 0.13, 0.06, 0, 0.25, 0, () => {
        k.add('satin', 0x2c6a72, new THREE.BoxGeometry(0.62, 0.24, 0.42, 1, 1, 1), 0, 0, 0);
        for (let i = 0; i < 7; i++) k.box('satin', 0x35808a, 0.62, 0.018, 0.43, 0, -0.09 + i * 0.03, 0, 0, 0, 0, 0.004);
        for (const s of [-1, 1]) k.cyl('satin', P.G.black, 0.026, 0.026, 0.02, -0.32, -0.08, s * 0.16, HP, 0, 0, 10);
        k.hose('metal', P.G.steel, [[0.31, 0, -0.12], [0.62, 0.0, -0.12], [0.63, 0, 0.12], [0.31, 0, 0.12]], 0.008, 20, 6);
      });
      for (let i = 0; i < 5; i++) k.add('matte', [0xc8d0d8, 0x8a3a3a, 0x3a4a6a, 0xe8e0d0, 0x5a7a5a][i], new THREE.IcosahedronGeometry(0.13, 1), -0.5 + i * 0.28, 0.03, 0.36 + (i % 2) * 0.18, 0, i, 0, 1.3, 0.22, 0.9);
    });
    this.glow(jam, L + 1.9, z - 0.65, 0xffeccc, 0.7, 2.0);
    this.glow(jam, L + 1.0, z + 0.7, 0xffeccc, 0.35, 2.6);
    const doors = [-1, 1].map((s) => {
      const d = new THREE.Group();
      d.position.set(jam + (s < 0 ? -w / 2 : 0), L + 0.012, z - 0.03);
      this.kit(d, 0, 0, 0, 0, (k) => P.liftLeaf(k, w / 2 - 0.002, h - 0.014, -s));
      this.group.add(d);
      this.loose(d);
      return d;
    });
    this.live.liftDoors = [doors[0], doors[1]];
    this.live.liftAt = V(jam, L + 1.2, z + 0.1);
    this.block(jam - 0.35, L, z, jam + 0.5, L + 0.35, z + 0.35);

    // The gates you badge through to get to them
    const gates: [number, boolean, boolean][] = [[5.9, false, true], [6.9, true, true], [7.9, false, false], [11.3, false, true], [12.3, false, false]];
    for (const [x, live, wing] of gates) {
      this.kit('far', x, L, -17.35, 0, (k) => P.speedGate(k, live, wing));
      this.block(x - 0.12, L, -18.05, x + 0.12, L + 0.93, -16.65);
      this.shadow('floor', x, L, -17.35, 0.8, 1.9);
      this.glow(x, L + 0.8, -16.4, live ? 0x30ff80 : 0xff2a18, 0.07, 1.2);
    }
  }

  // ----------------------------------------------------------- the escalator

  private buildEscalator(): void {
    const { x, z, shape } = ESC;
    this.kit('far', x, L, z, 0, (k) => P.escalator(k, shape), 0, 0, 5);
    const hw = shape.width / 2 + 0.22;
    this.block(x - hw, L, z + 0.5, Math.min(GX1, x + hw), 0.2, FAR_GAL + 0.6);
    this.shadow('floor', x, L, z - 3.6, 2.6, 8.5);
    for (const s of [2.2, 5, 8]) {
      const [a, y] = P.escalatorAt(shape, s);
      this.glow(x - 0.95, L + y - 0.6, z - a, 0x90c8ff, 0.12, 1.8);
    }
    const step = gkit();
    P.escalatorStep(step, shape.width, 0.4);
    const one = step.build().children[0] as THREE.Mesh;
    const n = Math.floor(P.escalatorLength(shape) / 0.4);
    const steps = new THREE.InstancedMesh(one.geometry, one.material, n);
    steps.frustumCulled = false;
    this.group.add(steps);
    this.live.steps = steps;
    this.live.stepShape = shape;
    this.live.stepFoot = V(x, L, z);
  }

  // --------------------------------------------------------------- the café

  private buildCafe(): void {
    const cx = GX0 + 0.75;
    const top = L + 1.1;
    const LEN = 7;
    const zc = -8.5;
    // On the west wall: +z along it is -x to look at
    const wall = (y: number, z: number, fn: (k: GK) => void, split = 0): void => void this.kit('floor', GX0, y, z, HP, fn, 0, 0, split);
    this.kit('floor', cx, L, zc, 0, (k) => P.cafeCounter(k, LEN), 0, 0, 2);
    this.block(cx - 0.4, L, zc - LEN / 2, cx + 0.4, L + 1.05, zc + LEN / 2);
    this.shadow('floor', cx + 0.42, L, zc, 1.3, LEN + 0.6);
    wall(top, zc, (k) => P.backBar(k, 6.8), 1.5);
    for (let z = zc - 3; z <= zc + 3; z += 1.5) this.glow(GX0 + 0.5, top + 0.62, z, 0xffcf90, 0.16, 1.4);
    // Its menu, its name in neon over it, the clock, the news nobody's watching
    wall(L + 2.72, zc, (k) => {
      k.print('menu', 2.6, 1.337, 0, 0, 0.032);
      k.box('matte', 0x1a1b1c, 2.62, 1.36, 0.03, 0, 0, 0.015, 0, 0, 0, 0);
      for (const s of [-1, 1]) {
        P.board(k, 'oak', 2.78, 0.07, 0.05, 0, s * 0.71, 0.025, { across: true });
        P.board(k, 'oak', 0.07, 1.35, 0.05, s * 1.355, 0, 0.025);
      }
    });
    const neon = new THREE.Group();
    neon.position.set(GX0 + 0.02, L + 3.72, zc);
    neon.rotation.y = HP;
    const nk = gkit();
    nk.in(-1.32, 0, 0, 0, 0, 0, () => P.neon(nk, 'GRIND', 0.78, 0xffffff));
    const tubes = nk.build();
    const lit = new THREE.MeshBasicMaterial({ color: 0xff7a3a, toneMapped: false });
    for (const m of tubes.children as THREE.Mesh[]) if ((m.material as THREE.Material).userData.kit === 'glow') m.material = lit;
    neon.add(tubes);
    this.kit(neon, 0, 0, 0, 0, (k) => {
      k.box('satin', P.G.black, 3.0, 0.04, 0.03, 0, -0.16, 0.02);
      k.box('satin', P.G.black, 3.0, 0.04, 0.03, 0, 0.94, 0.02);
      k.hose('satin', P.G.black, [[1.4, -0.16, 0.03], [1.56, -0.3, 0.03], [1.6, -0.8, 0.02], [1.6, -1.6, 0.02]], 0.008, 16, 5);
    });
    this.group.add(neon);
    this.loose(neon);
    this.live.neon = lit;
    this.live.neonAt = V(GX0 + 0.1, L + 4.1, zc);
    this.feel('neon', GX0 + 0.1, L + 4.1, zc, 0.12, 0.5, 1.45);
    for (const dz of [-1, 0, 1]) this.glow(GX0 + 0.55, L + 4.1, zc + dz, 0xff6a2a, 0.55, 2.4);
    this.glow(GX0 + 2.6, L + 1.4, zc, 0xff6a2a, 0.3, 3.6);
    wall(L + 3.3, -5.1, (k) => P.wallClock(k, 0.3));
    wall(L + 2.55, -13.4, (k) => {
      k.box('metal', P.G.gun, 0.16, 0.16, 0.03, 0, 0, 0.015);
      k.rod('metal', P.G.gun, [0, 0, 0.02], [0, 0, 0.18], 0.025, 9);
      k.in(0, 0, 0.22, 0.12, 0, 0, () => {
        k.box('satin', P.G.black, 1.36, 0.79, 0.05, 0, 0, 0, 0, 0, 0, 0.008);
        k.print('news', 1.32, 0.742, 0, 0, 0.0262, 0, 0, 0, true);
        k.leds([0xff2a1a], 0.62, -0.383, 0.0262, 0.01, 0.01, 0.005, 0);
      });
    });
    this.glow(GX0 + 0.9, L + 2.4, -13.4, 0x9ac0ff, 0.2, 2.2);
    this.feel('screen', GX0 + 0.25, L + 2.55, -13.4, 0.1, 0.42, 0.7);

    // On the counter: the machine, two grinders, the till, the pastries behind what's left of their glass
    this.kit('floor', cx, top, -6.35, 0, (k) => P.espressoMachine(k));
    this.feel('espresso', cx, top + 0.32, -6.35, 0.32, 0.34, 0.46);
    this.kit('floor', cx - 0.05, top, -5.62, 0, (k) => P.grinder(k));
    this.kit('floor', cx - 0.05, top, -5.36, 0.2, (k) => P.grinder(k, 0xb8342a));
    this.kit('floor', cx, top, -7.7, 0, (k) => P.till(k));
    this.feel('screen', cx, top + 0.3, -7.7, 0.12, 0.16, 0.2);
    this.kit('floor', cx, top, -10.5, 0, (k) => P.pastryCase(k));
    this.feel('pastry', cx, top + 0.3, -10.5, 0.34, 0.28, 0.72);
    this.glow(cx + 0.2, top + 0.4, -10.5, 0xffd8a0, 0.28, 1.4);
    this.kit('floor', 0, 0, 0, 0, (k) => {
      const r = P.dice(23);
      // Takeaway cups, some of them over, their lids; a jug on its side and what was in it
      for (let i = 0; i < 9; i++) {
        const over = i % 3 === 1;
        k.in(cx + 0.02 + (r() - 0.5) * 0.4, top + (over ? 0.04 : 0), -9.4 + i * 0.09 + (i > 5 ? -2.4 : 0), over ? HP : 0, r() * 6, 0, () => {
          k.turn('matte', 0xf4f1e8, [[0, 0], [0.03, 0], [0.041, 0.115], [0, 0.112]], 0, 0, 0, 14);
          k.turn('matte', 0xb8824a, [[0.0335, 0.03], [0.0395, 0.085]], 0, 0, 0, 14);
          k.turn('satin', P.G.black, [[0.043, 0.112], [0.043, 0.122], [0.034, 0.13], [0, 0.128]], 0, 0, 0, 14);
        });
      }
      k.turn('fluid', 0xd8c8b0, [[0, 0.004], [0.16, 0.004], [0.19, 0.001]], cx + 0.15, top, -6.95, 20);
      k.in(cx + 0.12, top + 0.045, -6.9, HP, 0.6, 0, () => k.turn('metal', P.G.steel, [[0.03, 0], [0.045, 0.01], [0.04, 0.07], [0.036, 0.1], [0.042, 0.115]], 0, 0, 0, 16));
      // The pastry case's front, all over the floor
      for (let i = 0; i < 46; i++) k.add('glass', 0, new THREE.CircleGeometry(0.02 + r() * 0.05, 3), cx + 0.6 + r() * 1.4, L + 0.006 + r() * 0.006, -10.5 + (r() - 0.5) * 2.2, -HP + (r() - 0.5) * 0.2, 0, r() * 6);
    });
    this.place('floor', spilledCoffee(), cx + 1.1, L + 0.005, -7.2, 0.4);

    // Five pendants on a pole out from the wall
    this.kit('floor', GX0, L + 4.7, zc, HP, (k) => {
      for (const x of [-3, 0, 3]) {
        k.rod('satin', P.G.black, [x, 0, 0], [x, 0, 1.36], 0.018, 8);
        k.rod('satin', P.G.black, [x, 0.5, 0.01], [x, 0.01, 1.0], 0.008, 6);
        k.box('satin', P.G.black, 0.1, 0.62, 0.02, x, 0.24, 0.01);
      }
      k.rod('satin', P.G.black, [-3.3, 0, 1.34], [3.3, 0, 1.34], 0.022, 10);
    });
    for (let i = 0; i < 5; i++) {
      const z = zc - 2.8 + i * 1.4;
      const y = L + 2.95 - (i % 2) * 0.18;
      this.kit('floor', GX0 + 1.34, y, z, 0, (k) => P.pendant(k, L + 4.7 - y));
      this.glow(GX0 + 1.34, y - 0.12, z, 0xffcf90, 0.6, 2.6);
      this.feel('lamp', GX0 + 1.34, y + 0.1, z, 0.18, 0.16, 0.18);
    }

    // The fridge at the end, humming; stools along the front, one of them over
    const fz = -4.3;
    this.kit('floor', GX0 + 0.42, L, fz, 0, (k) => P.drinksFridge(k));
    this.block(GX0, L, fz - 0.45, GX0 + 0.84, L + 2, fz + 0.45);
    this.feel('fridge', GX0 + 0.5, L + 1.05, fz, 0.42, 1.05, 0.45);
    this.shadow('floor', GX0 + 0.6, L, fz, 1.5, 1.5);
    for (const y of [0.5, 1.2]) this.glow(GX0 + 1.2, L + y, fz, 0xb8dcff, 0.3, 2.0);
    for (const [z, over] of [[-5.75, false], [-8.4, true], [-11.2, false]] as [number, boolean][]) {
      if (over) this.kit('floor', GX0 + 1.9, L + 0.185, z, 1.2, (k) => P.barStool(k), 0, HP);
      else this.kit('floor', GX0 + 1.42, L, z, z, (k) => P.barStool(k));
      this.shadow('floor', GX0 + (over ? 1.6 : 1.42), L, z, 0.7);
    }
    // The board out front, the recycling at the far end
    this.kit('floor', 1.6, L, -3.2, 0.5, (k) => P.aBoard(k));
    this.shadow('floor', 1.6, L, -3.2, 1.0, 0.8, 0.5);
    this.block(1.25, L, -3.5, 1.95, L + 1, -2.9);
    this.kit('floor', GX0 + 0.26, L, -13.4, HP, (k) => P.recyclers(k));
    this.block(GX0, L, -14.15, GX0 + 0.55, L + 0.88, -12.65);
    this.shadow('floor', GX0 + 0.3, L, -13.4, 1.1, 1.9);

    // Round tables, two chairs each: some of them where they were left, most of them not
    const tables: [number, number, boolean][] = [
      [0.4, -4.7, true], [-3.6, -4.8, false], [3.6, -5.2, false],
      [-1.6, -8.3, true], [2.0, -8.6, false], [5.4, -9.6, true],
      [-3.4, -12.2, false], [0.6, -12.6, true], [4.0, -13.4, false]
    ];
    tables.forEach(([x, z, knocked], i) => this.cafeTable(x, z, knocked, i));
  }

  private cafeTable(x: number, z: number, knocked: boolean, i: number): void {
    if (knocked) {
      // Over on its side: the top's rim and the foot's both on the floor, the column rising toward the bigger top
      const yaw = this.rand() * 6;
      const tilt = HP - 0.22;
      this.kit('floor', x, L + 0.255, z, yaw, (k) => P.bistroTable(k), 0, tilt);
      // the column runs out along -x in the table's frame, turned by its yaw
      const ex = Math.abs(Math.cos(yaw)) * 0.78;
      const ez = Math.abs(Math.sin(yaw)) * 0.78;
      const cx = x - Math.cos(yaw) * 0.39;
      const cz = z + Math.sin(yaw) * 0.39;
      this.block(cx - ex / 2 - 0.3, L, cz - ez / 2 - 0.3, cx + ex / 2 + 0.3, L + 0.85, cz + ez / 2 + 0.3);
      this.shadow('floor', cx, L, cz, 1.5, 1.1, yaw);
      // What was on it
      this.kit('floor', cx + Math.cos(yaw) * -0.9, L, cz + Math.sin(yaw) * 0.9, yaw, (k) => {
        const r = P.dice(i * 91 + 7);
        k.turn('fluid', 0x6a4426, [[0, 0.004], [0.2, 0.004], [0.24, 0.001]], 0.1, 0, 0.12, 18);
        for (let j = 0; j < 9; j++) k.add('satin', 0xf6f3ea, new THREE.CircleGeometry(0.02 + r() * 0.035, 4), (r() - 0.5) * 0.9, 0.008, (r() - 0.5) * 0.9, -HP + (r() - 0.5) * 0.3, 0, r() * 6);
        for (let j = 0; j < 7; j++) k.box('matte', 0xf4f1e8, 0.12, 0.002, 0.12, (r() - 0.5) * 1.4, 0.004 + r() * 0.004, (r() - 0.5) * 1.4, 0, r() * 6, 0, 0);
        k.in(-0.3, 0.036, 0.2, 0, 0.6, HP, () => k.turn('glass', 0, [[0.026, 0], [0.03, 0.006], [0.03, 0.075], [0.024, 0.085]], 0, 0, 0, 10));
      });
    } else {
      this.kit('floor', x, L, z, this.rand() * 6, (k) => P.bistroTable(k));
      this.kit('floor', x, L, z, this.rand() * 6, (k) => P.tableSetting(k, 400 + i * 13));
      this.block(x - 0.42, L, z - 0.42, x + 0.42, L + 0.76, z + 0.42);
      this.shadow('floor', x, L, z, 1.4);
    }
    for (const a of [0.5, 0.5 + Math.PI]) {
      const fallen = knocked || this.rand() < 0.45;
      const r = 0.72 + (fallen ? this.rand() * 0.6 : 0);
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      const ry = -a - HP + (this.rand() - 0.5) * 0.8;
      // Fallen: on its side, the seat's edge and two legs on the floor
      if (fallen) this.kit('floor', px, L + 0.215, pz, ry, (k) => P.bistroChair(k), 0, (this.rand() < 0.5 ? 1 : -1) * HP);
      else this.kit('floor', px, L, pz, ry, (k) => P.bistroChair(k));
      this.shadow('floor', px, L, pz, fallen ? 1.0 : 0.8);
      this.block(px - 0.28, L, pz - 0.28, px + 0.28, L + 0.9, pz + 0.28);
    }
  }

  // ------------------------------------------------------------- reception

  private buildReception(): void {
    const X = 12.6;
    const Z = -7.2;
    this.kit('floor', X, L, Z, 0, (k) => P.receptionDesk(k, 6.2), 0, 0, 2);
    this.block(X - 3.1, L, Z - 0.35, X + 3.1, L + 1.1, Z + 0.35);
    this.shadow('floor', X, L, Z + 0.1, 7.2, 1.7);
    for (let x = X - 2.8; x <= X + 2.9; x += 0.8) this.glow(x, L + 0.98, Z + 0.52, 0xffd9a0, 0.24, 1.3);
    this.kit('floor', X, L + 1.15, Z + 0.19, 0, (k) => P.receptionTop(k));
    for (const [dx, a, b] of [[-1.6, 'cctv', 'queue'], [1.5, 'queue', 'kiosk']] as [number, GPrint, GPrint][]) {
      this.kit('floor', X + dx, L + 0.775, Z - 0.3, 0, (k) => P.receptionPost(k, a, b === 'kiosk' ? 'cctv' : b));
      this.glow(X + dx, L + 1.1, Z - 0.75, 0x9ac0ff, 0.16, 1.4);
    }
    this.feel('screen', X - 1.6, L + 1.06, Z - 0.2, 0.62, 0.2, 0.14);
    this.feel('screen', X + 1.5, L + 1.06, Z - 0.2, 0.62, 0.2, 0.14);
    // The sign hung over it on four rods, lit from inside
    this.kit('floor', X, L + 3.2, Z, 0, (k) => {
      k.box('satin', P.G.navy, 2.9, 0.62, 0.14, 0, 0, 0, 0, 0, 0, 0.02);
      for (const s of [-1, 1]) {
        k.print('reception', 2.72, 0.529, 0, 0, s * 0.0712, 0, s > 0 ? 0 : Math.PI, 0, true);
        k.box('glow', 0xffb060, 2.9, 0.02, 0.15, 0, s * 0.322, 0, 0, 0, 0, 0);
        k.rod('metal', P.G.steel, [s * 1.2, 0.33, 0], [s * 1.2, ROOF - 1.4 - L - 3.2, s * 0.0], 0.006, 6);
        k.cyl('metal', P.G.steel, 0.02, 0.026, 0.05, s * 1.2, 0.35, 0, 0, 0, 0, 10);
      }
    });
    this.glow(X, L + 2.7, Z, 0xffb060, 0.3, 2.4);
    // The leaflet rack knocked flat on its back, its leaflets everywhere
    this.kit('floor', 16.0, L + 0.03, -5.7, 0.8, (k) => P.leafletRack(k), -HP);
    this.block(15.5, L, -6.6, 16.8, L + 0.4, -5.3);
    this.shadow('floor', 16.3, L, -6.1, 1.9, 1.9);
    this.kit('floor', 0, 0, 0, 0, (k) => {
      const r = P.dice(61);
      const names: GPrint[] = ['leafletA', 'leafletB', 'leafletC', 'leafletD'];
      for (let i = 0; i < 30; i++) k.print(names[i % 4], 0.14, 0.2, 16.6 + (r() - 0.5) * 3.2, L + 0.005 + i * 0.0002, -6.3 + (r() - 0.5) * 2.6, -HP, 0, r() * 6);
      for (let i = 0; i < 8; i++) k.print('badge', 0.06, 0.084, 13.6 + (r() - 0.5) * 2, L + 0.005, -6.2 + r() * 0.7, -HP, 0, r() * 6);
    });
    // A chair rolled out into the open
    const ch = officeChair();
    ch.rotation.set(0, 0.8, HP - 0.1);
    ch.position.set(16.0, L + 0.32, -8.5);
    this.parts.floor.add(ch);
    this.block(15.4, L, -9.1, 16.6, L + 0.8, -7.9);
    this.shadow('floor', 16, L, -8.5, 1.2);
    // The rope line along the front of the desk, the end of it knocked down
    const rz = -5.75;
    const xs = [10.0, 11.6, 13.2];
    for (const x of xs) {
      this.kit('floor', x, L, rz, 0, (k) => P.stanchion(k));
      this.shadow('floor', x, L, rz, 0.6);
    }
    this.kit('floor', 0, 0, 0, 0, (k) => {
      for (let i = 0; i < 2; i++) P.rope(k, [xs[i] + 0.04, L + 0.895, rz], [xs[i + 1] - 0.04, L + 0.895, rz], 0.2);
      // The fourth over on the floor, its rope still hooked to the third and trailing
      k.hose('matte', 0x7a1f2a, [[xs[2] + 0.04, L + 0.895, rz], [13.5, L + 0.42, rz + 0.02], [13.75, L + 0.06, rz + 0.1], [14.05, L + 0.03, rz + 0.0], [14.2, L + 0.12, rz + 0.1]], 0.019, 30, 8);
    });
    this.kit('floor', 15.0, L + 0.172, rz + 0.5, -0.47, (k) => P.stanchion(k), 0, HP - 0.02);
    this.block(9.8, L, rz - 0.2, 13.4, L + 1, rz + 0.2);
    // A mat to stand on, the mark in it
    this.kit('floor', X, L, -4.4, 0, (k) => {
      k.box('matte', 0x24272d, 2.6, 0.012, 1.5, 0, 0.006, 0, 0, 0, 0, 0.004);
      k.print('mark', 1.1, 1.1, 0, 0.0126, 0, -HP);
    });
  }

  // ---------------------------------------------------------------- lounge

  private buildLounge(): void {
    const px = TREE.x;
    const pz = TREE.z;
    // The planter island: a ring of stone, earth, and a tree up toward the skylight
    // (straight into the level, not the folded parts: its leaves are one instanced draw)
    const tree = atriumTree(9);
    tree.position.set(px, L, pz);
    this.group.add(tree);
    this.shootables.push(tree.children[0]);
    this.live.treeAt = V(px, L + 4.6, pz);
    this.feel('tree', px, L + 4.7, pz, 2.2, 1.9, 2.2);
    const sway = { uT: { value: 0 }, uGust: { value: 0 } };
    this.live.leaves = sway;
    const leaves = tree.getObjectByName('atriumLeaves') as THREE.InstancedMesh | undefined;
    if (leaves) (leaves.material as THREE.Material).onBeforeCompile = (s) => {
      s.uniforms.uSwayT = sway.uT;
      s.uniforms.uGust = sway.uGust;
      s.vertexShader = 'uniform float uSwayT;\nuniform float uGust;\n' + s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec3 stem = instanceMatrix[3].xyz;
  float ph = stem.x * 2.1 + stem.z * 1.7 + stem.y;
  float am = (0.05 + uGust * 0.3) * position.y / 0.3;
  transformed.x += am * (sin(uSwayT * 1.6 + ph) + 0.5 * sin(uSwayT * 4.3 + ph * 2.3)) * 0.4;
  transformed.z += am * cos(uSwayT * 1.9 + ph * 1.3) * 0.4;`
      );
    };
    // Lights in the planter, up into it; the shadow of the whole thing
    this.kit('floor', px, L, pz, 0, (k) => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        k.in(Math.cos(a) * 1.24, 0.5, Math.sin(a) * 1.24, 0, -a, 0.5, () => {
          k.cyl('satin', P.G.black, 0.055, 0.045, 0.12, 0, 0.03, 0, 0, 0, 0, 12);
          k.add('glow', 0xfff0c8, new THREE.CircleGeometry(0.044, 12), 0, 0.091, 0, -HP);
        });
      }
      k.print('blob', 6.4, 6.4, 0, 0.004, 0, -HP);
    });
    for (let i = 0; i < 4; i++) this.glow(px + Math.cos(i * HP) * 1.3, L + 1.2, pz + Math.sin(i * HP) * 1.3, 0xffe0a0, 0.3, 2.0);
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

    // Sofas round it, one shoved askew, one alight; a rug, a low table with the magazines all over it
    this.sofa(16.75, -4.6, 0.2, 0x35566c);
    this.sofa(20.35, -4.1, -1.2, 0x7a3a32, true);
    this.sofa(20.3, -11.9, Math.PI + 0.25, 0x35566c);
    this.kit('floor', 18.4, L, -3.5, 0.1, (k) => {
      k.box('matte', 0x5a2a20, 3.4, 0.01, 2.4, 0, 0.005, 0, 0, 0, 0, 0);
      k.print('rug', 3.38, 2.38, 0, 0.0108, 0, -HP);
      for (const s of [-1, 1]) for (let i = 0; i < 60; i++) k.box('matte', 0xe0cfa8, 0.05, 0.004, 0.008, s * 1.72, 0.004, -1.17 + i * 0.0396, 0, Math.sin(i * 7) * 0.4, 0, 0);
    });
    const tx = 18.55;
    const tz = -3.75;
    this.kit('floor', tx, L, tz, 0.1, (k) => {
      P.lowTable(k);
      k.print('blob', 1.9, 1.2, 0, 0.0125, 0, -HP);
      const r = P.dice(44);
      for (let i = 0; i < 5; i++) {
        const m: GPrint = i % 2 ? 'magA' : 'magB';
        const x = -0.35 + i * 0.16;
        const z = (r() - 0.5) * 0.24;
        const a = (r() - 0.5) * 1.6;
        k.box('matte', 0xf0eee6, 0.2, 0.006, 0.27, x, 0.45 + i * 0.006, z, 0, a, 0, 0);
        k.print(m, 0.2, 0.27, x, 0.4534 + i * 0.006, z, -HP, 0, a);
      }
      k.in(0.42, 0.48, 0.12, HP, 0.4, 0, () => k.turn('satin', 0xf6f3ea, [[0, 0], [0.022, 0], [0.036, 0.06], [0.033, 0.06], [0.02, 0.006], [0, 0.006]], 0, 0, 0, 14));
      k.turn('fluid', 0x5a3820, [[0, 0.44], [0.13, 0.44], [0.15, 0.439]], 0.36, 0, 0.02, 16);
    });
    this.block(tx - 0.65, L, tz - 0.38, tx + 0.65, L + 0.45, tz + 0.38);
    for (let i = 0; i < 7; i++) this.kit('floor', 17.4 + this.rand() * 2.6, L + 0.014 + i * 0.0004, -3.0 + this.rand() * 1.2, this.rand() * 6, (k) => k.print(i % 2 ? 'magA' : 'magB', 0.2, 0.27, 0, 0, 0, -HP));
    this.sheets('floor', 8, 1.4, 18.9, L + 0.013, -2.9);
    // A floor lamp by the end of a sofa still standing, another over on its side
    this.kit('floor', 15.35, L + 0.19, -4.9, 0.4, (k) => P.floorLamp(k, false), 0, HP - 0.05);
    this.kit('floor', 18.7, L, -12.2, 0, (k) => P.floorLamp(k));
    this.glow(18.7, L + 1.45, -12.2, 0xffd090, 0.55, 2.8);
    this.feel('lamp', 18.7, L + 1.53, -12.2, 0.24, 0.2, 0.24);
    this.block(18.55, L, -12.35, 18.85, L + 1.4, -12.05);

    // Alight: somebody's flare, or a round through a phone
    const fx = 20.35;
    const fz = -4.1;
    const fl = new THREE.PointLight(0xff8a3a, 6, 9, 1.6);
    fl.position.set(fx, L + 1.3, fz);
    this.group.add(fl);
    this.fires.push({ at: V(fx, L + 0.5, fz), size: 0.8, light: fl });
    this.kit('floor', fx, L, fz, 0.3, (k) => k.print('scorch', 3.4, 3.0, 0, 0.0125, 0, -HP));
  }

  private sofa(x: number, z: number, ry: number, colour: number, burnt = false): void {
    this.kit('floor', x, L, z, ry, (k) => P.sofa(k, colour, burnt));
    this.shadow('floor', x, L, z, 2.7, 1.6, ry);
    this.turned(x, z, 1.0, 0.5, ry, L, L + 0.6);
    this.feel('sofa', x, L + 0.5, z, 0.85, 0.42, 0.7);
  }

  // ------------------------------------------------------------------ mess

  private buildMess(): void {
    // Papers everywhere down there: the floor's worth of in-trays
    for (let i = 0; i < 34; i++) {
      const x = GX0 + 1 + this.rand() * (GX1 - GX0 - 2.6);
      const z = -18 + this.rand() * 17;
      this.sheets('floor', 4 + Math.floor(this.rand() * 6), 0.9, x, L + 0.006, z, this.rand() * 6);
    }
    // Bags and briefcases where people dropped them and ran
    for (let i = 0; i < 9; i++) {
      const x = GX0 + 2 + this.rand() * (GX1 - GX0 - 4.4);
      const z = -17 + this.rand() * 14;
      this.place('floor', droppedBag(i % 3, [0x2a2a2c, 0x5a3a24, 0x1f2a3a, 0x6a2a2a][i % 4]), x, L, z, this.rand() * 6);
      this.shadow('floor', x, L, z, 0.7);
    }
    // A toppled planter, its earth across the stone
    const pot = flowerPot('bushy');
    pot.rotation.set(0, 0.6, HP);
    pot.position.set(17.6, L + 0.25, -1.4);
    this.parts.floor.add(pot);
    this.kit('floor', 18.3, L, -1.2, 0, (k) => {
      const r = P.dice(12);
      k.turn('matte', 0x3b2a1e, [[0, 0.03], [0.2, 0.028], [0.5, 0.012], [0.62, 0.002]], 0, 0, 0, 18);
      for (let i = 0; i < 40; i++) k.add('matte', [0x3b2a1e, 0x4a3626, 0x2c1f16][i % 3], new THREE.IcosahedronGeometry(0.012 + r() * 0.03, 0), (r() - 0.5) * 1.8, 0.01, (r() - 0.5) * 1.3, r() * 6, r() * 6, 0);
    });
    // Glass and brass down off the far gallery
    this.kit('floor', 0, L, 0, 0, (k) => {
      const r = P.dice(71);
      for (let i = 0; i < 90; i++) k.add('glass', 0, new THREE.CircleGeometry(0.03 + r() * 0.06, 3), 3 + r() * 12, 0.007 + r() * 0.006, -14.8 + r() * 3, -HP + (r() - 0.5) * 0.2, 0, r() * 6);
      for (let i = 0; i < 70; i++) k.cyl('metal', P.G.brass, 0.0065, 0.0065, 0.04, 6 + r() * 12, 0.007, -13.6 + (r() - 0.5) * 3, HP, 0, r() * 6, 6);
      // Holes along the reception's floor, dust round each
      for (let i = 0; i < 16; i++) k.print('scorch', 0.16, 0.16, 6 + i * 0.42 + r() * 0.2, 0.0045, -11.8 + (r() - 0.5) * 1.1, -HP, 0, r() * 6);
    });
    // And a bin fire by the café, where a flash-bang went off in it
    const fl2 = new THREE.PointLight(0xff8a3a, 3, 6, 1.6);
    fl2.position.set(6.6, L + 1.0, -14.9);
    this.group.add(fl2);
    this.place('floor', trashCan(), 6.6, L, -14.9);
    this.kit('floor', 6.6, L, -14.9, 0, (k) => k.print('scorch', 1.7, 1.7, 0, 0.0045, 0, -HP));
    this.fires.push({ at: V(6.6, L + 0.55, -14.9), size: 0.45, light: fl2 });
    // A wet floor sign knocked flat
    this.kit('floor', 2.6, L, -2.6, 0.4, (k) => {
      for (const s of [0, 1]) k.in(0, 0.012 + s * 0.022, 0, 0, s * 0.05, 0, () => {
        k.box('satin', 0xf2c414, 0.3, 0.014, 0.62, 0, 0, 0, 0, 0, 0, 0.004);
        if (s) k.print('wet', 0.28, 0.56, 0, 0.0078, 0.01, -HP);
      });
      k.box('satin', P.G.black, 0.1, 0.016, 0.04, 0, 0.035, -0.29);
    });
    // The wayfinder by the arcade
    this.kit('floor', 7.2, L, -2.4, 0, (k) => P.totem(k));
    this.block(6.84, L, -2.62, 7.56, L + 1.98, -2.18);
    this.shadow('floor', 7.2, L, -2.4, 1.6, 1.2);
    this.glow(7.2, L + 1.2, -3.0, 0xff2a20, 0.35, 2.2);
    this.feel('screen', 7.2, L + 1.2, -2.4, 0.32, 0.5, 0.16);
    // Barriers somebody tried to make: two sofas' worth of chairs, a planter, a trolley of parcels
    this.kit('floor', 9.2, L, -12.3, 0.5, (k) => {
      // The post trolley: a wire cage on castors, over on its side, the parcels out of it
      k.in(0, 0.3, 0, 0, 0, HP, () => {
        for (const s of [-1, 1]) for (const e of [-1, 1]) {
          k.rod('metal', P.G.steel, [s * 0.28, 0, e * 0.42], [s * 0.28, 1.1, e * 0.42], 0.011, 7);
          k.cyl('satin', P.G.rubber, 0.045, 0.045, 0.024, s * 0.26, -0.05, e * 0.4, 0, 0, HP, 12);
        }
        for (const y of [0.05, 0.4, 0.75, 1.1]) {
          for (const s of [-1, 1]) {
            k.rod('metal', P.G.steel, [s * 0.28, y, -0.42], [s * 0.28, y, 0.42], 0.007, 6);
            k.rod('metal', P.G.steel, [-0.28, y, s * 0.42], [0.28, y, s * 0.42], 0.007, 6);
          }
        }
        for (let i = 0; i < 9; i++) k.rod('metal', 0x9aa1a7, [-0.28, 0.05, -0.38 + i * 0.095], [-0.28, 1.1, -0.38 + i * 0.095], 0.003, 4);
      });
      const r = P.dice(19);
      for (let i = 0; i < 8; i++) {
        const w = 0.2 + r() * 0.22;
        const h = 0.12 + r() * 0.16;
        k.in(-0.7 - r() * 1.1, h / 2, (r() - 0.5) * 1.5, 0, r() * 6, 0, () => {
          k.box('matte', [0xb88a56, 0xa87a48, 0xc49a66][i % 3], w, h, w * 0.8, 0, 0, 0, 0, 0, 0, 0);
          k.box('matte', 0xd8c49a, 0.045, 0.002, w * 0.8, 0, h / 2 + 0.001, 0, 0, 0, 0, 0);
          k.print('badge', 0.09, 0.07, w * 0.2, h / 2 + 0.0016, 0, -HP);
        });
      }
      k.print('blob', 1.9, 1.5, -0.4, 0.004, 0, -HP);
    });
    this.block(8.2, L, -12.9, 9.7, L + 0.6, -11.8);
  }

  // ----------------------------------------------------------- the ring lights

  /** Two big ring lights on cables from the trusses, level with the gallery: one of them comes down. */
  private buildRings(): void {
    const R = 1.25;
    const y = 2.6;
    const up = ROOF - 1.4 - y;
    this.kit('far', 4.2, y, -7.8, 0, (k) => P.ringLight(k, R, up));
    this.live.ring2At = V(4.2, y, -7.8);
    const ring = new THREE.Group();
    ring.position.set(14.2, y + up, -7.8);
    const g = this.kit(ring, 0, -up, 0, 0, (k) => P.ringLight(k, R, up, 'ring'));
    const cables = new THREE.Group();
    cables.position.copy(ring.position);
    this.kit(cables, 0, -up, 0, 0, (k) => P.ringLight(k, R, up, 'cables'));
    const lit = new THREE.MeshBasicMaterial({ color: 0xfff4dc, toneMapped: false });
    for (const m of g.children as THREE.Mesh[]) if ((m.material as THREE.Material).userData.kit === 'glow') m.material = lit;
    this.group.add(ring);
    this.loose(ring);
    this.group.add(cables);
    this.loose(cables);
    this.live.ring = ring;
    this.live.ringBody = g;
    this.live.ringCables = cables;
    this.live.ringGlow = lit;
    this.live.ringR = R;
    this.live.ringDrop = up;
    for (const x of [4.2, 14.2]) this.feel('ring', x, y, -7.8, R + 0.1, 0.12, R + 0.1);
  }

  // ------------------------------------------------------------------ lights

  private buildLights(): void {
    const g = this.group;
    // Daylight down through the skylight; a grey morning
    g.add(new THREE.HemisphereLight(0xdde6ee, 0x5a5046, 1.05));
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
    for (const x of [-3, 5, 13, 21]) lamp(x, 2.9, 0.2, 4.4, 9);
    // The stairwell landing, cold and bright
    lamp(0, 2.3, 3.6, 4, 6, 0xeef4ff);
    // On the man at the rail, from behind: he's what the door frames
    lamp(0.2, 2.6, 1.0, 4, 5);
    // The stairs door at the end
    lamp(22.4, 2.8, 0.2, 4.4, 7);
    // High in the atrium: the upper walls and the far side
    for (const x of [2, 12, 21]) lamp(x, 6.5, -7.6, 8, 20, 0xf0f2f6);
    // The atrium floor
    for (const x of [0, 9, 18]) for (const z of [-5, -13]) lamp(x, L + 4, z, 6, 14, 0xf2f4f8);
    // The far gallery
    for (const x of [2, 12, 21]) lamp(x, 2.9, -17, 4, 10);
    // Alarm beacons: a red lamp each, on the columns and the walls
    const beacons: [number, number, number][] = [[2.6, L + 3.6, RAIL_Z - 0.05], [19.8, L + 3.6, RAIL_Z - 0.05], [GX0 + 0.15, 0.6, -13.0], [GX1 - 0.15, 1.6, -7], [8.5, GH + 0.2, FAR_GAL + 0.5]];
    beacons.forEach(([x, y, z], i) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0x400404 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.15, 14), mat);
      cap.position.set(x, y, z);
      g.add(cap);
      this.kit(y > L + 5 ? 'far' : 'walk', x, y, z, 0, (k) => {
        k.cyl('satin', P.G.black, 0.115, 0.125, 0.05, 0, -0.1, 0, 0, 0, 0, 16);
        k.cyl('glass', 0, 0.085, 0.1, 0.17, 0, 0, 0, 0, 0, 0, 16, true);
        k.cyl('satin', P.G.black, 0.06, 0.09, 0.02, 0, 0.09, 0, 0, 0, 0, 16);
        for (let j = 0; j < 4; j++) k.rod('metal', P.G.gun, [Math.cos(j * HP) * 0.112, -0.08, Math.sin(j * HP) * 0.112], [Math.cos(j * HP) * 0.07, 0.1, Math.sin(j * HP) * 0.07], 0.004, 5);
      });
      const l = new THREE.PointLight(0xff1a10, 0, 9, 1.6);
      l.position.set(x, y, z);
      g.add(l);
      this.strobes.push({ light: l, mat, phase: i * 0.37 });
    });
  }
}

/** Several pieces of the same make as one. */
function joined(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(list[0].attributes)) {
    const size = list[0].attributes[name].itemSize;
    const all = new Float32Array(list.reduce((s, g) => s + g.attributes[name].count * size, 0));
    let at = 0;
    for (const g of list) {
      all.set(g.attributes[name].array as Float32Array, at);
      at += g.attributes[name].count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  return out;
}

/** Cloth: it stirs, more the further down it hangs; and the one that's caught goes from the foot up, an edge of fire eating into it. */
function bannerMaterial(k: GK, u: GalleryLive['banners']['uniforms']): THREE.Material {
  const map = (k.finish('label') as THREE.MeshLambertMaterial).map;
  const m = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = u.uT;
    s.uniforms.uBurn = u.uBurn;
    s.uniforms.uWho = u.uWho;
    s.vertexShader = 'attribute vec3 sway;\nuniform float uT;\nvarying vec3 vSway;\n' + s.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
  vSway = sway;
  float w1 = sin(uT * 1.1 + sway.z * 2.0 - sway.x * 3.2 + sway.y * 1.6);
  float w2 = sin(uT * 2.3 + sway.z * 5.0 - sway.x * 7.0 - sway.y * 3.0);
  transformed += normal * sway.x * (0.1 * w1 + 0.035 * w2 + 0.05);`
    );
    s.fragmentShader = 'uniform float uT;\nuniform float uBurn;\nuniform float uWho;\nvarying vec3 vSway;\nfloat bn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(12.9, 78.2)), dot(i + vec2(1, 0), vec2(12.9, 78.2)), dot(i + vec2(0, 1), vec2(12.9, 78.2)), dot(i + 1.0, vec2(12.9, 78.2)))) * 43758.5); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }\n' + s.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
  // Folds, darker where it turns away
  diffuseColor.rgb *= 0.9 + 0.12 * sin(vSway.y * 9.0 + sin(uT * 1.1 - vSway.x * 3.2) * 1.2);
  float edge = 9.0;
  if (uBurn > 0.0 && abs(vSway.z - uWho) < 0.5) {
    float up = 1.0 - vSway.x + 0.16 * bn(vec2(vSway.y * 5.0, uT * 0.25)) + 0.09 * bn(vec2(vSway.y * 17.0, vSway.x * 9.0));
    edge = up - uBurn * 1.3;
    if (edge < 0.0) discard;
    diffuseColor.rgb *= smoothstep(0.0, 0.16, edge);
  }`
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vec3(3.2, 0.9, 0.12) * smoothstep(0.035, 0.0, edge) + vec3(0.9, 0.16, 0.02) * smoothstep(0.1, 0.02, edge) * (0.6 + 0.4 * bn(vec2(vSway.y * 20.0, uT * 6.0)));`);
  };
  return m;
}
