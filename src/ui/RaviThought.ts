/**
 * RaviThought — Ravi thinking to himself: one line at the top of the screen
 * in his own voice, that fades in, holds, and fades out on its own. Not the
 * dialogue box: nobody's talking, nothing to click through, and the player
 * keeps control the whole time.
 */
export class RaviThought {
  private el: HTMLElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'ravi-thought';
    this.el.innerHTML = '<b>RAVI</b><span></span>';
    parent.appendChild(this.el);
  }

  /** Put a thought up for `secs` seconds (the fade in and out included). */
  show(text: string, secs = 5): void {
    this.el.querySelector('span')!.textContent = text;
    this.el.classList.remove('show');
    void this.el.offsetWidth; // restart the animation
    this.el.style.animationDuration = `${secs}s`;
    this.el.classList.add('show');
  }

  get showing(): boolean {
    return this.el.classList.contains('show') && getComputedStyle(this.el).opacity !== '0';
  }

  dispose(): void {
    this.el.remove();
  }
}
