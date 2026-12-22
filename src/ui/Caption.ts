import { TOUCH } from '../core/Touch';
import { Controls } from '../core/Controls';

/**
 * Something said while he keeps walking: one line low on the screen, with
 * who said it, that goes by itself. And a control tip in the prologue's
 * style, a key and what it does.
 */
export class Caption {
  private readonly el: HTMLElement;
  private readonly tipEl: HTMLElement;
  private t = 0;
  private tipT = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.style.cssText =
      "position:absolute;left:50%;bottom:13%;transform:translateX(-50%);max-width:72vw;text-align:center;padding:8px 16px;border-radius:3px;background:rgba(0,0,0,0.46);color:#fff3cf;font-family:'Courier New',monospace;font-size:17px;letter-spacing:1px;text-shadow:0 0 6px #000;opacity:0;transition:opacity .3s;pointer-events:none";
    this.tipEl = document.createElement('div');
    this.tipEl.className = 'pro-tip';
    parent.append(this.el, this.tipEl);
  }

  say(who: string, text: string, seconds = 3.2): void {
    this.el.replaceChildren();
    const w = document.createElement('span');
    w.style.cssText = 'color:#f2c919;letter-spacing:3px';
    w.textContent = who;
    this.el.append(w, document.createElement('br'), document.createTextNode(text));
    this.el.style.opacity = '1';
    this.el.style.bottom = this.tipT > 0 ? '24%' : '13%'; // (over a tip, if there's one up)
    this.t = seconds;
  }

  /** `key`: the default key's letter (shown as the player has it bound). `button`: what it's called on a phone. */
  tip(key: string, text: string, button: string, seconds = 6): void {
    this.tipEl.replaceChildren();
    const k = document.createElement('span');
    k.className = 'k';
    k.textContent = TOUCH ? button : Controls.label(key);
    this.tipEl.append(k, document.createTextNode(text));
    this.tipEl.classList.remove('done');
    this.tipEl.classList.add('show');
    if (this.t > 0) this.el.style.bottom = '24%';
    this.tipT = seconds;
  }

  update(dt: number): void {
    if (this.t > 0 && (this.t -= dt) <= 0) this.el.style.opacity = '0';
    if (this.tipT > 0 && (this.tipT -= dt) <= 0) this.tipEl.classList.remove('show');
  }

  /** Whatever's being said, cut short. */
  hush(): void {
    if (this.t > 0) this.t = 0.0001;
  }

  /** The tip's been done: it goes. */
  tipDone(): void {
    if (this.tipT > 0.4) this.tipT = 0.4;
  }

  destroy(): void {
    this.el.remove();
    this.tipEl.remove();
  }
}
