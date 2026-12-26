import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { InputManager } from './InputManager';
import type { AudioManager } from './AudioManager';
import type { GameEngine } from './GameEngine';
import { CameraFX } from './CameraFX';
import { Supplies } from './Supplies';
import { QuickMelee } from './QuickMelee';
import { FPSPlayer } from '../entities/FPSPlayer';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { FirstPersonArms, grip, mixGrip, HAND, type HandShape } from '../entities/RaviVisual';
// The Arsenal's magazines (pistol, shotgun tube, rifle), and the Uzis' (Levels 17 and 18)
const MAG_SIZE = 10;
const TUBE_SIZE = 8;
const QUAD_TUBE = 6;
const RIFLE_MAG = 30;
const UZI_MAG = 50;
import { buildVendingMachine, VEND_W, VEND_D, type VendingMachine } from '../environment/VendingMachine';
import { canIcon, crushedDrink, drinkCan, drinkWrap, DRINK_NAMES, DRINK_TINT, type DrinkKind } from '../environment/DrinkCans';
import type { Enemy } from '../entities/Enemy';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { ParticleManager } from '../fx/ParticleManager';

/**
 * Credits, the drinks machines, and the two drinks they sell.
 *
 * - Credits: any armed man who goes down has a one-in-five chance of leaving
 *   a credit chip where he fell (the same rule as a Deadbull), and walking
 *   over it picks it up.
 * - The machines stand in the quiet corners of every level he's on foot in.
 *   E at one opens it; a drink is three credits. What he buys he carries.
 * - J held brings up the wheel; let go over a drink and he drinks it, the
 *   same way he drinks a Deadbull.
 * - Frenzy Cola: thirty seconds of never running dry.
 * - Amped: thirty seconds of a faster run and no guns at all, just his
 *   hands — a clap (left click) that throws everyone in front of him away.
 *
 * Global, like the Deadbulls and the quick attack: the engine hands this the
 * scene every frame, and it finds what it needs in it. A level's machines are
 * in SPOTS, under the title the level is loaded with.
 *
 * The run's credits and drinks are kept like its Deadbulls: put back to what
 * he had at the last checkpoint when he's put back there.
 */

/** A machine's place: on the floor at (x, y, z), its front facing `ry` (0 = +Z, π/2 = +X). */
interface Spot {
  x: number;
  y: number;
  z: number;
  ry: number;
}
const S = (x: number, y: number, z: number, ry: number): Spot => ({ x, y, z, ry });
/** Which way its front faces: toward +Z, +X, −Z, −X. */
const PZ = 0;
const PX = Math.PI / 2;
const NZ = Math.PI;
const NX = -Math.PI / 2;

/**
 * Each level's machines, under its title: one where he starts or comes back
 * to after a checkpoint (a quiet corner before it starts), and the rest spread
 * through it, each with its back to a wall and room in front. Not in the
 * cave (no wall to stand one against), the plane (no room in the aisle) or
 * the levels he isn't on foot in.
 */
export const SPOTS: Record<string, Spot[]> = {
  'THE CALL FLOOR': [S(-5.5, 0, 2.44, NZ)],
  'TESTING RANGE': [S(17.4, 0, 7, NX)],
  'LEVEL 2 — RAVI-CALL SYSTEMS': [S(-17.63, 0, -4.1, PX), S(11.74, 0, -11.41, NX), S(4.59, 0, 11.74, NZ)],
  'LEVEL 3 — THE OTHER FLOOR': [S(-31.12, 0, -1.63, PZ), S(12.43, 0, -11.12, NX), S(-6.62, 0, 7.43, NZ)],
  'LEVEL 4 — LIGHTS OUT': [S(-37.12, 0, 1.63, NZ), S(14.88, 0, -12.43, PZ), S(-15.62, 0, -12.43, PZ)],
  'THE SERVICE LIFT': [S(156.38, 0, 14.43, NZ)],
  'LEVEL 6 — THE BOSS': [S(2.05, 0, -0.24, NX)],
  'LEVEL 7 — THE TOP FLOOR': [S(23.88, 0, 32.65, NZ), S(0.57, 0, 10.18, PX)],
  'LEVEL 8 — STAIRWELL B': [S(0.7, 35.2, 0.45, PZ)],
  'LEVEL 9 — THE PARKING LOT': [S(-0.45, 0, 8.5, NX), S(-60.5, 0, 41.55, NZ)],
  'LEVEL 12 — THE EXTERMINATOR COLLECTIVE': [S(10.55, 0, -5, NX), S(-1.5, 0, -92.5, PX), S(8.5, 0, -129.5, PX)],
  'LEVEL 13 — THE UNDERWORKS': [S(-132.55, 29.25, 0, PX), S(-61.5, 46, -28.45, NZ)],
  'LEVEL 14 — THE LABORATORY': [S(-11.4, 0, -3, PX), S(11.4, 0, -5, NX)],
  'LEVEL 15 — THE PORTAL ROOM': [S(-11.15, 0, 14.54, PZ), S(4.67, 0, -16.65, NX)],
  'LEVEL 16 — THE FAR SIDE': [S(4.65, 0.722, 134, PX)],
  'LEVEL 17 — THE B WING': [S(-3.45, 0.14, -1.1, PX), S(0.4, 0.14, 4.85, NZ)],
  'LEVEL 18 — THE LIFT LOBBY': [S(-8.55, 0, 2.5, PX), S(2.5, 0, -8.55, PZ)]
};

const COST = 3;
const DROP_CHANCE = 0.2;
const FRENZY_T = 30;
const AMPED_T = 30;
const AMPED_SPEED = 1.6;
const CLAP_REACH = 11;
const CLAP_CONE = Math.cos(THREE.MathUtils.degToRad(40));
const CLAP_COOLDOWN = 0.75;
/** How fast the clap's wave goes out (m/s): eleven metres in about a third of a second. */
const WAVE_SPEED = 32;
/** How long the rings of the wave last, seconds. */
const RING_LIFE = 0.5;

interface Host {
  scene?: THREE.Scene;
  player?: FPSPlayer;
  level?: { colliders: Collider[]; shootables: THREE.Object3D[] };
  world?: CANNON.World;
  checkpoint?: number;
  killEnemy?: (e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, byPlayer: boolean, headshot: boolean, part?: string, impulse?: number, opts?: { wound?: boolean; keepWeapon?: boolean }) => void;
  wallBetween?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  arsenal?: { ammo: number; shells: number; quadShells: number; rifleAmmo: number };
  particles?: ParticleManager;
  ammo?: number | { l: number; r: number };
}

interface Chip {
  obj: THREE.Group;
  vy: number;
  floor: number;
  t: number;
}
interface Placed {
  vm: VendingMachine;
  /** Where he stands to use it, and the way its front faces. */
  front: THREE.Vector3;
  dir: THREE.Vector3;
  shown: string;
}
interface Falling {
  obj: THREE.Object3D;
  m: Placed;
  from: THREE.Vector3;
  t: number;
  coil: THREE.Object3D | null;
}
interface Tossed {
  obj: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  floor: number;
  t: number;
  bounced: boolean;
}
/** A clap's wave going out: where it started, how long ago, and who it's still to reach (nearest first, `d` metres off). */
interface Wave {
  t: number;
  eye: THREE.Vector3;
  hits: { e: Enemy; d: number }[];
}

const kinds: DrinkKind[] = ['frenzy', 'amped'];

export class Vending {
  private static engine: GameEngine | null = null;
  private static input: InputManager | null = null;
  private static audio: AudioManager | null = null;

  // ---- The run's purse and bag
  static credits = 0;
  static drinks: Record<DrinkKind, number> = { frenzy: 0, amped: 0 };
  private static saved = { credits: 0, frenzy: 0, amped: 0 };
  private static died = false;
  private static lastCp: number | null = null;

  // ---- This scene's
  private static label = '';
  private static host: Host | null = null;
  private static frames = 0;
  private static placed = false;
  private static machines: Placed[] = [];
  private static chips: Chip[] = [];
  private static falling: Falling[] = [];
  private static tossed: Tossed[] = [];
  private static wave: Wave | null = null;
  private static near: Placed | null = null;

  // ---- The menu and the wheel
  private static menu: { m: Placed; sel: number; x: number; el: HTMLElement } | null = null;
  private static wheel: { x: number; y: number; sel: number; el: HTMLElement; slow: number } | null = null;

  // ---- The drink in his hand, and what it's doing to him
  private static vms: Partial<Record<DrinkKind, DrinkViewmodel>> = {};
  private static vmCam: THREE.Camera | null = null;
  private static drinking: DrinkKind | null = null;
  static frenzy = 0;
  static amped = 0;
  private static clap: { t: number; struck: boolean } | null = null;
  private static clapCd = 0;
  private static hands: AmpedHands | null = null;
  private static hidden: THREE.Object3D[] = [];

  // ---- The HUD
  private static hudEl: HTMLElement | null = null;
  private static hudShown = '';
  private static promptEl: HTMLElement | null = null;
  private static boostEl: HTMLElement | null = null;
  private static tintEl: HTMLElement | null = null;

  static init(engine: GameEngine, input: InputManager, audio: AudioManager): void {
    Vending.engine = engine;
    Vending.input = input;
    Vending.audio = audio;
    Supplies.onDeath = (at, civilian) => Vending.enemyDied(at, civilian);
    if (!document.getElementById('vending-css')) {
      const s = document.createElement('style');
      s.id = 'vending-css';
      s.textContent = CSS;
      document.head.appendChild(s);
    }
  }

  /** A new game, or a level picked from the menu: an empty purse and an empty bag. */
  static newRun(): void {
    Vending.credits = 0;
    Vending.drinks = { frenzy: 0, amped: 0 };
    Vending.saved = { credits: 0, frenzy: 0, amped: 0 };
    Vending.died = false;
  }

  /** What a save keeps: what dying would put back. */
  static get kept(): { credits: number; frenzy: number; amped: number } {
    return { ...Vending.saved };
  }

  /** A saved game picked back up. */
  static restore(s: { credits: number; frenzy: number; amped: number }): void {
    Vending.credits = s.credits;
    Vending.drinks = { frenzy: s.frenzy, amped: s.amped };
    Vending.save();
    Vending.died = false;
  }

  static onSceneChange(label = ''): void {
    if (Vending.died) {
      Vending.credits = Vending.saved.credits;
      Vending.drinks = { frenzy: Vending.saved.frenzy, amped: Vending.saved.amped };
    } else Vending.save();
    Vending.died = false;
    Vending.lastCp = null;
    Vending.label = label;
    Vending.host = null;
    Vending.frames = 0;
    Vending.placed = false;
    Vending.machines = [];
    Vending.chips = [];
    Vending.falling = [];
    Vending.tossed = [];
    Vending.wave = null;
    if (Vending.rings) Vending.rings.air.visible = Vending.rings.floor.visible = false;
    Vending.near = null;
    Vending.closeMenu(true);
    Vending.closeWheel(true);
    for (const k of kinds) Vending.vms[k]?.root.removeFromParent();
    Vending.vms = {};
    Vending.vmCam = null;
    Vending.drinking = null;
    Vending.endBoosts(true);
    Vending.hands?.dispose();
    Vending.hands = null;
    Vending.hudEl = null;
    Vending.hudShown = '';
    Vending.promptEl = null;
    Vending.boostEl?.remove();
    Vending.boostEl = null;
    Vending.tintEl?.remove();
    Vending.tintEl = null;
    if (Vending.input) Vending.input.vendBlock = false;
    FPSPlayer.hold = false;
  }

  private static save(): void {
    Vending.saved = { credits: Vending.credits, frenzy: Vending.drinks.frenzy, amped: Vending.drinks.amped };
  }

  /** A man down (Supplies passes them on): maybe a chip where he fell. */
  static enemyDied(at: THREE.Vector3, civilian: boolean): void {
    if (civilian || Vending.frames < 30 || !Vending.host?.scene) return;
    if (Math.random() < DROP_CHANCE) Vending.dropChip(at);
  }

  /** A level's with the guns and the hands: a player with a camera, and its own way of killing. */
  private static usable(h: Host): boolean {
    if ((h as { constructor?: { noVending?: boolean } }).constructor?.noVending) return false;
    const p = h.player;
    return !!(p && p.camera && h.scene && typeof h.killEnemy === 'function');
  }

  // ------------------------------------------------------------------ frame

  /** Before the scene's update: the keys and the clicks that are ours this frame. */
  static preUpdate(sceneObj: object | null): void {
    const input = Vending.input;
    if (!sceneObj || !input) return;
    const h = sceneObj as Host;
    Vending.host = h;
    const p = h.player;
    const ok = Vending.usable(h) && !!p && p.alive && !p.cinematic && !p.kicking && input.pointerLocked;
    if (!ok) {
      if (Vending.menu) Vending.closeMenu();
      if (Vending.wheel) Vending.closeWheel();
    }
    Vending.topUp(h);

    // The machine's menu
    if (Vending.menu) {
      const d = input.consumeMouseDelta();
      const mm = Vending.menu;
      mm.x = THREE.MathUtils.clamp(mm.x + d.dx / 260, -1, 1);
      let sel = mm.x < 0 ? 0 : 1;
      if (input.wasPressed('KeyA') || input.wasPressed('ArrowLeft')) {
        sel = 0;
        mm.x = -0.5;
      }
      if (input.wasPressed('KeyD') || input.wasPressed('ArrowRight')) {
        sel = 1;
        mm.x = 0.5;
      }
      if (sel !== mm.sel) {
        mm.sel = sel;
        Vending.audio?.vendClick();
        Vending.renderMenuSel();
      }
      Vending.menuCursor();
      if (input.takeClick()) Vending.buy(kinds[mm.sel]);
      if (input.consume('KeyE') || input.consume('KeyJ')) Vending.closeMenu();
    } else if (ok && Vending.near && !Vending.drinking && !Vending.wheel && !Vending.clap && input.consume('KeyE')) {
      Vending.openMenu(Vending.near);
    }

    // The wheel: J held
    if (!Vending.menu && ok) {
      if (!Vending.wheel && input.isDown('KeyJ') && !Vending.drinking && !QuickMelee.busy) Vending.openWheel();
      if (Vending.wheel) {
        const d = input.consumeMouseDelta();
        const w = Vending.wheel;
        w.x += d.dx;
        w.y += d.dy;
        const r = Math.hypot(w.x, w.y);
        if (r > 140) {
          w.x *= 140 / r;
          w.y *= 140 / r;
        }
        const sel = r > 24 ? (w.x < 0 ? 0 : 1) : -1;
        if (sel !== w.sel) {
          w.sel = sel;
          if (sel >= 0) Vending.audio?.vendClick();
        }
        Vending.renderWheel();
        if (!input.isDown('KeyJ')) {
          const pick = w.sel;
          Vending.closeWheel();
          if (pick >= 0) Vending.drink(kinds[pick], h);
        }
      }
    }

    // Amped: the click is a clap
    if (ok && Vending.amped > 0 && !Vending.drinking && !Vending.menu && !Vending.wheel && !QuickMelee.busy) {
      if (input.takeClick() && !Vending.clap && Vending.clapCd <= 0) Vending.startClap();
    }

    input.vendBlock = !!(Vending.menu || Vending.wheel || Vending.drinking || Vending.amped > 0);
    FPSPlayer.hold = !!Vending.menu;
  }

  /** After the scene's update. `dt` is the world's (slowed with it), `real` the wall clock's. */
  static update(dt: number, real: number, sceneObj: object | null): void {
    if (!sceneObj) return;
    const h = sceneObj as Host;
    Vending.host = h;
    Vending.frames++;
    const p = h.player;
    // The checkpoint, and dying
    const cp = h.checkpoint;
    if (typeof cp === 'number') {
      if (Vending.lastCp !== null && cp > Vending.lastCp) Vending.save();
      Vending.lastCp = cp;
    }
    if (p && !p.alive) {
      Vending.died = true;
      if (Vending.frenzy > 0 || Vending.amped > 0) Vending.endBoosts(false);
      if (Vending.drinking) {
        Vending.vms[Vending.drinking]?.abort();
        Vending.drinking = null;
      }
    }
    if (!h.scene) return;
    if (!Vending.placed && p) Vending.place(h);
    Vending.topUp(h);

    Vending.updateChips(dt, h);
    Vending.updateMachines(dt, real, h);
    Vending.updateTossed(dt);
    Vending.updateFx(dt, h);

    // The drink in his hand
    if (Vending.drinking && p) {
      const vm = Vending.vms[Vending.drinking];
      if (vm) vm.update(dt, p);
    }
    // The boosts running down
    if (Vending.frenzy > 0) {
      Vending.frenzy -= dt;
      if (Vending.frenzy <= 0) {
        Vending.frenzy = 0;
        Vending.audio?.boostOff();
      }
    }
    if (Vending.amped > 0) {
      Vending.amped -= dt;
      if (Vending.amped <= 0) {
        Vending.amped = 0;
        FPSPlayer.speedScale = 1;
        Vending.audio?.boostOff();
      }
    }
    Vending.clapCd -= dt;
    Vending.updateHands(dt, h);
    Vending.updateHud(h);
  }

  /** Just before the frame's drawn: the guns out of sight while he's drinking or Amped. */
  static beforeRender(sceneObj: object | null): void {
    Vending.hidden.length = 0;
    if (!sceneObj || QuickMelee.busy) return;
    if (!Vending.drinking && Vending.amped <= 0) return;
    const cam = (sceneObj as Host).player?.camera;
    if (!cam) return;
    const keep = new Set<THREE.Object3D>();
    if (Vending.drinking) {
      const vm = Vending.vms[Vending.drinking];
      if (vm) keep.add(vm.root);
    }
    if (Vending.hands) keep.add(Vending.hands.root);
    for (const c of cam.children) {
      if (keep.has(c) || !c.visible || (c as THREE.Light).isLight) continue;
      let lit = false;
      c.traverse((o) => {
        if ((o as THREE.Light).isLight) lit = true;
      });
      if (lit) continue;
      c.visible = false;
      Vending.hidden.push(c);
    }
  }

  static afterRender(): void {
    for (const c of Vending.hidden) c.visible = true;
    Vending.hidden.length = 0;
  }

  // ------------------------------------------------------------------ machines

  private static place(h: Host): void {
    Vending.placed = true;
    const spots = SPOTS[Vending.label];
    if (!spots || !Vending.usable(h)) return;
    for (const s of spots) Vending.addMachine(h, s);
  }

  /** One machine into the level: its model, a collider for him, a body for the falling dead, a face for bullets. */
  static addMachine(h: Host, s: Spot): void {
    const scene = h.scene!;
    const vm = buildVendingMachine();
    vm.group.position.set(s.x, s.y, s.z);
    vm.group.rotation.y = s.ry;
    scene.add(vm.group);
    vm.group.updateMatrixWorld(true);
    const dir = new THREE.Vector3(Math.sin(s.ry), 0, Math.cos(s.ry));
    const front = new THREE.Vector3(s.x, s.y, s.z).addScaledVector(dir, VEND_D / 2 + 0.55);
    // His collider: the footprint, square to the world (a machine's set square to its wall)
    const c = Math.abs(Math.cos(s.ry));
    const sn = Math.abs(Math.sin(s.ry));
    const hx = (VEND_W / 2) * c + (VEND_D / 2) * sn;
    const hz = (VEND_W / 2) * sn + (VEND_D / 2) * c;
    const box = new THREE.Box3(new THREE.Vector3(s.x - hx, s.y, s.z - hz), new THREE.Vector3(s.x + hx, s.y + 1.94, s.z + hz));
    h.level?.colliders.push({ box });
    if (h.world) {
      h.world.addBody(
        new CANNON.Body({
          type: CANNON.Body.STATIC,
          shape: new CANNON.Box(new CANNON.Vec3(hx, 0.97, hz)),
          position: new CANNON.Vec3(s.x, s.y + 0.97, s.z)
        })
      );
    }
    if (h.level) {
      const face = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 1.94, hz * 2), new THREE.MeshBasicMaterial({ visible: false }));
      face.position.set(s.x, s.y + 0.97, s.z);
      scene.add(face);
      face.updateMatrixWorld(true);
      h.level.shootables.push(face);
    }
    const m: Placed = { vm, front, dir, shown: '' };
    Vending.machines.push(m);
    Vending.drawScreen(m);
  }

  /** Draw the machines or don't, for a level that hides the part of itself they stand in. */
  static show(on: boolean): void {
    for (const m of Vending.machines) m.vm.group.visible = on;
  }

  /** The machine's little display: his credits, the price. */
  private static drawScreen(m: Placed): void {
    const key = `${Vending.credits}|${Vending.menu?.m === m ? 1 : 0}`;
    if (key === m.shown) return;
    m.shown = key;
    const g = m.vm.screen.canvas.getContext('2d')!;
    const lit = Vending.menu?.m === m;
    g.fillStyle = '#04110d';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(80,255,190,0.06)';
    for (let y = 0; y < 128; y += 3) g.fillRect(0, y, 256, 1);
    g.fillStyle = lit ? '#7dffcf' : '#3fd39c';
    g.shadowColor = '#3fffb0';
    g.shadowBlur = lit ? 12 : 6;
    g.font = 'bold 22px monospace';
    g.textAlign = 'left';
    g.fillText('CREDIT', 16, 34);
    g.font = 'bold 64px monospace';
    g.textAlign = 'right';
    g.fillText(String(Vending.credits).padStart(2, '0'), 240, 100);
    g.font = 'bold 18px monospace';
    g.textAlign = 'left';
    g.fillText(`${COST} / CAN`, 16, 112);
    g.shadowBlur = 0;
    m.vm.screen.tex.needsUpdate = true;
  }

  private static updateMachines(dt: number, real: number, h: Host): void {
    const p = h.player;
    // Which one he's at: close, in front of it, and facing it
    let near: Placed | null = null;
    if (p && p.alive && !p.cinematic) {
      const fwd = p.forwardDir(new THREE.Vector3()).setY(0).normalize();
      for (const m of Vending.machines) {
        const dx = p.position.x - m.front.x;
        const dz = p.position.z - m.front.z;
        if (dx * dx + dz * dz > 1.25 * 1.25 || Math.abs(p.position.y - m.front.y) > 1.2) continue;
        if (fwd.dot(m.dir) > -0.35) continue;
        near = m;
      }
    }
    Vending.near = near;
    for (const m of Vending.machines) Vending.drawScreen(m);
    // A can on its way down to the bay: off the coil, forward, and down
    for (let i = Vending.falling.length - 1; i >= 0; i--) {
      const f = Vending.falling[i];
      f.t += real;
      const t = f.t;
      if (f.coil) f.coil.rotation.z = -Math.min(1, t / 0.45) * Math.PI * 2;
      const bay = f.m.vm.bay;
      if (t < 0.45) {
        f.obj.position.copy(f.from).add(new THREE.Vector3(0, 0, (t / 0.45) * 0.115));
        f.obj.rotation.x = 0;
      } else {
        const k = Math.min(1, (t - 0.45) / 0.22);
        f.obj.position.set(THREE.MathUtils.lerp(f.from.x, bay.x, k), THREE.MathUtils.lerp(f.from.y, bay.y, k * k), THREE.MathUtils.lerp(f.from.z + 0.115, bay.z, k));
        f.obj.rotation.x = k * 1.4;
        f.obj.rotation.z = k * 0.4;
      }
      // The flap swings in as he reaches for it, and the can's his
      const fl = f.m.vm.flap;
      fl.rotation.x = t > 0.9 ? -Math.sin(Math.min(1, (t - 0.9) / 0.5) * Math.PI) * 0.9 : 0;
      if (t > 1.25) f.obj.visible = false;
      if (t > 1.45) {
        f.obj.removeFromParent();
        fl.rotation.x = 0;
        Vending.falling.splice(i, 1);
      }
    }
    void dt;
    // The prompt
    Vending.prompt(near && !Vending.menu && !Vending.drinking ? 'VENDING' : null);
  }

  private static prompt(text: string | null): void {
    if (!Vending.promptEl || !Vending.promptEl.isConnected) {
      const hud = document.getElementById('hud');
      if (!hud) return;
      const el = document.createElement('div');
      el.className = 'hud-prompt vend-prompt';
      hud.appendChild(el);
      Vending.promptEl = el;
    }
    const el = Vending.promptEl;
    if (text) {
      if (el.dataset.t !== text) {
        el.dataset.t = text;
        el.innerHTML = `<span class="key">E</span>${text}`;
      }
      el.classList.add('show');
    } else el.classList.remove('show');
  }

  // ------------------------------------------------------------------ the buy menu

  private static openMenu(m: Placed): void {
    const root = Vending.engine?.uiRoot ?? document.body;
    const el = document.createElement('div');
    el.className = 'vend-menu';
    el.innerHTML = `
      <div class="vm-panel">
        <div class="vm-top">
          <div class="vm-brand">COLDLINE<span>500</span></div>
          <div class="vm-credits"><i class="chip"></i><b>${Vending.credits}</b><em>CREDITS</em></div>
        </div>
        <div class="vm-items">
          ${kinds
            .map(
              (k, i) => `
            <div class="vm-item ${k}" data-i="${i}" style="--tint:${DRINK_TINT[k]}">
              <div class="vm-shelf"></div>
              <img class="vm-can" src="${canIcon(k)}" alt="">
              <div class="vm-name">${DRINK_NAMES[k]}</div>
              <div class="vm-eff">${k === 'frenzy' ? `Unlimited ammo &middot; ${FRENZY_T}s` : `Speed &middot; Dust clap &middot; no guns &middot; ${AMPED_T}s`}</div>
              <div class="vm-foot">
                <span class="vm-price"><i class="chip"></i>${COST}</span>
                <span class="vm-own">CARRYING <b>${Vending.drinks[k]}</b></span>
              </div>
            </div>`
            )
            .join('')}
        </div>
        <div class="vm-keys"><span><b>CLICK</b> BUY</span><span><b>A</b><b>D</b> CHOOSE</span><span><b>J</b> DRINK</span><span><b>E</b> CLOSE</span></div>
      </div>
      <div class="vm-cursor"></div>`;
    root.appendChild(el);
    Vending.menu = { m, sel: 0, x: -0.4, el };
    Vending.renderMenuSel();
    Vending.audio?.vendClick();
    requestAnimationFrame(() => el.classList.add('in'));
  }

  private static closeMenu(silent = false): void {
    const mm = Vending.menu;
    if (!mm) return;
    Vending.menu = null;
    FPSPlayer.hold = false;
    mm.el.classList.remove('in');
    mm.el.classList.add('out');
    setTimeout(() => mm.el.remove(), silent ? 0 : 180);
    if (!silent) Vending.audio?.vendClick();
  }

  private static renderMenuSel(): void {
    const mm = Vending.menu;
    if (!mm) return;
    mm.el.querySelectorAll<HTMLElement>('.vm-item').forEach((it, i) => it.classList.toggle('sel', i === mm.sel));
  }

  private static menuCursor(): void {
    const mm = Vending.menu;
    if (!mm) return;
    const cur = mm.el.querySelector<HTMLElement>('.vm-cursor');
    if (cur) cur.style.transform = `translate(calc(-50% + ${mm.x * 230}px), 40px)`;
  }

  private static buy(k: DrinkKind): void {
    const mm = Vending.menu;
    if (!mm) return;
    const item = mm.el.querySelectorAll<HTMLElement>('.vm-item')[kinds.indexOf(k)];
    if (Vending.credits < COST) {
      Vending.audio?.vendDenied();
      const c = mm.el.querySelector<HTMLElement>('.vm-credits');
      if (c) {
        c.classList.remove('no');
        void c.offsetWidth;
        c.classList.add('no');
      }
      return;
    }
    Vending.credits -= COST;
    Vending.drinks[k]++;
    Vending.audio?.vendClick();
    Vending.audio?.vendDrop();
    // Down off its coil into the bay
    const m = mm.m;
    const slots = m.vm.slots[k];
    const si = Math.floor(Math.random() * slots.length);
    const can = drinkCan(k);
    can.scale.setScalar(1.15);
    can.position.copy(slots[si]).add(new THREE.Vector3(0, 0, 0.02));
    m.vm.group.add(can);
    const coil = m.vm.coils.find((c) => c.kind === k && c.index === si)?.obj ?? null;
    Vending.falling.push({ obj: can, m, from: can.position.clone(), t: 0, coil });
    // The menu: the purse, the count, a pop on the one bought
    const cr = mm.el.querySelector('.vm-credits b');
    if (cr) cr.textContent = String(Vending.credits);
    const own = item?.querySelector('.vm-own b');
    if (own) own.textContent = String(Vending.drinks[k]);
    if (item) {
      item.classList.remove('bought');
      void item.offsetWidth;
      item.classList.add('bought');
    }
  }

  // ------------------------------------------------------------------ the wheel

  private static openWheel(): void {
    const root = Vending.engine?.uiRoot ?? document.body;
    const el = document.createElement('div');
    el.className = 'vend-wheel';
    el.innerHTML = `
      <div class="vw-ring">
        ${kinds
          .map(
            (k, i) => `
          <div class="vw-seg ${i ? 'r' : 'l'}${Vending.drinks[k] ? '' : ' empty'}" style="--tint:${DRINK_TINT[k]}">
            <img src="${canIcon(k)}" alt="">
            <b>${DRINK_NAMES[k]}</b>
            <span>&times;${Vending.drinks[k]}</span>
          </div>`
          )
          .join('')}
        <div class="vw-hub"><div class="vw-needle"></div><span>J</span></div>
      </div>`;
    root.appendChild(el);
    // The world slows while he chooses
    const eng = Vending.engine;
    let slow = 0;
    if (eng && eng.timeScale === 1) {
      slow = 0.3;
      eng.timeScale = slow;
    }
    Vending.wheel = { x: 0, y: 0, sel: -1, el, slow };
    requestAnimationFrame(() => el.classList.add('in'));
  }

  private static closeWheel(silent = false): void {
    const w = Vending.wheel;
    if (!w) return;
    Vending.wheel = null;
    const eng = Vending.engine;
    if (eng && w.slow && eng.timeScale === w.slow) eng.timeScale = 1;
    w.el.classList.remove('in');
    setTimeout(() => w.el.remove(), silent ? 0 : 140);
  }

  private static renderWheel(): void {
    const w = Vending.wheel;
    if (!w) return;
    w.el.querySelectorAll<HTMLElement>('.vw-seg').forEach((s, i) => s.classList.toggle('sel', i === w.sel));
    const n = w.el.querySelector<HTMLElement>('.vw-needle');
    if (n) {
      const r = Math.hypot(w.x, w.y);
      n.style.opacity = r > 24 ? '1' : '0';
      n.style.transform = `rotate(${Math.atan2(w.y, w.x)}rad)`;
    }
  }

  // ------------------------------------------------------------------ drinking

  /** A drink straight from a button (the testing range's touch tray): as if it had been picked off the wheel. */
  static quickDrink(k: DrinkKind): void {
    const h = Vending.host;
    const input = Vending.input;
    const p = h?.player;
    if (!h || !input || !p || !Vending.usable(h) || !p.alive || p.cinematic || p.kicking || !input.pointerLocked) return;
    if (Vending.menu || Vending.wheel || Vending.drinking || Vending.clap || QuickMelee.busy) return;
    Vending.drink(k, h);
  }

  private static drink(k: DrinkKind, h: Host): void {
    const p = h.player;
    if (!p || Vending.drinking) return;
    if (Vending.drinks[k] <= 0) {
      Vending.audio?.vendDenied();
      return;
    }
    if (Vending.vmCam !== p.camera) {
      for (const kk of kinds) Vending.vms[kk]?.root.removeFromParent();
      Vending.vms = {};
      Vending.vmCam = p.camera;
    }
    let vm = Vending.vms[k];
    if (!vm) {
      vm = new DrinkViewmodel(p.camera, drinkWrap(k, 4));
      const audio = Vending.audio;
      vm.onEvent = (e, i) => {
        if (e === 'crack') audio?.canCrack();
        else if (e === 'gulp') audio?.gulp(i);
        else if (e === 'heal') Vending.boost(k);
        else if (e === 'crush') audio?.canCrush();
        else if (e === 'toss') Vending.toss(k, vm!.tossPose());
        else if (e === 'done') Vending.drinking = null;
      };
      Vending.vms[k] = vm;
    }
    if (!vm.start(true)) return;
    Vending.drinks[k]--;
    Vending.drinking = k;
    if (Vending.clap) Vending.clap = null;
  }

  private static boost(k: DrinkKind): void {
    Vending.audio?.boostOn(k === 'amped');
    if (k === 'frenzy') Vending.frenzy = FRENZY_T;
    else {
      Vending.amped = AMPED_T;
      FPSPlayer.speedScale = AMPED_SPEED;
    }
    CameraFX.kick('pistol');
  }

  private static endBoosts(silent: boolean): void {
    if (!silent && (Vending.frenzy > 0 || Vending.amped > 0)) Vending.audio?.boostOff();
    Vending.frenzy = 0;
    Vending.amped = 0;
    Vending.clap = null;
    FPSPlayer.speedScale = 1;
  }

  /** Frenzy: whatever he's holding, full. (Before the scene fires and after, so a shot never takes one off for long.) */
  private static topUp(h: Host): void {
    if (Vending.frenzy <= 0 || !h.player?.alive) return;
    const a = h.arsenal;
    if (a) {
      a.ammo = MAG_SIZE;
      a.shells = TUBE_SIZE;
      a.quadShells = QUAD_TUBE;
      a.rifleAmmo = RIFLE_MAG;
    }
    if (typeof h.ammo === 'number') h.ammo = MAG_SIZE;
    else if (h.ammo && typeof h.ammo === 'object' && 'l' in h.ammo) {
      h.ammo.l = UZI_MAG;
      h.ammo.r = UZI_MAG;
    }
  }

  private static toss(k: DrinkKind, pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; velocity: THREE.Vector3 }): void {
    const scene = Vending.host?.scene;
    if (!scene) return;
    const obj = crushedDrink(k);
    obj.position.copy(pose.position);
    obj.quaternion.copy(pose.quaternion);
    scene.add(obj);
    const floor = Supplies.groundBelow(scene, pose.position.clone().add(new THREE.Vector3(0, 0.2, 0))) ?? pose.position.y - 1.4;
    Vending.tossed.push({ obj, vel: pose.velocity.clone(), spin: new THREE.Vector3(Math.random() * 14 - 7, Math.random() * 10 - 5, Math.random() * 14 - 7), floor, t: 0, bounced: false });
  }

  private static updateTossed(dt: number): void {
    for (let i = Vending.tossed.length - 1; i >= 0; i--) {
      const c = Vending.tossed[i];
      c.t += dt;
      const o = c.obj;
      if (c.vel.lengthSq() > 0) {
        c.vel.y -= 16 * dt;
        o.position.addScaledVector(c.vel, dt);
        o.rotation.x += c.spin.x * dt;
        o.rotation.y += c.spin.y * dt;
        o.rotation.z += c.spin.z * dt;
        if (o.position.y <= c.floor + 0.03) {
          o.position.y = c.floor + 0.03;
          if (!c.bounced && c.vel.y < -2) {
            c.bounced = true;
            c.vel.set(c.vel.x * 0.35, -c.vel.y * 0.3, c.vel.z * 0.35);
            c.spin.multiplyScalar(0.4);
          } else {
            c.vel.set(0, 0, 0);
            // Lying on its side
            o.rotation.set(Math.PI / 2, o.rotation.y, 0);
          }
        }
      }
      if (c.t > 25) {
        o.removeFromParent();
        Vending.tossed.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ Amped

  private static startClap(): void {
    Vending.clap = { t: 0, struck: false };
    Vending.clapCd = CLAP_COOLDOWN;
    Vending.audio?.punchSwish();
  }

  private static updateHands(dt: number, h: Host): void {
    const p = h.player;
    const on = Vending.amped > 0 && !Vending.drinking && !!p && p.alive;
    if (on && (!Vending.hands || Vending.hands.camera !== p!.camera)) {
      Vending.hands?.dispose();
      Vending.hands = new AmpedHands(p!.camera);
      Vending.warmClap(h);
    }
    const hands = Vending.hands;
    if (!hands) return;
    hands.root.visible = on && !QuickMelee.busy;
    if (!on) {
      Vending.clap = null;
      return;
    }
    const c = Vending.clap;
    if (c) {
      c.t += dt;
      if (!c.struck && c.t >= AmpedHands.IMPACT) {
        c.struck = true;
        Vending.dustClap(h);
      }
      if (c.t >= AmpedHands.TOTAL) Vending.clap = null;
    }
    hands.update(Vending.clap ? Vending.clap.t : -1);
  }

  /**
   * The clap: a shockwave of air and dust out ahead of him. Everyone in front
   * of him, out to eleven metres, is thrown off their feet as the wave
   * reaches them (not all on the one frame: the nearest first).
   */
  private static dustClap(h: Host): void {
    const p = h.player!;
    Vending.audio?.dustClap();
    CameraFX.kick('quad');
    const eye = p.eyePosition();
    const fwd = p.forwardDir(new THREE.Vector3()).setY(0).normalize();
    const from = Vending.hands ? Vending.hands.palms() : eye.clone().addScaledVector(fwd, 0.4).add(new THREE.Vector3(0, -0.3, 0));
    const floorY = p.position.y;
    // What it looks like: the ring of pushed air, the one along the floor, and the dust
    Vending.shockwave(h, from, fwd, floorY);
    h.particles?.clapWave(from, fwd, CLAP_REACH, floorY);
    Vending.pressure();
    // Who it takes
    const found = new Set<Enemy>();
    h.scene!.traverse((o) => {
      const e = o.userData.enemy as Enemy | undefined;
      if (e) found.add(e);
    });
    const hits: Wave['hits'] = [];
    for (const e of found) {
      if (!e.alive || e.beingExecuted || e.civilian || e.boss || !e.root.visible) continue;
      const to = e.position.clone().sub(p.position);
      if (Math.abs(to.y) > 3) continue;
      to.y = 0;
      const d = to.length();
      if (d > CLAP_REACH) continue;
      if (d > 0.4 && to.normalize().dot(fwd) < CLAP_CONE) continue;
      const chest = e.position.clone().setY(e.position.y + 1.25);
      if (h.wallBetween?.call(h, eye, chest)) continue;
      hits.push({ e, d });
    }
    hits.sort((a, b) => a.d - b.d);
    Vending.wave = { t: 0, eye, hits };
  }

  /** The wave on its way out: each man it was going to take, taken as it gets to him. */
  private static updateWave(dt: number, h: Host): void {
    const w = Vending.wave;
    if (!w) return;
    w.t += dt;
    const reached = w.t * WAVE_SPEED;
    while (w.hits.length && w.hits[0].d <= reached) {
      const { e, d } = w.hits.shift()!;
      // Something else may have had him since the clap
      if (!e.alive || e.beingExecuted || !e.root.visible) continue;
      try {
        const at = e.position.clone().setY(e.position.y + 1.25);
        const dir = at.clone().sub(w.eye).setY(0).normalize();
        const k = THREE.MathUtils.clamp(1.25 - d / CLAP_REACH, 0.55, 1.15);
        h.killEnemy?.call(h, e, at, dir.clone(), true, false, 'torso', 2.2, { wound: false });
        e.launch(dir.clone().multiplyScalar(17 * k).setY(6 * k + 1.5));
        // The dust he's knocked out of, and kicks up going over
        h.particles?.dust(e.position.clone(), 1.1, 0.45);
      } catch (err) {
        // One man the wave can't throw mustn't stop the game
        console.error('clap', err);
      }
    }
    if (!w.hits.length) Vending.wave = null;
  }

  /**
   * The shockwave you can see: a ring of shoved air going out ahead of him
   * from his hands, and one racing out along the floor. Two meshes made once
   * and used for every clap (nothing built or compiled on the clap itself).
   */
  private static shockwave(h: Host, at: THREE.Vector3, fwd: THREE.Vector3, floorY: number): void {
    const r = Vending.waveRings();
    const scene = h.scene!;
    for (const m of [r.air, r.floor]) {
      if (m.parent !== scene) scene.add(m);
      m.visible = true;
    }
    r.air.position.copy(at).addScaledVector(fwd, 0.6);
    r.air.lookAt(r.air.position.clone().add(fwd));
    r.air.userData.from = r.air.position.clone();
    r.air.userData.fwd = fwd.clone();
    r.floor.position.set(at.x, floorY + 0.04, at.z);
    r.floor.rotation.set(-Math.PI / 2, 0, 0);
    r.age = 0;
  }

  private static rings: { air: THREE.Mesh; floor: THREE.Mesh; age: number } | null = null;
  private static waveRings(): NonNullable<typeof Vending.rings> {
    if (Vending.rings) return Vending.rings;
    // A soft band of dusty air, thickest at its leading edge and broken up, clear in the middle
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const dx = (x - 127.5) / 127.5;
        const dy = (y - 127.5) / 127.5;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);
        const lump = 0.75 + 0.25 * Math.sin(a * 7 + Math.sin(a * 3) * 2) * Math.sin(a * 13 + 1.7);
        const band = r < 0.55 || r > 1 ? 0 : Math.pow(Math.sin(((r - 0.55) / 0.45) * Math.PI * 0.5), 2.2) * Math.pow(1 - (r - 0.55) / 0.45, 0.35);
        const i = (y * 256 + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(255 * Math.min(1, band * lump * 1.3));
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = (): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ map: tex, color: 0xd8cdb8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(2, 2);
    const air = new THREE.Mesh(geo, mat());
    const floor = new THREE.Mesh(geo, mat());
    for (const m of [air, floor]) {
      m.frustumCulled = false;
      m.renderOrder = 2;
      m.visible = false;
    }
    Vending.rings = { air, floor, age: 1e9 };
    return Vending.rings;
  }

  /**
   * Compile the clap's ring material now (it's a plain textured one, but the
   * first draw of a new material can still cost a frame), so the first clap
   * doesn't. Called when his hands come up, while there's nothing to hitch.
   */
  private static warmClap(h: Host): void {
    const engine = Vending.engine;
    const cam = h.player?.camera;
    if (!engine || !cam || !h.scene) return;
    const r = Vending.waveRings();
    const g = new THREE.Group();
    g.add(r.air);
    try {
      r.air.visible = true;
      engine.renderer.compile(g, cam, h.scene);
    } catch {
      // Only a warm-up
    }
    r.air.visible = false;
    g.remove(r.air);
  }

  /** The air hitting him back: a quick dusty haze at the edges of his view, no flash. */
  private static pressure(): void {
    const root = Vending.engine?.uiRoot ?? document.body;
    const el = document.createElement('div');
    el.className = 'vend-flash';
    root.appendChild(el);
    setTimeout(() => el.remove(), 500);
  }

  private static updateFx(dt: number, h: Host): void {
    Vending.updateWave(dt, h);
    const r = Vending.rings;
    if (!r || !r.air.visible) return;
    r.age += dt;
    const k = r.age / RING_LIFE;
    if (k >= 1 || r.air.parent !== h.scene) {
      r.air.visible = false;
      r.floor.visible = false;
      return;
    }
    const out = 1 - Math.pow(1 - k, 3);
    // The air ring: out ahead and wider as it goes, thinning to nothing
    const from = r.air.userData.from as THREE.Vector3;
    const fwd = r.air.userData.fwd as THREE.Vector3;
    r.air.position.copy(from).addScaledVector(fwd, out * CLAP_REACH * 0.55);
    r.air.scale.setScalar(0.25 + out * 3.2);
    (r.air.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.pow(1 - k, 1.4) * Math.min(1, r.age / 0.03);
    // The floor ring: out to the reach
    r.floor.scale.setScalar(0.4 + out * CLAP_REACH);
    (r.floor.material as THREE.MeshBasicMaterial).opacity = 0.42 * Math.pow(1 - k, 1.2) * Math.min(1, r.age / 0.03);
  }

  // ------------------------------------------------------------------ chips

  private static chipMat: { metal: THREE.MeshStandardMaterial; face: THREE.MeshStandardMaterial; ring: THREE.MeshBasicMaterial } | null = null;
  private static chipMats(): NonNullable<typeof Vending.chipMat> {
    if (!Vending.chipMat) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      const rg = g.createRadialGradient(54, 50, 6, 64, 64, 64);
      rg.addColorStop(0, '#fff2b8');
      rg.addColorStop(0.55, '#e0ac3a');
      rg.addColorStop(1, '#8a5d12');
      g.fillStyle = rg;
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#7a4f0c';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(64, 64, 50, 0, Math.PI * 2);
      g.stroke();
      // Milled edge marks and a diamond in the middle
      g.lineWidth = 2;
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        g.beginPath();
        g.moveTo(64 + Math.cos(a) * 56, 64 + Math.sin(a) * 56);
        g.lineTo(64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62);
        g.stroke();
      }
      g.fillStyle = '#8a5d12';
      g.beginPath();
      g.moveTo(64, 30);
      g.lineTo(92, 64);
      g.lineTo(64, 98);
      g.lineTo(36, 64);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffe9a0';
      g.beginPath();
      g.moveTo(64, 40);
      g.lineTo(82, 64);
      g.lineTo(64, 88);
      g.lineTo(46, 64);
      g.closePath();
      g.fill();
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      Vending.chipMat = {
        metal: new THREE.MeshStandardMaterial({ color: 0xd9a63a, roughness: 0.3, metalness: 1, emissive: 0x3a2400 }),
        face: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.85, emissive: 0x2a1a00 }),
        ring: new THREE.MeshBasicMaterial({ color: 0xffc94a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
      };
    }
    return Vending.chipMat;
  }

  private static dropChip(at: THREE.Vector3): void {
    const scene = Vending.host?.scene;
    if (!scene) return;
    const m = Vending.chipMats();
    const obj = new THREE.Group();
    const spin = new THREE.Group();
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 28), [m.metal, m.face, m.face]);
    coin.rotation.x = Math.PI / 2;
    spin.add(coin);
    spin.position.y = 0.16;
    obj.add(spin);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.19, 28), m.ring.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    ring.renderOrder = 3;
    obj.add(ring);
    const pos = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6));
    const floor = Supplies.groundBelow(scene, pos.clone().setY(at.y + 0.4)) ?? at.y;
    obj.position.copy(pos).setY(Math.max(floor, at.y) + 0.5);
    scene.add(obj);
    Vending.chips.push({ obj, vy: 2.6, floor, t: Math.random() * 6 });
  }

  private static updateChips(dt: number, h: Host): void {
    const p = h.player;
    for (let i = Vending.chips.length - 1; i >= 0; i--) {
      const c = Vending.chips[i];
      c.t += dt;
      if (c.vy !== 0 || c.obj.position.y > c.floor) {
        c.vy -= 12 * dt;
        c.obj.position.y = Math.max(c.floor, c.obj.position.y + c.vy * dt);
        if (c.obj.position.y <= c.floor) c.vy = 0;
      }
      const spin = c.obj.children[0];
      spin.rotation.y = c.t * 2.6;
      spin.position.y = 0.16 + Math.sin(c.t * 3) * 0.03;
      const ring = c.obj.children[1] as THREE.Mesh;
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.4 + 0.25 * Math.sin(c.t * 4);
      if (p && p.alive && c.vy === 0) {
        const dx = p.position.x - c.obj.position.x;
        const dz = p.position.z - c.obj.position.z;
        if (dx * dx + dz * dz < 1.1 * 1.1 && Math.abs(p.position.y - c.obj.position.y) < 1.6) {
          c.obj.removeFromParent();
          Vending.chips.splice(i, 1);
          Vending.credits++;
          Vending.audio?.creditGet();
          if (Vending.hudEl) {
            Vending.hudEl.classList.remove('got');
            void Vending.hudEl.offsetWidth;
            Vending.hudEl.classList.add('got');
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ HUD

  private static updateHud(h: Host): void {
    const p = h.player;
    if (!Vending.usable(h)) return;
    if (!Vending.hudEl || !Vending.hudEl.isConnected) {
      const hud = document.getElementById('hud');
      if (hud && p) {
        const el = document.createElement('div');
        el.className = 'hud-credits';
        hud.appendChild(el);
        Vending.hudEl = el;
        Vending.hudShown = '';
      }
    }
    const key = `${Vending.credits}|${Vending.drinks.frenzy}|${Vending.drinks.amped}`;
    if (Vending.hudEl && key !== Vending.hudShown) {
      Vending.hudShown = key;
      Vending.hudEl.innerHTML =
        `<span class="cr"><i class="chip"></i><b>${Vending.credits}</b></span>` +
        kinds.map((k) => `<span class="dk${Vending.drinks[k] ? '' : ' none'}"><img src="${canIcon(k)}" alt=""><b>${Vending.drinks[k]}</b></span>`).join('') +
        `<span class="k">J</span>`;
    }
    // The boosts running: a pill each with its time left, and the edge of the screen in its colour
    const root = Vending.engine?.uiRoot ?? document.body;
    const any = Vending.frenzy > 0 || Vending.amped > 0;
    if (any && !Vending.boostEl) {
      Vending.boostEl = document.createElement('div');
      Vending.boostEl.className = 'vend-boosts';
      root.appendChild(Vending.boostEl);
      Vending.tintEl = document.createElement('div');
      Vending.tintEl.className = 'vend-tint';
      root.appendChild(Vending.tintEl);
    }
    if (Vending.boostEl) {
      if (!any) {
        Vending.boostEl.remove();
        Vending.boostEl = null;
        Vending.tintEl?.remove();
        Vending.tintEl = null;
        return;
      }
      const pill = (k: DrinkKind, left: number, total: number): string =>
        left > 0
          ? `<div class="vb ${k}${left < 5 ? ' low' : ''}" style="--tint:${DRINK_TINT[k]}"><img src="${canIcon(k)}" alt=""><div><b>${DRINK_NAMES[k]}</b><i style="width:${(left / total) * 100}%"></i></div><span>${Math.ceil(left)}</span></div>`
          : '';
      Vending.boostEl.innerHTML = pill('frenzy', Vending.frenzy, FRENZY_T) + pill('amped', Vending.amped, AMPED_T);
      if (Vending.tintEl) {
        Vending.tintEl.classList.toggle('frenzy', Vending.frenzy > 0 && Vending.amped <= 0);
        Vending.tintEl.classList.toggle('amped', Vending.amped > 0);
        const left = Math.max(Vending.frenzy, Vending.amped);
        Vending.tintEl.style.opacity = left < 3 ? String(0.4 + 0.6 * (Math.floor(left * 4) % 2)) : '1';
      }
    }
  }
}

/**
 * His hands while he's Amped: low and open either side, and the clap —
 * apart, then slammed together flat, palm to palm, fingers out in front of
 * his chest, pushed forward a little as the wave goes.
 */
class AmpedHands {
  static readonly WIND = 0.1;
  static readonly IMPACT = 0.17;
  static readonly HOLD = 0.3;
  static readonly TOTAL = 0.52;
  readonly root = new THREE.Group();
  private l = new THREE.Group();
  private r = new THREE.Group();
  private arms: FirstPersonArms;
  // Open hands either side, fingers forward and a little up, palms toward each other
  private restL = grip([0, 0, 0], [0, 0.35, -1], [1, 0, 0], [-0.35, -0.55, 1], HAND.open);
  private restR = grip([0, 0, 0], [0, 0.35, -1], [-1, 0, 0], [0.35, -0.55, 1], HAND.open);
  // The clap: dead flat, fingers together and straight out ahead, heels of the hands touching
  private clapL = grip([0, 0, 0], [0.18, 0.45, -1], [0.906, 0.423, 0], [-0.3, -0.45, 1], FLAT);
  private clapR = grip([0, 0, 0], [-0.18, 0.45, -1], [-0.906, 0.423, 0], [0.3, -0.45, 1], FLAT);

  constructor(readonly camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.l, this.r);
    this.arms = new FirstPersonArms(this.root, camera).set('l', this.l, this.restL).set('r', this.r, this.restR);
    this.root.traverse((o) => (o.frustumCulled = false));
    this.root.visible = false;
  }

  /** Where the palms meet, in the world: the wave starts there. */
  palms(out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateWorldMatrix(true, false);
    return out.copy(HIT).setX(0).add(new THREE.Vector3(0, 0.05, -0.08)).applyMatrix4(this.root.matrixWorld);
  }

  /** `clap` is the clap's time (or −1 when there isn't one). */
  update(clap: number): void {
    const s = (x: number): number => {
      const k = Math.min(1, Math.max(0, x));
      return k * k * (3 - 2 * k);
    };
    const pl = REST.clone().setX(-REST.x);
    const pr = REST.clone();
    // The idle: a slow float
    const t = performance.now() / 1000;
    pl.y += Math.sin(t * 2.1) * 0.008;
    pr.y += Math.sin(t * 2.1 + 1.3) * 0.008;
    // How far into the clap's pose the hands are (0 open, 1 flat together)
    let flat = 0;
    if (clap >= 0) {
      const A = AmpedHands;
      const wideL = WIDE.clone().setX(-WIDE.x);
      const hitL = HIT.clone().setX(-HIT.x);
      if (clap < A.WIND) {
        // Drawn back and apart
        const k = s(clap / A.WIND);
        pl.lerp(wideL, k);
        pr.lerp(WIDE, k);
        flat = k;
      } else if (clap < A.IMPACT) {
        // Slammed together, faster all the way in
        const x = (clap - A.WIND) / (A.IMPACT - A.WIND);
        pl.copy(wideL).lerp(hitL, x * x);
        pr.copy(WIDE).lerp(HIT, x * x);
        flat = 1;
      } else if (clap < A.HOLD) {
        // Pressed flat together and shoved out after the wave, then eased back
        const x = (clap - A.IMPACT) / (A.HOLD - A.IMPACT);
        const push = Math.sin(Math.min(1, x * 1.6) * Math.PI * 0.5) * (1 - 0.4 * x) * 0.06;
        pl.copy(hitL);
        pr.copy(HIT);
        pl.z -= push;
        pr.z -= push;
        pl.y += push * 0.25;
        pr.y += push * 0.25;
        flat = 1;
      } else {
        const k = s((clap - A.HOLD) / (A.TOTAL - A.HOLD));
        pl.copy(hitL).lerp(REST.clone().setX(-REST.x), k);
        pr.copy(HIT).lerp(REST, k);
        flat = 1 - k;
      }
    }
    this.l.position.copy(pl);
    this.r.position.copy(pr);
    this.arms.set('l', this.l, mixGrip(this.restL, this.clapL, flat)).set('r', this.r, mixGrip(this.restR, this.clapR, flat));
    this.root.updateMatrixWorld(true);
    this.arms.update();
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}

/** A hand held dead flat: fingers straight and together, the thumb laid along the side. */
const FLAT: HandShape = { fingers: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], thumb: [0, 0.05, 0.05], spread: 0 };
/** The right wrist (camera space) at rest, drawn back for the clap, and on the clap; the left mirrors it. */
const REST = new THREE.Vector3(0.27, -0.33, -0.42);
const WIDE = new THREE.Vector3(0.33, -0.2, -0.36);
const HIT = new THREE.Vector3(0.046, -0.12, -0.35);

const CSS = `
.hud-credits{position:absolute;right:24px;bottom:128px;display:flex;align-items:center;gap:12px;color:#e8f4ec;font-size:12px;letter-spacing:2px;text-shadow:0 1px 3px rgba(0,0,0,.9)}
.hud-credits b{font-size:17px}
.hud-credits .cr{display:flex;align-items:center;gap:6px}
.hud-credits .dk{display:flex;align-items:center;gap:3px}
.hud-credits .dk img{height:20px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.8))}
.hud-credits .dk.none{opacity:.38}
.hud-credits .k{opacity:.6;font-size:11px}
.hud-credits.got .cr{animation:cr-got .7s ease-out}
@keyframes cr-got{0%{transform:scale(1.5);color:#ffd36a}100%{transform:none}}
.chip{display:inline-block;width:12px;height:12px;border-radius:50%;background:radial-gradient(circle at 40% 35%,#fff2b8 0,#e0ac3a 55%,#8a5d12 100%);box-shadow:0 0 0 1.5px #7a4f0c inset,0 1px 2px rgba(0,0,0,.7);position:relative}
.chip::after{content:'';position:absolute;left:50%;top:50%;width:4px;height:4px;background:#8a5d12;transform:translate(-50%,-50%) rotate(45deg)}
.vend-prompt{top:calc(50% + 92px)}

.vend-menu{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;pointer-events:none;background:radial-gradient(ellipse at center,rgba(4,6,9,.35),rgba(2,3,5,.78));opacity:0;transition:opacity .18s}
.vend-menu.in{opacity:1}
.vend-menu.out{opacity:0}
.vm-panel{width:min(640px,92vw);padding:22px 24px 16px;background:linear-gradient(180deg,rgba(26,30,37,.94),rgba(12,14,18,.96));border:1px solid rgba(255,255,255,.09);border-radius:10px;box-shadow:0 30px 80px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.07);transform:translateY(14px) scale(.97);transition:transform .22s cubic-bezier(.2,.9,.25,1.2);font-family:'Oswald','Arial Narrow',sans-serif;color:#e9edf1}
.vend-menu.in .vm-panel{transform:none}
.vm-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px}
.vm-brand{font-family:'Bebas Neue','Oswald',Impact,sans-serif;font-size:26px;letter-spacing:5px;color:#f3f5f7}
.vm-brand span{font-size:14px;letter-spacing:2px;margin-left:8px;color:#7b8794}
.vm-credits{display:flex;align-items:center;gap:8px;padding:6px 12px 5px;border-radius:999px;background:rgba(255,201,74,.08);border:1px solid rgba(255,201,74,.28)}
.vm-credits .chip{width:16px;height:16px}
.vm-credits b{font-family:'Bebas Neue',Impact,sans-serif;font-size:24px;line-height:1;letter-spacing:1px;color:#ffd36a}
.vm-credits em{font-style:normal;font-size:10px;letter-spacing:3px;color:#b49a5c}
.vm-credits.no{animation:vm-no .45s ease-out}
@keyframes vm-no{0%,100%{transform:none}20%{transform:translateX(-7px);border-color:#ff5941}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(2px)}}
.vm-items{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.vm-item{position:relative;padding:16px 16px 14px;border-radius:8px;background:linear-gradient(180deg,rgba(255,255,255,.04),rgba(255,255,255,.015));border:1px solid rgba(255,255,255,.07);display:flex;flex-direction:column;align-items:center;overflow:hidden;transition:transform .16s,border-color .16s,box-shadow .16s,background .16s}
.vm-item::before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse 70% 60% at 50% 38%,var(--tint),transparent 70%);opacity:.0;transition:opacity .2s}
.vm-item.sel{transform:translateY(-4px);border-color:var(--tint);box-shadow:0 0 0 1px var(--tint),0 12px 34px rgba(0,0,0,.5),0 0 30px -8px var(--tint)}
.vm-item.sel::before{opacity:.2}
.vm-shelf{position:absolute;left:12%;right:12%;top:196px;height:12px;border-radius:50%;background:radial-gradient(ellipse at center,rgba(0,0,0,.55),transparent 70%)}
.vm-can{position:relative;height:190px;margin:2px 0 14px;filter:drop-shadow(0 8px 10px rgba(0,0,0,.5));transition:transform .25s cubic-bezier(.2,.9,.25,1.3)}
.vm-item.sel .vm-can{transform:translateY(-4px) scale(1.04);animation:vm-bob 2.4s ease-in-out infinite}
@keyframes vm-bob{50%{transform:translateY(-9px) scale(1.04)}}
.vm-name{position:relative;font-family:'Bebas Neue',Impact,sans-serif;font-size:30px;letter-spacing:3px;line-height:1}
.vm-eff{position:relative;margin-top:5px;font-size:12px;letter-spacing:1.5px;color:#9aa5b1;text-transform:uppercase;text-align:center}
.vm-foot{position:relative;width:100%;display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding-top:10px;border-top:1px solid rgba(255,255,255,.07)}
.vm-price{display:flex;align-items:center;gap:6px;font-family:'Bebas Neue',Impact,sans-serif;font-size:24px;color:#ffd36a}
.vm-price .chip{width:15px;height:15px}
.vm-own{font-size:11px;letter-spacing:2px;color:#8f9aa6}
.vm-own b{font-family:'Bebas Neue',Impact,sans-serif;font-size:20px;color:#e9edf1;margin-left:4px;letter-spacing:1px}
.vm-item.bought .vm-can{animation:vm-buy .5s cubic-bezier(.2,.9,.25,1.4)}
.vm-item.bought .vm-own b{animation:vm-pop .5s ease-out;display:inline-block}
@keyframes vm-buy{0%{transform:translateY(-4px) scale(1.04)}35%{transform:translateY(10px) scale(.94)}100%{transform:translateY(-4px) scale(1.04)}}
@keyframes vm-pop{0%{transform:scale(1.9);color:var(--tint)}100%{transform:none}}
.vm-keys{display:flex;justify-content:center;gap:22px;margin-top:16px;font-size:11px;letter-spacing:2.5px;color:#7f8a96}
.vm-keys b{display:inline-block;min-width:16px;padding:1px 5px;margin-right:5px;border-radius:3px;background:#e9edf1;color:#0b0d10;font-family:'Oswald',sans-serif;font-weight:400;letter-spacing:0;text-align:center}
.vm-cursor{position:absolute;left:50%;top:50%;width:10px;height:10px;border-radius:50%;border:2px solid rgba(255,255,255,.85);box-shadow:0 0 8px rgba(255,255,255,.5);transform:translate(-50%,40px);transition:transform .06s linear}

.vend-wheel{position:fixed;inset:0;z-index:58;display:flex;align-items:center;justify-content:center;pointer-events:none;background:radial-gradient(circle at center,rgba(0,0,0,.15),rgba(0,0,0,.55));opacity:0;transition:opacity .12s}
.vend-wheel.in{opacity:1}
.vw-ring{position:relative;width:380px;height:380px;border-radius:50%;background:radial-gradient(circle,rgba(14,17,21,.2) 0 27%,rgba(14,17,21,.82) 28% 100%);box-shadow:0 0 0 1px rgba(255,255,255,.08) inset,0 20px 60px rgba(0,0,0,.6);transform:scale(.9);transition:transform .16s cubic-bezier(.2,.9,.25,1.2);font-family:'Oswald',sans-serif;color:#e9edf1}
.vend-wheel.in .vw-ring{transform:none}
.vw-seg{position:absolute;top:0;bottom:0;width:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;transition:background .12s}
.vw-seg.l{left:0;border-radius:190px 0 0 190px;padding-right:58px}
.vw-seg.r{right:0;border-radius:0 190px 190px 0;padding-left:58px}
.vw-seg img{height:118px;filter:drop-shadow(0 6px 8px rgba(0,0,0,.55));transition:transform .14s}
.vw-seg b{font-family:'Bebas Neue',Impact,sans-serif;font-weight:400;font-size:20px;letter-spacing:2px}
.vw-seg span{font-size:13px;letter-spacing:2px;color:#9aa5b1}
.vw-seg.sel{background:radial-gradient(circle at 50% 50%,color-mix(in srgb,var(--tint) 26%,transparent),transparent 75%)}
.vw-seg.sel img{transform:scale(1.1)}
.vw-seg.sel b{color:var(--tint)}
.vw-seg.empty{opacity:.35}
.vw-seg.empty.sel{opacity:.55}
.vw-ring::after{content:'';position:absolute;left:50%;top:8%;bottom:8%;width:1px;background:linear-gradient(transparent,rgba(255,255,255,.16),transparent)}
.vw-hub{position:absolute;left:50%;top:50%;width:76px;height:76px;margin:-38px;border-radius:50%;background:rgba(10,12,15,.9);box-shadow:0 0 0 1px rgba(255,255,255,.1) inset;display:flex;align-items:center;justify-content:center;font-family:'Bebas Neue',Impact,sans-serif;font-size:22px;color:#7f8a96}
.vw-needle{position:absolute;left:50%;top:50%;width:60px;height:2px;margin-top:-1px;transform-origin:0 50%;background:linear-gradient(90deg,rgba(255,255,255,0),#fff);opacity:0;transition:opacity .1s}

.vend-boosts{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);display:flex;gap:10px;z-index:40;pointer-events:none;font-family:'Oswald',sans-serif}
.vend-boosts .vb{display:flex;align-items:center;gap:8px;padding:5px 12px 5px 6px;border-radius:999px;background:rgba(8,10,13,.72);border:1px solid color-mix(in srgb,var(--tint) 60%,transparent);box-shadow:0 0 18px -6px var(--tint)}
.vend-boosts img{height:30px}
.vend-boosts b{display:block;white-space:nowrap;font-family:'Bebas Neue',Impact,sans-serif;font-weight:400;font-size:15px;letter-spacing:2px;color:#eef2f5;line-height:1.1}
.vend-boosts div i{display:block;height:3px;margin-top:3px;border-radius:2px;background:var(--tint);box-shadow:0 0 6px var(--tint);min-width:2px}
.vend-boosts div{width:110px}
.vend-boosts span{font-family:'Bebas Neue',Impact,sans-serif;font-size:22px;color:var(--tint);min-width:22px;text-align:right}
.vend-boosts .vb.low{animation:vb-low .5s steps(2,jump-none) infinite}
@keyframes vb-low{50%{opacity:.45}}
.vend-tint{position:fixed;inset:0;z-index:30;pointer-events:none;transition:opacity .3s}
.vend-tint.frenzy{background:radial-gradient(ellipse 75% 70% at center,transparent 55%,rgba(255,40,50,.14) 85%,rgba(255,30,40,.28) 100%);animation:vt-pulse 1.1s ease-in-out infinite}
.vend-tint.amped{background:radial-gradient(ellipse 75% 70% at center,transparent 52%,rgba(40,220,255,.12) 82%,rgba(60,235,255,.26) 100%);animation:vt-flick .18s steps(3,jump-none) infinite}
@keyframes vt-pulse{50%{filter:brightness(1.5)}}
@keyframes vt-flick{33%{filter:brightness(1.25)}66%{filter:brightness(.85)}}
.vend-flash{position:fixed;inset:0;z-index:61;pointer-events:none;background:radial-gradient(ellipse 80% 75% at center,transparent 45%,rgba(196,184,160,.22) 78%,rgba(160,146,120,.42) 100%);animation:vf .45s ease-out forwards}
@keyframes vf{from{opacity:1;transform:scale(1.04)}to{opacity:0;transform:none}}
`;
