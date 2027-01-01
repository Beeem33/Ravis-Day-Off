import { Zone } from '../environment/Zone';
import { rackSound } from '../core/ReloadSounds';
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
import type { DropKickV2 } from '../entities/DropKickV2';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { CivilianAI, type StaffAct, type StaffWorld } from '../entities/CivilianAI';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';
import { Caption } from '../ui/Caption';
import { Level3Life } from './Level3Life';
import { BlastDebris } from '../fx/BlastDebris';
import { wallSlab } from '../environment/BreachProps';
import type { Lamp } from '../fx/LightBudget';
import { PrologueScene } from './PrologueScene';
import { archiveBox, clawHammer, hardDrive } from '../environment/WorkstationProps';
import { QtePrompt } from '../ui/QtePrompt';
import { Controls, keyName } from '../core/Controls';
import { HAND_SHUT, WorldHandsViewmodel } from '../entities/WorldHandsViewmodel';

/** How close to the office door he has to get to knock on it. */
const KNOCK_X = -18.3;

// ---- At the door, in seconds from the knock
const RAPS = [0.62, 0.88, 1.11];
const T_SLOT = 2.6; // the plate's run back
const T_KNOWN = 4.15; // he sees who it is
const T_SHUT = 5.0; // and shuts it again
const T_CHAIN = 5.45;
const T_BOLTS = [6.05, 6.42];
const T_KEY = 6.9;
const T_OPEN = 7.4;
const T_IN = 8.35; // Ravi's past him and in
const T_INSIDE = 10.15;
const T_CLOSE = 9.9; // it's pushed to behind him
const T_ROUND = 10.35; // and Dev comes round in front of him

/** Where he stands to knock, and how near he leans in to the slot. */
const AT_DOOR = new THREE.Vector3(-16.66, 0, 0.04);
const AT_SLOT = new THREE.Vector3(-16.56, 0, 0);
/** Where Dev is for it: his eyes to the slot; on the handle; out of the way; and round to talk. */
const DEV_SLOT = new THREE.Vector3(-15.765, 0, 0);
const DEV_DOOR = new THREE.Vector3(-15.1, 0, -0.66);
const DEV_ASIDE = new THREE.Vector3(-14.75, 0, -0.98);

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
/** Up over a..b, and back down over c..d. */
const band = (x: number, a: number, b: number, c: number, d: number): number => smooth((x - a) / (b - a)) * (1 - smooth((x - c) / (d - c)));
/** Straight lines between [time, value] points. */
const keyed = (pts: readonly (readonly [number, number])[], x: number): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [b, w] = pts[i];
    if (x <= b) {
      const [a, v] = pts[i - 1];
      return v + (w - v) * smooth((x - a) / (b - a));
    }
  }
  return pts[pts.length - 1][1];
};

// ---- Crash beats, in seconds from the end of the dialogue
const T_BREACH = 2.3; // its nose reaches the wall
const TRUCK_SPEED = 12; // (m/s, as it does)
const T_STOP = 3.42; // stood still, on its brakes (from the speed and the room it has)
const T_GUNNER = 3.75; // up through the hatch he comes
const T_FIRE = 5.15; // and opens up
const T_DOORS = 6.1; // the side door swings and the team piles out
const T_HANDOVER = 7.1; // control returns
/**
 * The raid stops executing people once this many are left standing. The
 * point of the level is that Ravi walks in on it, not that he arrives to an
 * empty floor — and the survivors are who he is left looking at afterwards.
 */
const STAFF_FLOOR = 4;

/**
 * Level3Scene — the sister office. The player walks a long corridor to a
 * steel door and knocks. A slot opens, a pair of eyes, it shuts; bolts; and
 * he's let in to a floor that's heard what's coming: everyone hiding, or
 * getting rid of the evidence. Dev tells him why, and then a Bureau truck
 * comes through the north wall.
 *
 * Dying goes back to the truck, not the corridor (savePoint).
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
  private dropKick!: DropKickV2;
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

  private phase: 'walk' | 'enter' | 'talk' | 'crash' | 'play' | 'dead' = 'walk';
  /** Seconds since he knocked. */
  private doorT = 0;
  private knockFrom = { at: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private knocker!: WorldHandsViewmodel;
  private prompt!: QtePrompt;
  /** How far open the door is, 0..1, and how fast it's going once the wall's thrown it open. */
  private doorK = 0;
  private doorV = 0;
  private stepT = 0;
  private t = 0; // seconds since the crash sequence began
  private beats = new Set<string>();
  private remaining = 0;
  private over = false;
  private gunnerBurst = 0;
  private shake = 0;
  /** The one at the copier, in front of the wall it comes through. */
  private atCopier!: Enemy;
  private wreckage!: BlastDebris;
  private ceiling!: BlastDebris;
  /** The lamps over the breach, as bright as they were. */
  private nearLamps: { l: Lamp; k: number }[] = [];
  /** The camera's part in it: how far round he's turned to look, and how close. */
  private zoom = 0;
  private zoomWant = 0;
  private lookYaw = 0;
  private lookPitch = 0;

  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private letterbox!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private pooled = new Set<Enemy>();
  /** True once the bumper has gone through the wall. */
  private breached = false;
  private sinceBreach = 0;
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

  constructor(
    ctx: GameContext,
    /** 'floor': inside already, with the truck on its way. */
    private readonly from: 'hall' | 'floor' = 'hall'
  ) {
    super(ctx);
  }

  /** For a save, and for dying: 1 once Dev's had his say. */
  get savePoint(): number {
    return this.phase === 'walk' || this.phase === 'enter' || this.phase === 'talk' ? 0 : 1;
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
    // (after the physics has had its copy: the way through's only shut for a while)
    this.level.colliders.push(this.level.entry.collider);

    const inside = this.from === 'floor';
    this.player = new FPSPlayer(inside ? this.level.introStand : this.level.playerSpawn, inside ? this.level.introYaw : this.level.playerSpawnYaw, input, audio, bus);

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
    this.dropKick = this.makeDropKick();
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
    // Pieces of wall and ceiling, waiting to be thrown about
    const room = new THREE.Box3(new THREE.Vector3(-16, 0, this.level.breachZ + 0.14), new THREE.Vector3(13, 4.58, 8));
    this.wreckage = new BlastDebris(this.scene, room, { steel: 10, stone: 190, tile: 30, paper: 60 }, 1.35);
    this.ceiling = new BlastDebris(this.scene, room, { steel: 1, stone: 26, tile: 60, paper: 1 }, 0.5);
    const over = this.level.truckTo;
    this.nearLamps = this.lights.lamps.filter((l) => l.pos.y > 3 && Math.hypot(l.pos.x - over.x, l.pos.z - over.z) < 7.5).map((l) => ({ l, k: l.src.intensity }));
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    this.ctx.audio.deadRoom = true;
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

    // ---- Staff. They've heard. In their own clothes, like the call floor:
    // no caps, whatever shirt they came in.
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
    const staff = (at: { pos: THREE.Vector3; yaw: number }, seed: number, glasses = false, name = 'STAFF'): Enemy => {
      const e = new Enemy(at.pos, at.yaw, seed, { name, civilian: true });
      e.restyleCrew({ cap: false, glasses });
      this.addStaff(e);
      return e;
    };
    // Most of them down behind something
    this.level.hiders.forEach((s, i) => {
      const e = staff(s, i + 2, i % 3 === 1);
      if (i % 2 === 0) e.wear(PrologueScene.wornHeadset());
      this.life.hider(e, s.how, i * 0.43 + 0.3, s.floor);
      this.down.add(e);
    });
    // One at a desk, wiping it
    const wiper = staff(this.level.wiper, 8, true);
    wiper.wear(PrologueScene.wornHeadset());
    wiper.setSitting(true, true);
    this.life.wiper(wiper, 2.1);
    this.level.chairs.sit(wiper, this.level.wiper.pos);
    // One on the floor with a hammer and everybody's hard drives
    const smasher = staff(this.level.smasher, 12);
    const hammer = clawHammer();
    smasher.holdProp(hammer, 0);
    this.carried.set(smasher, hammer);
    this.life.smasher(smasher);
    this.down.add(smasher);
    this.smasher = smasher;
    // One fetching files to the shredder, and one feeding it
    const runner = staff({ pos: this.level.runner.from, yaw: 0 }, 11);
    const load = Level3Scene.armful();
    runner.holdProp(load, 0);
    this.runner = { e: runner, load };
    this.life.runner(runner, this.level.runner.from, this.level.runner.to, load);
    this.atCopier = staff(this.level.copierWorker, 7);
    const sheaf = Level3Scene.sheaf();
    this.atCopier.holdProp(sheaf, 0.03, 'L');
    this.carried.set(this.atCopier, sheaf);
    this.life.shredder(this.atCopier);

    // The one on the door, a hard drive in his hand
    this.greeter = staff({ pos: inside ? this.level.greeterTalkPos : DEV_SLOT, yaw: Math.PI / 2 }, 4, true, 'DEV');
    const drive = new THREE.Group();
    const hd = hardDrive();
    hd.rotation.y = Math.PI / 2;
    hd.position.set(0.02, -0.026, 0);
    drive.add(hd);
    this.greeter.holdProp(drive, 0.03, 'L');
    this.carried.set(this.greeter, drive);
    this.life.greeter(this.greeter);

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.show();
    this.buildUI();
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.caption = new Caption(this.ctx.uiRoot);
    this.prompt = new QtePrompt(this.ui);
    this.knocker = new WorldHandsViewmodel(this.player.camera, this.scene);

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
    if (!inside) {
      this.setObjective('FIND THE REST OF THE OPERATION');
      return;
    }
    // Back to where it all went wrong
    this.life.dev = 'talk';
    this.life.arrived();
    this.player.cinematic = true;
    this.letterbox.classList.remove('open');
    this.startCrash();
  }

  private room: Zone | null = null;
  private age = 0;
  /** The office isn't drawn while it's the other side of a shut steel door (till the slot's about to go). */
  private hideRoom(dt: number): void {
    this.age += dt;
    const unseen = this.age > 0.4 && (this.phase === 'walk' || (this.phase === 'enter' && this.doorT < T_SLOT - 0.25));
    if (!this.room) {
      if (!unseen) return;
      const edge = this.level.entry.slot.x + 0.45;
      this.room = new Zone([...Zone.within(this.level.group, (b) => b.min.x > edge), ...this.staff.map((e) => e.root)]);
    }
    this.room.hide(unseen);
  }

  /** Staff who were down behind something when it came in. */
  private down = new Set<Enemy>();
  /** The one with the hammer: right between Ravi and the wall, so he stays down. */
  private smasher!: Enemy;
  /** The one fetching files, and the box of them. */
  private runner!: { e: Enemy; load: THREE.Object3D };

  /** A box of files between both hands, for the right one: that palm flat to its side, the thumb forward along it. */
  private static armful(): THREE.Group {
    const g = new THREE.Group();
    const box = archiveBox(true);
    // (the hand's own frame: +X up the thumb, −Y out of the palm)
    box.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
    box.position.set(0.02, -0.215, 0.12);
    g.add(box);
    return g;
  }

  /** A handful of paper, pinched along one edge. */
  private static sheaf(): THREE.Group {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.004, 0.297), white);
      m.position.set(0.05 + i * 0.004, -0.012 + i * 0.0045, 0.02 - i * 0.006);
      m.rotation.y = (i - 1.5) * 0.05;
      g.add(m);
    }
    return g;
  }

  private addStaff(e: Enemy): void {
    this.scene.add(e.root);
    this.staff.push(e);
    for (const p of e.parts) this.level.shootables.push(p);
  }

  exit(): void {
    this.ctx.audio.deadRoom = false;
    for (const u of this.unsubs) u();
    this.lights.dispose();
    for (const ai of this.agentAI) ai?.dispose();
    for (const ai of this.staffAI.values()) ai.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.hud.destroy();
    this.dialogue.destroy();
    this.caption.destroy();
    this.prompt.destroy();
    this.knocker.dispose();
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

  /** Up to the door: the prompt, and E. */
  private atTheDoor(): void {
    const p = this.player.position;
    const near = p.x > KNOCK_X && Math.abs(p.z) < 1.7;
    if (near && !this.prompt.showing) this.prompt.show(keyName(Controls.key('interact')), 'KNOCK');
    else if (!near && this.prompt.showing) this.prompt.hide();
    if (near && this.ctx.input.wasPressed('KeyE')) this.beginScene();
  }

  /** The knock hands it over to the script. */
  private beginScene(): void {
    this.prompt.hit();
    this.phase = 'enter';
    this.doorT = 0;
    const p = this.player;
    p.cinematic = true;
    p.aiming = false;
    this.knockFrom = { at: p.position.clone(), yaw: p.yaw, pitch: p.pitch };
    this.letterbox.classList.remove('open');
    this.setObjective('');
    this.emote.cancel();
  }

  private beatAt(key: string, now: number, at: number, fn: () => void): void {
    if (now < at || this.beats.has(key)) return;
    this.beats.add(key);
    fn();
  }

  /** His eyes round to `at`, easing. */
  private lookTo(at: THREE.Vector3, rate: number, dt: number): void {
    const p = this.player;
    const eye = p.eyePosition();
    const yaw = Math.atan2(eye.x - at.x, eye.z - at.z);
    const pitch = Math.atan2(at.y - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z));
    const k = 1 - Math.exp(-dt * rate);
    p.yaw += (THREE.MathUtils.euclideanModulo(yaw - p.yaw + Math.PI, Math.PI * 2) - Math.PI) * k;
    p.pitch += (pitch - p.pitch) * k;
  }

  /**
   * At the door: three raps, a wait, the plate run back and a pair of eyes
   * in the slot (left, right, and then at Ravi), shut again; the chain, the
   * bolts, the key; and it's hauled open, and he's waved in past Dev to a
   * room full of people who'd rather not be found.
   */
  private updateEnter(dt: number): void {
    const { audio } = this.ctx;
    const t = (this.doorT += dt);
    const p = this.player;
    const g = this.greeter;
    const L = this.level;
    const D = L.entry;
    const beat = (key: string, at: number, fn: () => void): void => this.beatAt(key, t, at, fn);

    // ---- Where he is: up to it, in to the slot, back off it as it opens, through
    const walked = smooth((t - T_IN) / (T_INSIDE - T_IN));
    const s0 = smooth(t / 0.55);
    const lean = band(t, T_SLOT + 0.15, T_SLOT + 0.9, T_SHUT + 0.1, T_SHUT + 0.9);
    p.position.lerpVectors(this.knockFrom.at, AT_DOOR, s0).lerp(AT_SLOT, lean);
    if (walked > 0) {
      p.position.lerp(L.introStand, walked);
      const going = Math.min(1, Math.min(t - T_IN, T_INSIDE - t) / 0.35);
      if (going > 0) {
        p.position.y = 0.022 * Math.abs(Math.sin((t - T_IN) * 7.2)) * going;
        if ((this.stepT -= dt) <= 0) {
          this.stepT = 0.44;
          audio.footstep(false, false);
        }
      }
    }

    // ---- What he's looking at
    const eyes = g.headWorld();
    eyes.y += 0.02;
    if (t < T_SLOT) this.lookTo(new THREE.Vector3(D.slot.x, 1.5, -0.02), 9, dt);
    else if (t < T_SHUT + 0.35) this.lookTo(new THREE.Vector3(D.slot.x + 0.15, D.slot.y, 0), 7, dt);
    else if (t < T_OPEN + 0.15) this.lookTo(new THREE.Vector3(D.slot.x, 1.34, -0.16), 2.6, dt);
    else if (t < T_IN + 0.5) this.lookTo(new THREE.Vector3(-14.6, 1.5, -0.42), 4.2, dt);
    else if (t < T_ROUND + 0.35) {
      // In, and round the room: the hammer, the far side, and everybody behind the desks
      const u = (t - T_IN) / (T_ROUND - T_IN);
      this.lookTo(u < 0.55 ? new THREE.Vector3(-10.4, 0.75, -3.2) : new THREE.Vector3(-6.5, 0.85, 1.4), u < 0.55 ? 3.4 : 2.6, dt);
    } else this.lookTo(eyes, 3.4, dt);
    this.zoomWant = 30 * band(t, T_SLOT + 0.1, T_SLOT + 0.9, T_SHUT + 0.05, T_SHUT + 0.5) + 10 * band(t, T_OPEN, T_OPEN + 0.6, T_IN - 0.1, T_IN + 0.4) + 24 * smooth((t - T_ROUND - 0.9) / 1);

    // ---- His knuckles on it
    const up = smooth(t / 0.5) * (1 - smooth((t - 1.24) / 0.45));
    this.knocker.visible = up > 0;
    if (up > 0) {
      const off = keyed([[0.45, 0.1], [RAPS[0], 0], [0.75, 0.085], [RAPS[1], 0], [0.99, 0.07], [RAPS[2], 0], [1.26, 0.1]], t);
      const on = D.knock.clone().add(new THREE.Vector3(-0.118 - off, -0.03 - off * 0.25, 0));
      const from = p.eyePosition().add(new THREE.Vector3(0.16, -0.62, -0.3));
      this.knocker.hand('l', {
        wrist: from.lerp(on, up),
        along: new THREE.Vector3(1, 0.2 + off * 2.2, 0.16).normalize(),
        palm: new THREE.Vector3(0.2, -1, 0.25).normalize(),
        shape: HAND_SHUT,
        pole: new THREE.Vector3(-0.35, -1, -0.55).normalize(),
        lean: 0.02
      });
      this.knocker.hand('r', null);
    }
    RAPS.forEach((at, i) => beat('rap' + i, at, () => audio.knockSteel([1, 0.85, 1.1][i])));

    // ---- The slot
    beat('slot', T_SLOT, () => audio.slotSlide(true));
    beat('slotshut', T_SHUT, () => audio.slotSlide(false));
    D.slide(t < T_SHUT ? smooth((t - T_SLOT) / 0.19) : 1 - smooth((t - T_SHUT) / 0.12));
    if (t < T_SHUT + 0.2) {
      // Whoever it is, he's not sure; then he is
      const known = smooth((t - T_KNOWN) / 0.18);
      g.setGaze(keyed([[2.95, 0], [3.1, -0.95], [3.45, -0.95], [3.58, 0.95], [3.88, 0.95], [4.0, 0]], t), keyed([[3.9, 0], [4.02, -0.45], [4.12, -0.45], [4.22, 0.05]], t));
      g.setMood(0.06 + 0.3 * known, 0.72 + 0.85 * known, 0, 0.7 * (1 - known));
      g.setHeadLook(p.eyePosition());
    }
    beat('known', T_KNOWN + 0.05, () => this.caption.say('DEV', 'Ravi?!', 1));

    // ---- And everything that's keeping it shut
    beat('behind', T_SHUT + 0.2, () => {
      // (out of sight behind it: round to the handle side)
      g.position.copy(DEV_DOOR);
      g.yaw = Math.PI / 2 - 0.35;
      g.root.position.copy(g.position);
      g.root.rotation.y = g.yaw;
      g.setGaze(0, 0);
      g.setConcerned();
      this.life.dev = 'door';
    });
    beat('chain', T_CHAIN, () => audio.doorChain());
    T_BOLTS.forEach((at, i) => beat('bolt' + i, at, () => audio.doorBolt()));
    D.bolts(t < T_CLOSE ? smooth((t - T_BOLTS[0]) / 0.14) : 1 - smooth((t - T_CLOSE - 0.75) / 0.1), t < T_CLOSE ? smooth((t - T_BOLTS[1]) / 0.14) : 1);
    beat('key', T_KEY, () => audio.lockTurn());

    // ---- Open
    beat('open', T_OPEN, () => audio.steelDoor(true));
    if (t >= T_OPEN && t < T_CLOSE) this.doorK = 1 - Math.pow(1 - Math.min(1, (t - T_OPEN) / 1.05), 2.4);
    if (t >= T_CLOSE) this.doorK = 1 - Math.pow(Math.min(1, (t - T_CLOSE) / 0.5), 1.8);
    if (t >= T_OPEN && t < T_CLOSE) D.collider.disabled = true;
    else if (t >= T_CLOSE) D.collider.disabled = false;
    beat('getin', T_OPEN + 0.5, () => this.caption.say('DEV', 'Get in, get in! Quick!', 1.9));
    beat('thud', T_CLOSE + 0.48, () => {
      audio.steelDoor(false);
      this.shake = Math.max(this.shake, 0.18);
    });
    beat('bolted', T_CLOSE + 0.75, () => audio.doorBolt(true));
    beat('see', T_IN - 0.1, () => this.life.arrived());

    // ---- Dev: backing off with it in his hand, then out of the way, waving him in
    if (t > T_SHUT + 0.2 && t < T_ROUND) {
      const back = smooth((t - T_OPEN - 0.12) / 0.75);
      g.position.lerpVectors(DEV_DOOR, DEV_ASIDE, back);
      g.setWalk(back > 0.02 && back < 0.98 ? 0.35 : 0);
      g.walkDir = Math.PI;
      g.faceToward(p.position, dt, 7);
      g.setHeadLook(p.eyePosition());
      D.leaf.updateWorldMatrix(true, true);
      D.handle.getWorldPosition(this.life.devReach);
      this.life.devGrip = smooth((t - T_OPEN + 0.1) / 0.3);
      if (this.doorK > 0.42) this.life.dev = 'beckon';
    }
    // ---- Round in front of Ravi
    beat('round', T_ROUND, () => {
      g.walkDir = 0;
      this.life.dev = 'walk';
      this.devWalk = 0;
      this.devSpeed = 0;
    });
    if (t >= T_ROUND && this.walkRound(dt)) this.talk();
  }

  /** Dev's way from the door round Ravi to where he talks, and how far along it he is (m). */
  private readonly devPath = new THREE.CatmullRomCurve3([DEV_ASIDE, new THREE.Vector3(-14.0, 0, -1.2), new THREE.Vector3(-13.15, 0, -0.8), new THREE.Vector3(-12.6, 0, 0.35)]);
  private devWalk = 0;
  private devSpeed = 0;

  /** True once he's there. */
  private walkRound(dt: number): boolean {
    const g = this.greeter;
    const len = this.devPath.getLength();
    const left = len - this.devWalk;
    this.devSpeed += (Math.min(1.75, 0.35 + left * 1.5) - this.devSpeed) * Math.min(1, dt * 5);
    this.devWalk = Math.min(len, this.devWalk + this.devSpeed * dt);
    const u = this.devWalk / len;
    this.devPath.getPointAt(u, g.position);
    const ahead = this.devPath.getTangentAt(u);
    g.faceToward(left > 0.55 ? g.position.clone().add(ahead) : this.player.position, dt, 8);
    g.setWalk(left > 0.02 ? this.devSpeed * 0.34 : 0);
    return left <= 0.02;
  }

  private talk(): void {
    this.phase = 'talk';
    this.life.dev = 'talk';
    this.greeter.setWalk(0);
    this.ctx.input.exitPointerLock();
    this.dialogue.play(
      [
        { speaker: 'DEV', text: 'Ravi! Thank God. We heard about the invasion, so we locked the door, and now everybody is hiding.', pitch: 0.95 },
        { speaker: 'DEV', text: 'But first we have to destroy our data. Every hard drive, every file, every call we ever recorded.', pitch: 0.95 },
        { speaker: 'DEV', text: 'If the police get hold of it, they can use it against us. So we do not leave them anything.', pitch: 0.95 },
        { speaker: 'DEV', text: 'It is nearly all gone, we only need a few more minutes... what was that sound?', pitch: 0.95 }
      ],
      () => this.startCrash()
    );
  }

  private updateTalk(dt: number): void {
    const g = this.greeter;
    g.speaking = this.dialogue.typing;
    // Ravi's eyes on him, in close
    const eye = this.player.eyePosition();
    const at = g.headWorld();
    at.y -= 0.06;
    if (at.distanceTo(eye) > 0.2) this.lookTo(at, 3.4, dt);
    this.zoomWant = 24;
    g.faceToward(this.player.position, dt, 6);
  }

  /** The corridor's door, once the wall's gone: the shock of it has it off its bolts and round against its stop. */
  private updateBurstDoor(dt: number): void {
    if (this.doorK >= 1 && Math.abs(this.doorV) < 0.01) return;
    this.doorV -= this.doorV * Math.min(1, dt * 1.1);
    this.doorK += this.doorV * dt;
    if (this.doorK > 1) {
      this.doorK = 1;
      this.doorV *= -0.1;
      if (Math.abs(this.doorV) < 0.12) this.doorV = 0;
    }
  }

  private startCrash(): void {
    this.phase = 'crash';
    this.t = 0;
    this.greeter.speaking = false;
    this.greeter.setConcerned();
    this.zoomWant = 24;
    this.lookYaw = this.player.yaw;
    this.lookPitch = this.player.pitch;
    this.ctx.audio.truckEngine(0.7);
    // Every head on the floor comes round to the north wall
    const noise = new THREE.Vector3(this.level.truckTo.x, 1.4, this.level.breachZ);
    this.life.hear(noise);
    for (const ai of this.staffAI.values()) ai.hark(noise);
    this.setTruck(0);
  }

  private beat(key: string, at: number, fn: () => void): void {
    if (this.t < at || this.beats.has(key)) return;
    this.beats.add(key);
    fn();
  }

  /** Where the truck is `t` seconds in: at a steady charge to the wall, then on its brakes to a stand. */
  private setTruck(t: number): void {
    const L = this.level;
    const rig = L.truckRig;
    const zWall = L.breachZ - L.truckNoseZ;
    const room = L.truckTo.z - zWall;
    const s = Math.min(t - T_BREACH, (2 * room) / TRUCK_SPEED);
    const z = s < 0 ? zWall + s * TRUCK_SPEED : zWall + s * TRUCK_SPEED - (TRUCK_SPEED ** 2 / (4 * room)) * s * s;
    const was = L.truck.position.z;
    L.truck.position.set(L.truckTo.x, 0, Math.max(L.truckFrom.z, z));
    for (const w of rig.wheels) w.rotation.x += (L.truck.position.z - was) / rig.wheelR;
    // Up over the bottom of the wall, down on its nose under braking, and a rock back when it stops
    const b = t - T_BREACH;
    const e = t - T_STOP;
    const hop = b > 0 && b < 0.5 ? Math.sin((b / 0.5) * Math.PI) : 0;
    const dive = b > 0 && e < 0 ? Math.min(1, b / 0.25) : e >= 0 ? Math.exp(-e * 4.2) * Math.cos(e * 11) : 0;
    L.truck.position.y = hop * 0.09;
    L.truck.rotation.x = 0.032 * dive - hop * 0.03;
    L.truck.rotation.z = hop * 0.018 * Math.sin(b * 30);
  }

  private updateCrash(dt: number): void {
    const { audio } = this.ctx;
    this.t += dt;
    const L = this.level;
    const t = this.t;
    this.watchIt(dt);

    this.beat('engine', 0.9, () => {
      audio.truckEngine(1.15);
      audio.horn(26);
    });
    // The floor feels it before anybody sees it: plaster dust shaken down off the wall
    if (t > 1.1 && !this.breached) {
      this.shake = Math.max(this.shake, ((t - 1.1) / (T_BREACH - 1.1)) * 0.4);
      if (Math.random() < dt * 24) {
        const x = L.truckTo.x + (Math.random() - 0.5) * 5;
        this.particles.concreteChips(new THREE.Vector3(x, 2.4 + Math.random() * 2, L.breachZ + 0.16), new THREE.Vector3(0, -0.4, 1).normalize(), 0xc9c3b6);
      }
      for (const n of this.nearLamps) n.l.src.intensity = n.k * (Math.random() < 0.12 ? 0.55 : 1);
    }

    // Whoever's at the copier: looks up at the wall, and backs away from it
    const cp = this.atCopier;
    if (cp.alive && !this.breached) {
      if (t > 0.75) this.beat('copier', 0.75, () => cp.setScared());
      const back = t > 0.95 ? Math.min(1, (t - 0.95) / 0.3) * 0.72 : 0;
      cp.position.z += back * dt;
      cp.walkDir = Math.PI;
      cp.setWalk(back * 0.45);
    }

    if (t <= T_STOP + 1.6) this.setTruck(t);

    // The wall goes the moment the bumper reaches it: driven off the nose, not a timer
    if (!this.breached && L.truck.position.z + L.truckNoseZ >= L.breachZ - 0.02) this.breach();
    if (this.breached) this.aftershock(dt);

    // Nobody outruns it from there
    if (this.breached && cp.alive && L.truck.position.z + L.truckNoseZ > cp.position.z - 0.3) this.runDown(cp);

    this.beat('stop', T_STOP, () => {
      // Stood on its brakes: the jolt of it
      this.shake = Math.max(this.shake, 0.75);
      audio.carCrash(9, false);
      this.particles.dust(new THREE.Vector3(L.truckTo.x, 0.05, L.truckTo.z + 2.6), 2.4, 0.5);
    });
    this.beat('settled', T_STOP + 1.6, () => {
      L.truck.position.copy(L.truckTo);
      L.truck.rotation.set(0, 0, 0);
    });
    this.beat('solid', T_STOP, () => {
      // (the lamp in its bay came with it)
      for (const l of this.lights.lamps) if (l.pos.z < L.breachZ - 5) l.pos.add(L.truckTo).sub(L.truckFrom);
      // The vehicle itself becomes solid now it has stopped
      for (const c of L.truckColliders) L.colliders.push(c);
      const size = new THREE.Vector3();
      const centre = new THREE.Vector3();
      for (const b of L.truckRig.solids) {
        b.getSize(size);
        b.getCenter(centre).add(L.truckTo);
        this.world.addBody(new CANNON.Body({
          type: CANNON.Body.STATIC,
          shape: new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)),
          position: new CANNON.Vec3(centre.x, centre.y, centre.z)
        }));
      }
      this.cutLinksThrough(L.truckColliders);
    });

    // The gunner's been down inside for the wall. Up he comes, on to the gun
    this.beat('gunner', 0, () => {
      const at = L.truckFrom.clone().setY(L.truckRig.gunnerDown);
      this.gunner = new Enemy(at, Math.PI, 3, { name: 'LMG GUNNER' });
      this.gunner.wearArmour();
      this.gunner.setTurretGunner(true);
      this.gunner.root.visible = false;
      L.truckGunYaw.rotation.y = Math.PI; // the gun faces the way it's going
      this.scene.add(this.gunner.root);
    });
    this.beat('gunnerUp', T_STOP, () => {
      this.gunner!.root.visible = true;
      for (const p of this.gunner!.parts) this.level.shootables.push(p);
      this.remaining++;
    });
    this.beat('rack', T_FIRE - 0.5, () => rackSound(audio, 'rifle'));
    if (t >= T_STOP) this.updateGunner(dt);

    // The side door swings and the team piles out — this is the handover
    this.beat('doors', T_DOORS, () => {
      audio.carDoor(true, 10);
      // They come OUT of the doorway one at a time and each walks to its own
      // spot. Dropping them all on their final marks at once had five men
      // materialise in a heap and then path to the same waypoint together.
      const mouth = L.truckTo.clone().add(L.truckDoorMouth);
      L.agentSpawns.forEach((sp, i) => {
        const e = new Enemy(mouth, sp.yaw, i + 5, { name: 'POLICE FORCE AGENT' });
        e.setAiming(true);
        this.scene.add(e.root);
        e.root.visible = i === 0;
        this.agents.push(e);
        for (const p of e.parts) this.level.shootables.push(p);
        this.remaining++;
        this.deploying.push({ e, from: mouth.clone(), to: sp.pos.clone(), t: -i * 0.45 });
      });
    });
    if (t >= T_DOORS) {
      const u = Math.min(1, (t - T_DOORS) / 0.55);
      L.truckDoor.rotation.y = -1.9 * (1 - Math.pow(1 - u, 3));
    }

    this.beat('handover', T_HANDOVER, () => this.handOver());
  }

  /** His head comes round to the noise, a step to see past the pillar, and it fills his eyes. */
  private watchIt(dt: number): void {
    const p = this.player;
    const L = this.level;
    const t = this.t;
    const s = THREE.MathUtils.smoothstep(t, 0.25, 1.75);
    const from = L.introStand;
    // (knocked back on his heels as it comes in)
    const reel = this.breached ? 0.32 * THREE.MathUtils.smoothstep(this.sinceBreach, 0.05, 0.4) : 0;
    p.position.set(from.x + 2.3 * s - reel * 0.8, from.y, from.z - 2.1 * s + reel * 0.5);
    const at = new THREE.Vector3(L.truckTo.x + 0.1, 1.35, L.breachZ + 1.6);
    if (this.breached) at.z = Math.max(at.z, L.truck.position.z + L.truckNoseZ * 0.55);
    if (t > T_GUNNER) at.y += 0.55 * THREE.MathUtils.smoothstep(t, T_GUNNER, T_GUNNER + 0.8);
    const eye = p.eyePosition();
    const yaw = Math.atan2(eye.x - at.x, eye.z - at.z);
    const pitch = Math.atan2(at.y - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z));
    const k = Math.min(1, dt * 9);
    const wantYaw = this.level.introYaw + THREE.MathUtils.euclideanModulo(yaw - this.level.introYaw + Math.PI, Math.PI * 2) * s - Math.PI * s;
    this.lookYaw += (wantYaw - this.lookYaw) * k;
    this.lookPitch += (pitch * s - this.lookPitch) * k;
    const jolt = this.breached ? Math.exp(-this.sinceBreach * 5) * Math.sin(this.sinceBreach * 16) * 0.05 : 0;
    p.yaw = this.lookYaw;
    p.pitch = this.lookPitch + jolt;
    this.zoomWant = 31 * THREE.MathUtils.smoothstep(t, 0.5, 1.7) * (1 - THREE.MathUtils.smoothstep(t, T_DOORS - 0.3, T_HANDOVER)) + 24 * (1 - THREE.MathUtils.smoothstep(t, 0, 0.5));
  }

  /** The bumper through the plaster: everything it costs, in one frame that nobody can see for the flash and the shake of it. */
  private breach(): void {
    const { audio } = this.ctx;
    const L = this.level;
    const P = this.particles;
    this.breached = true;
    this.sinceBreach = 0;
    audio.wallCollapse();
    audio.carCrash(7, true);
    audio.tyreSqueal(1.1, 8);
    this.shake = 1.25;
    L.truckRig.beams.visible = true;
    L.truckRig.scars.visible = true;
    L.breachWall.visible = false;
    if (L.breachColliderIndex >= 0) L.colliders[L.breachColliderIndex].disabled = true;
    const wallIdx = L.shootables.indexOf(L.breachWall);
    if (wallIdx >= 0) L.shootables.splice(wallIdx, 1, L.breachRemains);
    L.breachBarrier.visible = true;
    for (const c of L.breachColliders) L.colliders.push(c);

    const x = L.truckTo.x;
    const z = L.breachZ;
    const into = new THREE.Vector3(0, 0.12, 1);
    this.wreckage.burst(new THREE.Vector3(x, 1.5, z + 0.35), into, 13, 3.6);
    this.ceiling.burst(new THREE.Vector3(x, 4.2, z + 2.4), new THREE.Vector3(0.05, -0.9, 0.5), 4, 6);
    // Slabs of it, thrown in ahead of the ram
    for (let i = 0; i < 11; i++) {
      const size = 0.35 + Math.random() * 0.65;
      const m = wallSlab(size);
      const sx = (Math.random() - 0.5) * 3.2;
      const h = 0.4 + Math.random() * 2.6;
      m.position.set(x + sx, h, z + 0.35);
      const body = new CANNON.Body({ mass: 14 * size, shape: new CANNON.Box(new CANNON.Vec3(size * 0.4, size * 0.34, 0.08 + size * 0.03)), angularDamping: 0.25, allowSleep: true, sleepSpeedLimit: 0.4 });
      body.position.set(m.position.x, m.position.y, m.position.z);
      body.velocity.set(sx * 1.9 + (Math.random() - 0.5) * 2, 0.6 + Math.random() * 3.2, 5 + Math.random() * 6);
      body.angularVelocity.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 12);
      this.addDebris(m, body, 9999);
    }
    // The copier, off its castors and away
    {
      L.copierCollider.disabled = true;
      const holder = new THREE.Group();
      holder.position.copy(L.copier.position).add(new THREE.Vector3(0, 0.6, 0.1));
      L.copier.position.set(0, -0.6, 0);
      holder.add(L.copier);
      const body = new CANNON.Body({ mass: 45, shape: new CANNON.Box(new CANNON.Vec3(0.37, 0.58, 0.32)), angularDamping: 0.2, allowSleep: true, sleepSpeedLimit: 0.4 });
      body.position.set(holder.position.x, holder.position.y, holder.position.z);
      body.velocity.set(4.4, 3.6, 8.2);
      body.angularVelocity.set(5, 2.5, -4);
      this.addDebris(holder, body, 9999);
    }
    // And the boxes of files that were waiting their turn
    for (const { group, collider } of L.loose) {
      collider.disabled = true;
      const holder = new THREE.Group();
      holder.position.copy(group.position).add(new THREE.Vector3(0, 0.13, 0.15));
      group.position.set(0, -0.13, 0);
      holder.rotation.y = group.rotation.y;
      group.rotation.y = 0;
      holder.add(group);
      const body = new CANNON.Body({ mass: 7, shape: new CANNON.Box(new CANNON.Vec3(0.19, 0.13, 0.155)), angularDamping: 0.25, allowSleep: true, sleepSpeedLimit: 0.4 });
      body.position.set(holder.position.x, holder.position.y, holder.position.z);
      body.velocity.set(-2.2 - Math.random() * 2, 2.4 + Math.random() * 2, 4 + Math.random() * 3);
      body.angularVelocity.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
      this.addDebris(holder, body, 9999);
    }
    // The door to the corridor, off its bolts
    L.entry.collider.disabled = true;
    this.doorV = 3.4;
    // Dust: a wall of it out of the hole, a ring along the floor
    for (let i = 0; i < 26; i++) {
      const a = (Math.random() - 0.5) * 1.9;
      P.dustPuff(new THREE.Vector3(x + (Math.random() - 0.5) * 3.4, 0.3 + Math.random() * 2.7, z + 0.3), new THREE.Vector3(Math.sin(a), 0.05, Math.cos(a)), 1 + Math.random() * 0.8);
    }
    P.dust(new THREE.Vector3(x, 0.05, z + 0.8), 5, 1.1);
    for (const s of [-1, 1]) P.sparks(new THREE.Vector3(x + s * 1.35, 1.6 + Math.random() * 0.8, z + 0.2), new THREE.Vector3(s * 0.5, 0.4, 1), 26);

    // They start reacting to the wall coming in, not to the truck stopping:
    // a duck, each in their own time, and then they run, or drop, or cover up
    if (this.runner.load.visible) this.carried.set(this.runner.e, this.runner.load);
    for (const e of this.staff) {
      if (!e.alive || e === this.atCopier) continue;
      this.life.flinch(e, !e.standing);
      this.letGo(e);
      e.setWalk(0);
      // (the nearest of them stays down till Ravi's had a good look at what came in)
      this.flinching.set(e, e === this.smasher ? 4.4 : 0.35 + Math.random() * 0.9);
    }
    this.setObjective('');
  }

  /** The seconds after: dust still rolling in, its sides grinding along the hole, bits letting go of the top of it, the lamps going. */
  private aftershock(dt: number): void {
    const L = this.level;
    const P = this.particles;
    const u = (this.sinceBreach += dt);
    const x = L.truckTo.x;
    const z = L.breachZ;
    if (u < 1.5) {
      if (Math.random() < dt * 30 * (1 - u / 1.7)) {
        const s = Math.random() < 0.5 ? -1 : 1;
        const a = s * (0.4 + Math.random() * 0.9);
        P.dustPuff(new THREE.Vector3(x + s * (1.4 + Math.random() * 0.6), 0.2 + Math.random() * 2.2, z + 0.3), new THREE.Vector3(Math.sin(a), 0.04, Math.cos(a)), 0.9 + Math.random() * 0.7);
      }
      if (u < 1.05 && Math.random() < dt * 34) {
        const s = Math.random() < 0.5 ? -1 : 1;
        P.sparks(new THREE.Vector3(x + s * 1.34, 0.9 + Math.random() * 1.5, z + 0.15), new THREE.Vector3(s * 0.6, 0.2, 1), 9);
      }
      if (u < 1.05 && Math.random() < dt * 40) {
        const s = Math.random() < 0.5 ? -1 : 1;
        P.tyreSmoke(new THREE.Vector3(x + s * 1.13, 0.1, L.truck.position.z + 2.0), new THREE.Vector3(s * 0.3, 0, -0.4), 0.5);
      }
    }
    if (u < 3.2 && Math.random() < dt * 22 * (1 - u / 3.4)) {
      // Still letting go of the top of the hole, and off the ceiling
      P.concreteChips(new THREE.Vector3(x + (Math.random() - 0.5) * 3.2, 3.2 + Math.random() * 0.3, z + (Math.random() - 0.2) * 0.4), new THREE.Vector3((Math.random() - 0.5) * 0.4, -1, 0.3).normalize(), 0xc4beb2);
    }
    // The lamps over it flicker, and the one it came in under goes out for good
    for (const [i, n] of this.nearLamps.entries()) {
      const dead = i === this.nearLamps.length - 1;
      n.l.src.intensity = n.k * (u < 1.7 ? (Math.random() < 0.45 ? 0.08 : 0.9) : dead ? 0 : 1);
    }
  }

  /** In front of it with nowhere to go. */
  private runDown(e: Enemy): void {
    const { audio } = this.ctx;
    e.walkDir = 0;
    e.setWalk(0);
    this.staffDown(e);
    const chest = e.position.clone().setY(1.2);
    const dir = new THREE.Vector3(-0.12, 0.15, 1).normalize();
    e.die(chest, dir, this.world, 'torso', 0.4, { wound: false });
    e.runOver(new THREE.Vector3(-1.1, 0, 10.2), 3.5, 0.12, [1.0, 0.86]);
    this.spatter(chest, dir, true);
    audio.fleshHit();
    audio.bodyThud(5);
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
    e.setSlumped(false);
    this.level.chairs.leap(e, e.yaw);
    this.staffAI.get(e)?.dispose();
    // Straight down under the desk they were sat at, rooted to the spot,
    // tripping over their own chair; most of them, off somewhere
    const roll = Math.random();
    // (some of the ones who were hiding stay right where they are)
    const first: StaffAct | undefined = this.down.has(e) && roll < 0.45 && e !== this.smasher ? 'cower' : sat && roll < 0.3 ? 'cower' : roll < 0.42 ? 'freeze' : roll < 0.52 ? 'stumble' : roll < 0.66 ? 'plead' : undefined;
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

  private gunnerT = 0;
  private gunPose = { R: new THREE.Vector3(), L: new THREE.Vector3() };

  private updateGunner(dt: number): void {
    const g = this.gunner;
    const L = this.level;
    const rig = L.truckRig;
    if (!g || !g.alive) {
      // Let go of: the barrel tips up on its own weight
      L.truckGunMount.rotation.x += (0.42 - L.truckGunMount.rotation.x) * Math.min(1, dt * 1.6);
      return;
    }
    this.gunnerT += dt;
    // Seconds since the truck stopped: up through the hatch, hands on the rim, then to the grips, and he racks it
    const at = T_STOP + this.gunnerT;
    const rise = THREE.MathUtils.smoothstep(at, T_GUNNER, T_GUNNER + 0.7);
    const grip = THREE.MathUtils.smoothstep(at, T_GUNNER + 0.6, T_GUNNER + 0.9);
    const rack = THREE.MathUtils.clamp((at - (T_FIRE - 0.55)) / 0.5, 0, 1);
    const ready = at >= T_FIRE;
    // Traverse the mount onto whoever he's shooting at, and keep the gunner
    // squared up behind it — he rides the ring, so the two never disagree.
    const victim = this.turretMark(dt);
    const tp = victim ? victim.position : this.player.position;
    L.truck.updateMatrixWorld(true);
    if (grip > 0.5) {
      const local = L.truck.worldToLocal(tp.clone());
      const want = Math.atan2(-local.x, -local.z);
      let delta = want - L.truckGunYaw.rotation.y;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      L.truckGunYaw.rotation.y += THREE.MathUtils.clamp(delta * dt * 2.6, -dt * 2.4, dt * 2.4);
      // Depress the barrel onto the target
      const flat = Math.hypot(local.x, local.z);
      const gunY = L.truck.position.y + rig.roofY + L.truckGunMount.position.y;
      const wantPitch = THREE.MathUtils.clamp(Math.atan2(tp.y + 1.0 - gunY, flat), -0.42, 0.3);
      L.truckGunMount.rotation.x += (wantPitch - L.truckGunMount.rotation.x) * Math.min(1, dt * 3);
    }
    // Every round shoves it back against him
    const kick = Math.max(0, this.gunnerBurst > 0.045 && ready ? 1 - (0.1 - this.gunnerBurst) / 0.055 : 0);
    L.truckGunMount.position.z = -0.58 + 0.022 * kick;
    rig.handle.position.z = -0.12 + 0.15 * Math.sin(Math.min(1, rack) * Math.PI) + (ready ? 0.03 * kick : 0);

    // Stood in the hatch behind it
    L.truckGunYaw.updateWorldMatrix(true, true);
    const heading = L.truck.rotation.y + L.truckGunYaw.rotation.y;
    g.root.position.set(0, 0, 0.1);
    L.truckGunYaw.localToWorld(g.root.position);
    g.root.position.y = L.truck.position.y + THREE.MathUtils.lerp(rig.gunnerDown, rig.gunnerUp, rise) + 0.004 * kick;
    g.position.copy(g.root.position);
    g.yaw = heading;
    g.root.rotation.y = heading;
    g.setHeadLook(ready ? tp.clone().setY(tp.y + 1.2) : null);

    // His hands: on the hatch's rim coming up, on the spades, the right one off to the cocking handle and back
    const q = L.truckGunMount.getWorldQuaternion(new THREE.Quaternion());
    const yawQ = L.truckGunYaw.getWorldQuaternion(new THREE.Quaternion());
    const reach = Math.sin(Math.min(1, rack) * Math.PI);
    for (const sd of ['R', 'L'] as const) {
      const s = sd === 'R' ? 1 : -1;
      const p = this.gunPose[sd];
      const spade = L.truckGunMount.localToWorld(rig.grips[sd === 'R' ? 0 : 1].clone());
      p.copy(L.truckGunYaw.localToWorld(new THREE.Vector3(s * 0.46, 0.13, -0.12))).lerp(spade, grip);
      if (sd === 'R' && reach > 0) p.lerp(rig.handle.localToWorld(new THREE.Vector3(0.1, 0, 0)), Math.min(1, reach * 1.6));
      // Round the grip, thumbs up it, palms to the front; flat on the rim before that
      const thumb = new THREE.Vector3(-s * (1 - grip), grip, -0.15).normalize().applyQuaternion(grip > 0.5 ? q : yawQ);
      const palm = new THREE.Vector3(0, -(1 - grip), -grip - 0.05).normalize().applyQuaternion(grip > 0.5 ? q : yawQ);
      const pole = new THREE.Vector3(s * 0.9, -0.75, 0.35).normalize().applyQuaternion(yawQ);
      g.armGoal[sd] = { at: p, thumb, palm, pole, curl: 0.35 + 0.6 * grip };
    }
    if (!ready) return;

    // Burst fire at the staff
    this.nextStaffKill -= dt;
    this.gunnerBurst -= dt;
    if (this.gunnerBurst <= 0) {
      this.gunnerBurst = 0.1;
      this.ctx.audio.enemyGunshot(g.position.distanceTo(this.player.position) * 0.6, 'mounted');
      // Rounds leave the vehicle gun, not anything in his hands
      L.truckGunMount.updateWorldMatrix(true, false);
      const muzzle = L.truckGunMount.localToWorld(rig.muzzle.clone());
      const ahead = new THREE.Vector3(0, 0, -1).transformDirection(L.truckGunMount.matrixWorld);
      this.particles.muzzleFlash(muzzle, ahead);
      this.flashPool.flash(muzzle, 14);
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
      d.e.root.visible = true;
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
   * And everybody else out of each other: the staff from one another, from
   * the agents, and from Ravi. Whoever's sat, down on the floor or stood
   * talking stays put; it's the one on the move that gives way.
   */
  private separateStaff(dt: number): void {
    const people = this.staff.filter((e) => e.alive);
    const loose = (e: Enemy): boolean =>
      e.standing && !e.rooted && !this.flinching.has(e) && !this.life.has(e) && e !== this.greeter;
    const others: { p: THREE.Vector3; r: number }[] = [
      ...this.agents.filter((a) => a.alive && a.root.visible).map((a) => ({ p: a.position, r: 0.62 })),
      ...(this.player.alive ? [{ p: this.player.position, r: 0.66 }] : [])
    ];
    const k = Math.min(1, dt * 10);
    const give = (e: Enemy, dx: number, dz: number): void => {
      const box = this.personBox;
      const free = (x: number, z: number): boolean => {
        box.min.set(x - 0.24, e.position.y + 0.1, z - 0.24);
        box.max.set(x + 0.24, e.position.y + 1.6, z + 0.24);
        return !this.level.colliders.some((c) => !c.disabled && box.intersectsBox(c.box));
      };
      if (free(e.position.x + dx, e.position.z)) e.position.x += dx;
      if (free(e.position.x, e.position.z + dz)) e.position.z += dz;
      e.root.position.copy(e.position);
    };
    const part = (a: Enemy, p: THREE.Vector3, min: number, share: number): void => {
      let dx = a.position.x - p.x;
      let dz = a.position.z - p.z;
      let d = Math.hypot(dx, dz);
      if (d >= min || Math.abs(a.position.y - p.y) > 1.2) return;
      if (d < 0.01) {
        dx = Math.cos(a.yaw);
        dz = -Math.sin(a.yaw);
        d = 1;
      }
      const push = ((min - Math.min(d, min)) * share * k) / d;
      give(a, dx * push, dz * push);
    };
    for (let i = 0; i < people.length; i++) {
      const a = people[i];
      const la = loose(a);
      for (let j = i + 1; j < people.length; j++) {
        const b = people[j];
        const lb = loose(b);
        if (!la && !lb) continue;
        // (two of them with a hand on a shoulder can stand closer than two passing)
        const close = this.staffAI.get(a)?.act === 'console' || this.staffAI.get(b)?.act === 'console' ? 0.5 : 0.64;
        if (la) part(a, b.position, close, lb ? 0.5 : 1);
        if (lb) part(b, a.position, close, la ? 0.5 : 1);
      }
      if (la) for (const o of others) part(a, o.p, o.r, 1);
    }
  }
  private personBox = new THREE.Box3();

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
    if (this.phase === 'dead') this.ctx.bus.emit(Events.RestartLevel3, { checkpoint: this.savePoint });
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

  /** Skippable: the door, Dev, and the truck coming through the wall. */
  get cutscene(): boolean {
    return this.phase === 'enter' || this.phase === 'talk' || this.phase === 'crash';
  }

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
    // (and the gun's down at his side while he's among friends)
    const busy = this.drink.engaged || this.dropKick.engaged || this.inTakedown || this.phase === 'enter' || this.phase === 'talk';
    // The crash leaves the gun in his hand, so the only things that stow it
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
    this.knocker.update();
    this.hud.setCinematic(this.takedownCinema > 0.5, false);
    if (this.phase === 'play' || this.phase === 'walk') this.zoomWant = 0;
    this.zoom += (this.zoomWant - this.zoom) * Math.min(1, dt * 4.5);
    if (this.zoom < 0.02) this.zoom = 0;
    const targetFov = -10 * this.takedownCinema + 74 - this.arsenal.zoomFov - this.zoom;
    if (Math.abs(this.player.camera.fov - targetFov) > 0.01) {
      this.player.camera.fov = targetFov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.arsenal.aimBlend > 0.5);

    // Up the corridor to the door, and a knock on it
    if (this.phase === 'walk') this.atTheDoor();
    if (this.phase === 'enter') this.updateEnter(dt);
    this.hideRoom(dt);
    if (this.phase === 'talk') this.updateTalk(dt);
    if (this.breached) this.updateBurstDoor(dt);
    this.level.entry.swing(this.doorK);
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
    this.life.update(dt, this.player.eyePosition(), { line: this.dialogue.line, progress: this.dialogue.progress, typing: this.dialogue.typing });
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
    this.separateStaff(dt);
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

    // The wreckage burning, either side of the truck
    if (this.breached && this.phase !== 'dead') {
      if (this.phase !== 'crash') this.aftershock(dt);
      for (const f of this.level.fires) this.particles.fire(f.at, f.size, 0.9);
    }
    this.wreckage.update(dt);
    this.ceiling.update(dt);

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
    // A kick leaves no wound, so there is nothing to throw on the walls
    if (opts.wound !== false) this.spatter(point, dir, true);

    if (enemy.civilian) {
      this.staffAI.get(enemy)?.dispose();
      bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: this.remaining, headshot, by: byPlayer ? 'RAVI ✖' : 'POLICE FORCE' });
      return;
    }

    this.remaining = Math.max(0, this.remaining - 1);
    if (byPlayer) {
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
