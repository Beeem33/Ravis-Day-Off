import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameScene } from '../core/GameEngine';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import type { Collider } from '../environment/OfficeLevelBuilder';
import type { BreakableGlass } from '../environment/BreakableGlass';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { LevelGunman } from '../entities/LevelGunman';
import type { ParticleManager } from '../fx/ParticleManager';
import type { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import type { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { readyForBlood } from '../fx/BloodPatch';
import { LaidOut } from './LaidOut';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { HitmanVisual } from '../entities/HitmanVisual';
import { DropKickV2 } from '../entities/DropKickV2';
import { CUTS, CUT_IMPACT_T, QuickMeleeV2Arms, type CutDef } from '../entities/QuickMeleeV2Arms';
import { CameraFX } from '../core/CameraFX';
import { DownLook, type Below } from '../core/DownLook';
import { QuickMelee } from '../core/QuickMelee';
import { RangeMeleeReact } from './RangeMeleeReact';
import { TakedownViewmodel } from '../entities/TakedownViewmodel';
import { RaviRagdoll } from '../entities/RaviRagdoll';
import type { Gun } from '../entities/Arsenal';
import { Supplies } from '../core/Supplies';
import { Volley, type PelletHit } from './Volley';
import { RangeGore } from './RangeGore';
import { Deck, RangeDeaths, type DeathsHall } from './RangeDeaths';
import { RangeBlood } from './RangeBlood';

/**
 * What a takedown's arms have to do for the scene to drive them: the knife
 * (TakedownViewmodel), or a level's own (the plane's neck stab). The scene
 * walks Ravi to `standOff`, aims him at `aimHeight` up the man (1.32 if it
 * doesn't say), and hands the two of them to each other every frame.
 */
export interface TakedownArms {
  readonly standOff: number;
  readonly cinema: number;
  readonly aimHeight?: number;
  gap: number;
  update(dt: number): void;
  abort(): void;
  applyJolt(camera: THREE.Camera): void;
  holdPoints(a: THREE.Vector3, b: THREE.Vector3, knife: THREE.Vector3, knife2: THREE.Vector3): void;
  aimAt(belly: THREE.Vector3, head: THREE.Vector3): void;
}

/**
 * cannon's sweep-and-prune with its early exit put back. Its own loop asks
 * whether a pair could collide at all (not both static, not both asleep)
 * before it asks whether they overlap along the sorted axis — so a pair that
 * can't never ends the inner loop, and every body is tried against every
 * other, every step: in a car park full of parked cars and walls that was
 * most of a frame with everything asleep. Here the overlap along the axis
 * comes first, against the same AABB bounds the list is sorted by, and the
 * sweep stops where it should.
 */
class SweepAndPrune extends CANNON.SAPBroadphase {
  collisionPairs(_world: CANNON.World, p1: CANNON.Body[], p2: CANNON.Body[]): void {
    const bodies = this.axisList;
    const n = bodies.length;
    const k = this.axisIndex === 0 ? 'x' : this.axisIndex === 1 ? 'y' : 'z';
    if (this.dirty) {
      this.sortList();
      this.dirty = false;
    }
    for (let i = 0; i !== n; i++) {
      const bi = bodies[i];
      const top = bi.aabb.upperBound[k];
      for (let j = i + 1; j < n; j++) {
        const bj = bodies[j];
        if (bj.aabb.lowerBound[k] > top) break;
        if (!this.needBroadphaseCollision(bi, bj)) continue;
        this.intersectionTest(bi, bj, p1, p2);
      }
    }
  }
}

/** What the run-up needs of a drop kick (the one seen from outside, or the range's first one). */
export interface KickMove {
  readonly engaged: boolean;
  readonly lunge: number;
  readonly pastImpact: boolean;
  travel(entry: number): number;
  face?(yaw: number): void;
}

/** The parts of a level's data that the shared combat code touches. */
export interface CombatLevel {
  group: THREE.Group;
  colliders: Collider[];
  /** Raycast targets for bullets. */
  shootables: THREE.Object3D[];
  glassPanes: BreakableGlass[];
}

/**
 * CombatScene — the ballistics pipeline, shared by every playable level.
 *
 * A shot is not one event: it is spread → raycast → what did it hit →
 * penetrate or stop → consequences → tracer. Every round in the game runs
 * this same chain, whoever fired it, which is what keeps the world
 * consistent for free — enemy fire shatters glass, agents can kill each
 * other through cubicle walls, and blood lands on real geometry.
 *
 * Subclasses own their own level, weapons, HUD and win conditions, and
 * supply `killEnemy` so each level decides what a death means to it.
 */
export abstract class CombatScene<L extends CombatLevel> implements GameScene {
  protected scene = new THREE.Scene();
  protected raycaster = new THREE.Raycaster();
  protected level!: L;
  protected world!: CANNON.World;
  protected player!: FPSPlayer;
  protected particles!: ParticleManager;
  /** Shared muzzle lights — see MuzzleFlashPool for why they are shared. */
  protected flashPool!: MuzzleFlashPool;
  protected decals!: BloodDecalSystem;

  constructor(protected ctx: GameContext) {}

  abstract enter(): void;
  abstract exit(): void;
  abstract update(dt: number, time: number): void;
  abstract render(renderer: THREE.WebGLRenderer): void;

  /**
   * What a death means to this level — scoring, kill feed, win condition.
   * The universal part (ragdoll, gore, audio) happens in `castBullet`'s
   * callers via this hook, so levels stay free to differ.
   */
  protected abstract killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart?: string,
    /** How hard they are thrown. 1 is a bullet; a boot is about 2. */
    impulseScale?: number,
    /** `wound: false` for a melee kill — no bullet hole, and no blood thrown. */
    opts?: { wound?: boolean; keepWeapon?: boolean }
  ): void;

  // ------------------------------------------------------- Ravi's death

  /** His ragdoll, once the level has asked for one. */
  protected raviRagdoll: RaviRagdoll | null = null;

  /**
   * When Ravi dies, he falls as a ragdoll and drops whatever he was holding,
   * seen from a camera that rises out of his head to look down on him. One
   * line in enter(), once `this.level`, `this.world` and `this.player` exist:
   *
   *   this.ragdollOnDeath(() => 'pistol');
   *
   * `gunInHand` is asked at the moment he dies (null: nothing in his hand —
   * mid-drink, say). Nothing else is needed: FPSPlayer.update() drives the
   * body and the camera itself while he is dead, and the scene keeps
   * stepping `this.world` as it always does. The body and the guns are built
   * now and parked out of sight, so warmUp() compiles their shaders behind
   * the loading fade.
   */
  protected ragdollOnDeath(gunInHand: () => Gun | null): void {
    const rd = new RaviRagdoll({
      scene: this.scene,
      world: this.world,
      player: this.player,
      audio: this.ctx.audio,
      gunInHand,
      blockers: () => ({ colliders: this.level.colliders, meshes: this.level.shootables })
    });
    this.raviRagdoll = rd;
    this.player.deathHandler = rd;
  }

  // ------------------------------------------------------------- warm-up

  /** Set once the shader warm-up has run for this scene. */
  private warmedUp = false;

  /**
   * One of each thing the level makes only mid-play (a pack of creatures that
   * spawns as he gets near, say), for the warm-up to draw once under the
   * floor and throw away: otherwise the first of them compiles its shaders on
   * the frame it appears.
   */
  protected warmExtras(): THREE.Object3D[] {
    return [];
  }

  /**
   * Compile every shader the level will ever need, before the player can
   * see a hitch.
   *
   * WebGL compiles and links a program the first time a material is
   * actually drawn, and uploads its textures with it. Everything that only
   * appears mid-fight — the muzzle flash, tracers, blood decals, bullet
   * holes, the particle pools, and anything built `visible = false` and
   * revealed later — therefore paid for itself on the frame it was needed.
   * That is the stutter on the first shot of a level, and the one when the
   * truck's rubble and fire appear.
   *
   * So: force-show the hidden objects, spawn one of every effect far under
   * the floor, draw a single throwaway frame, then put it all back. One
   * expensive frame during the fade instead of one in the middle of a fight.
   */
  protected warmUp(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (this.warmedUp) return;
    this.warmedUp = true;

    // An agent, in case the level has none yet: a squad that arrives mid-way
    // would otherwise compile the model's shaders the moment it came through
    // the door. Parked under the floor; every hairstyle shows with the rest.
    const probe = HitmanVisual.ready ? new HitmanVisual(HitmanVisual.lookFor(0)) : null;
    if (probe) {
      probe.model.position.set(0, -60, 0);
      this.scene.add(probe.model);
      // (and a hole in him: the first man shot compiles nothing)
      probe.addHole(new THREE.Vector3(0, -58.75, -0.2), new THREE.Vector3(0, 0, 1));
    }
    const extras = this.warmExtras();
    for (const x of extras) {
      x.position.set(0, -60, 0);
      this.scene.add(x);
    }

    const hidden: THREE.Object3D[] = [];
    // Ravi's own ragdoll body and the guns he can drop (ragdollOnDeath) sit
    // in the scene hidden, parked under the floor: the pass below shows them
    // for the throwaway frame like everything else hidden, so his first death
    // compiles nothing. The full body has materials the first-person arms
    // and legs never draw (hair, eyes, shoes).
    // And everything drawn, wherever it is. The throwaway frame used to be
    // culled to the spawn view, so whatever was behind the player at the
    // start — a whole office, on level seven — had its geometry and its
    // textures sent to the GPU on the frame he first turned to look at it:
    // fifty milliseconds, the first time round every corner.
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      // Lights are deliberately left alone: the number of VISIBLE lights is
      // part of every material's program key, so switching one on here would
      // compile the wrong variant and the real one would still cost a full
      // recompile the first time it was needed. Nothing in the game toggles
      // light visibility any more — see MuzzleFlashPool.
      if (!o.visible && !(o as THREE.Light).isLight) {
        hidden.push(o);
        o.visible = true;
      }
    });

    // One of every effect, parked well below the floor where nothing shows
    const far = new THREE.Vector3(0, -60, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const nDecals = this.decals ? this.decals.count : 0;
    if (this.particles) {
      this.particles.tracer(far, far.clone().add(new THREE.Vector3(0, 0, 3)));
      this.particles.muzzleFlash(far, up);
      this.particles.bloodSpray(far, up, true, -61);
      this.particles.concreteChips(far, up);
      this.particles.glassShards(far, up, -61);
      // The car park's: smoke, dust and exhaust share the smoke cards' pool,
      // the sparks have their own streaks (and borrow the glow pool)
      this.particles.tyreSmoke(far, up, 8);
      this.particles.dust(far, 4);
      this.particles.sparks(far, up, 6, -61);
      this.particles.exhaust(far, up);
      // Spawning only fills the CPU side: the smoke cards and the spark
      // streaks draw nothing (instance count, draw range 0) until a step
      // uploads them, so without this the throwaway frame never actually draws
      // either — and the first car landing pays for it. A zero step moves
      // nothing and ages nothing.
      this.particles.update(0);
    }
    // (what blood can land on: whatever a bullet can. The biggest of it's sorted through now, not on the first shot)
    this.scene.userData.bloodOn = () => this.level.shootables;
    readyForBlood(this.level.shootables);
    const systems = (this.scene.userData.bloodSystems ?? []) as BloodDecalSystem[];
    const others = systems.filter((d) => d !== this.decals).map((d) => ({ d, n: d.count }));
    for (const { d } of others) d.warm(far);
    if (this.decals) {
      this.decals.warm(far);
    }
    const wound = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), Enemy.woundMaterial());
    wound.position.copy(far);
    this.scene.add(wound);
    // A dropped Deadbull, ring and all: the first one a man leaves compiled nothing
    const can = Supplies.sample();
    can.position.copy(far);
    this.scene.add(can);
    // The shotgun's gore (a lump of meat, a stump, the bone in it), and its blood mist: the first
    // limb it takes off compiles nothing
    const meat = RangeGore.samples();
    meat.position.copy(far);
    this.scene.add(meat);
    if (this.particles) this.particles.bloodMist(far, up, true, -61);

    // compile() covers materials already in the graph; the throwaway draw
    // catches anything it misses and forces the texture uploads.
    renderer.compile(this.scene, camera);
    renderer.render(this.scene, camera);

    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    if (this.decals) this.decals.trimTo(nDecals);
    for (const { d, n } of others) d.trimTo(n);
    if (this.particles) this.particles.clear();
    if (probe) {
      this.scene.remove(probe.model);
      probe.dropHoles();
    }
    for (const x of extras) this.scene.remove(x);
    this.scene.remove(wound);
    wound.geometry.dispose();
    this.scene.remove(can);
    this.scene.remove(meat);
  }

  // ------------------------------------------------------------- world setup

  /**
   * Physics world for ragdolls and debris. Level colliders become static
   * bodies; glass is skipped because a pane can vanish mid-fight.
   */
  protected createPhysicsWorld(colliders: Collider[]): CANNON.World {
    this.upGunmen();
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -19, 0) });
    world.broadphase = new SweepAndPrune(world);
    world.allowSleep = true;
    // Bodies grip surfaces a bit and barely bounce — ragdolls drape, mags clatter
    world.defaultContactMaterial.friction = 0.45;
    world.defaultContactMaterial.restitution = 0.12;
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    for (const c of colliders) {
      if (c.glass) continue;
      c.box.getSize(size);
      c.box.getCenter(center);
      world.addBody(
        new CANNON.Body({
          type: CANNON.Body.STATIC,
          shape: new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)),
          position: new CANNON.Vec3(center.x, center.y, center.z)
        })
      );
    }
    return world;
  }

  /** Calamity Company's men in this level, with the testing range's moves (LevelGunman). */
  private upGunmen(): void {
    LevelGunman.begin({
      scene: this.scene,
      audio: this.ctx.audio,
      player: () => this.player.position,
      eye: () => this.player.eyePosition(),
      dropMag: (pose) => this.dropMagazine(pose),
      clear: (a, b) => !this.staggerBlocked(a, b),
      wide: (e) => this.wideRound(e)
    });
  }

  /**
   * Another round of an enemy's burst. The first is the one that might have hit (enemyFire): these
   * go wide of Ravi, into whatever's behind him — and never through one of his own.
   */
  private wideRound(e: Enemy): void {
    const p = this.player;
    if (!p.alive || p.cinematic || e.hold) return;
    const { audio } = this.ctx;
    const eye = p.eyePosition();
    const muzzle = e.muzzleWorld(new THREE.Vector3());
    const off = 0.4 + Math.random() * 0.8;
    const dir = eye.add(new THREE.Vector3((Math.random() - 0.5) * off * 2, (Math.random() - 0.4) * off, (Math.random() - 0.5) * off * 2)).sub(muzzle).normalize();
    this.raycaster.set(muzzle, dir);
    this.raycaster.far = 80;
    const first = this.raycaster.intersectObjects(this.level.shootables, false).find((h) => h.distance > 0.02 && h.object.userData.enemy !== e);
    if (first?.object.userData.enemy) return;
    e.flashMuzzle();
    audio.enemyGunshot(p.position.distanceTo(e.position), e.gunKind);
    this.particles.tracer(muzzle, this.castBullet(muzzle, dir, e), 0xffe0b0);
  }

  /**
   * One of Ravi's rounds in the arm that isn't holding the gun: it hangs from there on, and he fights
   * on one-handed (LevelGunman.wing). False if it's the other arm, or he's in no state to.
   */
  private wingEnemy(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3): boolean {
    const v = e.visual;
    const g = e.gunman;
    if (!g || !v || e.hold || e.beingExecuted) return false;
    const bone = v.boneNear(point);
    if (!bone.name.endsWith('_L')) return false;
    const again = g.limp;
    if (!g.wing(dir)) return false;
    const { bus } = this.ctx;
    bus.emit(Events.HitMarker, { lethal: false });
    this.spatter(point, dir, false);
    e.woundAlive(point, dir);
    if (again) return true; // (the rest of the same burst: more of the same)
    e.flinch(1);
    e.setMood(0.18, 0.6, 0, 0.95);
    // It bleeds a good while, down the arm and off the fingers, and slows
    const inv = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.staggerBlood().start(e, 'arm', bone, bone.worldToLocal(point.clone()), dir.clone().negate().applyQuaternion(inv), ['Hand_L'], 9);
    return true;
  }

  /** Break a pane and take it out of the world: used by bullets and by vaulting. */
  protected shatterPane(pane: BreakableGlass, at: THREE.Vector3, dir: THREE.Vector3): void {
    pane.shatter(at, dir, this.particles, this.ctx.audio, this.player.position);
    if (pane.colliderIndex >= 0) this.level.colliders[pane.colliderIndex].disabled = true;
    const idx = this.level.shootables.indexOf(pane.mesh);
    if (idx >= 0) this.level.shootables.splice(idx, 1);
    this.ctx.bus.emit(Events.Sound, { position: at.clone(), radius: 18, kind: 'glass' });
  }

  /** Vaulting straight through a window: smash it and keep going. */
  protected vaultGlass(c: Collider): void {
    const pane = c.glass;
    if (!pane || pane.broken) {
      c.disabled = true;
      return;
    }
    this.shatterPane(pane, pane.center(), this.player.forwardDir());
    c.disabled = true;
  }

  // ------------------------------------------------------------- ballistics

  /**
   * Shared bullet raycast: pierces one cubicle panel, shatters glass and
   * keeps going, stops on hard surfaces, kills intruders it meets.
   * Returns the terminal point (for the tracer).
   */
  /**
   * What a round leaves at a wall: chips and a spark (false), or a puff of
   * grey dust (true). A scene sets it round the shots it wants dusty.
   */
  protected impactDust = false;

  /**
   * A round's hit on something that isn't a person, glass or soft cover,
   * offered to the scene first (a monitor to short out, food to burst, a
   * boiler to hole): true if it's dealt with it, and the round stops there
   * with none of the usual chips, hole or ricochet.
   */
  protected claimHit(_hit: THREE.Intersection, _point: THREE.Vector3, _normal: THREE.Vector3, _dir: THREE.Vector3): boolean {
    return false;
  }

  /** A round's mark on a hard surface, chips or dust (see impactDust). */
  private impactPuff(at: THREE.Vector3, normal: THREE.Vector3, surface: string): void {
    if (this.impactDust) this.particles.bulletDust(at, normal, surface === 'metal' ? 0xbcc0c4 : surface === 'wood' ? 0xc8b498 : 0xd2cec6);
    else this.particles.concreteChips(at, normal, surface === 'metal' ? 0x8f979e : surface === 'wood' ? 0x9a7d55 : surface === 'panel' ? 0x9aa2b0 : 0xb9b3a8);
  }

  protected castBullet(origin: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null): THREE.Vector3 {
    const end = this.flyBullet(origin, dir, shooter);
    // (one of Ravi's: whoever it only just missed has something to say about it)
    if (!shooter) LevelGunman.shotAt(origin, end);
    return end;
  }

  private flyBullet(origin: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null): THREE.Vector3 {
    const { audio, bus } = this.ctx;
    let from = origin.clone();
    let remaining = 80;
    let pierces = 0;

    for (let guard = 0; guard < 6; guard++) {
      this.raycaster.set(from, dir);
      this.raycaster.far = remaining;
      const hit = this.raycaster
        .intersectObjects(this.level.shootables, false)
        .filter((h) => h.distance > 0.02)
        .find((h) => {
          const e = h.object.userData.enemy as Enemy | undefined;
          return !(e && e === shooter); // never hit yourself
        });
      if (!hit) return from.clone().addScaledVector(dir, remaining);

      const obj = hit.object;
      const point = hit.point.clone();
      const normal = (hit.face?.normal ?? new THREE.Vector3(0, 0, 1))
        .clone()
        .transformDirection(obj.matrixWorld);
      const enemyRef = obj.userData.enemy as Enemy | undefined;
      // A shotgun blast's pellet: who it found, for the gore once they're all down (and the
      // first of a blast's into any one man is the one that bleeds and ticks the crosshair)
      let firstOfBlast = true;
      let downedByBlast = false;
      if (enemyRef && Volley.hits && shooter === null) {
        firstOfBlast = !Volley.hits.some((h) => h.e === enemyRef);
        downedByBlast = Volley.hits.some((h) => h.e === enemyRef && h.alive);
        Volley.hits.push({ e: enemyRef, part: (obj.userData.part as string) ?? 'torso', point: point.clone(), alive: enemyRef.breathing });
        Volley.settle = this.settleBound;
        // Dying already, of this blast or something before it: what the lot of it does to him is
        // settled once it's all in (settleVolley)
        if (enemyRef.staggering) {
          if (!this.blasted.has(enemyRef)) {
            this.blasted.set(enemyRef, {});
            this.spatter(point, dir, true);
            bus.emit(Events.HitMarker, { lethal: true });
          }
          return point;
        }
      }

      // ---- On his feet with a round already in him (staggering): this one puts him down where he is
      if (enemyRef && enemyRef.staggering) {
        this.finishStagger(enemyRef, point, dir, (obj.userData.part as string) ?? 'torso');
        if (firstOfBlast) {
          this.spatter(point, dir, true);
          if (shooter === null) bus.emit(Events.HitMarker, { lethal: true });
        }
        return point;
      }

      // ---- A corpse: it still takes the bullet — jolts, bleeds, gains a wound
      if (enemyRef && !enemyRef.alive) {
        // (a blast's pellets: one shove for a body already down, and none for the man this blast
        // just dropped — the blast throws him itself once they're all in, settleVolley)
        if (firstOfBlast && !downedByBlast) enemyRef.hitCorpse(point, dir);
        if (firstOfBlast && !downedByBlast) {
          this.spatter(point, dir, false); // same exit jet + splatter fan as a kill, a little smaller
          if (shooter === null) bus.emit(Events.HitMarker, { lethal: false });
        }
        return point;
      }

      // ---- A hit on somebody alive: usually the end of him
      if (enemyRef) {
        const part = (obj.userData.part as string) ?? 'torso';
        if (shooter === null && part === 'arm' && !Volley.hits && this.wingEnemy(enemyRef, point, dir)) return point;
        if (this.absorbHit(enemyRef, point, dir, shooter, part)) return point;
        // (an arm shot dead earlier has had its bleeding: this wound's the one that matters now)
        if (enemyRef.gunman?.limp) this.bleeders?.forget(enemyRef);
        // One round from Ravi into the body (not the head): two in five he doesn't drop, but
        // clutches it and staggers off a few steps first — every time, if it's only an arm or a
        // leg. A blast's pellets: held till they're all in (settleVolley), in case it's taken a
        // leg off him and he's to crawl
        if (shooter === null && this.slowDeaths && !this.ownDeaths && this.canStagger(enemyRef)) {
          this.deferPart = part;
          if (Volley.hits) Enemy.deferDeath = this.holdBound;
          else if (part !== 'head' && (part === 'arm' || part === 'leg' || this.slowNext())) Enemy.deferDeath = this.deferBound;
        }
        const bled = this.spatters;
        try {
          this.killEnemy(enemyRef, point, dir, shooter === null, part === 'head', part);
        } finally {
          Enemy.deferDeath = null;
        }
        // The blood of it, in a level that's left it to us (none when it's a war off in the distance)
        if (!enemyRef.alive && this.spatters === bled && (shooter === null || point.distanceTo(this.player.position) < 25)) {
          this.spatter(point, dir, true);
        }
        // Ravi's round dropped him: the crosshair flashes red (every level, whether or not it says so itself)
        if (shooter === null && !enemyRef.alive && !enemyRef.civilian) bus.emit(Events.HitMarker, { lethal: true });
        return point;
      }

      // ---- Breakable glass: shatter and keep flying
      if (obj.userData.glass) {
        const pane = obj.userData.glass as BreakableGlass;
        if (!pane.broken) this.shatterPane(pane, point, dir);
        remaining -= hit.distance + 0.05;
        from = point.addScaledVector(dir, 0.05);
        continue;
      }

      // ---- Something that breaks when it's shot (a bottle): it goes, and the round carries on through
      if (typeof obj.userData.onShot === 'function') {
        (obj.userData.onShot as (p: THREE.Vector3, d: THREE.Vector3) => void)(point.clone(), dir);
        const k = this.level.shootables.indexOf(obj);
        if (k >= 0) this.level.shootables.splice(k, 1);
        remaining -= hit.distance + 0.05;
        from = point.addScaledVector(dir, 0.05);
        continue;
      }

      // ---- Whatever the scene wants to answer for itself
      if (this.claimHit(hit, point, normal, dir)) return point;

      // ---- Cubicle panels: soft cover, one panel of penetration
      if (obj.userData.pierce && pierces < 1) {
        pierces++;
        this.impactPuff(point, normal, 'panel');
        if (!obj.userData.noDecal) this.decals.place('bullethole', point, normal, undefined, undefined, 1, obj, 'panel');
        // Exit-side puff
        this.impactPuff(point.clone().addScaledVector(dir, 0.1), dir, 'panel');
        remaining -= hit.distance + 0.12;
        from = point.clone().addScaledVector(dir, 0.12);
        continue;
      }

      // ---- Hard surface: impact and stop
      const surface = (obj.userData.surface as string) ?? 'concrete';
      this.impactPuff(point, normal, surface);
      // Decals live in world space, not on what they hit — so nothing that
      // moves gets one (`noDecal`: the cars, which get thrown; a hole would be
      // left hanging in the air where the car had been).
      if (!obj.userData.noDecal) this.decals.place('bullethole', point, normal, undefined, undefined, 1, obj, surface);
      audio.ricochet(point.distanceTo(this.player.position));
      return point;
    }
    return from;
  }

  // ------------------------------------------- staggering, and the shotgun's gore

  /**
   * The slow deaths (RangeDeaths), the same in every level and the range: a
   * man shot in the body clutches it and staggers off a few steps before he
   * goes down, two in five of them; one shot in an arm or a leg always
   * does, and longer; and one who's lost a leg to Shotgun V2 is left
   * crawling, two in five. The range turns them off and on (Y).
   */
  protected slowDeaths = true;
  /** The range's: its dummies' deaths are started by its own killEnemy, not by castBullet. */
  protected ownDeaths = false;
  private static readonly slowDeck = new Deck();
  private static readonly crawlDeck = new Deck();
  protected slowNext(): boolean {
    return CombatScene.slowDeck.next();
  }
  /** Men a blast has done for, its pellets still landing: how the level would have had them die (nothing: dying already). */
  private blasted = new Map<Enemy, { opts?: { wound?: boolean; keepWeapon?: boolean } }>();
  /** The part the round being dealt with went into (some levels tell die() only head or not). */
  private deferPart = 'torso';
  /** How many times spatter's been called: whether a level's own killEnemy threw any blood. */
  private spatters = 0;
  private staggers: RangeDeaths | null = null;
  private bleeders: RangeBlood | null = null;

  /** The staggering men's wounds, pouring as they go (the range's). */
  protected staggerBlood(): RangeBlood {
    if (!this.bleeders) {
      this.bleeders = new RangeBlood({
        particles: () => this.particles,
        decals: () => this.decals,
        floorAt: (p) => this.surfaceBelow(p, 3)?.point.y ?? p.y - 1
      });
    }
    return this.bleeders;
  }
  protected levelGore: RangeGore | null = null;
  private readonly deferBound = (e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, _part: string, impulse: number, opts: { wound?: boolean }): boolean =>
    opts.wound !== false && impulse <= 1.5 && !e.ragdollFromPose && this.staggerDeaths().start(e, point, dir, this.deferPart, true);
  private readonly holdBound = (e: Enemy, _point: THREE.Vector3, _dir: THREE.Vector3, _part: string, _impulse: number, opts: { wound?: boolean; keepWeapon?: boolean }): boolean => {
    if (opts.wound === false || e.ragdollFromPose) return false;
    this.blasted.set(e, { opts });
    return true;
  };
  private readonly settleBound = (hits: PelletHit[], eye: THREE.Vector3, fwd: THREE.Vector3): { hit: boolean; kill: boolean } =>
    this.settleVolley(hits, eye, fwd);

  /** Whether he's in any state to stagger (or crawl): stood on the floor of the level, his own man, nothing scripted on him. */
  protected canStagger(e: Enemy): boolean {
    return (
      !e.civilian &&
      !e.boss &&
      !e.general &&
      !e.beingExecuted &&
      !e.ragdollFromPose &&
      e.standing &&
      !e.rooted &&
      !e.gunman?.down &&
      e.root.parent === this.scene &&
      !!this.level.colliders
    );
  }

  /**
   * Whether melee V3 can take him off his feet: the same, bar anyone at a
   * mounted gun. A level adds its own (one in the air).
   */
  protected canCarry(e: Enemy): boolean {
    return this.canStagger(e) && !e.gunner;
  }

  /** The range's hall, for its dummies to stay in. */
  protected deathsHall(): DeathsHall {
    return {};
  }

  protected staggerDeaths(): RangeDeaths {
    if (!this.staggers) {
      const hall = this.deathsHall();
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const self = this;
      this.staggers = new RangeDeaths({
        get world() {
          return self.world;
        },
        drunk: true,
        limbsLinger: true,
        halfW: hall.halfW,
        back: hall.back,
        front: hall.front,
        blocked: (a, b) => this.staggerBlocked(a, b),
        blockedLow: (a, b) => this.wallBetween(a, b, CombatScene.LOW) || Math.abs((this.floorUnder(b) ?? 1e3) - a.y) > 0.2,
        floor: (p) => this.floorUnder(p),
        owned: hall.owned ?? (() => false),
        fall: (e, at, dir, part, impulse) => {
          e.die(at, dir, this.world, part, impulse, { wound: false });
          this.levelGore?.afterDeath(e);
        },
        wounded: (e, kind, box, local, out, hands) => this.staggerBlood().start(e, kind, box, local, out, hands),
        bleed: (at) => {
          const s = this.surfaceBelow(at, 3);
          if (s && !s.object.userData.noDecal) this.decals?.place('blood', s.point, s.normal, 0.3 + Math.random() * 0.25, undefined, 1, s.object);
        }
      });
    }
    return this.staggers;
  }

  /** What each man dying on his feet is stood on, if it's something that moves, and where it was. */
  private footings = new Map<Enemy, { on: THREE.Object3D | null; at: THREE.Vector3; look: number; none: number; stood: boolean }>();
  private static readonly _cd = new THREE.Vector3();
  /**
   * The men dying on their feet go with what they're stood on: a lift's deck
   * goes and they went on dying where it had been, on the air. Cut loose, or
   * gone from under them any other way, and they drop.
   */
  private carryDying(dt: number): void {
    const men = [...(this.staggers?.men ?? []), ...(this.mvReacts?.men ?? [])];
    for (const e of this.footings.keys()) if (!men.includes(e)) this.footings.delete(e);
    for (const e of men) {
      let f = this.footings.get(e);
      if (!f) this.footings.set(e, (f = { on: null, at: new THREE.Vector3(), look: 0, none: 0, stood: false }));
      if (f.on) {
        if (!f.on.parent || this.wrecked(f.on)) {
          this.dropOff(e);
          continue;
        }
        const now = f.on.getWorldPosition(new THREE.Vector3());
        const by = CombatScene._cd.subVectors(now, f.at);
        if (by.lengthSq() > 1e-10) {
          e.position.add(by);
          this.staggers?.shift(e, by);
          this.mvReacts?.shift(e, by);
          f.at.copy(now);
        }
      }
      f.look -= dt;
      if (f.look > 0) continue;
      f.look = 0.1;
      const h = this.footOn(e.position);
      if (!h) {
        // (twice running: not just a crack between two boards. And never in a level whose floor can't be found at all)
        if (f.stood && ++f.none >= 2) this.dropOff(e);
        continue;
      }
      f.none = 0;
      f.stood = true;
      const on = (h.object.userData.carry as THREE.Object3D | undefined) ?? null;
      if (on !== f.on) {
        f.on = on;
        on?.getWorldPosition(f.at);
      }
    }
  }

  /** Nothing under him: down he goes, in whatever shape he's in. */
  private dropOff(e: Enemy): void {
    this.footings.delete(e);
    const at = e.position.clone().setY(e.position.y + 1.1);
    this.staggers?.forget(e);
    this.mvReacts?.forget(e);
    e.ragdollFromPose = true;
    e.ragdollKeepBends = true;
    e.die(at, new THREE.Vector3(0, -1, 0), this.world, 'torso', 0.05, { wound: false });
    this.levelGore?.afterDeath(e);
  }

  /** The floor at a man's feet there, a step up or down allowed for (null: a drop, or a wall's top). */
  private floorUnder(p: THREE.Vector3): number | null {
    return this.footOn(p)?.y ?? null;
  }

  /** What's straight down from anywhere, quickly: for the dead, and those dying on their feet. */
  private readonly downLook = new DownLook();

  /** What a man's feet are on there: the first level thing down from his knees (past anything he couldn't stand on: a gun's legs, a sloping edge). */
  private footOn(p: THREE.Vector3): Below | null {
    return this.downLook.under(this.level.shootables, p.x, p.y + 0.6, p.z, 1.25, CombatScene.noFooting, 0.5);
  }
  private static readonly noFooting = (o: THREE.Object3D): boolean => !!(o.userData.enemy || o.userData.glass || o.userData.noStand);

  /** A wall, a desk or a drop between him and where he's lurching to. */
  private staggerBlocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    if (this.wallBetween(a, b)) return true;
    const floor = this.footOn(new THREE.Vector3(b.x, a.y, b.z));
    return !floor || Math.abs(floor.y - a.y) > 0.35;
  }

  /** Another round into a man staggering off his first: down now, in the shape he's in. */
  private finishStagger(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string): void {
    this.dropDying(e, point, dir, part, 1.1);
  }

  private dropDying(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string, impulse: number): void {
    this.staggers?.forget(e);
    this.mvReacts?.forget(e);
    e.ragdollFromPose = true;
    e.ragdollKeepBends = true;
    e.die(point, dir, this.world, part, impulse);
    this.levelGore?.afterDeath(e);
  }

  protected shotgunGore(): RangeGore {
    return (this.levelGore ??= new RangeGore({
      scene: this.scene,
      world: () => this.world,
      particles: () => this.particles,
      decals: () => this.decals,
      audio: this.ctx.audio,
      spatter: (point, dir, big) => this.spatter(point, dir, big),
      floorAt: (p) => this.surfaceBelow(p, 6)?.point.y ?? p.y - 1.2,
      addDebris: (m, b) => this.addDebris(m, b)
    }));
  }

  /**
   * A blast's leg shot clean off a man (and nothing in his head): two in
   * five, he's down on his face, crawling, rather than dead. Where it came
   * off, if so.
   */
  protected tryCrawl(e: Enemy, list: PelletHit[], eye: THREE.Vector3, dir: THREE.Vector3, deferred: boolean): THREE.Vector3 | null {
    const deaths = this.staggerDeaths();
    if (!this.slowDeaths || deaths.has(e) || list.some((h) => h.part === 'head')) return null;
    const gore = this.shotgunGore();
    const dist = e.position.distanceTo(eye);
    const fall = THREE.MathUtils.clamp(1.3 - dist / 40, 0.5, 1);
    const off = this.cutsIn(e, list).find(([cut, c]) => cut.includes('Leg_') && (c.n >= 2 || dist < 8));
    if (!off) return null;
    const way = deaths.crawlWay(e, dir);
    if (way === null || !CombatScene.crawlDeck.next()) return null;
    if (!gore.severAlive(e, off[0], off[1].point, dir, 0.8 + 0.2 * off[1].n * fall)) return null;
    return deaths.crawl(e, way, deferred) ? off[1].point : null;
  }

  /** The limbs a blast's pellets found on him, the most pellets first. */
  private cutsIn(e: Enemy, list: PelletHit[]): [string, { n: number; point: THREE.Vector3 }][] {
    const cuts = new Map<string, { n: number; point: THREE.Vector3 }>();
    for (const h of list) {
      const cut = this.shotgunGore().cutAt(e, h.point, h.part);
      if (!cut) continue;
      const c = cuts.get(cut) ?? { n: 0, point: h.point };
      c.n++;
      cuts.set(cut, c);
    }
    return [...cuts].sort((a, b) => b[1].n - a[1].n);
  }

  /** The way the pellets that found him were going, between them. */
  protected blastDir(list: PelletHit[], eye: THREE.Vector3): THREE.Vector3 {
    return list.reduce((d, h) => d.add(h.point.clone().sub(eye).normalize()), new THREE.Vector3()).normalize();
  }

  /**
   * What a blast does to a body: thrown back, if it's what killed him, and
   * the limbs it took off him — two at most, and three to a blast (`tally`,
   * the ones it's had already).
   */
  protected blastBody(e: Enemy, list: PelletHit[], eye: THREE.Vector3, fwd: THREE.Vector3, killed: boolean, tally: { off: number }): void {
    const gore = this.shotgunGore();
    const dist = e.position.distanceTo(eye);
    const fall = THREE.MathUtils.clamp(1.3 - dist / 40, 0.5, 1);
    const n = list.length;
    const dir = this.blastDir(list, eye);
    if (killed && e.ragdollParts().size) {
      // Thrown: the more pellets, the further
      const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
      const k = (2 + n * 0.45) * fall;
      e.launch(new THREE.Vector3(flat.x * k, 1 + k * 0.25, flat.z * k));
      e.unleash(0.8, 12);
    }
    // What came off him
    const near = killed ? 8 : 6;
    let mine = 0;
    for (const [cut, c] of this.cutsIn(e, list)) {
      if (mine >= 2 || tally.off >= 3) break;
      if (c.n < 2 && dist >= near) continue;
      if (gore.sever(e, cut, c.point, killed ? dir : fwd, killed ? 0.8 + 0.2 * c.n * fall : 0.7)) {
        mine++;
        tally.off++;
      }
    }
    if (killed && mine === 0 && n >= 5 && dist < 10) {
      // A torso full of it at close range: a mist and a big spray out of the back
      const main = list.find((h) => h.part === 'torso') ?? list[0];
      this.particles.bloodMist(main.point, dir, true, this.surfaceBelow(main.point, 6)?.point.y ?? main.point.y - 1.2);
      this.spatter(main.point.clone().addScaledVector(dir, 0.2), dir, true);
    }
  }

  /**
   * A grenade or a rocket's gone off at `at`, and killed these men (thrown,
   * already): what it does to them. The nearer they were the more of them
   * comes off — right by it, arms, legs and as likely as not the head; out at
   * the edge of its `reach`, a hand or a foot — flung out from the middle of
   * it, with the blood and meat to go with it. Anyone in reach of it who was
   * staggering or crawling off his last wound goes the same way.
   */
  protected blowApart(at: THREE.Vector3, reach: number, men: Enemy[]): void {
    const gore = this.shotgunGore();
    const flat = (e: Enemy): THREE.Vector3 => {
      const d = new THREE.Vector3(e.position.x - at.x, 0, e.position.z - at.z);
      return d.lengthSq() < 1e-4 ? d.set(1, 0, 0) : d;
    };
    for (const e of [...(this.staggers?.men ?? []), ...(this.mvReacts?.men ?? [])]) {
      const away = flat(e);
      const d = away.length();
      if (men.includes(e) || d > reach || Math.abs(e.position.y - at.y) > 3) continue;
      away.normalize();
      this.dropDying(e, e.position.clone().setY(e.position.y + 0.6), away.clone().setY(0.6).normalize(), 'torso', 2);
      const k = (1 - d / reach) * 7 + 2;
      e.launch(new THREE.Vector3(away.x * k, 3 + k * 0.5, away.z * k));
      men.push(e);
    }
    const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
    // (so many to a blast: every piece is a copy of him to draw)
    let left = 12;
    let heard = Infinity;
    for (const [e, d] of men.map((e) => [e, flat(e).length()] as [Enemy, number]).sort((a, b) => a[1] - b[1])) {
      if (e.alive || !e.ragdollParts().size) continue;
      const k = THREE.MathUtils.clamp(1 - d / reach, 0, 1);
      const away = flat(e).normalize();
      const far = e.position.distanceTo(eye);
      heard = Math.min(heard, far);
      // The nearest of him to it goes first, more or less
      const limbs = gore
        .limbs(e)
        .filter((l) => !l.head || Math.random() < 0.08 + 0.55 * k)
        .map((l) => ({ ...l, d: l.at.distanceTo(at) * (0.75 + Math.random() * 0.5) }))
        .sort((a, b) => a.d - b.d);
      let n = Math.min(left, k > 0.6 ? 4 : k > 0.3 ? 2 + Math.floor(Math.random() * 2) : 1 + Math.floor(Math.random() * 2));
      for (const l of limbs) {
        if (n <= 0) break;
        const cut = l.cuts[l.cuts.length > 1 && Math.random() > 0.35 + 0.6 * k ? 1 : 0];
        const dir = l.at.clone().sub(at).normalize().addScaledVector(away, 0.5);
        dir.x += (Math.random() - 0.5) * 0.7;
        dir.z += (Math.random() - 0.5) * 0.7;
        dir.y = Math.max(0.35, dir.y) + Math.random() * 0.5;
        if (!gore.sever(e, cut, l.at, dir.normalize(), 0.7 + 0.5 * k, far)) continue;
        n--;
        left--;
      }
      // And the rest of what was in him: up in a mist, over whatever's behind him, and in lumps
      const chest = e.position.clone().setY(e.position.y + 1.1);
      const out = away.clone().setY(0.25).normalize();
      const floor = this.surfaceBelow(chest, 6)?.point.y ?? e.position.y;
      this.particles.bloodMist(chest, out, true, floor);
      this.spatter(chest, out, true);
      const up = new THREE.Vector3(0, 1, 0);
      this.particles.bloodSpray(chest, out.clone().lerp(up, 0.6).normalize(), true, floor);
      gore.meat(chest, out, k > 0.3 ? 2 : 1);
      const stains = 3 + Math.round(4 * k);
      for (let i = 0; i < stains; i++) {
        // (flung out over the floor the way he went, thinner the further)
        const a = (Math.random() - 0.5) * 2.4;
        const r = 0.5 + Math.random() * (1.5 + 2 * k);
        const q = new THREE.Vector3(e.position.x + (away.x * Math.cos(a) - away.z * Math.sin(a)) * r, e.position.y + 0.8, e.position.z + (away.x * Math.sin(a) + away.z * Math.cos(a)) * r);
        const s = this.surfaceBelow(q, 2.5);
        if (s && !s.object.userData.noDecal) this.decals.place('blood', s.point, s.normal, (0.9 - 0.13 * r) * (0.7 + Math.random() * 0.6), undefined, 1, s.object);
      }
    }
    if (heard < 25) {
      this.ctx.audio.gooSplat(heard);
      if (heard < 12) this.ctx.audio.neckCrack();
    }
  }

  /**
   * Shotgun V2's blast, all its pellets down (they went through castBullet,
   * so the level's own rules have already said who died): the men it killed
   * are thrown back, harder the more of it they took and the closer they
   * were, and a limb that took two pellets — or any, up close — comes off.
   * The dead it found get the same. At most two limbs off a man, and three
   * a blast, and the meat a couple of big lumps: it's gore, not a slideshow.
   */
  protected settleVolley(hits: PelletHit[], eye: THREE.Vector3, fwd: THREE.Vector3): { hit: boolean; kill: boolean } {
    const byEnemy = new Map<Enemy, PelletHit[]>();
    for (const h of hits) {
      const l = byEnemy.get(h.e) ?? [];
      l.push(h);
      byEnemy.set(h.e, l);
    }
    let kill = false;
    const tally = { off: 0 };
    for (const [e, list] of byEnemy) {
      const held = this.blasted.get(e);
      this.blasted.delete(e);
      // Still on his feet (armour, a boss): the level's had its say, and that's all
      if (e.alive || (e.staggering && !held)) continue;
      if (held) {
        // The man it's done for: crawling, or dead of it now
        const dir = this.blastDir(list, eye);
        if (held.opts && this.tryCrawl(e, list, eye, dir, true)) {
          tally.off++;
          kill = true;
          continue;
        }
        const main = list.find((h) => h.part === 'head') ?? list.find((h) => h.part === 'torso') ?? list[0];
        const impulse = 1.8 + 0.12 * list.length * THREE.MathUtils.clamp(1.3 - e.position.distanceTo(eye) / 40, 0.5, 1);
        if (held.opts) {
          e.die(main.point, dir, this.world, main.part, impulse, held.opts);
          this.levelGore?.afterDeath(e);
        } else this.dropDying(e, main.point, dir, main.part, impulse);
      }
      const wasAlive = list[0].alive;
      if (wasAlive) kill = true;
      this.blastBody(e, list, eye, fwd, wasAlive, tally);
    }
    return { hit: hits.length > 0, kill };
  }

  /** Every frame, after the level's own update: the gore's loose limbs and bleeding stumps, and the men staggering. */
  afterUpdate(dt: number): void {
    this.levelGore?.update(dt);
    // (the level's big meshes got ready for looking down at, a little each frame from the start)
    this.downLook.work(this.level.shootables, 0.5);
    this.carryDying(dt);
    this.staggers?.update(dt);
    this.mvReacts?.update(dt);
    this.bleeders?.update(dt);
    // (last, over whatever the level's done with the view)
    if (this.mvKick) this.mvKick.applyCamera(this.player);
    if (this.mvCutT >= 0) this.mvStepCut(dt);
  }

  /**
   * An enemy pulls the trigger on Ravi. Whether they connect is a fairness
   * roll — distance, your speed and crouching all make you harder to hit —
   * and a miss is cast as a real bullet so it can break things behind you.
   */
  /** Whether he's got the gun up and something in it. If he has, there's a burst after the round he's about to fire. */
  protected pullsTrigger(enemy: Enemy): boolean {
    const g = enemy.gunman;
    if (g && !g.canShoot) return false;
    g?.follow();
    return true;
  }

  /** How well this level's enemies shoot: their chance to hit him, scaled. */
  protected enemyAim = 1;

  protected enemyFire(enemy: Enemy): void {
    if (enemy.hold || !this.pullsTrigger(enemy)) return; // (in the air off Ravi's fist)
    const { audio, bus } = this.ctx;
    const player = this.player;
    const dist = player.position.distanceTo(enemy.position);
    audio.enemyGunshot(dist, enemy.gunKind);
    enemy.flashMuzzle();
    bus.emit(Events.Sound, { position: enemy.position.clone(), radius: 25, kind: 'gunshot' });

    const muzzle = enemy.muzzleWorld();
    const speedFactor = Math.min(1, player.currentSpeed / 6.6);
    let hitChance = 0.65 - dist * 0.03 - speedFactor * 0.3 - (player.crouching ? 0.12 : 0);
    hitChance = THREE.MathUtils.clamp(hitChance, 0.1, 0.9) * this.enemyAim;

    if (Math.random() < hitChance && player.alive) {
      const target = player.eyePosition().add(
        new THREE.Vector3((Math.random() - 0.5) * 0.2, -0.2 - Math.random() * 0.4, (Math.random() - 0.5) * 0.2)
      );
      this.particles.tracer(muzzle, target, 0xffe0b0);
      player.hit(enemy.name, muzzle);
    } else {
      // Miss: bullet streaks past and lands somewhere behind the player
      const target = player.eyePosition();
      const off = 0.35 + Math.random() * 0.7;
      target.add(
        new THREE.Vector3(
          (Math.random() - 0.5) * off * 2,
          (Math.random() - 0.5) * off,
          (Math.random() - 0.5) * off * 2
        )
      );
      const dir = target.sub(muzzle).normalize();
      const end = this.castBullet(muzzle, dir, enemy);
      this.particles.tracer(muzzle, end, 0xffe0b0);
      // Misses are audible only — no screen flash, that reads as being hit
      if (player.alive) audio.bulletWhiz();
    }
  }

  /**
   * A round has hit a living man. Everywhere so far one was the end of him;
   * a level where people take more than one says so here — true when this
   * one did not kill, and the level has dealt with what it did instead.
   */
  protected absorbHit(
    _enemy: Enemy,
    _point: THREE.Vector3,
    _dir: THREE.Vector3,
    _shooter: Enemy | null,
    _part: string
  ): boolean {
    return false;
  }

  // -------------------------------------------------------------- takedown

  /**
   * The knife takedown, for any level that wants it (F next to an agent,
   * from behind or in front): setupTakedown() once the player exists,
   * stepTakedown() each frame before player.update(), holdTakedown() after
   * it. The two original levels keep their own copies of the same thing.
   */
  protected tdVm: TakedownViewmodel | null = null;
  protected tdVictim: Enemy | null = null;
  /** The arms doing the one under way: tdVm, or whatever beginTakedownArms() picked instead. */
  protected tdArms: TakedownArms | null = null;

  protected setupTakedown(): void {
    const { audio } = this.ctx;
    const vm = new TakedownViewmodel(this.player.camera);
    this.tdVm = vm;
    vm.onEvent = (e, i) => {
      const victim = this.tdVictim;
      if (e === 'grab') {
        if (victim) audio.enemyShout(1);
      } else if (e === 'draw') {
        audio.knifeDraw();
      } else if (e === 'stab') {
        if (victim && victim.alive) {
          const wound = this.knifeWound(victim);
          const spray = this.player.forwardDir().clone().multiplyScalar(0.45).add(new THREE.Vector3(0, 0.9, 0)).normalize();
          audio.knifeStab();
          victim.stabbed();
          audio.enemyScream(i === 0 ? 1 : 0.6);
          this.spatter(wound, spray, true);
        }
      } else if (e === 'caught') {
        if (victim && victim.alive) {
          victim.catchKnife();
          audio.enemyGrunt('strain');
          audio.scuff();
        }
      } else if (e === 'swing') {
        audio.punchSwish();
      } else if (e === 'punch') {
        if (victim && victim.alive) {
          if (i === 0) this.winded(victim);
          else this.knockOut(victim);
        }
      } else if (e === 'release') {
        if (victim && victim.alive) {
          const wound = this.knifeWound(victim);
          const slump = this.player.forwardDir().clone();
          slump.y = -0.3;
          this.killEnemy(victim, wound, slump.normalize(), true, false, 'torso', 0.2);
          this.spatter(wound, slump.clone().negate().setY(0.4).normalize(), false);
        }
        // He's dead: control back there and then — the arms drop out of frame
        // on their own (tdArms keeps them updating) while Ravi's already moving
        if (victim && !victim.alive) {
          this.tdVictim = null;
          this.player.cinematic = false;
        }
      } else if (e === 'done') {
        if (this.tdVictim) this.player.cinematic = false;
        this.tdVictim = null;
        this.tdArms = null;
      }
    };
  }

  /** Start the arms for a takedown on `victim`: the knife, unless the level has another way of doing it. */
  protected beginTakedownArms(_victim: Enemy): TakedownArms {
    this.tdVm!.start();
    return this.tdVm!;
  }

  /** Nearest living one of `candidates` close enough, and ahead of Ravi, to grab. */
  protected takedownTargetFrom(candidates: Enemy[]): Enemy | null {
    if (!this.player.alive) return null;
    const fwd = this.player.forwardDir();
    let best: Enemy | null = null;
    let bestD = 2.3;
    for (const e of candidates) {
      if (!e.alive || e.beingExecuted || e.hold || e.civilian) continue;
      const to = e.position.clone().sub(this.player.position);
      if (Math.abs(to.y) > 1.2) continue;
      to.y = 0;
      const d = to.length();
      if (d > bestD || d < 0.05) continue;
      if (to.normalize().dot(fwd) < 0.5) continue;
      // Not through a wall: a partition between them, and the pull would drag him into it
      if (this.wallBetween(this.player.position, e.position)) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  private static _wr = new THREE.Ray();
  private static _wp = new THREE.Vector3();
  private static _wd = new THREE.Vector3();
  /** Heights looked along for a man on his feet, and for one on his face. */
  private static readonly UPRIGHT = [0.9, 1.4];
  private static readonly LOW = [0.25, 0.6];
  /** Is there level geometry between the two, at waist and chest height? */
  protected wallBetween(a: THREE.Vector3, b: THREE.Vector3, heights = CombatScene.UPRIGHT): boolean {
    const ray = CombatScene._wr;
    for (const h of heights) {
      ray.origin.set(a.x, a.y + h, a.z);
      ray.direction.set(b.x - a.x, 0, b.z - a.z);
      const d = ray.direction.length();
      if (d < 1e-4) continue;
      ray.direction.divideScalar(d);
      for (const c of this.level.colliders) {
        if (c.disabled || c.glass) continue;
        if (ray.origin.y < c.box.min.y || ray.origin.y > c.box.max.y) continue;
        // (one he's already inside — the floor round a stair — isn't between them)
        if (c.box.containsPoint(ray.origin)) continue;
        const hit = ray.intersectBox(c.box, CombatScene._wp);
        if (hit && hit.distanceTo(ray.origin) < d) return true;
      }
    }
    return false;
  }

  /**
   * The takedown's frame, before player.update(): who could be grabbed (the
   * HUD's hint), F to start one when `canStart`, and the camera while one
   * runs. Returns the target in reach (null if none, or one is running) so
   * a level that has F for something else (the torch) can tell.
   */
  protected stepTakedown(dt: number, candidates: Enemy[], canStart: boolean, hint?: (on: boolean) => void): Enemy | null {
    const vm = this.tdVm;
    if (!vm) return null;
    const { input } = this.ctx;
    const target = this.tdVictim || !canStart ? null : this.takedownTargetFrom(candidates);
    hint?.(!!target && input.pointerLocked);
    if (target && input.wasPressed('KeyF') && input.pointerLocked) {
      this.tdVictim = target;
      this.player.cinematic = true;
      this.player.aiming = false;
      this.onTakedownStart(target);
      target.beginExecution(this.world);
      this.tdArms = this.beginTakedownArms(target);
    }
    const arms: TakedownArms = this.tdArms ?? vm;
    const victim = this.tdVictim;
    if (victim) {
      if (!this.player.alive) {
        arms.abort();
        this.tdVictim = null;
        this.tdArms = null;
        this.player.cinematic = false;
      } else {
        // He wrenches round to face Ravi; Ravi is pulled into grappling range
        // and the view drags onto him
        victim.faceToward(this.player.position, dt, 12);
        const away = this.player.position.clone().sub(victim.position).setY(0).normalize();
        const anchor = victim.position.clone().addScaledVector(away, arms.standOff);
        // (walked there, walls and all: dragged straight, he could end up inside one and be popped out on top of it)
        const k6 = Math.min(1, dt * 6);
        this.player.shove((anchor.x - this.player.position.x) * k6, (anchor.z - this.player.position.z) * k6, this.level.colliders);
        const dir = victim.position.clone().add(new THREE.Vector3(0, arms.aimHeight ?? 1.32, 0)).sub(this.player.eyePosition());
        let dYaw = Math.atan2(-dir.x, -dir.z) - this.player.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        const k = Math.min(1, dt * 9);
        this.player.yaw += dYaw * k;
        this.player.pitch += (Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) - this.player.pitch) * k;
      }
    }
    arms.update(dt);
    return target;
  }

  /** A level's own clean-up as a man is grabbed: his fight, his AI. */
  protected onTakedownStart(_victim: Enemy): void {}

  /** Is a takedown running? */
  protected get inTakedown(): boolean {
    return this.tdVictim !== null;
  }

  /** After player.update(): the two of them in touch for the frame. */
  protected holdTakedown(): void {
    const arms = this.tdArms ?? this.tdVm;
    if (arms && this.tdVictim) this.holdOn(arms, this.tdVictim);
  }

  /** How far into the takedown's longer lens and letterbox (0..1). */
  protected get takedownCinema(): number {
    const arms = this.tdArms ?? this.tdVm;
    return arms ? arms.cinema : 0;
  }

  /**
   * Where the takedown's blade goes in: 1.1m up and 13cm to Ravi's right of
   * the man's spine — measured off the knife in TakedownViewmodel, where the
   * blade crosses the front of his torso. His right hand drives it into the
   * side of the man on that half of the frame, so the blood, the wound and
   * the way the body twists as it drops all have to come from that side too,
   * not from the middle of his shirt.
   */
  protected knifeWound(victim: Enemy): THREE.Vector3 {
    const f = this.player.forwardDir();
    return victim.position.clone().add(new THREE.Vector3(-f.z * 0.13, 1.1, f.x * 0.13));
  }

  private static _holdA = new THREE.Vector3();
  private static _holdB = new THREE.Vector3();
  private static _holdK = new THREE.Vector3();
  private static _holdK2 = new THREE.Vector3();
  private static _belly = new THREE.Vector3();
  private static _head = new THREE.Vector3();

  /**
   * Put the two of them in touch for the frame: the man gets Ravi's arms to
   * hold on to (the forearm across his chest, the knife arm once it's coming
   * at him) and Ravi's fists get the man's stomach and head to aim at. Call
   * after player.update(): the arms ride the camera, and the camera only
   * settles for the frame there.
   */
  protected holdOn(vm: TakedownArms, victim: Enemy): void {
    const { _holdA: a, _holdB: b, _holdK: k, _holdK2: k2 } = CombatScene;
    vm.applyJolt(this.player.camera);
    vm.gap =Math.hypot(this.player.position.x - victim.position.x, this.player.position.z - victim.position.z);
    vm.holdPoints(a, b, k, k2);
    victim.clutch(a, b, k, k2);
    if (victim.alive) vm.aimAt(victim.bellyWorld(CombatScene._belly), victim.headWorld(CombatScene._head));
  }

  /**
   * The counter's first punch, in the pit of his stomach: he folds round it,
   * and the air comes out of him — the grunt and a burst of spit toward Ravi.
   */
  protected winded(victim: Enemy): void {
    victim.punched();
    this.ctx.audio.punchImpact(false);
    this.ctx.audio.enemyGrunt('oof');
    const f = this.player.forwardDir();
    const mouth = victim.headWorld().addScaledVector(f, -0.1);
    mouth.y -= 0.01;
    const dir = f.clone().negate().setY(-0.35).normalize();
    const floor = this.surfaceBelow(mouth, 3);
    this.particles.spit(mouth, dir, floor ? floor.point.y + 0.02 : -1);
  }

  /**
   * The counter's last punch: a left hook to the side of his head, which
   * kills him. The blow lands on the side of the head nearest Ravi's left
   * fist and drives across him to Ravi's right, a little forward, so the
   * head snaps away and he goes down sideways out of the fold he was in.
   * No wound — it's a fist — but a spray from the mouth, without the wall
   * splatter a bullet throws.
   */
  protected knockOut(victim: Enemy): void {
    const f = this.player.forwardDir();
    const right = new THREE.Vector3(-f.z, 0, f.x);
    const head = victim.headWorld();
    const hit = head.clone().addScaledVector(right, -0.11);
    const dir = right.clone().multiplyScalar(0.9).addScaledVector(f, 0.35).normalize();
    this.killEnemy(victim, hit, dir, true, false, 'head', 1.0, { wound: false });
    this.ctx.audio.punchImpact(true);
    const floor = this.surfaceBelow(head, 3);
    this.particles.bloodSpray(head, dir, false, floor ? floor.point.y + 0.02 : -1);
  }

  // ------------------------------------------------------------- drop kick

  /**
   * Nearest living enemy in front of Ravi and close enough to reach with a
   * boot. Wider and a little longer than the knife's grab range — he is
   * leaping at them, not reaching for them.
   *
   * Each level keeps its enemies differently, so they pass their own list.
   */
  protected kickTargetFrom(candidates: Enemy[]): Enemy | null {
    if (!this.player.alive) return null;
    const fwd = this.player.forwardDir();
    let best: Enemy | null = null;
    let bestD = 2.6;
    for (const e of candidates) {
      if (!e.alive || e.beingExecuted || e.hold) continue;
      const to = e.position.clone().sub(this.player.position);
      if (Math.abs(to.y) > 1.2) continue; // same floor only
      to.y = 0;
      const d = to.length();
      if (d > bestD || d < 0.05) continue;
      if (to.normalize().dot(fwd) < 0.55) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  /**
   * The ground a kick covers. Null when none is under way.
   * - dir: horizontal, fixed at the press — at the man if there is one,
   *   otherwise wherever Ravi was facing.
   * - entry: his speed along dir at the press. This is the sprint.
   * - reach: how far he may travel before the boots land (to a boot's length
   *   off the man's chest), or -1 with nobody there to stop short of.
   * - gone: how far along dir he has got.
   */
  private kickRun: { dir: THREE.Vector3; entry: number; reach: number; gone: number } | null = null;

  /**
   * Call on the frame Q goes down, BEFORE player.update(): the kick sets
   * player.cinematic, and the cinematic branch zeroes his velocity on the very
   * next update — read it any later and every kick starts from a standstill.
   */
  protected beginKickRun(victim: Enemy | null): void {
    const p = this.player;
    const dir = p.forwardDir();
    let reach = -1;
    if (victim) {
      const to = victim.position.clone().sub(p.position).setY(0);
      const d = to.length();
      if (d > 0.05) dir.copy(to).multiplyScalar(1 / d);
      reach = Math.max(0, d - 1.05);
    }
    // Only the part of his speed that is going the way he kicks: a strafe
    // doesn't throw him forward, and backpedalling into a kick shouldn't
    // throw him backwards.
    const entry = Math.max(0, p.velocity.x * dir.x + p.velocity.z * dir.z);
    this.kickRun = { dir, entry, reach, gone: 0 };
  }

  /** Carry him along for this frame. Call where the scene steps the kick, before player.update(). */
  protected runKick(kick: KickMove, dt: number): void {
    const run = this.kickRun;
    if (!run || !kick.engaged) return;
    // Round to face the man he's kicking, on the way there
    if (!kick.pastImpact) {
      const off = Math.atan2(-run.dir.x, -run.dir.z) - this.player.yaw;
      this.player.yaw += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 14);
      kick.face?.(this.player.yaw);
    }
    let step = kick.travel(run.entry) * dt;
    if (run.reach >= 0 && !kick.pastImpact) {
      // Somebody's in front of him. Go where the momentum takes him, but be
      // at a boot's length by the impact frame however slowly he came in —
      // and never past it, however fast. There is no body collision between
      // Ravi and the enemies, so without that cap a sprint would carry him
      // straight through the man he is trying to kick.
      const want = Math.min(run.reach, Math.max(run.gone + step, run.reach * kick.lunge));
      step = want - run.gone;
    }
    run.gone += step;
    this.player.shove(run.dir.x * step, run.dir.z * step, this.solids());
  }

  protected endKickRun(): void {
    this.kickRun = null;
  }

  /**
   * Both boots into a chest. The three numbers here are the whole trick:
   *
   * - The hit goes on the torso ragdoll body's exact centre, 1.27 above the
   *   feet. That gives applyImpulse a zero lever arm, so the only rotation he
   *   takes is the backward pitch the kick asks for. Aim at the chest SURFACE
   *   instead and the torque off a steeply angled boot cartwheels him.
   * - die() de-rates the vertical part of an impulse to 40%, so a boot meant
   *   to throw him at about 33 degrees has to be aimed at 55.
   * - die()'s own impulse is left at 1.2 — enough that he folds and spins
   *   like a man who has been hit hard, but it is NOT what moves him. It
   *   lands on the torso alone and the joints hand most of it straight to the
   *   other ten bodies. The travel comes from launch() instead, which throws
   *   every part of him at the same speed. The kick seen from outside sends
   *   him most of the way down a hall, off his leash (unleash); the range's
   *   first one (`far` false) three metres.
   */
  protected dropKickEnemy(enemy: Enemy, far = true): void {
    const chest = enemy.position.clone();
    chest.y += 1.27;
    const fwd = this.player.forwardDir();
    const boot = fwd.clone().multiplyScalar(0.547);
    boot.y = 0.837;
    this.killEnemy(enemy, chest, boot, true, false, 'torso', far ? 1.6 : 1.2, { wound: false });
    // (not dead of it: the level had its own idea of who he was)
    if (!enemy.breathing) {
      if (far) enemy.unleash(1.4, 22);
      enemy.launch(far ? new THREE.Vector3(fwd.x * 13.5, 6.8, fwd.z * 13.5) : new THREE.Vector3(fwd.x * 6.2, 4.6, fwd.z * 6.2));
    }
    this.ctx.audio.kickImpact();
    this.ctx.bus.emit(Events.Sound, { position: enemy.position.clone(), radius: 12, kind: 'impact' });
    if (!far) return;
    this.ctx.audio.punchImpact(true);
    this.particles.concreteChips(chest, fwd.clone().negate(), 0x8a8478);
    QuickMelee.hitStop(0.05, 110);
  }

  // ---------------------------------------- the drop kick and the knife cuts

  /** The range's own: it has its toggles for them, and runs them itself. */
  protected ownMoves = false;
  /** The level's drop kick, whoever's running it. */
  private outKick: DropKickV2 | null = null;
  /** The drop kick of a level that hasn't one of its own: run from here. */
  private mvKick: DropKickV2 | null = null;
  private mvVictim: Enemy | null = null;
  private mvArms: QuickMeleeV2Arms | null = null;
  private mvReacts: RangeMeleeReact | null = null;
  private mvCut: CutDef | null = null;
  private mvCutT = -1;
  private mvStruck = false;
  private mvLast = -1;

  /** The drop kick (DropKickV2), with this level's walls for its camera to keep off. */
  protected makeDropKick(): DropKickV2 {
    const kick = new DropKickV2(this.scene, () => this.player.yaw);
    kick.clear = (from, to, people) => this.clearTo(from, to, people);
    this.outKick = kick;
    return kick;
  }

  /** How far from one point towards another before there's a wall, a desk or a pane in the way (the whole of it: nothing is). */
  private clearTo(from: THREE.Vector3, to: THREE.Vector3, people = false): number {
    const dir = to.clone().sub(from);
    let far = dir.length();
    dir.divideScalar(far);
    const ray = CombatScene._wr;
    ray.origin.copy(from);
    ray.direction.copy(dir);
    for (const c of this.solids()) {
      if (c.disabled || c.box.containsPoint(from)) continue;
      const hit = ray.intersectBox(c.box, CombatScene._wp);
      if (hit) far = Math.min(far, hit.distanceTo(from));
    }
    this.raycaster.set(from, dir);
    this.raycaster.far = far;
    const seen = this.raycaster.intersectObjects(this.level.shootables, false).find((h) => people || !h.object.userData.enemy);
    return seen ? seen.distance : far;
  }

  /** What he can't walk through (a level with more of it than its own colliders says so). */
  protected solids(): Collider[] {
    return this.level.colliders;
  }

  /** QuickMelee's fists (H) stand down for these. */
  get ownQuickMelee(): boolean {
    return this.mvCutT >= 0 || !!this.player?.kicking;
  }

  /** What's to be seen on the camera: only the knife arm for a cut, nothing with the view out of his head, or (undefined) all of it. */
  handsOnly(): THREE.Object3D | null | undefined {
    if (this.outKick && this.outKick.outside > 0.05) return null;
    return this.mvCutT >= 0 && this.mvArms ? this.mvArms.root : undefined;
  }

  /** The view's out of his head, for the drop kick. */
  protected get outOfHead(): boolean {
    return !!this.outKick && this.outKick.outside > 0.3;
  }

  /** His hands are full: a can, a grenade, a ladder, something that's got hold of him. */
  private get mvBusy(): boolean {
    const s = this as unknown as {
      drink?: { engaged?: boolean };
      nadeVm?: { busy?: boolean };
      doorKick?: { engaged?: boolean };
      climbing?: unknown;
      climbT?: number;
      heldBy?: unknown;
      grabbed?: boolean;
      eating?: unknown;
      handsFull?: number;
    };
    return !!(s.drink?.engaged || s.nadeVm?.busy || s.doorKick?.engaged || s.climbing || (s.climbT ?? -1) >= 0 || s.heldBy || s.grabbed || s.eating || (s.handsFull ?? 0) > 0);
  }

  private get movesFree(): boolean {
    const p = this.player;
    const { input } = this.ctx;
    return (
      p.alive &&
      !p.cinematic &&
      !p.kicking &&
      !p.swimming &&
      this.mvCutT < 0 &&
      input.pointerLocked &&
      !input.weaponsBlocked &&
      !input.vendBlock &&
      !QuickMelee.busy &&
      !this.inTakedown &&
      !this.tdArms &&
      !this.mvBusy
    );
  }

  /**
   * Before the level's own update: V, a cut of the knife — and Q, the drop
   * kick, in a level with none of its own. The same guards as the fists
   * (H, see QuickMelee), and the same levels go without: the ones with
   * nobody to hit, and the fight on the beach.
   */
  beforeUpdate(dt: number): void {
    const p = this.player;
    if (this.ownMoves || !p?.camera || (this.constructor as { noQuickMelee?: boolean }).noQuickMelee) return;
    const { input } = this.ctx;
    if (!this.mvArms) {
      // (built with the level, so their shaders are warmed with its)
      this.mvArms = new QuickMeleeV2Arms(p.camera);
      if (!(this as unknown as { dropKick?: unknown }).dropKick) this.buildKick();
    }
    // ---- The knife
    if (this.mvCutT >= 0 && (!p.alive || p.cinematic)) this.mvEndCut();
    if (this.movesFree && input.wasPressed('KeyV')) this.mvStartCut();
    if (this.mvCutT >= 0) input.meleeBlock = true;
    // ---- The kick
    const kick = this.mvKick;
    if (!kick) return;
    if (this.movesFree && p.grounded && input.wasPressed('KeyQ') && !(this as unknown as { arsenal?: { reloading?: boolean } }).arsenal?.reloading && kick.start()) {
      p.kicking = true;
      p.aiming = false;
      this.mvVictim = this.kickTargetFrom(QuickMelee.menIn(this));
      this.beginKickRun(this.mvVictim);
    }
    if (kick.engaged && (!p.alive || p.cinematic)) {
      kick.abort();
      this.mvEndKick();
    }
    if (!kick.engaged) return;
    input.meleeBlock = true;
    this.runKick(kick, dt);
    kick.update(dt);
  }

  private buildKick(): void {
    const { audio } = this.ctx;
    const kick = this.makeDropKick();
    this.mvKick = kick;
    kick.onEvent = (e) => {
      if (e === 'launch') audio.kickWhoosh();
      else if (e === 'impact') {
        const victim = this.mvVictim?.alive ? this.mvVictim : this.kickTargetFrom(QuickMelee.menIn(this));
        this.mvVictim = null;
        if (!victim) return;
        kick.hit = true;
        // (one who can't be taken off his feet: what the level makes of a blow to him)
        const chest = victim.position.clone().setY(victim.position.y + 1.27);
        if (!this.canCarry(victim) && this.absorbHit(victim, chest, this.player.forwardDir(), null, 'torso')) audio.kickImpact();
        else this.dropKickEnemy(victim);
      } else if (e === 'land') audio.backLanding();
      else if (e === 'up') audio.scuff();
      else if (e === 'done') this.mvEndKick();
    };
  }

  private mvEndKick(): void {
    this.player.kicking = false;
    this.mvVictim = null;
    this.ctx.input.meleeBlock = false;
    this.endKickRun();
  }

  // ---- The knife

  private mvStartCut(): void {
    let i = Math.floor(Math.random() * CUTS.length);
    if (i === this.mvLast) i = (i + 1 + Math.floor(Math.random() * (CUTS.length - 1))) % CUTS.length;
    this.mvLast = i;
    this.mvCut = CUTS[i];
    this.mvArms!.play(this.mvCut);
    this.mvCutT = 0;
    this.mvStruck = false;
    this.ctx.audio.knifeSlash();
  }

  private mvEndCut(): void {
    this.mvArms?.stop();
    this.mvCut = null;
    this.mvCutT = -1;
    this.ctx.input.meleeBlock = false;
  }

  private mvStepCut(dt: number): void {
    this.mvCutT += dt;
    if (!this.mvStruck && this.mvCutT >= CUT_IMPACT_T) {
      this.mvStruck = true;
      this.mvStrike();
    }
    const eye = this.player.eyePosition();
    this.mvArms!.room = this.clearTo(eye, eye.clone().add(this.player.camera.getWorldDirection(CombatScene._wd)));
    this.mvArms!.update(dt);
    if (!this.mvArms!.busy) this.mvEndCut();
  }

  /** Whoever's in front of him within an arm and a blade (two at most, nearest first) goes down the cut's way. */
  private mvStrike(): void {
    const c = this.mvCut;
    if (!c) return;
    const { audio, bus } = this.ctx;
    const p = this.player;
    const fwd = p.forwardDir();
    const cone = Math.cos(THREE.MathUtils.degToRad(52));
    // (what a level's own knife can cut that isn't a man: its rats, its hounds)
    (this as unknown as { knifeSlash?: () => void }).knifeSlash?.();
    const hits: { e: Enemy; d: number }[] = [];
    for (const e of QuickMelee.menIn(this)) {
      if (e.hold) continue;
      const to = e.position.clone().sub(p.position);
      if (Math.abs(to.y) > 1.4) continue;
      to.y = 0;
      const d = to.length();
      if (d > 2.5 || (d > 0.25 && to.normalize().dot(fwd) < cone) || this.wallBetween(p.position, e.position)) continue;
      hits.push({ e, d });
    }
    if (!hits.length) return;
    hits.sort((a, b) => a.d - b.d);
    const push = c.push.clone().applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw)).normalize();
    const head = c.part === 'head';
    for (const { e } of hits.slice(0, 2)) {
      const at = e.position.clone();
      at.y += head ? 1.55 : c.react === 'gut' ? 1.05 : 1.28;
      const falls = this.canCarry(e);
      if (!falls && this.absorbHit(e, at, push.clone(), null, c.part)) {
        this.spatter(at, push.clone(), false);
        continue;
      }
      // The level has him dead here and now; he clutches it and goes down his own way (RangeMeleeReact)
      if (falls) Enemy.deferDeath = (x) => x === e && this.cutFalls().start(e, c.react, push, p.position, true);
      try {
        this.killEnemy(e, at, push.clone(), true, head, c.part, 1.5, { wound: false });
      } finally {
        Enemy.deferDeath = null;
      }
      if (!e.alive) bus.emit(Events.HitMarker, { lethal: true });
      // Blood along the cut (not a cloud of it: you want to see him go down)
      this.spatter(at, push.clone(), false);
    }
    audio.bladeHit();
    CameraFX.kick('shotgun');
    QuickMelee.hitStop(0.08, 70);
  }

  /** The men going down off the knife. */
  private cutFalls(): RangeMeleeReact {
    if (!this.mvReacts) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const self = this;
      this.mvReacts = new RangeMeleeReact({
        get world() {
          return self.world;
        },
        blocked: (a, b) => this.staggerBlocked(a, b),
        floor: (p) => this.floorUnder(p),
        fell: (e) => this.levelGore?.afterDeath(e),
        owned: () => false,
        groan: (k) => this.ctx.audio.groan(k)
      });
    }
    return this.mvReacts;
  }

  // ------------------------------------------------------------------- gore

  /**
   * Nearest solid level surface straight down from a point (floors, desks,
   * stairs — not enemies or glass). Null over a void.
   */
  protected surfaceBelow(
    from: THREE.Vector3,
    maxDist: number
  ): { point: THREE.Vector3; normal: THREE.Vector3; object: THREE.Object3D } | null {
    this.raycaster.set(from.clone().add(new THREE.Vector3(0, 0.05, 0)), new THREE.Vector3(0, -1, 0));
    this.raycaster.far = maxDist + 0.05;
    const hit = this.raycaster
      .intersectObjects(this.level.shootables, false)
      .find((h) => !h.object.userData.enemy && !h.object.userData.glass);
    if (!hit) return null;
    const normal = (hit.face?.normal ?? new THREE.Vector3(0, 1, 0)).clone().transformDirection(hit.object.matrixWorld);
    // Only accept upward-facing surfaces; a wall edge isn't somewhere blood pools
    if (normal.y < 0.5) return null;
    return { point: hit.point, normal, object: hit.object };
  }

  /**
   * Blood for a hit at `point` along `dir`: exit jet particles, a stretched
   * splatter fan on whatever is behind, and a drip below. Every splatter is
   * projected onto a real surface found by raycast; if there's nothing there
   * (over the mezzanine void, say) nothing is drawn.
   */
  /** The blood's hue for the spray (red; a level of aliens sets its own). */
  protected bloodHue = 0.995;

  protected spatter(point: THREE.Vector3, dir: THREE.Vector3, big: boolean): void {
    this.spatters++;
    // Cast against current matrices: update() runs before render(), so world
    // transforms are otherwise a frame stale and splatter can miss.
    this.level.group.updateMatrixWorld(true);
    const ground = this.surfaceBelow(point, 6);
    // Spray particles settle on the true surface under the wound, or never settle
    this.particles.bloodSpray(point, dir, big, ground ? ground.point.y + 0.02 : -1, this.bloodHue);

    // The bullet carries blood THROUGH the body and throws it on whatever's
    // behind, in that direction: one main streak along the exact exit line
    // plus a fan of smaller spatter around it, each cast separately so they
    // land on the real surfaces they'd hit. Every cast is randomised, so no
    // two kills paint the same pattern.
    const exitFrom = point.clone().addScaledVector(dir, 0.3);
    // The main streak lands now; the fan round it is queued and lands over the
    // next few frames, two a frame (updateDebris). Each cast is a ray through
    // the whole level — the big merged meshes are tested triangle by
    // triangle — and up to nine of them on the frame of a kill was the hitch
    // the first shot of a fight had. Blood takes that long to fly anyway.
    this.castSplat(exitFrom, dir, (big ? 0.9 : 0.5) + Math.random() * 0.8, 2.2 + Math.random() * 1.2, 7);
    const fan = (big ? 4 : 2) + Math.floor(Math.random() * 4);
    for (let i = 0; i < fan; i++) {
      const d = dir
        .clone()
        .add(
          new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.45, (Math.random() - 0.5) * 0.5)
        )
        .normalize();
      this.splats.push({ from: exitFrom, d, size: 0.25 + Math.random() * 0.5, stretch: 1.3 + Math.random() * 1.2, maxDist: 6 });
    }
    // (a level that never calls updateDebris: the queue can't build up — the oldest go now)
    while (this.splats.length > 24) {
      const s = this.splats.shift()!;
      this.castSplat(s.from, s.d, s.size, s.stretch, s.maxDist);
    }
    // Drip splash on the surface directly below the wound
    if (ground && !ground.object.userData.noDecal) {
      this.decals.place('blood', ground.point, ground.normal, undefined, undefined, 1, ground.object);
    }
  }

  // ------------------------------------------------------------- debris

  private debris: { mesh: THREE.Object3D; body: CANNON.Body; life: number }[] = [];
  private static DEBRIS_LIFETIME = 60;

  /**
   * Hand a mesh over to physics and let it clatter about — spent magazines,
   * ejected shells. Cleaned up once it settles out of interest (`life`
   * seconds) or falls out of the world.
   */
  protected addDebris(mesh: THREE.Object3D, body: CANNON.Body, life = CombatScene.DEBRIS_LIFETIME): void {
    this.scene.add(mesh);
    this.world.addBody(body);
    this.debris.push({ mesh, body, life });
  }

  /** The ejected magazine becomes a real object: it flies, clatters, and lies where it lands. */
  protected dropMagazine(pose: {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    direction: THREE.Vector3;
    /** The magazine itself, about its middle, and half its size, if it isn't Ravi's pistol's. */
    mesh?: THREE.Object3D;
    half?: THREE.Vector3;
  }): void {
    const { position, quaternion, direction } = pose;
    const mesh = new THREE.Group();
    if (pose.mesh) mesh.add(pose.mesh);
    else {
      const polymer = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.95 });
      mesh.add(new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.1, 0.04), polymer));
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.012, 0.056), polymer);
      plate.position.set(0, -0.053, 0.004);
      mesh.add(plate);
    }
    mesh.position.copy(position);
    mesh.quaternion.copy(quaternion);

    const body = new CANNON.Body({
      mass: 0.15,
      shape: new CANNON.Box(pose.half ? new CANNON.Vec3(pose.half.x, pose.half.y, pose.half.z) : new CANNON.Vec3(0.013, 0.056, 0.02)),
      position: new CANNON.Vec3(position.x, position.y, position.z),
      linearDamping: 0.05,
      angularDamping: 0.2
    });
    body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    // Spring-ejected along the well, plus whatever Ravi's moving at
    const v = direction.clone().multiplyScalar(3.2 + Math.random()).add(this.player.velocity);
    body.velocity.set(v.x, v.y, v.z);
    body.angularVelocity.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
    this.addDebris(mesh, body);
  }

  /**
   * The crushed Deadbull becomes a real object. Aluminium is almost weightless
   * and very springy, so it gets its own contact material — on the world's
   * default (restitution 0.12, tuned for draping ragdolls) an empty can lands
   * like a bag of sand instead of skittering off under a desk.
   */
  private canMat: CANNON.Material | null = null;
  protected dropCan(pose: {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    velocity: THREE.Vector3;
  }): void {
    if (!this.canMat) {
      this.canMat = new CANNON.Material('drinkCan');
      this.world.addContactMaterial(
        new CANNON.ContactMaterial(this.canMat, this.world.defaultMaterial, {
          restitution: 0.55,
          friction: 0.18
        })
      );
    }
    const { position, quaternion, velocity } = pose;
    const mesh = DrinkViewmodel.crushedCan();
    mesh.position.copy(position);
    mesh.quaternion.copy(quaternion);

    const body = new CANNON.Body({
      mass: 0.016,
      shape: new CANNON.Box(new CANNON.Vec3(0.042, 0.03, 0.042)),
      position: new CANNON.Vec3(position.x, position.y, position.z),
      material: this.canMat,
      linearDamping: 0.03,
      angularDamping: 0.12
    });
    body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    const v = velocity.clone().add(this.player.velocity);
    body.velocity.set(v.x, v.y, v.z);
    // A flicked can tumbles hard — it weighs nothing and he put a wrist into it
    body.angularVelocity.set((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26);
    // It rings every time it touches something, not once when it lands — an
    // empty skittering across a floor is most of the joke. Gated on how hard
    // the contact was, or a resting can chatters against the carpet forever,
    // and rate-limited because cannon reports a bounce over several steps.
    let lastRing = -1;
    body.addEventListener('collide', (e: { contact: CANNON.ContactEquation }) => {
      const speed = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (speed < 0.8) return;
      const now = this.world.time;
      if (now - lastRing < 0.09) return;
      lastRing = now;
      this.ctx.audio.canClatter(
        Math.hypot(body.position.x - this.player.position.x, body.position.z - this.player.position.z)
      );
    });
    this.addDebris(mesh, body);
  }

  /** Blood still in the air: spatter's casts, waiting their turn. */
  private splats: { from: THREE.Vector3; d: THREE.Vector3; size: number; stretch: number; maxDist: number }[] = [];

  /** One cast of blood from `from` along `d`: a decal where it lands (people, glass and cars excepted). */
  private castSplat(from: THREE.Vector3, d: THREE.Vector3, size: number, stretch: number, maxDist: number): void {
    this.raycaster.set(from, d);
    this.raycaster.far = maxDist;
    const hit = this.raycaster
      .intersectObjects(this.level.shootables, false)
      .find((h) => !h.object.userData.enemy && !h.object.userData.glass);
    // Blood decals are world-space too: one on a car (`noDecal`) would be
    // left hanging in the air once he throws it. It hits the car and stops.
    if (!hit || hit.object.userData.noDecal) return;
    const n = (hit.face?.normal ?? new THREE.Vector3(0, 0, 1)).clone().transformDirection(hit.object.matrixWorld);
    // Farther surfaces get a thinner, longer spray; near ones a fat splash
    const falloff = Math.max(0.35, 1 - hit.distance / maxDist);
    this.decals.place('blood', hit.point, n, size * falloff, d, stretch, hit.object);
  }

  /** Below this it's fallen out of the world (a level with a floor further down says so). */
  protected debrisFloor = -5;

  protected updateDebris(dt: number): void {
    if (this.world) this.laid.update(this.world, dt);
    // Two of the queued blood casts a frame
    for (let k = 0; k < 2 && this.splats.length; k++) {
      const s = this.splats.shift()!;
      this.castSplat(s.from, s.d, s.size, s.stretch, s.maxDist);
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
      // Fell out of the world (void / through a gap)? Don't simulate forever.
      if (d.life <= 0 || d.body.position.y < this.debrisFloor) {
        this.world.removeBody(d.body);
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }
  }

  private stilled = new WeakSet<Enemy>();
  /** Call after his update, every frame: the pool under him once he's dead and lying still. */
  protected poolWhenStill(e: Enemy): void {
    if (e.alive || !e.settled || this.stilled.has(e)) return;
    this.stilled.add(e);
    this.poolUnder(e);
  }

  /** The dead, once they're still: kept lying on something. */
  protected laid = new LaidOut(this.downLook, {
    shootables: () => this.level.shootables,
    gone: (on) => this.wrecked(on),
    lifts: () => this.movingFloors,
    pool: (e) => this.poolNow(e),
    bottom: () => this.corpseBottom
  });
  /** Floors that go up and down with men on them (LaidOut watches the dead closer there). */
  protected get movingFloors(): boolean {
    return false;
  }

  /** What a body's lying on is done for (a level whose lifts come down says so). */
  protected wrecked(_on: THREE.Object3D): boolean {
    return false;
  }
  /** Fallen past this, a body's gone for good. */
  protected corpseBottom = -400;

  /** Blood pool under a corpse that has come to rest (once he's lying on something). */
  protected poolUnder(enemy: Enemy): void {
    if (enemy.settled && enemy.ragdollParts().size) this.laid.bleeds(enemy);
    else this.poolNow(enemy);
  }

  private poolNow(enemy: Enemy): void {
    const under = this.surfaceBelow(enemy.corpseBase(), 3);
    if (under && !under.object.userData.noDecal) {
      this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
    }
  }
}
