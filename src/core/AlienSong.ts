import type { AudioManager } from './AudioManager';

/**
 * What plays out on the alien planet: "Dark" by leberch, across the canyon
 * (Level 16) and up the sinkhole. Not in the cave, which keeps the score it
 * came with, nor in the big one's fight, which has its own.
 */
const SONG = 'audio/leberch-dark.mp3';
/** (forty-eight whole bars at 87 to the minute, between two places the chords are the same: clear of the fade at its end) */
const LOOP = [16.74, 149.154] as const;
/** Low: under the wind and whatever's out there, not over it. (It's a loud recording: this is quieter than what was here before it.) */
const LEVEL = 0.15;

export const AlienSong = {
  start(audio: AudioManager, fadeIn: number): void {
    audio.startTrackMusic(SONG, ...LOOP, LEVEL, fadeIn);
  }
};
