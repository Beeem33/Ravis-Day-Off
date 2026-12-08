import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { CombatScene } from './CombatScene';
import { BalconyBuilder, scorchTexture, type BalconyData, type Post } from '../environment/BalconyBuilder';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { LightBudget } from '../fx/LightBudget';
import { FPSPlayer } from '../entities/FPSPlayer';
import { WeaponViewmodel } from '../entities/WeaponViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { FloorHandsViewmodel } from '../entities/FloorHandsViewmodel';
import { Enemy } from '../entities/Enemy';
import { armWithAK } from '../entities/AkModel';
import { FPSHUD } from '../ui/FPSHUD';
import { QtePrompt } from '../ui/QtePrompt';
import { SlowMo } from '../core/SlowMo';
import { CameraFX } from '../core/CameraFX';
import { deadbullWrap } from '../environment/OfficeProps';

const FIRE_COOLDOWN = 0.17;
const MAG_SIZE = 10;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** His eye on all fours. */
const DOWN_EYE = 0.7;

type Stage = 'walk' | 'kickQte' | 'kicking' | 'after' | 'grenade' | 'down' | 'drinkQte' | 'drinking' | 'rising' | 'free' | 'leaving';

/** Somebody running for an exit down there. */
interface Runner {
  e: Enemy;
  path: THREE.Vector3[];
  leg: number;
  /** Marked for a hunter, and how many rounds it takes. */
  doomed: boolean;
  hitsLeft: number;
  out: boolean;
}

/** One of them down there with a rifle. */
interface Agent {
  e: Enemy;
  posts: THREE.Vector3[];
  post: number;
  wait: number;
  target: Runner | null;
  cool: number;
  shout: number;
}

/**
 * BalconyScene — the gallery over the atrium, between the call floor and the
 * office proper: the first time he sees how many of them there are.
 *
 * Every beat of it is a lesson. One of them is leaning on the rail watching
 * the floor below, back to the way in: time slows and it asks for the drop
 * kick, and he goes over the rail. Halfway along, one of them down there has
 * seen what happened to him and lobs a grenade up; it goes off beside Ravi
 * and puts him on his hands and knees on one hit point, with a Deadbull
 * rolled up in front of him. G, the can, back on his feet, and the door at
 * the end of the gallery is the way on to the office.
 *
 * Down below it all keeps going on its own: staff running for the exits and
 * the ones hunting them, hostages on their knees by reception, people hiding
 * behind whatever they could find.
 */
export class BalconyScene extends CombatScene<BalconyData> {
  static noQuickMelee = true;
  static noVending = true;

  private weapon!: WeaponViewmodel;
  private drink!: DrinkViewmodel;
  private dropKick!: DropKickViewmodel;
  private hands!: FloorHandsViewmodel;
  private hud!: FPSHUD;
  private prompt!: QtePrompt;
  private slow!: SlowMo;
  private lamps!: LightBudget;

  private stage: Stage = 'walk';
  private stageT = 0;
  private t = 0;
  private fireCooldown = 0;
  private ammo = MAG_SIZE;

  private lookout!: Enemy;
  /** The kick's fall: until he lands below. */
  private falling = false;
  private fallVoice: { set(distance: number): void; stop(): void } | null = null;
  private agents: Agent[] = [];
  private guard!: Enemy;
  private thrower!: Agent;
  private hostages: Enemy[] = [];
  private runners: Runner[] = [];
  private idle: Enemy[] = [];
  private nextRunner = 1.2;
  private people: Enemy[] = [];
  private pooled = new Set<Enemy>();
  private ambientT = 2;

  // The grenade
  private nade: THREE.Group | null = null;
  private nadeVel = new THREE.Vector3();
  private nadeLanded = -1;
  private blastAt = new THREE.Vector3();
  private flash: THREE.PointLight | null = null;
  private smokeT = 0;

  // On the floor
  private downFrom = new THREE.Vector3();
  private downYaw = 0;
  private can: THREE.Group | null = null;
  private canFrom = new THREE.Vector3();
  private canAt = new THREE.Vector3();
  private canT = -1;
  private reach = -1;
  private heartT = 0;
  private realDt = 1 / 60;

  private klaxon: { set(k: number): void; stop(): void } | null = null;
  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
  private whiteEl!: HTMLElement;
  private fade = 1;
  private unsubs: (() => void)[] = [];
  private exitOpen = 0;

  constructor(ctx: GameContext) {
    super(ctx);
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0xc9d3db);
    this.scene.fog = new THREE.Fog(0xa9adb0, 30, 80);

    this.level = new BalconyBuilder().build();
    this.scene.add(this.level.group);
    this.world = this.createPhysicsWorld(this.level.colliders);
    // The balustrade's full height is for him alone: a body going over the rail goes over it
    this.level.colliders.push(...this.level.guards);
    this.lamps = new LightBudget(this.scene, 14);
    this.lamps.adopt(this.level.group, () => 0);

    this.player = new FPSPlayer(this.level.playerSpawn, this.level.playerSpawnYaw, input, audio, bus);
    this.player.ground = () => 0;
    this.scene.add(this.player.camera);

    this.weapon = new WeaponViewmodel(this.player.camera);
    this.weapon.onReloadEvent = (e) => {
      if (e === 'magOut') audio.magOut();
      else if (e === 'magIn') audio.magIn();
      else if (e === 'rack') audio.slideRack();
      else if (e === 'done') this.ammo = MAG_SIZE;
    };
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.healed();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
      else if (e === 'done') this.beginRising();
    };
    this.dropKick = new DropKickViewmodel(this.player.camera);
    this.dropKick.onEvent = (e) => {
      if (e === 'launch') audio.kickWhoosh();
      else if (e === 'impact') this.kickLands();
      else if (e === 'land') audio.backLanding();
      else if (e === 'up') audio.scuff();
      else if (e === 'done') {
        this.player.cinematic = false;
        this.endKickRun();
        this.setStage('after');
        this.setObjective('THE STAIRS — END OF THE GALLERY');
      }
    };
    this.hands = new FloorHandsViewmodel(this.player.camera, this.scene);

    this.particles = new ParticleManager(this.scene, { smoke: 600 });
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    this.populate();

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    const count = this.ctx.uiRoot.querySelector('.hud-topleft') as HTMLElement | null;
    if (count) count.style.display = 'none';
    this.hud.show();
    this.buildUI();
    this.prompt = new QtePrompt(this.ui);
    this.slow = new SlowMo(this.ctx.engine);
    this.klaxon = audio.klaxonLoop();
    this.klaxon.set(0.18);

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      })
    );
    input.requestPointerLock();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    this.slow.reset();
    this.klaxon?.stop();
    this.fallVoice?.stop();
    this.ctx.audio.hushSfx(false, 0.1);
    this.hud.destroy();
    this.ui.remove();
    this.prompt.destroy();
    this.hands.dispose();
    this.lamps.dispose();
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-objective"></div>
      <div class="bal-white"></div>
      <div class="intro-fade" style="opacity:1"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.objective = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
    this.whiteEl = el.querySelector('.bal-white')!;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    if (text) this.objective.classList.add('show');
  }

  private setStage(s: Stage): void {
    this.stage = s;
    this.stageT = 0;
  }

  // ----------------------------------------------------------------- people

  private agent(at: THREE.Vector3, yaw: number, seed: number, ak = false): Enemy {
    const e = new Enemy(at.clone(), yaw, seed, { name: 'POLICE FORCE AGENT' });
    if (ak) armWithAK(e, true);
    this.add(e);
    return e;
  }

  private civilian(at: THREE.Vector3, yaw: number, seed: number): Enemy {
    const e = new Enemy(at.clone(), yaw, seed, { name: 'STAFF', civilian: true });
    const shirts = [0x2f4a6b, 0xe8e6df, 0x6b2f3a, 0x3b5a3a, 0x5b5f66, 0x8a6a4a, 0x1f2a44, 0xb8c4d0, 0x4a3b5e, 0xd9c7a0];
    e.restyleCrew({ cap: false, shirt: shirts[seed % shirts.length], glasses: seed % 4 === 1 });
    e.hideWeapon();
    this.add(e);
    return e;
  }

  private add(e: Enemy): void {
    this.scene.add(e.root);
    for (const p of e.parts) this.level.shootables.push(p);
    this.people.push(e);
  }

  private populate(): void {
    const L = this.level;
    // The one on the rail: rifle slung, both hands on the top of it, leaning out to watch
    this.lookout = this.agent(L.lookout.pos, L.lookout.yaw, 7);
    this.lookout.slingWeapon(true);

    // Below: the man over the hostages, the two working the floor, the one by the gallery's foot
    this.guard = this.agent(L.hostageGuard.pos, L.hostageGuard.yaw, 3, true);
    this.guard.setAiming(true);
    L.hostages.forEach((h, i) => {
      const e = this.civilian(h.pos, h.yaw, 20 + i);
      e.setKneeling(true);
      e.setHandsUp(true);
      e.setScared();
      this.hostages.push(e);
    });
    L.hunters.forEach((posts, i) => {
      const e = this.agent(posts[0], 0, 11 + i, i === 0);
      e.setAiming(true);
      this.agents.push({ e, posts, post: 0, wait: 0.5 + i, target: null, cool: 0, shout: 2 + i * 3 });
    });
    const th = this.agent(L.thrower.pos, L.thrower.yaw, 15);
    th.setAiming(true);
    this.thrower = { e: th, posts: [L.thrower.pos.clone()], post: 0, wait: 0, target: null, cool: 0, shout: 4 };
    this.agents.push(this.thrower);

    // The ones hiding
    L.cowering.forEach((c, i) => {
      const e = this.civilian(c.pos, c.yaw, 30 + i);
      e.setScared();
      e.setCoveringEars(true);
      e.pose = { crouch: 0.9, lean: 0.35 };
    });

    // The ones it's already too late for: dead where they fell, settled before he sees them
    L.corpses.forEach((c: Post, i) => {
      const e = this.civilian(c.pos, c.yaw, 40 + i);
      const fwd = V(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
      const chest = c.pos.clone().add(V(0, 1.25, 0));
      e.die(chest, fwd.clone().negate().setY(-0.2).normalize(), this.world, 'torso', 1.1);
    });
    for (let i = 0; i < 150; i++) {
      this.world.step(1 / 60);
      for (const e of this.people) if (!e.alive) e.update(1 / 60);
    }
    for (const e of this.people) if (!e.alive) this.poolCorpse(e, true);

    // The staff who are still to run for it, waiting out of sight
    for (let i = 0; i < 8; i++) {
      const e = this.civilian(V(0, -40, 0), 0, 60 + i);
      e.root.visible = false;
      e.setScared();
      this.idle.push(e);
    }
  }

  /** The lookout's pose for this frame: on the rail, now and then pointing someone out below. */
  private poseLookout(): void {
    const e = this.lookout;
    if (!e.alive) return;
    const point = (this.t % 7) > 5.6;
    const sway = Math.sin(this.t * 0.7) * 0.25;
    e.pose = point
      ? { handR: V(0.3, 1.32, -0.78), handL: V(-0.26, 1.1, -0.56), curl: 0.2, lean: 0.3, head: new THREE.Euler(-0.5, sway, 0) }
      : { handR: V(0.27, 1.1, -0.56), handL: V(-0.27, 1.1, -0.56), curl: 0.75, lean: 0.34, head: new THREE.Euler(-0.62, sway, 0) };
  }

  /** Send the next one running. */
  private spawnRunner(): void {
    const e = this.idle.pop();
    if (!e) return;
    const paths = this.level.runnerPaths;
    const path = paths[Math.floor(Math.random() * paths.length)];
    e.root.visible = true;
    e.position.copy(path[0]);
    e.faceToward(path[1], 1, 100);
    e.setRun(true);
    e.setWalk(1);
    const doomed = Math.random() < 0.7;
    this.runners.push({ e, path, leg: 1, doomed, hitsLeft: 1 + Math.floor(Math.random() * 3), out: false });
    if (Math.random() < 0.6) this.ctx.audio.enemyScream(0.5);
  }

  private updateRunners(dt: number): void {
    for (const r of this.runners) {
      if (r.out || !r.e.alive) continue;
      const to = r.path[r.leg].clone().sub(r.e.position).setY(0);
      const d = to.length();
      const step = 4.6 * dt;
      if (d <= step) {
        r.e.position.x = r.path[r.leg].x;
        r.e.position.z = r.path[r.leg].z;
        r.leg++;
        if (r.leg >= r.path.length) {
          // Out of a door and away
          r.out = true;
          r.e.root.visible = false;
          r.e.position.y = -40;
          continue;
        }
      } else {
        r.e.position.addScaledVector(to.normalize(), step);
      }
      r.e.faceToward(r.path[r.leg], dt, 10);
    }
  }

  /** The men with rifles: walk their beat, and turn on whoever is running. */
  private updateAgents(dt: number): void {
    const { audio } = this.ctx;
    const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
    for (const a of this.agents) {
      const e = a.e;
      if (!e.alive) continue;
      a.cool -= dt;
      a.shout -= dt;
      if (a === this.thrower && this.stage === 'grenade') continue;
      // Who to shoot at: the nearest runner still running, marked for it
      if (!a.target || !a.target.e.alive || a.target.out) {
        a.target = null;
        let best = 26;
        for (const r of this.runners) {
          if (!r.doomed || r.out || !r.e.alive || r.e.position.y < -20) continue;
          if (this.agents.some((o) => o !== a && o.target === r)) continue;
          const d = r.e.position.distanceTo(e.position);
          if (d < best) {
            best = d;
            a.target = r;
          }
        }
      }
      if (a.target) {
        e.setWalk(0);
        const chest = a.target.e.position.clone().add(V(0, 1.25, 0));
        e.faceToward(a.target.e.position, dt, 6);
        if (a.cool <= 0) {
          a.cool = 0.22 + Math.random() * 0.3;
          e.flashMuzzle();
          e.root.updateMatrixWorld(true);
          const muzzle = e.muzzleWorld();
          audio.enemyGunshot(muzzle.distanceTo(eye));
          const miss = Math.random() < 0.35;
          const aim = chest.clone().add(V((Math.random() - 0.5) * (miss ? 1.6 : 0.3), (Math.random() - 0.5) * (miss ? 0.8 : 0.3), (Math.random() - 0.5) * (miss ? 1.6 : 0.3)));
          const dir = aim.clone().sub(muzzle).normalize();
          if (miss) {
            const end = this.castBullet(muzzle, dir, e);
            this.particles.tracer(muzzle, end, 0xffe0b0);
          } else {
            this.particles.tracer(muzzle, aim, 0xffe0b0);
            a.target.hitsLeft--;
            audio.fleshHit();
            this.particles.bloodMist(aim, dir, false, this.level.lowerY + 0.02);
            if (a.target.hitsLeft <= 0) {
              const r = a.target;
              r.e.die(aim, dir, this.world, Math.random() < 0.2 ? 'head' : 'torso', 1.3);
              this.spatter(aim, dir, true);
              audio.enemyScream(0.9);
              a.target = null;
            }
          }
        }
        if (a.shout <= 0) {
          a.shout = 4 + Math.random() * 5;
          audio.enemyShout(e.position.distanceTo(eye));
        }
        continue;
      }
      // Nobody to shoot: walk the beat, rifle up, looking about
      if (a.posts.length < 2) {
        e.setWalk(0);
        continue;
      }
      const goal = a.posts[a.post];
      const to = goal.clone().sub(e.position).setY(0);
      if (to.length() < 0.3) {
        e.setWalk(0);
        a.wait -= dt;
        if (a.wait <= 0) {
          a.post = (a.post + 1) % a.posts.length;
          a.wait = 1 + Math.random() * 2;
        }
      } else {
        e.setWalk(0.55);
        e.position.addScaledVector(to.normalize(), 1.3 * dt);
        e.faceToward(goal, dt, 5);
      }
    }
    // The man over the hostages keeps his rifle on them, and on the gallery once things go loud up there
    const g = this.guard;
    if (g.alive) {
      const look = this.stage === 'walk' || this.stage === 'kickQte' ? this.hostages[1].position : this.player.position;
      g.faceToward(look, dt, 3);
    }
    for (const h of this.hostages) if (h.alive && Math.random() < dt * 0.4) h.flinch(0.6);
  }

  // ------------------------------------------------------------------ update

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    this.realDt = this.slow.update(dt);
    this.t += dt;
    this.stageT += this.realDt;

    // The way in: up out of black
    if (this.stage !== 'leaving' && this.fade > 0) {
      this.fade = Math.max(0, this.fade - this.realDt * 1.2);
      this.fadeEl.style.opacity = String(this.fade);
    }
    if (!input.pointerLocked && input.mouseHeld && this.stage !== 'leaving') input.requestPointerLock();

    this.updateStage(dt);

    // The atrium, on its own clock
    this.nextRunner -= dt;
    if (this.nextRunner <= 0) {
      this.nextRunner = 3 + Math.random() * 3.5;
      this.spawnRunner();
    }
    this.updateRunners(dt);
    this.updateAgents(dt);
    this.poseLookout();
    this.ambientT -= dt;
    if (this.ambientT <= 0) {
      // Gunfire from somewhere else in the building, now and then a scream
      this.ambientT = 1.5 + Math.random() * 3.5;
      this.ctx.audio.enemyGunshot(28 + Math.random() * 20);
      if (Math.random() < 0.3) this.ctx.audio.enemyScream(0.35);
    }

    // Movement and the gun
    const free = this.stage === 'walk' || this.stage === 'after' || this.stage === 'free' || this.stage === 'grenade';
    const busy = this.dropKick.engaged || this.drink.engaged || !free;
    this.runKick(this.dropKick, dt);
    this.dropKick.update(dt);
    const aiming = free && input.rightHeld && input.pointerLocked && !this.weapon.reloading && !busy && this.stage !== 'walk';
    this.player.aiming = aiming;
    this.player.update(dt, this.level.colliders);
    this.dropKick.applyCamera(this.player);
    this.applyDown();
    // The gun's out of frame while he's on the floor or kicking
    const stowed = this.dropKick.engaged || this.drink.engaged || this.stage === 'down' || this.stage === 'drinkQte' || this.stage === 'drinking' || (this.stage === 'rising' && this.stageT < 0.5);
    this.weapon.stow = stowed ? Math.min(1, this.weapon.stow + this.realDt * 6) : Math.max(0, this.weapon.stow - this.realDt * 4);
    this.weapon.update(dt, this.player, this.player.lastMouseDX, this.player.lastMouseDY, aiming);
    this.drink.update(this.realDt, this.player);
    this.updateHands();
    const targetFov = this.stage === 'kickQte' ? 62 : 74 - 22 * this.weapon.aimBlend;
    const fov = this.player.camera.fov + (targetFov - this.player.camera.fov) * Math.min(1, this.realDt * 8);
    if (Math.abs(this.player.camera.fov - fov) > 0.01) {
      this.player.camera.fov = fov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.weapon.aimBlend > 0.5);

    // Shooting: not before the kick (the lesson is the kick)
    this.fireCooldown -= dt;
    const canFire = free && this.stage !== 'walk' && this.fireCooldown <= 0 && input.pointerLocked && !this.player.sprinting && !this.weapon.reloading && !busy;
    if (input.consumeClick() && canFire) {
      if (this.ammo > 0) {
        this.fireCooldown = FIRE_COOLDOWN;
        this.ammo--;
        this.playerShoot();
      } else {
        this.ctx.audio.dryFire();
        this.weapon.startReload();
      }
    }
    if (input.wasPressed('KeyR') && this.ammo < MAG_SIZE && !busy && free) this.weapon.startReload();
    this.hud.setAmmo(this.ammo, MAG_SIZE, this.weapon.reloading);
    this.hud.setHealth(this.player.health, 0);

    for (const e of this.people) {
      e.update(dt);
      if (!e.alive) this.poolCorpse(e, false);
    }
    this.updateWorld(dt);
    this.stepWorld(dt);
    input.endFrame();
  }

  private updateStage(dt: number): void {
    const { input } = this.ctx;
    const p = this.player;
    switch (this.stage) {
      case 'walk': {
        // Out of the passage onto the gallery, and there he is
        if (p.position.z < 3.3 && this.lookout.alive) this.beginKickQte();
        break;
      }
      case 'kickQte': {
        // Square up on his back while the world all but stops
        this.easeLook(this.lookout.position.clone().add(V(0, 1.05, 0)), 5);
        this.heartbeat();
        if (input.wasPressed('KeyQ')) this.kick();
        break;
      }
      case 'kicking': {
        if (this.falling) {
          const base = this.lookout.corpseBase();
          this.fallVoice?.set(base.distanceTo(p.position));
          if (base.y < this.level.lowerY + 0.9 || this.stageT > 4) this.lookoutLands(base);
        }
        break;
      }
      case 'after': {
        if (p.position.x > this.level.blastX) this.throwGrenade();
        break;
      }
      case 'grenade':
        this.updateGrenade(dt);
        break;
      case 'down':
        this.updateDown();
        break;
      case 'drinkQte':
        this.heartbeat();
        if (input.wasPressed('KeyG')) this.pickUp();
        break;
      case 'drinking':
        this.updatePickUp();
        break;
      case 'rising':
        // Eyes up off the floor as he gets up, back along the gallery
        p.pitch += (-0.06 - p.pitch) * Math.min(1, this.realDt * 3.5);
        if (this.stageT >= 0.9) {
          p.cinematic = false;
          this.hands.visible = false;
          this.setStage('free');
          this.setObjective('THE STAIRS — END OF THE GALLERY');
        }
        break;
      case 'free':
      case 'leaving':
        break;
    }
    if (this.stage === 'free' || this.stage === 'after' || this.stage === 'leaving') this.updateExit(dt);
  }

  /** Turn him toward a point, a little each frame (the camera's his only while he's free). */
  private easeLook(at: THREE.Vector3, rate: number): void {
    const eye = this.player.eyePosition();
    const d = at.clone().sub(eye);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    let dy = yaw - this.player.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const k = Math.min(1, this.realDt * rate);
    this.player.yaw += dy * k;
    this.player.pitch += (pitch - this.player.pitch) * k;
  }

  private heartbeat(): void {
    this.heartT -= this.realDt;
    if (this.heartT <= 0) {
      this.heartT = 1.0;
      this.ctx.audio.heartbeat();
    }
  }

  // ------------------------------------------------------------ the drop kick

  private beginKickQte(): void {
    this.setStage('kickQte');
    this.player.cinematic = true;
    this.slow.target = 0.05;
    this.slow.rate = 7;
    this.heartT = 0.4;
    this.ctx.audio.timeSlow();
    this.prompt.show('Q', 'DROP KICK');
  }

  private kick(): void {
    if (!this.dropKick.start()) return;
    this.prompt.hit();
    this.setStage('kicking');
    this.player.aiming = false;
    this.beginKickRun(this.lookout);
    // The run-up and the kick at a crawl; the world catches up as he goes over
    this.slow.target = 0.35;
    this.slow.rate = 6;
  }

  /** Both boots in his back: through the glass, and over. */
  private kickLands(): void {
    const e = this.lookout;
    if (!e.alive) return;
    this.dropKick.hit = true;
    const { audio } = this.ctx;
    const chest = e.position.clone().add(V(0, 1.27, 0));
    const fwd = this.player.forwardDir().setY(0).normalize();
    // The pane in front of him goes as he hits it
    const pane = this.level.kickPane;
    if (!pane.broken) this.shatterPane(pane, V(e.position.x, 0.75, -1.4), fwd.clone());
    this.particles.glassShards(V(e.position.x, 0.8, -1.45), fwd.clone().setY(0.2).normalize(), this.level.lowerY);
    e.pose = null;
    this.killEnemy(e, chest, fwd.clone().multiplyScalar(0.55).setY(0.84), true, false, 'torso', 1.2, { wound: false });
    // Out over the rail and down: up a little, mostly out
    e.launch(V(fwd.x * 6.8, 3.6, fwd.z * 6.8 - 1.2));
    audio.kickImpact();
    this.fallVoice = audio.fallScream();
    this.falling = true;
    CameraFX.kick('shotgun');
    // He's over: let the fall itself be slow
    this.slow.target = 0.25;
    this.slow.rate = 8;
    this.ctx.bus.emit(Events.Sound, { position: e.position.clone(), radius: 30, kind: 'impact' });
  }

  /** On the stone below. */
  private lookoutLands(base: THREE.Vector3): void {
    this.falling = false;
    this.fallVoice?.stop();
    this.fallVoice = null;
    const { audio } = this.ctx;
    audio.bodyThud(0);
    audio.bodyThud(4);
    this.particles.dust(V(base.x, this.level.lowerY + 0.1, base.z), 1.1, 1.2);
    this.particles.bloodMist(V(base.x, this.level.lowerY + 0.25, base.z), V(0, 1, 0), true, this.level.lowerY + 0.02);
    this.slow.target = 1;
    this.slow.rate = 5;
    audio.timeSnap();
    // Everyone down there knows where Ravi is now
    for (const a of this.agents) a.shout = Math.min(a.shout, 0.3 + Math.random());
  }

  // ------------------------------------------------------------------ the blast

  private throwGrenade(): void {
    const { audio } = this.ctx;
    this.setStage('grenade');
    const th = this.thrower.e;
    // From the one at the gallery's foot if he's still up; otherwise from out of sight under it
    const from = th.alive ? th.rightHandWorld(new THREE.Vector3()).add(V(0, 0.3, 0)) : V(this.player.position.x - 2, this.level.lowerY + 1.8, -3.2);
    if (th.alive) {
      th.faceToward(this.player.position, 1, 100);
      th.pose = { handR: V(0.25, 1.9, -0.25), curl: 0.8 };
      audio.enemyShout(th.position.distanceTo(this.player.position) * 0.5);
    }
    const target = V(Math.min(this.player.position.x + 2.4, 37), 0.12, 0.35);
    const T = 1.5;
    const g = V(0, -12, 0);
    this.nadeVel.copy(target).sub(from).addScaledVector(g, -0.5 * T * T).multiplyScalar(1 / T);
    this.nade = this.grenadeModel();
    this.nade.position.copy(from);
    this.scene.add(this.nade);
    this.nadeLanded = -1;
    audio.grenadePin();
  }

  private grenadeModel(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.7 }));
    body.scale.set(1, 1.2, 1);
    g.add(body);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.04, 8), new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.7, roughness: 0.4 }));
    top.position.y = 0.06;
    g.add(top);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.08, 0.02), top.material);
    lever.position.set(0.03, 0.03, 0);
    lever.rotation.z = -0.3;
    g.add(lever);
    return g;
  }

  private updateGrenade(dt: number): void {
    const n = this.nade;
    if (!n) return;
    const p = this.player.position;
    if (this.nadeLanded < 0) {
      this.nadeVel.y -= 12 * dt;
      n.position.addScaledVector(this.nadeVel, dt);
      n.rotation.x += dt * 14;
      n.rotation.z += dt * 9;
      if (this.nadeVel.y < 0 && n.position.y <= 0.05) {
        n.position.y = 0.05;
        this.nadeLanded = 0;
        this.ctx.audio.grenadeBounce(n.position.distanceTo(p));
        // It skips on toward him off the carpet
        this.nadeVel.set(p.x - n.position.x, 0, p.z - n.position.z).normalize().multiplyScalar(1.4);
      }
      return;
    }
    this.nadeLanded += dt;
    const toHim = V(p.x - n.position.x, 0, p.z - n.position.z);
    if (toHim.length() > 1.1) n.position.addScaledVector(this.nadeVel, dt);
    this.nadeVel.multiplyScalar(Math.max(0, 1 - dt * 2.2));
    n.rotation.y += dt * 6 * this.nadeVel.length();
    if (this.nadeLanded >= 0.85) this.explode();
  }

  private explode(): void {
    const { audio, bus } = this.ctx;
    const n = this.nade!;
    const at = n.position.clone();
    this.scene.remove(n);
    this.nade = null;
    this.blastAt.copy(at);
    this.particles.explosion(at.clone().setY(0.4), 3.2);
    this.particles.sparks(at.clone().setY(0.3), V(0, 1, 0), 26, 0);
    this.particles.dust(at, 2.2, 1.6);
    audio.explosion(1);
    audio.glassShatter(2);
    CameraFX.kick('shotgun');
    CameraFX.kick('shotgun');
    // The flash, off the walls and ceiling
    this.flash = new THREE.PointLight(0xffb066, 60, 16, 1.4);
    this.flash.position.copy(at).setY(1);
    this.scene.add(this.flash);
    // The panes either side of it go
    for (const pane of this.level.glassPanes) {
      if (pane.broken) continue;
      const c = pane.center();
      if (Math.abs(c.x - at.x) < 3.2) this.shatterPane(pane, c, V(0, 0.2, -1));
    }
    // Soot where it went off
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false }));
    scorch.rotation.x = -Math.PI / 2;
    scorch.position.copy(at).setY(0.008);
    this.scene.add(scorch);
    const wallScorch = scorch.clone();
    wallScorch.rotation.set(0, Math.PI, 0);
    wallScorch.position.set(at.x, 1.0, 1.78);
    wallScorch.scale.set(1.2, 1.4, 1);
    this.scene.add(wallScorch);
    // Ceiling tiles down
    for (let i = 0; i < 5; i++) {
      const tile = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.6), new THREE.MeshLambertMaterial({ color: 0xd8d6d0 }));
      const pos = V(at.x + (Math.random() - 0.5) * 2.4, 3.0, 0.2 + (Math.random() - 0.5) * 2);
      tile.position.copy(pos);
      const body = new CANNON.Body({ mass: 0.6, shape: new CANNON.Box(new CANNON.Vec3(0.3, 0.01, 0.3)), position: new CANNON.Vec3(pos.x, pos.y, pos.z) });
      body.angularVelocity.set(Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2);
      this.addDebris(tile, body);
    }
    // Him: one hit point, thrown back, ears gone
    this.player.health = 1;
    bus.emit(Events.PlayerDamaged, { health: 1, maxHealth: this.player.maxHealth });
    audio.hushSfx(true, 0.15);
    audio.wakeRing(5);
    this.whiteEl.style.transition = 'none';
    this.whiteEl.style.opacity = '0.9';
    void this.whiteEl.offsetWidth;
    this.whiteEl.style.transition = 'opacity 1.6s ease-out';
    this.whiteEl.style.opacity = '0';
    this.beginDown();
  }

  // ---------------------------------------------------------------- on the floor

  private beginDown(): void {
    const p = this.player;
    this.setStage('down');
    p.cinematic = true;
    p.aiming = false;
    this.downFrom.copy(p.position);
    this.downYaw = p.yaw;
    this.setObjective('');
  }

  /** The blast throws him a step, and he goes down onto his hands. */
  private updateDown(): void {
    const p = this.player;
    const t = this.stageT;
    // Thrown back from it
    if (t < 0.3) {
      const away = V(p.position.x - this.blastAt.x, 0, p.position.z - this.blastAt.z);
      if (away.lengthSq() < 1e-4) away.set(-1, 0, 0);
      away.normalize().multiplyScalar(3.2 * this.realDt * (1 - t / 0.3));
      p.shove(away.x, away.z, this.level.colliders);
    }
    // Facing along the gallery the way he was going, looking at the floor in front of him
    let dy = this.downYaw - p.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    p.yaw += dy * Math.min(1, this.realDt * 3);
    p.pitch += (-0.86 - p.pitch) * Math.min(1, this.realDt * 4);
    if (t > 0.55 && !this.hands.visible) {
      this.hands.visible = true;
      this.ctx.audio.bodyThud(0);
      this.ctx.audio.scuff();
    }
    // The can comes rolling out from under the bench and stops in front of him
    if (t > 1.3 && !this.can) this.rollCan();
    if (this.can && this.canT >= 0) {
      this.canT = Math.min(1, this.canT + this.realDt / 1.1);
      const k = 1 - Math.pow(1 - this.canT, 3);
      this.can.position.lerpVectors(this.canFrom, this.canAt, k);
      this.can.rotation.x = -k * 7;
      if (this.canT >= 1 && this.stage === 'down') {
        this.setStage('drinkQte');
        this.prompt.show('G', 'DRINK DEADBULL TO HEAL');
        this.heartT = 0;
      }
    }
    // The world comes back slowly
    if (this.flash) {
      this.flash.intensity *= Math.max(0, 1 - this.realDt * 6);
      if (this.flash.intensity < 0.3) {
        this.scene.remove(this.flash);
        this.flash = null;
      }
    }
  }

  /** The camera on all fours: on top of where the player put it. */
  private applyDown(): void {
    const s = this.stage;
    if (s !== 'down' && s !== 'drinkQte' && s !== 'drinking' && s !== 'rising') return;
    const cam = this.player.camera;
    const standEye = this.player.eyeHeight;
    let k: number;
    if (s === 'down') {
      const u = Math.min(1, this.stageT / 0.7);
      // Down hard, a little bounce off the hands
      k = u < 1 ? 1 - Math.pow(1 - u, 3) : 1;
      k += Math.sin(Math.min(1, this.stageT / 0.9) * Math.PI) * 0.05 * (this.stageT > 0.55 ? 1 : 0);
    } else if (s === 'rising') {
      const u = Math.min(1, this.stageT / 0.9);
      k = 1 - u * u * (3 - 2 * u);
    } else k = 1;
    const drop = (standEye - DOWN_EYE) * k;
    // Breathing, heavy
    const breathe = Math.sin(this.t * 2.4 / Math.max(0.05, this.slow.scale)) * 0.012 * k;
    cam.position.y -= drop - breathe;
    // Forward over the hands, and a roll that settles
    const fwd = V(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    cam.position.addScaledVector(fwd, 0.16 * k);
    const roll = s === 'down' ? Math.sin(Math.min(1, this.stageT / 1.4) * Math.PI) * 0.14 : 0;
    cam.rotation.z += roll * k;
    cam.updateMatrixWorld(true);
  }

  private rollCan(): void {
    const p = this.player.position;
    const yaw = this.player.yaw;
    const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = V(Math.cos(yaw), 0, -Math.sin(yaw));
    // Lying on its side: a Deadbull's 500 ml, the same print as the ones on the desks
    const g = new THREE.Group();
    const label = new THREE.MeshStandardMaterial({ map: deadbullWrap(2), roughness: 0.45, metalness: 0.35 });
    const alu = new THREE.MeshStandardMaterial({ color: 0xc9ced7, roughness: 0.28, metalness: 0.85 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.19, 22), [label, alu, alu]);
    body.rotation.y = -Math.PI / 2;
    const tilt = new THREE.Group();
    tilt.add(body);
    tilt.rotation.z = Math.PI / 2;
    g.add(tilt);
    this.canAt.copy(p).addScaledVector(fwd, 0.85).addScaledVector(right, 0.1).setY(0.042);
    this.canFrom.copy(this.canAt).addScaledVector(right, 1.6).addScaledVector(fwd, 0.5);
    g.position.copy(this.canFrom);
    g.rotation.y = yaw;
    this.scene.add(g);
    this.can = g;
    this.canT = 0;
    this.ctx.audio.canClatter(0.6);
  }

  /** The palms, under his shoulders, a little ahead. */
  private palms(): { l: THREE.Vector3; r: THREE.Vector3 } {
    const p = this.player.position;
    const yaw = this.player.yaw;
    const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = V(Math.cos(yaw), 0, -Math.sin(yaw));
    const base = p.clone().addScaledVector(fwd, 0.4).setY(0.005);
    return { l: base.clone().addScaledVector(right, -0.22), r: base.clone().addScaledVector(right, 0.22) };
  }

  private updateHands(): void {
    if (!this.hands.visible) return;
    const { l, r } = this.palms();
    // Rising: the hands come up off the floor and away
    if (this.stage === 'rising') {
      const k = Math.min(1, this.stageT / 0.5);
      l.y += k * 0.5;
      r.y += k * 0.5;
      if (k >= 1) this.hands.visible = false;
    }
    const reachTo = this.reach >= 0 && this.can ? this.can.position.clone().setY(0.05) : null;
    this.hands.update(l, r, this.player.yaw, reachTo, Math.max(0, Math.min(1, this.reach)));
  }

  private pickUp(): void {
    this.prompt.hit();
    this.setStage('drinking');
    this.reach = 0;
  }

  /** Out to it, round it, and up: then it's the drink's. */
  private updatePickUp(): void {
    if (this.reach < 0) return;
    this.reach += this.realDt / 0.45;
    if (this.reach >= 1.05 && this.can) {
      this.scene.remove(this.can);
      this.can = null;
      this.reach = -1;
      this.hands.freeRight(true);
      this.drink.start(true);
      this.ctx.audio.scuff();
    }
  }

  private healed(): void {
    this.player.healFull();
    this.ctx.audio.hushSfx(false, 1.2);
  }

  private beginRising(): void {
    this.hands.freeRight(false);
    this.setStage('rising');
    this.ctx.audio.effortGrunt?.();
    this.ctx.audio.slideRack();
  }

  // ---------------------------------------------------------------------- exit

  private updateExit(dt: number): void {
    const p = this.player.position;
    const at = this.level.exitAt;
    const near = Math.abs(p.z - at.z) < 1.4 && p.x > at.x - 2.4;
    if (near && this.exitOpen === 0) this.ctx.audio.doorOpen?.();
    if (near) this.exitOpen = Math.min(1, this.exitOpen + dt * 2.2);
    const k = this.exitOpen * this.exitOpen * (3 - 2 * this.exitOpen);
    this.level.exitPivot.rotation.y = 1.45 * k;
    if (this.stage === 'free' && near && p.x > at.x - 1.4) {
      this.setStage('leaving');
      this.setObjective('');
      this.ctx.input.exitPointerLock();
    }
    if (this.stage === 'leaving') {
      this.fade = Math.min(1, this.fade + this.realDt * 1.4);
      this.fadeEl.style.opacity = String(this.fade);
      if (this.fade >= 1 && this.stageT > 0.5) {
        this.stageT = -1000;
        this.ctx.bus.emit(Events.BalconyComplete);
      }
    }
  }

  // ------------------------------------------------------------------ world

  private updateWorld(dt: number): void {
    const L = this.level;
    // The fires below, and their light
    for (const f of L.fires) {
      this.particles.fire(f.at, f.size, 1);
      if (Math.random() < dt * 1.5) this.particles.smokeColumn(f.at.clone().setY(f.at.y + 0.8), f.size, 0.6);
      f.light.intensity = (f.size > 0.6 ? 6 : 3) * (0.8 + 0.25 * Math.sin(this.t * 13 + f.at.x) + 0.15 * Math.random());
    }
    // The alarm beacons
    for (const s of L.strobes) {
      const on = (this.t * 1.6 + s.phase) % 1 < 0.22;
      s.light.intensity = on ? 7 : 0;
      s.mat.color.setHex(on ? 0xff2a1e : 0x400404);
    }
    // The screen pulses
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 4);
    L.screen.color.setRGB(pulse, pulse, pulse);
    // The panel hanging off its wires spits now and then
    if (Math.random() < dt * 0.8) this.particles.electricSparks(L.sparkAt, 8);
    // Where the grenade went off: smoke for a while
    if (this.blastAt.lengthSq() > 0) {
      this.smokeT += dt;
      if (this.smokeT < 14 && Math.random() < dt * 3) this.particles.smokeColumn(this.blastAt.clone().setY(0.3), 0.8, 0.7);
    }
  }

  private stepWorld(dt: number): void {
    for (const g of this.level.glassPanes) g.update(dt);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    this.lamps.update(dt, this.player.camera.getWorldPosition(new THREE.Vector3()), () => true);
  }

  /** A body that's stopped moving gets its pool. */
  private poolCorpse(e: Enemy, quiet: boolean): void {
    if (e.alive || !e.settled || this.pooled.has(e) || !e.root.visible) return;
    this.pooled.add(e);
    const base = e.corpseBase();
    const under = this.surfaceBelow(base, 3);
    if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
    if (!quiet) this.ctx.audio.bodyThud(this.player.position.distanceTo(base));
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }

  // ------------------------------------------------------------- ballistics

  private playerShoot(): void {
    const { audio, bus } = this.ctx;
    audio.playerGunshot();
    this.weapon.fire();
    bus.emit(Events.Sound, { position: this.player.position.clone(), radius: 30, kind: 'gunshot' });
    const speedFactor = this.player.currentSpeed / 6.6;
    let spread = 0.0045 + speedFactor * 0.028;
    spread *= 1 - 0.8 * this.weapon.aimBlend;
    const eye = this.player.eyePosition();
    const dir = new THREE.Vector3();
    this.player.camera.getWorldDirection(dir);
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread * 2;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    const end = this.castBullet(eye, dir, null);
    this.particles.tracer(this.weapon.muzzleWorld(), end);
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart = 'torso',
    impulseScale = 1,
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    const { audio, bus } = this.ctx;
    enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
    if (opts.wound !== false) {
      audio.fleshHit();
      this.spatter(point, dir, true);
    }
    if (byPlayer && !enemy.civilian) {
      audio.killConfirm();
      bus.emit(Events.HitMarker, { lethal: true });
      bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: 'RAVI' });
    }
    for (const a of this.agents) if (a.target?.e === enemy) a.target = null;
  }
}
