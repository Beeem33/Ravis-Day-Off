import * as THREE from 'three';
import { LightBudget } from '../fx/LightBudget';
import { Colognes } from '../entities/Colognes';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { OfficeLevelBuilder, LevelData } from '../environment/OfficeLevelBuilder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Arsenal, loadoutFor } from '../entities/Arsenal';
import { TakedownViewmodel } from '../entities/TakedownViewmodel';
import { EmoteViewmodel } from '../entities/EmoteViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { CivilianAI, type StaffAct, type StaffWorld } from '../entities/CivilianAI';
import { FPSHUD } from '../ui/FPSHUD';
import { Caption } from '../ui/Caption';
import { QuickMelee } from '../core/QuickMelee';
import { Vending } from '../core/Vending';
import { OfficeHallwayBuilder, HALL, type HallwayData } from '../environment/OfficeHallwayBuilder';
import { HallStaff } from './HallStaff';
import { HallAmbush } from './HallAmbush';
import { InvasionSong } from '../core/InvasionSong';

/**
 * OfficeLevelScene — the playable shift. Owns the level, the player, all
 * intruders + their AI, the physics world for ragdolls, and the shared
 * ballistics pipeline (spread, piercing, glass, gore, tracers).
 *
 * It opens in the back corridors (OfficeHallwayBuilder): the wrecked tiled
 * hallways, the staff hiding in the rooms off them (HallStaff), the man in
 * the store cupboard who teaches him the melee key (HallAmbush). The call
 * floor beyond is asleep and undrawn till its doors open for him, and once
 * he's in, the doors shut and the hallways are gone. A restart after that
 * starts at the doors.
 */
export class OfficeLevelScene extends CombatScene<LevelData> {
  private lights!: LightBudget;
  private eye = new THREE.Vector3();
  /** Just the pistol: the shotgun is Sanjay's to give him, in Level 4. */
  private arsenal!: Arsenal;
  private takedownVm!: TakedownViewmodel;
  /** Middle-finger emote on T; the left hand goes back to work on reload. */
  private emote!: EmoteViewmodel;
  /** Deadbull on G: three seconds with no gun, and he's back on full health. */
  private drink!: DrinkViewmodel;
  /** Drop kick on Q. */
  private dropKick!: DropKickViewmodel;
  /** Who the kick was aimed at when Q went down. */
  private kickVictim: Enemy | null = null;
  /** The enemy currently held for a knife execution, if any. */
  private takedown: Enemy | null = null;
  private enemies: Enemy[] = [];
  private ais: EnemyAI[] = [];
  private civilians: Enemy[] = [];
  private civAIs: CivilianAI[] = [];
  /** Per-enemy cooldown before they take a shot at a civilian. */
  private civShotTimers = new Map<Enemy, number>();
  private hud!: FPSHUD;
  private remaining = 0;
  private over = false;
  private won = false;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onOverlayClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private unloadGuard = (e: BeforeUnloadEvent): void => {
    if (this.over) return; // shift's already finished, let them go
    e.preventDefault();
    e.returnValue = ''; // legacy browsers need this to show the prompt
  };
  private pooledCorpses = new Set<Enemy>();
  /** Floor cleared: the service door unlocks. */
  private cleared = false;
  private leaving = false;
  private handedOff = false;
  private fade = 0;
  private banner: HTMLElement | null = null;
  private fadeEl: HTMLElement | null = null;

  // ---- The hallways he comes in by
  private hall: HallwayData | null = null;
  private hallStaff: HallStaff | null = null;
  private ambush: HallAmbush | null = null;
  private caption!: Caption;
  /** The call floor's doors: 0 shut .. 1 open, and which way they're going. */
  private doorK = 0;
  private doorWant = 0;
  /** Its people are up and about (the doors have opened, or he started there). */
  private awake = false;
  /** He's through, the doors are shut behind him, and the hallways aren't drawn any more. */
  private through = false;
  private ambient: { light: THREE.Light; full: number }[] = [];
  private pour: { set(k: number): void; stop(): void } | null = null;
  private spitT = 2;
  private farT = 4;
  private squelchT = 0;
  private hallT = 0;

  /** He got to the call floor this run: a restart puts him back there, not at the far end of the hallways. */
  static reached = false;

  constructor(
    ctx: GameContext,
    private readonly from: 'hall' | 'floor' = 'hall'
  ) {
    super(ctx);
    if (from === 'hall') OfficeLevelScene.reached = false;
  }

  /** For a save: 1 once the call floor has seen him. */
  get savePoint(): number {
    return OfficeLevelScene.reached ? 1 : 0;
  }

  /**
   * Every shift the intruders start somewhere new: the fixed spawn list is
   * used as a pool together with the patrol waypoints (guaranteed walkable),
   * shuffled, kept off the player's back and spread apart.
   */
  private randomizeSpawns(): void {
    const count = this.level.enemySpawns.length;
    const pool: { pos: THREE.Vector3; yaw: number }[] = [
      ...this.level.enemySpawns.map((s) => ({ pos: s.pos.clone(), yaw: s.yaw })),
      ...this.level.waypoints.map((w) => ({ pos: w.pos.clone(), yaw: Math.random() * Math.PI * 2 }))
    ];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const picked: { pos: THREE.Vector3; yaw: number }[] = [];
    for (const cand of pool) {
      if (picked.length >= count) break;
      if (cand.pos.distanceTo(this.level.playerSpawn) < 9) continue; // never in Ravi's lap
      if (cand.pos.y > 0.1 && cand.pos.y < 3) continue; // no spawning mid-staircase
      if (picked.some((p) => p.pos.distanceTo(cand.pos) < 4)) continue; // spread out
      picked.push(cand);
    }
    // Pool exhausted before we filled the roster? Top up from the originals.
    for (const s of this.level.enemySpawns) {
      if (picked.length >= count) break;
      if (!picked.some((p) => p.pos.distanceTo(s.pos) < 0.5)) picked.push({ pos: s.pos.clone(), yaw: s.yaw });
    }
    this.level.enemySpawns = picked;
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x0a0c10);
    this.scene.fog = new THREE.Fog(0x0a0c10, 24, 60);

    this.level = new OfficeLevelBuilder().build();
    this.randomizeSpawns();
    this.scene.add(this.level.group);
    // Twenty-odd lamps, a dozen real lights handed to the nearest (see LightBudget)
    this.lights = new LightBudget(this.scene, 12);
    this.lights.adopt(this.level.group, () => 0, new Set([this.level.exitPanelLight]));
    // The lights that are left belong to the scene, not the room: the room's
    // hidden while he's in the hallways, and the number of lights showing
    // must never change (every material would compile again)
    const rest: THREE.Light[] = [];
    this.level.group.traverse((o) => {
      if ((o as THREE.Light).isLight) rest.push(o as THREE.Light);
    });
    for (const l of rest) {
      this.scene.attach(l);
      if (!(l as THREE.PointLight).isPointLight) this.ambient.push({ light: l, full: l.intensity });
    }
    if (this.from === 'hall') this.buildHall();
    // Cologne: on the filing bank in the back office
    Colognes.place(this.scene, 'scam', new THREE.Vector3(-8.9, 1.3205, -8.4), Math.PI / 2, () => (this.player && this.player.alive && !this.player.cinematic ? this.player.camera : null));

    this.world = this.createPhysicsWorld(this.level.colliders);

    this.player = this.hall
      ? new FPSPlayer(this.hall.spawn, this.hall.spawnYaw, input, audio, bus)
      : new FPSPlayer(this.level.playerSpawn, this.level.playerSpawnYaw, input, audio, bus);

    // Dead: he goes over as a ragdoll and the gun in his hands drops

    this.ragdollOnDeath(() => (this.arsenal.held.stow < 0.5 ? this.arsenal.active : null));
    this.scene.add(this.player.camera);
    // Vaulting through a window: smash the pane and keep going
    this.player.onVaultGlass = (c) => this.vaultGlass(c);
    // Knife takedown arms (F next to an enemy)
    this.takedownVm = new TakedownViewmodel(this.player.camera);
    // Middle-finger emote (T toggles it; reloading puts the hand back to work)
    this.emote = new EmoteViewmodel(this.player.camera);
    // Deadbull (G) and the drop kick (Q)
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.player.healFull();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
    };
    this.dropKick = new DropKickViewmodel(this.player.camera);
    this.dropKick.onEvent = (e) => {
      if (e === 'launch') {
        audio.kickWhoosh();
      } else if (e === 'impact') {
        // Re-check at the last instant rather than trusting who was in front
        // when the key went down — half a second is plenty of time for him to
        // have walked off, or for someone else to have walked in.
        const victim = this.kickVictim?.alive ? this.kickVictim : this.kickTarget();
        this.kickVictim = null;
        if (!victim) return; // kicked the air; the rest of the move still plays
        this.dropKick.hit = true;
        this.dropKickEnemy(victim);
      } else if (e === 'land') {
        audio.backLanding();
        bus.emit(Events.Sound, { position: this.player.position.clone(), radius: 9, kind: 'footstep' });
      } else if (e === 'up') {
        audio.scuff();
      } else if (e === 'done') {
        this.player.cinematic = false;
        this.endKickRun();
      }
    };
    this.takedownVm.onEvent = (e, i) => {
      const victim = this.takedown;
      if (e === 'grab') {
        if (victim) audio.enemyShout(1);
      } else if (e === 'draw') {
        audio.knifeDraw();
      } else if (e === 'stab') {
        // Blade in. He's dying on it — but Ravi is HOLDING him up, so no
        // ragdoll yet. Just the sound and the blood.
        if (victim && victim.alive) {
          const wound = this.knifeWound(victim);
          const spray = this.player
            .forwardDir()
            .clone()
            .multiplyScalar(0.45)
            .add(new THREE.Vector3(0, 0.9, 0))
            .normalize();
          audio.knifeStab();
          // He screams and folds round it, hands going for the wrist. The
          // second time there's less left in him to scream with.
          victim.stabbed();
          audio.enemyScream(i === 0 ? 1 : 0.6);
          this.spatter(wound, spray, true);
        }
      } else if (e === 'caught') {
        // The counter: he's got the knife arm in both hands short of his
        // stomach and it isn't going in
        if (victim && victim.alive) {
          victim.catchKnife();
          audio.enemyGrunt('strain');
          audio.scuff();
        }
      } else if (e === 'swing') {
        audio.punchSwish();
      } else if (e === 'punch') {
        if (victim && victim.alive) {
          if (i === 0) {
            // In the gut: the air goes out of him and he folds
            this.winded(victim);
          } else {
            this.knockOut(victim);
          }
        }
      } else if (e === 'release') {
        // The knife comes out, the hand lets go — NOW they drop.
        if (victim && victim.alive) {
          const wound = this.knifeWound(victim);
          const slump = this.player.forwardDir().clone();
          slump.y = -0.3;
          // Gentle impulse: they crumple off the blade, not fly off it
          this.killEnemy(victim, wound, slump.normalize(), true, false, 'torso', 0.2);
          this.spatter(wound, slump.clone().negate().setY(0.4).normalize(), false);
        }
        // He's dead: Ravi's his own man again now, while the arms drop away
        if (victim && !victim.alive) {
          this.takedown = null;
          this.player.cinematic = false;
        }
      } else if (e === 'done') {
        this.takedown = null;
        this.player.cinematic = false;
      }
    };

    this.particles = new ParticleManager(this.scene);
    // The gun goes in once the particles exist (the host is read as-is): the pistol
    this.arsenal = new Arsenal(
      {
        player: this.player,
        audio,
        bus,
        world: this.world,
        particles: this.particles,
        castBullet: (o, d) => this.castBullet(o, d, null),
        addDebris: (m, b, life) => this.addDebris(m, b, life),
        dropMagazine: (p) => this.dropMagazine(p)
      },
      loadoutFor('office'),
      'pistol'
    );
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    // Spawn the intruders
    this.level.enemySpawns.forEach((s, i) => {
      const enemy = new Enemy(s.pos, s.yaw, i);
      this.scene.add(enemy.root);
      this.enemies.push(enemy);
      for (const part of enemy.parts) this.level.shootables.push(part);
    });
    this.remaining = this.enemies.length;

    // Staff still on the floor — no weapons, they just run
    this.level.civilianSpawns.forEach((s, i) => {
      const civ = new Enemy(s.pos, s.yaw, i, { name: `STAFF ${i + 1}`, civilian: true });
      this.scene.add(civ.root);
      this.civilians.push(civ);
      for (const part of civ.parts) this.level.shootables.push(part);
    });
    this.spawnCorpses();

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, this.remaining, this.player.maxHealth);
    this.hud.show();
    this.caption = new Caption(this.ctx.uiRoot);
    if (this.hall) {
      this.peopleHall(this.hall);
      InvasionSong.start(audio);
    }
    else this.wakeFloor();

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.over = true;
      })
    );

    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    // Ctrl+W / Ctrl+T mid-crouch can't be intercepted — at least make the
    // browser ask before throwing the shift away.
    window.addEventListener('beforeunload', this.unloadGuard);
    input.requestPointerLock();
  }

  exit(): void {
    this.lights.dispose();
    for (const u of this.unsubs) u();
    for (const ai of this.ais) ai.dispose();
    for (const ai of this.civAIs) ai.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('beforeunload', this.unloadGuard);
    this.hud.destroy();
    this.caption.destroy();
    this.ambush?.dispose();
    this.pour?.stop();
    this.ctx.audio.stopTrackMusic(0.6);
    this.banner?.remove();
    this.fadeEl?.remove();
    this.ctx.input.exitPointerLock();
    // Free GPU resources
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }

  // ------------------------------------------------------------ the hallways

  /** Put the hallways on to the level: their walls, targets and lamps in with the room's. */
  private buildHall(): void {
    const h = new OfficeHallwayBuilder().build();
    this.hall = h;
    this.scene.add(h.group);
    this.level.colliders.push(...h.colliders);
    this.level.shootables.push(...h.shootables);
    this.level.occluders.push(...h.occluders);
    this.level.glassPanes.push(...h.glassPanes);
    this.level.flickering.push(...h.flickering);
    this.lights.adopt(h.group, () => 1);
    this.level.group.visible = false;
  }

  private peopleHall(h: HallwayData): void {
    const { audio, input } = this.ctx;
    this.hallStaff = new HallStaff(this.scene, h, audio, (who, text, secs) => this.caption.say(who, text, secs));
    for (const e of this.hallStaff.people) for (const part of e.parts) this.level.shootables.push(part);
    // What the one in the hallway has lost
    const dev = h.staff.find((s) => s.job === 'wounded');
    if (dev) {
      const under = this.surfaceBelow(dev.pos.clone().add(new THREE.Vector3(0.1, 0.3, -0.25)), 2);
      if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
    }
    this.ambush = new HallAmbush({
      scene: this.scene,
      player: this.player,
      audio,
      input,
      hall: h,
      ui: this.ctx.uiRoot,
      shootables: () => this.level.shootables,
      ready: () => this.player.grounded && !this.takedown && !this.dropKick.engaged && !QuickMelee.busy && input.pointerLocked,
      strike: (e) => {
        if (!QuickMelee.on(this, e, Math.random() < 0.5 ? 'hook' : 'haymaker')) {
          const at = e.position.clone().add(new THREE.Vector3(0, 1.5, 0));
          this.killEnemy(e, at, this.player.forwardDir().clone(), true, false, 'head', 1.6, { wound: false });
        }
      },
      caught: () => this.caption.hush(),
      after: () => {
        this.caption.tip('H', 'MELEE — GET CLOSE TO ANYONE AND HIT IT', 'MELEE', 7);
        this.farT = 1.2;
      }
    });
    for (const e of [...this.enemies, ...this.civilians]) e.root.visible = false;
    this.pour = audio.rainLoop();
    this.showBanner('GET TO THE CALL FLOOR');
  }

  /** The call floor comes to life: whoever's on it starts doing something about it. */
  private wakeFloor(): void {
    if (this.awake) return;
    this.awake = true;
    OfficeLevelScene.reached = true;
    const { bus, audio } = this.ctx;
    this.level.group.visible = true;
    for (const e of [...this.enemies, ...this.civilians]) e.root.visible = true;
    for (const enemy of this.enemies) {
      this.ais.push(
        new EnemyAI(enemy, {
          player: this.player,
          waypoints: this.level.waypoints,
          occluders: this.level.occluders,
          colliders: this.level.colliders,
          bus,
          audio,
          enemyFire: (e) => this.enemyFire(e)
        })
      );
    }
    // What each of them's in the middle of as the doors open, before it's whatever comes to them
    const first: (StaffAct | undefined)[] = [undefined, undefined, undefined, 'cower', 'door', 'cower'];
    const world: StaffWorld = {
      spots: this.level.staffSpots,
      threats: () => this.enemies.filter((e) => e.alive && !e.beingExecuted),
      staff: () => this.civilians,
      ravi: () => ({ eye: this.player.camera.getWorldPosition(this.staffEye), yaw: this.player.yaw }),
      audio,
      say: (who, text, secs) => this.caption.say(who, text, secs),
      hush: this.staffHush
    };
    this.civilians.forEach((civ, i) => {
      if (!civ.alive) return;
      this.civAIs.push(new CivilianAI(civ, this.level.waypoints, this.level.colliders, bus, world, first[i]));
    });
  }
  private staffEye = new THREE.Vector3();
  private staffHush = { t: 6 };

  /** The hallways, a frame at a time: who's in them, the water, the wiring, the doors at the end. */
  private updateHall(dt: number): void {
    const p = this.player.position;
    // How bright the place is by itself: less out here
    const lit = this.hall && !this.through ? THREE.MathUtils.clamp((p.x + 21.5) / 4, 0, 1) : 1;
    for (const a of this.ambient) a.light.intensity = a.full * (0.82 + 0.18 * lit);
    // The doors
    this.doorK += THREE.MathUtils.clamp(this.doorWant - this.doorK, -dt * 2.6, dt * 2.2);
    const swing = this.doorK * this.doorK * (3 - 2 * this.doorK) * 1.75;
    this.level.entryDoor.leaves[0].rotation.y = swing;
    this.level.entryDoor.leaves[1].rotation.y = -swing;
    this.level.entryDoor.collider.disabled = this.doorK > 0.55;
    const h = this.hall;
    if (!h || this.through) return;
    // (its wall and doors are the end of the last hallway: drawn from the corner on)
    this.level.group.visible = this.awake || p.z < 2.6;
    Vending.show(this.level.group.visible);
    const { audio } = this.ctx;
    const eye = this.player.eyePosition();
    this.hallStaff!.update(dt, eye, this.player.yaw);
    for (const l of h.leaks) l.update(dt, eye, audio);
    const pour = Math.min(...h.leaks.filter((l) => l.kind === 'stream').map((l) => Math.hypot(l.at.x - p.x, l.at.z - p.z)));
    this.pour?.set(0.5 * Math.max(0, 1 - pour / 9));
    h.swing.rotation.z = 0.07 * Math.sin((this.hallT += dt) * 1.3);
    // Through the wet
    this.squelchT -= dt;
    if (this.squelchT <= 0 && this.player.grounded && (this.player.bob.amount > 0.3) && h.leaks.some((l) => l.radius > 0 && Math.hypot(l.at.x - p.x, l.at.z - p.z) < l.radius * 0.8)) {
      this.squelchT = 0.34;
      audio.drip(0);
      audio.drip(1.5);
    }
    // The cable ends
    this.spitT -= dt;
    if (this.spitT <= 0) {
      this.spitT = 0.7 + Math.random() * 3.4;
      const s = h.sparks[Math.floor(Math.random() * h.sparks.length)];
      const d = s.distanceTo(eye);
      if (d < 16) {
        this.particles.electricSparks(s, 7 + Math.floor(Math.random() * 8));
        audio.electricCrackle(d);
      }
    }
    // What's going on beyond the doors, before he gets there
    if (!this.awake) {
      this.farT -= dt;
      if (this.farT <= 0) {
        this.farT = 2.5 + Math.random() * 6;
        const d = Math.max(9, 30 + (p.x + 18.4) * -0.3);
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) window.setTimeout(() => !this.awake && audio.npcPistol(d + 6), i * 210);
        if (Math.random() < 0.35) audio.enemyShout(d);
      }
      // Up to the doors, with nobody on his back
      if (p.x > -20.7 && p.z < HALL.C.z1 && !this.ambush!.active) {
        this.wakeFloor();
        this.doorWant = 1;
        audio.doorOpen();
        this.hud.setCinematic(false, false);
        this.showBanner('CLEAR THE CALL FLOOR');
      }
    } else if (p.x > -16.9) {
      // In: they swing to behind him, and that's the hallways done with
      this.doorWant = 0;
      if (this.doorK <= 0.001) {
        this.through = true;
        h.group.visible = false;
        for (const e of [...this.hallStaff!.people, this.ambush!.enemy]) e.root.visible = false;
        this.pour?.stop();
        this.pour = null;
        audio.stairDoorBang();
        audio.stopTrackMusic(3);
      }
    } else if (this.doorWant === 0 && this.doorK < 0.5) this.doorWant = 1;
  }

  /**
   * Staff who were already dead when Ravi got here. They're simulated
   * forward at load so the bodies are lying still on the first frame
   * instead of dropping in front of the player.
   */
  private spawnCorpses(): void {
    const settleFrames = 110;
    for (const [i, s] of this.level.corpseSpawns.entries()) {
      const body = new Enemy(s.pos, s.yaw, i + 7, { name: 'STAFF', civilian: true });
      this.scene.add(body.root);
      this.civilians.push(body);
      for (const part of body.parts) this.level.shootables.push(part);
      const dir = new THREE.Vector3(Math.cos(s.yaw), -0.25, Math.sin(s.yaw)).normalize();
      const hit = s.pos.clone().add(new THREE.Vector3(0, 1.1 + Math.random() * 0.3, 0));
      body.die(hit, dir, this.world, Math.random() < 0.3 ? 'head' : 'torso');
    }
    // Run the ragdolls to rest before the level is ever drawn
    for (let f = 0; f < settleFrames; f++) {
      this.world.step(1 / 60);
      for (const c of this.civilians) if (!c.alive) c.update(1 / 60);
    }
    // Blood underneath each of them
    for (const c of this.civilians) {
      if (c.alive) continue;
      const base = c.corpseBase();
      const under = this.surfaceBelow(base, 3);
      if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
      this.pooledCorpses.add(c);
    }
  }

  /**
   * Agents shooting the staff. An agent already fighting Ravi ignores them —
   * he has a bigger problem — so they only get picked off by agents who
   * haven't found him yet, which is what makes walking in on a fresh body
   * feel like something that happened without you.
   */
  private updateCivilianHunt(dt: number): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.alive || enemy.beingExecuted || enemy.hold) continue;
      const busyWithPlayer = this.ais[i].state === 'attack';
      let timer = this.civShotTimers.get(enemy) ?? 3 + Math.random() * 5;
      timer -= dt;
      if (busyWithPlayer || timer > 0) {
        this.civShotTimers.set(enemy, busyWithPlayer ? Math.max(timer, 3) : timer);
        continue;
      }
      const victim = this.visibleCivilian(enemy);
      if (!victim) {
        this.civShotTimers.set(enemy, 1.5);
        continue;
      }
      enemy.faceToward(victim.position, dt, 12);
      enemy.setAiming(true);
      this.executeCivilian(enemy, victim);
      // The floor should empty over the course of the level rather than in
      // the first few seconds — but not so slowly that nothing happens.
      this.civShotTimers.set(enemy, 7 + Math.random() * 9);
    }
  }

  /** Nearest living civilian this agent can actually see. */
  private visibleCivilian(enemy: Enemy): Enemy | null {
    const eye = enemy.eyePosition();
    const facing = enemy.forwardDir();
    let best: Enemy | null = null;
    let bestD = 12.5;
    for (const c of this.civilians) {
      if (!c.alive) continue;
      const d = eye.distanceTo(c.position);
      if (d > bestD) continue;
      if (Math.abs(c.position.y - enemy.position.y) > 1.5) continue; // different floor
      // Only someone they're actually looking at — no shooting over a shoulder
      const toward = c.position.clone().sub(enemy.position).setY(0).normalize();
      if (toward.dot(facing) < 0.35) continue;
      const to = c.position.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(eye);
      const dist = to.length();
      this.raycaster.set(eye, to.normalize());
      this.raycaster.far = dist - 0.3;
      if (this.raycaster.intersectObjects(this.level.occluders, false).length > 0) continue;
      best = c;
      bestD = d;
    }
    return best;
  }

  private executeCivilian(enemy: Enemy, victim: Enemy): void {
    const { audio, bus } = this.ctx;
    audio.enemyGunshot(enemy.position.distanceTo(this.player.position), enemy.gunKind);
    enemy.flashMuzzle();
    bus.emit(Events.Sound, { position: enemy.position.clone(), radius: 25, kind: 'gunshot' });
    const muzzle = enemy.muzzleWorld();
    const chest = victim.position.clone().setY(victim.headWorld().y - 0.42); // (they may be down on the floor)
    const dir = chest.clone().sub(muzzle).normalize();
    this.particles.tracer(muzzle, chest, 0xffe0b0);
    victim.die(chest, dir, this.world, 'torso');
    audio.fleshHit();
    this.spatter(chest, dir, true);
    const ai = this.civAIs.find((a) => a['civ'] === victim);
    ai?.dispose();
  }

  private onOverlayClick(): void {
    if (!this.over) return;
    if (this.won) return; // shift complete: P restarts, Esc goes to the office
    else this.ctx.bus.emit(Events.RestartLevel);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.code === 'KeyP' && this.over && this.won) {
      this.ctx.bus.emit(Events.RestartLevel);
      return;
    }
    if (e.code === 'Escape' && this.over) {
      this.ctx.bus.emit(Events.ReturnToMenu);
    }
  }

  // ----------------------------------------------------------------- update

  update(dt: number, _time: number): void {
    this.lights.update(dt, this.player.camera.getWorldPosition(this.eye), () => true);
    const { input } = this.ctx;

    // Re-lock the pointer if the player clicks back in mid-game
    if (!this.over && !input.pointerLocked && input.mouseHeld) {
      input.requestPointerLock();
    }

    // ---- Knife takedown: F next to an enemy grabs him, blade does the rest
    const jumped = !!this.ambush?.active;
    const tdTarget = this.takedown || jumped ? null : this.takedownTarget();
    this.hud.setTakedownHint(!!tdTarget && input.pointerLocked);
    if (
      tdTarget &&
      input.wasPressed('KeyF') &&
      input.pointerLocked &&
      !this.arsenal.reloading &&
      !this.drink.engaged &&
      !this.dropKick.engaged
    ) {
      this.takedown = tdTarget;
      this.player.cinematic = true; // the scene owns the camera until it's over
      this.player.aiming = false;
      tdTarget.beginExecution(this.world);
      this.takedownVm.start();
    }
    if (this.takedown) {
      if (!this.player.alive) {
        // Shot dead mid-execution: let go of everything
        this.takedownVm.abort();
        this.takedown = null;
        this.player.cinematic = false;
      } else {
        this.updateTakedownCamera(dt, _time);
      }
    }
    this.takedownVm.update(dt);
    const inTakedown = this.takedown !== null;

    // Weapon slots: 1 = pistol, 2 = shotgun. The current gun swings down out
    // of frame, then the other comes up — no switching mid-reload. Both hands
    // busy (the knife, a can, the floor) and whatever was held drops out of frame.
    this.arsenal.preUpdate(dt, input, {
      canSwitch: this.player.alive && !this.over,
      busy: inTakedown || jumped || this.drink.engaged || this.dropKick.engaged
    });
    const switching = this.arsenal.switching;
    const reloading = this.arsenal.reloading;

    // ---- Middle-finger emote: T raises it and it stays up; T again, a
    // reload, the knife, or dying puts the hand back on the gun
    if (
      input.wasPressed('KeyT') &&
      this.player.alive &&
      input.pointerLocked &&
      !reloading &&
      !inTakedown &&
      !jumped &&
      !this.over
    ) {
      this.emote.toggle();
    }
    if (reloading || inTakedown || jumped || !this.player.alive) this.emote.cancel();
    this.arsenal.hideSupportHand = this.emote.engaged;

    // ---- Deadbull on G. Not a cutscene: he keeps his feet and the mouse the
    // whole time, and the price of a full heal is three seconds with the gun
    // out of frame.
    if (
      input.wasPressed('KeyG') &&
      this.player.alive &&
      input.pointerLocked &&
      !inTakedown &&
      !jumped &&
      !this.over &&
      !reloading &&
      !this.dropKick.engaged
    ) {
      // The finger stays up if it was up: that is the left hand and this is
      // the right, and with the gun stowed there is nothing for it to do.
      this.drink.start();
    }
    if (!this.player.alive || inTakedown || jumped) this.drink.abort();

    // ---- Drop kick on Q. It plays whether or not anyone is in front of him:
    // a move that silently does nothing when you misjudge the range just
    // reads as a broken button.
    if (
      input.wasPressed('KeyQ') &&
      this.player.alive &&
      input.pointerLocked &&
      !inTakedown &&
      !jumped &&
      !this.over &&
      !reloading &&
      !this.drink.engaged &&
      this.player.grounded
    ) {
      if (this.dropKick.start()) {
        this.emote.cancel();
        this.player.cinematic = true; // the kick owns the camera until he's up
        this.player.aiming = false;
        this.kickVictim = this.kickTarget();
        this.beginKickRun(this.kickVictim);
      }
    }
    if (this.dropKick.engaged && !this.player.alive) {
      this.dropKick.abort();
      this.player.cinematic = false;
      this.kickVictim = null;
      this.endKickRun();
    }
    this.runKick(this.dropKick, dt);
    this.dropKick.update(dt);
    // Both hands are busy — or holding a drink — so nothing else can happen
    const busy = inTakedown || jumped || this.drink.engaged || this.dropKick.engaged;

    // Aim down sights on right mouse (sprinting drops the aim)
    const aiming =
      input.rightHeld &&
      input.pointerLocked &&
      this.player.alive &&
      !this.over &&
      !reloading &&
      !switching &&
      !busy;
    this.player.aiming = aiming;
    this.ambush?.update(dt);
    this.player.update(dt, this.level.colliders);
    this.updateHall(dt);
    this.updateAmbusher(dt);
    this.caption.update(dt);
    // Layered on after player.update so the leap and the landing ride on top
    // of the ordinary eye position instead of being overwritten by it
    this.dropKick.applyCamera(this.player);
    if (this.takedown) this.holdOn(this.takedownVm, this.takedown);
    this.arsenal.updateViewmodels(dt, aiming);
    this.emote.update(dt, this.player);
    this.drink.update(dt, this.player);
    // FOV zoom while aiming (the shotgun's bead zooms less than the irons)
    // …and a longer lens for the takedown, which the HUD letterboxes to match
    const targetFov = 74 - this.arsenal.zoomFov - 10 * this.takedownVm.cinema;
    // Halfway, so the bars' own slide lands in step with the lens
    this.hud.setCinematic(this.takedownVm.cinema > 0.5 || jumped, false);
    if (Math.abs(this.player.camera.fov - targetFov) > 0.01) {
      this.player.camera.fov = targetFov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.arsenal.aimBlend > 0.5);

    // Player shooting (semi-auto pistol; pump-paced shotgun) and R to reload.
    // The arsenal adds its own conditions: cooldown, no firing at a sprint
    // (the gun is down by your hip), mid-reload, mid-swap, the pump.
    const canFire = this.player.alive && input.pointerLocked && !busy;
    this.arsenal.updateFire(dt, input, canFire, (r, m, l) => this.hud.setAmmo(r, m, l));

    // Enemies + AI
    let anyAttacking = false;
    for (let i = 0; i < this.enemies.length; i++) {
      if (!this.awake) break;
      this.enemies[i].update(dt);
      if (this.enemies[i].alive) {
        // A man being executed has no AI any more — only the struggle
        if (!this.enemies[i].beingExecuted) {
          this.ais[i].update(dt);
          if (this.ais[i].state === 'attack') anyAttacking = true;
        }
      } else if (this.enemies[i].settled && !this.pooledCorpses.has(this.enemies[i])) {
        // Corpse has come to rest — pool of blood
        this.pooledCorpses.add(this.enemies[i]);
        const base = this.enemies[i].corpseBase();
        // Pool goes on whatever the body is actually lying on (floor, desk,
        // stair landing…) — never on a guessed floor height.
        const under = this.surfaceBelow(base, 3);
        if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
        this.ctx.audio.bodyThud(this.player.position.distanceTo(base));
      }
    }
    this.hud.setAlert(anyAttacking && this.player.alive);
    this.hud.setHealth(this.player.health, this.player.regenProgress);

    // Staff: run them, let the agents pick them off, pool the ones that fall
    this.staffHush.t -= dt;
    if (this.cleared) for (const ai of this.civAIs) if (ai.greet()) break;
    for (let i = 0; i < this.civilians.length; i++) {
      const c = this.civilians[i];
      if (!this.awake) break;
      c.update(dt);
      if (c.alive) this.civAIs[i]?.update(dt); // (the living come first in both lists)
      else if (c.settled && !this.pooledCorpses.has(c)) {
        this.pooledCorpses.add(c);
        const under = this.surfaceBelow(c.corpseBase(), 3);
        if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
      }
    }
    if (!this.over && this.awake) this.updateCivilianHunt(dt);
    const chairs = this.level.chairs;
    chairs.meet(this.player.position, 0.26);
    for (const e of this.enemies) if (e.alive) chairs.meet(e.position, 0.2);
    if (this.awake) for (const c of this.civilians) if (c.alive) chairs.meet(c.position, 0.2);
    chairs.update(dt, this.level.colliders);
    this.checkExit(dt);

    for (const f of this.level.flickering) f.update(dt);
    for (const g of this.level.glassPanes) g.update(dt);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);

    input.endFrame();
  }

  render(renderer: THREE.WebGLRenderer): void {
    // First frame of the level pays for every shader at once, behind the fade
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }

  // -------------------------------------------------------------- ballistics

  /** Nearest living agent close enough and in front of Ravi to grab. */
  private takedownTarget(): Enemy | null {
    if (!this.player.alive || this.over) return null;
    const fwd = this.player.forwardDir();
    let best: Enemy | null = null;
    let bestD = 2.3;
    for (const e of this.enemies) {
      if (!e.alive || e.beingExecuted || e.hold) continue;
      const to = e.position.clone().sub(this.player.position);
      if (Math.abs(to.y) > 1.2) continue; // same floor only
      to.y = 0;
      const d = to.length();
      if (d > bestD || d < 0.05) continue;
      if (to.normalize().dot(fwd) < 0.5) continue; // must be roughly ahead
      best = e;
      bestD = d;
    }
    return best;
  }

  /** Who the drop kick would land on right now, if anyone. */
  private kickTarget(): Enemy | null {
    if (this.over) return null;
    return this.kickTargetFrom(this.enemies);
  }

  /**
   * While the takedown runs the scene drives the camera: Ravi squares up
   * ~0.95m from the target, the view drags onto his face, and the whole
   * frame shakes with the struggle.
   */
  private updateTakedownCamera(dt: number, time: number): void {
    const enemy = this.takedown!;
    // He wrenches around to face Ravi; Ravi is pulled to grappling range
    enemy.faceToward(this.player.position, dt, 12);
    const away = this.player.position.clone().sub(enemy.position).setY(0).normalize();
    // The knife works from here; a fist needs him closer, so the counter steps in
    const anchor = enemy.position.clone().addScaledVector(away, this.takedownVm.standOff);
    anchor.y = this.player.position.y;
    this.player.position.lerp(anchor, Math.min(1, dt * 6));

    // Drag the view onto his face
    const head = enemy.position.clone().add(new THREE.Vector3(0, 1.32, 0)); // frame face AND chest — the stabs land low
    const dir = head.sub(this.player.eyePosition());
    const targetYaw = Math.atan2(-dir.x, -dir.z);
    const targetPitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
    let dYaw = targetYaw - this.player.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const k = Math.min(1, dt * 9);
    this.player.yaw += dYaw * k;
    this.player.pitch += (targetPitch - this.player.pitch) * k;

    // (No camera shake — the fight reads through the arms, the view stays steady.)
  }

  /** The man out of the cupboard: his body, the hands on him, and where he ends up. */
  private updateAmbusher(dt: number): void {
    const a = this.ambush;
    if (!a || this.through || a.state === 'wait') return;
    const e = a.enemy;
    e.update(dt * a.slow);
    a.late(dt);
    if (!e.alive && e.settled && !this.pooledCorpses.has(e)) {
      this.pooledCorpses.add(e);
      const at = e.corpseBase();
      const under = this.surfaceBelow(at, 3);
      if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
      this.ctx.audio.bodyThud(this.player.position.distanceTo(at));
    }
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart = 'torso',
    impulseScale = 1,
    /** A boot rather than a bullet: no hole, and no blood thrown. */
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    const { audio, bus } = this.ctx;
    enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
    if (opts.wound !== false) audio.fleshHit(); // a boot is not a bullet
    // A kick leaves no wound, so there is nothing to throw on the walls
    if (opts.wound !== false) this.spatter(point, dir, true);

    // Shooting one of your own staff is not progress: it doesn't count
    // towards the intruders and there's no kill confirm for it.
    if (enemy.civilian) {
      this.civAIs.find((a) => a['civ'] === enemy)?.dispose();
      bus.emit(Events.EnemyKilled, {
        name: enemy.name,
        remaining: this.remaining,
        headshot,
        by: byPlayer ? 'RAVI ✖' : 'POLICE FORCE'
      });
      return;
    }

    // The man in the hallway isn't one of the floor's
    if (enemy !== this.ambush?.enemy) this.remaining--;
    if (byPlayer) {
      audio.killConfirm();
      bus.emit(Events.HitMarker, { lethal: true });
    }

    bus.emit(Events.EnemyKilled, {
      name: enemy.name,
      remaining: this.remaining,
      headshot,
      by: byPlayer ? 'RAVI' : 'FRIENDLY FIRE'
    });

    if (this.remaining <= 0 && !this.cleared) {
      this.cleared = true;
      // Anyone still alive out there can stop running now
      // Worried rather than happy: they have just watched a raid go through
      for (const ai of this.civAIs) ai.calmDown('concerned');
      // The service door unlocks: panel goes from red to green
      this.level.exitPanel.emissive.setHex(0x2bff6a);
      this.level.exitPanel.color.setHex(0x0a2a12);
      this.level.exitPanelLight.color.setHex(0x2bff6a);
      this.ctx.audio.uiBeep(true);
      this.showBanner('FLOOR CLEAR — THE SERVICE DOOR IS OPEN');
    }
  }

  // ---------------------------------------------------------------- the way on

  /** A one-line prompt across the middle of the screen. */
  private showBanner(text: string): void {
    if (!this.banner) {
      this.banner = document.createElement('div');
      this.banner.className = 'intro-objective';
      this.ctx.uiRoot.appendChild(this.banner);
    }
    this.banner.textContent = text;
    this.banner.classList.remove('show');
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
  }

  /** Walk into the unlocked doorway to move on to the next level. */
  private checkExit(dt: number): void {
    if (this.leaving) {
      this.fade = Math.min(1, this.fade + dt * 1.4);
      if (this.fadeEl) this.fadeEl.style.opacity = String(this.fade);
      if (this.fade >= 1 && !this.handedOff) {
        this.handedOff = true;
        this.ctx.bus.emit(Events.OfficeComplete);
      }
      return;
    }
    if (!this.player.alive || this.over) return;
    const p = this.player.position;
    if (!this.level.exitTrigger.containsPoint(new THREE.Vector3(p.x, p.y + 0.9, p.z))) return;
    if (!this.cleared) {
      this.showBanner('LOCKED — CLEAR THE FLOOR FIRST');
      return;
    }
    this.leaving = true;
    this.showBanner('');
    if (!this.fadeEl) {
      this.fadeEl = document.createElement('div');
      this.fadeEl.className = 'intro-fade';
      this.ctx.uiRoot.appendChild(this.fadeEl);
    }
    this.ctx.input.exitPointerLock();
  }

}
