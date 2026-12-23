import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Controls } from '../core/Controls';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { PanicArms } from '../entities/PanicArms';
import { FirstPersonArms, HAND, grip, mixShape } from '../entities/RaviVisual';
import { DropKickLegs } from '../entities/DropKickLegs';
import { ParticleManager } from '../fx/ParticleManager';
import { airliner, exhaustTrail, type Aircraft } from '../environment/Level19Sky';
import * as Cabin from '../environment/Level19Cabin';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { smooth, wrapAngle } from './cutscene';

/**
 * Level19PlaneEvent — part way down the fall, an airliner comes out of the
 * haze dead at him. No getting out of its way: his eyes are stuck on it as
 * it comes, bigger and bigger, his hands up, and he comes down through the
 * windscreen — onto the captain, who doesn't get up again. The co-pilot's
 * torn out of his seat and up into the hole he came in by, and jammed there
 * at the waist on its top edge — his legs in here kicking, the rest of him
 * folded back out over the roof — till the air tears him out of it,
 * screaming; with nobody flying it the nose goes down, and Ravi's thrown back
 * out of the flight deck. Then he's on his feet, and it's a run down the
 * aisle of a full plane diving for the sea — everyone screaming, the masks
 * down, papers everywhere on the wind howling in at the front, the alarm,
 * the whole thing shaking — to the doors at the back. One of them open (E), it's torn off
 * into the slipstream, and he goes out after it, back into the fall.
 *
 * The cabin is its own little world (its scene, colliders and a player of
 * its own on foot), in the airliner's own frame: nose −Z, its middle at the
 * origin, the floor at FLOOR. The airliner itself flies on out in the sky;
 * the world is drawn from where the camera would be in it (its matrix ×
 * the cabin camera's), then the cabin over that with the depth cleared —
 * its walls are a shell with the windows cut out, so the sky goes by
 * through them, the wing out there under them.
 *
 * The scene owns the fall's clock and stops it for all of this. It calls
 * `start`, then `update` each frame (it says when it's done: he's out), and
 * draws with `worldCamera` / `renderCabin`. `after` keeps the airliner going
 * on its way once he's out of it.
 */

type Stage = 'idle' | 'come' | 'smash' | 'run' | 'door' | 'exit' | 'leap' | 'out';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The cabin, in the airliner's frame. */
const FLOOR = -0.95;
const SHELL_R = 1.9;
const Z_TAIL = 10.6;
const Z_NOSE = -17.8;
const LENGTH = 38;
const ROW0 = -11.8;
const PITCH = 0.86;
const ROWS = 23;
const ROW_LAST = ROW0 + (ROWS - 1) * PITCH;
const SEAT_X = [0.66, 1.1, 1.54];
/** How far below the floor they stand for their soles to be on it, sat down. */
const SOLES = 0.036;
const DOOR_Z0 = 8.45;
const DOOR_Z1 = 9.35;
const DOOR_ZC = (DOOR_Z0 + DOOR_Z1) / 2;
/**
 * How long he sees it coming; and the two speeds that bring them together:
 * his fall (straight down: he doesn't stop falling for it) and its flight
 * (level, at him). He comes down on top of it, onto the glass.
 */
const COME = 4.6;
const CLOSING = 45;
const DROP = 35;
/** Its speed through the air once he's aboard. */
const AIRSPEED = 80;
const SMASH = 4.75;
/** The co-pilot out of his seat (into the smash); folded over the top of the hole, half in and half out; torn free. */
const SUCK = 0.55;
const RIP = 1.85;
/** The one way out: the door on his right as he runs aft (the cabin's −x side). */
const DOOR_SIDE = -1;
/** Where the pilots sit: the captain on the left, the co-pilot on the right. */
const CAPTAIN = V(-0.55, FLOOR, -15.95);
const COPILOT = V(0.55, FLOOR, -15.95);
/** How far the nose goes down with nobody flying it (radians), aboard and once he's out. */
const DIVE = -0.2;
const DIVE_OUT = -0.6;
const PAPERS = 190;
const TROUSERS = [0x2f4a7a, 0x23262d, 0x8a7a5c, 0x54585f, 0x1d2d4a, 0x6a5240, 0x3f4a3a, 0x9a9488];
/**
 * The dropkick: back across the aisle for a run at the door, two strides, off
 * the floor — both boots into it at IMPACT — and down flat on his back; up
 * again by GET_UP. Then it's his to walk out of the hole, and LEAP is the
 * going out of it (the fall's own view by its end).
 */
const IMPACT = 0.82;
const GET_UP = 2.75;
const LEAP = 0.85;
/** The door's inside face, out from the middle of the cabin; how high his boots go into it. */
const DOOR_IN = 1.74;
const KICK_AT_Y = FLOOR + 0.95;
/** The legs at the moment they land: swung up from the camera's forward, and how far in front of his eyes the soles are then. */
const KICK_SWING = 0.34;

/** The cabin wall's inside radius at z (the airliner's own lathe, a little in). */
function shellR(z: number): number {
  const u = (-z + LENGTH / 2) / LENGTH;
  let r = SHELL_R;
  if (u > 0.9) r = SHELL_R * Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.9) / 0.1, 2.2)));
  return Math.max(0.05, r);
}

/**
 * The cabin wall: off-white panels, darker low down, seams between the
 * windows — and the holes: a window each row each side, the doors at the
 * back, the cockpit's side windows and its windscreen, smashed through.
 * Painted per texel over the wall's own (around, along) coordinates; the
 * holes are alpha, cut out with alphaTest.
 */
function shellTexture(): THREE.Texture {
  const W = 512;
  const H = 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const d = img.data;
  const rr = (a: number, b: number): number => Math.max(a, b);
  for (let j = 0; j < H; j++) {
    // (canvas rows run top-down; the texture's v bottom-up: row 0 is v = 1, the nose end)
    const v = 1 - (j + 0.5) / H;
    const z = Z_TAIL + v * (Z_NOSE - Z_TAIL);
    const r = shellR(z);
    for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W) * Math.PI * 2;
      const x = r * Math.sin(phi);
      const y = r * Math.cos(phi);
      let hole = false;
      let rim = 0;
      // The windows: a rounded one per row each side, at a seated eye's height
      if (z > ROW0 - 0.6 && z < ROW_LAST + 0.5 && Math.abs(x) > 1.2) {
        const zc = ROW0 + Math.round((z - ROW0) / PITCH) * PITCH;
        const dz = Math.abs(z - zc) / 0.15;
        const dy = Math.abs(y - 0.22) / 0.21;
        const sq = Math.pow(dz, 4) + Math.pow(dy, 4);
        if (sq < 1) hole = true;
        else if (sq < 2.4) rim = 1;
      }
      // The doors at the back, both sides
      if (z > DOOR_Z0 + 0.04 && z < DOOR_Z1 - 0.04 && y > FLOOR + 0.02 && y < 0.98 && x * DOOR_SIDE > 0.9) hole = true;
      else if (z > DOOR_Z0 - 0.06 && z < DOOR_Z1 + 0.06 && y > FLOOR && y < 1.11 && x * DOOR_SIDE > 0.9) rim = 2;
      // The cockpit's side windows
      if (z > -16.9 && z < -15.6 && y > 0.25 && y < 0.85 && Math.abs(x) > 0.75) hole = true;
      // The windscreen: smashed, its edges jagged
      if (z < -16.75 && y > 0.25 + 0.06 * Math.sin(i * 0.9) && Math.abs(x) < 0.95 + 0.05 * Math.sin(j * 1.3)) hole = true;
      const k = (j * W + i) * 4;
      // The wall: off-white, the sidewall low down a warm grey, a seam every row
      let col = y < -0.3 ? [178, 174, 166] : y > 1.35 ? [236, 234, 228] : [222, 219, 211];
      const seam = z > ROW0 - 0.6 && z < ROW_LAST + 0.5 && Math.abs(((z - ROW0 + PITCH / 2) % PITCH + PITCH) % PITCH) < 0.015;
      if (seam) col = [150, 147, 140];
      if (rim === 1) col = [238, 236, 232];
      if (rim === 2) col = [120, 120, 118];
      d[k] = col[0];
      d[k + 1] = col[1];
      d[k + 2] = col[2];
      d[k + 3] = hole ? 0 : 255;
    }
  }
  void rr;
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface Door {
  g: THREE.Group;
  side: 1 | -1;
  /** Blown off: its flight, in the cabin's frame. */
  v: THREE.Vector3;
  spin: THREE.Vector3;
  gone: boolean;
}

interface Key {
  t: number;
  p: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
}

export class PlaneEvent {
  readonly cabin = new THREE.Scene();
  readonly plane: Aircraft;
  readonly walker: FPSPlayer;
  stage: Stage = 'idle';
  /** How hard the wind's going, for the scene's wind loop (0..1). */
  windK = 0.4;
  private t = 0;
  private T = 0;
  private colliders: Collider[] = [];
  private eye = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private heading = new THREE.Vector3();
  private sound: { setThrust(k: number): void; setDistance(m: number): void; stop(): void } | null = null;
  private klaxon: { set(k: number): void; stop(): void } | null = null;
  private people: { e: Enemy; next: number; pilot: boolean }[] = [];
  private masks: THREE.InstancedMesh;
  private maskAt: THREE.Vector3[] = [];
  private doors: Door[] = [];
  private door: Door | null = null;
  private particles: ParticleManager;
  private armsScene = new THREE.Scene();
  private armsCam = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.02, 10);
  private panic: PanicArms;
  private prompt: HTMLElement;
  private strobe!: THREE.MeshBasicMaterial;
  private shake = 0;
  private afterT = 0;
  private lines: { at: number; who: string; text: string; pitch: number; done?: boolean }[] = [];
  private smashKeys: Key[] = [];
  private doorKeys: Key[] = [];
  /** Where he goes in: just over the middle of the windscreen (the airliner's frame). */
  private screenPt = new THREE.Vector3();
  /** The windscreen's outward normal (forward and up), in the cabin's frame. */
  private screenN = new THREE.Vector3(0, 0.5, -0.87);
  /** A point on the outside of the windscreen's frame: he's held out past it. */
  private skinAt = new THREE.Vector3();
  /** The two up front: the captain (he lands on him) and the co-pilot (the hole has him). */
  private captain!: Enemy;
  private copilot!: Enemy;
  private copScream: { set(distance: number): void; stop(): void } | null = null;
  /** The co-pilot's last seconds: a little physics world of his own (the cabin's frame), and where he's got to. */
  private phys = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
  private cop: 'seat' | 'suck' | 'caught' | 'ripped' | 'gone' = 'seat';
  private copT = 0;
  private ripT = 0;
  /** His middle, jammed on the top edge of the hole. */
  private hooks: { c: CANNON.Constraint; anchor: CANNON.Body; to: THREE.Vector3 }[] = [];
  /** The captain: dead under him from the moment he lands (−1 not yet), and over the yoke once the nose goes. */
  private capDead = -1;
  /** His legs, for the door. */
  private dropLegs!: DropKickLegs;
  /** Where his soles are, from his eyes, as they land (measured off the legs as drawn). */
  private kickReach = 0.86;
  private kickDrop = 0.25;
  private leapKeys: Key[] = [];
  /** Where Ravi's eyes are on him. */
  private copLook = new THREE.Vector3();
  /** Out of it: where his eyes were last frame (it draws away from him gradually, not all at once). */
  private lastCam = new THREE.Vector3();
  private gripL!: ReturnType<typeof grip>;
  private gripR!: ReturnType<typeof grip>;
  /** Nobody flying it: how far into the dive. */
  private diveT = -1;
  private pitchNow = 0;
  /** The papers on the wind through the cabin. */
  private papers!: THREE.InstancedMesh;
  private paper: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3 }[] = [];
  private lights!: THREE.MeshBasicMaterial;
  private vault!: THREE.MeshStandardMaterial;
  private runPhase = 0;
  private runK = 0;
  private joltT = 1;
  /** The baked passengers (everyone but the few who move), in chunks down the cabin. */
  private crowd: THREE.InstancedMesh[] = [];
  /** His hands for the door, off the cabin camera. */
  private handsRoot = new THREE.Group();
  private hands: Record<'l' | 'r', THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private doorArms!: FirstPersonArms;
  private beats = new Set<string>();
  private static readonly _m = new THREE.Matrix4();
  private static readonly _s = new THREE.Vector3();
  private static readonly _a = new THREE.Vector3();

  constructor(
    private ctx: GameContext,
    private world: THREE.Scene,
    private say: (who: string, text: string, pitch: number, seconds?: number) => void
  ) {
    const { input, audio, bus } = ctx;
    this.plane = airliner(0);
    for (const ex of this.plane.exhausts) {
      const tr = exhaustTrail(260, 1.5);
      tr.position.copy(ex);
      this.plane.group.add(tr);
    }
    // Its windscreen: where he goes in, just off the glass
    const ck = this.plane.cockpit!;
    this.screenPt.copy(ck.screenAt).addScaledVector(ck.screenN, 0.06);
    this.screenN.copy(ck.screenN).normalize();
    this.skinAt.copy(this.screenPt).addScaledVector(this.screenN, 0.16);
    this.plane.group.rotation.order = 'YXZ';
    this.plane.group.visible = false;
    world.add(this.plane.group);

    // ---- the cabin
    const sc = this.cabin;
    sc.add(new THREE.HemisphereLight(0xfff6ea, 0x77726a, 1.5));
    const key = new THREE.DirectionalLight(0xfff1dc, 1.4);
    key.position.set(0.6, 1, -0.4);
    sc.add(key);
    this.build();
    this.particles = new ParticleManager(sc, {});
    // The co-pilot's world: just the floor (he's going up, not into anything)
    this.phys.solver = Object.assign(new CANNON.GSSolver(), { iterations: 20 });
    const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    floor.position.set(0, FLOOR, 0);
    this.phys.addBody(floor);

    // His own two feet in it
    this.walker = new FPSPlayer(V(0, FLOOR, -13.3), Math.PI, input, audio, bus);
    this.walker.cinematic = true;
    this.walker.camera.near = 0.04;
    this.walker.camera.updateProjectionMatrix();
    sc.add(this.walker.camera);
    // His hands, for the door: up off the cabin camera (wrist at the anchor, fingers its −Z, palm its −Y)
    this.walker.camera.add(this.handsRoot);
    this.handsRoot.add(this.hands.l, this.hands.r);
    this.gripR = grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [0.25, -0.2, 1], HAND.open);
    this.gripL = grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [-0.25, -0.2, 1], HAND.open);
    this.doorArms = new FirstPersonArms(this.handsRoot, this.walker.camera).set('r', this.hands.r, this.gripR).set('l', this.hands.l, this.gripL);
    this.handsRoot.visible = false;
    this.dropLegs = new DropKickLegs(this.walker.camera);

    // His hands up in front of his face as it comes
    this.armsScene.add(new THREE.HemisphereLight(0xc4dcf2, 0x2a4a66, 1.4));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(0.3, 1, 0.4);
    this.armsScene.add(sun);
    this.armsScene.add(this.armsCam);
    this.panic = new PanicArms(this.armsCam);

    // The masks, down out of the ceiling over every row, swinging
    // (a yellow cup with its strap, the bag under it, on a clear tube)
    const cup = new THREE.CylinderGeometry(0.036, 0.058, 0.075, 14, 1, true);
    const maskGeo = Cabin.merge([
      Cabin.piece(cup, 0xf2c418, 0, -0.42, 0),
      Cabin.piece(new THREE.CircleGeometry(0.036, 14), 0xe0b010, 0, -0.383, 0, -Math.PI / 2),
      Cabin.piece(new THREE.TorusGeometry(0.058, 0.006, 6, 16), 0xf7d64a, 0, -0.458, 0, Math.PI / 2),
      Cabin.piece(new THREE.TorusGeometry(0.075, 0.0022, 4, 16, Math.PI), 0xf4f4ee, 0, -0.44, 0.01, 2.5),
      Cabin.piece(new THREE.SphereGeometry(0.03, 10, 8).scale(1, 1.7, 0.28), 0xcfd8dc, 0.034, -0.35, 0, 0, 0, 0.25),
      Cabin.piece(new THREE.CylinderGeometry(0.0045, 0.0045, 0.385, 5), 0xdde4e8, 0, -0.1925, 0)
    ]);
    this.masks = new THREE.InstancedMesh(maskGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }), ROWS * 6);
    let mi = 0;
    for (let r = 0; r < ROWS; r++) {
      for (const x of [-1.32, -1.2, -1.08, 1.08, 1.2, 1.32]) {
        this.maskAt.push(V(x, 0.965, ROW0 + r * PITCH - 0.2));
        mi++;
      }
    }
    this.masks.count = mi;
    this.masks.frustumCulled = false;
    sc.add(this.masks);

    this.prompt = document.createElement('div');
    this.prompt.style.cssText =
      'position:absolute;left:50%;top:62%;transform:translate(-50%,-50%);padding:8px 16px;background:rgba(0,0,0,0.55);color:#fff;font:600 15px/1.2 monospace;letter-spacing:2px;border:1px solid rgba(255,255,255,0.4);border-radius:4px;opacity:0;transition:opacity .15s;pointer-events:none;z-index:30';
    ctx.uiRoot.appendChild(this.prompt);
  }

  // ------------------------------------------------------------- building

  private box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = this.cabin): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /** One geometry in many places. */
  private many(geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Matrix4[]): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(geo, mat, at.length);
    at.forEach((m, i) => im.setMatrixAt(i, m));
    im.frustumCulled = false;
    this.cabin.add(im);
    return im;
  }

  private solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.colliders.push({ box: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)) });
  }

  private build(): void {
    const sc = this.cabin;
    // The wall: the airliner's own lathe, a little in, the holes cut in it
    const prof: THREE.Vector2[] = [];
    const N = 80;
    for (let i = 0; i <= N; i++) {
      const z = Z_TAIL + (i / N) * (Z_NOSE - Z_TAIL);
      // (Lathe heights run up; turned over (−X) they're −z)
      prof.push(new THREE.Vector2(shellR(z), -z));
    }
    const shellGeo = new THREE.LatheGeometry(prof, 72);
    shellGeo.rotateX(-Math.PI / 2);
    const shell = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({ map: shellTexture(), side: THREE.BackSide, alphaTest: 0.5, roughness: 0.8 }));
    sc.add(shell);
    // Front: the nose bulkhead behind the panel; back: the rear bulkhead
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.7 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xd9d5cc, roughness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xa9adb3, roughness: 0.35, metalness: 0.6 });
    // (only up to the bottom of the windscreen: over that it's a hole, and the sky)
    const noseR = shellR(Z_NOSE) + 0.02;
    const low = Math.asin(0.2 / noseR);
    const nose = new THREE.Mesh(new THREE.CircleGeometry(noseR, 32, Math.PI - low, Math.PI + low * 2), new THREE.MeshStandardMaterial({ color: 0x484d55, roughness: 0.75 }));
    nose.position.set(0, 0, Z_NOSE);
    sc.add(nose);
    this.box(4, 3.2, 0.1, 0, 0.4, Z_TAIL - 0.05, cream);

    // The floor: a blue carpet, the patterned runner down the aisle
    const deep = Z_TAIL - Z_NOSE;
    const pile = Cabin.carpetTexture(false);
    pile.repeat.set(5, deep / 0.75);
    this.box(3.8, 0.1, deep, 0, FLOOR - 0.05, (Z_TAIL + Z_NOSE) / 2, new THREE.MeshStandardMaterial({ map: pile, roughness: 0.97 }));
    const runner = Cabin.carpetTexture(true);
    const aisleLen = ROW_LAST - ROW0 + 1.4;
    runner.repeat.set(1, aisleLen / 0.62);
    this.box(0.62, 0.012, aisleLen, 0, FLOOR + 0.006, (ROW0 + ROW_LAST) / 2, new THREE.MeshStandardMaterial({ map: runner, roughness: 0.95 }));

    // ---- the seats: three a side, every row (instanced: the cloth, everything hard on them, the
    // lit screens in their backs; the frames and armrests by the three)
    const at: THREE.Matrix4[] = [];
    const threes: THREE.Matrix4[] = [];
    const bags: THREE.Matrix4[] = [];
    for (let r = 0; r < ROWS; r++) {
      const z = ROW0 + r * PITCH;
      for (const s of [-1, 1]) {
        for (const x of SEAT_X) at.push(new THREE.Matrix4().makeTranslation(s * x, FLOOR, z));
        threes.push(new THREE.Matrix4().makeTranslation(s * SEAT_X[1], FLOOR, z));
        // (their bags, pushed in under the seat in front)
        for (const x of [0.91, 1.29]) {
          if (Math.random() > 0.55) continue;
          const k = 0.85 + Math.random() * 0.25;
          bags.push(new THREE.Matrix4().makeRotationY((Math.random() - 0.5) * 0.3).scale(V(k, k, k)).setPosition(s * x, FLOOR, z + 0.02));
        }
      }
    }
    this.many(Cabin.seatCloth(), new THREE.MeshStandardMaterial({ vertexColors: true, map: Cabin.clothTexture(), roughness: 0.92 }), at);
    this.many(Cabin.seatHard(), Cabin.hardMat(0.6), at);
    this.many(Cabin.rowFrame(SEAT_X[1] - SEAT_X[0]), Cabin.hardMat(0.42, 0.25), threes);
    const scr = Cabin.seatScreenMatrix();
    this.many(new THREE.PlaneGeometry(0.235, 0.135), new THREE.MeshBasicMaterial({ map: Cabin.screenTexture() }), at.map((m) => m.clone().multiply(scr)));
    const bagTint = new THREE.Color();
    const bagMesh = this.many(Cabin.cabinBag(), Cabin.hardMat(0.85), bags);
    bags.forEach((_, i) => bagMesh.setColorAt(i, bagTint.setHex([0x2b2f38, 0x6b2f2a, 0x3d5a4a, 0x8a6a45, 0x35507d, 0x1b1b1d, 0x9a9da2][Math.floor(Math.random() * 7)])));
    // In the way: the seat blocks either side of the aisle
    for (const s of [-1, 1]) {
      const [a, b] = s > 0 ? [0.4, 1.9] : [-1.9, -0.4];
      this.solid(a, FLOOR - 0.1, ROW0 - 0.35, b, 1.0, ROW_LAST + 0.4);
    }

    // ---- the overhead bins, what's under them, the vault over the aisle and the light up in its coves
    const mid = (ROW0 + ROW_LAST) / 2;
    const BINS = 11;
    const binLen = (ROWS * PITCH + 0.1) / BINS;
    const binAt: THREE.Matrix4[] = [];
    for (let i = 0; i < BINS; i++) {
      for (const s of [-1, 1]) binAt.push(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI).setPosition(0, 0, mid + (i - (BINS - 1) / 2) * binLen));
    }
    this.many(Cabin.binSegment(binLen), Cabin.hardMat(0.5), binAt);
    const rowAt: THREE.Matrix4[] = [];
    for (let r = 0; r < ROWS; r++) rowAt.push(new THREE.Matrix4().makeTranslation(0, 0, ROW0 + r * PITCH));
    const beltSign = new THREE.MeshBasicMaterial({ map: Cabin.beltSignTexture() });
    for (const s of [-1, 1]) {
      this.many(Cabin.servicePanel(s), Cabin.hardMat(0.55), rowAt);
      this.many(Cabin.serviceLights(s), new THREE.MeshBasicMaterial({ vertexColors: true }), rowAt);
      // (over each row, tipped back to be read from the seats)
      const sign = new THREE.PlaneGeometry(0.2, 0.05).rotateY(Math.PI).rotateX(0.5).translate(s * 1.2, 0.935, 0.12);
      this.many(sign, beltSign, rowAt);
    }
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff6e2 });
    this.lights = lightMat;
    for (const s of [-1, 1]) this.box(0.05, 0.03, ROW_LAST - ROW0 + 1.2, s * 0.97, 1.52, mid, lightMat);
    const vaultLen = 24;
    const vault = Cabin.ceilingPanel(SHELL_R - 0.03, 0.93, vaultLen);
    vault.map.repeat.set(1, vaultLen / PITCH);
    this.vault = new THREE.MeshStandardMaterial({ map: vault.map, emissiveMap: vault.map, emissive: 0xfff0dc, emissiveIntensity: 0.55, roughness: 0.8, side: THREE.BackSide });
    const vaultMesh = new THREE.Mesh(vault.geo, this.vault);
    vaultMesh.position.z = -14.4 + vaultLen / 2;
    sc.add(vaultMesh);

    // ---- the windows: a moulded surround on every one, the blinds down to wherever each was left
    const wy = 0.22;
    const tilt = Math.asin(wy / SHELL_R);
    const winAt: THREE.Matrix4[] = [];
    const blindAt: THREE.Matrix4[] = [];
    for (let r = 0; r < ROWS; r++) {
      for (const s of [-1, 1]) {
        const wq = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), s * tilt).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), (-s * Math.PI) / 2));
        const n = V(0, 0, 1).applyQuaternion(wq);
        const p = V(s * Math.cos(tilt) * SHELL_R, wy, ROW0 + r * PITCH).addScaledVector(n, 0.024);
        winAt.push(new THREE.Matrix4().compose(p, wq, V(1, 1, 1)));
        const down = Math.random() < 0.55 ? 0.08 : Math.random() < 0.6 ? 0.25 + Math.random() * 0.35 : 1;
        const up = V(0, 1, 0).applyQuaternion(wq);
        blindAt.push(new THREE.Matrix4().compose(p.clone().addScaledVector(n, -0.012).addScaledVector(up, 0.186 * (1 - down)), wq, V(1, down, 1)));
      }
    }
    this.many(Cabin.windowSurround(), Cabin.hardMat(0.55), winAt);
    this.many(Cabin.windowBlind(), Cabin.hardMat(0.7), blindAt);
    // The emergency strip down the floor, and the red strobe over the doors
    this.strobe = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    for (const s of [-1, 1]) this.box(0.03, 0.01, ROW_LAST - ROW0 + 1.4, s * 0.33, FLOOR + 0.008, (ROW0 + ROW_LAST) / 2, new THREE.MeshBasicMaterial({ color: 0xffd27a }));

    // ---- the galleys: front (by the cockpit door) and back (across the rear bulkhead)
    for (const s of [-1, 1]) {
      this.box(1.0, 1.9, 0.9, s * 1.35, FLOOR + 0.95, -14.05, cream);
      this.solid(s > 0 ? 0.85 : -2, FLOOR, -14.5, s > 0 ? 2 : -0.85, 2, -13.6);
    }
    this.box(2.4, 1.05, 0.5, 0, FLOOR + 0.52, 10.05, steel);
    this.box(2.4, 0.9, 0.5, 0, 1.0, 10.05, cream);
    this.box(2.4, 0.5, 0.4, 0, 0.32, 10.1, dark);
    const galleyMat = Cabin.hardMat(0.42, 0.15);
    const front = (w: number, h: number, counter: boolean, x: number, z: number, ry: number): void => {
      const m = new THREE.Mesh(Cabin.galleyFront(w, h, counter), galleyMat);
      m.position.set(x, FLOOR, z);
      m.rotation.y = ry;
      sc.add(m);
    };
    front(2.4, 2.36, true, 0, 9.79, Math.PI);
    // (the two up front: their fronts on the way through between them, lockers down their backs)
    for (const s of [-1, 1]) {
      front(0.9, 1.9, true, s * 0.845, -14.05, (-s * Math.PI) / 2);
      front(1.0, 1.9, false, s * 1.35, -13.595, 0);
    }
    this.solid(-2, FLOOR, 9.8, 2, 3, 12);

    // ---- the cockpit: the bulkhead and its door (open), the panel, the two of them in their seats
    for (const s of [-1, 1]) {
      this.box(1.5, 2.6, 0.08, s * 1.2, 0.3, -14.6, cream);
      this.solid(s > 0 ? 0.45 : -2, FLOOR, -14.7, s > 0 ? 2 : -0.45, 3, -14.5);
    }
    this.box(0.9, 0.6, 0.08, 0, 1.25, -14.6, cream);
    this.solid(-2, FLOOR, -19, 2, 3, -15.1);
    const hard = Cabin.hardMat(0.6);
    const fit = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0): THREE.Mesh => {
      const m = new THREE.Mesh(g, hard);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      sc.add(m);
      return m;
    };
    const panel = fit(Cabin.mainPanel(), 0, -0.01, -16.8, -0.35);
    const disp = Cabin.displayTexture();
    [-0.68, -0.33, 0.33, 0.68].forEach((x, i) => {
      const g = new THREE.PlaneGeometry(0.29, 0.29);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      // (its own quarter of the canvas; the far seat's two the other way about, as they are)
      const n = [0, 1, 2, 0][i];
      for (let k = 0; k < uv.count; k++) uv.setX(k, (n + uv.getX(k)) / 4);
      const scrn = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: disp }));
      scrn.position.set(x, 0.01, 0.0165);
      panel.add(scrn);
    });
    fit(Cabin.pedestal(), 0, FLOOR, -16.12);
    fit(Cabin.overheadPanel(), 0, 1.18, -15.75, 0.18);
    for (const s of [-1, 1]) {
      fit(Cabin.pilotSeat(), s * 0.55, FLOOR, -15.95);
      fit(Cabin.yoke(), s * 0.55, FLOOR, -16.5);
    }
    // Over the door: the exit sign, and the strobe
    for (const s of [DOOR_SIDE]) {
      const exit = new THREE.MeshBasicMaterial({ map: Cabin.exitSignTexture() });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.03), [hard, hard, hard, hard, exit, exit].map((m) => (m === hard ? cream : m)));
      sign.position.set(s * 1.2, 1.25, DOOR_ZC);
      sc.add(sign);
      this.box(0.08, 0.08, 0.08, s * 0.9, 1.5, DOOR_ZC - 0.6, this.strobe);
    }

    // ---- the door at the back, shut
    for (const s of [DOOR_SIDE] as const) {
      // (hung on its front edge: it swings out, back along the side, the way the air takes it)
      const g = new THREE.Group();
      g.position.set(s * 1.8, FLOOR + 1.0, DOOR_ZC - 0.48);
      this.box(0.1, 2.1, 0.96, 0, 0.02, 0.48, new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 0.6 }), g);
      this.box(0.04, 0.3, 0.2, -s * 0.06, 0.62, 0.48, new THREE.MeshStandardMaterial({ color: 0x1c1c1c }), g);
      // Its handle: red, a big lever, across the middle of it
      const h = this.box(0.06, 0.07, 0.42, -s * 0.09, 0.22, 0.48, new THREE.MeshStandardMaterial({ color: 0xc0201a, roughness: 0.5 }), g);
      h.name = 'handle';
      this.box(0.02, 0.05, 0.05, -s * 0.07, 0.22, 0.25, new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 0.7, roughness: 0.4 }), g);
      // Its lining: a pad over the top half, the slide packed in the bottom, the plates and the bolts round its edge
      const lining = Cabin.merge([
        Cabin.piece(new THREE.BoxGeometry(0.016, 0.62, 0.8), 0xdedbd2, -s * 0.055, -0.18, 0.48),
        Cabin.piece(new THREE.BoxGeometry(0.06, 0.4, 0.84), 0xc4c0b6, -s * 0.075, -0.76, 0.48),
        Cabin.piece(new THREE.BoxGeometry(0.064, 0.012, 0.85), 0x77746c, -s * 0.075, -0.6, 0.48),
        Cabin.piece(new THREE.BoxGeometry(0.004, 0.07, 0.34), 0xd9b32c, -s * 0.106, -0.78, 0.48),
        Cabin.piece(new THREE.BoxGeometry(0.004, 0.16, 0.5), 0xb8231c, -s * 0.0645, 0.02, 0.48),
        Cabin.piece(new THREE.BoxGeometry(0.004, 0.02, 0.4), 0xffffff, -s * 0.067, 0.05, 0.48),
        Cabin.piece(new THREE.BoxGeometry(0.004, 0.014, 0.3), 0xffffff, -s * 0.067, 0.0, 0.48),
        ...[-0.86, -0.4, 0.1, 0.55, 0.95].flatMap((y) => [0.04, 0.92].map((z) => Cabin.piece(new THREE.BoxGeometry(0.03, 0.1, 0.05), 0x868b92, -s * 0.06, y, z)))
      ]);
      g.add(new THREE.Mesh(lining, hard));
      const pane = new THREE.Mesh(Cabin.windowSurround(), hard);
      pane.scale.setScalar(0.72);
      pane.position.set(-s * 0.052, 0.62, 0.48);
      pane.rotation.y = (-s * Math.PI) / 2;
      g.add(pane);
      this.cabin.add(g);
      this.doors.push({ g, side: s, v: new THREE.Vector3(), spin: new THREE.Vector3(), gone: false });
    }
    // The walls (inside the shell), the ceiling over the aisle
    this.solid(1.76, FLOOR - 1, -19, 3, 3, 12);
    this.solid(-3, FLOOR - 1, -19, -1.76, 3, 12);
    this.solid(-2, FLOOR - 1, -19, 2, FLOOR, 12);
    this.solid(-2, 1.72, -19, 2, 4, 12);

    // ---- a full plane: every seat but the odd one taken. A few by the aisle are people who move —
    // look at him, scream as he goes by; everyone else baked (posed once, then drawn by the rowful)
    const seats: [number, number][] = [];
    for (let r = 0; r < ROWS; r++) for (const s of [-1, 1]) for (const x of SEAT_X) seats.push([s * x, ROW0 + r * PITCH]);
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    const live: [number, number][] = [];
    const rest: [number, number][] = [];
    for (const st of seats) {
      // (aisle seats, spread down the cabin, for the ones who move)
      const aisle = Math.abs(st[0]) < 0.8;
      if (aisle && live.length < 12 && !live.some((l) => Math.abs(l[1] - st[1]) < 1.6 && Math.sign(l[0]) === Math.sign(st[0]))) live.push(st);
      else if (Math.random() > 0.07) rest.push(st);
    }
    live.forEach(([x, z], i) => this.person(V(x, FLOOR - SOLES, z + 0.02), 0, false, 70 + i));
    this.many(Cabin.lapBelt(), Cabin.hardMat(0.6), [...live, ...rest].map(([x, z]) => new THREE.Matrix4().makeTranslation(x, FLOOR - SOLES, z + 0.02)));
    this.bakeCrowd(rest);
    this.captain = this.person(CAPTAIN.clone(), 0, true, 90);
    this.copilot = this.person(COPILOT.clone(), 0, true, 91);

    // ---- the papers: magazines' pages, the safety cards, napkins — up off everything on the wind
    const pg = new THREE.PlaneGeometry(0.21, 0.28);
    this.papers = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), PAPERS);
    const tints = [0xffffff, 0xf4f1e6, 0xfff6c2, 0xe8f0ff, 0xffffff];
    const c = new THREE.Color();
    for (let i = 0; i < PAPERS; i++) {
      this.paper.push({
        p: V((Math.random() - 0.5) * 3, FLOOR + 0.1 + Math.random() * 1.6, -14.5 + Math.random() * 24),
        v: V(0, 0, 2 + Math.random() * 3),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: V((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9)
      });
      this.papers.setColorAt(i, c.setHex(tints[i % tints.length]));
    }
    this.papers.frustumCulled = false;
    this.papers.visible = false;
    sc.add(this.papers);
  }

  /**
   * Everyone who doesn't move, baked: a few passengers made and sat down,
   * scared, their posed skins read off once into plain geometry, and then
   * drawn into every seat at once — one draw per part per chunk of rows, the
   * shirts in all colours.
   */
  private bakeCrowd(seats: [number, number][]): void {
    type Part = { geo: THREE.BufferGeometry; mat: THREE.Material };
    const variants = [73, 88, 102, 115].map((seed, vi) => {
      const e = new Enemy(V(0, FLOOR, 0), 0, seed, { name: 'PASSENGER', civilian: true });
      e.setSitting(true, true);
      e.setScared();
      e.restyleCrew({ cap: false, glasses: vi % 2 === 0, shirt: 0xffffff });
      e.pose = PlaneEvent.fright(vi);
      this.cabin.add(e.root);
      for (let i = 0; i < 24; i++) e.update(1 / 30);
      e.root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(e.root.matrixWorld).invert();
      const parts: Part[] = [];
      const shown = (o: THREE.Object3D): boolean => {
        for (let x: THREE.Object3D | null = o; x; x = x.parent) if (!x.visible) return false;
        return true;
      };
      e.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !shown(m)) return;
        // (the head's several materials at once — as groups; the rest just the one)
        const many = Array.isArray(m.material);
        const mats = (many ? m.material : [m.material]) as THREE.Material[];
        if (!mats.some((x) => x.visible)) return;
        // (nobody sees into their mouths)
        if (!many && /teeth|mouth/i.test(mats[0].name)) return;
        const src = m.geometry;
        const pos = src.getAttribute('position');
        const out = new Float32Array(pos.count * 3);
        const v = new THREE.Vector3();
        const toRoot = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
        const skinned = (m as THREE.SkinnedMesh).isSkinnedMesh;
        if (skinned) (m as THREE.SkinnedMesh).skeleton.update();
        for (let i = 0; i < pos.count; i++) {
          // Skinned: where the bones have it now; rigid (the hair, the eyes, on their bones): as it hangs
          if (skinned) m.getVertexPosition(i, v);
          else v.fromBufferAttribute(pos, i);
          v.applyMatrix4(toRoot);
          out[i * 3] = v.x;
          out[i * 3 + 1] = v.y;
          out[i * 3 + 2] = v.z;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
        // Everything else it carries as it was (the uvs, the skin's vertex colours) but the bones
        for (const name of Object.keys(src.attributes)) {
          if (name === 'position' || name === 'normal' || name === 'skinIndex' || name === 'skinWeight') continue;
          geo.setAttribute(name, src.getAttribute(name));
        }
        // One part to a material (each of theirs takes its own colour per passenger), the finest of it
        // thinned: a hundred and thirty people, all with fingernails, is most of the frame
        const n = out.length / 3;
        const idx = src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i);
        const groups = many && src.groups.length ? src.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
        for (const gr of groups) {
          const mat = mats[gr.materialIndex ?? 0];
          const own = geo.clone();
          const cell = /Hand|Shoe|Sole|Button/.test(mat.name) ? 0.006 : /Shirt|Chinos/.test(mat.name) ? 0.012 : 0;
          if (!mat?.visible) continue;
          own.setIndex(thinned(out, idx.slice(gr.start, gr.start + gr.count), cell));
          own.computeVertexNormals();
          const m2 = mat.clone() as THREE.MeshStandardMaterial;
          if (/Shirt|Chinos|Shoe|Hair|Brow/.test(m2.name) && m2.color) m2.color.setHex(0xffffff);
          parts.push({ geo: own, mat: m2 });
        }
      });
      this.cabin.remove(e.root);
      return parts;
    });
    const shirts = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xe67e22, 0x16a085, 0xd35400, 0x7f8c8d, 0xe84393, 0x34495e, 0xf5f5f0, 0x1a1a1a, 0x5dade2, 0xa93226, 0x58d68d];
    // Down the cabin in chunks (so the rows behind him aren't drawn), each chunk's people in their own shirts
    const sorted = [...seats].sort((p, q2) => p[1] - q2[1]);
    const chunks = 4;
    const q = new THREE.Quaternion();
    const hairs = [0x15110e, 0x2a1c12, 0x4a3018, 0x6d4a24, 0x9a7a45, 0x77726c, 0xb8b2a8];
    const shoes = [0x141415, 0x2c1c12, 0x5a3d25, 0xd8d8d4, 0x24304a];
    const tint = new THREE.Color();
    for (let c = 0; c < chunks; c++) {
      const mine = sorted.slice(Math.floor((c * sorted.length) / chunks), Math.floor(((c + 1) * sorted.length) / chunks));
      const pick = mine.map(() => Math.floor(Math.random() * variants.length));
      variants.forEach((parts, vi) => {
        const at = mine
          .filter((_, i) => pick[i] === vi)
          .map(([x, z]) => {
            const any = (l: number[]): number => l[Math.floor(Math.random() * l.length)];
            q.setFromAxisAngle(V(0, 1, 0), (Math.random() - 0.5) * 0.16);
            return {
              // (nobody quite the same size)
              m: new THREE.Matrix4().compose(V(x, FLOOR - SOLES, z + 0.02), q, V(0.97 + Math.random() * 0.05, 0.98 + Math.random() * 0.045, 1)),
              shirt: any(shirts),
              legs: any(TROUSERS),
              hair: any(hairs),
              shoe: any(shoes),
              skin: 0.78 + Math.random() * 0.24
            };
          });
        if (!at.length) return;
        for (const part of parts) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, at.length);
          const n = part.mat.name;
          at.forEach((a, i) => {
            im.setMatrixAt(i, a.m);
            if (/Shirt/.test(n)) im.setColorAt(i, tint.setHex(a.shirt));
            else if (/Chinos/.test(n)) im.setColorAt(i, tint.setHex(a.legs));
            else if (/Hair|Brow/.test(n)) im.setColorAt(i, tint.setHex(a.hair));
            else if (/Shoe/.test(n)) im.setColorAt(i, tint.setHex(a.shoe));
            else if (/Skin|Hand|Lip/.test(n)) im.setColorAt(i, tint.setRGB(a.skin, a.skin * 0.985, a.skin * 0.97));
          });
          im.computeBoundingSphere();
          this.cabin.add(im);
          this.crowd.push(im);
        }
      });
    }
  }

  /** How somebody's sat, going down: holding on to the arms of the seat, to the one in front, their head in their hands… (body frame, off the floor). */
  private static fright(n: number): NonNullable<Enemy['pose']> {
    const grab = { palm: V(0, -1, 0), thumbL: V(1, 0, -0.3), thumbR: V(-1, 0, -0.3) };
    const armL = { handL: V(-0.225, 0.735, -0.16), palmL: grab.palm, thumbL: grab.thumbL };
    const armR = { handR: V(0.225, 0.735, -0.16), palmR: grab.palm, thumbR: grab.thumbR };
    const elbow = V(0.35, -0.6, 0.7);
    switch (n % 4) {
      case 0:
        return { ...armL, ...armR, elbow, curl: 0.8 };
      case 1:
        // Both hands to the sides of the face
        return { handL: V(-0.095, 1.235, -0.1), handR: V(0.095, 1.235, -0.1), palmL: V(1, 0, 0.1), palmR: V(-1, 0, 0.1), thumbL: V(0, 0.2, 1), thumbR: V(0, 0.2, 1), elbow: V(0.6, -0.7, -0.1), curl: 0.2 };
      case 2:
        // One on the arm of the seat, one out to the seat in front
        return { ...armL, handR: V(0.13, 1.02, -0.5), palmR: V(0, -0.1, -1), thumbR: V(-1, 0.2, 0), elbow, curl: 0.45, head: new THREE.Euler(0, -0.5, 0) };
      default:
        // Hands clasped, down over the lap, the head bowed
        return { handL: V(-0.035, 0.8, -0.3), handR: V(0.035, 0.8, -0.3), palmL: V(1, 0, 0), palmR: V(-1, 0, 0), thumbL: V(0, 1, 0), thumbR: V(0, 1, 0), elbow: V(0.7, -0.7, 0.3), curl: 0.75, head: new THREE.Euler(-0.4, 0, 0) };
    }
  }

  private person(at: THREE.Vector3, yaw: number, pilot: boolean, seed: number): Enemy {
    const e = new Enemy(at, yaw, seed, { name: pilot ? 'PILOT' : 'PASSENGER', civilian: true });
    e.setSitting(true, true);
    e.setScared();
    if (pilot) e.restyleCrew({ cap: true, shirt: 0xf2f2f2 });
    else {
      e.pose = PlaneEvent.fright(seed);
      const legs = new THREE.Color(TROUSERS[seed % TROUSERS.length]);
      e.root.traverse((o) => {
        const m = o as THREE.Mesh;
        const own = (t: THREE.Material): THREE.Material => {
          if (t.name !== 'HM_Chinos') return t;
          const c = t.clone() as THREE.MeshStandardMaterial;
          c.color.copy(legs);
          return c;
        };
        if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
      });
      // Holidaymakers: no caps, all sorts of shirts
      const shirts = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xe67e22, 0x16a085, 0xd35400, 0x7f8c8d, 0xe84393, 0x34495e];
      e.restyleCrew({ cap: false, glasses: seed % 3 === 0, shirt: shirts[seed % shirts.length] });
    }
    this.cabin.add(e.root);
    this.people.push({ e, next: 0.5 + Math.random() * 3, pilot });
    return e;
  }

  // ------------------------------------------------------------- running it

  /** It's seen: Ravi's eyes at `eye`, facing `yaw`. */
  start(eye: THREE.Vector3, yaw: number): void {
    this.stage = 'come';
    this.t = 0;
    this.T = 0;
    this.eye.copy(eye);
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    // Coming straight at him: its nose his way
    this.heading.copy(this.fwd).negate();
    this.plane.group.rotation.set(0, Math.atan2(-this.heading.x, -this.heading.z), 0, 'YXZ');
    this.plane.group.visible = true;
    this.plane.cockpit!.front.visible = true;
    this.diveT = -1;
    this.pitchNow = 0;
    this.placeComing();
    this.sound = this.ctx.audio.jetEngine();
    this.sound.setThrust(1);
    this.panic.active = false;
    this.windK = 0.8;
    this.lines = [
      { at: 0.4, who: 'RAVI', text: 'Is that— is that a PLANE? Under me?!', pitch: 1.0 },
      { at: 2.8, who: 'RAVI', text: 'NO NO NO NO NO—', pitch: 1.05 }
    ];
  }

  /** Where his eyes are now: still falling, straight down. */
  private eyeNow(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.eye).setY(this.eye.y - DROP * this.t);
  }

  /**
   * On its way in, level, under where he'll be: the windscreen gets to the
   * height he's falling to just as he gets there. To him it comes up at him
   * out of the haze ahead and below, on a steady line, bigger and bigger.
   */
  private placeComing(): void {
    const g = this.plane.group;
    const at = PlaneEvent._a.copy(this.eye).setY(this.eye.y - DROP * COME).addScaledVector(this.fwd, CLOSING * (COME - this.t));
    g.updateMatrixWorld(true);
    const off = this.screenPt.clone().applyQuaternion(g.quaternion);
    g.position.copy(at).sub(off);
  }

  /**
   * One frame. `mouse`: this frame's look (the scene's already taken it).
   * Returns true the frame he's out of it.
   */
  update(dt: number, mouse: THREE.Vector2): boolean {
    this.t += dt;
    this.T += dt;
    this.shake = Math.max(0, this.shake - dt * 1.5);
    for (const l of this.lines) {
      if (!l.done && this.T >= l.at) {
        l.done = true;
        this.say(l.who, l.text, l.pitch, 2.6);
      }
    }
    const g = this.plane.group;
    if (this.stage === 'come') {
      this.placeComing();
      const d = g.position.distanceTo(this.eyeNow(PlaneEvent._a));
      this.sound?.setDistance(d);
      this.panic.active = this.t > 2.2;
      this.panic.push = Math.min(1, (this.t - 2.2) / 1.5);
      this.panic.update(dt);
      this.shake = Math.max(this.shake, smooth((this.t - 2.5) / 1.9) * 0.9);
      if (this.t >= COME) this.startSmash();
      return false;
    }
    // Aboard: it flies on — and once there's nobody flying it, the nose goes down, rolling about
    this.fly(dt, DIVE);
    this.sound?.setDistance(this.stage === 'door' || this.stage === 'exit' || this.stage === 'leap' ? 25 : 45);
    this.strobe.color.setHex(Math.sin(this.T * 9) > 0.2 ? 0xff2a1a : 0x3a0a06);
    // The cabin lights stuttering
    const dip = Math.random() < 0.06;
    this.lights.color.setHex(dip ? 0x5a5650 : 0xfff6e2);
    this.vault.emissiveIntensity = dip ? 0.2 : 0.55;
    this.updatePeople(dt);
    this.updateCopilot(dt);
    this.updateMasks();
    this.updatePapers(dt);
    this.particles.update(dt);
    if (this.stage === 'smash') this.updateSmash(dt);
    else if (this.stage === 'run') this.updateRun(dt, mouse);
    else if (this.stage === 'door') this.updateDoor(dt);
    else if (this.stage === 'exit') this.updateExit(dt, mouse);
    else if (this.stage === 'leap') {
      if (this.updateLeap(dt)) return true;
    }
    return false;
  }

  private startSmash(): void {
    const { audio } = this.ctx;
    this.stage = 'smash';
    this.t = 0;
    this.panic.hide();
    this.plane.cockpit!.front.visible = false;
    this.papers.visible = true;
    audio.glassShatter(0);
    audio.carCrash(0, true);
    window.setTimeout(() => audio.glassShatter(0), 90);
    this.shake = 1.6;
    for (let i = 0; i < 5; i++) this.particles.glassShards(V((Math.random() - 0.5) * 1.2, this.screenPt.y - 0.3, this.screenPt.z + Math.random() * 0.4), V(0, -1, 0.4), FLOOR);
    this.klaxon = audio.klaxonLoop();
    this.klaxon.set(0.35);
    this.windK = 1;
    // Down through the glass, onto the captain; up off him, the co-pilot going; thrown back out of the
    // flight deck as the nose goes down; in a heap in the galley; up, facing down the aisle
    const eh = this.walker.eyeHeight;
    const S = this.screenPt;
    this.smashKeys = [
      { t: 0, p: V(-0.2, S.y + 0.3, S.z - 0.05), yaw: Math.PI, pitch: -1.2, roll: 0 },
      { t: 0.25, p: V(-0.5, 0.15, -16.3), yaw: Math.PI + 0.15, pitch: -0.9, roll: 0.2 },
      { t: 0.5, p: V(-0.42, 0.2, -16.35), yaw: Math.PI - 0.4, pitch: -0.2, roll: 0.1 },
      { t: 2.5, p: V(-0.36, 0.26, -16.4), yaw: Math.PI - 0.7, pitch: 0.35, roll: 0 },
      { t: 2.8, p: V(-0.2, -0.3, -15.0), yaw: Math.PI + 0.3, pitch: 0.6, roll: 1.6 },
      { t: 3.15, p: V(0.1, -0.55, -14.4), yaw: Math.PI - 0.3, pitch: 0.9, roll: 2.4 },
      { t: 3.4, p: V(0.08, -0.72, -14.0), yaw: Math.PI - 0.2, pitch: 1.15, roll: 0.5 },
      { t: 4.1, p: V(0.08, -0.74, -13.95), yaw: Math.PI - 0.15, pitch: 1.25, roll: 0.3 },
      { t: 4.45, p: V(0.02, FLOOR + eh * 0.6, -13.5), yaw: Math.PI, pitch: 0.25, roll: 0.05 },
      { t: SMASH, p: V(0, FLOOR + eh, -13.3), yaw: Math.PI, pitch: 0, roll: 0 }
    ];
    this.lines.push(
      { at: COME + 0.35, who: 'CO-PILOT', text: 'WHAT THE—', pitch: 0.8 },
      { at: COME + 0.8, who: 'CO-PILOT', text: 'AAAAAAAAAAHHHHH—!', pitch: 0.75 },
      { at: COME + 2.8, who: 'RAVI', text: '...Oh no. Who’s flying the plane?', pitch: 1.0 },
      { at: COME + SMASH + 0.3, who: 'RAVI', text: 'Okay. OKAY. Back door. BACK DOOR.', pitch: 1.0 }
    );
    for (const p of this.people) p.next = Math.random() * 0.6;
  }

  /** The camera along `keys` at time t (in the cabin's frame). */
  private along(keys: Key[], t: number): void {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const u = smooth(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))));
    const cam = this.walker.camera;
    cam.position.lerpVectors(a.p, b.p, u);
    cam.rotation.set(a.pitch + (b.pitch - a.pitch) * u, a.yaw + (b.yaw - a.yaw) * u, a.roll + (b.roll - a.roll) * u, 'YXZ');
    this.shakeCam();
    cam.updateMatrixWorld(true);
  }

  private shakeCam(): void {
    const cam = this.walker.camera;
    const s = this.shake * this.shake * 0.04 + 0.002;
    cam.rotation.x += (Math.random() - 0.5) * s;
    cam.rotation.y += (Math.random() - 0.5) * s;
  }

  private updateSmash(dt: number): void {
    const { audio } = this.ctx;
    this.walker.cinematic = true;
    this.walker.update(dt, this.colliders);
    this.along(this.smashKeys, this.t);
    // Up off the captain, his eyes go to the co-pilot — out of his seat and up through the hole
    const cam = this.walker.camera;
    const look = smooth(Math.min(1, Math.max(0, (this.t - 0.5) / 0.25))) * (1 - smooth(Math.min(1, Math.max(0, (this.t - 2.45) / 0.25))));
    if (look > 0) {
      const from = cam.quaternion.clone();
      if (this.cop === 'seat') this.copLook.copy(this.copilot.root.position).add(V(0, 0.9, 0));
      cam.lookAt(this.copLook);
      cam.quaternion.copy(from.slerp(cam.quaternion, look));
      cam.updateMatrixWorld(true);
    }
    // Onto the captain: all of him, from above, at that speed
    this.beat('crush', 0.25, () => {
      audio.bodyThud(0);
      audio.punchImpact(true);
      audio.carCrash(0, false);
      this.shake = Math.max(this.shake, 1.4);
      const chest = this.captain.root.position.clone().add(V(0, 0.75, 0));
      for (let i = 0; i < 3; i++) this.particles.bloodSpray(chest, V((Math.random() - 0.5) * 0.6, 0.6, -0.4), true, FLOOR);
      // Dead where he sat, under him: the dead face, the head gone; over the yoke when the nose goes
      this.capDead = 0;
      this.captain.setDeadFace();
      this.captain.setHeadLook(null);
    });
    // The co-pilot: the hole has him
    this.beat('suck', SUCK, () => this.suckCopilot());
    // With nobody flying it: over the yoke the captain goes, and the nose with him
    this.beat('dive', 2.5, () => {
      this.diveT = 0;
      audio.kickWhoosh();
      audio.carCrash(0, true);
      this.shake = Math.max(this.shake, 1.2);
      this.klaxon?.set(0.6);
      for (const p of this.people) p.next = Math.random() * 0.3;
    });
    if (this.t >= SMASH) {
      this.stage = 'run';
      this.t = 0;
      this.beats.clear();
      const w = this.walker;
      w.position.set(0, FLOOR, -13.3);
      w.yaw = Math.PI;
      w.pitch = 0;
      w.cinematic = false;
      this.windK = 0.55;
    }
  }

  private updateRun(dt: number, mouse: THREE.Vector2): void {
    const w = this.walker;
    w.yaw -= mouse.x * 0.0021 * FPSPlayer.lookScale;
    w.pitch -= mouse.y * 0.0021 * FPSPlayer.lookScale * (FPSPlayer.invertY ? -1 : 1);
    w.pitch = THREE.MathUtils.clamp(w.pitch, -1.45, 1.45);
    w.update(dt, this.colliders);
    // Shaking all the time, diving; and every so often a lurch that throws everything about
    this.shake = Math.max(this.shake, 0.45);
    this.joltT -= dt;
    if (this.joltT <= 0) {
      this.joltT = 1.1 + Math.random() * 2;
      this.shake = Math.max(this.shake, 1.0);
      this.ctx.audio.bodyThud(4);
      for (const p of this.paper) p.v.y += (Math.random() - 0.3) * 3;
    }
    this.shakeCam();
    w.camera.position.x += (Math.random() - 0.5) * this.shake * 0.02;
    w.camera.position.y += (Math.random() - 0.5) * this.shake * 0.02;
    // Each stride in his head: down on the foot, a lean into the arm going forward
    w.camera.position.y -= Math.abs(Math.sin(this.runPhase)) * 0.035 * this.runK;
    w.camera.rotation.z += Math.sin(this.runPhase) * 0.018 * this.runK;
    w.camera.updateMatrixWorld(true);
    this.runHands(dt);
    // The wind howling in at the front, less of it the further back he gets
    this.windK = 0.35 + 0.4 * (1 - smooth((w.position.z + 14) / 10));
    // A door: near one, facing it near enough
    let near: Door | null = null;
    for (const d of this.doors) {
      if (d.gone) continue;
      const dx = d.side * 1.8 - w.position.x;
      const dz = DOOR_ZC - w.position.z;
      if (Math.hypot(dx, dz) > 1.75) continue;
      const f = w.forwardDir(PlaneEvent._a);
      if ((f.x * dx + f.z * dz) / Math.hypot(dx, dz) < 0.2) continue;
      near = d;
    }
    const key = Controls.label('E');
    this.prompt.textContent = `${key}  —  KICK THE DOOR`;
    this.prompt.style.opacity = near ? '1' : '0';
    if (near && this.ctx.input.wasPressed(Controls.key('interact'))) this.openDoor(near);
  }

  private openDoor(d: Door): void {
    this.stage = 'door';
    this.t = 0;
    this.door = d;
    this.prompt.style.opacity = '0';
    const w = this.walker;
    w.cinematic = true;
    const eh = w.eyeHeight;
    const from = V(w.position.x, FLOOR + eh, w.position.z);
    const s = d.side;
    const yaw = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    // Where his eyes are as his boots land: as far back off the door as his legs reach, his soles flat on it
    const ix = s * (DOOR_IN - this.kickReach);
    const iy = KICK_AT_Y + this.kickDrop;
    this.doorKeys = [
      { t: 0, p: from, yaw: w.yaw, pitch: w.pitch, roll: 0 },
      // Back across the aisle from it, for a run at it
      { t: 0.3, p: V(-s * 0.5, FLOOR + eh, DOOR_ZC), yaw, pitch: -0.06, roll: 0 },
      // Two strides
      { t: 0.5, p: V(-s * 0.08, FLOOR + eh - 0.05, DOOR_ZC), yaw, pitch: -0.1, roll: -s * 0.03 },
      // Off the floor, and over onto his back in the air, the feet coming up at it
      { t: 0.64, p: V(s * 0.2, FLOOR + eh + 0.06, DOOR_ZC), yaw, pitch: -0.22, roll: s * 0.1 },
      // Both boots into it
      { t: IMPACT, p: V(ix, iy, DOOR_ZC), yaw, pitch: -0.25, roll: s * 0.16 },
      // Off it, dropping
      { t: 0.98, p: V(ix - s * 0.32, FLOOR + 0.55, DOOR_ZC + 0.04), yaw, pitch: 0.15, roll: s * 0.22 },
      // Flat on his back on the floor, the wind roaring in over him
      { t: 1.16, p: V(ix - s * 0.6, FLOOR + 0.2, DOOR_ZC + 0.08), yaw, pitch: 1.2, roll: s * 0.12 },
      { t: 1.6, p: V(ix - s * 0.6, FLOOR + 0.22, DOOR_ZC + 0.08), yaw: yaw + s * 0.08, pitch: 1.0, roll: s * 0.05 },
      // His head up: the hole where the door was, the sky going by in it
      { t: 1.95, p: V(ix - s * 0.55, FLOOR + 0.42, DOOR_ZC + 0.04), yaw, pitch: 0.1, roll: 0 },
      // Up onto a knee
      { t: 2.35, p: V(ix - s * 0.45, FLOOR + eh * 0.6, DOOR_ZC), yaw, pitch: -0.05, roll: 0 },
      // And on his feet
      { t: GET_UP, p: V(ix - s * 0.4, FLOOR + eh, DOOR_ZC), yaw, pitch: 0, roll: 0 }
    ];
    this.beats.clear();
    this.handsRoot.visible = false;
  }

  /** The hole has the co-pilot: limp in the blast of it, out of his seat. */
  private suckCopilot(): void {
    const { audio } = this.ctx;
    const e = this.copilot;
    e.ragdollFromPose = true;
    e.root.updateMatrixWorld(true);
    const chest = e.root.position.clone().add(V(0, 0.8, 0));
    const toward = this.screenPt.clone().sub(chest).normalize();
    e.die(chest, toward, this.phys, 'torso', 0.4, { wound: false, keepWeapon: true, liveFace: true });
    e.unleash(99, 16);
    this.cop = 'suck';
    this.copT = 0;
    this.copScream = audio.fallScream();
    audio.kickWhoosh();
  }

  /**
   * Where he's caught: the top edge of the hole, on his side of it (where the
   * glass met the roof), just out past the frame.
   */
  /** Up the glass towards its top edge, and on aft over the roof. */
  private get edgeUp(): THREE.Vector3 {
    return new THREE.Vector3().crossVectors(V(1, 0, 0), this.screenN).normalize();
  }

  private edge(): { at: THREE.Vector3 } {
    const n = this.screenN;
    const up = this.edgeUp;
    const at = this.screenPt.clone().addScaledVector(up, 0.46).addScaledVector(n, 0.03);
    at.x = 0.3;
    return { at };
  }

  /**
   * The co-pilot, a rag in the blast: dragged up out of his seat into the
   * hole — and jammed there at the waist on its top edge, folded over it: his
   * legs hanging in, kicking, the rest of him out over the roof, flat on it in
   * the air going over; then torn out of it and gone back over the roof.
   */
  private updateCopilot(dt: number): void {
    if (this.cop === 'seat' || this.cop === 'gone') return;
    const { audio } = this.ctx;
    const e = this.copilot;
    this.copT += dt;
    const t = this.copT;
    const parts = e.ragdollParts();
    const torso = parts.get('torso')!;
    const S = this.screenPt;
    const H = V(0.28, S.y - 0.1, S.z + 0.05);
    let i = 0;
    const f = new CANNON.Vec3();
    for (const [name, b] of parts) {
      i++;
      const p = b.position;
      // (the arms and the head, the lightest of him, thrash the most)
      const loose = /arm|fore|head/.test(name) ? 1.7 : 1;
      if (this.cop === 'suck') {
        // All of him to the hole, harder the nearer; through it, up
        const dx = H.x - p.x;
        const dy = H.y - p.y;
        const dz = H.z - p.z;
        const d = Math.hypot(dx, dy, dz) + 0.15;
        const a = 60 + 30 / d;
        f.set((dx / d) * a, (dy / d) * a + 9.8, (dz / d) * a);
        if (p.y > S.y - 0.1) f.y += 60;
        f.x += Math.sin(t * 17 + i * 2.3) * 30 * loose;
      } else if (this.cop === 'caught') {
        // Folded over the edge: everything above his middle out over the roof (aft along it, the air holding
        // it down onto it, the arms and the head thrashing); his legs hanging in, kicking — never out through
        // it, the hole's not big enough for all of him at once
        const { at: E } = this.edge();
        const n = this.screenN;
        const outside = (p.x - E.x) * n.x + (p.y - E.y) * n.y + (p.z - E.z) * n.z;
        const gust = Math.pow(Math.max(0, Math.sin(t * 3.1 + 0.4)), 6);
        if (name === 'torso' || name === 'head') {
          // (bent back over the edge and laid along the roof behind it, aft, just over its skin; a gust
          // getting under him and lifting him off it now and then)
          const up = this.edgeUp;
          const to = E.clone().addScaledVector(up, name === 'torso' ? 0.24 : 0.6).addScaledVector(n, (name === 'torso' ? 0.27 : 0.3) + gust * 0.3);
          const k = 420;
          f.set(
            (to.x - p.x) * k * 0.4 - b.velocity.x * 12 + Math.sin(t * 7.3 + i) * 6,
            (to.y - p.y) * k - b.velocity.y * 14 + 9.8,
            (to.z - p.z) * k - b.velocity.z * 14
          );
        } else if (/arm|fore/.test(name)) {
          // (his arms out there with the rest of him, thrashing over the roof, never back in past the edge)
          const up = this.edgeUp;
          const lift = outside < 0.4 ? (0.4 - outside) * 700 + 20 : -10;
          f.set(
            n.x * lift + Math.sin(t * 13.7 + i * 2.1) * 22,
            n.y * lift + up.y * 40 + 9.8 + Math.sin(t * 9 + i) * 12,
            n.z * lift + up.z * 40 + Math.cos(t * 11.1 + i * 1.3) * 12
          );
        } else {
          const back = outside > -0.06 ? -(outside + 0.06) * 900 - 30 : 0;
          const kick = /shin/.test(name) ? 2.2 : 1;
          f.set(
            n.x * back + Math.sin(t * 14.3 + i * 1.9) * 22 * kick,
            n.y * back + 9.8 * 0.35 + Math.sin(t * 10.1 + i * 2.7) * 16 * kick,
            n.z * back + Math.cos(t * 12.7 + i) * 20 * kick
          );
          if (outside > -0.06) {
            // (and the speed it had going out, gone)
            const vn = b.velocity.x * n.x + b.velocity.y * n.y + b.velocity.z * n.z;
            if (vn > 0) {
              b.velocity.x -= vn * n.x * 0.8;
              b.velocity.y -= vn * n.y * 0.8;
              b.velocity.z -= vn * n.z * 0.8;
            }
          }
        }
      } else {
        // Torn out: away aft at the airliner's own speed
        // (up out of the frame first, then the slipstream has him)
        f.set(Math.sin(t * 9 + i) * 30, 9.8 + 35, 170 * smooth(Math.min(1, this.ripT / 0.35)));
      }
      f.scale(b.mass, f);
      b.applyForce(f);
    }
    // Into the hole: his middle catches on its top edge (once his top half's out through it — or soon anyway)
    if (this.cop === 'suck' && (torso.position.y > S.y + 0.25 || t > 0.5)) {
      this.cop = 'caught';
      const pelvis = parts.get('pelvis')!;
      const waist = new CANNON.Vec3(0, 0.12, 0);
      const anchor = new CANNON.Body({ mass: 0, position: pelvis.pointToWorldFrame(waist) });
      this.phys.addBody(anchor);
      const c = new CANNON.PointToPointConstraint(pelvis, waist, anchor, new CANNON.Vec3(0, 0, 0), 4e4);
      this.phys.addConstraint(c);
      this.hooks.push({ c, anchor, to: this.edge().at });
      audio.bodyThud(0);
      audio.punchImpact(true);
      this.shake = Math.max(this.shake, 0.9);
    }
    // Held: his middle hauled onto the edge, jerking there
    for (const h of this.hooks) {
      const a = h.anchor.position;
      const k = Math.min(1, dt * 10);
      a.x += (h.to.x - a.x) * k + Math.sin(t * 31 + h.to.x * 9) * 0.004;
      a.y += (h.to.y - a.y) * k;
      a.z += (h.to.z - a.z) * k;
    }
    // Then torn out of it, legs and all, and gone
    if (this.cop === 'caught' && t > RIP) {
      this.cop = 'ripped';
      this.ripT = 0;
      for (const h of this.hooks) {
        this.phys.removeConstraint(h.c);
        this.phys.removeBody(h.anchor);
        this.particles.bloodSpray(new THREE.Vector3(h.anchor.position.x, h.anchor.position.y, h.anchor.position.z), V(0, 0.5, 1), true, FLOOR);
      }
      this.hooks = [];
      e.unleash(99, 120);
      const n = this.screenN;
      for (const b of parts.values()) {
        // (up out of the hole first — then back over the cockpit on the air)
        b.velocity.x += n.x * 5;
        b.velocity.y += n.y * 5 + 6;
        b.velocity.z += n.z * 5 + 5;
        b.angularVelocity.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      }
      audio.bodyThud(0);
      audio.punchImpact(true);
      audio.kickWhoosh();
      this.shake = Math.max(this.shake, 1.0);
    }
    if (this.cop === 'ripped') this.ripT += dt;
    this.phys.step(Math.min(dt, 1 / 30));
    // Ravi's eyes on him: on him till he's torn away, then left on the hole he went from
    // (while he's caught: on his middle in the hole, his legs kicking under it)
    const seen = this.cop === 'caught' ? parts.get('pelvis')!.position : torso.position;
    if (this.cop !== 'ripped') this.copLook.lerp(V(seen.x, seen.y - (this.cop === 'caught' ? 0.25 : 0), seen.z), Math.min(1, dt * 8));
    const far = this.copLook.distanceTo(this.walker.camera.position) + (this.cop === 'ripped' ? this.ripT * 80 : 0);
    this.copScream?.set(Math.max(1, far));
    if (this.cop === 'ripped' && this.ripT > 1.4) {
      this.cop = 'gone';
      e.removeCorpse();
      window.setTimeout(() => {
        this.copScream?.stop();
        this.copScream = null;
      }, 600);
    }
  }

  /**
   * The airliner on its way: on along its nose at its airspeed, rolling about
   * a little — and once nobody's flying it, the nose going down to `dive`.
   */
  private fly(dt: number, dive: number): void {
    const g = this.plane.group;
    if (this.diveT >= 0) this.diveT += dt;
    const want = this.diveT >= 0 ? dive * smooth(Math.min(1, this.diveT / 2.5)) : 0;
    this.pitchNow += (want - this.pitchNow) * Math.min(1, dt * 1.5);
    g.rotation.x = this.pitchNow + Math.sin(this.T * 0.5 + 1) * 0.012;
    g.rotation.z = Math.sin(this.T * 0.7) * (this.diveT >= 0 ? 0.06 : 0.025) + Math.sin(this.T * 2.3) * 0.012;
    g.updateMatrixWorld(true);
    g.position.addScaledVector(PlaneEvent._a.set(0, 0, -1).applyQuaternion(g.quaternion), AIRSPEED * dt);
  }

  /** The papers: in at the front on the wind, tumbling down the cabin, and round again. */
  private updatePapers(dt: number): void {
    if (!this.papers.visible) return;
    const m4 = PlaneEvent._m;
    const q = new THREE.Quaternion();
    const one = V(1, 1, 1);
    const wind = this.door?.gone ? 7 : 4.5;
    const eye = this.walker.camera.position;
    this.paper.forEach((p, i) => {
      p.v.z += (wind - p.v.z) * Math.min(1, dt * 0.9);
      p.v.x += (Math.sin(this.T * 2.7 + i) * 2.5 - p.v.x * 0.6) * dt;
      p.v.y += (Math.cos(this.T * 2.1 + i * 1.3) * 2.2 - 0.6 - p.v.y * 0.5) * dt;
      p.p.addScaledVector(p.v, dt);
      // (out of his face: one flattened over the camera would be all he could see)
      const off = PlaneEvent._a.subVectors(p.p, eye);
      const dd = off.length();
      if (dd < 0.75) p.p.addScaledVector(off.normalize(), 0.75 - dd);
      if (p.p.y < FLOOR + 0.05) {
        p.p.y = FLOOR + 0.05;
        p.v.y = Math.abs(p.v.y) * 0.5 + 0.6;
      }
      if (p.p.y > 1.6) p.v.y = -Math.abs(p.v.y);
      if (Math.abs(p.p.x) > 1.7) p.v.x = -Math.sign(p.p.x) * Math.abs(p.v.x);
      if (p.p.z > 10) p.p.set((Math.random() - 0.5) * 3, FLOOR + 0.2 + Math.random() * 1.4, -14.5 + Math.random() * 2);
      p.r.x += p.w.x * dt;
      p.r.y += p.w.y * dt;
      p.r.z += p.w.z * dt;
      q.setFromEuler(p.r);
      m4.compose(p.p, q, one);
      this.papers.setMatrixAt(i, m4);
    });
    this.papers.instanceMatrix.needsUpdate = true;
  }

  /**
   * His arms as he runs: a sprinter's — fists clenched, elbows bent hard,
   * each one driven up to his chin and across, then ripped back past his
   * hip out of sight, the other coming through; down out of the way when he
   * stops.
   */
  private runHands(dt: number): void {
    const w = this.walker;
    const sp = (w as unknown as { currentSpeed: number }).currentSpeed ?? 0;
    this.runK += ((sp > 0.6 ? 1 : 0) - this.runK) * Math.min(1, dt * 6);
    this.runPhase += dt * (4.2 + sp * 0.95);
    this.handsRoot.visible = this.runK > 0.02;
    if (!this.handsRoot.visible) return;
    const m = new THREE.Matrix4();
    const x = new THREE.Vector3();
    const y = new THREE.Vector3();
    const z = new THREE.Vector3();
    const inv = new THREE.Quaternion();
    for (const [h, s, g] of [
      [this.hands.l, -1, this.gripL],
      [this.hands.r, 1, this.gripR]
    ] as [THREE.Group, number, ReturnType<typeof grip>][]) {
      const ph = this.runPhase + (s > 0 ? Math.PI : 0);
      // 0 right back past the hip … 1 driven up in front of his chin; fast through the middle, a beat at each end
      const sn = Math.sin(ph);
      const k = 0.5 + 0.5 * Math.sign(sn) * Math.pow(Math.abs(sn), 0.65);
      const arc = Math.sin(k * Math.PI);
      h.position.set(
        s * (0.38 - 0.22 * k) + s * 0.05 * arc,
        -0.82 + 0.67 * k + 0.05 * arc - (1 - this.runK) * 0.6,
        0.04 - 0.44 * k - 0.07 * arc
      );
      // The fist straight on the wrist, in line with the forearm, thumb up, palm in to him: knuckles leading
      // up and in at the top; trailing down behind at the bottom
      const fingers = new THREE.Vector3(-s * 0.1, -0.8, 0.35).lerp(V(-s * 0.35, 0.7, -0.6), k).normalize();
      const palm = new THREE.Vector3(-s, 0.05, 0.1).lerp(V(-s, 0.05, 0.1), k).normalize();
      z.copy(fingers).negate();
      y.copy(palm).negate();
      y.addScaledVector(z, -y.dot(z)).normalize();
      x.crossVectors(y, z);
      h.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
      // The elbow: bent hard, down and out behind him (in the hand's own frame)
      inv.copy(h.quaternion).invert();
      g.toward.set(s * 0.4, -0.75 + 0.6 * (1 - k), 0.55 + 0.4 * (1 - k)).normalize().applyQuaternion(inv);
    }
    this.doorArms.shape('l', HAND.fist);
    this.doorArms.shape('r', HAND.fist);
    this.handsRoot.updateMatrixWorld(true);
    this.doorArms.update();
  }

  /** Once, the first frame past `at`. */
  private beat(name: string, at: number, f: () => void): void {
    if (this.t >= at && !this.beats.has(name)) {
      this.beats.add(name);
      f();
    }
  }

  /**
   * The dropkick, scripted: the run at it, both boots into the door — it's
   * torn off, the slipstream has it — and him down on his back on the floor,
   * the wind howling in over him; then up again.
   */
  private updateDoor(dt: number): void {
    const d = this.door!;
    const w = this.walker;
    const t = this.t;
    w.update(dt, this.colliders);
    this.along(this.doorKeys, t);
    const { audio } = this.ctx;
    this.beat('go', 0.42, () => audio.effortGrunt(0.9));
    this.beat('leap', 0.58, () => audio.kickWhoosh());
    // His legs: tucked up under him off the floor, snapped out straight into it, the knees giving with it;
    // down again as he drops
    const L = this.dropLegs;
    L.visible = t > 0.54 && t < 1.08;
    if (L.visible) {
      const up = smooth((t - 0.54) / (IMPACT - 0.54));
      const snap = smooth((t - (IMPACT - 0.11)) / 0.11);
      const give = t > IMPACT ? smooth((t - IMPACT) / 0.1) : 0;
      const drop = smooth((t - 0.92) / 0.16);
      const swing = THREE.MathUtils.lerp(-1.3, KICK_SWING, up) - 0.22 * give - 1.3 * drop;
      const knee = THREE.MathUtils.lerp(1.8, 1.15, up) * (1 - snap) + 0.03 * snap + 0.4 * give + 0.6 * drop;
      L.pose(-0.36, 0.06, 0.1, swing, 0.04, knee, 0.1 * (1 - snap));
    }
    // His boots into it: the hinges and the lock give at once, and the slipstream takes it whole
    this.beat('torn', IMPACT, () => {
      d.gone = true;
      // (out of the frame and away: out sideways, up a little, and aft at the airliner's speed)
      d.v.set(d.side * 9, 2.2, 6);
      d.spin.set(3.5, 5 * d.side, 7);
      audio.carCrash(0, true);
      audio.punchImpact(true);
      audio.kickWhoosh();
      this.shake = 1.8;
      this.windK = 1;
      // Sparks off the hinges and the latch as it tears out
      const p = PlaneEvent._a;
      for (const dz of [-0.48, 0.48]) {
        for (const dy of [-0.7, 0.7]) {
          p.set(d.side * 1.8, FLOOR + 1.0 + dy, DOOR_ZC + dz);
          this.particles.sparks(p.clone(), V(d.side, 0.3, 0.6), 14, FLOOR);
        }
      }
    });
    this.beat('land', 1.12, () => {
      audio.bodyThud(0);
      audio.effortGrunt(0.7);
      this.shake = Math.max(this.shake, 1.1);
    });
    this.beat('up', 1.95, () => audio.effortGrunt(0.6));
    this.shake = Math.max(this.shake, t > IMPACT ? 0.55 : 0.3);
    // (sat out in the doorway's air, it's dragged aft along the side faster and faster)
    this.tumbleDoor(d, dt);
    if (t >= GET_UP) {
      // On his feet: his to walk out of it
      this.stage = 'exit';
      this.t = 0;
      L.visible = false;
      const c = w.camera;
      w.position.set(c.position.x, FLOOR, c.position.z);
      w.yaw = d.side < 0 ? Math.PI / 2 : -Math.PI / 2;
      w.pitch = 0;
      w.cinematic = false;
      this.prompt.textContent = 'WALK OUT THE DOOR';
    }
  }

  /** The door, gone: out and aft on the air, end over end, and out of sight. */
  private tumbleDoor(d: Door, dt: number): void {
    if (!d.gone || !d.g.visible) return;
    d.v.z += 70 * dt;
    d.g.position.addScaledVector(d.v, dt);
    d.g.rotation.x += d.spin.x * dt;
    d.g.rotation.y += d.spin.y * dt;
    d.g.rotation.z += d.spin.z * dt;
    if (d.g.position.z > 40) d.g.visible = false;
  }

  /** Up, and the hole's there: walk out of it (the air's pulling him to it). */
  private updateExit(dt: number, mouse: THREE.Vector2): void {
    const w = this.walker;
    const d = this.door!;
    w.yaw -= mouse.x * 0.0021 * FPSPlayer.lookScale;
    w.pitch -= mouse.y * 0.0021 * FPSPlayer.lookScale * (FPSPlayer.invertY ? -1 : 1);
    w.pitch = THREE.MathUtils.clamp(w.pitch, -1.45, 1.45);
    // (a pull to the hole, the air going out of it)
    const pull = smooth(1 - Math.min(1, Math.hypot(d.side * 1.8 - w.position.x, DOOR_ZC - w.position.z) / 4));
    w.position.x += d.side * 0.35 * pull * dt;
    w.position.z += (DOOR_ZC - w.position.z) * Math.min(1, dt * 0.8) * pull;
    w.update(dt, this.colliders);
    this.tumbleDoor(d, dt);
    this.windK = 1;
    this.shake = Math.max(this.shake, 0.5);
    this.shakeCam();
    w.camera.position.x += (Math.random() - 0.5) * this.shake * 0.02;
    w.camera.position.y += (Math.random() - 0.5) * this.shake * 0.02;
    w.camera.updateMatrixWorld(true);
    this.runHands(dt);
    this.prompt.style.opacity = this.t > 0.4 ? '1' : '0';
    // Into the doorway: and out
    if (Math.abs(w.position.z - DOOR_ZC) < 0.45 && w.position.x * d.side > 1.3) this.startLeap();
  }

  private startLeap(): void {
    const w = this.walker;
    const d = this.door!;
    const s = d.side;
    const eh = w.eyeHeight;
    const c = w.camera;
    const yaw = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    this.stage = 'leap';
    this.t = 0;
    w.cinematic = true;
    this.prompt.style.opacity = '0';
    this.handsRoot.visible = false;
    // From wherever he's looking, out through the hole: a step up onto the sill, out, and the air has him —
    // ending as the fall begins: flat, face down, no roll, so the cut into it is no cut at all
    const turn = wrapAngle(c.rotation.y - yaw);
    this.leapKeys = [
      { t: 0, p: c.position.clone(), yaw: yaw + turn, pitch: c.rotation.x, roll: 0 },
      { t: 0.22, p: V(s * 1.72, FLOOR + eh + 0.06, DOOR_ZC + 0.1), yaw: yaw + s * 0.05, pitch: -0.2, roll: 0 },
      { t: 0.5, p: V(s * 2.7, FLOOR + eh + 0.12, DOOR_ZC + 1.4), yaw: yaw + s * 0.3, pitch: -0.5, roll: s * 0.15 },
      { t: LEAP, p: V(s * 4.6, FLOOR + eh - 1.3, DOOR_ZC + 5.0), yaw: yaw + s * 0.5, pitch: -0.95, roll: 0 }
    ];
    this.ctx.audio.kickWhoosh();
    this.ctx.audio.effortGrunt(0.8);
    this.shake = Math.max(this.shake, 0.9);
    this.say('RAVI', 'Thanks for flying, I guess!', 1.0, 2);
  }

  private updateLeap(dt: number): boolean {
    this.walker.update(dt, this.colliders);
    this.along(this.leapKeys, this.t);
    this.tumbleDoor(this.door!, dt);
    this.leapHands();
    if (this.t >= LEAP) {
      this.stage = 'out';
      this.handsRoot.visible = false;
      this.afterT = 0;
      this.klaxon?.stop();
      this.klaxon = null;
      this.prompt.style.opacity = '0';
      return true;
    }
    return false;
  }

  /** His hands out of the hole with him: thrown wide, palms down onto the air, as the fall will have them. */
  private leapHands(): void {
    const k = smooth(Math.min(1, this.t / 0.45));
    this.handsRoot.visible = this.t > 0.12;
    if (!this.handsRoot.visible) return;
    for (const [h, s] of [
      [this.hands.l, -1],
      [this.hands.r, 1]
    ] as [THREE.Group, number][]) {
      h.position.set(s * (0.3 + 0.09 * k), -0.5 + 0.37 * k, -0.41);
      h.rotation.set((Math.PI / 2 - 0.15) * (1 - k), -s * 0.2 * (1 - k), -s * 0.15 * (1 - k), 'YXZ');
    }
    this.doorArms.shape('l', HAND.open);
    this.doorArms.shape('r', HAND.open);
    this.handsRoot.updateMatrixWorld(true);
    this.doorArms.update();
  }

  private updatePeople(dt: number): void {
    const look = this.walker.camera.position;
    this.poseCaptain(dt);
    for (const p of this.people) {
      if (p.e === this.captain && this.capDead >= 0) {
        // (the dead don't look round, or scream)
        p.e.update(dt);
        continue;
      }
      p.e.setHeadLook(look);
      p.e.update(dt);
      p.next -= dt;
      if (p.next <= 0 && (this.stage === 'smash' || this.stage === 'run')) {
        p.next = 1.6 + Math.random() * 3.5;
        const dist = p.e.root.position.distanceTo(look);
        if (dist < 14) this.ctx.audio.enemyScream(Math.max(0.25, 1 - dist / 14));
      }
    }
  }

  /**
   * The captain dead in his seat: crumpled where Ravi came down on him, his
   * head over on his shoulder, his arms gone; and when the nose goes down,
   * forward over the yoke with it. He stays there.
   */
  private poseCaptain(dt: number): void {
    if (this.capDead < 0) return;
    this.capDead += dt;
    const over = this.diveT >= 0 ? smooth(Math.min(1, this.diveT / 0.6)) : 0;
    const sway = Math.sin(this.T * 2.3) * 0.04 * this.shake;
    // (forward, off the back of his seat: a lean back would put him through it)
    this.captain.pose = {
      lean: -0.1 - 0.6 * over,
      head: new THREE.Euler(-0.45 - 0.2 * over + sway, 0.2, 0.5 - 0.2 * over),
      handL: V(-0.3, 0.35 + 0.1 * over, -0.25 - 0.25 * over),
      handR: V(0.22, 0.33 + 0.1 * over, -0.3 - 0.22 * over),
      elbow: V(0.7, -0.5, 0.25),
      curl: 0.15
    };
  }

  private updateMasks(): void {
    const m4 = PlaneEvent._m;
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = V(1, 1, 1);
    this.maskAt.forEach((p, i) => {
      // Swinging on their tubes, harder up front where the wind's coming in
      const k = 0.25 + 0.5 * (1 - smooth((p.z + 14) / 12));
      e.set(Math.sin(this.T * 3.1 + i * 1.7) * 0.35 * k + 0.2 * k, 0, Math.sin(this.T * 2.3 + i) * 0.3 * k);
      q.setFromEuler(e);
      m4.compose(p, q, one);
      this.masks.setMatrixAt(i, m4);
    });
    this.masks.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------- drawing

  /** Inside it: the world camera put where the cabin camera is, in the sky. */
  worldCamera(cam: THREE.PerspectiveCamera): void {
    const g = this.plane.group;
    g.updateMatrixWorld(true);
    const c = this.walker.camera;
    c.updateMatrixWorld(true);
    const m = PlaneEvent._m.multiplyMatrices(g.matrixWorld, c.matrixWorld);
    m.decompose(cam.position, cam.quaternion, PlaneEvent._s);
    if (cam.fov !== c.fov || cam.aspect !== c.aspect) {
      cam.fov = c.fov;
      cam.aspect = c.aspect;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld(true);
  }

  /** Coming: the world camera at his eyes, locked on it, zooming out as it fills the view. */
  comingCamera(cam: THREE.PerspectiveCamera): void {
    const g = this.plane.group;
    g.updateMatrixWorld(true);
    const screen = this.screenPt.clone().applyMatrix4(g.matrixWorld);
    const mid = g.position.clone();
    const k = smooth((this.t - 2.4) / 1.8);
    const look = mid.lerp(screen, 0.3 + 0.7 * k);
    cam.position.copy(this.eyeNow(PlaneEvent._a));
    cam.lookAt(look);
    const s = this.shake * this.shake * 0.03;
    cam.rotateX((Math.random() - 0.5) * s);
    cam.rotateY((Math.random() - 0.5) * s);
    const fov = 20 + 52 * smooth((this.t - 1.2) / 2.8);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld(true);
  }

  /** Over the world: the cabin (aboard), or his hands (as it comes). */
  renderOver(renderer: THREE.WebGLRenderer): void {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    if (this.stage === 'come') {
      if (this.armsCam.aspect !== window.innerWidth / window.innerHeight) {
        this.armsCam.aspect = window.innerWidth / window.innerHeight;
        this.armsCam.updateProjectionMatrix();
      }
      renderer.render(this.armsScene, this.armsCam);
    } else renderer.render(this.cabin, this.walker.camera);
    renderer.autoClear = auto;
  }

  /** Everything it'll need, compiled up front. */
  warm(renderer: THREE.WebGLRenderer): void {
    renderer.compile(this.cabin, this.walker.camera);
    this.panic.active = true;
    this.panic.update(0.5);
    renderer.compile(this.armsScene, this.armsCam);
    this.panic.hide();
  }

  /** Where his eyes are in the sky right now, which way he's facing, and how far down he's looking. */
  exitPose(pos: THREE.Vector3): { yaw: number; pitch: number } {
    const g = this.plane.group;
    g.updateMatrixWorld(true);
    pos.copy(this.walker.camera.position).applyMatrix4(g.matrixWorld);
    this.lastCam.copy(pos);
    const f = V(0, 0, -1).applyQuaternion(this.walker.camera.quaternion).applyQuaternion(g.quaternion);
    return { yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)) };
  }

  /** Move the airliner by `by` (the fall is put back on its own line; this goes with it). */
  shift(by: THREE.Vector3): void {
    this.plane.group.position.add(by);
  }

  /** Him out of it: it goes on its way, and is gone. */
  after(dt: number, camera: THREE.Vector3): void {
    if (this.stage !== 'out') return;
    this.afterT += dt;
    this.T += dt;
    const g = this.plane.group;
    // Still nobody flying it: steeper and steeper, down to the sea
    if (this.diveT < 0) this.diveT = 0;
    const was = PlaneEvent._s.copy(g.position);
    this.fly(dt, DIVE_OUT);
    // He went out of it at its own speed: it draws away from him over a second or two rather than all at once
    const carry = 1 - smooth(Math.min(1, this.afterT / 2));
    if (carry > 0) {
      const rel = PlaneEvent._a.subVectors(g.position, was).sub(was.subVectors(camera, this.lastCam));
      g.position.addScaledVector(rel, -carry);
    }
    this.lastCam.copy(camera);
    this.sound?.setDistance(g.position.distanceTo(camera));
    if (this.afterT > 25) {
      this.sound?.stop();
      this.sound = null;
      g.visible = false;
      this.stage = 'idle';
    }
  }

  dispose(): void {
    this.sound?.stop();
    this.klaxon?.stop();
    this.prompt.remove();
    this.world.remove(this.plane.group);
  }
}

/** An index over the same vertices with everything finer than `cell` welded together (0: as it is). */
function thinned(pos: Float32Array, idx: number[], cell: number): number[] {
  if (!cell) return idx;
  const first = new Map<string, number>();
  const to = (i: number): number => {
    const k = `${Math.round(pos[i * 3] / cell)},${Math.round(pos[i * 3 + 1] / cell)},${Math.round(pos[i * 3 + 2] / cell)}`;
    const f = first.get(k);
    if (f !== undefined) return f;
    first.set(k, i);
    return i;
  };
  const out: number[] = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = to(idx[i]);
    const b = to(idx[i + 1]);
    const c = to(idx[i + 2]);
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  return out;
}
