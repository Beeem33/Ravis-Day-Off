/**
 * ReloadSounds — what a gun being worked sounds like, beat by beat.
 *
 * The recordings (public/audio/fx) are the user's own three: a pistol and an
 * M4 being reloaded and a pistol's slide being racked, cut into their
 * separate knocks. Each cut starts on the sound itself, and each is asked for
 * on the beat of the animation it belongs to, so the magazine clicks as it
 * seats and the bolt cracks as it lands.
 */
export const RELOAD_SOUNDS = [
  'pistol-mag-out', 'pistol-mag-touch', 'pistol-mag-in', 'pistol-slide-back', 'pistol-slide-forward',
  'rifle-mag-out', 'rifle-mag-touch', 'rifle-mag-in', 'rifle-bolt-back', 'rifle-bolt-forward',
  'uzi-bolt-back', 'uzi-bolt-forward', 'shell-in'
] as const;
export type ReloadSound = (typeof RELOAD_SOUNDS)[number];

interface Hears {
  reloadSound(name: ReloadSound, level?: number, from?: number): void;
}

const PISTOL: Record<string, ReloadSound> = {
  magOut: 'pistol-mag-out',
  magTouch: 'pistol-mag-touch',
  magIn: 'pistol-mag-in',
  slideBack: 'pistol-slide-back',
  rack: 'pistol-slide-forward'
};
/** ('rock' is the magazine starting up into the well, not the latch: its recording clicks twice, the second time on the latch.) */
const RIFLE: Record<string, ReloadSound> = {
  strike: 'rifle-mag-out',
  hook: 'rifle-mag-touch',
  rock: 'rifle-mag-in',
  rackBack: 'rifle-bolt-back',
  rack: 'rifle-bolt-forward'
};

/** One of WeaponViewmodel's reload events, heard. */
export function pistolReloadSound(audio: Hears, event: string): void {
  if (PISTOL[event]) audio.reloadSound(PISTOL[event]);
}

/** One of RifleViewmodel's. */
export function rifleReloadSound(audio: Hears, event: string): void {
  if (RIFLE[event]) audio.reloadSound(RIFLE[event]);
}

/** Somebody else's gun, a few metres off: the same, not as loud. */
export function gunmanReloadSound(audio: Hears, event: 'magOut' | 'magIn' | 'slideBack' | 'slideHome', gun: 'rifle' | 'pistol'): void {
  const level = 0.65;
  if (gun === 'pistol') audio.reloadSound(event === 'magOut' ? 'pistol-mag-out' : event === 'magIn' ? 'pistol-mag-in' : event === 'slideBack' ? 'pistol-slide-back' : 'pistol-slide-forward', level);
  else if (event === 'magOut') audio.reloadSound('rifle-mag-out', level);
  // (his magazine goes in, and his bolt back, in one quick move: from just before the knock)
  else if (event === 'magIn') audio.reloadSound('rifle-mag-in', level, 0.06);
  else if (event === 'slideBack') audio.reloadSound('rifle-bolt-back', level, 0.08);
  else audio.reloadSound('rifle-bolt-forward', level);
}

/** The Uzis' whole reload, on their viewmodel's beats: the empties out, the fresh pair slammed home, each bolt back and let go. */
export function uziReloadSounds(
  audio: Hears,
  later: (seconds: number, then: () => void) => void,
  R: number,
  B: { drop: number; slam: number; hookR: number; rackR: number; hookL: number; rackL: number }
): void {
  later(R * B.drop, () => audio.reloadSound('pistol-mag-out'));
  later(R * B.slam, () => audio.reloadSound('pistol-mag-in'));
  later(R * (B.slam + 0.025), () => audio.reloadSound('pistol-mag-in', 0.75));
  later(R * (B.hookR + 0.02), () => audio.reloadSound('uzi-bolt-back'));
  later(R * B.rackR, () => audio.reloadSound('uzi-bolt-forward'));
  later(R * (B.hookL + 0.02), () => audio.reloadSound('uzi-bolt-back'));
  later(R * B.rackL, () => audio.reloadSound('uzi-bolt-forward'));
}

/** A gun racked, back and forward (a cutscene's: nobody's reloading). */
export function rackSound(audio: Hears, gun: 'rifle' | 'pistol', level = 1): void {
  if (gun === 'pistol') {
    audio.reloadSound('pistol-slide-back', level);
    setTimeout(() => audio.reloadSound('pistol-slide-forward', level), 170);
  } else {
    audio.reloadSound('rifle-bolt-back', level, 0.06);
    setTimeout(() => audio.reloadSound('rifle-bolt-forward', level), 170);
  }
}
