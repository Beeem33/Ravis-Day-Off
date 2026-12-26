import { TOUCH } from '../core/Touch';
import * as THREE from 'three';
import { Colognes } from '../entities/Colognes';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { IntroOfficeBuilder, IntroLevelData } from '../environment/IntroOfficeBuilder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { WeaponViewmodel } from '../entities/WeaponViewmodel';
import { TakedownViewmodel } from '../entities/TakedownViewmodel';
import { EmoteViewmodel } from '../entities/EmoteViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { armWithAK } from '../entities/AkModel';
import { FPSHUD } from '../ui/FPSHUD';
import type { BreakableGlass } from '../environment/BreakableGlass';
import { TermsComputer } from '../ui/TermsComputer';
import { PHOTOS } from '../ui/RaviFiles';
import { shootOfficePhotos } from './OfficePhotos';
import { SlowMo } from '../core/SlowMo';
import { QtePrompt } from '../ui/QtePrompt';
import { CameraFX } from '../core/CameraFX';
import { DialogueBox } from '../ui/DialogueBox';
import { WorldHandsViewmodel, HAND_HOOK, HAND_OPEN, mixShape } from '../entities/WorldHandsViewmodel';
import { typingPose } from './PrologueScene';

const FIRE_COOLDOWN = 0.17;
const MAG_SIZE = 10;

// ---- Cutscene beats, in seconds from the top of the level
const T_CHIRP = 0.8; // a radio keyed somewhere close: nobody thinks anything of it
const T_HEAR = 1.6; // Priya stops typing: "you hear that sound?"
const T_TURN0 = 2.0; // Ravi looks up from his screen...
const T_TURN1 = 3.3; // ...and round at the closet door across the floor
const T_RADIO1 = 3.5; // the voice in there: reporting normal activity
const T_RADIO2 = 6.1; // ...preparing to breach
const T_UP = 8.2; // Priya up out of her chair
const T_DRAW0 = 8.4; // Ravi looks down at the pistol on his desk, and steps to it
const T_REACH = 8.75; // his open hand comes in from the right, over the desk
const T_GRAB = 9.45; // ...the fingers close round the grip
const T_LIFT = 9.65; // he lifts it off the desk
const T_DRAW1 = 10.3; // ...into the hold, the other hand on it
const T_WALK0 = 10.4; // across to the closet
const T_WALK1 = 15.6; // ...and stops at its door
const T_PRIYA0 = 12.6; // she falls in behind him as he crosses the floor
const T_PRIYA1 = 15.9;
const T_HANDLE0 = 15.8; // the left hand off the gun, out to the handle
const T_HANDLE1 = 16.45; // ...on it
const T_KICK = 16.85; // and the door comes in on him
const T_DOWN = T_KICK + 0.62; // on his back on the carpet
const T_STEP0 = T_KICK + 0.75; // the agent steps out onto the door
const T_STEP1 = T_KICK + 1.55;
const T_EXEC = T_KICK + 2.15; // over Ravi, at her
const T_LOOKGUN = T_KICK + 3.25; // eyes off her, onto the pistol on the floor
const T_FREACH = T_KICK + 3.5; // his hand out to it
const T_FGRAB = T_KICK + 4.1;
const T_FLIFT = T_KICK + 4.28;
/** ...the pistol whips up off the floor onto the agent, and time all but stops. */
const T_WHIP = T_FLIFT + 0.24;
const T_END = T_WHIP + 1;
/** Real seconds to get up off the floor once the agent's down. */
const RISE_TIME = 1.35;
/** Where he steps to, at the end of the desk the pistol is lying on. */
const GRAB_STAND = new THREE.Vector3(-4.38, 0, -1.5);
/** His walk to the closet: round the end of his desk, out through his doorway, across the floor. */
const WALK = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-4.38, 0, -1.5),
  new THREE.Vector3(-2.7, 0, -0.35),
  new THREE.Vector3(-1.0, 0, 0.15),
  new THREE.Vector3(0.8, 0, -0.25),
  new THREE.Vector3(2.45, 0, -1.45),
  new THREE.Vector3(3.2, 0, -2.3)
]);
const DOOR_STAND = new THREE.Vector3(3.2, 0, -2.3);
/** Where the door throws him: back and off to the left of it, on the carpet. */
const FLOOR_AT = new THREE.Vector3(2.25, 0, -0.62);
const FLOOR_EYE = 0.44;
/** Where the pistol ends up when it leaves his hand. */
const GUN_REST = new THREE.Vector3(2.62, 0, -1.15);
const STAND_EYE = 1.63;

function smooth(u: number): number {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
}

/** Yaw/pitch that looks from `from` at `to` (camera convention: yaw 0 looks down -z). */
function lookAngles(from: THREE.Vector3, to: THREE.Vector3): [number, number] {
  const d = to.clone().sub(from);
  return [Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))];
}

/** Nearest way round from angle `a` to `b`. */
function wrapTo(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d;
}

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

/**
 * IntroLevelScene — the opening. Ravi is at his desk in the back office when
 * Priya hears a radio in the maintenance closet across the floor: somebody in
 * there reporting in, and getting ready to breach. He takes the pistol off his
 * desk and the two of them go to the door; as he reaches for the handle it's
 * kicked down on top of him, the gun goes out of his hand, and the agent
 * shoots her over him. Flat on his back, he gets to the pistol on the floor —
 * slow motion, one shot — and gets up.
 *
 * The cutscene and the gameplay share one camera (the FPSPlayer's, in
 * `cinematic` mode) so the handover is a continuation rather than a cut.
 */
export class IntroLevelScene extends CombatScene<IntroLevelData> {
  private weapon!: WeaponViewmodel;
  private takedownVm!: TakedownViewmodel;
  /** Middle-finger emote on T; the left hand goes back to work on reload. */
  private emote!: EmoteViewmodel;
  /** Deadbull on G: three seconds with no gun, and he's back on full health. */
  private drink!: DrinkViewmodel;
  /** Drop kick on Q. */
  private dropKick!: DropKickViewmodel;
  /** Who the kick was aimed at when Q went down. */
  private kickVictim: Enemy | null = null;
  /** The agent, if he's currently held for a knife execution. */
  private takedown: Enemy | null = null;
  private agent!: Enemy;
  private agentAI: EnemyAI | null = null;
  private coworker!: Enemy;
  private hud!: FPSHUD;

  private phase: 'terms' | 'cutscene' | 'play' | 'leaving' | 'dead' = 'cutscene';
  /** The Terms and Conditions on his monitor, before anything happens (a new game only). */
  private terms: TermsComputer | null = null;
  private termsHint: HTMLElement | null = null;
  /** The monitor's own material (the news), put back once he's agreed. */
  private screenMat: THREE.Material | null = null;
  /** Seconds since the agreement went through and the camera started pulling back. */
  private pullT = -1;
  private termsTime = 0;
  private t = 0;
  private beats = new Set<string>();
  private fireCooldown = 0;
  private ammo = MAG_SIZE;
  private agentDown = false;
  private fade = 0; // 0..1 black wipe on the way out
  /** The chair's built-in yaw, so the swivel is relative to it. */
  private chairYaw = 0;
  /** Looking down at the pistol on the desk, from where he leans in over it. */
  private gunYaw = 0;
  private gunPitch = 0;

  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private letterbox!: HTMLElement;
  private fadeEl!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private corpsePooled = new Set<Enemy>();
  /**
   * The first shot. 'off' till the whip lands; 'wait' in the slow motion for
   * the click; 'shot' while he goes over; 'done' once time has caught up.
   */
  private qte: 'off' | 'wait' | 'shot' | 'done' = 'off';
  /** Real seconds in the current QTE state. */
  private qteT = 0;
  /** The last frame's real length: Ravi's own arms run on it while the world crawls. */
  private realDt = 1 / 60;
  private heartT = 0;
  private slow!: SlowMo;
  private prompt!: QtePrompt;
  /** Where the camera was aiming last frame, for the whip's sway. */
  private lastYaw = 0;
  /** Lines along the bottom: Priya, the radio, Ravi. */
  private dialogue!: DialogueBox;
  /** His left hand out to the closet's handle (the right's got the gun). */
  private closetHands!: WorldHandsViewmodel;
  /** Looking at the closet door from his desk. */
  private closetYaw = 0;
  /** Where the camera's eye is while it's not at his standing height (knocked down, getting up), and its roll. */
  private camEye: THREE.Vector3 | null = null;
  private camRoll = 0;
  /** A bob and a lean added to the standing eye (the walk over, leaning in at the door). */
  private camOffset = new THREE.Vector3();
  /** Real seconds into getting up, once the first shot's done; -1 before. */
  private riseT = -1;
  /** Where the look was when the door hit him, to come off it. */
  private hitYaw = 0;
  private hitPitch = 0;
  /** The desk pistol's been swapped for a copy of the real one. */
  private propSwapped = false;
  /** The chair she rolls back out of when she stands. */
  private chairFrom = new THREE.Vector3();

  /** `withTerms`: open on the Terms and Conditions (a new game, not a restart after dying). */
  constructor(ctx: GameContext, private readonly withTerms = false) {
    super(ctx);
  }

  /** For a save: 1 once the Terms and Conditions are behind him. */
  get savePoint(): number {
    return this.phase === 'terms' ? 0 : 1;
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x0a0c10);
    this.scene.fog = new THREE.Fog(0x0a0c10, 22, 55);

    this.level = new IntroOfficeBuilder().build();
    this.scene.add(this.level.group);
    // Cologne: on the filing cabinet in the corner behind him
    Colognes.place(this.scene, 'keypad', new THREE.Vector3(-8.57, 1.4205, 1.6), Math.PI / 2, () => (this.player && this.player.alive && !this.player.cinematic ? this.player.camera : null));

    this.world = this.createPhysicsWorld(this.level.colliders);

    this.player = new FPSPlayer(this.level.playerSpawn, this.level.playerSpawnYaw, input, audio, bus);
    this.player.cinematic = true;
    this.player.pitch = this.level.introPitch; // aimed at the news on his screen
    this.scene.add(this.player.camera);
    this.player.onVaultGlass = (c) => this.vaultGlass(c);
    // Dies as a ragdoll; the pistol goes with him unless it's still in the drawer or stowed for a drink
    this.ragdollOnDeath(() => (this.weapon.stow < 0.5 ? 'pistol' : null));

    this.weapon = new WeaponViewmodel(this.player.camera);
    this.weapon.stow = 1; // still in the drawer
    this.weapon.onReloadEvent = (e) => {
      if (e === 'magOut') audio.magOut();
      else if (e === 'magIn') audio.magIn();
      else if (e === 'rack') audio.slideRack();
      else if (e === 'done') this.ammo = MAG_SIZE;
    };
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
    // Knife takedown arms (F next to the agent)
    this.takedownVm = new TakedownViewmodel(this.player.camera);
    this.takedownVm.onEvent = (e, i) => {
      const victim = this.takedown;
      if (e === 'grab') {
        if (victim) audio.enemyShout(1);
      } else if (e === 'draw') {
        audio.knifeDraw();
      } else if (e === 'stab') {
        // Blade in — held up on the knife, not dropped yet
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
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    // The coworker — a civilian, no AI; she is only here to die.
    const cw = this.level.coworkerSpawn;
    this.coworker = new Enemy(cw.pos, cw.yaw, 0, { name: 'PRIYA', civilian: true });
    this.coworker.naturalArms = true;
    this.coworker.setSitting(true, true); // at the desk until the door goes in
    this.chairYaw = this.level.coworkerChair.rotation.y;
    this.scene.add(this.coworker.root);
    for (const p of this.coworker.parts) this.level.shootables.push(p);

    // The agent — rifle already up as he comes through the door; his AI is
    // withheld until the cutscene is done.
    const ag = this.level.agentSpawn;
    this.agent = new Enemy(ag.pos, ag.yaw, 1, { name: 'POLICE FORCE AGENT' });
    // The real AK, the whole textured model: he is seen from a few metres
    // away, side-on, for the length of the cutscene
    armWithAK(this.agent, true);
    this.agent.setAiming(true); // waiting behind the door with it already shouldered
    this.scene.add(this.agent.root);
    for (const p of this.agent.parts) this.level.shootables.push(p);

    // From his desk, the closet door across the floor (through the glass)
    this.closetYaw = lookAngles(this.level.playerSpawn.clone().setY(STAND_EYE), new THREE.Vector3(3.2, 1.3, -3))[0];
    this.chairFrom.copy(this.level.coworkerChair.position);
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.closetHands = new WorldHandsViewmodel(this.player.camera, this.scene);

    // The pistol on the desk: the gun's own frame where it lies (the prop is
    // built upright and tipped onto its flank; the viewmodel's frame sits
    // 7cm above the prop's), for the hand to reach to and lift it out of
    const dg = this.level.deskGun;
    dg.updateWorldMatrix(true, true);
    const lying = dg.children[0];
    this.weapon.reachWorld = lying.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.07, 0));
    const gunAt = dg.getWorldPosition(new THREE.Vector3());
    const eye = this.leanEye(1);
    this.gunYaw = Math.atan2(-(gunAt.x - eye.x), -(gunAt.z - eye.z));
    this.gunPitch = Math.atan2(gunAt.y - eye.y, Math.hypot(gunAt.x - eye.x, gunAt.z - eye.z)) + 0.12;

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 1, this.player.maxHealth);
    this.buildUI();
    this.slow = new SlowMo(this.ctx.engine);
    this.prompt = new QtePrompt(this.ui);
    if (this.withTerms) this.startTerms();

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.phase = 'dead';
      })
    );

    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
  }

  exit(): void {
    for (const u of this.unsubs) u();
    this.agentAI?.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.hud.destroy();
    this.dialogue.destroy();
    this.closetHands.dispose();
    this.ui.remove();
    this.terms?.dispose();
    this.slow.reset();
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
      <div class="intro-skip">[ SPACE ] SKIP</div>
      <div class="intro-objective"></div>
      <div class="intro-fade"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
  }

  // ------------------------------------------------- terms and conditions

  /**
   * Before the cutscene, Ravi is leaning right into his screen: the Terms and
   * Conditions are up and he has to scroll through them and agree. The
   * controls are the clauses. The pointer is a bowl of curry.
   */
  private startTerms(): void {
    const face = this.level.ravisScreen;
    this.phase = 'terms';
    // The photos on his PC are taken here, in this office, with the real models
    if (!PHOTOS.team) {
      shootOfficePhotos(this.ctx.engine.renderer, this.scene, (p) => {
        PHOTOS.team = p.team;
        PHOTOS.stranger = p.stranger;
        PHOTOS.maheer = p.maheer;
      });
    }
    this.terms = new TermsComputer(face, 0.66, 0.44, this.ctx.audio);
    this.screenMat = face.material as THREE.Material;
    face.material = this.terms.material;
    // No bars, no skip: this isn't a cutscene, it's paperwork
    this.letterbox.classList.add('open');
    this.ui.querySelector('.intro-skip')!.classList.add('gone');
    const hint = document.createElement('div');
    hint.className = 'intro-terms-hint';
    hint.innerHTML = TOUCH
      ? '<b>TAP</b> MOVE THE CURRY &nbsp;·&nbsp; <b>DOUBLE-TAP</b> TO OPEN &nbsp;·&nbsp; <b>SWIPE</b> SCROLL'
      : '<b>MOUSE</b> MOVE THE CURRY &nbsp;·&nbsp; <b>DOUBLE-CLICK</b> TO OPEN &nbsp;·&nbsp; <b>WHEEL</b> SCROLL';
    this.ui.appendChild(hint);
    this.termsHint = hint;
    this.ctx.input.exitPointerLock();
  }

  private updateTerms(dt: number): void {
    const { input } = this.ctx;
    const terms = this.terms!;
    this.termsTime += dt;
    this.player.update(dt, this.level.colliders);
    this.weapon.update(dt, this.player, 0, 0, false);
    this.agent.update(dt);
    this.coworker.update(dt);
    this.stepWorld(dt);

    // Where the cutscene's camera is (the player has just put it there)...
    const cam = this.player.camera;
    const homePos = cam.position.clone();
    const homeQ = cam.quaternion.clone();
    // ...and his face right up against the screen, the window filling the view
    const face = this.level.ravisScreen;
    face.updateWorldMatrix(true, false);
    const centre = face.getWorldPosition(new THREE.Vector3());
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(face.matrixWorld);
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const d = Math.max(0.22 / (tanV * 0.86), 0.33 / (tanV * cam.aspect * 0.94));
    // Held still, square on to the screen, while he's using it
    const closePos = centre.clone().addScaledVector(normal, d);
    const closeQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(closePos, centre, new THREE.Vector3(0, 1, 0)));

    // Once it's signed, he sits back and the cutscene picks up from there
    if (terms.done && this.pullT < 0) {
      this.pullT = 0;
      this.termsHint?.classList.add('gone');
    }
    let k = 1;
    if (this.pullT >= 0) {
      this.pullT += dt;
      const u = Math.min(1, this.pullT / 1.3);
      k = 1 - u * u * (3 - 2 * u);
    }
    cam.position.lerpVectors(homePos, closePos, k);
    cam.quaternion.slerpQuaternions(homeQ, closeQ, k);
    cam.updateMatrixWorld(true);
    terms.update(dt, cam);

    if (this.pullT >= 1.3) this.endTerms();
    input.consumeClick();
    input.endFrame();
  }

  private endTerms(): void {
    // The signed agreement stays up on his screen; the PC just stops listening
    this.terms?.release();
    this.termsHint?.remove();
    this.termsHint = null;
    this.letterbox.classList.remove('open');
    this.ui.querySelector('.intro-skip')!.classList.remove('gone');
    this.phase = 'cutscene';
    this.t = 0;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    this.objective.classList.add('show');
  }

  // ------------------------------------------------------------- cutscene

  /** Run `fn` once, the first time `t` passes `at`. */
  private beat(key: string, at: number, fn: () => void): void {
    if (this.t < at || this.beats.has(key)) return;
    this.beats.add(key);
    fn();
  }

  /**
   * The pistol lying on the desk is the low-detail stand-in till the real
   * model's loaded; then it becomes a copy of the very gun he'll be holding,
   * laid exactly where the viewmodel picks it up from.
   */
  private realPistolProp(): void {
    if (this.propSwapped) return;
    const copy = this.weapon.propCopy();
    if (!copy) return;
    this.propSwapped = true;
    const lying = this.level.deskGun.children[0];
    for (const c of lying.children) c.visible = false;
    copy.position.set(0, 0.07, 0);
    lying.add(copy);
  }

  private updateCutscene(dt: number): void {
    const { audio } = this.ctx;
    this.t = Math.min(this.t + dt, this.qte === 'off' ? Infinity : T_WHIP);
    const t = this.t;
    const L = this.level;
    this.dialogue.update(this.realDt);
    this.camOffset.set(0, 0, 0);
    this.camRoll = 0;
    this.camEye = null;

    // ---------------------------------------------------------------- beats
    const closetMouth = new THREE.Vector3(3.2, 1.1, -3);
    const toCloset = (): number => this.player.position.distanceTo(closetMouth);
    this.beat('chirp', T_CHIRP, () => audio.radioChirp(toCloset()));
    this.beat('hear', T_HEAR, () => {
      this.dialogue.play([{ speaker: 'PRIYA', text: 'Ravi... you hear that sound?', pitch: 1.25 }], () => {}, 1.0);
      this.coworker.setConcerned();
    });
    this.beat('radio1', T_RADIO1, () => {
      audio.radioChatter(toCloset(), 13);
      this.dialogue.play([{ speaker: 'RADIO', text: '...Unit Four. Floor one — reporting normal activity.', pitch: 0.7 }], () => {}, 0.9);
    });
    this.beat('radio2', T_RADIO2, () => {
      audio.radioChatter(toCloset(), 12);
      this.dialogue.play([{ speaker: 'RADIO', text: 'Copy. Preparing to breach. Exterminate the facility.', pitch: 0.7 }], () => {}, 1.1);
      this.coworker.setScared();
    });
    this.beat('up', T_UP, () => {
      this.coworker.setSitting(false);
      audio.chairScrape?.();
    });
    this.beat('grab', T_GRAB, () => {
      L.deskGun.visible = false; // the viewmodel is holding it now
      audio.scuff();
    });
    this.beat('lift', T_LIFT, () => audio.magIn());
    this.beat('behind', T_DRAW1, () =>
      this.dialogue.play(
        [
          { speaker: 'PRIYA', text: 'Ravi — is that a gun?', pitch: 1.3 },
          { speaker: 'RAVI', text: 'Stay behind me.', pitch: 1 }
        ],
        () => {},
        0.8
      )
    );
    this.beat('dont', T_HANDLE0, () => this.dialogue.play([{ speaker: 'PRIYA', text: "Ravi, don't—", pitch: 1.3 }], () => {}, 0.5));
    this.beat('handle', T_HANDLE1, () => audio.scuff());
    this.beat('kick', T_KICK, () => this.kickDoor());
    this.beat('down', T_DOWN, () => {
      audio.backLanding();
      audio.knockoutHit(2.2);
      CameraFX.kick('shotgun');
    });
    this.beat('exec', T_EXEC, () => this.executeCoworker());
    this.beat('lookgun', T_LOOKGUN, () => this.aimAtFloorGun());
    this.beat('fgrab', T_FGRAB, () => {
      L.deskGun.visible = false;
      audio.scuff();
      // He hears it come off the floor
      audio.enemyShout(2);
    });
    this.beat('flift', T_FLIFT, () => {
      audio.magIn();
      audio.punchSwish();
    });
    this.beat('whip', T_WHIP, () => this.beginQte());

    // ------------------------------------------------------------- Ravi
    this.updateRaviCut(t, dt);
    // ---------------------------------------------------------- the door
    this.updateDoorCut(t);
    // ------------------------------------------------------------ Priya
    this.updatePriyaCut(t, dt);
    // -------------------------------------------------------- the agent
    if (t >= T_STEP0 && t <= T_STEP1 + 0.2) {
      const u = smooth((t - T_STEP0) / (T_STEP1 - T_STEP0));
      this.agent.position.lerpVectors(L.agentSpawn.pos, L.agentFiringPos, u);
      this.agent.setWalk(u < 1 ? 1 : 0);
    }
    if (this.agent.alive && t >= T_KICK) {
      // At her first, over him; then round on Ravi as he goes for the pistol
      if (t < T_EXEC + 0.6 && this.coworker.alive) {
        this.agent.faceToward(this.coworker.position, dt, 5);
        this.agent.setAimPitch(0);
      } else {
        this.agent.faceToward(this.player.position, dt, 2.6);
        // Down at him on the floor, not out over his head
        const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
        const flat = Math.hypot(eye.x - this.agent.position.x, eye.z - this.agent.position.z);
        this.agent.setAimPitch(Math.atan2(eye.y - (this.agent.position.y + 1.45), flat));
      }
    }

    this.updateQte(dt);
  }

  /** Ravi's own camera, hands and gun through the cutscene, by the clock. */
  private updateRaviCut(t: number, dt: number): void {
    const p = this.player;
    const w = this.weapon;
    const p0 = this.level.introPitch; // head down over the monitor

    // ---- At the desk: look up and round at the closet, then down to the pistol and up with it
    if (t < T_WALK0) {
      p.yaw = track(
        [
          [0, 0], [T_TURN0, 0], [T_TURN1, this.closetYaw],
          [T_DRAW0, this.closetYaw], [T_REACH + 0.2, this.gunYaw], [T_LIFT, this.gunYaw], [T_WALK0, this.walkYaw(0)]
        ],
        t
      );
      p.pitch = track(
        [[0, p0], [T_TURN0, p0], [T_TURN1, -0.02], [T_DRAW0, -0.02], [T_REACH + 0.2, this.gunPitch], [T_LIFT, this.gunPitch], [T_DRAW1, -0.06]],
        t
      );
      // A step along to the end of the desk where it's lying
      const step = track([[T_DRAW0, 0], [T_GRAB - 0.1, 1]], t);
      p.position.lerpVectors(this.level.playerSpawn, GRAB_STAND, step);
    } else if (t < T_KICK) {
      // ---- Across the floor to the closet, the gun up, then the hand out to the handle
      const u = smooth((t - T_WALK0) / (T_WALK1 - T_WALK0));
      p.position.copy(WALK.getPointAt(u));
      const yaw = this.walkYaw(u);
      const handle = this.level.closetHandle;
      const eye = p.position.clone().setY(STAND_EYE);
      const [hy, hp] = lookAngles(eye, handle.clone().setY(1.25));
      const k = smooth((t - T_WALK1 + 0.6) / 0.8);
      p.yaw = yaw + (wrapTo(yaw, hy) - yaw) * k * 0.6;
      p.pitch = -0.06 + (hp - -0.06) * k * 0.7;
      // Walking: a soft bob and sway, fading as he slows at the door
      const pace = Math.min(1, Math.min(t - T_WALK0, T_WALK1 - t) / 0.5);
      if (pace > 0) {
        const ph = (t - T_WALK0) * 9.2;
        const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        this.camOffset.y = Math.abs(Math.sin(ph)) * 0.035 * pace - 0.02 * pace;
        this.camOffset.addScaledVector(right, Math.sin(ph) * 0.015 * pace);
        this.camRoll = Math.sin(ph) * 0.006 * pace;
      }
      // Leaning in at the door, his ear to it
      const lean = smooth((t - T_HANDLE0) / 0.6);
      if (lean > 0) {
        const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
        this.camOffset.addScaledVector(fwd, 0.08 * lean);
        this.camOffset.y -= 0.03 * lean;
      }
    } else if (this.riseT >= 0) {
      // ---- Up off the floor, the gun still on the doorway
      this.updateRise();
    } else {
      // ---- Knocked down, then on the floor
      this.updateFloorCam(t, dt);
      if (t >= T_FLIFT) this.whipCamera();
      else this.lookToFloorGun(t);
    }

    // ---- The gun: off the desk into the hold; held through the walk; lowered at the door; gone out of his hand
    if (t < T_KICK) {
      w.stow = t < T_REACH ? 1 : t > T_HANDLE0 ? 0.22 * smooth((t - T_HANDLE0) / 0.4) : 0;
      w.gunHidden = t < T_GRAB;
      w.reachFromLow = t < T_GRAB;
      w.reach = t < T_GRAB ? track([[T_REACH, 0], [T_GRAB, 1]], t) : track([[T_LIFT, 1], [T_DRAW1, 0]], t);
      w.handClose = track([[T_GRAB - 0.12, 0], [T_GRAB + 0.1, 1]], t);
      // Both hands on it across the floor; the left one comes off for the handle
      w.hideSupportHand = t < T_DRAW1 - 0.25 || t > T_HANDLE0;
    } else if (t < T_FREACH) {
      w.stow = 1;
      w.gunHidden = true;
      w.reach = 0;
      w.reachFromLow = false;
    } else {
      // Off the floor: the open hand in from the right, closing round it, and up onto him
      w.stow = 0;
      w.gunHidden = t < T_FGRAB;
      w.reachFromLow = t < T_FGRAB;
      w.reach = t < T_FGRAB ? track([[T_FREACH, 0], [T_FGRAB, 1]], t) : track([[T_FLIFT, 1], [T_WHIP - 0.03, 0]], t);
      w.handClose = track([[T_FGRAB - 0.12, 0], [T_FGRAB + 0.1, 1]], t);
      // One hand: it's a snap shot, the other one never gets there
      w.hideSupportHand = this.qte !== 'done';
    }

    // Reaching low for it (the desk, the floor): the shoulder dropped, so the upper arm leaves the frame at the bottom corner
    const onFloor = t >= T_FREACH && t < T_WHIP;
    const low = t >= T_REACH && t < T_DRAW1 ? (t < T_GRAB ? 1 : w.reach) : onFloor ? (t < T_FGRAB ? 1 : w.reach) : 0;
    // (further down and out on the floor, where he's reaching down past his own chest)
    const dropTo = onFloor ? new THREE.Vector3(0.3, -0.6, 0.16) : new THREE.Vector3(0.25, -0.5, 0.14);
    w.shoulderR = low > 0.001 ? new THREE.Vector3(0.172, -0.22, 0.08).lerp(dropTo, low) : null;

    // ---- His left hand, out to the closet's handle
    const hk = t < T_KICK ? smooth((t - T_HANDLE0) / (T_HANDLE1 - T_HANDLE0)) : 0;
    this.closetHands.visible = hk > 0;
    if (hk > 0) {
      const cam = p.camera;
      cam.updateMatrixWorld(true);
      const e = cam.matrixWorld.elements;
      const eye = new THREE.Vector3(e[12], e[13], e[14]);
      const fwd = new THREE.Vector3(-e[8], 0, -e[10]).normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      // Out of frame, low on the left, to over the lever, fingers round it
      const from = eye.clone().addScaledVector(right, -0.3).addScaledVector(fwd, 0.22).add(new THREE.Vector3(0, -0.62, 0));
      const h = this.level.closetHandle;
      const on = h.clone().add(new THREE.Vector3(-0.075, 0.035, 0.07));
      const wrist = from.lerp(on, hk);
      const along = new THREE.Vector3(0.75, -0.25, -0.6).normalize();
      const press = t > T_HANDLE1 ? Math.min(1, (t - T_HANDLE1) / 0.3) * 0.02 : 0;
      wrist.y -= press;
      this.closetHands.hand('l', { wrist, along, palm: new THREE.Vector3(0.1, -1, 0.15).normalize(), shape: mixShape(HAND_OPEN, HAND_HOOK, smooth((hk - 0.7) / 0.3)), lean: 0.3 });
      this.closetHands.hand('r', null);
    }
  }

  /** The way he's facing along the walk over, `u` of the way: ahead along it, squared up to the door at the end. */
  private walkYaw(u: number): number {
    const a = WALK.getPointAt(Math.min(1, u));
    const b = WALK.getPointAt(Math.min(1, u + 0.12));
    if (u > 0.97 || a.distanceTo(b) < 0.05) return 0;
    const along = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    // Eyes on the closet door more and more as he gets close
    const atDoor = lookAngles(a, new THREE.Vector3(3.2, 0, -3))[0];
    const k = smooth((u - 0.45) / 0.45);
    return along + (wrapTo(along, atDoor) - along) * k;
  }

  /**
   * Hit by the door and down: thrown back and to the left, the room going
   * over as he goes, onto his back. Then propped on an elbow: up at the
   * agent in the doorway, round at her when the shot goes, and down to the
   * pistol on the carpet.
   */
  private updateFloorCam(t: number, dt: number): void {
    const p = this.player;
    const v = Math.min(1, (t - T_KICK) / (T_DOWN - T_KICK));
    // Where he goes: flung back off the door, landing on his back
    const fl = 1 - Math.pow(1 - smooth(v * 1.15), 2);
    const pos = new THREE.Vector3().lerpVectors(DOOR_STAND, FLOOR_AT, fl);
    // The eye: holds a moment, then drops fast
    let y = STAND_EYE + (FLOOR_EYE - STAND_EYE) * Math.pow(Math.min(1, v * 1.05), 1.6);
    // Propped up onto his elbow for the gun
    const prop = smooth((t - T_LOOKGUN) / 0.6);
    y += 0.1 * prop;
    const toGun = GUN_REST.clone().sub(FLOOR_AT).setY(0).normalize();
    pos.addScaledVector(toGun, 0.14 * prop);
    p.position.set(pos.x, 0, pos.z);
    this.camEye = new THREE.Vector3(pos.x, y, pos.z);
    // The landing jolt
    if (t > T_DOWN && t < T_DOWN + 0.25) this.camEye.y -= Math.sin(((t - T_DOWN) / 0.25) * Math.PI) * 0.05;

    if (t < T_DOWN) {
      // Going over: the ceiling, the roll, the turn off the door
      const ceil = Math.sin(v * Math.PI) * 0.9;
      p.yaw = this.hitYaw + (wrapTo(this.hitYaw, this.hitYaw + 0.55) - this.hitYaw) * smooth(v);
      p.pitch = this.hitPitch + (0.5 - this.hitPitch) * smooth(v) + ceil * 0.6;
      this.camRoll = Math.sin(v * Math.PI * 0.85) * 0.32;
      return;
    }
    this.camRoll = 0.12 * (1 - prop);
    // What he's looking at, eased onto
    let target: THREE.Vector3;
    if (t < T_EXEC + 0.05) target = this.agent.headWorld(new THREE.Vector3()).add(new THREE.Vector3(0, -0.15, 0));
    else if (t < T_LOOKGUN) target = this.coworker.alive ? this.coworker.headWorld(new THREE.Vector3()) : this.coworker.corpseBase().setY(0.35);
    else return; // the floor gun: the reach and the whip have the look from here
    const [ty, tp] = lookAngles(this.camEye, target);
    const rate = t > T_EXEC && t < T_EXEC + 0.5 ? 11 : 5;
    const k = Math.min(1, dt * rate);
    p.yaw += (wrapTo(p.yaw, ty) - p.yaw) * k;
    p.pitch += (tp - p.pitch) * k;
  }

  /**
   * The agent's down: Ravi gets up off the carpet — a hand to the floor, up
   * onto a knee, standing — the pistol staying on the closet doorway.
   */
  private updateRise(): void {
    const p = this.player;
    this.riseT += this.realDt;
    const u = Math.min(1, this.riseT / RISE_TIME);
    const toGun = GUN_REST.clone().sub(FLOOR_AT).setY(0).normalize();
    const from = FLOOR_AT.clone().addScaledVector(toGun, 0.14).setY(FLOOR_EYE + 0.1);
    // Onto a knee first (about half height), then all the way up
    const knee = smooth(u / 0.45);
    const stand = smooth((u - 0.5) / 0.5);
    const y = from.y + (1.0 - from.y) * knee + (STAND_EYE - 1.0) * stand;
    const at = from.clone().lerp(FLOOR_AT, smooth(u));
    p.position.set(at.x, 0, at.z);
    this.camEye = new THREE.Vector3(at.x, y, at.z);
    this.camRoll = Math.sin(u * Math.PI) * -0.07;
    // Eyes on the doorway he went back through
    const [ty, tp] = lookAngles(this.camEye, new THREE.Vector3(3.2, 0.9, -3.3));
    const k = Math.min(1, this.realDt * 4);
    p.yaw += (wrapTo(p.yaw, ty) - p.yaw) * k;
    p.pitch += (tp - p.pitch) * k;
    if (this.riseT === this.realDt) this.ctx.audio.effortGrunt(0.6);
    if (u >= 1) {
      this.camEye = null;
      this.riseT = -1;
      this.beginPlay();
    }
  }

  /** Eyes down onto the pistol on the floor beside him, and the reach set up on it. */
  private aimAtFloorGun(): void {
    const dg = this.level.deskGun;
    dg.updateWorldMatrix(true, true);
    const lying = dg.children[0];
    this.weapon.reachWorld = lying.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.07, 0));
    const eye = FLOOR_AT.clone().setY(FLOOR_EYE + 0.1).addScaledVector(GUN_REST.clone().sub(FLOOR_AT).setY(0).normalize(), 0.14);
    const [y, p] = lookAngles(eye, dg.getWorldPosition(new THREE.Vector3()));
    // Not right down on it: eyes a little left of it and up, so it's in the lower right of the
    // frame and his arm comes up into view from under the bottom edge, shoulder and sleeve out of sight
    this.gunYaw = wrapTo(this.player.yaw, y + 0.24);
    this.gunPitch = p * 0.5;
  }

  /** The look on the floor, after the turn to her and the shot: down onto the pistol. */
  private lookToFloorGun(t: number): void {
    if (t < T_LOOKGUN || t > T_FLIFT) return;
    const k = smooth((t - T_LOOKGUN) / 0.4);
    const p = this.player;
    p.yaw += (this.gunYaw - p.yaw) * k;
    p.pitch += (this.gunPitch - p.pitch) * k;
  }

  /** The door coming in: off its hinges, onto him, and down flat; and the pistol out of his hand across the carpet. */
  private kickDoor(): void {
    const { audio } = this.ctx;
    audio.doorBreach();
    audio.effortGrunt(1.2);
    this.doorDust();
    this.level.closetSpill.visible = false;
    this.hitYaw = this.player.yaw;
    this.hitPitch = this.player.pitch;
    this.closetHands.visible = false;
    CameraFX.kick('shotgun');
    // She jumps back, hands up
    this.coworker.setHandsUp(true);
    this.ctx.bus.emit(Events.Sound, { position: this.agent.position.clone(), radius: 26, kind: 'impact' });
    this.level.deskGun.visible = true;
  }

  private updateDoorCut(t: number): void {
    const d = this.level.doorPivot;
    if (t < T_KICK) {
      // A rattle on the handle when he takes it — he's in there, right behind it
      if (t > T_HANDLE1) d.position.z = -3 + Math.sin(t * 70) * 0.002;
      return;
    }
    const v = Math.min(1, (t - T_KICK) / 0.5);
    // Over toward him and flat (lying, its middle 2.5cm up), slewing a little as it goes
    const tip = 1 - Math.pow(1 - v, 1.5);
    const settle = v >= 1 ? Math.exp(-(t - T_KICK - 0.5) * 9) * Math.sin((t - T_KICK - 0.5) * 30) * 0.05 : 0;
    d.rotation.set((Math.PI / 2 - 0.02) * tip - settle, 0.12 * tip, 0.04 * tip);
    d.position.set(3.2 + 0.05 * tip, 0.03 * tip + Math.sin(v * Math.PI) * 0.25, -3 + 0.18 * tip);
    if (v >= 1 && !this.beats.has('doorDown')) {
      this.beats.add('doorDown');
      this.ctx.audio.bodyThud(1.5);
      this.particles.dust(new THREE.Vector3(3.2, 0.05, -1.9), 1.6, 1.1);
    }
    // The pistol, out of his hand and away across the carpet
    const g = this.level.deskGun;
    const gu = Math.min(1, (t - T_KICK - 0.08) / 0.55);
    if (gu > 0) {
      const from = new THREE.Vector3(3.42, 1.15, -2.0);
      g.position.lerpVectors(from, GUN_REST, gu);
      g.position.y = from.y * (1 - gu) + Math.sin(gu * Math.PI) * 0.35 * (1 - gu * 0.4);
      g.rotation.set(0, -0.42 + gu * 7.4, 0);
      if (gu >= 1 && !this.beats.has('gunDown')) {
        this.beats.add('gunDown');
        g.position.copy(GUN_REST);
        this.ctx.audio.pistolClatter(0.8);
      }
    }
  }

  /** Priya: typing, the sound, round in her chair, up, and in behind him; then the shot. */
  private updatePriyaCut(t: number, dt: number): void {
    const c = this.coworker;
    const L = this.level;
    if (!c.alive) return;
    const chair = L.coworkerChair;
    const closet = new THREE.Vector3(3.2, 1.3, -3);
    if (t < T_HEAR) {
      c.pose = typingPose(t, 1.7, 'office');
      return;
    }
    c.speaking = (t > T_HEAR && t < T_HEAR + 0.9) || (t > T_DRAW1 && t < T_DRAW1 + 0.65) || (t > T_HANDLE0 && t < T_HANDLE0 + 0.4);
    if (t < T_UP) {
      // Hands off the keys, round in her chair toward the noise
      c.pose = { handR: new THREE.Vector3(0.15, 0.8, -0.38), handL: new THREE.Vector3(-0.15, 0.8, -0.38), curl: 0.4 };
      c.setHeadLook(closet);
      c.faceToward(closet, dt, 1.4);
      chair.rotation.y = this.chairYaw + (c.yaw - L.coworkerSpawn.yaw);
      return;
    }
    // Up: the chair rolls back out from under her
    const back = smooth((t - T_UP) / 0.7);
    chair.position.copy(this.chairFrom).add(new THREE.Vector3(0.1 * back, 0, -0.35 * back));
    if (t < T_KICK) {
      // Hands drawn in to her chest, worried; she watches the door, then him
      c.pose = { handR: new THREE.Vector3(0.06, 1.3, -0.2), handL: new THREE.Vector3(-0.05, 1.25, -0.2), curl: 0.6 };
      c.setHeadLook(t < T_PRIYA0 ? (t < T_DRAW1 ? this.player.position.clone().setY(1.6) : closet) : closet);
    } else {
      c.pose = null;
      c.setHeadLook(this.agent.headWorld(new THREE.Vector3()));
    }
    // In behind him as he gets to the door
    const from = L.coworkerSpawn.pos;
    const mid = new THREE.Vector3(3.75, 0, 0.55);
    const to = L.coworkerStandPos;
    if (t >= T_PRIYA0 && t <= T_PRIYA1 + 0.1) {
      const u = smooth((t - T_PRIYA0) / (T_PRIYA1 - T_PRIYA0));
      const at = u < 0.5 ? from.clone().lerp(mid, u * 2) : mid.clone().lerp(to, (u - 0.5) * 2);
      const ahead = u < 0.5 ? mid : to;
      c.position.copy(at);
      c.setWalk(u < 0.97 ? 0.55 : 0);
      c.faceToward(u < 0.97 ? ahead : closet, dt, 5);
    } else if (t > T_PRIYA1) {
      c.setWalk(0);
      c.faceToward(t < T_KICK ? closet : this.agent.position, dt, 4);
      // Back a step from it when the door comes in
      if (t > T_KICK) c.position.lerpVectors(to, to.clone().add(new THREE.Vector3(0, 0, 0.25)), smooth((t - T_KICK) / 0.4));
    } else {
      c.faceToward(t < T_DRAW1 ? this.player.position : closet, dt, 3);
    }
  }

  // --------------------------------------------------------- the first shot

  /** The camera after the lift: whipped round onto the agent's head, with a little overshoot, and held there. */
  private whipCamera(): void {
    const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
    const head = this.agent.alive ? this.agent.headWorld(new THREE.Vector3()) : this.agent.corpseBase().setY(0.6);
    const d = head.sub(eye);
    const aimYaw = Math.atan2(-d.x, -d.z);
    const aimPitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    let dy = aimYaw - this.gunYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const u = Math.min(1, (this.t - T_FLIFT) / (T_WHIP - T_FLIFT));
    // Out-back: fast off the desk, a touch past him, back on
    const c1 = 1.1;
    const e = 1 + (c1 + 1) * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
    if (this.qte === 'shot') {
      // Rides the kick, then drifts after him as he goes down
      const k = Math.min(1, this.qteT * 1.2);
      this.player.yaw += (this.gunYaw + dy - this.player.yaw) * 0.05 * k;
      this.player.pitch += (aimPitch - this.player.pitch) * 0.04 * k;
      return;
    }
    this.player.yaw = this.gunYaw + dy * e;
    this.player.pitch = this.gunPitch + (aimPitch - this.gunPitch) * e;
  }

  /** The whip lands on him: time all but stops, and the game asks for the shot. */
  private beginQte(): void {
    if (this.qte !== 'off') return;
    this.qte = 'wait';
    this.qteT = 0;
    this.heartT = 0.5;
    this.slow.target = 0.05;
    this.slow.rate = 7;
    this.ctx.audio.timeSlow();
    this.prompt.show('mouse', 'SHOOT', true);
    this.ui.querySelector('.intro-skip')!.classList.add('gone');
  }

  /** The click: one round, through the glass and into him. */
  private qteFire(): void {
    if (this.qte !== 'wait') return;
    const { audio } = this.ctx;
    this.qte = 'shot';
    this.qteT = 0;
    this.prompt.hit();
    // The click is the gesture the browser wants for the mouse; control comes back a beat later
    this.ctx.input.requestPointerLock();
    audio.playerGunshot();
    this.weapon.fire();
    CameraFX.kick('shotgun');
    this.ctx.bus.emit(Events.Sound, { position: this.player.position.clone(), radius: 30, kind: 'gunshot' });
    this.player.camera.updateMatrixWorld(true);
    const eye = this.player.camera.getWorldPosition(new THREE.Vector3());
    const head = this.agent.headWorld(new THREE.Vector3());
    const dir = head.clone().sub(eye).normalize();
    const end = this.castBullet(eye, dir, null);
    this.particles.tracer(this.weapon.muzzleWorld(), end);
    // Whatever was in the way, the round was his
    if (this.agent.alive) this.killEnemy(this.agent, head, dir, true, true, 'head', 1.6);
    // Off his feet and back the way the round was going, a cloud of it hanging behind him
    this.agent.launch(dir.clone().setY(0).normalize().multiplyScalar(3.2).setY(1.4));
    this.spatter(head.clone().addScaledVector(dir, 0.12), dir, true);
    // Hangs there a moment longer than a breath, then the world catches up
    this.slow.target = 0.12;
    this.slow.rate = 10;
  }

  /** Runs the QTE on the wall clock (the world's dt is crawling). */
  private updateQte(dt: number): void {
    const real = this.slow.update(dt);
    this.realDt = real;
    if (this.qte === 'off' || this.qte === 'done') return;
    this.qteT += real;
    // The lens closes in while it waits, and gives a little back on the shot
    const fov = this.qte === 'wait' ? 74 - 20 * Math.min(1, this.qteT * 2.2) : 54 + 20 * Math.min(1, Math.max(0, this.qteT - 1.1) / 0.6);
    if (Math.abs(this.player.camera.fov - fov) > 0.01) {
      this.player.camera.fov = fov;
      this.player.camera.updateProjectionMatrix();
    }
    if (this.qte === 'wait') {
      this.heartT -= real;
      if (this.heartT <= 0) {
        this.heartT = 1.05;
        this.ctx.audio.heartbeat();
      }
      return;
    }
    // 'shot': he goes over slow; then it snaps back and he's Ravi's own again
    if (this.qteT >= 1.25 && this.slow.target !== 1) {
      this.slow.target = 1;
      this.slow.rate = 5;
      this.ctx.audio.timeSnap();
    }
    if (this.qteT >= 1.75) {
      this.qte = 'done';
      this.slow.reset();
      // Up off the floor, then it's his
      this.riseT = 0;
    }
  }

  /** How far he's leaning in over the desk for the pistol, 0..1. */
  private leanAmount(): number {
    return track([[T_DRAW0 + 0.15, 0], [T_GRAB, 1], [T_LIFT, 1], [T_DRAW1, 0]], this.t);
  }

  /** Where his eye is when leaning `k` of the way in over the desk at the pistol. */
  private leanEye(k: number): THREE.Vector3 {
    const eye = GRAB_STAND.clone().setY(1.63);
    const gun = this.level.deskGun.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(gun.x - eye.x, 0, gun.z - eye.z).normalize();
    return eye.addScaledVector(fwd, 0.24 * k).add(new THREE.Vector3(0, -0.24 * k, 0));
  }

  /** The cutscene's own eye (on the floor, getting up), or its bob and lean on the standing one, and the roll. */
  private applyCutCam(): void {
    const cam = this.player.camera;
    if (this.camEye) cam.position.copy(this.camEye);
    else cam.position.add(this.camOffset);
    cam.rotation.z = this.camRoll;
  }

  /** The lean on top of the player's own camera placement (cutscene only). */
  private applyLean(): void {
    const k = this.leanAmount();
    if (k <= 0) return;
    const cam = this.player.camera;
    const off = this.leanEye(k).sub(this.leanEye(0));
    cam.position.add(off);
  }

  private executeCoworker(): void {
    const { audio } = this.ctx;
    this.agent.flashMuzzle();
    audio.enemyGunshot(this.agent.position.distanceTo(this.player.position));

    // The round has to land where the barrel is actually pointing. The
    // shoulder-height rifle is level, so it strikes at muzzle height — a
    // fixed chest offset put the wound near her hip while he was plainly
    // aiming at her head.
    this.agent.root.updateMatrixWorld(true);
    const muzzle = this.agent.muzzleWorld();
    const target = this.coworker.position.clone();
    target.y = muzzle.y;
    const dir = target.clone().sub(muzzle).normalize();
    const rel = target.y - this.coworker.position.y;

    this.particles.tracer(muzzle, target, 0xffe0b0);
    this.coworker.die(target, dir, this.world, rel > 1.44 ? 'head' : 'torso');
    audio.fleshHit();
    this.spatter(target, dir, true);
  }

  /**
   * The door going in throws up the dust: a roll of it across the carpet out
   * of the closet, and a sift of plaster off the frame above it.
   */
  private doorDust(): void {
    const mouth = new THREE.Vector3(3.2, 0, -2.6);
    this.particles.dust(mouth, 0.9, 0.55);
    for (let i = 0; i < 3; i++) {
      const at = new THREE.Vector3(2.85 + i * 0.35, 2.2, -2.86);
      this.particles.bulletDust(at, new THREE.Vector3(0, -0.6, 1).normalize(), 0xd8d2c6);
    }
  }

  /** Cutscene over: hand the same camera straight to the player. */
  private beginPlay(): void {
    if (this.phase !== 'cutscene') return;
    this.phase = 'play';
    this.t = T_END;
    this.player.position.set(FLOOR_AT.x, 0, FLOOR_AT.z);
    this.camEye = null;
    this.camRoll = 0;
    this.closetHands.visible = false;
    this.dialogue.close();
    this.weapon.stow = 0;
    // A skip can land before the cutscene's reach track finished — without
    // this the pistol stays frozen in the "lying on the desk" pose, invisible.
    this.weapon.reach = 0;
    this.weapon.reachWorld = null;
    this.weapon.reachFromLow = false;
    this.weapon.gunHidden = false;
    this.weapon.handClose = 1;
    this.player.cinematic = false;
    this.letterbox.classList.add('open');
    this.ui.querySelector('.intro-skip')!.classList.add('gone');
    this.hud.show();
    if (this.agentDown) {
      this.setObjective('NOW GET OUT — THE DOOR AT THE END OF THE HALL');
      this.ctx.input.requestPointerLock();
      return;
    }
    this.setObjective('THE ONE WHO SHOT HER IS STILL OUT THERE');

    // Now he gets to fight back
    this.agentAI = new EnemyAI(this.agent, {
      player: this.player,
      waypoints: this.level.waypoints,
      occluders: this.level.occluders,
      colliders: this.level.colliders,
      bus: this.ctx.bus,
      audio: this.ctx.audio,
      enemyFire: (e) => this.enemyFire(e)
    });
    // Ravi just racked a slide one room away. Without this the agent starts
    // on a patrol, drops the rifle off his shoulder and strolls off — he
    // should already be turning towards the noise.
    this.ctx.bus.emit(Events.Sound, {
      position: this.player.position.clone(),
      radius: 30,
      kind: 'gunshot'
    });
    this.ctx.input.requestPointerLock();
  }

  private skipCutscene(): void {
    if (this.phase !== 'cutscene' || this.t >= T_LOOKGUN) return;
    const L = this.level;
    // Fast-forward the world into the state the cutscene would have left it:
    // the door down, him on the floor and the pistol out of reach, her shot,
    // the agent on the door with his rifle on Ravi.
    this.dialogue.close();
    this.closetHands.visible = false;
    L.closetSpill.visible = false;
    L.doorPivot.rotation.set(Math.PI / 2 - 0.02, 0.12, 0.04);
    L.doorPivot.position.set(3.25, 0.03, -2.82);
    L.deskGun.visible = true;
    L.deskGun.position.copy(GUN_REST);
    L.deskGun.rotation.set(0, -0.42 + 7.4, 0);
    this.agent.position.copy(L.agentFiringPos);
    this.agent.setWalk(0);
    this.agent.setAiming(true);
    const c = this.coworker;
    c.pose = null;
    c.setSitting(false, true);
    c.setHandsUp(true);
    c.setScared();
    c.position.copy(L.coworkerStandPos).add(new THREE.Vector3(0, 0, 0.25));
    L.coworkerChair.position.copy(this.chairFrom).add(new THREE.Vector3(0.1, 0, -0.35));
    this.player.position.set(FLOOR_AT.x, 0, FLOOR_AT.z);
    this.weapon.reachFromLow = false;
    this.weapon.handClose = 1;
    this.weapon.hideSupportHand = true;
    for (const k of ['chirp', 'hear', 'radio1', 'radio2', 'up', 'grab', 'lift', 'behind', 'dont', 'handle', 'kick', 'down', 'doorDown', 'gunDown']) this.beats.add(k);
    if (!this.beats.has('exec')) {
      this.beats.add('exec');
      c.faceToward(this.agent.position, 1, 0.9);
      this.agent.faceToward(c.position, 1, 0.9);
      this.agent.root.updateMatrixWorld(true);
      this.executeCoworker();
    }
    this.agent.faceToward(this.player.position, 1, 0.9);
    this.agent.setAimPitch(-0.42);
    // Straight to him looking for the pistol: the first shot is never skipped
    this.t = T_LOOKGUN;
    this.player.yaw = lookAngles(FLOOR_AT.clone().setY(FLOOR_EYE), this.agent.headWorld(new THREE.Vector3()))[0];
    this.player.pitch = 0.5;
  }

  // ---------------------------------------------------------------- input

  private onClick(): void {
    if (this.phase === 'cutscene' && this.qte !== 'off') {
      if (this.qte === 'wait') this.qteFire();
      return;
    }
    if (this.phase === 'cutscene') {
      // The menu click that started the game is still propagating when this
      // scene mounts; ignore anything in the first moment.
      if (this.t > 0.5 && this.t < T_LOOKGUN) this.skipCutscene();
      return;
    }
    if (this.phase === 'dead') this.ctx.bus.emit(Events.RestartIntro);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'cutscene' && this.qte === 'off' && this.t < T_LOOKGUN && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      this.skipCutscene();
      return;
    }
    if (e.code === 'Escape' && this.phase === 'dead') this.ctx.bus.emit(Events.ReturnToMenu);
  }

  // --------------------------------------------------------------- update

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    this.realPistolProp();

    if (this.phase === 'terms' && this.terms) {
      this.updateTerms(dt);
      return;
    }
    if (this.phase === 'cutscene') {
      this.updateCutscene(dt);
      this.player.update(dt, this.level.colliders);
      this.applyLean();
      // The whip drags the pistol behind the turn
      let dYaw = this.player.yaw - this.lastYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.lastYaw = this.player.yaw;
      // Where the camera's eye is off his standing height (knocked down, getting up), and the walk's bob
      this.applyCutCam();
      this.closetHands.update();
      const sway = this.t > T_FLIFT && this.qte === 'off' ? THREE.MathUtils.clamp(-dYaw * 4200, -700, 700) : 0;
      // Sights up on him from the whip on, at his own speed rather than the world's
      const onHim = this.t > T_FLIFT + 0.08;
      this.weapon.aimLimit = this.qte === 'done' ? 1 : 0.62;
      this.weapon.update(this.qte === 'off' ? dt : this.realDt, this.player, sway, 0, onHim);
      // These have to run during the cutscene too, or the agent's rifle never
      // leaves his hip and her ragdoll never falls — the pose only caught up
      // once gameplay started ticking them.
      this.agent.update(dt);
      this.coworker.update(dt);
      this.poolCorpse(this.coworker);
      this.stepWorld(dt);
      // Drain the click queue — otherwise the click that started the game (or
      // skipped the cutscene) is still latched and fires a round the instant
      // control lands.
      input.consumeClick();
      input.endFrame();
      return;
    }

    const playable = this.phase === 'play';
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();

    // ---- Knife takedown: F next to the agent
    const tdTarget = playable && !this.takedown ? this.takedownTarget() : null;
    this.hud.setTakedownHint(!!tdTarget && input.pointerLocked);
    if (
      tdTarget &&
      input.wasPressed('KeyF') &&
      input.pointerLocked &&
      !this.weapon.reloading &&
      !this.drink.engaged &&
      !this.dropKick.engaged
    ) {
      this.takedown = tdTarget;
      this.player.cinematic = true;
      this.player.aiming = false;
      tdTarget.beginExecution(this.world);
      this.takedownVm.start();
    }
    if (this.takedown) {
      if (!this.player.alive) {
        this.takedownVm.abort();
        this.takedown = null;
        this.player.cinematic = false;
      } else {
        this.updateTakedownCamera(dt, _time);
      }
    }
    this.takedownVm.update(dt);
    const inTakedown = this.takedown !== null;
    if (playable) {
      // The pistol drops out of frame while both hands are on the knife, a
      // can, or the floor
      if (inTakedown || this.drink.engaged || this.dropKick.engaged) this.weapon.stow = Math.min(1, this.weapon.stow + dt * 6);
      else this.weapon.stow = Math.max(0, this.weapon.stow - dt * 5);
    }

    // ---- Middle-finger emote: T raises it and it stays up; T again, a
    // reload, the knife, or dying puts the hand back on the gun
    if (
      playable &&
      input.wasPressed('KeyT') &&
      this.player.alive &&
      input.pointerLocked &&
      !this.weapon.reloading &&
      !inTakedown
    ) {
      this.emote.toggle();
    }
    if (this.weapon.reloading || inTakedown || !this.player.alive) this.emote.cancel();
    this.weapon.hideSupportHand = this.emote.engaged;

    // ---- Deadbull on G. Not a cutscene: he keeps his feet and the mouse the
    // whole time, and the price of a full heal is three seconds with the gun
    // out of frame.
    if (
      playable &&
      input.wasPressed('KeyG') &&
      this.player.alive &&
      input.pointerLocked &&
      !inTakedown &&
      !this.weapon.reloading &&
      !this.dropKick.engaged
    ) {
      // The finger stays up if it was up: that is the left hand and this is
      // the right, and with the gun stowed there is nothing for it to do.
      this.drink.start();
    }
    if (!this.player.alive || inTakedown) this.drink.abort();

    // ---- Drop kick on Q. It plays whether or not anyone is in front of him:
    // a move that silently does nothing when you misjudge the range just
    // reads as a broken button.
    if (
      playable &&
      input.wasPressed('KeyQ') &&
      this.player.alive &&
      input.pointerLocked &&
      !inTakedown &&
      !this.weapon.reloading &&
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
    const busy = inTakedown || this.drink.engaged || this.dropKick.engaged;

    const aiming =
      playable && input.rightHeld && input.pointerLocked && this.player.alive && !this.weapon.reloading && !busy;
    this.player.aiming = aiming;
    this.player.update(dt, this.level.colliders);
    // Layered on after player.update so the leap and the landing ride on top
    // of the ordinary eye position instead of being overwritten by it
    this.dropKick.applyCamera(this.player);
    if (this.takedown) this.holdOn(this.takedownVm, this.takedown);
    this.weapon.update(dt, this.player, this.player.lastMouseDX, this.player.lastMouseDY, aiming);
    this.emote.update(dt, this.player);
    this.drink.update(dt, this.player);
    // A longer lens for the takedown, which the HUD letterboxes to match
    const targetFov = 74 - 22 * this.weapon.aimBlend - 10 * this.takedownVm.cinema;
    // Halfway, so the bars' own slide lands in step with the lens
    this.hud.setCinematic(this.takedownVm.cinema > 0.5, false);
    if (Math.abs(this.player.camera.fov - targetFov) > 0.01) {
      this.player.camera.fov = targetFov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.weapon.aimBlend > 0.5);

    // Shooting
    this.fireCooldown -= dt;
    const canFire =
      playable && this.player.alive && this.fireCooldown <= 0 && input.pointerLocked &&
      !this.player.sprinting && !this.weapon.reloading && !busy;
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
    if (input.wasPressed('KeyR') && this.player.alive && this.ammo < MAG_SIZE && !this.player.sprinting && !busy) {
      this.weapon.startReload();
    }
    this.hud.setAmmo(this.ammo, MAG_SIZE, this.weapon.reloading);

    // The agent
    this.agent.update(dt);
    if (this.agent.alive && !this.agent.beingExecuted) {
      this.agentAI?.update(dt);
      this.hud.setAlert(this.agentAI?.state === 'attack' && this.player.alive);
    } else {
      this.hud.setAlert(false);
    }
    this.hud.setHealth(this.player.health, this.player.regenProgress);
    this.poolCorpse(this.agent);
    this.coworker.update(dt);
    this.poolCorpse(this.coworker);

    if (playable) this.checkExit(dt);
    if (this.phase === 'leaving') this.updateLeaving(dt);

    this.stepWorld(dt);
    input.endFrame();
  }

  /** The agent, if he's alive, close, and roughly ahead of Ravi. */
  private takedownTarget(): Enemy | null {
    if (!this.player.alive || !this.agent.alive || this.agent.beingExecuted) return null;
    const to = this.agent.position.clone().sub(this.player.position);
    if (Math.abs(to.y) > 1.2) return null;
    to.y = 0;
    const d = to.length();
    if (d > 2.3 || d < 0.05) return null;
    if (to.normalize().dot(this.player.forwardDir()) < 0.5) return null;
    return this.agent;
  }

  /** Who the drop kick would land on right now, if anyone. */
  private kickTarget(): Enemy | null {
    if (this.phase !== 'play') return null;
    return this.kickTargetFrom([this.agent]);
  }

  /** Same choreography as the office level: square up, lock on, shake. */
  private updateTakedownCamera(dt: number, time: number): void {
    const enemy = this.takedown!;
    enemy.faceToward(this.player.position, dt, 12);
    const away = this.player.position.clone().sub(enemy.position).setY(0).normalize();
    // The knife works from here; a fist needs him closer, so the counter steps in
    const anchor = enemy.position.clone().addScaledVector(away, this.takedownVm.standOff);
    anchor.y = this.player.position.y;
    this.player.position.lerp(anchor, Math.min(1, dt * 6));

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

  private stepWorld(dt: number): void {
    for (const f of this.level.flickering) f.update(dt);
    for (const g of this.level.glassPanes) g.update(dt);
    // The thrown Deadbull empty is the only loose object this level makes, and
    // without this it hangs in the air at the point he let go of it
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
  }

  private poolCorpse(e: Enemy): void {
    if (e.alive || !e.settled || this.corpsePooled.has(e)) return;
    this.corpsePooled.add(e);
    const base = e.corpseBase();
    const under = this.surfaceBelow(base, 3);
    if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
    this.ctx.audio.bodyThud(this.player.position.distanceTo(base));
  }

  // ----------------------------------------------------------------- exit

  private checkExit(dt: number): void {
    void dt;
    if (!this.player.alive) return;
    const p = this.player.position;
    const inDoor = this.level.exitTrigger.containsPoint(new THREE.Vector3(p.x, p.y + 0.9, p.z));
    if (!inDoor) return;
    if (!this.agentDown) {
      this.setObjective('NOT YET — HE IS STILL BEHIND YOU');
      return;
    }
    this.phase = 'leaving';
    this.setObjective('');
    this.ctx.input.exitPointerLock();
  }

  private updateLeaving(dt: number): void {
    this.fade = Math.min(1, this.fade + dt * 1.4);
    this.fadeEl.style.opacity = String(this.fade);
    if (this.fade >= 1 && !this.beats.has('handoff')) {
      this.beats.add('handoff');
      this.ctx.bus.emit(Events.IntroComplete);
    }
  }

  render(renderer: THREE.WebGLRenderer): void {
    // First frame of the level pays for every shader at once, behind the fade
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }

  // ----------------------------------------------------------- ballistics

  private playerShoot(): void {
    const { audio, bus } = this.ctx;
    audio.playerGunshot();
    this.weapon.fire();
    bus.emit(Events.Sound, { position: this.player.position.clone(), radius: 30, kind: 'gunshot' });

    const speedFactor = this.player.currentSpeed / 6.6;
    let spread = 0.0045 + speedFactor * 0.028 + (this.player.crouching ? -0.002 : 0);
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
    /** A boot rather than a bullet: no hole, and no blood thrown. */
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    const { audio, bus } = this.ctx;
    enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
    if (opts.wound !== false) audio.fleshHit(); // a boot is not a bullet
    if (byPlayer) {
      audio.killConfirm();
      bus.emit(Events.HitMarker, { lethal: true });
    }
    // A kick leaves no wound, so there is nothing to throw on the walls
    if (opts.wound !== false) this.spatter(point, dir, true);

    if (enemy === this.agent) {
      this.agentDown = true;
      this.agentAI?.dispose();
      this.agentAI = null;
      bus.emit(Events.EnemyKilled, {
        name: enemy.name,
        remaining: 0,
        headshot,
        by: byPlayer ? 'RAVI' : 'FRIENDLY FIRE'
      });
      this.setObjective('NOW GET OUT — THE DOOR AT THE END OF THE HALL');
    }
  }

}
