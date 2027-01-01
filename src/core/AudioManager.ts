/**
 * AudioManager — Web Audio SFX + music, most of it synthesized at runtime
 * (glass, footsteps, the guard's muffled lo-fi mix, the General and his flying
 * cars, the boss music). Ravi's guns, the pump, the can, the computers' mouse,
 * Level 18's hum and the songs are recordings (public/audio).
 */

// ------------------------------------------------- Level 8: shared curves

/**
 * A finite number or the fallback. The car park's sounds are called with
 * distances and durations worked out each frame, and an AudioParam handed a
 * NaN throws — one bad vector would take the whole frame down with it.
 */
function fin(x: number, fallback: number): number {
  return Number.isFinite(x) ? x : fallback;
}

let softClipCache: Float32Array<ArrayBuffer> | null = null;

/**
 * The lot bus's safety net. Car crashes, stomps and the roar stack on top of
 * each other in a way nothing indoors ever did — two wrecks landing inside a
 * second of a stomp — and summed raw they'd hard-clip the output into a
 * crackle. This is a straight line up to 0.75, then a tanh shoulder that
 * rolls into a ceiling of 1.0 without a kink, so a single sound goes through
 * untouched and only the pile-ups get squashed (which, on a pile-up, just
 * sounds like more weight). The bus feeds it at half gain, so the curve's
 * [-1, 1] input stands for ±2 of signal.
 */
function softClipCurve(): Float32Array<ArrayBuffer> {
  if (softClipCache) return softClipCache;
  const n = 4096;
  const c = new Float32Array(n);
  const K = 0.75;
  for (let i = 0; i < n; i++) {
    const s = ((i / (n - 1)) * 2 - 1) * 2;
    const m = Math.abs(s);
    const y = m <= K ? m : K + (1 - K) * Math.tanh((m - K) / (1 - K));
    c[i] = s < 0 ? -y : y;
  }
  softClipCache = c;
  return c;
}

const driveCache = new Map<number, Float32Array<ArrayBuffer>>();

/**
 * tanh saturation, normalised so full scale in is full scale out. Grit: a
 * throat pushed past what it can do, an engine note with the edges blown off
 * it, a crumple of steel that crackles rather than hisses. Note that it is
 * also gain — the slope at zero is k / tanh(k) — so whatever follows it is
 * turned down to suit.
 */
function driveCurve(k: number): Float32Array<ArrayBuffer> {
  const hit = driveCache.get(k);
  if (hit) return hit;
  const n = 2048;
  const c = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(k * ((i / (n - 1)) * 2 - 1)) / norm;
  driveCache.set(k, c);
  return c;
}

/**
 * `n` random values in [lo, hi] for setValueCurveAtTime: a pitch that won't
 * sit still, a grind that bites and skips. `smooth` (0..1) carries each value
 * part-way into the next, so 0 is jumpy and 0.6 wanders.
 */
function wander(n: number, lo: number, hi: number, smooth = 0): Float32Array<ArrayBuffer> {
  const c = new Float32Array(Math.max(2, Math.floor(n)));
  let v = lo + Math.random() * (hi - lo);
  for (let i = 0; i < c.length; i++) {
    v = v * smooth + (lo + Math.random() * (hi - lo)) * (1 - smooth);
    c[i] = v;
  }
  return c;
}

/** MIDI note number to Hz. The boss score below is written in note numbers. */
const midi = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Plate modes for a car panel, as [ratio to the lowest, level]. Flat steel
 * doesn't ring in harmonics the way a string does; its modes sit at awkward,
 * crowded ratios, and that inharmonicity is most of what makes a clang read
 * as metal rather than as a xylophone.
 */
const PANEL_MODES: readonly (readonly [number, number])[] = [
  [1, 1], [1.58, 0.75], [2.24, 0.6], [2.92, 0.45], [3.73, 0.32], [4.87, 0.22], [6.27, 0.14]
];
/** A steel fire door: a thicker, stiffer slab, its low modes packed closer together. */
const DOOR_MODES: readonly (readonly [number, number])[] = [
  [1, 1], [1.41, 0.72], [1.93, 0.6], [2.47, 0.5], [3.19, 0.36], [4.05, 0.25], [5.33, 0.15]
];
/** A tam-tam, struck at the top of every eight bars of the boss music. */
const GONG_MODES: readonly (readonly [number, number])[] = [
  [1, 1], [1.47, 0.8], [2.09, 0.7], [2.56, 0.55], [3.23, 0.45], [4.12, 0.32], [5.31, 0.2], [6.9, 0.12]
];

// ---------------------------------------------------- Level 8: the score

/**
 * The General's music. D minor at 126: war drums (a big odaiko, a mid drum
 * on the backbeat, the little shime ticking), a galloping bass ostinato, and
 * brass stabbed on the chords. Sixteen bars: A is the groove; B turns the
 * chords over faster and brings a horn theme in over the top.
 */
const BOSS_BPM = 126;
/** One sixteenth, seconds. */
const BOSS_STEP = 60 / BOSS_BPM / 4;
/** Where the whole score sits in the music bus: under the rifle, over the engines. */
const BOSS_LEVEL = 0.5;
/** Each chord: the bass root, and the brass voicing (root, fifth, octave, third — open, so it's wide rather than muddy). */
const BOSS_CHORDS = {
  Dm: { root: 38, brass: [50, 57, 62, 65] },
  Bb: { root: 34, brass: [46, 53, 58, 62] },
  C: { root: 36, brass: [48, 55, 60, 64] },
  Gm: { root: 31, brass: [43, 50, 55, 58] },
  A: { root: 33, brass: [45, 52, 57, 61] }
} as const;
/** Bar by bar. The A major at the end of each half is the harmonic minor's V: it pulls back to Dm every time. */
const BOSS_PROG: readonly (keyof typeof BOSS_CHORDS)[] = [
  'Dm', 'Dm', 'Bb', 'C', 'Dm', 'Dm', 'Gm', 'A',
  'Dm', 'Bb', 'Gm', 'A', 'Dm', 'Bb', 'C', 'A'
];
/** The gallop: an eighth and two sixteenths, over and over, kicking up the octave on the last beat. Semitones above the root. */
const BOSS_BASS: readonly (number | null)[] = [0, null, 0, 0, 0, null, 0, 0, 0, null, 0, 0, 12, null, 12, 7];
/** The odaiko's sixteenths and how hard each lands: BOOM . . BOOM . . . . BOOM . BOOM. */
const BOSS_BIG: Readonly<Partial<Record<number, number>>> = { 0: 1, 3: 0.7, 8: 0.9, 10: 0.72 };
type Stab = readonly [step: number, seconds: number, vel: number];
const BOSS_STABS_A0: readonly Stab[] = [[0, 0.32, 1], [7, 0.1, 0.7], [10, 0.24, 0.85]];
const BOSS_STABS_A1: readonly Stab[] = [[0, 0.12, 0.8], [3, 0.12, 0.75], [6, 0.12, 0.8], [8, 0.62, 1]];
/** In B the brass gets out of the horn's way: one hit a bar, then a climbing turnaround on the last. */
const BOSS_STABS_B: readonly Stab[] = [[0, 0.4, 0.9]];
const BOSS_STABS_TURN: readonly Stab[] = [[0, 0.4, 0.9], [8, 0.1, 0.75], [10, 0.1, 0.85], [12, 0.1, 0.95], [14, 0.22, 1.05]];
type HornNote = readonly [step: number, note: number, steps: number];
/** The theme, one row per bar of B. Chord tones on the strong beats, so it can't fight the stabs. */
const BOSS_HORN: readonly (readonly HornNote[])[] = [
  [[0, 62, 6], [6, 57, 2], [8, 62, 4], [12, 65, 4]], // Dm
  [[0, 62, 8], [8, 60, 4], [12, 58, 4]], //             Bb
  [[0, 62, 6], [6, 58, 2], [8, 55, 8]], //              Gm
  [[0, 57, 6], [6, 61, 2], [8, 64, 8]], //              A
  [[0, 65, 6], [6, 64, 2], [8, 62, 4], [12, 69, 4]], // Dm
  [[0, 65, 8], [8, 62, 8]], //                          Bb
  [[0, 64, 6], [6, 67, 2], [8, 64, 4], [12, 60, 4]], // C
  [[0, 61, 8], [8, 57, 8]] //                           A
];

/** A voice playing from a sample file: see AudioManager.voiceLoop. */
export interface VoicePlayer {
  set(gain: number, pan?: number, lowpass?: number): void;
  level(): number;
  time(): number;
  pause(): void;
  resume(): void;
  stop(): void;
}

/**
 * How loud each recording is played (they're all cut to the same peak): a
 * little over the synthesised sound it took over from, in the same order.
 */
const AK_LEVEL = 1;
const AK_FAR_LEVEL = 0.52;
const PISTOL_LEVEL = 0.36;
const PISTOL_FAR_LEVEL = 0.21;
const SHOTGUN_LEVEL = 0.58;
const SHOTGUN_V2_LEVEL = 0.86;
/** Played this much slower than it was recorded: a bigger bore. */
const SHOTGUN_RATE = 0.76;
const PUMP_LEVEL = 0.4;
/** The reload sounds (cut to sit right against each other already: the bolt's the loudest, a magazine finding the well the quietest). */
const RELOAD_LEVEL = 0.65;
const CAN_LEVEL = 0.3;
const CLICK_LEVEL = 0.18;

/** His breath in the helmet: there to be heard when nothing else is, never over anything. */
const BREATH_LEVEL = 0.3;

export interface HelmetBreath {
  update(dt: number, effort: number, breathing?: boolean): void;
  readonly mist: number;
  stop(): void;
}

/** A song that's on: its players, and where it goes round. */
interface Track {
  url: string;
  out: GainNode;
  buf: AudioBuffer | null;
  src: AudioBufferSourceNode | null;
  gain: GainNode | null;
  loopStart: number;
  loopEnd: number;
  /** Kept to one stretch of itself (holdTrackMusic). */
  hold: { from: number; to: number; back: number } | null;
  holding: { src: AudioBufferSourceNode; gain: GainNode; at: number } | null;
  /** Where in the song it was set going from, and when (the audio clock). */
  from: { at: number; when: number } | null;
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noiseBuffer!: AudioBuffer;

  masterVolume = 0.8;
  sfxVolume = 0.9;
  musicVolume = 0.8;

  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicTeardown: (() => void) | null = null;

  /** Must be called from a user gesture before any sound plays. */
  /**
   * ?mute keeps everything off the speakers. In a dev build it sticks: once a
   * browser has loaded the game with ?mute it stays muted on every reload,
   * whatever the URL, until it loads with ?unmute. Published builds only ever
   * look at the URL.
   */
  static muted(): boolean {
    const q = new URLSearchParams(location.search);
    if (!import.meta.env.DEV) return q.has('mute');
    try {
      if (q.has('unmute')) localStorage.removeItem('ravi.devMute');
      else if (q.has('mute')) localStorage.setItem('ravi.devMute', '1');
      return localStorage.getItem('ravi.devMute') === '1';
    } catch {
      return q.has('mute');
    }
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.loadRecordings();
      return;
    }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.masterVolume;
    // Dev convenience (?mute): everything runs, nothing reaches the speakers
    // (through a gain of nothing, not left off: unconnected, a song's element never moves on)
    const out = this.ctx.createGain();
    out.gain.value = AudioManager.muted() ? 0 : 1;
    this.master.connect(out).connect(this.ctx.destination);

    this.sfxBus = this.sfxOut = this.ctx.createGain();
    this.sfxOut.gain.value = this.sfxVolume;
    this.sfxOut.connect(this.master);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.musicVolume;
    this.musicBus.connect(this.master);

    // 2 seconds of white noise reused by every noise-based effect.
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.loadRecordings();
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  setMasterVolume(v: number): void {
    this.masterVolume = v;
    if (this.ctx) this.master.gain.value = v;
  }
  setSfxVolume(v: number): void {
    this.sfxVolume = v;
    if (this.ctx && !this.hushed) this.sfxOut.gain.value = v;
  }

  /**
   * Out where there's next to no air: a gun's heard through the helmet and up
   * his arms, the crack of it gone, the thump left. Off, the guns go straight
   * to the effects as they always have.
   */
  private spaceGuns: BiquadFilterNode | null = null;
  helmetGuns(on: boolean): void {
    const ctx = this.ctx;
    if (!on || !ctx) {
      // (what's still ringing out finishes as it was)
      this.spaceGuns = null;
      return;
    }
    if (this.spaceGuns) return;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 1400;
    low.Q.value = 0.5;
    const body = ctx.createBiquadFilter();
    body.type = 'lowshelf';
    body.frequency.value = 170;
    body.gain.value = 1.5;
    const g = ctx.createGain();
    g.gain.value = 0.8;
    low.connect(body).connect(g).connect(this.sfxBus);
    this.spaceGuns = low;
  }
  private static readonly GUNS = new Set(['pistol', 'ak', 'shotgun', 'others']);

  /** Carpet, ceiling tiles and low rooms: his shotgun's a bang and that's all, without the long ring-out it was recorded with. */
  deadRoom = false;

  private hushed = false;

  /** Every sound but the music faded out (Ravi's death), or back up to its level. */
  hushSfx(on: boolean, seconds = 0.4): void {
    if (!this.ctx || on === this.hushed) return;
    this.hushed = on;
    const g = this.sfxOut.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(on ? 0 : this.sfxVolume, now + Math.max(0.02, seconds));
  }
  /** The effects' volume. Everything plays into `sfxBus`, which is this but for while a cutscene's being skipped. */
  private sfxOut!: GainNode;
  private skipBus: GainNode | null = null;

  /**
   * A cutscene being skipped: silence, and everything it sets off from here
   * into a bus of its own. A whole scene's bangs land in the same second or
   * two, and none of them should be heard; but an engine or an alarm it
   * starts up has to be there after it.
   */
  beginSkip(seconds: number): void {
    if (!this.ctx || this.skipBus) return;
    const now = this.ctx.currentTime;
    const g = this.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + seconds);
    this.skipBus = this.ctx.createGain();
    this.skipBus.gain.value = 0;
    this.skipBus.connect(this.sfxOut);
    this.sfxBus = this.skipBus;
  }

  /** Out the other side: sound again, and what the skipped part left running up under it once its one-offs have died away. */
  endSkip(): void {
    if (!this.ctx || !this.skipBus) return;
    const now = this.ctx.currentTime;
    const g = this.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0, now);
    g.linearRampToValueAtTime(this.masterVolume, now + 0.5);
    const s = this.skipBus.gain;
    s.setValueAtTime(0, now + 1.2);
    s.linearRampToValueAtTime(1, now + 3);
    this.sfxBus = this.sfxOut;
    this.skipBus = null;
  }

  setMusicVolume(v: number): void {
    this.musicVolume = v;
    if (this.ctx) this.musicBus.gain.value = v;
  }

  // ---------------------------------------------------------------- samples

  /** Decoded sample files, by URL: each fetched and decoded once. */
  private samples = new Map<string, Promise<AudioBuffer | null>>();

  private sample(url: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    let p = this.samples.get(url);
    if (!p) {
      p = fetch(`${import.meta.env.BASE_URL}${url}`)
        .then((r) => r.arrayBuffer())
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null);
      this.samples.set(url, p);
    }
    return p;
  }

  // ------------------------------------------------------------- recordings

  /**
   * The recorded one-shots (public/audio/fx): the guns, the pump, the can,
   * the mouse. Each file starts on the sound itself, so it lands on the frame
   * it's asked for, and they're all fetched the moment sound is unlocked, so
   * the first shot of a level isn't late. Until one has arrived `rec` says no
   * and the synthesised sound it replaces is played instead.
   */
  private static readonly RECORDINGS = [
    'ak-player', 'ak-1', 'ak-2', 'ak-3', 'ak-4', 'ak-5', 'ak-6', 'shotgun',
    'pistol-1', 'pistol-2', 'pistol-3', 'pistol-4', 'pistol-5', 'pistol-6', 'pistol-7', 'pistol-8', 'pistol-9', 'pistol-10',
    'pump-back', 'pump-forward', 'pump-back-slow', 'pump-forward-slow', 'can-open', 'mouse-click',
    'alien-hound.mp3', 'cave-spider.mp3', ...RELOAD_SOUNDS
  ];
  private recordings = new Map<string, AudioBuffer>();

  private loadRecordings(): void {
    for (const file of AudioManager.RECORDINGS) {
      const name = file.replace('.mp3', '');
      if (this.recordings.has(name)) continue;
      const url = `audio/fx/${file === name ? `${name}.wav` : file}`;
      void this.sample(url).then((buf) => {
        if (buf) this.recordings.set(name, buf);
        else this.samples.delete(url); // (it didn't come: ask again next time)
      });
    }
  }

  /** What's sounding now, by group: a gun talks over its own last shot. */
  private recVoices = new Map<string, { src: AudioBufferSourceNode; g: GainNode; level: number; /** When it's cut short (ctx time). */ ends: number }[]>();

  /**
   * Play a recording now; false if it isn't loaded yet. `group` is whose
   * voice it is: past `voices` of them at once the oldest is faded out
   * quickly under the new one, so a gun firing faster than its recording
   * rings out sounds like one gun firing, not a pile of echoes.
   */
  private rec(name: string, gain: number, o: { rate?: number; lowpass?: number; /** Lift under 150 Hz, dB. */ bass?: number; group?: string; voices?: number; cut?: number; length?: number; /** Seconds into it to start. */ from?: number; /** How much of it goes to the echo. */ echo?: number } = {}): boolean {
    const ctx = this.ctx;
    const buf = this.recordings.get(name);
    if (!ctx || !buf) return false;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    let tail: AudioNode = src;
    if (o.lowpass && o.lowpass < 18000) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      f.Q.value = 0.5;
      src.connect(f);
      tail = f;
    }
    if (o.bass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowshelf';
      f.frequency.value = 150;
      f.gain.value = o.bass;
      tail.connect(f);
      tail = f;
    }
    tail.connect(g).connect(this.spaceGuns && o.group && AudioManager.GUNS.has(o.group) ? this.spaceGuns : this.sfxBus);
    if (o.echo) {
      const send = ctx.createGain();
      send.gain.value = o.echo;
      g.connect(send).connect(this.echoBus(ctx));
    }
    src.start(t, o.from ?? 0);
    if (o.length) {
      g.gain.setTargetAtTime(0, t + o.length * 0.5, o.length * 0.12);
      src.stop(t + o.length * 1.2);
    }
    if (o.group) {
      const live = this.recVoices.get(o.group) ?? [];
      this.recVoices.set(o.group, live);
      const cut = o.cut ?? 0.03;
      while (live.length >= (o.voices ?? 1)) {
        const old = live.shift()!;
        old.g.gain.cancelScheduledValues(t);
        old.g.gain.setTargetAtTime(0, t, cut);
        old.src.stop(t + cut * 7);
      }
      const v = { src, g, level: gain, ends: o.length ? t + o.length * 0.5 : Infinity };
      live.push(v);
      src.onended = () => {
        const i = live.indexOf(v);
        if (i >= 0) live.splice(i, 1);
        g.disconnect();
      };
    } else src.onended = () => g.disconnect();
    return true;
  }

  /** Bring a group's own ring-out down to `k` of itself, so what comes next is heard over it. */
  private duck(group: string, k: number): void {
    const t = this.ctx?.currentTime ?? 0;
    for (const v of this.recVoices.get(group) ?? []) if (t < v.ends) v.g.gain.setTargetAtTime(v.level * k, t, 0.02);
  }

  private lastCut = '';
  /** One of `n` cuts of the same gun, never the same one twice running. */
  private cutOf(name: string, n: number): string {
    let pick = '';
    do pick = `${name}-${1 + Math.floor(Math.random() * n)}`;
    while (pick === this.lastCut);
    this.lastCut = pick;
    return pick;
  }

  /**
   * A recorded room tone going round under everything, on the effects bus
   * (so it goes quiet with the rest when he dies), until stop(). The file has
   * a little of its own other end on each side of the `length` seconds that
   * loop, so wherever a decoder starts it, it goes round without a seam.
   */
  toneLoop(url: string, length: number, level: number, fadeIn = 2): { set(k: number): void; stop(fade?: number): void } {
    const ctx = this.ctx;
    if (!ctx) return { set: () => {}, stop: () => {} };
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.connect(this.sfxBus);
    let src: AudioBufferSourceNode | null = null;
    let stopped = false;
    let k = 1;
    void this.sample(url).then((buf) => {
      if (!buf) {
        this.samples.delete(url);
        return;
      }
      if (stopped) return;
      src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0.25;
      src.loopEnd = 0.25 + length;
      src.connect(out);
      src.start(0, 0.25);
      out.gain.setTargetAtTime(level * k, ctx.currentTime, fadeIn / 3);
    });
    return {
      set: (v: number) => {
        k = Math.max(0, fin(v, 1));
        if (src && !stopped) out.gain.setTargetAtTime(level * k, ctx.currentTime, 0.4);
      },
      stop: (fade = 0.6) => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setTargetAtTime(0, now, fade / 4);
        src?.stop(now + fade * 2);
        window.setTimeout(() => out.disconnect(), fade * 2000 + 200);
      }
    };
  }

  /**
   * Ravi breathing in his helmet, for as long as it's on: one recorded breath
   * (freesound.org 141461, "breathe2.wav", REC242, CC BY 3.0, credited in the
   * menu), slowed a little and cut into the breath in and the breath out, so
   * that each is a different length and there's a different wait after it: no
   * two the same. `effort` 0 is him walking about, 1 him fighting for his
   * life: quicker, shallower, closer together and a touch louder.
   */
  helmetBreath(): HelmetBreath {
    let effort = 0;
    let wait = 0.6;
    let next: 'in' | 'out' = 'in';
    let level = 0;
    let phase: 'in' | 'out' | null = null;
    let at = 0;
    let len = 1;
    let out: GainNode | null = null;
    let on = true;
    let buf: AudioBuffer | null = null;
    const url = 'audio/helmet-breath.mp3';
    const load = (): void => void this.sample(url).then((b) => (b ? (buf = b) : this.samples.delete(url)));
    load();
    const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
    /** One cut of it, from `a` to `b` seconds in, faded at both ends; how long it lasts. */
    const cut = (a: number, b: number, rate: number, gain: number, low: number, dest: AudioNode): number => {
      const ctx = this.ctx!;
      const t = ctx.currentTime + 0.01;
      const d = (b - a) / rate;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = low;
      f.Q.value = 0.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + d * 0.12);
      g.gain.setValueAtTime(gain, t + d * 0.7);
      g.gain.linearRampToValueAtTime(0, t + d);
      src.connect(f).connect(g).connect(dest);
      src.start(t, a, b - a + 0.05);
      src.onended = () => g.disconnect();
      return d;
    };
    return {
      /** Every frame. `breathing` false (dead, screaming): quiet, until it's true again. */
      update: (dt: number, want: number, breathing = true): void => {
        // (his breath comes quicker soon after it starts, and takes a good while to settle)
        effort += (Math.min(1, Math.max(0, want)) - effort) * (1 - Math.exp(-dt / (want > effort ? 1.6 : 6)));
        at += dt;
        const ctx = this.ctx;
        if (breathing !== on) {
          on = breathing;
          if (ctx && out) out.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, on ? 0.3 : 0.06);
          wait = Math.max(wait, 0.4);
        }
        // What the glass sees of it: the breath out
        const u = phase === 'out' ? Math.min(1, at / len) : 1;
        level += ((phase === 'out' && u < 1 ? Math.sin(Math.min(1, u * 1.5) * Math.PI * 0.5) : 0) - level) * Math.min(1, dt * (phase === 'out' && u < 1 ? 5 : 0.9 + effort));
        wait -= dt;
        if (wait > 0 || !on || !ctx || !buf) return;
        if (!out) {
          // Close, inside a small hard shell: a little boxy, nothing sharp in it
          out = ctx.createGain();
          const box = ctx.createBiquadFilter();
          box.type = 'peaking';
          box.frequency.value = 620;
          box.Q.value = 0.9;
          box.gain.value = 4;
          out.connect(box).connect(this.sfxBus);
        }
        const e = effort;
        const loud = BREATH_LEVEL * (1 + 0.35 * e) * rnd(0.82, 1.12);
        phase = next;
        at = 0;
        if (next === 'in') {
          len = cut(0.03, 0.88, rnd(0.76, 0.9) + 0.3 * e, loud, 3400, out);
          wait = len * 0.94 + rnd(0.08, 0.4) * (1 - 0.85 * e);
          next = 'out';
        } else {
          // (the recording's own breath out is barely there: brought up, with the deeper half of the other under it)
          const r = rnd(0.72, 0.86) + 0.28 * e;
          len = cut(0.86, 1.76, r, loud * 3.4, 2200, out);
          cut(0.05, 0.8, r * rnd(0.8, 0.9), loud * 0.55, 850, out);
          wait = len * 0.95 + rnd(0.5, 1.7) * (1 - e) + rnd(0.03, 0.18);
          // Now and then, at rest, a longer one
          if (e < 0.25 && Math.random() < 0.15) wait += rnd(0.5, 1.2);
          next = 'in';
        }
      },
      /** How much of his breath is on the glass, 0..1. */
      get mist() {
        return level;
      },
      stop: (): void => {
        on = false;
        const o = out;
        out = null;
        buf = null;
        if (!o || !this.ctx) return;
        o.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
        window.setTimeout(() => o.disconnect(), 600);
      }
    };
  }

  /**
   * A sample file looping on the effects bus until stop(): each call its own
   * voice, starting somewhere random in the clip and pitched a shade up or
   * down, so a pile of them together is a racket rather than one sound
   * played loud. If the file is still loading, the voice starts when it
   * arrives (unless it was stopped first).
   */
  sampleLoop(url: string, gain = 0.5): { stop(): void } {
    const ctx = this.ctx;
    let src: AudioBufferSourceNode | null = null;
    let out: GainNode | null = null;
    let stopped = false;
    if (ctx) {
      void this.sample(url).then((buf) => {
        if (!buf || stopped) return;
        src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.playbackRate.value = 0.92 + Math.random() * 0.16;
        out = ctx.createGain();
        out.gain.value = gain;
        src.connect(out).connect(this.sfxBus);
        src.start(0, Math.random() * buf.duration);
      });
    }
    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        if (!ctx || !src || !out) return;
        // A few milliseconds' fade, so it stops without a click
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.015);
        src.stop(now + 0.1);
      }
    };
  }

  /**
   * One voice from a sample file, from the top (on loop, or once), at its own
   * pitch, on the effects bus through a compressor (so it can be turned right
   * up without breaking up): `set` how loud and where (−1 left .. 1 right) it
   * is, and how muffled (the highest frequency through, Hz: a wall between),
   * eased so moving about doesn't zipper it; `level` how loud the clip itself
   * is right now (0..1), for a mouth to move to; `time` how far into it it's
   * got (−1 till it starts); `pause` holds it where it is and `resume` goes
   * on from there. Starts when the file arrives (unless stopped first).
   */
  voiceLoop(url: string, loop = true): VoicePlayer {
    const ctx = this.ctx;
    let src: AudioBufferSourceNode | null = null;
    let buffer: AudioBuffer | null = null;
    let stopped = false;
    let paused = false;
    let gainNow = 0;
    let panNow = 0;
    let lpNow = 20000;
    const out = ctx?.createGain() ?? null;
    const pan = ctx?.createStereoPanner() ?? null;
    const meter = ctx?.createAnalyser() ?? null;
    const comp = ctx?.createDynamicsCompressor() ?? null;
    const lp = ctx?.createBiquadFilter() ?? null;
    const buf = new Float32Array(1024);
    // Clip time at startedAt (where it was started or resumed from)
    let startedAt = -1;
    let offset = 0;
    let length = 0;
    const time = (): number => {
      if (!ctx || startedAt < 0) return paused ? offset : -1;
      if (paused) return offset;
      const t = offset + ctx.currentTime - startedAt;
      return loop ? t % length : t;
    };
    const play = (from: number): void => {
      if (!ctx || !buffer || !meter || !lp) return;
      src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      src.connect(meter);
      src.connect(lp);
      src.start(0, Math.min(from, buffer.duration));
      startedAt = ctx.currentTime;
      offset = from;
    };
    if (ctx && out && pan && meter && comp && lp) {
      out.gain.value = 0;
      meter.fftSize = 1024;
      comp.threshold.value = -20;
      comp.knee.value = 8;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      lp.type = 'lowpass';
      lp.frequency.value = lpNow;
      lp.Q.value = 0.5;
      lp.connect(out);
      out.connect(comp).connect(pan).connect(this.sfxBus);
      void this.sample(url).then((b) => {
        if (!b || stopped) return;
        buffer = b;
        length = b.duration;
        if (paused) startedAt = 0;
        else play(0);
      });
    }
    return {
      set: (g: number, p = 0, lowpass = 20000) => {
        if (!ctx || !out || !pan || !lp || stopped) return;
        if (Math.abs(g - gainNow) < 0.002 && Math.abs(p - panNow) < 0.01 && Math.abs(lowpass - lpNow) < 20) return;
        gainNow = g;
        panNow = p;
        lpNow = lowpass;
        out.gain.setTargetAtTime(g, ctx.currentTime, 0.08);
        pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, p)), ctx.currentTime, 0.08);
        lp.frequency.setTargetAtTime(lowpass, ctx.currentTime, 0.15);
      },
      time,
      level: () => {
        if (!meter || !src || paused) return 0;
        if (!loop && time() > length) return 0;
        meter.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        return Math.min(1, Math.sqrt(sum / buf.length) * 4);
      },
      pause: () => {
        if (paused || stopped) return;
        offset = Math.max(0, time());
        paused = true;
        src?.stop();
        src?.disconnect();
        src = null;
      },
      resume: () => {
        if (!paused || stopped) return;
        paused = false;
        if (buffer) play(offset);
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        if (!ctx || !out) return;
        const now = ctx.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setTargetAtTime(0, now, 0.03);
        src?.stop(now + 0.2);
      }
    };
  }

  /**
   * A stretch of a sample file, `from` to `to` seconds into it, once, on the
   * effects bus at `gain` (a few milliseconds' fade at each end, so it
   * doesn't click). Plays when the file's loaded (straight away after the
   * first time).
   */
  sampleSlice(url: string, from: number, to: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || gain <= 0.001) return;
    void this.sample(url).then((buf) => {
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      const len = Math.max(0.02, to - from);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.004);
      g.gain.setValueAtTime(gain, t + len - 0.02);
      g.gain.linearRampToValueAtTime(0, t + len);
      src.connect(g).connect(this.sfxBus);
      src.start(t, from, len);
    });
  }

  /**
   * Fists brought down on a desk: the thud of the top, the boom of the
   * pedestal under it, and everything on it jumping — keyboard, mug, pens.
   */
  deskSlam(distance: number, strength = 1): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 30) * 0.85 + 0.05;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = a * strength;
    out.connect(this.sfxBus);
    // The top: a dull, heavy knock
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(105 + Math.random() * 20, t);
    body.frequency.exponentialRampToValueAtTime(48, t + 0.14);
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, t);
    bodyG.gain.exponentialRampToValueAtTime(0.85, t + 0.005);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    body.connect(bodyG).connect(out);
    body.start(t);
    body.stop(t + 0.26);
    // The contact: a smack of low-mid noise
    const hit = ctx.createBufferSource();
    hit.buffer = this.noiseBuffer;
    const hitF = ctx.createBiquadFilter();
    hitF.type = 'lowpass';
    hitF.frequency.value = 900 + Math.random() * 300;
    const hitG = ctx.createGain();
    hitG.gain.setValueAtTime(0.6, t);
    hitG.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    hit.connect(hitF).connect(hitG).connect(out);
    hit.start(t, Math.random());
    hit.stop(t + 0.12);
    // What's on it, jumping and landing a moment after
    const rattle = ctx.createBufferSource();
    rattle.buffer = this.noiseBuffer;
    rattle.playbackRate.value = 1.3;
    const ratF = ctx.createBiquadFilter();
    ratF.type = 'bandpass';
    ratF.frequency.value = 2600 + Math.random() * 900;
    ratF.Q.value = 1.4;
    const ratG = ctx.createGain();
    ratG.gain.setValueAtTime(0.0001, t + 0.03);
    ratG.gain.exponentialRampToValueAtTime(0.16, t + 0.045);
    ratG.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    rattle.connect(ratF).connect(ratG).connect(out);
    rattle.start(t + 0.03, Math.random());
    rattle.stop(t + 0.24);
  }

  // ---------------------------------------------------------------- helpers

  private noise(
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    gain: number,
    decay = true,
    q = 1
  ): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    if (decay) g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + duration + 0.05);
  }

  private tone(
    type: OscillatorType,
    from: number,
    to: number,
    duration: number,
    gain: number,
    dest?: AudioNode
  ): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(dest ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  /**
   * A knuckle on a hollow door, `at` seconds from now. Three layers, because
   * a single filtered blip is what makes procedural audio sound like a toy:
   * the knuckle click, the low boom of the panel flexing, and the short
   * woody ring of the leaf in its frame.
   */
  knock(at = 0, strength = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + at;
    const out = ctx.createGain();
    out.gain.value = 0.9 * strength;
    out.connect(this.sfxBus);

    // Knuckle contact: a very short burst of high noise
    const click = ctx.createBufferSource();
    click.buffer = this.noiseBuffer;
    click.playbackRate.value = 1.5 + Math.random() * 0.3;
    const clickF = ctx.createBiquadFilter();
    clickF.type = 'bandpass';
    clickF.frequency.value = 2100 + Math.random() * 500;
    clickF.Q.value = 0.8;
    const clickG = ctx.createGain();
    clickG.gain.setValueAtTime(0.22, t);
    clickG.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    click.connect(clickF).connect(clickG).connect(out);
    click.start(t, Math.random());
    click.stop(t + 0.08);

    // The panel itself: low thump with a fast pitch drop
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(126 + Math.random() * 18, t);
    body.frequency.exponentialRampToValueAtTime(58, t + 0.12);
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.0001, t);
    bodyG.gain.exponentialRampToValueAtTime(0.5, t + 0.006); // fast attack, not a click
    bodyG.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    body.connect(bodyG).connect(out);
    body.start(t);
    body.stop(t + 0.25);

    // Woody ring: hollow-core doors have an audible mid resonance
    const ring = ctx.createBufferSource();
    ring.buffer = this.noiseBuffer;
    ring.playbackRate.value = 0.5;
    const ringF = ctx.createBiquadFilter();
    ringF.type = 'bandpass';
    ringF.frequency.value = 330 + Math.random() * 60;
    ringF.Q.value = 7;
    const ringG = ctx.createGain();
    ringG.gain.setValueAtTime(0.18, t + 0.004);
    ringG.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    ring.connect(ringF).connect(ringG).connect(out);
    ring.start(t, Math.random());
    ring.stop(t + 0.35);
  }

  /** A knuckle on a steel door: the same knock, with the sheet ringing dully under it. */
  knockSteel(strength = 1): void {
    if (!this.ctx) return;
    this.knock(0, 0.75 * strength);
    this.clang(this.sfxBus, 0.001, 150 + Math.random() * 14, 0.11 * strength, 0.3);
    this.burst(this.sfxBus, { D: 0.05, type: 'bandpass', f: 820, q: 2.2, gain: 0.2 * strength, attack: 0.001 });
  }

  /** The plate across the slot in a steel door: run along its rails to the stop, or rammed shut. */
  slotSlide(open: boolean): void {
    if (!this.ctx) return;
    const out = this.sfxBus;
    const D = open ? 0.19 : 0.12;
    this.burst(out, { D, type: 'bandpass', f: open ? 1900 : 2500, f1: open ? 2700 : 1700, q: 2.4, gain: 0.3, attack: 0.02 });
    this.burst(out, { D, type: 'bandpass', f: 5200, q: 3, gain: 0.08, attack: 0.02 });
    this.burst(out, { at: D - 0.01, D: 0.045, type: 'bandpass', f: 1300, q: 1.6, gain: open ? 0.35 : 0.5, attack: 0.001 });
    this.clang(out, D - 0.008, 520, open ? 0.07 : 0.1, 0.14);
  }

  /** A door chain off its hook and let swing. */
  doorChain(): void {
    if (!this.ctx) return;
    const out = this.sfxBus;
    let at = 0;
    for (let i = 0; i < 9; i++) {
      this.clang(out, at, 1500 + Math.random() * 1100, 0.03 * (1 - i * 0.07), 0.06);
      this.burst(out, { at, D: 0.022, type: 'bandpass', f: 4200 + Math.random() * 1800, q: 3, gain: 0.12 * (1 - i * 0.07), attack: 0.001 });
      at += 0.028 + Math.random() * 0.045;
    }
  }

  /** A heavy bolt drawn back through its keeps and stopped dead (or, `home`, thrown). */
  doorBolt(home = false): void {
    if (!this.ctx) return;
    const out = this.sfxBus;
    const D = home ? 0.1 : 0.14;
    this.burst(out, { D, type: 'bandpass', f: 1100, f1: home ? 800 : 1500, q: 2, gain: 0.26, attack: 0.012 });
    this.burst(out, { at: D, D: 0.06, type: 'lowpass', f: 900, gain: 0.55, attack: 0.001 });
    this.partial(out, { at: D, D: 0.1, type: 'sine', f: 170, f1: 90, gain: 0.3, attack: 0.002 });
    this.clang(out, D, 340 + Math.random() * 40, 0.09, 0.16);
  }

  /** A key turned in a big lock: the wards, and the tongue going over. */
  lockTurn(): void {
    if (!this.ctx) return;
    const out = this.sfxBus;
    for (const [at, f, g] of [[0, 2300, 0.14], [0.07, 1900, 0.16], [0.17, 1250, 0.42]] as const) {
      this.burst(out, { at, D: 0.03, type: 'bandpass', f, q: 2.4, gain: g, attack: 0.001 });
    }
    this.partial(out, { at: 0.17, D: 0.07, type: 'triangle', f: 240, f1: 130, gain: 0.18, attack: 0.001 });
    this.clang(out, 0.17, 640, 0.05, 0.1);
  }

  /** A steel door on its hinges: pulled open, or pushed to with its weight behind it. */
  steelDoor(open: boolean): void {
    if (!this.ctx) return;
    const out = this.sfxBus;
    if (open) {
      this.burst(out, { D: 0.05, type: 'bandpass', f: 1500, q: 1.6, gain: 0.35, attack: 0.001 });
      this.metalGroan(out, 0.06, 0.7, 150, 0.08);
      this.burst(out, { at: 0.05, D: 0.75, type: 'bandpass', f: 420, f1: 220, q: 1.6, gain: 0.16, attack: 0.12 });
    } else {
      this.partial(out, { D: 0.28, type: 'sine', f: 105, f1: 44, glide: 0.16, gain: 0.75 });
      this.burst(out, { D: 0.13, type: 'lowpass', f: 620, gain: 0.8, attack: 0.001 });
      this.clang(out, 0.002, 165, 0.12, 0.45);
      this.burst(out, { at: 0.03, D: 0.04, type: 'bandpass', f: 1800, q: 2, gain: 0.25, attack: 0.001 });
    }
  }

  /** A hammer coming down on a hard drive on a carpeted floor, `dist` off. */
  hammerDrive(dist: number): void {
    const a = this.atten(dist, 15);
    if (!this.ctx || a <= 0.02) return;
    const out = this.sfxBus;
    this.burst(out, { D: 0.05, type: 'lowpass', f: 700, gain: 0.3 * a, attack: 0.001 });
    this.burst(out, { D: 0.03, type: 'bandpass', f: 2600 + Math.random() * 500, q: 2, gain: 0.16 * a, attack: 0.001 });
    this.clang(out, 0, 780 + Math.random() * 160, 0.05 * a, 0.09);
  }

  /** Three knocks, unevenly spaced the way a person actually knocks. */
  knockSet(): void {
    this.knock(0, 1);
    this.knock(0.26, 0.92);
    this.knock(0.49, 1.05);
  }

  /**
   * A door taking a boot: the frame splintering, the leaf slamming back on
   * its hinges, and a low thud through the floor.
   */
  doorBreach(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    // Splintering timber — bright noise, gone almost instantly
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    crack.playbackRate.value = 1.7;
    const crackF = ctx.createBiquadFilter();
    crackF.type = 'highpass';
    crackF.frequency.value = 1200;
    const crackG = ctx.createGain();
    crackG.gain.setValueAtTime(0.55, t);
    crackG.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    crack.connect(crackF).connect(crackG).connect(this.sfxBus);
    crack.start(t, Math.random());
    crack.stop(t + 0.2);

    // The boot: a heavy low impact
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(92, t);
    thud.frequency.exponentialRampToValueAtTime(34, t + 0.26);
    const thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.0001, t);
    thudG.gain.exponentialRampToValueAtTime(0.85, t + 0.008);
    thudG.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    thud.connect(thudG).connect(this.sfxBus);
    thud.start(t);
    thud.stop(t + 0.45);

    // Mid body of the slam, and the leaf banging the wall a beat later
    this.noise(0.3, 'bandpass', 420, 0.4, true, 1.2);
    const bang = ctx.createOscillator();
    bang.type = 'sine';
    bang.frequency.setValueAtTime(150, t + 0.16);
    bang.frequency.exponentialRampToValueAtTime(62, t + 0.34);
    const bangG = ctx.createGain();
    bangG.gain.setValueAtTime(0.0001, t + 0.16);
    bangG.gain.exponentialRampToValueAtTime(0.4, t + 0.17);
    bangG.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    bang.connect(bangG).connect(this.sfxBus);
    bang.start(t + 0.16);
    bang.stop(t + 0.5);
  }

  /**
   * One character's worth of speech blip. Short, pitched per speaker, with a
   * little random wobble so a run of them reads as talking rather than a
   * metronome.
   */
  dialogueBlip(pitch = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const base = 330 * pitch * (0.94 + Math.random() * 0.12);
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.82, t + 0.055);
    // Soften the square a bit so it isn't pure buzz
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500 * pitch;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.075, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    osc.connect(lp).connect(g).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  /** Heavy diesel truck engine, for the thing coming through the wall. */
  truckEngine(volume = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(42, t);
    osc.frequency.linearRampToValueAtTime(78, t + 1.6);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.42 * volume, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    osc.connect(lp).connect(g).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 2.5);
    this.noise(2.0, 'lowpass', 180, 0.22 * volume, true, 1);
  }

  /** A wall coming down: masonry, dust and a long low collapse. */
  wallCollapse(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // The hit
    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(70, t);
    boom.frequency.exponentialRampToValueAtTime(26, t + 0.9);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.95, t + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    boom.connect(bg).connect(this.sfxBus);
    boom.start(t);
    boom.stop(t + 1.2);
    // Masonry breaking up, then settling
    this.noise(0.5, 'highpass', 900, 0.6, true, 1);
    this.noise(1.8, 'bandpass', 420, 0.45, true, 0.8);
    for (let i = 0; i < 7; i++) {
      const d = 0.12 + Math.random() * 1.3;
      const chunk = ctx.createOscillator();
      chunk.type = 'triangle';
      chunk.frequency.setValueAtTime(120 + Math.random() * 90, t + d);
      chunk.frequency.exponentialRampToValueAtTime(50, t + d + 0.16);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t + d);
      cg.gain.exponentialRampToValueAtTime(0.2, t + d + 0.006);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22);
      chunk.connect(cg).connect(this.sfxBus);
      chunk.start(t + d);
      chunk.stop(t + d + 0.3);
    }
  }

  /** Rough distance attenuation for world-positioned sounds. */
  private atten(distance: number, maxDist: number): number {
    return Math.max(0, 1 - distance / maxDist);
  }

  // ------------------------------------------------------------------- SFX

  /**
   * Ravi's pistol: one of ten different shots each time, never the same one
   * twice running. (freesound.org 647594, "9mm pistol - rapid fire, 10 shots",
   * oneshotofficial, CC BY 4.0, credited in the menu: each shot cut out, the
   * ones another came straight after given a ring-out, evened up.)
   */
  playerGunshot(): void {
    if (!this.ctx) return;
    if (this.rec(this.cutOf('pistol', 10), PISTOL_LEVEL, { rate: 0.985 + Math.random() * 0.03, group: 'pistol', cut: 0.05 })) return;
    // Crack + body + room tail
    this.noise(0.06, 'highpass', 2200, 0.55);
    this.noise(0.16, 'lowpass', 900, 0.75);
    this.tone('square', 160, 40, 0.12, 0.4);
    this.noise(0.5, 'bandpass', 500, 0.14, true, 0.7);
  }

  /**
   * The AK in Ravi's own hands: the one recording for every shot, off a
   * hair in pitch each time so a burst isn't the same sound stamped out.
   * (freesound.org 520934, ninebilly, CC0: the shot alone, without the
   * reload before it or the case landing after.)
   */
  playerRifleShot(): void {
    if (this.rec('ak-player', AK_LEVEL, { rate: 0.985 + Math.random() * 0.03, group: 'ak', cut: 0.025 })) return;
    this.rifleShot();
  }

  /** 7.62 rifle: harder crack than the pistol, more body, longer tail. */
  rifleShot(): void {
    if (!this.ctx) return;
    if (this.rec(this.cutOf('ak', 6), AK_LEVEL, { rate: 0.99 + Math.random() * 0.02, group: 'ak', cut: 0.025 })) return;
    this.noise(0.05, 'highpass', 2600, 0.6);
    this.noise(0.2, 'lowpass', 700, 0.85);
    this.tone('square', 130, 34, 0.15, 0.45);
    this.noise(0.6, 'bandpass', 420, 0.16, true, 0.7);
  }

  /**
   * An Uzi, panned to the hand it's in: a blast more than a crack. A hard
   * broadband snap, a fat mid bark and a low thump under it (a sine kicked
   * down in pitch), all driven through a soft clipper so the stream of them
   * has grit and weight, and a short slap of room after. Short enough that
   * twenty a second from each gun stays a roar and doesn't smear.
   */
  uziShot(pan = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = 0.85 + Math.random() * 0.15;
    const out = ctx.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, pan * 0.7));
    out.connect(this.sfxBus);
    const drive = ctx.createWaveShaper();
    drive.curve = this.uziDrive();
    const post = ctx.createGain();
    post.gain.value = 0.62;
    drive.connect(post).connect(out);
    const burst = (dur: number, type: BiquadFilterType, freq: number, gain: number, q: number, dest: AudioNode, delay = 0): void => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(gain, t + delay + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
      src.connect(f).connect(g).connect(dest);
      src.start(t + delay, Math.random());
      src.stop(t + delay + dur + 0.03);
    };
    // The snap, the bark, the boom of the blast itself
    burst(0.028, 'highpass', 2600 + Math.random() * 800, 1.0 * v, 0.7, drive);
    burst(0.075, 'bandpass', 1050 + Math.random() * 200, 1.5 * v, 0.9, drive);
    burst(0.13, 'lowpass', 520, 1.6 * v, 0.8, drive);
    // The thump in the chest: a sine dropped from 150 to 42 Hz
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(150 + Math.random() * 20, t);
    thump.frequency.exponentialRampToValueAtTime(42, t + 0.09);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.exponentialRampToValueAtTime(1.1 * v, t + 0.003);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    thump.connect(tg).connect(drive);
    thump.start(t);
    thump.stop(t + 0.14);
    // The corridor slapping it back (clean, after the blast)
    burst(0.28, 'bandpass', 380, 0.16 * v, 0.6, out, 0.012);
  }

  /** A round through a pressure vessel: steam shrieking out of the hole. */
  steamHiss(distance: number): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 30);
    if (a < 0.03) return;
    this.noise(0.9, 'highpass', 4200, 0.32 * a, true, 0.7);
    this.noise(0.6, 'bandpass', 2400, 0.22 * a, true, 2);
  }

  /** A boiler near bursting: steel straining, a deep metallic groan and a knock. */
  boilerStrain(distance: number): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 40);
    if (a < 0.03) return;
    this.tone('sawtooth', 62, 38, 1.1, 0.22 * a);
    this.tone('sawtooth', 93, 55, 0.9, 0.12 * a);
    this.noise(0.5, 'bandpass', 180, 0.4 * a, true, 3);
    this.tone('square', 240, 120, 0.06, 0.18 * a);
  }

  /** A soft clipper's curve (tanh), made once: the Uzi's grit. */
  private uziCurve: Float32Array<ArrayBuffer> | null = null;
  private uziDrive(): Float32Array<ArrayBuffer> {
    if (this.uziCurve) return this.uziCurve;
    const n = 1024;
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      c[i] = Math.tanh(x * 2.6) / Math.tanh(2.6);
    }
    this.uziCurve = c;
    return c;
  }

  /**
   * One beat of a gun being reloaded or racked (ReloadSounds says which goes
   * where). Never quite the same twice; `from` seconds into it. Till the
   * recordings are in, the synthesised knocks they took over from.
   */
  reloadSound(name: ReloadSound, level = 1, from = 0): void {
    if (this.rec(name, RELOAD_LEVEL * level * (0.93 + Math.random() * 0.1), { rate: 0.975 + Math.random() * 0.05, group: 'reload', voices: 5, cut: 0.02, from })) return;
    if (name === 'shell-in') {
      this.tone('square', 750, 320, 0.04, 0.12);
      this.noise(0.05, 'lowpass', 1100, 0.22);
    } else if (name.endsWith('mag-out')) this.magOut();
    else if (name.endsWith('mag-in')) this.magIn();
    else if (name.endsWith('forward')) this.boltForward();
    else if (name.endsWith('back')) this.boltBack();
  }

  /** The fresh mag's spine hitting the release paddle. */
  magStrike(): void {
    this.tone('square', 1300, 500, 0.03, 0.14);
    this.noise(0.04, 'highpass', 2000, 0.16);
  }

  /** Charging handle hauled back against the recoil spring. */
  boltBack(): void {
    this.noise(0.05, 'bandpass', 1500, 0.22, true, 2);
    this.tone('square', 700, 260, 0.05, 0.14);
  }

  /** Bolt carrier slamming home. */
  boltForward(): void {
    this.noise(0.05, 'lowpass', 900, 0.42);
    this.tone('square', 520, 180, 0.06, 0.22);
    this.noise(0.03, 'highpass', 2800, 0.14);
  }

  /** `power` 2: V2, which hits like two of them. */
  shotgunBlast(power = 1): void {
    if (!this.ctx) return;
    if (this.rec('shotgun', power > 1 ? SHOTGUN_V2_LEVEL : SHOTGUN_LEVEL, { rate: SHOTGUN_RATE * (0.985 + Math.random() * 0.03), bass: 4.5, lowpass: 9000, group: 'shotgun', cut: 0.09, length: this.deadRoom ? 0.36 : undefined })) return;
    if (power > 1) this.shotgunSynth();
    this.shotgunSynth();
  }

  private shotgunSynth(): void {
    // Wider, deeper than the pistol: big low-end body, broadband crack,
    // and a longer room tail
    this.noise(0.08, 'highpass', 1600, 0.6);
    this.noise(0.3, 'lowpass', 500, 1.0);
    this.tone('square', 110, 28, 0.22, 0.55);
    this.tone('sine', 70, 30, 0.28, 0.5);
    this.noise(0.8, 'bandpass', 350, 0.18, true, 0.6);
  }

  /** Pump hauled back: metal-on-metal clack plus the hull flicked clear. `slow`: the quad's longer stroke. */
  pumpBack(slow = false): void {
    this.duck('shotgun', 0.55); // (V2's is worked while the blast's still going: under it, not lost in it)
    if (this.rec(slow ? 'pump-back-slow' : 'pump-back', PUMP_LEVEL, { group: 'pump', cut: 0.015 })) return;
    this.noise(0.04, 'highpass', 2200, 0.22);
    this.tone('square', 900, 350, 0.05, 0.16);
    this.noise(0.07, 'lowpass', 800, 0.28);
  }

  /** Pump slammed forward: the heavier of the two clacks. */
  pumpForward(slow = false): void {
    if (this.rec(slow ? 'pump-forward-slow' : 'pump-forward', PUMP_LEVEL, { group: 'pump', cut: 0.015 })) return;
    this.noise(0.05, 'lowpass', 1000, 0.4);
    this.tone('square', 600, 200, 0.06, 0.2);
    this.noise(0.04, 'highpass', 2600, 0.16);
  }

  /** A shell thumbed into the loading port. */
  shellIn(): void {
    this.reloadSound('shell-in');
  }

  /**
   * Somebody else's gun, `distance` metres off: the same AK or pistol Ravi
   * hears in his own hands, quieter and duller the further away it is.
   * 'mounted' is the truck's machine gun, which is neither.
   */
  enemyGunshot(distance: number, gun: 'rifle' | 'pistol' | 'mounted' = 'rifle'): void {
    if (gun === 'pistol') {
      this.npcPistol(distance);
      return;
    }
    const a = this.atten(distance, 45) * 0.9 + 0.08;
    if (gun === 'rifle' && this.rec(this.cutOf('ak', 6), AK_FAR_LEVEL * a, { rate: 0.96 + Math.random() * 0.05, lowpass: 1500 + 11000 * a * a, group: 'others', voices: 8, length: 0.55 })) return;
    this.noise(0.09, 'highpass', 1500, 0.35 * a);
    this.noise(0.22, 'lowpass', 650, 0.6 * a);
    this.tone('square', 120, 35, 0.16, 0.3 * a);
  }

  /** A round off body armour: a hard flat smack with a ring of metal in it. */
  armourHit(distance: number): void {
    const a = this.atten(distance, 30) * 0.8 + 0.12;
    this.noise(0.035, 'highpass', 3200, 0.32 * a);
    this.noise(0.07, 'bandpass', 1100, 0.3 * a, true, 2);
    this.tone('triangle', 2300 + Math.random() * 500, 1500, 0.09, 0.09 * a);
  }

  /** Someone else's pistol, across the room: lighter and sharper than a rifle. */
  npcPistol(distance: number): void {
    const a = this.atten(distance, 40) * 0.85 + 0.06;
    if (this.rec(this.cutOf('pistol', 10), PISTOL_FAR_LEVEL * a, { rate: 0.97 + Math.random() * 0.06, lowpass: 1800 + 11000 * a * a, group: 'others', voices: 8, length: 0.55 })) return;
    this.noise(0.06, 'highpass', 2200, 0.32 * a);
    this.noise(0.14, 'lowpass', 900, 0.42 * a);
    this.tone('square', 160, 50, 0.1, 0.2 * a);
  }

  /** A punch landing in somebody else's fight. */
  distantPunch(distance: number, head: boolean): void {
    const a = this.atten(distance, 22);
    if (a <= 0.02) return;
    if (head) {
      this.noise(0.05, 'bandpass', 1700, 0.3 * a, true, 1.2);
      this.noise(0.09, 'lowpass', 520, 0.32 * a);
      this.tone('sine', 180, 60, 0.12, 0.28 * a);
    } else {
      this.noise(0.07, 'lowpass', 300, 0.45 * a);
      this.tone('sine', 115, 42, 0.14, 0.32 * a);
    }
  }

  /** The grunt of whoever took it. */
  distantGrunt(distance: number): void {
    const a = this.atten(distance, 20);
    if (a <= 0.05) return;
    const base = 105 + Math.random() * 40;
    this.voice({
      D: 0.18,
      base: base * 1.3,
      peak: base * 1.5,
      end: base * 0.8,
      attack: 0.02,
      level: 0.24 * a,
      breath: 0.12 * a,
      formants: [[500, 5, 1.0], [850, 6, 0.7], [2500, 8, 0.3]]
    });
  }

  bulletWhiz(): void {
    this.noise(0.09, 'bandpass', 3800, 0.22, true, 3);
  }

  fleshHit(): void {
    this.noise(0.09, 'lowpass', 420, 0.5);
    this.tone('sine', 220, 60, 0.1, 0.3);
  }

  ricochet(distance: number): void {
    const a = this.atten(distance, 30) * 0.8 + 0.1;
    this.noise(0.05, 'highpass', 3000, 0.3 * a);
    if (Math.random() < 0.35) this.tone('sine', 2600 + Math.random() * 1200, 400, 0.25, 0.06 * a);
  }

  /**
   * Pane shatter: a hard initial crack, a bright splintering burst, then a
   * cascade of shards tinkling onto the floor over the next second.
   */
  glassShatter(distance: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const a = this.atten(distance, 35) * 0.9 + 0.1;
    const now = ctx.currentTime;

    // 1. The crack — short, loud, full-band with a resonant ping
    this.noise(0.05, 'highpass', 1800, 0.7 * a);
    this.noise(0.12, 'bandpass', 5200, 0.45 * a, true, 1.2);
    this.tone('triangle', 3600, 2400, 0.09, 0.18 * a);

    // 2. Splintering: the pane breaking up — a crackling burst of tiny clicks
    for (let i = 0; i < 14; i++) {
      const t = now + 0.01 + Math.random() * 0.18;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 1.5 + Math.random();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 4000 + Math.random() * 5000;
      f.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime((0.12 + Math.random() * 0.1) * a, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02 + Math.random() * 0.03);
      src.connect(f).connect(g).connect(this.sfxBus);
      src.start(t, Math.random());
      src.stop(t + 0.08);
    }

    // 3. Shards raining down: inharmonic glassy chimes, denser early, thinning out
    for (let i = 0; i < 26; i++) {
      const t = now + 0.08 + Math.pow(Math.random(), 0.6) * 1.1;
      const base = 2200 + Math.random() * 6000;
      for (const ratio of [1, 2.76, 5.4]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = base * ratio;
        const g = ctx.createGain();
        const vol = (0.035 / ratio) * a * (1 - (t - now) / 1.5);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.setValueAtTime(Math.max(0.0002, vol), t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08 + Math.random() * 0.2);
        osc.connect(g).connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 0.35);
      }
    }

    // 4. Body of the pane folding — a low whump underneath it all
    this.noise(0.18, 'lowpass', 260, 0.3 * a);
  }

  footstep(sprinting: boolean, crouching: boolean): void {
    const vol = crouching ? 0.05 : sprinting ? 0.18 : 0.1;
    this.noise(0.07, 'lowpass', 300 + Math.random() * 150, vol);
  }

  enemyFootstep(distance: number): void {
    const a = this.atten(distance, 14);
    if (a <= 0.01) return;
    this.noise(0.07, 'lowpass', 260 + Math.random() * 120, 0.09 * a);
  }

  enemyShout(distance: number): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 30) * 0.8 + 0.1;
    // Gruff "hey!" — pitch-swept sawtooth through a formant-ish bandpass
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150 + Math.random() * 40, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.28);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 620;
    filter.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28 * a, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(filter).connect(g).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.35);
  }

  /**
   * A voice, from half a metre away — the throat the scream and the grunts
   * share.
   *
   * A single sawtooth is a buzzer; two a few cents apart start to beat like
   * a throat. They wobble with vibrato, and go through three formant bands
   * tuned to a vowel — that shaping is what turns an oscillator into a
   * voice. The pitch leaps to `peak` in `attack`, eases off a little, then
   * falls to `end` as the breath runs out, with breath noise on top.
   */
  private voice(o: {
    D: number;
    base: number;
    peak: number;
    end: number;
    attack: number;
    level: number;
    breath: number;
    formants: readonly (readonly [number, number, number])[];
    vibrato?: number;
  }): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const { D } = o;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(o.level, t + Math.min(0.035, D * 0.2));
    out.gain.setValueAtTime(o.level, t + D * 0.6);
    out.gain.exponentialRampToValueAtTime(0.0001, t + D);
    out.connect(this.sfxBus);

    const voice = ctx.createGain();
    for (const [f, q, g] of o.formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (0.96 + Math.random() * 0.08);
      bp.Q.value = q;
      const gg = ctx.createGain();
      gg.gain.value = g;
      voice.connect(bp).connect(gg).connect(out);
    }

    const vib = ctx.createOscillator();
    vib.frequency.value = 6 + Math.random() * 1.5;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = o.peak * (o.vibrato ?? 0.035);
    vib.connect(vibDepth);
    for (const detune of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(o.base, t);
      osc.frequency.exponentialRampToValueAtTime(o.peak, t + o.attack);
      osc.frequency.exponentialRampToValueAtTime(o.peak * 0.9, t + D * 0.6);
      osc.frequency.exponentialRampToValueAtTime(o.end, t + D);
      vibDepth.connect(osc.frequency);
      osc.connect(voice);
      osc.start(t);
      osc.stop(t + D + 0.05);
    }
    vib.start(t);
    vib.stop(t + D + 0.05);

    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    const airF = ctx.createBiquadFilter();
    airF.type = 'bandpass';
    airF.frequency.value = 1700;
    airF.Q.value = 0.9;
    const airG = ctx.createGain();
    airG.gain.setValueAtTime(0.0001, t);
    airG.gain.exponentialRampToValueAtTime(o.breath, t + Math.min(0.05, D * 0.25));
    airG.gain.exponentialRampToValueAtTime(0.0001, t + D);
    air.connect(airF).connect(airG).connect(this.sfxBus);
    air.start(t, Math.random());
    air.stop(t + D + 0.05);
  }

  /**
   * A man falling down the stairwell, screaming the whole way: one long
   * "AAAH" that cracks, catches its breath and goes again. It plays on for
   * four seconds unless stopped; the scene moves it — set(distance) every
   * frame, loud and bright close by, quieter and duller as he drops away —
   * and stop() cuts it off when he hits the bottom.
   */
  fallScream(): { set(distance: number): void; stop(): void } {
    const none = { set: (_d: number): void => {}, stop: (): void => {} };
    if (!this.ctx) return none;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const D = 4.2;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 7000;
    out.connect(muffle).connect(this.sfxBus);
    const voice = ctx.createGain();
    for (const [f, q, g] of [[820, 5, 1.0], [1180, 6, 0.8], [2700, 8, 0.45]] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (0.96 + Math.random() * 0.08);
      bp.Q.value = q;
      const gg = ctx.createGain();
      gg.gain.value = g;
      voice.connect(bp).connect(gg).connect(out);
    }
    const base = 185 + Math.random() * 25;
    const vib = ctx.createOscillator();
    vib.frequency.value = 7.5;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = base * 0.09;
    vib.connect(vibDepth);
    const oscs: OscillatorNode[] = [vib];
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      const fq = osc.frequency;
      fq.setValueAtTime(base, t);
      fq.exponentialRampToValueAtTime(base * 2.3, t + 0.18);
      fq.exponentialRampToValueAtTime(base * 2.1, t + 1.4);
      // The crack, a gasp, and up again
      fq.exponentialRampToValueAtTime(base * 1.3, t + 1.65);
      fq.exponentialRampToValueAtTime(base * 2.4, t + 1.9);
      fq.exponentialRampToValueAtTime(base * 2.0, t + 3.4);
      fq.exponentialRampToValueAtTime(base * 1.4, t + D);
      vibDepth.connect(fq);
      osc.connect(voice);
      oscs.push(osc);
    }
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    const airF = ctx.createBiquadFilter();
    airF.type = 'bandpass';
    airF.frequency.value = 1800;
    airF.Q.value = 0.8;
    const airG = ctx.createGain();
    airG.gain.value = 0.12;
    air.connect(airF).connect(airG).connect(out);
    for (const o of oscs) {
      o.start(t);
      o.stop(t + D + 0.05);
    }
    air.start(t, Math.random());
    air.stop(t + D + 0.05);
    let stopped = false;
    return {
      set: (d: number): void => {
        if (stopped) return;
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0.6 / (1 + (d / 5) * (d / 5)) + 0.006, now, 0.03);
        muffle.frequency.setTargetAtTime(900 + 6500 / (1 + d / 7), now, 0.05);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setTargetAtTime(0.0001, now, 0.012);
        for (const o of oscs) o.stop(now + 0.12);
        air.stop(now + 0.12);
      }
    };
  }

  /**
   * A man screaming with a knife in him: an open "AAH" that catches, holds,
   * then cracks and drops most of an octave. `strength` below 1 is the
   * second stab — shorter, lower, choked off.
   */
  enemyScream(strength = 1): void {
    const base = 165 + Math.random() * 30;
    this.voice({
      D: 0.35 + 0.6 * strength,
      base,
      peak: base * (1.7 + 0.55 * strength),
      end: base * 0.62,
      attack: 0.09,
      level: 0.1 + 0.28 * strength,
      breath: 0.09 * strength + 0.03,
      formants: [[800, 5, 1.0], [1150, 6, 0.75], [2600, 8, 0.4]]
    });
  }

  /**
   * Effort, not pain. 'strain' is teeth-gritted, holding a knife off his own
   * stomach: a low closed "UH" that barely moves in pitch and shakes. 'oof'
   * is a fist in the gut — the air driven out of him in one short drop.
   */
  /**
   * Somebody talking low and worried, too far off to make out: one breath
   * of it, the voice running on from syllable to syllable (the mouth's shape
   * sliding between vowels, the level dipping between them but never
   * stopping: cut into separate blips it came out as popcorn), the pitch
   * lifting at the end like a question. `high` for a lighter voice.
   */
  murmur(distance: number, high = false): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 22);
    if (a <= 0.02) return;
    const out = this.ctx.createGain();
    out.gain.value = 0.3 * a;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900 + 2200 * a;
    lp.connect(out).connect(this.sfxBus);
    AudioManager.phrase(this.ctx, lp, this.ctx.currentTime + 0.02, 0.9 + Math.random() * 1.2, (high ? 188 : 112) * (0.9 + Math.random() * 0.2), true);
  }

  /** One breath of talk into `to`: a voice of pitch `f0` for `len` seconds from `at`, the mouth going. `ask` ends it on the way up. */
  private static phrase(ctx: BaseAudioContext, to: AudioNode, at: number, len: number, f0: number, ask: boolean): void {
    // First, second and third formants of the vowels there are
    const vowels = [[700, 1200, 2500], [420, 1950, 2600], [520, 900, 2400], [360, 820, 2300], [600, 1650, 2500], [480, 1450, 2450]];
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.connect(to);
    const bands = [0, 1, 2].map((i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = [4.5, 6, 7][i];
      const g = ctx.createGain();
      g.gain.value = [1, 0.5, 0.16][i];
      f.connect(g).connect(env);
      return f;
    });
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 1400;
    src.connect(soft);
    for (const b of bands) soft.connect(b);
    src.frequency.setValueAtTime(f0 * 1.08, at);
    let t = at;
    const end = at + len;
    while (t < end) {
      const syl = 0.15 + Math.random() * 0.13;
      const v = vowels[Math.floor(Math.random() * vowels.length)];
      const loud = 0.55 + Math.random() * 0.45;
      const u = (t - at) / len;
      env.gain.setTargetAtTime(loud, t, 0.035);
      env.gain.setTargetAtTime(loud * 0.32, t + syl * 0.62, 0.04);
      bands.forEach((b, i) => b.frequency.setTargetAtTime(v[i] * (f0 > 150 ? 1.13 : 1), t, 0.045));
      src.frequency.setTargetAtTime(f0 * (1.1 - 0.18 * u + (Math.random() - 0.5) * 0.14 + (ask && u > 0.8 ? 0.22 : 0)), t, 0.06);
      t += syl;
    }
    env.gain.setTargetAtTime(0, end, 0.07);
    src.start(at);
    src.stop(end + 0.6);
  }

  private crowdTalk: Promise<AudioBuffer> | null = null;
  /**
   * A room full of people all talking at once, low and frightened: fourteen
   * voices, each talking and stopping for breath in their own time, mixed
   * down once (off the audio thread's clock) into twelve seconds that run
   * round and round without a seam. `set(k)` how much of it (0..1).
   */
  worriedCrowd(): { set(k: number): void; stop(): void } {
    const ctx = this.ctx;
    if (!ctx) return { set: () => {}, stop: () => {} };
    const LEN = 12;
    const OVER = 1.5;
    this.crowdTalk ??= (async () => {
      const rate = 24000;
      const off = new OfflineAudioContext(2, Math.ceil((LEN + OVER) * rate), rate);
      // The room they're in: a few short, dull returns
      const mix = off.createGain();
      mix.gain.value = 0.2;
      mix.connect(off.destination);
      for (const [d, g] of [[0.031, 0.35], [0.047, 0.28], [0.083, 0.2]]) {
        const dl = off.createDelay(0.2);
        dl.delayTime.value = d;
        const lp = off.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1300;
        const gg = off.createGain();
        gg.gain.value = g;
        mix.connect(dl).connect(lp).connect(gg).connect(off.destination);
      }
      for (let i = 0; i < 14; i++) {
        const near = i < 3 ? 1 : 0.35 + Math.random() * 0.4;
        const pan = off.createStereoPanner();
        pan.pan.value = (Math.random() - 0.5) * 1.6;
        const lp = off.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 700 + 1500 * near;
        const g = off.createGain();
        g.gain.value = near;
        lp.connect(g).connect(pan).connect(mix);
        const f0 = i % 2 ? 165 + Math.random() * 55 : 92 + Math.random() * 42;
        let t = Math.random() * 1.2;
        while (t < LEN + OVER) {
          const len = 1.1 + Math.random() * 2.4;
          AudioManager.phrase(off, lp, t, len, f0, Math.random() < 0.35);
          t += len + 0.35 + Math.random() * 1.6;
        }
      }
      const raw = await off.startRendering();
      // The tail laid over the head, so it comes round on itself
      const n = LEN * rate;
      const m = OVER * rate;
      const loop = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: rate });
      for (let c = 0; c < 2; c++) {
        const x = raw.getChannelData(c);
        const y = loop.getChannelData(c);
        for (let i = 0; i < n; i++) y[i] = i < m ? x[i] * Math.sqrt(i / m) + x[n + i] * Math.sqrt(1 - i / m) : x[i];
      }
      return loop;
    })();
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    let src: AudioBufferSourceNode | null = null;
    let alive = true;
    void this.crowdTalk.then((b) => {
      if (!alive) return;
      src = ctx.createBufferSource();
      src.buffer = b;
      src.loop = true;
      src.connect(out);
      src.start(0, Math.random() * LEN);
    });
    return {
      set: (k: number): void => {
        if (alive) out.gain.setTargetAtTime(0.85 * Math.max(0, Math.min(1, k)), ctx.currentTime, 0.7);
      },
      stop: (): void => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        src?.stop(ctx.currentTime + 1.2);
      }
    };
  }

  enemyGrunt(kind: 'strain' | 'oof'): void {
    const base = 110 + Math.random() * 20;
    if (kind === 'strain') {
      this.voice({
        D: 0.5,
        base,
        peak: base * 1.3,
        end: base * 1.1,
        attack: 0.12,
        level: 0.27,
        breath: 0.07,
        vibrato: 0.08, // a shake, not a singer's vibrato
        formants: [[600, 6, 1.0], [1000, 7, 0.6], [2400, 8, 0.25]]
      });
    } else {
      this.voice({
        D: 0.2,
        base: base * 1.35,
        peak: base * 1.5,
        end: base * 0.75,
        attack: 0.02,
        level: 0.3,
        breath: 0.16,
        formants: [[500, 5, 1.0], [850, 6, 0.7], [2500, 8, 0.3]]
      });
    }
  }

  radioChirp(distance: number): void {
    // A radio keyed: the click of the key and a short burst of squelch. No
    // tone in it — the square-wave beep it used to have rang like a bell.
    const a = this.atten(distance, 25) * 0.6 + 0.05;
    this.noise(0.025, 'highpass', 2600, 0.05 * a, true, 0.8);
    this.noise(0.14, 'bandpass', 1500, 0.06 * a, true, 2.2);
  }

  /**
   * Somebody talking into a radio on the other side of a door: the key
   * clicks, a hiss of static under it, and a clipped voice with no body to
   * it (only the upper formants come through a handset speaker), then the
   * key lets go. `syllables` sets how long he talks.
   */
  radioChatter(distance: number, syllables = 10): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 26);
    if (a <= 0.02) return;
    this.radioChirp(distance);
    const vowels: (readonly [number, number, number])[][] = [
      [[1100, 5, 1.0], [1900, 6, 0.6], [2800, 7, 0.3]],
      [[900, 5, 1.0], [2200, 6, 0.5], [3000, 7, 0.25]],
      [[1250, 5, 1.0], [1700, 6, 0.6], [2600, 7, 0.3]]
    ];
    const base = 105 * (0.95 + Math.random() * 0.1);
    let at = 0.12;
    for (let i = 0; i < syllables; i++) {
      const D = 0.08 + Math.random() * 0.11;
      const f = vowels[Math.floor(Math.random() * vowels.length)];
      const p = base * (1 + (Math.random() - 0.5) * 0.14) * (i === syllables - 1 ? 0.9 : 1);
      setTimeout(() => this.voice({ D, base: p, peak: p * 1.04, end: p * 0.92, attack: 0.015, level: 0.13 * a, breath: 0.05, formants: f }), at * 1000);
      // Short gaps between words, a longer one now and then
      at += D + (Math.random() < 0.25 ? 0.12 : 0.025);
    }
    // Static the length of it, then the key letting go
    this.noise(at + 0.1, 'bandpass', 2400, 0.035 * a, false, 0.7);
    setTimeout(() => this.radioChirp(distance), (at + 0.08) * 1000);
  }

  /** A pistol knocked out of a hand: it hits the floor, skips and skids. */
  pistolClatter(distance = 1): void {
    const a = this.atten(distance, 18);
    this.noise(0.05, 'highpass', 2800, 0.3 * a);
    this.tone('square', 760, 420, 0.05, 0.07 * a);
    setTimeout(() => {
      this.noise(0.04, 'highpass', 3200, 0.18 * a);
      this.tone('square', 640, 380, 0.04, 0.05 * a);
    }, 130);
    setTimeout(() => this.noise(0.28, 'bandpass', 1400, 0.09 * a, true, 1.2), 210);
  }

  /** Magazine release: a light click and the mag sliding free. */
  magOut(): void {
    this.tone('square', 900, 300, 0.04, 0.12);
    this.noise(0.08, 'bandpass', 1800, 0.08, true, 2);
  }

  /** Fresh mag slammed home: solid plastic-on-metal thunk. */
  magIn(): void {
    this.noise(0.05, 'lowpass', 900, 0.35);
    this.tone('square', 420, 150, 0.06, 0.2);
  }

  /** Slide racking forward. */
  slideRack(): void {
    this.noise(0.04, 'highpass', 2500, 0.2);
    this.tone('square', 1400, 500, 0.05, 0.12);
    this.noise(0.06, 'lowpass', 700, 0.22);
  }

  /** Trigger pull on an empty chamber. */
  dryFire(): void {
    this.tone('square', 1100, 700, 0.03, 0.1);
  }

  /** Bowie knife clearing the sheath: a bright metallic shing. */
  knifeDraw(): void {
    this.noise(0.12, 'bandpass', 5200, 0.18, true, 5);
    this.tone('sine', 3200, 4600, 0.14, 0.06);
    this.noise(0.05, 'highpass', 3000, 0.12);
  }

  /** The blade going in: a wet punch with a low body. */
  knifeStab(): void {
    this.noise(0.06, 'lowpass', 350, 0.6);
    this.noise(0.14, 'lowpass', 900, 0.35);
    this.tone('sine', 180, 45, 0.16, 0.4);
    this.noise(0.25, 'bandpass', 600, 0.1, true, 1.2);
  }

  // ------------------------------------------------------- Deadbull + kick

  /**
   * The tab going on a cold can: the aluminium gives with a hard tick, then
   * the seal breaks and the carbonation lets go. The hiss is what sells it —
   * the crack on its own just sounds like a light switch.
   */
  canCrack(): void {
    if (!this.ctx) return;
    // (the recording: cut to run out as the can reaches his mouth, a breath before the first gulp)
    if (this.rec('can-open', CAN_LEVEL)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // The tab: a sharp tick with a thin metallic ring behind it
    this.noise(0.025, 'bandpass', 3400, 0.3, true, 4);
    this.tone('triangle', 2600, 1500, 0.07, 0.05);
    // Escaping gas, fading over half a second
    this.noise(0.55, 'highpass', 5000, 0.13);
    // Foam keeps ticking after the hiss has gone. Scattered in time, because
    // evenly spaced ticks read as a machine rather than bubbles.
    for (let i = 0; i < 7; i++) {
      const at = t + 0.08 + Math.random() * 0.5;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 1.6 + Math.random();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 4500 + Math.random() * 3500;
      f.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.04 + Math.random() * 0.03, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
      src.connect(f).connect(g).connect(this.sfxBus);
      src.start(at, Math.random());
      src.stop(at + 0.08);
    }
  }

  /**
   * One swallow. A glug is an air column, so it climbs in pitch as the can
   * empties — `index` says which gulp this is, and that alone is what keeps
   * three in a row from sounding like the same sample three times.
   */
  gulp(index = 0): void {
    const rise = 1 + index * 0.17;
    this.tone('sine', 92 * rise, 235 * rise, 0.11, 0.17);
    this.noise(0.06, 'lowpass', 620, 0.08);
    this.tone('sine', 150, 70, 0.09, 0.06); // the throat, under the can
  }

  /**
   * Crushing the empty. Thin aluminium doesn't thud, it buckles: a run of
   * irregular creases, each a short bright crackle, over one dull give.
   */
  canCrush(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.noise(0.13, 'lowpass', 480, 0.4);
    for (let i = 0; i < 9; i++) {
      const at = t + Math.random() * 0.22;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = 1.2 + Math.random() * 1.2;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1100 + Math.random() * 2600;
      f.Q.value = 2 + Math.random() * 2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22 + Math.random() * 0.18, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03 + Math.random() * 0.04);
      src.connect(f).connect(g).connect(this.sfxBus);
      src.start(at, Math.random());
      src.stop(at + 0.1);
    }
  }

  /** The empty landing and rolling off: light, tinny, hollow. */
  canClatter(distance: number): void {
    const a = this.atten(distance, 20) * 0.8 + 0.15;
    this.noise(0.05, 'bandpass', 2600, 0.34 * a, true, 2);
    this.tone('triangle', 1900, 1400, 0.12, 0.1 * a);
    this.noise(0.3, 'bandpass', 3400, 0.12 * a, true, 3);
  }

  /**
   * Legs swinging through the air. A whoosh is a moving resonance rather
   * than a noise burst — the band sweeps up as the boots accelerate past
   * your ear and back down as they go away — so it's built by hand instead
   * of going through noise(), which can't move its filter.
   */
  kickWhoosh(): void {
    this.whoosh(0.26, 280, 1500, 360, 0.5, 1.6);
  }

  /** A strap's velcro torn open and pressed home: a crackling rip. */
  velcro(): void {
    if (!this.ctx) return;
    for (let i = 0; i < 9; i++) {
      setTimeout(() => this.noise(0.022 + Math.random() * 0.02, 'bandpass', 2200 + Math.random() * 1800, 0.1 + Math.random() * 0.06, true, 1.5), i * 21 + Math.random() * 9);
    }
  }

  /** A helmet's shell knocked on: hollow, plastic. */
  helmetKnock(): void {
    this.tone('triangle', 340, 220, 0.09, 0.22);
    this.noise(0.05, 'bandpass', 900, 0.16, true, 2);
  }

  /** Small metal on metal: a grenade's pin ring, a buckle. */
  clink(): void {
    this.tone('sine', 3400, 3300, 0.12, 0.08);
    this.tone('sine', 4700, 4600, 0.08, 0.05);
  }

  /** Something pushed down into a trouser pocket: two soft brushes of cloth. */
  pocket(): void {
    if (!this.ctx) return;
    this.whoosh(0.22, 260, 900, 300, 0.16, 0.9);
    setTimeout(() => this.noise(0.16, 'bandpass', 700, 0.08, true, 0.8), 140);
  }

  /** Something new in the inventory: a short bright rise of two notes. */
  itemGet(): void {
    this.tone('sine', 660, 660, 0.16, 0.09);
    setTimeout(() => this.tone('sine', 990, 990, 0.32, 0.09), 110);
    setTimeout(() => this.tone('triangle', 1980, 1980, 0.22, 0.025), 110);
  }

  /** Time slowing right down (Level 18's roof): a long sweep falling away under a deep boom. */
  timeSlow(): void {
    this.tone('sine', 190, 34, 1.6, 0.55);
    this.tone('triangle', 95, 30, 1.2, 0.18);
    this.whoosh(1.3, 2600, 900, 120, 0.4, 1.1);
    this.noise(1.1, 'lowpass', 140, 0.5, true, 1);
  }

  /** Time snapping back: a hard rush rising, a thump under it. */
  timeSnap(): void {
    this.whoosh(0.45, 160, 3200, 900, 0.55, 1.4);
    this.tone('sine', 46, 120, 0.3, 0.5);
    this.noise(0.2, 'lowpass', 400, 0.6, true, 1);
  }

  /** One slow heartbeat, heard in the head: lub-dub. */
  heartbeat(): void {
    this.tone('sine', 64, 38, 0.17, 0.75);
    setTimeout(() => this.tone('sine', 58, 34, 0.15, 0.5), 190);
  }

  /** A blade drawn fast through the air: a thin bright whoosh with a ring of steel on it. */
  knifeSlash(): void {
    this.whoosh(0.16, 1400, 5200, 1800, 0.3, 2.2);
    this.tone('sine', 4200, 6100, 0.09, 0.035);
  }

  /** The blade through him: a wet cut and the give of the body behind it. */
  bladeHit(): void {
    this.noise(0.05, 'bandpass', 2400, 0.26, true, 1.6);
    this.noise(0.12, 'lowpass', 700, 0.42);
    this.tone('sine', 150, 48, 0.15, 0.34);
    this.noise(0.22, 'bandpass', 520, 0.12, true, 1.1);
  }

  /** A credit chip picked up: a bright two-note metallic tick. */
  creditGet(): void {
    this.tone('triangle', 1760, 1760, 0.07, 0.07);
    this.noise(0.03, 'highpass', 6000, 0.05);
    setTimeout(() => this.tone('sine', 2640, 2640, 0.2, 0.07), 60);
    setTimeout(() => this.tone('sine', 5280, 5280, 0.12, 0.015), 60);
  }

  /** Window blinds: the slats ticking up on to each other as the cord's pulled, or let go of all at once and clacking down. */
  blinds(dist: number, up: boolean): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.5, 0.2);
    const r = Math.random;
    const dur = up ? 0.95 : 0.3;
    const n = up ? 13 : 18;
    for (let i = 0; i < n; i++) {
      const at = (up ? i / n : Math.sqrt(i / n)) * dur + r() * 0.015;
      this.burst(out, { at, D: 0.02, type: 'bandpass', f: 2300 + r() * 1900, q: 3, gain: up ? 0.09 : 0.17, attack: 0.001 });
    }
    if (!up) {
      this.burst(out, { at: dur, D: 0.07, type: 'bandpass', f: 1300, q: 1, gain: 0.45, attack: 0.001 });
      this.burst(out, { at: dur + 0.09, D: 0.04, type: 'bandpass', f: 1700, q: 1.5, gain: 0.16, attack: 0.001 });
    }
  }

  /** A button on the vending machine's panel. */
  vendClick(): void {
    this.noise(0.018, 'bandpass', 3200, 0.16, true, 2);
    this.tone('square', 1200, 1100, 0.035, 0.018);
  }

  /** Not enough credits: a short low double buzz. */
  vendDenied(): void {
    this.tone('square', 150, 140, 0.09, 0.05);
    setTimeout(() => this.tone('square', 150, 140, 0.12, 0.05), 120);
  }

  /** The can coming off its coil and down into the tray: a whirr, a drop, a thump and a rattle. */
  vendDrop(): void {
    this.noise(0.45, 'bandpass', 380, 0.09, false, 3);
    this.tone('sawtooth', 96, 92, 0.42, 0.025);
    setTimeout(() => {
      this.noise(0.12, 'lowpass', 300, 0.5);
      this.tone('sine', 120, 52, 0.18, 0.45);
      this.noise(0.06, 'bandpass', 2400, 0.12, true, 3);
    }, 470);
    setTimeout(() => this.noise(0.05, 'bandpass', 1700, 0.1, true, 4), 590);
    setTimeout(() => this.noise(0.04, 'bandpass', 2100, 0.06, true, 4), 660);
  }

  /** A drink taking hold: a rising swell. */
  boostOn(amped: boolean): void {
    if (amped) {
      this.tone('sawtooth', 70, 420, 0.7, 0.08);
      this.tone('square', 140, 840, 0.7, 0.03);
      this.noise(0.6, 'bandpass', 4200, 0.08, true, 2);
    } else {
      this.tone('sine', 220, 660, 0.55, 0.12);
      this.tone('triangle', 330, 990, 0.55, 0.05);
    }
  }

  /** A drink wearing off. */
  boostOff(): void {
    this.tone('sine', 520, 180, 0.5, 0.08);
  }

  /**
   * Two flat hands slammed together hard enough to shove the air: the slap of
   * palm on palm, the thump of it in the chest, and the rush of air and dust
   * going out ahead. No thunder: short, dry and gone.
   */
  dustClap(): void {
    // The slap: a short, bright crack of skin on skin
    this.noise(0.03, 'bandpass', 2200, 1.0, true, 1.2);
    this.noise(0.06, 'highpass', 1200, 0.45);
    // The thump
    this.tone('sine', 140, 45, 0.28, 0.85);
    this.tone('triangle', 75, 38, 0.4, 0.35);
    // The air going out, falling in pitch as it goes, and the grit in it
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(220, t + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + 0.75);
    this.noise(0.5, 'lowpass', 260, 0.35);
    this.noise(0.4, 'bandpass', 4200, 0.06, true, 0.7);
  }

  /** A fist going past: shorter and higher than legs. */
  /**
   * An office's air: the vents, low and steady, under everything. `set(k)` is
   * how much of the floor he's in (0 in the lobby, 1 among the desks). (The
   * voices are the people's own: hiss swelling and falling to stand in for a
   * crowd of them came out as boots, marching.)
   */
  officeRoom(): { set(k: number): void; stop(): void } {
    return this.steadyAir([[320, 0.05]], 0.75, 0.25);
  }

  /** A fan stood blowing: its rush, and the motor under it. `set(k)` how near. */
  fanHum(): { set(k: number): void; stop(): void } {
    return this.steadyAir([[900, 0.09], [210, 0.12]], 0, 1);
  }

  /** Wind and sand at the glass, from inside: `set(k)` how hard, how near. */
  sandWind(): { set(k: number): void; stop(): void } {
    return this.steadyAir([[260, 0.3], [620, 0.09], [5200, 0.018]], 0, 1, 1.1);
  }

  /** Noise with nothing going on in it: a layer per [lowpass, gain], as loud as `floor + k * reach`. */
  private steadyAir(layers: [number, number][], floor: number, reach: number, ease = 0.5): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const srcs = layers.map(([f, gain], i) => {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      n.loop = true;
      n.playbackRate.value = 1 - i * 0.13;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = gain;
      n.connect(lp).connect(g).connect(out);
      n.start(0, Math.random());
      return n;
    });
    let alive = true;
    return {
      set: (k: number): void => {
        if (alive) out.gain.setTargetAtTime(floor + reach * Math.max(0, Math.min(1, k)), ctx.currentTime, ease);
      },
      stop: (): void => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        for (const x of srcs) x.stop(ctx.currentTime + 1.5);
      }
    };
  }

  /** A fist on a glass door, from the other side of it: the pane booming, the frame and its handles rattling. */
  glassPound(dist: number, pan = 0, strength = 1): void {
    if (!this.ctx) return;
    const a = this.atten(dist, 30);
    if (a <= 0.02) return;
    const out = this.place(this.ctx, dist, 1.15 * a * strength, 0.28, pan);
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [f0, f1, D, g] of [[118, 64, 0.26, 0.6], [236, 190, 0.13, 0.22]] as const) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f0 * (0.95 + Math.random() * 0.1), t);
      o.frequency.exponentialRampToValueAtTime(f1, t + D);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.exponentialRampToValueAtTime(g, t + 0.005);
      e.gain.exponentialRampToValueAtTime(0.0001, t + D);
      o.connect(e).connect(out);
      o.start(t);
      o.stop(t + D + 0.03);
    }
    this.burst(out, { D: 0.05, type: 'bandpass', f: 760, q: 1.2, gain: 0.4, attack: 0.002 });
    for (let i = 0; i < 4; i++) this.burst(out, { at: 0.03 + i * 0.034 + Math.random() * 0.01, D: 0.03, type: 'bandpass', f: 2300 + Math.random() * 900, q: 5, gain: 0.16 * (1 - i * 0.2), attack: 0.002 });
  }

  /**
   * Somebody screaming out in the storm, through the glass. 'help' is the
   * word: a breath of H, the vowel, the L closing over it, and the lips
   * shutting on the P; 'aah' just goes on for `D` seconds, falling away.
   */
  stormScream(kind: 'help' | 'aah', dist: number, pan = 0, base = 210, D = 0.75): void {
    if (!this.ctx) return;
    const a = this.atten(dist, 60);
    if (a <= 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.place(ctx, dist, 0.95 * a, 0.3, pan);
    const thru = ctx.createBiquadFilter();
    thru.type = 'lowpass';
    thru.frequency.value = 2900;
    thru.connect(out);
    const help = kind === 'help';
    const h = help ? 0.07 : 0.02;
    const end = t + h + D;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.setValueAtTime(0.0001, t + h * 0.6);
    amp.gain.exponentialRampToValueAtTime(0.55, t + h + 0.05);
    amp.gain.setValueAtTime(0.55, t + h + D * 0.62);
    if (help) {
      amp.gain.exponentialRampToValueAtTime(0.26, end - 0.05);
      amp.gain.exponentialRampToValueAtTime(0.0001, end);
    } else amp.gain.exponentialRampToValueAtTime(0.0001, end);
    amp.connect(thru);
    // [at the start, held, closing on the L]
    const bands: [number, number, number, number, number][] = help
      ? [[560, 640, 420, 5, 1], [1700, 1780, 980, 7, 0.75], [2550, 2600, 2650, 8, 0.35]]
      : [[760, 860, 700, 5, 1], [1250, 1320, 1120, 6, 0.8], [2700, 2750, 2600, 8, 0.35]];
    const throat = ctx.createGain();
    for (const [f0, f1, f2, q, g] of bands) {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.Q.value = q;
      b.frequency.setValueAtTime(f0, t);
      b.frequency.linearRampToValueAtTime(f1, t + h + 0.08);
      b.frequency.setValueAtTime(f1, t + h + D * 0.6);
      b.frequency.linearRampToValueAtTime(f2, t + h + D * 0.86);
      const e = ctx.createGain();
      e.gain.value = g;
      throat.connect(b).connect(e).connect(amp);
    }
    const vib = ctx.createOscillator();
    vib.frequency.value = 7.2;
    const deep = ctx.createGain();
    deep.gain.value = base * 0.06;
    vib.connect(deep);
    vib.start(t);
    vib.stop(end + 0.05);
    for (const detune of [-8, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = detune;
      o.frequency.setValueAtTime(base * 1.25, t);
      o.frequency.exponentialRampToValueAtTime(base * 1.95, t + h + 0.12);
      o.frequency.exponentialRampToValueAtTime(base * 1.75, t + h + D * 0.6);
      o.frequency.exponentialRampToValueAtTime(base * (help ? 1.3 : 0.95), end);
      deep.connect(o.frequency);
      o.connect(throat);
      o.start(t);
      o.stop(end + 0.05);
    }
    this.burst(thru, { D: 0.12, type: 'bandpass', f: 1500, q: 0.8, gain: 0.25, attack: 0.02 });
    this.burst(thru, { at: h, D: D * 0.9, type: 'bandpass', f: 1900, q: 0.8, gain: 0.09, attack: 0.05 });
    if (help) this.burst(thru, { at: h + D + 0.05, D: 0.06, type: 'bandpass', f: 900, q: 0.7, gain: 0.3, attack: 0.002 });
  }

  /** A sheet of paper snatched up by a draught, or off a pile. */
  paperFlick(dist = 0): void {
    if (!this.ctx) return;
    const a = this.atten(dist, 12);
    if (a <= 0.02) return;
    const out = this.place(this.ctx, dist, 0.4 * a, 0.1);
    for (let i = 0; i < 5; i++) this.burst(out, { at: i * 0.045 + Math.random() * 0.03, D: 0.05 + Math.random() * 0.05, type: 'bandpass', f: 2600 + Math.random() * 2600, q: 0.9, gain: 0.35 - i * 0.05, attack: 0.006 });
  }

  /** A desk phone ringing, twice: the warble of two tones flipping fast, `distance` metres off. */
  phoneRing(distance: number): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 30);
    if (a <= 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const at of [0, 0.55]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1180, t + at);
      // flip between the two tones 20 times a second
      for (let i = 0; i < 8; i++) o.frequency.setValueAtTime(i % 2 ? 1380 : 1180, t + at + i * 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.05 * a, t + at + 0.01);
      g.gain.setValueAtTime(0.05 * a, t + at + 0.38);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.42);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800 + 2400 * a;
      o.connect(lp).connect(g).connect(this.sfxBus);
      o.start(t + at);
      o.stop(t + at + 0.45);
    }
  }

  /** A burst of typing at a desk `distance` metres off. */
  keyClatter(distance: number): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 9);
    if (a <= 0.02) return;
    const n = 3 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      setTimeout(() => this.noise(0.018, 'highpass', 2600 + Math.random() * 1600, 0.05 * a, true, 0.8), i * (55 + Math.random() * 70));
    }
  }

  /** A security gate's glass flaps swinging back into their cabinets, and the beep that let him through. */
  gateOpen(): void {
    this.tone('square', 1320, 1320, 0.07, 0.05);
    setTimeout(() => this.tone('square', 1760, 1760, 0.09, 0.05), 80);
    this.noise(0.35, 'bandpass', 700, 0.08, true, 1.4);
    this.tone('sine', 140, 90, 0.3, 0.06);
  }

  /** Card refused: a short low buzz. */
  gateRefuse(): void {
    this.tone('square', 220, 200, 0.22, 0.05);
  }

  punchSwish(): void {
    this.whoosh(0.13, 700, 2400, 900, 0.32, 1.3);
  }

  /** A band of noise swept from f0 up to fPeak and back down to f1 over D, loudest at the top. */
  private whoosh(D: number, f0: number, fPeak: number, f1: number, gain: number, q: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(fPeak, t + D * 0.45);
    f.frequency.exponentialRampToValueAtTime(f1, t + D);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + D * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + D);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + D + 0.05);
  }

  /**
   * Knuckles landing. The gut is a dull, deep thump with a slap of shirt on
   * top; the side of the head is the kill, so it cracks — a short bright
   * smack and a bony click over a harder low end.
   */
  punchImpact(head: boolean): void {
    if (head) {
      this.noise(0.05, 'bandpass', 1900, 0.34, true, 1.2);
      this.noise(0.02, 'highpass', 3200, 0.24);
      this.noise(0.1, 'lowpass', 520, 0.36);
      this.tone('sine', 190, 58, 0.14, 0.34);
    } else {
      this.noise(0.07, 'lowpass', 280, 0.55);
      this.tone('sine', 115, 42, 0.16, 0.42);
      this.noise(0.05, 'bandpass', 1300, 0.16, true, 1.4); // shirt
    }
  }

  /**
   * Both boots into a chest. Blunter and much heavier than a bullet's flesh
   * hit — the low end here is a whole body being moved, not a wound.
   */
  kickImpact(): void {
    this.noise(0.05, 'lowpass', 260, 0.58);
    this.noise(0.18, 'lowpass', 800, 0.26);
    this.tone('sine', 140, 34, 0.24, 0.45);
    this.noise(0.07, 'bandpass', 1500, 0.17, true, 1.5); // boot on cloth
  }

  // ---- A fight with the world nearly stopped (the laboratory's)

  /**
   * A blow landing in slow motion: the smack of it pulled out into a smear, a
   * huge soft boom sinking away under it, and the wet of it after.
   */
  slowBlow(heavy = 1): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.85, 0.45);
    this.partial(out, { D: 1.7, type: 'sine', f: 104, f1: 24, glide: 1.2, gain: 0.9 * heavy, attack: 0.004 });
    this.partial(out, { D: 0.9, type: 'triangle', f: 62, f1: 30, gain: 0.35 * heavy, attack: 0.01 });
    this.burst(out, { D: 0.05, type: 'bandpass', f: 1900, q: 1, gain: 0.6, attack: 0.001 });
    this.burst(out, { D: 0.75, type: 'lowpass', f: 1500, f1: 110, gain: 0.55, attack: 0.006, rate: 0.45 });
    // Bone and teeth, a long way down
    for (let i = 0; i < 4; i++) this.burst(out, { at: 0.03 + i * 0.055 + Math.random() * 0.03, D: 0.06, type: 'bandpass', f: 520 + Math.random() * 500, q: 5, gain: 0.3, attack: 0.002, rate: 0.4 });
    for (let i = 0; i < 9; i++) this.burst(out, { at: 0.12 + Math.random() * 0.8, D: 0.09, type: 'bandpass', f: 380 + Math.random() * 900, q: 2.5, gain: 0.1 + Math.random() * 0.1, attack: 0.006, rate: 0.4 });
  }

  /** A fist going by his ear, slowly: a long low gust, across from one side to the other. */
  fistPast(side = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.8, 0.1, side * 0.6);
    this.burst(out, { D: 0.95, type: 'bandpass', f: 120, f1: 460, q: 0.8, gain: 0.8, attack: 0.5, rate: 0.5 });
    this.partial(out, { D: 0.9, type: 'sine', f: 70, f1: 46, gain: 0.3, attack: 0.45 });
  }

  /** Somebody roaring in slow motion: his voice dragged down two octaves, spit rattling in it. */
  slowRoar(D = 1.6, level = 1, side = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.5 * level, 0.35, side * 0.5);
    const f = 50 + Math.random() * 12;
    this.partial(out, { D, type: 'sawtooth', f: f * 0.8, f1: f * 0.62, gain: 0.34, attack: D * 0.3 });
    this.partial(out, { D, type: 'sawtooth', f: f * 1.21, f1: f * 0.9, gain: 0.2, attack: D * 0.25 });
    this.burst(out, { D, type: 'bandpass', f: 330, f1: 210, q: 1.6, gain: 0.5, attack: D * 0.3, rate: 0.5 });
    const n = Math.floor(D / 0.075);
    for (let i = 0; i < n; i++) this.burst(out, { at: i * 0.075 + Math.random() * 0.03, D: 0.05, type: 'bandpass', f: 420 + Math.random() * 380, q: 3, gain: 0.16 * Math.sin((Math.PI * i) / n), attack: 0.004, rate: 0.6 });
  }

  /** Spit landing: on the floor, or (`near`) on his own face. */
  spitSplat(size = 1, near = false): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, near ? 0 : 2, near ? 0.4 : 0.16, 0.08);
    this.burst(out, { D: 0.05 + 0.04 * size, type: 'bandpass', f: 1500 - 500 * Math.min(1, size), f1: 420, q: 1.4, gain: 0.6, attack: 0.001 });
    this.partial(out, { D: 0.05, type: 'sine', f: 420, f1: 150, gain: 0.3 * size, attack: 0.002 });
    this.burst(out, { at: 0.045, D: 0.05, type: 'bandpass', f: 1900, q: 4, gain: 0.16, attack: 0.002 });
  }

  /** Breath dragged in and out through a mouthful of spit, close to. */
  slaver(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.3, 0.05);
    const D = 0.6 + Math.random() * 0.3;
    this.burst(out, { D, type: 'bandpass', f: 700 + Math.random() * 300, f1: 1500, q: 0.8, gain: 0.35, attack: D * 0.5 });
    this.partial(out, { D: D * 0.8, type: 'sawtooth', f: 88, f1: 70, gain: 0.08, attack: 0.1 });
    for (let i = 0; i < 10; i++) this.burst(out, { at: 0.05 + Math.random() * D * 0.8, D: 0.03, type: 'bandpass', f: 600 + Math.random() * 1300, q: 5, gain: 0.2, attack: 0.002 });
  }

  /** A needle snapped off in a floor tile. */
  needleSnap(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.7, 0.2, -0.5);
    this.burst(out, { D: 0.03, type: 'highpass', f: 3000, gain: 0.7, attack: 0.001 });
    for (const f of [2600, 4100, 6900]) this.partial(out, { D: 0.22 + Math.random() * 0.1, type: 'sine', f, gain: 0.16, attack: 0.001 });
    this.partial(out, { D: 0.12, type: 'sine', f: 210, f1: 80, gain: 0.5, attack: 0.002 });
    for (let i = 0; i < 6; i++) this.burst(out, { at: 0.05 + Math.random() * 0.3, D: 0.02, type: 'bandpass', f: 3500 + Math.random() * 3000, q: 6, gain: 0.2, attack: 0.001 });
  }

  /**
   * Ravi's own back hitting the floor. No attenuation on this one: it is
   * happening to the player, not somewhere across the room.
   */
  backLanding(): void {
    this.noise(0.09, 'lowpass', 200, 0.4);
    this.tone('sine', 95, 28, 0.3, 0.32);
    this.noise(0.24, 'bandpass', 900, 0.13, true, 1.2); // the jacket
  }

  /** A boot dragging for purchase — him rolling up off the floor. */
  scuff(): void {
    this.noise(0.22, 'bandpass', 1400, 0.28, true, 1.1);
    this.noise(0.1, 'lowpass', 600, 0.2);
  }

  uiBeep(high = false): void {
    this.tone('square', high ? 1150 : 740, high ? 1150 : 740, 0.06, 0.06);
  }

  /** A mouse button on one of the computers: down and up. */
  mouseClick(): void {
    if (this.rec('mouse-click', CLICK_LEVEL)) return;
    this.knobClick();
  }

  /** A small plastic tick: the car radio's knob. */
  knobClick(): void {
    this.noise(0.025, 'highpass', 3800, 0.1, true, 0.7);
    this.tone('square', 2400, 1800, 0.012, 0.012);
  }

  /** The desktop's "you can't do that": a soft two-note chime. */
  osDing(): void {
    this.tone('sine', 880, 880, 0.35, 0.07);
    setTimeout(() => this.tone('sine', 660, 660, 0.45, 0.07), 90);
  }

  /** A cologne's cap thumbed off: a tight plastic pop and a little tick as it goes. */
  capFlick(): void {
    this.tone('triangle', 1250, 620, 0.05, 0.16);
    this.noise(0.03, 'bandpass', 3200, 0.14, true, 2.5);
    setTimeout(() => this.tone('sine', 2600, 2500, 0.04, 0.04), 70);
  }

  /** One press of a cologne's atomiser: a short, fine hiss, with a click of the pump under it. */
  perfumeSpray(): void {
    this.tone('square', 1900, 1500, 0.01, 0.02);
    this.noise(0.24, 'highpass', 6200, 0.16, true, 0.35);
    this.noise(0.18, 'bandpass', 9000, 0.06, true, 0.6);
  }

  /** A cologne found: a bright sparkling run up, and a spritz. */
  cologneGet(): void {
    [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => this.tone('sine', f, f, 0.4, 0.07), i * 70));
    setTimeout(() => this.tone('triangle', 3136, 3136, 0.5, 0.02), 280);
    setTimeout(() => this.noise(0.35, 'highpass', 5000, 0.09, true, 0.5), 60);
  }

  bodyThud(distance: number): void {
    const a = this.atten(distance, 25) * 0.8 + 0.1;
    this.noise(0.12, 'lowpass', 180, 0.35 * a);
  }

  // ------------------------------------------------------------------ MUSIC

  /**
   * Muffled lo-fi beat "leaking from the guard's headphones": heavily
   * low-passed chords, dusty vinyl crackle, soft kick/snare at 72 BPM.
   */
  /**
   * Menu music: the mp3 in public/audio on loop, routed through the music
   * bus so the volume sliders still apply. Falls back to the old procedural
   * lo-fi mix if the file can't be played.
   */
  private menuTrack: HTMLAudioElement | null = null;
  private menuTrackSource: MediaElementAudioSourceNode | null = null;
  /** The menu's song, and where in it the menu plays it from (and loops back to). */
  private static readonly MENU_SONG = 'audio/menu-party.mp3';
  private static readonly MENU_FROM = 47;

  /** The menu song's element: from MENU_FROM, and round to it again at the end. */
  private menuElement(): HTMLAudioElement {
    if (this.menuTrack) return this.menuTrack;
    const el = new Audio(`${AudioManager.MENU_SONG}#t=${AudioManager.MENU_FROM}`);
    el.preload = 'auto';
    el.addEventListener('ended', () => {
      el.currentTime = AudioManager.MENU_FROM;
      void el.play().catch(() => {});
    });
    el.onerror = () => {
      // File missing or undecodable — fall back to the synth mix
      this.menuTrack = null;
      this.startSynthMenuMusic();
    };
    this.menuTrack = el;
    return el;
  }

  /**
   * The menu song the moment the page is up, before anything's been clicked:
   * played straight off its element (the audio graph can't be made yet).
   * Where the browser won't play sound before the player's touched the page,
   * it starts on the first click or key instead. Once the graph is up
   * (startMenuMusic) the song's routed through it, the volume sliders and
   * ?mute with it.
   */
  prestartMenuMusic(): void {
    const el = this.menuElement();
    if (AudioManager.muted()) el.muted = true;
    const go = (): void => {
      if (!el.paused) return;
      void el.play().catch(() => {});
    };
    void el.play().catch(() => {
      const once = (): void => {
        go();
        window.removeEventListener('pointerdown', once, true);
        window.removeEventListener('keydown', once, true);
      };
      window.addEventListener('pointerdown', once, true);
      window.addEventListener('keydown', once, true);
    });
  }

  /** True while either the mp3 or the fallback synth mix is actually going. */
  get menuMusicPlaying(): boolean {
    return (this.menuTrack !== null && !this.menuTrack.paused) || this.musicTimer !== null;
  }

  /**
   * A fluorescent tube striking, or failing to. Mains hum with its odd
   * harmonics — that is what makes it read as electrical rather than musical —
   * plus a band of ballast rattle over the top.
   */
  fluorescentBuzz(duration = 0.32, gain = 0.42): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    bus.gain.setValueAtTime(gain, t + duration * 0.75);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    bus.connect(this.sfxBus);

    for (const [f, g] of [[120, 1], [240, 0.42], [360, 0.3], [600, 0.15]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f * (0.99 + Math.random() * 0.02);
      const og = ctx.createGain();
      og.gain.value = g * 0.22;
      o.connect(og).connect(bus);
      o.start(t);
      o.stop(t + duration + 0.05);
    }
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 3100;
    nf.Q.value = 7;
    const ng = ctx.createGain();
    ng.gain.value = 0.14;
    n.connect(nf).connect(ng).connect(bus);
    n.start(t);
    n.stop(t + duration + 0.05);
  }

  /**
   * A floor's worth of electrics letting go: the hum slides down an octave and
   * a half while the top end is filtered off it, and a couple of contactors
   * drop out on the way.
   */
  powerDown(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.5, t);
    bus.gain.setValueAtTime(0.44, t + 1.5);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + 2.7);
    bus.connect(this.sfxBus);

    for (const base of [110, 163]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 0.2, t + 2.5);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(2400, t);
      f.frequency.exponentialRampToValueAtTime(160, t + 2.5);
      const g = ctx.createGain();
      g.gain.value = 0.2;
      o.connect(f).connect(g).connect(bus);
      o.start(t);
      o.stop(t + 2.8);
    }
    // Contactors dropping out, a beat apart
    for (const at of [0.06, 0.9]) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 220;
      nf.Q.value = 2.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.5, t + at);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.16);
      n.connect(nf).connect(ng).connect(this.sfxBus);
      n.start(t + at);
      n.stop(t + at + 0.2);
    }
  }

  /** Latch, swing, and the handle settling back. */
  doorOpen(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // Latch
    this.noise(0.04, 'bandpass', 2600, 0.34);
    this.tone('square', 1400, 700, 0.05, 0.09);
    // The leaf swinging — filtered noise sweeping down as it opens
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(900, t + 0.06);
    f.frequency.exponentialRampToValueAtTime(260, t + 0.75);
    f.Q.value = 3.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    n.connect(f).connect(g).connect(this.sfxBus);
    n.start(t + 0.06);
    n.stop(t + 0.85);
  }

  /** The chime a lift gives when it arrives: two soft sine notes. */
  elevatorDing(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [f, at] of [[1318, 0], [1046, 0.22]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.28, t + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 1.1);
      o.connect(g).connect(this.sfxBus);
      o.start(t + at);
      o.stop(t + at + 1.2);
    }
  }

  /** Lift doors running along their track: a low rumble with a thump at the end. */
  elevatorDoors(seconds = 1.1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 340;
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.12);
    g.gain.setValueAtTime(0.16, t + seconds - 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    n.connect(f).connect(g).connect(this.sfxBus);
    n.start(t);
    n.stop(t + seconds + 0.05);
    // The leaves meeting
    const k = ctx.createBufferSource();
    k.buffer = this.noiseBuffer;
    const kf = ctx.createBiquadFilter();
    kf.type = 'lowpass';
    kf.frequency.value = 420;
    const kg = ctx.createGain();
    kg.gain.setValueAtTime(0.0001, t + seconds - 0.04);
    kg.gain.exponentialRampToValueAtTime(0.34, t + seconds);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.18);
    k.connect(kf).connect(kg).connect(this.sfxBus);
    k.start(t + seconds - 0.04);
    k.stop(t + seconds + 0.2);
  }

  /**
   * The car moving: motor hum and cable rumble, rising in at the start and
   * dying away at the end.
   */
  elevatorRide(seconds = 2.6): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.3, t + 0.5);
    bus.gain.setValueAtTime(0.3, t + seconds - 0.6);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    bus.connect(this.sfxBus);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(58, t);
    o.frequency.linearRampToValueAtTime(66, t + seconds * 0.5);
    o.frequency.linearRampToValueAtTime(52, t + seconds);
    const of = ctx.createBiquadFilter();
    of.type = 'lowpass';
    of.frequency.value = 260;
    const og = ctx.createGain();
    og.gain.value = 0.5;
    o.connect(of).connect(og).connect(bus);
    o.start(t);
    o.stop(t + seconds + 0.05);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 180;
    const ng = ctx.createGain();
    ng.gain.value = 0.55;
    n.connect(nf).connect(ng).connect(bus);
    n.start(t);
    n.stop(t + seconds + 0.05);
  }

  /**
   * A short arc across the water: a hard snap of broadband noise with a buzz
   * under it, quieter the further off it is.
   */
  private lastCrackle = -9;
  electricCrackle(distance: number): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 16);
    if (a < 0.03) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // (a dozen things spitting at once is one crackle, not a dozen)
    if (t - this.lastCrackle < 0.28) return;
    this.lastCrackle = t;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.playbackRate.value = 1.6;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2200;
    const g = ctx.createGain();
    const len = 0.06 + Math.random() * 0.1;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32 * a, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(f).connect(g).connect(this.sfxBus);
    n.start(t, Math.random() * 1.5);
    n.stop(t + len + 0.02);
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 110 + Math.random() * 60;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.06 * a, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(og).connect(this.sfxBus);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** Stepping into it: a loud sustained buzz that chokes off. */
  electrocute(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.6, t + 0.01);
    bus.gain.setValueAtTime(0.55, t + 0.55);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    bus.connect(this.sfxBus);
    for (const f of [120, 180, 240]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 0.8, t + 0.8);
      const g = ctx.createGain();
      g.gain.value = 0.18;
      o.connect(g).connect(bus);
      o.start(t);
      o.stop(t + 0.9);
    }
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 3400;
    nf.Q.value = 2;
    const ng = ctx.createGain();
    ng.gain.value = 0.35;
    n.connect(nf).connect(ng).connect(bus);
    n.start(t);
    n.stop(t + 0.9);
  }

  /**
   * A seized lever being forced: a low metal groan that wanders in pitch as
   * it binds and gives, with a scrape of grit in the pivot over it and a
   * couple of high squeals where it catches. Runs for `seconds`.
   */
  leverStrain(seconds = 1.4): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.5, t + 0.12);
    bus.gain.setValueAtTime(0.5, t + seconds - 0.15);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    bus.connect(this.sfxBus);
    // The groan: two detuned saws through a band that sweeps as it binds
    const steps = 24;
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) curve[i] = 260 + Math.random() * 340;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 5;
    band.frequency.setValueCurveAtTime(curve, t, seconds);
    band.connect(bus);
    for (const f of [68, 71.5]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 1.25, t + seconds);
      const g = ctx.createGain();
      g.gain.value = 0.34;
      o.connect(g).connect(band);
      o.start(t);
      o.stop(t + seconds + 0.05);
    }
    // Grit in the pivot
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 1300;
    nf.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.value = 0.12;
    n.connect(nf).connect(ng).connect(bus);
    n.start(t);
    n.stop(t + seconds + 0.05);
    // Where it catches and squeals
    for (const at of [seconds * 0.22, seconds * 0.63]) {
      const s = ctx.createOscillator();
      s.type = 'triangle';
      s.frequency.setValueAtTime(1150 + Math.random() * 300, t + at);
      s.frequency.linearRampToValueAtTime(900 + Math.random() * 250, t + at + 0.22);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t + at);
      sg.gain.exponentialRampToValueAtTime(0.07, t + at + 0.03);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.25);
      s.connect(sg).connect(bus);
      s.start(t + at);
      s.stop(t + at + 0.3);
    }
  }

  /** Ravi straining at something: a short voiced grunt with breath under it. */
  effortGrunt(strength = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = 0.32 + 0.12 * strength;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.32 * strength, t + 0.05);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + len);
    bus.connect(this.sfxBus);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(118, t);
    o.frequency.linearRampToValueAtTime(104, t + len);
    // A throaty vowel: one formant band, low-passed
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.value = 520;
    f1.Q.value = 2.2;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    o.connect(f1).connect(lp).connect(bus);
    o.start(t);
    o.stop(t + len + 0.05);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 900;
    nf.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0.25;
    n.connect(nf).connect(ng).connect(bus);
    n.start(t, Math.random());
    n.stop(t + len + 0.05);
  }

  /** The turn and the face behind him: a low hit with a sour high pair over it. */
  revealSting(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(64, t);
    boom.frequency.exponentialRampToValueAtTime(34, t + 1.1);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.75, t + 0.02);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    boom.connect(bg).connect(this.sfxBus);
    boom.start(t);
    boom.stop(t + 1.35);
    this.noise(0.5, 'lowpass', 380, 0.4);
    for (const f of [740, 784]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(g).connect(this.sfxBus);
      o.start(t);
      o.stop(t + 1.65);
    }
  }

  /**
   * A pistol across the side of the head, heard from inside it: a hard low
   * thud and a crack, and then the ringing that is all there is afterwards.
   * The ring goes straight to the master bus and takes `ring` seconds to die.
   */
  knockoutHit(ring = 4.5): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(110, t);
    thud.frequency.exponentialRampToValueAtTime(38, t + 0.28);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(1.0, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    thud.connect(tg).connect(this.sfxBus);
    thud.start(t);
    thud.stop(t + 0.36);
    this.noise(0.06, 'bandpass', 2300, 0.9, true, 1.2);
    this.noise(0.16, 'lowpass', 850, 0.8);
    // Tinnitus: one thin tone, and a second a hair off it that beats against it
    for (const [f, g0] of [[3720, 0.045], [3736, 0.03]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + 0.05);
      g.gain.exponentialRampToValueAtTime(g0, t + 0.3);
      g.gain.setValueAtTime(g0, t + ring * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ring);
      o.connect(g).connect(this.master);
      o.start(t + 0.05);
      o.stop(t + ring + 0.05);
    }
  }

  /** Coming round: the ringing again, quieter, fading out over `seconds`. */
  wakeRing(seconds = 5): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [f, g0] of [[3720, 0.028], [3738, 0.018]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(g0, t + 0.6);
      g.gain.setValueAtTime(g0, t + seconds * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      o.connect(g).connect(this.sfxBus);
      o.start(t);
      o.stop(t + seconds + 0.05);
    }
  }

  /** A low, dazed groan: a voiced tone sliding down through a dull vowel. */
  groan(strength = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = 0.9;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.26 * strength, t + 0.15);
    bus.gain.setValueAtTime(0.22 * strength, t + len * 0.6);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + len);
    bus.connect(this.sfxBus);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(112, t);
    o.frequency.linearRampToValueAtTime(92, t + len);
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(560, t);
    f1.frequency.linearRampToValueAtTime(380, t + len);
    f1.Q.value = 2.4;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    o.connect(f1).connect(lp).connect(bus);
    o.start(t);
    o.stop(t + len + 0.05);
  }

  /** Hands working at a knot: bursts of rough fibre scraping on fibre. */
  ropeWork(seconds = 1.2): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    for (let at = 0; at < seconds; at += 0.12 + Math.random() * 0.14) {
      const t = t0 + at;
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      n.playbackRate.value = 0.6 + Math.random() * 0.3;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900 + Math.random() * 900;
      f.Q.value = 1.2;
      const g = ctx.createGain();
      const len = 0.06 + Math.random() * 0.1;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      n.connect(f).connect(g).connect(this.sfxBus);
      n.start(t, Math.random());
      n.stop(t + len + 0.02);
    }
  }

  /** The last knot giving: a rope whipped out through a loop. */
  ropeFree(): void {
    if (!this.ctx) return;
    this.noise(0.18, 'bandpass', 1500, 0.3, true, 0.9);
    this.noise(0.08, 'highpass', 3000, 0.12);
  }

  /** A bare fist into a face: a meaty slap and a crack, and a thud under both. */
  punchHit(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.22);
    this.noise(0.07, 'bandpass', 1800, 0.85, true, 0.8);
    this.noise(0.03, 'highpass', 4200, 0.35);
    this.noise(0.12, 'lowpass', 600, 0.6);
  }

  /** An office chair shoved back hard on its castors. */
  chairScrape(distance = 0): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 24);
    if (a <= 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // (no two of them alike: how far it's shoved, and what it weighs)
    const D = 0.3 + Math.random() * 0.35;
    const k = 0.8 + Math.random() * 0.45;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(700 * k, t);
    f.frequency.exponentialRampToValueAtTime(320 * k, t + D);
    f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3 * a, t + D * 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + D * 1.15);
    n.connect(f).connect(g).connect(this.sfxBus);
    n.start(t, Math.random());
    n.stop(t + D * 1.2);
  }

  /**
   * A sheet of steel taking a blow: a boot, the floor, a wall. All of it dull:
   * what a big thin panel does is boom and buzz, and any clear note up high
   * in it sounds like dropped change. `size` 1 a vent's cover, 2 a door.
   */
  private sheet(dest: AudioNode, at: number, size: number, gain: number): void {
    const r = 0.92 + Math.random() * 0.16;
    this.burst(dest, { at, D: 0.03, type: 'bandpass', f: 1300 * r, q: 0.7, gain: 0.5 * gain, attack: 0.001 });
    this.partial(dest, { at, D: 0.1 + size * 0.07, type: 'sine', f: (190 / size) * r, f1: 78 / size, glide: 0.09, gain: 0.55 * gain, attack: 0.002 });
    // (the panel's own voice: noise through a few low, loose resonances, never a tone)
    for (const [f, q, g, D] of [[165, 5, 1.1, 0.2], [290, 6, 0.8, 0.15], [470, 6, 0.5, 0.11], [760, 4, 0.28, 0.07]] as const)
      this.burst(dest, { at: at + 0.002, D: D * (0.7 + size * 0.45), type: 'bandpass', f: (f * r * 1.5) / (0.5 + size * 0.5), q, gain: g * gain, attack: 0.002 });
    this.burst(dest, { at, D: 0.09 + size * 0.05, type: 'lowpass', f: 620, gain: 0.7 * gain });
  }

  /** A gangway of steel plates run back under its landing: a motor, and each plate knocking home. */
  gangwayBack(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.7, 0.2);
    this.burst(out, { D: 1.25, type: 'bandpass', f: 210, f1: 330, q: 5, gain: 0.8, attack: 0.12 });
    this.partial(out, { D: 1.2, type: 'sawtooth', f: 48, f1: 66, gain: 0.12, attack: 0.1 });
    this.sheet(out, 0, 1.8, 0.4);
    for (const at of [0.45, 0.78, 1.1]) this.sheet(out, at, 1.8, 0.6);
  }

  /**
   * A vent's cover knocked off or landing: the thin sheet buckling, and a
   * scrape of it after. `crawl`: somebody heavy going off down the duct
   * behind it, in hollow knocks.
   */
  ventRattle(distance: number, crawl = false): void {
    if (!this.ctx) return;
    const a = this.atten(distance, 20) * 0.8 + 0.2;
    const out = this.place(this.ctx, 0, 0.62 * a, 0.12);
    this.sheet(out, 0, 1, 1);
    this.sheet(out, 0.075 + Math.random() * 0.03, 0.8, 0.35);
    this.burst(out, { at: 0.03, D: 0.24, type: 'bandpass', f: 900, f1: 420, q: 0.9, gain: 0.22, attack: 0.03 });
    if (!crawl) return;
    // Knees and elbows in sheet metal, going away
    for (let i = 0; i < 6; i++) this.sheet(out, 0.45 + i * 0.26 + Math.random() * 0.05, 1.4, 0.42 * (1 - i / 7));
  }

  /** The breaker going over: a heavy mechanical clack. */
  breakerThrow(): void {
    if (!this.ctx) return;
    this.noise(0.09, 'lowpass', 900, 0.7);
    this.tone('square', 220, 70, 0.12, 0.22);
    this.noise(0.05, 'bandpass', 2600, 0.3);
  }

  /**
   * Power coming back to a floor: a rising hum as the plant spins up, with
   * relays pulling in along the way.
   */
  powerUp(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(0.4, t + 0.8);
    bus.gain.setValueAtTime(0.38, t + 2.2);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    bus.connect(this.sfxBus);
    for (const base of [55, 82]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base * 0.3, t);
      o.frequency.exponentialRampToValueAtTime(base, t + 2.0);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(200, t);
      f.frequency.exponentialRampToValueAtTime(1600, t + 2.0);
      const g = ctx.createGain();
      g.gain.value = 0.22;
      o.connect(f).connect(g).connect(bus);
      o.start(t);
      o.stop(t + 3.5);
    }
    for (const at of [0.3, 0.75, 1.3]) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 260;
      nf.Q.value = 2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.4, t + at);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.14);
      n.connect(nf).connect(ng).connect(this.sfxBus);
      n.start(t + at);
      n.stop(t + at + 0.16);
    }
  }

  startMenuMusic(): void {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const el = this.menuElement();
    if (!this.menuTrackSource) {
      // Route through the Web Audio graph (createMediaElementSource may only
      // be called once per element, so both are cached together). If it was
      // already going straight to the speakers, it carries on through here.
      this.menuTrackSource = this.ctx.createMediaElementSource(el);
      // (the mix is muffled, and under master and music both it came out quiet: driven hard into a compressor, so it's
      // loud and full at the default levels and still never clips)
      const lift = this.ctx.createGain();
      lift.gain.value = 3.2;
      const limit = this.ctx.createDynamicsCompressor();
      limit.threshold.value = -12;
      limit.knee.value = 8;
      limit.ratio.value = 12;
      limit.attack.value = 0.003;
      limit.release.value = 0.25;
      // (the compressor doesn't make up what it takes off: put back after it, with a hard ceiling on the end)
      const makeup = this.ctx.createGain();
      makeup.gain.value = 4.5;
      const ceiling = this.ctx.createDynamicsCompressor();
      ceiling.threshold.value = -0.5;
      ceiling.knee.value = 0;
      ceiling.ratio.value = 20;
      ceiling.attack.value = 0.001;
      ceiling.release.value = 0.1;
      // (and the master and music sliders' 80% each made up for, so at the defaults it comes out just under full scale)
      const level = this.ctx.createGain();
      level.gain.value = 1.4;
      this.menuTrackSource.connect(lift).connect(limit).connect(makeup).connect(ceiling).connect(level).connect(this.musicBus);
      el.muted = false;
    }
    if (!el.paused) return;
    void el.play().catch(() => {
      // Autoplay refused (no gesture yet) — the next unlock call retries
    });
  }

  private startSynthMenuMusic(): void {
    if (!this.ctx || this.musicTimer !== null) return;
    const ctx = this.ctx;

    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 640;
    muffle.Q.value = 0.4;
    muffle.connect(this.musicBus);

    // Continuous vinyl hiss
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    hiss.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'lowpass';
    hissFilter.frequency.value = 1200;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.012;
    hiss.connect(hissFilter).connect(hissGain).connect(this.musicBus);
    hiss.start();

    // Chord progression: Fmaj7 - Am7 - Dm7 - G7 (lo-fi staple)
    const chords = [
      [174.6, 220.0, 261.6, 329.6],
      [220.0, 261.6, 329.6, 392.0],
      [146.8, 174.6, 220.0, 261.6],
      [196.0, 246.9, 293.7, 349.2]
    ];
    const beat = 60 / 72; // seconds per beat
    this.musicStep = 0;

    const tick = () => {
      const t = ctx.currentTime + 0.03;
      const step = this.musicStep % 16; // 4 bars of 4 beats
      const bar = Math.floor(step / 4);

      // Chord pad on beat 1 of each bar
      if (step % 4 === 0) {
        for (const f of chords[bar]) {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004); // tape warble
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.045, t + 0.35);
          g.gain.exponentialRampToValueAtTime(0.0001, t + beat * 3.9);
          osc.connect(g).connect(muffle);
          osc.start(t);
          osc.stop(t + beat * 4);
        }
      }
      // Kick on 1 and 3
      if (step % 2 === 0) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(110, t);
        osc.frequency.exponentialRampToValueAtTime(42, t + 0.1);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.16, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        osc.connect(g).connect(muffle);
        osc.start(t);
        osc.stop(t + 0.25);
      }
      // Muffled snare on 2 and 4
      if (step % 2 === 1) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 900;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.05, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        src.connect(f).connect(g).connect(muffle);
        src.start(t, Math.random());
        src.stop(t + 0.2);
      }
      // Occasional vinyl pop
      if (Math.random() < 0.3) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const g = ctx.createGain();
        const pt = t + Math.random() * beat;
        g.gain.setValueAtTime(0.0, pt);
        g.gain.setValueAtTime(0.03, pt + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, pt + 0.02);
        src.connect(g).connect(this.musicBus);
        src.start(pt, Math.random());
        src.stop(pt + 0.03);
      }
      this.musicStep++;
    };

    tick();
    this.musicTimer = window.setInterval(tick, beat * 1000);
    this.musicTeardown = () => {
      try {
        hiss.stop();
      } catch {
        /* already stopped */
      }
      hiss.disconnect();
      hissGain.disconnect();
      muffle.disconnect();
    };
  }

  stopMenuMusic(): void {
    if (this.menuTrack) {
      this.menuTrack.pause();
      this.menuTrack.currentTime = AudioManager.MENU_FROM;
    }
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicTeardown?.();
    this.musicTeardown = null;
  }

  // ===================================================== Level 8: THE CAR PARK
  //
  // The General, the cars he throws, the engines, and the fight's music. These
  // are bigger than anything indoors and they pile on top of each other, so
  // they share some plumbing the older one-shots don't: place() gives each one
  // its distance level and a little air absorption, every one of them goes
  // through the soft-clipped lot bus, and the big ones send to the lot echo.
  // Distances are metres from the listener (the camera); 0 means "right here".

  private lotIn: GainNode | null = null;
  private echoIn: GainNode | null = null;
  private boss: { timer: number; out: GainNode } | null = null;
  /** A song on a seamless loop (the street's), and the decoded songs, kept. */
  private track: Track | null = null;
  /** The song's been left playing by a level that ended, for the next to go on with (settleTrackMusic). */
  private trackPassed = false;
  private tracks = new Map<string, Promise<AudioBuffer>>();
  private hallIR: AudioBuffer | null = null;

  /** The soft-clipped bus every Level 8 sound goes through (see softClipCurve). */
  private lotBus(ctx: AudioContext): GainNode {
    if (this.lotIn) return this.lotIn;
    const input = ctx.createGain();
    input.gain.value = 0.5; // the curve's ±1 covers ±2 of signal
    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    clip.oversample = '2x';
    input.connect(clip).connect(this.sfxBus);
    this.lotIn = input;
    return input;
  }

  /**
   * The car park's answer. Outdoors there's no reverb to speak of, but a slab
   * of office block on one side and a row of buildings over the road on the
   * other throw a big noise back as distinct slaps: the facade first, then the
   * far side of the lot, then a dark smear off everything else. That return is
   * most of what makes a crash sound like it happened in a big open space and
   * not inside your headphones. Built once, fed by sends.
   */
  private echoBus(ctx: AudioContext): GainNode {
    if (this.echoIn) return this.echoIn;
    const input = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 160; // the ground soaks up the low end; a slap is all mids
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    input.connect(hp).connect(lp);
    const out = ctx.createGain();
    out.connect(this.sfxBus);
    for (const [time, g] of [[0.085, 0.4], [0.21, 0.28], [0.38, 0.2]] as const) {
      const d = ctx.createDelay(1);
      d.delayTime.value = time;
      const dg = ctx.createGain();
      dg.gain.value = g;
      lp.connect(d).connect(dg).connect(out);
    }
    // The smear: one dark feedback loop, each pass duller than the last
    const tail = ctx.createDelay(1);
    tail.delayTime.value = 0.57;
    const dark = ctx.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 1300;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    lp.connect(tail);
    tail.connect(dark).connect(fb).connect(tail);
    const tg = ctx.createGain();
    tg.gain.value = 0.22;
    tail.connect(tg).connect(out);
    this.echoIn = input;
    return input;
  }

  /**
   * Where a Level 8 sound comes from. Its own gain (the distance level), then
   * — if it's any way off — a gentle low-pass that closes as the distance
   * grows, because air soaks up treble and a crash across the lot is a thump,
   * not a fizz. Then the lot bus, plus a send to the echo. Returns the node
   * the layers connect into.
   */
  private place(ctx: AudioContext, dist: number, level: number, echo: number, pan = 0): GainNode {
    const out = ctx.createGain();
    out.gain.value = Math.max(0, fin(level, 0));
    let end: AudioNode = out;
    if (dist > 4) {
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.value = Math.min(16000, 24000 / (1 + dist / 22));
      air.Q.value = 0.5;
      end = end.connect(air);
    }
    if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      end = end.connect(p);
    }
    end.connect(this.lotBus(ctx));
    if (echo > 0) {
      const send = ctx.createGain();
      send.gain.value = echo;
      end.connect(send).connect(this.echoBus(ctx));
    }
    return out;
  }

  /** A distance in metres, cleaned up: finite and not negative. */
  private far(dist: number): number {
    return Math.max(0, fin(dist, 0));
  }

  /**
   * A burst of filtered noise into `dest` — the workhorse under every layer
   * below. Like noise(), but it can be placed in time (`at` seconds from now,
   * or at absolute time `t`), given an attack, and have its filter swept from
   * `f` to `f1` across its length. It loops the buffer, so long rumbles don't
   * run off the end of it.
   */
  private burst(
    dest: AudioNode,
    o: {
      at?: number;
      t?: number;
      D: number;
      type: BiquadFilterType;
      f: number;
      f1?: number;
      q?: number;
      gain: number;
      attack?: number;
      rate?: number;
    }
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = o.t ?? ctx.currentTime + (o.at ?? 0);
    const atk = o.attack ?? 0.003;
    const D = Math.max(o.D, atk + 0.006);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.playbackRate.value = o.rate ?? 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f, t);
    if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(o.f1, t + D);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + D);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.8);
    src.stop(t + D + 0.03);
  }

  /**
   * One pitched layer: an oscillator with a fast attack and an exponential
   * decay, gliding from `f` to `f1` over `glide` seconds (default: all of it).
   * Every boom and thud below is one of these with a big downward glide —
   * the pitch drop is what makes a thump sound heavy rather than tuned.
   */
  private partial(
    dest: AudioNode,
    o: {
      at?: number;
      t?: number;
      D: number;
      type: OscillatorType;
      f: number;
      f1?: number;
      glide?: number;
      gain: number;
      attack?: number;
    }
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = o.t ?? ctx.currentTime + (o.at ?? 0);
    const atk = o.attack ?? 0.003;
    const D = Math.max(o.D, atk + 0.006);
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f1 !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + Math.min(D, o.glide ?? D));
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + D);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + D + 0.03);
  }

  /**
   * Struck sheet steel, `at` seconds from now. The modes come from a table
   * (see PANEL_MODES); the lowest three are doubled a few hertz apart so they
   * beat, which is the shimmer a panel has and a xylophone doesn't, and the
   * higher modes die first, as they do in the real thing. Each strike nudges
   * every mode a little so no two clangs are quite the same.
   */
  private clang(
    dest: AudioNode,
    at: number,
    base: number,
    gain: number,
    len: number,
    modes: readonly (readonly [number, number])[] = PANEL_MODES
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    modes.forEach(([ratio, amp], i) => {
      const f = base * ratio * (0.985 + Math.random() * 0.03);
      if (f > 15000) return;
      const decay = len / Math.sqrt(ratio);
      const beats = i < 3 ? [0, 2.5 + Math.random() * 4] : [0];
      for (const beat of beats) {
        const o = ctx.createOscillator();
        o.frequency.value = f + beat;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, (gain * amp) / beats.length), t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + decay + 0.03);
      }
    });
  }

  /**
   * Glass falling out of a frame onto tarmac: `n` shards across `spread`
   * seconds, crowded at the start and thinning out, each a short inharmonic
   * chime. The same idea as glassShatter()'s rain, lighter, for car windows.
   */
  private tinkle(dest: AudioNode, at: number, n: number, spread: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + at;
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.pow(Math.random(), 0.7) * spread;
      const left = 1 - (t - t0) / (spread * 1.25);
      const base = 2300 + Math.random() * 5200;
      const len = 0.05 + Math.random() * 0.16;
      for (const ratio of [1, 2.76]) {
        if (base * ratio > 16000) continue;
        const o = ctx.createOscillator();
        o.frequency.value = base * ratio;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(
          Math.max(0.0002, (gain / ratio) * left * (0.5 + Math.random() * 0.5)),
          t + 0.001
        );
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + len + 0.03);
      }
    }
  }

  /**
   * Steel folding. A crumple isn't one sound, it's a run of tiny buckles,
   * each a snap of band-limited noise at its own pitch — front-loaded, since
   * most of the metal gives in the first instant — pushed through a drive
   * stage so the run crackles instead of hissing.
   */
  private crumple(
    dest: AudioNode,
    at: number,
    spread: number,
    n: number,
    gain: number,
    lo = 350,
    hi = 2800
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const grit = ctx.createWaveShaper();
    grit.curve = driveCurve(3);
    const post = ctx.createGain();
    post.gain.value = 0.34; // undo the drive's own gain (3 / tanh 3)
    grit.connect(post).connect(dest);
    const span = Math.max(0.01, spread);
    for (let i = 0; i < n; i++) {
      const u = Math.pow(Math.random(), 1.8);
      this.burst(grit, {
        at: at + u * span,
        D: 0.012 + Math.random() * 0.05,
        type: 'bandpass',
        f: lo * Math.pow(hi / lo, Math.random()),
        q: 1.5 + Math.random() * 3,
        gain: gain * (0.5 + Math.random() * 0.5) * (1 - 0.5 * u),
        attack: 0.001,
        rate: 0.6 + Math.random() * 0.9
      });
    }
  }

  /**
   * Stick-slip: steel dragging on steel catches and lets go dozens of times
   * a second, and every let-go rings the panel. A sawtooth at the catch rate
   * gives one sharp edge per catch; two narrow bands ring each edge. Sweeping
   * the rate is what turns a buzz into a creak.
   */
  private creak(dest: AudioNode, at: number, D: number, rate0: number, rate1: number, f: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(rate0, t);
    o.frequency.linearRampToValueAtTime(((rate0 + rate1) / 2) * (0.75 + Math.random() * 0.5), t + D * 0.5);
    o.frequency.linearRampToValueAtTime(rate1, t + D);
    const g = ctx.createGain();
    // A pulse train through a narrow band is quiet for its size: hence the 5
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain * 5, t + D * 0.25);
    g.gain.setValueAtTime(gain * 5, t + D * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + D);
    for (const [mul, q, lvl] of [[1, 9, 1], [2.3, 12, 0.45]] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * mul;
      bp.Q.value = q;
      const bg = ctx.createGain();
      bg.gain.value = lvl;
      o.connect(bp).connect(bg).connect(g);
    }
    g.connect(dest);
    o.start(t);
    o.stop(t + D + 0.03);
  }

  /**
   * Loaded steel groaning: two detuned saws, roughened, through a narrow band
   * that wanders as the structure binds and gives — leverStrain()'s groan,
   * scaled up to a car body taking its own weight.
   */
  private metalGroan(dest: AudioNode, at: number, D: number, f: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + D * 0.2);
    env.gain.setValueAtTime(Math.max(0.0002, gain), t + D * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, t + D);
    env.connect(dest);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 6;
    band.frequency.setValueCurveAtTime(wander(Math.ceil(D * 16) + 2, 220, 640, 0.55), t, D);
    const bandG = ctx.createGain();
    bandG.gain.value = 1.3;
    band.connect(bandG).connect(env);
    const drive = ctx.createWaveShaper();
    drive.curve = driveCurve(2.2);
    drive.connect(band);
    for (const ff of [f, f * 1.065]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(ff, t);
      o.frequency.linearRampToValueAtTime(ff * 1.3, t + D);
      const og = ctx.createGain();
      og.gain.value = 0.45;
      o.connect(og).connect(drive);
      o.start(t);
      o.stop(t + D + 0.03);
    }
  }

  /**
   * A hubcap spinning down on its rim. It rattles faster and faster as it
   * settles — the same thing a coin does on a table — and then it's flat and
   * still with one last clack. Each cycle of the reversed sawtooth is a hit
   * that decays, which is what the rim landing over and over sounds like.
   */
  private hubcap(dest: AudioNode, at: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const D = 1.0 + Math.random() * 0.6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.01);
    env.gain.setValueAtTime(Math.max(0.0002, gain), t + D * 0.5);
    env.gain.exponentialRampToValueAtTime(0.0001, t + D);
    env.connect(dest);
    const gate = ctx.createGain();
    gate.gain.value = 0.5;
    gate.connect(env);
    const rate = ctx.createOscillator();
    rate.type = 'sawtooth';
    rate.frequency.setValueAtTime(4 + Math.random() * 2, t);
    rate.frequency.exponentialRampToValueAtTime(30, t + D);
    const depth = ctx.createGain();
    depth.gain.value = -0.5; // reversed: jump to full, then fall away
    rate.connect(depth).connect(gate.gain);
    rate.start(t);
    rate.stop(t + D + 0.03);
    const f = 1300 + Math.random() * 600;
    for (const [m, l] of [[1, 1], [2.71, 0.4]] as const) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f * m;
      const og = ctx.createGain();
      og.gain.value = l;
      o.connect(og).connect(gate);
      o.start(t);
      o.stop(t + D + 0.03);
    }
    this.burst(dest, { at: at + D, D: 0.05, type: 'bandpass', f: 1900, q: 2, gain: gain * 2.2, attack: 0.001 });
    this.partial(dest, { at: at + D, D: 0.12, type: 'triangle', f: f * 0.8, f1: f * 0.7, gain: gain * 0.6, attack: 0.001 });
  }

  /**
   * An engine, `at` seconds from now for `D` seconds, following `rpm` — a list
   * of [seconds from its start, revs] that it ramps between. Returns its output
   * gain, left at silence: the caller draws the level (the ignition cuts, the
   * fade) on it.
   *
   * What an engine actually is, to the ear, is a train of exhaust pulses at
   * the firing rate — revs / 60 × `fires` per revolution (2 for a four, 4 for
   * a V8). So: two sawtooths at the firing rate a few cents apart (cylinders
   * are never quite equal), a square at half of it (the four-pot thrum, the
   * V8's lumpiness), saturated, through a resonant low-pass that opens with
   * the revs — that's the note. Over it, noise chopped at the firing rate by
   * the note itself, through a band that also climbs: the rasp. Under it, an
   * exhaust rumble. `rough` is random cycle-to-cycle unevenness (a rough idle);
   * `lope` is the big V8's amplitude wobble at half crank speed.
   */
  private engine(
    dest: AudioNode,
    o: {
      at: number;
      D: number;
      rpm: readonly (readonly [number, number])[];
      fires: number;
      bright: number;
      rasp: number;
      rough: number;
      sub: number;
      lope?: number;
    }
  ): GainNode {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + o.at;
    const end = t0 + o.D + 0.05;
    const hz = (rpm: number): number => (rpm / 60) * o.fires;
    const follow = (p: AudioParam, mul: number, add = 0, min = 1): void => {
      p.setValueAtTime(Math.max(min, hz(o.rpm[0][1]) * mul + add), t0);
      for (const [k, r] of o.rpm) p.linearRampToValueAtTime(Math.max(min, hz(r) * mul + add), t0 + k);
    };
    const sources: AudioScheduledSourceNode[] = [];

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.connect(dest);

    // The note
    const pre = ctx.createGain();
    pre.gain.value = 0.55;
    const lump = ctx.createGain();
    lump.gain.setValueCurveAtTime(wander(Math.ceil(o.D * 24) + 2, 1 - o.rough, 1), t0, o.D);
    const drive = ctx.createWaveShaper();
    drive.curve = driveCurve(2.2);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 2.5;
    follow(tone.frequency, o.bright, 250, 80);
    pre.connect(lump).connect(drive).connect(tone);
    let noteOut: AudioNode = tone;
    if (o.lope) {
      const lopeG = ctx.createGain();
      lopeG.gain.value = 1 - o.lope;
      const lfo = ctx.createOscillator();
      follow(lfo.frequency, 1 / (2 * o.fires), 0, 0.5); // half crank speed
      const depth = ctx.createGain();
      depth.gain.value = o.lope;
      lfo.connect(depth).connect(lopeG.gain);
      sources.push(lfo);
      noteOut = noteOut.connect(lopeG);
    }
    const noteG = ctx.createGain();
    noteG.gain.value = 0.6; // the drive comes out near full scale
    noteOut.connect(noteG).connect(env);

    const main = ctx.createOscillator();
    main.type = 'sawtooth';
    follow(main.frequency, 1);
    const twin = ctx.createOscillator();
    twin.type = 'sawtooth';
    twin.detune.value = 12 + Math.random() * 8;
    follow(twin.frequency, 1);
    const half = ctx.createOscillator();
    half.type = 'square';
    follow(half.frequency, 0.5);
    const halfG = ctx.createGain();
    halfG.gain.value = o.sub;
    main.connect(pre);
    twin.connect(pre);
    half.connect(halfG).connect(pre);
    sources.push(main, twin, half);

    // The rasp: noise chopped at the firing rate
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.9;
    follow(band.frequency, 3.2, 300, 200);
    const chop = ctx.createGain();
    chop.gain.value = 0.35;
    const chopDepth = ctx.createGain();
    chopDepth.gain.value = 0.65;
    main.connect(chopDepth).connect(chop.gain);
    const raspDrive = ctx.createWaveShaper();
    raspDrive.curve = driveCurve(2.5);
    const raspG = ctx.createGain();
    raspG.gain.value = o.rasp * 0.5;
    n.connect(band).connect(chop).connect(raspDrive).connect(raspG).connect(env);
    // The exhaust rumble, low and broad
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'lowpass';
    follow(rumble.frequency, 1.2, 60, 60);
    const rumbleG = ctx.createGain();
    rumbleG.gain.value = 0.5 + o.rasp;
    n.connect(rumble).connect(rumbleG).connect(env);
    sources.push(n);

    for (const s of sources) {
      if (s === n) n.start(t0, Math.random() * 1.5);
      else s.start(t0);
      s.stop(end);
    }
    return env;
  }

  // ------------------------------------------------------------ the General

  /**
   * THE GENERAL ROARS. The same idea as voice() — detuned saws through formant
   * bands — scaled to the size of him: a vocal tract nearly twice a man's
   * length puts the fundamental down around 55–75 Hz and every formant lower,
   * so the "AAH" sits where a man's "OH" would. What makes it a roar and not
   * a long note is the growl: the false folds rattling, which is amplitude
   * modulation at about 22 Hz (and a second, faster rattle so it's rough
   * rather than a tremolo). The pitch climbs as he leans into it and sags as
   * the breath runs out; the jaw opens into the vowel and closes on the way
   * out; breath noise rides the same growl. `strength` below 1 is shorter
   * and smaller. `dist` is optional — it carries across the whole lot.
   */
  giantRoar(strength = 1, dist = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const s = Math.min(1.4, Math.max(0.25, fin(strength, 1)));
    const d = this.far(dist);
    const t = ctx.currentTime;
    const D = 1.5 + 0.9 * s;
    const a = this.atten(d, 120) * 0.55 + 0.45;
    const out = this.place(ctx, d, (0.55 + 0.3 * s) * a, 0.32);
    const f0 = 50 + Math.random() * 8;
    const peak = f0 * (1.3 + 0.12 * s);
    const sources: AudioScheduledSourceNode[] = [];

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5, t + 0.09); // the bark at the front of it
    env.gain.linearRampToValueAtTime(1, t + D * 0.32); // swelling as his lungs empty into it
    env.gain.setValueAtTime(1, t + D * 0.6);
    env.gain.exponentialRampToValueAtTime(0.22, t + D * 0.86);
    env.gain.exponentialRampToValueAtTime(0.0001, t + D);
    env.connect(out);

    // The growl
    const growl = ctx.createGain();
    growl.gain.value = 0.62;
    growl.connect(env);
    const flutter = ctx.createOscillator();
    flutter.type = 'triangle';
    flutter.frequency.setValueAtTime(19 + Math.random() * 2, t);
    flutter.frequency.linearRampToValueAtTime(23.5, t + D * 0.45);
    flutter.frequency.linearRampToValueAtTime(20, t + D);
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.setValueAtTime(0.16, t);
    flutterDepth.gain.linearRampToValueAtTime(0.34, t + D * 0.4); // rawest at the top of it
    flutterDepth.gain.linearRampToValueAtTime(0.24, t + D);
    flutter.connect(flutterDepth).connect(growl.gain);
    const rattle = ctx.createOscillator();
    rattle.frequency.value = 31 + Math.random() * 3;
    const rattleDepth = ctx.createGain();
    rattleDepth.gain.value = 0.1;
    rattle.connect(rattleDepth).connect(growl.gain);
    sources.push(flutter, rattle);

    // The throat: two saws and a square an octave down, pushed into saturation
    const throat = ctx.createGain();
    throat.gain.value = 0.42;
    const rasp = ctx.createWaveShaper();
    rasp.curve = driveCurve(2.6);
    rasp.oversample = '2x';
    throat.connect(rasp);
    // A voice that size never holds a pitch: a few tens of cents of drift, shared by all three
    const jitter = ctx.createConstantSource();
    jitter.offset.setValueCurveAtTime(wander(Math.ceil(D * 14) + 2, -32, 32, 0.5), t, D);
    sources.push(jitter);
    for (const [type, mul, detune, level] of [
      ['sawtooth', 1, -11, 1],
      ['sawtooth', 1, 9, 1],
      ['square', 0.5, 0, 0.45]
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = detune;
      o.frequency.setValueAtTime(f0 * mul, t);
      o.frequency.exponentialRampToValueAtTime(peak * mul, t + D * 0.24);
      o.frequency.exponentialRampToValueAtTime(peak * 0.93 * mul, t + D * 0.62);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.8 * mul, t + D);
      jitter.connect(o.detune);
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(throat);
      sources.push(o);
    }

    // His mouth: "RRR-AAAH-rrgh" — [start, open, close, Q, level] for each formant
    for (const [fa, fb, fc, q, level] of [
      [300, 450, 350, 3.2, 1.5],
      [900, 690, 780, 4.5, 1.0],
      [1380, 1300, 1350, 6, 0.55],
      [2450, 2350, 2400, 7, 0.25]
    ] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q;
      bp.frequency.setValueAtTime(fa, t);
      bp.frequency.exponentialRampToValueAtTime(fb, t + D * 0.3);
      bp.frequency.exponentialRampToValueAtTime(fc, t + D);
      const g = ctx.createGain();
      g.gain.value = level;
      rasp.connect(bp).connect(g).connect(growl);
    }
    // His chest: the fundamental and first few harmonics, which is where the size lives
    const chest = ctx.createBiquadFilter();
    chest.type = 'lowpass';
    chest.frequency.value = 240;
    chest.Q.value = 0.7;
    const chestG = ctx.createGain();
    chestG.gain.value = 0.55;
    rasp.connect(chest).connect(chestG).connect(growl);

    // Breath: front-loaded, through the same growl
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    air.loop = true;
    air.playbackRate.value = 0.7;
    const airBand = ctx.createBiquadFilter();
    airBand.type = 'bandpass';
    airBand.frequency.value = 650;
    airBand.Q.value = 0.6;
    const hiss = ctx.createBiquadFilter();
    hiss.type = 'highpass';
    hiss.frequency.value = 2400;
    const hissG = ctx.createGain();
    hissG.gain.value = 0.25;
    const airG = ctx.createGain();
    airG.gain.setValueAtTime(0.0001, t);
    airG.gain.exponentialRampToValueAtTime(0.55, t + 0.06);
    airG.gain.exponentialRampToValueAtTime(0.3, t + D * 0.5);
    airG.gain.exponentialRampToValueAtTime(0.0001, t + D);
    air.connect(airBand).connect(airG);
    air.connect(hiss).connect(hissG).connect(airG);
    airG.connect(growl);

    for (const src of sources) {
      src.start(t);
      src.stop(t + D + 0.05);
    }
    air.start(t, Math.random() * 1.5);
    air.stop(t + D + 0.05);
  }

  /**
   * A fist on a chest the size of a door. The thump is a sine with a hard
   * pitch drop (70 → 38 Hz: the chest is a drum), there's a hollow knock an
   * octave up and a band of air around 170 Hz — the barrel of him ringing —
   * and the flat slap of a palm on a dress tunic over the top. His medals
   * jingle. `i` alternates the fists: the right is a shade deeper and sits a
   * little to one side. `dist` is optional.
   */
  chestPound(i: number, dist = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const right = Math.abs(Math.round(fin(i, 0))) % 2 === 1;
    const a = this.atten(d, 90) * 0.8 + 0.2;
    const out = this.place(ctx, d, 0.8 * a, 0.22, right ? 0.16 : -0.16);
    const r = Math.random;
    const f = (right ? 67 : 72) * (0.97 + r() * 0.06);
    this.partial(out, { D: 0.42, type: 'sine', f, f1: 38, glide: 0.11, gain: 0.85, attack: 0.004 });
    this.partial(out, { D: 0.16, type: 'triangle', f: f * 2.1, f1: f * 1.1, glide: 0.08, gain: 0.22, attack: 0.003 });
    this.burst(out, { D: 0.26, type: 'bandpass', f: 165 + r() * 30, q: 3.5, gain: 1.2, attack: 0.004, rate: 0.7 });
    this.burst(out, { D: 0.09, type: 'lowpass', f: 420, gain: 0.6, attack: 0.002 });
    // The slap, and the fist's knuckles in it
    this.burst(out, { D: 0.045, type: 'bandpass', f: 1150 + r() * 250, q: 1.1, gain: 0.5, attack: 0.001 });
    this.burst(out, { D: 0.014, type: 'highpass', f: 3000, gain: 0.22, attack: 0.001 });
    // Medals
    for (let k = 0; k < 3; k++) {
      this.partial(out, {
        at: 0.01 + r() * 0.05,
        D: 0.08 + r() * 0.08,
        type: 'sine',
        f: 3600 + r() * 2800,
        gain: 0.02,
        attack: 0.001
      });
    }
  }

  /**
   * One of his feet coming down. It's felt as much as heard: a sine dropping
   * away under 30 Hz, a sub rumble of the ground carrying it, the boot sole's
   * thud in the low mids and, close to, the grit under it. Silent past ~60 m.
   */
  giantStep(dist: number): void {
    if (!this.ctx) return;
    const d = this.far(dist);
    const a = this.atten(d, 60);
    if (a <= 0.01) return;
    const ctx = this.ctx;
    const out = this.place(ctx, d, 0.85 * a, 0.12);
    const r = Math.random;
    this.partial(out, { D: 0.5, type: 'sine', f: 54 + r() * 10, f1: 27, glide: 0.3, gain: 0.75, attack: 0.006 });
    this.burst(out, { D: 0.32, type: 'lowpass', f: 170, gain: 1.0, attack: 0.005, rate: 0.6 });
    this.burst(out, { D: 0.75, type: 'lowpass', f: 90, gain: 1.4, attack: 0.03, rate: 0.5 });
    this.burst(out, { D: 0.11, type: 'bandpass', f: 320 + r() * 80, q: 1.2, gain: 0.55, attack: 0.002 });
    if (d < 25) this.burst(out, { at: 0.01, D: 0.06, type: 'highpass', f: 2200, gain: 0.12 * (1 - d / 25) + 0.01 });
  }

  /**
   * A wreck torn off the pile. It comes away from the one under it with a
   * crunch and a heavy clunk, then the shell groans and creaks as it takes
   * its own weight in two hands, what's left of the glass lets go, and bits
   * of trim drop back onto the pile. ~1.1 s. `dist` is optional.
   */
  carLift(dist = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 90) * 0.8 + 0.2;
    const out = this.place(ctx, d, 0.85 * a, 0.18);
    const r = Math.random;
    // Torn free
    this.crumple(out, 0, 0.16, 8, 0.6, 500, 2600);
    this.partial(out, { D: 0.28, type: 'sine', f: 120, f1: 50, glide: 0.18, gain: 0.5, attack: 0.004 });
    this.burst(out, { D: 0.2, type: 'lowpass', f: 600, gain: 0.55 });
    this.clang(out, 0.02, 150 + r() * 60, 0.16, 0.5);
    this.burst(out, { at: 0.02, D: 0.4, type: 'bandpass', f: 2500, f1: 1100, q: 3, gain: 0.25, attack: 0.02 }); // steel dragging off steel
    // Taking the weight
    this.metalGroan(out, 0.05, 1.05, 52 + r() * 6, 0.55);
    this.creak(out, 0.1, 0.45, 26, 70, 820 + r() * 300, 0.5);
    this.creak(out, 0.55, 0.4, 60, 34, 1250 + r() * 400, 0.35);
    this.creak(out, 0.82, 0.25, 45, 90, 640, 0.3);
    // The glass
    this.tinkle(out, 0.25 + r() * 0.15, 5, 0.25, 0.05);
    this.tinkle(out, 0.62 + r() * 0.2, 4, 0.3, 0.04);
    // Trim dropping off it
    for (let k = 0; k < 3; k++) {
      const at = 0.3 + r() * 0.7;
      this.partial(out, { at, D: 0.12, type: 'triangle', f: 180 + r() * 220, f1: 90, gain: 0.12 });
      this.burst(out, { at, D: 0.05, type: 'bandpass', f: 1600, q: 2, gain: 0.15, attack: 0.001 });
    }
  }

  /**
   * A car going over end over end, close by. A tumbling body beats the air
   * rather than parting it, so the whole whoosh flutters at the tumble rate;
   * the band sweeps up as it comes and down as it goes past, a lowpassed
   * weight of air sits under it, and the empty window frames howl faintly.
   * ~0.8 s; inaudible past ~45 m.
   */
  carWhoosh(dist: number): void {
    if (!this.ctx) return;
    const d = this.far(dist);
    const a = this.atten(d, 45);
    if (a <= 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const D = 0.75 + Math.random() * 0.1;
    const out = this.place(ctx, d, 0.9 * a, 0.08);
    const flutter = ctx.createGain();
    flutter.gain.value = 0.6;
    flutter.connect(out);
    const lfo = ctx.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = 5.5 + Math.random() * 3;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    lfo.connect(depth).connect(flutter.gain);
    lfo.start(t);
    lfo.stop(t + D + 0.05);
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    air.loop = true;
    // [band start, peak, end, Q, level]: the rush, the weight under it, the howl in the frames
    for (const [f0, f1, f2, q, level] of [
      [180, 520, 200, 1.4, 0.9],
      [90, 150, 80, 0.8, 1.6],
      [300, 420, 280, 8, 0.5]
    ] as const) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + D * 0.45);
      f.frequency.exponentialRampToValueAtTime(f2, t + D);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + D * 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, t + D);
      air.connect(f).connect(g).connect(flutter);
    }
    air.start(t, Math.random() * 1.5);
    air.stop(t + D + 0.05);
  }

  /**
   * A car landing on tarmac — the sound the whole fight is built on, so it's
   * layered and randomised to the hilt; no two in a row are the same. The
   * contact crack and a low boom (a ton and a half of car meeting the ground),
   * the suspension bottoming out, then the body crumpling in two waves (the
   * first corner, then the rest of it coming down a beat later) with a
   * sustained tearing crunch, panels ringing at inharmonic ratios, the
   * windows blowing out into a rain of glass, trim and a wing mirror
   * bouncing off the tarmac, sometimes a hubcap spinning down, and for a
   * heavy landing the ground carrying it. Audible right across the lot.
   * `heavy` false is a lighter knock — a car shoved off another, a bounce.
   */
  carCrash(dist: number, heavy = true): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 130) * 0.85 + 0.15;
    const w = heavy ? 1 : 0.6;
    const out = this.place(ctx, d, 0.95 * a, 0.26);
    const r = Math.random;
    // The hit
    this.burst(out, { D: 0.035, type: 'highpass', f: 1400 + r() * 800, gain: 0.5 * w, attack: 0.001 });
    this.partial(out, { D: 0.6 + 0.3 * w, type: 'sine', f: 64 + r() * 16, f1: 27, glide: 0.45, gain: 0.8 * w });
    this.partial(out, { D: 0.22, type: 'triangle', f: 130 + r() * 40, f1: 60, gain: 0.3 * w, attack: 0.002 });
    this.burst(out, { D: 0.32, type: 'lowpass', f: 420 + r() * 160, gain: 0.85 * w });
    // The crumple, in two waves
    this.crumple(out, 0, 0.12, 9 + Math.floor(r() * 5), 0.75 * w, 380, 2600);
    const second = 0.07 + r() * 0.12;
    this.crumple(out, second, 0.25 + r() * 0.15, 8 + Math.floor(r() * 6), 0.55 * w, 300, 2000);
    this.burst(out, {
      at: second,
      D: 0.3,
      type: 'bandpass',
      f: 1600 + r() * 600,
      f1: 450,
      q: 1.6,
      gain: 0.5 * w,
      attack: 0.01
    });
    this.partial(out, { at: second, D: 0.3, type: 'sine', f: 95 + r() * 25, f1: 40, gain: 0.45 * w, attack: 0.004 });
    // Roof, a door, the bonnet
    this.clang(out, 0.004, 150 + r() * 140, 0.2 * w, 0.55 + r() * 0.4);
    this.clang(out, second + 0.02, 260 + r() * 220, 0.12 * w, 0.4 + r() * 0.3);
    // The windows
    if (heavy || r() < 0.5) {
      this.burst(out, { at: 0.008, D: 0.06, type: 'highpass', f: 2600, gain: 0.35 * w, attack: 0.001 });
      this.burst(out, { at: 0.01, D: 0.12, type: 'bandpass', f: 5000, q: 1.3, gain: 0.3 * w, attack: 0.001 });
      for (let k = 0; k < 8; k++) {
        this.burst(out, {
          at: 0.012 + r() * 0.16,
          D: 0.015 + r() * 0.025,
          type: 'bandpass',
          f: 4000 + r() * 5000,
          q: 6,
          gain: 0.3 * w,
          attack: 0.001
        });
      }
      this.tinkle(out, 0.06, heavy ? 16 : 8, 0.9 + r() * 0.3, 0.06 * w);
    }
    // Settling: trim and bits of bumper bouncing off the tarmac
    const bits = Math.floor(3 + r() * 4);
    for (let k = 0; k < bits; k++) {
      const at = 0.25 + r() * 0.9;
      this.partial(out, { at, D: 0.1 + r() * 0.08, type: 'triangle', f: 160 + r() * 340, f1: 80 + r() * 40, gain: 0.12 * w });
      this.burst(out, { at, D: 0.04, type: 'bandpass', f: 1200 + r() * 1800, q: 2, gain: 0.18 * w, attack: 0.001 });
    }
    if (r() < 0.3) this.hubcap(out, 0.3 + r() * 0.4, 0.09 * w);
    if (heavy) this.burst(out, { D: 1.2, type: 'lowpass', f: 110, gain: 1.3, attack: 0.01, rate: 0.5 });
  }

  /**
   * Steel grinding along tarmac — a car shoved or bowled, skidding on its
   * roof. Grinding is never steady (the metal bites, skips, bites), so the
   * whole thing goes through a random gain curve; a gritty bright band for
   * the scrape itself, a duller one for the panel, a thin wavering squeal of
   * metal and a fizz of sparks on top. ~0.6 s.
   */
  carScrape(dist: number): void {
    if (!this.ctx) return;
    const d = this.far(dist);
    const a = this.atten(d, 70);
    if (a <= 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const D = 0.55 + Math.random() * 0.15;
    const out = this.place(ctx, d, 0.8 * a, 0.12);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.8, t + D * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + D);
    env.connect(out);
    const judder = ctx.createGain();
    judder.gain.setValueCurveAtTime(wander(Math.ceil(D * 40) + 2, 0.35, 1), t, D);
    judder.connect(env);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    // The scrape: bright, gritty, sliding down as the car slows
    const scrape = ctx.createBiquadFilter();
    scrape.type = 'bandpass';
    scrape.Q.value = 1.8;
    scrape.frequency.setValueAtTime(2400 + Math.random() * 600, t);
    scrape.frequency.exponentialRampToValueAtTime(1500, t + D);
    const grit = ctx.createWaveShaper();
    grit.curve = driveCurve(2.5);
    const gritG = ctx.createGain();
    gritG.gain.value = 0.38;
    n.connect(scrape).connect(grit).connect(gritG).connect(judder);
    // The panel it's happening to
    const panel = ctx.createBiquadFilter();
    panel.type = 'bandpass';
    panel.frequency.value = 650;
    panel.Q.value = 1.2;
    const panelG = ctx.createGain();
    panelG.gain.value = 0.7;
    n.connect(panel).connect(panelG).connect(judder);
    // Sparks
    const fizz = ctx.createBiquadFilter();
    fizz.type = 'highpass';
    fizz.frequency.value = 5500;
    const fizzG = ctx.createGain();
    fizzG.gain.value = 0.15;
    n.connect(fizz).connect(fizzG).connect(judder);
    // The squeal
    const sq = ctx.createOscillator();
    sq.type = 'triangle';
    sq.frequency.setValueCurveAtTime(wander(Math.ceil(D * 12) + 2, 2500, 3400, 0.5), t, D);
    const sqG = ctx.createGain();
    sqG.gain.value = 0.04;
    sq.connect(sqG).connect(judder);
    n.start(t, Math.random() * 1.5);
    n.stop(t + D + 0.05);
    sq.start(t);
    sq.stop(t + D + 0.05);
  }

  /**
   * A car alarm going off, and staying off: whoops, the hi-lo, a fast yelp,
   * the horn honking, a pulsing beep — round and round, starting at a random
   * point in the cycle and a few per cent off pitch so a row of them don't
   * play in lockstep. It runs until the returned stop() or for 6 s, which
   * is how long anyone can stand one. A cheap horn speaker: all mids, no bass,
   * a bit of buzz. Quieter, and duller, with distance.
   */
  carAlarm(dist: number): { stop(): void } {
    const idle = { stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const d = this.far(dist);
    const t = ctx.currentTime;
    const LIFE = 6;
    const end = t + LIFE;
    const a = this.atten(d, 110) * 0.8 + 0.2;
    const out = this.place(ctx, d, 0.09 * a, 0.14);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.02);
    env.gain.setValueAtTime(1, end - 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    env.connect(out);
    const speaker = ctx.createBiquadFilter();
    speaker.type = 'bandpass';
    speaker.frequency.value = 1500;
    speaker.Q.value = 0.6;
    const buzz = ctx.createWaveShaper();
    buzz.curve = driveCurve(1.6);
    buzz.connect(speaker).connect(env);

    const p = 0.97 + Math.random() * 0.06;
    const siren = ctx.createOscillator();
    siren.type = 'square';
    const sirenG = ctx.createGain();
    siren.connect(sirenG).connect(buzz);
    const hornG = ctx.createGain();
    hornG.connect(buzz);
    const horns: OscillatorNode[] = [];
    for (const f of [405, 510]) {
      const h = ctx.createOscillator();
      h.type = 'square';
      h.frequency.value = f * p;
      const hg = ctx.createGain();
      hg.gain.value = 0.55;
      h.connect(hg).connect(hornG);
      horns.push(h);
    }

    // Gates are tiny ramps, not jumps, so the pattern changes don't click
    const F = siren.frequency;
    let sirenOn = 1;
    let hornOn = 0;
    const gate = (g: AudioParam, from: number, to: number, at: number): void => {
      g.setValueAtTime(from, at);
      g.linearRampToValueAtTime(to, at + 0.005);
    };
    sirenG.gain.setValueAtTime(1, t);
    hornG.gain.setValueAtTime(0, t);
    F.setValueAtTime(900 * p, t);
    const setSiren = (on: number, at: number): void => {
      if (on !== sirenOn) gate(sirenG.gain, sirenOn, on, at);
      sirenOn = on;
    };
    const setHorn = (on: number, at: number): void => {
      if (on !== hornOn) gate(hornG.gain, hornOn, on, at);
      hornOn = on;
    };
    const patterns: ((s: number) => number)[] = [
      (s) => {
        // Whoop: a rising sweep, dropped and swept again
        setSiren(1, s);
        for (let k = 0; k < 4; k++, s += 0.42) {
          F.setValueAtTime(520 * p, s);
          F.exponentialRampToValueAtTime(1750 * p, s + 0.36);
        }
        return s;
      },
      (s) => {
        // Hi-lo
        setSiren(1, s);
        for (let k = 0; k < 4; k++, s += 0.44) {
          F.setValueAtTime(1480 * p, s);
          F.setValueAtTime(980 * p, s + 0.22);
        }
        return s;
      },
      (s) => {
        // Yelp: a fast warble
        setSiren(1, s);
        F.setValueAtTime(820 * p, s);
        const stop = s + 1.8;
        for (; s < stop; s += 0.14) {
          F.linearRampToValueAtTime(1650 * p, s + 0.07);
          F.linearRampToValueAtTime(820 * p, s + 0.14);
        }
        return s;
      },
      (s) => {
        // The horn
        setSiren(0, s);
        for (let k = 0; k < 3; k++, s += 0.55) {
          setHorn(1, s + 0.01);
          setHorn(0, s + 0.33);
        }
        return s;
      },
      (s) => {
        // A pulsing beep
        F.setValueAtTime(2000 * p, s);
        for (let k = 0; k < 8; k++, s += 0.18) {
          setSiren(1, s);
          setSiren(0, s + 0.09);
        }
        return s;
      }
    ];
    let s = t + 0.01;
    let k = Math.floor(Math.random() * patterns.length);
    while (s < end) {
      s = patterns[k % patterns.length](s);
      k++;
    }
    const sources = [siren, ...horns];
    for (const o of sources) {
      o.start(t);
      o.stop(end + 0.05);
    }

    let stopped = false;
    return {
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        if (now >= end) return;
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        for (const o of sources) {
          try {
            o.stop(now + 0.15);
          } catch {
            /* already stopped */
          }
        }
      }
    };
  }

  /**
   * Tyres losing grip, for `seconds`. A squeal is rubber stick-slipping
   * against the road fast enough to sing: a tone that wanders between about
   * 900 and 1600 Hz as the load changes (with a quicker shake on top), a
   * harsher partial an octave up, and the hiss of the rubber under it, all
   * chattering at the stick-slip rate. It sags in pitch at the end as the
   * grip comes back.
   */
  tyreSqueal(seconds: number, dist = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const D = Math.max(0.2, fin(seconds, 0.2));
    const t = ctx.currentTime;
    const a = this.atten(d, 130) * 0.85 + 0.15;
    const out = this.place(ctx, d, 0.85 * a, 0.16);
    const rel = Math.min(0.3, D * 0.3);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + Math.min(0.06, D * 0.2));
    env.gain.setValueAtTime(1, t + D - rel);
    env.gain.exponentialRampToValueAtTime(0.0001, t + D);
    env.connect(out);
    const chatter = ctx.createGain();
    chatter.gain.value = 0.75;
    chatter.connect(env);
    const chat = ctx.createOscillator();
    chat.frequency.value = 17 + Math.random() * 8;
    const chatDepth = ctx.createGain();
    chatDepth.gain.value = 0.25;
    chat.connect(chatDepth).connect(chatter.gain);

    // The tone
    const base = 1200 * (0.95 + Math.random() * 0.1);
    const pitch = ctx.createConstantSource(); // cents
    pitch.offset.setValueCurveAtTime(wander(Math.ceil(D * 5) + 2, -420, 380, 0.6), t, D);
    const shake = ctx.createOscillator();
    shake.frequency.value = 9 + Math.random() * 4;
    const shakeG = ctx.createGain();
    shakeG.gain.value = 30;
    shake.connect(shakeG);
    const toneBus = ctx.createGain();
    const edge = ctx.createWaveShaper();
    edge.curve = driveCurve(1.5);
    const toneBand = ctx.createBiquadFilter();
    toneBand.type = 'bandpass';
    toneBand.frequency.value = 1350;
    toneBand.Q.value = 0.8;
    const toneG = ctx.createGain();
    toneG.gain.value = 0.18;
    toneBus.connect(edge).connect(toneBand).connect(toneG).connect(chatter);
    const oscs: OscillatorNode[] = [];
    for (const [type, mul, level] of [['triangle', 1, 1], ['sawtooth', 2.01, 0.25]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(base * mul, t);
      o.frequency.setValueAtTime(base * mul, t + D - rel);
      o.frequency.linearRampToValueAtTime(base * mul * 0.85, t + D);
      pitch.connect(o.detune);
      shakeG.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(toneBus);
      oscs.push(o);
    }
    // The rubber hiss: a bright band and a rougher low one
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    for (const [f, q, level] of [[2300, 1.3, 0.35], [900, 2.5, 0.3]] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      n.connect(bp).connect(g).connect(chatter);
    }
    for (const src of [chat, pitch, shake, ...oscs]) {
      src.start(t);
      src.stop(t + D + 0.05);
    }
    n.start(t, Math.random() * 1.5);
    n.stop(t + D + 0.05);
  }

  /**
   * Turning the key in the Civic. The solenoid clacks the pinion into the
   * flywheel, then the starter drags the engine round: each compression
   * stroke loads the motor so its whirr sags in pitch and gets louder, then
   * lets it go — that rhythm (rur-rur-rur) is the sound. `catches`: the last
   * strokes quicken, a couple of misfires, and it fires — revs flare and
   * settle into a lumpy idle that dies away over ~2 s (play engineRev() over
   * it). Not: the battery sags, strokes drag slower, one cough where it nearly
   * goes, and the starter winds down to nothing. Either way ~1.1 s of crank.
   */
  engineCrank(catches: boolean): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.place(ctx, 0, 0.85, 0.08);
    const r = Math.random;

    // The key
    this.burst(out, { D: 0.018, type: 'bandpass', f: 2600, q: 2, gain: 0.4, attack: 0.001 });
    this.partial(out, { D: 0.04, type: 'square', f: 760, f1: 240, gain: 0.07 });
    this.burst(out, { at: 0.035, D: 0.07, type: 'lowpass', f: 650, gain: 0.55 });

    // The strokes
    const strokes: number[] = [];
    let x = 0.07;
    let p = 0.18 + r() * 0.02;
    const until = catches ? 1.02 : 1.12;
    while (x < until) {
      strokes.push(x);
      x += p;
      p *= catches ? 0.97 : 1.07;
    }
    const done = x; // where the last stroke ends

    // The starter motor: [time, motor Hz, load]
    const keys: [number, number, number][] = [[0.07, 60, 0.5]];
    let hi = 178;
    let lo = 122;
    strokes.forEach((s0, k) => {
      const len = (k + 1 < strokes.length ? strokes[k + 1] : done) - s0;
      keys.push([s0 + len * 0.3, hi, 0.6], [s0 + len * 0.78, lo, 1]);
      // Air pushed out past the throttle on each stroke
      this.burst(out, { at: s0 + len * 0.74, D: 0.12, type: 'lowpass', f: 480, gain: 0.45, attack: 0.01 });
      this.partial(out, { at: s0 + len * 0.74, D: 0.1, type: 'sine', f: 72, f1: 46, gain: 0.22, attack: 0.005 });
      if (!catches) {
        hi *= 0.95;
        lo *= 0.92;
      }
    });
    if (catches) {
      // It fires and spins the starter past itself before the pinion lets go
      keys.push([done + 0.06, 285, 0.8], [done + 0.16, 300, 0.0001]);
    } else {
      // One last drag round, and it winds down to nothing
      keys.push([done + 0.12, lo * 1.05, 0.9], [done + 0.42, 40, 0.0001]);
    }
    const motorEnd = t + keys[keys.length - 1][0] + 0.05;
    const motor = ctx.createOscillator();
    motor.type = 'sawtooth';
    const whine = ctx.createOscillator(); // the gears
    const load = ctx.createGain();
    motor.frequency.setValueAtTime(keys[0][1], t);
    whine.frequency.setValueAtTime(keys[0][1] * 5.2, t);
    load.gain.setValueAtTime(0, t);
    for (const [at, f, l] of keys) {
      motor.frequency.linearRampToValueAtTime(f, t + at);
      whine.frequency.linearRampToValueAtTime(f * 5.2, t + at);
      load.gain.linearRampToValueAtTime(l, t + at);
    }
    load.connect(out);
    const drive = ctx.createWaveShaper();
    drive.curve = driveCurve(1.8);
    const body = ctx.createBiquadFilter();
    body.type = 'bandpass';
    body.frequency.value = 480;
    body.Q.value = 0.7;
    const bodyG = ctx.createGain();
    bodyG.gain.value = 0.5;
    motor.connect(drive).connect(body).connect(bodyG).connect(load);
    const rur = ctx.createBiquadFilter();
    rur.type = 'lowpass';
    rur.frequency.value = 260;
    const rurG = ctx.createGain();
    rurG.gain.value = 0.35;
    motor.connect(rur).connect(rurG).connect(load);
    const whineG = ctx.createGain();
    whineG.gain.value = 0.04;
    whine.connect(whineG).connect(load);
    const brushes = ctx.createBufferSource();
    brushes.buffer = this.noiseBuffer;
    brushes.loop = true;
    const brushF = ctx.createBiquadFilter();
    brushF.type = 'bandpass';
    brushF.frequency.value = 3200;
    brushF.Q.value = 1.5;
    const brushG = ctx.createGain();
    brushG.gain.value = 0.08;
    brushes.connect(brushF).connect(brushG).connect(load);
    for (const src of [motor, whine]) {
      src.start(t);
      src.stop(motorEnd);
    }
    brushes.start(t, Math.random() * 1.5);
    brushes.stop(motorEnd);

    if (catches) {
      // Misfires, then it goes
      for (const at of [done - 0.22, done - 0.07]) {
        this.burst(out, { at, D: 0.05, type: 'lowpass', f: 1000, gain: 0.65, attack: 0.001 });
        this.partial(out, { at, D: 0.1, type: 'sine', f: 105, f1: 45, gain: 0.35 });
      }
      const c = done - 0.02;
      const env = this.engine(out, {
        at: c,
        D: 2.3,
        rpm: [[0, 300], [0.1, 1400], [0.3, 2600], [0.6, 1300], [0.95, 900], [1.4, 830], [2.3, 800]],
        fires: 2,
        bright: 5,
        rasp: 0.5,
        rough: 0.55,
        sub: 0.35
      });
      const g = env.gain;
      const T = t + c;
      g.exponentialRampToValueAtTime(0.26, T + 0.04);
      g.linearRampToValueAtTime(0.32, T + 0.3);
      g.linearRampToValueAtTime(0.2, T + 0.9);
      g.setValueAtTime(0.2, T + 1.5);
      g.exponentialRampToValueAtTime(0.0001, T + 2.3);
      // A cough of unburnt fuel out of the exhaust as it catches
      this.burst(out, { at: c, D: 0.28, type: 'lowpass', f: 380, gain: 0.7, attack: 0.01 });
    } else {
      // It nearly goes: one cough and a sputter, then nothing
      const at = strokes[Math.min(3, strokes.length - 1)] + 0.1;
      this.burst(out, { at, D: 0.09, type: 'lowpass', f: 850, gain: 0.7, attack: 0.001 });
      this.partial(out, { at, D: 0.18, type: 'sine', f: 88, f1: 38, gain: 0.42 });
      this.burst(out, { at, D: 0.05, type: 'bandpass', f: 1500, q: 1.5, gain: 0.25, attack: 0.001 });
      this.burst(out, { at: at + 0.09, D: 0.06, type: 'lowpass', f: 700, gain: 0.35, attack: 0.001 });
      // Key back
      this.burst(out, { at: done + 0.5, D: 0.012, type: 'bandpass', f: 2400, q: 2, gain: 0.2, attack: 0.001 });
    }
  }

  /**
   * The Civic screaming. A small four with nothing to push spins up hard —
   * idle to the limiter in half a second — and then the limiter stutters (the
   * ECU cutting the spark, again and again), the revs hang just off it,
   * wavering, while the front tyres claw and slip, and if there's time left
   * it bites and pulls through the gears: each change a lift, a drop of
   * revs and a climb. Lets off over the last moment. `seconds` is the whole
   * thing, once — not a per-frame call.
   */
  engineRev(seconds: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const D = Math.max(1, fin(seconds, 1));
    const t = ctx.currentTime;
    const out = this.place(ctx, 0, 0.85, 0.14);
    const rel = Math.min(0.4, D * 0.25);
    const hold = D - rel;
    const rpm: [number, number][] = [];
    const key = (at: number, r: number): void => {
      const last = rpm.length ? rpm[rpm.length - 1][0] : -1;
      if (at > last + 0.002 && at <= D) rpm.push([at, r]);
    };
    const cuts: [number, number][] = []; // [start, length] of each ignition cut
    // Foot to the floor
    key(0, 950);
    key(0.1, 1600);
    key(0.24, 3500);
    key(0.38, 5500);
    key(0.5, 6900);
    // The limiter
    let x = 0.5;
    for (let k = 0; k < 5 && x + 0.07 < hold; k++) {
      cuts.push([x, 0.035]);
      key(x + 0.035, 6450);
      key(x + 0.07, 6900);
      x += 0.07;
    }
    // Wheelspin
    const spinEnd = Math.min(hold, 1.95);
    while (x + 0.12 < spinEnd) {
      x += 0.12 + Math.random() * 0.1;
      key(Math.min(x, spinEnd), 6100 + Math.random() * 650);
    }
    // It bites, and goes
    if (hold - spinEnd > 0.5) {
      let g = spinEnd + 0.18;
      key(g, 5200);
      let top = 6800;
      for (;;) {
        const from = rpm[rpm.length - 1][1];
        const peakAt = g + 1.05;
        if (peakAt + 0.12 > hold) {
          key(hold, from + (top - from) * Math.min(1, (hold - g) / 1.05));
          break;
        }
        key(peakAt, top);
        cuts.push([peakAt, 0.09]);
        key(peakAt + 0.12, top - 2200);
        g = peakAt + 0.12;
        top -= 120;
      }
    }
    key(D, rpm[rpm.length - 1][1] * 0.82);

    const env = this.engine(out, { at: 0, D, rpm, fires: 2, bright: 7, rasp: 0.45, rough: 0.2, sub: 0.3 });
    const L = 0.5;
    const g = env.gain;
    g.exponentialRampToValueAtTime(L * 0.7, t + 0.04);
    g.linearRampToValueAtTime(L, t + 0.5);
    for (const [c0, len] of cuts) {
      const c = t + c0;
      g.setValueAtTime(L, c);
      g.linearRampToValueAtTime(L * 0.28, c + 0.008);
      g.setValueAtTime(L * 0.28, c + len - 0.008);
      g.linearRampToValueAtTime(L, c + len);
    }
    g.setValueAtTime(L, t + hold);
    g.exponentialRampToValueAtTime(0.0001, t + D);
  }

  /**
   * The boss's big saloon pulling away hard and going. A V8 — four pulses a
   * revolution, the lumpy half-order and the lope that make it burble — with
   * a bark as he floors it, the clutch biting and dragging the revs down,
   * then first gear pulled long and every change a lift with a pop out of the
   * exhaust. Over `seconds` it goes away from you: the level falls, the
   * treble goes first, and everything slides a little flat (the Doppler
   * shift of something receding). Call it as the car moves off.
   */
  bigEngineDrive(seconds: number, dist = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const D = Math.max(1.5, fin(seconds, 1.5));
    const t = ctx.currentTime;
    const a = this.atten(d, 130) * 0.8 + 0.2;
    const out = this.place(ctx, d, 0.9 * a, 0.22);
    const away = ctx.createBiquadFilter();
    away.type = 'lowpass';
    away.Q.value = 0.5;
    away.frequency.setValueAtTime(7000, t);
    away.frequency.setValueAtTime(7000, t + D * 0.25);
    away.frequency.exponentialRampToValueAtTime(650, t + D);
    const fade = ctx.createGain();
    fade.gain.setValueAtTime(1, t);
    fade.gain.setValueAtTime(1, t + D * 0.28);
    fade.gain.exponentialRampToValueAtTime(0.05, t + D * 0.88);
    fade.gain.exponentialRampToValueAtTime(0.0001, t + D);
    away.connect(fade).connect(out);

    const rpm: [number, number][] = [];
    const key = (at: number, r: number): void => {
      const last = rpm.length ? rpm[rpm.length - 1][0] : -1;
      if (at > last + 0.002 && at <= D) rpm.push([at, r]);
    };
    const cuts: number[] = [];
    key(0, 1100);
    key(0.18, 3300); // the bark
    key(0.32, 2800); // the clutch biting
    let g = 0.32;
    let climb = 1.25;
    let top = 5400;
    while (g < D) {
      const from = rpm[rpm.length - 1][1];
      const peakAt = g + climb;
      if (peakAt >= D) {
        key(D, from + (top - from) * ((D - g) / climb));
        break;
      }
      key(peakAt, top);
      cuts.push(peakAt);
      key(peakAt + 0.14, top - 1900);
      g = peakAt + 0.14;
      climb *= 1.25; // taller gears take longer
      top += 100;
    }
    const sag = (at: number): number => 1 - 0.07 * Math.min(1, at / D);
    const keys = rpm.map(([at, r]) => [at, r * sag(at)] as const);

    const env = this.engine(away, { at: 0, D, rpm: keys, fires: 4, bright: 6, rasp: 0.35, rough: 0.3, sub: 0.5, lope: 0.3 });
    const L = 0.42;
    const eg = env.gain;
    eg.exponentialRampToValueAtTime(L, t + 0.05);
    for (const c0 of cuts) {
      const c = t + c0;
      if (c0 + 0.14 > D - 0.06) break;
      eg.setValueAtTime(L, c);
      eg.linearRampToValueAtTime(L * 0.35, c + 0.012);
      eg.setValueAtTime(L * 0.35, c + 0.1);
      eg.linearRampToValueAtTime(L, c + 0.14);
      this.burst(away, { at: c0 + 0.02, D: 0.05, type: 'lowpass', f: 800, gain: 0.5, attack: 0.001 }); // the pop on the lift
    }
    eg.setValueAtTime(L, t + D - 0.06);
    eg.linearRampToValueAtTime(0.0001, t + D);
  }

  /**
   * A car door. Opening: the handle's clack, the latch letting go of the
   * striker a beat later with a little ring of its spring, the rubber seal
   * unsticking, a short dry creak of hinges and the check strap's detent.
   * Shutting: the slam — a big flat panel full of air, so it's mostly a
   * thump and the whump of the cabin pressure — with the latch biting, the
   * panel's short ring (the trim damps it) and the window rattling in its
   * channel.
   */
  carDoor(open: boolean, dist = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 70) * 0.88 + 0.12;
    const out = this.place(ctx, d, 0.85 * a, 0.12);
    const r = Math.random;
    if (open) {
      this.burst(out, { D: 0.012, type: 'bandpass', f: 2400 + r() * 400, q: 2.5, gain: 0.45, attack: 0.001 });
      this.partial(out, { D: 0.03, type: 'square', f: 1100, f1: 500, gain: 0.05 });
      this.burst(out, { at: 0.055, D: 0.018, type: 'bandpass', f: 1700, q: 2, gain: 0.55, attack: 0.001 });
      this.burst(out, { at: 0.055, D: 0.06, type: 'lowpass', f: 700, gain: 0.45 });
      this.clang(out, 0.056, 900 + r() * 200, 0.03, 0.12);
      this.burst(out, { at: 0.08, D: 0.07, type: 'lowpass', f: 380, gain: 0.5, attack: 0.008 });
      this.creak(out, 0.12, 0.32, 38, 26, 1400 + r() * 300, 0.12);
      this.burst(out, { at: 0.42, D: 0.05, type: 'bandpass', f: 600, q: 1.5, gain: 0.35 });
      this.partial(out, { at: 0.42, D: 0.06, type: 'triangle', f: 260, f1: 140, gain: 0.08 });
    } else {
      this.partial(out, { D: 0.22, type: 'sine', f: 96 + r() * 14, f1: 46, glide: 0.14, gain: 0.7 });
      this.burst(out, { D: 0.14, type: 'lowpass', f: 520, gain: 0.8 });
      this.burst(out, { D: 0.2, type: 'lowpass', f: 140, gain: 1.0, attack: 0.005 });
      this.burst(out, { at: 0.004, D: 0.04, type: 'bandpass', f: 1500 + r() * 300, q: 1.8, gain: 0.5, attack: 0.001 });
      this.burst(out, { D: 0.012, type: 'highpass', f: 3000, gain: 0.18, attack: 0.001 });
      this.clang(out, 0.002, 210 + r() * 80, 0.07, 0.25);
      this.burst(out, { at: 0.01, D: 0.07, type: 'bandpass', f: 4200, q: 4, gain: 0.12 });
    }
  }

  /**
   * His foot slammed into the ground. The tarmac cracks under the heel, a
   * boom drops away to nothing, a push of air rolls out past you (a low
   * whump sweeping down), the ground carries a sub rumble a long way, and
   * grit and stones patter back down while the parked cars nearby rattle on
   * their springs.
   */
  stomp(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 110) * 0.8 + 0.2;
    const out = this.place(ctx, d, a, 0.34);
    const r = Math.random;
    this.burst(out, { D: 0.05, type: 'highpass', f: 1100, gain: 0.45, attack: 0.001 });
    this.partial(out, { D: 0.9, type: 'sine', f: 58 + r() * 8, f1: 22, glide: 0.6, gain: 0.95, attack: 0.004 });
    this.partial(out, { D: 0.3, type: 'triangle', f: 120, f1: 48, glide: 0.2, gain: 0.35 });
    this.burst(out, { D: 0.28, type: 'lowpass', f: 480, gain: 1.0 });
    this.crumple(out, 0.01, 0.1, 5, 0.35, 300, 1500);
    // The shockwave
    this.burst(out, { D: 0.5, type: 'bandpass', f: 260, f1: 70, q: 1.2, gain: 0.9, attack: 0.02 });
    // The ground carrying it
    this.burst(out, { D: 1.7, type: 'lowpass', f: 85, gain: 1.6, attack: 0.04, rate: 0.5 });
    this.burst(out, { D: 0.9, type: 'lowpass', f: 200, gain: 0.7, attack: 0.02, rate: 0.6 });
    // Debris
    for (let k = 0; k < 14; k++) {
      const at = 0.08 + Math.pow(r(), 0.8) * 1.0;
      this.burst(out, {
        at,
        D: 0.01 + r() * 0.02,
        type: 'bandpass',
        f: 1800 + r() * 3200,
        q: 3 + r() * 3,
        gain: (0.12 + r() * 0.13) * (1 - at / 1.3),
        attack: 0.001
      });
    }
    for (let k = 0; k < 3; k++) this.clang(out, 0.03 + r() * 0.12, 500 + r() * 700, 0.035, 0.18);
  }

  /**
   * A fire going, close by: the roar of it under a handful of sharp cracks
   * and pops at random through it. Called every so often for the nearest
   * fire, so it never loops the same way twice.
   */
  fireCrackle(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 18);
    if (a <= 0.02) return;
    const out = this.place(ctx, d, a * 0.55, 0.15);
    const r = Math.random;
    this.burst(out, { D: 0.5, type: 'lowpass', f: 260 + r() * 120, gain: 0.22, attack: 0.08, rate: 0.6 });
    const n = 2 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      this.burst(out, {
        at: r() * 0.4,
        D: 0.006 + r() * 0.02,
        type: 'bandpass',
        f: 1600 + r() * 3600,
        q: 2 + r() * 3,
        gain: 0.18 + r() * 0.22,
        attack: 0.001
      });
    }
  }

  /** A rocket leaving the tube: the thump of the charge and the hiss of the motor lighting, going away. */
  rocketLaunch(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 140) * 0.75 + 0.15;
    const out = this.place(ctx, d, a, 0.3);
    const r = Math.random;
    this.partial(out, { D: 0.22, type: 'sine', f: 90 + r() * 20, f1: 40, glide: 0.18, gain: 0.7, attack: 0.002 });
    this.burst(out, { D: 0.12, type: 'lowpass', f: 700, gain: 0.8 });
    this.burst(out, { D: 0.75, type: 'bandpass', f: 2600, f1: 900, q: 0.9, gain: 0.55, attack: 0.02 });
  }

  /** One coming down out of the sky: the whistle of it, dropping, and the air tearing just before it lands. */
  rocketWhistle(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const out = this.place(ctx, d, this.atten(d, 60) * 0.5, 0.2);
    const f = 1500 + Math.random() * 500;
    this.partial(out, { D: 0.9, type: 'sine', f, f1: f * 0.36, glide: 0.85, gain: 0.16, attack: 0.25 });
    this.burst(out, { D: 0.9, type: 'bandpass', f: 2400, f1: 700, q: 1.4, gain: 0.3, attack: 0.5 });
  }

  /**
   * Something going up — a rocket's warhead on a car or the ground: the
   * crack of it, a boom that drops away under hearing, the blast tearing
   * through the air, and bits coming down for a second after.
   */
  explosion(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 160) * 0.8 + 0.2;
    const out = this.place(ctx, d, a, 0.45);
    const r = Math.random;
    this.burst(out, { D: 0.06, type: 'highpass', f: 1500, gain: 0.7, attack: 0.001 });
    this.partial(out, { D: 1.3, type: 'sine', f: 62 + r() * 10, f1: 19, glide: 1.0, gain: 1.0, attack: 0.004 });
    this.burst(out, { D: 0.35, type: 'lowpass', f: 900, gain: 1.1 });
    this.burst(out, { D: 1.4, type: 'lowpass', f: 160, gain: 1.3, attack: 0.03, rate: 0.5 });
    this.burst(out, { D: 0.6, type: 'bandpass', f: 600, f1: 140, q: 0.8, gain: 0.7, attack: 0.01 });
    this.crumple(out, 0.02, 0.15, 6, 0.3, 400, 2600);
    for (let k = 0; k < 10; k++) {
      const at = 0.15 + Math.pow(r(), 0.7) * 1.1;
      this.burst(out, {
        at,
        D: 0.01 + r() * 0.02,
        type: 'bandpass',
        f: 1500 + r() * 3000,
        q: 3,
        gain: (0.1 + r() * 0.12) * (1 - at / 1.4),
        attack: 0.001
      });
    }
  }

  /**
   * The General going down: three-odd metres of man falling flat on his back
   * onto a pile of wrecks. The impact (a boom that drops below hearing, the
   * body slam), the pile crushing under him crush after crush with a long
   * tearing crunch and big panels ringing low — roofs and bonnets the size of
   * tables — the rest of him arriving a beat after his back, glass, lots,
   * and then the pile settling: loaded steel groaning and creaking, the odd
   * late clunk, grit sifting down, and a rumble that takes three seconds to
   * go. Played at the moment he lands.
   */
  giantFall(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const out = this.place(ctx, 0, 0.8, 0.4);
    const r = Math.random;
    // The impact
    this.burst(out, { D: 0.06, type: 'highpass', f: 1200, gain: 0.5, attack: 0.001 });
    this.partial(out, { D: 1.8, type: 'sine', f: 46 + r() * 6, f1: 18, glide: 1.3, gain: 1.0, attack: 0.005 });
    this.partial(out, { D: 0.7, type: 'sine', f: 84, f1: 30, glide: 0.5, gain: 0.55, attack: 0.004 });
    this.burst(out, { D: 0.55, type: 'lowpass', f: 420, gain: 1.1, attack: 0.004 });
    // The pile crushing
    this.crumple(out, 0, 0.35, 16, 0.85, 300, 2400);
    this.crumple(out, 0.25, 0.9, 18, 0.55, 250, 1800);
    this.burst(out, { at: 0.03, D: 1.1, type: 'bandpass', f: 1400, f1: 380, q: 1.4, gain: 0.55, attack: 0.02 });
    this.clang(out, 0.005, 95 + r() * 40, 0.22, 1.4);
    this.clang(out, 0.22 + r() * 0.08, 140 + r() * 60, 0.16, 1.0);
    this.clang(out, 0.55 + r() * 0.15, 190 + r() * 90, 0.12, 0.8);
    this.clang(out, 1.05 + r() * 0.2, 120 + r() * 50, 0.08, 1.1);
    // The rest of him
    this.partial(out, { at: 0.18, D: 0.4, type: 'sine', f: 72, f1: 34, gain: 0.5, attack: 0.004 });
    this.burst(out, { at: 0.18, D: 0.22, type: 'lowpass', f: 600, gain: 0.6 });
    // Glass
    this.burst(out, { at: 0.01, D: 0.08, type: 'highpass', f: 2400, gain: 0.3, attack: 0.001 });
    this.tinkle(out, 0.05, 20, 1.3, 0.055);
    this.tinkle(out, 0.6, 10, 1.0, 0.04);
    // The pile settling
    this.metalGroan(out, 0.5, 2.0, 44, 0.45);
    this.creak(out, 1.2, 0.6, 22, 50, 700, 0.35);
    this.creak(out, 1.9, 0.5, 40, 18, 950, 0.25);
    for (const at of [1.4 + r() * 0.2, 2.1 + r() * 0.2, 2.6 + r() * 0.2]) {
      this.partial(out, { at, D: 0.18, type: 'triangle', f: 130 + r() * 130, f1: 70, gain: 0.18 });
      this.burst(out, { at, D: 0.12, type: 'lowpass', f: 700, gain: 0.35 });
    }
    for (let k = 0; k < 10; k++) {
      this.burst(out, {
        at: 0.4 + r() * 2.0,
        D: 0.012 + r() * 0.02,
        type: 'bandpass',
        f: 2500 + r() * 3500,
        q: 4,
        gain: 0.06,
        attack: 0.001
      });
    }
    // The rumble
    this.burst(out, { D: 3.0, type: 'lowpass', f: 75, gain: 2.0, attack: 0.05, rate: 0.5 });
    this.burst(out, { D: 2.2, type: 'lowpass', f: 160, gain: 0.8, attack: 0.03, rate: 0.6 });
  }

  /**
   * A steel door kicked or thrown open. The latch gives with a hard dull
   * crack; the leaf flies round on its hinges into the stop, a hollow slab,
   * so it booms; the frame shudders, and it bounces back off the stop.
   */
  stairDoorBang(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.9, 0.22);
    const r = Math.random;
    // The latch, and the frame round it
    this.burst(out, { D: 0.035, type: 'bandpass', f: 1500, q: 0.8, gain: 0.6, attack: 0.001 });
    this.burst(out, { at: 0.004, D: 0.09, type: 'lowpass', f: 800, gain: 0.7 });
    this.partial(out, { D: 0.13, type: 'sine', f: 120, f1: 52, gain: 0.5, attack: 0.002 });
    // The leaf hitting the stop
    const hit = 0.13 + r() * 0.03;
    this.partial(out, { at: hit, D: 0.38, type: 'sine', f: 98 + r() * 12, f1: 38, glide: 0.24, gain: 0.9 });
    this.sheet(out, hit, 2, 1);
    // The frame shuddering: dull knocks, the gaps opening out
    let at = hit + 0.06;
    for (let k = 0; k < 4; k++) {
      this.burst(out, { at, D: 0.03, type: 'bandpass', f: 340 + r() * 160, q: 2, gain: 0.35 * (1 - k / 5), attack: 0.002 });
      at += 0.045 + k * 0.02 + r() * 0.02;
    }
    // The bounce back off the stop
    this.sheet(out, hit + 0.31, 2, 0.28);
  }

  // ------------------------------------------------------------- boss music

  /**
   * The General's music (see BOSS_PROG and friends at the top of the file),
   * through the music bus so the slider applies. Notes are scheduled on the
   * audio clock a little ahead of time by a 25 ms timer — the timer only has
   * to wake up often enough, it never sets the timing — so it loops
   * seamlessly whatever the frame rate does. If the timer stalls (a
   * background tab), the steps it missed are skipped, not fired all at once.
   * Calling it while it's playing does nothing. Leaves the menu music alone.
   */
  startBossMusic(): void {
    if (!this.ctx || this.boss) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(BOSS_LEVEL, t + 0.05);
    out.connect(this.musicBus);
    // Glue: the same soft shoulder as the lot bus, so a big ensemble hit can't crack
    const glueIn = ctx.createGain();
    glueIn.gain.value = 0.5;
    const glue = ctx.createWaveShaper();
    glue.curve = softClipCurve();
    glueIn.connect(glue).connect(out);
    const parts = ctx.createGain();
    parts.connect(glueIn);
    // And a hall: war drums want room to boom in
    const hall = ctx.createConvolver();
    hall.buffer = this.hall(ctx);
    const send = ctx.createGain();
    send.gain.value = 0.3;
    parts.connect(send).connect(hall).connect(out);

    let next = t + 0.05;
    let n = 0;
    const tick = (): void => {
      const now = ctx.currentTime;
      if (next < now - 0.02) {
        const missed = Math.ceil((now - next) / BOSS_STEP);
        next += missed * BOSS_STEP;
        n += missed;
      }
      while (next < now + 0.14) {
        this.bossStep(ctx, parts, n, next);
        next += BOSS_STEP;
        n++;
      }
    };
    tick();
    this.boss = { timer: window.setInterval(tick, 25), out };
  }

  /**
   * Fades the boss music out over `fadeSeconds` and lets it all go. Safe to
   * call when it isn't playing; pass 0 for a hard stop (a scene exit).
   */
  stopBossMusic(fadeSeconds = 2): void {
    const b = this.boss;
    if (!b || !this.ctx) return;
    this.boss = null;
    clearInterval(b.timer);
    const now = this.ctx.currentTime;
    const f = Math.max(0.03, fin(fadeSeconds, 2));
    b.out.gain.cancelScheduledValues(now);
    b.out.gain.setValueAtTime(Math.max(0.0001, b.out.gain.value), now);
    b.out.gain.exponentialRampToValueAtTime(0.0001, now + f);
    window.setTimeout(() => b.out.disconnect(), (f + 0.3) * 1000);
  }

  /**
   * A song from public/audio, through the music bus: from the top once,
   * then round and round between `loopStart` and `loopEnd` (seconds) for
   * as long as it's wanted, sample-accurate, no gap. The seam's made
   * smooth in the decoded copy: the last few milliseconds before
   * `loopEnd` fade into the ones just before `loopStart`, so what plays
   * into the jump is what played into that point the first time. Calling
   * it while the same song's going does nothing. `startAt` skips into the
   * song that far (seconds) the first time through. `cue`: it's timed to
   * something, so if it's late in loading it comes in where it would have
   * got to by then.
   */
  startTrackMusic(url: string, loopStart: number, loopEnd: number, level = 0.6, fadeIn = 0, startAt = 0, cue = false): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume();
    if (this.track?.url === url) {
      this.trackPassed = false;
      return;
    }
    this.stopTrackMusic(0.3);
    const out = ctx.createGain();
    out.gain.value = level;
    out.connect(this.musicBus);
    const t: Track = { src: null, out, url, buf: null, gain: null, loopStart, loopEnd, hold: null, holding: null, from: null };
    this.track = t;
    const asked = ctx.currentTime;
    const load = this.loadTrack(url, loopStart, loopEnd);
    load
      .then((buf) => {
        // Stopped (or another song started) while it was loading
        if (this.track !== t) return;
        t.buf = buf;
        if (fadeIn > 0) {
          // Straight up (an exponential ramp sat near silent for most of it)
          const now = ctx.currentTime;
          out.gain.setValueAtTime(0, now);
          out.gain.linearRampToValueAtTime(level, now + fadeIn);
        }
        if (t.hold) this.playHold(t, 0.05);
        else this.playTrack(t, Math.min(startAt + (cue ? ctx.currentTime - asked : 0), Math.max(0, buf.duration - 0.05)), 0);
      })
      .catch((err) => {
        // Forget the failed load, so the next time the song's wanted it's fetched again
        if (this.tracks.get(url) === load) this.tracks.delete(url);
        console.warn('[music] could not load', url, err);
      });
  }

  /** The song itself, from `at` seconds in, up over `fade`. */
  private playTrack(t: Track, at: number, fade: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = t.buf;
    // (loopEnd < 0: once through and done, down over its last couple of seconds)
    src.loop = t.loopEnd >= 0;
    src.loopStart = t.loopStart;
    src.loopEnd = t.loopEnd > 0 ? t.loopEnd : t.buf!.duration;
    const gain = ctx.createGain();
    if (fade > 0) {
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(1, ctx.currentTime + fade);
    }
    if (t.loopEnd < 0) {
      const end = ctx.currentTime + t.buf!.duration - at;
      gain.gain.setValueAtTime(1, Math.max(ctx.currentTime + fade, end - 2.4));
      gain.gain.linearRampToValueAtTime(0, end);
    }
    src.connect(gain).connect(t.out);
    src.start(0, at);
    t.src = src;
    t.gain = gain;
    t.from = { at, when: ctx.currentTime };
  }

  /** How far into the song that's playing it's got, as it's heard (seconds); −1 with none, or none started yet. */
  trackTime(): number {
    const t = this.track;
    if (!t?.from || !t.src || !this.ctx || this.ctx.state !== 'running') return -1;
    const at = t.from.at + this.ctx.currentTime - t.from.when - (this.ctx.outputLatency || 0);
    const end = t.src.loopEnd;
    return t.src.loop && at > end ? t.src.loopStart + ((at - end) % (end - t.src.loopStart)) : at;
  }

  /** Lets one of a song's players go, down over `fade` seconds. */
  private dropPlayer(src: AudioBufferSourceNode | null, gain: GainNode | null, fade: number): void {
    if (!src || !gain) return;
    const now = this.ctx!.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + fade);
    src.stop(now + fade + 0.05);
    src.onended = () => gain.disconnect();
  }

  /**
   * The song that's playing kept to one stretch of itself, `from` to `to`
   * seconds, round and round, for as long as something's being waited for
   * (unholdTrackMusic: it goes on from wherever it's got to). `back` is where
   * it comes round to, a little after `from` if that's what's on the beat.
   */
  holdTrackMusic(from: number, to: number, back = from): void {
    const t = this.track;
    if (!t || !this.ctx || t.hold) return;
    t.hold = { from, to, back };
    if (t.buf) this.playHold(t, 0.5);
  }

  private playHold(t: Track, fade: number): void {
    const ctx = this.ctx!;
    const h = t.hold!;
    const sr = t.buf!.sampleRate;
    const n = Math.round((h.to - h.from) * sr);
    const i0 = Math.round(h.from * sr);
    const back = Math.round((h.back - h.from) * sr);
    // (its own copy, its end run into what leads up to where it comes round to)
    const cut = ctx.createBuffer(t.buf!.numberOfChannels, n, sr);
    const F = Math.min(Math.round(0.2 * sr), Math.max(1, back));
    for (let c = 0; c < cut.numberOfChannels; c++) {
      const d = cut.getChannelData(c);
      d.set(t.buf!.getChannelData(c).subarray(i0, i0 + n));
      for (let i = 0; i < F && back >= F; i++) {
        const w = (i + 0.5) / F;
        d[n - F + i] = d[n - F + i] * Math.cos((w * Math.PI) / 2) + d[back - F + i] * Math.sin((w * Math.PI) / 2);
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = cut;
    src.loop = true;
    src.loopStart = back / sr;
    src.loopEnd = n / sr;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + fade);
    src.connect(gain).connect(t.out);
    src.start();
    this.dropPlayer(t.src, t.gain, fade);
    t.src = null;
    t.gain = null;
    t.holding = { src, gain, at: ctx.currentTime };
  }

  /** Out of holdTrackMusic: the song goes on. */
  unholdTrackMusic(): void {
    const t = this.track;
    if (!t || !this.ctx || !t.hold) return;
    const h = t.hold;
    t.hold = null;
    const p = t.holding;
    t.holding = null;
    if (!p) return;
    const run = this.ctx.currentTime - p.at;
    const once = h.to - h.from;
    const at = run < once ? h.from + run : h.back + ((run - once) % (h.to - h.back));
    this.playTrack(t, at, 0.25);
    this.dropPlayer(p.src, p.gain, 0.25);
  }

  /** A level ending with its song still going, in case the next one goes on with it (settleTrackMusic). */
  passTrackMusic(): void {
    this.unholdTrackMusic();
    this.trackPassed = !!this.track;
  }

  /** The next level's up: a song passed on to it that it didn't ask for goes. */
  settleTrackMusic(): void {
    if (this.trackPassed) this.stopTrackMusic(1.2);
  }

  /** A song fetched and ready ahead of time (the numbers it'll be started with), so it comes in right on its cue. */
  readyTrackMusic(url: string, loopStart: number, loopEnd: number): void {
    if (!this.ctx) return;
    const load = this.loadTrack(url, loopStart, loopEnd);
    load.catch(() => {
      if (this.tracks.get(url) === load) this.tracks.delete(url);
    });
  }

  private cuts = new Map<string, [from: number, to: number]>();

  /** A stretch of a song left out of it, `from` to `to` (seconds into the file), the same beat of the bar either end: said before it's first wanted. Where it starts and loops are counted in what's left. */
  cutTrack(url: string, from: number, to: number): void {
    this.cuts.set(url, [from, to]);
  }

  /** The song without that in it: the last of what's before run into the last of what led up to what's after. */
  private without(buf: AudioBuffer, from: number, to: number): AudioBuffer {
    const sr = buf.sampleRate;
    const a = Math.round(from * sr);
    const gap = Math.round(to * sr) - a;
    const out = this.ctx!.createBuffer(buf.numberOfChannels, buf.length - gap, sr);
    const F = Math.round(0.02 * sr);
    for (let c = 0; c < out.numberOfChannels; c++) {
      const s = buf.getChannelData(c);
      const d = out.getChannelData(c);
      d.set(s.subarray(0, a));
      d.set(s.subarray(a + gap), a);
      for (let i = 0; i < F; i++) {
        const w = ((i + 0.5) / F) * (Math.PI / 2);
        d[a - F + i] = s[a - F + i] * Math.cos(w) + s[a + gap - F + i] * Math.sin(w);
      }
    }
    return out;
  }

  private loadTrack(url: string, loopStart: number, loopEnd: number): Promise<AudioBuffer> {
    const ctx = this.ctx!;
    let load = this.tracks.get(url);
    if (!load) {
      // (no-cache: a song that 404'd before it was uploaded mustn't stay missing from the browser's cache)
      load = fetch(`${import.meta.env.BASE_URL}${url}`, { cache: 'no-cache' })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => ctx.decodeAudioData(b))
        .then((whole) => {
          const cut = this.cuts.get(url);
          const buf = cut ? this.without(whole, ...cut) : whole;
          // The seam: the tail into the loop's end crossfaded with what led into its start
          const sr = buf.sampleRate;
          const ls = Math.round(loopStart * sr);
          const le = Math.round(loopEnd * sr);
          // (a file that loops whole, loopEnd 0, was made seamless before it got here)
          const F = loopEnd > loopStart ? Math.min(Math.round(0.03 * sr), ls) : 0;
          for (let c = 0; c < buf.numberOfChannels; c++) {
            const d = buf.getChannelData(c);
            // (the same bar of the same music either side of it: the two add up as they are, or it would swell)
            let xy = 0;
            let xx = 1e-9;
            let yy = 1e-9;
            for (let i = 0; i < F; i++) {
              const x = d[le - F + i];
              const y = d[ls - F + i];
              xy += x * y;
              xx += x * x;
              yy += y * y;
            }
            const same = xy / Math.sqrt(xx * yy) > 0.9;
            for (let i = 0; i < F; i++) {
              const w = (i + 0.5) / F;
              const a = same ? 1 - w : Math.cos((w * Math.PI) / 2);
              const b = same ? w : Math.sin((w * Math.PI) / 2);
              d[le - F + i] = d[le - F + i] * a + d[ls - F + i] * b;
            }
          }
          return buf;
        });
      this.tracks.set(url, load);
    }
    return load;
  }

  /** Fades the looping song out over `fadeSeconds` and lets it go. Safe to call when nothing's playing. */
  stopTrackMusic(fadeSeconds = 1): void {
    const t = this.track;
    if (!t || !this.ctx) return;
    this.track = null;
    this.trackPassed = false;
    const now = this.ctx.currentTime;
    const f = Math.max(0.03, fadeSeconds);
    t.out.gain.cancelScheduledValues(now);
    t.out.gain.setValueAtTime(Math.max(0.0001, t.out.gain.value), now);
    t.out.gain.exponentialRampToValueAtTime(0.0001, now + f);
    window.setTimeout(() => {
      try {
        t.src?.stop();
        t.holding?.src.stop();
      } catch {
        /* never started */
      }
      t.out.disconnect();
    }, (f + 0.2) * 1000);
  }

  /**
   * The hall's impulse response: 1.3 s of noise dying away, each sample
   * smoothed into the last a little more the further in it is, so the top
   * end dies first the way it does in a real room. Made once.
   */
  private hall(ctx: AudioContext): AudioBuffer {
    if (this.hallIR && this.hallIR.sampleRate === ctx.sampleRate) return this.hallIR;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 1.3);
    const buf = ctx.createBuffer(2, len, rate);
    const fadeIn = Math.floor(rate * 0.012);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        const k = 0.3 + 0.55 * x;
        lp = lp * k + (Math.random() * 2 - 1) * (1 - k);
        data[i] = lp * Math.pow(1 - x, 2.2) * (i < fadeIn ? i / fadeIn : 1);
      }
    }
    this.hallIR = buf;
    return buf;
  }

  /** Sixteenth `n` of the score, at audio time `t`. */
  private bossStep(ctx: AudioContext, dest: AudioNode, n: number, t: number): void {
    const s = n % 16;
    const bar = Math.floor(n / 16) % 16;
    const B = bar >= 8;
    const fill = bar % 4 === 3;
    const chord = BOSS_CHORDS[BOSS_PROG[bar]];
    // A drummer, not a sequencer: a few milliseconds and a few per cent either way
    const h = (): number => t + Math.random() * 0.006;
    const v = (x: number): number => x * (0.92 + Math.random() * 0.16);

    // Drums
    if (s === 0 && bar % 8 === 0) {
      this.bossGong(ctx, dest, t);
      this.bossTaiko(dest, t, 1.1, 0.75); // the whole ensemble: a bigger drum under the first beat
    }
    const big = BOSS_BIG[s] ?? (B && s === 14 ? 0.6 : 0);
    if (big > 0) this.bossTaiko(dest, h(), v(big), 1);
    if (fill && s >= 12) this.bossTom(dest, h(), v(0.75 + (s - 12) * 0.08), [190, 160, 135, 112][s - 12]);
    else if (s === 4 || s === 12) this.bossChu(dest, h(), v(0.9));
    if (B) this.bossTick(dest, h(), v(s % 2 === 0 ? 0.55 : 0.28));
    else if (s % 4 === 2) this.bossTick(dest, h(), v(0.55));

    // Bass
    const b = BOSS_BASS[s];
    if (b !== null) {
      const eighth = s % 4 === 0;
      this.bossBass(ctx, dest, t, chord.root + b, (eighth ? 1.7 : 0.8) * BOSS_STEP, eighth ? 1 : 0.8);
    }

    // Brass
    const stabs = B ? (bar === 15 ? BOSS_STABS_TURN : BOSS_STABS_B) : bar % 2 === 0 ? BOSS_STABS_A0 : BOSS_STABS_A1;
    for (const [at, len, vel] of stabs) if (at === s) this.bossStab(ctx, dest, t, chord.brass, len, vel);

    // The horn theme
    if (B) for (const [at, note, len] of BOSS_HORN[bar - 8]) if (at === s) this.bossHorn(ctx, dest, t, note, len * BOSS_STEP);
  }

  /** The odaiko: a skin that drops in pitch as it's struck, the air in the shell, and the stick. */
  private bossTaiko(dest: AudioNode, t: number, vel: number, pitch: number): void {
    this.partial(dest, { t, D: 0.7, type: 'sine', f: 100 * pitch, f1: 50 * pitch, glide: 0.1, gain: 0.85 * vel, attack: 0.002 });
    this.burst(dest, { t, D: 0.32, type: 'bandpass', f: 140 * pitch, q: 2.2, gain: 1.5 * vel, attack: 0.002, rate: 0.7 });
    this.burst(dest, { t, D: 0.05, type: 'lowpass', f: 1500, gain: 0.45 * vel, attack: 0.001 });
  }

  /** The mid drum, on the backbeat: tighter skin, a crack, the stick on the rim. */
  private bossChu(dest: AudioNode, t: number, vel: number): void {
    this.partial(dest, { t, D: 0.3, type: 'sine', f: 220, f1: 130, glide: 0.06, gain: 0.5 * vel, attack: 0.002 });
    this.burst(dest, { t, D: 0.14, type: 'bandpass', f: 1000, q: 0.9, gain: 0.7 * vel, attack: 0.001 });
    this.burst(dest, { t, D: 0.014, type: 'highpass', f: 3500, gain: 0.3 * vel, attack: 0.001 });
  }

  /** A tom, for the fills. */
  private bossTom(dest: AudioNode, t: number, vel: number, f: number): void {
    this.partial(dest, { t, D: 0.38, type: 'sine', f, f1: f * 0.62, glide: 0.08, gain: 0.6 * vel, attack: 0.002 });
    this.burst(dest, { t, D: 0.16, type: 'bandpass', f: f * 1.7, q: 2, gain: 0.7 * vel, attack: 0.001 });
  }

  /** The shime: a tight little drum ticking the time. */
  private bossTick(dest: AudioNode, t: number, vel: number): void {
    this.burst(dest, { t, D: 0.03, type: 'bandpass', f: 3800, q: 3, gain: 0.45 * vel, attack: 0.001 });
    this.burst(dest, { t, D: 0.012, type: 'highpass', f: 7000, gain: 0.12 * vel, attack: 0.001 });
  }

  /**
   * One bass note: a saw and a square, driven, through a resonant low-pass
   * that snaps open and closes again — the growl on every note of the gallop —
   * with a clean sine under it so the root stays solid.
   */
  private bossBass(ctx: AudioContext, dest: AudioNode, t: number, note: number, len: number, vel: number): void {
    const f = midi(note);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.3 * vel, t + 0.005);
    env.gain.linearRampToValueAtTime(0.26 * vel, end);
    env.gain.exponentialRampToValueAtTime(0.0001, end + 0.07);
    env.connect(dest);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 5;
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.exponentialRampToValueAtTime(900 + 700 * vel, t + 0.008);
    lp.frequency.exponentialRampToValueAtTime(240, end + 0.07);
    const drive = ctx.createWaveShaper();
    drive.curve = driveCurve(1.8);
    const driveG = ctx.createGain();
    driveG.gain.value = 0.55;
    drive.connect(lp).connect(driveG).connect(env);
    const oscs: OscillatorNode[] = [];
    for (const [type, detune, level] of [['sawtooth', 0, 0.5], ['square', 9, 0.35]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(drive);
      oscs.push(o);
    }
    const sub = ctx.createOscillator();
    sub.frequency.value = f;
    const subG = ctx.createGain();
    subG.gain.value = 0.45;
    sub.connect(subG).connect(env);
    oscs.push(sub);
    for (const o of oscs) {
      o.start(t);
      o.stop(end + 0.1);
    }
  }

  /**
   * A brass stab: the chord on detuned saw pairs, each note scooping up into
   * pitch, through one low-pass that blats open on the attack and closes as
   * it dies — that filter envelope is what reads as "brass" rather than
   * "synth". Harder hits open it further.
   */
  private bossStab(ctx: AudioContext, dest: AudioNode, t: number, notes: readonly number[], len: number, vel: number): void {
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.075 * vel, t + 0.012);
    env.gain.linearRampToValueAtTime(0.05 * vel, end);
    env.gain.exponentialRampToValueAtTime(0.0001, end + 0.1);
    env.connect(dest);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(450, t);
    lp.frequency.exponentialRampToValueAtTime(1500 + 1800 * vel, t + 0.03);
    lp.frequency.exponentialRampToValueAtTime(700, end + 0.1);
    lp.connect(env);
    for (const note of notes) {
      const f = midi(note);
      for (const detune of [-9, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = detune;
        o.frequency.setValueAtTime(f * 0.98, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
        o.connect(lp);
        o.start(t);
        o.stop(end + 0.12);
      }
    }
  }

  /**
   * One note of the horn theme: a slower swell than the stabs, a warmer
   * filter, an octave-down triangle for weight, and vibrato that only creeps
   * in once the note has settled, the way a player does it.
   */
  private bossHorn(ctx: AudioContext, dest: AudioNode, t: number, note: number, len: number): void {
    const f = midi(note);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.085, t + 0.06);
    env.gain.linearRampToValueAtTime(0.07, end);
    env.gain.exponentialRampToValueAtTime(0.0001, end + 0.14);
    env.connect(dest);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.exponentialRampToValueAtTime(1700, t + 0.09);
    lp.frequency.linearRampToValueAtTime(1200, end);
    lp.connect(env);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.3;
    const vibG = ctx.createGain();
    vibG.gain.setValueAtTime(0, t);
    vibG.gain.setValueAtTime(0, t + 0.22);
    vibG.gain.linearRampToValueAtTime(0.006 * f, t + 0.45);
    vib.connect(vibG);
    const oscs: OscillatorNode[] = [vib];
    for (const [type, mul, detune, level] of [
      ['sawtooth', 1, -5, 1],
      ['sawtooth', 1, 6, 1],
      ['triangle', 0.5, 0, 0.6]
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      o.detune.value = detune;
      vibG.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(lp);
      oscs.push(o);
    }
    for (const o of oscs) {
      o.start(t);
      o.stop(end + 0.16);
    }
  }

  /** The tam-tam: its modes swell after the strike rather than leading with it, and a wash of shimmer over them. */
  private bossGong(ctx: AudioContext, dest: AudioNode, t: number): void {
    for (const [ratio, amp] of GONG_MODES) {
      const o = ctx.createOscillator();
      o.frequency.value = 82 * ratio * (0.99 + Math.random() * 0.02);
      const g = ctx.createGain();
      const decay = 2.6 / Math.sqrt(ratio);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05 * amp, t + 0.12 + ratio * 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
    this.burst(dest, { t, D: 2.2, type: 'bandpass', f: 2600, q: 0.7, gain: 0.08, attack: 0.25 });
  }

  // ------------------------------------------------------------ Level 10: the street

  /**
   * The Civic's engine, running: a tired 1.6 four-pot. Two firing pulses a
   * revolution through the same note / rasp / rumble layers as engine(),
   * but live — setSpeed() every frame picks a gear from the road speed
   * (five of them, with hysteresis), works out the revs, and on every
   * upshift the note dips as he lifts and the revs fall into the next gear.
   * Throttle drives it harder into the saturator and opens the rasp (the
   * grit); off it, it goes dull and quiet with a little exhaust burble. A
   * slow wobble at the cam rate is the misfire it has had since 2009.
   * setGain() for the scene's mix (cutscenes, the radio); stop() fades it.
   */
  engineLoop(): { setSpeed(mps: number, throttle: number): void; setGain(g: number): void; stop(): void } {
    const idle = { setSpeed: (): void => {}, setGain: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const level = ctx.createGain();
    level.gain.value = 1;
    level.connect(this.lotBus(ctx));
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.3, t + 0.25);
    env.connect(level);

    const sources: AudioScheduledSourceNode[] = [];
    // The note: two saws a few cents apart and the half-order square, saturated, through a low-pass that opens with the revs
    const pre = ctx.createGain();
    pre.gain.value = 0.5;
    const lump = ctx.createGain();
    lump.gain.value = 0.88;
    const drive = ctx.createWaveShaper();
    drive.curve = driveCurve(2.4);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 2.2;
    tone.frequency.value = 400;
    const noteG = ctx.createGain();
    noteG.gain.value = 0.55;
    pre.connect(lump).connect(drive).connect(tone).connect(noteG).connect(env);
    const main = ctx.createOscillator();
    main.type = 'sawtooth';
    const twin = ctx.createOscillator();
    twin.type = 'sawtooth';
    twin.detune.value = 9 + Math.random() * 6;
    const half = ctx.createOscillator();
    half.type = 'square';
    const halfG = ctx.createGain();
    halfG.gain.value = 0.32;
    main.connect(pre);
    twin.connect(pre);
    half.connect(halfG).connect(pre);
    // The tired bit: an uneven wobble at the cam rate
    const cam = ctx.createOscillator();
    cam.type = 'triangle';
    const camG = ctx.createGain();
    camG.gain.value = 0.12;
    cam.connect(camG).connect(lump.gain);
    sources.push(main, twin, half, cam);

    // The rasp: noise chopped at the firing rate
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.9;
    band.frequency.value = 600;
    const chop = ctx.createGain();
    chop.gain.value = 0.35;
    const chopDepth = ctx.createGain();
    chopDepth.gain.value = 0.65;
    main.connect(chopDepth).connect(chop.gain);
    const raspDrive = ctx.createWaveShaper();
    raspDrive.curve = driveCurve(2.5);
    const raspG = ctx.createGain();
    raspG.gain.value = 0.06;
    n.connect(band).connect(chop).connect(raspDrive).connect(raspG).connect(env);
    // The exhaust rumble
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'lowpass';
    rumble.frequency.value = 90;
    const rumbleG = ctx.createGain();
    rumbleG.gain.value = 0.6;
    n.connect(rumble).connect(rumbleG).connect(env);
    sources.push(n);
    for (const s of sources) {
      if (s === n) n.start(t, Math.random() * 1.5);
      else s.start(t);
    }

    // Gears: the top of each in m/s; revs run 1000 → ~6000 across a gear
    const TOPS = [12, 21, 30, 40, 53];
    const IDLE = 850;
    let gear = 0;
    let dipUntil = 0;
    let stopped = false;
    const setF = (p: AudioParam, v: number, tc: number): void => {
      p.setTargetAtTime(Math.max(1, fin(v, 1)), ctx.currentTime, tc);
    };
    return {
      setSpeed: (mps: number, throttle: number): void => {
        if (stopped) return;
        const now = ctx.currentTime;
        const v = Math.abs(fin(mps, 0));
        const thr = Math.max(0, Math.min(1, Math.abs(fin(throttle, 0))));
        // Pick the gear, with some hysteresis so it doesn't hunt
        let g = gear;
        while (g < TOPS.length - 1 && v > TOPS[g] * 0.97) g++;
        while (g > 0 && v < TOPS[g - 1] * 0.78) g--;
        const up = g > gear;
        gear = g;
        let rpm = 1000 + (v / TOPS[g]) * 5000;
        if (g === 0) rpm = Math.max(IDLE + thr * 1600, rpm + thr * 500 * (1 - v / TOPS[0])); // clutch slip off the line
        rpm = Math.min(6600, rpm);
        const hz = (rpm / 60) * 2;
        const tc = up ? 0.09 : 0.045;
        setF(main.frequency, hz, tc);
        setF(twin.frequency, hz, tc);
        setF(half.frequency, hz / 2, tc);
        setF(cam.frequency, rpm / 120, tc);
        setF(tone.frequency, 260 + hz * (3.2 + thr * 3.2), 0.06);
        setF(band.frequency, 300 + hz * 3.2, 0.06);
        setF(rumble.frequency, 60 + hz * 1.2, 0.06);
        pre.gain.setTargetAtTime(0.32 + thr * 0.42, now, 0.05);
        raspG.gain.setTargetAtTime(0.03 + thr * 0.2, now, 0.05);
        // Loudness: louder on the throttle and up the revs; a lift and a dip on every upshift
        const L = 0.18 + thr * 0.17 + (rpm / 6600) * 0.1;
        if (up && v > 3) {
          dipUntil = now + 0.16;
          env.gain.cancelScheduledValues(now);
          env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), now);
          env.gain.linearRampToValueAtTime(L * 0.38, now + 0.03);
          env.gain.setValueAtTime(L * 0.38, now + 0.11);
          env.gain.linearRampToValueAtTime(L, now + 0.16);
          this.burst(env, { at: 0.02, D: 0.05, type: 'lowpass', f: 700, gain: 0.25, attack: 0.001 });
        } else if (now > dipUntil) env.gain.setTargetAtTime(L, now, 0.06);
      },
      setGain: (g: number): void => {
        if (stopped) return;
        level.gain.setTargetAtTime(Math.max(0, fin(g, 1)), ctx.currentTime, 0.08);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
        for (const s of sources) {
          try {
            s.stop(now + 0.35);
          } catch {
            /* already stopped */
          }
        }
      }
    };
  }

  /**
   * An American police siren: the wail (a slow rise and fall, ~650–1450 Hz,
   * about four seconds round) for a while, then the yelp (the same sweep at
   * three a second), and back — out of a horn speaker, all mids and buzz.
   * setDistance() every frame: quieter and duller with distance, and the
   * pitch bends with how fast the distance is changing (Doppler: sharp
   * closing in, flat pulling away). stop() fades it.
   */
  /**
   * A helicopter overhead: the blade slap — low noise chopped at the rotor
   * rate, a thump every blade — over the turbine's whine. Louder and
   * brighter close; stop() fades it out.
   */
  heliLoop(): { setDistance(m: number): void; stop(): void } {
    const idle = { setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 6000;
    out.connect(air).connect(this.lotBus(ctx));
    // The blades: noise through a low band, its level chopped ~17 times a second
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 420;
    const chop = ctx.createGain();
    chop.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.type = 'sawtooth';
    lfo.frequency.value = 17;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.9;
    lfo.connect(lfoG).connect(chop.gain);
    const bias = ctx.createConstantSource();
    bias.offset.value = 0.55;
    bias.connect(chop.gain);
    noise.connect(body).connect(chop).connect(out);
    // The thump under it
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.value = 52;
    const thumpG = ctx.createGain();
    thumpG.gain.value = 0;
    lfo.connect(thumpG.gain);
    thump.connect(thumpG).connect(out);
    // The turbine
    const whine = ctx.createOscillator();
    whine.type = 'sawtooth';
    whine.frequency.value = 2350;
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 2400;
    wf.Q.value = 6;
    const wg = ctx.createGain();
    wg.gain.value = 0.05;
    whine.connect(wf).connect(wg).connect(out);
    const sources: AudioScheduledSourceNode[] = [noise, lfo, bias, thump, whine];
    for (const src of sources) src.start(t);
    let stopped = false;
    return {
      setDistance: (m: number): void => {
        if (stopped) return;
        const now = ctx.currentTime;
        const d = this.far(m);
        out.gain.setTargetAtTime(0.55 / (1 + d / 18), now, 0.1);
        air.frequency.setTargetAtTime(Math.min(9000, 14000 / (1 + d / 30)), now, 0.1);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setTargetAtTime(0.0001, now, 0.4);
        for (const src of sources) {
          try {
            src.stop(now + 2);
          } catch {
            /* already stopped */
          }
        }
      }
    };
  }

  /** A missile lock: two quick high beeps, the warning before a launch. */
  lockBeep(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const at of [0, 0.12]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 1760;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.09, t + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.08);
      o.connect(g).connect(this.sfxBus);
      o.start(t + at);
      o.stop(t + at + 0.1);
    }
  }

  /**
   * Rain, steady and everywhere: a wide hiss off the wet ground, a softer
   * wash under it, the low drum of it on cars and roofs, and drops ticking
   * close by. A loop: `set(k)` turns it up or down (1 out in it), `stop()`
   * fades it away.
   */
  rainLoop(): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
    out.connect(this.sfxBus);
    const layer = (type: BiquadFilterType, f: number, q: number, g: number, rate: number): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      src.playbackRate.value = rate;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f;
      flt.Q.value = q;
      const gn = ctx.createGain();
      gn.gain.value = g;
      src.connect(flt).connect(gn).connect(out);
      src.start(ctx.currentTime, Math.random() * 1.5);
      return src;
    };
    const srcs = [
      layer('highpass', 3600, 0.4, 0.055, 1),
      layer('bandpass', 1300, 0.55, 0.075, 0.9),
      layer('lowpass', 420, 0.7, 0.11, 0.55)
    ];
    // Drops close by: on a car roof, in a puddle, on his shoulders
    let alive = true;
    let timer = 0;
    const tick = (): void => {
      if (!alive || !this.ctx) return;
      const n = 3 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++) {
        this.burst(out, {
          at: Math.random() * 0.24,
          D: 0.006 + Math.random() * 0.014,
          type: 'bandpass',
          f: 2200 + Math.random() * 5200,
          q: 3 + Math.random() * 3,
          gain: 0.02 + Math.random() * 0.045,
          attack: 0.001
        });
      }
      timer = window.setTimeout(tick, 240);
    };
    timer = window.setTimeout(tick, 240);
    return {
      set: (k: number) => out.gain.setTargetAtTime(Math.max(0, fin(k, 0)), ctx.currentTime, 0.3),
      stop: () => {
        if (!alive) return;
        alive = false;
        window.clearTimeout(timer);
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.35);
        for (const src of srcs) src.stop(ctx.currentTime + 2);
        window.setTimeout(() => out.disconnect(), 2300);
      }
    };
  }

  /**
   * Thunder, `dist` metres off (the scene waits the sound's travel time
   * before calling this). Close, it cracks first — a tearing rip — then
   * booms; far off it is only the roll: long, low, rumbling up and down
   * as the echo comes back off the cloud and the buildings.
   */
  thunder(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const near = Math.max(0, 1 - d / 1400);
    const out = ctx.createGain();
    out.gain.value = 0.5 + 0.55 * near;
    out.connect(this.sfxBus);
    const r = Math.random;
    if (near > 0.6) {
      this.burst(out, { D: 0.3, type: 'highpass', f: 1600, gain: 0.45 * near, attack: 0.002 });
      this.crumple(out, 0, 0.25, 10, 0.3 * near, 500, 3200);
      this.burst(out, { D: 0.8, type: 'bandpass', f: 900, f1: 260, q: 0.7, gain: 0.55 * near, attack: 0.004 });
    }
    const len = 3.8 + r() * 3;
    this.burst(out, { D: len, type: 'lowpass', f: 150 + 220 * near, f1: 55, gain: 0.85, attack: 0.12 + (1 - near) * 0.5, rate: 0.35 });
    for (let k = 0; k < 7; k++) {
      const at = 0.1 + r() * len * 0.7;
      this.burst(out, { at, D: 0.5 + r() * 1.3, type: 'lowpass', f: 80 + r() * 170, gain: 0.35 + r() * 0.45, attack: 0.07, rate: 0.4 });
    }
    this.partial(out, { D: 2.2, type: 'sine', f: 46 + r() * 10, f1: 26, gain: 0.45 + 0.4 * near, attack: 0.06 });
  }

  /**
   * One round from an automated turret: a heavier gun than a rifle — a
   * harder crack, more boom, the mechanism's clack — off a tower above
   * the lot, so it carries.
   */
  turretShot(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 160) * 0.8 + 0.12;
    const out = this.place(ctx, d, 0.7 * a, 0.22);
    const r = Math.random;
    this.burst(out, { D: 0.05, type: 'highpass', f: 1800 + r() * 600, gain: 0.55, attack: 0.001 });
    this.burst(out, { D: 0.2, type: 'lowpass', f: 780, gain: 0.8 });
    this.partial(out, { D: 0.2, type: 'square', f: 105 + r() * 15, f1: 34, gain: 0.32, attack: 0.002 });
    this.partial(out, { at: 0.03, D: 0.05, type: 'triangle', f: 1900 + r() * 300, f1: 1300, gain: 0.08, attack: 0.001 });
  }

  /** A turret's servos slewing round onto somebody: a short whine. */
  turretServo(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 45);
    if (a <= 0.02) return;
    const out = this.place(ctx, d, 0.22 * a, 0.05);
    this.partial(out, { D: 0.45, type: 'sawtooth', f: 340, f1: 520, gain: 0.22, attack: 0.04 });
    this.burst(out, { D: 0.4, type: 'bandpass', f: 2400, q: 3, gain: 0.08, attack: 0.04 });
  }

  /**
   * A van at speed through a security gate: the bang of the bumper into the
   * bars, the steel tearing and folding, the hinges going, the wire
   * whipping, and the two leaves clanging down onto the road.
   */
  /**
   * A roller shutter: the slats rattling up their channels for `dur`
   * seconds as it's heaved, or (`slam`) dropped and hitting the floor.
   */
  shutterRattle(dur: number, slam = false): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.55, 0.25);
    const r = Math.random;
    const n = Math.max(3, Math.round(dur * 22));
    for (let i = 0; i < n; i++) {
      const at = (i / n) * dur + r() * 0.02;
      this.burst(out, { at, D: 0.03, type: 'bandpass', f: 1800 + r() * 1400, q: 4, gain: 0.12 + r() * 0.08, attack: 0.002 });
      if (i % 3 === 0) this.clang(out, at, 420 + r() * 160, 0.05, 0.18);
    }
    this.crumple(out, 0, dur, Math.round(dur * 10), 0.25, 500, 3200);
    if (slam) {
      this.clang(out, dur, 150 + r() * 30, 0.55, 1.3);
      this.burst(out, { at: dur, D: 0.3, type: 'lowpass', f: 500, gain: 0.9 });
      this.crumple(out, dur, 0.25, 10, 0.5, 300, 2200);
    }
  }

  gateCrash(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 160) * 0.85 + 0.15;
    const out = this.place(ctx, d, a, 0.32);
    const r = Math.random;
    this.burst(out, { D: 0.04, type: 'highpass', f: 1500, gain: 0.6, attack: 0.001 });
    this.partial(out, { D: 0.8, type: 'sine', f: 70 + r() * 12, f1: 28, glide: 0.5, gain: 0.95 });
    this.burst(out, { D: 0.35, type: 'lowpass', f: 520, gain: 0.9 });
    this.crumple(out, 0, 0.18, 14, 0.85, 350, 2800);
    this.crumple(out, 0.12, 0.4, 12, 0.55, 280, 2200);
    this.clang(out, 0.02, 190 + r() * 40, 0.4, 1.4);
    this.clang(out, 0.09, 260 + r() * 50, 0.3, 1.1);
    // The leaves hitting the road
    this.clang(out, 0.55 + r() * 0.15, 150 + r() * 30, 0.35, 1.6);
    this.burst(out, { at: 0.55, D: 0.25, type: 'lowpass', f: 600, gain: 0.5 });
    this.clang(out, 0.8 + r() * 0.2, 170 + r() * 30, 0.28, 1.4);
    this.burst(out, { at: 0.82, D: 0.2, type: 'lowpass', f: 650, gain: 0.4 });
    // The wire: thin whips
    for (let k = 0; k < 4; k++) this.burst(out, { at: 0.05 + r() * 0.4, D: 0.12, type: 'bandpass', f: 3200, f1: 900, q: 6, gain: 0.12, attack: 0.002 });
  }

  /**
   * A base alarm: the two-tone klaxon on the towers, whooping across the lot
   * in the rain. A loop; `set(k)` turns it up or down, `stop()` lets it die.
   */
  klaxonLoop(): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 3200;
    out.connect(air).connect(this.lotBus(ctx));
    const send = ctx.createGain();
    send.gain.value = 0.3;
    air.connect(send).connect(this.echoBus(ctx));
    const speaker = ctx.createBiquadFilter();
    speaker.type = 'bandpass';
    speaker.frequency.value = 700;
    speaker.Q.value = 0.8;
    const buzz = ctx.createWaveShaper();
    buzz.curve = driveCurve(2);
    buzz.connect(speaker).connect(out);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    // Whoop: rising, then a gap, over and over
    const lfo = ctx.createOscillator();
    lfo.type = 'sawtooth';
    lfo.frequency.value = 0.55;
    const depth = ctx.createGain();
    depth.gain.value = 170;
    osc.frequency.value = 480;
    lfo.connect(depth).connect(osc.frequency);
    const gate = ctx.createGain();
    gate.gain.value = 0.5;
    const gl = ctx.createOscillator();
    gl.type = 'square';
    gl.frequency.value = 0.55;
    const gd = ctx.createGain();
    gd.gain.value = 0.5;
    gl.connect(gd).connect(gate.gain);
    osc.connect(gate).connect(buzz);
    osc.start(t);
    lfo.start(t);
    gl.start(t);
    let alive = true;
    return {
      set: (k: number) => out.gain.setTargetAtTime(Math.max(0, fin(k, 0)) * 0.16, ctx.currentTime, 0.25),
      stop: () => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
        for (const o of [osc, lfo, gl]) o.stop(ctx.currentTime + 2.5);
        window.setTimeout(() => out.disconnect(), 2700);
      }
    };
  }

  /** A grenade landing and skittering on wet tarmac: a dull tok and a short scrape. */
  grenadeBounce(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 30);
    if (a <= 0.02) return;
    const out = this.place(ctx, d, 0.5 * a, 0.05);
    this.partial(out, { D: 0.07, type: 'triangle', f: 820 + Math.random() * 200, f1: 500, gain: 0.35, attack: 0.001 });
    this.burst(out, { D: 0.05, type: 'bandpass', f: 2400, q: 2, gain: 0.25, attack: 0.001 });
    this.burst(out, { at: 0.04, D: 0.18, type: 'bandpass', f: 1500, q: 1.2, gain: 0.1, attack: 0.01 });
  }

  /** The pin coming out: the ring's scrape, the click, and the spoon flying off as it leaves the hand. */
  grenadePin(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const out = this.place(ctx, 0, 0.5, 0);
    this.burst(out, { D: 0.08, type: 'bandpass', f: 3800, f1: 2400, q: 3, gain: 0.25, attack: 0.004 });
    this.partial(out, { at: 0.07, D: 0.05, type: 'triangle', f: 2600, f1: 1900, gain: 0.25, attack: 0.001 });
  }

  /** Rockets back in the pack: the empty one sliding out, the full one in, the latch. */
  launcherReload(at = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const out = this.place(ctx, 0, 0.55, 0);
    this.burst(out, { at, D: 0.35, type: 'bandpass', f: 900, f1: 1600, q: 1.5, gain: 0.25, attack: 0.03 });
    this.clang(out, at + 0.55, 420, 0.12, 0.4);
    this.burst(out, { at: at + 0.55, D: 0.06, type: 'lowpass', f: 700, gain: 0.4, attack: 0.002 });
    this.partial(out, { at: at + 0.95, D: 0.05, type: 'square', f: 1400, f1: 900, gain: 0.2, attack: 0.001 });
    this.burst(out, { at: at + 0.95, D: 0.04, type: 'highpass', f: 2600, gain: 0.3, attack: 0.001 });
  }

  /** Concrete and steel coming down: a tower folding, the floors going one onto another, the dust after. */
  towerCollapse(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const a = this.atten(d, 220) * 0.8 + 0.2;
    const out = this.place(ctx, d, a, 0.4);
    const r = Math.random;
    this.burst(out, { D: 2.6, type: 'lowpass', f: 260, f1: 90, gain: 0.85, attack: 0.15, rate: 0.5 });
    this.partial(out, { at: 0.9, D: 1.4, type: 'sine', f: 58, f1: 24, gain: 0.8, attack: 0.01 });
    this.burst(out, { at: 0.9, D: 0.5, type: 'lowpass', f: 700, gain: 0.8 });
    this.crumple(out, 0.1, 1.2, 18, 0.5, 250, 1800);
    this.clang(out, 0.4 + r() * 0.3, 120 + r() * 30, 0.25, 1.8);
    this.clang(out, 1.0 + r() * 0.4, 160 + r() * 30, 0.2, 1.4);
    for (let k = 0; k < 14; k++) {
      const at = 1 + Math.pow(r(), 0.8) * 2.2;
      this.burst(out, { at, D: 0.02 + r() * 0.05, type: 'bandpass', f: 600 + r() * 2400, q: 2, gain: (0.08 + r() * 0.12) * (1 - (at - 1) / 2.6), attack: 0.002 });
    }
  }

  sirenLoop(): { setDistance(m: number): void; stop(): void } {
    const idle = { setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.Q.value = 0.5;
    air.frequency.value = 9000;
    out.connect(air).connect(this.lotBus(ctx));
    const send = ctx.createGain();
    send.gain.value = 0.18;
    air.connect(send).connect(this.echoBus(ctx));

    const speaker = ctx.createBiquadFilter();
    speaker.type = 'bandpass';
    speaker.frequency.value = 1250;
    speaker.Q.value = 0.65;
    const buzz = ctx.createWaveShaper();
    buzz.curve = driveCurve(1.8);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.4);
    buzz.connect(speaker).connect(env).connect(out);

    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 1050;
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 1050;
    saw.detune.value = 6;
    const oscG = ctx.createGain();
    oscG.gain.value = 0.5;
    const sawG = ctx.createGain();
    sawG.gain.value = 0.35;
    osc.connect(oscG).connect(buzz);
    saw.connect(sawG).connect(buzz);
    // The sweep
    const lfo = ctx.createOscillator();
    lfo.type = 'triangle';
    const depth = ctx.createGain();
    depth.gain.value = 400;
    lfo.connect(depth);
    depth.connect(osc.frequency);
    depth.connect(saw.frequency);
    // Wail ~9 s, yelp ~3.5 s, round and round for twenty minutes (each change one automation event)
    let s = t;
    lfo.frequency.setValueAtTime(0.23, s);
    while (s < t + 1200) {
      s += 8.7;
      lfo.frequency.setValueAtTime(3.1, s);
      s += 3.5;
      lfo.frequency.setValueAtTime(0.23, s);
    }
    // Doppler, in cents
    const bend = ctx.createConstantSource();
    bend.offset.value = 0;
    bend.connect(osc.detune);
    bend.connect(saw.detune);
    const sources: AudioScheduledSourceNode[] = [osc, saw, lfo, bend];
    for (const src of sources) src.start(t);

    let lastM = NaN;
    let lastT = 0;
    let vr = 0;
    let stopped = false;
    return {
      setDistance: (m: number): void => {
        if (stopped) return;
        const now = ctx.currentTime;
        const d = this.far(m);
        if (Number.isFinite(lastM) && now - lastT > 0.005) {
          const raw = (d - lastM) / (now - lastT);
          vr += (Math.max(-80, Math.min(80, raw)) - vr) * 0.25;
        }
        lastM = d;
        lastT = now;
        const factor = 343 / (343 + vr);
        const cents = Math.max(-260, Math.min(260, 1200 * Math.log2(factor)));
        bend.offset.setTargetAtTime(cents, now, 0.12);
        out.gain.setTargetAtTime(0.16 / (1 + d / 22), now, 0.08);
        air.frequency.setTargetAtTime(Math.min(14000, 20000 / (1 + d / 25)), now, 0.08);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
        for (const src of sources) {
          try {
            src.stop(now + 0.65);
          } catch {
            /* already stopped */
          }
        }
      }
    };
  }

  /**
   * A car horn, `dist` metres off: the usual pair of disc horns a major
   * third apart, square and buzzy through the grille, a short angry blast
   * (sometimes two). Quieter and duller with distance.
   */
  horn(dist: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const d = this.far(dist);
    const t = ctx.currentTime;
    const a = this.atten(d, 160) * 0.85 + 0.15;
    const out = this.place(ctx, d, 0.32 * a, 0.16);
    const speaker = ctx.createBiquadFilter();
    speaker.type = 'bandpass';
    speaker.frequency.value = 900;
    speaker.Q.value = 0.7;
    const buzz = ctx.createWaveShaper();
    buzz.curve = driveCurve(1.5);
    buzz.connect(speaker).connect(out);
    const p = 0.9 + Math.random() * 0.2;
    const blasts = Math.random() < 0.35 ? 2 : 1;
    const lens = blasts === 2 ? [0.16, 0.42] : [0.3 + Math.random() * 0.35];
    let at = t;
    for (const D of lens) {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(1, at + 0.012);
      env.gain.setValueAtTime(1, at + D - 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, at + D);
      env.connect(buzz);
      for (const f of [415, 522]) {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f * p;
        const g = ctx.createGain();
        g.gain.value = 0.5;
        o.connect(g).connect(env);
        o.start(at);
        o.stop(at + D + 0.02);
      }
      at += D + 0.09;
    }
  }

  /** The radar gun locking on: two quick pips and a held tone, thin and electronic, from the dash. */
  radarBeep(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.place(ctx, 0, 0.16, 0);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5000;
    lp.connect(out);
    const notes: [number, number, number][] = [
      [0, 0.07, 2350],
      [0.11, 0.07, 2350],
      [0.22, 0.55, 2800]
    ];
    for (const [at, D, f] of notes) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      const g = ctx.createGain();
      const s = t + at;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.5, s + 0.004);
      g.gain.setValueAtTime(0.5, s + D - 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + D);
      o.connect(g).connect(lp);
      o.start(s);
      o.stop(s + D + 0.02);
    }
  }

  /**
   * Tyres sliding, continuously: the squeal of tyreSqueal() held open —
   * the wandering stick-slip tone, its harsh octave, the rubber hiss, all
   * chattering — with set(slide) every frame (0 silent .. 1 full drift):
   * louder, and a little higher and harsher, the more it slides.
   */
  tyreSlideLoop(): { set(slide: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this.place(ctx, 0, 0.75, 0.14);
    const env = ctx.createGain();
    env.gain.value = 0;
    env.connect(out);
    const chatter = ctx.createGain();
    chatter.gain.value = 0.75;
    chatter.connect(env);
    const chat = ctx.createOscillator();
    chat.frequency.value = 17 + Math.random() * 8;
    const chatDepth = ctx.createGain();
    chatDepth.gain.value = 0.25;
    chat.connect(chatDepth).connect(chatter.gain);

    const base = 1150 * (0.95 + Math.random() * 0.1);
    // The load wandering: two slow LFOs at awkward rates into the detune, and a quick shake
    const w1 = ctx.createOscillator();
    w1.frequency.value = 0.37;
    const w1g = ctx.createGain();
    w1g.gain.value = 260;
    const w2 = ctx.createOscillator();
    w2.frequency.value = 1.13;
    const w2g = ctx.createGain();
    w2g.gain.value = 140;
    const lift = ctx.createConstantSource();
    lift.offset.value = 0;
    w1.connect(w1g);
    w2.connect(w2g);
    const shake = ctx.createOscillator();
    shake.frequency.value = 9 + Math.random() * 4;
    const shakeG = ctx.createGain();
    shakeG.gain.value = 30;
    shake.connect(shakeG);
    const toneBus = ctx.createGain();
    const edge = ctx.createWaveShaper();
    edge.curve = driveCurve(1.5);
    const toneBand = ctx.createBiquadFilter();
    toneBand.type = 'bandpass';
    toneBand.frequency.value = 1350;
    toneBand.Q.value = 0.8;
    const toneG = ctx.createGain();
    toneG.gain.value = 0.18;
    toneBus.connect(edge).connect(toneBand).connect(toneG).connect(chatter);
    const oscs: OscillatorNode[] = [];
    const harsh = ctx.createGain();
    harsh.gain.value = 0.15;
    for (const [type, mul] of [['triangle', 1], ['sawtooth', 2.01]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = base * mul;
      w1g.connect(o.detune);
      w2g.connect(o.detune);
      lift.connect(o.detune);
      shakeG.connect(o.frequency);
      if (type === 'sawtooth') o.connect(harsh).connect(toneBus);
      else o.connect(toneBus);
      oscs.push(o);
    }
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    for (const [f, q, lv] of [[2300, 1.3, 0.35], [900, 2.5, 0.3]] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = lv;
      n.connect(bp).connect(g).connect(chatter);
    }
    const sources: AudioScheduledSourceNode[] = [chat, w1, w2, lift, shake, ...oscs, n];
    for (const src of sources) {
      if (src === n) n.start(t, Math.random() * 1.5);
      else src.start(t);
    }
    let stopped = false;
    return {
      set: (slide: number): void => {
        if (stopped) return;
        const now = ctx.currentTime;
        const k = Math.max(0, Math.min(1, fin(slide, 0)));
        const g = k < 0.06 ? 0 : Math.pow((k - 0.06) / 0.94, 1.3);
        env.gain.setTargetAtTime(g, now, g > env.gain.value ? 0.04 : 0.09);
        lift.offset.setTargetAtTime(k * 260, now, 0.1);
        harsh.gain.setTargetAtTime(0.12 + k * 0.25, now, 0.1);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(env.gain.value, now);
        env.gain.linearRampToValueAtTime(0, now + 0.15);
        for (const src of sources) {
          try {
            src.stop(now + 0.2);
          } catch {
            /* already stopped */
          }
        }
      }
    };
  }

  /**
   * A business jet's two engines: a deep roar of filtered noise that swells
   * and opens up with thrust, and the turbines' whine on top, rising in pitch
   * as they spool. setThrust(0..1) spools them; setDistance() dulls and
   * quietens them as the jet goes away; stop() fades out.
   */
  jetEngine(): { setThrust(k: number): void; setDistance(m: number): void; stop(): void } {
    return this.thrusterLoop(false);
  }

  // ------------------------------------------------------------ level 13

  /**
   * A cloud of flies: a few buzzing wings (thin saws round 200 Hz, each
   * wandering in pitch and loudness on its own) through a nasal band. Louder
   * as he gets close; setDistance() each frame.
   */
  fliesLoop(): { setDistance(m: number): void; stop(): void } {
    const idle = { setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 900;
    band.Q.value = 0.8;
    band.connect(out).connect(this.sfxBus);
    const nodes: AudioScheduledSourceNode[] = [];
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 170 + Math.random() * 90;
      const wob = ctx.createOscillator();
      wob.frequency.value = 0.6 + Math.random() * 2.2;
      const wobG = ctx.createGain();
      wobG.gain.value = 18 + Math.random() * 20;
      wob.connect(wobG).connect(o.frequency);
      const amp = ctx.createGain();
      amp.gain.value = 0.25;
      const swell = ctx.createOscillator();
      swell.frequency.value = 0.2 + Math.random() * 0.7;
      const swellG = ctx.createGain();
      swellG.gain.value = 0.22;
      swell.connect(swellG).connect(amp.gain);
      o.connect(amp).connect(band);
      for (const n of [o, wob, swell]) {
        n.start();
        nodes.push(n);
      }
    }
    let stopped = false;
    return {
      setDistance: (m: number): void => {
        if (stopped) return;
        const d = Math.max(0.5, fin(m, 30));
        out.gain.setTargetAtTime(Math.min(0.09, 0.5 / (d * d + 4)), ctx.currentTime, 0.15);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        for (const n of nodes) n.stop(ctx.currentTime + 1);
      }
    };
  }

  /**
   * Where he is, as a bed under everything: the sewer (trickling water, a
   * hum in the pipes, drips) or the hall (a deep machine drone, the rails far
   * below rumbling, now and then a clank off in the dark). `mix(sewer, hall)`.
   */
  undergroundLoop(): { mix(sewer: number, hall: number): void; stop(): void } {
    const idle = { mix: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const sewer = ctx.createGain();
    const hall = ctx.createGain();
    sewer.gain.value = 0;
    hall.gain.value = 0;
    sewer.connect(this.sfxBus);
    hall.connect(this.sfxBus);
    const srcs: AudioScheduledSourceNode[] = [];
    const noise = (dest: AudioNode, type: BiquadFilterType, f: number, q: number, g: number, rate: number): void => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuffer;
      s.loop = true;
      s.playbackRate.value = rate;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f;
      flt.Q.value = q;
      const gn = ctx.createGain();
      gn.gain.value = g;
      s.connect(flt).connect(gn).connect(dest);
      s.start(ctx.currentTime, Math.random());
      srcs.push(s);
    };
    const tone = (dest: AudioNode, f: number, g: number, type: OscillatorType = 'sine'): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const gn = ctx.createGain();
      gn.gain.value = g;
      o.connect(gn).connect(dest);
      o.start();
      srcs.push(o);
    };
    // Sewer: running water, the pipes' hum
    noise(sewer, 'bandpass', 700, 0.7, 0.05, 0.7);
    noise(sewer, 'lowpass', 260, 0.6, 0.08, 0.5);
    tone(sewer, 58, 0.03, 'triangle');
    tone(sewer, 117, 0.012, 'sawtooth');
    // Hall: the drone of the place, the rails' rumble
    noise(hall, 'lowpass', 120, 0.9, 0.22, 0.4);
    noise(hall, 'bandpass', 380, 1.2, 0.035, 0.6);
    tone(hall, 41, 0.05);
    tone(hall, 82.5, 0.018, 'triangle');
    let alive = true;
    let timer = 0;
    let sK = 0;
    let hK = 0;
    const tick = (): void => {
      if (!alive || !this.ctx) return;
      // A drip in the sewer; a clank somewhere out in the hall
      if (sK > 0.1 && Math.random() < 0.8) {
        const f = 900 + Math.random() * 1400;
        this.partial(sewer, { at: Math.random() * 0.3, D: 0.12, type: 'sine', f, f1: f * 1.8, gain: 0.05 + Math.random() * 0.05, attack: 0.002 });
      }
      if (hK > 0.1 && Math.random() < 0.18) this.clang(hall, Math.random() * 0.4, 90 + Math.random() * 160, 0.04 + Math.random() * 0.05, 1.2 + Math.random());
      timer = window.setTimeout(tick, 420 + Math.random() * 500);
    };
    timer = window.setTimeout(tick, 400);
    return {
      mix: (s: number, h: number): void => {
        sK = s;
        hK = h;
        sewer.gain.setTargetAtTime(Math.max(0, s), ctx.currentTime, 0.5);
        hall.gain.setTargetAtTime(Math.max(0, h), ctx.currentTime, 0.5);
      },
      stop: (): void => {
        if (!alive) return;
        alive = false;
        window.clearTimeout(timer);
        sewer.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        hall.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        for (const s of srcs) s.stop(ctx.currentTime + 1.5);
      }
    };
  }

  /** An empty steel bucket hitting tarmac: a dull bang, the ring of it hollow, the bail rattling. `hard` 0..1. */
  bucketClank(dist: number, hard: number): void {
    if (!this.ctx) return;
    const d = this.far(dist);
    const a = this.atten(d, 45) * (0.25 + 0.75 * hard);
    if (a < 0.01) return;
    const out = this.place(this.ctx, d, 0.55 * a, 0.16);
    const r = Math.random;
    const f = 430 + r() * 90;
    this.burst(out, { D: 0.03, type: 'bandpass', f: 1500 + r() * 500, q: 1.2, gain: 0.8, attack: 0.001 });
    this.partial(out, { D: 0.09, type: 'sine', f: 190, f1: 120, gain: 0.5, attack: 0.001 });
    for (const [m, g, D] of [[1, 0.3, 0.22], [1.74, 0.2, 0.3], [2.61, 0.13, 0.26], [4.1, 0.07, 0.16]] as const) this.partial(out, { D: D * (0.6 + 0.6 * hard), type: 'sine', f: f * m * (0.99 + r() * 0.02), gain: g, attack: 0.001 });
    for (let i = 0; i < 3; i++) this.burst(out, { at: 0.03 + r() * 0.12, D: 0.012, type: 'bandpass', f: 3200 + r() * 1500, q: 5, gain: 0.22, attack: 0.001 });
  }

  /** Oil out of a bucket for `seconds`: glugging, and a thick spatter on the road going by. */
  oilPour(seconds: number, dist: number): void {
    if (!this.ctx) return;
    const d = this.far(dist);
    const out = this.place(this.ctx, d, 0.5 * this.atten(d, 28), 0.05);
    this.burst(out, { D: seconds, type: 'bandpass', f: 900, f1: 600, q: 0.7, gain: 0.3, attack: 0.2 });
    for (let t = 0.1; t < seconds - 0.2; t += 0.13 + Math.random() * 0.09) this.partial(out, { at: t, D: 0.1, type: 'sine', f: 150 + Math.random() * 60, f1: 260 + Math.random() * 90, glide: 0.07, gain: 0.3, attack: 0.01 });
  }

  /** Into the sludge: a heavy plop and the slop after it (`big` for a whole body coming down in it). */
  splash(big: boolean): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, big ? 0.7 : 0.25, big ? 0.3 : 0);
    this.burst(out, { D: big ? 0.6 : 0.22, type: 'lowpass', f: big ? 1800 : 1200, f1: 300, gain: 0.6, attack: 0.004 });
    this.partial(out, { D: big ? 0.35 : 0.15, type: 'sine', f: big ? 180 : 260, f1: 70, gain: 0.5, attack: 0.002 });
    if (big) for (let i = 0; i < 6; i++) this.burst(out, { at: 0.15 + Math.random() * 0.7, D: 0.08, type: 'bandpass', f: 600 + Math.random() * 900, q: 2, gain: 0.15, attack: 0.003 });
  }

  /** Down the tube: rushing air and the scrape of him on the steel, rising for `seconds`. */
  slideWhoosh(seconds: number): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.5, 0.4);
    this.burst(out, { D: seconds, type: 'bandpass', f: 300, f1: 1600, q: 0.8, gain: 0.5, attack: 0.6 });
    this.burst(out, { D: seconds, type: 'lowpass', f: 140, f1: 400, q: 0.7, gain: 0.6, attack: 0.4 });
    for (let t = 0.3; t < seconds; t += 0.25 + Math.random() * 0.3) this.burst(out, { at: t, D: 0.12, type: 'highpass', f: 2500, gain: 0.08 + Math.random() * 0.08, attack: 0.01 });
  }

  /** A rat: a chirp or two (`dying`: a long falling squeal). */
  ratSqueak(dying = false, dist = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, dying ? 0.45 : 0.18, 0.25);
    const n = dying ? 2 : 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const at = i * (0.08 + Math.random() * 0.05);
      const f = 2700 + Math.random() * 1300;
      this.partial(out, { at, D: dying ? 0.32 : 0.07, type: 'sine', f, f1: dying ? f * 0.5 : f * 1.2, gain: 0.5, attack: 0.004 });
      this.partial(out, { at, D: dying ? 0.28 : 0.06, type: 'triangle', f: f * 1.52, f1: dying ? f * 0.8 : f * 1.7, gain: 0.14, attack: 0.004 });
    }
  }

  /** His boot on a ladder rung. */
  ladderRung(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.18, 0.2);
    this.clang(out, 0, 520 + Math.random() * 80, 0.12, 0.25);
  }

  /** A big lever thrown: a ratchet and a heavy clunk home. */
  leverThrow(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.55, 0.3);
    for (let i = 0; i < 5; i++) this.burst(out, { at: i * 0.06, D: 0.03, type: 'bandpass', f: 2600, q: 4, gain: 0.25, attack: 0.001 });
    this.clang(out, 0.32, 160, 0.3, 0.9);
    this.partial(out, { at: 0.32, D: 0.2, type: 'sine', f: 110, f1: 50, gain: 0.5, attack: 0.002 });
  }

  /** The platform's winch: a whine and a grind while it runs. set(0..1) runs it; setDistance. */
  winchLoop(): { set(k: number): void; setDistance(m: number): void; stop(): void } {
    const idle = { set: (): void => {}, setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 95;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 600;
    const og = ctx.createGain();
    og.gain.value = 0.12;
    o.connect(flt).connect(og).connect(out);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 1400;
    nf.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.value = 0.18;
    n.connect(nf).connect(ng).connect(out);
    o.start();
    n.start();
    let k = 0;
    let dist = 1;
    let stopped = false;
    const apply = (): void => {
      out.gain.setTargetAtTime(k * Math.min(1, 10 / (dist + 6)) * 0.6, ctx.currentTime, 0.15);
    };
    return {
      set: (v: number): void => {
        if (stopped) return;
        k = Math.max(0, Math.min(1, fin(v, 0)));
        apply();
      },
      setDistance: (m: number): void => {
        if (stopped) return;
        dist = Math.max(0, fin(m, 20));
        apply();
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        o.stop(ctx.currentTime + 1);
        n.stop(ctx.currentTime + 1);
      }
    };
  }

  /** A grenade's pin out and a beep-beep counting down (the door charge), `n` beeps from now. */
  chargeBeep(urgent: boolean): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.3, 0.2);
    this.partial(out, { D: 0.09, type: 'square', f: urgent ? 2200 : 1700, gain: 0.3, attack: 0.002 });
  }

  /** A jetpack: a ragged blowtorch roar and hiss, no turbine whine; sputters when setThrust jumps about. */
  jetpackLoop(): { setThrust(k: number): void; setDistance(m: number): void; stop(): void } {
    return this.thrusterLoop(true);
  }

  // ------------------------------------------------------------ Level 14

  /** The building coming down: a deep grinding roar with cracks and thumps in it. set(0..1). */
  rumbleLoop(): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const srcs: AudioScheduledSourceNode[] = [];
    const layer = (type: BiquadFilterType, f: number, q: number, g: number, rate: number): void => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuffer;
      s.loop = true;
      s.playbackRate.value = rate;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f;
      flt.Q.value = q;
      const gn = ctx.createGain();
      gn.gain.value = g;
      s.connect(flt).connect(gn).connect(out);
      s.start(ctx.currentTime, Math.random());
      srcs.push(s);
    };
    layer('lowpass', 90, 0.8, 0.9, 0.35);
    layer('bandpass', 260, 1.4, 0.18, 0.5);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 33;
    const sg = ctx.createGain();
    sg.gain.value = 0.25;
    sub.connect(sg).connect(out);
    sub.start();
    srcs.push(sub);
    let alive = true;
    let k = 0;
    let timer = 0;
    const tick = (): void => {
      if (!alive || !this.ctx) return;
      if (k > 0.05) {
        // Cracks and the thump of something heavy landing
        if (Math.random() < 0.7) this.burst(out, { D: 0.08 + Math.random() * 0.1, type: 'bandpass', f: 900 + Math.random() * 1600, q: 2, gain: 0.25 * k, attack: 0.002 });
        if (Math.random() < 0.4) this.partial(out, { D: 0.3, type: 'sine', f: 70 + Math.random() * 30, f1: 35, gain: 0.5 * k, attack: 0.004 });
      }
      timer = window.setTimeout(tick, 120 + Math.random() * 260);
    };
    timer = window.setTimeout(tick, 100);
    return {
      set: (v: number): void => {
        k = Math.max(0, Math.min(1.2, v));
        out.gain.setTargetAtTime(0.55 * k, ctx.currentTime, 0.3);
      },
      stop: (): void => {
        if (!alive) return;
        alive = false;
        window.clearTimeout(timer);
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
        for (const s of srcs) s.stop(ctx.currentTime + 2);
      }
    };
  }

  /** The portal: a low, beating hum and a high shimmer over it, louder the nearer he is. */
  portalHum(): { setDistance(m: number): void; stop(): void } {
    const idle = { setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const srcs: AudioScheduledSourceNode[] = [];
    for (const [f, g, type] of [[55, 0.3, 'sine'], [55.7, 0.25, 'sine'], [110.4, 0.1, 'triangle'], [331, 0.025, 'sawtooth']] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const gn = ctx.createGain();
      gn.gain.value = g;
      o.connect(gn).connect(out);
      o.start();
      srcs.push(o);
    }
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuffer;
    s.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 3200;
    flt.Q.value = 3;
    const ng = ctx.createGain();
    ng.gain.value = 0.06;
    s.connect(flt).connect(ng).connect(out);
    s.start();
    srcs.push(s);
    let alive = true;
    return {
      setDistance: (m: number): void => {
        if (!alive) return;
        out.gain.setTargetAtTime(Math.min(0.6, 5 / (m + 4)) * 0.6, ctx.currentTime, 0.2);
      },
      stop: (): void => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        for (const x of srcs) x.stop(ctx.currentTime + 1.5);
      }
    };
  }

  /** Swelling: a rubbery stretching squeal, rising, with creaks, over `seconds`. */
  inflate(seconds: number): { stop(): void } {
    const idle = { stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = this.place(ctx, 0, 0.45, 0.1);
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(520, t + seconds);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 23;
    const lg = ctx.createGain();
    lg.gain.value = 18;
    lfo.connect(lg).connect(o.frequency);
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(400, t);
    flt.frequency.exponentialRampToValueAtTime(1800, t + seconds);
    flt.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.3);
    g.gain.setValueAtTime(0.35, t + seconds - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.1);
    o.connect(flt).connect(g).connect(out);
    o.start(t);
    lfo.start(t);
    o.stop(t + seconds + 0.2);
    lfo.stop(t + seconds + 0.2);
    for (let a = 0.2; a < seconds; a += 0.18 + Math.random() * 0.2) this.burst(out, { at: a, D: 0.07, type: 'bandpass', f: 500 + a * 400, q: 6, gain: 0.12, attack: 0.004 });
    return {
      stop: (): void => {
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
      }
    };
  }

  /** A wet burst: a pop, a slap, and spatter coming down after it. */
  squelchPop(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.7, 0.3);
    this.partial(out, { D: 0.12, type: 'sine', f: 240, f1: 60, gain: 0.8, attack: 0.002 });
    this.burst(out, { D: 0.3, type: 'lowpass', f: 2400, f1: 400, gain: 0.7, attack: 0.002 });
    for (let i = 0; i < 14; i++) this.burst(out, { at: 0.2 + Math.random() * 0.9, D: 0.05, type: 'bandpass', f: 800 + Math.random() * 1600, q: 3, gain: 0.12 + Math.random() * 0.1, attack: 0.002 });
  }

  /**
   * An animal's voice: a rough buzz from its throat (its pitch never steady,
   * chopped by a rattle), breath torn up by the same rattle, both through a
   * mouth — three resonances that move as it opens. `pitch`, `mouth` (0 shut,
   * 1 wide) and `loud` are each a curve over its length.
   */
  private beast(out: AudioNode, o: { at?: number; D: number; pitch: number[]; mouth: number[]; loud: number[]; rattle: number; rough: number; breath: number; size?: number; gain: number }): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const D = o.D;
    const N = Math.max(8, Math.round(D * 70));
    const read = (c: number[], u: number): number => {
      const x = u * (c.length - 1);
      const i = Math.min(c.length - 2, Math.floor(x));
      const k = x - i;
      return c[i] + (c[i + 1] - c[i]) * k * k * (3 - 2 * k);
    };
    const curve = (f: (u: number) => number): Float32Array => Float32Array.from({ length: N }, (_, i) => f(i / (N - 1)));
    // Its throat: two cords not quite together, and one an octave under
    const cords = ctx.createGain();
    let wander = 0;
    const p = curve((u) => {
      wander = wander * 0.8 + (Math.random() - 0.5) * 0.09 * o.rough;
      return read(o.pitch, u) * (1 + wander);
    });
    for (const [type, k, g] of [['sawtooth', 1, 0.5], ['sawtooth', 1.013, 0.4], ['square', 0.5, 0.35]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueCurveAtTime(p.map((v) => v * k), t, D);
      const og = ctx.createGain();
      og.gain.value = g;
      osc.connect(og).connect(cords);
      osc.start(t);
      osc.stop(t + D + 0.02);
    }
    const breath = ctx.createBufferSource();
    breath.buffer = this.noiseBuffer;
    breath.loop = true;
    const bg = ctx.createGain();
    bg.gain.value = o.breath;
    breath.connect(bg);
    breath.start(t, Math.random() * 1.8);
    breath.stop(t + D + 0.02);
    // The rattle: both chopped by it, never quite evenly
    const chop = ctx.createGain();
    let ph = Math.random();
    const R = Math.max(16, Math.round(D * 400));
    chop.gain.setValueCurveAtTime(
      Float32Array.from({ length: R }, () => {
        ph += (o.rattle / 400) * (0.8 + Math.random() * 0.4);
        const s = ph - Math.floor(ph);
        return 1 - o.rough * 0.85 * Math.pow(s, 0.7);
      }),
      t,
      D
    );
    const push = ctx.createWaveShaper();
    push.curve = driveCurve(3);
    cords.connect(chop);
    bg.connect(chop);
    chop.connect(push);
    const env = ctx.createGain();
    env.gain.setValueCurveAtTime(curve((u) => Math.max(0.0001, o.gain * read(o.loud, u) * Math.min(1, u * 14, (1 - u) * 9))), t, D);
    const size = o.size ?? 1;
    for (const [shut, wide, q, g] of [[210, 480, 3.5, 1], [620, 1080, 5, 0.75], [1700, 2500, 5, 0.34], [90, 120, 1.2, 0.8]]) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueCurveAtTime(curve((u) => (shut + (wide - shut) * read(o.mouth, u)) / size), t, D);
      const fg = ctx.createGain();
      fg.gain.value = g;
      push.connect(f).connect(fg).connect(env);
    }
    env.connect(out);
  }

  /**
   * An alien hound, near or far: a growl down in its chest, a snarl through
   * its teeth, or a bark — big, hoarse, torn at the edges. (`kind` left out:
   * whichever.)
   */
  houndScreech(dist = 0, kind?: 'growl' | 'snarl' | 'bark'): void {
    if (!this.ctx) return;
    const what = kind ?? (['growl', 'snarl', 'bark'] as const)[Math.floor(Math.random() * 3)];
    // Low and slow for a growl; sharper and cut short for a bark
    const o = what === 'growl' ? { rate: 0.8, gain: 0.5 } : what === 'snarl' ? { rate: 1, gain: 0.72 } : { rate: 1.14, gain: 0.66, length: 1.1 };
    if (this.hound(dist, 70, o)) return;
    this.beastCall(dist, what);
  }

  /** The hounds' own recording, near or far; two of them at most at once. */
  private hound(dist: number, max: number, o: { rate: number; gain: number; length?: number; echo?: number }): boolean {
    const a = this.atten(this.far(dist), max);
    if (a <= 0.02) return true;
    return this.rec('alien-hound', o.gain * (0.12 + 0.88 * a * a), { from: 0.08, rate: o.rate * (0.94 + Math.random() * 0.12), lowpass: 1800 + 14000 * a * a, length: o.length, echo: o.echo ?? 0.12, group: 'hound', voices: 2, cut: 0.08 });
  }

  /** Something far bigger than a hound: the big one's own voice. */
  beastCall(dist = 0, kind?: 'growl' | 'snarl' | 'bark'): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.62 * (0.25 + 0.75 * this.atten(dist, 70)), 0.32);
    const r = Math.random;
    const f = 0.88 + r() * 0.26;
    const what = kind ?? (r() < 0.4 ? 'bark' : r() < 0.6 ? 'snarl' : 'growl');
    if (what === 'growl') {
      const D = 1.0 + r() * 0.7;
      this.beast(out, { D, pitch: [62 * f, 74 * f, 70 * f, 56 * f], mouth: [0, 0.15, 0.25, 0.05], loud: [0.3, 0.9, 1, 0.2], rattle: 27, rough: 1, breath: 0.35, size: 1.12, gain: 0.85 });
    } else if (what === 'snarl') {
      const D = 0.6 + r() * 0.35;
      this.beast(out, { D, pitch: [88 * f, 138 * f, 122 * f, 84 * f], mouth: [0.2, 0.9, 0.8, 0.25], loud: [0.4, 1, 0.9, 0.2], rattle: 38, rough: 0.85, breath: 0.7, gain: 0.8 });
      // (spit, through its teeth)
      this.burst(out, { at: 0.05, D: D * 0.7, type: 'bandpass', f: 3100, f1: 2300, q: 1.4, gain: 0.1, attack: 0.05 });
    } else {
      const n = 1 + Math.floor(r() * 2.6);
      let at = 0;
      for (let i = 0; i < n; i++) {
        const D = 0.19 + r() * 0.07;
        this.beast(out, { at, D, pitch: [150 * f, 205 * f, 120 * f, 82 * f], mouth: [0.3, 1, 0.75, 0.1], loud: [0.9, 1, 0.55, 0.1], rattle: 46, rough: 0.6, breath: 0.55, gain: 1 });
        this.partial(out, { at, D: 0.12, type: 'sine', f: 130, f1: 58, gain: 0.45, attack: 0.004 });
        at += D + 0.07 + r() * 0.12;
      }
      this.beast(out, { at, D: 0.45, pitch: [80 * f, 72 * f, 58 * f], mouth: [0.2, 0.1, 0], loud: [0.5, 0.5, 0.1], rattle: 28, rough: 1, breath: 0.4, gain: 0.5 });
    }
  }

  /** The pack's leader, head up: a long hoarse howl climbing over the canyon, and breaking. */
  houndHowl(dist = 0): void {
    if (!this.ctx) return;
    if (this.hound(dist, 90, { rate: 0.68, gain: 0.8, echo: 0.4 })) return;
    const out = this.place(this.ctx, dist, 0.7 * (0.3 + 0.7 * this.atten(dist, 90)), 0.75);
    const f = 0.95 + Math.random() * 0.1;
    this.beast(out, { D: 2.1, pitch: [112, 178, 262, 292, 284, 270, 196, 120].map((v) => v * f), mouth: [0.05, 0.3, 0.55, 0.5, 0.55, 0.45, 0.3, 0.05], loud: [0.3, 0.7, 1, 1, 0.95, 0.85, 0.5, 0.1], rattle: 31, rough: 0.34, breath: 0.28, gain: 0.72 });
    // (its other throat, under the first and never in tune with it)
    this.beast(out, { at: 0.12, D: 1.9, pitch: [80, 119, 170, 188, 186, 171, 120].map((v) => v * f), mouth: [0, 0.2, 0.35, 0.35, 0.3, 0.2, 0], loud: [0.2, 0.6, 0.9, 1, 0.9, 0.5, 0.1], rattle: 23, rough: 0.7, breath: 0.35, size: 1.2, gain: 0.5 });
  }

  /** One of them, hit: a yelp, cut off. */
  houndYelp(dist = 0): void {
    if (!this.ctx) return;
    if (this.hound(dist, 60, { rate: 1.42, gain: 0.55, length: 0.5 })) return;
    const out = this.place(this.ctx, dist, 0.6 * (0.3 + 0.7 * this.atten(dist, 60)), 0.3);
    const f = 0.9 + Math.random() * 0.25;
    this.beast(out, { D: 0.3, pitch: [240 * f, 430 * f, 330 * f, 190 * f], mouth: [0.5, 0.9, 0.7, 0.3], loud: [1, 1, 0.6, 0.1], rattle: 40, rough: 0.4, breath: 0.4, gain: 0.75 });
  }

  /** A stride of something heavy at a gallop: two feet and two feet, claws raking the ground. `k` how heavy it comes down. */
  houndStride(dist = 0, k = 1): void {
    if (!this.ctx) return;
    const a = this.atten(dist, 45) * k;
    if (a < 0.03) return;
    const out = this.place(this.ctx, dist, 0.5 * a, 0.12);
    for (const [at, g] of [[0, 0.8], [0.055, 1], [0.15, 0.9], [0.195, 0.75]]) {
      const j = at + Math.random() * 0.012;
      this.partial(out, { at: j, D: 0.09, type: 'sine', f: 105 + Math.random() * 20, f1: 42, gain: 0.75 * g, attack: 0.002 });
      this.burst(out, { at: j, D: 0.06, type: 'lowpass', f: 700, f1: 220, gain: 0.5 * g, attack: 0.002 });
      this.burst(out, { at: j + 0.012, D: 0.03, type: 'bandpass', f: 2400 + Math.random() * 1200, q: 2, gain: 0.1 * g, attack: 0.001 });
    }
  }

  /** The cave's gate running: its motors taking the load, the leaves grinding along their track, steel complaining; home with a slam. */
  bigGate(dur: number): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 3, 0.75, 0.4);
    const r = Math.random;
    this.clang(out, 0, 88, 0.5, 1.6);
    this.partial(out, { D: 0.6, type: 'sine', f: 78, f1: 34, gain: 0.8, attack: 0.004 });
    for (const [f, g] of [[47, 0.16], [94.6, 0.08], [141, 0.035]]) this.partial(out, { at: 0.1, D: dur, type: 'sawtooth', f: f * 0.8, f1: f, glide: 0.8, gain: g, attack: 0.5 });
    for (let at = 0.1; at < dur; at += 0.16 + r() * 0.12) {
      this.burst(out, { at, D: 0.34, type: 'lowpass', f: 190 + r() * 160, gain: 0.32 + r() * 0.2, attack: 0.05 });
      if (r() < 0.5) this.burst(out, { at, D: 0.07, type: 'bandpass', f: 700 + r() * 900, q: 5, gain: 0.12, attack: 0.004 });
    }
    // (steel on steel, now and then, where the track's worn)
    for (let k = 0; k < 3; k++) {
      const f = 520 + r() * 260;
      this.partial(out, { at: 0.5 + (k + r() * 0.6) * (dur / 3.4), D: 0.5 + r() * 0.5, type: 'triangle', f, f1: f * (1.1 + r() * 0.25), gain: 0.05, attack: 0.12 });
    }
    this.gateSlam(dur);
  }

  /** Two leaves of it meeting their stops: a deep blow, the whole frame ringing. */
  gateSlam(at = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 3, 0.8, 0.5);
    this.partial(out, { at, D: 0.9, type: 'sine', f: 84, f1: 27, glide: 0.4, gain: 1, attack: 0.003 });
    this.burst(out, { at, D: 0.4, type: 'lowpass', f: 620, f1: 120, gain: 0.8, attack: 0.002 });
    this.clang(out, at, 112, 0.5, 2.2);
    this.clang(out, at + 0.05, 171, 0.25, 1.5);
  }

  /** A drop of water landing in a puddle, in a cave: a small bright plip with the echo of the place. */
  drip(dist = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.12, 0.6);
    const f = 900 + Math.random() * 700;
    this.partial(out, { D: 0.07, type: 'sine', f, f1: f * 2.1, gain: 0.5, attack: 0.002 });
  }

  private lastChitter = -9;

  /** A cave spider going for him; `idle`, only letting him know it's there (and never two of them on top of each other). */
  crawlerChitter(dist = 0, idle = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastChitter < (idle ? 5 : 0.35)) return;
    const a = this.atten(this.far(dist), 26);
    if (a <= 0.02) return;
    this.lastChitter = now;
    if (this.rec('cave-spider', (idle ? 0.26 : 0.62) * (0.1 + 0.9 * a * a), { rate: (idle ? 0.86 : 1) * (0.95 + Math.random() * 0.1), lowpass: 1800 + 14000 * a * a, length: 1.8, echo: 0.22, group: 'spider', voices: 2, cut: 0.08 })) return;
    const out = this.place(this.ctx, dist, 0.5, 0.35);
    const n = 8 + Math.floor(Math.random() * 9);
    for (let i = 0; i < n; i++) this.burst(out, { at: i * 0.034 + Math.random() * 0.012, D: 0.018, type: 'bandpass', f: 2000 + Math.random() * 2200, q: 6, gain: 0.32, attack: 0.001 });
    this.partial(out, { D: 0.55, type: 'sawtooth', f: 170 + Math.random() * 40, f1: 110, gain: 0.05, attack: 0.06 });
  }

  /** Its jaws snapping shut: a heavy wet crunch. */
  houndBite(dist = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.6, 0.2);
    this.burst(out, { D: 0.07, type: 'bandpass', f: 900, q: 1.2, gain: 0.6, attack: 0.001 });
    this.partial(out, { D: 0.16, type: 'sine', f: 110, f1: 45, gain: 0.7, attack: 0.002 });
    this.burst(out, { at: 0.04, D: 0.2, type: 'lowpass', f: 700, f1: 200, gain: 0.45, attack: 0.004 });
  }

  /** The ground-maw snapping shut on him: a deep slam of wet flesh and a crunch. */
  mawSnap(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.7, 0.25);
    this.partial(out, { D: 0.22, type: 'sine', f: 90, f1: 38, gain: 0.85, attack: 0.002 });
    this.burst(out, { D: 0.12, type: 'bandpass', f: 1100, q: 1, gain: 0.55, attack: 0.001 });
    this.burst(out, { at: 0.03, D: 0.35, type: 'lowpass', f: 900, f1: 180, gain: 0.5, attack: 0.004 });
    for (let i = 0; i < 6; i++) this.burst(out, { at: 0.08 + i * 0.05, D: 0.04, type: 'bandpass', f: 600 + Math.random() * 600, q: 3, gain: 0.15, attack: 0.002 });
  }

  /** A bolt out of one of the big one's arms: a crackling electric spit. */
  alienBolt(dist = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.55, 0.35);
    this.partial(out, { D: 0.22, type: 'square', f: 1600, f1: 220, gain: 0.25, attack: 0.002 });
    this.partial(out, { D: 0.3, type: 'sine', f: 420, f1: 90, gain: 0.5, attack: 0.002 });
    this.burst(out, { D: 0.2, type: 'highpass', f: 3000, gain: 0.35, attack: 0.001 });
    for (let i = 0; i < 5; i++) this.burst(out, { at: Math.random() * 0.2, D: 0.02, type: 'bandpass', f: 3000 + Math.random() * 3000, q: 5, gain: 0.2, attack: 0.001 });
  }

  /** The blaster: a wet, heavy thoomp and a gurgle. */
  gooShot(): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.6, 0.2);
    this.partial(out, { D: 0.16, type: 'sine', f: 210, f1: 55, gain: 0.85, attack: 0.002 });
    this.partial(out, { D: 0.1, type: 'triangle', f: 900, f1: 260, gain: 0.18, attack: 0.002 });
    this.burst(out, { D: 0.14, type: 'lowpass', f: 1800, f1: 300, gain: 0.5, attack: 0.002 });
    for (let i = 0; i < 3; i++) this.partial(out, { at: 0.04 + Math.random() * 0.1, D: 0.04, type: 'sine', f: 500 + Math.random() * 500, f1: 1200 + Math.random() * 600, gain: 0.12, attack: 0.002 });
  }

  /** Goo landing on something. */
  gooSplat(dist = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.4, 0.2);
    this.burst(out, { D: 0.16, type: 'lowpass', f: 1500, f1: 250, gain: 0.6, attack: 0.002 });
    this.partial(out, { D: 0.08, type: 'sine', f: 160, f1: 60, gain: 0.4, attack: 0.002 });
  }

  /** A round punched through thick glass with fluid behind it: a hard crack, a ping, a dull knock of the fluid. */
  glassPunch(dist = 0): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.5, 0.25);
    this.burst(out, { D: 0.035, type: 'highpass', f: 2600, gain: 0.7, attack: 0.001 });
    for (const f of [3100, 4700, 7300]) this.partial(out, { D: 0.09 + Math.random() * 0.08, type: 'sine', f: f * (0.94 + Math.random() * 0.12), gain: 0.1, attack: 0.001 });
    this.partial(out, { D: 0.13, type: 'sine', f: 190, f1: 90, gain: 0.45, attack: 0.002 });
    for (let i = 0; i < 4; i++) this.burst(out, { at: 0.03 + Math.random() * 0.2, D: 0.015, type: 'bandpass', f: 4000 + Math.random() * 4000, q: 7, gain: 0.16, attack: 0.001 });
  }

  /** Fluid running out of holes onto a hard floor: a spatter over a low gurgle. set(how hard 0..1, how far off). */
  leakLoop(): { set(k: number, dist: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const srcs: AudioBufferSourceNode[] = [];
    const voice = (type: BiquadFilterType, f: number, q: number, gain: number, rate: number): BiquadFilterNode => {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      n.loop = true;
      n.playbackRate.value = rate;
      const fl = ctx.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      n.connect(fl).connect(g).connect(out);
      n.start(0, Math.random());
      srcs.push(n);
      return fl;
    };
    const spat = voice('bandpass', 2300, 0.7, 0.3, 1);
    voice('bandpass', 520, 1.4, 0.35, 0.8);
    return {
      set: (k: number, dist: number): void => {
        const near = 1 / (1 + (dist * dist) / 14);
        out.gain.setTargetAtTime(k <= 0 ? 0 : (0.1 + 0.5 * k) * near, ctx.currentTime, 0.12);
        spat.frequency.setTargetAtTime(1500 + 1500 * k, ctx.currentTime, 0.2);
      },
      stop: (): void => {
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        window.setTimeout(() => srcs.forEach((n) => n.stop()), 600);
      }
    };
  }

  /** Acid at work on somebody: a hard bright hiss, spitting and crackling, and a thick bubbling under it. set(how hard 0..1, how far off). */
  acidLoop(): { set(k: number, dist: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    // Three seconds of it: fat in a pan
    const N = Math.floor(ctx.sampleRate * 3);
    const buf = ctx.createBuffer(1, N, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let level = 0.4;
    for (let i = 0; i < N; i++) {
      if (i % 700 === 0) level = 0.22 + 0.5 * Math.random() ** 2;
      d[i] = (Math.random() * 2 - 1) * level * 0.32;
    }
    for (let n = 0; n < 520; n++) {
      const at = Math.floor(Math.random() * (N - 2600));
      const L = 60 + Math.floor(Math.random() ** 2 * 1800);
      const g = 0.25 + 0.75 * Math.random() ** 2;
      for (let i = 0; i < L; i++) d[at + i] += (Math.random() * 2 - 1) * g * Math.exp((-5 * i) / L);
    }
    const srcs: AudioScheduledSourceNode[] = [];
    const voice = (b: AudioBuffer, type: BiquadFilterType, f: number, q: number, gain: number, rate: number): GainNode => {
      const n = ctx.createBufferSource();
      n.buffer = b;
      n.loop = true;
      n.playbackRate.value = rate;
      const fl = ctx.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      n.connect(fl).connect(g).connect(out);
      n.start(0, Math.random());
      srcs.push(n);
      return g;
    };
    voice(buf, 'highpass', 2600, 0.6, 0.42, 1);
    voice(buf, 'bandpass', 5200, 0.8, 0.3, 0.63);
    const deep = voice(this.noiseBuffer, 'bandpass', 310, 3.2, 0.5, 0.55);
    // (the bubbling comes in gulps)
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 8.7;
    const lg = ctx.createGain();
    lg.gain.value = 0.32;
    lfo.connect(lg).connect(deep.gain);
    lfo.start();
    srcs.push(lfo);
    return {
      set: (k: number, dist: number): void => {
        const near = 1 / (1 + (dist * dist) / 16);
        out.gain.setTargetAtTime(k <= 0 ? 0 : 0.75 * k * near, ctx.currentTime, 0.15);
      },
      stop: (): void => {
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
        window.setTimeout(() => srcs.forEach((n) => n.stop()), 700);
      }
    };
  }

  /**
   * Somebody being eaten alive by it: long, torn, up at the top of his voice and cracking.
   * `left` 1 .. 0: what's left of him to do it with — lower, shorter, and at the end of it wet, bubbling through what's in his throat.
   */
  meltScream(left: number, deep = false): void {
    if (!this.ctx) return;
    const k = Math.max(0, Math.min(1, left));
    const base = (deep ? 150 : 185) * (0.94 + 0.12 * Math.random());
    const D = 0.55 + 0.95 * k * (0.75 + 0.5 * Math.random());
    this.voice({
      D,
      base: base * (1.1 + 0.4 * k),
      peak: base * (1.35 + 0.95 * k),
      end: base * (0.62 + 0.35 * k * Math.random()),
      attack: 0.05 + 0.09 * Math.random(),
      level: 0.1 + 0.26 * k,
      breath: 0.07 + 0.09 * k,
      vibrato: 0.045 + 0.05 * Math.random(),
      formants: [[860, 4, 1.0], [1340, 5, 0.85], [2750, 7, 0.5]]
    });
    // His voice breaking on it: a second one, not quite with the first
    if (k > 0.35) this.voice({ D: D * 0.8, base: base * 1.52, peak: base * (1.95 + k), end: base * 1.1, attack: 0.12, level: 0.05 + 0.08 * k, breath: 0.02, vibrato: 0.11, formants: [[980, 4, 1], [1900, 6, 0.7]] });
    if (k < 0.55) {
      const out = this.place(this.ctx, 0, 0.55, 0.1);
      const n = Math.floor(9 + 12 * (0.55 - k));
      for (let i = 0; i < n; i++) this.partial(out, { at: (i / n) * D + Math.random() * 0.04, D: 0.05 + 0.04 * Math.random(), type: 'sine', f: 170 + 240 * Math.random(), f1: 420 + 380 * Math.random(), gain: 0.2 * (1 - k), attack: 0.01 });
    }
  }

  /** Under the water: a dull, heavy hush and bubbles. set(0..1). */
  underwaterLoop(): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.Q.value = 0.8;
    n.connect(lp).connect(out);
    n.start();
    let k = 0;
    let stopped = false;
    const bubble = (): void => {
      if (stopped) return;
      if (k > 0.1 && this.ctx) {
        const o = this.place(this.ctx, 0, 0.12 * k, 0.1);
        const f = 300 + Math.random() * 500;
        this.partial(o, { D: 0.05, type: 'sine', f, f1: f * 2.2, gain: 0.5, attack: 0.002 });
      }
      window.setTimeout(bubble, 80 + Math.random() * 420);
    };
    bubble();
    return {
      set: (v: number): void => {
        k = v;
        out.gain.setTargetAtTime(v * 0.9, ctx.currentTime, 0.15);
      },
      stop: (): void => {
        stopped = true;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        window.setTimeout(() => n.stop(), 600);
      }
    };
  }

  // ---- The last level's song: the ride home is cut to it, and it's the only thing heard in it

  private filmEl: HTMLAudioElement | null = null;
  private filmGain: GainNode | null = null;
  private filmOn = false;

  /**
   * Start fetching it, ahead of when it's wanted. (The film's cut of it: four bars, 38.4 to 46.4 s,
   * go round twice, so there's eight seconds more before the breakdown.)
   */
  prepareFilmSong(): HTMLAudioElement {
    if (!this.filmEl) {
      this.filmEl = new Audio(`${import.meta.env.BASE_URL}audio/treehouse-film.mp3`);
      this.filmEl.preload = 'auto';
    }
    return this.filmEl;
  }

  startFilmSong(at = 0): void {
    const el = this.prepareFilmSong();
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      if (!this.filmGain) {
        this.filmGain = this.ctx.createGain();
        // (it's mastered well under the other songs, its first bars most of all: pushed up into a limiter, so it comes
        // out as loud as they do, still building to the drop, and never clips)
        const lift = this.ctx.createGain();
        lift.gain.value = 2.6;
        const limit = this.ctx.createDynamicsCompressor();
        limit.threshold.value = -6;
        limit.knee.value = 6;
        limit.ratio.value = 12;
        limit.attack.value = 0.003;
        limit.release.value = 0.25;
        const ceiling = this.ctx.createDynamicsCompressor();
        ceiling.threshold.value = -1;
        ceiling.knee.value = 0;
        ceiling.ratio.value = 20;
        ceiling.attack.value = 0.001;
        ceiling.release.value = 0.1;
        this.ctx.createMediaElementSource(el).connect(lift).connect(limit).connect(ceiling).connect(this.filmGain).connect(this.musicBus);
      }
      this.filmGain.gain.cancelScheduledValues(this.ctx.currentTime);
      // (the master and music sliders' 80% each made up for; no more than that when they're up higher, or it'd clip)
      this.filmGain.gain.setValueAtTime(Math.min(1.5, 1 / Math.max(0.01, this.masterVolume * this.musicVolume)), this.ctx.currentTime);
    } else if (AudioManager.muted()) el.muted = true;
    this.filmOn = true;
    el.currentTime = at;
    void el.play().catch(() => {});
  }

  /** Seconds into it, or null if it isn't going (blocked, still loading, over). */
  filmSongTime(): number | null {
    const el = this.filmEl;
    return el && this.filmOn && !el.paused && !el.ended && el.readyState >= 3 ? el.currentTime : null;
  }

  seekFilmSong(at: number): void {
    if (this.filmEl && this.filmOn) this.filmEl.currentTime = at;
  }

  fadeFilmSong(seconds: number): void {
    if (!this.ctx || !this.filmGain) return;
    const g = this.filmGain.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + seconds);
  }

  stopFilmSong(): void {
    this.filmOn = false;
    this.filmEl?.pause();
  }

  /** Whole game paused: everything in the audio graph holds where it is. */
  setPaused(on: boolean): void {
    if (this.filmOn && this.filmEl) {
      if (on) this.filmEl.pause();
      else void this.filmEl.play().catch(() => {});
    }
    if (!this.ctx) return;
    if (on && this.ctx.state === 'running') void this.ctx.suspend();
    else if (!on && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private thrusterLoop(pack: boolean): { setThrust(k: number): void; setDistance(m: number): void; stop(): void } {
    const idle = { setThrust: (): void => {}, setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const fin = (v: number, d: number): number => (Number.isFinite(v) ? v : d);
    const out = ctx.createGain();
    out.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 8000;
    out.connect(air).connect(this.sfxBus);
    // The roar
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const roar = ctx.createBiquadFilter();
    roar.type = 'lowpass';
    roar.frequency.value = 300;
    roar.Q.value = 0.7;
    const roarG = ctx.createGain();
    roarG.gain.value = 0.5;
    n.connect(roar).connect(roarG).connect(out);
    // The whine: two slightly detuned turbines, through a band
    const whine = ctx.createBiquadFilter();
    whine.type = 'bandpass';
    whine.frequency.value = 2400;
    whine.Q.value = 2;
    const whineG = ctx.createGain();
    whineG.gain.value = pack ? 0 : 0.05;
    whine.connect(whineG).connect(out);
    const oscs: OscillatorNode[] = [];
    for (const det of [0, 9]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 1400;
      o.detune.value = det;
      o.connect(whine);
      oscs.push(o);
    }
    n.start(t, Math.random() * 1.5);
    for (const o of oscs) o.start(t);
    let thrust = 0;
    let gainDist = 1;
    let stopped = false;
    const apply = (): void => {
      const now = ctx.currentTime;
      if (pack) {
        // A blowtorch: brighter, and quick to cough and catch
        out.gain.setTargetAtTime((0.008 + 0.05 * thrust) * gainDist, now, 0.03);
        roar.frequency.setTargetAtTime(700 + thrust * 2600, now, 0.05);
        roarG.gain.setTargetAtTime(0.5 + thrust * 0.5, now, 0.05);
        whineG.gain.setTargetAtTime(0, now, 0.05);
        return;
      }
      out.gain.setTargetAtTime((0.16 + 0.5 * thrust) * gainDist, now, 0.15);
      roar.frequency.setTargetAtTime(220 + thrust * 1400, now, 0.4);
      roarG.gain.setTargetAtTime(0.4 + thrust * 0.6, now, 0.3);
      for (const o of oscs) o.frequency.setTargetAtTime(1300 + thrust * 2600, now, 0.6);
      whineG.gain.setTargetAtTime(0.04 + thrust * 0.05, now, 0.3);
    };
    apply();
    return {
      setThrust: (k: number): void => {
        if (stopped) return;
        thrust = Math.max(0, Math.min(1, fin(k, 0)));
        apply();
      },
      setDistance: (m: number): void => {
        if (stopped) return;
        const d = Math.max(1, fin(m, 50));
        // A jetpack falls away much faster with distance than a jet does
        gainDist = pack ? Math.min(1, 10 / (d + 6)) : Math.min(1, 40 / (d + 10));
        air.frequency.setTargetAtTime(Math.max(900, 9000 - d * 18), ctx.currentTime, 0.2);
        apply();
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), now);
        out.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
        try {
          n.stop(now + 1.3);
          for (const o of oscs) o.stop(now + 1.3);
        } catch {
          /* already stopped */
        }
      }
    };
  }

  /**
   * Freefall (Level 19): the roar of the wind past him at terminal velocity —
   * a deep rumble, a broad rush and a high hiss, each wobbling on its own
   * slow gusts so it never settles into a drone. set(k) 0..1 (k is roughly
   * how fast he is falling, as a share of flat out); stop() fades it.
   * `gusts` how much it comes and goes: near none, it's a draught in a duct.
   */
  windLoop(gustiness = 1): { set(k: number): void; setRush(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, setRush: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.connect(this.sfxBus);
    const srcs: AudioBufferSourceNode[] = [];
    const gusts: OscillatorNode[] = [];
    const filters: [BiquadFilterNode, number][] = [];
    const layer = (type: BiquadFilterType, f: number, q: number, g: number, rate: number, gustHz: number): void => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      src.playbackRate.value = rate;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f;
      flt.Q.value = q;
      const gn = ctx.createGain();
      gn.gain.value = g;
      // A slow wobble on the level and the filter: the gusting
      const lfo = ctx.createOscillator();
      lfo.frequency.value = gustHz;
      const lg = ctx.createGain();
      lg.gain.value = g * 0.35 * gustiness;
      lfo.connect(lg).connect(gn.gain);
      const lf = ctx.createGain();
      lf.gain.value = f * 0.18 * gustiness;
      lfo.connect(lf).connect(flt.frequency);
      src.connect(flt).connect(gn).connect(out);
      src.start(ctx.currentTime, Math.random() * 1.5);
      lfo.start();
      srcs.push(src);
      gusts.push(lfo);
      filters.push([flt, f]);
    };
    layer('lowpass', 160, 0.8, 0.5, 0.45, 0.23);
    layer('bandpass', 700, 0.5, 0.22, 0.8, 0.37);
    layer('highpass', 3200, 0.4, 0.06, 1.1, 0.61);
    let alive = true;
    return {
      set: (k: number) => {
        if (!alive) return;
        out.gain.setTargetAtTime(Math.max(0, fin(k, 0)) * 0.9, ctx.currentTime, 0.25);
      },
      // Faster: the whole roar opens up, brighter and higher
      setRush: (k: number) => {
        if (!alive) return;
        const r = 1 + Math.max(0, Math.min(1, fin(k, 0))) * 1.4;
        for (const [f, base] of filters) f.frequency.setTargetAtTime(base * r, ctx.currentTime, 0.3);
      },
      stop: () => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        for (const s of srcs) s.stop(ctx.currentTime + 2);
        for (const g of gusts) g.stop(ctx.currentTime + 2);
        window.setTimeout(() => out.disconnect(), 2300);
      }
    };
  }

  /** A gull's cry, `dist` metres off: two or three falling, nasal yelps. */
  gullCry(dist: number): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, dist, 0.22, 0.15);
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const at = i * (0.16 + Math.random() * 0.06);
      const f = 1500 + Math.random() * 400;
      this.partial(out, { at, D: 0.14, type: 'sawtooth', f, f1: f * 0.62, gain: 0.16, attack: 0.012 });
      this.partial(out, { at, D: 0.13, type: 'square', f: f * 1.5, f1: f * 0.9, gain: 0.05, attack: 0.012 });
    }
  }

  /** Surf on a beach: the wash coming up the sand and drawing back, over and over. set(k) 0..1; stop() fades it. */
  surfLoop(): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.connect(this.sfxBus);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.playbackRate.value = 0.7;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 900;
    const swell = ctx.createGain();
    swell.gain.value = 0.5;
    // The wash: a slow swell of the level and the brightness, one wave every eleven seconds or so
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lg = ctx.createGain();
    lg.gain.value = 0.38;
    lfo.connect(lg).connect(swell.gain);
    const lf = ctx.createGain();
    lf.gain.value = 600;
    lfo.connect(lf).connect(flt.frequency);
    src.connect(flt).connect(swell).connect(out);
    src.start();
    lfo.start();
    let alive = true;
    return {
      set: (k: number) => {
        if (alive) out.gain.setTargetAtTime(Math.max(0, fin(k, 0)) * 0.5, ctx.currentTime, 0.6);
      },
      stop: () => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
        src.stop(ctx.currentTime + 2.5);
        lfo.stop(ctx.currentTime + 2.5);
        window.setTimeout(() => out.disconnect(), 2800);
      }
    };
  }

  // ---------------------------------------------------------------- Level 20: the ring

  /**
   * One shouted syllable from a whole crowd: a pack of rough voices, each its
   * own pitch and a hair early or late, through two vowel formants, with the
   * consonant on the front ('r' a tapped burst, 'v' a buzz of breath).
   */
  private crowdSyllable(at: number, vowel: 'a' | 'i' | 'o', cons: 'r' | 'v' | '', level: number, len = 0.26, voices = 14): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const F = vowel === 'a' ? [760, 1250, 2500] : vowel === 'i' ? [330, 2300, 3000] : [380, 820, 2400];
    const out = ctx.createGain();
    out.gain.value = Math.max(0, fin(level, 0));
    out.connect(this.sfxBus);
    const grit = ctx.createWaveShaper();
    grit.curve = softClipCurve();
    const fIn = ctx.createGain();
    fIn.gain.value = 0.9;
    fIn.connect(grit);
    for (const [i, f] of F.entries()) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = i === 0 ? 5 : 7;
      const g = ctx.createGain();
      g.gain.value = [1.4, 0.9, 0.35][i];
      grit.connect(bp).connect(g).connect(out);
    }
    for (let v = 0; v < voices; v++) {
      const t = at + (Math.random() - 0.5) * 0.06;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const p0 = 105 + Math.random() * 120;
      const up = vowel === 'i' ? 1.12 : vowel === 'o' ? 0.8 : 1.0;
      o.frequency.setValueAtTime(p0, t);
      o.frequency.linearRampToValueAtTime(p0 * up, t + len * 0.5);
      o.frequency.linearRampToValueAtTime(p0 * up * 0.92, t + len);
      o.detune.value = (Math.random() - 0.5) * 40;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.03);
      g.gain.setValueAtTime(0.05, t + len * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(fIn);
      o.start(t);
      o.stop(t + len + 0.05);
    }
    if (cons) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = cons === 'r' ? 'bandpass' : 'lowpass';
      bp.frequency.value = cons === 'r' ? 1600 : 900;
      const g = ctx.createGain();
      const t = at - 0.02;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(cons === 'r' ? 0.25 : 0.18, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (cons === 'r' ? 0.05 : 0.07));
      src.connect(bp).connect(g).connect(out);
      src.start(t, Math.random());
      src.stop(t + 0.1);
    }
    window.setTimeout(() => out.disconnect(), (at - ctx.currentTime + len + 0.4) * 1000);
  }

  /** "RA-VI!" from the whole ring, once (the scene keeps the beat). */
  chantRavi(level = 0.5): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    this.crowdSyllable(t, 'a', 'r', level, 0.24);
    this.crowdSyllable(t + 0.3, 'i', 'v', level * 1.1, 0.34);
  }

  /** Oil drums, under the chant: a bar of it, boom-ba-boom-boom, `beat` seconds long. */
  oilDrums(level = 0.3, beat = 0.92): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 3, level, 0.2);
    for (const [at, k, f] of [[0, 1, 92], [0.375, 0.45, 128], [0.5, 0.8, 92], [0.75, 0.7, 104]] as const) {
      const t = 0.02 + at * beat;
      this.partial(out, { at: t, D: 0.34, type: 'sine', f: f * 1.5, f1: f * 0.55, gain: 0.85 * k, attack: 0.003 });
      this.partial(out, { at: t, D: 0.4, type: 'triangle', f: f * 3.1, f1: f * 2.9, gain: 0.1 * k, attack: 0.002 });
      this.burst(out, { at: t, D: 0.05, type: 'bandpass', f: 900, q: 1.2, gain: 0.35 * k, attack: 0.001 });
    }
  }

  /** The whole ring going "ooooh" as one, sliding down. */
  crowdOoh(level = 0.45): void {
    if (!this.ctx) return;
    this.crowdSyllable(this.ctx.currentTime + 0.02, 'o', '', level, 1.4, 18);
  }

  /**
   * A beach full of people yelling: a bed of roar that breathes, and every
   * so often somebody whoops over the top of it. set() takes it from a
   * murmur (0) to a stadium (1).
   */
  crowdRoar(): { set(k: number): void; stop(): void } {
    const idle = { set: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.connect(this.sfxBus);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700;
    bp.Q.value = 0.7;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.value = 1700;
    bp2.Q.value = 1.4;
    const swell = ctx.createGain();
    swell.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.31;
    const lg = ctx.createGain();
    lg.gain.value = 0.25;
    lfo.connect(lg).connect(swell.gain);
    src.connect(bp).connect(swell);
    src.connect(bp2).connect(swell);
    swell.connect(out);
    src.start();
    lfo.start();
    let k = 0;
    let alive = true;
    const whoop = (): void => {
      if (!alive) return;
      if (k > 0.15) {
        const t = ctx.currentTime;
        const o = ctx.createOscillator();
        o.type = 'triangle';
        const f = 500 + Math.random() * 500;
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * (1.4 + Math.random() * 0.5), t + 0.25);
        o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 0.55);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.03 * k, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.6);
      }
      window.setTimeout(whoop, 250 + Math.random() * 900 * (1.3 - k));
    };
    whoop();
    return {
      set: (v: number) => {
        k = Math.max(0, Math.min(1, fin(v, 0)));
        if (alive) out.gain.setTargetAtTime(0.06 + k * 0.5, ctx.currentTime, 0.3);
      },
      stop: () => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.5);
        src.stop(ctx.currentTime + 3);
        lfo.stop(ctx.currentTime + 3);
        window.setTimeout(() => out.disconnect(), 3200);
      }
    };
  }

  /** Knuckles cracking: a run of little dry pops. */
  knuckleCrack(n = 4): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    let t = ctx.currentTime;
    for (let i = 0; i < n; i++) {
      t += 0.035 + Math.random() * 0.05;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 2200 + Math.random() * 1800;
      hp.Q.value = 2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.45, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      src.connect(hp).connect(g).connect(this.sfxBus);
      src.start(t, Math.random());
      src.stop(t + 0.03);
    }
  }

  /** A neck going over: a slower, deeper crackle. */
  neckCrack(): void {
    if (!this.ctx) return;
    this.knuckleCrack(3);
    this.noise(0.08, 'bandpass', 900, 0.2, true, 3);
  }

  /**
   * Bone going, in slow motion: 'strain' the creak of it bending and hairline ticks running
   * along it; 'break' two great dry cracks a hair apart, and the splintering after, over a boom.
   */
  boneBreak(kind: 'strain' | 'break'): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.9, 0.35);
    if (kind === 'strain') {
      this.partial(out, { D: 0.75, type: 'sawtooth', f: 34, f1: 71, gain: 0.16, attack: 0.3 });
      this.burst(out, { D: 0.8, type: 'bandpass', f: 260, f1: 620, q: 7, gain: 0.5, attack: 0.4, rate: 0.35 });
      for (let i = 0; i < 15; i++) {
        const k = i / 15;
        this.burst(out, { at: 0.05 + 0.7 * Math.sqrt(k) + Math.random() * 0.03, D: 0.014 + 0.012 * Math.random(), type: 'bandpass', f: 1500 + Math.random() * 2600, q: 4, gain: 0.18 + 0.4 * k, attack: 0.0008 });
      }
      return;
    }
    this.partial(out, { D: 1.9, type: 'sine', f: 92, f1: 21, glide: 1.3, gain: 0.95, attack: 0.003 });
    for (const [at, g] of [[0, 1], [0.085, 0.75], [0.19, 0.5]]) {
      this.burst(out, { at, D: 0.045, type: 'bandpass', f: 1250, f1: 700, q: 1.1, gain: 1.1 * g, attack: 0.0006 });
      this.burst(out, { at: at + 0.002, D: 0.016, type: 'highpass', f: 2600, q: 0.7, gain: 0.6 * g, attack: 0.0005 });
      this.partial(out, { at, D: 0.09, type: 'triangle', f: 430, f1: 150, gain: 0.45 * g, attack: 0.001 });
    }
    for (let i = 0; i < 30; i++) this.burst(out, { at: 0.03 + 0.95 * Math.random() ** 1.8, D: 0.012 + 0.03 * Math.random(), type: 'bandpass', f: 700 + Math.random() * 2300, q: 3.5, gain: 0.12 + 0.28 * Math.random(), attack: 0.001, rate: 0.6 });
    this.burst(out, { at: 0.05, D: 0.9, type: 'lowpass', f: 900, f1: 120, gain: 0.45, attack: 0.02, rate: 0.4 });
  }

  /** The x-ray coming on (or going off): the thump of the tube and its hum. */
  xrayTube(on: boolean): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, 0.5, 0.2);
    if (!on) {
      this.burst(out, { D: 0.3, type: 'bandpass', f: 3200, f1: 500, q: 0.8, gain: 0.5, attack: 0.12 });
      return;
    }
    this.burst(out, { D: 0.09, type: 'bandpass', f: 2400, f1: 900, q: 0.8, gain: 0.55, attack: 0.001 });
    this.partial(out, { D: 3.1, type: 'sawtooth', f: 60, f1: 58, gain: 0.07, attack: 0.05 });
    this.partial(out, { D: 3.1, type: 'sine', f: 120, f1: 118, gain: 0.12, attack: 0.05 });
    this.partial(out, { D: 0.5, type: 'sine', f: 2100, f1: 5200, gain: 0.035, attack: 0.1 });
  }

  /** A bat through the air: long, low and heavy. */
  batWhoosh(slow = false): void {
    if (slow) this.whoosh(0.9, 120, 520, 140, 0.5, 1.1);
    else this.whoosh(0.32, 260, 1500, 380, 0.5, 1.2);
  }

  /** Wood slapped into two palms. */
  batCatch(): void {
    this.noise(0.05, 'lowpass', 900, 0.4);
    this.tone('sine', 320, 140, 0.08, 0.2);
  }

  /**
   * A bat coming down on a skull: the knock of the wood, the crunch of bone
   * giving under it, and the wet after. Slowed, it drops an octave and draws
   * out, the crunch a long grinding crackle.
   */
  skullCrush(slow = false): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const k = slow ? 2.6 : 1;
    const out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(this.sfxBus);
    const t0 = ctx.currentTime;
    // The knock
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(slow ? 110 : 190, t0);
    o.frequency.exponentialRampToValueAtTime(slow ? 22 : 40, t0 + 0.35 * k);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.8, t0 + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45 * k);
    o.connect(og).connect(out);
    o.start(t0);
    o.stop(t0 + 0.5 * k);
    // The crunch: many small breaks over a quarter of a second
    const n = slow ? 40 : 22;
    for (let i = 0; i < n; i++) {
      const t = t0 + 0.005 + (i / n) * 0.22 * k + Math.random() * 0.01 * k;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.playbackRate.value = slow ? 0.45 : 1;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = (slow ? 500 : 1100) + Math.random() * (slow ? 700 : 1800);
      bp.Q.value = 3;
      const g = ctx.createGain();
      const a = 0.5 * (1 - (i / n) * 0.6);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(a, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03 * k);
      src.connect(bp).connect(g).connect(out);
      src.start(t, Math.random());
      src.stop(t + 0.05 * k);
    }
    // The wet
    const w = ctx.createBufferSource();
    w.buffer = this.noiseBuffer;
    w.playbackRate.value = slow ? 0.4 : 0.8;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 6;
    lp.frequency.setValueAtTime(slow ? 700 : 1400, t0 + 0.05 * k);
    lp.frequency.exponentialRampToValueAtTime(slow ? 90 : 160, t0 + 0.5 * k);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.0001, t0 + 0.04 * k);
    wg.gain.exponentialRampToValueAtTime(0.35, t0 + 0.08 * k);
    wg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6 * k);
    w.connect(lp).connect(wg).connect(out);
    w.start(t0, Math.random());
    w.stop(t0 + 0.7 * k);
    window.setTimeout(() => out.disconnect(), 2500 * k);
  }

  /**
   * Nylon tearing in a gale (Level 19's canopy): a fast crackle of small
   * snaps climbing in pitch as the rip runs, over a loud flap. `big` for the
   * first, the one that takes half the wing.
   */
  fabricRip(big = false): void {
    if (!this.ctx) return;
    const out = this.place(this.ctx, 0, big ? 0.55 : 0.35, 0.1);
    const n = big ? 26 : 14;
    const len = big ? 0.55 : 0.3;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      this.burst(out, { at: u * len + Math.random() * 0.02, D: 0.025 + Math.random() * 0.02, type: 'bandpass', f: 900 + u * 2600 + Math.random() * 600, q: 3, gain: 0.25 + Math.random() * 0.2, attack: 0.001 });
    }
    // The cloth whipping as it goes
    this.burst(out, { D: len + 0.25, type: 'lowpass', f: 700, f1: 160, gain: big ? 0.5 : 0.3, attack: 0.01, rate: 0.6 });
  }
  /**
   * The crew's party (Level 18's disco lift): four bars of four-on-the-floor
   * rendered once, offline — kick, open hats on the off-beat, a clap on two
   * and four, an octave bass line and a stab of strings — then looped. Muffled
   * and quieter the further off it is.
   */
  discoLoop(): { setDistance(m: number): void; stop(): void } {
    const idle = { setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6000;
    lp.connect(out).connect(this.sfxBus);
    let stopped = false;
    let src: AudioBufferSourceNode | null = null;
    const BPM = 122;
    const beat = 60 / BPM;
    const bars = 4;
    const len = beat * 4 * bars;
    const rate = 22050;
    const off = new OfflineAudioContext(1, Math.ceil(len * rate), rate);
    const noise = off.createBuffer(1, rate, rate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const bass = [55, 55, 82.4, 73.4];
    for (let b = 0; b < bars * 4; b++) {
      const t = b * beat;
      // kick
      const k = off.createOscillator();
      const kg = off.createGain();
      k.frequency.setValueAtTime(140, t);
      k.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      kg.gain.setValueAtTime(0.9, t);
      kg.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      k.connect(kg).connect(off.destination);
      k.start(t);
      k.stop(t + 0.32);
      // open hat on the off-beat
      const h = off.createBufferSource();
      h.buffer = noise;
      const hf = off.createBiquadFilter();
      hf.type = 'highpass';
      hf.frequency.value = 7000;
      const hg = off.createGain();
      hg.gain.setValueAtTime(0.22, t + beat / 2);
      hg.gain.exponentialRampToValueAtTime(0.001, t + beat / 2 + 0.16);
      h.connect(hf).connect(hg).connect(off.destination);
      h.start(t + beat / 2, Math.random() * 0.5, 0.2);
      // clap on two and four
      if (b % 2 === 1) {
        const c = off.createBufferSource();
        c.buffer = noise;
        const cf = off.createBiquadFilter();
        cf.type = 'bandpass';
        cf.frequency.value = 1500;
        cf.Q.value = 0.8;
        const cg = off.createGain();
        cg.gain.setValueAtTime(0.35, t);
        cg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        c.connect(cf).connect(cg).connect(off.destination);
        c.start(t, Math.random() * 0.5, 0.2);
      }
      // bass: root then its octave, on the eighths
      const root = bass[Math.floor(b / 4) % bass.length];
      for (const [dt, f] of [[0, root], [beat / 2, root * 2]] as const) {
        const o = off.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        const of = off.createBiquadFilter();
        of.type = 'lowpass';
        of.frequency.value = 900;
        const og = off.createGain();
        og.gain.setValueAtTime(0.12, t + dt);
        og.gain.exponentialRampToValueAtTime(0.001, t + dt + beat / 2 - 0.02);
        o.connect(of).connect(og).connect(off.destination);
        o.start(t + dt);
        o.stop(t + dt + beat / 2);
      }
      // a string stab on the first beat of each bar
      if (b % 4 === 0)
        for (const m of [2, 2.52, 3]) {
          const o = off.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = root * 2 * m;
          const sg = off.createGain();
          sg.gain.setValueAtTime(0.05, t);
          sg.gain.exponentialRampToValueAtTime(0.001, t + beat * 1.5);
          const sf = off.createBiquadFilter();
          sf.type = 'lowpass';
          sf.frequency.value = 2400;
          o.connect(sf).connect(sg).connect(off.destination);
          o.start(t);
          o.stop(t + beat * 1.6);
        }
    }
    void off.startRendering().then((buf) => {
      if (stopped) return;
      src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(lp);
      src.start();
    });
    return {
      setDistance: (m: number): void => {
        if (stopped) return;
        const d = Math.max(0, fin(m, 40));
        out.gain.setTargetAtTime(Math.min(0.55, 9 / (d + 6)) * 0.55, ctx.currentTime, 0.2);
        lp.frequency.setTargetAtTime(Math.max(500, 7000 - d * 160), ctx.currentTime, 0.2);
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        src?.stop(ctx.currentTime + 1);
      }
    };
  }

  /**
   * A big laser charging (Level 18): a whine climbing an octave and a half
   * over `k` 0..1, a throb under it, and on `fire()` a tearing crack and a
   * roar while the beam's on.
   */
  laserLoop(): { set(k: number): void; fire(on: boolean): void; setDistance(m: number): void; stop(): void } {
    const idle = { set: (): void => {}, fire: (): void => {}, setDistance: (): void => {}, stop: (): void => {} };
    if (!this.ctx) return idle;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 180;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = 45;
    const trem = ctx.createGain();
    trem.gain.value = 0.15;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const lg = ctx.createGain();
    lg.gain.value = 0.1;
    lfo.connect(lg).connect(trem.gain);
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 900;
    flt.Q.value = 2;
    o.connect(flt).connect(trem).connect(out);
    const g2 = ctx.createGain();
    g2.gain.value = 0.3;
    o2.connect(g2).connect(out);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 2500;
    const ng = ctx.createGain();
    ng.gain.value = 0;
    n.connect(nf).connect(ng).connect(out);
    o.start();
    o2.start();
    lfo.start();
    n.start();
    let k = 0;
    let dist = 10;
    let stopped = false;
    const apply = (): void => {
      out.gain.setTargetAtTime(Math.min(1, 14 / (dist + 8)) * (0.15 + k * 0.5), ctx.currentTime, 0.1);
    };
    return {
      set: (v: number): void => {
        if (stopped) return;
        k = Math.max(0, Math.min(1, fin(v, 0)));
        o.frequency.setTargetAtTime(180 + k * 900, ctx.currentTime, 0.1);
        flt.frequency.setTargetAtTime(900 + k * 2600, ctx.currentTime, 0.1);
        lfo.frequency.setTargetAtTime(9 + k * 30, ctx.currentTime, 0.1);
        apply();
      },
      fire: (on: boolean): void => {
        if (stopped) return;
        ng.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, on ? 0.01 : 0.3);
        o2.frequency.setTargetAtTime(on ? 70 : 45, ctx.currentTime, 0.05);
      },
      setDistance: (m: number): void => {
        if (stopped) return;
        dist = Math.max(0, fin(m, 20));
        apply();
      },
      stop: (): void => {
        if (stopped) return;
        stopped = true;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        for (const x of [o, o2, lfo, n]) x.stop(ctx.currentTime + 1.5);
      }
    };
  }
}import { RELOAD_SOUNDS, type ReloadSound } from './ReloadSounds';

