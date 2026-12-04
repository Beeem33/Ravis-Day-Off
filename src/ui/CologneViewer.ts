import * as THREE from 'three';
import { Colognes, COLOGNES, disposeCologne, type CologneId } from '../entities/Colognes';
import type { CologneLiquid } from '../entities/CologneLiquid';

/**
 * CologneViewer — the menu's display case. One collected bottle, big, on
 * its own: drag to turn it round and tip it, scroll to bring it closer,
 * and it carries on turning slowly by itself when it's left alone. Its
 * name, the level it was found in and what it smells of alongside.
 *
 * Only ever opened on a bottle that has been found: the menu doesn't offer
 * the others.
 */
export class CologneViewer {
  private el: HTMLElement;
  private stage: HTMLElement;
  private bottle: THREE.Group;
  private radius: number;
  private liquid: CologneLiquid | null;
  private yaw = -0.55;
  private pitch = 0.12;
  private zoom = 1;
  // (turning already as it opens: no wait before it starts)
  private spin = 0.45;
  private dragging = false;
  private idle = 2;
  private lastX = 0;
  private lastY = 0;
  private raf = 0;
  private last = performance.now();
  private closed = false;

  constructor(
    parent: HTMLElement,
    id: CologneId,
    private onClose: () => void = () => {}
  ) {
    const info = COLOGNES.find((c) => c.id === id)!;
    const el = document.createElement('div');
    el.className = 'cologne-viewer';
    el.innerHTML = `
      <div class="cv-case">
        <div class="cv-stage"></div>
        <div class="cv-side">
          <div class="cv-kicker">ULTRA-NICHE COLLECTION · ${info.level.toUpperCase()}</div>
          <div class="cv-name">${info.name.toUpperCase()}</div>
          <div class="cv-note">${info.note ?? ''}</div>
          <div class="cv-help">DRAG TO TURN IT · SCROLL TO ZOOM<br/>DOUBLE-CLICK TO RESET · ESC TO CLOSE</div>
          <button class="menu-item cv-close">BACK TO THE COLLECTION</button>
        </div>
      </div>`;
    parent.appendChild(el);
    this.el = el;
    this.stage = el.querySelector('.cv-stage')!;
    const { group, radius, liquid } = Colognes.model(id, { liquid: true });
    this.bottle = group;
    this.radius = radius;
    this.liquid = liquid;
    const canvas = Colognes.studio().renderer.domElement;
    canvas.className = 'cv-canvas';
    this.stage.appendChild(canvas);

    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('dblclick', this.onReset);
    window.addEventListener('keydown', this.onKey, true);
    el.querySelector('.cv-close')!.addEventListener('click', () => this.close());
    // A click on the dark round the case closes it too
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) this.close();
    });
    requestAnimationFrame(() => el.classList.add('show'));
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    if (this.closed) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    // Left alone for a moment, it turns slowly on the stand
    if (!this.dragging) {
      this.idle += dt;
      const want = this.idle > 1.6 ? 0.45 : 0;
      this.spin += (want - this.spin) * Math.min(1, dt * 1.5);
      this.yaw += this.spin * dt;
    }
    const r = this.stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(64, Math.round(r.width * dpr));
    const h = Math.max(64, Math.round(r.height * dpr));
    Colognes.shoot(this.bottle, this.radius, w, h, this.yaw, this.pitch, this.zoom);
    // The scent inside, after the turn it's just been given
    this.liquid?.step(dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  private onDown = (e: PointerEvent): void => {
    this.dragging = true;
    this.spin = 0;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.yaw += dx * 0.011;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.009, -1.35, 1.35);
  };

  private onUp = (): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.idle = 0;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(e.deltaY * 0.0012), 0.55, 1.6);
  };

  private onReset = (): void => {
    this.yaw = -0.55;
    this.pitch = 0.12;
    this.zoom = 1;
    this.spin = 0;
    this.idle = 0;
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };

  close(): void {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.raf);
    const canvas = Colognes.studio().renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onDown);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('dblclick', this.onReset);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('keydown', this.onKey, true);
    canvas.remove();
    Colognes.studio().stand.clear();
    disposeCologne(this.bottle);
    this.el.classList.remove('show');
    setTimeout(() => this.el.remove(), 250);
    this.onClose();
  }
}
