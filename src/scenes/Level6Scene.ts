import * as THREE from 'three';
import { Colognes } from '../entities/Colognes';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level6Builder, Level6Data, BOSS_DOOR_HAZE } from '../environment/Level6Builder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Arsenal, loadoutFor } from '../entities/Arsenal';
import { EmoteViewmodel } from '../entities/EmoteViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { CaptiveHands } from '../entities/CaptiveHands';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';
import { dataDrive } from '../environment/OfficeProps';
import { armWithAK } from '../entities/AkModel';

/** His eye, tied into the chair. */
const SEATED_EYE = 1.18;
/** How long it takes him to come round. */
const WAKE_TIME = 5.6;
const BOSS_PITCH = 0.72;
/**
 * How far forward of the chair he ends up standing — clear of its collider,
 * or the first frame of control would start him inside it and stuck.
 */
const STAND_UP = 0.66;
/** Drawing the right hand back, while he comes up out of the chair. */
const WINDUP = 0.28;

/** Smoothstepped keyframe track: [time, value] pairs. */
function track(keys: readonly (readonly [number, number])[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t <= t1) {
      const u = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * (u * u * (3 - 2 * u));
    }
  }
  return keys[keys.length - 1][1];
}
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};

/**
 * A karambit: a short, hooked blade off a black grip with a finger ring at
 * the end. Built along -z (the ring) to +z (the hook, curling up and back).
 */
function karambit(): THREE.Group {
  const g = new THREE.Group();
  const grip = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.7 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.25, metalness: 0.9 });
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.026, 0.085), grip);
  g.add(handle);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.005, 6, 16), steel);
  ring.rotation.y = Math.PI / 2;
  ring.position.set(0, 0, -0.058);
  g.add(ring);
  const blade = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 4, 16, Math.PI * 0.62), steel);
  blade.scale.set(1, 1, 0.45);
  blade.rotation.set(0, -Math.PI / 2, -Math.PI * 0.5);
  blade.position.set(0, 0.045, 0.04);
  g.add(blade);
  g.scale.setScalar(1.15);
  return g;
}

type Phase = 'wake' | 'talk' | 'cut' | 'untie' | 'fight' | 'search' | 'done' | 'dead';

/** The punch and what follows it, a step at a time (once his hands are free). */
type Step = 'beat' | 'windup' | 'strike' | 'after';

/**
 * Level6Scene — the boss's office.
 *
 * Ravi comes round tied to a chair. The boss is sat behind his desk, chin on
 * his fists, an agent either side of him with an AK, and a portrait of
 * himself in exactly that pose on the wall behind him. He explains: he sold
 * them all out, he has the killswitch drive, and he has hired the
 * Exterminator Collective to hunt down Ravi and everyone he works with. He
 * isn't letting Ravi go. Behind Ravi, unseen by the boss, Sanjay looks in
 * through the dog flap low in the door and flicks him a karambit; Ravi
 * glances round, then back. While the boss talks on and sends one of his
 * agents round the desk to execute him, the player mashes F to saw through
 * the rope — and as the man puts the rifle on him, Ravi is free, and puts
 * his right hand through his face. The agent goes down, his AK is Ravi's, the
 * boss drops behind the desk, and the cutscene gives way to the fight with the
 * agent who is left. When that is done there is only the space behind the
 * desk to look in, and the boss is not in it: the vent is open.
 *
 * `retry` starts at the fight, for a restart after dying in it.
 */
export class Level6Scene extends CombatScene<Level6Data> {
  /** Pistol and shotgun from the earlier floors; the AK once he has punched it off its owner. */
  private arsenal!: Arsenal;
  private emote!: EmoteViewmodel;
  /** Deadbull on G: three seconds with no gun, and he's back on full health. */
  private drink!: DrinkViewmodel;
  /** Drop kick on Q. */
  private dropKick!: DropKickViewmodel;
  /** Who the kick was aimed at when Q went down. */
  private kickVictim: Enemy | null = null;
  private hands!: CaptiveHands;
  private fill!: THREE.PointLight;
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;

  private boss!: Enemy;
  /** [his left — the one who unties Ravi, his right]. */
  private agents: Enemy[] = [];
  private agentAI: EnemyAI | null = null;

  private phase: Phase = 'wake';
  private t = 0;
  private beats = new Set<string>();
  private step: Step = 'beat';
  private stepT = 0;
  private walkLeg = 0;
  /** Seconds since the punch landed, or -1 before it. */
  private afterT = -1;
  /** Seconds since the boss went for the floor, or -1. */
  private duckT = -1;
  private camYaw = 0;
  private camPitch = 0;
  private lift = 0;
  private searchT = -1;
  /** Seconds since E at the office door, or -1: the swing, the haze, and out. */
  private exitT = -1;
  private exitFrom = new THREE.Vector3();
  private exitYaw = 0;
  private exitPitch = 0;
  private handedOff = false;
  private beyond: THREE.Group | null = null;
  private doorPrompt!: HTMLElement;
  private hazeEl!: HTMLElement;
  private over = false;
  private duckAfterPhoto = false;
  /** Game seconds until the last agent's AI starts, or -1. */
  private aiDelay = -1;
  /** Where the fist was when it landed, to draw it back from. */
  private punchAt = new THREE.Vector3();

  // ---- The punch in slow motion, and the AK in the air
  /** How fast the world runs against Ravi: down to a crawl as the punch lands, back up once the gun is his. */
  private timeScale = 1;
  private slowRamp = false;
  /** The dead man's AK: tossed up as he goes over, caught on F — or lying where it fell. */
  private gunProp: THREE.Object3D | null = null;
  private gunBody: CANNON.Body | null = null;
  private gunState: 'none' | 'air' | 'floor' | 'taken' = 'none';
  private gunAirT = 0;
  private grabPrompt!: HTMLElement;
  /** Seconds left of easing his aim down off the gun's arc onto the last agent. */
  private settleAim = 0;

  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private letterbox!: HTMLElement;
  private lids!: { top: HTMLElement; bot: HTMLElement };
  private photoTaken = false;
  private needsCompile = false;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private pooled = new Set<Enemy>();
  private static tmpA = new THREE.Vector3();
  private static tmpB = new THREE.Vector3();
  private static tmpC = new THREE.Vector3();
  private static tmpQ = new THREE.Quaternion();

  constructor(
    ctx: GameContext,
    private retry = false
  ) {
    super(ctx);
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x050403);
    this.scene.fog = new THREE.Fog(0x050403, 9, 22);

    this.level = new Level6Builder({ doorway: { x: 0.8, w: 1.1, leaf: 'shut' } }).build();
    this.scene.add(this.level.group);
    // Cologne: on the bookcase's third shelf, in the gap at the end of the books
    Colognes.place(this.scene, 'davi', new THREE.Vector3(-2.31, 0.955, -0.935), Math.PI / 2, () => (this.player && this.player.alive && !this.player.cinematic ? this.player.camera : null));
    this.world = this.createPhysicsWorld(this.level.colliders);

    const L = this.level;
    this.player = new FPSPlayer(L.chairAt, 0, input, audio, bus);
    // Dead: he goes over as a ragdoll and the gun in his hands drops
    this.ragdollOnDeath(() => (this.arsenal.held.stow < 0.5 ? this.arsenal.active : null));
    this.player.cinematic = true;
    this.scene.add(this.player.camera);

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
    this.hands = new CaptiveHands(this.player.camera);
    // A faint warm fill from where he sits, for the cutscene. The bulb is
    // behind everyone who comes near him, and on its own it made the agent
    // untying him a black cut-out. In the scene from the first frame at zero,
    // so bringing it up never moves the light count.
    this.fill = new THREE.PointLight(0xffd2a0, 0, 3.4, 1.5);
    this.fill.position.set(0.05, 0.12, -0.1);
    this.player.camera.add(this.fill);

    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    // He comes in with the pistol and the shotgun, both stowed for the
    // cutscene. The AK is the slot "in hand" from the start, though it is not
    // his until the punch: it rides at 0.99 stow — out of shot but not hidden,
    // so its muzzle light is in the scene's light count from the first frame
    // and bringing it up recompiles nothing.
    this.arsenal = new Arsenal(
      {
        player: this.player,
        audio,
        bus,
        world: this.world,
        particles: this.particles,
        castBullet: (o, d) => this.castBullet(o, d, null),
        addDebris: (m, b) => this.addDebris(m, b),
        dropMagazine: (p) => this.dropMagazine(p)
      },
      loadoutFor('level6'),
      'rifle'
    );
    this.arsenal.rifle.stow = 0.99;

    // The boss, sat, elbows on the desk and his chin on his fists
    this.boss = new Enemy(L.bossAt, Math.PI, 7, { name: 'THE BOSS', boss: true });
    this.boss.setSitting(true, true);
    this.scene.add(this.boss.root);
    // The killswitch, in his right fist from the start
    this.boss.holdProp(dataDrive(), 0.045);
    this.poseBoss(0);
    // And the two either side of him, rifles held at rest — Ravi is tied up
    L.agentAt.forEach((at, i) => {
      const e = new Enemy(at, Math.PI, 3 + i * 2, { name: 'POLICE FORCE AGENT' });
      e.setRestCarry(true, true);
      this.scene.add(e.root);
      for (const p of e.parts) L.shootables.push(p);
      this.agents.push(e);
    });
    this.loadAK();

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 1, this.player.maxHealth);
    this.buildUI();
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);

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

    if (this.retry) this.skipToFight();
    else {
      this.camPitch = -0.75;
      this.camYaw = 0.18;
    }
  }

  exit(): void {
    for (const u of this.unsubs) u();
    this.agentAI?.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.hud.destroy();
    this.dialogue.destroy();
    this.flashPool.dispose();
    this.ui.remove();
    this.ctx.engine.domElement.style.filter = '';
    Enemy.flashPool = null;
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="l6-lid-top" style="position:absolute;left:0;right:0;top:0;height:50%;background:#000;pointer-events:none"></div>
      <div class="l6-lid-bot" style="position:absolute;left:0;right:0;bottom:0;height:50%;background:#000;pointer-events:none"></div>
      <div class="hud-prompt flash l6-grab"><span class="key">F</span>GRAB THE AK</div>
      <div class="hud-prompt l6-door"><span class="key">E</span>OPEN THE DOOR</div>
      <div class="hud-prompt flash l6-cut"><span class="key">F</span>MASH TO CUT THE ROPE
        <i style="display:inline-block;width:120px;height:6px;margin-left:6px;background:rgba(0,0,0,0.6);border:1px solid #f0efe9"><b class="l6-cutbar" style="display:block;height:100%;width:0;background:#ffd85e"></b></i></div>
      <div class="l6-haze" style="position:absolute;inset:0;background:${BOSS_DOOR_HAZE};opacity:0;pointer-events:none"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    this.lids = { top: el.querySelector('.l6-lid-top')!, bot: el.querySelector('.l6-lid-bot')! };
    this.grabPrompt = el.querySelector('.l6-grab')!;
    this.doorPrompt = el.querySelector('.l6-door')!;
    this.hazeEl = el.querySelector('.l6-haze')!;
    this.cutPrompt = el.querySelector('.l6-cut')!;
    this.cutBar = el.querySelector('.l6-cutbar')!;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    this.objective.classList.add('show');
  }

  /**
   * The same AK the viewmodel carries, for the agents to hold. Loaded once,
   * then a copy into each pair of hands, and the new materials compiled on the
   * next frame rather than on the frame someone first looks at one.
   */
  private loadAK(): void {
    for (const e of this.agents) armWithAK(e, true);
    this.needsCompile = true;
  }

  // ------------------------------------------------------------- the boss

  /**
   * Hunched over the desk with his elbows on it and his chin on his fists.
   * `talk` nods the head while a line of his is typing out; `turn` swings it
   * round to his left, to the agent he gives the order to.
   */
  private poseBoss(time: number, talk = false, turn = 0): void {
    const nod = talk ? Math.sin(time * 9) * 0.035 + Math.sin(time * 5.3) * 0.02 : 0;
    this.boss.pose = {
      shift: new THREE.Vector3(0, -0.03 + turn * 0.04, -0.13),
      handR: new THREE.Vector3(0.05, 0.965 + nod * 0.3, -0.2),
      handL: new THREE.Vector3(-0.05, 0.965 + nod * 0.3, -0.2),
      elbow: new THREE.Vector3(0.35, -1, -0.25),
      head: new THREE.Euler(0.1 - turn * 0.1 + nod, turn * 0.85, 0),
      // Negative is forward: a positive tilt takes the top of the chest
      // back. Far enough over that his elbows are on the desk
      lean: -0.4
    };
  }

  // ---------------------------------------------------------------- update

  /** The fight is his to play: out of the chair, still alive, vent not yet found. */
  private get playable(): boolean {
    return this.player.alive && !this.over && (this.phase === 'fight' || this.phase === 'search');
  }

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    this.t += dt;
    // Bullet time: the world runs at timeScale, Ravi at full speed
    if (this.slowRamp) {
      this.timeScale = Math.min(1, this.timeScale + dt * 0.6);
      if (this.timeScale >= 1) this.slowRamp = false;
    }
    const sdt = dt * this.timeScale;
    const cutscene = this.phase === 'wake' || this.phase === 'talk' || this.phase === 'cut' || this.phase === 'untie';

    if (!cutscene && !this.over && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();

    // ---- The knife on F, next to one of them

    // (F picks up the AK first, when it is lying in reach)
    const gb = this.gunBody;
    const gunNear = this.gunState === 'floor' && !!gb && Math.hypot(gb.position.x - this.player.position.x, gb.position.z - this.player.position.z) < 1.6;
    const tdTarget = this.stepTakedown(dt, this.playable ? this.agents : [], this.player.alive && !gunNear && !this.arsenal.reloading && !this.drink.engaged && !this.dropKick.engaged, (on) => this.hud.setTakedownHint(on));

    void tdTarget;


    // ---- Deadbull on G. Not a cutscene: he keeps his feet and the mouse the
    // whole time, and the price of a full heal is three seconds with the AK
    // out of frame.
    if (
      input.wasPressed('KeyG') && !this.inTakedown && this.playable && input.pointerLocked &&
      !this.arsenal.reloading && !this.dropKick.engaged
    ) {
      // The finger stays up if it was up: that is the left hand and this is
      // the right, and with the gun stowed there is nothing for it to do.
      this.drink.start();
    }
    if (!this.player.alive) this.drink.abort();

    // ---- Drop kick on Q. It plays whether or not anyone is in front of him:
    // a move that silently does nothing when you misjudge the range just
    // reads as a broken button.
    if (
      input.wasPressed('KeyQ') && !this.inTakedown && this.playable && input.pointerLocked &&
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
    if (this.dropKick.engaged && !this.player.alive) {
      this.dropKick.abort();
      this.player.cinematic = false;
      this.kickVictim = null;
      this.endKickRun();
    }
    this.runKick(this.dropKick, dt);
    this.dropKick.update(dt);
    // Both hands are busy — or holding a drink — so nothing else can happen
    const busy = this.drink.engaged || this.dropKick.engaged || this.inTakedown || this.exitT >= 0;

    // The guns. Through the cutscene they are the scene's: pistol and
    // shotgun stay down, 1/2/3 do nothing, and the AK comes up after the
    // punch. From the fight on, it is the arsenal's — all three slots.
    const A = this.arsenal;
    if (cutscene) {
      A.pistol.stow = 1;
      A.shotgun.stow = 1;
    }
    this.updateGun(dt);
    A.preUpdate(dt, input, {
      canSwitch: !cutscene && this.player.alive && !this.over && input.pointerLocked,
      busy,
      hold: cutscene
    });

    if (cutscene) this.cutscenePose(dt);
    const aiming =
      !cutscene && !busy && input.rightHeld && input.pointerLocked && this.player.alive && !this.over &&
      !A.reloading && !A.switching;
    this.player.aiming = aiming;
    if (this.settleAim > 0) this.easeAimOntoAgent(dt);
    this.player.update(dt, this.level.colliders);
    // Layered on after player.update so the leap and the landing ride on top
    // of the ordinary eye position instead of being overwritten by it
    this.dropKick.applyCamera(this.player);
    this.holdTakedown();
    if (cutscene) this.cutsceneCamera();

    if (this.phase === 'wake') this.updateWake();
    if (this.phase === 'cut') this.updateCut(dt);
    if (this.phase === 'untie') this.updateUntie(dt);
    const fillTo = this.phase === 'untie' || this.phase === 'cut' ? 2.4 : this.phase === 'talk' ? 0.7 : 0;
    this.fill.intensity += (fillTo + 2.2 * this.zoom - this.fill.intensity) * Math.min(1, dt * 2);
    // Reaching across the desk to him while the camera is in on the drive
    this.fill.distance = 3.4 + 2.6 * this.zoom;
    this.updateBoss(sdt);
    this.updateArms();

    // Agents
    for (let i = 0; i < this.agents.length; i++) {
      const e = this.agents[i];
      e.update(sdt);
      if (!e.alive && e.settled && !this.pooled.has(e)) {
        this.pooled.add(e);
        this.poolUnder(e);
        for (const p of e.parts) {
          const k = this.level.shootables.indexOf(p);
          if (k >= 0) this.level.shootables.splice(k, 1);
        }
      }
    }
    if (this.aiDelay > 0) {
      this.aiDelay -= sdt;
      if (this.aiDelay <= 0) this.wakeAgent();
    }
    if (this.agentAI && this.agents[1].alive) this.agentAI.update(sdt);

    if (input.wasPressed('KeyT') && !cutscene && this.player.alive && input.pointerLocked && !A.reloading) {
      this.emote.toggle();
    }
    if (A.reloading || cutscene || !this.player.alive) this.emote.cancel();
    A.hideSupportHand = this.emote.engaged;
    A.updateViewmodels(dt, aiming);
    this.emote.update(dt, this.player);
    this.drink.update(dt, this.player);
    // The push-in on the drive: from Ravi's chair it is a few centimetres
    // of plastic four metres off, so the lens goes long enough to fill the
    // frame with the hand that is holding it up
    this.hud.setCinematic(this.takedownCinema > 0.5, false);
    const targetFov = -10 * this.takedownCinema + 74 - A.zoomFov - 60 * this.zoom;
    if (Math.abs(this.player.camera.fov - targetFov) > 0.01) {
      this.player.camera.fov = targetFov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(A.aimBlend > 0.5);

    if (!cutscene) this.updateShooting(dt, busy);

    this.updateSearch(dt);
    this.hud.setHealth(this.player.health, this.player.regenProgress);
    this.dialogue.update(dt);
    this.updateDebris(sdt);
    this.decals.update(sdt);
    this.particles.update(sdt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, sdt, 3);
    this.syncGun();
    input.endFrame();
  }

  // -------------------------------------------------------------- cutscene

  /** Where the camera points, before the player applies it: smoothed onto the target the beat asks for. */
  private cutscenePose(dt: number): void {
    const p = this.player;
    p.position.copy(this.level.chairAt);
    let yaw = 0;
    let pitch = -0.02;
    let rate = 3;
    if (this.phase === 'wake') {
      const t = this.t;
      yaw = track([[0, 0.18], [4.0, 0.12], [WAKE_TIME, 0]], t);
      pitch = track([[0, -0.75], [2.9, -0.72], [3.8, -0.45], [4.6, -0.2], [WAKE_TIME, -0.03]], t);
      rate = 20;
    } else if (this.phase === 'talk') {
      // On the boss; a breath of movement so it is not a still. Pushed in,
      // onto the drive he holds up — just over his fist, beside his face
      yaw = Math.sin(this.t * 0.4) * 0.012 * (1 - this.zoom);
      pitch = -0.02 + Math.sin(this.t * 0.55) * 0.008 * (1 - this.zoom);
      if (this.zoom > 0.001) {
        const eye = Level6Scene.tmpA.set(this.level.chairAt.x, SEATED_EYE, this.level.chairAt.z);
        const at = this.boss.rightHandWorld(Level6Scene.tmpB);
        at.y += 0.07;
        // Frame the drive and his face together: aim between them
        at.x = at.x * 0.6 + this.level.bossAt.x * 0.4;
        const d = at.sub(eye);
        const ay = Math.atan2(-d.x, -d.z);
        const ap = Math.atan2(d.y, Math.hypot(d.x, d.z));
        yaw += (ay - yaw) * this.zoom;
        pitch += (ap - pitch) * this.zoom;
      }
    } else if (this.phase === 'cut') {
      const [ty, tp, r] = this.cutLook();
      yaw = ty;
      pitch = tp;
      rate = r;
    } else if (this.phase === 'untie') {
      const [ty, tp] = this.untieLook();
      yaw = ty;
      pitch = tp;
      rate = this.step === 'strike' || this.step === 'windup' ? 14 : 3.2;
      // Eyes on the AK as it turns over in the air in front of him
      if (this.gunState === 'air' && this.gunProp) {
        const eye = this.player.eyePosition(Level6Scene.tmpA);
        eye.y = SEATED_EYE + this.lift;
        const d = Level6Scene.tmpB.copy(this.gunProp.position).sub(eye);
        const k = smooth(this.afterT / 0.35);
        yaw += (Math.atan2(-d.x, -d.z) - yaw) * k;
        pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - pitch) * k;
        rate = 7;
      }
    }
    const k = 1 - Math.exp(-dt * rate);
    this.camYaw += (yaw - this.camYaw) * k;
    this.camPitch += (pitch - this.camPitch) * k;
    p.yaw = this.camYaw;
    p.pitch = this.camPitch;
  }

  /** Sat in the chair: the eye is lower than standing, and dazed for a while. */
  private cutsceneCamera(): void {
    const cam = this.player.camera;
    cam.position.y = SEATED_EYE + this.lift;
    // Twisting round in the chair to look back at the door: out over the
    // arm of it, or the chair's own back is all there is to see
    if (this.phase === 'cut') {
      const k = smooth((Math.abs(this.camYaw) - 1.1) / 1.0);
      cam.position.x += 0.3 * k;
      cam.position.z += 0.12 * k;
    }
    if (this.phase === 'wake') {
      cam.rotation.z = track([[0, 0.22], [3.0, 0.18], [4.8, 0.03], [WAKE_TIME, 0]], this.t);
      // Still swimming a little
      cam.position.x += Math.sin(this.t * 0.9) * 0.01 * (1 - clamp01(this.t / WAKE_TIME));
    }
    cam.updateMatrixWorld();
  }

  /** Coming round: eyes cracking open and falling shut, the world swimming into focus. */
  private updateWake(): void {
    const t = this.t;
    const { audio } = this.ctx;
    const open = track(
      [
        [0, 0], [0.9, 0], [1.25, 0.16], [1.6, 0.12], [1.9, 0], [2.5, 0], [2.95, 0.42], [3.4, 0.36],
        [3.7, 0.04], [3.9, 0.04], [4.25, 0.78], [4.5, 0.72], [4.62, 0.1], [4.76, 0.1], [5.05, 1]
      ],
      t
    );
    const lid = (1 - open) * 50;
    this.lids.top.style.height = `${lid}%`;
    this.lids.bot.style.height = `${lid}%`;
    const blur = track([[0, 10], [2.5, 8], [3.4, 5], [4.25, 3], [5.3, 0]], t);
    this.ctx.engine.domElement.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '';
    this.beat('ring', 0.1, () => audio.wakeRing(5.5));
    this.beat('groan1', 2.6, () => audio.groan(0.8));
    this.beat('groan2', 4.35, () => audio.groan(0.45));
    this.beat('bars', 4.3, () => this.letterbox.classList.remove('open'));
    if (t >= WAKE_TIME) {
      this.lids.top.style.height = '0';
      this.lids.bot.style.height = '0';
      this.ctx.engine.domElement.style.filter = '';
      this.startTalk();
    }
  }

  private beat(key: string, at: number, fn: () => void): void {
    if (this.t < at || this.beats.has(key)) return;
    this.beats.add(key);
    fn();
  }

  /**
   * The boss explains. Split where it has to be: his six lines, Ravi's one,
   * and then the order to the agent, said with his head turned to him.
   */
  /**
   * The boss explains, and makes his offer. He sold the floor to the police
   * force — and he has the killswitch: the drive with every client, every
   * call and every employee's record on it, which the company's emergency
   * wipe should have destroyed the moment the raid began, and which he is
   * selling to them with the rest of the company's data. It is locked, and
   * Ravi built the lock: that is why he wants a partner, and why Ravi's
   * hands come untied — he cannot type the key into anything tied to a chair.
   *
   * Played a beat at a time so the drive can come up off his chin for the
   * part where he shows it off, with the camera pushing in on it.
   */
  private startTalk(): void {
    this.phase = 'talk';
    const boss = (text: string) => ({ speaker: 'BOSS', text, pitch: BOSS_PITCH });
    const ravi = (text: string) => ({ speaker: 'RAVI', text, pitch: 1.0 });
    const beats: { lines: { speaker: string; text: string; pitch: number }[]; then?: () => void }[] = [
      {
        lines: [
          boss('You really thought I was on your side, huh Ravi?'),
          boss('Scammers get scammed.'),
          boss('I sold you all out to the police force, Ravi.'),
          boss("They gave me an offer I couldn't resist.")
        ],
        // Up comes the drive
        then: () => {
          this.showTarget = 1;
          this.zoomTarget = 1;
        }
      },
      {
        lines: [
          boss('See this? The killswitch.'),
          boss('Every client we ever hit. Every call. Every employee record. All of it, right here.'),
          ravi("That's not possible. The emergency deletion protocol wiped everything the second the raid started."),
          boss('It would have. I pulled the drive before it could run.'),
          boss("Tonight it goes to the police force — along with every byte of data this company ever kept.")
        ],
        then: () => {
          this.showTarget = 0;
          this.zoomTarget = 0;
        }
      },
      {
        lines: [
          boss('But the police only want the data. The people who made it? They are a loose end.'),
          boss('So I made a call. To the Exterminator Collective.'),
          ravi('The what?'),
          boss('Professionals. They hunt people down and make them disappear. No arrests. No paperwork. No witnesses.'),
          boss('I have paid them to find every one of you. You, your little crew, anyone who ever sat at those phones.'),
          ravi("They're my friends. They've got nothing to do with this."),
          boss('They are already out there, Ravi. And they do not stop until the job is done.')
        ],
        // A sound behind him, low down at the door: the boss doesn't hear it
        then: () => this.startCut()
      }
    ];
    const run = (i: number): void => {
      const b = beats[i];
      this.dialogue.play(b.lines, () => {
        b.then?.();
        if (i + 1 < beats.length) run(i + 1);
      });
    };
    run(0);
  }

  /** How far the drive is held up (0 on his chin .. 1 out in front), and where it is heading. */
  private showTarget = 0;
  /** The camera's push-in on the drive while he shows it off. */
  private zoom = 0;
  private zoomTarget = 0;

  /** 0 facing Ravi, 1 turned to the agent on his left. */
  private bossTurn = 0;
  private bossTurnNow = 0;

  private updateBoss(dt: number): void {
    const b = this.boss;
    // His escape runs on after he is out of sight — the chair and the vent
    // come after he has gone
    if (this.duckT >= 0) {
      this.updateDuck(dt);
      if (b.root.visible) b.update(dt);
      return;
    }
    if (!b.root.visible) return;
    this.bossTurnNow += ((this.phase === 'untie' ? 0 : this.bossTurn) - this.bossTurnNow) * Math.min(1, dt * 4);
    const talking = this.dialogue.speaker === 'BOSS' && this.dialogue.typing;
    this.poseBoss(this.t, talking, this.bossTurnNow);
    b.speaking = talking;
    b.bossShow += (this.showTarget - b.bossShow) * Math.min(1, dt * 3.2);
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 2.2);
    b.update(dt);
  }

  // ---------------------------------------------------------------- untie

  /**
   * Beside the chair's arm on `side` (+1 his right), a little in front,
   * facing the wrist — close enough that kneeling he can reach the knot.
   */
  private kneelSpot(side: number): THREE.Vector3 {
    const c = this.level.chairAt;
    return new THREE.Vector3(c.x + side * 0.5, 0, c.z - 0.42);
  }

  /** Walk the agent along `pts`, a leg at a time; true on arrival. */
  private walk(pts: THREE.Vector3[], speed: number, dt: number): boolean {
    const a = this.agents[0];
    while (this.walkLeg < pts.length - 1) {
      const to = pts[this.walkLeg + 1];
      const d = Level6Scene.tmpA.copy(to).sub(a.position).setY(0);
      const len = d.length();
      const stepLen = speed * dt;
      if (len <= stepLen) {
        a.position.set(to.x, 0, to.z);
        this.walkLeg++;
        continue;
      }
      a.position.addScaledVector(d.normalize(), stepLen);
      a.faceToward(to, dt, 6);
      a.setWalk(0.7);
      return false;
    }
    a.setWalk(0);
    return true;
  }

  private next(step: Step): void {
    this.step = step;
    this.stepT = 0;
    this.walkLeg = 0;
  }

  /**
   * Free, with the rifle on him: up out of the chair as the right hand draws
   * back, and into the man's face.
   */
  private updateUntie(dt: number): void {
    const a = this.agents[0];
    const L = this.level;
    this.stepT += dt;
    const s = this.stepT;
    // Its own vector, not a scratch one: setHeadLook keeps hold of what it
    // is given and reads it when the agent updates, later in the frame
    const chairEye = this.chairEye.set(L.chairAt.x, SEATED_EYE, L.chairAt.z);

    switch (this.step) {
      case 'beat':
        a.faceToward(chairEye, dt, 6);
        a.setHeadLook(this.player.camera.position);
        if (s > 0.35) {
          // Up out of the chair: the sat body stays behind, so it goes —
          // below the frame, with his eyes on the man's face
          L.raviSat.visible = false;
          this.next('windup');
        }
        break;
      case 'windup':
        // Ravi comes up out of the chair as he draws back
        a.setHeadLook(this.player.camera.position);
        if (s > WINDUP) this.next('strike');
        break;
      case 'strike':
        if (s > 0.1 && this.afterT < 0) this.landPunch();
        break;
      case 'after':
        break;
    }
    this.updateHandsInCut(dt);

    // The fallout: the gun comes up, the boss goes, and the cutscene ends
    if (this.afterT >= 0) {
      this.afterT += dt;
      // He is out of the chair as it lands, and on his feet by the end
      this.lift = track([[0, 0.4], [0.6, 0.45]], this.afterT);
      this.player.position.z = L.chairAt.z - 0.18 - (STAND_UP - 0.18) * smooth(this.afterT / 1.0);
      // The fight starts when the gun is caught, or once it has hit the floor
    } else if (this.step === 'windup' || this.step === 'strike') {
      // Coming up out of the chair into it: nearly on his feet as it lands,
      // so the man's face is level with his
      this.lift = this.step === 'windup' ? 0.36 * smooth(s / WINDUP) : 0.36 + 0.04 * smooth(s / 0.1);
      this.player.position.z = L.chairAt.z - (this.step === 'windup' ? 0.18 * smooth(s / WINDUP) : 0.18);
    }
  }
  private walkPts: THREE.Vector3[] = [];
  private chairEye = new THREE.Vector3();

  // ------------------------------------------------------------ the cut

  /** Seconds since the flap went, and where the cut has got to. */
  private cutT = 0;
  private cutStage: 'peek' | 'mash' | 'free' = 'peek';
  /** The rope round his right wrist, 0 whole .. 1 through. */
  private cut = 0;
  /** The last stroke of the blade, dying away. */
  private saw = 0;
  /** Seconds into one of his looks back at the door, or -1. */
  private glanceT = -1;
  private glances = 0;
  /** The agent sent to do it: on his way, there (and how long he has had the rifle on him). */
  private execWalking = false;
  private arrived = false;
  private aimT = -1;
  private freeT = -1;
  private knife: THREE.Group | null = null;
  private knifeFlown = false;
  private peeker: Enemy | null = null;
  private peekHolder: THREE.Group | null = null;
  private cutPrompt!: HTMLElement;
  private cutBar!: HTMLElement;
  private static readonly PRESSES = 16;

  /**
   * Behind him, low in the door, the flap goes: Sanjay, flat on the floor of
   * the corridor, looking in. The boss, talking, sees none of it — Ravi's
   * chair and Ravi are between him and the door. Ravi looks round; Sanjay
   * flicks a karambit through the gap and it lands by his right hand.
   */
  private startCut(): void {
    this.phase = 'cut';
    this.cutT = 0;
    this.cutStage = 'peek';
    this.ctx.audio.scuff();
    this.buildPeeker();
    this.knife = karambit();
    this.knife.visible = false;
    this.scene.add(this.knife);
    this.needsCompile = true;
  }

  /** Sanjay, lying in the corridor with his face to the flap. */
  private buildPeeker(): void {
    const D = this.level.exitDoor!;
    const e = new Enemy(new THREE.Vector3(), 0, 6, { name: 'SANJAY', civilian: true });
    e.restyleCrew({});
    const holder = new THREE.Group();
    holder.add(e.root);
    this.scene.add(holder);
    this.peeker = e;
    this.peekHolder = holder;
    this.posePeeker(D.flapAt);
  }

  /** Prone, head up to the flap (all of him but his face is behind the door). */
  private peekCfg = { rx: -Math.PI / 2, ry: 0, dz: 1.6, y: 0.05, hx: 1.7, hy: 0, hz: 0, hrx: 0.3, hry: 0.95, hrz: -0.1, hlx: -0.3, hly: 0.95, hlz: -0.1 };
  private posePeeker(at: THREE.Vector3): void {
    const e = this.peeker!;
    const c = this.peekCfg;
    e.root.position.set(0, 0, 0);
    e.root.rotation.set(c.rx, 0, 0);
    e.pose = {
      head: new THREE.Euler(c.hx, c.hy, c.hz),
      // Flat on the floor, arms down by him, only his head lifted
      handR: new THREE.Vector3(c.hrx, c.hry, c.hrz),
      handL: new THREE.Vector3(c.hlx, c.hly, c.hlz),
      elbow: new THREE.Vector3(0.6, -0.2, -0.8)
    };
    for (let i = 0; i < 4; i++) e.update(1 / 30);
    e.root.rotation.set(c.rx, 0, 0);
    const h = this.peekHolder!;
    h.rotation.y = c.ry;
    h.position.set(at.x, c.y, this.level.exitDoor!.outerZ + c.dz);
  }

  /** Where the knife ends up: in his fingers at the end of the chair arm, the blade hooked back at the rope. */
  private knifeRest(out: THREE.Vector3): THREE.Vector3 {
    const c = this.level.chairAt;
    return out.set(c.x + 0.25, 0.715, c.z - 0.255);
  }

  private updateCut(dt: number): void {
    const L = this.level;
    const D = L.exitDoor!;
    const { audio, input } = this.ctx;
    this.cutT += dt;
    const t = this.cutT;
    const a = this.agents[0];
    // Looking back over his shoulder the eye is where his own shoulder is:
    // what is sat in the chair is left out of that view
    L.raviSat.visible = Math.abs(this.camYaw) < 1.2;

    // ---- The flap, Sanjay, and the throw
    // (pushed up and out over his head: in, it would hide his face from the chair)
    D.flap.rotation.x = track([[0, 0], [0.45, -1.35], [2.3, -1.35], [2.6, -0.3], [2.75, 0]], t);
    if (this.peekHolder) this.peekHolder.visible = t < 2.5;
    const k = this.knife!;
    const rest = this.knifeRest(Level6Scene.tmpC);
    if (t >= 1.35 && !this.knifeFlown) {
      const u = clamp01((t - 1.35) / 0.55);
      k.visible = true;
      const from = Level6Scene.tmpA.copy(D.flapAt).add(Level6Scene.tmpB.set(0, 0.02, -0.05));
      k.position.lerpVectors(from, rest, u);
      k.position.y += Math.sin(u * Math.PI) * 0.45;
      k.rotation.set(-u * Math.PI * 4, 0.3, 0);
      if (u >= 1) {
        this.knifeFlown = true;
        audio.clink();
      }
    }
    if (this.knifeFlown && this.cutStage !== 'free') {
      // In his fingers: the blade worked back and forth at the rope
      const s = Math.sin(this.cutT * 26) * this.saw;
      k.position.copy(rest);
      k.position.z += s * 0.012;
      k.rotation.set(0.15 + s * 0.12, 0, 0);
      this.saw = Math.max(0, this.saw - dt * 3.5);
    }

    // The lens goes in a little on Sanjay's face in the gap
    this.zoomTarget = this.cutStage === 'peek' && t > 0.3 && t < 1.35 ? 0.42 : 0;
    if (this.cutStage === 'peek') {
      if (t >= 2.55) {
        this.cutStage = 'mash';
        this.cutPrompt.classList.add('show');
        this.bossCarriesOn();
      }
      return;
    }

    // ---- The agent sent over to do it
    const chairEye = this.chairEye.set(L.chairAt.x, SEATED_EYE, L.chairAt.z);
    if (this.execWalking && !this.arrived) {
      if (this.walk(this.walkPts, 0.95, dt)) {
        this.arrived = true;
        this.aimT = 0;
        a.setAiming(true);
        audio.enemyShout(2);
        if (!this.dialogue.isActive) this.dialogue.play([{ speaker: 'BOSS', text: 'Goodbye, Ravi.', pitch: BOSS_PITCH }], () => {}, 2.2);
      }
      a.setHeadLook(this.walkLeg >= this.walkPts.length - 2 ? chairEye : null);
    }
    if (this.arrived) {
      this.aimT += dt;
      a.faceToward(chairEye, dt, 6);
      a.setHeadLook(chairEye);
      // The muzzle down at his head
      const d = Level6Scene.tmpA.copy(chairEye).sub(a.eyePosition(Level6Scene.tmpB));
      a.setAimPitch(Math.atan2(d.y, Math.hypot(d.x, d.z)));
    }

    // ---- F, as fast as he can
    if (this.cutStage === 'mash') {
      if (input.wasPressed('KeyF')) {
        this.cut = Math.min(1, this.cut + 1 / Level6Scene.PRESSES);
        this.saw = 1;
        audio.ropeWork(0.14);
        // The turns of the rope part one by one
        const turns = L.ropeR.children.filter((o) => (o as THREE.Mesh).geometry?.type === 'TorusGeometry');
        turns.forEach((o, i) => (o.visible = this.cut < (i + 1) / (turns.length + 0.5)));
        // And a look back at the door, now and then
        if ((this.cut >= 0.35 && this.glances === 0) || (this.cut >= 0.72 && this.glances === 1)) {
          this.glances++;
          this.glanceT = 0;
        }
      }
      this.cutBar.style.width = `${Math.round(this.cut * 100)}%`;
      if (this.cut >= 1) {
        // Through: the right hand comes off the chair, and the knife goes
        // straight to the left
        this.cutStage = 'free';
        this.freeT = 0;
        this.cutPrompt.classList.remove('show');
        audio.ropeFree();
        L.ropeR.visible = false;
        L.tiedR.visible = false;
        k.visible = false;
        this.freeHand(1);
      }
    }
    if (this.glanceT >= 0) {
      this.glanceT += dt;
      if (this.glanceT > 0.85) this.glanceT = -1;
    }

    if (this.cutStage === 'free') {
      const was = this.freeT;
      this.freeT += dt;
      if (was < 0.35 && this.freeT >= 0.35) {
        audio.ropeFree();
        L.ropeL.visible = false;
        L.tiedL.visible = false;
        this.freeHand(-1);
      }
      this.updateHandsInCut(dt);
      // Free just before it happens: the moment the rifle is on him, and
      // his hands are up, he goes
      if (this.freeT > 0.85 && this.arrived && this.aimT > 0.35) {
        L.raviSat.visible = false;
        this.dialogue.close();
        this.phase = 'untie';
        this.next('windup');
      }
    }
  }

  /**
   * The boss doesn't stop talking while it happens — the order given with
   * his head turned to the agent on his left, and then more of it, to Ravi,
   * while the man comes round the desk. Lines that move on by themselves:
   * the player's hands are busy.
   */
  private bossCarriesOn(): void {
    const boss = (text: string) => ({ speaker: 'BOSS', text, pitch: BOSS_PITCH });
    this.dialogue.play([boss('Of course, you will not be around to see any of it.')], () => {
      this.bossTurn = 1;
      this.dialogue.play([boss('Take care of him.')], () => {
        this.bossTurn = 0;
        this.startExecutioner();
        this.dialogue.play(
          [
            boss('Nothing personal, Ravi. Well. A little personal.'),
            boss('You were the best I had. Shame about the loyalty.'),
            boss('Not on the rug. That rug cost more than your house.')
          ],
          () => {},
          1.5
        );
      }, 1.2);
    }, 1.4);
  }

  /** Round the end of the desk to stand over him, rifle up off the rest. */
  private startExecutioner(): void {
    const L = this.level;
    const a = this.agents[0];
    a.setRestCarry(false);
    const c = L.chairAt;
    this.walkPts = [
      a.position.clone(),
      new THREE.Vector3(L.desk.halfW + 0.5, 0, L.desk.frontZ + 0.15),
      new THREE.Vector3(0.55, 0, c.z - 1.25),
      new THREE.Vector3(c.x + 0.08, 0, c.z - 0.86)
    ];
    this.walkLeg = 0;
    this.execWalking = true;
  }

  /** Where he looks while it happens: the hand and the room, round at the door now and then, and at the man come to do it. */
  private cutLook(): [number, number, number] {
    const eye = this.player.eyePosition(Level6Scene.tmpA);
    eye.y = SEATED_EYE + this.lift;
    const look = (p: THREE.Vector3): [number, number] => {
      const d = Level6Scene.tmpB.copy(p).sub(eye);
      return [Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))];
    };
    const D = this.level.exitDoor!;
    const t = this.cutT;
    if (this.cutStage === 'peek') {
      if (t < 0.25) return [0, -0.02, 3];
      if (t < 1.4) {
        const [y, p] = look(D.flapAt);
        return [y, p + 0.04, 4.5];
      }
      if (t < 2.35) {
        const [y, p] = look(this.knife!.visible ? this.knife!.position : this.knifeRest(Level6Scene.tmpC));
        return [y * 0.85 - 0.15, p, 4];
      }
    }
    if (this.glanceT >= 0) {
      const [y, p] = look(D.flapAt);
      return [y, p + 0.1, 6];
    }
    // The knife at the bottom of the frame, the desk and the boss over it;
    // the man coming for him, once he's close
    let yaw = -0.3;
    let pitch = -0.46;
    if (this.execWalking) {
      const [ay] = look(this.agents[0].eyePosition(Level6Scene.tmpC));
      const near = clamp01(1.6 - this.agents[0].position.distanceTo(this.level.chairAt));
      yaw += (THREE.MathUtils.clamp(ay, -0.8, 0.8) - yaw) * 0.6 * near;
      pitch += 0.12 * near;
      // Stood over him with the rifle on him: eyes up to the muzzle
      if (this.arrived && this.cutStage === 'mash') pitch += (-0.12 - pitch) * smooth(this.aimT / 0.8);
    }
    return [yaw, pitch, 3];
  }

  /** Seconds since each hand came free, or -1 while it is still tied. */
  private freeR = -1;
  private freeL = -1;

  private freeHand(side: number): void {
    if (side > 0) this.freeR = 0;
    else this.freeL = 0;
  }

  /** Where each freed hand is held up in front of him, flexing, until the punch. */
  private restHand(side: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(side * 0.19, -0.2, -0.46);
  }

  /** The hand at rest, turned in a little: knuckles up, fingers forward. */
  private restTurn(side: number): THREE.Quaternion {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, side * 0.35, side * 0.12));
  }

  /**
   * His hands in the cutscene: each lifts off the arm of the chair where it
   * was tied as it comes free, up into view, and flexes the blood back into
   * it; then the right one is thrown.
   */
  private updateHandsInCut(dt: number): void {
    const H = this.hands;
    const cam = this.player.camera;
    const punching = this.step === 'windup' || this.step === 'strike' || this.afterT >= 0;
    for (const side of [1, -1] as const) {
      const hand = side > 0 ? H.right : H.left;
      let ft = side > 0 ? this.freeR : this.freeL;
      // Once the punch is under way both hands are the punch's business
      if (ft < 0 || punching) continue;
      ft += dt;
      if (side > 0) this.freeR = ft;
      else this.freeL = ft;
      hand.visible = true;
      const up = smooth(ft / 0.75);
      // Where it lay: on the end of the chair arm, fingers hanging over it.
      // Taken into camera space afresh each frame — the head is turning.
      const c = this.level.chairAt;
      const lay = cam.worldToLocal(Level6Scene.tmpA.set(c.x + side * 0.25, 0.705, c.z - 0.21));
      const layTurn = Level6Scene.tmpQ.setFromEuler(new THREE.Euler(-0.35, 0, 0)).premultiply(cam.quaternion.clone().invert());
      hand.root.position.lerpVectors(lay, this.restHand(side), up);
      hand.root.quaternion.slerpQuaternions(layTurn, this.restTurn(side), up);
      // Hanging limp off the end of the chair arm, then a straight wrist
      hand.straight = up;
      // Slack as it comes off the chair, then open, shut, open, shut: getting
      // the feeling back, ending half closed
      hand.curl = ft < 0.5 ? 0.6 - 0.5 * smooth(ft / 0.5) : ft < 2.22 ? 0.5 - 0.42 * Math.cos((ft - 0.5) * 8.5) : 0.7;
    }

    if (!punching) return;
    // The punch: the right hand winds back and goes into his face, the
    // shoulder going in behind it
    const r = H.right;
    const l = H.left;
    const restL = this.restHand(-1);
    r.straight = 1;
    l.straight = 1;
    if (this.afterT < 0) {
      r.visible = true;
      l.root.position.copy(restL);
      const head = this.agents[0].headWorld(Level6Scene.tmpA);
      const target = cam.worldToLocal(head.clone());
      // Stop at the face, not inside it
      target.addScaledVector(target.clone().normalize(), -0.12);
      const back = new THREE.Vector3(0.25, -0.32, -0.3);
      const dir = target.clone().sub(back).normalize();
      const aim = Level6Scene.tmpQ.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
      r.curl = 1;
      const drawn = new THREE.Vector3(0.03, -0.02, 0.06);
      const thrown = new THREE.Vector3(-0.04, 0.03, -0.1);
      if (this.step === 'windup') {
        const k = smooth(this.stepT / WINDUP);
        r.root.position.lerpVectors(this.restHand(1), back, k);
        r.root.quaternion.slerpQuaternions(this.restTurn(1), aim, k);
        this.punchLean.copy(drawn).multiplyScalar(k);
      } else {
        const k = clamp01(this.stepT / 0.1);
        r.root.position.lerpVectors(back, target, k * k);
        r.root.quaternion.copy(aim);
        this.punchLean.lerpVectors(drawn, thrown, k * k);
        this.punchAt.copy(r.root.position);
      }
      return;
    }
    // Drawn back and down out of shot, both hands, as the gun comes up
    const k = smooth((this.afterT - 0.1) / 0.45);
    r.root.position.lerpVectors(this.punchAt, new THREE.Vector3(0.3, -0.75, -0.25), k);
    l.root.position.lerpVectors(restL, new THREE.Vector3(-0.3, -0.75, -0.25), k);
    this.punchLean.multiplyScalar(1 - k);
    if (this.afterT > 0.6) {
      r.visible = false;
      l.visible = false;
    }
  }

  /** How far his right shoulder has gone into the punch, in his body's frame. */
  private punchLean = new THREE.Vector3();

  /**
   * Hang his arms from his shoulders. Those are on his body, not his head:
   * sat in the chair it faces the desk, and it turns only part of the way
   * the head does — so looking down at one wrist, that shoulder is there
   * beside the camera, and the arm runs from it as it should.
   */
  private updateArms(): void {
    const H = this.hands;
    if (!H.right.visible && !H.left.visible) return;
    const cam = this.player.camera;
    const bodyYaw = this.camYaw * 0.6;
    const at = (side: number, out: THREE.Vector3): THREE.Vector3 => {
      out.set(side * 0.2, -0.3, 0.03);
      if (side > 0) out.add(this.punchLean);
      out.applyAxisAngle(Level6Scene.UP, bodyYaw).add(cam.position);
      return cam.worldToLocal(out);
    };
    H.update(at(1, Level6Scene.shoulderR), at(-1, Level6Scene.shoulderL));
  }
  private static UP = new THREE.Vector3(0, 1, 0);
  private static shoulderR = new THREE.Vector3();
  private static shoulderL = new THREE.Vector3();

  /** Where the camera looks for the punch: his face. */
  private untieLook(): [number, number] {
    const a = this.agents[0];
    const eye = this.player.eyePosition(Level6Scene.tmpA);
    eye.y = SEATED_EYE + this.lift;
    const look = (p: THREE.Vector3): [number, number] => {
      const d = p.clone().sub(eye);
      return [Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))];
    };
    const [y, p] = look(a.headWorld(new THREE.Vector3()));
    return [y, p - 0.05];
  }

  /**
   * The right hand arrives. He goes over backwards, dead, his AK is Ravi's,
   * the other agent finds his rifle, and the boss goes for the floor.
   */
  private landPunch(): void {
    const { audio } = this.ctx;
    const a = this.agents[0];
    this.afterT = 0;
    this.next('after');
    audio.punchHit();
    const head = a.headWorld(new THREE.Vector3());
    const dir = head.clone().sub(this.player.camera.position).setY(0).normalize();
    dir.y = 0.35;
    dir.normalize();
    // Everything but Ravi drops to a crawl: the man going over, the boss
    // going for the floor, the other one bringing his rifle up
    this.timeScale = 0.16;
    this.slowRamp = false;
    this.tossGun(a, dir);
    this.killEnemy(a, head, dir, true, true, 'head', 1.25);
    // A spray off the blow, not a gunshot's worth
    this.particles.bloodSpray(head, dir, false, 0.02);
    this.duckT = 0;
    // The other one brings his rifle up off the rest
    const b = this.agents[1];
    b.faceToward(this.player.position, 1, 10);
    b.setAiming(true);
    audio.enemyShout(3);
  }

  // ------------------------------------------------------------ the AK in the air

  /**
   * As the punch lands his AK leaves his hands, tossed up turning over — so
   * that, in the slow motion, it peaks just in front of Ravi's face as he
   * comes up out of the chair. A copy of the very gun he held, on a body of
   * its own that only meets the room (not the man falling under it).
   */
  private tossGun(a: Enemy, dir: THREE.Vector3): void {
    const src = (a as unknown as { rifle: THREE.Object3D }).rifle;
    src.updateWorldMatrix(true, true);
    const gun = src.clone(true);
    // Its bounds in its own frame, for the body
    gun.position.set(0, 0, 0);
    gun.quaternion.identity();
    gun.scale.setScalar(1);
    gun.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(gun);
    const half = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const mid = bb.getCenter(new THREE.Vector3());
    half.x = Math.max(half.x, 0.03);
    half.y = Math.max(half.y, 0.05);
    half.z = Math.max(half.z, 0.2);
    // Out of his hands in front of his chest, across him, the muzzle up
    // over his left shoulder — whatever it was doing a moment ago (slung)
    const head = a.headWorld(new THREE.Vector3());
    const toRavi = Level6Scene.tmpA.set(-dir.x, 0, -dir.z).normalize();
    const start = head.clone().addScaledVector(toRavi, 0.1);
    start.y -= 0.55;
    const across = new THREE.Vector3(-toRavi.z, 0, toRavi.x);
    const barrel = across.multiplyScalar(Math.cos(0.5)).add(new THREE.Vector3(0, Math.sin(0.5), 0));
    gun.position.copy(start);
    this.scene.add(gun);
    // lookAt points +Z at the target; the barrel runs down −Z
    gun.lookAt(start.clone().sub(barrel));
    gun.visible = true;
    gun.traverse((o) => (o.visible = true));
    a.hideWeapon();

    // Up to a peak an arm's length and a bit in front of where his eyes
    // will be, above them — far enough off to see the whole gun turn over
    const L = this.level;
    const eye = new THREE.Vector3(L.chairAt.x, SEATED_EYE + 0.45, L.chairAt.z - STAND_UP);
    const fwd = Level6Scene.tmpB.copy(start).sub(eye).setY(0).normalize();
    const apex = eye.clone().addScaledVector(fwd, 1.05);
    apex.y += 0.3;
    const g = Math.abs(this.world.gravity.y);
    const rise = Math.max(0.3, apex.y - start.y);
    const vy = Math.sqrt(2 * g * rise);
    const T = vy / g;
    const body = new CANNON.Body({
      mass: 3.5,
      position: new CANNON.Vec3(start.x, start.y, start.z),
      linearDamping: 0,
      angularDamping: 0.05,
      // Meets the room, not the ragdoll going over under it
      collisionFilterGroup: 4,
      collisionFilterMask: 1
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)), new CANNON.Vec3(mid.x, mid.y, mid.z));
    body.quaternion.set(gun.quaternion.x, gun.quaternion.y, gun.quaternion.z, gun.quaternion.w);
    body.velocity.set((apex.x - start.x) / T, vy, (apex.z - start.z) / T);
    // End over end about its own width, with a little roll
    const side = Level6Scene.tmpC.set(fwd.z, 0, -fwd.x);
    body.angularVelocity.set(side.x * 7 + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, side.z * 7 + (Math.random() - 0.5) * 2);
    body.allowSleep = true;
    this.world.addBody(body);
    this.gunProp = gun;
    this.gunBody = body;
    this.gunState = 'air';
    this.gunAirT = 0;
  }

  private syncGun(): void {
    const b = this.gunBody;
    const g = this.gunProp;
    if (!b || !g) return;
    g.position.set(b.position.x, b.position.y, b.position.z);
    g.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
  }

  /**
   * The catch, the miss, and the pick-up. In the air: the F prompt flashes
   * while it is within reach of his face, and F takes it out of the air —
   * the AK is his and up at his shoulder, the fight is on, and the world
   * comes back up to speed over a second and a half. Not caught by the time
   * it is down past his waist, it clatters onto the carpet and the fight
   * starts anyway, with the pistol: walk over and F picks it up.
   */
  private updateGun(dt: number): void {
    const { input } = this.ctx;
    const b = this.gunBody;
    if (this.gunState === 'air' && b) {
      this.gunAirT += dt;
      const eye = this.player.eyePosition(Level6Scene.tmpA);
      eye.y = SEATED_EYE + this.lift;
      const near = eye.distanceTo(Level6Scene.tmpB.set(b.position.x, b.position.y, b.position.z)) < 1.5;
      const canGrab = near && this.afterT > 0.2 && this.player.alive;
      this.grabPrompt.classList.toggle('show', canGrab);
      if (canGrab && input.wasPressed('KeyF')) {
        this.catchGun();
        return;
      }
      // Gone past him, below his waist: missed
      if (b.velocity.y < 0 && b.position.y < 0.8) {
        this.gunState = 'floor';
        this.grabPrompt.classList.remove('show');
        this.slowRamp = true;
        this.startFight();
      }
      return;
    }
    if (this.gunState === 'floor' && b) {
      const p = this.player.position;
      const close = this.playable && Math.hypot(b.position.x - p.x, b.position.z - p.z) < 1.6;
      this.hud.setPrompt(close ? '[ F ] PICK UP THE AK' : null);
      if (close && input.wasPressed('KeyF')) {
        this.hud.setPrompt(null);
        this.takeGun();
        this.arsenal.equip('rifle', 1);
        this.ctx.audio.boltBack();
      }
    }
  }

  /** The view drawn down off the ceiling onto the last agent's chest, quickly, on top of the mouse. */
  private easeAimOntoAgent(dt: number): void {
    this.settleAim -= dt;
    const b = this.agents[1];
    if (!b.alive) {
      this.settleAim = 0;
      return;
    }
    const eye = this.player.eyePosition(Level6Scene.tmpA);
    const d = Level6Scene.tmpB.copy(b.position).setY(b.position.y + 1.3).sub(eye);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    let dy = yaw - this.player.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const k = 1 - Math.exp(-dt * 12);
    this.player.yaw += dy * k;
    this.player.pitch += (pitch - this.player.pitch) * k;
  }

  /** Out of the air: his now, straight up into his shoulder. */
  private catchGun(): void {
    const { audio } = this.ctx;
    this.grabPrompt.classList.remove('show');
    this.takeGun();
    this.arsenal.equip('rifle', 0.85);
    audio.magIn();
    audio.boltBack();
    // Cut the slow fall of his hands short: they are on the gun now
    this.afterT = Math.max(this.afterT, 0.6);
    this.slowRamp = true;
    this.startFight();
  }

  private takeGun(): void {
    if (this.gunBody) this.world.removeBody(this.gunBody);
    if (this.gunProp) this.scene.remove(this.gunProp);
    this.gunBody = null;
    this.gunProp = null;
    this.gunState = 'taken';
    this.arsenal.give('rifle');
  }

  // ----------------------------------------------------------- the boss goes

  /**
   * He goes off the chair and down behind the desk, and he is gone: the
   * chair is shoved aside, the vent cover comes off, and something heavy
   * scrambles away inside the wall. None of it where Ravi can see.
   */
  private updateDuck(dt: number): void {
    const L = this.level;
    const b = this.boss;
    const { audio } = this.ctx;
    const was = this.duckT;
    this.duckT += dt;
    const t = this.duckT;
    if (was < 0.12 && t >= 0.12) audio.chairScrape();
    const k = smooth((t - 0.12) / 0.38);
    b.root.position.set(L.bossAt.x, -0.72 * k, L.bossAt.z - 0.22 * k);
    b.pose = { shift: new THREE.Vector3(0, 0, -0.1), head: new THREE.Euler(0.3 * k, 0, 0), lean: 0.4 * k };
    if (t > 0.6) {
      b.root.visible = false;
      this.boss.root.position.set(0, -20, 0);
    }
    if (was < 1.25 && t >= 1.25) this.shoveChair();
    if (was < 1.45 && t >= 1.45) this.openVent(true);
  }

  private shoveChair(): void {
    const L = this.level;
    const s = L.bossChairShoved;
    L.bossChair.position.copy(s.pos);
    L.bossChair.rotation.y = s.yaw;
    L.bossChairCollider.box.setFromCenterAndSize(
      new THREE.Vector3(s.pos.x, 0.5, s.pos.z),
      new THREE.Vector3(0.66, 1.0, 0.66)
    );
  }

  private openVent(sound: boolean): void {
    const L = this.level;
    L.ventCover.position.copy(L.ventCoverOff.pos);
    L.ventCover.rotation.copy(L.ventCoverOff.rot);
    if (sound) this.ctx.audio.ventRattle(this.player.position.distanceTo(L.ventMouth));
  }

  // ------------------------------------------------------------------ fight

  /** The cutscene ends on his feet with the dead man's AK: one agent left. */
  private startFight(): void {
    this.phase = 'fight';
    this.afterT = -1;
    this.lift = 0;
    this.player.cinematic = false;
    // The cutscene's bare hands are done with: the gun's own take over
    this.hands.right.visible = false;
    this.hands.left.visible = false;
    this.player.position.set(this.level.chairAt.x, 0, this.level.chairAt.z - STAND_UP);
    this.player.yaw = this.camYaw;
    this.player.pitch = this.camPitch;
    this.letterbox.classList.add('open');
    this.hud.show();
    // Missed the AK: he fights with the pistol until he picks it up
    if (!this.arsenal.owns('rifle')) this.arsenal.equip('pistol', 1);
    // Eyes were up on the gun: bring them down onto the man who is left
    if (this.gunState !== 'none') this.settleAim = 0.45;
    this.hud.setAmmo(...this.arsenal.ammoReadout());
    this.setObjective('KILL THE AGENT');
    this.ctx.input.requestPointerLock();
    // A breath before he opens up
    this.aiDelay = 0.65;
  }

  private wakeAgent(): void {
    const b = this.agents[1];
    if (!b.alive || this.agentAI) return;
    // The fight's carry is the AI's business from here on
    b.setRestCarry(false);
    this.agentAI = new EnemyAI(b, {
      player: this.player,
      waypoints: this.level.waypoints,
      occluders: this.level.occluders,
      colliders: this.level.colliders,
      bus: this.ctx.bus,
      audio: this.ctx.audio,
      enemyFire: (e) => this.enemyFire(e)
    });
    this.ctx.bus.emit(Events.Sound, { position: this.player.position.clone(), radius: 30, kind: 'gunshot' });
  }

  /**
   * Who the drop kick would land on right now, if anyone. Only the agents are
   * ever candidates: the boss leaves this room through the vent and nothing
   * else, so a boot must not be able to take that off him.
   */
  private kickTarget(): Enemy | null {
    if (!this.playable) return null;
    return this.kickTargetFrom(this.agents);
  }

  /** The trigger and R: whichever gun is in hand, while he is in control and his hands are free. */
  private updateShooting(dt: number, busy: boolean): void {
    const { input } = this.ctx;
    const canFire = this.player.alive && !this.over && input.pointerLocked && !busy;
    this.arsenal.updateFire(dt, input, canFire, (rounds, mag, reloading) => this.hud.setAmmo(rounds, mag, reloading));
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart?: string,
    impulseScale = 1,
    /** A boot rather than a bullet: no hole, and no blood thrown. */
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    if (!enemy.alive || enemy.boss) return;
    if (enemy === this.agents[0]) {
      // Punched, not shot: no hole. His rifle leaves his hands as he goes
      // (tossGun) — Ravi's if he can catch it, kept to the end of the game
      enemy.die(point, dir, this.world, 'head', 0.85 * impulseScale, { wound: false, keepWeapon: true });
      return;
    }
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', impulseScale, opts);
    this.agentAI?.dispose();
    this.ctx.bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: byPlayer ? 'RAVI' : 'FRIENDLY FIRE' });
    if (this.phase === 'fight') {
      this.phase = 'search';
      this.searchT = 0;
      this.setObjective('CHECK BEHIND THE DESK');
    }
  }

  /** Round the back of the desk: the chair shoved aside, and the vent open. */
  private updateSearch(dt: number): void {
    if (this.phase === 'search') {
      const p = this.player.position;
      if (this.level.behindDesk.containsPoint(new THREE.Vector3(p.x, p.y + 0.9, p.z))) {
        this.phase = 'done';
        this.searchT = 0;
        this.setObjective('THE BOSS IS GONE — HE TOOK THE DRIVE THROUGH THE VENT');
      }
    } else if (this.phase === 'done') {
      const was = this.searchT;
      this.searchT += dt;
      if (was < 3.5 && this.searchT >= 3.5 && this.exitT < 0) this.setObjective('GO AFTER HIM — OUT THROUGH THE DOOR');
      this.updateExit(dt);
    }
  }

  /**
   * Out of the office. Up to the door, E, and it swings out onto a haze —
   * nothing of the floor beyond, not yet. He steps through into it, and
   * level seven comes up out of the same colour with him just outside this
   * door, still facing the way he walked.
   */
  private updateExit(dt: number): void {
    const D = this.level.exitDoor;
    if (!D) return;
    const p = this.player.position;
    if (this.exitT < 0) {
      // In reach: in front of the doorway, close, and more or less facing it
      const inX = p.x > D.x0 - 0.35 && p.x < D.x1 + 0.35;
      const near = inX && p.z > D.inside.z - 1.25 && this.player.alive;
      const fwdZ = -Math.cos(this.player.yaw);
      const can = near && fwdZ > 0.35 && this.searchT > 0.6 && !this.inTakedown && !this.drink.engaged && !this.dropKick.engaged;
      this.doorPrompt.classList.toggle('show', can);
      if (can && this.ctx.input.wasPressed('KeyE')) this.startExit();
      return;
    }
    const was = this.exitT;
    this.exitT += dt;
    const t = this.exitT;
    const pl = this.player;
    // Square up to the door: in front of it, facing straight out
    const to = new THREE.Vector3((D.x0 + D.x1) / 2, 0, D.inside.z - 0.62);
    const a = smooth(Math.min(1, t / 0.6));
    pl.position.lerpVectors(this.exitFrom, to, a);
    let dyaw = Math.PI - this.exitYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    pl.yaw = this.exitYaw + dyaw * a;
    pl.pitch = this.exitPitch * (1 - a);
    // The latch, then the leaf swinging away out of the room
    if (was < 0.35 && t >= 0.35) this.ctx.audio.doorOpen();
    const swing = t < 0.45 ? 0 : 1 - Math.pow(1 - Math.min(1, (t - 0.45) / 1.35), 3);
    D.pivot.rotation.y = swing * Math.PI / 2 * 0.97;
    if (this.beyond) {
      this.beyond.visible = t > 0.4;
      this.driftBeyond(t, swing);
    }
    if (swing > 0.6) D.collider.box.makeEmpty();
    // Through it, into the haze
    if (t > 1.9) {
      const w = smooth(Math.min(1, (t - 1.9) / 1.5));
      pl.position.z = to.z + (D.outerZ + 0.55 - to.z) * w;
      pl.position.y = Math.abs(Math.sin((t - 1.9) * 5.2)) * 0.025 * (1 - w);
    }
    this.hazeEl.style.opacity = String(Math.max(0, Math.min(1, (t - 2.35) / 1.0)));
    if (t >= 3.5 && !this.handedOff) {
      this.handedOff = true;
      this.ctx.bus.emit(Events.Level6Complete);
    }
  }

  private startExit(): void {
    this.exitT = 0;
    this.doorPrompt.classList.remove('show');
    this.setObjective('');
    this.exitFrom.copy(this.player.position);
    this.exitYaw = this.player.yaw;
    this.exitPitch = this.player.pitch;
    this.player.cinematic = true;
    this.player.aiming = false;
    this.ctx.input.exitPointerLock();
    this.buildBeyond();
  }

  /**
   * The other side of the door: a pale, close haze, banks of it drifting
   * across the opening, and the light of it laid on the office floor as the
   * leaf swings. Nothing lit, nothing solid: none of it takes a light, so
   * none of it costs a shader compile.
   */
  private buildBeyond(): void {
    const D = this.level.exitDoor!;
    const g = new THREE.Group();
    const haze = new THREE.Color(BOSS_DOOR_HAZE);
    const cx = (D.x0 + D.x1) / 2;
    // A shell of the colour all round, so there is no black behind the clouds
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(6, 4, 5),
      new THREE.MeshBasicMaterial({ color: haze.clone().multiplyScalar(0.74), side: THREE.BackSide, fog: false })
    );
    shell.position.set(cx, 1.6, D.outerZ + 2.55);
    g.add(shell);
    // Cloud banks: soft blobs on a canvas, a few layers deep, drifting
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const c2 = cv.getContext('2d')!;
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) {
      const x = 40 + rnd() * 176;
      const y = 50 + rnd() * 156;
      const r = 18 + rnd() * 50;
      const gr = c2.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(255,255,255,${0.3 + rnd() * 0.35})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      c2.fillStyle = gr;
      c2.fillRect(0, 0, 256, 256);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const tints = [0xffffff, 0xaab0b6, 0xf4f5f6, 0x9aa1a8, 0xffffff, 0xc4c9cd, 0xe9ebec, 0x8d949b];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6 + i * 0.25, 2.4 + i * 0.2),
        new THREE.MeshBasicMaterial({ map: tex, color: tints[i], transparent: true, opacity: 0.85, depthWrite: false, fog: false })
      );
      m.rotation.y = Math.PI; // facing back into the room
      m.position.set(cx + (i % 2 ? 0.5 : -0.5), 0.9 + (i % 3) * 0.25, D.outerZ + 0.3 + i * 0.36);
      m.rotation.z = i * 1.3;
      m.userData.drift = [(i % 2 ? -1 : 1) * (0.1 + i * 0.015), i * 1.7, m.position.x, i * 1.3];
      m.renderOrder = 10 - i;
      g.add(m);
    }
    // The light of it, spilling in across the floor
    const sc = document.createElement('canvas');
    sc.width = 64;
    sc.height = 128;
    const s2 = sc.getContext('2d')!;
    const sg = s2.createLinearGradient(0, 0, 0, 128);
    sg.addColorStop(0, 'rgba(255,255,255,0.55)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    s2.fillStyle = sg;
    s2.fillRect(0, 0, 64, 128);
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(D.x1 - D.x0 + 0.2, 1.9),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), color: haze, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    spill.rotation.x = -Math.PI / 2;
    spill.rotation.z = Math.PI;
    spill.position.set(cx, 0.006, D.inside.z - 0.95 + 0.05);
    spill.userData.spill = true;
    g.add(spill);
    g.visible = false;
    this.scene.add(g);
    this.beyond = g;
  }

  private driftBeyond(t: number, swing: number): void {
    for (const o of this.beyond!.children) {
      const d = o.userData.drift as number[] | undefined;
      if (d) {
        o.position.x = d[2] + Math.sin(t * 0.6 + d[1]) * 0.3 + d[0] * t;
        o.rotation.z = d[3] + t * d[0] * 0.6;
      } else if (o.userData.spill) {
        ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.32 * swing;
      }
    }
  }

  /** A restart after dying in the fight: straight back into it. */
  private skipToFight(): void {
    const L = this.level;
    L.ropeR.visible = false;
    L.ropeL.visible = false;
    L.tiedR.visible = false;
    L.tiedL.visible = false;
    L.raviSat.visible = false;
    this.shoveChair();
    this.openVent(false);
    const a = this.agents[0];
    a.setRestCarry(false, true);
    a.slingWeapon(true);
    a.position.copy(this.kneelSpot(-1));
    this.agents[1].setAiming(true);
    a.root.updateMatrixWorld(true);
    const head = a.eyePosition(new THREE.Vector3());
    this.killEnemy(a, head, new THREE.Vector3(-0.5, 0.3, -1).normalize(), true, true, 'head');
    // The boss stays in his chair only long enough to be photographed
    this.duckAfterPhoto = true;
    this.phase = 'fight';
    this.arsenal.give('rifle');
    this.arsenal.equip('rifle');
    this.player.cinematic = false;
    this.player.position.set(L.chairAt.x, 0, L.chairAt.z - STAND_UP);
    this.player.yaw = 0;
    this.player.pitch = -0.04;
    this.lids.top.style.height = '0';
    this.lids.bot.style.height = '0';
    this.letterbox.classList.add('open');
    this.hud.show();
    this.setObjective('KILL THE AGENT');
    this.aiDelay = 0.9;
  }

  // ---------------------------------------------------------------- input

  private onClick(): void {
    if (this.dialogue.isActive) {
      this.dialogue.advance();
      return;
    }
    if (this.phase === 'dead') this.ctx.bus.emit(Events.RestartLevel6);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'dead') {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.ctx.bus.emit(Events.RestartLevel6);
      return;
    }
    if (this.dialogue.isActive && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) {
      e.preventDefault();
      this.dialogue.advance();
    }
  }

  // ---------------------------------------------------------------- render

  /**
   * The portrait behind him is a photograph of this room: on the first frame,
   * with him posed at his desk, a second camera takes it from across the desk
   * and the picture on the wall shows it from then on.
   */
  private takePhoto(renderer: THREE.WebGLRenderer): void {
    const L = this.level;
    const { from, to, fov, aspect } = L.photoCam;
    const cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 20);
    cam.position.copy(from);
    cam.lookAt(to);
    cam.updateMatrixWorld();
    const target = new THREE.WebGLRenderTarget(1024, 768, { type: THREE.HalfFloatType });
    // Only the picture itself is hidden for it. Hiding anything that carries
    // a light (the viewmodels, under the player's camera) would change the
    // light count for this one render and recompile everything twice.
    L.photoMesh.visible = false;
    this.scene.updateMatrixWorld(true);
    renderer.setRenderTarget(target);
    renderer.render(this.scene, cam);
    renderer.setRenderTarget(null);
    L.photoMesh.visible = true;
    L.photo.map = target.texture;
    L.photo.emissiveMap = target.texture;
    L.photo.color.setHex(0xffffff);
    // A little of its own light, or a photo in a room this dim is a black square
    L.photo.emissiveIntensity = 0.35;
    L.photo.needsUpdate = true;
    this.photoTaken = true;
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    if (!this.photoTaken) {
      this.takePhoto(renderer);
      // On a restart he is photographed and then gone
      if (this.duckAfterPhoto) this.duckT = 0.7;
    }
    if (this.needsCompile) {
      this.needsCompile = false;
      renderer.compile(this.scene, this.player.camera);
    }
    renderer.render(this.scene, this.player.camera);
  }
}
