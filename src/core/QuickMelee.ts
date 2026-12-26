import * as THREE from 'three';
import type { InputManager } from './InputManager';
import type { AudioManager } from './AudioManager';
import type { GameEngine } from './GameEngine';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import type { BloodDecalSystem } from '../fx/BloodDecalSystem';
import type { ParticleManager } from '../fx/ParticleManager';
import { CameraFX } from './CameraFX';
import { MeleeV3 } from './MeleeV3';

/**
 * The quick attack (H), in every level Ravi is on foot with a gun: melee V3
 * (see MeleeV3 for the moves). Whoever is in front of him and in reach is
 * knocked up off his feet, goes along with him for a moment, and is sent off
 * by a hook, a haymaker, an uppercut or a boot.
 *
 * Nothing per level: the engine hands this module each frame's scene, it
 * finds the enemies in it by their hitboxes, and the kill goes through the
 * level's own killEnemy (its scoring, its win conditions) like a drop kick's.
 * A level says who can't be picked up with `canCarry`; one with fists of its
 * own (the fight on the beach), or nobody to hit, opts out with a static
 * `noQuickMelee`.
 */

/** What it needs of a scene (CombatScene has all of it; the rest of the methods are its protected ones). */
interface Host {
  scene?: THREE.Scene;
  player?: FPSPlayer;
  level?: { colliders?: Collider[]; shootables?: THREE.Object3D[] };
  particles?: ParticleManager;
  decals?: BloodDecalSystem;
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
  absorbHit?: (e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, part: string) => boolean;
  canCarry?: (e: Enemy) => boolean;
  onTakedownStart?: (e: Enemy) => void;
  spatter?: (point: THREE.Vector3, dir: THREE.Vector3, big: boolean) => void;
  wallBetween?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  /** Mid-move of the scene's own: the one thing on the camera to be seen (null: not even that). */
  handsOnly?: () => THREE.Object3D | null | undefined;
}

const NONE: Collider[] = [];

export class QuickMelee {
  private static input: InputManager | null = null;
  private static audio: AudioManager | null = null;
  private static engine: GameEngine | null = null;
  /** The fists in this scene (built with it, so their shaders are warmed with the level's). */
  static v3: MeleeV3 | null = null;
  private static host: Host | null = null;
  private static camera: THREE.Camera | null = null;
  private static hidden: THREE.Object3D[] = [];
  /** Real-time end of the hit-stop (performance.now ms), or 0. */
  private static stopUntil = 0;
  private static stopScale = 1;
  /** Everyone in the scene, looked up again a few times a second at most. */
  private static people: Enemy[] = [];
  private static peopleAt = -1;
  private static ray = new THREE.Raycaster();

  static init(engine: GameEngine, input: InputManager, audio: AudioManager): void {
    QuickMelee.engine = engine;
    QuickMelee.input = input;
    QuickMelee.audio = audio;
  }

  static onSceneChange(): void {
    QuickMelee.v3?.dispose();
    QuickMelee.v3 = null;
    QuickMelee.host = null;
    QuickMelee.camera = null;
    QuickMelee.people = [];
    QuickMelee.peopleAt = -1;
    CameraFX.widen = 0;
    document.body.classList.remove('out-of-head');
    if (QuickMelee.input) QuickMelee.input.meleeBlock = false;
    QuickMelee.endStop(true);
  }

  /** True while a move is on (the scene's guns are held off for it). */
  static get busy(): boolean {
    return !!QuickMelee.v3?.busy;
  }

  private static fits(h: Host, sceneObj: object): boolean {
    const p = h.player;
    if (!p || !p.camera || typeof h.killEnemy !== 'function' || !h.scene) return false;
    return !(sceneObj.constructor as { noQuickMelee?: boolean }).noQuickMelee;
  }

  private static usable(h: Host, sceneObj: object): boolean {
    if (!QuickMelee.fits(h, sceneObj)) return false;
    // A scene in the middle of a move of its own (a knife cut, a drop kick; the range's MELEE V2) has him to itself
    if ((sceneObj as { ownQuickMelee?: boolean }).ownQuickMelee) return false;
    return h.player!.alive && !h.player!.cinematic;
  }

  /** The fists for this scene's camera. */
  private static ready(h: Host): MeleeV3 {
    if (QuickMelee.v3 && QuickMelee.camera === h.player!.camera && QuickMelee.host === h) return QuickMelee.v3;
    QuickMelee.v3?.dispose();
    QuickMelee.host = h;
    QuickMelee.camera = h.player!.camera;
    QuickMelee.v3 = new MeleeV3({
      player: h.player!,
      audio: QuickMelee.audio!,
      colliders: () => h.level?.colliders ?? NONE,
      free: () => QuickMelee.free(h),
      carries: (e) => !e.general && (h.canCarry?.call(h, e) ?? true),
      walled: (a, b) => !!h.wallBetween?.call(h, a, b),
      kill: (e, point, dir, part, impulse) => h.killEnemy!.call(h, e, point, dir, true, false, part, impulse, { wound: false }),
      jab: (e, point, dir, part) => {
        if (h.absorbHit?.call(h, e, point, dir, null, part)) return;
        h.killEnemy!.call(h, e, point, dir, true, false, part, 1.5, { wound: false });
        if (!e.alive) e.launch(dir.clone().multiplyScalar(7).setY(Math.max(2.4, dir.y * 6)));
      },
      grabbed: (e) => h.onTakedownStart?.call(h, e),
      spatter: (point, dir, big) => h.spatter?.call(h, point, dir, big),
      surface: (from, dir, far) => {
        const r = QuickMelee.ray;
        r.set(from, dir);
        r.far = far;
        const hit = r.intersectObjects(h.level?.shootables ?? [], false).find((x) => !x.object.userData.enemy && !x.object.userData.glass && !x.object.userData.noDecal);
        if (!hit) return null;
        return { point: hit.point, normal: (hit.face?.normal ?? new THREE.Vector3(0, 0, 1)).clone().transformDirection(hit.object.matrixWorld) };
      },
      splat: (at, n, along) => {
        h.decals?.place('blood', at.clone().addScaledVector(n, 0.01), n, 1.2 + Math.random() * 0.4, along.lengthSq() > 0.01 ? along : undefined, 1.5);
        h.particles?.bloodSpray(at.clone().addScaledVector(n, 0.2), n, true, h.player!.position.y + 0.02);
      },
      teeth: (at, dir) => h.particles?.concreteChips(at, dir, 0xefe8d4),
      hitStop: (scale, ms) => QuickMelee.hitStop(scale, ms),
      shake: (k) => CameraFX.jolt(k)
    });
    return QuickMelee.v3;
  }

  /** Before the scene's own update: the key (it clears the frame's presses at the end of its update), and his step in. */
  static preUpdate(dt: number, sceneObj: object | null): void {
    const input = QuickMelee.input;
    if (!sceneObj || !input) return;
    const h = sceneObj as Host;
    if (!QuickMelee.fits(h, sceneObj)) return;
    const v3 = QuickMelee.ready(h);
    if (!QuickMelee.usable(h, sceneObj)) {
      if (v3.busy) {
        v3.abort();
        input.meleeBlock = false;
      }
      return;
    }
    if (!v3.busy && input.wasPressed('KeyH') && !input.weaponsBlocked && !input.vendBlock && input.pointerLocked) v3.start();
    v3.step(dt);
    input.meleeBlock = v3.busy;
  }

  /** A level's own doing: Ravi goes straight into a move (by name, or any) on this man, wherever he's looking. */
  static on(sceneObj: object, e: Enemy, move?: string): boolean {
    const h = sceneObj as Host;
    if (!QuickMelee.fits(h, sceneObj)) return false;
    const v3 = QuickMelee.ready(h);
    v3.abort();
    const ok = move ? v3.playOn(move, e) : v3.startOn(e);
    if (QuickMelee.input) QuickMelee.input.meleeBlock = ok;
    return ok;
  }

  /** After the scene's update: the view, the arms, the man in the air, the blows. */
  static update(dt: number, sceneObj: object | null): void {
    QuickMelee.endStop(false);
    const v3 = QuickMelee.v3;
    if (!sceneObj || !v3 || QuickMelee.host !== (sceneObj as Host)) return;
    v3.pose(dt);
    CameraFX.widen = v3.widen;
  }

  /** The same men, for a scene's own moves (the knife cuts, the drop kick). */
  static menIn(sceneObj: object): Enemy[] {
    return QuickMelee.free(sceneObj as Host);
  }

  /** The men in the scene who might be hit: on their feet, seen, not the staff, not the boss. */
  private static free(h: Host): Enemy[] {
    const now = performance.now();
    if (QuickMelee.peopleAt < 0 || now - QuickMelee.peopleAt > 300) {
      QuickMelee.peopleAt = now;
      const found = new Set<Enemy>();
      h.scene!.traverse((o) => {
        const e = o.userData.enemy as Enemy | undefined;
        if (e) found.add(e);
      });
      QuickMelee.people = [...found];
    }
    return QuickMelee.people.filter((e) => e.alive && !e.beingExecuted && !e.civilian && !e.boss && e.root.visible);
  }

  /** The world near enough still for a breath: on the wall clock, and only if nothing else has hold of the speed. */
  static hitStop(scale: number, ms: number): void {
    const eng = QuickMelee.engine;
    if (!eng) return;
    if (QuickMelee.stopUntil) {
      if (eng.timeScale !== QuickMelee.stopScale) return;
    } else if (eng.timeScale !== 1) return;
    QuickMelee.stopScale = scale;
    eng.timeScale = scale;
    QuickMelee.stopUntil = performance.now() + ms;
  }

  /** Give back the speed it took. */
  private static endStop(now: boolean): void {
    const eng = QuickMelee.engine;
    if (!QuickMelee.stopUntil || !eng || (!now && performance.now() < QuickMelee.stopUntil)) return;
    if (eng.timeScale === QuickMelee.stopScale) eng.timeScale = 1;
    QuickMelee.stopUntil = 0;
  }

  /** Just before the frame's drawn: the gun (and anything else he's holding) out of sight for the move. */
  static beforeRender(sceneObj: object | null): void {
    QuickMelee.hidden.length = 0;
    const v3 = QuickMelee.v3;
    const h = sceneObj as Host | null;
    // (the arms of the move that's on, and nothing else he's got; or, the view out of his head for a drop kick, nothing at all)
    const only = v3?.busy ? v3.arms.root : h?.handsOnly?.();
    document.body.classList.toggle('out-of-head', only === null);
    const cam = h?.player?.camera;
    if (only === undefined || !cam) return;
    for (const c of cam.children) {
      if (c === only || !c.visible || (c as THREE.Light).isLight) continue;
      c.visible = false;
      QuickMelee.hidden.push(c);
    }
    if (only !== null) return;
    // (and nobody stood right up against the lens, out there)
    const at = cam.getWorldPosition(new THREE.Vector3());
    for (const e of QuickMelee.free(h!)) {
      if (Math.hypot(e.position.x - at.x, e.position.z - at.z) > 1.4 || Math.abs(e.position.y + 1 - at.y) > 1.6) continue;
      e.root.visible = false;
      QuickMelee.hidden.push(e.root);
    }
  }

  static afterRender(): void {
    for (const c of QuickMelee.hidden) c.visible = true;
    QuickMelee.hidden.length = 0;
  }
}
