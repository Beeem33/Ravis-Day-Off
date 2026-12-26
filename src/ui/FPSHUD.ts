import { EventBus, Events } from '../core/EventBus';
import { Controls, keyName } from '../core/Controls';

/**
 * FPSHUD — crosshair (it ticks on a hit, flashes red on a kill), intruder counter, damage
 * flash, a boss's health bar, interaction prompts, and the death /
 * shift-complete overlays. Pure DOM on top of the WebGL canvas.
 */
export class FPSHUD {
  private root: HTMLElement;
  private hud!: HTMLElement;
  private crosshair!: HTMLElement;
  private counter!: HTMLElement;
  private alertBanner!: HTMLElement;
  private deathOverlay!: HTMLElement;
  private winOverlay!: HTMLElement;
  private vignette!: HTMLElement;
  private damageFlash!: HTMLElement;
  private healthBar!: HTMLElement;
  private healthFill!: HTMLElement;
  private healthRegen!: HTMLElement;
  private healthNum!: HTMLElement;
  private shownHealth = -1;
  private shownRegen = -1;
  private unsubs: (() => void)[] = [];
  private hitTimer: number | null = null;
  private startTime = 0;

  constructor(
    uiRoot: HTMLElement,
    private bus: EventBus,
    private totalEnemies: number,
    private maxHealth: number
  ) {
    this.root = uiRoot;
    this.build();
    this.wire();
  }

  private build(): void {
    const el = document.createElement('div');
    el.id = 'hud';
    el.innerHTML = `
      <div id="vignette"></div>
      <div id="damage-flash"></div>
      <div class="crosshair">
        <span class="ch-t"></span><span class="ch-b"></span>
        <span class="ch-l"></span><span class="ch-r"></span>
        <span class="ch-dot"></span>
        <span class="ch-ring"></span>
        <span class="ch-pl"></span><span class="ch-pr"></span>
      </div>
      <div class="hud-topleft">
        INTRUDERS REMAINING<br /><span class="big">${this.totalEnemies}</span>
      </div>
      <div class="hud-health">
        <span class="hp-label">VITALS</span>
        <div class="hp-track">
          <div class="hp-regen"></div>
          <div class="hp-fill"></div>
          <div class="hp-ticks">${'<span></span>'.repeat(Math.max(0, this.maxHealth - 1))}</div>
        </div>
        <span class="hp-num"></span>
      </div>
      <div class="alert-banner">! CONTACT !</div>
      <div class="hud-bottom">
        ${['forward', 'left', 'back', 'right'].map((a) => keyName(Controls.key(a))).join('')} move &nbsp;·&nbsp; RMB aim &nbsp;·&nbsp; ${keyName(Controls.key('sprint'))} sprint &nbsp;·&nbsp; ${keyName(Controls.key('crouch'))} crouch &nbsp;·&nbsp; ${keyName(Controls.key('jump'))} jump &nbsp;·&nbsp; LMB fire
      </div>
      <div id="death-overlay" class="fullscreen-overlay">
        <h2>YOU DIED</h2>
        <p id="death-cause"></p>
        <p class="overlay-hint">[ CLICK ] RESTART SHIFT &nbsp;&nbsp;&nbsp; [ ESC ] SECURITY OFFICE</p>
      </div>
      <div id="win-overlay" class="fullscreen-overlay">
        <h2>SHIFT COMPLETE</h2>
        <p>All intruders neutralized. Ravi clocks out.</p>
        <p id="win-time"></p>
        <p class="overlay-hint">[ P ] PLAY AGAIN &nbsp;&nbsp;&nbsp; [ ESC ] SECURITY OFFICE</p>
      </div>
    `;
    this.root.appendChild(el);
    this.hud = el;
    this.crosshair = el.querySelector('.crosshair')!;
    this.counter = el.querySelector('.hud-topleft .big')!;
    this.alertBanner = el.querySelector('.alert-banner')!;
    this.deathOverlay = el.querySelector('#death-overlay')!;
    this.winOverlay = el.querySelector('#win-overlay')!;
    this.vignette = el.querySelector('#vignette')!;
    this.damageFlash = el.querySelector('#damage-flash')!;
    this.healthBar = el.querySelector('.hud-health')!;
    this.healthFill = el.querySelector('.hp-fill')!;
    this.healthRegen = el.querySelector('.hp-regen')!;
    this.healthNum = el.querySelector('.hp-num')!;
    this.setHealth(this.maxHealth);
  }

  /**
   * Health bar: a solid fill for current HP, a dimmer fill creeping in behind
   * it for regeneration progress, and one tick per HP so the discrete hits
   * stay readable.
   */
  setHealth(health: number, regenProgress = 0): void {
    if (health === this.shownHealth && Math.abs(regenProgress - this.shownRegen) < 0.005) return;
    if (health > this.shownHealth && this.shownHealth >= 0) this.pulseHeal();
    this.shownHealth = health;
    this.shownRegen = regenProgress;

    const pct = (health / this.maxHealth) * 100;
    const regenPct = health < this.maxHealth ? ((health + regenProgress) / this.maxHealth) * 100 : pct;
    this.healthFill.style.width = `${pct}%`;
    this.healthRegen.style.width = `${regenPct}%`;
    this.healthNum.textContent = `${Math.max(health > 0 ? 0.1 : 0, Math.round(health * 10) / 10)} / ${this.maxHealth}`;
    this.healthBar.classList.toggle('critical', health > 0 && health <= 2);
  }

  private pulseHeal(): void {
    this.healthBar.classList.remove('healed');
    void this.healthBar.offsetWidth; // restart the animation
    this.healthBar.classList.add('healed');
  }

  private wire(): void {
    this.unsubs.push(
      this.bus.on<{ lethal: boolean }>(Events.HitMarker, (h) => this.flashHit(!!h?.lethal)),
      this.bus.on<{ gun: string }>(Events.ShotFired, () => this.kickCrosshair()),
      this.bus.on<{ name: string; remaining: number; headshot: boolean; by?: string }>(Events.EnemyKilled, (e) => {
        if (!this.counterOwned) this.counter.textContent = String(e.remaining);
      }),
      // The bar itself is driven per-frame from the scene; the event is just
      // the impact cue.
      this.bus.on<{ health: number; maxHealth: number }>(Events.PlayerDamaged, (e) => {
        if (e.health > 0) this.takeHit();
      }),
      this.bus.on<{ killer: string }>(Events.PlayerDied, (e) => {
        const cause = this.deathOverlay.querySelector('#death-cause')!;
        cause.textContent = `${e.killer.toUpperCase()} put you down. Ravi's shift ends here.`;
        // (killed in a cutscene, with the HUD put away — eaten, say: this much of it's still wanted)
        if (this.hud.style.display === 'none') this.showDeathOnly();
        window.setTimeout(() => {
          this.deathOverlay.style.display = 'flex';
        }, 900);
      }),
      this.bus.on(Events.LevelComplete, () => {
        const t = (performance.now() - this.startTime) / 1000;
        const mm = Math.floor(t / 60);
        const ss = (t % 60).toFixed(1).padStart(4, '0');
        this.winOverlay.querySelector('#win-time')!.textContent = `Shift cleared in ${mm}:${ss}`;
        window.setTimeout(() => {
          this.winOverlay.style.display = 'flex';
        }, 3000);
      })
    );
  }

  show(): void {
    this.hud.style.display = 'block';
    this.vignette.style.display = 'block';
    this.startTime = performance.now();
  }

  /**
   * For a death in a cutscene, with the HUD never having come up: only the
   * death overlay is let through (it arrives on PlayerDied as usual).
   */
  showDeathOnly(): void {
    for (const c of Array.from(this.hud.children)) {
      if (c !== this.deathOverlay) (c as HTMLElement).style.visibility = 'hidden';
    }
    this.hud.style.display = 'block';
  }

  /** Out of the way for a cutscene: crosshair, vitals, ammo and all. */
  hide(): void {
    this.hud.style.display = 'none';
  }

  destroy(): void {
    for (const u of this.unsubs) u();
    this.hud.remove();
    // The bars live beside the HUD and don't go with it: a level quit
    // mid-takedown would otherwise hand the menu a letterboxed picture.
    // (The takedown no longer grades the canvas: in a night level the
    // contrast boost crushed everything to black.)
    for (const bar of this.cineBars) bar.remove();
  }

  private cineBars: HTMLElement[] = [];
  private cinematic = false;

  /**
   * Cutscene framing for the knife takedown: black bars closing in from the
   * top and bottom, the rest of the HUD faded out, and the picture graded a
   * little colder and harder. All CSS transitions, so the scene only has to
   * say on or off, every frame, and this does nothing until it changes.
   */
  setCinematic(on: boolean, bars = true): void {
    if (on === this.cinematic) return;
    this.cinematic = on;
    // (the takedowns pass bars=false: the HUD steps aside but the frame stays open)
    if (on && !bars) {
      this.hud.style.transition = 'opacity .3s';
      this.hud.style.opacity = '0';
      return;
    }
    if (!this.cineBars.length) {
      for (const edge of ['top', 'bottom']) {
        const bar = document.createElement('div');
        bar.style.cssText =
          `position:absolute;left:0;right:0;${edge}:0;height:11.5vh;background:#000;pointer-events:none;` +
          `transform:scaleY(0);transform-origin:${edge};transition:transform .35s cubic-bezier(.3,0,.2,1);`;
        this.root.appendChild(bar);
        this.cineBars.push(bar);
      }
    }
    for (const bar of this.cineBars) bar.style.transform = on ? 'scaleY(1)' : 'scaleY(0)';
    this.hud.style.transition = 'opacity .3s';
    this.hud.style.opacity = on ? '0' : '1';
  }

  /**
   * A hit: the crosshair's four ticks show (the pistol's dot goes red) for
   * a moment. A kill turns the whole reticle red — the AK's ring, the
   * shotguns' ring and pinprick, the pistol's dot (which pops) — and isn't
   * cut short by a tick for a stray pellet straight after it.
   */
  private flashHit(lethal: boolean): void {
    const c = this.crosshair;
    if (!lethal && c.classList.contains('kill')) return;
    c.classList.remove('tick', 'kill');
    c.classList.add(lethal ? 'kill' : 'tick');
    if (this.hitTimer !== null) window.clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => {
      c.classList.remove('tick', 'kill');
      this.hitTimer = null;
    }, lethal ? 380 : 110);
  }

  /** A shot: the ring (the shotgun's) blooms out and settles back. */
  private kickCrosshair(): void {
    const c = this.crosshair;
    c.classList.remove('kick');
    void c.offsetWidth; // restart the animation
    c.classList.add('kick');
  }

  /** Took real damage — heavier flash than a near miss. */
  private takeHit(): void {
    this.damageFlash.style.transition = 'none';
    this.damageFlash.style.background = 'rgba(200,0,0,0.5)';
    window.setTimeout(() => {
      this.damageFlash.style.transition = 'background 0.55s';
      this.damageFlash.style.background = 'rgba(180,0,0,0)';
    }, 90);
  }

  private ammoEl: HTMLElement | null = null;
  private shownAmmo = '';
  private shownMagSize = -1;

  /** Rounds left in the magazine; blinks while reloading. */
  setAmmo(rounds: number, magSize: number, reloading: boolean, label = 'R RELOAD'): void {
    if (!this.ammoEl) {
      this.ammoEl = document.createElement('div');
      this.ammoEl.className = 'hud-ammo';
      this.hud.appendChild(this.ammoEl);
    }
    if (magSize !== this.shownMagSize || label !== this.shownLabel) {
      // Weapon switch changed the magazine size — rebuild the readout
      this.shownMagSize = magSize;
      this.shownLabel = label;
      this.ammoEl.innerHTML = `<div class="rounds"></div><div>/ ${magSize} &nbsp;·&nbsp; ${label}</div>`;
      this.shownAmmo = '';
    }
    const key = `${rounds}|${reloading}`;
    if (key === this.shownAmmo) return;
    this.shownAmmo = key;
    this.ammoEl.querySelector('.rounds')!.textContent = reloading ? '--' : String(rounds);
    // Low: the last few in a magazine (a one-shot weapon's single round isn't 'low')
    this.ammoEl.classList.toggle('low', !reloading && magSize > 3 && rounds <= 3);
    this.ammoEl.classList.toggle('reloading', reloading);
  }

  /**
   * Two guns, two magazines (the dual Uzis): each gun's rounds side by side,
   * left and right, the empty one in red; blinks while the pair reloads.
   */
  setAmmoPair(l: number, r: number, magSize: number, reloading: boolean, label = 'R RELOAD'): void {
    if (!this.ammoEl) {
      this.ammoEl = document.createElement('div');
      this.ammoEl.className = 'hud-ammo';
      this.hud.appendChild(this.ammoEl);
    }
    const head = `pair|${label}`;
    if (this.shownLabel !== head || this.shownMagSize !== magSize) {
      this.shownMagSize = magSize;
      this.shownLabel = head;
      this.ammoEl.innerHTML = `<div class="rounds"><span class="ap-l"></span><span style="opacity:.45;font-size:.7em;margin:0 .35em;vertical-align:.12em">|</span><span class="ap-r"></span></div><div>L / R &nbsp;·&nbsp; ${magSize} EACH &nbsp;·&nbsp; ${label}</div>`;
      this.shownAmmo = '';
    }
    const key = `pair|${l}|${r}|${reloading}`;
    if (key === this.shownAmmo) return;
    this.shownAmmo = key;
    const side = (el: HTMLElement, n: number): void => {
      el.textContent = reloading ? '--' : String(n);
      el.style.color = reloading ? '' : n <= 0 ? '#ff3b2a' : n <= 5 ? '#ff9a5a' : '';
    };
    side(this.ammoEl.querySelector('.ap-l') as HTMLElement, l);
    side(this.ammoEl.querySelector('.ap-r') as HTMLElement, r);
    this.ammoEl.classList.remove('low');
    this.ammoEl.classList.toggle('reloading', reloading);
  }

  private pressureEl: HTMLElement | null = null;
  private shownPressure = '';

  /** The quad-barrel's charges, over the ammo: a cell for each it holds, the one refilling part full. `null` takes it away. */
  setPressure(p: number | null, cells = 1): void {
    if (p === null) {
      if (this.pressureEl) this.pressureEl.style.display = 'none';
      this.shownPressure = '';
      return;
    }
    if (!this.pressureEl) {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;right:26px;bottom:156px;display:flex;align-items:center;gap:5px;font:11px "Courier New",monospace;letter-spacing:2px;color:#bfe9f5;text-shadow:0 1px 2px #000';
      el.innerHTML = '<span style="opacity:.75;margin-right:4px">RMB PRESSURE</span>' + `<i style="display:block;width:${cells > 1 ? 24 : 62}px;height:9px;border:1px solid rgba(160,230,250,.7);background:rgba(0,0,0,.45);position:relative;overflow:hidden"><b style="position:absolute;left:0;top:0;bottom:0;width:0;background:#35e0ff"></b></i>`.repeat(cells);
      this.hud.appendChild(el);
      this.pressureEl = el;
    }
    const key = (Math.round(p * 25) / 25).toFixed(2);
    if (key === this.shownPressure) return;
    this.shownPressure = key;
    this.pressureEl.style.display = 'flex';
    this.pressureEl.querySelectorAll('b').forEach((b, i) => {
      const k = Math.min(1, Math.max(0, p - i));
      (b as HTMLElement).style.width = `${k * 100}%`;
      (b as HTMLElement).style.background = k >= 1 ? '#35e0ff' : '#ff9a2a';
    });
  }

  /** The readout there or not (not, with a knife in his hand). */
  setAmmoShown(on: boolean): void {
    if (this.ammoEl) this.ammoEl.style.visibility = on ? '' : 'hidden';
  }

  private shownLabel = '';
  private grenadeEl: HTMLElement | null = null;
  private shownGrenades = -1;

  /**
   * Grenades carried, over the ammo: a little egg per grenade and the count,
   * with the key to throw. Flashes when one is picked up.
   */
  setGrenades(n: number): void {
    if (n === this.shownGrenades) return;
    if (!this.grenadeEl) {
      this.grenadeEl = document.createElement('div');
      this.grenadeEl.className = 'hud-grenades';
      this.hud.appendChild(this.grenadeEl);
    }
    const up = this.shownGrenades >= 0 && n > this.shownGrenades;
    this.shownGrenades = n;
    const el = this.grenadeEl;
    el.innerHTML = `<span class="eggs">${'<i></i>'.repeat(Math.min(n, 6))}</span><span class="n">${n}</span><span class="k">T THROW</span>`;
    el.classList.toggle('empty', n === 0);
    if (up) {
      el.classList.remove('got');
      void el.offsetWidth;
      el.classList.add('got');
    }
  }

  /** The level's own count top left instead of the intruders: `null` hides it. */
  private counterOwned = false;
  setCounter(label: string | null, value?: number | string): void {
    const box = this.counter.parentElement as HTMLElement;
    this.counterOwned = true;
    if (label === null) {
      box.style.display = 'none';
      return;
    }
    box.style.display = '';
    box.firstChild!.textContent = label;
    this.counter.textContent = String(value ?? '');
  }

  private takedownEl: HTMLElement | null = null;

  /** "F — TAKEDOWN" prompt when an enemy is close enough to grab. */
  setTakedownHint(show: boolean): void {
    if (show && !this.takedownEl) {
      this.takedownEl = document.createElement('div');
      this.takedownEl.textContent = 'F — TAKEDOWN';
      this.takedownEl.style.cssText =
        'position:absolute;left:50%;top:58%;transform:translateX(-50%);' +
        'font:bold 15px monospace;color:#ff5b4a;letter-spacing:0.2em;' +
        'text-shadow:0 0 8px rgba(255,60,40,0.6);pointer-events:none;';
      this.hud.appendChild(this.takedownEl);
    }
    if (this.takedownEl) this.takedownEl.style.display = show ? '' : 'none';
  }

  // ------------------------------------------------------------- boss bar

  private bossEl: HTMLElement | null = null;
  private bossNameEl: HTMLElement | null = null;
  private bossSubEl: HTMLElement | null = null;
  private bossFill: HTMLElement | null = null;
  private bossTrail: HTMLElement | null = null;
  private bossShown = false;
  private bossFrac = -1;
  private bossName = '';
  private bossSub = '';
  private bossFlashAt = 0;

  /**
   * A boss's health across the top of the screen: his name, a line beside it
   * saying who he is, and a long thin bar. Behind the bar's fill runs a pale
   * damage trail that holds where the health was while the hits keep coming,
   * then drains to catch up — so a burst that lands shows as one chunk bitten
   * out, rather than the fill just creeping down. Faint ticks mark the
   * thirds (where the General's fight changes gear).
   *
   * `frac` is 0..1. `null` for the name fades the bar out. Meant to be called
   * every frame: nothing touches the page unless something has changed, and
   * the trail and the fades are CSS, so it doesn't need calling to animate.
   * It lives inside the HUD, so hide(), setCinematic and destroy() take it too.
   */
  setBoss(name: string | null, frac: number, sub?: string): void {
    if (name === null) {
      if (this.bossShown && this.bossEl) this.bossEl.classList.remove('show');
      this.bossShown = false;
      return;
    }
    if (!this.bossEl) this.buildBoss();
    const el = this.bossEl!;
    const fill = this.bossFill!;
    const trail = this.bossTrail!;

    if (name !== this.bossName) {
      this.bossName = name;
      this.bossNameEl!.textContent = name;
    }
    const s = sub ?? '';
    if (s !== this.bossSub) {
      this.bossSub = s;
      this.bossSubEl!.textContent = s;
      this.bossSubEl!.style.display = s ? '' : 'none';
    }

    // Quantised, but finely enough that every round that lands still moves it
    const f = Math.round(Math.min(1, Math.max(0, Number.isFinite(frac) ? frac : 0)) * 4000) / 4000;
    const appearing = !this.bossShown;
    if (!appearing && f === this.bossFrac) return;
    const hurt = !appearing && f < this.bossFrac;
    this.bossFrac = f;

    const pct = `${(f * 100).toFixed(3)}%`;
    el.classList.toggle('low', f > 0 && f <= 0.2);

    if (appearing) {
      // Jump straight there, with no transitions: one left running from a
      // previous fight would outrank the sweep below (transitions win the
      // cascade over animations). A one-off forced layout, only on showing.
      fill.style.transition = trail.style.transition = 'none';
      fill.style.width = trail.style.width = pct;
      void el.offsetWidth;
      fill.style.transition = trail.style.transition = '';
      this.bossShown = true;
      el.classList.add('show');
      // Fills up as it comes in, as a boss bar should
      const sweep: Keyframe[] = [{ width: '0%' }, { width: pct }];
      const timing: KeyframeAnimationOptions = { duration: 1100, easing: 'cubic-bezier(.2,.7,.2,1)' };
      fill.animate(sweep, timing);
      trail.animate(sweep, timing);
      return;
    }

    fill.style.width = pct;
    // The trail is sent to the same place, but its transition waits before it
    // moves — and every new hit restarts the wait, so it holds through a burst
    // and only drains once the shooting stops. It sits under the fill, so on
    // the way up (a reset) it is never seen.
    trail.style.width = pct;
    if (hurt) {
      // A flash on the fill as the round lands — at most every few frames, so
      // full auto doesn't just leave it lit
      const now = performance.now();
      if (now - this.bossFlashAt > 80) {
        this.bossFlashAt = now;
        fill.animate([{ filter: 'brightness(2.1)' }, { filter: 'brightness(1)' }], { duration: 170, easing: 'ease-out' });
      }
    }
  }

  private buildBoss(): void {
    const el = document.createElement('div');
    el.className = 'boss-bar';
    el.innerHTML = `
      <div class="bb-head"><span class="bb-name"></span><span class="bb-sub"></span></div>
      <div class="bb-track">
        <div class="bb-trail"></div>
        <div class="bb-fill"></div>
        <div class="bb-ticks"><i style="left:33.333%"></i><i style="left:66.667%"></i></div>
      </div>
    `;
    // Ahead of the death and win overlays in #hud, so they draw over it —
    // appended after them, the bar would float on top of "YOU DIED"
    this.hud.insertBefore(el, this.deathOverlay);
    this.bossEl = el;
    this.bossNameEl = el.querySelector('.bb-name');
    this.bossSubEl = el.querySelector('.bb-sub');
    this.bossFill = el.querySelector('.bb-fill');
    this.bossTrail = el.querySelector('.bb-trail');
    this.bossSubEl!.style.display = 'none';
  }

  // ------------------------------------------------------------- prompt

  private promptEl: HTMLElement | null = null;
  private promptText: string | null = null;

  /**
   * A centred prompt under the crosshair for something he can do right now,
   * like "[ E ] GET IN". A leading "[ KEY ]" is drawn as a key cap. `null`
   * fades it out (keeping the words, so they don't vanish mid-fade). Cheap to
   * call every frame.
   */
  setPrompt(text: string | null): void {
    if (text === this.promptText) return;
    this.promptText = text;
    if (text === null) {
      this.promptEl?.classList.remove('show');
      return;
    }
    if (!this.promptEl) {
      this.promptEl = document.createElement('div');
      this.promptEl.className = 'hud-prompt';
      // Beneath the death / win overlays, like the boss bar
      this.hud.insertBefore(this.promptEl, this.deathOverlay);
    }
    const el = this.promptEl;
    el.textContent = '';
    const m = /^\s*\[\s*([^\]]+?)\s*\]\s*(.*)$/.exec(text);
    if (m) {
      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = Controls.label(m[1]); // as the player has it bound
      el.append(key);
      if (m[2]) el.append(document.createTextNode(m[2]));
    } else {
      el.textContent = text;
    }
    el.classList.add('show');
  }

  /** Hide the crosshair while aiming down sights — the iron sights take over. */
  setAiming(on: boolean): void {
    const ch = this.hud.querySelector<HTMLElement>('.crosshair');
    if (ch) ch.style.opacity = on ? '0' : '1';
  }

  setAlert(on: boolean): void {
    this.alertBanner.classList.toggle('show', on);
  }
}
