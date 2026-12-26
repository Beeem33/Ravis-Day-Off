import type { AudioManager } from './AudioManager';

/**
 * The invasion's music: "Cinematic Tension" by sub_clair. One playing of it
 * runs from his walk back across the call floor (ReturnScene) through the
 * gallery (BalconyScene) and the wrecked hallways (OfficeLevelScene), from
 * level to level without a break. While he's being shown a move — the Deadbull
 * on the floor, the drop kick — it goes round 1:40 to 2:00, and then on.
 */
const SONG = 'audio/cinematic-tension.mp3';
// (whole bars: two minutes forty-two between them)
const LOOP = [43.918, 205.9] as const;

export const InvasionSong = {
  start(audio: AudioManager): void {
    audio.startTrackMusic(SONG, LOOP[0], LOOP[1], 0.5, 1.5);
  },
  /** He's being shown something: 1:40 to 2:00, round and round. */
  hold(audio: AudioManager): void {
    audio.holdTrackMusic(100, 120, 100.8214); // (round to the same place in the bar as 2:00)
  },
  /** He's done it. */
  go(audio: AudioManager): void {
    audio.unholdTrackMusic();
  }
};
