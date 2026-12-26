import * as THREE from 'three';
import { Controls, keyName } from '../core/Controls';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { CombatScene } from './CombatScene';
import { BalconyBuilder, type BalconyData, type Post } from '../environment/BalconyBuilder';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { LightBudget } from '../fx/LightBudget';
import { stairBFloor } from '../environment/StairB';
import { GalleryFx } from '../fx/GalleryFx';
import { FPSPlayer } from '../entities/FPSPlayer';
import { WeaponViewmodel } from '../entities/WeaponViewmodel';
import { GalleryKick } from '../entities/GalleryKick';
import { Enemy } from '../entities/Enemy';
import { FloorPlanner } from '../entities/FloorPlanner';
import { armWithAK } from '../entities/AkModel';
import { FPSHUD } from '../ui/FPSHUD';
import { QtePrompt } from '../ui/QtePrompt';
import { SlowMo } from '../core/SlowMo';
import { InvasionSong } from '../core/InvasionSong';
import { CameraFX } from '../core/CameraFX';
import { ecMug } from '../environment/Level13Props';
import { gkit } from '../environment/GalleryKit';
import { bistroChair } from '../environment/GalleryProps';

const FIRE_COOLDOWN = 0.17;
const MAG_SIZE = 10;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

type Stage = 'walk' | 'kickQte' | 'kicking' | 'after' | 'leaving';

/** Somebody down there: running for an exit, or standing their ground. */
interface Runner {
  e: Enemy;
  path: THREE.Vector3[];
  leg: number;
  /** Marked for a hunter, and how many rounds it takes. */
  doomed: boolean;
  hitsLeft: number;
  out: boolean;
  /** Not running anywhere (somebody throwing things, the man with the rifle): moved by the scene, if at all. */
  stay?: boolean;
  /** Shooting back: who they go for first. */
  threat?: boolean;
  /** Till the next look back over the shoulder (below zero: looking). */
  lookT?: number;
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
  /** The corners still to go by on the way to the next post. */
  way?: THREE.Vector3[];
}

/** One of the staff with a gun now. */
interface Fighter {
  e: Enemy;
  cool: number;
  /** Who he's on. */
  target: Agent | null;
}

/** Something thrown: a mug, a chair, in the air. */
interface Thrown {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  target: Agent;
  t: number;
  /** A chair: it's still a chair when it lands. Anything else is bits. */
  chair: boolean;
}

/** Somebody throwing things from behind the café counter. */
interface Thrower {
  e: Enemy;
  runner: Runner;
  next: number;
  left: number;
  windup: number;
}

/**
 * BalconyScene — the gallery over the atrium, between the call floor and the
 * office proper: the first time he sees how many of them there are, and the
 * first time he sees the staff fight back.
 *
 * He comes up stairwell B from the corridor the ceiling came down in and out
 * through its fire door. One of them is leaning on the rail watching the
 * floor below, back to the door: time slows and it asks for the drop kick,
 * and he goes over the rail. And that's what starts it. Down there the men
 * with rifles turn their guns up at the gallery and on whoever's running;
 * the hostages by reception go for the man over them and one of them comes
 * up with his rifle; three of the staff come out of a door under the gallery
 * and rush the one at its foot; the café throws everything it has. Ravi
 * walks the length of the gallery through it, to the door at the end.
 */
export class BalconyScene extends CombatScene<BalconyData> {
  static noQuickMelee = true;
  static noVending = true;

  private weapon!: WeaponViewmodel;
  private dropKick!: GalleryKick;
  /** The boots are on the lookout's back: not off it, and over, yet. */
  private booted = false;
  private hud!: FPSHUD;
  private prompt!: QtePrompt;
  private slow!: SlowMo;
  private lamps!: LightBudget;
  private fx!: GalleryFx;
  /** One of the café's chairs, to be thrown: copies of it share everything. */
  private chair!: THREE.Object3D;
  protected impactDust = true;
  protected debrisFloor = -8;

  private stage: Stage = 'walk';
  private stageT = 0;
  private t = 0;
  private fireCooldown = 0;
  private ammo = MAG_SIZE;

  private lookout!: Enemy;
  /** The kick's fall: until he lands below. */
  private falling = false;
  private fallT = 0;
  /** Seconds since the kick tore the top rail out (-1: it's whole). */
  private railT = -1;
  private fallVoice: { set(distance: number): void; stop(): void } | null = null;
  private agents: Agent[] = [];
  private floor!: FloorPlanner;
  private guard!: Agent;
  private foot!: Agent;
  private hostages: Enemy[] = [];
  private runners: Runner[] = [];
  private idle: Enemy[] = [];
  private nextRunner = 1.2;
  private people: Enemy[] = [];
  private pooled = new Set<Enemy>();
  private ambientT = 2;
  private realDt = 1 / 60;
  private heartT = 0;

  // The fire door out of the stairwell
  private entryOpen = -1;
  private entryCollider: Collider = { box: new THREE.Box3(V(-0.62, 0, 1.76), V(0.62, 2.2, 2.04)) };

  // After the kick: the floor fights back
  private chaosT = -1;
  private shots: { a: Agent; at: number; aim: THREE.Vector3 }[] = [];
  private volleyIn = 0.25;
  private tackler: Enemy | null = null;
  private tackled = false;
  private fighters: Fighter[] = [];
  private rushers: Enemy[] = [];
  private rushRunners: Runner[] = [];
  private rushed = false;
  private rushT = -1;
  private tackledAt = 0;
  private throwers: Thrower[] = [];
  private thrown: Thrown[] = [];

  private klaxon: { set(k: number): void; stop(): void } | null = null;
  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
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
    // And the fire door's shut until he pushes it
    this.level.colliders.push(this.entryCollider);
    this.lamps = new LightBudget(this.scene, 14);
    this.lamps.adopt(this.level.group, () => 0);

    this.player = new FPSPlayer(this.level.playerSpawn, this.level.playerSpawnYaw, input, audio, bus);
    // (the stairwell behind him goes down: he can go and look, but there's nothing left at the bottom of it)
    this.player.ground = (x, z) => (z > 2.02 ? stairBFloor(x, z - 2.02) ?? 0 : 0);
    this.scene.add(this.player.camera);

    this.weapon = new WeaponViewmodel(this.player.camera);
    this.weapon.onReloadEvent = (e) => {
      if (e === 'magOut') audio.magOut();
      else if (e === 'magIn') audio.magIn();
      else if (e === 'rack') audio.slideRack();
      else if (e === 'done') this.ammo = MAG_SIZE;
    };
    this.dropKick = new GalleryKick(this.scene, this.player.camera);
    this.dropKick.onEvent = (e) => {
      if (e === 'step') audio.footstep(true, false);
      else if (e === 'launch') audio.effortGrunt(0.8);
      else if (e === 'fire') audio.kickWhoosh();
      else if (e === 'impact') this.bootsOn();
      else if (e === 'drive') this.kickLands();
      else if (e === 'land') {
        audio.backLanding();
        // (and the world catches up with him)
        this.slow.target = 0.8;
        this.slow.rate = 3;
      } else if (e === 'up') audio.scuff();
      else if (e === 'done') {
        this.player.cinematic = false;
        this.setStage('after');
        this.setObjective('THE STAIRS — END OF THE GALLERY');
      }
    };

    this.particles = new ParticleManager(this.scene, { smoke: 600 });
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    // The atrium floor's ways round its furniture, for everybody moving down there
    {
      const L = this.level.lowerY;
      const solids = this.level.colliders.map((c) => c.box).filter((b) => b.min.y < L + 1 && b.max.y > L + 0.25);
      this.floor = new FloorPlanner(solids, { x0: -7, x1: 24, z0: -20, z1: 1.8 }, L);
    }
    this.populate();
    this.fx = new GalleryFx({ scene: this.scene, level: this.level, particles: this.particles, audio, lamps: this.lamps, player: this.player.position });
    {
      const k = gkit();
      k.in(0, -0.42, 0, 0, 0, 0, () => bistroChair(k));
      this.chair = k.build();
    }

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    const count = this.ctx.uiRoot.querySelector('.hud-topleft') as HTMLElement | null;
    if (count) count.style.display = 'none';
    this.hud.show();
    this.buildUI();
    this.prompt = new QtePrompt(this.ui);
    this.slow = new SlowMo(this.ctx.engine);
    this.klaxon = audio.klaxonLoop();
    this.klaxon.set(0.18);
    InvasionSong.start(audio);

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
    this.ctx.audio.passTrackMusic();
    this.hud.destroy();
    this.ui.remove();
    this.prompt.destroy();
    this.lamps.dispose();
    this.fx.dispose();
    this.chair.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      // Everybody's bones are a texture each
      (o as THREE.SkinnedMesh).skeleton?.dispose();
    });
    // The place's own pictures: off the card (any that's kept for next time goes back up when it's wanted)
    this.level.group.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : [])
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
    });
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-objective"></div>
      <div class="intro-fade" style="opacity:1"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.objective = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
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
    e.naturalArms = true;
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

    // Below: the man over the hostages, the two working the floor, the one at the gallery's foot
    const g = this.agent(L.hostageGuard.pos, L.hostageGuard.yaw, 3, true);
    g.setAiming(true);
    this.guard = { e: g, posts: [L.hostageGuard.pos.clone()], post: 0, wait: 0, target: null, cool: 0, shout: 3 };
    this.agents.push(this.guard);
    L.hostages.forEach((h, i) => {
      const e = this.civilian(h.pos, h.yaw, 20 + i);
      e.setKneeling(true);
      e.setHandsUp(true);
      e.setScared();
      this.hostages.push(e);
    });
    L.hunters.forEach((posts, i) => {
      const e = this.agent(posts[0], 0, 11 + i, true);
      e.setAiming(true);
      this.agents.push({ e, posts, post: 0, wait: 0.5 + i, target: null, cool: 0, shout: 2 + i * 3 });
    });
    const th = this.agent(L.thrower.pos, L.thrower.yaw, 15, true);
    th.setAiming(true);
    this.foot = { e: th, posts: [L.thrower.pos.clone()], post: 0, wait: 0, target: null, cool: 0, shout: 4 };
    this.agents.push(this.foot);

    // The ones hiding: the first two are behind the café counter, and they won't stay there
    L.cowering.forEach((c, i) => {
      const e = this.civilian(c.pos, c.yaw, 30 + i);
      e.setScared();
      e.setCoveringEars(true);
      e.pose = { crouch: 0.9, lean: -0.35 }; // (hunched over: negative is forward)
      if (i < 2) {
        const runner: Runner = { e, path: [c.pos.clone()], leg: 0, doomed: false, hitsLeft: 3, out: false, stay: true };
        this.throwers.push({ e, runner, next: 0.2 + i * 0.8, left: 3, windup: -1 });
      }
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
    for (let i = 0; i < 12; i++) {
      const e = this.civilian(V(0, -40, 0), 0, 60 + i);
      e.root.visible = false;
      e.setScared();
      this.idle.push(e);
    }
    // And the three who'll come out of the arcade door for the man at the gallery's foot
    for (let i = 0; i < 3; i++) {
      const e = this.civilian(V(0, -40, 0), 0, 80 + i);
      e.root.visible = false;
      e.setConcerned();
      this.rushers.push(e);
    }
  }

  /** The lookout's pose for this frame: on the rail, now and then pointing someone out below. */
  private poseLookout(): void {
    const e = this.lookout;
    if (!e.alive) return;
    if (this.booted) {
      // Both boots between his shoulder blades: chest out over the rail, head snapped back, hands off it
      const k = Math.max(0, this.dropKick.planted);
      e.pose = { handR: V(0.5, 1.3 + 0.15 * k, -0.3 + 0.2 * k), handL: V(-0.52, 1.34 + 0.12 * k, -0.26 + 0.2 * k), curl: 0.1, lean: -0.3 - 0.12 * k, head: new THREE.Euler(0.75, 0.1, 0) };
      return;
    }
    const point = (this.t % 7) > 5.6;
    const sway = Math.sin(this.t * 0.7) * 0.25;
    e.pose = point
      ? { handR: V(0.3, 1.32, -0.78), handL: V(-0.26, 1.1, -0.56), curl: 0.2, lean: -0.3, head: new THREE.Euler(-0.5, sway, 0) }
      : { handR: V(0.27, 1.1, -0.56), handL: V(-0.27, 1.1, -0.56), curl: 0.75, lean: -0.34, head: new THREE.Euler(-0.62, sway, 0) }; // (over the rail: negative is forward)
  }

  /** Send the next one running. */
  private spawnRunner(): void {
    const e = this.idle.pop();
    if (!e) return;
    const paths = this.level.runnerPaths;
    const path = this.floor.routeVia(paths[Math.floor(Math.random() * paths.length)]);
    e.root.visible = true;
    e.position.copy(path[0]);
    e.faceToward(path[1], 1, 100);
    e.setRun(true);
    e.setWalk(1);
    const doomed = Math.random() < 0.7;
    this.runners.push({ e, path, leg: 1, doomed, hitsLeft: 1 + Math.floor(Math.random() * 3), out: false });
    if (Math.random() < 0.6) this.ctx.audio.enemyScream(0.5);
  }

  /** Off and running for the nearest way out from where they are. */
  private flee(e: Enemy, existing?: Runner): void {
    const p = e.position;
    const exitW = V(-6.6, this.level.lowerY, -17);
    const exitE = V(23.6, this.level.lowerY, -17);
    const west = p.x < 9;
    const path = this.floor.routeVia(west ? [p.clone(), V(Math.min(p.x, 2.4), this.level.lowerY, -15.4), exitW] : [p.clone(), V(Math.max(p.x, 16.8), this.level.lowerY, -15.6), exitE]);
    e.setKneeling(false);
    e.setHandsUp(false);
    e.setCoveringEars(false);
    e.pose = null;
    e.setRun(true);
    e.setWalk(1);
    if (existing) {
      existing.path = path;
      existing.leg = 1;
      existing.stay = false;
      existing.threat = false;
      if (!this.runners.includes(existing)) this.runners.push(existing);
    } else this.runners.push({ e, path, leg: 1, doomed: Math.random() < 0.4, hitsLeft: 2, out: false });
  }

  private updateRunners(dt: number): void {
    for (const r of this.runners) {
      if (r.out || !r.e.alive || r.stay) continue;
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
        this.floor.pushOut(r.e.position);
      }
      r.e.faceToward(r.path[r.leg], dt, 10);
      // Now and then a look back over the shoulder for the nearest of them with a rifle
      r.lookT = (r.lookT ?? 0.4 + Math.random() * 1.6) - dt;
      if (r.lookT < 0) {
        let near: Enemy | null = null;
        let nd = 18;
        for (const a of this.agents) {
          if (!a.e.alive) continue;
          const d = a.e.position.distanceTo(r.e.position);
          if (d < nd) {
            nd = d;
            near = a.e;
          }
        }
        if (near && r.lookT > -0.55) r.e.setHeadLook(near.headWorld());
        else {
          r.e.setHeadLook(null);
          r.lookT = 1.4 + Math.random() * 2.2;
        }
      }
    }
  }

  /** The men with rifles: walk their beat, and turn on whoever is running — or shooting back. */
  private updateAgents(dt: number): void {
    const { audio } = this.ctx;
    const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
    for (const a of this.agents) {
      const e = a.e;
      if (!e.alive) continue;
      a.cool -= dt;
      a.shout -= dt;
      if (a === this.guard && !this.tackled) continue;
      // Who to shoot at: whoever's shooting back first, then the nearest still running, marked for it
      if (!a.target || !a.target.e.alive || a.target.out || !a.target.doomed) {
        a.target = null;
        let best = 26;
        for (const r of this.runners) {
          if (!r.doomed || r.out || !r.e.alive || r.e.position.y < -20) continue;
          if (!r.threat && this.agents.some((o) => o !== a && o.target === r)) continue;
          const d = r.e.position.distanceTo(e.position) - (r.threat ? 14 : 0);
          if (d < best) {
            best = d;
            a.target = r;
          }
        }
      }
      if (a.target) {
        e.setWalk(0);
        e.setHeadLook(null);
        const chest = a.target.e.position.clone().add(V(0, a.target.e.position.y > -20 ? 1.25 : 0, 0));
        e.faceToward(a.target.e.position, dt, 6);
        if (a.cool <= 0) {
          a.cool = 0.22 + Math.random() * 0.3;
          e.flashMuzzle();
          e.root.updateMatrixWorld(true);
          const muzzle = e.muzzleWorld();
          audio.enemyGunshot(muzzle.distanceTo(eye));
          const miss = Math.random() < (a.target.threat ? 0.6 : 0.35);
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
            a.target.e.flinch(0.8);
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
          a.shout = 3 + Math.random() * 4;
          audio.enemyShout(e.position.distanceTo(eye));
        }
        continue;
      }
      // Nobody to shoot: walk the beat, rifle up, looking about (up at the gallery, once he's been seen)
      if (a.posts.length < 2) {
        e.setWalk(0);
        if (this.chaosT >= 0) e.faceToward(this.player.position, dt, 3);
        continue;
      }
      // Round the furniture to the next post, not through it
      if (!a.way) a.way = this.floor.route(e.position, a.posts[a.post]);
      while (a.way.length > 1 && a.way[0].clone().sub(e.position).setY(0).length() < 0.3) a.way.shift();
      const goal = a.way[0];
      const to = goal.clone().sub(e.position).setY(0);
      if (a.way.length === 1 && to.length() < 0.3) {
        e.setWalk(0);
        a.wait -= dt;
        if (this.chaosT >= 0) {
          e.setHeadLook(null);
          e.faceToward(this.player.position, dt, 3);
        } else {
          // Stood at a post: the head going slowly over the floor, left to right and back
          const s = Math.sin(this.t * 0.9 + e.position.x) * 1.0;
          const yaw = e.yaw + s;
          e.setHeadLook(e.position.clone().add(V(-Math.sin(yaw) * 6, 1.3, -Math.cos(yaw) * 6)));
        }
        if (a.wait <= 0) {
          a.post = (a.post + 1) % a.posts.length;
          a.wait = 1 + Math.random() * 2;
          a.way = undefined;
        }
      } else {
        e.setWalk(0.55);
        e.setHeadLook(null);
        e.position.addScaledVector(to.normalize(), 1.3 * dt);
        this.floor.pushOut(e.position);
        e.faceToward(goal, dt, 5);
      }
    }
    // The man over the hostages keeps his rifle on them, and on the gallery once things go loud up there
    const g = this.guard.e;
    if (g.alive && !this.tackled) {
      const look = this.chaosT < 0 ? this.hostages[1].position : this.player.position;
      g.faceToward(look, dt, 3);
    }
    if (!this.tackled) for (const h of this.hostages) if (h.alive && Math.random() < dt * 0.4) h.flinch(0.6);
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

    this.updateStage();
    this.updateEntryDoor();

    // The atrium, on its own clock (and faster once it's all gone off)
    this.nextRunner -= dt;
    if (this.nextRunner <= 0) {
      this.nextRunner = this.chaosT >= 0 ? 1.6 + Math.random() * 2 : 3 + Math.random() * 3.5;
      this.spawnRunner();
    }
    this.updateRunners(dt);
    this.updateAgents(dt);
    if (this.chaosT >= 0) this.updateChaos(dt);
    this.poseLookout();
    this.updateRail(dt);
    this.ambientT -= dt;
    if (this.ambientT <= 0) {
      // Gunfire from somewhere else in the building, now and then a scream
      this.ambientT = 1.5 + Math.random() * 3.5;
      this.ctx.audio.enemyGunshot(28 + Math.random() * 20);
      if (Math.random() < 0.3) this.ctx.audio.enemyScream(0.35);
    }

    // Movement and the gun
    const free = this.stage === 'walk' || this.stage === 'after';
    const busy = this.dropKick.engaged || !free;
    this.dropKick.update(this.realDt, this.player);
    const aiming = free && input.rightHeld && input.pointerLocked && !this.weapon.reloading && !busy && this.stage !== 'walk';
    this.player.aiming = aiming;
    this.player.update(dt, this.level.colliders);
    this.dropKick.apply(this.player);
    this.weapon.stow = this.dropKick.engaged ? Math.min(1, this.weapon.stow + this.realDt * 6) : Math.max(0, this.weapon.stow - this.realDt * 4);
    this.weapon.update(dt, this.player, this.player.lastMouseDX, this.player.lastMouseDY, aiming);
    const targetFov = this.stage === 'kickQte' ? 62 : this.dropKick.engaged ? 70 : 74 - 22 * this.weapon.aimBlend;
    const fov = this.player.camera.fov + (targetFov - this.player.camera.fov) * Math.min(1, this.realDt * 8);
    if (Math.abs(this.player.camera.fov - fov) > 0.01) {
      this.player.camera.fov = fov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.weapon.aimBlend > 0.5);

    // Shooting: not before the kick (the lesson is the kick)
    this.fireCooldown -= dt;
    const canFire = this.stage === 'after' && this.fireCooldown <= 0 && input.pointerLocked && !this.player.sprinting && !this.weapon.reloading && !busy;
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

  private updateStage(): void {
    const { input } = this.ctx;
    const p = this.player;
    if (this.falling) {
      const base = this.lookout.corpseBase();
      this.fallVoice?.set(base.distanceTo(p.position));
      this.fallT += this.realDt;
      if (base.y < this.level.lowerY + 0.9 || this.fallT > 4) this.lookoutLands(base);
    }
    switch (this.stage) {
      case 'walk': {
        // Through the fire door onto the gallery, and there he is
        if (p.position.z < 2.5 && this.lookout.alive) this.beginKickQte();
        break;
      }
      case 'kickQte': {
        // Square up on his back while the world all but stops
        this.easeLook(this.lookout.position.clone().add(V(0, 1.05, 0)), 5);
        this.heartbeat();
        if (input.wasPressed('KeyQ')) this.kick();
        break;
      }
      case 'kicking':
        break;
      case 'after':
      case 'leaving':
        this.updateExit();
        break;
    }
  }

  /** The stairwell's door: he puts his hand on the bar as he comes up to it, and it swings out onto the carpet. */
  private updateEntryDoor(): void {
    if (this.entryOpen < 0) {
      if (this.player.position.z < 3.2 || this.stageT > 3.5) {
        this.entryOpen = 0;
        this.entryCollider.box.makeEmpty();
        this.ctx.audio.stairDoorBang();
        this.ctx.audio.doorOpen?.();
      }
      return;
    }
    if (this.entryOpen >= 1) return;
    this.entryOpen = Math.min(1, this.entryOpen + this.realDt / 0.55);
    const u = this.entryOpen;
    // Pushed hard, it swings out, and the closer catches it short of the wall
    const k = 1 - Math.pow(1 - u, 3) + Math.sin(u * Math.PI) * 0.05;
    this.level.entryPivot.rotation.y = 1.35 * k;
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
    InvasionSong.hold(this.ctx.audio);
    this.player.cinematic = true;
    this.slow.target = 0.05;
    this.slow.rate = 7;
    this.heartT = 0.4;
    this.ctx.audio.timeSlow();
    this.prompt.show(keyName(Controls.key('kick') ?? 'KeyQ'), 'DROP KICK');
  }

  private kick(): void {
    if (!this.dropKick.start(this.player, this.lookout.position)) return;
    this.prompt.hit();
    this.setStage('kicking');
    this.player.aiming = false;
    // The world at a crawl round him; it catches up as the man goes over
    this.slow.target = 0.3;
    this.slow.rate = 6;
  }

  /** Both boots in his back, and for a breath that's all there is. */
  private bootsOn(): void {
    if (!this.lookout.alive) return;
    this.booted = true;
    this.ctx.audio.kickImpact();
    CameraFX.kick('shotgun');
    this.slow.target = 0.3;
    this.slow.rate = 20;
  }

  /** His legs drive out: through the glass, and over. */
  private kickLands(): void {
    const e = this.lookout;
    if (!e.alive) return;
    InvasionSong.go(this.ctx.audio);
    this.booted = false;
    this.fallT = 0;
    const { audio } = this.ctx;
    const chest = e.position.clone().add(V(0, 1.27, 0));
    const fwd = this.player.forwardDir().setY(0).normalize();
    // The pane in front of him goes as he hits it
    const pane = this.level.kickPane;
    if (!pane.broken) this.shatterPane(pane, V(e.position.x, 0.75, -1.4), fwd.clone());
    // and the rail over it: his back goes into it, it tears apart at the joint in the middle
    if (this.railT < 0) {
      this.railT = 0;
      const joint = V(0, 1.1, -1.4);
      this.particles.sparks(joint, fwd.clone().setY(0.3), 14, this.level.lowerY);
      this.particles.sparks(joint, V(-fwd.x, 0.6, -fwd.z), 6, 0);
      audio.shutterRattle(0.18, true);
      audio.ricochet(1);
    }
    this.particles.glassShards(V(e.position.x, 0.8, -1.45), fwd.clone().setY(0.2).normalize(), this.level.lowerY);
    this.fx.kick(e.position, fwd);
    e.pose = null;
    this.killEnemy(e, chest, fwd.clone().multiplyScalar(0.55).setY(0.84), true, false, 'torso', 1.2, { wound: false });
    // Out over the rail and down: up a little, mostly out, and head first
    e.launch(V(fwd.x * 6.8, 3.2, fwd.z * 6.8 - 1.2), 3.4);
    this.fallVoice = audio.fallScream();
    this.falling = true;
    // He's over: let the fall itself be slow
    this.slow.target = 0.32;
    this.slow.rate = 12;
    this.ctx.bus.emit(Events.Sound, { position: e.position.clone(), radius: 30, kind: 'impact' });
  }

  /**
   * The torn rail: each half wrenched out over the drop off its post and bent
   * down, fast, then a shiver in the steel as it fetches up.
   */
  private updateRail(dt: number): void {
    if (this.railT < 0) return;
    const halves = this.level.kickRail;
    this.railT += dt;
    const t = this.railT;
    const u = Math.min(1, t / 0.32);
    const k = 1 - Math.pow(1 - u, 3);
    const shiver = Math.sin(t * 38) * Math.exp(-t * 5) * 0.08 * u;
    halves.forEach((h, i) => {
      const s = i === 0 ? 1 : -1; // the first runs +x from its post
      const swing = (i === 0 ? 1.0 : 0.82) * k + shiver;
      const droop = (i === 0 ? 0.62 : 0.78) * k + shiver * 0.5;
      // out over the atrium (-z) and bent down; the YXZ order keeps the swing about the post
      h.rotation.set(0, s * swing, -s * droop, 'YXZ');
    });
    if (t > 2) this.railT = 2; // at rest: stop churning the shiver
  }

  /** On the stone below: and the whole floor looks up. */
  private lookoutLands(base: THREE.Vector3): void {
    this.falling = false;
    this.fallVoice?.stop();
    this.fallVoice = null;
    const { audio } = this.ctx;
    audio.bodyThud(0);
    audio.bodyThud(4);
    this.fx.landed(base);
    this.particles.bloodMist(V(base.x, this.level.lowerY + 0.25, base.z), V(0, 1, 0), true, this.level.lowerY + 0.02);
    this.slow.target = 1;
    this.slow.rate = 5;
    audio.timeSnap();
    // Everyone down there knows where Ravi is now
    for (const a of this.agents) a.shout = Math.min(a.shout, 0.3 + Math.random());
    this.chaosT = 0;
  }

  // ---------------------------------------------------------------- the floor fights back

  private updateChaos(dt: number): void {
    this.chaosT += dt;
    const t = this.chaosT;

    // Their guns come up at the gallery: bursts into the glass and the wall either side of him, never quite on him
    this.volleyIn -= dt;
    if (this.volleyIn <= 0) {
      this.volleyIn = 1.1 + Math.random() * 1.6;
      this.volley();
    }
    this.fireShots();

    // The man over the hostages turns his rifle up at the gallery: they see their moment
    // (once Ravi's coming along the gallery toward them, or they've waited long enough)
    if (!this.tackler && !this.tackled && t > 1.5 && (this.player.position.x > 4.5 || t > 6)) {
      const h = this.hostages[1];
      if (h.alive && this.guard.e.alive) {
        this.tackler = h;
        h.setKneeling(false);
        h.setHandsUp(false);
        h.setConcerned();
        h.setRun(true);
        h.setWalk(1);
        this.ctx.audio.enemyScream(0.5);
      }
    }
    if (this.tackler && !this.tackled) this.updateTackle(dt);

    // Three of them out of the arcade door, for the one at the gallery's foot
    if (this.rushT < 0 && this.tackled && (this.player.position.x > 10 || t - this.tackledAt > 4)) {
      this.rushT = 0;
      if (this.foot.e.alive) this.beginRush();
    }
    if (this.rushRunners.length && !this.rushed) this.updateRush(dt);

    // The café throws everything it's got at the nearest of them
    if (t > 0.8) for (const th of this.throwers) this.updateThrower(th, dt);
    this.updateThrown(dt);

    // The armed ones: on the men with rifles
    for (const f of this.fighters) this.updateFighter(f, dt);
  }

  /** A burst up at the gallery from one of them with nothing else to shoot at. */
  private volley(): void {
    const free = this.agents.filter((a) => a.e.alive && !a.target && (a !== this.guard || !this.tackled));
    if (!free.length) return;
    const a = free[Math.floor(Math.random() * free.length)];
    const p = this.player.position;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = THREE.MathUtils.clamp(p.x + side * (1.6 + Math.random() * 2.6), -6.5, 23.5);
    const high = Math.random() < 0.5;
    const n = 3 + Math.floor(Math.random() * 3);
    // Often as not it's something on the wall near him that gets it: whatever they've a line to over the gallery's edge
    const from = a.e.position.clone().add(V(0, 1.4, 0));
    const seen = this.level.live.touch.filter((f) => {
      if (f.at.z < -1 || f.at.z > 2 || f.at.y < 0 || Math.abs(f.at.x - p.x) < 0.9 || Math.abs(f.at.x - p.x) > 5.5) return false;
      const y = THREE.MathUtils.lerp(from.y, f.at.y, (-1.4 - from.z) / (f.at.z - from.z));
      return y > 0.12 && y < 3;
    });
    const mark = seen.length && Math.random() < 0.45 ? seen[Math.floor(Math.random() * seen.length)].at : null;
    const strip = !high && Math.random() < 0.4;
    for (let i = 0; i < n; i++) {
      if (mark) {
        this.shots.push({ a, at: this.chaosT + i * 0.09, aim: V(mark.x + (Math.random() - 0.5) * 0.5, mark.y + (Math.random() - 0.5) * 0.3, mark.z) });
        continue;
      }
      if (strip) {
        this.shots.push({ a, at: this.chaosT + i * 0.09, aim: V(x + i * 0.3 * side, 1.07 + Math.random() * 0.07, -1.4) });
        continue;
      }
      const aim = high ? V(x + (Math.random() - 0.5) * 1.2 + i * 0.25 * side, 1.4 + Math.random() * 1.5, 1.8) : V(x + (Math.random() - 0.5) * 1.4 + i * 0.3 * side, 0.3 + Math.random() * 0.7, -1.4);
      this.shots.push({ a, at: this.chaosT + i * 0.09, aim });
    }
    a.shout = Math.min(a.shout, 0.2);
  }

  private fireShots(): void {
    const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
    const due = this.shots.filter((s) => s.at <= this.chaosT);
    if (!due.length) return;
    this.shots = this.shots.filter((s) => s.at > this.chaosT);
    for (const s of due) {
      const e = s.a.e;
      if (!e.alive) continue;
      e.faceToward(s.aim, 1, 100);
      e.flashMuzzle();
      e.root.updateMatrixWorld(true);
      const muzzle = e.muzzleWorld();
      this.ctx.audio.enemyGunshot(muzzle.distanceTo(eye) * 0.8);
      const dir = s.aim.clone().sub(muzzle).normalize();
      const end = this.castBullet(muzzle, dir, e);
      this.particles.tracer(muzzle, end, 0xffe0b0);
      if (end.distanceTo(eye) < 3) this.ctx.audio.bulletWhiz();
    }
  }

  /** Up off his knees and into the man over them: over they both go, and he comes up with the rifle. */
  private updateTackle(dt: number): void {
    const h = this.tackler!;
    const g = this.guard.e;
    if (!h.alive) {
      this.tackler = null;
      return;
    }
    if (!g.alive) {
      // Somebody else got him first: just run
      this.tackled = true;
      this.flee(h);
      return;
    }
    const to = g.position.clone().sub(h.position).setY(0);
    h.faceToward(g.position, dt, 14);
    if (to.length() > 0.75) {
      h.position.addScaledVector(to.normalize(), 5.2 * dt);
      this.floor.pushOut(h.position);
      return;
    }
    // Into him at a run, shoulder first
    this.tackled = true;
    this.tackledAt = this.chaosT;
    const dir = to.normalize();
    const chest = g.position.clone().add(V(0, 1.2, 0));
    this.killEnemy(g, chest, dir.clone().setY(0.25), false, false, 'torso', 1.5, { wound: false, keepWeapon: true });
    g.launch(V(dir.x * 4.2, 1.6, dir.z * 4.2));
    this.ctx.audio.bodyThud(h.position.distanceTo(this.player.position));
    this.ctx.audio.punchImpact(false);
    this.ctx.audio.enemyShout(h.position.distanceTo(this.player.position) * 0.6);
    // He comes up with it
    h.setRun(false);
    h.setWalk(0);
    armWithAK(h, true);
    h.showWeapon();
    h.setAiming(true);
    const runner: Runner = { e: h, path: [h.position.clone()], leg: 0, doomed: true, hitsLeft: 5, out: false, stay: true, threat: true };
    this.runners.push(runner);
    this.fighters.push({ e: h, cool: 0.7, target: null });
    // And the other two get up and go
    for (const o of [this.hostages[0], this.hostages[2]]) if (o.alive) this.flee(o);
  }

  private beginRush(): void {
    const from = this.level.rushFrom;
    this.rushers.forEach((e, i) => {
      e.root.visible = true;
      e.position.set(from.x + (i - 1) * 0.6, from.y, from.z - i * 0.5);
      e.setRun(true);
      e.setWalk(1);
      e.setConcerned();
      // The first one in front takes the burst
      const r: Runner = { e, path: [e.position.clone()], leg: 0, doomed: i === 0, hitsLeft: 1, out: false, stay: true, threat: i === 0 };
      this.runners.push(r);
      this.rushRunners.push(r);
    });
    this.ctx.audio.enemyScream(0.7);
    this.ctx.audio.enemyShout(this.foot.e.position.distanceTo(this.player.position) * 0.5);
  }

  private updateRush(dt: number): void {
    const target = this.foot.e;
    for (const [i, r] of this.rushRunners.entries()) {
      const e = r.e;
      if (!e.alive) continue;
      if (!target.alive) {
        this.rushed = true;
        break;
      }
      const to = target.position.clone().sub(e.position).setY(0);
      e.faceToward(target.position, dt, 12);
      if (to.length() > 0.8) {
        // A little staggered: the ones behind come wide
        const side = V(-to.z, 0, to.x).normalize().multiplyScalar((i - 1) * 0.35 * Math.min(1, to.length() / 3));
        e.position.addScaledVector(to.normalize().add(side).normalize(), 5.0 * dt);
        this.floor.pushOut(e.position);
        continue;
      }
      // On him: all of them at once, and he goes down under them
      this.rushed = true;
      const dir = to.normalize();
      const chest = target.position.clone().add(V(0, 1.2, 0));
      this.killEnemy(target, chest, dir.clone().setY(0.2), false, false, 'torso', 1.4, { wound: false });
      target.launch(V(dir.x * 3.4, 1.2, dir.z * 3.4));
      this.ctx.audio.bodyThud(target.position.distanceTo(this.player.position));
      this.ctx.audio.punchImpact(true);
      break;
    }
    if (this.rushed) for (const r of this.rushRunners) if (r.e.alive) this.flee(r.e, r);
  }

  /** Up from behind the counter, a mug or a chair, and over it goes at the nearest of them. */
  private updateThrower(th: Thrower, dt: number): void {
    th.runner.hitsLeft = Math.max(th.runner.hitsLeft, th.runner.doomed ? 1 : 3);
    const e = th.e;
    if (!e.alive || th.left <= 0 || th.runner.stay === false) return;
    // Who: the nearest of them still up
    let target: Agent | null = null;
    let best = 18;
    for (const a of this.agents) {
      if (!a.e.alive) continue;
      const d = a.e.position.distanceTo(e.position);
      if (d < best) {
        best = d;
        target = a;
      }
    }
    if (!target) {
      this.flee(e, th.runner);
      return;
    }
    // Out from cover now, up on his feet; after a couple they've seen where it's coming from
    if (!this.runners.includes(th.runner)) {
      this.runners.push(th.runner);
      e.setCoveringEars(false);
      e.pose = null;
      e.setConcerned();
    }
    if (th.left <= 1) th.runner.doomed = true;
    e.faceToward(target.e.position, dt, 8);
    if (th.windup >= 0) {
      th.windup += dt;
      e.pose = { handR: V(0.28, 1.95, 0.2 - th.windup * 0.4), curl: 0.85, lean: 0.15 }; // (wound back; then through it, forward)
      if (th.windup > 0.35) {
        th.windup = -1;
        e.pose = { handR: V(0.25, 1.4, -0.6), curl: 0.3, lean: -0.25 };
        this.launchThrown(e, target);
        th.left--;
        th.next = 1.4 + Math.random() * 0.9;
        if (th.left <= 0) this.flee(e, th.runner);
      }
      return;
    }
    th.next -= dt;
    if (th.next <= 0) {
      th.windup = 0;
      if (Math.random() < 0.5) this.ctx.audio.enemyShout(e.position.distanceTo(this.player.position) * 0.7);
    } else if (th.next < 0.6 && e.pose) e.pose = null;
  }

  private launchThrown(from: Enemy, target: Agent): void {
    const chair = Math.random() < 0.4;
    let mesh: THREE.Object3D;
    if (chair) mesh = this.chair.clone();
    else mesh = ecMug(Math.random() < 0.5);
    const start = from.position.clone().add(V(0, 1.9, 0));
    const aim = target.e.position.clone().add(V(0, 1.4, 0));
    const T = 0.75;
    const vel = aim.clone().sub(start).add(V(0, 0.5 * 12 * T * T, 0)).multiplyScalar(1 / T);
    mesh.position.copy(start);
    this.scene.add(mesh);
    this.thrown.push({ mesh, vel, spin: V(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5), target, t: 0, chair });
    this.ctx.audio.kickWhoosh();
  }

  private updateThrown(dt: number): void {
    for (const th of [...this.thrown]) {
      th.t += dt;
      th.vel.y -= 12 * dt;
      th.mesh.position.addScaledVector(th.vel, dt);
      th.mesh.rotation.x += th.spin.x * dt;
      th.mesh.rotation.y += th.spin.y * dt;
      th.mesh.rotation.z += th.spin.z * dt;
      const e = th.target.e;
      const hitHim = e.alive && th.mesh.position.distanceTo(e.position.clone().add(V(0, 1.4, 0))) < 0.55;
      if (!hitHim && th.t < 1.6 && th.mesh.position.y > this.level.lowerY + 0.05) continue;
      // Off him, or off the floor: then it's just debris
      this.thrown.splice(this.thrown.indexOf(th), 1);
      const p = th.mesh.position;
      if (hitHim) {
        e.flinch(1.4);
        th.target.cool = Math.max(th.target.cool, 0.9);
        this.ctx.audio.bodyThud(p.distanceTo(this.player.position));
        this.ctx.audio.enemyShout(p.distanceTo(this.player.position) * 0.6);
        this.particles.dust(p.clone(), 0.25, 0.3);
      } else this.ctx.audio.canClatter(0.4);
      if (!th.chair) {
        this.fx.smash(p);
        this.scene.remove(th.mesh);
        continue;
      }
      const body = new CANNON.Body({ mass: 1, shape: new CANNON.Box(new CANNON.Vec3(0.18, 0.18, 0.18)), position: new CANNON.Vec3(p.x, Math.max(p.y, this.level.lowerY + 0.2), p.z) });
      body.velocity.set(-th.vel.x * 0.25, 1.5, -th.vel.z * 0.25);
      body.angularVelocity.set(th.spin.x, th.spin.y, th.spin.z);
      this.addDebris(th.mesh, body);
    }
  }

  /** One of the staff with a rifle now: on whichever of them is nearest, a round at a time. */
  private updateFighter(f: Fighter, dt: number): void {
    const e = f.e;
    if (!e.alive || f.cool > 1e8) return; // (on his way out already: told once is enough)
    if (!f.target || !f.target.e.alive) {
      f.target = null;
      let best = 40;
      for (const a of this.agents) {
        if (!a.e.alive) continue;
        const d = a.e.position.distanceTo(e.position);
        if (d < best) {
          best = d;
          f.target = a;
        }
      }
      if (!f.target) {
        // Nobody left down here: he goes
        e.setAiming(false);
        const r = this.runners.find((x) => x.e === e);
        this.flee(e, r);
        f.cool = 1e9;
        return;
      }
    }
    e.faceToward(f.target.e.position, dt, 6);
    f.cool -= dt;
    if (f.cool > 0) return;
    f.cool = 0.32 + Math.random() * 0.45;
    e.flashMuzzle();
    e.root.updateMatrixWorld(true);
    const muzzle = e.muzzleWorld();
    this.ctx.audio.enemyGunshot(muzzle.distanceTo(this.player.position));
    // He's never fired one: most of them go wide
    const spread = Math.random() < 0.3 ? 0.15 : 1.4;
    const aim = f.target.e.position.clone().add(V((Math.random() - 0.5) * spread, 1.2 + (Math.random() - 0.5) * spread * 0.6, (Math.random() - 0.5) * spread));
    const dir = aim.sub(muzzle).normalize();
    const end = this.castBullet(muzzle, dir, e);
    this.particles.tracer(muzzle, end, 0xffe0b0);
  }

  // ---------------------------------------------------------------------- exit

  private updateExit(): void {
    const dt = this.realDt;
    const p = this.player.position;
    const at = this.level.exitAt;
    const near = Math.abs(p.z - at.z) < 1.4 && p.x > at.x - 2.4;
    if (near && this.exitOpen === 0) this.ctx.audio.doorOpen?.();
    if (near) this.exitOpen = Math.min(1, this.exitOpen + dt * 2.2);
    const k = this.exitOpen * this.exitOpen * (3 - 2 * this.exitOpen);
    this.level.exitPivot.rotation.y = 1.45 * k;
    if (this.stage === 'after' && near && p.x > at.x - 1.4) {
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
    // The screen pulses
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 4);
    L.screen.color.setRGB(pulse, pulse, pulse);
    this.fx.update(dt, this.realDt);
  }

  /** What a round finds in the way of a fitting: it does what one would (see GalleryFx). */
  protected claimHit(_hit: THREE.Intersection, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3): boolean {
    return this.fx.hit(point, normal, dir);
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

  /**
   * A round into one of the staff standing their ground: the ones fighting
   * take a few before they go, and a stray from one of their own goes by.
   */
  protected absorbHit(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, _part: string): boolean {
    if (shooter?.civilian && enemy.civilian) return true;
    const r = this.runners.find((x) => x.e === enemy && (x.stay || x.threat));
    if (r && shooter && r.hitsLeft > 1) {
      r.hitsLeft--;
      enemy.flinch(1);
      this.ctx.audio.fleshHit();
      this.particles.bloodMist(point, dir, false, this.level.lowerY + 0.02);
      return true;
    }
    return false;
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
    for (const f of this.fighters) if (f.target?.e === enemy) f.target = null;
  }
}
