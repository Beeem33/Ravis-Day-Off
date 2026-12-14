/**
 * Shotgun Prototype V2's sight: two big brackets, ( and ), either side of
 * the centre. The gap between them is the gun's spread (the scene sets it
 * in pixels), so every pellet lands between them. A shot throws them wider
 * and a little bigger; a hit lights them yellow, a kill red.
 */
export class ParenCrosshair {
  private el: HTMLElement;
  private l: HTMLElement;
  private r: HTMLElement;
  private flashT = 0;
  private flashKind: 'hit' | 'kill' | null = null;

  constructor(parent: HTMLElement) {
    if (!document.getElementById('paren-ret-css')) {
      const s = document.createElement('style');
      s.id = 'paren-ret-css';
      s.textContent = `
        .paren-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6;display:none}
        .paren-ret.on{display:block}
        .paren-ret i{position:absolute;top:0;box-sizing:border-box;border-radius:50%;border:0 solid rgba(255,255,255,.95);
          filter:drop-shadow(0 0 1.5px rgba(0,0,0,.95));transition:border-color .05s}
        .paren-ret i.l{border-left-width:4px}
        .paren-ret i.r{border-right-width:4px}
        .paren-ret.hit i{border-color:#ffd23a;filter:drop-shadow(0 0 5px rgba(255,210,58,.9))}
        .paren-ret.kill i{border-color:#ff2b2b;filter:drop-shadow(0 0 7px rgba(255,43,43,.95))}
        body[data-gun="v2"] .crosshair{display:none}`;
      document.head.appendChild(s);
    }
    this.el = document.createElement('div');
    this.el.className = 'paren-ret';
    this.el.innerHTML = '<i class="l"></i><i class="r"></i>';
    parent.appendChild(this.el);
    this.l = this.el.querySelector('.l')!;
    this.r = this.el.querySelector('.r')!;
  }

  set shown(on: boolean) {
    this.el.classList.toggle('on', on);
  }

  /** A pellet found somebody (yellow), or somebody went down (red, and it wins). */
  flash(kind: 'hit' | 'kill'): void {
    if (this.flashKind === 'kill' && this.flashT > 0 && kind === 'hit') return;
    this.flashKind = kind;
    this.flashT = kind === 'kill' ? 0.4 : 0.25;
  }

  /**
   * `gap` the half-gap in pixels (centre to the inside of each bracket),
   * `grow` 0..1 how far a shot has thrown them out.
   */
  update(dt: number, gap: number, grow: number): void {
    this.flashT = Math.max(0, this.flashT - dt);
    const kind = this.flashT > 0 ? this.flashKind : null;
    this.el.classList.toggle('hit', kind === 'hit');
    this.el.classList.toggle('kill', kind === 'kill');
    const k = 1 + 0.18 * grow;
    const h = Math.max(40, gap * 1.9) * k;
    const w = h * 0.55;
    for (const [e, side] of [[this.l, -1], [this.r, 1]] as [HTMLElement, number][]) {
      const st = e.style;
      st.width = `${w}px`;
      st.height = `${h}px`;
      st.top = `${-h / 2}px`;
      // The bracket's stroke sits on its outer edge: its inside lands on the gap
      st.left = side < 0 ? `${-gap - w * 0.5}px` : `${gap - w * 0.5}px`;
      st.borderWidth = '';
      if (side < 0) st.borderLeftWidth = `${4 * k}px`;
      else st.borderRightWidth = `${4 * k}px`;
    }
  }

  destroy(): void {
    this.el.remove();
  }
}
