import { Controls } from './Controls';
import { TOUCH } from './Touch';

/**
 * InputManager — keyboard state, pointer-lock mouse look deltas and
 * click edge detection. All consumers poll; deltas are consumed per frame.
 */
export class InputManager {
  private keysDown = new Set<string>();
  private keysPressed = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private clickQueued = false;
  private rightQueued = false;
  private wheel = 0;
  private lmb = false;
  private rmb = false;
  /**
   * The weapons' controls held off: both mouse buttons, the wheel and the
   * weapon keys (draw, reload, switch, knife, grenade) read as untouched. Set
   * while something else has his hands (a cologne he's picked up).
   */
  weaponsBlocked = false;
  /** The same, for the length of a quick attack (H): the gun's out of sight and can't fire mid-swing. */
  meleeBlock = false;
  /** The same, while a drinks machine's open, the drink wheel's up, he's drinking one, or he's Amped (no guns). */
  vendBlock = false;
  private get blocked(): boolean {
    return this.weaponsBlocked || this.meleeBlock || this.vendBlock;
  }
  private static readonly WEAPON_KEYS = new Set(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'KeyR', 'KeyF', 'KeyQ', 'KeyG', 'KeyV', 'KeyX']);
  get mouseHeld(): boolean {
    return this.lmb && !this.blocked;
  }
  set mouseHeld(v: boolean) {
    this.lmb = v;
  }
  /** Right mouse button held (aim down sights). */
  get rightHeld(): boolean {
    return this.rmb && !this.blocked;
  }
  set rightHeld(v: boolean) {
    this.rmb = v;
  }
  pointerLocked = false;

  /** Optional hook fired when pointer lock is lost (e.g. user pressed Esc). */
  onPointerLockLost: (() => void) | null = null;
  /** Fired when the player let go of the mouse themselves (Esc, or switching away) rather than the game releasing it. */
  onUserUnlock: (() => void) | null = null;
  /** The game itself asked for the release (a cutscene, a death screen): not the player. */
  private codeExit = false;

  constructor(private element: HTMLElement) {
    // Dev convenience (?nolock): pretend the pointer is locked so gameplay
    // input can be tested where the browser refuses pointer capture.
    if (new URLSearchParams(location.search).has('nolock')) this.pointerLocked = true;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // Through the player's bindings: a rebound key comes out as the key the game expects
      const code = Controls.translate(e.code);
      if (code) {
        this.keysDown.add(code);
        this.keysPressed.add(code);
      }
      // Keep browser shortcuts from stealing game keys while locked: crouching
      // on Ctrl while pressing D / S / R / A etc. would otherwise bookmark,
      // save, reload or select-all. Ctrl+W / Ctrl+T / Ctrl+N only reach the page
      // at all under the keyboard lock (fullscreen: see requestPointerLock); out
      // of it, a level puts up the leave-page prompt for them.
      if (this.pointerLocked && (e.ctrlKey || e.altKey || e.metaKey || ['Space', 'Tab', 'F1', 'F3', 'F5'].includes(e.code))) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keysDown.delete(Controls.translate(e.code)));
    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.mouseHeld = false;
      this.rightHeld = false;
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.addEventListener('mousedown', (e) => {
      if (e.button === 2) {
        this.rightHeld = true;
        if (this.pointerLocked) this.rightQueued = true;
        return;
      }
      if (e.button !== 0) return;
      this.mouseHeld = true;
      if (this.pointerLocked) this.clickQueued = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseHeld = false;
      if (e.button === 2) this.rightHeld = false;
    });
    // The wheel: one notch a step through what he's carrying
    document.addEventListener('wheel', (e) => {
      if (this.pointerLocked && e.deltaY) this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    // Right mouse = aim down sights; never show the browser context menu
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.element;
      const lost = this.pointerLocked && !locked;
      this.pointerLocked = locked;
      if (locked) this.hideLockHint();
      if (lost) {
        if (this.toFullscreen) {
          // Dropped by the switch into fullscreen: take it straight back
          this.codeExit = false;
          this.lockMouse();
          return;
        }
        const byUser = !this.codeExit;
        this.onPointerLockLost?.();
        if (byUser) this.onUserUnlock?.();
      }
      this.codeExit = false;
    });
  }

  /** Banner shown when the browser refuses to capture the mouse. */
  private lockHint: HTMLElement | null = null;

  private showLockHint(): void {
    if (this.lockHint) return;
    const el = document.createElement('div');
    el.textContent =
      'MOUSE CAPTURE BLOCKED BY YOUR BROWSER — click the icon left of the address bar, allow "Mouse cursor", then reload';
    el.style.cssText =
      'position:fixed;top:14px;left:50%;transform:translateX(-50%);background:#7a1010;color:#fff;' +
      'font:bold 13px monospace;padding:9px 16px;border-radius:4px;z-index:9999;pointer-events:none;' +
      'box-shadow:0 2px 12px rgba(0,0,0,0.6);max-width:90vw;text-align:center;';
    document.body.appendChild(el);
    this.lockHint = el;
  }

  private hideLockHint(): void {
    this.lockHint?.remove();
    this.lockHint = null;
  }

  /**
   * Fullscreen, and the keys the browser would otherwise keep for itself
   * held for the game: W (so Ctrl+W, crouch-walking, is a crouch-walk and
   * not the tab closing), T, N and Tab. Only possible in fullscreen, and only
   * where the browser has the Keyboard Lock API (Chrome, Edge); Esc is left
   * alone, so it still lets go of the mouse (the pause) and leaves fullscreen.
   */
  private toFullscreen = false;

  private holdKeys(): void {
    const kb = (navigator as { keyboard?: { lock?: (codes?: string[]) => Promise<void> } }).keyboard;
    if (!kb?.lock || new URLSearchParams(location.search).has('nofs')) return;
    const lock = (): void => {
      kb.lock!(['KeyW', 'KeyT', 'KeyN', 'Tab']).catch(() => {});
    };
    if (document.fullscreenElement) {
      lock();
      return;
    }
    const de = document.documentElement;
    if (!de.requestFullscreen) return;
    // (the switch can drop the mouse for a moment: that's not him letting go, so no pause)
    this.toFullscreen = true;
    window.setTimeout(() => (this.toFullscreen = false), 1500);
    de.requestFullscreen({ navigationUI: 'hide' })
      .then(() => {
        lock();
        // (going fullscreen can drop a capture that was asked for in the same click)
        if (!this.pointerLocked) this.lockMouse();
      })
      .catch(() => {});
  }

  requestPointerLock(): void {
    if (this.pointerLocked) return;
    // A phone has no mouse to capture: "locked" just means the touch controls
    // are steering the game (see TouchControls), and it is always granted
    if (TOUCH) {
      this.pointerLocked = true;
      return;
    }
    // Into the game properly: the mouse first (fullscreen uses up the click), then fullscreen, with
    // Ctrl+W and friends kept from the browser
    const gesture = (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive === true;
    this.lockMouse();
    if (gesture) this.holdKeys();
  }

  private lockMouse(): void {
    // If the click was real and the browser still refuses, the site's
    // pointer-lock permission is blocked — worth telling the player.
    const hadGesture =
      (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive === true;
    try {
      // Returns a promise in modern browsers; rejection (e.g. user hit Esc
      // too recently, or the document isn't focused) is non-fatal.
      const p = this.element.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.((err: unknown) => {
        const e = err as { name?: string; message?: string } | undefined;
        console.warn('[pointerlock] rejected:', e?.name ?? '', e?.message ?? err);
        if (hadGesture && e?.name === 'NotAllowedError') this.showLockHint();
      });
    } catch (err) {
      console.warn('[pointerlock] threw:', err);
    }
  }

  exitPointerLock(): void {
    if (TOUCH) {
      if (!this.pointerLocked) return;
      this.pointerLocked = false;
      this.onPointerLockLost?.();
      return;
    }
    if (this.pointerLocked) {
      this.codeExit = true;
      document.exitPointerLock();
    }
  }

  /** Touch only: the player let go themselves (the pause button), as Esc does on a PC. */
  releaseByUser(): void {
    if (!this.pointerLocked) return;
    this.pointerLocked = false;
    this.onPointerLockLost?.();
    this.onUserUnlock?.();
  }

  /** Touch look: a drag, fed in as if the mouse had moved this far. */
  addLook(dx: number, dy: number): void {
    if (!this.pointerLocked) return;
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  /** Touch weapon swap: as if the wheel had turned `n` notches. */
  addWheel(n: number): void {
    if (this.pointerLocked) this.wheel += n;
  }

  isDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  /** True only on the frame the key first went down. */
  wasPressed(code: string): boolean {
    if (this.blocked && InputManager.WEAPON_KEYS.has(code)) return false;
    return this.keysPressed.has(code);
  }

  /** A press of `code` this frame, taken: no one else sees it this frame. */
  consume(code: string): boolean {
    const had = this.keysPressed.has(code);
    this.keysPressed.delete(code);
    return had;
  }

  /** A click, whatever is holding the weapons off (and gone for anyone else). */
  takeClick(): boolean {
    const c = this.clickQueued;
    this.clickQueued = false;
    return c && this.pointerLocked;
  }

  /** Returns and clears the accumulated mouse-look delta. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  /** True once per physical click while locked. */
  consumeClick(): boolean {
    const c = this.clickQueued;
    this.clickQueued = false;
    return c && !this.blocked;
  }

  /** True once per physical right click while locked. */
  consumeRightClick(): boolean {
    const c = this.rightQueued;
    this.rightQueued = false;
    return c && !this.blocked;
  }

  /** Notches the wheel has turned since last asked: + down (next), − up (previous). */
  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return this.blocked ? 0 : w;
  }

  /** Call at the end of every frame. */
  endFrame(): void {
    this.keysPressed.clear();
  }
}
