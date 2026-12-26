import type { AudioManager } from '../core/AudioManager';
import type { GameEngine, GameScene } from '../core/GameEngine';
import type { InputManager } from '../core/InputManager';
import { TOUCH } from '../core/Touch';

/** How long the right button has to be held, without letting go, to skip a cutscene. */
const HOLD = 3;
/** To black before it's skipped, and back up out of it after. */
const TO_BLACK = 0.28;
const FROM_BLACK = 0.5;
/** The skipped part's played through in steps of this, this much of each frame spent on it. */
const STEP = 1 / 30;
const BUDGET_MS = 40;
/** Something's stuck (a cutscene waiting on something that isn't coming): give it back as it is. */
const MAX_PLAYED = 400;

/**
 * Skipping a cutscene, in any level: the right button held for three seconds
 * straight, with a bar filling across the bottom of the screen the whole
 * time. Let go and it's back to nothing, and a button already down when the
 * cutscene starts doesn't count till it's been let go of and pressed again,
 * so nobody skips one by accident.
 *
 * A scene says when it has one on (`cutscene`). Skipped, the screen goes to
 * black and the scene plays the rest of it through at full tilt, unheard and
 * unseen, so everything is left just as watching it would have left it; or
 * the scene has a way of its own (`skipCutscene`).
 */
export class CutsceneSkip {
  private readonly hint: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly counts: HTMLElement[];
  private readonly black: HTMLElement;
  private scene: GameScene | null = null;
  private state: 'idle' | 'toBlack' | 'skipping' = 'idle';
  private held = 0;
  private t = 0;
  private played = 0;
  /** The button's been seen up since this cutscene began. */
  private armed = false;
  private finger = false;

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly audio: AudioManager,
    uiRoot: HTMLElement
  ) {
    const el = document.createElement('div');
    el.className = 'cut-skip';
    const face = '<span class="cs-what">SKIP CUTSCENE</span><span class="cs-count"></span>';
    el.innerHTML = `
      <div class="cs-black"></div>
      <div class="cs-hint">${TOUCH ? '' : '<i class="cs-mouse"></i>'}<span>HOLD${TOUCH ? '' : ' RIGHT CLICK'} TO SKIP</span></div>
      <div class="cs-bar"><div class="cs-face">${face}</div><div class="cs-face cs-fill">${face}</div></div>
    `;
    uiRoot.appendChild(el);
    const q = (c: string): HTMLElement => el.querySelector<HTMLElement>(c)!;
    this.black = q('.cs-black');
    this.hint = q('.cs-hint');
    this.bar = q('.cs-bar');
    this.fill = q('.cs-fill');
    this.counts = [...el.querySelectorAll<HTMLElement>('.cs-count')];
    if (TOUCH) {
      // No right button on a phone: the words themselves, held
      this.hint.classList.add('cs-touch');
      this.hint.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.finger = true;
        this.hint.setPointerCapture(e.pointerId);
      });
      for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) this.hint.addEventListener(k, () => (this.finger = false));
    }
  }

  /** Before the scene's update, every frame. True: it's being skipped, and has had its update. */
  frame(dt: number, scene: GameScene): boolean {
    if (scene !== this.scene || this.engine.loading) {
      this.reset();
      this.scene = scene;
      if (this.engine.loading) return false;
    }
    const on = scene.cutscene === true;
    if (this.state === 'skipping') {
      this.run(scene);
      return true;
    }
    if (this.state === 'toBlack') {
      this.t += dt;
      if (this.t >= TO_BLACK) {
        this.state = 'skipping';
        this.played = 0;
      }
      return false;
    }
    const down = this.input.rightDown || this.finger;
    if (!on) this.armed = false;
    else if (!down) this.armed = true;
    this.held = on && down && this.armed ? this.held + dt : 0;
    this.show(on);
    if (this.held >= HOLD) {
      this.state = 'toBlack';
      this.t = 0;
      this.black.style.transition = `opacity ${TO_BLACK - 0.04}s linear`;
      this.black.style.opacity = '1';
      this.audio.beginSkip(TO_BLACK);
    }
    return false;
  }

  private show(on: boolean): void {
    const holding = this.held > 0;
    this.hint.classList.toggle('on', on && !holding);
    this.bar.classList.toggle('on', holding);
    if (!holding) return;
    const k = Math.min(1, this.held / HOLD);
    this.fill.style.clipPath = `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)`;
    const left = `KEEP HOLDING — ${Math.max(1, Math.ceil(HOLD - this.held))}`;
    if (this.counts[0].textContent !== left) for (const c of this.counts) c.textContent = left;
  }

  /** What's left of it, as much as fits in a frame. */
  private run(scene: GameScene): void {
    const from = performance.now();
    if (!scene.skipCutscene?.()) {
      while (scene.cutscene && !this.engine.loading && this.played < MAX_PLAYED && performance.now() - from < BUDGET_MS) {
        // Whatever's being said, said (a line that would wait for a click doesn't)
        const d = (scene as unknown as { dialogue?: { isActive: boolean; advance(): void } }).dialogue;
        if (d?.isActive) d.advance();
        // (in the scene's own time: some of them run slow in places)
        const dt = STEP * this.engine.timeScale;
        scene.update(dt, 0);
        scene.afterUpdate?.(dt);
        this.played += STEP;
      }
      if (scene.cutscene && !this.engine.loading && this.played < MAX_PLAYED) return;
    }
    // The button's still down: that's not him aiming, or firing his other gun
    this.input.rightHeld = false;
    this.reset();
  }

  private reset(): void {
    if (this.state !== 'idle') {
      this.audio.endSkip();
      this.black.style.transition = `opacity ${FROM_BLACK}s ease-in`;
      this.black.style.opacity = '0';
    }
    this.state = 'idle';
    this.held = 0;
    this.armed = false;
    this.finger = false;
    this.show(false);
  }
}
