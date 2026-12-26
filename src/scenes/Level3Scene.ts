import * as THREE from 'three';
import { Colognes } from '../entities/Colognes';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level3Builder, Level3Data } from '../environment/Level3Builder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { LightBudget } from '../fx/LightBudget';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Arsenal, loadoutFor } from '../entities/Arsenal';
import { EmoteViewmodel } from '../entities/EmoteViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { CivilianAI, type StaffAct, type StaffWorld } from '../entities/CivilianAI';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';
import { Caption } from '../ui/Caption';
import { Level3Life } from './Level3Life';
import { PrologueScene } from './PrologueScene';

/** How close to the office door the player has to get to start the scene. */
const TRIGGER_X = -15.2;

// ---- Crash beats, in seconds from the end of the dialogue
const T_ENGINE = 0.0; // engine note builds outside
const T_IMPACT = 1.5; // it comes through the wall
const T_GUNNER = 3.0; // the gunner opens up
const T_DOORS = 5.6; // the side door swings and the team piles out
const T_HANDOVER = 6.4; // control returns
/**
 * The raid stops executing people once this many are left standing. The
 * point of the level is that Ravi walks in on it, not that he arrives to an
 * empty floor — and the survivors are who he is left looking at afterwards.
 */
const STAFF_FLOOR = 4;

/**
 * Level3Scene — the sister office. The player walks a long corridor, opens
 * the door, and is held still while the floor plays out in front of them:
 * everyone working, a colleague ambling over for a chat, and then a Bureau
 * truck through the north wall.
 *
 * Control comes back when the truck's side door opens, not at the crash, so
 * the player sees the team arrive rather than being dropped into it.
 */
export class Level3Scene extends CombatScene<Level3Data> {
  private lights!: LightBudget;
  private eye = new THREE.Vector3();
  /** The pistol (the shotgun is still to come, in Level 4). */
  private arsenal!: Arsenal;
  /** Middle-finger emote on T; the left hand goes back to work on reload. */
  private emote!: EmoteViewmodel;
  /** Deadbull on G: three seconds with no gun, and he's back on full health. */
  private drink!: DrinkViewmodel;
  /** Drop kick on Q. */
  private dropKick!: DropKickViewmodel;
  /** Who the kick was aimed at when Q went down. */
  private kickVictim: Enemy | null = null;
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;

  private staff: Enemy[] = [];
  /** The floor's held poses before (and after) the raid. */
  private life!: Level3Life;
  /** Ducking from the impact, and how long until they run. */
  private flinching = new Map<Enemy, number>();
  private caption!: Caption;
  private staffEye = new THREE.Vector3();
  /** What the staff's AIs share: the floor, who's shooting, where Ravi is. */
  private floor!: StaffWorld;
  private staffAI = new Map<Enemy, CivilianAI>();
  /** It's over, and they know it. */
  private staffCalm = false;
  /** What some of them were carrying when it started. */
  private carried = new Map<Enemy, THREE.Object3D>();
  private greeter!: Enemy;
  private gunner: Enemy | null = null;
  private agents: Enemy[] = [];
  private agentAI: EnemyAI[] = [];
  /** The last agent standing has been told to come and finish it. */
  private lastHunting = false;

  private phase: 'walk' | 'talk' | 'crash' | 'play' | 'dead' = 'walk';
  private t = 0; // seconds since the crash sequence began
  private beats = new Set<string>();
  private remaining = 0;
  private over = false;
  private gunnerBurst = 0;
  private shake = 0;
  /** Roof-deck height of the truck, so the gunner stands on it. */
  private roofY = 2.5;

  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private letterbox!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private pooled = new Set<Enemy>();
  /** True once the bumper has gone through the wall. */
  private breached = false;
  /** Seconds of masonry still raining out of the hole. */
  private debrisTimer = 0;
  /** Per-agent cooldown before they take a shot at a member of staff. */
  private staffShotTimers = new Map<Enemy, number>();
  /**
   * Floor-wide gap between executions. Without it, eight agents each on
   * their own timer cleared all ten staff inside fifteen seconds and the
   * level had nobody left to save.
   */
  private nextStaffKill = 2.5;
  /** Floor cleared: the service door on the east wall unlocks. */
  private cleared = false;
  private leaving = false;
  private handedOff = false;
  private fade = 0;
  private fadeEl: HTMLElement | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x0a0c10);
    this.scene.fog = new THREE.Fog(0x0a0c10, 26, 64);

    this.level = new Level3Builder().build();
    this.scene.add(this.level.group);
    // Thirty-odd lamps, a dozen real lights handed to the nearest of them (see LightBudget).
    // The fires in the breach are lamps too, lit only once there is a breach to burn in.
    this.lights = new LightBudget(this.scene, 12);
    this.lights.adopt(this.level.group, (p) => (p.y < 1.5 ? 1 : 0), new Set([this.level.exitPanelLight]));
    // Cologne: on the breakroom counter, by the sink
    Colognes.place(this.scene, 'declined', new THREE.Vector3(8.95, 0.94, 7.48), Math.PI, () => (this.player && this.player.alive && !this.player.cinematic ? this.player.camera : null));
    this.world = this.createPhysicsWorld(this.level.colliders);

    this.player = new FPSPlayer(this.level.playerSpawn, this.level.playerSpawnYaw, input, audio, bus);

    // Dead: he goes over as a ragdoll and the gun in his hands drops

    this.ragdollOnDeath(() => (this.arsenal.held.stow < 0.5 ? this.arsenal.active : null));
    this.scene.add(this.player.camera);
    this.player.onVaultGlass = (c) => this.vaultGlass(c);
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
    this.setupTakedown();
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

    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    // He walks in with the pistol out.
    // Built after the particles, which the arsenal holds on to.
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
      loadoutFor('level3'),
      'pistol'
    );

    // ---- Staff, going about their day. None of them know yet. In their own
    // clothes, like the call floor: no caps, whatever shirt they came in.
    this.life = new Level3Life(audio);
    this.floor = {
      spots: this.level.staffSpots,
      threats: () => [...this.agents, ...(this.gunner ? [this.gunner] : [])].filter((e) => e.alive && !e.beingExecuted),
      staff: () => this.staff,
      ravi: () => ({ eye: this.player.camera.getWorldPosition(this.staffEye), yaw: this.player.yaw }),
      audio,
      say: (who, text, secs) => {
        if (!this.dialogue.isActive && this.phase === 'play') this.caption.say(who, text, secs);
      },
      hush: { t: 4 }
    };
    this.level.deskWorkers.forEach((s, i) => {
      const e = new Enemy(s.pos, s.yaw, i + 2, { name: `STAFF ${i + 1}`, civilian: true });
      e.restyleCrew({ cap: false, glasses: i % 3 === 1 });
      e.wear(PrologueScene.wornHeadset());
      e.setSitting(true, true);
      this.addStaff(e);
      this.life.desk(e, i % 3 === 2, i * 1.7 + 0.4);
      this.level.chairs.sit(e, s.pos);
    });
    const cw = this.level.coolerWorker;
    const atCooler = new Enemy(cw.pos, cw.yaw, 9, { name: 'STAFF', civilian: true });
    atCooler.restyleCrew({ cap: false });
    const cup = Level3Scene.paperCup();
    atCooler.holdProp(cup, 0.02);
    this.carried.set(atCooler, cup);
    this.addStaff(atCooler);
    this.life.cooler(atCooler, cw.yaw);
    // A few more crossing the floor on errands, so the place looks staffed
    this.level.wanderers.forEach((w, i) => {
      const e = new Enemy(w.pos, w.yaw, i + 11, { name: 'STAFF', civilian: true });
      e.restyleCrew({ cap: false, glasses: i === 1 });
      const file = Level3Scene.binder([0x1d3f7a, 0x8a2a22][i % 2]);
      e.holdProp(file, 0.03);
      this.carried.set(e, file);
      this.addStaff(e);
      const ai = new CivilianAI(e, this.level.waypoints, this.level.colliders, bus, this.floor);
      ai.calmDown(); // about their work, not fleeing: nothing has happened yet
      this.staffAI.set(e, ai);
    });

    // The one who comes over for a chat
    this.greeter = new Enemy(this.level.greeterStart, 0, 4, { name: 'DEV', civilian: true });
    this.greeter.restyleCrew({ cap: false, glasses: true });
    this.addStaff(this.greeter);
    this.life.greeter(this.greeter);

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.show();
    this.buildUI();
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.caption = new Caption(this.ctx.uiRoot);

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.phase = 'dead';
        this.over = true;
      })
    );

    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    input.requestPointerLock();
    this.setObjective('FIND THE REST OF THE OPERATION');
  }

  /** A paper cup from the cooler, for a hand: its axis along +X (the thumb), open that end. */
  private static paperCup(): THREE.Mesh {
    const cup = new THREE.Mesh(
      new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.024, 0), new THREE.Vector2(0.034, 0.085), new THREE.Vector2(0.031, 0.085), new THREE.Vector2(0.021, 0.006), new THREE.Vector2(0, 0.006)], 14)
        .translate(0, -0.04, 0)
        .rotateZ(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xf2f1ea, roughness: 0.85, side: THREE.DoubleSide })
    );
    return cup;
  }

  /** A ring binder carried at his side. */
  private static binder(color: number): THREE.Group {
    const g = new THREE.Group();
    const cover = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.24), cover);
    b.position.set(0, -0.1, 0);
    g.add(b);
    const pages = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.29, 0.228), new THREE.MeshStandardMaterial({ color: 0xeeece4, roughness: 0.9 }));
    pages.position.set(0, -0.1, 0.008);
    g.add(pages);
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.12, 0.03), new THREE.MeshStandardMaterial({ color: 0xf2f2ec, roughness: 0.8 }));
    label.position.set(0, -0.08, -0.11);
    g.add(label);
    return g;
  }

  private addStaff(e: Enemy): void {
    this.scene.add(e.root);
    this.staff.push(e);
    for (const p of e.parts) this.level.shootables.push(p);
  }

  exit(): void {
    for (const u of this.unsubs) u();
    this.lights.dispose();
    for (const ai of this.agentAI) ai?.dispose();
    for (const ai of this.staffAI.values()) ai.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.hud.destroy();
    this.dialogue.destroy();
    this.caption.destroy();
    this.fadeEl?.remove();
    this.ui.remove();
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }

  // --------------------------------------------------------------------- UI

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    this.letterbox.classList.add('open'); // bars stay out until the scene starts
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    this.objective.classList.add('show');
  }

  // ------------------------------------------------------------- the scene

  /** Reaching the office door hands the floor over to the script. */
  private beginScene(): void {
    this.phase = 'talk';
    this.player.cinematic = true;
    this.player.position.copy(this.level.introStand);
    this.player.yaw = this.level.introYaw;
    this.player.pitch = -0.02;
    this.letterbox.classList.remove('open');
    this.setObjective('');
    this.ctx.input.exitPointerLock();

    // He wanders over, then talks
    this.greeterWalk = 0;
  }

  private greeterWalk = -1; // −1 = not started, else 0..1 along the approach
  private greeterSpeed = 0;

  private updateTalk(dt: number): void {
    // Amble over to Ravi
    if (this.greeterWalk >= 0 && this.greeterWalk < 1) {
      // At a walk, his feet keeping pace with the floor: up to speed over
      // the first steps, slowing over the last metre, the stride with it
      const from = this.level.greeterStart;
      const to = this.level.greeterTalkPos;
      const len = from.distanceTo(to);
      const left = (1 - this.greeterWalk) * len;
      const want = Math.min(1.35, 0.45 + left * 0.9);
      this.greeterSpeed += (want - this.greeterSpeed) * Math.min(1, dt * 3);
      this.greeterWalk = Math.min(1, this.greeterWalk + (this.greeterSpeed * dt) / len);
      this.greeter.position.lerpVectors(from, to, this.greeterWalk);
      this.greeter.setWalk(this.greeterSpeed * 0.3);
      this.greeter.faceToward(this.player.position, dt, 4);
      // Eyes on Ravi the whole way over
      this.greeter.setHeadLook(this.player.eyePosition());
      if (this.greeterWalk >= 1) {
        this.greeter.setHeadLook(null);
        this.greeter.setWalk(0);
        this.dialogue.play(
          [
            { speaker: 'DEV', text: 'Working hard or hardly working, huh Ravi?', pitch: 0.95 },
            { speaker: 'DEV', text: 'A gun? you need that for the boss or something? haha just kidding.', pitch: 0.95 },
            {
              speaker: 'DEV',
              text: 'What brings you here? Is it the boss? He has been acting very secretive lately, at least that is what his assistants have been saying... what was that sound?',
              pitch: 0.95
            }
          ],
          () => this.startCrash()
        );
      }
    }
    this.greeter.faceToward(this.player.position, dt, 3);
  }

  private startCrash(): void {
    this.phase = 'crash';
    this.t = 0;
    this.ctx.audio.truckEngine(1);
    // Every head on the floor comes round to the north wall
    const noise = new THREE.Vector3(this.level.truckTo.x, 1.4, this.level.breachZ);
    this.life.hear(noise);
    for (const ai of this.staffAI.values()) ai.hark(noise);
  }

  private beat(key: string, at: number, fn: () => void): void {
    if (this.t < at || this.beats.has(key)) return;
    this.beats.add(key);
    fn();
  }

  private updateCrash(dt: number): void {
    const { audio } = this.ctx;
    this.t += dt;
    const L = this.level;

    this.beat('engine', T_ENGINE + 0.6, () => audio.truckEngine(0.8));

    // The truck comes through the wall
    if (this.t >= T_ENGINE && this.t <= T_IMPACT) {
      const u = Math.min(1, (this.t - T_ENGINE) / (T_IMPACT - T_ENGINE));
      L.truck.position.lerpVectors(L.truckFrom, L.truckTo, u * u); // accelerating
    }

    // The wall goes the moment the bumper reaches it, not when the truck
    // finally parks — driven off the nose position rather than a timer, so
    // it stays right if the approach is ever retimed. Everything the hole
    // costs (hiding the panel, revealing the rubble, the first burst of
    // masonry) happens here, while the vehicle is still moving and the
    // screen is shaking, where a frame of work is invisible.
    if (!this.breached && L.truck.position.z + L.truckNoseZ >= L.breachZ) {
      this.breached = true;
      audio.wallCollapse();
      this.shake = 0.85;
      this.debrisTimer = 1.6;
      L.breachWall.visible = false;
      if (L.breachColliderIndex >= 0) L.colliders[L.breachColliderIndex].disabled = true;
      const wallIdx = this.level.shootables.indexOf(L.breachWall);
      if (wallIdx >= 0) this.level.shootables.splice(wallIdx, 1);
      L.breachBarrier.visible = true;
      for (const c of L.breachColliders) L.colliders.push(c);
      this.burstMasonry(34, 1.0);
      // They start reacting to the wall coming in, not to the truck stopping:
      // a duck, each in their own time, and then they run, or drop, or cover up
      for (const e of this.staff) {
        if (!e.alive) continue;
        this.life.flinch(e, !e.standing);
        this.letGo(e);
        e.setWalk(0);
        this.flinching.set(e, 0.3 + Math.random() * 0.65);
      }
      this.setObjective('');
    }

    // Masonry keeps coming out of the hole for a beat after it opens: dust
    // rolling in off the floor, then chunks off the header above.
    if (this.debrisTimer > 0) {
      this.debrisTimer -= dt;
      this.rainDebris(dt);
    }

    this.beat('impact', T_IMPACT, () => {
      L.truck.position.copy(L.truckTo);
      // Second, harder jolt as it grounds out against the floor slab
      this.shake = Math.max(this.shake, 1);
      this.burstMasonry(18, 0.55);
      audio.wallCollapse();
      // The vehicle itself becomes solid now it has stopped
      for (const c of L.truckColliders) {
        L.colliders.push(c);
        const size = new THREE.Vector3();
        const centre = new THREE.Vector3();
        c.box.getSize(size);
        c.box.getCenter(centre);
        this.world.addBody(new CANNON.Body({
          type: CANNON.Body.STATIC,
          shape: new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)),
          position: new CANNON.Vec3(centre.x, centre.y, centre.z)
        }));
      }
      this.cutLinksThrough(L.truckColliders);
    });

    // The gunner opens up on the room
    this.beat('gunner', T_GUNNER, () => {
      const g = L.gunnerSpawn;
      this.roofY = g.pos.y;
      this.gunner = new Enemy(g.pos, g.yaw, 3, { name: 'LMG GUNNER' });
      this.gunner.setTurretGunner(true);
      this.scene.add(this.gunner.root);
      for (const p of this.gunner.parts) this.level.shootables.push(p);
      this.remaining++;
      audio.enemyShout(8);
    });
    if (this.t >= T_GUNNER) this.updateGunner(dt);

    // The side door swings and the team piles out — this is the handover
    this.beat('doors', T_DOORS, () => {
      audio.slideRack();
      // They come OUT of the doorway one at a time and each walks to its own
      // spot. Dropping them all on their final marks at once had five men
      // materialise in a heap and then path to the same waypoint together.
      const mouth = L.truck.position.clone().add(L.truckDoorMouth);
      L.agentSpawns.forEach((sp, i) => {
        const e = new Enemy(mouth, sp.yaw, i + 5, { name: 'POLICE FORCE AGENT' });
        e.setAiming(true);
        this.scene.add(e.root);
        this.agents.push(e);
        for (const p of e.parts) this.level.shootables.push(p);
        this.remaining++;
        this.deploying.push({ e, from: mouth.clone(), to: sp.pos.clone(), t: -i * 0.45 });
      });
    });
    if (this.t >= T_DOORS) {
      const u = Math.min(1, (this.t - T_DOORS) / 0.55);
      L.truckDoor.rotation.y = -1.9 * (1 - Math.pow(1 - u, 3));
    }

    this.beat('handover', T_HANDOVER, () => this.handOver());
  }

  /** A shower of masonry off the breach, thrown in off the wall line. */
  private burstMasonry(count: number, scale: number): void {
    const L = this.level;
    const at = new THREE.Vector3(L.truck.position.x, 0, L.breachZ);
    for (let i = 0; i < count; i++) {
      const p = at.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 8 * scale,
        Math.random() * 3.4,
        (Math.random() - 0.5) * 2.2
      ));
      const n = new THREE.Vector3(
        (Math.random() - 0.5) * 1.4,
        Math.random() * 0.9,
        0.6 + Math.random()
      ).normalize();
      this.particles.concreteChips(p, n, i % 4 === 0 ? 0xd6d0c4 : 0xb9b3a8);
    }
  }

  /**
   * The tail of the collapse: dust drifting in off the floor and lumps
   * still letting go of the header. Rate-limited by dt so it reads the same
   * however fast the machine is running.
   */
  private rainDebris(dt: number): void {
    const L = this.level;
    const n = Math.min(6, Math.floor(dt * 90 + Math.random()));
    for (let i = 0; i < n; i++) {
      const x = L.truck.position.x + (Math.random() - 0.5) * 7.5;
      // Chunks off the surviving header, dropping straight down
      if (Math.random() < 0.45) {
        this.particles.concreteChips(
          new THREE.Vector3(x, 2.6 + Math.random() * 0.7, L.breachZ + (Math.random() - 0.5) * 0.5),
          new THREE.Vector3((Math.random() - 0.5) * 0.4, -1, (Math.random() - 0.5) * 0.4).normalize(),
          0xc4beb2
        );
      } else {
        // Dust rolling into the room along the floor
        this.particles.concreteChips(
          new THREE.Vector3(x, 0.1 + Math.random() * 0.8, L.breachZ + Math.random() * 1.2),
          new THREE.Vector3((Math.random() - 0.5) * 0.9, 0.35 + Math.random() * 0.5, 0.7 + Math.random()).normalize(),
          0xd8d3c8
        );
      }
    }
  }

  /** Whatever he was carrying, out of his hand and on to the carpet. */
  private letGo(e: Enemy): void {
    const o = this.carried.get(e);
    if (!o) return;
    this.carried.delete(e);
    e.root.updateWorldMatrix(true, true);
    this.scene.attach(o);
    const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const body = new CANNON.Body({ mass: 0.6, shape: new CANNON.Box(new CANNON.Vec3(Math.max(0.03, size.x * 0.7), Math.max(0.03, size.y * 0.7), Math.max(0.03, size.z * 0.7))), angularDamping: 0.3 });
    body.position.set(o.position.x, o.position.y, o.position.z);
    body.quaternion.set(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w);
    body.velocity.set((Math.random() - 0.5) * 1.6, 1.6, (Math.random() - 0.5) * 1.6);
    body.angularVelocity.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
    this.world.addBody(body);
    this.addDebris(o, body);
  }

  /** Panic, from whatever they were doing. */
  private panic(e: Enemy): void {
    if (!e.alive) return;
    const sat = !e.standing;
    this.life.release(e);
    this.flinching.delete(e);
    e.pose = null;
    e.setSitting(false);
    this.level.chairs.leap(e, e.yaw);
    this.staffAI.get(e)?.dispose();
    // Straight down under the desk they were sat at, rooted to the spot,
    // tripping over their own chair; most of them, off somewhere
    const roll = Math.random();
    const first: StaffAct | undefined = sat && roll < 0.3 ? 'cower' : roll < 0.42 ? 'freeze' : roll < 0.52 ? 'stumble' : roll < 0.66 ? 'plead' : undefined;
    this.staffAI.set(e, new CivilianAI(e, this.level.waypoints, this.level.colliders, this.ctx.bus, this.floor, first));
  }

  /**
   * The shooting is over. Everyone still alive comes down off it: some stand
   * and look at the man who is still holding a gun, the rest see to
   * themselves, or each other (CivilianAI).
   */
  private standDownStaff(): void {
    this.staffCalm = true;
    for (const e of this.staff) {
      if (!e.alive) continue;
      this.life.release(e);
      this.flinching.delete(e);
      e.standDown();
      let ai = this.staffAI.get(e);
      if (!ai) {
        ai = new CivilianAI(e, this.level.waypoints, this.level.colliders, this.ctx.bus, this.floor);
        this.staffAI.set(e, ai);
      }
      ai.calmDown('concerned');
    }
  }

  private mark: Enemy | null = null;
  private markT = 0;
  /** Who the gun on the truck is after: whoever's on his feet, and somebody else every few seconds. */
  private turretMark(dt: number): Enemy | null {
    this.markT -= dt;
    if (this.mark?.alive && this.markT > 0) return this.mark;
    this.markT = 2.2 + Math.random() * 2.5;
    const up = this.staff.filter((s) => s.alive && s !== this.mark);
    const running = up.filter((s) => this.staffAI.get(s)?.act === 'run');
    const from = running.length ? running : up;
    this.mark = from.length ? from[Math.floor(Math.random() * from.length)] : this.mark?.alive ? this.mark : null;
    return this.mark;
  }

  private updateGunner(dt: number): void {
    const g = this.gunner;
    const L = this.level;
    if (!g || !g.alive) {
      if (g && !g.alive) L.truckGunYaw.rotation.y *= 1 - Math.min(1, dt * 2);
      return;
    }
    // Traverse the mount onto whoever he's shooting at, and keep the gunner
    // squared up behind it — he rides the ring, so the two never disagree.
    const victim = this.turretMark(dt);
    const tp = victim ? victim.position : this.player.position;
    L.truck.updateMatrixWorld(true);
    const local = L.truck.worldToLocal(tp.clone());
    let want = Math.atan2(-local.x, -local.z);
    let delta = want - L.truckGunYaw.rotation.y;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    L.truckGunYaw.rotation.y += delta * Math.min(1, dt * 2.6);
    // Depress the barrel onto the target
    const flat = Math.hypot(local.x, local.z);
    const wantPitch = Math.atan2(tp.y + 1.0 - (L.truck.position.y + L.truckGunYaw.position.y + 0.78), flat);
    L.truckGunMount.rotation.x += (wantPitch - L.truckGunMount.rotation.x) * Math.min(1, dt * 3);
    // Gunner stands on the ring behind the gun, facing the same way
    const ringWorld = new THREE.Vector3();
    L.truckGunYaw.getWorldPosition(ringWorld);
    const gunHeading = L.truck.rotation.y + L.truckGunYaw.rotation.y;
    g.position.set(
      ringWorld.x + Math.sin(gunHeading) * 0.62,
      L.truck.position.y + this.roofY,
      ringWorld.z + Math.cos(gunHeading) * 0.62
    );
    g.yaw = gunHeading;
    g.root.rotation.y = gunHeading;

    // Burst fire at the staff
    this.nextStaffKill -= dt;
    this.gunnerBurst -= dt;
    if (this.gunnerBurst <= 0) {
      this.gunnerBurst = 0.1;
      this.ctx.audio.enemyGunshot(g.position.distanceTo(this.player.position) * 0.6, 'mounted');
      g.flashMuzzle();
      // Rounds leave the vehicle gun, not anything in his hands
      L.truckGunMount.updateWorldMatrix(true, false);
      const muzzle = new THREE.Vector3(0, 0, -1.3);
      L.truckGunMount.localToWorld(muzzle);
      this.particles.concreteChips(muzzle, new THREE.Vector3(0, 1, 0), 0xffc46a);
      // He only lands one when the floor-wide execution timer says so.
      // Rolling for it every burst put six people a second on the carpet.
      if (victim && this.nextStaffKill <= 0 && this.livingStaff() > STAFF_FLOOR) {
        const chest = victim.position.clone().setY(victim.headWorld().y - 0.42); // (they may be down on the floor)
        const dir = chest.clone().sub(muzzle).normalize();
        this.particles.tracer(muzzle, chest, 0xffe0b0);
        this.staffDown(victim);
        victim.die(chest, dir, this.world, 'torso');
        this.ctx.audio.fleshHit();
        this.spatter(chest, dir, true);
        this.nextStaffKill = 3.5 + Math.random() * 3;
      } else {
        const stray = (victim ? victim.position : this.player.position)
          .clone()
          .add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.9 + Math.random(), (Math.random() - 0.5) * 3));
        // Over their heads, not through somebody who's got down and is staying down
        const line = new THREE.Line3(muzzle, stray.clone().addScaledVector(stray.clone().sub(muzzle).normalize(), 8));
        const near = new THREE.Vector3();
        for (let tries = 0; tries < 4; tries++) {
          const close = this.staff.some((s) => {
            if (!s.alive) return false;
            const c = s.headWorld();
            c.y -= 0.45;
            return line.closestPointToPoint(c, true, near).distanceTo(c) < 0.85;
          });
          if (!close) break;
          stray.y += 0.9;
          line.end.copy(stray).addScaledVector(stray.clone().sub(muzzle).normalize(), 8);
        }
        const dir = stray.sub(muzzle).normalize();
        const end = this.castBullet(muzzle, dir, g);
        this.particles.tracer(muzzle, end, 0xffe0b0);
      }
    }
  }

  /** Agents filing out of the truck to their positions, one after another. */
  private deploying: { e: Enemy; from: THREE.Vector3; to: THREE.Vector3; t: number; armed?: boolean }[] = [];

  private updateDeploy(dt: number): void {
    for (let i = this.deploying.length - 1; i >= 0; i--) {
      const d = this.deploying[i];
      d.t += dt;
      if (d.t < 0) continue; // still waiting its turn inside
      if (!d.e.alive) {
        this.deploying.splice(i, 1);
        continue;
      }
      // Out of the door and straight onto their own mark. Faster than a
      // walk — this is a stack coming off a step, not a stroll — and their
      // AI comes online at the halfway point rather than at the end, so
      // they are already working the room before they have finished moving.
      const dur = Math.max(0.8, d.from.distanceTo(d.to) / 5.2);
      const u = Math.min(1, d.t / dur);
      const k = u * u * (3 - 2 * u);
      d.e.position.lerpVectors(d.from, d.to, k);
      // At a run off the step, rifle up, slowing into the mark
      d.e.setWalk(u < 0.85 ? 1 : 0.5);
      d.e.setRun(u < 0.75);
      d.e.faceToward(d.to, dt, 9);
      if (u >= 0.55 && !d.armed) {
        d.armed = true;
        this.startAgentAI(d.e);
      }
      if (u >= 1) {
        d.e.setWalk(0);
        d.e.setRun(false);
        this.deploying.splice(i, 1);
      }
    }
  }

  /**
   * They did not come here for Ravi. Every agent that is not currently
   * trading fire with the player looks for someone from the call floor and
   * puts them down — which is what makes the room feel like a raid rather
   * than five men waiting to be shot at.
   */
  private agentsWorkTheRoom(dt: number): void {
    // Ticked by updateGunner, which runs first and shares the same budget
    if (this.nextStaffKill > 0 || this.livingStaff() <= STAFF_FLOOR) return;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (!a.alive) continue;
      const onPlayer = this.agentAI[i]?.state === 'attack';
      let timer = this.staffShotTimers.get(a) ?? 1.2 + Math.random() * 2.5;
      timer -= dt;
      if (onPlayer || timer > 0) {
        this.staffShotTimers.set(a, onPlayer ? Math.max(timer, 1.2) : timer);
        continue;
      }
      const victim = this.visibleStaff(a);
      if (!victim) {
        this.staffShotTimers.set(a, 0.6);
        continue;
      }
      a.faceToward(victim.position, dt, 12);
      a.setAiming(true);
      this.shootStaff(a, victim);
      this.staffShotTimers.set(a, 3 + Math.random() * 5);
      // One at a time, floor-wide, so the executions read as a drumbeat
      this.nextStaffKill = 3.5 + Math.random() * 3;
      return;
    }
  }

  /** Nearest member of staff this agent can actually see. */
  private visibleStaff(agent: Enemy): Enemy | null {
    const eye = agent.eyePosition();
    const facing = agent.forwardDir();
    let best: Enemy | null = null;
    let bestD = 16;
    for (const c of this.staff) {
      if (!c.alive) continue;
      const d = eye.distanceTo(c.position);
      if (d > bestD) continue;
      const toward = c.position.clone().sub(agent.position).setY(0).normalize();
      if (toward.dot(facing) < 0.2) continue; // no shooting over a shoulder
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

  private shootStaff(agent: Enemy, victim: Enemy): void {
    const { audio, bus } = this.ctx;
    audio.enemyGunshot(agent.position.distanceTo(this.player.position));
    agent.flashMuzzle();
    bus.emit(Events.Sound, { position: agent.position.clone(), radius: 25, kind: 'gunshot' });
    const muzzle = agent.muzzleWorld();
    const chest = victim.position.clone().setY(victim.headWorld().y - 0.42); // (they may be down on the floor)
    const dir = chest.clone().sub(muzzle).normalize();
    this.particles.tracer(muzzle, chest, 0xffe0b0);
    this.staffDown(victim);
    victim.die(chest, dir, this.world, 'torso');
    audio.fleshHit();
    this.spatter(chest, dir, true);
  }

  /** How many of the call floor are still on their feet. */
  private livingStaff(): number {
    let n = 0;
    for (const e of this.staff) if (e.alive) n++;
    return n;
  }

  /** Take a member of staff out of every pose set and drop their AI. */
  private staffDown(victim: Enemy): void {
    this.life.release(victim);
    this.level.chairs.free(victim);
    this.flinching.delete(victim);
    victim.pose = null;
    this.staffAI.get(victim)?.dispose();
    this.staffAI.delete(victim);
  }

  /**
   * The waypoint graph was laid out for an empty floor. Once the truck is
   * parked on it, any link that runs through it (and the breach point now
   * inside it) is a route nobody can walk, and anyone routed along one ends
   * up pacing the side of the truck.
   */
  private cutLinksThrough(blocks: { box: THREE.Box3 }[]): void {
    const wps = this.level.waypoints;
    const ray = new THREE.Ray();
    const boxes = blocks.map((c) => c.box.clone().expandByScalar(0.35));
    const from = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const hit = new THREE.Vector3();
    const blocked = (a: number, b: number): boolean => {
      from.copy(wps[a].pos).setY(wps[a].pos.y + 1);
      dir.copy(wps[b].pos).setY(wps[b].pos.y + 1).sub(from);
      const len = dir.length();
      ray.set(from, dir.divideScalar(len));
      return boxes.some((bx) => ray.intersectBox(bx, hit) !== null && hit.distanceTo(from) < len);
    };
    for (let a = 0; a < wps.length; a++) {
      wps[a].links = wps[a].links.filter((b) => !blocked(a, b));
    }
  }

  /**
   * The last agent on his feet stops working the room and comes for Ravi.
   * Left to the ordinary AI, losing sight of him sends a lone agent off to
   * investigate and then back to patrol — wandering the floor with nobody
   * left to shoot, never engaging, and the level waiting on him.
   */
  private lastAgentHunts(): void {
    if (this.lastHunting || this.deploying.length > 0) return;
    let last = -1;
    for (let i = 0; i < this.agents.length; i++) {
      if (!this.agents[i].alive) continue;
      if (last >= 0) return; // more than one still up
      last = i;
    }
    if (last < 0 || !this.agentAI[last]) return;
    this.lastHunting = true;
    const me = this.agents[last];
    this.agentAI[last].hunt(this.player.position, [1.05, 1.65], () => Math.abs(this.player.position.y - me.position.y) < 1.2);
  }

  /** Hand one agent over to its own AI once it is clear of the truck. */
  private startAgentAI(e: Enemy): void {
    const { bus, audio } = this.ctx;
    // By slot, not pushed in arming order: everything that pairs an agent
    // with its AI goes by index, and one shot before he armed skewed every
    // pairing after it.
    this.agentAI[this.agents.indexOf(e)] = (
      new EnemyAI(e, {
        player: this.player,
        waypoints: this.level.waypoints,
        occluders: this.level.occluders,
        colliders: this.level.colliders,
        bus,
        audio,
        enemyFire: (x) => this.enemyFire(x)
      })
    );
  }

  /**
   * Keep them out of each other. Waypoint following alone had four of them
   * standing in the same square metre.
   */
  private separateAgents(dt: number): void {
    const MIN = 2.1; // they hold a proper interval, not a huddle
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.agents.length; j++) {
        const b = this.agents[j];
        if (!b.alive) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > MIN * MIN || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = ((MIN - d) / MIN) * dt * 3.4;
        const nx = (dx / d) * push;
        const nz = (dz / d) * push;
        a.position.x -= nx;
        a.position.z -= nz;
        b.position.x += nx;
        b.position.z += nz;
      }
    }
  }

  /**
   * Standing in the doorway with the floor clear takes Ravi through to the
   * dark floor. The leaf stays shut and solid; the trigger box in front of
   * it is what actually gates the change, so there is never a hole in the
   * east wall to walk off through.
   */
  private updateExit(dt: number): void {
    if (this.leaving) {
      this.fade = Math.min(1, this.fade + dt * 1.4);
      if (this.fadeEl) this.fadeEl.style.opacity = String(this.fade);
      if (this.fade >= 1 && !this.handedOff) {
        this.handedOff = true;
        this.ctx.bus.emit(Events.Level3Complete);
      }
      return;
    }
    if (this.phase !== 'play' || !this.player.alive || this.over) return;
    const p = this.player.position;
    if (!this.level.exitTrigger.containsPoint(new THREE.Vector3(p.x, p.y + 0.9, p.z))) return;
    if (!this.cleared) {
      this.setObjective('LOCKED — CLEAR THE FLOOR FIRST');
      return;
    }
    // Straight to the loading card. (It used to fade to black first with the
    // mouse let go: an Esc or a click in that second opened the pause menu,
    // which stops the world, fade and all, and left him stuck in the doorway.)
    this.leaving = true;
    this.setObjective('');
    this.handedOff = true;
    this.ctx.bus.emit(Events.Level3Complete);
  }

  private handOver(): void {
    if (this.phase === 'play') return;
    this.phase = 'play';
    this.player.cinematic = false;
    this.letterbox.classList.add('open');
    this.setObjective('THEY BROUGHT A TRUCK. PUT THEM DOWN.');
    // Their AIs come online individually as each one finishes deploying
    this.ctx.input.requestPointerLock();
  }

  // ---------------------------------------------------------------- input

  private onClick(): void {
    if (this.dialogue.isActive) {
      this.dialogue.advance();
      return;
    }
    if (this.phase === 'dead') this.ctx.bus.emit(Events.RestartLevel3);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dialogue.isActive && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) {
      e.preventDefault();
      this.dialogue.advance();
      return;
    }
    if (e.code === 'Escape' && this.phase === 'dead') this.ctx.bus.emit(Events.ReturnToMenu);
  }

  // --------------------------------------------------------------- update

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    const barrier = this.level.breachBarrier;
    this.lights.update(dt, this.player.camera.getWorldPosition(this.eye), (l) => l.tag === 0 || barrier.visible);
    const playable = this.phase === 'walk' || this.phase === 'play';

    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();

    // ---- Middle-finger emote: T raises it and it stays up; T again, a
    // reload, or dying puts the hand back on the gun
    if (playable && input.wasPressed('KeyT') && this.player.alive && input.pointerLocked && !this.arsenal.reloading) {
      this.emote.toggle();
    }
    if (this.arsenal.reloading || !this.player.alive) this.emote.cancel();
    this.arsenal.hideSupportHand = this.emote.engaged;

    // Both moves are for the fight only: the walk up the corridor and the
    // whole crash sequence are scripted, and the scene owns the camera and
    // Ravi's feet through them.
    const fighting = this.phase === 'play';

    // ---- The knife on F, next to one of them

    const tdTarget = this.stepTakedown(dt, this.phase === 'play' ? this.agents : [], this.player.alive && !this.arsenal.reloading && !this.drink.engaged && !this.dropKick.engaged, (on) => this.hud.setTakedownHint(on));

    void tdTarget;


    // ---- Deadbull on G. Not a cutscene: he keeps his feet and the mouse the
    // whole time, and the price of a full heal is three seconds with the gun
    // out of frame.
    if (
      input.wasPressed('KeyG') && !this.inTakedown && fighting && this.player.alive && input.pointerLocked &&
      !this.arsenal.reloading && !this.dropKick.engaged
    ) {
      // The finger stays up if it was up: that is the left hand and this is
      // the right, and with the gun stowed there is nothing for it to do.
      this.drink.start();
    }
    if (!this.player.alive || !fighting) this.drink.abort();

    // ---- Drop kick on Q. It plays whether or not anyone is in front of him:
    // a move that silently does nothing when you misjudge the range just
    // reads as a broken button.
    if (
      input.wasPressed('KeyQ') && !this.inTakedown && fighting && this.player.alive && input.pointerLocked &&
      !this.arsenal.reloading && !this.drink.engaged && this.player.grounded
    ) {
      if (this.dropKick.start()) {
        this.emote.cancel();
        this.player.cinematic = true; // the kick owns the camera until he's up
        this.player.aiming = false;
        this.kickVictim = this.kickTarget();
        this.beginKickRun(this.kickVictim);
      }
    }
    if (this.dropKick.engaged && (!this.player.alive || !fighting)) {
      this.dropKick.abort();
      this.player.cinematic = false;
      this.kickVictim = null;
      this.endKickRun();
    }
    this.runKick(this.dropKick, dt);
    this.dropKick.update(dt);
    // Both hands are busy — or holding a drink — so nothing else can happen
    const busy = this.drink.engaged || this.dropKick.engaged || this.inTakedown;
    // The cutscenes leave the gun in his hand, so the only things that stow it
    // are a move (down out of frame while it runs, straight back up after) and
    // 1 / 2 swapping between the pistol and the shotgun.
    this.arsenal.preUpdate(dt, input, {
      canSwitch: playable && this.player.alive && input.pointerLocked,
      busy
    });

    const aiming =
      playable && input.rightHeld && input.pointerLocked && this.player.alive &&
      !this.arsenal.reloading && !this.arsenal.switching && !busy;
    this.player.aiming = aiming;
    this.player.update(dt, this.level.colliders);
    // Layered on after player.update so the leap and the landing ride on top
    // of the ordinary eye position instead of being overwritten by it
    this.dropKick.applyCamera(this.player);
    this.holdTakedown();
    this.arsenal.updateViewmodels(dt, aiming);
    this.emote.update(dt, this.player);
    this.drink.update(dt, this.player);
    this.hud.setCinematic(this.takedownCinema > 0.5, false);
    const targetFov = -10 * this.takedownCinema + 74 - this.arsenal.zoomFov;
    if (Math.abs(this.player.camera.fov - targetFov) > 0.01) {
      this.player.camera.fov = targetFov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.arsenal.aimBlend > 0.5);

    // Walking the corridor: crossing the threshold starts the scene
    if (this.phase === 'walk' && this.player.position.x > TRIGGER_X) this.beginScene();
    if (this.phase === 'talk') this.updateTalk(dt);
    if (this.phase === 'crash') this.updateCrash(dt);
    if (this.deploying.length) this.updateDeploy(dt);
    // The gunner keeps working after the handover too
    if (this.phase === 'play') this.updateGunner(dt);
    if (this.agents.length) {
      this.agentsWorkTheRoom(dt);
      // After the AI has steered, or it walks them straight back together
      this.separateAgents(dt);
    }

    this.dialogue.update(dt);
    this.caption.update(dt);
    this.updateExit(dt);

    // Camera shake from the impact
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.6);
      const s = this.shake * this.shake * 0.06;
      this.player.camera.position.x += (Math.random() - 0.5) * s;
      this.player.camera.position.y += (Math.random() - 0.5) * s;
    }

    // Shooting. Only once the fight is on; the arsenal eats every click
    // either way, so one queued during the cutscene can't fire on handover.
    const canFire = this.phase === 'play' && this.player.alive && input.pointerLocked && !busy;
    this.arsenal.updateFire(dt, input, canFire, (rounds, mag, reloading) => this.hud.setAmmo(rounds, mag, reloading));

    // What they're all doing with their hands
    this.life.update(dt, this.player.position, { line: this.dialogue.line, progress: this.dialogue.progress, typing: this.dialogue.typing });
    // Ducked from the impact: up and away once their nerve comes back
    for (const [e, left] of this.flinching) {
      if (left - dt > 0) this.flinching.set(e, left - dt);
      else this.panic(e);
    }

    // Everyone on the floor
    let attacking = false;
    this.floor.hush.t -= dt;
    if (this.staffCalm) for (const ai of this.staffAI.values()) if (ai.greet()) break;
    for (const e of this.staff) {
      e.update(dt);
      if (e.alive) {
        // (nobody goes anywhere while they're ducked from the impact)
        if (!this.flinching.has(e)) this.staffAI.get(e)?.update(dt);
      } else this.poolCorpse(e);
    }
    const chairs = this.level.chairs;
    chairs.meet(this.player.position, 0.26);
    for (const list of [this.staff, this.agents]) for (const e of list) if (e.alive) chairs.meet(e.position, 0.2);
    chairs.update(dt, this.level.colliders);
    this.gunner?.update(dt);
    if (this.gunner && !this.gunner.alive) this.poolCorpse(this.gunner);
    for (let i = 0; i < this.agents.length; i++) {
      this.agents[i].update(dt);
      if (this.agents[i].alive) {
        this.agentAI[i]?.update(dt);
        if (this.agentAI[i]?.state === 'attack') attacking = true;
      } else this.poolCorpse(this.agents[i]);
    }
    this.lastAgentHunts();
    this.hud.setAlert(attacking && this.player.alive);
    this.hud.setHealth(this.player.health, this.player.regenProgress);

    // Fire licks
    for (const f of this.level.fires) {
      const ph = (f.userData.phase as number) + performance.now() * 0.004;
      f.scale.y = 0.75 + Math.sin(ph) * 0.3;
      f.scale.x = 0.9 + Math.cos(ph * 1.7) * 0.16;
      f.rotation.y += dt * 1.4;
      (f.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(ph * 1.3) * 0.22;
    }

    for (const f of this.level.flickering) f.update(dt);
    for (const g of this.level.glassPanes) g.update(dt);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    input.endFrame();
  }

  private poolCorpse(e: Enemy): void {
    if (e.alive || !e.settled || this.pooled.has(e)) return;
    this.pooled.add(e);
    this.poolUnder(e);
    this.ctx.audio.bodyThud(this.player.position.distanceTo(e.position));
  }

  render(renderer: THREE.WebGLRenderer): void {
    // First frame of the level pays for every shader at once, behind the fade
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }

  // ----------------------------------------------------------- ballistics

  /** Who the drop kick would land on right now, if anyone. */
  private kickTarget(): Enemy | null {
    if (this.phase !== 'play') return null;
    // The gunner is welded to the truck roof the whole time he is alive, so
    // the agents on the carpet are the only people a boot can reach.
    return this.kickTargetFrom(this.agents);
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
    if (enemy.civilian) this.staffDown(enemy);
    enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
    if (opts.wound !== false) audio.fleshHit(); // a boot is not a bullet
    // A kick leaves no wound, so there is nothing to throw on the walls
    if (opts.wound !== false) this.spatter(point, dir, true);

    if (enemy.civilian) {
      this.staffAI.get(enemy)?.dispose();
      bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: this.remaining, headshot, by: byPlayer ? 'RAVI ✖' : 'POLICE FORCE' });
      return;
    }

    this.remaining = Math.max(0, this.remaining - 1);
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
    if (this.remaining <= 0 && this.phase === 'play' && !this.cleared) {
      this.cleared = true;
      this.standDownStaff();
      // The service door unlocks: the panel over it goes red to green
      this.level.exitPanel.emissive.setHex(0x2bff6a);
      this.level.exitPanel.color.setHex(0x0a2a12);
      this.level.exitPanelLight.color.setHex(0x2bff6a);
      this.ctx.audio.uiBeep(true);
      this.setObjective('FLOOR CLEAR — THE SERVICE DOOR IS OPEN');
    }
  }
}
