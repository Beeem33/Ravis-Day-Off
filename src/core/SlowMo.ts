import type { GameEngine } from './GameEngine';

/**
 * Scripted slow motion for the tutorial beats: eases the engine's time scale
 * towards a target, and gives back the real time a frame took (the scene's
 * dt arrives already scaled) so prompts and timers can run on the wall clock
 * while the world crawls.
 */
export class SlowMo {
  /** Where the time scale is heading. */
  target = 1;
  /** How fast it gets there (per real second). */
  rate = 8;

  constructor(private readonly engine: GameEngine) {}

  /** Call once a frame with the scene's dt; returns the real seconds the frame took. */
  update(dt: number): number {
    const ts = this.engine.timeScale > 1e-4 ? this.engine.timeScale : 1;
    const real = Math.min(0.1, dt / ts);
    const d = this.target - ts;
    this.engine.timeScale = Math.abs(d) < 0.002 ? this.target : ts + d * Math.min(1, real * this.rate);
    return real;
  }

  /** Straight back to full speed (leaving the level, or skipping). */
  reset(): void {
    this.target = 1;
    this.engine.timeScale = 1;
  }

  get scale(): number {
    return this.engine.timeScale;
  }
}
