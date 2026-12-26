import * as THREE from 'three';
import { Supplies } from './Supplies';
import { QuickMelee } from './QuickMelee';
import { Vending } from './Vending';
import { SaveGame } from './SaveGame';
import { CameraFX } from './CameraFX';
import { EventBus, Events } from './EventBus';
import { Colognes } from '../entities/Colognes';
import { TOUCH } from './Touch';
import { installLightLock } from '../fx/LightLock';
import { sweepGpu } from '../fx/GpuSweep';
import { installTargetTwin } from '../fx/TargetTwin';

/**
 * A GameScene owns its own THREE.Scene/camera and is driven by the engine.
 */
export interface GameScene {
  enter(): void;
  exit(): void;
  update(dt: number, time: number): void;
  render(renderer: THREE.WebGLRenderer): void;
  /**
   * Frames past the first draw the loading card should stay up for: a scene
   * that wants to draw each of its weapons once (or the like) under the card
   * before the player can see the first one come up.
   */
  readonly warmFrames?: number;
  /**
   * The checkpoint a save made now should come back to, as the scene's own
   * constructor takes it: only for a level that doesn't simply keep it in
   * `checkpoint` (see SaveGame).
   */
  readonly savePoint?: number;
  /** A cutscene's on that can be skipped (see CutsceneSkip): nothing in it is waiting on the player. */
  readonly cutscene?: boolean;
  /** Skip it the scene's own way; false (or none) and it's played through at speed instead. */
  skipCutscene?(): boolean;
  /** Before update(), every frame (the frame's key presses still there): the moves every combat level shares. */
  beforeUpdate?(dt: number): void;
  /** After update(), every frame: what every combat level shares (the shotgun's gore, men staggering off a wound). */
  afterUpdate?(dt: number): void;
}

/**
 * GameEngine — renderer bootstrap, scene lifecycle and the main loop.
 * Delta time is clamped so tab-switch hitches never explode physics.
 */
export class GameEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly domElement: HTMLCanvasElement;
  private scene: GameScene | null = null;
  private lastTime = 0;
  private elapsed = 0;

  /**
   * Render resolution, in device pixels per CSS pixel. A Retina screen at its
   * full 2x is four times the pixels of 1x, and every lit pixel here runs
   * thirty to forty point lights: at 2x the lights-out floor spent 45 ms a
   * frame on the GPU, against 9 at 1x. So it starts at 1.25 and moves
   * between 1 and 1.5 by how long frames are actually taking.
   */
  private scale: number;
  private readonly scaleMin: number;
  private readonly scaleMax: number;
  private frameSum = 0;
  private frameCount = 0;
  private fastRuns = 0;

  /** A second's worth of frame times at a time: step the resolution down if they run long, up if there is room. */
  private adaptScale(frameSeconds: number): void {
    if (frameSeconds > 0.25) return; // a stall or a hidden tab, not the render
    this.frameSum += frameSeconds;
    if (++this.frameCount < 60) return;
    const avgMs = (this.frameSum / this.frameCount) * 1000;
    this.frameSum = 0;
    this.frameCount = 0;
    let next = this.scale;
    if (avgMs > 21) {
      next = Math.max(this.scaleMin, this.scale - 0.25);
      this.fastRuns = 0;
    } else if (avgMs < 12.5) {
      // Only after a few quick seconds in a row, so it does not see-saw
      if (++this.fastRuns >= 3) {
        next = Math.min(this.scaleMax, this.scale + 0.25);
        this.fastRuns = 0;
      }
    } else {
      this.fastRuns = 0;
    }
    if (next !== this.scale) {
      this.scale = next;
      this.renderer.setPixelRatio(next);
    }
  }

  constructor(
    container: HTMLElement,
    public readonly bus: EventBus
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    CameraFX.install(this.renderer);
    // The number of lights each scene is drawn with never changes mid-level: a lamp shown or
    // hidden would otherwise rebuild every lit shader on that frame (see LightLock)
    installLightLock(this.renderer);
    // ...and the same shaders do for a render target as for the screen
    installTargetTwin(this.renderer);
    // (asking after every shader's mistakes holds everything up while it's built: only while they're being written)
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    const dpr = window.devicePixelRatio || 1;
    // A phone's GPU is a fraction of a PC's: it may drop below 1x, and starts at 1x
    this.scaleMin = Math.min(dpr, TOUCH ? 0.6 : 1);
    this.scaleMax = Math.min(dpr, TOUCH ? 1.25 : 1.5);
    this.scale = Math.min(dpr, TOUCH ? 1 : 1.25);
    this.renderer.setPixelRatio(this.scale);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Off: nothing casts any more. The weapon lights on the dark floor were
    // the only shadow casters, and they are unlit geometry now — the shaft is
    // cut to a raycast rather than to a shadow map, which is both cheaper and
    // the only version that never leaked.
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.domElement = this.renderer.domElement;
    container.appendChild(this.domElement);
    this.domElement.addEventListener('webglcontextlost', () => this.lostCard());

    window.addEventListener('resize', () => {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.bus.emit(Events.Resize, { width: window.innerWidth, height: window.innerHeight });
    });
  }

  /** Held by the pause menu: nothing updates or draws (the last frame stays up). */
  paused = false;
  /** Holding the right button to skip a cutscene (main sets it). */
  skipper: { frame(dt: number, scene: GameScene): boolean } | null = null;
  /** How fast the world runs (1 normal; Ravi's death slows it right down). */
  timeScale = 1;
  /** Called whenever a new scene is asked for (the pause menu closes). */
  onSceneChange: (() => void) | null = null;
  /** Called when the graphics card's been taken away, just before the game starts itself again. */
  onLost: (() => void) | null = null;
  /** Called once a new scene has been built and entered. */
  onSceneEntered: (() => void) | null = null;

  /** A level is loading or warming up under its card. */
  get loading(): boolean {
    return this.pendingScene !== null || this.loadingCard !== null;
  }

  /** The scene currently being driven. Read-only; use setScene to change it. */
  get currentScene(): GameScene | null {
    return this.scene;
  }

  /** Where loading cards mount. Set once by main. */
  uiRoot: HTMLElement | null = null;
  private loadingCard: HTMLElement | null = null;
  private framesUntilReady = 0;
  private pendingScene: GameScene | null = null;
  private pendingFrames = 0;
  private pendingTimer = 0;

  /**
   * Swap scenes behind a loading card.
   *
   * Building a level and compiling its shaders both cost far more than a
   * frame's budget, and paying either while the player is already looking at
   * the world reads as a freeze. The card goes up first, the work happens
   * under it, and it only comes down once the new scene has actually drawn a
   * frame — which is when `CombatScene.warmUp` has finished.
   */
  setScene(scene: GameScene, label = ''): void {
    this.paused = false;
    this.onSceneChange?.();
    Colognes.clear(); // the old level's bottle goes with it
    Supplies.onSceneChange();
    QuickMelee.onSceneChange();
    Vending.onSceneChange(label);
    this.loadingCard = this.showLoading(label);
    // Not counting down until the new scene is built. (A level that ends
    // itself calls this from inside its own update, in the middle of a loop
    // pass; the old count, long since run out, used to take the card straight
    // back down at the end of that same pass, so a level-to-level handoff never
    // showed the card at all: just the old level frozen while the next built.)
    this.framesUntilReady = Number.POSITIVE_INFINITY;
    // The swap is deferred by a frame on purpose. Building a level and then
    // compiling its shaders is one long synchronous block — around a second
    // for the call floor, three for the raid — and the browser cannot paint
    // in the middle of it. Doing the work here would leave the card in the
    // DOM but never on screen, and the player would just see a freeze. So
    // the card goes up, the loop paints it, and the build happens next.
    this.pendingScene = scene;
    this.pendingFrames = 2;
    this.pendingHeld = this.holding;
    // A backgrounded tab never fires requestAnimationFrame, so the loop
    // would never pick this up and the card would hang there forever. The
    // timer still runs when hidden, so it finishes the job off-screen.
    window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.buildPending(), 150);
  }

  private holding = false;
  private pendingHeld = false;

  /**
   * Scenes queued from now on wait under their loading card until `p`
   * settles — for assets a level is built out of, like the agents' model,
   * which would otherwise arrive after the level had been built without it.
   * Whatever is already queued (the menu, at startup) goes ahead.
   */
  holdScenesUntil(p: Promise<unknown>): void {
    this.holding = true;
    void p.finally(() => {
      this.holding = false;
    });
  }

  /**
   * Windows took the graphics card back: a driver updating or starting itself
   * again, or the PC waking up. Everything on it's gone, and the picture would
   * stay black for good. So: say so, and start afresh. The run's saved at its
   * last checkpoint, and CONTINUE is at the top of the menu. If it's only just
   * happened it isn't going to stick, and it's left to the player.
   */
  private lostCard(): void {
    this.renderer.setAnimationLoop(null);
    window.clearTimeout(this.pendingTimer);
    this.onLost?.();
    const el = this.showLoading('');
    const KEY = 'ravi.lostCard';
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(KEY)) || 0;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* no storage: as if it were the first time */
    }
    const again = Date.now() - last < 60000;
    el.innerHTML = '<div class="ll-title">THE GRAPHICS CARD WAS RESET</div>' +
      `<div class="ll-sub">${again ? 'CLOSE THE GAME AND OPEN IT AGAIN TO CARRY ON FROM YOUR LAST SAVE' : 'STARTING THE GAME AGAIN. YOUR LAST SAVE IS SAFE'}</div>`;
    if (again) return;
    window.setTimeout(() => {
      // (nothing's being thrown away, so nobody needs asking whether they're sure)
      window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);
      location.reload();
    }, 3000);
  }

  /** Swap in the scene that setScene queued, and start its warm-up. */
  private buildPending(): void {
    if (!this.pendingScene) return;
    window.clearTimeout(this.pendingTimer);
    if (this.pendingHeld && this.holding) {
      // Still loading: keep the card up and look again shortly (the timer,
      // for a backgrounded tab; the loop tries every frame otherwise)
      this.pendingTimer = window.setTimeout(() => this.buildPending(), 100);
      return;
    }
    this.scene?.exit();
    sweepGpu(); // (all it had on the graphics card)
    // The crosshair's shape is the gun in hand's, and a new level says what that is: nothing
    // of the last one's (its shotgun, its Uzis) is left to show on a level that sets none
    delete document.body.dataset.gun;
    this.scene = this.pendingScene;
    this.pendingScene = null;
    this.scene.enter();
    this.onSceneEntered?.();
    this.framesUntilReady = 2 + (this.scene.warmFrames ?? 0); // this frame, then the warm-up frame (and any the scene asks for)
    this.lastTime = performance.now(); // the build is not elapsed game time
  }

  /**
   * The card over a swap: the same one for every level, every restart and
   * the menu — LOADING on black, no name, no number, no bar, no colours of
   * its own for a level that ends in white or haze.
   */
  private showLoading(label: string): HTMLElement {
    // Anything still up from a previous swap goes now — a restart mid-fade
    // used to stack cards on top of each other.
    this.loadingCard?.remove();
    for (const old of (this.uiRoot ?? document.body).querySelectorAll('.level-load')) old.remove();
    const el = document.createElement('div');
    el.className = 'level-load';
    void label;
    el.innerHTML = '<div class="ll-title">LOADING</div>';
    (this.uiRoot ?? document.body).appendChild(el);
    return el;
  }

  start(): void {
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop(() => {
      const now = performance.now();
      let dt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      if (this.paused && !this.pendingScene) return;
      // Not while a level is loading or warming its shaders: those frames are
      // long for reasons that have nothing to do with the resolution
      if (!this.pendingScene && !this.loadingCard) this.adaptScale(dt);
      dt = Math.min(dt, 1 / 20); // clamp hitches
      this.elapsed += dt;
      // A scene waiting to be built: hold off until the card has painted
      if (this.pendingScene) {
        if (--this.pendingFrames <= 0) this.buildPending();
        return; // card only until then
      }
      if (this.scene && this.skipper?.frame(dt, this.scene)) return; // (skipping: black, and nothing to draw)
      if (this.scene) {
        QuickMelee.preUpdate(dt * this.timeScale, this.scene);
        Vending.preUpdate(this.scene);
        this.scene.beforeUpdate?.(dt * this.timeScale);
        this.scene.update(dt * this.timeScale, this.elapsed);
        this.scene.afterUpdate?.(dt * this.timeScale);
        Colognes.update(dt * this.timeScale);
        Supplies.update(dt * this.timeScale, this.scene);
        QuickMelee.update(dt * this.timeScale, this.scene);
        Vending.update(dt * this.timeScale, dt, this.scene);
        QuickMelee.beforeRender(this.scene);
        Vending.beforeRender(this.scene);
        this.scene.render(this.renderer);
        if (!this.loadingCard) SaveGame.update(dt, this.scene, this.renderer);
        Vending.afterRender();
        QuickMelee.afterRender();
        // Under the card: the level's colognes' pick-ups paid for now, not on the frame he takes one
        if (this.loadingCard) Colognes.prewarm(this.renderer);
        Colognes.renderOverlay(this.renderer);
      }
      // The card comes down a frame after the scene has drawn once, so the
      // warm-up hitch lands underneath it rather than in front of the player.
      if (this.loadingCard && --this.framesUntilReady <= 0) {
        const card = this.loadingCard;
        this.loadingCard = null;
        card.classList.add('gone');
        setTimeout(() => card.remove(), 400);
      }
    });
  }
}
