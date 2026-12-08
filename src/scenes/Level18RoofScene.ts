import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level18RoofBuilder, ROOF, animateJet, updateTraffic, DawnClouds, SUN, DAWN_HAZE, JET_AT, JET_RIDE, HATCH_Z, type RoofData } from '../environment/Level18Roof';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { armWithAK } from '../entities/AkModel';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GrabTongue } from '../entities/GrabTongue';
import { FirstPersonArms, grip, type Grip } from '../entities/RaviVisual';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';
import { AlienReticle } from '../ui/AlienReticle';
import { smooth, clamp01, wrapAngle, yawPitchTo } from './cutscene';

/**
 * Level 18 part 2 — THE ROOF. Out of the stairhouse at the top of the tower
 * into the sunrise: the Collective's own runway along the roof, and on it the
 * boss's widebody, engines turning, the airstair at its door. The boss going
 * up it with his escort, the last of them turning on the top step to put a
 * burst into the deck at Ravi's feet; the door shut, the stairs driven off,
 * and the jet rolling.
 *
 * Then she rolls. No run after her: the grabber comes up on his arm where he
 * stands (he can move if he likes; he doesn't have to), and he watches her
 * go down the runway, the nose coming up. The instant her main wheels leave
 * the deck time all but stops: the roar gone under, the edges of everything
 * blurred — and a right click on the little ladder hanging out of her hold's
 * hatch. It takes hold; time comes back all at once, and she yanks him off
 * the roof after her on the end of it, dragged behind and under her through
 * the morning at her own pace, his other hand round the stem of it, up into
 * the cloud. Into Level 19, in her hold.
 *
 * Miss the moment — the click off the ladder till it's gone — and she climbs
 * away into the sun: try again from the roll.
 */

type Phase = 'door' | 'roll' | 'moment' | 'ride' | 'gone';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** When in the opening control comes to him (and she starts to roll). */
const CUT_END = 10.4;
/**
 * Her takeoff: the engines spooling up for a moment, then the power on; at
 * VR the nose comes up about the main wheels, and at LIFT_PITCH they leave
 * the deck. Once she's flying she keeps on at her own steady pace — the same
 * with him on the end of the tongue or not.
 */
const SPOOL = 1.2;
const ROLL_ACC = 5.6;
const AIR_ACC = 2.6;
const VR = 28;
const ROTATE_RATE = 0.15;
const LIFT_PITCH = 0.17;
const CLIMB_PITCH = 0.22;
/** The moment's pace, and how long (real seconds) it lasts before she's gone. */
const SLOW = 0.14;
const MOMENT_LEN = 7.5;
/** How fast the tongue goes out (m/s, real time: the one thing not slowed). */
const TONGUE_SPEED = 95;

/**
 * His right hand round the tongue's stem, just out of the grabber's mouth:
 * the anchor's −Z runs along the tongue; the fingers come over the top of it
 * from his side, the palm on it, the wrist under and to the right.
 */
const STEM_GRIP: Grip = grip([0.07, -0.06, 0.01], [-0.5, 0.86, 0.0], [-1, 0.08, 0], [0.35, -0.65, 0.68], {
  fingers: [[80, 96, 62], [82, 98, 62], [84, 98, 62], [86, 98, 62]],
  thumb: [0.62, 0.85, 0.6]
});

export class Level18RoofScene extends CombatScene<RoofData> {
  /** No quick attack up here: the grabber is the only thing in his hands. */
  static readonly noQuickMelee = true;
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;
  private phase: Phase = 'door';
  /** Real seconds in the scene, and in this phase. */
  private T = 0;
  private phaseT = 0;
  /** World seconds (slowed in the moment), and the pace they run at. */
  private wt = 0;
  private ts = 1;

  // The jet
  private jetS = 0;
  private jetV = 0;
  private jetAlt = 0;
  private jetPitch = 0;
  private rollT = -1;
  /** Since the nose came up (−1 till VR), and since the wheels left the deck (−1 till then). */
  private rotT = -1;
  private liftT = -1;
  private gearUp = 0;
  private doorShut = 0;
  private truckT = -1;
  private static readonly Q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0, 'YXZ'));
  private static readonly PIVOT = V(0, -JET_RIDE, 5);

  // The people on the stairs
  private boss!: Enemy;
  private guards: Enemy[] = [];
  private shotsLeft = 0;
  private shotT = 0;

  // Ravi's arms in the moment and the ride
  private grabArm!: AlienBlaster;
  private tongue!: GrabTongue;
  private holdRoot = new THREE.Group();
  private holdAnchor = new THREE.Object3D();
  private holdArms!: FirstPersonArms;
  private reticle: AlienReticle | null = null;
  private tongueHit = false;
  private missT = 0;

  // The ride
  private rideT = 0;
  /** How long the yank off the roof takes: longer the further off she had him. */
  private yankLen = 1.25;
  private yankArc = 3.5;
  private rideFrom = new THREE.Vector3();
  private rideClouds!: DawnClouds;
  private rideLook = new THREE.Vector3();

  // Sound
  private engine: { setThrust(k: number): void; setDistance(m: number): void; stop(): void } | null = null;
  private wind: { set(k: number): void; setRush(k: number): void; stop(): void } | null = null;
  private beatT = 0;
  private truckParked = false;

  // UI
  private ui!: HTMLElement;
  private fadeEl!: HTMLElement;
  private whiteEl!: HTMLElement;
  private slowEl!: HTMLElement;
  private letterbox!: HTMLElement;
  private objectiveEl!: HTMLElement;
  private ringEl!: HTMLElement;
  private failEl!: HTMLElement;
  private flashEl!: HTMLElement;
  private shake = 0;
  private exposure0 = 1.05;
  private unsubs: (() => void)[] = [];
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private clickHandler = (): void => {
    if (this.phase === 'gone' && this.phaseT > 2.6) this.ctx.bus.emit(Events.RestartLevel18b, { checkpoint: 1 });
  };

  constructor(
    ctx: GameContext,
    private from = 0
  ) {
    super(ctx);
  }

  // ================================================================ lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    const renderer = this.ctx.engine.renderer;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.exposure0 = renderer.toneMappingExposure;
    renderer.toneMappingExposure = 1.0;
    this.scene.fog = new THREE.FogExp2(DAWN_HAZE.getHex(), 0.0007);
    this.level = new Level18RoofBuilder().build();
    const L = this.level;
    this.scene.add(L.group);
    this.world = this.createPhysicsWorld(L.colliders);
    this.player = new FPSPlayer(L.start.pos.clone(), L.start.yaw, input, audio, bus);
    // The deck underfoot, all of the roof (the boxes are only walls and kit)
    this.player.ground = (x, z) => (x > ROOF.x0 && x < ROOF.x1 && z > ROOF.z0 && z < ROOF.z1 ? 0 : -1000);
    const cam = this.player.camera;
    cam.near = 0.1;
    cam.far = 12000;
    cam.updateProjectionMatrix();
    this.scene.add(cam);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene, 4);
    this.decals = new BloodDecalSystem(this.scene);
    Enemy.flashPool = this.flashPool;
    // The cloud he'll be dragged up through, low over the city on her way out
    this.rideClouds = new DawnClouds(60, 30, 340, 700, 13, null, 0.75);
    this.scene.add(this.rideClouds.mesh);

    // The grabber on his left arm (only it: the acid one stays off), its tongue, and his right hand for the stem
    this.grabArm = new AlienBlaster(cam, 'l', 'grabber');
    this.tongue = new GrabTongue(this.scene, 0.05, 0.6);
    cam.add(this.holdRoot);
    this.holdRoot.add(this.holdAnchor);
    this.holdArms = new FirstPersonArms(this.holdRoot, cam);
    this.holdRoot.visible = false;

    // The boss and his escort, on the airstair
    const foot = L.stairFoot;
    this.boss = new Enemy(foot.clone(), 0, 7, { name: 'THE BOSS', boss: true });
    this.scene.add(this.boss.root);
    for (let i = 0; i < 2; i++) {
      const g = new Enemy(foot.clone().add(V(0, 0, 1.6 + i * 1.6)), 0, 40 + i, { name: 'EC SECURITY' });
      armWithAK(g);
      this.scene.add(g.root);
      this.guards.push(g);
    }

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.setCounter(null);
    this.hud.setAmmoShown(false);
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.buildUI();
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('click', this.clickHandler);
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        cam.aspect = window.innerWidth / window.innerHeight;
        cam.updateProjectionMatrix();
      })
    );
    this.engine = audio.jetEngine();
    this.engine.setThrust(0.25);
    this.engine.setDistance(60);
    this.wind = audio.windLoop();
    this.wind.set(0.12);
    this.placeJet();
    if (this.from > 0) this.skipOpening();
    else this.startOpening();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('click', this.clickHandler);
    this.engine?.stop();
    this.wind?.stop();
    const renderer = this.ctx.engine.renderer;
    renderer.shadowMap.enabled = false;
    renderer.toneMappingExposure = this.exposure0;
    renderer.domElement.style.filter = '';
    Enemy.flashPool = null;
    this.reticle?.dispose();
    this.dialogue.destroy();
    this.hud.destroy();
    this.flashPool.dispose();
    this.ui.remove();
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="roof-slow" style="position:absolute;inset:0;pointer-events:none;opacity:0;
        backdrop-filter:blur(3.5px) saturate(0.55);-webkit-backdrop-filter:blur(3.5px) saturate(0.55);
        -webkit-mask-image:radial-gradient(ellipse 62% 58% at 50% 46%, transparent 42%, #000 92%);mask-image:radial-gradient(ellipse 62% 58% at 50% 46%, transparent 42%, #000 92%);
        background:radial-gradient(ellipse 70% 64% at 50% 46%, rgba(10,24,40,0) 40%, rgba(8,16,30,0.55) 100%)"></div>
      <div class="roof-flash" style="position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(circle at 50% 45%, rgba(255,240,220,0.9), rgba(255,200,150,0.25) 60%, rgba(255,200,150,0) 100%)"></div>
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="roof-ring" style="position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;opacity:0">
        <svg width="120" height="120" viewBox="-60 -60 120 120" style="position:absolute;left:-60px;top:-60px;overflow:visible">
          <circle class="rr-out" r="40" fill="none" stroke="#fff4dc" stroke-width="2.5" stroke-dasharray="14 9" opacity="0.9"/>
          <circle class="rr-time" r="48" fill="none" stroke="#ffb35a" stroke-width="3" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="301.6" stroke-dashoffset="0"/>
          <path d="M-52 0 L-30 0 M30 0 L52 0 M0 -52 L0 -30 M0 30 L0 52" stroke="#fff4dc" stroke-width="2.5"/>
        </svg>
        <div class="rr-label" style="position:absolute;left:-150px;top:58px;width:300px;text-align:center;font:700 15px/1.3 'Segoe UI',Arial,sans-serif;letter-spacing:.2em;color:#fff4dc;text-shadow:0 2px 6px #000">RIGHT CLICK — THE LADDER</div>
      </div>
      <div class="roof-fail" style="position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;pointer-events:auto;background:rgba(0,0,0,0.45);font-family:'Segoe UI',Arial,sans-serif;color:#f3ead2;text-align:center">
        <div style="font-size:44px;font-weight:800;letter-spacing:.12em;text-shadow:0 4px 18px #000">HE GOT AWAY</div>
        <div class="rf-why" style="font-size:16px;letter-spacing:.14em;opacity:.85"></div>
        <div style="margin-top:18px;font-size:14px;letter-spacing:.3em;opacity:.8">CLICK TO TRY AGAIN</div>
      </div>
      <div class="roof-white" style="position:absolute;inset:0;background:#fffaf2;opacity:0;pointer-events:none"></div>
      <div class="intro-fade" style="opacity:1"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.slowEl = el.querySelector('.roof-slow')!;
    this.flashEl = el.querySelector('.roof-flash')!;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objectiveEl = el.querySelector('.intro-objective')!;
    this.ringEl = el.querySelector('.roof-ring')!;
    this.failEl = el.querySelector('.roof-fail')!;
    this.whiteEl = el.querySelector('.roof-white')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
  }

  private cinema(on: boolean): void {
    this.letterbox.classList.toggle('open', !on);
    if (on) this.hud.hide();
    else this.hud.show();
  }

  private setObjective(text: string): void {
    this.objectiveEl.textContent = text;
    this.objectiveEl.classList.remove('show');
    if (!text) return;
    void this.objectiveEl.offsetWidth;
    this.objectiveEl.classList.add('show');
  }

  // ================================================================ 1. out of the door

  private startOpening(): void {
    this.phase = 'door';
    this.phaseT = 0;
    this.player.cinematic = true;
    this.cinema(true);
    this.fadeEl.style.transition = 'opacity 0.9s';
    this.later(0.25, () => (this.fadeEl.style.opacity = '0'));
    this.later(0.7, () => {
      this.ctx.audio.stairDoorBang();
      this.shake = 0.5;
    });
    this.later(2.3, () => this.dialogue.play([{ speaker: 'RAVI', text: 'There he is — and his jet.', pitch: 1 }], () => {}, 1.4));
    this.later(8.6, () => this.dialogue.play([{ speaker: 'RAVI', text: 'You\'re not leaving without me.', pitch: 1 }], () => {}, 1.2));
  }

  /** The opening, all of it already happened: the boss aboard, the door shut, the stairs gone; Ravi just out of the door. */
  private skipOpening(): void {
    this.fadeEl.style.transition = 'opacity 0.6s';
    this.fadeEl.style.opacity = '0';
    this.level.door.rotation.y = -1.9;
    const p = this.player;
    p.position.set(63.2, 0, 34.6);
    const look = yawPitchTo(p.eyePosition(), V(JET_AT.x + HATCH_Z, 2, 0));
    p.yaw = look.yaw;
    p.pitch = 0;
    this.boss.root.visible = false;
    for (const g of this.guards) g.root.visible = false;
    this.doorShut = 1;
    this.truckT = 6;
    this.T = CUT_END;
    this.startRoll();
  }

  private updateOpening(dt: number): void {
    const p = this.player;
    const t = this.phaseT;
    const L = this.level;
    // The door: shoved, and swung wide on its hinge
    L.door.rotation.y = -1.9 * smooth((t - 0.62) / 0.35) + Math.sin(Math.max(0, t - 0.97) * 14) * 0.05 * Math.exp(-Math.max(0, t - 0.97) * 4);
    // Out of it and a few steps on, turning to the jet
    const out = smooth((t - 1.0) / 1.7);
    // (straight out through the doorway first, clear of the leaf swung open beside it, then off toward her)
    const px = THREE.MathUtils.lerp(L.start.pos.x, 63.2, out);
    p.position.set(px, 0, THREE.MathUtils.lerp(L.start.pos.z, 34.6, smooth((64.9 - px) / 1.7)));
    // Where he's looking: the stairs and who's on them, then the one who turns on him
    const eye = p.eyePosition();
    const target = t < 6.6 ? this.boss.headWorld() : this.guards[1].headWorld();
    if (t < 1.2) target.copy(V(L.start.pos.x - 10, 1.6, L.start.pos.z));
    const want = yawPitchTo(eye, target);
    const k = Math.min(1, dt * (t < 1.2 ? 2 : 2.6));
    p.yaw += wrapAngle(want.yaw - p.yaw) * k;
    p.pitch += (THREE.MathUtils.clamp(want.pitch, -0.3, 0.4) - p.pitch) * k;
    p.update(dt, L.colliders);
    // A long lens on them across the deck while they board, let go as he sets off
    const lens = smooth((t - 1.9) / 1.1) * (1 - smooth((t - 9.0) / 1.2));
    const fov = 74 - 36 * lens;
    if (Math.abs(p.camera.fov - fov) > 0.01) {
      p.camera.fov = fov;
      p.camera.updateProjectionMatrix();
    }
    // The boss up the stairs and in; his escort after him; the last turning on the top step with his rifle
    this.climb(this.boss, t - 0.6, 4.2, false);
    this.climb(this.guards[0], t - 1.6, 4.2, false);
    this.climb(this.guards[1], t - 2.6, 4.2, true);
    // The engines winding up, the door shut behind them, the stairs driven off
    this.engine?.setThrust(0.25 + 0.2 * smooth((t - 4) / 5));
    if (t > 9.5) this.doorShut = Math.min(1, this.doorShut + dt * 1.6);
    if (t > 9.8 && this.truckT < 0) this.truckT = 0;
    if (t >= CUT_END) this.startRoll();
  }

  /**
   * One of them up the airstair: `t` seconds since he set off from its foot,
   * `len` to the top; then in at the door and gone. The rear guard stops at the
   * top instead, turns, and fires down at Ravi before he goes in.
   */
  private climb(e: Enemy, t: number, len: number, rear: boolean): void {
    if (!e.root.visible) return;
    const L = this.level;
    const top = L.stairTop;
    const foot = L.stairFoot;
    const k = clamp01(t / len);
    const pos = V(THREE.MathUtils.lerp(foot.x, top.x, k), THREE.MathUtils.lerp(0, top.y, k), THREE.MathUtils.lerp(foot.z, top.z, k));
    const turnAt = len + 0.2;
    // (the rear one in once his burst's done, before the door's shut on him and the stairs pulled away)
    const inAt = rear ? len + 2.5 : len + 0.3;
    if (t > inAt) {
      // In through the door: on across the sill and into the dark
      const kk = clamp01((t - inAt) / 0.7);
      pos.z -= kk * 1.4;
      e.yaw = 0;
      e.root.rotation.y = 0;
      if (kk >= 1) {
        e.root.visible = false;
        return;
      }
    } else if (rear && t > turnAt) {
      // The rear one: round on the top step to Ravi, the rifle up, a burst into the deck at his feet
      e.faceToward(this.player.position, 1 / 60, 6);
      e.setAiming(true);
      e.setWalk(0);
      if (t > turnAt + 0.8 && this.shotsLeft === 0 && this.shotT === 0) {
        this.shotsLeft = 9;
        this.shotT = 0.001;
      }
    } else {
      e.yaw = 0;
      e.root.rotation.y = 0;
    }
    e.setWalk(t > 0 && t < len ? 0.55 : 0);
    if (!(rear && t > turnAt)) e.setAiming(false);
    e.position.copy(pos);
    e.update(1 / 60);
  }

  /** The rear guard's burst: muzzle flashes, the cracks, the deck kicking up in front of Ravi. */
  private updateBurst(dt: number): void {
    if (this.shotsLeft <= 0) return;
    this.shotT += dt;
    if (this.shotT < 0.11) return;
    this.shotT = 0.001;
    this.shotsLeft--;
    const g = this.guards[1];
    g.flashMuzzle();
    const p = this.player.position;
    this.ctx.audio.enemyGunshot(g.position.distanceTo(p));
    const toward = g.position.clone().sub(p).setY(0).normalize();
    const at = p.clone().addScaledVector(toward, 1.6 + Math.random() * 3.2).add(V((Math.random() - 0.5) * 2.2, 0.02, (Math.random() - 0.5) * 2.2));
    this.particles.bulletDust(at, V(0, 1, 0), 0xa09a92);
    this.shake = Math.max(this.shake, 0.35);
    if (this.shotsLeft === 0) this.shotsLeft = -1;
  }

  // ================================================================ 2. her takeoff roll

  private startRoll(): void {
    // (all of them aboard by now: none left standing where the stairs were)
    this.boss.root.visible = false;
    for (const g of this.guards) g.root.visible = false;
    this.phase = 'roll';
    this.phaseT = 0;
    this.player.cinematic = false;
    this.cinema(false);
    this.hud.setAmmoShown(false);
    this.rollT = 0;
    this.setObjective('GRABBER UP — WAIT FOR HER WHEELS TO LEAVE THE DECK');
    this.reticle = this.reticle ?? new AlienReticle(this.ctx.uiRoot);
    this.reticle.visible = true;
    this.later(0.35, () => this.ctx.audio.squelchPop());
  }

  private updateRoll(dt: number): void {
    const p = this.player;
    const { input } = this.ctx;
    if (!input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    p.update(dt, this.level.colliders);
    // The grabber up on his arm where he stands, ready for her (a click now does nothing: she's not off yet)
    this.grabArm.stow = 1 - smooth((this.phaseT - 0.3) / 0.6);
    this.reticle?.update(dt, { acid: 0, grab: 'idle', target: false });
    input.consumeRightClick();
    input.consumeClick();
    this.parkTruck();
    // Behind an engine, the blast: thrown back down the runway, the world roaring
    const J = this.level.jet;
    let blast = 0;
    for (const ex of J.exhausts) {
      const w = J.root.localToWorld(ex.clone());
      const behind = p.position.x - w.x;
      const side = Math.abs(p.position.z - w.z);
      if (behind > 0 && behind < 55 && side < 4.5) blast = Math.max(blast, (1 - behind / 55) * (1 - side / 4.5) * clamp01(this.jetV / 6 + 0.3));
    }
    if (blast > 0.02) {
      p.boost.x += 34 * blast * dt;
      this.shake = Math.max(this.shake, blast * 0.9);
    }
    this.wind?.set(0.15 + blast * 0.8);
    // (the moment itself starts from her wheels leaving the deck: see updateJet)
  }

  /** The airstair truck, once it's parked out of her way, is something he can't walk through. */
  private parkTruck(): void {
    if (this.truckParked || this.truckT < 5.6) return;
    this.truckParked = true;
    const tr = this.level.stairTruck;
    tr.updateMatrixWorld(true);
    // (three boxes down its length: it's parked at an angle)
    for (const z of [0.4, 4.4, 8.4]) {
      const c = tr.localToWorld(V(0, 0, z));
      this.level.colliders.push({ box: new THREE.Box3(V(c.x - 1.5, 0, c.z - 1.5), V(c.x + 1.5, 3.2, c.z + 1.5)) });
    }
  }

  // ================================================================ 3. the moment

  private startMoment(): void {
    this.phase = 'moment';
    this.phaseT = 0;
    this.setObjective('');
    this.ctx.audio.timeSlow();
    this.ctx.audio.heartbeat();
    this.beatT = 0;
    this.tongueHit = false;
    this.letterbox.classList.remove('open');
    this.hud.hide();
    // (the bars only part way: a moment, not a cutscene)
    for (const s of this.letterbox.querySelectorAll('span')) (s as HTMLElement).style.height = '7vh';
    this.reticle = this.reticle ?? new AlienReticle(this.ctx.uiRoot);
    this.reticle.visible = true;
  }

  private updateMoment(dt: number): void {
    const p = this.player;
    const cam = p.camera;
    const { input } = this.ctx;
    const t = this.phaseT;
    // Time drains away, then holds nearly still
    this.ts = THREE.MathUtils.lerp(1, SLOW, smooth(t / 0.45));
    // He keeps going, slowed with everything else; his look is his own (the first instant, it swings to her for him)
    p.update(dt * this.ts, this.level.colliders);
    if (t < 0.02) this.flashEl.style.opacity = '0.5';
    const ladder = this.level.jet.ladder.bottom.getWorldPosition(new THREE.Vector3()).add(V(0, 0.9, 0));
    const eye = cam.position.clone();
    const want = yawPitchTo(eye, ladder);
    const assist = t < 0.75 ? Math.min(1, dt * 7) : Math.min(1, dt * 0.9);
    p.yaw += wrapAngle(want.yaw - p.yaw) * assist;
    p.pitch += (want.pitch - p.pitch) * assist;
    cam.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
    // The camera's own part: the zoom punched in on her, then eased off; the edges blurred, the colour gone thin
    const zoom = smooth(t / 0.5) * (1 - 0.45 * smooth((t - 0.8) / 1.2));
    cam.fov = 74 - 24 * zoom;
    cam.updateProjectionMatrix();
    const k = smooth(t / 0.4);
    this.slowEl.style.opacity = String(k);
    this.ctx.engine.renderer.domElement.style.filter = `saturate(${(1 - 0.35 * k).toFixed(3)}) contrast(${(1 + 0.12 * k).toFixed(3)})`;
    this.flashEl.style.opacity = String(Math.max(0, 0.5 - t * 1.6));
    this.engine?.setThrust(0.35);
    this.wind?.set(0.05);
    this.beatT += dt;
    if (this.beatT > 0.95) {
      this.beatT = 0;
      this.ctx.audio.heartbeat();
    }
    // The grabber up on his arm (already, from the roll: if not quite, all the way now)
    this.grabArm.stow = Math.max(0, this.grabArm.stow - dt * 3);
    this.grabArm.update(dt, p);
    // The ring on the ladder, the time it has left round it
    const left = clamp01(1 - t / MOMENT_LEN);
    const sp = ladder.clone().project(cam);
    const on = sp.z < 1;
    const ang = cam.getWorldDirection(new THREE.Vector3()).angleTo(ladder.clone().sub(eye).normalize());
    const dist = ladder.distanceTo(eye);
    const aimed = ang < Math.atan2(1.0, dist) + 0.035;
    this.ringEl.style.opacity = on && this.grabArm.stow < 0.3 && !this.tongueHit ? '1' : '0';
    this.ringEl.style.transform = `translate(${((sp.x * 0.5 + 0.5) * window.innerWidth).toFixed(1)}px, ${((-sp.y * 0.5 + 0.5) * window.innerHeight).toFixed(1)}px) scale(${aimed ? 0.8 : 1})`;
    // (only the dashed ring turns: the words under it stay level)
    const out = this.ringEl.querySelector('.rr-out') as SVGElement;
    out.setAttribute('transform', `rotate(${((this.T * 40) % 360).toFixed(1)})`);
    out.setAttribute('stroke', aimed ? '#7dff9a' : '#fff4dc');
    (this.ringEl.querySelector('.rr-time') as SVGElement).setAttribute('stroke-dashoffset', String(301.6 * (1 - left)));
    this.reticle?.update(dt, { acid: 0, grab: this.tongue.state === 'idle' ? 'idle' : 'out', target: aimed });
    // The click: out goes the tongue
    const T = this.tongue;
    T.from.copy(this.grabArm.muzzleWorld());
    const click = input.consumeRightClick() || input.consumeClick();
    if (click && T.state === 'idle' && this.grabArm.stow < 0.15) {
      this.tongueHit = aimed;
      const at = aimed ? ladder : eye.clone().addScaledVector(cam.getWorldDirection(new THREE.Vector3()), 34);
      T.dir.copy(at).sub(T.from).normalize();
      T.state = 'out';
      T.len = 0;
      this.grabArm.recoil = 1;
      this.ctx.audio.kickWhoosh();
      this.ctx.audio.squelchPop();
    }
    if (T.state === 'out') {
      // (homing on the rung it's after, if it's going to have it)
      const target = this.tongueHit ? ladder : T.from.clone().addScaledVector(T.dir, 34);
      T.dir.copy(target).sub(T.from).normalize();
      T.len += TONGUE_SPEED * dt;
      const reach = target.distanceTo(T.from);
      T.tip.copy(T.from).addScaledVector(T.dir, Math.min(T.len, reach));
      this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.6);
      if (T.len >= reach) {
        if (this.tongueHit) {
          this.latch();
          return;
        }
        T.state = 'back';
        this.missT = 1.2;
        this.ctx.audio.squelchPop();
      }
    }
    T.update(dt);
    if (this.missT > 0) {
      this.missT -= dt;
      (this.ringEl.querySelector('.rr-label') as HTMLElement).textContent = 'MISSED — AGAIN!';
    } else (this.ringEl.querySelector('.rr-label') as HTMLElement).textContent = 'RIGHT CLICK — THE LADDER';
    if (t > MOMENT_LEN && T.state !== 'out') this.lose('The moment went. Right click on the ladder while time is slowed.');
  }

  /** It has the ladder: time back all at once, and up he goes. */
  private latch(): void {
    const p = this.player;
    this.phase = 'ride';
    this.phaseT = 0;
    this.rideT = 0;
    this.ts = 1;
    this.ctx.audio.timeSnap();
    this.ctx.audio.squelchPop();
    this.ctx.audio.kickWhoosh();
    this.shake = 1;
    this.tongue.state = 'hold';
    this.ringEl.style.opacity = '0';
    if (this.reticle) this.reticle.visible = false;
    this.slowEl.style.opacity = '0';
    this.ctx.engine.renderer.domElement.style.filter = '';
    this.flashEl.style.opacity = '0.7';
    p.cinematic = true;
    // Where he is, in her own frame: he's dragged on from there
    this.level.jet.root.updateMatrixWorld(true);
    this.rideFrom.copy(this.level.jet.root.worldToLocal(p.camera.position.clone()));
    this.rideLook.copy(this.level.jet.ladder.bottom.getWorldPosition(new THREE.Vector3()));
    // (the further off he was, the longer the haul in, and the higher the arc of it — she doesn't go any faster for having him)
    const far = this.rideLook.distanceTo(p.camera.position);
    this.yankLen = THREE.MathUtils.clamp(0.85 + far / 75, 1.25, 2.9);
    this.yankArc = 3.5 + Math.min(far, 160) * 0.06;
    this.holdRoot.visible = true;
    this.wind?.set(0.9);
    for (const s of this.letterbox.querySelectorAll('span')) (s as HTMLElement).style.height = '';
    this.letterbox.classList.add('open');
  }

  // ================================================================ 4. the ride

  private updateRide(dt: number): void {
    const p = this.player;
    const cam = p.camera;
    const r = (this.rideT += dt);
    const J = this.level.jet;
    J.root.updateMatrixWorld(true);
    // His place behind and under her, in her frame: yanked up off the deck to the end of the tongue, swinging there, reeled in
    const ladderL = J.root.worldToLocal(J.ladder.bottom.getWorldPosition(new THREE.Vector3()));
    const Y = this.yankLen;
    const len = THREE.MathUtils.lerp(7.5, 2.6, smooth((r - Y - 0.55) / 3.6));
    const trail = V(Math.sin(r * 1.7) * 0.9, -0.78, 0.62).normalize();
    const hang = ladderL.clone().addScaledVector(trail, len);
    const yank = smooth(r / Y);
    const local = this.rideFrom.clone().lerp(hang, yank);
    // (an arc up through the yank, not a straight line)
    local.y += Math.sin(yank * Math.PI) * this.yankArc;
    local.x += Math.sin(r * 2.3) * 0.25 * yank;
    const at = J.root.localToWorld(local);
    cam.position.copy(at);
    // Looking up the tongue at her, the horizon rolling with his swing
    const look = J.ladder.links[2].getWorldPosition(new THREE.Vector3()).add(V(-4, 2.5, 0).multiplyScalar(yank));
    this.rideLook.lerp(look, Math.min(1, dt * 6));
    cam.up.set(0, 1, 0);
    cam.lookAt(this.rideLook);
    cam.rotateZ(Math.sin(r * 1.7) * 0.12 * yank + Math.sin(r * 0.6) * 0.05);
    cam.fov = THREE.MathUtils.lerp(54, 84, smooth(r / 0.6));
    cam.updateProjectionMatrix();
    this.shake = Math.max(this.shake, 0.32 + 0.25 * clamp01(this.jetV / 70));
    this.flashEl.style.opacity = String(Math.max(0, 0.7 - r * 1.4));
    // The grabber out at her, the tongue from its mouth to the ladder, his right hand round its stem
    this.grabArm.stow = 0;
    this.grabArm.pose = { p: V(0.12, -0.16, -0.46), r: new THREE.Euler(0.32, 0.05, 0.1) };
    this.grabArm.tremor = 0.8;
    this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.35);
    this.grabArm.update(dt, p);
    const T = this.tongue;
    T.from.copy(this.grabArm.muzzleWorld());
    T.tip.copy(J.ladder.bottom.getWorldPosition(new THREE.Vector3()));
    T.len = T.from.distanceTo(T.tip);
    T.update(dt);
    cam.updateMatrixWorld(true);
    // (on the grabber's own barrel, halfway to its mouth, in its frame: out on the tongue he'd be reaching past arm's length,
    // and gripped by the tongue's line the hand slid round behind the barrel whenever she climbed steeply over him)
    const h = this.grabArm.hand;
    this.holdAnchor.quaternion.copy(h.quaternion);
    this.holdAnchor.position.copy(h.position).add(V(0, 0, -0.24).applyQuaternion(h.quaternion));
    this.holdArms.set('r', this.holdAnchor, STEM_GRIP);
    this.holdArms.update();
    // The roar of her right there, the wind tearing at him; up into the cloud, white, and on
    // Light up under her, or her belly's a black wall over him
    this.level.hemi.intensity = THREE.MathUtils.lerp(0.75, 1.9, smooth(r / 1.2));
    this.engine?.setThrust(1);
    this.engine?.setDistance(8);
    this.wind?.set(0.9);
    this.wind?.setRush(clamp01(this.jetV / 70));
    const white = smooth((r - Y - 3.75) / 0.9);
    this.whiteEl.style.opacity = String(white);
    if (r > Y + 5.05 && this.phaseT < 99) {
      this.phaseT = 99;
      this.ctx.bus.emit(Events.Level18Complete);
    }
  }

  // ================================================================ she's gone

  private lose(why: string): void {
    if (this.phase === 'gone') return;
    this.phase = 'gone';
    this.phaseT = 0;
    this.ts = 1;
    this.player.cinematic = true;
    this.slowEl.style.opacity = '0';
    this.ringEl.style.opacity = '0';
    if (this.reticle) this.reticle.visible = false;
    this.grabArm.stow = 1;
    this.ctx.engine.renderer.domElement.style.filter = '';
    for (const s of this.letterbox.querySelectorAll('span')) (s as HTMLElement).style.height = '';
    this.cinema(true);
    (this.failEl.querySelector('.rf-why') as HTMLElement).textContent = why;
    this.ctx.input.exitPointerLock();
  }

  private updateGone(dt: number): void {
    const p = this.player;
    // Watching her go, up into the sun
    const want = yawPitchTo(p.eyePosition(), this.level.jet.root.position);
    p.yaw += wrapAngle(want.yaw - p.yaw) * Math.min(1, dt * 2);
    p.pitch += (THREE.MathUtils.clamp(want.pitch, -0.5, 0.9) - p.pitch) * Math.min(1, dt * 2);
    p.update(dt, this.level.colliders);
    const cam = p.camera;
    cam.fov += (74 - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
    this.grabArm.update(dt, p);
    this.tongue.state = this.tongue.state === 'idle' ? 'idle' : 'back';
    this.tongue.update(dt);
    if (this.phaseT > 2.4 && this.failEl.style.display !== 'flex') this.failEl.style.display = 'flex';
  }

  // ================================================================ the jet

  private updateJet(wdt: number): void {
    const J = this.level.jet;
    if (this.rollT >= 0) {
      this.rollT += wdt;
      // Heavy off the mark while the engines spool, then the power on; once she's flying, her own steady pace
      // (the same whether he's on the end of the tongue or not)
      const a = this.liftT >= 0 ? AIR_ACC : this.rollT < SPOOL ? 1.0 : ROLL_ACC;
      this.jetV += a * wdt;
      this.jetS += this.jetV * wdt;
      if (this.rotT < 0 && this.jetV >= VR) this.rotT = 0;
    }
    // Rotation: the nose up about the main wheels, still rolling on them; at LIFT_PITCH they leave the deck
    if (this.rotT >= 0) {
      this.rotT += wdt;
      const want = this.liftT >= 0 ? CLIMB_PITCH : LIFT_PITCH;
      this.jetPitch += THREE.MathUtils.clamp(want - this.jetPitch, -ROTATE_RATE * wdt, ROTATE_RATE * wdt);
      if (this.liftT < 0 && this.jetPitch >= LIFT_PITCH - 1e-4) {
        this.liftT = 0;
        // That instant: the moment
        if (this.phase === 'roll') this.startMoment();
      }
    }
    if (this.liftT >= 0) {
      this.liftT += wdt;
      // The climb building from nothing as she unsticks, to what her speed and attitude give her
      const climb = Math.min(this.liftT * 5, this.jetV * Math.sin(this.jetPitch) * 0.95);
      this.jetAlt += climb * wdt;
      if (this.liftT > 1.6) this.gearUp = Math.min(1, this.gearUp + wdt / 3.2);
    }
    for (const g of J.gear) g.up = this.gearUp;
    if (this.phase !== 'door' || this.doorShut > 0) J.door.set(1 - smooth(this.doorShut));
    J.taxi.intensity = this.rollT >= 0 && this.gearUp < 0.5 ? 60 : 0;
    this.placeJet();
    // The stairs driven away, out round to the apron
    if (this.truckT >= 0) {
      this.truckT += wdt;
      const tr = this.level.stairTruck;
      const k = smooth(this.truckT / 5.5);
      // (backed off south-west, tail first, and parked out past her wingtip, which sweeps z ±28.6 as she rolls by,
      // and well clear of his view down the runway)
      tr.position.set(this.level.stairTop.x - Math.sin(k * 1.2) * 14, 0, this.level.stairTop.z + 0.2 + k * 28);
      tr.rotation.y = -k * 1.1;
    }
  }

  private placeJet(): void {
    const J = this.level.jet.root;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.jetPitch, Math.PI / 2, 0, 'YXZ'));
    const piv = Level18RoofScene.PIVOT;
    const base = V(JET_AT.x - this.jetS, JET_RIDE + this.jetAlt, JET_AT.z);
    J.position.copy(base).add(piv.clone().applyQuaternion(Level18RoofScene.Q0)).sub(piv.clone().applyQuaternion(q));
    J.quaternion.copy(q);
    J.updateMatrixWorld(true);
  }

  // ================================================================ the frame

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    this.T += dt;
    this.phaseT += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.T < this.timers[i].at) continue;
      const f = this.timers[i].fn;
      this.timers.splice(i, 1);
      f();
    }
    const wdt = dt * this.ts;
    this.wt += wdt;
    this.updateJet(wdt);
    if (this.phase === 'door') this.updateOpening(dt);
    else if (this.phase === 'roll') this.updateRoll(dt);
    else if (this.phase === 'moment') this.updateMoment(dt);
    else if (this.phase === 'ride') this.updateRide(dt);
    else if (this.phase === 'gone') this.updateGone(dt);
    if (this.phase !== 'moment' && this.phase !== 'ride' && this.phase !== 'gone') this.grabArm.update(dt, this.player);
    this.updateBurst(dt);
    this.updateWorld(dt, wdt);
    this.dialogue.update(dt);
    this.hud.setHealth(this.player.health, this.player.regenProgress);
    this.particles.update(wdt);
    this.flashPool.update(wdt);
    this.applyShake(dt);
    input.endFrame();
  }

  /** Everything else going on: the lights, the traffic, the sun's shadow kept on him, her engines' roar. */
  private updateWorld(dt: number, wdt: number): void {
    const L = this.level;
    const J = L.jet;
    animateJet(J, this.wt, wdt, this.jetV, this.phase === 'ride' ? 1 : this.liftT >= 0 ? 0.5 : 0.1);
    updateTraffic(L.traffic, wdt, this.wt);
    // The rabbit: a white flash running out along the approach struts, twice a second
    const rb = (this.wt * 2) % 1;
    L.rabbit.forEach((s, i) => (s.visible = Math.abs(rb - i / L.rabbit.length) < 0.08));
    for (const a of L.ambers) (a.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * Math.max(0, Math.sin(this.wt * 7)) ** 2;
    (L.aviation.material as THREE.MeshBasicMaterial).color.setScalar(0).setRGB(Math.sin(this.wt * 3) > 0.4 ? 1 : 0.18, 0.08, 0.05);
    L.windsock.rotation.y = Math.sin(this.wt * 0.4) * 0.25 + 0.3;
    L.windsock.children[1].rotation.z = 0.08 + Math.sin(this.wt * 3.1) * 0.05;
    // The radar, sweeping: a turn every four seconds
    L.radar.rotation.y = -this.wt * ((Math.PI * 2) / 4);
    // The sun's shadow box follows him (or her, once he's away on the end of the tongue)
    const focus = this.phase === 'ride' ? J.root.position : this.player.position;
    L.sun.target.position.copy(focus);
    L.sun.position.copy(focus).addScaledVector(SUN, 400);
    L.sun.target.updateMatrixWorld();
    // Her engines: the roar by how hard they're working and how far off
    if (this.phase !== 'ride' && this.engine) {
      const d = J.root.position.distanceTo(this.player.position);
      this.engine.setDistance(d);
      if (this.phase !== 'door' && this.phase !== 'moment') this.engine.setThrust(this.rollT >= 0 ? Math.min(1, 0.45 + this.jetV / 25) : 0.35);
    }
    void dt;
  }

  private applyShake(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * (this.phase === 'ride' ? 0.5 : 1.6));
    if (this.shake <= 0) return;
    const s = this.shake * this.shake * 0.02;
    const cam = this.player.camera;
    cam.rotation.x += (Math.random() - 0.5) * s;
    cam.rotation.y += (Math.random() - 0.5) * s;
    cam.position.x += (Math.random() - 0.5) * s * 0.5;
    cam.position.y += (Math.random() - 0.5) * s * 0.5;
  }

  private timers: { at: number; fn: () => void }[] = [];
  private later(sec: number, fn: () => void): void {
    this.timers.push({ at: this.T + sec, fn });
  }

  protected killEnemy(): void {}

  protected warmExtras(): THREE.Object3D[] {
    return [];
  }

  private onKey(e: KeyboardEvent): void {
    if (this.ctx.engine.paused) return;
    if (this.dialogue.isActive && (e.code === 'Space' || e.code === 'KeyE')) this.dialogue.advance();
    // Enter skips the opening (on a retry nobody wants it again)
    if (e.code === 'Enter' && this.phase === 'door' && this.phaseT > 0.5) {
      this.timers.length = 0;
      this.skipOpening();
    }
    if ((e.code === 'Space' || e.code === 'Enter') && this.phase === 'gone' && this.phaseT > 2.6) this.ctx.bus.emit(Events.RestartLevel18b, { checkpoint: 1 });
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }
}
