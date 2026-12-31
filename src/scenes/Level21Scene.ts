import * as THREE from 'three';
import type { GameScene } from '../core/GameEngine';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { TOUCH } from '../core/Touch';
import { crewVan, type VanRig } from '../environment/VanProps';
import { SunsetSea, mainland, seaHeight } from '../environment/Level21Sea';
import { boatKit, Dolphins, Gulls, Motes, ROOF_Y, type BoatKit } from '../environment/Level21Props';
import { DolphinRider, type Ride } from '../entities/DolphinRider';
import { WaterBurst } from '../fx/WaterBurst';
import { islandMesh } from '../environment/Level19Sky';
import { RaviVisual } from '../entities/RaviVisual';
import { RaviSmoker, puffCurve } from '../entities/RaviSmoker';
import { Enemy } from '../entities/Enemy';
import { FilmPost } from '../fx/FilmPost';
import { clamp01, smooth, track } from './cutscene';

/**
 * Level 21: the ride home. Nobody plays it. The van, afloat, across the sea
 * at sundown with the night shift aboard and Ravi sat on its roof with a
 * cigar; a minute of it, then the credits up over it going off into the sun.
 *
 * It's all cut to the song, the only thing heard: scene time IS the song's
 * time. 120 to the minute, so a bar is 2 s; it drops at 16, breaks down at
 * 56 and comes back in at 72, where the credits start.
 *
 * The sun's always toward −Z. Each shot turns the van's heading to put the
 * sun where the shot wants it, and has its own time of evening.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const BEAT = 0.5;
const SPEED = 11;
/** Where the credits start, where the picture's gone, and where it's all over. */
const RIDE = 8; // (Nikhil and his dolphin, from RIDE_AT: the song goes round four bars again for them)
const RIDE_AT = 44;
const CREDITS = 64 + RIDE;
const DARK = 101 + RIDE;
const END = 106 + RIDE;

/** Where Ravi's sat on the roof (van frame, model turned to face the nose). */
const SEAT = V(0.2, ROOF_Y, -1.0);
/** A point in Ravi's own space (he faces +Z, his left is +X), in the van's. */
const R = (x: number, y: number, z: number): THREE.Vector3 => V(SEAT.x - x, SEAT.y + y, SEAT.z - z);

/** When he takes a pull on it. */
const PUFFS = [12.75, 18.9, 43.2, 51.5];

interface View {
  /** Both in the van's frame, or the world's for a camera left behind. */
  eye: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  world?: boolean;
  /** 0 the camera keeps level .. 1 it's bolted to the van. */
  ride?: number;
  focus?: number;
  blur?: number;
  roll?: number;
  /** Hand-held, 0..1. */
  shake?: number;
}

interface Shot {
  from: number;
  /** The van's heading: 0 straight at the sun; + turns it to the left. */
  yaw: number;
  /** Where it starts from. */
  at?: [number, number];
  sun: number;
  dusk: number;
  exposure?: number;
  /** No discs of light off the lens (where they'd come down on somebody's back). */
  plain?: boolean;
  /** His head: degrees to his left, degrees up. */
  gaze?: [number, number];
  island?: boolean;
  city?: boolean;
  gulls?: boolean;
  dolphins?: boolean;
  crew?: boolean;
  /** Nikhil, on a dolphin. */
  rider?: Ride;
  view(s: number, k: number): View;
}

const mixV = (a: THREE.Vector3, b: THREE.Vector3, k: number): THREE.Vector3 => a.clone().lerp(b, k);
/** The heading that puts the sun dead behind `look` from `eye` (van frame), then `off` degrees round. */
const sunBehind = (eye: THREE.Vector3, look: THREE.Vector3, off = 0): number => {
  const d = look.clone().sub(eye);
  return -Math.atan2(-d.x, -d.z) + THREE.MathUtils.degToRad(off);
};

const SHOTS: Shot[] = [
  // Out of black, an inch over the water: the van going away into the sun
  {
    from: 0, yaw: 0, sun: 5.2, dusk: 0.12, exposure: 0.62, gulls: true,
    view: (_s, k) => ({ eye: V(-3.4 + k * 1.2, 0.85, 34 - k * 13), look: V(-1.2, 3.4, -20), fov: 17, focus: 30, blur: 0.12, shake: 0.5 })
  },
  // The other way: the island they've left, and it coming at us
  {
    from: 6, yaw: 0, at: [0, 175], sun: 9, dusk: 0, island: true, crew: true, gaze: [6, 2],
    view: (_s, k) => ({ eye: V(-5.2 + k * 1.4, 1.15, -19 + k * 5), look: V(0.5, 2.3, 0), fov: 21, focus: 17, blur: 0.1, shake: 0.5 })
  },
  // The hand on his knee
  {
    from: 10, yaw: sunBehind(R(-0.8, 0.6, 1.2), R(-0.2, 0.5, 0.55), -8), sun: 6, dusk: 0.15, gaze: [0, 4],
    view: (_s, k) => ({ eye: R(-0.84 + k * 0.1, 0.62, 1.2 - k * 0.06), look: R(-0.17, 0.5, 0.55), fov: 19, ride: 0.96, focus: 0.86, blur: 0.75, shake: 0.25 })
  },
  // Up to his mouth
  {
    from: 13, yaw: sunBehind(R(0.62, 0.8, 1.05), R(0, 0.83, 0.1), -62), sun: 7, dusk: 0.1, gaze: [4, 2],
    view: (_s, k) => ({ eye: R(0.52, 0.80, 0.98 - k * 0.1), look: R(-0.035, 0.83, 0.1), fov: 17.5, ride: 0.96, focus: 0.98 - k * 0.1, blur: 0.6, shake: 0.25 })
  },
  // The drop: down by the water beside it, everything flying
  {
    from: 16, yaw: sunBehind(V(-7.6, 0.8, -4.6), V(0, 2.1, -0.4), 16), sun: 6, dusk: 0.08, gulls: true, crew: true, gaze: [10, 6],
    view: (_s, k) => ({ eye: V(-7.8 + k * 0.5, 0.75, -7.2 + k * 3.0), look: V(0, 2.25, -0.9 + k * 0.7), fov: 33, focus: 8, blur: 0.05, roll: -0.03, shake: 1 })
  },
  // Him, the wind in his hair, letting it out
  {
    from: 20, yaw: sunBehind(R(1.1, 0.9, 2.0), R(0, 0.68, 0), 118), sun: 8, dusk: 0.05, gaze: [4, 7],
    view: (_s, k) => ({ eye: R(1.25 - k * 0.3, 0.80, 1.95), look: R(-0.12, 0.68, 0.12), fov: 23, ride: 0.85, focus: 2.25 - k * 0.12, blur: 0.42, shake: 0.4 })
  },
  // Downstairs
  {
    from: 24, yaw: 0.12, sun: 11, dusk: 0, exposure: 1.7, crew: true,
    view: (_s, k) => ({ eye: V(0.25 - k * 0.5, 1.72, -4.25), look: V(0, 1.93, -0.9), fov: 23, ride: 0.9, focus: 3, blur: 0.12, shake: 0.5 })
  },
  // Past us, close enough to get wet
  {
    from: 28, yaw: 1.05, sun: 5.5, dusk: 0.12, gulls: true, crew: true, gaze: [0, 4],
    view: (s) => {
      // The van's 24 m off when this starts, and goes by at 2.2 s
      const van = V(-Math.sin(1.05) * SPEED * s, 0, -Math.cos(1.05) * SPEED * s);
      const pass = SPEED * 2.35;
      const eye = V(-Math.sin(1.05) * pass + Math.cos(1.05) * 7, 0.95, -Math.cos(1.05) * pass - Math.sin(1.05) * 7);
      return { eye, look: van.add(V(0, 2.0, 0)), fov: 37, world: true, focus: 9, blur: 0.06, roll: 0.02, shake: 0.6 };
    }
  },
  // From up with the gulls, round it, till the sun's behind it
  {
    from: 32, yaw: 0, sun: 4.6, dusk: 0.2, exposure: 0.92, gulls: true, gaze: [0, 5],
    view: (_s, k) => {
      const e = k * k * (3 - 2 * k) * 0.75 + k * 0.25;
      const a = THREE.MathUtils.lerp(-2.15, 0.16, e);
      const r = THREE.MathUtils.lerp(25, 17, e);
      return { eye: V(Math.sin(a) * r, THREE.MathUtils.lerp(15, 6.4, e), Math.cos(a) * r), look: V(0, 1.9, -1.5 - e * 4), fov: 27, focus: r, blur: 0.04, shake: 0.25 };
    }
  },
  // Company
  {
    from: 40, yaw: sunBehind(V(11, 1.4, -1), V(0, 1.8, -1.5), -14), sun: 4.6, dusk: 0.2, dolphins: true, crew: true, gaze: [-38, -8],
    view: (_s, k) => ({ eye: V(12.4, 1.25, 2.2 - k * 3.2), look: V(0, 1.9, -1.4 - k * 0.6), fov: 27, focus: 8.6, blur: 0.03, shake: 0.6 })
  },
  // Hang on
  {
    from: RIDE_AT, yaw: sunBehind(V(6.4, 0, -15), V(3.4, 0, 0), 128), sun: 7, dusk: 0.08, gulls: true, crew: true, gaze: [-34, -4],
    rider: { side: 5.0, ahead: -2.6, gain: 1.0, leaps: [[0.75, 1.65]], skims: true },
    view: (_s, k) => ({ eye: V(7.4 - k * 0.5, 0.95, -9.6 + k * 1.2), look: V(4.45, 2.3 - k * 0.55, -1.5), fov: 26, focus: 7.8, blur: 0.06, shake: 0.7 })
  },
  // Is that Nikhil?
  {
    from: RIDE_AT + 4, yaw: sunBehind(V(9.6, 0, -2.2), V(4.6, 0, -0.6), 14), sun: 5.4, dusk: 0.12, crew: true, gaze: [-62, -10],
    rider: { side: 4.8, ahead: -0.6, gain: 0, leaps: [[1.9, 1.22]], skims: true },
    view: (_s, k) => ({ eye: V(9.9, 1.15, -3.4 + k * 0.8), look: V(4.4, 1.75, -0.8), fov: 33, focus: 5.4, blur: 0.12, shake: 0.6 })
  },
  // His face against the sun
  {
    from: 44 + RIDE, yaw: sunBehind(V(-4.6, 0, -1.25), V(0.2, 0, -1.1), 3.2), sun: 4.2, dusk: 0.3, exposure: 0.6, gaze: [0, 6],
    view: (_s, k) => ({ eye: R(4.6 - k * 0.5, 0.47, 0.42), look: R(0, 0.72, 0.2), fov: 16.5, ride: 0.8, focus: 4.6 - k * 0.5, blur: 0.5, shake: 0.3 })
  },
  // It all drops away: over his shoulder, going home
  {
    from: 48 + RIDE, yaw: 0, sun: 3.9, dusk: 0.36, exposure: 0.66, plain: true, gulls: true, gaze: [0, 3],
    view: (_s, k) => ({ eye: R(-0.85 + k * 0.5, 1.12 - k * 0.06, -3.1 + k * 0.55), look: R(0.1, 0.86, 3), fov: 28, ride: 0.55, focus: 2.9 - k * 0.5, blur: 0.22, shake: 0.3 })
  },
  // And there it is
  {
    from: 56 + RIDE, yaw: 0, sun: 3.1, dusk: 0.45, exposure: 0.72, city: true, gaze: [0, 3],
    view: (_s, k) => {
      const e = smooth(k);
      return { eye: V(3.6 - e * 2.2, 2.4 + e * 5.6, 8.5 + e * 7), look: V(1.2 - e * 0.6, 3.2 - e * 1.0, -14 - e * 4), fov: 28, focus: 14 + e * 6, blur: 0.05, shake: 0.3 };
    }
  },
  // Off into it, and the credits
  {
    from: CREDITS, yaw: 0, sun: 2.7, dusk: 0.48, exposure: 0.74, city: true, gaze: [0, 3],
    view: (s) => {
      // (left behind, a bit more all the time; the sun held in the left of the frame, the names go up the right)
      const back = 15 + 1.1 * s + 0.055 * s * s;
      return { eye: V(-1.7, 3.1 + s * 0.05, back), look: V(-1.7 + (30 + back) * 0.21, 3.3 + s * 0.05 + back * 0.022, -30), fov: 27, focus: 40, blur: 0.02, shake: 0.35 };
    }
  }
];

export class Level21Scene implements GameScene {
  readonly scene = new THREE.Scene();
  /** Every shot drawn once under the card: the shaders, and the textures up. */
  readonly warmFrames = SHOTS.length + 1;
  private warm = 0;

  private readonly post = new FilmPost(!TOUCH);
  private readonly sea = new SunsetSea(!TOUCH);
  private readonly van: VanRig = crewVan();
  private readonly boat: BoatKit = boatKit(this.van);
  private readonly city = mainland();
  private readonly island: THREE.Mesh;
  private readonly gulls = new Gulls(TOUCH ? 7 : 11);
  private readonly dolphins = new Dolphins([
    { at: 0.15, side: 4.7, ahead: 1.6 },
    { at: 0.62, side: 6.1, ahead: -1.4 },
    { at: 1.45, side: 5.0, ahead: 3.4 }
  ]);
  /** Spray hangs where it's thrown; smoke goes along with him (its frame's the van's, level). */
  private readonly spray = new Motes(TOUCH ? 800 : 2200, { gravity: 7.5, drag: 0.7, grow: 1.6, near: 5 });
  private readonly smoke = new Motes(1100, { gravity: 0, drag: 2.6, grow: 7, air: V(0.25, 0.3, 2.5), curl: 1.5 });
  private readonly frame = new THREE.Group();
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly fill = new THREE.HemisphereLight(0x8a93c8, 0x3a2620, 0.35);
  private ravi: RaviSmoker | null = null;
  private rider: DolphinRider | null = null;
  /** What Nikhil's dolphin throws up. */
  private readonly water = new WaterBurst(TOUCH ? 0.4 : 1);
  private readonly crew: { e: Enemy; pose: () => NonNullable<Enemy['pose']>; ph: number }[] = [];

  /** The song's time, and the cut it's in. */
  private t = 0;
  private shot = -1;
  private started = false;
  private waited = 0;
  private over = false;
  private baked = 0;
  /** The song's time when last asked. */
  private heard = -1;
  /** The van's middle on the water, level, and what the water's doing to it. */
  private readonly at = V(0, 0, 0);
  private pitch = 0;
  private bank = 0;
  private lift = 0;
  private sprayOwed = 0;
  private smokeOwed = 0;

  private ui!: HTMLElement;
  private roll!: HTMLElement;
  private last!: HTMLElement;
  private rollH = 0;

  constructor(private readonly ctx: GameContext) {
    const s = this.scene;
    s.add(this.sea.group, this.van.group, this.city.mesh, this.gulls.mesh, this.dolphins.group, this.spray.points, this.water.group, this.frame, this.sun, this.sun.target, this.fill);
    this.frame.add(this.smoke.points);
    this.island = islandMesh({ x: 60, z: 620, r: 235, h: 120, seed: 1.3 }, true);
    s.add(this.island);
    s.fog = new THREE.FogExp2(0x6b5063, 0.00042);

    this.van.body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m.material as THREE.Material).transparent) return;
      m.castShadow = m.receiveShadow = true;
    });
    this.van.setDoor(0);
    this.van.light.intensity = 1.6;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(TOUCH ? 1024 : 2048, TOUCH ? 1024 : 2048);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -6.5;
    c.right = c.top = 6.5;
    c.near = 1;
    c.far = 60;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.012;
  }

  enter(): void {
    const { audio, engine } = this.ctx;
    audio.stopMenuMusic();
    audio.hushSfx(true, 0.2);
    audio.prepareFilmSong();
    engine.renderer.shadowMap.enabled = true;
    engine.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.buildUI();
    this.buildCrew();
    this.rider = new DolphinRider();
    this.scene.add(this.rider.group);
    RaviVisual.whenReady(() => {
      if (this.over) return;
      this.ravi = new RaviSmoker();
      this.ravi.rig.root.position.copy(SEAT).y -= this.van.body.position.y;
      this.ravi.rig.root.rotation.y = Math.PI;
      this.van.body.add(this.ravi.rig.root);
    });
  }

  exit(): void {
    this.over = true;
    this.ctx.audio.stopFilmSong();
    this.ctx.audio.hushSfx(false, 0.2);
    this.ctx.engine.renderer.shadowMap.enabled = false;
    this.sun.shadow.map?.dispose();
    this.ui.remove();
    this.post.dispose();
    this.sea.dispose();
    this.water.dispose();
  }

  // ================================================================ building

  private buildCrew(): void {
    const v = this.van;
    const F = v.floorY - v.body.position.y;
    const wheel = (): NonNullable<Enemy['pose']> => ({ handR: V(0.17, 1.02, -0.42), handL: V(-0.17, 1.02, -0.42), curl: 0.85 });
    const add = (name: string, idx: number, look: { cap?: boolean; glasses?: boolean }, at: THREE.Vector3, yaw: number, sat: boolean, pose: () => NonNullable<Enemy['pose']>): void => {
      const e = new Enemy(at, yaw, idx, { name, civilian: true });
      e.restyleCrew(look);
      v.body.add(e.root);
      e.position.copy(at);
      e.yaw = yaw;
      e.root.rotation.y = yaw;
      e.setWalk(0);
      if (sat) e.setSitting(true, true);
      e.root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = false;
      });
      this.crew.push({ e, pose, ph: idx * 0.9 });
    };
    const d = v.seats.driver;
    add('DEV', 4, { cap: false, glasses: true }, V(d.x, F, d.z), 0, true, wheel);
    // One arm out along the dash, drumming on it
    add('MARCUS', 9, {}, V(-d.x, F, d.z), 0, true, () => ({
      handR: V(0.2, 0.62 + 0.05 * this.pulse(0), -0.34),
      handL: V(-0.2, 0.62 + 0.05 * this.pulse(0.5), -0.34),
      palmR: V(0, -1, 0), thumbR: V(-1, 0, -0.2), palmL: V(0, -1, 0), thumbL: V(1, 0, -0.2), curl: 0.2
    }));
    // Stood between the seats, an arm round the back of each
    add('SANJAY', 6, {}, V(0, F, d.z + 1.0), 0, false, () => ({ handR: V(0.44, 1.3, -0.34), handL: V(-0.44, 1.3, -0.34), palmR: V(0, -1, 0), thumbR: V(-1, 0, -0.3), palmL: V(0, -1, 0), thumbL: V(1, 0, -0.3), curl: 0.35, lean: -0.1 }));
    // And behind him, both arms up
    add('TOMMY', 5, { cap: false }, V(0.34, F, d.z + 1.95), 0, false, () => {
      const up = 1.86 + 0.09 * this.pulse(0);
      return { handR: V(0.3, up, -0.12), handL: V(-0.3, up, -0.12), palmR: V(0, 0, -1), thumbR: V(-1, 0, 0), palmL: V(0, 0, -1), thumbL: V(1, 0, 0), curl: 0.9 };
    });
    add('OWEN', 7, { cap: false }, V(-0.42, F, d.z + 2.1), 0, false, () => ({ handR: V(0.25, 1.1, -0.28), handL: V(-0.3, 1.75 + 0.08 * this.pulse(0.5), -0.15), curl: 0.8 }));
  }

  /** 0..1..0 over every two beats, eased all the way round; `off` beats late. */
  private pulse(off: number): number {
    return 0.5 + 0.5 * Math.cos((this.t / BEAT - off) * Math.PI);
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.className = 'l21';
    el.innerHTML = `
      <style>
        .l21 { position:absolute; inset:0; overflow:hidden; pointer-events:none; color:#fff; font-family: 'Avenir Next', 'Futura', 'Century Gothic', 'Helvetica Neue', sans-serif; }
        .l21-credits { position:absolute; top:0; bottom:0; right:5vw; width:min(42vw, 700px); overflow:hidden; opacity:0; -webkit-mask-image:linear-gradient(transparent 12%, #000 27%, #000 73%, transparent 88%); mask-image:linear-gradient(transparent 12%, #000 27%, #000 73%, transparent 88%); }
        .l21-roll { position:absolute; left:0; right:0; top:0; text-align:center; text-shadow:0 1px 14px rgba(20,6,16,.75), 0 0 3px rgba(20,6,16,.6); will-change:transform; }
        .l21-roll h1 { font-family: Impact, 'Arial Black', sans-serif; font-weight:normal; font-size:clamp(28px, 4.6vw, 78px); letter-spacing:.07em; margin:0 0 .4em; line-height:1.05; }
        .l21-roll h2 { font-size:clamp(9px, .85vw, 14px); letter-spacing:.42em; font-weight:500; margin:4.2em 0 1.1em; color:#ffd9b0; }
        .l21-roll p { font-size:clamp(13px, 1.5vw, 25px); letter-spacing:.14em; margin:.42em 0; font-weight:600; }
        .l21-roll p i { display:block; font-weight:400; font-style:normal; font-size:.62em; letter-spacing:.1em; color:#f0d3c4; margin-top:.25em; overflow-wrap:anywhere; }
        .l21-last { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; opacity:0; font-family: Impact, 'Arial Black', sans-serif; font-size:clamp(26px, 4vw, 66px); letter-spacing:.12em; }
      </style>
      <div class="l21-credits"><div class="l21-roll">
        <h1>RAVI'S DAY OFF</h1>
        <h2>A GAME BY</h2><p>INCOMPATIBLE STUDIO</p>
        <h2>STARRING</h2>
        <p>RAVI<i>as himself, on his day off</i></p>
        <p>THE BOSS<i>as the boss (formerly)</i></p>
        <h2>AND THE NIGHT SHIFT</h2>
        <p>SANJAY</p><p>DEV</p><p>MARCUS</p><p>OWEN</p><p>NIKHIL</p><p>TOMMY</p><p>RAJ</p>
        <h2>SPECIAL GUEST</h2>
        <p>LUCILLE<i>as herself</i></p>
        <h2>THE VAN</h2>
        <p>IT FLOATS NOW<i>do not ask about the van</i></p>
        <h2>MUSIC</h2><p>FUZZEKE</p><p>ALEXANDER ZHELANOV</p>
        <p>"TREEHOUSE"<i>Alex G, Whocreatedus remix</i></p>
        <p>"CHILDISHLY FRESH EYES"<i>The Caretaker, slowed remix by Killcam</i></p>
        <p>"CINEMATIC TENSION"<i>Sub_Clair</i><i>https://pixabay.com/music/suspense-cinematic-tension-644100/</i></p>
        <p>"DARK CINEMATIC"<i>Leberch</i><i>https://pixabay.com/music/ambient-dark-cinematic-628203/</i></p>
        <p>"DARK"<i>Leberch</i><i>https://pixabay.com/music/ambient-dark-628701/</i></p>
        <p>"BIG BEAT LOOP"<i>sergequadrado</i></p>
        <p>"RUN"<i>Run by Riyhsal</i><i>Free Download / Stream:</i><i>https://pixabay.com/music/rock-riyhsal-run-484944/</i><i>Licensed under Creative Commons Attribution 4.0 (CC BY 4.0)</i><i>https://creativecommons.org/licenses/by/4.0</i><i>This track has been edited for length.</i></p>
        <h2>&nbsp;</h2>
        <p><i>No coworkers were harmed in the making of this game.</i></p>
        <p><i>The boss was.</i></p>
      </div></div>
      <div class="l21-last">THANKS FOR PLAYING</div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    const q = (c: string): HTMLElement => el.querySelector<HTMLElement>(c)!;
    this.roll = q('.l21-roll');
    this.last = q('.l21-last');
  }

  // ================================================================ skipping

  /** Skippable: all of it. */
  get cutscene(): boolean {
    return this.started && !this.over && this.t >= 1;
  }

  /** On to the credits; or, in them, out. */
  skipCutscene(): boolean {
    if (this.t < CREDITS) {
      this.t = CREDITS;
      this.ctx.audio.startFilmSong(CREDITS);
    } else this.finish();
    return true;
  }

  private finish(): void {
    if (this.over) return;
    this.over = true;
    this.ctx.bus.emit(Events.Level21Complete);
  }

  // ================================================================ every frame

  update(dt: number, time: number): void {
    void time;
    if (this.over) return;
    if (this.warm <= SHOTS.length) {
      // Under the card: each shot in turn, somewhere in the middle of it
      const i = Math.min(this.warm++, SHOTS.length - 1);
      this.t = SHOTS[i].from + 0.7;
      this.stage(dt);
      return;
    }
    if (!this.started) {
      // (his model's still on its way: a few seconds' grace, then it goes on and he turns up when he turns up)
      if (!this.ravi && (this.waited += dt) < 4) return;
      this.started = true;
      this.t = 0;
      this.shot = -1;
      this.spray.clear();
      this.smoke.clear();
      this.ctx.audio.startFilmSong(0);
    }
    // The song's clock, smoothed: it only ticks every few ms, and unevenly
    this.t += dt;
    const song = this.ctx.audio.filmSongTime();
    if (song !== null && song !== this.heard) {
      // (a browser holding the sound back leaves it stood still: then it's not the clock, and it catches up after)
      const off = song - this.t;
      if (off < -0.25) this.ctx.audio.seekFilmSong(this.t);
      else this.t += off > 0.25 ? off : off * Math.min(1, dt * 3);
      this.heard = song;
    }
    if (this.t > END) {
      this.finish();
      return;
    }
    this.stage(dt);
    this.titles(dt);
  }

  private faded = false;

  private titles(dt: number): void {
    void dt;
    const t = this.t;
    const box = this.roll.parentElement!;
    box.style.opacity = String(smooth((t - CREDITS) / 1.5));
    if (t >= CREDITS - 1) {
      const H = window.innerHeight;
      this.rollH ||= this.roll.offsetHeight;
      // Off the bottom of the picture as the song comes back in, the last of it gone off the top as it all goes dark
      const k = (t - CREDITS) / (DARK - 2.5 - CREDITS);
      const y = THREE.MathUtils.lerp(H * 0.62, H * 0.12 - this.rollH, k);
      this.roll.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    }
    this.last.style.opacity = String(smooth((t - DARK - 0.2) / 0.9) * (1 - smooth((t - END + 1) / 0.8)));
    if (t > DARK - 4 && !this.faded) {
      this.faded = true;
      this.ctx.audio.fadeFilmSong(END - DARK + 4);
    }
  }

  /** Everything where it is at this.t. */
  private stage(dt: number): void {
    const film = this.t;
    let i = SHOTS.length - 1;
    while (i > 0 && film < SHOTS[i].from) i--;
    const shot = SHOTS[i];
    const next = SHOTS[i + 1]?.from ?? END;
    const s = film - shot.from;
    // (the sea, his smoke and the rest go on after the ride from where they were before it)
    const t = film < RIDE_AT + RIDE ? film : film - RIDE;
    const k = clamp01(s / (next - shot.from));
    const cut = i !== this.shot;
    this.shot = i;
    const renderer = this.ctx.engine.renderer;

    // ---- the evening
    const last = i === SHOTS.length - 1;
    this.sea.setSky({
      elevation: last ? track([[0, shot.sun], [12, 1.7], [24, 0.1], [36, -1.7]], s) : shot.sun,
      dusk: last ? track([[0, shot.dusk], [20, 0.75], [36, 1]], s) : shot.dusk
    });
    if (cut || (last && t - this.baked > 1.6)) {
      this.baked = t;
      this.sea.bake(renderer);
      this.scene.environment = this.sea.environment;
    } else if (last) this.sea.bakePano(renderer);
    const dusk = last ? track([[0, shot.dusk], [20, 0.75], [36, 1]], s) : shot.dusk;
    const up = smooth((this.sea.sun.y + 0.012) / 0.03);

    // ---- the van, on the water (time here's the song's too: the same sea every time)
    const wt = t + 40;
    const dir = V(-Math.sin(shot.yaw), 0, -Math.cos(shot.yaw));
    const side = V(-dir.z, 0, dir.x);
    this.at.set(shot.at?.[0] ?? 0, 0, shot.at?.[1] ?? 0).addScaledVector(dir, SPEED * s);
    const h = (ahead: number, out: number): number => seaHeight(this.at.x + dir.x * ahead + side.x * out, this.at.z + dir.z * ahead + side.z * out, wt);
    const bow = h(4.2, 0);
    const stern = h(-4.2, 0);
    const port = h(0, -1.6);
    const star = h(0, 1.6);
    const ease = cut ? 1 : Math.min(1, dt * 4);
    this.lift += ((bow + stern + port + star) / 4 - this.lift) * ease;
    this.pitch += (Math.atan2(bow - stern, 8.4) * 0.85 + 0.048 + 0.012 * Math.sin(t * 2.9) - this.pitch) * ease;
    this.bank += (Math.atan2(port - star, 3.2) * 0.6 - this.bank) * ease;
    this.at.y = this.lift - 0.5;
    const g = this.van.group;
    g.position.copy(this.at);
    g.rotation.set(this.pitch, shot.yaw, this.bank, 'YXZ');
    this.frame.position.copy(this.at);
    this.frame.rotation.y = shot.yaw;
    g.updateMatrixWorld(true);
    this.frame.updateMatrixWorld(true);
    this.sea.setVan(this.at.x, this.at.z, dir.x, dir.z, 1);
    this.boat.update(t, dt);

    // ---- him
    let blow = 0;
    if (this.ravi) {
      let puff = 0;
      let draw = 0;
      for (const p of PUFFS) {
        const c = puffCurve(t, p);
        puff = Math.max(puff, c.puff);
        draw = Math.max(draw, c.draw);
        blow = Math.max(blow, c.blow);
      }
      const [yaw, tilt] = shot.gaze ?? [0, 3];
      this.ravi.update(t, { puff, draw, yaw: yaw + Math.sin(t * 0.7) * 1.6, tilt: tilt + blow * 7 + Math.sin(t * 0.9 + 1) * 1.2, wind: 0.85 + 0.15 * Math.sin(t * 1.7) });
    }
    // ---- them
    for (const c of this.crew) {
      c.e.root.visible = !!shot.crew;
      if (!shot.crew) continue;
      // Heads nodding along at half time: down on one beat and up on the next, eased both ways (on every
      // beat, with a snap to it, they looked like they'd break their necks), each a shade behind the last
      const nod = 0.5 - 0.5 * Math.cos((t / BEAT) * Math.PI - c.ph * 0.35);
      c.e.pose = { ...c.pose(), head: new THREE.Euler(-0.02 - 0.085 * nod, 0.1 * Math.sin(t * 0.55 + c.ph), 0.045 * Math.sin((t / BEAT) * Math.PI * 0.5 + c.ph)) };
      c.e.update(dt);
    }

    // ---- the camera
    const v = shot.view(s, k);
    const cam = this.post.camera;
    const toWorld = (p: THREE.Vector3): THREE.Vector3 => {
      if (v.world) return p;
      const level = p.clone().applyMatrix4(this.frame.matrixWorld);
      const bolted = p.clone().applyMatrix4(g.matrixWorld);
      return level.lerp(bolted, v.ride ?? 0.12);
    };
    cam.position.copy(toWorld(v.eye));
    if (!v.world || v.eye.y < 3) cam.position.y = Math.max(cam.position.y, seaHeight(cam.position.x, cam.position.z, wt) + 0.38);
    const look = toWorld(v.look);
    if (v.world) look.y += this.lift;
    const sh = (v.shake ?? 0) * 0.0032;
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    cam.rotateX(sh * (Math.sin(t * 3.1) + 0.6 * Math.sin(t * 7.3 + 1)));
    cam.rotateY(sh * (Math.sin(t * 2.3 + 2) + 0.5 * Math.sin(t * 6.1)));
    cam.rotateZ((v.roll ?? 0) + sh * Math.sin(t * 1.9));
    cam.fov = v.fov;
    cam.updateMatrixWorld(true);
    const L = this.post.look;
    L.focus = v.focus ?? 10;
    L.blur = v.blur ?? 0;
    L.ghosts = shot.plain ? 0 : 1;
    L.exposure = (shot.exposure ?? 1) * (last ? 1 - 0.1 * smooth((s - 20) / 15) : 1);
    L.fade = smooth(film / 3.2) * (1 - smooth((film - DARK + 4) / 4));

    // ---- what else is out there
    this.sea.update(wt, cam);
    this.island.visible = !!shot.island;
    this.city.mesh.visible = !!shot.city;
    if (shot.city) {
      this.city.mesh.position.set(0, 0, -4300 + this.at.z * 0.4);
      this.city.setLights(last ? track([[0, 0.45], [30, 1]], s) : 0.4);
      this.city.setHaze(new THREE.Color().setRGB(0.62, 0.23, 0.12).lerp(new THREE.Color().setRGB(0.24, 0.07, 0.07), dusk));
    }
    this.gulls.mesh.visible = !!shot.gulls;
    if (shot.gulls) this.gulls.update(t, V(this.at.x, 2.6, this.at.z).addScaledVector(dir, 5), dir.x, dir.z);
    this.dolphins.group.visible = !!shot.dolphins;
    if (shot.dolphins) {
      this.dolphins.update(
        s,
        shot.yaw,
        (out, ahead, o) => {
          o.copy(this.at).addScaledVector(side, out).addScaledVector(dir, ahead);
          o.y = seaHeight(o.x, o.z, wt);
          return o;
        },
        (p, out) => this.splash(p, dir, out ? 26 : 46)
      );
    }

    if (cut) {
      this.water.clear();
      this.sea.settle();
    }
    this.water.group.visible = !!shot.rider;
    if (this.rider) {
      this.rider.group.visible = !!shot.rider;
      if (shot.rider) {
        this.rider.update(
          s, dt, cut, shot.yaw, shot.rider,
          (out, ahead, o) => {
            o.copy(this.at).addScaledVector(side, out).addScaledVector(dir, ahead);
            o.y = seaHeight(o.x, o.z, wt);
            return o;
          },
          this.water,
          (x, z, force) => this.sea.breach(x, z, wt, force)
        );
      }
    }

    // ---- the light
    this.sun.color.copy(this.sea.sunColour);
    this.sun.intensity = 6.2 * up * (1 - 0.55 * dusk);
    this.sun.target.position.set(this.at.x, this.at.y + 2.2, this.at.z);
    this.sun.position.copy(this.sun.target.position).addScaledVector(V(this.sea.sun.x, Math.max(this.sea.sun.y, 0.03), this.sea.sun.z).normalize(), 28);
    this.fill.intensity = 0.4 * (1 - 0.6 * dusk);
    this.scene.environmentIntensity = 1.15;
    (this.scene.fog as THREE.FogExp2).color.setRGB(0.30, 0.21, 0.27).lerp(new THREE.Color().setRGB(0.10, 0.07, 0.14), dusk);

    // ---- what's in the air
    if (cut) {
      this.spray.clear();
      this.smoke.clear();
      // (as if it had been going all along)
      for (let j = 0; j < 45; j++) {
        this.throwSpray(1 / 30, dir, side, (45 - j) / 30);
        this.spray.update(1 / 30, t);
      }
      for (let j = 0; j < 40; j++) {
        this.puffSmoke(1 / 30, 0);
        this.smoke.update(1 / 30, t);
      }
    }
    this.throwSpray(dt, dir, side, 0);
    this.spray.update(dt, t);
    this.puffSmoke(dt, blow);
    this.smoke.update(dt, t);
    const lit = this.sea.sunColour.clone().multiplyScalar(2.6 * up * (1 - 0.6 * dusk));
    const shade = new THREE.Color().setRGB(0.24, 0.20, 0.27).multiplyScalar(1 - 0.72 * dusk);
    this.spray.light(this.sea.sun, lit, shade, this.post.height || 800);
    this.smoke.light(this.sea.sun, lit, shade, this.post.height || 800);
    if (shot.rider) this.water.update(dt, dir.clone().multiplyScalar(SPEED), this.sea.sun, lit, shade, this.post.height || 800);
  }

  /** Off the bow each side, and up behind the engines; `ago` seconds back along its way. */
  private throwSpray(dt: number, dir: THREE.Vector3, side: THREE.Vector3, ago: number): void {
    const hit = 0.45 + 0.55 * Math.pow(Math.max(0, Math.sin(this.t * 2.9 - 0.6)), 2) + 0.5 * Math.pow(Math.max(0, Math.sin((this.t - ago) * 1.31)), 6);
    this.sprayOwed += dt * (TOUCH ? 220 : 640) * hit;
    const r = Math.random;
    while (this.sprayOwed >= 1) {
      this.sprayOwed--;
      const back = -SPEED * ago;
      const bow = r() < 0.7;
      const sd = r() < 0.5 ? -1 : 1;
      const along = bow ? 4.2 - r() * 2.6 : -5.2 - r() * 0.5;
      const out = bow ? sd * (1.25 + (4.2 - along) * 0.42) : sd * 0.52 + (r() - 0.5) * 0.4;
      const p = this.at.clone().addScaledVector(dir, along + back).addScaledVector(side, out);
      const f = bow ? SPEED * (0.42 + r() * 0.3) : SPEED * (0.05 + r() * 0.25);
      const o = bow ? sd * (1.6 + r() * 3.4) * hit : (r() - 0.5) * 1.6;
      const u = bow ? (0.9 + r() * r() * 4.4) * hit : 1.2 + r() * 2.8;
      const fine = r() < 0.4;
      this.spray.add(
        p.x, this.lift + (bow ? 0.34 : 0.15), p.z,
        dir.x * f + side.x * o, u, dir.z * f + side.z * o,
        fine ? 0.25 + r() * 0.4 : 0.03 + r() * 0.07, fine ? 0.05 + r() * 0.05 : 0.6 + r() * 0.4, 0.55 + r() * 0.75
      );
    }
  }

  private splash(p: THREE.Vector3, dir: THREE.Vector3, n: number): void {
    const r = Math.random;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const o = 0.4 + r() * 1.5;
      this.spray.add(p.x + Math.cos(a) * 0.25, p.y + 0.05, p.z + Math.sin(a) * 0.25, dir.x * 5 + Math.cos(a) * o, 1 + r() * 3.4, dir.z * 5 + Math.sin(a) * o, r() < 0.3 ? 0.3 : 0.03 + r() * 0.06, r() < 0.3 ? 0.1 : 0.7, 0.6 + r() * 0.5);
    }
  }

  /** A thread off the end of it all the time; a lungful when he lets it out. */
  private puffSmoke(dt: number, blow: number): void {
    if (!this.ravi) return;
    const r = Math.random;
    const inv = new THREE.Matrix4().copy(this.frame.matrixWorld).invert();
    this.smokeOwed += dt * 190;
    const e = this.ravi.ember.clone().applyMatrix4(inv);
    while (this.smokeOwed >= 1) {
      this.smokeOwed--;
      this.smoke.add(e.x + (r() - 0.5) * 0.008, e.y + 0.004, e.z + (r() - 0.5) * 0.008, (r() - 0.5) * 0.1, 0.22 + r() * 0.12, 0.35, 0.014 + r() * 0.012, 0.085, 1.0 + r() * 0.7);
    }
    if (blow > 0.05) {
      const m = this.ravi.mouth.clone().applyMatrix4(inv);
      for (let i = 0; i < 3; i++)
        this.smoke.add(m.x + (r() - 0.5) * 0.015, m.y - 0.004, m.z - 0.03, (r() - 0.5) * 0.35, 0.18 + (r() - 0.5) * 0.3, -2.3 * blow - r() * 0.7, 0.022 + r() * 0.02, 0.085 * blow, 1.1 + r() * 0.8);
    }
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (this.warm <= SHOTS.length) this.post.look.fade = 1;
    else if (!this.started) this.post.look.fade = 0;
    if (this.t > DARK + 0.2 && this.started) {
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      return;
    }
    this.post.render(renderer, this.scene, this.sea.sun, this.t);
  }

  /** Dev builds: hold it at a moment, for looking at. */
  hold(t: number): void {
    this.started = true;
    this.warm = SHOTS.length + 1;
    this.t = t;
    this.stage(1 / 60);
    this.titles(0);
  }
}
