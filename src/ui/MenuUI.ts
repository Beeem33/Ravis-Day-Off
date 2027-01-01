import { EventBus, Events, LEVELS, LevelId } from '../core/EventBus';
import type { AudioManager } from '../core/AudioManager';
import { Colognes, COLOGNES, type CologneId } from '../entities/Colognes';
import { CologneViewer } from './CologneViewer';
import { ACTIONS, Controls, FIXED, keyName } from '../core/Controls';
import { BloodStyle } from '../fx/BloodStyle';
import { SaveGame, SLOTS } from '../core/SaveGame';
import { LevelAccess } from '../core/LevelAccess';

/** The downloaded game's own window (desktop/preload.cjs), if that's what this is in: that can be shut from here. */
const desktop = (window as { raviDesktop?: { quit(): void } }).raviDesktop;

type Panel = 'main' | 'new' | 'load' | 'audio' | 'controls' | 'colognes' | 'admin' | 'access' | 'credits' | 'quit';

/**
 * MenuUI — the diegetic security-terminal overlay for the main menu:
 * Continue / New Game / Load Game / Audio Settings / Controls / Quit.
 */
export class MenuUI {
  private el: HTMLElement;
  private viewer: CologneViewer | null = null;
  /** The slot clicked once that needs a second click (starting over it, or erasing it). */
  private asked: { slot: number; what: 'over' | 'erase' } | null = null;
  /** The page that's up. */
  private panel: Panel = 'main';

  constructor(
    uiRoot: HTMLElement,
    private bus: EventBus,
    private audio: AudioManager
  ) {
    this.el = document.createElement('div');
    this.el.className = 'menu-terminal';
    uiRoot.appendChild(this.el);
    this.renderPanel('main');
    // (the code remembered on this device is checked as the game opens: a moment after the menu's up)
    LevelAccess.onChange = () => {
      if (this.panel === 'main') this.renderPanel('main');
    };
  }

  destroy(): void {
    LevelAccess.onChange = null;
    this.viewer?.close();
    this.el.remove();
  }

  private load(slot: number): void {
    Colognes.replay = false;
    this.bus.emit(Events.LoadGame, { slot });
  }

  private checking = false;

  /** The code in the box: straight on to the levels if it's right. */
  private async tryCode(): Promise<void> {
    const box = this.el.querySelector<HTMLInputElement>('.access-code');
    const said = this.el.querySelector<HTMLElement>('.access-said');
    if (!box || !said || !box.value.trim() || this.checking) return;
    this.audio.unlock();
    this.checking = true;
    said.textContent = 'CHECKING…';
    const got = await LevelAccess.enter(box.value).catch(() => 'cannot' as const);
    this.checking = false;
    // (gone back, or off the menu altogether, while it was being checked)
    if (!box.isConnected) return;
    this.audio.uiBeep(got === 'open');
    if (got === 'open') {
      this.renderPanel('admin');
      return;
    }
    said.textContent = got === 'wrong' ? 'WRONG CODE' : "THIS BROWSER CAN'T CHECK CODES HERE";
    box.select();
  }

  private header(): string {
    return `
      <h1>RAVI'S<br>DAY <em>OFF</em></h1>
      <div class="sub">AN INCOMPATIBLE STUDIO GAME</div>
      <div class="divider"></div>
    `;
  }

  private renderPanel(panel: Panel): void {
    const beep = () => this.audio.uiBeep();
    if (panel === 'admin' && !LevelAccess.open) panel = 'access';
    this.panel = panel;
    if (panel === 'main') {
      this.asked = null;
      const last = SaveGame.latest();
      const d = last !== null ? SaveGame.read(last) : null;
      const at = d && LEVELS.find((l) => l.id === d.level);
      const any = Array.from({ length: SLOTS }, (_, i) => SaveGame.read(i + 1)).some(Boolean);
      this.el.innerHTML = `
        ${this.header()}
        ${at ? `<button class="menu-item" data-act="continue">CONTINUE<span class="mi-sub">SLOT ${last} · LEVEL ${at.n} — ${at.name}</span></button>` : ''}
        <button class="menu-item" data-act="new">NEW GAME</button>
        ${LevelAccess.open ? '<button class="menu-item" data-act="admin">LEVEL SELECT</button>' : ''}
        ${any ? '<button class="menu-item" data-act="load">LOAD GAME</button>' : ''}
        ${
          SaveGame.beaten
            ? '<button class="menu-item" data-act="range">TESTING RANGE<span class="mi-sub">EVERY WEAPON AND ABILITY, NOTHING RUNS OUT</span></button>'
            : '<button class="menu-item locked" disabled>TESTING RANGE<span class="mi-sub">LOCKED — BEAT THE GAME ONCE</span></button>'
        }
        <button class="menu-item" data-act="audio">AUDIO SETTINGS</button>
        <button class="menu-item" data-act="controls">CONTROLS</button>
        <button class="menu-item" data-act="colognes">COLOGNES — ${Colognes.found().size} / ${COLOGNES.length}</button>
        <button class="menu-item" data-act="credits">CREDITS</button>
        <button class="menu-item" data-act="quit">QUIT</button>
      `;
    } else if (panel === 'new' || panel === 'load') {
      const fresh = panel === 'new';
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          <div>${fresh ? 'NEW GAME — PICK A SLOT' : 'LOAD GAME'}</div>
          <div class="dim">${fresh ? 'The game saves itself into it at every level and every checkpoint.' : 'Picks up from the last checkpoint reached.'}</div>
        </div>
        <div class="sv-list">
          ${Array.from({ length: SLOTS }, (_, i) => i + 1)
            .map((s) => {
              const empty = !SaveGame.read(s);
              const ask = this.asked?.slot === s ? this.asked.what : null;
              return `<div class="sv-row">
                <button class="sv-card${empty ? ' empty' : ''}" data-slot="${s}"${!fresh && empty ? ' disabled' : ''}>${SaveGame.card(s)}${ask === 'over' ? '<span class="sv-ask">START OVER IN THIS SLOT? CLICK AGAIN</span>' : ''}</button>
                ${!empty ? `<button class="sv-del${ask === 'erase' ? ' sure' : ''}" data-erase="${s}">${ask === 'erase' ? 'SURE?' : 'DELETE'}</button>` : ''}
              </div>`;
            })
            .join('')}
        </div>
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
    } else if (panel === 'admin') {
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          <div>SUPERVISOR ACCESS — SHIFT PLAYBACK</div>
          <div class="dim">Jump straight to any floor. Each one starts exactly as it would have if you had reached it: same weapons, same script.</div>
        </div>
        <div class="menu-panel blood-pick">
          <div>BLOOD</div>
          <div class="blood-row">
            <button class="menu-item blood-opt${BloodStyle.mode === 'particles' ? ' on' : ''}" data-act="blood" data-mode="particles">PARTICLES</button>
            <button class="menu-item blood-opt${BloodStyle.mode === 'mist' ? ' on' : ''}" data-act="blood" data-mode="mist">MIST</button>
          </div>
        </div>
        <div class="divider"></div>
        ${LEVELS.map(
          (l) => `<button class="menu-item level-pick" data-act="level" data-level="${l.id}">
            <span class="lvl-n">${l.n}</span> ${l.name}
            <span class="lvl-blurb">${l.blurb}</span>
          </button>`
        ).join('')}
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
    } else if (panel === 'access') {
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          <div>STAFF ACCESS</div>
          <div class="dim">The code opens the level select on this device, and it stays open.</div>
          <input class="access-code" type="text" maxlength="60" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Access code" placeholder="ACCESS CODE">
          <div class="access-said" role="status"></div>
        </div>
        <button class="menu-item" data-act="enter">ENTER</button>
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
      const box = this.el.querySelector<HTMLInputElement>('.access-code')!;
      // (typing is only typing: none of it reaches the game's own keys)
      for (const type of ['keydown', 'keyup'] as const) {
        box.addEventListener(type, (e) => {
          e.stopPropagation();
          if (type === 'keydown' && e.key === 'Enter' && !e.repeat) void this.tryCode();
        });
      }
      box.focus();
    } else if (panel === 'audio') {
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          <table>
            <tr><td>MASTER</td><td><input type="range" id="vol-master" min="0" max="100" value="${Math.round(this.audio.masterVolume * 100)}"></td></tr>
            <tr><td>MUSIC</td><td><input type="range" id="vol-music" min="0" max="100" value="${Math.round(this.audio.musicVolume * 100)}"></td></tr>
            <tr><td>SFX</td><td><input type="range" id="vol-sfx" min="0" max="100" value="${Math.round(this.audio.sfxVolume * 100)}"></td></tr>
          </table>
        </div>
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
      this.el.querySelector<HTMLInputElement>('#vol-master')!.addEventListener('input', (e) => {
        this.audio.setMasterVolume(Number((e.target as HTMLInputElement).value) / 100);
      });
      this.el.querySelector<HTMLInputElement>('#vol-music')!.addEventListener('input', (e) => {
        this.audio.setMusicVolume(Number((e.target as HTMLInputElement).value) / 100);
      });
      this.el.querySelector<HTMLInputElement>('#vol-sfx')!.addEventListener('input', (e) => {
        this.audio.setSfxVolume(Number((e.target as HTMLInputElement).value) / 100);
        beep();
      });
    } else if (panel === 'controls') {
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          <table>
            <tr><td>LOOK</td><td>MOUSE</td></tr>
            ${FIXED.map(([l, k]) => `<tr><td>${l.toUpperCase()}</td><td>${k}</td></tr>`).join('')}
            ${ACTIONS.map((a) => `<tr><td>${a.label.toUpperCase()}</td><td>${keyName(Controls.key(a.id))}</td></tr>`).join('')}
            <tr><td>DRIVING</td><td>${keyName(Controls.key('forward'))} GAS · ${keyName(Controls.key('back'))} BRAKE / REVERSE · ${keyName(Controls.key('left'))} / ${keyName(Controls.key('right'))} STEER · ${keyName(Controls.key('jump'))} HANDBRAKE</td></tr>
          </table>
          <div class="dim">To change these, press ESC in a level: SETTINGS → CONTROLS.</div>
          <div class="divider"></div>
          <div>ONE SHOT KILLS THEM. YOU HAVE 5 HP<br/>AND HEAL 1 EVERY 30s.<br/>USE COVER. LISTEN. CLEAR EVERY ROOM.</div>
        </div>
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
    } else if (panel === 'colognes') {
      const found = Colognes.found();
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          <div class="dim">ULTRA-NICHE COLOGNES: ${found.size} / ${COLOGNES.length} FOUND. One is hidden somewhere in each level. Walk right up to one to take it.${found.size ? ' Click one you have found to look it over.' : ''}</div>
          <div class="cologne-grid">
            ${COLOGNES.map((c) =>
              found.has(c.id)
                ? `<div class="cg-cell got" data-cg="${c.id}" title="Inspect"><img src="${Colognes.portrait(c.id)}" alt=""><div>${c.name}</div><span>${c.level}</span></div>`
                : `<div class="cg-cell"><div class="cg-q">?</div><div>???</div><span>${c.level}</span></div>`
            ).join('')}
          </div>
        </div>
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
    } else if (panel === 'credits') {
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel credits">
          <table>
            <tr><td>MADE BY</td><td>INCOMPATIBLE STUDIO</td></tr>
            <tr><td>MUSIC</td><td>FUZZEKE</td></tr>
            <tr><td></td><td>ALEXANDER ZHELANOV</td></tr>
            <tr><td></td><td>ALEX G — TREEHOUSE (WHOCREATEDUS REMIX)</td></tr>
            <tr><td></td><td>THE CARETAKER — CHILDISHLY FRESH EYES (SLOWED REMIX BY KILLCAM)</td></tr>
            <tr><td></td><td>SUB_CLAIR — CINEMATIC TENSION<small>https://pixabay.com/music/suspense-cinematic-tension-644100/</small></td></tr>
            <tr><td></td><td>LEBERCH — DARK CINEMATIC<small>https://pixabay.com/music/ambient-dark-cinematic-628203/</small></td></tr>
            <tr><td></td><td>LEBERCH — DARK<small>https://pixabay.com/music/ambient-dark-628701/</small></td></tr>
            <tr><td></td><td>Run by Riyhsal<small>Free Download / Stream:<br/>https://pixabay.com/music/rock-riyhsal-run-484944/<br/>Licensed under Creative Commons Attribution 4.0 (CC BY 4.0)<br/>https://creativecommons.org/licenses/by/4.0<br/>This track has been edited for length.</small></td></tr>
            <tr><td>PISTOL SOUND</td><td>"9MM PISTOL - RAPID FIRE, 10 SHOTS" BY ONESHOTOFFICIAL<br/>FREESOUND.ORG — CC BY 4.0, EDITED</td></tr>
            <tr><td>HELMET BREATHING</td><td>"BREATHE2.WAV" BY REC242<br/>FREESOUND.ORG — CC BY 3.0, EDITED</td></tr>
          </table>
        </div>
        <div class="divider"></div>
        ${LevelAccess.open ? '' : '<button class="menu-item staff" data-act="access">STAFF ACCESS</button>'}
        <button class="menu-item" data-act="back">BACK</button>
      `;
    } else {
      this.el.innerHTML = `
        ${this.header()}
        <div class="menu-panel">
          NICE TRY. RAVI STILL HAS A BUILDING FULL<br/>OF INTRUDERS AND A SHIFT TO FINISH.<br/><br/>
          (Close the browser tab to actually quit.)
        </div>
        <div class="divider"></div>
        <button class="menu-item" data-act="back">BACK</button>
      `;
    }

    // The display case: only the bottles that have been found are offered
    this.el.querySelectorAll<HTMLElement>('.cg-cell.got').forEach((cell) => {
      cell.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.uiBeep(true);
        this.viewer?.close();
        this.viewer = new CologneViewer(document.body, cell.dataset.cg as CologneId, () => (this.viewer = null));
      });
    });

    // The save slots: a new game over an old one, and a delete, each ask first
    this.el.querySelectorAll<HTMLButtonElement>('.sv-card').forEach((card) => {
      card.addEventListener('click', () => {
        const slot = Number(card.dataset.slot);
        this.audio.unlock();
        this.audio.uiBeep(true);
        if (panel === 'load') this.load(slot);
        else if (SaveGame.read(slot) && !(this.asked?.slot === slot && this.asked.what === 'over')) {
          this.asked = { slot, what: 'over' };
          this.renderPanel(panel);
        } else {
          Colognes.replay = false;
          this.bus.emit(Events.StartGame, { slot });
        }
      });
    });
    this.el.querySelectorAll<HTMLButtonElement>('.sv-del').forEach((del) => {
      del.addEventListener('click', () => {
        const slot = Number(del.dataset.erase);
        this.audio.uiBeep(true);
        if (this.asked?.slot === slot && this.asked.what === 'erase') {
          SaveGame.erase(slot);
          this.asked = null;
        } else this.asked = { slot, what: 'erase' };
        this.renderPanel(panel);
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('.menu-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const act = btn.dataset.act as string;
        if (act === 'continue') {
          this.audio.uiBeep(true);
          const s = SaveGame.latest();
          if (s !== null) this.load(s);
        } else if (act === 'level') {
          this.audio.uiBeep(true);
          // Playing a floor back from the admin list: its cologne is there to take (and spray) again
          Colognes.replay = true;
          this.bus.emit(Events.SelectLevel, { level: btn.dataset.level as LevelId });
        } else if (act === 'range') {
          this.audio.uiBeep(true);
          this.bus.emit(Events.TestRange);
        } else if (act === 'enter') {
          void this.tryCode();
        } else if (act === 'blood') {
          this.audio.uiBeep(true);
          BloodStyle.mode = btn.dataset.mode === 'mist' ? 'mist' : 'particles';
          this.renderPanel('admin');
        } else if (act === 'quit' && desktop) {
          this.audio.uiBeep(true);
          desktop.quit();
        } else if (act === 'back') {
          this.audio.uiBeep();
          this.renderPanel('main');
        } else {
          this.audio.uiBeep(true);
          this.renderPanel(act as Panel);
        }
      });
    });
  }
}
