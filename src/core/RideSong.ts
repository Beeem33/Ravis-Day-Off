/**
 * The song for the ride to Calamity Company (the user's own: "Big Beat Loop"
 * by sergequadrado): in as the van pulls away from the airport (RunwayScene),
 * round and round, out at the gate (HQScene). It's eight bars at 113 beats a
 * minute, cut a hair before the first beat; the loop's exactly those eight.
 */
export const RIDE_SONG = 'audio/big-beat-loop.mp3';
export const RIDE_LEVEL = 0.6;
export const RIDE_LOOP: [start: number, end: number] = [0.0185, 0.0185 + (8 * 4 * 60) / 113];
/** Two bars of it: how long the van's pulling away for, so the cut to the highway falls on the beat. */
export const RIDE_TWO_BARS = (2 * 4 * 60) / 113;
