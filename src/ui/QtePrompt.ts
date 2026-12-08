/**
 * The prompt for a slow-motion beat: the frame darkens at the edges, and the
 * one input that's wanted sits under the middle of the screen, pulsing — a
 * mouse with its left button lit, or a keycap. `ring` adds a closing reticle
 * at the centre, for a shot.
 */
export class QtePrompt {
  private readonly el: HTMLElement;
  private readonly icon: HTMLElement;
  private readonly label: HTMLElement;
  private readonly ring: HTMLElement;
  private hideTimer = 0;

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
  }

  /** `input`: 'mouse' for the left button, otherwise the key's label. */
  show(input: 'mouse' | string, label: string, ring = false): void {
    window.clearTimeout(this.hideTimer);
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
