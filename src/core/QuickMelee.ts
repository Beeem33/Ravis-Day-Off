import * as THREE from 'three';
import type { InputManager } from './InputManager';
import type { AudioManager } from './AudioManager';
import type { GameEngine } from './GameEngine';
import { CameraFX } from './CameraFX';
import { QuickMeleeArms, MOVES, MOVE_NAMES, IMPACT_T, type MoveDef } from '../entities/QuickMeleeArms';
import type { Enemy } from '../entities/Enemy';

/**
 * The quick attack, in every level Ravi is on foot with a gun: H throws a
 * slash or a punch, picked at random — no lock-on, no lunge, just the swing.
 * Whoever is standing in front of him and within an arm and a blade's reach
 * when it passes through the middle of his view takes it: they're thrown the
 * way the blow was going (the far side for a hook, up for an uppercut, down
 * for a hammer fist) and go down a ragdoll, bleeding.
 *
 * Nothing per level: the engine hands this module each frame's scene, it
 * finds the enemies in it by their hitboxes, and the kill goes through the
 * level's own killEnemy (its scoring, its win conditions) like a drop kick's.
 * A level with fists of its own (the fight on the beach) opts out with a
 * static `noQuickMelee`.
 */

/** What it needs of a scene (CombatScene has all of it). */
interface Host {
  scene?: THREE.Scene;
  player?: {
    alive: boolean;
    cinematic: boolean;
    camera: THREE.PerspectiveCamera;
    position: THREE.Vector3;
    eyePosition(): THREE.Vector3;
    forwardDir(out?: THREE.Vector3): THREE.Vector3;
  };
  world?: unknown;
  killEnemy?: (
    e: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    part?: string,
    impulse?: number,
    opts?: { wound?: boolean; keepWeapon?: boolean }
  ) => void;
  spatter?: (point: THREE.Vector3, dir: THREE.Vector3, big: boolean) => void;
  wallBetween?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
}

/** How far it reaches (to the middle of a man), and how wide. */
const REACH = 2.5;
const CONE = Math.cos(THREE.MathUtils.degToRad(52));
/** How hard they're thrown (m/s, every part of them). */
const THROW = 10;

export class QuickMelee {
  private static input: InputManager | null = null;
  private static audio: AudioManager | null = null;
  private static engine: GameEngine | null = null;
  private static arms: QuickMeleeArms | null = null;
  private static move: MoveDef | null = null;
  private static t = -1;
  private static struck = false;
  private static last = -1;
  private static hidden: THREE.Object3D[] = [];
  /** Real-time end of the hit-stop (performance.now ms), or 0. */
  private static stopUntil = 0;
  private static stopScale = 1;

  static init(engine: GameEngine, input: InputManager, audio: AudioManager): void {
    QuickMelee.engine = engine;
    QuickMelee.input = input;
    QuickMelee.audio = audio;
  }

  static onSceneChange(): void {
    QuickMelee.end();
    QuickMelee.arms?.dispose();
    QuickMelee.arms = null;
    QuickMelee.stopUntil = 0;
  }

  /** True while a swing is on (the scene's guns are held off for it). */
  static get busy(): boolean {
    return QuickMelee.t >= 0;
  }

  private static usable(h: Host, sceneObj: object): boolean {
    const p = h.player;
    if (!p || !p.camera || typeof h.killEnemy !== 'function' || !h.scene) return false;
    if ((sceneObj.constructor as { noQuickMelee?: boolean }).noQuickMelee) return false;
    // A scene throwing its own quick melee just now (the range's MELEE V2) has H to itself
    if ((sceneObj as { ownQuickMelee?: boolean }).ownQuickMelee) return false;
    return p.alive && !p.cinematic;
  }

  /** Before the scene's own update: the key (it clears the frame's presses at the end of its update). */
  static preUpdate(sceneObj: object | null): void {
    const input = QuickMelee.input;
    if (!sceneObj || !input) return;
    const h = sceneObj as Host;
    if (!QuickMelee.usable(h, sceneObj)) {
      if (QuickMelee.t >= 0) QuickMelee.end();
      return;
    }
    if (QuickMelee.t < 0 && input.wasPressed('KeyH') && !input.weaponsBlocked && !input.vendBlock && input.pointerLocked) QuickMelee.start(h);
    input.meleeBlock = QuickMelee.t >= 0;
  }

  private static start(h: Host): void {
    const cam = h.player!.camera;
    if (!QuickMelee.arms || QuickMelee.arms.camera !== cam) {
      QuickMelee.arms?.dispose();
      QuickMelee.arms = new QuickMeleeArms(cam);
    }
    // Never the same one twice running
    let i = Math.floor(Math.random() * MOVE_NAMES.length);
    if (i === QuickMelee.last) i = (i + 1 + Math.floor(Math.random() * (MOVE_NAMES.length - 1))) % MOVE_NAMES.length;
    QuickMelee.last = i;
    QuickMelee.move = MOVES[MOVE_NAMES[i]];
    QuickMelee.arms.play(QuickMelee.move);
    QuickMelee.t = 0;
    QuickMelee.struck = false;
    if (QuickMelee.move.knife) QuickMelee.audio?.knifeSlash();
    else QuickMelee.audio?.punchSwish();
  }

  private static end(): void {
    QuickMelee.t = -1;
    QuickMelee.move = null;
    QuickMelee.arms?.stop();
    if (QuickMelee.input) QuickMelee.input.meleeBlock = false;
  }

  /** After the scene's update: the swing, and what it catches. */
  static update(dt: number, sceneObj: object | null): void {
    // The hit-stop runs on the wall clock and gives back the speed it took
    const eng = QuickMelee.engine;
    if (QuickMelee.stopUntil && eng && performance.now() >= QuickMelee.stopUntil) {
      if (eng.timeScale === QuickMelee.stopScale) eng.timeScale = 1;
      QuickMelee.stopUntil = 0;
    }
    if (QuickMelee.t < 0 || !sceneObj) return;
    const h = sceneObj as Host;
    QuickMelee.t += dt;
    if (!QuickMelee.struck && QuickMelee.t >= IMPACT_T) {
      QuickMelee.struck = true;
      QuickMelee.strike(h);
    }
    QuickMelee.arms?.update(dt);
    if (!QuickMelee.arms?.busy) QuickMelee.end();
  }

  /** Everyone in the arc in front of him, nearest first (two at most). */
  private static targets(h: Host): Enemy[] {
    const p = h.player!;
    const eye = p.eyePosition();
    const fwd = p.forwardDir(new THREE.Vector3()).setY(0).normalize();
    const found = new Set<Enemy>();
    h.scene!.traverse((o) => {
      const e = o.userData.enemy as Enemy | undefined;
      if (e && !found.has(e)) found.add(e);
    });
    const hits: { e: Enemy; d: number }[] = [];
    for (const e of found) {
      if (!e.alive || e.beingExecuted || e.civilian || e.boss) continue;
      if (!e.root.visible) continue;
      const to = e.position.clone().sub(p.position);
      if (Math.abs(to.y) > 1.4) continue;
      to.y = 0;
      const d = to.length();
      if (d > REACH) continue;
      if (d > 0.25 && to.normalize().dot(fwd) < CONE) continue;
      const chest = e.position.clone().setY(e.position.y + 1.25);
      if (h.wallBetween?.call(h, eye, chest)) continue;
      hits.push({ e, d });
    }
    hits.sort((a, b) => a.d - b.d);
    return hits.slice(0, 2).map((x) => x.e);
  }

  private static strike(h: Host): void {
    const m = QuickMelee.move;
    if (!m) return;
    const victims = QuickMelee.targets(h);
    if (!victims.length) return;
    const cam = h.player!.camera;
    cam.updateMatrixWorld(true);
    // The throw, out of camera space and levelled to his heading: sideways and up/down stay what they were
    const yaw = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y, 0));
    const push = m.push.clone().applyQuaternion(yaw).normalize();
    for (const e of victims) {
      const at = e.position.clone();
      at.y += m.part === 'head' ? 1.62 : 1.25;
      // die() takes the blow at the part, the throw comes from launch(); a downward blow still lifts him a little off his feet first
      h.killEnemy!.call(h, e, at, push.clone(), true, false, m.part, 1.5, { wound: false });
      const v = push.clone().multiplyScalar(THROW);
      if (v.y < 0) v.y = 1.2;
      else v.y = Math.max(v.y, 2.6) + (m.push.y > 0.6 ? 3.5 : 0);
      e.launch(v);
      // Blood out along the blow, and on whatever's behind him
      h.spatter?.call(h, at, push.clone(), m.knife);
      if (m.knife) h.spatter?.call(h, at.clone().add(new THREE.Vector3(0, -0.15, 0)), push.clone().add(new THREE.Vector3(0, 0.3, 0)).normalize(), true);
    }
    if (m.knife) QuickMelee.audio?.bladeHit();
    else QuickMelee.audio?.punchImpact(m.part === 'head');
    CameraFX.kick('shotgun');
    // A beat of hit-stop: the world near enough still for a breath, then on
    const eng = QuickMelee.engine;
    if (eng && eng.timeScale === 1) {
      QuickMelee.stopScale = 0.08;
      eng.timeScale = QuickMelee.stopScale;
      QuickMelee.stopUntil = performance.now() + 70;
    }
  }

  /** Just before the frame's drawn: the gun (and anything else he's holding) out of sight for the swing. */
  static beforeRender(sceneObj: object | null): void {
    QuickMelee.hidden.length = 0;
    if (QuickMelee.t < 0 || !sceneObj || !QuickMelee.arms) return;
    const cam = (sceneObj as Host).player?.camera;
    if (!cam) return;
    for (const c of cam.children) {
      if (c === QuickMelee.arms.root || !c.visible || (c as THREE.Light).isLight) continue;
      c.visible = false;
      QuickMelee.hidden.push(c);
    }
  }

  static afterRender(): void {
    for (const c of QuickMelee.hidden) c.visible = true;
    QuickMelee.hidden.length = 0;
  }
}
