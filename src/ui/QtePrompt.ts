import { TOUCH } from '../core/Touch';

/** The key code a prompt's label stands for ('G' → KeyG, '3' → Digit3, 'SPACE' → Space), or null. */
function codeFor(label: string): string | null {
  if (/^[A-Z]$/.test(label)) return `Key${label}`;
  if (/^\d$/.test(label)) return `Digit${label}`;
  const named: Record<string, string> = { SPACE: 'Space', ENTER: 'Enter', TAB: 'Tab', 'L-SHIFT': 'ShiftLeft', 'R-SHIFT': 'ShiftRight', 'L-CTRL': 'ControlLeft', 'R-CTRL': 'ControlRight' };
  return named[label] ?? null;
}

/**
 * The prompt for a slow-motion beat: the frame darkens at the edges, and the
 * one input that's wanted sits under the middle of the screen, pulsing — a
 * mouse with its left button lit, or a keycap. `ring` adds a closing reticle
 * at the centre, for a shot.
 *
 * On a phone the prompt is the button: these beats are cutscenes as far as
 * the touch controls are concerned (they hide everything but NEXT and pause
 * while the player's cinematic), so a tap on the prompt itself presses what
 * it asks for — the key on it, or the left button for the mouse.
 */
export class QtePrompt {
  private readonly el: HTMLElement;
  private readonly icon: HTMLElement;
  private readonly label: HTMLElement;
  private readonly ring: HTMLElement;
  private hideTimer = 0;
  /** What a tap on it presses: a key code, 'mouse', or nothing. */
  private wants: string | null = null;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'qte';
    el.innerHTML = `
      <div class="qte-vig"></div>
      <div class="qte-ring"><i></i></div>
      <div class="qte-cta"><span class="qte-icon"></span><b></b></div>
    `;
    parent.appendChild(el);
    this.el = el;
    this.icon = el.querySelector('.qte-icon')!;
    this.label = el.querySelector('.qte-cta b')!;
    this.ring = el.querySelector('.qte-ring')!;
    if (TOUCH) {
      if (!document.getElementById('qte-touch-css')) {
        const st = document.createElement('style');
        st.id = 'qte-touch-css';
        st.textContent = `
          body.touch .qte.show:not(.hit) .qte-cta { pointer-events: auto; touch-action: none; cursor: pointer;
            padding: 16px 24px; margin-top: -16px; border-radius: 14px; background: rgba(8,10,14,0.35); border: 1px solid rgba(255,216,94,0.45); }
          body.touch .qte .qte-cta b::before { content: 'TAP · '; color: #ffd85e; }`;
        document.head.appendChild(st);
      }
      const cta = el.querySelector('.qte-cta') as HTMLElement;
      cta.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.press();
        },
        { passive: false }
      );
      cta.addEventListener('click', () => this.press());
    }
  }

  /** A tap on it: down and, a moment later, up again (the scenes read the press). */
  private press(): void {
    const w = this.wants;
    if (!w || !this.showing) return;
    if (w === 'mouse') {
      const ev = (type: string): MouseEvent =>
        new MouseEvent(type, { button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2 });
      document.dispatchEvent(ev('mousedown'));
      window.setTimeout(() => document.dispatchEvent(ev('mouseup')), 90);
      return;
    }
    const key = /^Key[A-Z]$/.test(w) ? w.slice(3).toLowerCase() : /^Digit\d$/.test(w) ? w.slice(5) : w === 'Space' ? ' ' : w;
    document.dispatchEvent(new KeyboardEvent('keydown', { code: w, key, bubbles: true, cancelable: true }));
    window.setTimeout(() => document.dispatchEvent(new KeyboardEvent('keyup', { code: w, key, bubbles: true, cancelable: true })), 90);
  }

  /** `input`: 'mouse' for the left button, otherwise the key's label. */
  show(input: 'mouse' | string, label: string, ring = false): void {
    window.clearTimeout(this.hideTimer);
    this.wants = input === 'mouse' ? 'mouse' : codeFor(input);
    this.icon.innerHTML = input === 'mouse' ? '<span class="qte-mouse"></span>' : `<span class="qte-key">${input}</span>`;
    this.label.textContent = label;
    this.ring.style.display = ring ? '' : 'none';
    this.el.classList.remove('hit', 'show');
    void this.el.offsetWidth;
    this.el.classList.add('show');
  }

  /** The input landed: it flashes and goes. */
  hit(): void {
    if (!this.el.classList.contains('show')) return;
    this.el.classList.add('hit');
    this.hideTimer = window.setTimeout(() => this.el.classList.remove('show', 'hit'), 450);
  }

  hide(): void {
    this.el.classList.remove('show', 'hit');
  }

  get showing(): boolean {
    return this.el.classList.contains('show') && !this.el.classList.contains('hit');
  }

  destroy(): void {
    window.clearTimeout(this.hideTimer);
    this.el.remove();
  }
}
