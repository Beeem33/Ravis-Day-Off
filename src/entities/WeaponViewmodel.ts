import * as THREE from 'three';
import { BarrelHeat } from '../fx/BarrelHeat';
import { withGlock } from './GunModels';
import type { FPSPlayer } from './FPSPlayer';
import { FirstPersonArms, grip, mixGrip, reframe, type Grip, type HandShape } from './RaviVisual';
import { gripAlong, gripKey } from './HandTrack';

/**
 * How Ravi's hands sit on the two box anchors below (each in the box's own
 * frame). They're fitted to the Glock's own skin, not placed by eye: every
 * joint closed till the pad of the finger is resting on the metal, the web of
 * the hand up against the backstrap, the finger's tip through the guard to the
 * trigger, the thumb along the frame. (It's a big pistol for his hands: the
 * fingers get round to the front strap and no further. The old hold had them
 * all the way round because the palm was a centimetre and a half inside it.)
 */
const HOLD_R: HandShape = { fingers: [[1, 0, 2], [1, 54, 33], [-9, 60, 28], [-2, 12, 14]], thumb: [0.74, -0.44, -0.52], spread: -1.2, splay: [0, -11, -4, 5] };
export const GRIP_R = grip([0.0323, 0.0354, 0.0995], [0.0447, -0.1357, -0.9897], [-0.9964, -0.0769, -0.0344], [0.16, -0.22, 0.34], HOLD_R);
/**
 * The shooting hand aimed one-handed: the same hold on the grip, but the
 * forearm running straight back to his right shoulder along the arm, the
 * elbow all but locked.
 */
const GRIP_R_AIM: Grip = { ...GRIP_R, toward: new THREE.Vector3(0.34, -0.3, 0.9).normalize() };
/** The shooting hand open, reaching for the pistol on the desk: same wrist, fingers out. */
const GRIP_R_OPEN: Grip = { ...GRIP_R, shape: { fingers: [[2, 8, 6], [4, 9, 6], [6, 10, 8], [8, 12, 9]], thumb: [-0.25, -0.35, 0], spread: 7 } };
/** The support hand: round the front of the other one's fingers, its thumb forward along the frame under the trigger guard. */
const GRIP_L = grip([-0.0547, -0.0145, 0.067], [0.3464, 0.0354, -0.9374], [0.9135, 0.2147, 0.3456], [-0.2, -0.2, 0.26], {
  fingers: [[68, 97, 52], [75, 99, 54], [76, 102, 55], [78, 83, 46]],
  thumb: [-0.05, 0.32, -0.35],
  spread: 2.9,
  splay: [2, 1, 1, -3]
});
/**
 * The fresh magazine in his left hand, in the magazine's own frame: the foot
 * of it in his palm, his fingers up the front of it and his thumb up the side.
 * Then the same with the hand laid open, to clear the other hand's fingers as
 * it goes up the grip, and the last of the way home on the flat of his palm.
 */
const GRIP_MAG = grip([0.0067, -0.1249, 0.1364], [-0.2191, -0.151, -0.9639], [-0.1009, 0.9862, -0.1316], [0.94, -0.33, -0.06], {
  fingers: [[96, 1, 0], [79, 3, 1], [72, 5, 0], [62, 3, 4]],
  thumb: [0.27, 0.9, -0.67],
  spread: 2.3,
  splay: [32, 11, 14, 22]
});
const GRIP_MAG_PUSH = grip([0.0101, -0.1258, 0.1314], [-0.2704, -0.1469, -0.9515], [-0.1328, 0.9845, -0.1143], [0.94, -0.33, -0.06], {
  fingers: [[35, 20, 11], [31, 36, 18], [25, 40, 19], [28, 10, 6]],
  thumb: [0, 0.15, 0.1],
  spread: -2.4,
  splay: [-2, -2, -1, 4]
});
/**
 * The support hand racking the slide, in the gun's own frame with the slide
 * home: over the top from the left, palm on the back of the slide, the four
 * fingers down its right side across the rear serrations, the thumb hooked
 * behind it. It rides the slide back and forward as it is hauled. The
 * forearm runs in at 45° to the back of the hand, not square to it, so the
 * wrist is cocked over the slide rather than folded down onto it.
 */
const GRIP_RACK = grip([-0.0704, 0.0928, 0.0764], [0.983, 0.0956, -0.1569], [0.1474, -0.9202, 0.3626], [-0.907, -0.309, 0.286], {
  fingers: [[87, 0, 0], [80, 9, 0], [67, 16, 0], [52, 11, 4]],
  thumb: [0.19, 0.52, 0.2],
  spread: 0.6,
  splay: [10, 7, 15, 23]
});
/** On its way between the bottom of the grip and the top of the slide: out round the left of the pistol, open (never through it). */
const GRIP_ROUND = grip([-0.158, 0.0, 0.1], [0.4, 0.3, -0.86], [0.85, -0.25, 0.4], [-0.5, -0.75, 0.4], {
  fingers: [[20, 25, 12], [22, 27, 13], [25, 30, 14], [28, 32, 15]],
  thumb: [0, 0.15, 0.1],
  spread: 3
});
/** A hand laid open, coming on to something or just off it. */
const OPEN: HandShape = { fingers: [[20, 22, 12], [22, 24, 13], [24, 26, 14], [27, 28, 15]], thumb: [0, 0.15, 0.1], spread: 3 };
/** 'magTouch': the fresh magazine going up into the well. 'slideBack': the slide starting to move. */
export type PistolReloadEvent = 'magOut' | 'magDrop' | 'magTouch' | 'magIn' | 'slideBack' | 'rack' | 'done';
/** Which way his left elbow hangs (camera space). */
const ELBOW = new THREE.Vector3(-0.55, -1, 0.15);

/**
 * WeaponViewmodel — Ravi's sidearm, a modelled Glock 17 (models/glock.glb)
 * parented to the camera. Procedural idle sway (mouse-driven), movement bob synced to
 * the player's stride, spring recoil, and a muzzle flash light + sprite.
 */
export class WeaponViewmodel {
  readonly root = new THREE.Group();
  private gun = new THREE.Group();
  private model = new THREE.Group();
  private slide = new THREE.Group();
  private muzzle = new THREE.Object3D();
  /** Smoke off the muzzle after a few quick rounds (a pistol: no shimmer to it). */
  readonly heat = new BarrelHeat(50);
  private readonly muzzleAt = new THREE.Vector3();
  private flashSprite: THREE.Sprite;
  private flashLight: THREE.PointLight;
  private flashCam: THREE.Camera;

  private swayX = 0;
  private swayY = 0;
  private recoil = 0; // 1 right after a shot, springs back to 0
  private slideKick = 0;
  private flashTimer = 0;

  private basePos = new THREE.Vector3(0.23, -0.21, -0.42);
  /**
   * Aim-down-sights pose: one arm, out at its full length, the gun dead
   * centre so the rear sight and the front post line up on the crosshair
   * (the sight plane is +0.073 up the gun, so −0.073 puts it on the eye
   * line at any distance out). The arm comes in to it from his right
   * shoulder, not out of his chest.
   */
  private aimPos = new THREE.Vector3(0, -0.073, -0.47);
  /** Where the left hand goes when he lets go to shoot one-handed: down and out of frame. */
  private static readonly HAND_AWAY = new THREE.Vector3(-0.3, -0.4, 0.12);
  private gripHand!: THREE.Mesh;
  /** Sprint pose: gun dropped and canted diagonally across the body. */
  private sprintPos = new THREE.Vector3(0.1, -0.27, -0.36);
  private sprintRot = new THREE.Euler(-0.45, 0.75, 0.55); // muzzle down, swung left, canted IN toward the body

  /** 0..1 — how far into aim-down-sights we are (for FOV zoom + spread). */
  aimBlend = 0;
  /** How far up into the sights "aiming" goes (a scripted snap shot stops short, to keep the target clear of the gun). */
  aimLimit = 1;
  /**
   * 1 = stowed out of frame, 0 = fully in hand. The intro starts at 1 and
   * eases to 0 as Ravi lifts the gun out of his desk drawer.
   */
  stow = 0;
  /**
   * 1 = out where it was lying on the desk, 0 = normal hold. The intro
   * blends this down as Ravi closes his shooting hand round it and lifts.
   */
  reach = 0;
  /**
   * The pistol lying on the desk, as a world pose of the gun's own frame:
   * when set, `reach` blends the gun onto exactly where that one lies.
   */
  reachWorld: THREE.Matrix4 | null = null;
  /** Reaching in from out of frame, low and right, instead of from the hold. */
  reachFromLow = false;
  /** 0 = the shooting hand open, 1 = closed round the grip. */
  handClose = 1;
  /** The gun itself not drawn: his hand going for the real one on the desk. */
  gunHidden = false;
  private wasHidden = false;
  private sprintBlend = 0;

  // ---- Reload (John Wick style: flick the empty mag out left, slam a new one in)
  private supportHand!: THREE.Mesh;
  private magazine = new THREE.Group();
  private handHome = new THREE.Vector3(-0.015, -0.075, 0.014);
  reloading = false;
  private reloadT = 0;
  private reloadFired = new Set<string>();
  static readonly RELOAD_TIME = 1.63;
  private slidePull = 0; // 0..1 while the left hand racks the slide
  /** Ravi's own arms, laid onto the box hands each frame. */
  private arms: FirstPersonArms;
  private static _m = new THREE.Matrix4();
  private static _q = new THREE.Quaternion();
  private static readonly _one = new THREE.Vector3(1, 1, 1);
  /** Hook for the scene: every beat of the reload as it comes. */
  onReloadEvent: ((e: PistolReloadEvent) => void) | null = null;
  /**
   * His right shoulder, in camera space, while it isn't where it usually is:
   * a cutscene reaching low and far (a pistol on the floor) drops it so the
   * upper arm runs out of the bottom of the frame rather than across it.
   */
  shoulderR: THREE.Vector3 | null = null;
  /** True while the emote borrows the left hand — hides the support hand. */
  hideSupportHand = false;

  /**
   * World-space pose of the magazine right now plus the direction it's
   * flying (gun-local −Y), so the scene can spawn a physical copy that
   * lands in the level when the viewmodel's mag is hidden.
   */
  ejectedMagPose(): { position: THREE.Vector3; quaternion: THREE.Quaternion; direction: THREE.Vector3 } {
    this.magazine.updateWorldMatrix(true, false);
    const position = this.magazine.getWorldPosition(new THREE.Vector3());
    const quaternion = this.magazine.getWorldQuaternion(new THREE.Quaternion());
    const gunQ = this.gun.getWorldQuaternion(new THREE.Quaternion());
    const direction = new THREE.Vector3(0, -1, 0).applyQuaternion(gunQ).normalize();
    return { position, quaternion, direction };
  }

  /** Begin the reload animation. Returns false if one is already running. */
  startReload(): boolean {
    if (this.reloading) return false;
    this.reloading = true;
    this.reloadT = 0;
    this.reloadFired.clear();
    return true;
  }

  private reloadEvent(name: PistolReloadEvent): void {
    if (this.reloadFired.has(name)) return;
    this.reloadFired.add(name);
    this.onReloadEvent?.(name);
  }

  /**
   * Drives the reload. The gun is brought up close to the face so both arms
   * are in shot, then:
   *   1. rolls LEFT so the mag well faces right — the empty mag is shot out
   *   2. flips 180° so the well faces the left hand
   *   3. left hand brings a fresh mag up from the bottom-left and seats it
   *   4. gun rolls upright, left hand racks the slide, back to the ready
   * Returns [rotX, rotY, rotZ, posX, posY, posZ] offsets for the gun root.
   */
  private updateReload(dt: number): [number, number, number, number, number, number] {
    if (!this.reloading) {
      this.magazine.position.set(0, 0, 0);
      this.magazine.rotation.set(0, 0, 0);
      this.magazine.visible = !this.gunHidden; // (not while the gun itself is hidden: the hand going for a real one)
      this.supportHand.position.copy(this.handHome);
      this.supportHand.rotation.set(0, 0, 0.4);
      this.slidePull = 0;
      return [0, 0, 0, 0, 0, 0];
    }
    this.reloadT += dt;
    const t = this.reloadT;
    const ease = (x: number) => x * x * (3 - 2 * x);
    const c01 = (x: number) => Math.min(1, Math.max(0, x));
    const T = WeaponViewmodel.RELOAD_TIME;

    // Bring the gun in close and centred for the whole reload (arms in shot)
    const inBlend = ease(c01(t / 0.2)) * (1 - ease(c01((t - (T - 0.25)) / 0.25)));
    const posX = (-0.14 + 0.0) * inBlend; // slide it toward screen centre
    const posY = 0.06 * inBlend; // raise it
    const posZ = 0.1 * inBlend; // pull it nearer the camera
    let rotX = 0.15 * inBlend;
    let rotY = 0.25 * inBlend;

    // Roll schedule: 0 → +1.45 (well faces right) → −1.69 (flipped the DOWNWARD
    // way, well faces left) → 0. Same end orientations as before; the 180° now
    // swings the gun and forearm down through the bottom instead of up.
    const flipped = 1.45 - Math.PI;
    let roll: number;
    if (t < 0.22) roll = 1.45 * ease(c01(t / 0.22));
    else if (t < 0.38) roll = 1.45;
    else if (t < 0.66) roll = 1.45 - Math.PI * ease(c01((t - 0.38) / 0.28));
    else if (t < 1.0) roll = flipped;
    else if (t < 1.18) roll = flipped * (1 - ease(c01((t - 1.0) / 0.18)));
    else roll = 0;
    const rotZ = roll;

    const offscreen = new THREE.Vector3(-0.32, -0.42, 0.1); // where the left hand goes to fetch a mag

    if (t < 0.22) {
      // Well swinging to the right; left hand already letting go
      this.supportHand.position.lerpVectors(this.handHome, offscreen, ease(c01(t / 0.22)));
    } else if (t < 0.38) {
      // Mag shot out the well (gun-local -y, which now points screen-right)
      const k = c01((t - 0.22) / 0.16);
      this.reloadEvent('magOut');
      const fly = k * k * 1.6 + k * 0.3;
      this.magazine.position.set(0, -fly, 0.02 * k);
      this.magazine.rotation.set(2.5 * k, 0, 0.6 * k);
      if (k > 0.75) {
        if (this.magazine.visible) this.reloadEvent('magDrop'); // hand the mag over to the world
        this.magazine.visible = false;
      }
      this.supportHand.position.copy(offscreen);
    } else if (t < 0.66) {
      // Flipping the gun over; hand is off-screen grabbing the fresh mag
      this.magazine.visible = false;
      this.supportHand.position.copy(offscreen);
    } else if (t < 1.0) {
      // Fresh mag rides in along the well (gun-local -y, now screen-left)
      const k = ease(c01((t - 0.66) / 0.34));
      this.magazine.visible = true;
      this.magazine.position.set(0, -0.34 * (1 - k), 0.04 * (1 - k));
      this.magazine.rotation.set(0.5 * (1 - k), 0, 0);
      // Hand cups the baseplate the whole way in
      this.supportHand.position.copy(this.magazine.position).add(new THREE.Vector3(-0.005, -0.14, 0.085));
      this.supportHand.rotation.set(0, 0, 0.2);
      if (t > 0.845) this.reloadEvent('magTouch');
      if (k > 0.98) this.reloadEvent('magIn');
    } else if (t < 1.18) {
      // Seated: roll upright, slap the baseplate, gun jolts
      const k = ease(c01((t - 1.0) / 0.18));
      this.magazine.position.set(0, 0, 0);
      this.magazine.rotation.set(0, 0, 0);
      this.supportHand.position.lerpVectors(
        new THREE.Vector3(-0.005, -0.14, 0.085),
        new THREE.Vector3(-0.02, 0.08, 0.03), // heading for the slide
        k
      );
      rotX += -0.12 * Math.sin(k * Math.PI);
    } else if (t < 1.43) {
      // Rack: left hand grips the slide, hauls it back, lets it snap forward
      const k = c01((t - 1.18) / 0.25);
      const pull = k < 0.5 ? ease(k / 0.5) : 1 - ease((k - 0.5) / 0.5) ** 0.35; // slow pull, fast release
      this.slidePull = pull;
      this.supportHand.position.set(-0.02, 0.085, 0.0 + pull * 0.06);
      this.supportHand.rotation.set(0, 0, 0);
      if (t > 1.21) this.reloadEvent('slideBack');
      if (k > 0.55) this.reloadEvent('rack');
    } else {
      // Hand back to the support grip, done
      const k = ease(c01((t - 1.43) / 0.18));
      this.slidePull = 0;
      this.supportHand.position.lerpVectors(new THREE.Vector3(-0.02, 0.085, 0.0), this.handHome, k);
      this.supportHand.rotation.set(0, 0, 0.4 * k);
      if (t >= T) {
        this.reloading = false;
        this.reloadEvent('done');
      }
    }
    return [rotX, rotY, rotZ, posX, posY, posZ];
  }

  /**
   * The support hand's grip this frame, in its box's frame: round the shooting
   * hand, except from when it comes back into sight with the fresh magazine.
   * Then it's holding the magazine wherever that goes, opens as it goes home,
   * goes out round the gun and over onto the slide, holds that all the way
   * back and forward, and comes off round the side again.
   */
  private leftGrip(): Grip {
    const t = this.reloadT;
    if (!this.reloading || t < 0.66) return GRIP_L;
    const c01 = (x: number) => Math.min(1, Math.max(0, x));
    const arm = (g: Grip): Grip => ({ ...g, toward: this.arms.ready ? this.arms.forearm('l', this.gun, g.wrist, ELBOW) : g.toward });
    this.magazine.updateMatrix();
    const mag = (open: number): Grip => arm(reframe(open <= 0 ? GRIP_MAG : open >= 1 ? GRIP_MAG_PUSH : mixGrip(GRIP_MAG, GRIP_MAG_PUSH, open), this.magazine.matrix));
    const off = (g0: Grip, x: number, y: number, z: number, shape = OPEN): Grip => ({ ...g0, wrist: g0.wrist.clone().add(new THREE.Vector3(x, y, z)), shape });
    // (over the slide with nothing in it, his elbow's dropped again: his arm stays down out of the view)
    const low = (g0: Grip, k: number): Grip => ({ ...g0, toward: g0.toward.clone().lerp(arm(g0).toward, k).normalize() });
    let g: Grip;
    if (t < 1.0) {
      // (open by the time his fingers would be at the other hand's)
      const k = c01((this.magazine.position.y + 0.125) / 0.065);
      g = mag(k * k * (3 - 2 * k));
    } else if (t < 1.18) {
      // Off the foot of it, out round the side, and down onto the slide from above
      const home = mag(1);
      g = gripAlong([gripKey(1.0, home), gripKey(1.035, arm(off(home, -0.045, -0.035, 0.005))), gripKey(1.075, arm(GRIP_ROUND)), gripKey(1.112, low(off(GRIP_RACK, -0.1, 0.05, 0.004), 1)), gripKey(1.145, low(off(GRIP_RACK, -0.008, 0.034, 0.004), 0.6)), gripKey(1.18, GRIP_RACK)], t);
    }
    else if (t < 1.43) g = { ...GRIP_RACK, wrist: GRIP_RACK.wrist.clone().setZ(GRIP_RACK.wrist.z + this.slide.position.z) };
    else {
      const home = reframe(GRIP_L, WeaponViewmodel._m.compose(this.handHome, WeaponViewmodel._q.setFromEuler(new THREE.Euler(0, 0, 0.4)), WeaponViewmodel._one));
      // (his fingers lift off the far side of it before his hand goes anywhere)
      g = gripAlong([gripKey(1.43, GRIP_RACK), gripKey(1.455, low(off(GRIP_RACK, 0.004, 0.022, 0.01), 0.3)), gripKey(1.495, low(off(GRIP_RACK, -0.115, 0.045, 0.014), 1)), gripKey(1.54, arm(GRIP_ROUND)), gripKey(1.58, off(home, -0.045, -0.012, -0.012)), gripKey(1.615, home)], t);
    }
    // Out of the gun's frame into the box's
    this.supportHand.updateMatrix();
    return reframe(g, WeaponViewmodel._m.copy(this.supportHand.matrix).invert());
  }

  /**
   * A copy of the pistol itself, no hands, in the frame of this viewmodel's
   * root: for the real gun lying somewhere before he picks it up, so the one
   * on the desk (or the floor) is the one that ends up in his hand. Null
   * until the model has loaded.
   */
  propCopy(): THREE.Group | null {
    let meshes = 0;
    this.model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes++;
    });
    if (!meshes) return null;
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.copy(this.gun.position);
    inner.quaternion.copy(this.gun.quaternion);
    g.add(inner);
    for (const part of [this.model, this.slide, this.magazine]) {
      const c = part.clone(true);
      c.traverse((o) => {
        o.visible = true;
        o.frustumCulled = true;
      });
      inner.add(c);
    }
    return g;
  }

  constructor(camera: THREE.PerspectiveCamera) {
    camera.add(this.root);
    this.root.position.copy(this.basePos);
    this.root.add(this.gun);

    // The modelled pistol: +X muzzle, +Y up, +Z the shooter's right, in metres.
    // Turning it 90° about Y puts the muzzle down gun-local −Z and the ejection
    // port on +X, which is where the primitive version had them. It is built at
    // viewmodel scale already, so it needs no scale or offset: the muzzle lands
    // on z = −0.150 and the sight plane on y = +0.073, which is what aimPos
    // lines up with the crosshair.
    this.model.rotation.y = Math.PI / 2;
    this.gun.add(this.model);
    // The two parts that move on their own. The glb's meshes get attached into
    // these once it loads, so recoil and the reload drive them exactly as they
    // drove the primitive slide and magazine.
    this.gun.add(this.slide);
    this.gun.add(this.magazine);
    // Hands (simple mitts so it doesn't look like a floating gun)
    const skin = new THREE.MeshStandardMaterial({ color: 0x8a5c3b, roughness: 0.85 });
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.07), skin);
    hand.position.set(0, -0.055, 0.058);
    hand.rotation.x = 0.22;
    this.gun.add(hand);
    this.gripHand = hand;
    this.supportHand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.06), skin);
    this.supportHand.position.copy(this.handHome);
    this.supportHand.rotation.z = 0.4;
    this.gun.add(this.supportHand);

    // Forearms so the arms read on screen (rolled-up shirt sleeves at the cuff)
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x4d6f9c, roughness: 0.9 });
    const mkForearm = (parent: THREE.Object3D, toward: THREE.Vector3) => {
      const len = toward.length();
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, len), skin);
      arm.position.copy(toward).multiplyScalar(0.5);
      arm.lookAt(toward.clone().multiplyScalar(2));
      parent.add(arm);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), sleeve);
      cuff.position.copy(toward).multiplyScalar(0.72);
      cuff.lookAt(toward.clone().multiplyScalar(2));
      parent.add(cuff);
    };
    // Right forearm runs from the grip hand back toward the right shoulder
    mkForearm(hand, new THREE.Vector3(0.16, -0.22, 0.34));
    // Left forearm hangs off the support hand toward the lower-left
    mkForearm(this.supportHand, new THREE.Vector3(-0.2, -0.2, 0.26));

    // Ravi's real arms ride the two box hands, which stay as the anchors the
    // recoil and reload animate; the boxes stop drawing once his model is in
    this.arms = new FirstPersonArms(this.root, camera).set('r', hand, GRIP_R).set('l', this.supportHand, GRIP_L);
    this.arms.replaces(skin, sleeve);

    // Muzzle anchor at barrel tip
    this.muzzle.position.set(0, 0.045, -0.16);
    this.gun.add(this.muzzle);
    this.heat.attach(this.gun, 0, 0.045, -0.05, -0.16, 0.02, { perShot: 0.11, haze: false, smoke: 0.8 });

    // Muzzle flash sprite + light
    const flashTex = WeaponViewmodel.makeFlashTexture();
    this.flashSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    );
    this.flashSprite.scale.setScalar(0.16);
    this.flashSprite.visible = false;
    this.muzzle.add(this.flashSprite);
    this.flashLight = new THREE.PointLight(0xffb45e, 0, 4.5, 2.0);
    // Stays in the scene for good: switching a light off changes the
    // scene's visible light count, which recompiles every material in it.
    // On the camera, not the gun, so stowing the gun (which hides it) does
    // not take the light with it; it is moved to the muzzle while it flashes.
    camera.add(this.flashLight);
    this.flashCam = camera;

    withGlock((glb) => {
      const scene = glb;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = false;
          m.receiveShadow = false;
          m.frustumCulled = false; // it sits inside the near plane's neighbourhood
        }
      });
      this.model.add(scene);
      // attach() keeps world position, so park the two moving groups at rest
      // first — otherwise a reload mid-load would bake its offset into them.
      this.slide.position.set(0, 0, 0);
      this.magazine.position.set(0, 0, 0);
      this.magazine.rotation.set(0, 0, 0);
      this.model.updateWorldMatrix(true, true);
      const slidePart = scene.getObjectByName('Slide');
      if (slidePart) this.slide.attach(slidePart);
      const magPart = scene.getObjectByName('Magazine');
      if (magPart) this.magazine.attach(magPart);
    });
  }

  private static makeFlashTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 1, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,250,220,1)');
    grad.addColorStop(0.3, 'rgba(255,190,90,0.85)');
    grad.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    // star spikes
    g.strokeStyle = 'rgba(255,230,160,0.9)';
    g.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI + Math.random() * 0.3;
      g.beginPath();
      g.moveTo(32 - Math.cos(a) * 30, 32 - Math.sin(a) * 30);
      g.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** World-space muzzle position (for tracers). */
  muzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.muzzle.getWorldPosition(out);
  }

  fire(): void {
    this.recoil = 1;
    this.heat.shot(0);
    this.slideKick = 1;
    this.flashTimer = 0.045;
    this.flashSprite.visible = true;
    this.flashSprite.material.rotation = Math.random() * Math.PI * 2;
    this.flashLight.intensity = 3.5;
    this.root.updateMatrixWorld(true);
    this.flashCam.worldToLocal(this.muzzle.getWorldPosition(this.flashLight.position));
  }

  update(dt: number, player: FPSPlayer, mouseDX: number, mouseDY: number, aiming: boolean): void {
    // Its barrel's heat and smoke, off where the muzzle is
    const out = this.root.visible && this.stow < 0.5;
    this.heat.update(dt, out ? [this.muzzleWorld(this.muzzleAt)] : [], out);
    // Left hand off the gun while the emote has it (forearm rides along as a child)
    this.supportHand.visible = !this.hideSupportHand;

    // ---- Pose blends: ADS snaps in fast, sprint pose is a touch lazier
    const sprinting = player.sprinting && player.currentSpeed > 4.5;
    const [rlX, rlY, rlZ, rlPosX, rlPosY, rlPosZ] = this.updateReload(dt);
    this.aimBlend += ((aiming && !sprinting && !this.reloading ? this.aimLimit : 0) - this.aimBlend) * Math.min(1, dt * 12);
    this.sprintBlend += ((sprinting ? 1 : 0) - this.sprintBlend) * Math.min(1, dt * 8);
    const a = this.aimBlend;
    const sp = this.sprintBlend;
    // Aimed one-handed: the left hand lets go and drops away, the right arm straightens
    if (!this.reloading) this.supportHand.position.lerpVectors(this.handHome, WeaponViewmodel.HAND_AWAY, a * a * (3 - 2 * a));
    if (a > 0.8) this.supportHand.visible = false;

    // ---- Sway follows inverse mouse motion, spring back (tighter when aiming)
    const swayScale = 1 - 0.75 * a;
    this.swayX += (-mouseDX * 0.00009 * swayScale - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (mouseDY * 0.00009 * swayScale - this.swayY) * Math.min(1, dt * 10);

    // ---- Movement bob (synced with the player's stride)
    const { phase, amount } = player.bob;
    const bobScale = (1 - 0.7 * a) * (1 + 1.6 * sp); // calmer aimed, heavier at a sprint
    const bobX = Math.sin(phase) * 0.012 * amount * bobScale;
    const bobY = -Math.abs(Math.sin(phase)) * 0.012 * amount * bobScale - (player.crouching ? 0.02 : 0) * (1 - a);
    // Sprint: the gun pumps diagonally with the arms
    const sprintSwayX = Math.sin(phase) * 0.035 * sp;
    const sprintSwayY = Math.sin(phase * 2) * 0.018 * sp;
    const sprintRoll = -Math.sin(phase) * 0.08 * sp;

    // ---- Recoil spring
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.slideKick = Math.max(0, this.slideKick - dt * 14);
    const r = this.recoil * this.recoil * (1 - 0.4 * a);

    // Base pose = hip → ADS → sprint blend
    const px = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.basePos.x, this.aimPos.x, a), this.sprintPos.x, sp);
    const py = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.basePos.y, this.aimPos.y, a), this.sprintPos.y, sp);
    const pz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.basePos.z, this.aimPos.z, a), this.sprintPos.z, sp);

    this.root.position.set(
      px + this.swayX + bobX + sprintSwayX + rlPosX,
      py + this.swayY + bobY + sprintSwayY + r * 0.028 + rlPosY,
      pz + r * 0.06 + rlPosZ
    );
    // (the kick: back into the hand and the muzzle flipping up)
    this.root.rotation.set(
      r * 0.26 + this.swayY * 3 + this.sprintRot.x * sp + rlX,
      this.swayX * 3 + this.sprintRot.y * sp + rlY,
      this.swayX * 1.5 + this.sprintRot.z * sp + sprintRoll + rlZ
    );
    this.slide.position.z = this.slideKick * 0.045 + this.slidePull * 0.06;

    // ---- Taking it off the desk. The hand sweeps in from the right edge of
    // frame, low and across the desktop, and the gun comes up out of the
    // sweep. Holding it out at arm's length instead just looked like the
    // pistol drifting in on its own.
    if (this.reachWorld && (this.reach > 0.0001 || this.reachFromLow)) {
      const r = this.reach;
      if (this.reachFromLow) {
        // Out of frame, low on the right: where the hand comes in from
        this.root.position.set(0.5, -0.78, -0.12);
        this.root.rotation.set(-0.9, 0.5, 0.6);
      }
      const cam = this.flashCam;
      cam.updateMatrixWorld();
      const m = WeaponViewmodel._m.copy(cam.matrixWorld).invert().multiply(this.reachWorld);
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      m.decompose(p, WeaponViewmodel._q, s);
      this.root.position.lerp(p, r);
      this.root.quaternion.slerp(WeaponViewmodel._q, r);
    } else if (this.reach > 0.0001) {
      const r = this.reach;
      this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, 0.62, r); // off to the right
      this.root.position.y = THREE.MathUtils.lerp(this.root.position.y, -0.52, r); // down at desk height
      this.root.position.z = THREE.MathUtils.lerp(this.root.position.z, -0.52, r);
      this.root.rotation.x = THREE.MathUtils.lerp(this.root.rotation.x, -0.95, r); // muzzle towards the desk
      this.root.rotation.y = THREE.MathUtils.lerp(this.root.rotation.y, 0.95, r); // swung across
      this.root.rotation.z = THREE.MathUtils.lerp(this.root.rotation.z, 0.55, r); // still on its side
    }

    // ---- Draw / stow: swing the whole gun down out of frame
    if (this.stow > 0.0001) {
      const s = this.stow;
      this.root.position.y -= s * 0.5;
      this.root.position.z += s * 0.14;
      this.root.rotation.x -= s * 1.1;
    }
    this.root.visible = this.stow < 0.995;
    if (this.gunHidden !== this.wasHidden) {
      this.wasHidden = this.gunHidden;
      this.model.visible = this.slide.visible = this.magazine.visible = !this.gunHidden;
    }
    this.arms.set(
      'r',
      this.gripHand,
      a > 0.001 ? mixGrip(GRIP_R, GRIP_R_AIM, a) : this.handClose < 0.999 ? mixGrip(GRIP_R_OPEN, GRIP_R, Math.max(0, this.handClose)) : GRIP_R
    );
    this.arms.set('l', this.supportHand, this.leftGrip());
    this.arms.shoulder('r', this.shoulderR);
    this.arms.update();

    // ---- Muzzle flash decay
    if (this.flashTimer > 0) {
      this.root.updateMatrixWorld(true);
      this.flashCam.worldToLocal(this.muzzle.getWorldPosition(this.flashLight.position));
      this.flashTimer -= dt;
      this.flashLight.intensity *= 0.6;
      if (this.flashTimer <= 0) {
        this.flashSprite.visible = false;
        // The light stays in the scene for good — switching one off moves
        // the visible light count and recompiles every material. Zeroing
        // the intensity is what actually puts it out; without this line it
        // decayed for three frames and then sat at 0.76 forever.
        this.flashLight.intensity = 0;
      }
    }
  }
}
