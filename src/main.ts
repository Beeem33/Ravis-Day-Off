/// <reference types="vite/client" />
import { LevelAccess } from './core/LevelAccess';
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
import { SinkholeScene } from './scenes/SinkholeScene';
import { TopFloorScene } from './scenes/TopFloorScene';
import { Level19Scene } from './scenes/Level19Scene';
import { Level17Scene } from './scenes/Level17Scene';
import { Level18Scene } from './scenes/Level18Scene';
import { Level18RoofScene } from './scenes/Level18RoofScene';
import { Level19SkyScene } from './scenes/Level19SkyScene';
import { FPSPlayer } from './entities/FPSPlayer';
import { HitmanVisual } from './entities/HitmanVisual';
import { modelsLate } from './core/loadGlb';
import { loadPictures } from './core/Pictures';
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
import { SaveGame, SLOTS } from './core/SaveGame';
import { QuickMelee } from './core/QuickMelee';
import { Vending } from './core/Vending';
import { TestRangeScene } from './scenes/TestRangeScene';
import { CutsceneSkip } from './ui/CutsceneSkip';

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
// (a level can have it otherwise: `deathStyle`)
bus.on(Events.PlayerDied, () => death.start(document.getElementById('death-overlay'), (engine.currentScene as unknown as { deathStyle?: () => Parameters<DeathFx['start']>[1] } | null)?.deathStyle?.()));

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
engine.skipper = new CutsceneSkip(engine, input, audio, uiRoot);
Colognes.input = input;
Colognes.onCollect = () => SaveGame.keep();
Colognes.uiRoot = uiRoot;

// ---- Scene flow
/**
 * Every level: its loading title, and how to build it at a checkpoint — 0 the
 * top, as if it had just been reached; the rest whatever its restart takes.
 * `handed` is true coming straight on from the level before.
 */
const LEVEL_SCENES: Record<LevelId, { title: string; make: (cp: number, handed: boolean) => GameScene }> = {
  prologue: { title: 'CLOCKING IN', make: () => new PrologueScene(ctx) },
  // (1: past the Terms and Conditions)
  intro: { title: 'THE CALL FLOOR', make: (cp) => new IntroLevelScene(ctx, cp === 0) },
  return: { title: 'THE WAY OUT', make: () => new ReturnScene(ctx) },
  balcony: { title: 'THE GALLERY', make: () => new BalconyScene(ctx) },
  office: { title: 'LEVEL 2 — DIAL CENTRAL', make: (cp) => new OfficeLevelScene(ctx, cp > 0 ? 'floor' : 'hall') },
  // (1: let in already, with the truck on its way)
  level3: { title: 'LEVEL 3 — THE OTHER FLOOR', make: (cp) => new Level3Scene(ctx, cp > 0 ? 'floor' : 'hall') },
  // (1: in the corridor with the shotgun already in hand — nobody wants to sit
  // through Sanjay's send-off on every death)
  level4: { title: 'LEVEL 4 — LIGHTS OUT', make: (cp) => new Level4Scene(ctx, cp > 0) },
  level5: { title: 'THE SERVICE LIFT', make: () => new Level5Scene(ctx) },
  // (1: the boss's order, if he was shot in the chair; 2: the fight — nobody
  // wants the whole talk again)
  level6: { title: 'LEVEL 6 — THE BOSS', make: (cp) => new Level6Scene(ctx, cp <= 0 ? false : cp === 1 ? 'cut' : 'fight') },
  level7: { title: 'LEVEL 7 — THE TOP FLOOR', make: (cp) => new Level7Scene(ctx, cp) },
  stairwell: { title: 'LEVEL 8 — STAIRWELL B', make: (cp) => new StairwellScene(ctx, cp) },
  // (1: the fight: the chase and the reveal once is enough)
  level8: { title: 'LEVEL 9 — THE PARKING LOT', make: (cp) => new Level8Scene(ctx, cp > 0) },
  well: { title: 'LEVEL 9 PART 2 — MAUT KA KUAN', make: () => new WellScene(ctx) },
  street: { title: 'LEVEL 10 — THE STREET', make: (cp) => new StreetScene(ctx, cp) },
  runway: { title: 'LEVEL 11 — LEFT ON THE RUNWAY', make: () => new RunwayScene(ctx) },
  hq: { title: 'LEVEL 12 — CALAMITY COMPANY', make: (cp) => new HQScene(ctx, cp) },
  level13: { title: 'LEVEL 13 — THE UNDERWORKS', make: (cp) => new Level13Scene(ctx, cp) },
  level14: { title: 'LEVEL 14 — THE LABORATORY', make: (cp) => new Level14Scene(ctx, cp) },
  level15: { title: 'LEVEL 15 — THE PORTAL ROOM', make: () => new Level15Scene(ctx) },
  level16: { title: 'LEVEL 16 — THE FAR SIDE', make: (cp) => new Level16Scene(ctx, cp) },
  level16b: { title: 'LEVEL 16 PART 2 — THE CAVE', make: (cp) => new Level16Scene(ctx, cp, 2) },
  level17: { title: 'LEVEL 17 — THE B WING', make: (cp) => new Level17Scene(ctx, cp) },
  level18: { title: 'LEVEL 18 — THE LIFT LOBBY', make: (cp) => new Level18Scene(ctx, cp) },
  // (between the lifts and the roof, whatever it's numbered)
  topfloor: { title: 'LEVEL 18 PART 3 — THE GLASS FLOOR', make: (cp) => new TopFloorScene(ctx, cp) },
  level18b: { title: 'LEVEL 18 PART 2 — THE ROOF', make: (cp) => new Level18RoofScene(ctx, cp) },
  level19: { title: 'LEVEL 19 — THE FLYING LOUNGE', make: (cp) => new Level19Scene(ctx, cp) },
  // Straight on from the plane's door: down into a cloud, then the fall coming up out of the same cloud
  level19b: { title: 'LEVEL 19 PART 2 — FREEFALL', make: (cp, handed) => new Level19SkyScene(ctx, cp, handed) },
  level20: { title: 'LEVEL 20 — THE BOSS', make: (cp) => new Level20Scene(ctx, cp) },
  level21: { title: 'LEVEL 21 — THE RIDE HOME', make: () => new Level21Scene(ctx) },
  // Only from the menu's level select: nothing leads to it, and it leads back to the menu
  sinkhole: { title: 'LEVEL 16 PART 3 — THE SINKHOLE', make: (cp) => new SinkholeScene(ctx, cp) }
};
/** Into a level, and the run's slot saved there. */
const play = (level: LevelId, cp = 0, handed = false): void => {
  const l = LEVEL_SCENES[level];
  engine.setScene(l.make(cp, handed), l.title);
  SaveGame.enter(level, cp);
};

// A new game opens on the walk in, which hands off to the intro at his
// computer, which hands off to the call centre, and so on up.
const NEXT: [string, LevelId][] = [
  [Events.PrologueComplete, 'intro'],
  [Events.IntroComplete, 'return'],
  [Events.ReturnComplete, 'balcony'],
  [Events.BalconyComplete, 'office'],
  [Events.OfficeComplete, 'level3'],
  [Events.Level3Complete, 'level4'],
  [Events.Level4Complete, 'level5'],
  [Events.Level5Complete, 'level6'],
  [Events.Level6Complete, 'level7'],
  [Events.Level7Complete, 'stairwell'],
  [Events.StairwellComplete, 'level8'],
  [Events.Level8Complete, 'well'],
  [Events.WellComplete, 'street'],
  [Events.StreetComplete, 'runway'],
  [Events.RunwayComplete, 'hq'],
  [Events.HQComplete, 'level13'],
  [Events.Level13Complete, 'level14'],
  [Events.Level14Complete, 'level15'],
  [Events.Level15Complete, 'level16'],
  [Events.Level16Cave, 'level16b'],
  [Events.Level16Out, 'sinkhole'],
  [Events.Level16Complete, 'level17'],
  [Events.Level17Complete, 'level18'],
  [Events.Level18Top, 'topfloor'],
  [Events.Level18Roof, 'level18b'],
  [Events.Level18Complete, 'level19'],
  [Events.Level19Jump, 'level19b'],
  [Events.Level19Complete, 'level20'],
  [Events.Level20Complete, 'level21']
];
for (const [ev, level] of NEXT) bus.on(ev, () => play(level, 0, true));

// Dying: back into the level at the last checkpoint reached. A level that
// doesn't say which (it only has the one) goes to the third number here.
const RESTART: [string, LevelId, number][] = [
  [Events.RestartIntro, 'intro', 1],
  [Events.RestartLevel3, 'level3', 0],
  [Events.RestartLevel4, 'level4', 1],
  [Events.RestartLevel5, 'level5', 0],
  [Events.RestartLevel7, 'level7', 0],
  [Events.RestartStairwell, 'stairwell', 0],
  [Events.RestartLevel8, 'level8', 1],
  [Events.RestartWell, 'well', 0],
  [Events.RestartStreet, 'street', 0],
  [Events.RestartHQ, 'hq', 0],
  [Events.RestartLevel13, 'level13', 0],
  [Events.RestartLevel14, 'level14', 0],
  [Events.RestartLevel16, 'level16', 0],
  [Events.RestartLevel16b, 'level16b', 0],
  [Events.RestartSinkhole, 'sinkhole', 0],
  [Events.RestartLevel17, 'level17', 0],
  [Events.RestartLevel18, 'level18', 0],
  [Events.RestartTopfloor, 'topfloor', 0],
  [Events.RestartLevel18b, 'level18b', 0],
  [Events.RestartLevel19, 'level19', 0],
  [Events.RestartLevel19b, 'level19b', 0],
  [Events.RestartLevel20, 'level20', 0]
];
for (const [ev, level, cp] of RESTART) bus.on<{ checkpoint?: number }>(ev, (p) => play(level, p?.checkpoint ?? cp));
bus.on<{ from?: 'cut' | 'fight' }>(Events.RestartLevel6, (p) => play('level6', p?.from === 'cut' ? 1 : 2));
bus.on(Events.RestartLevel, () => play('office', OfficeLevelScene.reached ? 1 : 0));

bus.on(Events.Level21Complete, () => {
  SaveGame.finish();
  engine.setScene(new MainMenuScene(ctx));
});
bus.on(Events.ReturnToMenu, () => {
  SaveGame.leave();
  engine.setScene(new MainMenuScene(ctx));
});

// NEW GAME, into a slot
bus.on<{ slot?: number }>(Events.StartGame, (p) => {
  audio.stopMenuMusic();
  SaveGame.newGame(p?.slot ?? null);
  play('prologue');
});
// CONTINUE and LOAD GAME (from the main menu, or the pause menu in the middle of another)
bus.on<{ slot: number }>(Events.LoadGame, ({ slot }) => {
  const d = SaveGame.resume(slot);
  if (!d) return;
  audio.stopMenuMusic();
  play(d.level, d.cp);
});

// The menu's level-select page (only there once the access code's been given: LevelAccess): start any floor as if it had been reached
// normally, so a single level can be played without the four before it.
bus.on<{ level: LevelId }>(Events.SelectLevel, ({ level }) => {
  if (!LEVEL_SCENES[level]) return;
  audio.stopMenuMusic();
  SaveGame.begin(null);
  play(level);
});

// The menu's testing range, there once the game's been beaten (and P in it, to put it back as it was)
bus.on(Events.TestRange, () => {
  audio.stopMenuMusic();
  SaveGame.begin(null);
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
        <button data-act="save">SAVE GAME</button>
        <button data-act="load">LOAD GAME</button>
        <button data-act="settings">SETTINGS</button>
        <button data-act="menu">QUIT TO MAIN MENU</button>
        <div class="pm-hint">[ ESC ] RESUME</div>
      </div>
      <div class="pm-page pm-slots">
        <div class="pm-sub"></div>
        <div class="pm-cards"></div>
        <button data-act="slotsback">BACK</button>
        <div class="pm-hint">[ ESC ] BACK</div>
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
  // ---- Save and load: the three slots, over the held game
  let slotMode: 'save' | 'load' = 'save';
  /** The card clicked once that needs a second click (writing over another game, or leaving this one). */
  let asked = 0;
  /** Under the title: what this page does, or what just happened. */
  const slotSub = el.querySelector<HTMLElement>('.pm-slots .pm-sub')!;
  const showSlots = (mode: 'save' | 'load' | null, said = ''): void => {
    asked = 0;
    el.classList.toggle('slots', mode !== null);
    if (!mode) return;
    slotMode = mode;
    slotSub.textContent = said || (mode === 'save' ? 'YOUR LAST CHECKPOINT IS WHAT GETS SAVED' : 'ANYTHING SINCE YOUR LAST CHECKPOINT IS LOST');
    renderSlots();
  };
  const renderSlots = (): void => {
    el.querySelector<HTMLElement>('.pm-cards')!.innerHTML = Array.from({ length: SLOTS }, (_, i) => i + 1)
      .map((s) => {
        const empty = !SaveGame.read(s);
        const ask = asked === s ? `<span class="sv-ask">${slotMode === 'save' ? 'OVERWRITE THIS SAVE?' : 'LOAD THIS SAVE?'} CLICK AGAIN</span>` : '';
        return `<button class="sv-card${empty ? ' empty' : ''}${SaveGame.slot === s ? ' now' : ''}" data-slot="${s}"${slotMode === 'load' && empty ? ' disabled' : ''}>${SaveGame.card(s)}${ask}</button>`;
      })
      .join('');
  };
  const pickSlot = (s: number): void => {
    // Writing over somebody else's game, or dropping this one, takes a second click
    const sure = slotMode === 'save' ? SaveGame.slot === s || !SaveGame.read(s) : false;
    if (!sure && asked !== s) {
      asked = s;
      renderSlots();
      return;
    }
    if (slotMode === 'load') {
      bus.emit(Events.LoadGame, { slot: s });
      return;
    }
    // (the last frame drawn again first: a canvas that's been shown has nothing left in it to copy)
    engine.currentScene?.render(engine.renderer);
    const ok = SaveGame.saveTo(s, engine.domElement);
    audio.uiBeep(ok);
    showSlots('save', ok ? `SAVED TO SLOT ${s}` : "COULDN'T SAVE — THIS BROWSER IS BLOCKING STORAGE");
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
  input.inPlay = () => inLevel() && !paused;
  const setPaused = (on: boolean): void => {
    if (on === paused) return;
    paused = on;
    engine.paused = on;
    audio.setPaused(on);
    el.classList.toggle('on', on);
    el.classList.remove('settings', 'controls', 'slots');
    // (the testing range is nobody's run: nothing to save)
    el.classList.toggle('nosave', !SaveGame.playing);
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
    else if (a === 'save' || a === 'load') showSlots(a);
    else if (a === 'slotsback') showSlots(null);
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
  engine.onSceneEntered = () => audio.settleTrackMusic();
  engine.onLost = () => audio.setPaused(true);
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
      else if (e.code === 'Escape' && !e.repeat && el.classList.contains('slots')) showSlots(null);
      else if (e.code === 'Escape' && !e.repeat && performance.now() - pausedAt > 250) setPaused(false);
      else if (e.code === 'Enter' && !el.classList.contains('settings') && !el.classList.contains('slots')) act('resume');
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
        const card = (e.target as HTMLElement | null)?.closest?.('[data-slot]') as HTMLButtonElement | null;
        if (card) {
          if (!card.disabled) pickSlot(Number(card.dataset.slot));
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

void LevelAccess.restore();
engine.uiRoot = uiRoot;
engine.setScene(new MainMenuScene(ctx));
// The menu's song from the moment the page is up (or the first click, where the browser insists on one)
audio.prestartMenuMusic();
// The agents' model, Ravi's own and the photographs load behind the menu; a level asked for
// before they have arrived waits for them under its loading card (unless
// one of them just won't come)
engine.holdScenesUntil(
  Promise.race([
    Promise.all([
      HitmanVisual.load(`${import.meta.env.BASE_URL}models/hitman.glb`),
      RaviVisual.load(`${import.meta.env.BASE_URL}models/ravi.glb`),
      loadAK(),
      loadGunModels(),
      loadPictures(import.meta.env.BASE_URL)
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
