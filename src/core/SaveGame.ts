import type * as THREE from 'three';
import { Supplies } from './Supplies';
import { Vending } from './Vending';
import { LEVELS, type LevelId } from './EventBus';
import { Colognes } from '../entities/Colognes';

/**
 * The save slots: three of them, kept in this browser.
 *
 * A run belongs to a slot from the moment it's started (NEW GAME asks which),
 * and saves itself into it: on reaching a level, and at every checkpoint in
 * one. What's kept is exactly what dying puts back — the level, the
 * checkpoint, and the drinks and credits he had there, and the colognes he's
 * found — so a loaded game and
 * a retry can never disagree. The pause menu's SAVE GAME puts the same thing
 * in whichever slot is picked, and carries on in that one.
 *
 * A level started from the admin list belongs to no slot and saves nothing
 * unless it's asked to, so trying a level out never writes over a real run.
 */
export const SLOTS = 3;
const KEY = (slot: number): string => `ravi.save.${slot}`;
const VERSION = 1;
/** The game's been finished on this device: for good, whatever becomes of the slot it was finished in. */
const BEATEN = 'ravi.beaten';

export interface SaveData {
  v: number;
  level: LevelId;
  /** The checkpoint in it, as the level's restart takes it. */
  cp: number;
  deadbull: number;
  credits: number;
  frenzy: number;
  amped: number;
  /** The colognes found in this run (null: saved before a run kept its own). */
  colognes: string[] | null;
  /** Seconds played. */
  played: number;
  /** When it was saved (ms). */
  at: number;
  /** The game's been finished in this slot. */
  done: boolean;
  /** What he was looking at: a small JPEG. */
  thumb: string;
}

/** What a scene has that this reads: `savePoint` if its checkpoints aren't simply `checkpoint`. */
interface Host {
  savePoint?: number;
  checkpoint?: number;
  player?: { alive: boolean };
}

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);

export class SaveGame {
  /** The slot this run saves into (null: none, a level off the admin list). */
  static slot: number | null = null;
  private static level: LevelId | null = null;
  private static cp = 0;
  private static played = 0;
  /** Seconds until the picture's taken again (a level opens on black: the first one's no use). */
  private static thumbIn = -1;
  private static thumb = '';
  private static toast: HTMLElement | null = null;
  private static toastTimer = 0;

  // ------------------------------------------------------------ the slots

  static read(slot: number): SaveData | null {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY(slot)) ?? 'null') as Partial<SaveData> | null;
      if (!raw || !LEVELS.some((l) => l.id === raw.level)) return null;
      return {
        v: VERSION,
        level: raw.level as LevelId,
        cp: Math.floor(num(raw.cp)),
        deadbull: Math.floor(num(raw.deadbull, 2)),
        credits: Math.floor(num(raw.credits)),
        frenzy: Math.floor(num(raw.frenzy)),
        amped: Math.floor(num(raw.amped)),
        colognes: Array.isArray(raw.colognes) ? raw.colognes.filter((c) => typeof c === 'string') : null,
        played: num(raw.played),
        at: num(raw.at),
        done: raw.done === true,
        // (only ever a picture this made: it goes into the menu's markup)
        thumb: typeof raw.thumb === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(raw.thumb) ? raw.thumb : ''
      };
    } catch {
      return null;
    }
  }

  /** The slot saved most recently with a game still going in it: what CONTINUE picks up. */
  static latest(): number | null {
    let best: number | null = null;
    let at = -1;
    for (let s = 1; s <= SLOTS; s++) {
      const d = SaveGame.read(s);
      if (d && !d.done && d.at > at) {
        at = d.at;
        best = s;
      }
    }
    return best;
  }

  static erase(slot: number): void {
    try {
      localStorage.removeItem(KEY(slot));
    } catch {
      /* nothing kept: nothing to erase */
    }
    if (SaveGame.slot === slot) SaveGame.slot = null;
  }

  private static write(slot: number, done = false): boolean {
    if (!SaveGame.level) return false;
    const d: SaveData = {
      v: VERSION,
      level: SaveGame.level,
      cp: SaveGame.cp,
      deadbull: Supplies.kept,
      ...Vending.kept,
      colognes: [...Colognes.found()],
      played: Math.round(SaveGame.played),
      at: Date.now(),
      done,
      thumb: SaveGame.thumb
    };
    try {
      localStorage.setItem(KEY(slot), JSON.stringify(d));
      return true;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------- the run

  /** A new game: from nothing, his colognes too. (Slot null: played without being kept.) */
  static newGame(slot: number | null): void {
    // Games saved before a run kept its own colognes: what's been found up to now is theirs, before it goes
    const had = [...Colognes.found()];
    for (let s = 1; s <= SLOTS; s++) {
      const d = SaveGame.read(s);
      if (!d || d.colognes) continue;
      try {
        localStorage.setItem(KEY(s), JSON.stringify({ ...d, colognes: had }));
      } catch {
        /* no room: it goes on as it was */
      }
    }
    SaveGame.begin(slot);
    Colognes.restore([]);
  }

  /** A run started in a slot (whatever was in it goes), or a level off the level list (null). */
  static begin(slot: number | null): void {
    SaveGame.slot = slot;
    SaveGame.played = 0;
    SaveGame.thumb = '';
    SaveGame.level = null;
    Supplies.newRun();
    Vending.newRun();
  }

  /** A slot picked back up: what he was carrying goes back in his pockets. Null if there's nothing in it. */
  static resume(slot: number): SaveData | null {
    const d = SaveGame.read(slot);
    if (!d) return null;
    SaveGame.begin(slot);
    SaveGame.played = d.played;
    SaveGame.thumb = d.thumb;
    Supplies.restore(d.deadbull);
    Vending.restore(d);
    if (d.colognes) Colognes.restore(d.colognes);
    return d;
  }

  /** On to a level (or back into it at a checkpoint): saved there and then. */
  static enter(level: LevelId, cp: number): void {
    const fresh = level !== SaveGame.level || cp > SaveGame.cp;
    SaveGame.level = level;
    SaveGame.cp = cp;
    SaveGame.thumbIn = 6;
    if (SaveGame.slot !== null && SaveGame.write(SaveGame.slot) && fresh) SaveGame.saved();
  }

  /** Something that's his for good, wherever he dies next (a cologne): kept in the slot now, not at the next checkpoint. */
  static keep(): void {
    if (SaveGame.slot !== null) SaveGame.write(SaveGame.slot);
  }

  /** Back at the menu: the time played kept, and nothing more saved until a level's under way. */
  static leave(): void {
    if (SaveGame.slot !== null && SaveGame.level) SaveGame.write(SaveGame.slot);
    SaveGame.level = null;
  }

  private static won = false;

  /** The game's been played to its end here at least once (the testing range opens). */
  static get beaten(): boolean {
    if (SaveGame.won) return true;
    try {
      // (finished before this was kept: the slot it was finished in still says so)
      if (localStorage.getItem(BEATEN) !== null) SaveGame.won = true;
      else for (let s = 1; s <= SLOTS; s++) if (SaveGame.read(s)?.done) SaveGame.beat();
    } catch {
      /* blocked storage: only what's been finished this visit */
    }
    return SaveGame.won;
  }

  private static beat(): void {
    SaveGame.won = true;
    try {
      localStorage.setItem(BEATEN, '1');
    } catch {
      /* private window: for this visit only */
    }
  }

  /** The credits have rolled. */
  static finish(): void {
    SaveGame.beat();
    if (SaveGame.slot !== null) SaveGame.write(SaveGame.slot, true);
    SaveGame.level = null;
  }

  /** A level that can be saved is being played. */
  static get playing(): boolean {
    return SaveGame.level !== null;
  }

  /** SAVE GAME: this run into `slot`, and on in that slot from here. */
  static saveTo(slot: number, canvas: HTMLCanvasElement): boolean {
    if (!SaveGame.level) return false;
    SaveGame.snap(canvas);
    if (!SaveGame.write(slot)) return false;
    SaveGame.slot = slot;
    return true;
  }

  /** Every frame a level's running, straight after it's drawn (the picture's only there to copy until then). */
  static update(dt: number, scene: unknown, renderer: THREE.WebGLRenderer): void {
    if (!SaveGame.level) return;
    SaveGame.played += dt;
    const h = scene as Host;
    if (h.player && !h.player.alive) return;
    const cp = h.savePoint ?? h.checkpoint ?? 0;
    if (cp > SaveGame.cp) {
      SaveGame.cp = cp;
      SaveGame.snap(renderer.domElement);
      if (SaveGame.slot !== null && SaveGame.write(SaveGame.slot)) SaveGame.saved();
    }
    if (SaveGame.thumbIn > 0 && (SaveGame.thumbIn -= dt) <= 0) {
      SaveGame.snap(renderer.domElement);
      if (SaveGame.slot !== null) SaveGame.write(SaveGame.slot);
    }
  }

  private static snap(from: HTMLCanvasElement): void {
    try {
      const c = document.createElement('canvas');
      c.width = 192;
      c.height = 108;
      // (cropped to the shape of the card, whatever shape the window is)
      const k = Math.min(from.width / 16, from.height / 9);
      const w = k * 16;
      const h = k * 9;
      c.getContext('2d')!.drawImage(from, (from.width - w) / 2, (from.height - h) / 2, w, h, 0, 0, c.width, c.height);
      SaveGame.thumb = c.toDataURL('image/jpeg', 0.7);
    } catch {
      /* no picture: the card does without */
    }
  }

  /** The little GAME SAVED in the corner. */
  private static saved(): void {
    let el = SaveGame.toast;
    if (!el) {
      el = SaveGame.toast = document.createElement('div');
      el.className = 'save-toast';
      el.innerHTML = '<i></i>GAME SAVED';
      document.body.appendChild(el);
    }
    el.classList.add('on');
    window.clearTimeout(SaveGame.toastTimer);
    SaveGame.toastTimer = window.setTimeout(() => el.classList.remove('on'), 2200);
  }

  // ------------------------------------------------------------ the cards

  /** A slot as a card, for the menu and the pause menu: the picture, the level, when, and how long. */
  static card(slot: number): string {
    const d = SaveGame.read(slot);
    if (!d) return `<span class="sv-pic"></span><span class="sv-txt"><b>SLOT ${slot}</b><em>EMPTY</em></span>`;
    const l = LEVELS.find((x) => x.id === d.level)!;
    const m = Math.floor(d.played / 60);
    const time = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
    const when = new Date(d.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `<span class="sv-pic"${d.thumb ? ` style="background-image:url(${d.thumb})"` : ''}></span>
      <span class="sv-txt"><b>SLOT ${slot}</b><em>${d.done ? 'FINISHED' : `LEVEL ${l.n} — ${l.name}`}</em>
      <small>${d.cp > 0 && !d.done ? 'CHECKPOINT · ' : ''}${when} · ${time} PLAYED</small></span>`;
  }
}
