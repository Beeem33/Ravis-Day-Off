/// <reference types="vite/client" />
import type * as THREE from 'three';
import './core/shaderPatches';
import { GameEngine, type GameScene } from './core/GameEngine';
import { EventBus, Events, type LevelId } from './core/EventBus';
import { InputManager } from './core/InputManager';
import { AudioManager } from './core/AudioManager';
import { MainMenuScene } from './scenes/MainMenuScene';
import { IntroLevelScene } from './scenes/IntroLevelScene';
import { PrologueScene } from './scenes/PrologueScene';
import { BalconyScene } from './scenes/BalconyScene';
import { ReturnScene } from './scenes/ReturnScene';
import { Colognes } from './entities/Colognes';
import { OfficeLevelScene } from './scenes/OfficeLevelScene';
import { Level3Scene } from './scenes/Level3Scene';
import { Level4Scene } from './scenes/Level4Scene';
import { Level5Scene } from './scenes/Level5Scene';
import { Level6Scene } from './scenes/Level6Scene';
import { Level7Scene } from './scenes/Level7Scene';
import { Level8Scene } from './scenes/Level8Scene';
import { StairwellScene } from './scenes/StairwellScene';
import { StreetScene } from './scenes/StreetScene';
import { WellScene } from './scenes/WellScene';
import { Level20Scene } from './scenes/Level20Scene';
import { Level21Scene } from './scenes/Level21Scene';
import { RunwayScene } from './scenes/RunwayScene';
import { HQScene } from './scenes/HQScene';
import { Level13Scene } from './scenes/Level13Scene';
import { Level14Scene } from './scenes/Level14Scene';
import { Level15Scene } from './scenes/Level15Scene';
import { Level16Scene } from './scenes/Level16Scene';
import { Level19Scene } from './scenes/Level19Scene';
import { Level17Scene } from './scenes/Level17Scene';
import { Level18Scene } from './scenes/Level18Scene';
import { Level18RoofScene } from './scenes/Level18RoofScene';
import { Level19SkyScene } from './scenes/Level19SkyScene';
import { FPSPlayer } from './entities/FPSPlayer';
import { HitmanVisual } from './entities/HitmanVisual';
import { modelsLate } from './core/loadGlb';
import { RaviVisual } from './entities/RaviVisual';
import { loadAK } from './entities/AkModel';
import { loadGunModels } from './entities/GunModels';
import { DeathFx } from './fx/DeathFx';
import { ACTIONS, Controls, FIXED, keyName } from './core/Controls';
import { TOUCH } from './core/Touch';
import { TouchControls } from './ui/TouchControls';
import { patchCannon } from './core/cannonPatches';
import { CameraFX } from './core/CameraFX';
import { Supplies } from './core/Supplies';
import { QuickMelee } from './core/QuickMelee';
import { Vending } from './core/Vending';
import { TestRangeScene } from './scenes/TestRangeScene';

// cannon-es's trimesh octree visits every node on every query; prune it (see cannonPatches)
patchCannon();

/** Shared services handed to every scene. */
export interface GameContext {
  engine: GameEngine;
  bus: EventBus;
  input: InputManager;
  audio: AudioManager;
  uiRoot: HTMLElement;
  /** Ravi's death, the same everywhere: grey, no HUD, slow, the song (started on Events.PlayerDied; the street starts it itself). */
  death: DeathFx;
}

const container = document.getElementById('app')!;
const uiRoot = document.getElementById('ui-root')!;

const bus = new EventBus();
const engine = new GameEngine(container, bus);
const input = new InputManager(engine.domElement);
const audio = new AudioManager();
const death = new DeathFx(engine, audio, uiRoot);

const ctx: GameContext = { engine, bus, input, audio, uiRoot, death };

// Ravi down, on foot, in any level: the death (the HUD's YOU DIED panel is the prompt it keeps)
bus.on(Events.PlayerDied, () => death.start(document.getElementById('death-overlay')));

// Any first gesture unlocks the audio context (browser autoplay policy)
const unlockOnce = (): void => {
  audio.unlock();
  document.removeEventListener('pointerdown', unlockOnce);
  document.removeEventListener('keydown', unlockOnce);
};
document.addEventListener('pointerdown', unlockOnce);
document.addEventListener('keydown', unlockOnce);

// The colognes' pickup sound and achievement card
Colognes.audio = audio;
Supplies.init(audio);
QuickMelee.init(engine, input, audio);
Vending.init(engine, input, audio);
Colognes.input = input;
Colognes.uiRoot = uiRoot;

// ---- Scene flow
// A new game opens on the walk in, which hands off to the intro at his
// computer, which hands off to the call centre.
bus.on(Events.StartGame, () => {
  audio.stopMenuMusic();
  Supplies.newRun();
  Vending.newRun();
  engine.setScene(new PrologueScene(ctx), 'CLOCKING IN');
});
bus.on(Events.PrologueComplete, () => {
  engine.setScene(new IntroLevelScene(ctx, true), 'THE CALL FLOOR');
});
bus.on(Events.RestartIntro, () => {
  engine.setScene(new IntroLevelScene(ctx), 'THE CALL FLOOR');
});
bus.on(Events.IntroComplete, () => {
  engine.setScene(new ReturnScene(ctx), 'THE WAY OUT');
});
bus.on(Events.ReturnComplete, () => {
  engine.setScene(new BalconyScene(ctx), 'THE GALLERY');
});
bus.on(Events.BalconyComplete, () => {
  engine.setScene(new OfficeLevelScene(ctx), 'LEVEL 2 — RAVI-CALL SYSTEMS');
});
bus.on(Events.OfficeComplete, () => {
  engine.setScene(new Level3Scene(ctx), 'LEVEL 3 — THE OTHER FLOOR');
});
bus.on(Events.Level3Complete, () => {
  engine.setScene(new Level4Scene(ctx), 'LEVEL 4 — LIGHTS OUT');
});
bus.on(Events.Level4Complete, () => {
  engine.setScene(new Level5Scene(ctx), 'THE SERVICE LIFT');
});
bus.on(Events.RestartLevel5, () => {
  engine.setScene(new Level5Scene(ctx), 'THE SERVICE LIFT');
});
bus.on(Events.Level5Complete, () => {
  engine.setScene(new Level6Scene(ctx), 'LEVEL 6 — THE BOSS');
});
bus.on(Events.Level6Complete, () => {
  // Through the office door into the haze: the card is the same colour
  engine.setScene(new Level7Scene(ctx), 'LEVEL 7 — THE TOP FLOOR');
});
bus.on(Events.Level7Complete, () => {
  engine.setScene(new StairwellScene(ctx), 'LEVEL 8 — STAIRWELL B');
});
bus.on<{ checkpoint?: number }>(Events.RestartStairwell, (p) => {
  // From the last checkpoint he reached: a missed jump is not the whole stairwell again
  engine.setScene(new StairwellScene(ctx, p?.checkpoint ?? 0), 'LEVEL 8 — STAIRWELL B');
});
bus.on(Events.StairwellComplete, () => {
  engine.setScene(new Level8Scene(ctx), 'LEVEL 9 — THE PARKING LOT');
});
bus.on(Events.RestartLevel8, () => {
  // A retry picks up at the fight: the chase and the reveal once is enough
  engine.setScene(new Level8Scene(ctx, true), 'LEVEL 9 — THE PARKING LOT');
});
bus.on(Events.Level8Complete, () => {
  engine.setScene(new WellScene(ctx), 'LEVEL 9 PART 2 — MAUT KA KUAN');
});
bus.on(Events.RestartWell, () => {
  engine.setScene(new WellScene(ctx), 'LEVEL 9 PART 2 — MAUT KA KUAN');
});
bus.on(Events.WellComplete, () => {
  engine.setScene(new StreetScene(ctx), 'LEVEL 10 — THE STREET');
});
bus.on<{ checkpoint?: number }>(Events.RestartStreet, (p) => {
  engine.setScene(new StreetScene(ctx, p?.checkpoint ?? 0), 'LEVEL 10 — THE STREET');
});
bus.on(Events.StreetComplete, () => {
  engine.setScene(new RunwayScene(ctx), 'LEVEL 11 — LEFT ON THE RUNWAY');
});
bus.on(Events.RunwayComplete, () => {
  engine.setScene(new HQScene(ctx), 'LEVEL 12 — THE EXTERMINATOR COLLECTIVE');
});
bus.on<{ checkpoint?: number }>(Events.RestartHQ, (p) => {
  // From the start of the phase he died in: the towers, or the advance with them already down
  engine.setScene(new HQScene(ctx, p?.checkpoint ?? 0), 'LEVEL 12 — THE EXTERMINATOR COLLECTIVE');
});
bus.on(Events.HQComplete, () => {
  engine.setScene(new Level13Scene(ctx), 'LEVEL 13 — THE UNDERWORKS');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel13, (p) => {
  engine.setScene(new Level13Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 13 — THE UNDERWORKS');
});
bus.on(Events.Level13Complete, () => {
  engine.setScene(new Level14Scene(ctx), 'LEVEL 14 — THE LABORATORY');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel14, (p) => {
  engine.setScene(new Level14Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 14 — THE LABORATORY');
});
bus.on(Events.Level14Complete, () => {
  engine.setScene(new Level15Scene(ctx), 'LEVEL 15 — THE PORTAL ROOM');
});
bus.on(Events.Level15Complete, () => {
  engine.setScene(new Level16Scene(ctx), 'LEVEL 16 — THE FAR SIDE');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel16, (p) => {
  engine.setScene(new Level16Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 16 — THE FAR SIDE');
});
bus.on(Events.Level16Cave, () => {
  engine.setScene(new Level16Scene(ctx, 0, 2), 'LEVEL 16 PART 2 — THE CAVE');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel16b, (p) => {
  engine.setScene(new Level16Scene(ctx, p?.checkpoint ?? 0, 2), 'LEVEL 16 PART 2 — THE CAVE');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel19, (p) => {
  engine.setScene(new Level19Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 19 — THE FLYING LOUNGE');
});
bus.on(Events.Level19Jump, () => {
  // Straight on from the plane's door: down into a cloud, then the fall coming up out of the same cloud
  engine.setScene(new Level19SkyScene(ctx, 0, true), 'LEVEL 19 PART 2 — FREEFALL');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel19b, (p) => {
  engine.setScene(new Level19SkyScene(ctx, p?.checkpoint ?? 0), 'LEVEL 19 PART 2 — FREEFALL');
});
bus.on(Events.Level19Complete, () => {
  // On the same beach: Level 20, the boss
  engine.setScene(new Level20Scene(ctx), 'LEVEL 20 — THE BOSS');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel20, (p) => {
  engine.setScene(new Level20Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 20 — THE BOSS');
});
bus.on(Events.Level20Complete, () => {
  // Won: home across the water, and the credits
  engine.setScene(new Level21Scene(ctx), 'LEVEL 21 — THE RIDE HOME');
});
bus.on(Events.Level21Complete, () => {
  engine.setScene(new MainMenuScene(ctx));
});
bus.on(Events.Level16Complete, () => {
  // Home through the receiver: Level 17
  engine.setScene(new Level17Scene(ctx), 'LEVEL 17 — THE B WING');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel17, (p) => {
  engine.setScene(new Level17Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 17 — THE B WING');
});
bus.on(Events.Level17Complete, () => {
  // Up the tower after him: Level 18
  engine.setScene(new Level18Scene(ctx), 'LEVEL 18 — THE LIFT LOBBY');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel18, (p) => {
  engine.setScene(new Level18Scene(ctx, p?.checkpoint ?? 0), 'LEVEL 18 — THE LIFT LOBBY');
});
bus.on(Events.Level18Roof, () => {
  // Up out of the control cab and through the roof door: part two, the sunrise and his jet
  engine.setScene(new Level18RoofScene(ctx), 'LEVEL 18 PART 2 — THE ROOF');
});
bus.on<{ checkpoint?: number }>(Events.RestartLevel18b, (p) => {
  engine.setScene(new Level18RoofScene(ctx, p?.checkpoint ?? 0), 'LEVEL 18 PART 2 — THE ROOF');
});
bus.on(Events.Level18Complete, () => {
  // Off the roof on the end of the grabber, up her ladder: Level 19, aboard his jet
  engine.setScene(new Level19Scene(ctx), 'LEVEL 19 — THE FLYING LOUNGE');
});
bus.on(Events.RestartLevel7, () => {
  engine.setScene(new Level7Scene(ctx), 'LEVEL 7 — THE TOP FLOOR');
});
bus.on<{ from?: 'cut' | 'fight' }>(Events.RestartLevel6, (p) => {
  // A retry picks up at the fight, or at the boss's order if he was shot in
  // the chair — nobody wants the whole talk again
  engine.setScene(new Level6Scene(ctx, p?.from ?? 'fight'), 'LEVEL 6 — THE BOSS');
});
bus.on(Events.RestartLevel4, () => {
  // A retry picks up in the corridor with the shotgun already in hand —
  // nobody wants to sit through Sanjay's send-off on every death.
  engine.setScene(new Level4Scene(ctx, true), 'LEVEL 4 — LIGHTS OUT');
});
bus.on(Events.RestartLevel3, () => {
  engine.setScene(new Level3Scene(ctx), 'LEVEL 3 — THE OTHER FLOOR');
});
bus.on(Events.RestartLevel, () => {
  engine.setScene(new OfficeLevelScene(ctx, OfficeLevelScene.reached ? 'floor' : 'hall'), 'LEVEL 2 — RAVI-CALL SYSTEMS');
});
bus.on(Events.ReturnToMenu, () => {
  engine.setScene(new MainMenuScene(ctx));
});

// The menu's level-select page: start any floor as if it had been reached
// normally, so a single level can be played without the four before it.
const LEVEL_SCENES: Record<LevelId, () => { scene: GameScene; title: string }> = {
  prologue: () => ({ scene: new PrologueScene(ctx), title: 'CLOCKING IN' }),
  intro: () => ({ scene: new IntroLevelScene(ctx, true), title: 'THE CALL FLOOR' }),
  return: () => ({ scene: new ReturnScene(ctx), title: 'THE WAY OUT' }),
  balcony: () => ({ scene: new BalconyScene(ctx), title: 'THE GALLERY' }),
  office: () => ({ scene: new OfficeLevelScene(ctx), title: 'LEVEL 2 — RAVI-CALL SYSTEMS' }),
  level3: () => ({ scene: new Level3Scene(ctx), title: 'LEVEL 3 — THE OTHER FLOOR' }),
  level4: () => ({ scene: new Level4Scene(ctx), title: 'LEVEL 4 — LIGHTS OUT' }),
  level5: () => ({ scene: new Level5Scene(ctx), title: 'THE SERVICE LIFT' }),
  level6: () => ({ scene: new Level6Scene(ctx), title: 'LEVEL 6 — THE BOSS' }),
  level7: () => ({ scene: new Level7Scene(ctx), title: 'LEVEL 7 — THE TOP FLOOR' }),
  stairwell: () => ({ scene: new StairwellScene(ctx), title: 'LEVEL 8 — STAIRWELL B' }),
  level8: () => ({ scene: new Level8Scene(ctx), title: 'LEVEL 9 — THE PARKING LOT' }),
  well: () => ({ scene: new WellScene(ctx), title: 'LEVEL 9 PART 2 — MAUT KA KUAN' }),
  street: () => ({ scene: new StreetScene(ctx), title: 'LEVEL 10 — THE STREET' }),
  runway: () => ({ scene: new RunwayScene(ctx), title: 'LEVEL 11 — LEFT ON THE RUNWAY' }),
  hq: () => ({ scene: new HQScene(ctx), title: 'LEVEL 12 — THE EXTERMINATOR COLLECTIVE' }),
  level13: () => ({ scene: new Level13Scene(ctx), title: 'LEVEL 13 — THE UNDERWORKS' }),
  level14: () => ({ scene: new Level14Scene(ctx), title: 'LEVEL 14 — THE LABORATORY' }),
  level15: () => ({ scene: new Level15Scene(ctx), title: 'LEVEL 15 — THE PORTAL ROOM' }),
  level16: () => ({ scene: new Level16Scene(ctx), title: 'LEVEL 16 — THE FAR SIDE' }),
  level16b: () => ({ scene: new Level16Scene(ctx, 0, 2), title: 'LEVEL 16 PART 2 — THE CAVE' }),
  level17: () => ({ scene: new Level17Scene(ctx), title: 'LEVEL 17 — THE B WING' }),
  level18: () => ({ scene: new Level18Scene(ctx), title: 'LEVEL 18 — THE LIFT LOBBY' }),
  level18b: () => ({ scene: new Level18RoofScene(ctx), title: 'LEVEL 18 PART 2 — THE ROOF' }),
  level19: () => ({ scene: new Level19Scene(ctx), title: 'LEVEL 19 — THE FLYING LOUNGE' }),
  level19b: () => ({ scene: new Level19SkyScene(ctx), title: 'LEVEL 19 PART 2 — FREEFALL' }),
  level20: () => ({ scene: new Level20Scene(ctx), title: 'LEVEL 20 — THE BOSS' }),
  level21: () => ({ scene: new Level21Scene(ctx), title: 'LEVEL 21 — THE RIDE HOME' })
};
bus.on<{ level: LevelId }>(Events.SelectLevel, ({ level }) => {
  const make = LEVEL_SCENES[level];
  if (!make) return;
  audio.stopMenuMusic();
  Supplies.newRun();
  Vending.newRun();
  const { scene, title } = make();
  engine.setScene(scene, title);
});

// The admin panel's testing range (and P in it, to put it back as it was)
bus.on(Events.TestRange, () => {
  audio.stopMenuMusic();
  Supplies.newRun();
  Vending.newRun();
  engine.setScene(new TestRangeScene(ctx), 'TESTING RANGE');
});

// Dev builds only: a handle for poking at the game from the console
if (import.meta.env.DEV) (window as unknown as { __game: unknown }).__game = { bus, engine, input, Events, audio, Vending, QuickMelee };

// ---- Pause: Esc in any level holds the game and puts up a menu over it
{
  const el = document.createElement('div');
  el.className = 'pause-menu';
  el.innerHTML = `
    <div class="pm-box">
      <div class="pm-title">PAUSED</div>
      <div class="pm-page pm-main">
        <button data-act="resume">RESUME</button>
        <button data-act="settings">SETTINGS</button>
        <button data-act="menu">QUIT TO MAIN MENU</button>
        <div class="pm-hint">[ ESC ] RESUME</div>
      </div>
      <div class="pm-page pm-settings">
        <label>MASTER VOLUME <span data-out="master"></span><input type="range" min="0" max="100" step="1" data-set="master"></label>
        <label>MUSIC <span data-out="music"></span><input type="range" min="0" max="100" step="1" data-set="music"></label>
        <label>EFFECTS <span data-out="sfx"></span><input type="range" min="0" max="100" step="1" data-set="sfx"></label>
        <label>MOUSE SENSITIVITY <span data-out="look"></span><input type="range" min="20" max="300" step="5" data-set="look"></label>
        <label>FIELD OF VIEW <span data-out="fov"></span><input type="range" min="60" max="110" step="1" data-set="fov"></label>
        <label class="pm-check"><input type="checkbox" data-set="invert"> INVERT MOUSE Y</label>
        <button data-act="controls">CONTROLS</button>
        <button data-act="back">BACK</button>
        <div class="pm-hint">[ ESC ] BACK</div>
      </div>
      <div class="pm-page pm-controls">
        <div class="pm-sub">CLICK AN ACTION, THEN PRESS THE KEY YOU WANT FOR IT</div>
        <div class="pm-binds"></div>
        <div class="pm-row">
          <button data-act="resetkeys">RESET TO DEFAULTS</button>
          <button data-act="settingsback">BACK</button>
        </div>
        <div class="pm-hint">[ ESC ] BACK</div>
      </div>
    </div>`;
  document.body.appendChild(el);
  // ---- Settings: kept in this browser between visits
  const settings = { master: 80, music: 80, sfx: 90, look: 100, invert: false, fov: 74 };
  try {
    Object.assign(settings, JSON.parse(localStorage.getItem('ravi.settings') ?? '{}'));
  } catch {
    /* private window or blocked storage: the defaults */
  }
  // The music always opens at 80%, whatever it was left at last time (it can still be changed for the visit)
  settings.music = 80;
  const applySettings = (): void => {
    audio.setMasterVolume(settings.master / 100);
    audio.setMusicVolume(settings.music / 100);
    audio.setSfxVolume(settings.sfx / 100);
    FPSPlayer.lookScale = settings.look / 100;
    FPSPlayer.invertY = settings.invert;
    CameraFX.fov = settings.fov;
  };
  applySettings();
  const syncSettings = (): void => {
    for (const inp of el.querySelectorAll<HTMLInputElement>('[data-set]')) {
      const k = inp.dataset.set as keyof typeof settings;
      if (inp.type === 'checkbox') inp.checked = settings[k] as boolean;
      else inp.value = String(settings[k]);
    }
    for (const o of el.querySelectorAll<HTMLElement>('[data-out]')) {
      const k = o.dataset.out as keyof typeof settings;
      o.textContent = k === 'look' ? (settings.look / 100).toFixed(2) + '×' : k === 'fov' ? settings.fov + '°' : settings[k] + '%';
    }
  };
  el.addEventListener('input', (e) => {
    const inp = e.target as HTMLInputElement;
    const k = inp.dataset.set as keyof typeof settings | undefined;
    if (!k) return;
    if (k === 'invert') settings.invert = inp.checked;
    else (settings as Record<string, number | boolean>)[k] = Number(inp.value);
    applySettings();
    syncSettings();
    try {
      localStorage.setItem('ravi.settings', JSON.stringify(settings));
    } catch {
      /* not kept: fine for this visit */
    }
  });
  // ---- Controls: every action and its key; click one, press a key
  let capturing: string | null = null;
  const binds = el.querySelector<HTMLElement>('.pm-binds')!;
  const renderBinds = (): void => {
    const groups = ['MOVEMENT', 'COMBAT', 'OTHER'] as const;
    binds.innerHTML =
      groups
        .map(
          (gr) =>
            `<div class="pm-group">${gr}</div>` +
            ACTIONS.filter((a) => a.group === gr)
              .map(
                (a) =>
                  `<div class="pm-bind${capturing === a.id ? ' wait' : ''}"><span>${a.label.toUpperCase()}</span><button data-bind="${a.id}">${capturing === a.id ? 'PRESS A KEY…' : keyName(Controls.key(a.id))}</button></div>`
              )
              .join('')
        )
        .join('') +
      `<div class="pm-group">FIXED</div>` +
      FIXED.map(([l, k]) => `<div class="pm-bind fixed"><span>${l.toUpperCase()}</span><button disabled>${k}</button></div>`).join('');
  };
  const showControls = (on: boolean): void => {
    capturing = null;
    el.classList.toggle('controls', on);
    if (on) renderBinds();
  };
  const showSettings = (on: boolean): void => {
    el.classList.remove('controls');
    capturing = null;
    el.classList.toggle('settings', on);
    if (!on) return;
    // The main menu's audio page sets the volumes too: start from where they are
    settings.master = Math.round(audio.masterVolume * 100);
    settings.music = Math.round(audio.musicVolume * 100);
    settings.sfx = Math.round(audio.sfxVolume * 100);
    syncSettings();
  };
  let paused = false;
  let pausedAt = 0;
  /** When a scene last sent us back to the menu itself (its own Esc on a death screen). */
  let menuAsked = -1e9;
  bus.on(Events.ReturnToMenu, () => {
    menuAsked = performance.now();
  });
  const inLevel = (): boolean => {
    const s = engine.currentScene;
    return !!s && !(s instanceof MainMenuScene) && !engine.loading;
  };
  const setPaused = (on: boolean): void => {
    if (on === paused) return;
    paused = on;
    engine.paused = on;
    audio.setPaused(on);
    el.classList.toggle('on', on);
    el.classList.remove('settings');
    el.classList.remove('controls');
    capturing = null;
    if (on) {
      pausedAt = performance.now();
      input.exitPointerLock();
    }
  };
  const act = (a: string | undefined): void => {
    if (a === 'controls') showControls(true);
    else if (a === 'settingsback') showControls(false);
    else if (a === 'resetkeys') {
      Controls.reset();
      capturing = null;
      renderBinds();
    } else if (a === 'settings') showSettings(true);
    else if (a === 'back') showSettings(false);
    else if (a === 'resume') {
      setPaused(false);
      input.requestPointerLock();
    } else if (a === 'menu') {
      setPaused(false);
      bus.emit(Events.ReturnToMenu);
    }
  };
  // In a level, closing the tab asks first (a stray Ctrl+W, say): the browser won't let a page stop it outright
  window.addEventListener('beforeunload', (e) => {
    if (!inLevel()) return;
    e.preventDefault();
    e.returnValue = '';
  });
  engine.onSceneChange = () => {
    setPaused(false);
    // A restart, or the menu: the death's grey, silence and song all go
    death.end();
  };
  // The player let go of the mouse (Esc while it was captured, or tabbing away)
  input.onUserUnlock = () => {
    if (inLevel()) setPaused(true);
  };
  // While paused nothing reaches the game: keys and clicks stop here
  window.addEventListener(
    'keydown',
    (e) => {
      if (!paused) return;
      e.stopPropagation();
      // Waiting for a key for an action: this one's it (Esc cancels)
      if (capturing) {
        e.preventDefault();
        if (e.code !== 'Escape' && Controls.allowed(e.code)) Controls.bind(capturing, e.code);
        capturing = null;
        renderBinds();
        return;
      }
      if (e.code === 'Escape' && !e.repeat && el.classList.contains('controls')) showControls(false);
      else if (e.code === 'Escape' && !e.repeat && el.classList.contains('settings')) showSettings(false);
      else if (e.code === 'Escape' && !e.repeat && performance.now() - pausedAt > 250) setPaused(false);
      else if (e.code === 'Enter' && !el.classList.contains('settings')) act('resume');
    },
    true
  );
  for (const type of ['mousedown', 'mouseup', 'click']) {
    window.addEventListener(
      type,
      (e) => {
        if (!paused) return;
        e.stopPropagation();
        if (type !== 'click') return;
        const bind = (e.target as HTMLElement | null)?.closest?.('[data-bind]') as HTMLElement | null;
        if (bind) {
          capturing = capturing === bind.dataset.bind ? null : bind.dataset.bind!;
          renderBinds();
          return;
        }
        const b = (e.target as HTMLElement | null)?.closest?.('[data-act]') as HTMLElement | null;
        act(b?.dataset.act);
      },
      true
    );
  }
  // Esc with the mouse already free (a cutscene): the scenes see it first, so a
  // death screen's own Esc (back to the menu) wins
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat || paused || !inLevel()) return;
    if (performance.now() - menuAsked < 150) return;
    setPaused(true);
  });
}

// Phones and tablets: the on-screen stick and buttons (a PC never builds them)
if (TOUCH) {
  new TouchControls(
    input,
    () => {
      const s = engine.currentScene;
      return !!s && !(s instanceof MainMenuScene) && !engine.loading && !engine.paused;
    },
    () => !!(engine.currentScene as { player?: { cinematic?: boolean } } | null)?.player?.cinematic,
    () => !!(engine.currentScene as { arsenal?: { pressureArmed?: boolean } } | null)?.arsenal?.pressureArmed
  );
}

engine.uiRoot = uiRoot;
engine.setScene(new MainMenuScene(ctx));
// The menu's song from the moment the page is up (or the first click, where the browser insists on one)
audio.prestartMenuMusic();
// The agents' model and Ravi's own load behind the menu; a level asked for
// before they have arrived waits for them under its loading card (unless
// one of them just won't come)
engine.holdScenesUntil(
  Promise.race([
    Promise.all([
      HitmanVisual.load(`${import.meta.env.BASE_URL}models/hitman.glb`),
      RaviVisual.load(`${import.meta.env.BASE_URL}models/ravi.glb`),
      loadAK(),
      loadGunModels()
    ]),
    modelsLate
  ])
);
engine.start();

// Dev-only handles for poking at the running game from the console. Stripped
// from production builds by the bundler.
if (import.meta.env.DEV) {
  (window as unknown as { game: GameContext }).game = ctx;

  /**
   * Render a frame and drop it in .shots/ — see the shot-sink plugin in
   * vite.config.ts. Optionally poses the player first, so a view can be
   * framed on whatever is being checked rather than wherever they happen to
   * be stood. Restores the renderer size and camera afterwards.
   */
  (window as unknown as { shot: unknown }).shot = async (o: {
    name?: string;
    /** Put the player at [x, z] first. */
    at?: [number, number];
    yaw?: number;
    pitch?: number;
    w?: number;
    h?: number;
    quality?: number;
    /** Camera height, default standing eye level. */
    eye?: number;
  } = {}) => {
    const sc = engine.currentScene as unknown as {
      player?: {
        camera: THREE.PerspectiveCamera;
        position: THREE.Vector3;
        velocity: THREE.Vector3;
        yaw: number;
        pitch: number;
        cinematic: boolean;
      };
      camera?: THREE.PerspectiveCamera;
      update(dt: number, t: number): void;
      render(r: THREE.WebGLRenderer): void;
    } | null;
    if (!sc) return { error: 'no scene' };
    const cam = sc.player?.camera ?? sc.camera;
    if (!cam) return { error: 'no camera' };

    if (o.at && sc.player) {
      sc.player.cinematic = true;
      sc.player.position.set(o.at[0], 0, o.at[1]);
      sc.player.velocity.set(0, 0, 0);
      if (o.yaw !== undefined) sc.player.yaw = o.yaw;
      if (o.pitch !== undefined) sc.player.pitch = o.pitch;
      // Let the scene settle, THEN drive the camera by hand. A cutscene scene
      // steers the camera itself, so posing the player and stepping afterwards
      // just hands the framing straight back to the cutscene.
      for (let i = 0; i < 4; i++) sc.update(1 / 120, 0);
      const eyeY = o.eye ?? 1.63;
      cam.position.set(o.at[0], eyeY, o.at[1]);
      cam.rotation.order = 'YXZ';
      cam.rotation.set(o.pitch ?? 0, o.yaw ?? 0, 0);
      cam.updateMatrixWorld(true);
    }

    const r = engine.renderer;
    const c = r.domElement;
    const ow = c.width;
    const oh = c.height;
    const oa = cam.aspect;
    const w = o.w ?? 900;
    const h = o.h ?? 560;
    r.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    sc.render(r);
    // toDataURL is synchronous, so the drawing buffer is still intact here.
    // toBlob's callback can land after the compositor has cleared it.
    const b64 = c.toDataURL('image/jpeg', o.quality ?? 0.82).split(',')[1];
    r.setSize(ow, oh, false);
    cam.aspect = oa;
    cam.updateProjectionMatrix();

    const resp = await fetch('/__shot', {
      method: 'POST',
      headers: { 'x-shot-name': o.name ?? 'shot' },
      body: b64
    });
    return resp.json();
  };
}
