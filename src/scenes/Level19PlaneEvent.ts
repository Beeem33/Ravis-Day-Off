import * as THREE from 'three';
import type { GameContext } from '../main';
import { Controls } from '../core/Controls';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { PanicArms } from '../entities/PanicArms';
import { FirstPersonArms, HAND, grip, mixShape } from '../entities/RaviVisual';
import { ParticleManager } from '../fx/ParticleManager';
import { airliner, exhaustTrail, type Aircraft } from '../environment/Level19Sky';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { smooth } from './cutscene';

/**
 * Level19PlaneEvent — part way down the fall, an airliner comes out of the
 * haze dead at him. No getting out of its way: his eyes are stuck on it as
 * it comes, bigger and bigger, his hands up, and he goes in through the
 * cockpit windscreen. He comes down in a heap behind the pilots; then he's
 * on his feet, and it's a run down the aisle of a plane full of screaming
 * passengers — the masks down, the alarm going, the wind howling in at the
 * front — to the doors at the back. One of them open (E), it's torn off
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

type Stage = 'idle' | 'come' | 'smash' | 'run' | 'door' | 'out';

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
const DOOR_Z0 = 8.45;
const DOOR_Z1 = 9.35;
const DOOR_ZC = (DOOR_Z0 + DOOR_Z1) / 2;
/** The airliner's own skin over the nose (its lathe: radius R at z), for the windscreen on it. */
function skinR(z: number): number {
  const u = (-z + LENGTH / 2) / LENGTH;
  if (u <= 0.9) return 2.0;
  return 2.0 * Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.9) / 0.1, 2.2)));
}
/** The windscreen: across the top of the nose, sloping down to the front. Its middle, and its slope. */
const SCREEN_Z = -17.05;
const SCREEN_TILT = Math.atan2(skinR(SCREEN_Z + 0.3) - skinR(SCREEN_Z - 0.3), 0.6);
/** Where he goes in: the middle of the glass, just above it. */
const SCREEN = V(0, skinR(SCREEN_Z) + 0.06, SCREEN_Z);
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
const SMASH = 2.9;
const DOOR = 2.45;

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
      if (z > DOOR_Z0 + 0.04 && z < DOOR_Z1 - 0.04 && y > FLOOR + 0.02 && y < 0.98 && Math.abs(x) > 0.9) hole = true;
      else if (z > DOOR_Z0 - 0.06 && z < DOOR_Z1 + 0.06 && y > FLOOR && y < 1.11 && Math.abs(x) > 0.9) rim = 2;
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
  /** The glass on the outside of the nose, until he goes through it. */
  private screen!: THREE.Mesh;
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
    // The windscreen on top of the nose: dark glass, framed
    {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 1.05), new THREE.MeshStandardMaterial({ color: 0x14202c, roughness: 0.08, metalness: 0.7 }));
      glass.position.copy(SCREEN).y -= 0.05;
      glass.rotation.x = -SCREEN_TILT;
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.05), frameMat);
      glass.add(bar);
      this.plane.group.add(glass);
      this.screen = glass;
    }
    this.plane.group.visible = false;
    world.add(this.plane.group);

    // ---- the cabin
    const sc = this.cabin;
    sc.add(new THREE.HemisphereLight(0xfff6ea, 0x4a4844, 1.5));
    const key = new THREE.DirectionalLight(0xfff1dc, 1.4);
    key.position.set(0.6, 1, -0.4);
    sc.add(key);
    this.build();
    this.particles = new ParticleManager(sc, {});

    // His own two feet in it
    this.walker = new FPSPlayer(V(0, FLOOR, -13.3), Math.PI, input, audio, bus);
    this.walker.cinematic = true;
    this.walker.camera.near = 0.04;
    this.walker.camera.updateProjectionMatrix();
    sc.add(this.walker.camera);
    // His hands, for the door: up off the cabin camera (wrist at the anchor, fingers its −Z, palm its −Y)
    this.walker.camera.add(this.handsRoot);
    this.handsRoot.add(this.hands.l, this.hands.r);
    this.doorArms = new FirstPersonArms(this.handsRoot, this.walker.camera)
      .set('r', this.hands.r, grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [0.25, -0.2, 1], HAND.open))
      .set('l', this.hands.l, grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [-0.25, -0.2, 1], HAND.open));
    this.handsRoot.visible = false;

    // His hands up in front of his face as it comes
    this.armsScene.add(new THREE.HemisphereLight(0xc4dcf2, 0x2a4a66, 1.4));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(0.3, 1, 0.4);
    this.armsScene.add(sun);
    this.armsScene.add(this.armsCam);
    this.panic = new PanicArms(this.armsCam);

    // The masks, down out of the ceiling over every row, swinging
    const maskGeo = new THREE.CylinderGeometry(0.05, 0.065, 0.08, 10);
    maskGeo.translate(0, -0.42, 0);
    const tube = new THREE.CylinderGeometry(0.006, 0.006, 0.4, 4);
    tube.translate(0, -0.2, 0);
    const merged = mergeTwo(maskGeo, tube);
    this.masks = new THREE.InstancedMesh(merged, new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.6 }), ROWS * 4);
    let mi = 0;
    for (let r = 0; r < ROWS; r++) {
      for (const x of [-1.1, -0.66, 0.66, 1.1]) {
        this.maskAt.push(V(x, 0.98, ROW0 + r * PITCH - 0.1));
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
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.6 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xd9d5cc, roughness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xa9adb3, roughness: 0.35, metalness: 0.6 });
    const nose = new THREE.Mesh(new THREE.CircleGeometry(shellR(Z_NOSE) + 0.02, 32), dark);
    nose.position.set(0, 0, Z_NOSE);
    sc.add(nose);
    this.box(4, 3.2, 0.1, 0, 0.4, Z_TAIL - 0.05, cream);

    // The floor: a blue carpet, a lighter strip down the aisle
    this.box(3.8, 0.1, Z_TAIL - Z_NOSE, 0, FLOOR - 0.05, (Z_TAIL + Z_NOSE) / 2, new THREE.MeshStandardMaterial({ color: 0x2c3a58, roughness: 0.95 }));
    this.box(0.62, 0.012, ROW_LAST - ROW0 + 1.4, 0, FLOOR + 0.006, (ROW0 + ROW_LAST) / 2, new THREE.MeshStandardMaterial({ color: 0x45557a, roughness: 0.95 }));

    // ---- the seats: three a side, every row (instanced: cushion, back, its white headrest cover)
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x33415f, roughness: 0.85 });
    const coverMat = new THREE.MeshStandardMaterial({ color: 0xefefe9, roughness: 0.8 });
    const cushion = new THREE.BoxGeometry(0.42, 0.13, 0.46);
    const back = new THREE.BoxGeometry(0.42, 0.66, 0.1);
    const cover = new THREE.BoxGeometry(0.36, 0.16, 0.105);
    const n = ROWS * 6;
    const ic = new THREE.InstancedMesh(cushion, seatMat, n);
    const ib = new THREE.InstancedMesh(back, seatMat, n);
    const iv = new THREE.InstancedMesh(cover, coverMat, n);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, 0, 0));
    let k = 0;
    for (let r = 0; r < ROWS; r++) {
      const z = ROW0 + r * PITCH;
      for (const s of [-1, 1]) {
        for (const x of SEAT_X) {
          m4.makeTranslation(s * x, FLOOR + 0.45, z);
          ic.setMatrixAt(k, m4);
          m4.compose(V(s * x, FLOOR + 0.82, z + 0.25), q, V(1, 1, 1));
          ib.setMatrixAt(k, m4);
          m4.compose(V(s * x, FLOOR + 1.08, z + 0.3), q, V(1, 1, 1));
          iv.setMatrixAt(k, m4);
          k++;
        }
        // The legs and the armrest on the aisle, merged into a block under each row's three
        this.box(1.3, 0.3, 0.06, s * 1.1, FLOOR + 0.2, z + 0.05, steel);
      }
    }
    for (const im of [ic, ib, iv]) {
      im.frustumCulled = false;
      sc.add(im);
    }
    // In the way: the seat blocks either side of the aisle
    for (const s of [-1, 1]) {
      const [a, b] = s > 0 ? [0.4, 1.9] : [-1.9, -0.4];
      this.solid(a, FLOOR - 0.1, ROW0 - 0.35, b, 1.0, ROW_LAST + 0.4);
    }

    // ---- the overhead bins, and the lights in the ceiling between them
    for (const s of [-1, 1]) {
      this.box(0.52, 0.42, ROW_LAST - ROW0 + 1.2, s * 1.18, 1.2, (ROW0 + ROW_LAST) / 2, cream);
      for (let r = 0; r < ROWS; r += 2) this.box(0.008, 0.36, 0.02, s * 0.915, 1.2, ROW0 + r * PITCH + 0.43, new THREE.MeshStandardMaterial({ color: 0x9c988f }));
    }
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff6e2 });
    for (const s of [-1, 1]) this.box(0.06, 0.02, ROW_LAST - ROW0 + 1.2, s * 0.55, 1.62, (ROW0 + ROW_LAST) / 2, lightMat);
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
    this.solid(-2, FLOOR, 9.8, 2, 3, 12);

    // ---- the cockpit: the bulkhead and its door (open), the panel, the two of them in their seats
    for (const s of [-1, 1]) {
      this.box(1.5, 2.6, 0.08, s * 1.2, 0.3, -14.6, cream);
      this.solid(s > 0 ? 0.45 : -2, FLOOR, -14.7, s > 0 ? 2 : -0.45, 3, -14.5);
    }
    this.box(0.9, 0.6, 0.08, 0, 1.25, -14.6, cream);
    this.solid(-2, FLOOR, -19, 2, 3, -15.1);
    const panel = this.box(1.9, 0.5, 0.5, 0, 0.0, -17.0, panelMat);
    panel.rotation.x = -0.35;
    const screenMat = new THREE.MeshBasicMaterial({ color: 0x3fb7d9 });
    for (const x of [-0.62, -0.22, 0.22, 0.62]) {
      const sMesh = this.box(0.3, 0.22, 0.01, x, 0.12, -16.8, screenMat);
      sMesh.rotation.x = -0.35;
    }
    this.box(0.36, 0.25, 0.9, 0, -0.55, -16.1, panelMat);
    for (const s of [-1, 1]) {
      this.box(0.5, 0.12, 0.5, s * 0.55, FLOOR + 0.45, -15.95, dark);
      const sb = this.box(0.5, 0.8, 0.1, s * 0.55, FLOOR + 0.85, -15.65, dark);
      sb.rotation.x = -0.15;
    }
    // Over the doors: the exit signs, and the strobes
    for (const s of [-1, 1]) {
      this.box(0.3, 0.1, 0.02, s * 1.2, 1.25, DOOR_ZC, new THREE.MeshBasicMaterial({ color: 0x2ee06a }));
      this.box(0.08, 0.08, 0.08, s * 0.9, 1.5, DOOR_ZC - 0.6, this.strobe);
    }

    // ---- the doors at the back, shut
    for (const s of [-1, 1] as const) {
      // (hung on its front edge: it swings out, back along the side, the way the air takes it)
      const g = new THREE.Group();
      g.position.set(s * 1.8, FLOOR + 1.0, DOOR_ZC - 0.48);
      this.box(0.1, 2.1, 0.96, 0, 0.02, 0.48, new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 0.6 }), g);
      this.box(0.04, 0.3, 0.2, -s * 0.06, 0.62, 0.48, new THREE.MeshStandardMaterial({ color: 0x1c1c1c }), g);
      // Its handle: red, a big lever, across the middle of it
      const h = this.box(0.06, 0.07, 0.42, -s * 0.09, 0.22, 0.48, new THREE.MeshStandardMaterial({ color: 0xc0201a, roughness: 0.5 }), g);
      h.name = 'handle';
      this.box(0.02, 0.05, 0.05, -s * 0.07, 0.22, 0.25, new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 0.7, roughness: 0.4 }), g);
      this.cabin.add(g);
      this.doors.push({ g, side: s, v: new THREE.Vector3(), spin: new THREE.Vector3(), gone: false });
    }
    // The walls (inside the shell), the ceiling over the aisle
    this.solid(1.76, FLOOR - 1, -19, 3, 3, 12);
    this.solid(-3, FLOOR - 1, -19, -1.76, 3, 12);
    this.solid(-2, FLOOR - 1, -19, 2, FLOOR, 12);
    this.solid(-2, 1.72, -19, 2, 4, 12);

    // ---- the passengers: a few in their seats, terrified; the two up front at the controls
    const seats: [number, number][] = [];
    for (let r = 0; r < ROWS; r++) for (const s of [-1, 1]) for (const x of SEAT_X) seats.push([s * x, ROW0 + r * PITCH]);
    // (shuffled, then the first few)
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    let picked = 0;
    for (const [x, z] of seats) {
      if (picked >= 11) break;
      // (not two in a row's same seat block next to each other: spread them down the cabin)
      if (this.people.some((p) => Math.abs(p.e.root.position.z - z) < 1.3 && Math.sign(p.e.root.position.x) === Math.sign(x))) continue;
      this.person(V(x, FLOOR, z + 0.02), 0, false, 70 + picked);
      picked++;
    }
    for (const s of [-1, 1]) this.person(V(s * 0.55, FLOOR, -15.95), 0, true, 90 + (s > 0 ? 1 : 0));
  }

  private person(at: THREE.Vector3, yaw: number, pilot: boolean, seed: number): void {
    const e = new Enemy(at, yaw, seed, { name: pilot ? 'PILOT' : 'PASSENGER', civilian: true });
    e.setSitting(true, true);
    e.setScared();
    if (pilot) e.restyleCrew({ cap: true, shirt: 0xf2f2f2 });
    else {
      // Holidaymakers: no caps, all sorts of shirts
      const shirts = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xe67e22, 0x16a085, 0xd35400, 0x7f8c8d, 0xe84393, 0x34495e];
      e.restyleCrew({ cap: false, glasses: seed % 3 === 0, shirt: shirts[seed % shirts.length] });
    }
    this.cabin.add(e.root);
    this.people.push({ e, next: 0.5 + Math.random() * 3, pilot });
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
    this.plane.group.rotation.set(0, Math.atan2(-this.heading.x, -this.heading.z), 0);
    this.plane.group.visible = true;
    this.screen.visible = true;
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
    const off = SCREEN.clone().applyQuaternion(g.quaternion);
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
    // Aboard: it flies on, level, a little roll and pitch in it
    g.position.addScaledVector(this.heading, AIRSPEED * dt);
    g.rotation.z = Math.sin(this.T * 0.7) * 0.025 + Math.sin(this.T * 2.3) * 0.008;
    g.rotation.x = Math.sin(this.T * 0.5 + 1) * 0.012;
    this.sound?.setDistance(this.stage === 'door' ? 25 : 45);
    this.strobe.color.setHex(Math.sin(this.T * 9) > 0.2 ? 0xff2a1a : 0x3a0a06);
    this.updatePeople(dt);
    this.updateMasks();
    this.particles.update(dt);
    if (this.stage === 'smash') this.updateSmash(dt);
    else if (this.stage === 'run') this.updateRun(dt, mouse);
    else if (this.stage === 'door') {
      if (this.updateDoor(dt)) return true;
    }
    return false;
  }

  private startSmash(): void {
    const { audio } = this.ctx;
    this.stage = 'smash';
    this.t = 0;
    this.panic.hide();
    this.screen.visible = false;
    audio.glassShatter(0);
    audio.carCrash(0, true);
    window.setTimeout(() => audio.glassShatter(0), 90);
    this.shake = 1.6;
    for (let i = 0; i < 5; i++) this.particles.glassShards(V((Math.random() - 0.5) * 1.2, 1.35, -17.0 + Math.random() * 0.4), V(0, -1, 0.4), FLOOR);
    this.klaxon = audio.klaxonLoop();
    this.klaxon.set(0.35);
    this.windK = 1;
    // In through the glass and down in a heap behind them; up; facing down the aisle
    const eh = this.walker.eyeHeight;
    this.smashKeys = [
      // Down through the glass from above, face first, between the two of them
      { t: 0, p: V(0, SCREEN.y + 0.35, SCREEN_Z - 0.1), yaw: Math.PI, pitch: -1.15, roll: 0 },
      { t: 0.2, p: V(0, 0.55, -16.75), yaw: Math.PI, pitch: -0.95, roll: 0.25 },
      // Off the console between the seats, over and back through the door
      { t: 0.42, p: V(0.08, -0.35, -15.9), yaw: Math.PI + 0.25, pitch: -0.4, roll: 1.2 },
      { t: 0.7, p: V(0.1, -0.55, -14.8), yaw: Math.PI - 0.35, pitch: 0.55, roll: 2.6 },
      { t: 0.95, p: V(0.08, -0.72, -14.0), yaw: Math.PI - 0.2, pitch: 1.15, roll: 0.5 },
      { t: 1.85, p: V(0.08, -0.74, -13.95), yaw: Math.PI - 0.15, pitch: 1.25, roll: 0.3 },
      { t: 2.45, p: V(0.02, FLOOR + eh * 0.6, -13.5), yaw: Math.PI, pitch: 0.25, roll: 0.05 },
      { t: SMASH, p: V(0, FLOOR + eh, -13.3), yaw: Math.PI, pitch: 0, roll: 0 }
    ];
    this.lines.push(
      { at: COME + 0.5, who: 'PILOT', text: 'WHAT THE— WHAT THE HELL WAS THAT?!', pitch: 0.8 },
      { at: COME + 1.6, who: 'RAVI', text: '...Hi.', pitch: 1.0 },
      { at: COME + SMASH + 0.4, who: 'RAVI', text: 'Sorry! SORRY. Wrong plane. Back door. BACK DOOR.', pitch: 1.0 }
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
    this.walker.cinematic = true;
    this.walker.update(dt, this.colliders);
    this.along(this.smashKeys, this.t);
    if (this.t > 0.42 && this.t - dt <= 0.42) {
      this.ctx.audio.bodyThud(0);
      this.shake = Math.max(this.shake, 1.1);
    }
    if (this.t >= SMASH) {
      this.stage = 'run';
      this.t = 0;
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
    this.shakeCam();
    w.camera.updateMatrixWorld(true);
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
    this.prompt.textContent = `${key}  —  OPEN THE DOOR`;
    this.prompt.style.opacity = near ? '1' : '0';
    if (near && this.ctx.input.wasPressed(Controls.key('interact'))) this.openDoor(near);
  }

  private openDoor(d: Door): void {
    const { audio } = this.ctx;
    this.stage = 'door';
    this.t = 0;
    this.door = d;
    this.prompt.style.opacity = '0';
    void audio;
    const w = this.walker;
    w.cinematic = true;
    const eh = w.eyeHeight;
    const from = V(w.position.x, FLOOR + eh, w.position.z);
    // Squared up to it; in on the lever; the door shoved out; into the doorway, down, and out
    const yaw = d.side < 0 ? Math.PI / 2 : -Math.PI / 2;
    const out = d.side;
    this.doorKeys = [
      { t: 0, p: from, yaw: w.yaw, pitch: w.pitch, roll: 0 },
      { t: 0.32, p: V(out * 1.02, FLOOR + eh, DOOR_ZC), yaw, pitch: -0.32, roll: 0 },
      { t: 0.8, p: V(out * 1.1, FLOOR + eh - 0.04, DOOR_ZC), yaw, pitch: -0.26, roll: 0 },
      { t: 1.05, p: V(out * 1.18, FLOOR + eh, DOOR_ZC), yaw, pitch: -0.08, roll: 0 },
      { t: 1.4, p: V(out * 1.52, FLOOR + eh, DOOR_ZC + 0.05), yaw: yaw + out * 0.08, pitch: -0.15, roll: 0 },
      { t: 1.65, p: V(out * 1.56, FLOOR + eh - 0.38, DOOR_ZC + 0.05), yaw: yaw + out * 0.1, pitch: -0.32, roll: 0 },
      { t: 2.0, p: V(out * 2.7, FLOOR + eh + 0.15, DOOR_ZC + 1.4), yaw: yaw + out * 0.3, pitch: -0.45, roll: out * 0.3 },
      { t: DOOR, p: V(out * 4.6, FLOOR + eh - 1.3, DOOR_ZC + 5.0), yaw: yaw + out * 0.6, pitch: -0.9, roll: out * 0.8 }
    ];
    this.beats.clear();
    this.handsRoot.visible = true;
  }

  /** Once, the first frame past `at`. */
  private beat(name: string, at: number, f: () => void): void {
    if (this.t >= at && !this.beats.has(name)) {
      this.beats.add(name);
      f();
    }
  }

  /**
   * His hands at the door, in the camera's frame: up to the lever and round
   * it, hauled up, flat on the door and shoved; on the frame either side as
   * he stands in the doorway; let go and thrown wide as he goes.
   */
  private doorHands(d: Door, pull: number): void {
    const t = this.t;
    const cam = this.walker.camera;
    cam.updateMatrixWorld(true);
    const handle = d.g.getObjectByName('handle')!;
    const hp = handle.getWorldPosition(PlaneEvent._a);
    const lever = cam.worldToLocal(hp.clone());
    const L = this.hands.l;
    const R = this.hands.r;
    const ease = (a: number, b: number): number => smooth(Math.min(1, Math.max(0, (t - a) / (b - a))));
    // Below the view to start
    const restL = V(-0.3, -0.7, -0.35);
    const restR = V(0.3, -0.7, -0.35);
    // On the lever: either side of its middle
    const onL = lever.clone().add(V(-0.09, 0.02 + pull * 0.1, 0.06));
    const onR = lever.clone().add(V(0.09, 0.02 + pull * 0.1, 0.06));
    // Flat on the door, shoving
    const pushL = V(-0.16, -0.08, -0.62);
    const pushR = V(0.18, -0.06, -0.62);
    // The frame either side
    const frameL = V(-0.46, 0.0, -0.48);
    const frameR = V(0.46, 0.02, -0.48);
    // Out wide as he goes
    const wideL = V(-0.42, -0.05, -0.42);
    const wideR = V(0.44, -0.02, -0.42);
    const at = (rest: THREE.Vector3, on: THREE.Vector3, push: THREE.Vector3, fr: THREE.Vector3, wide: THREE.Vector3, out: THREE.Vector3): void => {
      out.copy(rest).lerp(on, ease(0.1, 0.38));
      if (t > 0.78) out.lerp(push, ease(0.78, 0.92));
      if (t > 1.1) out.lerp(fr, ease(1.1, 1.38));
      if (t > 1.78) out.lerp(wide, ease(1.78, 2.0));
    };
    at(restL, onL, pushL, frameL, wideL, L.position);
    at(restR, onR, pushR, frameR, wideR, R.position);
    // Palms to the door, fingers up — round the lever, flat on the door, gripping the frame, spread
    for (const [h, s] of [
      [L, -1],
      [R, 1]
    ] as [THREE.Group, number][]) {
      const shake = t > 1.0 ? Math.sin(t * 31 + s) * 0.02 : 0;
      h.position.x += shake;
      h.rotation.set(Math.PI / 2 - 0.15, -s * 0.2, -s * (t > 1.1 && t < 1.78 ? 0.9 : 0.15), 'YXZ');
    }
    const grab = t < 0.78 ? ease(0.3, 0.42) : t < 1.1 ? 0 : t < 1.78 ? ease(1.25, 1.4) * 0.8 : 0;
    const shape = mixShape(HAND.open, HAND.fist, grab * 0.85);
    this.doorArms.shape('l', shape);
    this.doorArms.shape('r', shape);
    this.handsRoot.updateMatrixWorld(true);
    this.doorArms.update();
  }

  private updateDoor(dt: number): boolean {
    const d = this.door!;
    const w = this.walker;
    w.update(dt, this.colliders);
    this.along(this.doorKeys, this.t);
    const { audio } = this.ctx;
    // The lever hauled up, the door shoved out on its hinge — and the slipstream has it off
    const pull = smooth(Math.min(1, Math.max(0, (this.t - 0.42) / 0.3)));
    const handle = d.g.getObjectByName('handle');
    if (handle) handle.rotation.x = -pull * 1.2;
    this.beat('clunk', 0.6, () => {
      audio.carDoor(true, 0.5);
      this.shake = Math.max(this.shake, 0.4);
    });
    this.beat('hiss', 0.78, () => {
      audio.kickWhoosh();
      this.windK = 0.85;
    });
    if (!d.gone) d.g.rotation.y = d.side * 1.35 * smooth(Math.min(1, Math.max(0, (this.t - 0.8) / 0.25)));
    this.beat('torn', 1.05, () => {
      d.gone = true;
      d.v.set(d.side * 7, 1.5, 26);
      d.spin.set(2, 3 * d.side, 5);
      audio.carCrash(0, true);
      audio.kickWhoosh();
      this.shake = 1.4;
      this.windK = 1;
    });
    this.beat('line', 1.45, () => this.say('RAVI', 'Thanks for flying, I guess!', 1.0, 2));
    this.beat('jump', 1.68, () => {
      audio.kickWhoosh();
      this.shake = Math.max(this.shake, 0.9);
    });
    this.doorHands(d, pull);
    if (d.gone) {
      d.g.position.addScaledVector(d.v, dt);
      d.g.rotation.x += d.spin.x * dt;
      d.g.rotation.y += d.spin.y * dt;
      d.g.rotation.z += d.spin.z * dt;
      if (d.g.position.z > 40) d.g.visible = false;
    }
    if (this.t >= DOOR) {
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

  private updatePeople(dt: number): void {
    const look = this.walker.camera.position;
    for (const p of this.people) {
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
    const screen = SCREEN.clone().applyMatrix4(g.matrixWorld);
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

  /** Where he is in the sky right now, and which way he's facing (the cabin camera, put out in the world). */
  exitPose(pos: THREE.Vector3): number {
    const g = this.plane.group;
    g.updateMatrixWorld(true);
    pos.copy(this.walker.camera.position).applyMatrix4(g.matrixWorld);
    const f = V(0, 0, -1).applyQuaternion(this.walker.camera.quaternion).applyQuaternion(g.quaternion);
    return Math.atan2(-f.x, -f.z);
  }

  /** Move the airliner by `by` (the fall is put back on its own line; this goes with it). */
  shift(by: THREE.Vector3): void {
    this.plane.group.position.add(by);
  }

  /** Him out of it: it goes on its way, and is gone. */
  after(dt: number, camera: THREE.Vector3): void {
    if (this.stage !== 'out') return;
    this.afterT += dt;
    const g = this.plane.group;
    g.position.addScaledVector(this.heading, AIRSPEED * dt);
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

/** Two geometries as one (both non-indexed or both indexed, same attributes). */
function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const ai = a.toNonIndexed();
  const bi = b.toNonIndexed();
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const x = ai.getAttribute(name) as THREE.BufferAttribute;
    const y = bi.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(x.array.length + y.array.length);
    arr.set(x.array as Float32Array, 0);
    arr.set(y.array as Float32Array, x.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, x.itemSize));
  }
  return out;
}
