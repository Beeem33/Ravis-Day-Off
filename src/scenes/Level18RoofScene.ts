import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level18RoofBuilder, ROOF, animateJet, updateTraffic, DawnClouds, SUN, DAWN_HAZE, JET_AT, JET_RIDE, HATCH_Z, glowTexture, type RoofData } from '../environment/Level18Roof';
import { FlightPath, buildSkyline, ShardFall, EmberStream, EDGE_S, CITY_END, TIP_LOCAL, type Skyline } from '../environment/Level18Skyline';
import { Controls, keyName } from '../core/Controls';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { armWithAK } from '../entities/AkModel';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GrabTongue } from '../entities/GrabTongue';
import { FirstPersonArms, grip, mixShape, mixGrip, elbowToward, type Grip, type HandShape } from '../entities/RaviVisual';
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
 * go down the runway. The instant she's at flying speed time all but stops:
 * the roar gone under, the edges of everything blurred — and a right click
 * on the little ladder hanging out of her hold's hatch. It takes hold; time
 * comes back all at once, and she yanks him off his feet after her on the
 * end of it, seventy metres of it, and doesn't lift: she runs straight off
 * the end of the runway and over the lip, nose down into the drop, down at
 * the towers under the roof, and pulls out just over a sea of cloud. Then
 * the city: glass towers standing up out of the cloud all round, banked
 * hard between them, him swung through behind her on the tongue, twice her
 * high wingtip run along a tower's face — sparks, glass coming off it in
 * sheets. Out the far side she climbs; he reels himself in (hold right
 * click) to the ladder, and climbs it (hold W) up into her hold: Level 19.
 *
 * Miss the moment — the click off the ladder till it's gone — and she goes
 * without him: try again from the roll.
 */

type Phase = 'door' | 'roll' | 'moment' | 'ride' | 'gone';
/** On the end of the tongue: towed, reeling himself in, on her ladder, and in through her hatch. */
type Ride = 'tow' | 'reel' | 'climb' | 'in';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** When in the opening control comes to him (and she starts to roll). */
const CUT_END = 10.4;
/**
 * Her roll: the engines spooling up for a moment, then the power on, down
 * the runway; at VR, flying speed, the moment. She doesn't lift: she's
 * still on her wheels when she goes off the end of it, and after that she
 * flies her line (Level18Skyline) at its own pace — the same with him on the
 * end of the tongue or not.
 */
const SPOOL = 1.2;
const ROLL_ACC = 5.6;
const VR = 28;
/** How far behind her he's towed on the tongue; where the reel in is his (past the city, climbing), how fast, how short. */
const TETHER = 70;
const REEL_AT = CITY_END + 450;
const REEL_RATE = 15;
const REEL_END = 2.4;
/** Rungs a second up her ladder with W held. */
const CLIMB_RATE = 1.7;
const RUNG = 0.3;
/** The moment's pace, and how long (real seconds) it lasts before she's gone. */
const SLOW = 0.14;
const MOMENT_LEN = 7.5;
/** How fast the tongue goes out (m/s, real time: the one thing not slowed). */
const TONGUE_SPEED = 95;

/**
 * His right hand hanging on to the grabber on his other arm, round its neck
 * just under its head (in the grabber's own frame: −Z out to its mouth): the
 * palm on its outer side, the fingers clamped over the top of it, the forearm
 * going off down and back to his shoulder.
 */
const ARM_GRIP: Grip = grip([0.12, 0.02, -0.19], [-0.5, 0.87, 0], [-0.9, -0.45, 0], [0.75, -0.3, 0.55], {
  fingers: [[80, 96, 62], [82, 98, 62], [84, 98, 62], [86, 98, 62]],
  thumb: [0.62, 0.85, 0.6]
});

/**
 * A hand round one of the ladder's rungs, in the camera's frame (he's facing
 * up the ladder): over the top of it, palm forward, the wrist under it, the
 * forearm going down and back towards him. Mirrored for the left.
 */
const RUNG_SHAPE: HandShape = { fingers: [[88, 98, 62], [90, 100, 62], [92, 100, 62], [94, 98, 60]], thumb: [0.62, 0.9, 0.62] };
const REACH_SHAPE: HandShape = { fingers: [[18, 14, 8], [16, 12, 8], [18, 12, 8], [22, 14, 8]], thumb: [0.2, 0.25, 0.2] };
/** His free hand loose in the wind: open, the fingers a little apart. */
const LOOSE_SHAPE: HandShape = { fingers: [[14, 16, 8], [12, 14, 8], [14, 16, 9], [18, 18, 10]], thumb: [0.05, 0.12, 0.1], spread: 7 };
/** His right shoulder, camera space (as the arms put it). */
const SHOULDER_R = new THREE.Vector3(0.172, -0.22, 0.08);
const rungGrip = (sx: number, shape: HandShape): Grip =>
  grip([sx * 0.01, -0.055, 0.045], [0, 0.82, -0.57], [0, -0.25, -0.97], [sx * 0.25, -0.68, 0.69], shape);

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
  private rollT = -1;
  /** Up to flying speed (the moment's been had, or missed). */
  private vr = false;
  private gearUp = 0;
  private doorShut = 0;
  private truckT = -1;
  /** Her line from the runway's end on, and what's along it. */
  private path = new FlightPath();
  private sky!: Skyline;
  private shards!: ShardFall;
  private embers!: EmberStream;
  /** The flare where a wingtip's on a tower. */
  private scrapeGlow!: THREE.Sprite;
  private scrapeSoundT = 0;
  /** His eyes going to where her wing's on the tower, and back to her. */
  private scrapeW = 0;
  private scrapeAt = new THREE.Vector3();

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
  private ride: Ride = 'tow';
  /** How long the yank off the roof takes: longer the further off she had him. */
  private yankLen = 1.25;
  private yankArc = 3.5;
  private rideFrom = new THREE.Vector3();
  private rideClouds!: DawnClouds;
  private rideLook = new THREE.Vector3();
  /** Where he's looking, kept relative to her (eased there; easing it in the world would leave it trailing behind her). */
  private lookRel = new THREE.Vector3();
  /** The tongue's length: out to her when it took hold, then the tow; reeled in. */
  private tether = TETHER;
  private tether0 = TETHER;
  private reelHeld = 0;
  /** Up her ladder: rungs climbed, and since he got in at the hatch. */
  private climbU = 0;
  /** Where he was (in her frame) when the reel brought him up to the ladder, and since: swung round onto it. */
  private climbFrom = new THREE.Vector3();
  private climbT = 0;
  /** His swing on the end of the tongue (m, across her line and up), and how fast it's going. */
  private swayX = 0;
  private swayVX = 0;
  private swayY = 0;
  private swayVY = 0;
  private inT = 0;
  private gruntAt = 2;
  private handL = new THREE.Object3D();
  private handR = new THREE.Object3D();
  /** His look of his own on the ride (rad, off where the scene points him), and how long since he last moved it. */
  private lookYaw = 0;
  private lookPitch = 0;
  private lookIdle = 0;
  /** His free hand: how far it's on the grabber (1) or loose in the wind (0), what it wants, and for how long. */
  private holdK = 1;
  private holdWant = 1;
  private holdFor = 2.2;
  /** Where on the grabber it takes hold this time: along its neck (m) and round it (rad); eased to. */
  private gripAlong = 0;
  private gripRound = 0;
  private gripAlongTo = 0;
  private gripRoundTo = 0;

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

  /** For a save: 1 once her wheels are rolling. */
  get savePoint(): number {
    return this.phase === 'door' ? 0 : 1;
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
    // Where she goes: the cloud sea under the roof (in place of the scattered cloud), and the towers standing up out of it
    this.sky = buildSkyline(this.path);
    this.scene.add(this.sky.group);
    L.lowClouds.mesh.visible = false;
    this.shards = new ShardFall(this.scene);
    this.embers = new EmberStream(this.scene);
    this.scrapeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff7a26, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    this.scrapeGlow.visible = false;
    this.scene.add(this.scrapeGlow);

    // The grabber on his left arm (only it: the acid one stays off), its tongue, and his right hand for the stem
    this.grabArm = new AlienBlaster(cam, 'l', 'grabber');
    this.tongue = new GrabTongue(this.scene, 0.05, 0.6);
    cam.add(this.holdRoot);
    this.holdRoot.add(this.holdAnchor, this.handL, this.handR);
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
    this.setObjective('GRABBER UP — WAIT FOR HER TO GET UP TO SPEED');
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
    // (the moment itself starts from her getting up to flying speed: see updateJet)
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
    // Where he is: he's dragged on from there, out to the end of the tongue behind her
    this.level.jet.root.updateMatrixWorld(true);
    this.rideFrom.copy(p.camera.position);
    this.rideLook.copy(this.level.jet.ladder.bottom.getWorldPosition(new THREE.Vector3()));
    // (the further off he was, the longer the haul, and the higher the arc of it — she doesn't go any faster for having him)
    const far = this.rideLook.distanceTo(p.camera.position);
    this.lookRel.copy(this.rideLook).sub(this.level.jet.root.position);
    this.yankLen = THREE.MathUtils.clamp(0.85 + far / 75, 1.25, 2.9);
    this.yankArc = 3.5 + Math.min(far, 160) * 0.06;
    this.tether0 = Math.max(12, far);
    this.tether = this.tether0;
    this.ride = 'tow';
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.holdK = 1;
    this.holdWant = 1;
    this.holdFor = 2.2;
    this.holdRoot.visible = true;
    this.wind?.set(0.9);
    for (const s of this.letterbox.querySelectorAll('span')) (s as HTMLElement).style.height = '';
    this.letterbox.classList.add('open');
  }

  // ================================================================ 4. the ride

  private updateRide(dt: number): void {
    if (this.ride === 'climb' || this.ride === 'in') {
      this.updateClimb(dt);
      return;
    }
    const p = this.player;
    const cam = p.camera;
    const { input } = this.ctx;
    const r = (this.rideT += dt);
    const J = this.level.jet;
    J.root.updateMatrixWorld(true);
    const ps = this.jetS - EDGE_S;
    // The tongue: out to wherever she was when it took hold, eased to the tow; past the city, his to reel in
    if (this.ride === 'tow') {
      this.tether = THREE.MathUtils.lerp(this.tether0, TETHER, smooth(r / 3));
      if (ps > REEL_AT) {
        this.ride = 'reel';
        this.setObjective('HOLD RIGHT CLICK — REEL YOURSELF IN');
      }
    } else {
      const held = input.rightHeld || input.mouseHeld;
      this.reelHeld = held ? this.reelHeld + dt : 0;
      if (held) {
        this.tether = Math.max(REEL_END, this.tether - dt * REEL_RATE * (0.35 + 0.65 * smooth(this.reelHeld / 0.6)));
        this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.55);
        if (this.reelHeld < dt * 1.5) this.ctx.audio.kickWhoosh();
      }
      if (this.tether <= REEL_END + 0.01) {
        this.startClimb();
        return;
      }
    }
    // His place: back along her own line, so he goes through the gaps she does; just over the deck while he's still
    // over the roof, well under her once she's away; swung about on the end of it
    const rs = ps - this.tether;
    const at = this.path.point(rs);
    const slack = clamp01(this.tether / 25);
    const under = rs < 40 ? -1.2 : THREE.MathUtils.lerp(-1.2, -5, smooth((rs - 40) / 220));
    // His swing: flung wide of her turns as she rolls into them (out to the side of her high wing), knocked about by her wake,
    // the pull of the tongue bringing him back in under her line, over and over
    const bank = this.path.rollAt(rs);
    const gust = Math.sin(r * 0.71) * 3.2 + Math.sin(r * 1.93 + 2) * 2.1 + Math.sin(r * 3.7 + 1) * 0.9;
    const bob = Math.sin(r * 0.83 + 1) * 1.6 + Math.sin(r * 2.3) * 0.7;
    // (in small even steps: the same swing whatever his frame rate)
    const n = Math.max(1, Math.min(10, Math.ceil(dt * 120 - 1e-6)));
    for (let i = 0, h = Math.min(dt, 0.1) / n; i < n; i++) {
      this.swayVX += ((-bank * 6 - this.swayX) * 2.4 - this.swayVX * 0.45 + gust * 2.6) * h;
      this.swayX += this.swayVX * h;
      this.swayVY += (-this.swayY * 3.0 - this.swayVY * 0.6 + bob * 2.0) * h;
      this.swayY += this.swayVY * h;
    }
    const swing = slack * smooth(r / 2.5);
    at.y += under * slack + this.swayY * swing;
    at.addScaledVector(this.path.levelRight(rs), this.swayX * swing);
    // (never swung into the glass of a tower she's scraping: he goes by it, close)
    for (const sc of this.sky.scrapes) {
      const rel = at.clone().sub(sc.at);
      const k = smooth((sc.half + 45 - Math.abs(rel.dot(sc.along))) / 25);
      const off = rel.dot(sc.normal);
      if (k > 0 && off < 6) at.addScaledVector(sc.normal, (6 - off) * k);
    }
    // Reeled in close: just behind her ladder's foot and under it, looking on up it at her belly and the hatch
    const lad = J.ladder.bottom.getWorldPosition(new THREE.Vector3());
    const jUp = V(0, 1, 0).applyQuaternion(J.root.quaternion);
    const jFwd = V(0, 0, -1).applyQuaternion(J.root.quaternion);
    if (this.tether < 25) {
      const below = lad.clone().addScaledVector(jUp, -1.4).addScaledVector(jFwd, -2.4);
      at.lerp(below, smooth((25 - this.tether) / 22));
    }
    // The yank off the roof: from where he stood, in an arc
    const yank = smooth(r / this.yankLen);
    const pos = this.rideFrom.clone().lerp(at, yank);
    pos.y += Math.sin(yank * Math.PI) * this.yankArc;
    cam.position.copy(pos);
    // Looking ahead past her, her in the top of it, the horizon rolling with her and with his swing
    const ahead = this.path.point(ps + 90);
    const look = J.root.position.clone().lerp(ahead, 0.42).add(V(0, -3, 0));
    if (this.tether < 25) look.lerp(lad.clone().addScaledVector(jUp, 0.6).addScaledVector(jFwd, 2.5), smooth((25 - this.tether) / 20));
    // (and up at her wing on the tower, the sparks coming off it, while it lasts)
    if (this.scrapeW > 0.001) look.lerp(this.scrapeAt, 0.5 * smooth(this.scrapeW));
    this.lookRel.lerp(look.sub(J.root.position), Math.min(1, dt * 5));
    this.rideLook.copy(J.root.position).add(this.lookRel);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.rideLook);
    // His own look on top of it: the mouse turns his head (as far as a neck goes); left alone a while, it
    // drifts back to her
    this.freeLook(dt);
    cam.rotateY(this.lookYaw);
    cam.rotateX(this.lookPitch);
    // (the cloud closing over the hole round the roof's tower once he's off it: nothing under him but cloud)
    const sea = (this.sky.sea.material as THREE.ShaderMaterial).uniforms.uOpen;
    if (sea) sea.value = 1 - smooth((r - 2.2) / 3.5);
    const roll = this.path.rollAt(ps);
    // (and hung off the end of it: his body leaning over with the swing, the horizon going with it)
    const lean = THREE.MathUtils.clamp(this.swayX * 0.014 + this.swayVX * 0.03, -0.22, 0.22) * swing;
    cam.rotateZ(-roll * 0.3 + lean + Math.sin(r * 1.7) * 0.1 * yank + Math.sin(r * 0.6) * 0.05);
    cam.fov = THREE.MathUtils.lerp(54, 80, smooth(r / 0.6));
    cam.updateProjectionMatrix();
    this.shake = Math.max(this.shake, 0.32 + 0.3 * clamp01(this.jetV / 80));
    this.flashEl.style.opacity = String(Math.max(0, 0.7 - r * 1.4));
    // The grabber out at her, the tongue from its mouth to the ladder, his right hand round its stem, white-knuckled
    this.grabArm.stow = 0;
    // (low in the bottom right corner, angled up at her, out of the way of the view past her)
    // (jerked about with his swing: he's only got it by the one arm and the hand on it)
    const jx = THREE.MathUtils.clamp(this.swayVX * 0.004, -0.03, 0.03) * swing;
    const jy = THREE.MathUtils.clamp(this.swayVY * 0.006, -0.025, 0.025) * swing;
    // (kept pointing back at her as he looks about)
    this.grabArm.pose = { p: V(-0.22 + jx - this.lookYaw * 0.05, -0.36 + jy, -0.46), r: new THREE.Euler(0.6 + jy * 2 - this.lookPitch * 0.7, 0.28 - this.lookYaw * 0.75, 0.2 + jx * 3) };
    this.grabArm.tremor = 1;
    this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.35);
    this.grabArm.update(dt, p);
    const T = this.tongue;
    T.from.copy(this.grabArm.muzzleWorld());
    T.tip.copy(lad);
    T.len = T.from.distanceTo(T.tip);
    T.update(dt);
    cam.updateMatrixWorld(true);
    this.updateFreeHand(dt, r, swing);
    this.updateScrapes(dt);
    // The roar of her, the wind tearing at him; light up under her, or her belly's a black wall over him
    this.level.hemi.intensity = THREE.MathUtils.lerp(0.75, 1.9, smooth(r / 1.2));
    this.engine?.setThrust(1);
    this.engine?.setDistance(this.tether * 0.8 + 6);
    this.wind?.set(0.95);
    this.wind?.setRush(clamp01(this.jetV / 70));
  }

  /** The mouse on the ride: his head turned off the scene's look, within a neck's reach. */
  private freeLook(dt: number): void {
    const { input } = this.ctx;
    const p = this.player;
    if (!input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    const { dx, dy } = input.consumeMouseDelta();
    const s = p.sensitivity * FPSPlayer.lookScale;
    if (dx !== 0 || dy !== 0) this.lookIdle = 0;
    else this.lookIdle += dt;
    this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - dx * s, -1.5, 1.5);
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * s * (FPSPlayer.invertY ? -1 : 1), -0.9, 0.8);
    if (this.lookIdle > 2.5) {
      const k = Math.min(1, dt * 0.8);
      this.lookYaw -= this.lookYaw * k;
      this.lookPitch -= this.lookPitch * k;
    }
  }

  /**
   * His right hand on the ride: on the grabber, white-knuckled, through the
   * yank, the scrapes, the reel and her hardest swings; in between it lets go
   * now and then and is thrown about loose in the wind, and when it takes hold
   * again it's somewhere else on it (further up or down its neck, round it a
   * little), never glued to the one place.
   */
  private updateFreeHand(dt: number, r: number, swing: number): void {
    const { input } = this.ctx;
    const hard = r < 2.4 || this.scrapeW > 0.08 || this.tether < 25 || (this.ride === 'reel' && (input.rightHeld || input.mouseHeld)) || Math.abs(this.swayVX) > 11;
    this.holdFor -= dt;
    if (this.holdFor <= 0) {
      this.holdWant = this.holdWant > 0.5 ? 0 : 1;
      this.holdFor = this.holdWant ? 1.8 + Math.random() * 2.2 : 0.9 + Math.random() * 1.3;
      // (the next grab, somewhere new on it)
      if (!this.holdWant) {
        this.gripAlongTo = -0.07 + Math.random() * 0.15;
        this.gripRoundTo = -0.35 + Math.random() * 0.55;
      }
    }
    const want = hard ? 1 : this.holdWant;
    // Lets go quick; takes hold a touch slower, reaching for it
    this.holdK = THREE.MathUtils.clamp(this.holdK + (want > 0.5 ? dt * 3.2 : -dt * 4.5), 0, 1);
    const k = smooth(this.holdK);
    // The grip's place eases over while the hand's off it (or creeps, a little, while it's on)
    const ease = Math.min(1, dt * (this.holdK < 0.5 ? 6 : 0.6));
    this.gripAlong += (this.gripAlongTo - this.gripAlong) * ease;
    this.gripRound += (this.gripRoundTo - this.gripRound) * ease;
    // On the grabber: its own grip, slid along its neck and turned round it, then into camera space
    const h = this.grabArm.hand;
    const spin = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), this.gripRound);
    const q = h.quaternion.clone().multiply(spin);
    const on: Grip = {
      wrist: ARM_GRIP.wrist.clone().add(V(0, 0, this.gripAlong)).applyQuaternion(q).add(h.position),
      along: ARM_GRIP.along.clone().applyQuaternion(q),
      palm: ARM_GRIP.palm.clone().applyQuaternion(q),
      toward: ARM_GRIP.toward.clone().applyQuaternion(q),
      shape: ARM_GRIP.shape
    };
    // Off it: out to the right and a little up, swaying and knocked about by the wind and his swing,
    // loose at the wrist (the hand carries on from the forearm, tipped up, palm in), never bent back
    const t = this.T;
    const sw = swing * 0.5;
    const wrist = V(
      0.27 + Math.sin(t * 3.1) * 0.045 + Math.sin(t * 7.3) * 0.012 + THREE.MathUtils.clamp(this.swayVX * 0.003, -0.04, 0.04) * sw,
      -0.24 + Math.sin(t * 2.4 + 1) * 0.05 + Math.sin(t * 6.1) * 0.01 + THREE.MathUtils.clamp(this.swayVY * 0.004, -0.04, 0.04) * sw,
      -0.32 + Math.sin(t * 1.9 + 2) * 0.035
    );
    const fore = wrist.clone().sub(SHOULDER_R).normalize();
    const along = fore.clone().add(V(0.1 + Math.sin(t * 4.3) * 0.12, 0.35 + Math.sin(t * 3.7 + 1) * 0.2, 0)).normalize();
    const palm = V(-0.7, -0.6, 0);
    palm.addScaledVector(along, -palm.dot(along)).normalize();
    const pole = V(0.6, -1, 0.2).normalize();
    const off: Grip = { wrist, along, palm, toward: elbowToward(wrist, SHOULDER_R, pole), shape: LOOSE_SHAPE };
    // (mid-reach, the hand opens wide for it)
    const g = mixGrip(off, on, k);
    if (k > 0.2 && k < 0.85) g.shape = mixShape(g.shape, LOOSE_SHAPE, Math.sin(((k - 0.2) / 0.65) * Math.PI) * 0.6);
    this.holdAnchor.position.set(0, 0, 0);
    this.holdAnchor.quaternion.identity();
    this.holdArms.set('r', this.holdAnchor, g);
    this.holdArms.set('l', null);
    this.holdArms.update();
  }

  /** A wingtip along a tower's face: the glass going along it, sparks off it, the noise of it. */
  private updateScrapes(dt: number): void {
    const J = this.level.jet;
    const cam = this.player.camera;
    let on = false;
    const vel = this.path.tangent(this.jetS - EDGE_S).multiplyScalar(this.jetV);
    for (const sc of this.sky.scrapes) {
      const tip = J.root.localToWorld(TIP_LOCAL.clone().multiply(V(sc.side, 1, 1)));
      const rel = tip.clone().sub(sc.at);
      const al = rel.dot(sc.along);
      const pen = -rel.dot(sc.normal);
      if (Math.abs(al) > sc.half || pen < -0.4 || Math.abs(rel.y) > 8) continue;
      on = true;
      const c = tip.clone().addScaledVector(sc.normal, pen);
      if (!sc.hit) {
        sc.hit = true;
        this.ctx.audio.carCrash(4, true);
        this.ctx.audio.glassShatter(6);
        this.shake = Math.max(this.shake, 1.4);
      }
      for (const piece of sc.scar) if (!piece.visible && piece.position.clone().sub(sc.at).dot(sc.along) <= al + 1.5) piece.visible = true;
      const back = sc.along.clone().negate();
      this.embers.spawn(c, sc.normal, back, Math.round(dt * 2400));
      this.particles.sparks(c, sc.normal.clone().add(back), 48, -1);
      this.shards.spawn(c, sc.normal, vel, Math.max(1, Math.round(dt * 160)));
      this.scrapeGlow.position.copy(c).addScaledVector(sc.normal, 0.5);
      this.scrapeAt.copy(c);
      this.scrapeGlow.scale.setScalar(10 + Math.random() * 8);
      this.scrapeSoundT -= dt;
      if (this.scrapeSoundT <= 0) {
        this.scrapeSoundT = 0.16;
        const d = c.distanceTo(cam.position) * 0.15;
        this.ctx.audio.carScrape(d);
        if (Math.random() < 0.6) this.ctx.audio.glassShatter(d + 4);
      }
      this.shake = Math.max(this.shake, 0.95);
    }
    this.scrapeGlow.visible = on;
    this.scrapeW = THREE.MathUtils.clamp(this.scrapeW + (on ? dt * 2.5 : -dt * 1.2), 0, 1);
  }

  /** Reeled right in: his hands off the grabber and onto her ladder. */
  private startClimb(): void {
    this.ride = 'climb';
    this.climbU = 0;
    this.climbT = 0;
    this.climbFrom.copy(this.level.jet.root.worldToLocal(this.player.camera.position.clone()));
    this.gruntAt = 1.5;
    this.setObjective(`HOLD ${keyName(Controls.key('forward'))} — CLIMB`);
    this.tongue.state = 'back';
    this.grabArm.stow = 1;
    this.grabArm.update(0, this.player);
    this.ctx.audio.squelchPop();
    this.ctx.audio.effortGrunt(0.8);
    this.shake = Math.max(this.shake, 0.8);
  }

  /** Her ladder, held still for him (trailing back in the wind, not thrashing about) while he's on it. */
  private poseLadder(): void {
    const links = this.level.jet.ladder.links;
    const t = this.T;
    links.forEach((l, i) => {
      l.rotation.x = i === 0 ? -0.62 + Math.sin(t * 2.3) * 0.03 : -0.015 + Math.sin(t * 3.1 + i) * 0.01;
      l.rotation.z = Math.sin(t * 1.7 + i) * 0.015;
    });
    this.level.jet.root.updateMatrixWorld(true);
  }

  /** Where a rung is, up from the bottom one (j 0 the bottom; 7 the bar across the hatch), world. */
  private rungAt(j: number, out = new THREE.Vector3()): THREE.Vector3 {
    const links = this.level.jet.ladder.links;
    const n = links.length;
    const k = Math.max(0, Math.min(n, j));
    const lo = Math.floor(k);
    const f = k - lo;
    const at = (i: number, o: THREE.Vector3): THREE.Vector3 => (i >= n ? this.level.jet.ladder.top.getWorldPosition(o) : links[n - 1 - i].localToWorld(o.set(0, -RUNG, 0)));
    at(lo, out);
    if (f > 0) out.lerp(at(Math.min(n, lo + 1), new THREE.Vector3()), f);
    return out;
  }

  private updateClimb(dt: number): void {
    const p = this.player;
    const cam = p.camera;
    const { input } = this.ctx;
    const J = this.level.jet;
    this.rideT += dt;
    this.poseLadder();
    const q = J.root.quaternion;
    const up = V(0, 1, 0).applyQuaternion(q);
    const fwd = V(0, 0, -1).applyQuaternion(q);
    // W: up, hand over hand
    const climbing = this.ride === 'climb' && input.isDown('KeyW');
    if (climbing) this.climbU = Math.min(6, this.climbU + dt * CLIMB_RATE);
    if (this.climbU >= this.gruntAt) {
      this.gruntAt += 2;
      this.ctx.audio.effortGrunt(0.7);
    }
    const n = J.ladder.links.length;
    // The ladder's line here, and his side of it: the forward side, the wind pinning him to it, facing aft and up it
    // towards the hatch (the hatch's flap hangs open aft of it)
    // (his eyes a rung or so over his feet, level with the hands' middle reach)
    const ea = Math.min(n - 1, this.climbU + 0.6);
    const a = this.rungAt(ea);
    const b = this.rungAt(ea + 1);
    const dir = b.clone().sub(a).normalize();
    const across = V(1, 0, 0).applyQuaternion(q);
    const toward = this.sideOf(dir, across, fwd);
    const eye = a.clone().addScaledVector(toward, 0.42);
    // (swung in under it and round onto its front, the first moment)
    this.climbT += dt;
    if (this.climbT < 0.7) {
      const k = smooth(this.climbT / 0.7);
      eye.copy(J.root.localToWorld(this.climbFrom.clone()).lerp(eye, k)).addScaledVector(up, -Math.sin(k * Math.PI) * 0.5);
    }
    const hatch = J.ladder.top.getWorldPosition(new THREE.Vector3());
    if (this.ride === 'in') {
      // Up into the hatch, the dark of her hold over him, and black
      this.inT += dt;
      const k = smooth(this.inT / 1.0);
      eye.lerp(hatch.clone().addScaledVector(up, -0.15).addScaledVector(toward, 0.1), k);
      this.fadeEl.style.transition = 'none';
      this.fadeEl.style.opacity = String(smooth((this.inT - 0.15) / 0.6));
      if (this.inT > 1.0 && this.phaseT < 99) {
        this.phaseT = 99;
        this.ctx.bus.emit(Events.Level18Complete);
      }
    } else if (this.climbU >= 6) {
      this.ride = 'in';
      this.inT = 0;
      this.setObjective('');
      this.ctx.audio.effortGrunt(1);
    }
    cam.position.copy(eye);
    cam.up.copy(up);
    const lookAt = this.ride === 'in' ? hatch.clone().addScaledVector(up, 4).addScaledVector(toward, -0.8) : this.rungAt(Math.min(n, this.climbU + 3)).addScaledVector(toward, -0.3);
    this.lookRel.lerp(lookAt.sub(J.root.position), Math.min(1, dt * 8));
    this.rideLook.copy(J.root.position).add(this.lookRel);
    cam.lookAt(this.rideLook);
    cam.rotateZ(Math.sin(this.T * 1.4) * 0.04);
    cam.fov += (76 - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    this.shake = Math.max(this.shake, 0.22);
    // His hands, one rung then the next: each lets go late in its turn and goes up two, over the top of the next
    const camRight = V(1, 0, 0).applyQuaternion(cam.quaternion);
    const hand = (o: THREE.Object3D, side: 'l' | 'r', phase: number): void => {
      const u = this.climbU + phase;
      const base = Math.floor(u / 2) * 2 + 1 - phase;
      const k = u / 2 - Math.floor(u / 2);
      const go = smooth((k - 0.55) / 0.4);
      const from = this.rungAt(base + 1);
      const to = this.rungAt(base + 3);
      const w = from.lerp(to, go).addScaledVector(camRight, side === 'l' ? -0.17 : 0.17);
      w.addScaledVector(toward, Math.sin(go * Math.PI) * 0.14);
      o.position.copy(cam.worldToLocal(w));
      o.quaternion.identity();
      const sx = side === 'l' ? -1 : 1;
      this.holdArms.set(side, o, rungGrip(sx, mixShape(RUNG_SHAPE, REACH_SHAPE, Math.sin(go * Math.PI))));
    };
    hand(this.handR, 'r', 0);
    hand(this.handL, 'l', 1);
    this.holdArms.update();
    this.engine?.setThrust(1);
    this.engine?.setDistance(10);
    this.wind?.set(0.85);
    this.wind?.setRush(0.7);
  }

  /** Off the ladder, the side he's on (forward of it). */
  private sideOf(dir: THREE.Vector3, across: THREE.Vector3, fwd: THREE.Vector3): THREE.Vector3 {
    const s = new THREE.Vector3().crossVectors(across, dir).normalize();
    return s.dot(fwd) < 0 ? s.negate() : s;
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
      // Heavy off the mark while the engines spool, then the power on down the runway and off the end of it;
      // then her line at the pace it wants (the same whether he's on the end of the tongue or not)
      const ps = this.jetS - EDGE_S;
      const a = ps < 0 ? (this.rollT < SPOOL ? 1.0 : ROLL_ACC) : this.path.accel(ps, this.jetV);
      this.jetV += a * wdt;
      this.jetS += this.jetV * wdt;
      // At flying speed, the moment (she isn't going to lift: she's going off the end)
      if (!this.vr && this.jetV >= VR) {
        this.vr = true;
        if (this.phase === 'roll') this.startMoment();
      }
    }
    // Her wheels up once she's off the edge and away
    if (this.jetS > EDGE_S + 60) this.gearUp = Math.min(1, this.gearUp + wdt / 3.2);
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

  /** Her on her line: on the runway till its end, then off it. */
  private placeJet(): void {
    const J = this.level.jet.root;
    const s = this.jetS - EDGE_S;
    this.path.point(s, J.position);
    this.path.attitude(s, J.quaternion);
    J.updateMatrixWorld(true);
  }

  // ================================================================ the frame

  /** Skippable: the boss getting aboard. */
  get cutscene(): boolean {
    return this.phase === 'door' && this.phaseT > 0.5;
  }

  /** All of it already happened. */
  skipCutscene(): boolean {
    this.timers.length = 0;
    this.dialogue.close();
    this.skipOpening();
    return true;
  }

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
    animateJet(J, this.wt, wdt, this.jetV, this.phase === 'ride' ? 1 : this.jetS > EDGE_S ? 0.5 : 0.1, J.root.position.x > ROOF.x0 - 2 ? 0 : null);
    if (this.phase === 'ride' && (this.ride === 'climb' || this.ride === 'in')) this.poseLadder();
    this.sky.update(this.wt);
    this.shards.update(wdt);
    this.embers.update(wdt);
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
    if ((e.code === 'Space' || e.code === 'Enter') && this.phase === 'gone' && this.phaseT > 2.6) this.ctx.bus.emit(Events.RestartLevel18b, { checkpoint: 1 });
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }
}
