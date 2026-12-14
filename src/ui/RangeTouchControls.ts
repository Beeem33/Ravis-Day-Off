/**
 * RangeTouchControls — the testing range's extra on-screen buttons for phones
 * and tablets, on top of the game's own touch controls (TouchControls: the
 * stick, look, FIRE, AIM, JUMP, CROUCH, RELOAD, USE, KNIFE, KICK, SWAP, HEAL).
 *
 * Built only when TOUCH is true, and only while the range is up. Like the
 * game's own layer, most buttons are turned into the key a PC player would
 * press (dispatched as real key events), so the range's code is the same
 * either way:
 *
 *  - left edge, under the counter: three pills — WEAPONS, DRINKS, RANGE —
 *    each opening a tray beside it (every weapon slot and the quad-barrel;
 *    Frenzy, Amped and Deadbull; spawning, clearing, resetting, the help)
 *  - by the right thumb: GRENADE, MELEE, and ACID while the alien arms are up
 *    (FIRE is the grabber, ACID the acid arm — held, not a toggle like AIM)
 */

interface Item {
  label: string;
  /** A key code to tap, or a callback. */
  code?: string;
  act?: () => void;
  /** Lit while true (the slot in hand). */
  on?: () => boolean;
  /** The tray stays open after it (spawning more than one). */
  keep?: boolean;
}

interface Tray {
  id: string;
  label: string;
  items: Item[];
}

const CSS = `
  .rt-layer { position: fixed; inset: 0; z-index: 8600; pointer-events: none; display: none;
    font-family: 'Consolas', 'Courier New', monospace; }
  .rt-layer.on { display: block; }
  .rt-pills { position: absolute; left: calc(12px + env(safe-area-inset-left)); top: 66px; display: flex; flex-direction: column; gap: 6px; }
  .rt-pill, .rt-item, .rt-btn { pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none;
    color: rgba(255,255,255,0.92); font-weight: bold; letter-spacing: 1px; text-shadow: 0 1px 2px #000;
    background: rgba(20,24,22,0.5); border: 2px solid rgba(216,178,58,0.55); box-shadow: 0 2px 8px rgba(0,0,0,0.35); }
  .rt-pill { height: 32px; min-width: 84px; padding: 0 10px; border-radius: 16px; font-size: 11px;
    display: flex; align-items: center; justify-content: center; }
  .rt-pill.open { background: rgba(216,178,58,0.45); border-color: #f0d070; }
  .rt-tray { position: absolute; left: calc(110px + env(safe-area-inset-left)); top: 66px; display: none; pointer-events: none;
    grid-template-columns: repeat(3, auto); gap: 6px; padding: 8px; border-radius: 10px;
    background: rgba(10,11,14,0.72); border: 1px solid rgba(216,178,58,0.45); }
  .rt-tray.open { display: grid; }
  .rt-item { min-width: 78px; height: 38px; padding: 0 8px; border-radius: 8px; font-size: 11px;
    display: flex; align-items: center; justify-content: center; }
  .rt-item.down, .rt-pill.down, .rt-btn.down { background: rgba(255,255,255,0.35); border-color: rgba(255,255,255,0.85); }
  .rt-item.lit { background: rgba(82,224,122,0.32); border-color: #8dffb8; }
  .rt-btn { position: absolute; width: 54px; height: 54px; border-radius: 50%; font-size: 9px;
    display: flex; align-items: center; justify-content: center; text-align: center; line-height: 1.1;
    border-color: rgba(255,255,255,0.32); background: rgba(20,24,22,0.38); }
  .rt-nade { right: calc(254px + env(safe-area-inset-right)); bottom: 74px; }
  .rt-melee { right: calc(176px + env(safe-area-inset-right)); bottom: 206px; }
  .rt-acid { right: calc(250px + env(safe-area-inset-right)); bottom: 142px; width: 62px; height: 62px; font-size: 11px;
    background: rgba(90,170,20,0.42); border-color: rgba(190,255,90,0.75); display: none; }
  .rt-acid.show { display: flex; }
  .rt-acid.down { background: rgba(168,255,42,0.6); }
`;

export class RangeTouchControls {
  private readonly layer: HTMLElement;
  private readonly trays = new Map<string, { pill: HTMLElement; tray: HTMLElement }>();
  private readonly lit: { el: HTMLElement; on: () => boolean }[] = [];
  private readonly acidEl: HTMLElement;
  private open: string | null = null;
  private raf = 0;
  private gone = false;
  /** ACID held (the range reads it as the right mouse button while the alien arms are up). */
  acid = false;

  constructor(
    root: HTMLElement,
    trays: Tray[],
    /** In play: the range up, not paused, the game steering, no cutscene. */
    private readonly active: () => boolean,
    /** The alien arms are up: ACID is wanted. */
    private readonly blasterUp: () => boolean,
    /** A tray opened (the range folds its help away so the two don't overlap). */
    private readonly onOpen: () => void = () => {}
  ) {
    if (!document.getElementById('range-touch-css')) {
      const s = document.createElement('style');
      s.id = 'range-touch-css';
      s.textContent = CSS;
      document.head.appendChild(s);
    }
    this.layer = document.createElement('div');
    this.layer.className = 'rt-layer';
    const pills = document.createElement('div');
    pills.className = 'rt-pills';
    this.layer.appendChild(pills);
    for (const t of trays) {
      const pill = this.el('div', 'rt-pill', t.label, pills);
      const tray = this.el('div', 'rt-tray', '', this.layer);
      this.tap(pill, () => this.toggle(t.id));
      for (const it of t.items) {
        const b = this.el('div', 'rt-item', it.label, tray);
        this.tap(b, () => {
          this.fire(it);
          // Done with the tray, unless it's one to press again (another dummy)
          if (!it.keep) this.toggle(null);
        });
        if (it.on) this.lit.push({ el: b, on: it.on });
      }
      this.trays.set(t.id, { pill, tray });
    }
    const nade = this.el('div', 'rt-btn rt-nade', 'GRENADE', this.layer);
    this.tap(nade, () => this.press('KeyT'));
    const melee = this.el('div', 'rt-btn rt-melee', 'MELEE', this.layer);
    this.tap(melee, () => this.press('KeyH'));
    this.acidEl = this.el('div', 'rt-btn rt-acid', 'ACID', this.layer);
    this.hold(this.acidEl, (on) => (this.acid = on));
    root.appendChild(this.layer);

    const tick = (): void => {
      if (this.gone) return;
      this.sync();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  destroy(): void {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.layer.remove();
  }

  private sync(): void {
    const on = this.active();
    this.layer.classList.toggle('on', on);
    if (!on) {
      this.acid = false;
      this.acidEl.classList.remove('down');
      if (this.open) this.toggle(null);
      return;
    }
    const arms = this.blasterUp();
    this.acidEl.classList.toggle('show', arms);
    if (!arms && this.acid) {
      this.acid = false;
      this.acidEl.classList.remove('down');
    }
    if (this.open) for (const l of this.lit) l.el.classList.toggle('lit', l.on());
  }

  private toggle(id: string | null): void {
    this.open = this.open === id ? null : id;
    if (this.open) this.onOpen();
    for (const [k, t] of this.trays) {
      t.pill.classList.toggle('open', k === this.open);
      t.tray.classList.toggle('open', k === this.open);
    }
  }

  private fire(it: Item): void {
    if (it.act) it.act();
    else if (it.code) this.press(it.code);
  }

  /** A key tapped: down and straight up again (the game reads the press at its next frame). */
  private press(code: string): void {
    const key = /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : /^Digit\d$/.test(code) ? code.slice(5) : code;
    document.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true, cancelable: true }));
  }

  private el(tag: string, cls: string, text: string, parent: HTMLElement): HTMLElement {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = text;
    parent.appendChild(e);
    return e;
  }

  /** A tap on `el` runs `fn`; it goes no further (not a look drag, not a click on the game). */
  private tap(el: HTMLElement, fn: () => void): void {
    const opt = { passive: false } as const;
    el.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('down');
        fn();
      },
      opt
    );
    const up = (e: TouchEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('down');
    };
    el.addEventListener('touchend', up, opt);
    el.addEventListener('touchcancel', up, opt);
    // (a mouse too, for trying it on a PC with ?touch=1)
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
  }

  /** Held down: `fn(true)` while a finger's on it, `fn(false)` when it lifts. */
  private hold(el: HTMLElement, fn: (on: boolean) => void): void {
    const opt = { passive: false } as const;
    const down = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('down');
      fn(true);
    };
    const up = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('down');
      fn(false);
    };
    el.addEventListener('touchstart', down, opt);
    el.addEventListener('touchend', up, opt);
    el.addEventListener('touchcancel', up, opt);
    el.addEventListener('mousedown', down);
    el.addEventListener('mouseup', up);
    el.addEventListener('mouseleave', up);
  }
}
