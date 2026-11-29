import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level17Builder, L17_REGIONS, regionAt, drawFeed, type Level17Data, type Door, type KickDoor, type LoungeGuard, type Region } from '../environment/Level17Builder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { LightBudget } from '../fx/LightBudget';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { armWithAK } from '../entities/AkModel';
import { Brawl, type FightHooks } from '../entities/Skirmish';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { DoorKickViewmodel } from '../entities/DoorKickViewmodel';
import { grenade as grenadeModel } from '../environment/VanProps';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';

/**
 * Level 17 — THE B WING. Home through the receiver into a dead lab on the
 * Collective's floor, the night his coworkers come for the boss: the horde
 * past the glass, two Uzis in a crate, Sanjay kicking the door in (and very
 * nearly shooting him), the fights up and down the hallway, and room B-7 —
 * five tight rooms, the way through them his to find, and at the end of them
 * the night shift's lounge with its door shut.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** Each Uzi: rounds a second, a magazine. */
const UZI_RATE = 20;
const UZI_MAG = 32;
/** A guard takes this many rounds to the body (one to the head). */
const GUARD_HP = 3;
const CREW_NAMES = ['MARCUS', 'OWEN', 'NIKHIL', 'TOMMY', 'RAJ', 'DEV', 'PRIYA', 'KEVIN', 'ARJUN', 'LEO', 'SAM'];

type Stage = 'arrive' | 'guns' | 'kick' | 'brief' | 'hall' | 'b7' | 'end';

interface Guard {
  e: Enemy;
  room: number;
  hp: number;
  ai: EnemyAI | null;
}

/** How one of the horde goes down the hall: firing, a fist in the air, the gun over his head, a grenade, roaring. */
type RunRole = 'fire' | 'pump' | 'overhead' | 'grenade' | 'roar';

interface Runner {
  e: Enemy;
  /** Seconds into the arrival before he comes through the stair door. */
  at: number;
  x: number;
  speed: number;
  fireT: number;
  role: RunRole;
  /** The grenade: 0 not yet, then its wind-up and throw (seconds into it). */
  throwT: number;
  gone: boolean;
}

/** Somebody on his way somewhere (a fight in the hall, the stairs): the points to go through, and what to do there. */
interface Walker {
  e: Enemy;
  path: THREE.Vector3[];
  speed: number;
  done: () => void;
}

/** A thrown grenade on its way, and what happens when it lands. */
interface Nade {
  g: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  fuse: number;
  boom: boolean;
}

/** A lounge guard's scramble, from the door going in to the gun in his hands. */
interface Scramble {
  lg: LoungeGuard;
  gd: Guard;
  phase: 'idle' | 'startle' | 'rise' | 'go' | 'grab' | 'unsling' | 'duck' | 'fight';
  t: number;
  delay: number;
  path: THREE.Vector3[];
}

export class Level17Scene extends CombatScene<Level17Data> {
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;
  private uzis!: DualUziViewmodel;
  private doorKick!: DoorKickViewmodel;
  private stage: Stage = 'arrive';
  private t = 0;
  private stageT = 0;
  private beats = new Set<string>();
  private dead = false;
  private checkpoint: number;
  private shake = 0;
  private hemi!: THREE.HemisphereLight;
  private lights!: LightBudget;
  /** Muzzle flashes and blasts in the hallway (never reaching through into the lab). */
  private hallFlash: THREE.PointLight[] = [];
  private hallFlashNext = 0;
  private regionNow: Region | null = null;
  /** The torch on Sanjay's rifle as he comes through the door (made up front, only ever turned up and down). */
  private torch!: THREE.SpotLight;
  private torchGlow!: THREE.Sprite;
  private torchOn = 0;
  private seeing = new Set<string>();

  private guards: Guard[] = [];
  private guardOf = new Map<Enemy, Guard>();
  private crew: Enemy[] = [];
  private runners: Runner[] = [];
  private walkers: Walker[] = [];
  private nades: Nade[] = [];
  /** Hidden for good (gone through a door, off up the stairs). */
  private gone = new Set<Enemy>();
  private sanjay: Enemy | null = null;
  private brawls: { b: Brawl; crew: Enemy; guard: Enemy; t: number }[] = [];
  private gunners: { e: Enemy; crew: boolean; t: number; on: boolean }[] = [];
  private duel: { crew: Enemy; guard: Enemy; nade: THREE.Group; t: number; leg: number; from: THREE.Vector3; to: THREE.Vector3; done: boolean; on: number } | null = null;
  private pooled = new Set<Enemy>();
  private corpses: Enemy[] = [];
  private thrown: Enemy | null = null;
  private thrownT = -1;
  private woken = new Set<number>();
  private scrambles: Scramble[] = [];
  private loungeK = -1;
  private feedT = 0;
  private feedK = 0;
  private labDoorK = -1;
  /** Sanjay's kick and what follows it, timed from the kick. */
  private sanjayT = 0;
  /** A thrower's arm (the grenade duel): seconds into the throw, by who's throwing. */
  private throwT = new Map<Enemy, number>();
  private static tmp = new THREE.Vector3();
  /** Things to do a little later, on the scene's own clock (so a paused or stepped game keeps them in step). */
  private timers: { at: number; fn: () => void }[] = [];
  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.t + s, fn });
  }

  // The guns
  private ammo: Record<UziSide, number> = { l: UZI_MAG, r: UZI_MAG };
  private cd: Record<UziSide, number> = { l: 0, r: 0 };
  private heat = 0;
  /** A reload under way: the mags go in when the viewmodel's animation ends. */
  private reloadPending = false;
  private reticle!: HTMLElement;
  private ring!: HTMLElement;
  private retFlash: Record<UziSide, number> = { l: 0, r: 0 };
  private hasGuns = false;

  // Doors
  private doorK = new Map<Door, number>();
  private doorOpening = new Set<Door>();
  private promptOn: string | null = null;
  private climbT = -1;
  private climbFrom = new THREE.Vector3();

  // UI
  private ui!: HTMLElement;
  private letterbox!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
  private card!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);

  constructor(ctx: GameContext, checkpoint = 0) {
    super(ctx);
    this.checkpoint = checkpoint;
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x010203);
    this.scene.fog = new THREE.Fog(0x010203, 9, 40);
    this.level = new Level17Builder().build();
    this.scene.add(this.level.group);
    this.hemi = new THREE.HemisphereLight(0x8090a8, 0x101214, 0.06);
    this.scene.add(this.hemi);
    // The lamps: forty of them in the level, a handful of real lights handed round
    this.lights = new LightBudget(this.scene, 12);
    this.lights.adopt(this.level.group, (p) => L17_REGIONS.indexOf(regionAt(p) as Region));
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffc070, 0, 3, 2);
      l.position.set(0, -80, 0);
      this.scene.add(l);
      this.hallFlash.push(l);
    }
    this.torch = new THREE.SpotLight(0xf4f0ff, 0, 16, 0.32, 0.45, 1.2);
    this.torch.position.set(0, -80, 0);
    this.scene.add(this.torch, this.torch.target);
    {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 30);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.25, 'rgba(235,240,255,0.6)');
      r.addColorStop(1, 'rgba(200,210,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      this.torchGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      this.torchGlow.scale.setScalar(0.35);
      this.scene.add(this.torchGlow);
    }
    this.world = this.createPhysicsWorld(this.level.colliders);
    const L = this.level;
    const start = this.startPose();
    this.player = new FPSPlayer(start.pos, start.yaw, input, audio, bus);
    this.ragdollOnDeath(() => null);
    this.scene.add(this.player.camera);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene, { lit: true, max: 240 });
    this.setupTakedown();
    this.uzis = new DualUziViewmodel(this.player.camera);
    this.doorKick = new DoorKickViewmodel(this.player.camera);
    this.doorKick.onImpact = () => this.loungeDoorIn();

    // The scientists, dead where they fell
    L.corpses.forEach((c, i) => {
      const e = new Enemy(c.pos, c.yaw, 20 + i, { name: 'SCIENTIST', civilian: true });
      e.restyleCrew({ cap: false, glasses: i % 2 === 0 });
      this.scene.add(e.root);
      for (const p of e.parts) L.shootables.push(p);
      e.die(c.pos.clone().add(V(0, 1.2, 0)), V(Math.cos(c.yaw), -0.3, Math.sin(c.yaw)).normalize(), this.world, i % 2 ? 'head' : 'torso');
      this.corpses.push(e);
    });
    for (let f = 0; f < 120; f++) {
      this.world.step(1 / 60);
      for (const c of this.corpses) c.update(1 / 60);
    }

    // The guards behind B-7 (those in rooms already behind him at this checkpoint aren't there)
    const firstRoom = this.checkpoint >= 2 ? this.checkpoint : 1;
    L.guards.forEach((g, i) => {
      if (g.room < firstRoom) return;
      const e = new Enemy(g.pos, g.yaw, i, { name: 'EC SECURITY' });
      armWithAK(e);
      if (i % 4 === 1) e.wearArmour();
      this.addGuard(e, g.room, GUARD_HP + (i % 4 === 1 ? 2 : 0));
    });
    // The night shift in the lounge, feet up
    L.lounge.guards.forEach((lg, i) => this.spawnLounger(lg, i));
    // The one who goes through the glass
    if (this.checkpoint <= 2) {
      const e = new Enemy(L.thrown.from, Math.PI, 40, { name: 'EC SECURITY' });
      armWithAK(e);
      this.scene.add(e.root);
      for (const p of e.parts) L.shootables.push(p);
      this.thrown = e;
    }

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.show();
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.buildUI();
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.dead = true;
        this.uzis.shown = false;
        this.setObjective('CLICK TO TRY AGAIN');
      })
    );
    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    input.requestPointerLock();
    document.body.dataset.gun = 'none';

    if (this.checkpoint === 0) this.beginArrival();
    else this.skipTo(this.checkpoint);
  }

  private addGuard(e: Enemy, room: number, hp: number): Guard {
    this.scene.add(e.root);
    for (const p of e.parts) this.level.shootables.push(p);
    const gd: Guard = { e, room, hp, ai: null };
    this.guards.push(gd);
    this.guardOf.set(e, gd);
    return gd;
  }

  /** Where he starts: on the receiver's pad, or at a checkpoint. */
  private startPose(): { pos: THREE.Vector3; yaw: number } {
    const L = this.level;
    switch (this.checkpoint) {
      case 1:
        return { pos: V(7.6, 0, 4.2), yaw: 0 };
      case 2:
        return { pos: V(18, 0, -13), yaw: 0 };
      case 3:
        return { pos: V(28.6, 0, -22.4), yaw: Math.PI };
      case 4:
        return { pos: V(34.8, 0, -2.2), yaw: Math.PI };
      default:
        return { pos: L.spawn.pos.clone(), yaw: L.spawn.yaw };
    }
  }

  /** A checkpoint: the guns in his hands, the doors behind him open, the hallway's fights going. */
  private skipTo(cp: number): void {
    const L = this.level;
    this.takeGuns(true);
    L.labDoor.fall(1);
    this.labDoorK = 1;
    if (cp >= 2) this.setDoor(L.b7Door, 1);
    this.stage = cp >= 2 ? 'b7' : 'hall';
    if (cp === 1) this.startHallway(true);
    this.fadeIn(0.8);
    this.setObjective('SEARCH ROOM B-7');
  }

  exit(): void {
    for (const u of this.unsubs) u();
    for (const g of this.guards) g.ai?.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.hud.destroy();
    this.dialogue.destroy();
    this.ui.remove();
    this.reticle.remove();
    this.lights.dispose();
    delete document.body.dataset.gun;
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  // --------------------------------------------------------------------- UI

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>`;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    const fade = document.createElement('div');
    fade.style.cssText = 'position:absolute;inset:0;background:#e8fbff;opacity:0;pointer-events:none;z-index:9;transition:opacity 1.2s';
    el.appendChild(fade);
    this.fadeEl = fade;
    const card = document.createElement('div');
    card.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;color:#e8e8e0;font:700 34px/1.3 Arial,sans-serif;letter-spacing:.2em;opacity:0;transition:opacity 1.2s;pointer-events:none;z-index:10;text-shadow:0 0 12px #000';
    card.innerHTML = '<div>LEVEL 17 COMPLETE</div><div style="font-size:15px;letter-spacing:.3em;color:#bfa874;margin-top:12px">THE BOSS IS GOING UP — TO BE CONTINUED</div>';
    el.appendChild(card);
    this.card = card;
    // The Uzis' sight: a full ring that opens with the spread, a tick each side that jumps with
    // that gun's shot, a pinprick in the middle
    if (!document.getElementById('uzi-ret-css')) {
      const s = document.createElement('style');
      s.id = 'uzi-ret-css';
      s.textContent = `
        .uzi-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6;display:none}
        .uzi-ret.on{display:block}
        .uzi-ret i{position:absolute;border-radius:50%;border:1.5px solid rgba(255,255,255,.92);box-shadow:0 0 2px rgba(0,0,0,.9),inset 0 0 2px rgba(0,0,0,.9);transition:border-color .06s}
        .uzi-ret i.hot{border-color:#ffc878}
        .uzi-ret b{position:absolute;left:-1px;top:-1px;width:2px;height:2px;background:#fff;border-radius:50%;box-shadow:0 0 2px #000}
        .uzi-ret s{position:absolute;top:-1px;height:2px;width:6px;background:#fff;box-shadow:0 0 2px #000}
        .uzi-ret s.hot{background:#ffc878}
        body[data-gun="uzi"] .crosshair{display:none}`;
      document.head.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'uzi-ret';
    r.innerHTML = '<i></i><s class="sl"></s><s class="sr"></s><b></b>';
    this.ctx.uiRoot.appendChild(r);
    this.reticle = r;
    this.ring = r.querySelector('i')!;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    if (text) this.objective.classList.add('show');
  }

  private fadeIn(s: number): void {
    this.fadeEl.style.transition = 'none';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    void this.fadeEl.offsetWidth;
    this.fadeEl.style.transition = `opacity ${s}s`;
    this.fadeEl.style.opacity = '0';
  }

  private setPrompt(text: string | null): void {
    if (text === this.promptOn) return;
    this.promptOn = text;
    this.hud.setPrompt(text);
  }

  // ------------------------------------------------------------- light and sight

  /** A muzzle flash in the hall: the flare on the gun, but none of the shared flash light (it'd light the lab through the wall). */
  private hallMuzzle(e: Enemy): void {
    const fp = Enemy.flashPool;
    Enemy.flashPool = null;
    e.flashMuzzle();
    Enemy.flashPool = fp;
  }

  /** One of the hallway's flash lights at `at`: kept on the hall's far side while he's in the lab, so none of it reaches through. */
  private flashHall(at: THREE.Vector3, intensity = 6, reach = 3.2): void {
    const l = this.hallFlash[this.hallFlashNext];
    this.hallFlashNext = (this.hallFlashNext + 1) % this.hallFlash.length;
    const inLab = this.regionNow?.name === 'lab';
    l.position.copy(at);
    if (inLab) {
      l.position.x = Math.max(at.x, 8.7);
      l.distance = Math.min(reach, 2.6);
    } else l.distance = reach;
    l.intensity = intensity;
  }

  /**
   * What's drawn and lit from where the camera is: the regions seen from its
   * region, the lamps in them, the people in them; the sky light for the room.
   */
  private updateSight(dt: number): void {
    const eye = this.player.camera.position;
    const r = regionAt(eye);
    if (r) this.regionNow = r;
    this.seeing.clear();
    for (const n of this.regionNow?.see ?? L17_REGIONS.map((x) => x.name)) this.seeing.add(n);
    for (const [name, g] of this.level.regionGroups) g.visible = this.seeing.has(name);
    this.lights.update(dt, eye, (l) => l.tag < 0 || this.seeing.has(L17_REGIONS[l.tag].name));
    for (const l of this.hallFlash) l.intensity *= Math.pow(0.002, dt);
    // The fill: near nothing in the lab (it's lit by its failing lamps and the flashes past the glass)
    const name = this.regionNow?.name ?? 'hall';
    const want = name === 'lab' ? 0.05 : name === 'vent' || name === 'cduct' ? 0.1 : name === 'hall' ? 0.15 : 0.2;
    this.hemi.intensity += (want - this.hemi.intensity) * Math.min(1, dt * 3);
    // People: only those in regions that can be seen
    const show = (e: Enemy): void => {
      if (this.gone.has(e)) {
        e.root.visible = false;
        return;
      }
      const rr = regionAt(Level17Scene.tmp.copy(e.position).setY(1));
      e.root.visible = !rr || this.seeing.has(rr.name);
    };
    for (const g of this.guards) show(g.e);
    for (const e of this.crew) show(e);
    for (const e of this.corpses) show(e);
    if (this.thrown) show(this.thrown);
    if (this.sanjay) show(this.sanjay);
  }

  // ------------------------------------------------------------- the arrival

  /**
   * Out of the receiver in a white flash, into the dark lab; a breath; then
   * his head turns to the right, to the glass — and down the hallway past it
   * comes the whole floor, his coworkers, out of the south stairs, running,
   * firing up the hall, fists in the air, guns over their heads, a grenade
   * lobbed on ahead. Then it's his.
   */
  private beginArrival(): void {
    const p = this.player;
    p.cinematic = true;
    this.letterbox.classList.add('open');
    this.fadeEl.style.transition = 'none';
    this.fadeEl.style.background = '#e8fbff';
    this.fadeEl.style.opacity = '1';
    void this.fadeEl.offsetWidth;
    this.fadeEl.style.transition = 'opacity 1.6s';
    this.fadeEl.style.opacity = '0';
    this.ctx.audio.portalHum();
    this.ctx.audio.revealSting();
    const H = this.level.horde;
    const roles: RunRole[] = ['fire', 'pump', 'overhead', 'fire', 'grenade', 'roar', 'pump', 'fire', 'overhead', 'grenade', 'fire', 'pump'];
    for (let i = 0; i < roles.length; i++) {
      const x = H.x[0] + ((i * 0.618) % 1) * (H.x[1] - H.x[0]);
      const e = new Enemy(V(x, 0, H.from), 0, 60 + i, { name: CREW_NAMES[i % CREW_NAMES.length], civilian: true });
      e.restyleCrew({ cap: i % 3 !== 0, glasses: i % 4 === 1 });
      e.wearCrewKit();
      e.setFurious();
      armWithAK(e);
      this.scene.add(e.root);
      this.crew.push(e);
      this.gone.add(e);
      this.runners.push({ e, at: 0.6 + i * 0.42 + Math.random() * 0.15, x, speed: 5.4 + Math.random() * 1.0, fireT: Math.random() * 0.4, role: roles[i], throwT: 0, gone: false });
    }
  }

  private updateArrival(dt: number): void {
    void dt;
    const p = this.player;
    const T = this.stageT;
    const yawFront = 0;
    const yawRight = -Math.PI / 2 + 0.08;
    const turn = THREE.MathUtils.smoothstep(T, 2.8, 4.0) - THREE.MathUtils.smoothstep(T, 10.0, 11.0);
    p.yaw = yawFront + (yawRight - yawFront) * turn;
    p.pitch = -0.05 + turn * 0.03;
    if (this.beat('flick', 0.4)) this.ctx.audio.ventRattle(4);
    if (this.beat('shout', 3.0)) this.ctx.audio.enemyShout(8);
    if (T > 11.2) {
      this.stage = 'guns';
      this.stageT = 0;
      p.cinematic = false;
      this.letterbox.classList.remove('open');
      this.setObjective('TAKE WHAT\'S IN THE CRATE');
    }
  }

  /** The horde, down the hall south to north and on up the north stairs. */
  private updateRunners(dt: number): void {
    const H = this.level.horde;
    const pp = this.player.position;
    const T = this.t;
    for (const r of this.runners) {
      if (r.gone) continue;
      const e = r.e;
      if (this.stageT < r.at && this.stage === 'arrive') continue;
      if (this.gone.has(e) && !r.gone) this.gone.delete(e);
      e.position.z -= r.speed * dt;
      e.position.x = r.x + Math.sin(T * 3 + r.at * 5) * 0.12;
      e.faceToward(V(e.position.x, 0, e.position.z - 10), dt, 10);
      e.setWalk(1);
      e.setRun(true);
      // What he's doing as he runs
      const ph = T * 6 + r.at * 3;
      switch (r.role) {
        case 'pump': {
          // The left fist punching the air, over and over
          const k = 0.5 + 0.5 * Math.sin(ph * 1.1);
          e.pose = { handL: V(-0.2, 1.72 + k * 0.38, -0.12 - k * 0.04), curl: 1 };
          if (Math.sin(ph * 1.1) > 0.97) e.roar = 1;
          break;
        }
        case 'overhead': {
          // The rifle up over his head in both hands, shaken at the ceiling
          const k = Math.sin(ph * 1.3) * 0.06;
          e.pose = { handR: V(0.16, 1.98 + k, -0.06), handL: V(-0.2, 1.98 - k, -0.06), curl: 1 };
          e.roar = Math.max(e.roar, 0.6);
          break;
        }
        case 'grenade': {
          // Pin out, an overhand lob on up the hall when he's past the lab's glass
          if (r.throwT === 0 && e.position.z < 4) r.throwT = 0.001;
          if (r.throwT > 0 && r.throwT < 0.75) {
            r.throwT += dt;
            const k = r.throwT;
            if (k < 0.3) e.pose = { handL: V(-0.2, 1.6 + k * 0.6, 0.12 + k * 0.6), curl: 1 };
            else if (k < 0.45) {
              const f = (k - 0.3) / 0.15;
              e.pose = { handL: V(-0.18, 1.78 + f * 0.25, 0.3 - f * 0.85), curl: 1 - f };
              if (!this.beats.has(`nade${r.at}`)) {
                this.beats.add(`nade${r.at}`);
                this.throwNade(e.position.clone().add(V(-0.2, 1.9, -0.4)), V(7 + Math.random() * 2, 0.1, e.position.z - 14 - Math.random() * 4), 1.1);
                this.ctx.audio.grenadePin();
              }
            } else e.pose = null;
          } else if (r.throwT >= 0.75) e.pose = null;
          break;
        }
        case 'roar':
          e.roar = 0.6 + 0.4 * Math.abs(Math.sin(ph * 0.7));
          break;
        default:
          e.pose = null;
      }
      if (r.role !== 'overhead' && r.role !== 'pump') e.roar = Math.max(0, e.roar - dt * 2);
      // Firing up the hall as they run (the gun-over-the-head ones into the ceiling)
      r.fireT -= dt;
      if ((r.role === 'fire' || r.role === 'roar' || r.role === 'overhead') && r.fireT <= 0 && e.position.z < H.from - 3 && e.position.z > -26) {
        r.fireT = r.role === 'overhead' ? 0.4 + Math.random() * 0.5 : 0.1 + Math.random() * 0.25;
        const m = e.muzzleWorld();
        const end = r.role === 'overhead' ? V(m.x + (Math.random() - 0.5), 3.0, m.z - 1 - Math.random() * 2) : V(e.position.x + (Math.random() - 0.5) * 2.5, 0.6 + Math.random() * 2, -27);
        this.hallMuzzle(e);
        this.flashHall(m, 7);
        this.particles.tracer(m, end, 0xffe0b0);
        this.ctx.audio.enemyGunshot(m.distanceTo(pp));
        if (Math.random() < 0.3) this.particles.concreteChips(end, V(0, r.role === 'overhead' ? -1 : 0, 1), 0x9aa2b0);
      }
      if (Math.random() < dt * 0.7) this.ctx.audio.enemyShout(e.position.distanceTo(pp));
      // Through the north stairs' door, and gone
      if (e.position.z < H.to) {
        r.gone = true;
        this.gone.add(e);
        e.pose = null;
      }
      e.update(dt);
    }
  }

  /** A grenade lobbed from `from` to land at `to`, going off `fuse` seconds after it lands. */
  private throwNade(from: THREE.Vector3, to: THREE.Vector3, fuse: number): void {
    const g = grenadeModel();
    this.scene.add(g);
    g.position.copy(from);
    this.nades.push({ g, from: from.clone(), to: to.clone(), t: 0, dur: 0.9 + from.distanceTo(to) * 0.03, fuse, boom: false });
  }

  private updateNades(dt: number): void {
    const pp = this.player.position;
    for (const n of this.nades) {
      if (n.boom) continue;
      n.t += dt;
      const k = Math.min(1, n.t / n.dur);
      n.g.position.lerpVectors(n.from, n.to, k);
      n.g.position.y += Math.sin(k * Math.PI) * 2.0 * (1 - 0.3 * k);
      n.g.rotation.x += dt * 11;
      if (k >= 1 && !n.g.userData.bounced) {
        n.g.userData.bounced = true;
        this.ctx.audio.grenadeBounce(n.to.distanceTo(pp));
      }
      if (n.t > n.dur + n.fuse) {
        n.boom = true;
        n.g.visible = false;
        const at = n.to.clone().setY(0.4);
        this.particles.explosion(at, 2.6);
        this.particles.sparks(at, V(0, 1, 0), 14);
        this.flashHall(at.clone().setY(1.4), 22, 6);
        this.ctx.audio.explosion(at.distanceTo(pp));
        this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - at.distanceTo(pp) / 30, 0, 0.6));
        this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), 1.4);
      }
    }
  }

  /** The stairwell doors at the hall's two ends: open while anyone's coming or going through them. */
  private updateStairs(dt: number): void {
    const L = this.level;
    for (const d of [L.stairs.n, L.stairs.s]) {
      let near = false;
      for (const r of this.runners) if (!r.gone && !this.gone.has(r.e) && Math.abs(r.e.position.z - d.at.z) < 3.4) near = true;
      for (const w of this.walkers) if (Math.abs(w.e.position.z - d.at.z) < 3.4 && Math.abs(w.e.position.x - d.at.x) < 2.5) near = true;
      if (this.sanjay && Math.abs(this.sanjay.position.z - d.at.z) < 3.4) near = true;
      const k = this.doorK.get(d) ?? 0;
      const next = THREE.MathUtils.clamp(k + (near ? dt * 3 : -dt * 1.4), 0, 1);
      if (next !== k) {
        if (k === 0 && next > 0) this.ctx.audio.doorOpen();
        this.setDoor(d, next);
      }
    }
  }

  /** Everyone on their way somewhere. */
  private updateWalkers(dt: number): void {
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      const e = w.e;
      if (!e.alive) {
        this.walkers.splice(i, 1);
        continue;
      }
      const to = w.path[0];
      const d = to.clone().sub(e.position).setY(0);
      const len = d.length();
      if (len < 0.15) {
        w.path.shift();
        if (!w.path.length) {
          this.walkers.splice(i, 1);
          e.setWalk(0);
          e.setRun(false);
          w.done();
        }
        continue;
      }
      e.position.addScaledVector(d.normalize(), Math.min(len, w.speed * dt));
      e.faceToward(to, dt, 10);
      e.setWalk(1);
      e.setRun(w.speed > 3);
      e.update(dt);
    }
  }

  // ------------------------------------------------------------- the guns

  /** Out of the crate and into his hands. */
  private takeGuns(instant = false): void {
    this.hasGuns = true;
    for (const u of this.level.crate.uzis) u.visible = false;
    this.uzis.shown = true;
    if (instant) this.uzis.raise = 1;
    document.body.dataset.gun = 'uzi';
    this.reticle.classList.add('on');
    if (!instant) {
      this.ctx.audio.itemGet();
      this.ctx.audio.slideRack();
      window.setTimeout(() => this.ctx.audio.slideRack(), 260);
    }
    this.updateAmmoHud();
  }

  private updateAmmoHud(): void {
    this.hud.setAmmo(this.ammo.l + this.ammo.r, UZI_MAG * 2, this.uzis.reloadT >= 0, 'R RELOAD');
  }

  /** LMB the left Uzi, RMB the right, both together both: twenty rounds a second each. */
  private updateGuns(dt: number, canFire: boolean): void {
    const { input } = this.ctx;
    for (const s of ['l', 'r'] as UziSide[]) {
      this.cd[s] -= dt;
      this.retFlash[s] = Math.max(0, this.retFlash[s] - dt * 8);
    }
    // (fresh mags in first, the frame the animation ends, before anything asks for another reload)
    if (this.reloadPending && this.uzis.reloadT < 0) this.finishReload();
    const reloading = this.uzis.reloadT >= 0;
    if (canFire && !reloading && input.wasPressed('KeyR') && (this.ammo.l < UZI_MAG || this.ammo.r < UZI_MAG)) this.reload();
    const want: Record<UziSide, boolean> = { l: canFire && input.mouseHeld, r: canFire && input.rightHeld };
    let firing = false;
    for (const s of ['l', 'r'] as UziSide[]) {
      if (!want[s] || reloading) continue;
      firing = true;
      while (this.cd[s] <= 0) {
        if (this.ammo[s] <= 0) {
          this.reload();
          break;
        }
        this.cd[s] += 1 / UZI_RATE;
        this.fireOne(s);
      }
    }
    if (!firing) for (const s of ['l', 'r'] as UziSide[]) this.cd[s] = Math.max(this.cd[s], 0);
    this.heat = firing ? Math.min(1, this.heat + dt * 1.6) : Math.max(0, this.heat - dt * 3);
    // The sight: the ring out with the spread (and a breath wider each shot), the ticks with each gun's kick
    const R = 10 + this.heat * 9 + Math.max(this.retFlash.l, this.retFlash.r) * 2.5;
    const st = this.ring.style;
    st.width = st.height = `${R * 2}px`;
    st.left = st.top = `${-R - 1.5}px`;
    this.ring.classList.toggle('hot', this.retFlash.l > 0.3 || this.retFlash.r > 0.3);
    const sl = this.reticle.querySelector('.sl') as HTMLElement;
    const sr = this.reticle.querySelector('.sr') as HTMLElement;
    sl.style.left = `${-R - 9 - this.retFlash.l * 5}px`;
    sr.style.left = `${R + 3 + this.retFlash.r * 5}px`;
    sl.classList.toggle('hot', this.retFlash.l > 0.3);
    sr.classList.toggle('hot', this.retFlash.r > 0.3);
  }

  private fireOne(s: UziSide): void {
    const p = this.player;
    const { audio, bus } = this.ctx;
    this.uzis.fire(s);
    this.retFlash[s] = 1;
    this.ammo[s]--;
    // Spread: tight from still, opening up as the stream goes on and as he moves
    const sp = 0.01 + this.heat * 0.035 + Math.min(1, p.currentSpeed / 6.6) * 0.025;
    const dir = p.camera.getWorldDirection(new THREE.Vector3());
    dir.x += (Math.random() - 0.5) * sp * 2;
    dir.y += (Math.random() - 0.5) * sp * 2;
    dir.z += (Math.random() - 0.5) * sp * 2;
    dir.normalize();
    const end = this.castBullet(p.eyePosition(), dir, null);
    const muzzle = this.uzis.muzzleWorld(s);
    if (this.ammo[s] % 2 === 0) this.particles.tracer(muzzle, end, 0xffd9a0);
    this.flashPool.flash(muzzle, 7);
    audio.uziShot(s === 'l' ? -0.4 : 0.4);
    bus.emit(Events.Sound, { position: p.position.clone(), radius: 30, kind: 'gunshot' });
    // The kick: a little up, a little out to that gun's side
    p.pitch += 0.0022 + Math.random() * 0.0012;
    p.yaw += (s === 'l' ? 1 : -1) * 0.0007 + (Math.random() - 0.5) * 0.0012;
    this.shake = Math.max(this.shake, 0.06);
    this.updateAmmoHud();
  }

  private reload(): void {
    if (this.uzis.reloadT >= 0) return;
    this.uzis.startReload();
    this.reloadPending = true;
    const a = this.ctx.audio;
    const R = DualUziViewmodel.RELOAD * 1000;
    window.setTimeout(() => a.magStrike(), R * 0.07);
    window.setTimeout(() => a.magStrike(), R * 0.5);
    window.setTimeout(() => a.magStrike(), R * 0.54);
    window.setTimeout(() => a.boltBack(), R * 0.68);
    window.setTimeout(() => a.boltForward(), R * 0.8);
    this.updateAmmoHud();
  }

  private finishReload(): void {
    this.reloadPending = false;
    this.ammo.l = UZI_MAG;
    this.ammo.r = UZI_MAG;
    this.updateAmmoHud();
  }

  // ------------------------------------------------------------- doors and the hatch

  private setDoor(d: Door, k: number): void {
    this.doorK.set(d, k);
    d.open(k);
  }

  private updateDoors(dt: number): void {
    for (const d of this.doorOpening) {
      const k = Math.min(1, (this.doorK.get(d) ?? 0) + dt * 1.6);
      this.setDoor(d, k);
      if (k >= 1) this.doorOpening.delete(d);
    }
    // The kicked-in doors going down
    if (this.labDoorK >= 0 && this.labDoorK < 1) {
      this.labDoorK = Math.min(1, this.labDoorK + dt * 2.4);
      this.level.labDoor.fall(this.labDoorK);
      if (this.labDoorK >= 1) this.doorDown(this.level.labDoor);
    }
    if (this.loungeK >= 0 && this.loungeK < 1) {
      this.loungeK = Math.min(1, this.loungeK + dt * 2.6);
      this.level.loungeDoor.fall(this.loungeK);
      if (this.loungeK >= 1) this.doorDown(this.level.loungeDoor);
    }
  }

  /** A kicked door hitting the floor flat. */
  private doorDown(d: KickDoor): void {
    const pp = this.player.position;
    const at = d.at.clone().add(V(-1.1, 0.05, 0));
    this.ctx.audio.bodyThud(at.distanceTo(pp));
    this.ctx.audio.stairDoorBang();
    this.particles.concreteChips(at, V(0, 1, 0), 0x8a8a84);
    this.particles.concreteChips(at.clone().add(V(0.6, 0, 0)), V(0, 1, 0), 0x8a8a84);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(0.5 - at.distanceTo(pp) / 20, 0, 0.4));
  }

  /** What E would do where he is now (the crate, a door, the hatch, a door that won't open), and doing it. */
  private updateUse(): void {
    const { input } = this.ctx;
    const p = this.player;
    const L = this.level;
    if (!p.alive || p.cinematic || this.climbT >= 0 || this.doorKick.engaged) {
      this.setPrompt(null);
      return;
    }
    const eye = p.camera.position;
    const look = p.camera.getWorldDirection(new THREE.Vector3());
    const facing = (at: THREE.Vector3, r: number): boolean => {
      const to = at.clone().sub(eye);
      const d = to.length();
      return d < r && to.normalize().dot(look) > 0.55;
    };
    let prompt: string | null = null;
    let act: (() => void) | null = null;
    if (!this.hasGuns && facing(L.crate.at.clone().add(V(0, 0.5, 0)), 2.2)) {
      prompt = '[ E ] TAKE THEM';
      act = () => {
        this.takeGuns();
        this.stage = 'kick';
        this.stageT = 0;
        this.setObjective('');
      };
    } else if (this.stage === 'hall' && (this.doorK.get(L.b7Door) ?? 0) === 0 && !this.doorOpening.has(L.b7Door) && facing(L.b7Door.at.clone().add(V(0, 1.1, 0)), 2.0)) {
      prompt = '[ E ] OPEN';
      act = () => {
        this.doorOpening.add(L.b7Door);
        this.ctx.audio.doorOpen();
        this.stage = 'b7';
        this.setObjective('');
      };
    } else if (this.loungeK < 0 && this.stage === 'b7' && facing(L.loungeDoor.at.clone().add(V(0, 1.1, 0)), 1.9)) {
      prompt = '[ E ] KICK IT IN';
      act = () => {
        this.doorKick.start();
        this.ctx.audio.effortGrunt(0.6);
      };
    } else if (L.hatch.stand.containsPoint(p.position.clone().add(V(0, 0.1, 0)))) {
      prompt = '[ E ] CLIMB UP';
      act = () => this.climb();
    } else {
      for (const s of L.stuck) {
        if (facing(s.clone().add(V(0, 1.1, 0)), 1.7)) {
          prompt = '[ E ] OPEN';
          act = () => {
            this.ctx.audio.ventRattle(0);
            this.ctx.audio.stairDoorBang();
            this.shake = Math.max(this.shake, 0.1);
            this.hud.setPrompt('IT WON\'T BUDGE');
            this.promptOn = 'IT WON\'T BUDGE';
          };
          break;
        }
      }
    }
    if (this.promptOn === 'IT WON\'T BUDGE' && prompt === '[ E ] OPEN') prompt = 'IT WON\'T BUDGE';
    this.setPrompt(prompt);
    if (act && input.wasPressed('KeyE')) act();
  }

  /** Up through the hatch from the desk: hands up on its rim, hauled up into the duct, crouched. */
  private climb(): void {
    this.climbT = 0;
    this.climbFrom.copy(this.player.position);
    this.player.cinematic = true;
    this.ctx.audio.effortGrunt(0.8);
    this.ctx.audio.ventRattle(0);
  }

  private updateClimb(dt: number): void {
    if (this.climbT < 0) return;
    const p = this.player;
    const H = this.level.hatch;
    this.climbT += dt;
    const k = THREE.MathUtils.smoothstep(this.climbT, 0, 0.9);
    p.position.lerpVectors(this.climbFrom, H.up, k);
    p.position.y = THREE.MathUtils.lerp(this.climbFrom.y, H.up.y, THREE.MathUtils.smoothstep(this.climbT, 0, 0.6));
    p.pitch = THREE.MathUtils.lerp(0.6, -0.1, k);
    p.yaw += (H.yaw - p.yaw) * Math.min(1, dt * 4);
    p.crouching = true;
    (p as unknown as { height: number }).height = 1.05;
    p.velocity.set(0, 0, 0);
    if (this.climbT > 1.0) {
      this.climbT = -1;
      p.cinematic = false;
      this.ctx.audio.ventRattle(0);
    }
  }

  // ------------------------------------------------------------- the door coming in

  /**
   * The guns in his hands: running feet in the hall, past the glass; the lab
   * door kicked in off its hinges; Sanjay through it with his rifle on Ravi,
   * a breath from pulling the trigger — and then it's Ravi. The briefing,
   * where he stands; then he's off up the north stairs, and the hallway's
   * fights have started.
   */
  private updateKick(dt: number): void {
    const L = this.level;
    const p = this.player;
    const T = this.stageT;
    const door = L.labDoor.at;
    if (this.beat('sanjay', 0.9)) {
      const e = new Enemy(V(8.4, 0, -7), Math.PI, 6, { name: 'SANJAY', civilian: true });
      e.restyleCrew({});
      e.wearCrewKit();
      e.setSerious();
      armWithAK(e);
      this.scene.add(e.root);
      this.sanjay = e;
      this.ctx.audio.enemyShout(10);
      this.walkers.push({ e, path: [V(8.0, 0, 1.5), V(7.15, 0, door.z)], speed: 5.6, done: () => this.beats.add('atDoor') });
    }
    const e = this.sanjay;
    if (!e) return;
    // At the door: the kick
    if (this.beats.has('atDoor') && !this.beats.has('kicked')) {
      if (!this.beats.has('windup')) {
        this.beats.add('windup');
        this.sanjayT = 0;
      }
      this.sanjayT += dt;
      const k = this.sanjayT;
      e.faceToward(door, dt, 20);
      e.pose = { liftR: Math.min(1, k / 0.22), lean: -0.15 * Math.min(1, k / 0.22) };
      if (k > 0.26) {
        this.beats.add('kicked');
        this.sanjayT = 0;
        this.labDoorK = 0;
        this.ctx.audio.kickImpact();
        this.ctx.audio.stairDoorBang();
        this.shake = Math.max(this.shake, 0.45);
        this.particles.concreteChips(door.clone().add(V(0, 1.1, 0)), V(-1, 0, 0), 0x8a8a84);
        // He's frozen where he stands, the camera on the door
        p.cinematic = true;
        this.letterbox.classList.add('open');
        this.startHallway(false);
        e.pose = { liftR: 0.4 };
      }
      e.update(dt);
      return;
    }
    if (!this.beats.has('kicked')) {
      e.update(dt);
      return;
    }
    this.sanjayT += dt;
    const k = this.sanjayT;
    // Ravi's eyes to the doorway, then to the man in it
    const look = (at: THREE.Vector3, rate: number): void => {
      const tp = at.clone().sub(p.camera.position);
      let dy = Math.atan2(-tp.x, -tp.z) - p.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.yaw += dy * Math.min(1, dt * rate);
      p.pitch += (Math.atan2(tp.y, Math.hypot(tp.x, tp.z)) - p.pitch) * Math.min(1, dt * rate);
    };
    look(e.position.clone().add(V(0, 1.55, 0)), k < 0.4 ? 7 : 4);
    if (k < 0.25) {
      e.pose = { liftR: 0.4 * (1 - k / 0.25) };
    } else if (k < 0.9) {
      // In through it, the rifle up on him
      e.pose = null;
      const to = V(5.2, 0, door.z);
      const d = to.clone().sub(e.position).setY(0);
      if (d.length() > 0.05) e.position.addScaledVector(d.normalize(), Math.min(d.length(), 3.5 * dt));
      e.setWalk(d.length() > 0.05 ? 0.7 : 0);
      e.setAiming(true);
      e.faceToward(p.position, dt, 12);
      if (k > 0.5 && !this.beats.has('freeze')) {
        this.beats.add('freeze');
        this.dialogue.play([{ speaker: 'SANJAY', text: 'DON\'T MOVE! DON\'T YOU—', pitch: 0.92 }], () => {});
      }
    } else if (k < 2.0) {
      // The rifle on him, held
      e.setAiming(true);
      e.setWalk(0);
      e.faceToward(p.position, dt, 8);
      const aim = p.camera.position.clone().sub(e.eyePosition());
      e.setAimPitch(Math.atan2(aim.y, Math.hypot(aim.x, aim.z)));
    } else if (!this.beats.has('talk')) {
      // It's Ravi. The gun comes down.
      this.beats.add('talk');
      e.setAiming(false);
      e.setHeadLook(p.camera.position);
      e.speaking = true;
      if (this.dialogue.isActive) this.dialogue.advance();
      this.dialogue.play(
        [
          { speaker: 'SANJAY', text: '...RAVI?! Jesus — I nearly put you on the floor! We thought that portal thing ate you!', pitch: 0.92 },
          { speaker: 'SANJAY', text: 'No time. We\'re splitting up, taking this floor room by room. The boss is in one of them.', pitch: 0.92 },
          { speaker: 'SANJAY', text: 'You take B-7 — straight across the hall. Go! I\'m taking the stairs.', pitch: 0.92 }
        ],
        () => {
          p.cinematic = false;
          this.letterbox.classList.remove('open');
          this.stage = 'hall';
          this.stageT = 0;
          this.setObjective('SEARCH ROOM B-7');
          this.reachCheckpoint(1);
          e.speaking = false;
          e.setHeadLook(null);
          this.beats.add('talked');
          this.walkers.push({
            e,
            path: [V(6.9, 0, door.z), V(8.0, 0, 2), V(8.0, 0, -27.2), V(8.0, 0, -31)],
            speed: 5.4,
            done: () => {
              this.gone.add(e);
              this.sanjay = null;
            }
          });
        }
      );
    }
    if (!this.walkers.some((w) => w.e === e)) e.update(dt);
    this.updateTorch(dt, e);
  }

  private updateTorch(dt: number, e: Enemy): void {
    const want = !this.beats.has('kicked') || this.beats.has('talked') ? 0 : this.beats.has('talk') ? 0.3 : 1;
    this.torchOn += (want - this.torchOn) * Math.min(1, dt * 8);
    const m = e.muzzleWorld(Level17Scene.tmp);
    this.torch.position.copy(m);
    // Along the rifle's line (the muzzle out from the eye), or at Ravi while it's on him
    const aim = this.beats.has('talk') ? e.forwardDir(new THREE.Vector3()).setY(-0.35).add(m) : this.player.camera.position.clone().add(V(0, -0.15, 0));
    this.torch.target.position.copy(aim);
    this.torch.target.updateMatrixWorld();
    this.torch.intensity = 26 * this.torchOn;
    this.torchGlow.position.copy(m);
    (this.torchGlow.material as THREE.SpriteMaterial).opacity = this.torchOn * (this.beats.has('talk') ? 0.4 : 1);
  }

  // ------------------------------------------------------------- the hallway's fights

  /**
   * Up and down the hall: two crewmen in fistfights with guards, a grenade
   * going back and forth, the two ends shooting it out. They come running in
   * through the stairwell doors to it (or, at a checkpoint, are already at it).
   */
  private startHallway(immediate: boolean): void {
    const L = this.level;
    if (this.beats.has('hall')) return;
    this.beats.add('hall');
    const north = V(8.0, 0, -30.5);
    const south = V(8.0, 0, 30.5);
    const through = (from: THREE.Vector3): THREE.Vector3 => V(from.x, 0, Math.sign(from.z) * 26.8);
    const run = (e: Enemy, from: THREE.Vector3, to: THREE.Vector3, delay: number, done: () => void): void => {
      if (immediate) {
        e.position.copy(to);
        done();
        return;
      }
      e.position.copy(from);
      this.gone.add(e);
      this.later(delay, () => {
        this.gone.delete(e);
        this.walkers.push({ e, path: [through(from), to], speed: 5.2 + Math.random() * 0.6, done });
      });
    };
    const hooks: FightHooks = {
      thrown: () => this.ctx.audio.punchSwish(),
      landed: (_a, victim, at, dir, head) => {
        this.ctx.audio.distantPunch(at.distanceTo(this.player.position), head);
        this.particles.bloodSpray(at, dir, false, 0, 0.995);
        victim.flinch(0.6);
      },
      fire: () => {}
    };
    L.brawls.forEach((b, i) => {
      const guard = new Enemy(north.clone(), 0, 80 + i, { name: 'EC SECURITY' });
      armWithAK(guard);
      const crew = new Enemy(south.clone(), Math.PI, 90 + i, { name: CREW_NAMES[(i + 3) % CREW_NAMES.length], civilian: true });
      crew.restyleCrew({ cap: i === 0 });
      crew.wearCrewKit();
      crew.setFurious();
      for (const e of [guard, crew]) this.scene.add(e.root);
      for (const p of guard.parts) L.shootables.push(p);
      this.crew.push(crew, guard);
      let arrived = 0;
      const meet = (): void => {
        if (++arrived < 2) return;
        this.brawls.push({ b: new Brawl(guard, crew, b.centre, b.yaw, hooks), crew, guard, t: 7 + i * 5 });
      };
      run(guard, north, b.centre.clone().add(V(0, 0, -0.7)), 0.3 + i * 0.8, meet);
      run(crew, south, b.centre.clone().add(V(0, 0, 0.7)), 0.5 + i * 1.1, meet);
    });
    // The far ends: two guards behind their table, shooting it out with two crew behind theirs
    for (const [x, z, crewSide] of [
      [7.2, -23.6, false],
      [9.0, -24.4, false],
      [7.1, 21.6, true],
      [9.1, 22.4, true]
    ] as [number, number, boolean][]) {
      const e = new Enemy(crewSide ? south.clone() : north.clone(), crewSide ? Math.PI : 0, crewSide ? 70 + x : 50 + x, crewSide ? { name: 'CREW', civilian: true } : { name: 'EC SECURITY' });
      if (crewSide) {
        e.restyleCrew({});
        e.wearCrewKit();
      }
      armWithAK(e);
      this.scene.add(e.root);
      this.crew.push(e);
      if (!crewSide) for (const p of e.parts) L.shootables.push(p);
      const gn = { e, crew: crewSide, t: Math.random(), on: false };
      this.gunners.push(gn);
      run(e, crewSide ? south : north, V(x, 0, z), 0.1 + Math.random() * 0.8, () => {
        e.setKneeling(true);
        e.faceToward(V(x, 0, crewSide ? -30 : 30), 1, 100);
        gn.on = true;
      });
    }
    // The grenade: crew at the south table, a guard at the north one
    const dc = new Enemy(south.clone(), Math.PI, 99, { name: 'TOMMY', civilian: true });
    dc.restyleCrew({ cap: false });
    dc.wearCrewKit();
    const dg = new Enemy(north.clone(), 0, 98, { name: 'EC SECURITY' });
    armWithAK(dg);
    for (const e of [dc, dg]) {
      this.scene.add(e.root);
      this.crew.push(e);
    }
    for (const p of dg.parts) L.shootables.push(p);
    const nade = grenadeModel();
    nade.visible = false;
    this.scene.add(nade);
    const duel = { crew: dc, guard: dg, nade, t: 0, leg: -1, from: new THREE.Vector3(), to: new THREE.Vector3(), done: false, on: 0 };
    this.duel = duel;
    const ready = (e: Enemy): void => {
      e.setKneeling(true);
      duel.on++;
    };
    run(dc, south, L.duel.crew.clone(), 1.4, () => ready(dc));
    run(dg, north, L.duel.guard.clone(), 1.0, () => ready(dg));
  }

  private updateHallway(dt: number): void {
    if (!this.beats.has('hall')) return;
    const pp = this.player.position;
    // Far from it (deep in B-7): leave it be
    if (pp.x > 16) return;
    for (const br of this.brawls) {
      if (br.b.done) continue;
      br.b.update(dt);
      br.crew.update(dt);
      br.guard.update(dt);
      br.t -= dt;
      if (!br.guard.alive) {
        br.b.end();
        continue;
      }
      if (br.t <= 0) {
        // The crewman puts him down
        br.b.end();
        const dir = br.guard.position.clone().sub(br.crew.position).setY(0.25).normalize();
        this.killEnemy(br.guard, br.guard.position.clone().add(V(0, 1.5, 0)), dir, false, true, 'head', 1.8, { wound: false });
        this.ctx.audio.punchImpact(true);
      }
    }
    // The shoot-out at the ends
    for (const g of this.gunners) {
      if (!g.on) continue;
      g.e.update(dt);
      if (!g.e.alive) continue;
      g.t -= dt;
      if (g.t > 0) continue;
      g.t = 0.25 + Math.random() * 0.6;
      const targets = this.gunners.filter((o) => o.crew !== g.crew && o.e.alive && o.on);
      const tgt = targets[Math.floor(Math.random() * targets.length)];
      const at = tgt ? tgt.e.position.clone().add(V((Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 1.2, (g.crew ? 1 : -1) * 1.6)) : V(8, 1.2, g.crew ? -26 : 26);
      g.e.faceToward(at, 1, 100);
      this.hallMuzzle(g.e);
      const m = g.e.muzzleWorld();
      this.flashHall(m, 6);
      this.particles.tracer(m, at, 0xffe0b0);
      this.particles.concreteChips(at, V(0, 0, g.crew ? 1 : -1), 0x9aa2b0);
      this.ctx.audio.enemyGunshot(m.distanceTo(pp));
    }
    this.updateDuel(dt);
  }

  /**
   * The grenade: Tommy lobs it up the hall at the guard behind the north
   * table; he snatches it up and throws it back; Tommy throws it straight
   * back again — and it goes off at the guard's feet.
   */
  private updateDuel(dt: number): void {
    const D = this.duel;
    if (!D || D.done || D.on < 2) return;
    D.crew.update(dt);
    D.guard.update(dt);
    D.t += dt;
    const legs: [number, Enemy, Enemy][] = [
      [1.5, D.crew, D.guard],
      [5.0, D.guard, D.crew],
      [8.4, D.crew, D.guard]
    ];
    const pp = this.player.position;
    for (let i = 0; i < legs.length; i++) {
      const [at, by, to] = legs[i];
      if (D.leg < i && D.t >= at) {
        if (!by.alive) {
          D.done = true;
          D.nade.visible = false;
          return;
        }
        D.leg = i;
        D.from.copy(by.position).add(V(0, 1.4, 0));
        D.to.copy(to.position).add(V((Math.random() - 0.5) * 0.6, 0.1, (by === D.crew ? 1 : -1) * 0.8));
        D.nade.visible = true;
        this.ctx.audio.grenadePin();
        if (i > 0) this.ctx.audio.enemyShout(by.position.distanceTo(pp));
        by.faceToward(to.position, 1, 100);
        this.throwT.set(by, 0);
      }
    }
    // The thrower's arm: back, then over
    for (const e of [D.crew, D.guard]) {
      const t0 = this.throwT.get(e);
      if (t0 === undefined || t0 < 0) continue;
      const k = t0 + dt;
      this.throwT.set(e, k);
      if (k < 0.22) e.pose = { handL: V(-0.18, 1.5 + k * 1.5, 0.2), curl: 1 };
      else if (k < 0.4) e.pose = { handL: V(-0.15, 1.85, 0.2 - (k - 0.22) * 4), curl: 0.2 };
      else {
        e.pose = null;
        this.throwT.set(e, -1);
      }
    }
    if (D.leg >= 0) {
      const at = legs[D.leg][0];
      const k = Math.min(1, (D.t - at) / 1.6);
      D.nade.position.lerpVectors(D.from, D.to, k);
      D.nade.position.y += Math.sin(k * Math.PI) * 3.2;
      D.nade.rotation.x += dt * 12;
      if (k >= 1 && !this.beats.has(`bounce${D.leg}`)) {
        this.beats.add(`bounce${D.leg}`);
        this.ctx.audio.grenadeBounce(D.to.distanceTo(pp));
      }
    }
    // The last one: it goes off
    if (D.leg === 2 && D.t > 8.4 + 2.2) {
      D.done = true;
      D.nade.visible = false;
      const at = D.to.clone().setY(0.4);
      this.particles.explosion(at, 3.2);
      this.particles.sparks(at, V(0, 1, 0), 18);
      this.flashHall(at.clone().setY(1.4), 24, 6);
      this.ctx.audio.explosion(at.distanceTo(pp));
      this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - at.distanceTo(pp) / 30, 0, 0.8));
      if (D.guard.alive) {
        const dir = D.guard.position.clone().sub(at).setY(0.8).normalize();
        this.killEnemy(D.guard, D.guard.position.clone().add(V(0, 1.0, 0)), dir, false, false, 'torso', 4.5);
        D.guard.launch(dir.clone().multiplyScalar(7).add(V(0, 5, 0)));
      }
      this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), 1.6);
    }
  }

  // ------------------------------------------------------------- B-7

  /** A room's guards come for him when he comes into it (or shoots into it). */
  private updateRooms(): void {
    const p = this.player.position;
    const L = this.level;
    L.rooms.forEach((r, i) => {
      if (i === 0 || i === 5 || this.woken.has(i)) return;
      if (!r.box.containsPoint(V(p.x, 1, p.z))) return;
      this.wakeRoom(i);
      if (i >= 2) this.reachCheckpoint(i);
    });
    // The man through the glass, as he comes into the offices
    if (this.thrown && this.thrownT < 0 && L.thrown.trigger.containsPoint(V(p.x, 1, p.z))) this.throwGuard();
    if (this.thrownT >= 0) {
      this.thrownT += 1 / 60;
      if (!this.beats.has('slam') && (this.thrownT > 0.9 || this.thrown!.corpseBase().z > L.thrown.to.z - 0.75)) {
        this.beats.add('slam');
        this.ctx.audio.bodyThud(0);
        this.ctx.audio.punchImpact(true);
        this.shake = Math.max(this.shake, 0.5);
        this.decals.place('blood', L.thrown.to.clone(), V(0, 0, -1), 1.3, V(0.3, -1, 0), 1.6);
        this.spatter(L.thrown.to.clone().add(V(0, 0, -0.2)), V(0, -0.2, 1), true);
      }
    }
  }

  private wakeRoom(i: number): void {
    if (this.woken.has(i)) return;
    this.woken.add(i);
    for (const g of this.guards) if (g.room === i && g.e.alive && !g.ai) this.hunt(g);
  }

  /** On him, and staying on him: no wandering, no standing about. */
  private hunt(g: Guard, gap: [number, number] = [0.65, 1.05]): void {
    g.ai = this.makeAI(g.e);
    const box = this.level.rooms[g.room]?.box;
    g.ai.hunt(this.player.position, gap, box ? () => box.containsPoint(V(this.player.position.x, 1, this.player.position.z)) : null);
  }

  /** Through the partition from the far side, fast, and into the wall by the door: nobody to be seen. */
  private throwGuard(): void {
    const e = this.thrown!;
    const L = this.level;
    this.thrownT = 0;
    const dir = L.thrown.to.clone().sub(e.position.clone().add(V(0, 1.2, 0))).normalize();
    this.killEnemy(e, e.position.clone().add(V(0, 1.2, 0)), dir, false, false, 'torso', 3);
    // Off his feet (whoever has him has him up at chest height), clear of the low wall and the desks,
    // and then straight at the wall: aimed a little high for the drop on the way
    e.hurl(L.thrown.to, 17, 0.45, 4);
    const crossing = V(e.position.x + dir.x * ((L.thrown.pane.group.position.z - e.position.z) / dir.z), 1.5, L.thrown.pane.group.position.z);
    if (!L.thrown.pane.broken) this.shatterPane(L.thrown.pane, crossing, dir);
    this.ctx.audio.glassShatter(crossing.distanceTo(this.player.position));
    this.ctx.audio.enemyScream(0.8);
  }

  // ------------------------------------------------------------- the lounge

  /** One of the night shift, as he is when the door goes in. */
  private spawnLounger(lg: LoungeGuard, i: number): void {
    const e = new Enemy(lg.pos, lg.yaw, 120 + i, { name: 'EC SECURITY' });
    armWithAK(e);
    if (i === 2) e.wearArmour();
    const gd = this.addGuard(e, 5, GUARD_HP + (i === 2 ? 2 : 0));
    if (lg.gun) e.hideWeapon();
    else e.slingWeapon(true);
    const screens = V(17.2, 1.7, 3.6);
    switch (lg.act) {
      case 'couch':
      case 'dive':
        e.setSitting(true, true);
        e.pose = { handR: V(0.15, 0.62, -0.3), handL: V(-0.15, 0.6, -0.28), curl: 0.3 };
        e.setHeadLook(screens);
        break;
      case 'armchair':
        e.setSitting(true, true);
        // Arms behind his head, leaning back
        e.pose = { handR: V(0.1, 1.72, 0.08), handL: V(-0.1, 1.72, 0.08), curl: 0.2, lean: 0.15 };
        e.setHeadLook(screens);
        break;
      case 'console':
        e.setSitting(true, true);
        e.pose = { handR: V(0.16, 0.86, -0.42), handL: V(-0.16, 0.86, -0.42), curl: 0.15 };
        e.setHeadLook(screens);
        break;
      case 'table':
        e.setSitting(true, true);
        e.pose = { handR: V(0.12, 0.9, -0.36), handL: V(-0.14, 0.82, -0.36), curl: 0.6 };
        break;
      case 'coffee':
        e.pose = { handR: V(0.1, 1.12, -0.3), handL: V(-0.1, 1.0, -0.32), curl: 0.7 };
        break;
    }
    e.setCalm();
    this.scrambles.push({ lg, gd, phase: 'idle', t: 0, delay: { couch: 0.35, dive: 0.15, armchair: 0.55, console: 0.3, coffee: 0.2, table: 0.4 }[lg.act], path: [] });
  }

  /** The boot lands: the door goes down, and the lounge scrambles. */
  private loungeDoorIn(): void {
    this.loungeK = 0;
    const at = this.level.loungeDoor.at.clone().add(V(0, 1.1, 0));
    this.ctx.audio.kickImpact();
    this.ctx.audio.stairDoorBang();
    this.shake = Math.max(this.shake, 0.6);
    this.particles.concreteChips(at, V(-1, 0, 0), 0x8a8a84);
    this.woken.add(5);
    for (const s of this.scrambles) {
      s.phase = 'startle';
      s.t = 0;
    }
    window.setTimeout(() => this.ctx.audio.enemyShout(3), 250);
    window.setTimeout(() => this.ctx.audio.enemyShout(4), 600);
  }

  /**
   * Each of them, from feet up to gun up: a start and a look at the door;
   * up out of the seat; to his gun (on the table, in the rack, against the
   * console) and a grab at it — or the one at the coffee, dropping his mug,
   * dragging his off his back; or the one who goes down behind the couch
   * first. Then they're hunting him.
   */
  private updateLounge(dt: number): void {
    const door = this.level.loungeDoor.at;
    for (const s of this.scrambles) {
      const e = s.gd.e;
      if (!e.alive) continue;
      if (s.phase === 'idle') {
        // Watching the screens: a shift in the seat now and then
        if (s.lg.act === 'table' && e.pose?.handR) e.pose.handR.y = 0.9 + Math.max(0, Math.sin(this.t * 1.3 + 2)) * 0.5;
        if (s.lg.act === 'coffee' && e.pose?.handR) e.pose.handR.y = 1.12 + Math.max(0, Math.sin(this.t * 0.9)) * 0.3;
        e.update(dt);
        continue;
      }
      if (s.phase === 'fight') continue;
      s.t += dt;
      switch (s.phase) {
        case 'startle':
          // The head round to the door, a jump, the face gone
          e.setHeadLook(door.clone().add(V(0, 1.4, 0)));
          if (s.t < dt * 1.5) {
            e.flinch(0.7);
            e.setScared();
          }
          if (s.t >= s.delay) {
            s.t = 0;
            if (s.lg.act === 'coffee') {
              // Mug dropped, his rifle off his back
              e.pose = null;
              s.phase = 'unsling';
            } else {
              e.setSitting(false);
              e.pose = s.lg.act === 'armchair' ? { lean: -0.2 } : null;
              s.phase = 'rise';
            }
          }
          break;
        case 'rise':
          if (e.standing || s.t > 0.55) {
            s.t = 0;
            e.pose = null;
            if (s.lg.act === 'dive') {
              s.path = [V(20.12, 0, 2.3)];
              s.phase = 'go';
            } else if (s.lg.gunAt) {
              s.path = {
                couch: [s.lg.gunAt],
                armchair: [V(19.2, 0, 5.3), s.lg.gunAt],
                console: [V(18.35, 0, 5.3), s.lg.gunAt],
                table: [s.lg.gunAt],
                coffee: [],
                dive: []
              }[s.lg.act].map((v) => v.clone());
              s.phase = 'go';
            }
          }
          break;
        case 'go': {
          const to = s.path[0];
          const d = to.clone().sub(e.position).setY(0);
          if (d.length() < 0.12) {
            s.path.shift();
            if (!s.path.length) {
              s.t = 0;
              e.setWalk(0);
              e.setRun(false);
              s.phase = s.lg.act === 'dive' ? 'duck' : 'grab';
            }
          } else {
            e.position.addScaledVector(d.normalize(), Math.min(d.length(), 4.4 * dt));
            e.faceToward(to, dt, 14);
            e.setWalk(1);
            e.setRun(true);
          }
          break;
        }
        case 'grab': {
          // Down for it, hand out to it, up with it
          const reach = s.lg.gun!.getWorldPosition(new THREE.Vector3());
          e.faceToward(reach, dt, 14);
          const k = Math.sin(Math.min(1, s.t / 0.42) * Math.PI);
          const low = reach.y < 0.6;
          e.pose = { crouch: low ? k * 0.6 : k * 0.2, handR: V(0.12, low ? 0.9 - k * 0.3 : 0.95, -0.3 - k * 0.25), curl: 0.6 };
          if (s.t > 0.21 && s.lg.gun!.visible) {
            s.lg.gun!.visible = false;
            e.showWeapon();
            this.ctx.audio.magStrike();
          }
          if (s.t > 0.42) this.fight(s);
          break;
        }
        case 'unsling':
          e.faceToward(door, dt, 10);
          if (s.t > 0.05 && !this.beats.has('mug')) {
            this.beats.add('mug');
            this.ctx.audio.glassShatter(e.position.distanceTo(this.player.position) + 4);
          }
          if (s.t > 0.3) {
            e.slingWeapon(false);
            this.fight(s);
          }
          break;
        case 'duck':
          // Down behind the couch, getting his gun off his back
          e.pose = { crouch: 0.85 };
          e.faceToward(door, dt, 8);
          if (s.t > 0.5) e.slingWeapon(false);
          if (s.t > 1.0) {
            e.pose = null;
            this.fight(s);
          }
          break;
      }
      e.update(dt);
    }
  }

  private fight(s: Scramble): void {
    s.phase = 'fight';
    const e = s.gd.e;
    e.pose = null;
    e.setHeadLook(null);
    e.setSerious();
    this.hunt(s.gd, [0.8, 1.25]);
  }

  private makeAI(e: Enemy): EnemyAI {
    return new EnemyAI(e, {
      player: this.player,
      waypoints: this.level.waypoints,
      occluders: this.level.occluders,
      colliders: this.level.colliders,
      bus: this.ctx.bus,
      audio: this.ctx.audio,
      enemyFire: (x) => this.enemyFire(x)
    });
  }

  private reachCheckpoint(n: number): void {
    n = Math.min(4, n);
    if (n > this.checkpoint) this.checkpoint = n;
  }

  /** The lounge quiet: Sanjay on the radio — the boss isn't on this floor. */
  private updateEnd(): void {
    if (this.stage === 'end' || !this.player.alive) return;
    if (!this.woken.has(5)) return;
    if (this.guards.some((g) => g.room === 5 && g.e.alive)) return;
    this.stage = 'end';
    this.stageT = 0;
    this.setObjective('');
    this.ctx.audio.radioChirp(0);
    window.setTimeout(() => {
      this.dialogue.play(
        [
          { speaker: 'SANJAY (RADIO)', text: 'Ravi — it\'s Sanjay. He\'s not in the B rooms. None of them.', pitch: 0.92 },
          { speaker: 'SANJAY (RADIO)', text: 'Somebody saw him on the stairs — he\'s going up. The roof. His jet!', pitch: 0.92 },
          { speaker: 'SANJAY (RADIO)', text: 'Get up there. We\'re right behind you.', pitch: 0.92 }
        ],
        () => {
          this.fadeEl.style.transition = 'opacity 1.4s';
          this.fadeEl.style.background = '#000';
          this.fadeEl.style.opacity = '1';
          window.setTimeout(() => (this.card.style.opacity = '1'), 1200);
          window.setTimeout(() => this.ctx.bus.emit(Events.Level17Complete), 6500);
        }
      );
    }, 900);
  }

  // ------------------------------------------------------------- deaths

  protected absorbHit(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, part: string): boolean {
    const g = this.guardOf.get(enemy);
    if (!g || shooter !== null || part === 'head') return false;
    g.hp--;
    if (g.hp <= 0) return false;
    // Hit, still up: he jerks, he bleeds, he's angrier
    enemy.flinch(1);
    this.spatter(point, dir, false);
    this.ctx.audio.fleshHit();
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
    if (g.room !== 5) this.wakeRoom(g.room);
    return true;
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart?: string,
    impulseScale = 1,
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    if (!enemy.alive) return;
    enemy.pose = null;
    // (the Uzis throw a man about: every round in a stream is a shove)
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', byPlayer ? impulseScale * 1.4 : impulseScale, opts);
    if (byPlayer) this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    const g = this.guardOf.get(enemy);
    if (g) {
      g.ai?.dispose();
      g.ai = null;
    }
    this.ctx.bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: byPlayer ? 'RAVI' : 'THE CREW' });
  }

  // ------------------------------------------------------------- the frame

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    const p = this.player;
    this.t += dt;
    this.stageT += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at > this.t) continue;
      const fn = this.timers[i].fn;
      this.timers.splice(i, 1);
      fn();
    }
    const playable = p.alive && !this.dead && this.stage !== 'arrive' && this.stage !== 'end';
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();

    // The knife, F, as everywhere
    const grab = this.guards.filter((g) => g.e.alive && g.ai).map((g) => g.e);
    this.stepTakedown(dt, grab, playable && this.uzis.reloadT < 0 && this.climbT < 0 && !this.doorKick.engaged, (on) => this.hud.setTakedownHint(on));
    this.uzis.shown = this.hasGuns && !this.inTakedown && p.alive && !this.doorKick.engaged;

    if (this.stage === 'arrive') this.updateArrival(dt);
    p.aiming = false;
    p.update(dt, this.level.colliders);
    this.holdTakedown();
    this.doorKick.update(dt);
    this.doorKick.applyCamera(p);
    this.updateClimb(dt);
    this.updateRunners(dt);
    this.updateNades(dt);
    if (this.stage === 'kick' || this.sanjay) this.updateKick(dt);
    this.updateWalkers(dt);
    this.updateStairs(dt);
    this.updateHallway(dt);
    this.updateRooms();
    this.updateLounge(dt);
    this.updateUse();
    this.updateDoors(dt);
    this.updateEnd();

    // Everyone in B-7 (those out of sight and not yet after him aren't animated)
    for (const g of this.guards) {
      g.ai?.update(dt);
      if (g.room === 5 && this.scrambles.some((s) => s.gd === g && s.phase !== 'fight')) continue;
      if (!g.ai && g.e.alive && !g.e.root.visible) continue;
      this.tick(g.e, dt);
    }
    if (this.thrown) this.tick(this.thrown, dt);
    for (const c of this.corpses) if (c.root.visible || !c.settled) c.update(dt);
    this.updateSight(dt);

    // The guns
    const canFire = playable && input.pointerLocked && this.hasGuns && !this.inTakedown && this.climbT < 0 && !this.dialogue.isActive && !this.doorKick.engaged && this.stage !== 'kick';
    this.updateGuns(dt, canFire);
    const speed = p.currentSpeed;
    this.uzis.update(dt, { dx: 0, dy: 0 }, this.t * (5 + speed * 1.4), speed);
    this.reticle.classList.toggle('on', this.hasGuns && this.uzis.raise > 0.5 && p.alive && !this.inTakedown);

    // The camera: the takedown's lens, and the shake
    const targetFov = 74 - 10 * this.takedownCinema;
    this.hud.setCinematic(this.takedownCinema > 0.5);
    if (Math.abs(p.camera.fov - targetFov) > 0.01) {
      p.camera.fov = targetFov;
      p.camera.updateProjectionMatrix();
    }
    if (this.shake > 0) {
      p.camera.position.x += (Math.random() - 0.5) * this.shake * 0.06;
      p.camera.position.y += (Math.random() - 0.5) * this.shake * 0.06;
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    // The lounge's camera feeds, one redrawn every tenth of a second while they can be seen
    this.feedT += dt;
    if (this.feedT > 0.1 && this.seeing.has('lounge')) {
      this.feedT = 0;
      const f = this.level.lounge.feeds[this.feedK++ % this.level.lounge.feeds.length];
      drawFeed(f.g, f.k, this.t);
      f.tex.needsUpdate = true;
    }
    for (const f of this.level.flickering) f.update(dt);
    this.dialogue.update(dt);
    this.hud.setHealth(p.health, p.regenProgress);
    for (const g of this.level.glassPanes) g.update(dt);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    input.endFrame();
  }

  /** One true the first frame past `at` seconds into the stage. */
  private beat(name: string, at: number): boolean {
    if (this.beats.has(name) || this.stageT < at) return false;
    this.beats.add(name);
    return true;
  }

  private tick(e: Enemy, dt: number): void {
    e.update(dt);
    if (!e.alive && e.settled && !this.pooled.has(e)) {
      this.pooled.add(e);
      this.poolUnder(e);
    }
  }

  // ---------------------------------------------------------------- input

  private onClick(): void {
    if (this.dead) {
      this.ctx.bus.emit(Events.RestartLevel17, { checkpoint: this.checkpoint });
      return;
    }
    if (this.dialogue.isActive) this.dialogue.advance();
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dead) {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.ctx.bus.emit(Events.RestartLevel17, { checkpoint: this.checkpoint });
      return;
    }
    if (this.dialogue.isActive && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) this.dialogue.advance();
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }
}
