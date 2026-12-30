import type { AudioManager } from './AudioManager';

/**
 * The top floor's music: "Run" by Riyhsal (CC BY 4.0), from half a minute in.
 * The build to its drop is the end of the building being shot out from under
 * him; the drop's the moment he can run.
 *
 * It's 140 to the minute. The file starts at 29.623 s of the song; the quiet
 * half of it's left out, from the last beat of one sixteen bars to the same
 * beat before it all comes in again; and it goes round from the end of that
 * to the last beat before the drop. (All of it in seconds into the file, what's left out not counted.)
 */
const URL = 'audio/riyhsal-run.mp3';
const CUT = [31.935, 59.3636] as const;
const LOOP = [4.5065, 59.3636] as const;
const LEVEL = 0.6;
/** Half a minute into the song itself. */
export const RUN_FROM = 0.377;
/** Where it drops. */
export const RUN_DROP = 4.937;

export const RunSong = {
  /** Fetched, and ready to come in on its cue. */
  ready(audio: AudioManager): void {
    audio.cutTrack(URL, ...CUT);
    audio.readyTrackMusic(URL, ...LOOP);
  },
  /** On, with the drop `lead` seconds from now. */
  start(audio: AudioManager, lead: number): void {
    audio.cutTrack(URL, ...CUT);
    audio.startTrackMusic(URL, ...LOOP, LEVEL, 0.05, Math.max(0, RUN_DROP - lead), true);
  }
};
