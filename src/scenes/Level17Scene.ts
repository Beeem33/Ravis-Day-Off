import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level17Builder, type Level17Data, type Door } from '../environment/Level17Builder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { armWithAK } from '../entities/AkModel';
import { Brawl, type FightHooks } from '../entities/Skirmish';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { grenade as grenadeModel } from '../environment/VanProps';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';

/**
 * Level 17 — THE B WING. Home through the receiver into a dead lab on the
 * Collective's floor, the night his coworkers come for the boss: the horde
 * past the glass, two Uzis in a crate, the briefing at the door, the fights
 * up and down the hallway, and room B-7 — five tight rooms, the way through
 * them his to find.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** Each Uzi: rounds a second, a magazine. */
const UZI_RATE = 20;
const UZI_MAG = 32;
/** A guard takes this many rounds to the body (one to the head). */
const GUARD_HP = 3;
const CREW_NAMES = ['MARCUS', 'OWEN', 'NIKHIL', 'TOMMY', 'RAJ', 'DEV', 'PRIYA', 'KEVIN', 'ARJUN', 'LEO', 'SAM'];

type Stage = 'arrive' | 'guns' | 'door' | 'brief' | 'hall' | 'b7' | 'end';

interface Guard {
  e: Enemy;
  room: number;
  hp: number;
  ai: EnemyAI | null;
}

interface Runner {
  e: Enemy;
  z0: number;
  x: number;
  speed: number;
  fireT: number;
  out: THREE.Vector3 | null;
  /** The room he peels off into (past the lab's windows), or none: on up the hall. */
  door: THREE.Vector3 | null;
  gone: boolean;
}

export class Level17Scene extends CombatScene<Level17Data> {
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;
  private uzis!: DualUziViewmodel;
  private stage: Stage = 'arrive';
  private t = 0;
  private stageT = 0;
  private beats = new Set<string>();
  private dead = false;
  private checkpoint: number;
  private shake = 0;
  private hemi!: THREE.HemisphereLight;

  private guards: Guard[] = [];
  private guardOf = new Map<Enemy, Guard>();
  private crew: Enemy[] = [];
  private runners: Runner[] = [];
  private sanjay: Enemy | null = null;
  private brawls: { b: Brawl; crew: Enemy; guard: Enemy; t: number }[] = [];
  private gunners: { e: Enemy; crew: boolean; t: number }[] = [];
  private duel: { crew: Enemy; guard: Enemy; nade: THREE.Group; t: number; leg: number; from: THREE.Vector3; to: THREE.Vector3; done: boolean } | null = null;
  private pooled = new Set<Enemy>();
  private corpses: Enemy[] = [];
  private thrown: Enemy | null = null;
  private thrownT = -1;
  private woken = new Set<number>();

  // The guns
  private ammo: Record<UziSide, number> = { l: UZI_MAG, r: UZI_MAG };
  private cd: Record<UziSide, number> = { l: 0, r: 0 };
  private heat = 0;
  /** A reload under way: the mags go in when the viewmodel's animation ends. */
  private reloadPending = false;
  private reticle!: HTMLElement;
  private retL!: HTMLElement;
  private retR!: HTMLElement;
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
    this.scene.background = new THREE.Color(0x020304);
    this.scene.fog = new THREE.Fog(0x020304, 10, 46);
    this.level = new Level17Builder().build();
    this.scene.add(this.level.group);
    this.hemi = new THREE.HemisphereLight(0x8090a8, 0x101214, 0.32);
    this.scene.add(this.hemi);
    this.world = this.createPhysicsWorld(this.level.colliders);
    const L = this.level;
    const start = this.startPose();
    this.player = new FPSPlayer(start.pos, start.yaw, input, audio, bus);
    this.ragdollOnDeath(() => null);
    this.scene.add(this.player.camera);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene, { lit: true });
    this.setupTakedown();
    this.uzis = new DualUziViewmodel(this.player.camera);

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
      this.scene.add(e.root);
      for (const p of e.parts) L.shootables.push(p);
      const gd: Guard = { e, room: g.room, hp: GUARD_HP + (i % 4 === 1 ? 2 : 0), ai: null };
      this.guards.push(gd);
      this.guardOf.set(e, gd);
    });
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
    this.setDoor(L.labDoor, 1);
    if (cp >= 2) this.setDoor(L.b7Door, 1);
    this.stage = cp >= 2 ? 'b7' : 'hall';
    if (cp === 1) this.startHallway();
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
    // The Uzis' sight: an arc each side (the left gun's, the right's) round a pinprick
    if (!document.getElementById('uzi-ret-css')) {
      const s = document.createElement('style');
      s.id = 'uzi-ret-css';
      s.textContent = `
        .uzi-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6;display:none}
        .uzi-ret.on{display:block}
        .uzi-ret i{position:absolute;top:-13px;width:26px;height:26px;border-radius:50%;border:2px solid transparent;box-shadow:none;filter:drop-shadow(0 0 2px rgba(0,0,0,.95))}
        .uzi-ret i.l{border-left-color:#fff}
        .uzi-ret i.r{border-right-color:#fff}
        .uzi-ret i.hot.l{border-left-color:#ffc070}
        .uzi-ret i.hot.r{border-right-color:#ffc070}
        .uzi-ret b{position:absolute;left:-1px;top:-1px;width:2px;height:2px;background:#fff;border-radius:50%;box-shadow:0 0 2px #000}
        .uzi-ret s{position:absolute;top:-1px;height:2px;width:5px;background:#fff;box-shadow:0 0 2px #000}
        body[data-gun="uzi"] .crosshair{display:none}`;
      document.head.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'uzi-ret';
    r.innerHTML = '<i class="l"></i><i class="r"></i><s class="sl"></s><s class="sr"></s><b></b>';
    this.ctx.uiRoot.appendChild(r);
    this.reticle = r;
    this.retL = r.querySelector('i.l')!;
    this.retR = r.querySelector('i.r')!;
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

  // ------------------------------------------------------------- the arrival

  /**
   * Out of the receiver in a white flash, into the dark lab; a breath; then
   * his head turns to the right, to the glass — and down the hallway past it
   * comes the whole floor, his coworkers, running, firing up the hall,
   * shouting. Then it's his.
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
    // The horde: lined up beyond the south end of the hallway, staggered
    const H = this.level.horde;
    for (let i = 0; i < 11; i++) {
      const x = H.x[0] + ((i * 0.73) % 1) * (H.x[1] - H.x[0]);
      const z0 = 16 + i * 1.5 + Math.random();
      const e = new Enemy(V(x, 0, z0), 0, 60 + i, { name: CREW_NAMES[i % CREW_NAMES.length], civilian: true });
      e.restyleCrew({ cap: i % 3 !== 0, glasses: i % 4 === 1 });
      e.wearCrewKit();
      e.setFurious();
      armWithAK(e);
      this.scene.add(e.root);
      this.crew.push(e);
      this.runners.push({ e, z0, x, speed: 5.2 + Math.random() * 1.2, fireT: Math.random() * 0.5, out: null, door: i % 3 === 0 ? H.doors[0] : null, gone: false });
    }
  }

  private updateArrival(dt: number): void {
    const p = this.player;
    const T = this.stageT;
    const yawFront = 0;
    const yawRight = -Math.PI / 2 + 0.05;
    const turn = THREE.MathUtils.smoothstep(T, 2.4, 3.6) - THREE.MathUtils.smoothstep(T, 8.4, 9.4);
    p.yaw = yawFront + (yawRight - yawFront) * turn;
    p.pitch = -0.05 + turn * 0.04;
    // The lab's own sounds in the first seconds
    if (this.beat('flick', 0.4)) this.ctx.audio.ventRattle(4);
    if (this.beat('shout', 3.0)) this.ctx.audio.enemyShout(8);
    if (T > 9.6) {
      this.stage = 'guns';
      this.stageT = 0;
      p.cinematic = false;
      this.letterbox.classList.remove('open');
      this.setObjective('TAKE WHAT\'S IN THE CRATE');
    }
  }

  /** The horde, down the hall south to north: firing up it as they go; at the far end they split into the rooms. */
  private updateRunners(dt: number): void {
    const H = this.level.horde;
    const pp = this.player.position;
    for (const r of this.runners) {
      if (r.gone) continue;
      const e = r.e;
      if (this.stage === 'arrive' && this.stageT < 0.8) continue;
      if (!r.out) {
        e.position.z -= r.speed * dt;
        e.position.x = r.x + Math.sin(this.t * 3 + r.z0) * 0.15;
        e.faceToward(V(e.position.x, 0, e.position.z - 10), dt, 10);
        e.setWalk(1);
        e.setRun(true);
        // Firing up the hall as they run
        r.fireT -= dt;
        if (r.fireT <= 0 && e.position.z < 28) {
          r.fireT = 0.12 + Math.random() * 0.35;
          const m = e.muzzleWorld();
          const end = V(e.position.x + (Math.random() - 0.5) * 2.5, 0.6 + Math.random() * 2, H.to - 1);
          e.flashMuzzle();
          this.particles.tracer(m, end, 0xffe0b0);
          this.ctx.audio.enemyGunshot(m.distanceTo(pp));
          if (Math.random() < 0.3) this.particles.concreteChips(end, V(0, 0, 1), 0x9aa2b0);
        }
        if (Math.random() < dt * 0.6) this.ctx.audio.enemyShout(e.position.distanceTo(pp));
        // At the doors: some peel off into the rooms
        if (r.door && Math.abs(r.door.z - e.position.z) < 0.4) r.out = r.door.clone();
        if (e.position.z < H.to) r.gone = true;
      } else {
        const to = r.out.clone().sub(e.position).setY(0);
        if (to.length() < 0.3) r.gone = true;
        else {
          e.position.addScaledVector(to.normalize(), r.speed * dt);
          e.faceToward(r.out, dt, 10);
        }
      }
      if (r.gone) e.root.visible = false;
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
    const p = this.player;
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
    void p;
    // The sight: each arc out with that gun's spread and its kick, warm while it's hot
    const spread = 7 + this.heat * 10;
    this.retL.style.left = `${-13 - spread - this.retFlash.l * 5}px`;
    this.retR.style.left = `${-13 + spread + this.retFlash.r * 5}px`;
    this.retL.classList.toggle('hot', this.retFlash.l > 0.3);
    this.retR.classList.toggle('hot', this.retFlash.r > 0.3);
    (this.reticle.querySelector('.sl') as HTMLElement).style.left = `${-9 - spread - this.retFlash.l * 4}px`;
    (this.reticle.querySelector('.sr') as HTMLElement).style.left = `${4 + spread + this.retFlash.r * 4}px`;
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
    a.magStrike();
    window.setTimeout(() => a.magStrike(), 700);
    window.setTimeout(() => a.boltBack(), 1150);
    window.setTimeout(() => a.boltForward(), 1350);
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
  }

  /** What E would do where he is now (the crate, a door, the hatch, a door that won't open), and doing it. */
  private updateUse(): void {
    const { input } = this.ctx;
    const p = this.player;
    const L = this.level;
    if (!p.alive || p.cinematic || this.climbT >= 0) {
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
        this.stage = 'door';
        this.setObjective('');
      };
    } else if (this.hasGuns && (this.doorK.get(L.labDoor) ?? 0) === 0 && !this.doorOpening.has(L.labDoor) && facing(L.labDoor.at.clone().add(V(0, 1.1, 0)), 2.0)) {
      prompt = '[ E ] OPEN';
      act = () => this.openLabDoor();
    } else if (this.stage === 'hall' && (this.doorK.get(L.b7Door) ?? 0) === 0 && !this.doorOpening.has(L.b7Door) && facing(L.b7Door.at.clone().add(V(0, 1.1, 0)), 2.0)) {
      prompt = '[ E ] OPEN';
      act = () => {
        this.doorOpening.add(L.b7Door);
        this.ctx.audio.doorOpen();
        this.stage = 'b7';
        this.setObjective('');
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

  private openLabDoor(): void {
    const L = this.level;
    this.doorOpening.add(L.labDoor);
    this.ctx.audio.doorOpen();
    this.stage = 'brief';
    this.stageT = 0;
    this.startHallway();
    // Sanjay, coming at a run up the hall
    const e = new Enemy(L.brief.from, 0, 6, { name: 'SANJAY', civilian: true });
    e.restyleCrew({});
    e.wearCrewKit();
    e.setSerious();
    armWithAK(e);
    this.scene.add(e.root);
    this.sanjay = e;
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

  // ------------------------------------------------------------- the briefing

  private updateBrief(dt: number): void {
    const e = this.sanjay;
    const L = this.level;
    if (!e) return;
    if (this.stageT < 0.6) return;
    const to = L.brief.stand.clone().sub(e.position).setY(0);
    if (!this.beats.has('talk')) {
      if (to.length() > 0.25) {
        e.position.addScaledVector(to.normalize(), Math.min(to.length(), 4.8 * dt));
        e.setWalk(1);
        e.setRun(true);
        e.faceToward(L.brief.stand, dt, 8);
      } else {
        e.setWalk(0);
        e.setRun(false);
        this.beats.add('talk');
        this.player.cinematic = true;
        this.letterbox.classList.add('open');
        this.dialogue.play(
          [
            { speaker: 'SANJAY', text: 'RAVI?! You\'re alive — we thought that portal thing ate you!', pitch: 0.92 },
            { speaker: 'SANJAY', text: 'No time. We\'re splitting up and taking this floor room by room. The boss is in one of them.', pitch: 0.92 },
            { speaker: 'SANJAY', text: 'You take B-7 — across the hall, there. Go! I\'ve got B-5.', pitch: 0.92 }
          ],
          () => {
            this.player.cinematic = false;
            this.letterbox.classList.remove('open');
            this.stage = 'hall';
            this.stageT = 0;
            this.setObjective('SEARCH ROOM B-7');
            this.reachCheckpoint(1);
          }
        );
      }
    } else if (this.stage === 'brief') {
      e.faceToward(this.player.position, dt, 6);
      // He looks Ravi over while he talks
      e.setHeadLook(this.player.camera.position);
      // Ravi looks at him
      const tp = e.position.clone().add(V(0, 1.55, 0)).sub(this.player.camera.position);
      const want = Math.atan2(-tp.x, -tp.z);
      let dy = want - this.player.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.player.yaw += dy * Math.min(1, dt * 4);
      this.player.pitch += (Math.atan2(tp.y, Math.hypot(tp.x, tp.z)) - this.player.pitch) * Math.min(1, dt * 4);
    }
    // Gone: off at a run to B-5
    if (this.stage !== 'brief' && this.beats.has('talk')) {
      const door = L.horde.doors[0];
      const d = door.clone().sub(e.position).setY(0);
      if (d.length() < 0.4) {
        e.root.visible = false;
        this.sanjay = null;
      } else {
        e.position.addScaledVector(d.normalize(), 5.2 * dt);
        e.setWalk(1);
        e.setRun(true);
        e.setHeadLook(null);
        e.faceToward(door, dt, 10);
      }
    }
    e.update(dt);
  }

  // ------------------------------------------------------------- the hallway's fights

  /** Up and down the hall: two crewmen in fistfights with guards, a grenade going back and forth, the far end shooting. */
  private startHallway(): void {
    const L = this.level;
    if (this.beats.has('hall')) return;
    this.beats.add('hall');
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
      const guard = new Enemy(b.centre.clone(), b.yaw, 80 + i, { name: 'EC SECURITY' });
      armWithAK(guard);
      const crew = new Enemy(b.centre.clone(), b.yaw + Math.PI, 90 + i, { name: CREW_NAMES[(i + 3) % CREW_NAMES.length], civilian: true });
      crew.restyleCrew({ cap: i === 0 });
      crew.wearCrewKit();
      for (const e of [guard, crew]) this.scene.add(e.root);
      for (const p of guard.parts) L.shootables.push(p);
      this.crew.push(crew);
      this.brawls.push({ b: new Brawl(guard, crew, b.centre, b.yaw, hooks), crew, guard, t: 7 + i * 5 });
    });
    // The far end: two guards behind their table, shooting it out with two crew behind theirs
    for (const [x, z, crewSide] of [
      [7.2, -23.6, false],
      [9.0, -24.4, false],
      [7.1, 21.6, true],
      [9.1, 22.4, true]
    ] as [number, number, boolean][]) {
      const e = new Enemy(V(x, 0, z), crewSide ? Math.PI : 0, crewSide ? 70 + x : 50 + x, crewSide ? { name: 'CREW', civilian: true } : { name: 'EC SECURITY' });
      if (crewSide) {
        e.restyleCrew({});
        e.wearCrewKit();
        this.crew.push(e);
      }
      armWithAK(e);
      e.setKneeling(true);
      this.scene.add(e.root);
      if (!crewSide) for (const p of e.parts) L.shootables.push(p);
      this.gunners.push({ e, crew: crewSide, t: Math.random() });
    }
    // The grenade: crew at the south table, a guard at the north one
    const dc = new Enemy(L.duel.crew.clone(), Math.PI, 99, { name: 'TOMMY', civilian: true });
    dc.restyleCrew({ cap: false });
    dc.wearCrewKit();
    const dg = new Enemy(L.duel.guard.clone(), 0, 98, { name: 'EC SECURITY' });
    armWithAK(dg);
    for (const e of [dc, dg]) {
      this.scene.add(e.root);
      e.setKneeling(true);
    }
    for (const p of dg.parts) L.shootables.push(p);
    this.crew.push(dc);
    const nade = grenadeModel();
    nade.visible = false;
    this.scene.add(nade);
    this.duel = { crew: dc, guard: dg, nade, t: 0, leg: -1, from: new THREE.Vector3(), to: new THREE.Vector3(), done: false };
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
      g.e.update(dt);
      if (!g.e.alive) continue;
      g.t -= dt;
      if (g.t > 0) continue;
      g.t = 0.25 + Math.random() * 0.6;
      const targets = this.gunners.filter((o) => o.crew !== g.crew && o.e.alive);
      const tgt = targets[Math.floor(Math.random() * targets.length)];
      const at = tgt ? tgt.e.position.clone().add(V((Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 1.2, (g.crew ? 1 : -1) * 1.6)) : V(8, 1.2, g.crew ? -26 : 26);
      g.e.faceToward(at, 1, 100);
      g.e.flashMuzzle();
      const m = g.e.muzzleWorld();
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
    if (!D || D.done) return;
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
      this.ctx.audio.explosion(at.distanceTo(pp));
      this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - at.distanceTo(pp) / 30, 0, 0.8));
      if (D.guard.alive) {
        const dir = D.guard.position.clone().sub(at).setY(0.8).normalize();
        this.killEnemy(D.guard, D.guard.position.clone().add(V(0, 1.0, 0)), dir, false, false, 'torso', 4.5);
        D.guard.launch(dir.clone().multiplyScalar(7).add(V(0, 5, 0)));
      }
      // Scorch on the floor
      this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), 1.6);
    }
  }

  // ------------------------------------------------------------- B-7

  /** A room's guards wake when he comes into it (or shoots in it). */
  private updateRooms(): void {
    const p = this.player.position;
    const L = this.level;
    L.rooms.forEach((r, i) => {
      if (i === 0 || this.woken.has(i)) return;
      if (!r.box.containsPoint(V(p.x, 1, p.z))) return;
      this.woken.add(i);
      for (const g of this.guards) if (g.room === i && g.e.alive && !g.ai) g.ai = this.makeAI(g.e);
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

  /** The last room quiet: Sanjay on the radio — the boss isn't on this floor. */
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
    if (!g.ai) {
      g.ai = this.makeAI(enemy);
      this.woken.add(g.room);
    }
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
    const playable = p.alive && !this.dead && this.stage !== 'arrive' && this.stage !== 'end';
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();

    // The knife, F, as everywhere
    const grab = this.guards.filter((g) => g.e.alive && g.ai).map((g) => g.e);
    this.stepTakedown(dt, grab, playable && this.uzis.reloadT < 0 && this.climbT < 0, (on) => this.hud.setTakedownHint(on));
    this.uzis.shown = this.hasGuns && !this.inTakedown && p.alive;

    if (this.stage === 'arrive') this.updateArrival(dt);
    p.aiming = false;
    p.update(dt, this.level.colliders);
    this.holdTakedown();
    this.updateClimb(dt);
    this.updateRunners(dt);
    if (this.stage === 'brief' || this.sanjay) this.updateBrief(dt);
    this.updateHallway(dt);
    this.updateRooms();
    this.updateUse();
    this.updateDoors(dt);
    this.updateEnd();

    // Everyone in B-7
    for (const g of this.guards) {
      g.ai?.update(dt);
      this.tick(g.e, dt);
    }
    if (this.thrown) this.tick(this.thrown, dt);
    for (const c of this.corpses) c.update(dt);

    // The guns
    const canFire = playable && input.pointerLocked && this.hasGuns && !this.inTakedown && this.climbT < 0 && !this.dialogue.isActive;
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
