import type { AudioManager } from './AudioManager';

/**
 * The invasion's music: "Cinematic Tension" by sub_clair. One playing of it
 * runs from his walk back across the call floor (ReturnScene) through the
 * gallery (BalconyScene) and the wrecked hallways (OfficeLevelScene), from
 * level to level. It stops dead for the tank and the explosion, and comes back
 * with the Deadbull. While he's being shown a move — the Deadbull on the floor,
 * the drop kick — and all through those hallways it goes round 1:46 to 2:00.
 */
const SONG = 'audio/cinematic-tension.mp3';
// (whole bars: two minutes forty-two between them)
const LOOP = [43.918, 205.9] as const;
/** Under everything else that's going on, not over it. */
const LEVEL = 0.28;

export const InvasionSong = {
  start(audio: AudioManager): void {
    audio.startTrackMusic(SONG, LOOP[0], LOOP[1], LEVEL, 1.5);
  },
  /** 1:46 to 2:00, round and round, till go(): from wherever the song is, or out of silence. */
  hold(audio: AudioManager): void {
    audio.startTrackMusic(SONG, LOOP[0], LOOP[1], LEVEL, 0.5); // (nothing if it's already going)
    audio.holdTrackMusic(105.5, 120.02, 105.77); // (nineteen beats of 0.75 s: it comes round on the beat)
  },
  /** No music for this. */
  quiet(audio: AudioManager, fade = 1): void {
    audio.stopTrackMusic(fade);
  },
  /** He's done it. */
  go(audio: AudioManager): void {
    audio.unholdTrackMusic();
  }
};
