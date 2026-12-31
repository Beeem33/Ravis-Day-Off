import * as THREE from 'three';
import { BarrelHeat } from '../fx/BarrelHeat';
import { withAK } from './AkModel';
import type { FPSPlayer } from './FPSPlayer';
import { FirstPersonArms, grip, mixShape, reframe, type Grip, type HandShape } from './RaviVisual';
import { along, clamp01, ease, gripAlong, gripKey, knock, type Key } from './HandTrack';

/**
 * RifleViewmodel — the AK-47, loaded from models/ak47.glb and parented to
 * the camera like the pistol and shotgun. Same sway / bob / recoil
 * treatment, full-auto with a cycling bolt, and a speed reload driven off
 * the model's own pivots:
 *
 *   1. the left hand drops off-frame and comes back up holding a fresh mag
 *   2. the fresh mag's spine knocks the release and flicks the empty mag
 *      out FORWARD (it becomes a real object in the level)
 *   3. the fresh mag hooks its front lug and rocks back into the well
 *   4. the left hand goes up to the charging handle, hauls it back and lets
 *      it fly
 *
 * The left hand's on one unbroken line through all of it (HandTrack): on the
 * magazine it goes where the magazine goes, on the handle where the handle
 * does, and his elbow's wherever his shoulder leaves it.
 *
 * The butt-cheek keychain on the receiver is a real pendulum: it is driven
 * by the world-space acceleration of its hinge, so it swings with head bob,
 * mouse flicks, recoil, jumps and reloads and settles when Ravi stands still.
 */
/** 'hook': the fresh magazine's front lug finding the well. 'rock': it starting up to the latch. */
export type RifleReloadEvent = 'grab' | 'strike' | 'magOut' | 'magDrop' | 'hook' | 'rock' | 'magIn' | 'rackBack' | 'rack' | 'done';

const SCALE = 0.72;
/** glb metres → gun-local metres. The glb points its muzzle down +X; the viewmodel convention is −Z. */
const gl = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(z * SCALE, y * SCALE, -x * SCALE);

/**
 * Ravi's hands on the two box anchors (each in the box's own frame): the
 * right round the pistol grip with the trigger finger in the guard, the left
 * under the handguard, fingers up its right side and thumb along its left.
 * All of these are fitted to the rifle's own skin: each joint closed till the
 * finger rests on it, nothing in it.
 */
const GRIP_R = grip([0.0431, -0.009, 0.0753], [-0.1029, 0.0628, -0.9927], [-0.9924, -0.0412, -0.1157], [0.15, -0.2, 0.3], {
  fingers: [[-7, 39, 19], [61, 65, 32], [69, 53, 27], [73, 48, 25]],
  thumb: [0.04, 0.51, 0.1],
  spread: 8.5,
  // (the trigger sits low for the grip: the index angles down into the guard)
  splay: [-26, -14, -7, -14]
});
const GRIP_L = grip([-0.0435, 0.0006, 0.0224], [0.7714, -0.0798, -0.6313], [0.1464, 0.9877, 0.0541], [-0.18, -0.22, 0.3], {
  fingers: [[73, 56, 30], [67, 81, 68], [71, 97, 56], [86, 92, 50]],
  thumb: [-0.33, 0.1, 0.04],
  spread: 17.8,
  splay: [24, 15, 5, -2]
});
/**
 * The left hand through the reload. Round the fresh magazine, in the
 * magazine's own frame (glb units: X forward, Y up to the lug, Z right):
 * the palm along the left of it, all four fingers round the front edge and
 * back along the right side, the thumb round behind its spine. Then on the
 * charging handle, in gun-local metres: the hand flat along the gun's left
 * flank behind the knob, the first two fingers hooked round the front of it.
 */
const GRIP_MAG = grip([-0.0893, -0.1259, -0.0423], [0.9986, -0.0281, -0.0438], [0.0474, 0.1437, 0.9885], [-0.6, -0.6, -0.5], {
  fingers: [[71, 61, 33], [61, 75, 41], [51, 73, 50], [51, 58, 27]],
  thumb: [-0.72, 1.17, 0.24],
  spread: 3.3,
  splay: [3, 3, -4, 1]
});
/** The same, let go of: the fingers off it, the hand about to go. */
const GRIP_MAG_OPEN: HandShape = { fingers: [[22, 26, 14], [24, 28, 14], [27, 30, 15], [30, 33, 16]], thumb: [-0.75, 0.5, 0.15] };
/** Off a thing and going past the gun: nothing sticking into it. */
const HAND_FLAT: HandShape = { fingers: [[4, 10, 6], [5, 11, 6], [7, 13, 7], [9, 15, 8]], thumb: [-0.4, 0.25, 0.1] };
/** How far out from the receiver his hand goes as it hauls the handle back past the grip, m. */
const CLEAR = 0.009;
/** Swinging it at the other one: his fingers out straight along the side of it, past the magazine it's hitting. */
const GRIP_MAG_FLAT: HandShape = { fingers: [[6, 8, 4], [6, 8, 4], [8, 9, 5], [10, 10, 6]], thumb: [-0.72, 1.17, 0.24] };
const GRIP_RACK = grip([-0.0647, 0.0048, 0.084], [0.0306, 0.1597, -0.9867], [0.9928, 0.1098, 0.0485], [-0.5, -0.4, 0.75], {
  fingers: [[36, 90, 53], [38, 103, 52], [29, 95, 50], [22, 65, 39]],
  thumb: [0.22, 0.26, -0.19],
  spread: -6.5,
  splay: [3, 4, 6, 8]
});
/** Which way his elbow hangs (camera space): down, and out from his side. */
const ELBOW = new THREE.Vector3(-0.55, -1, 0.15);

/** The reload, second by second. */
const T_GRAB = 0.36; // his hand on the fresh magazine, down out of sight
const T_HIT = 0.7; // its spine on the release
const T_HOOK = 1.1; // its lug in the front of the well
const T_LATCH = 1.34; // rocked home
const T_LET = 1.44; // let go of
const T_HANDLE = 1.74; // got the charging handle
const T_BACK = 1.95; // hauled all the way back, and let go
const BOLT_REST = 0.03;
const BOLT_STROKE = 0.105;

export class RifleViewmodel {
  readonly root = new THREE.Group();
  private gun = new THREE.Group();
  /** The glTF scene, rotated so its +X muzzle points down gun-local −Z. */
  private model = new THREE.Group();
  private muzzle = new THREE.Object3D();
  private magCentre = new THREE.Object3D();
  private flashSprite: THREE.Sprite;
  private flashLight: THREE.PointLight;
  private flashCam: THREE.Camera;
  private magPivot: THREE.Object3D | null = null;
  private boltPivot: THREE.Object3D | null = null;
  private charmPivot: THREE.Object3D | null = null;
  /** The magazine release, on its pin: pushed forward by what hits it, and by a magazine going past it. */
  private releasePivot: THREE.Object3D | null = null;
  /** A second magazine, carried by the left hand during the reload. */
  private handMag: THREE.Group | null = null;
  private magTemplate: THREE.Group | null = null;
  loaded = false;

  private swayX = 0;
  private swayY = 0;
  private recoil = 0;
  private boltKick = 0;
  private flashTimer = 0;
  /** Scales every recoil-driven movement of the viewmodel (1 = the original). */
  private static readonly KICK = 0.8;

  private basePos = new THREE.Vector3(0.2, -0.235, -0.47);
  private baseRot = new THREE.Euler(0.02, -0.07, 0);
  /** Aim pose: rear sight notch under the crosshair. */
  private aimPos = new THREE.Vector3(0, -0.056, -0.3);
  private sprintPos = new THREE.Vector3(0.08, -0.3, -0.45);
  private sprintRot = new THREE.Euler(-0.4, 0.7, 0.5);

  aimBlend = 0;
  /** The air wavering round a hot barrel, and the smoke off it. */
  readonly heat = new BarrelHeat(50);
  private readonly muzzleAt = new THREE.Vector3();
  /** 1 = stowed out of frame, 0 = in hand (drives weapon switching). */
  stow = 1;
  private sprintBlend = 0;

  // ---- Hands
  private supportHand!: THREE.Mesh;
  private handHome = gl(0.255, -0.035, 0); // under the lower handguard
  /** Ravi's own arms, laid onto the box hands each frame. */
  private arms: FirstPersonArms;
  /** True while the emote borrows the left hand — hides the support hand. */
  hideSupportHand = false;
  /** Where the left hand is while the right holds the rifle alone (the steering wheel), or null for both hands on it. */
  private leftRest: { anchor: THREE.Object3D; grip: Grip; shoulder: THREE.Vector3 } | null = null;
  /** 0 two-handed .. 1 held out in the right hand alone. */
  private oneHand = 0;
  /** Held out one-handed: further from the eye, the muzzle canted in a touch. */
  private oneHandPos = new THREE.Vector3(0.19, -0.215, -0.52);
  private oneHandRot = new THREE.Euler(0.03, -0.035, -0.06);

  // ---- Reload
  reloading = false;
  private reloadT = 0;
  private reloadFired = new Set<string>();
  static readonly RELOAD_TIME = 2.35;
  onReloadEvent: ((e: RifleReloadEvent) => void) | null = null;
  // Per-reload imperfection, rolled in startReload(): cadence, hand tremor,
  // strike overshoot and mag tilt all drift so no two reloads land the same
  private rSpeed = 1;
  private rWob = 1;
  private rTilt = 0;
  private rP1 = 0;
  private rP2 = 0;
  /** The left hand's grip this frame of the reload, in the gun's own space. */
  private reloadGrip: Grip | null = null;
  /** Carries the left hand through it: the gun's own space, shown when the hand is. */
  private handFrame = new THREE.Object3D();
  /** The animated mag's measured world velocity, for a seamless physics handoff. */
  private magVel = new THREE.Vector3();
  private magSpin = 0;
  private magPrevWorld = new THREE.Vector3();
  private magTracked = false;

  // ---- Keychain pendulum (angles in the glb frame: X forward, Y up, Z right)
  private charm = { swing: 0, side: 0, vSwing: 0, vSide: 0, ready: false };
  private charmPrevPos = new THREE.Vector3();
  private charmPrevVel = new THREE.Vector3();
  private static readonly CHARM_LENGTH = 0.045;

  constructor(camera: THREE.PerspectiveCamera) {
    camera.add(this.root);
    this.root.position.copy(this.basePos);
    this.root.add(this.gun);
    this.model.rotation.y = Math.PI / 2;
    this.model.scale.setScalar(SCALE);
    this.gun.add(this.model);
    this.muzzle.position.copy(gl(0.58, 0.022, 0));
    this.gun.add(this.muzzle);
    const mz = this.muzzle.position;
    this.heat.attach(this.gun, mz.x, mz.y, gl(0.34, 0, 0).z, mz.z - 0.05, 0.024, { perShot: 0.036 });
    this.magCentre.position.copy(gl(0.1, -0.08, 0));
    this.gun.add(this.magCentre);

    // Hands + forearms, same treatment as the other guns so the arms read on screen
    const skin = new THREE.MeshStandardMaterial({ color: 0x8a5c3b, roughness: 0.85 });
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
    // Right hand around the wooden grip
    const gripHand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 0.06), skin);
    gripHand.position.copy(gl(-0.08, -0.05, 0));
    gripHand.rotation.x = 0.4;
    this.gun.add(gripHand);
    mkForearm(gripHand, new THREE.Vector3(0.15, -0.2, 0.3));
    // Left hand cupping the handguard
    this.supportHand = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.06, 0.075), skin);
    this.supportHand.position.copy(this.handHome);
    this.gun.add(this.supportHand);
    mkForearm(this.supportHand, new THREE.Vector3(-0.18, -0.22, 0.3));
    // Ravi's real arms ride the two box hands; the boxes stop drawing once his model is in
    this.arms = new FirstPersonArms(this.root, camera).set('r', gripHand, GRIP_R).set('l', this.supportHand, GRIP_L);
    this.arms.replaces(skin, sleeve);
    this.gun.add(this.handFrame);

    // Muzzle flash sprite + light
    const flashTex = RifleViewmodel.makeFlashTexture();
    this.flashSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    );
    this.flashSprite.scale.setScalar(0.2);
    this.flashSprite.visible = false;
    this.muzzle.add(this.flashSprite);
    // In the scene for good, at zero between shots: switching a light's
    // visibility moves the scene's light count, and that recompiles every
    // material in it — which it used to do on every single round.
    // On the camera, not the gun: stowing the gun for the drink, the kick or
    // a takedown hides it, and a light hidden with it took a five-second
    // recompile of the whole level the first time. Moved to the muzzle while
    // it flashes.
    this.flashLight = new THREE.PointLight(0xffb45e, 0, 5, 1.9);
    camera.add(this.flashLight);
    this.flashCam = camera;

    withAK((scene) => {
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = false;
          m.receiveShadow = false;
          m.frustumCulled = false; // it lives inside the near plane's neighbourhood
        }
      });
      this.model.add(scene);
      this.magPivot = scene.getObjectByName('MagPivot') ?? null;
      this.boltPivot = scene.getObjectByName('BoltPivot') ?? null;
      this.charmPivot = scene.getObjectByName('CharmPivot') ?? null;
      if (this.magPivot) {
        // A copy of the magazine for the left hand to carry in, and one to
        // stamp out physical dropped mags from
        this.magTemplate = new THREE.Group();
        for (const child of this.magPivot.children) this.magTemplate.add(child.clone(true));
        this.handMag = this.magTemplate.clone(true);
        this.handMag.scale.setScalar(SCALE);
        this.handMag.visible = false;
        this.gun.add(this.handMag);
      }
      const paddle = scene.getObjectByName('MagRelease');
      if (paddle?.parent) {
        const pin = (this.releasePivot = new THREE.Group());
        pin.position.set(0.058, -0.005, 0);
        paddle.parent.add(pin);
        paddle.position.sub(pin.position);
        pin.add(paddle);
      }
      this.loaded = true;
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

  /**
   * Where the magazine actually is, and how fast it is actually travelling,
   * at the instant the animation hands it to the level. Both are read off
   * the animated mag itself — spawning the physics copy anywhere else (the
   * well, say) teleports it backwards on the handoff frame.
   */
  ejectedMagPose(): {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    velocity: THREE.Vector3;
    angularVelocity: THREE.Vector3;
  } {
    this.root.updateWorldMatrix(true, true);
    const quaternion = this.magPivot
      ? this.magPivot.getWorldQuaternion(new THREE.Quaternion())
      : this.gun.getWorldQuaternion(new THREE.Quaternion());
    // The dropped prop's origin is its own centre of mass, so hand over the
    // centre of the animated mag rather than its lug
    const position = this.magPivot
      ? new THREE.Box3().setFromObject(this.magPivot).getCenter(new THREE.Vector3())
      : this.magCentre.getWorldPosition(new THREE.Vector3());
    // Carry the tumble over, about the axis the animation was spinning it,
    // plus a bit of wobble off that axis so it does not cartwheel flatly
    const angularVelocity = new THREE.Vector3(0, 0, 1)
      .applyQuaternion(quaternion)
      .multiplyScalar(-this.magSpin)
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          (Math.random() - 0.5) * 5,
          (Math.random() - 0.5) * 5
        )
      );
    return { position, quaternion, velocity: this.magVel.clone(), angularVelocity };
  }

  /** A fresh copy of the magazine mesh at world scale, for the dropped-mag prop. */
  makeDroppedMag(): THREE.Group | null {
    if (!this.magTemplate) return null;
    const g = new THREE.Group();
    const copy = this.magTemplate.clone(true);
    copy.scale.setScalar(SCALE);
    g.add(copy);
    // The template's origin is the mag's front lug. Shift it so the group's
    // origin sits on the body's centre — that is where the physics body and
    // its collision box are, and where the handoff pose is measured.
    const centre = new THREE.Box3().setFromObject(copy).getCenter(new THREE.Vector3());
    copy.position.sub(centre);
    return g;
  }

  /**
   * Fire it from the right hand alone, the left on `anchor` (the steering
   * wheel) by `grip` in that anchor's frame, the arm reaching from `shoulder`
   * (world); the left hand only comes off it to reload. Call each frame it
   * holds — the grip's forearm moves as the wheel turns. null: both hands on
   * the rifle again.
   */
  restLeftHand(anchor: THREE.Object3D | null, grip?: Grip, shoulder?: THREE.Vector3): void {
    this.leftRest = anchor && grip && shoulder ? { anchor, grip, shoulder } : null;
  }

  /** Begin the reload animation. Returns false if one is already running. */
  startReload(): boolean {
    if (this.reloading) return false;
    this.reloading = true;
    this.reloadT = 0;
    this.reloadFired.clear();
    // Roll this reload's imperfections
    this.rSpeed = 0.94 + Math.random() * 0.14;
    this.rWob = 0.6 + Math.random() * 0.9;
    this.rTilt = (Math.random() - 0.5) * 0.14;
    this.rP1 = Math.random() * Math.PI * 2;
    this.rP2 = Math.random() * Math.PI * 2;
    this.magVel.set(0, 0, 0);
    this.magSpin = 0;
    this.magTracked = false;
    return true;
  }

  private reloadEvent(name: RifleReloadEvent): void {
    if (this.reloadFired.has(name)) return;
    this.reloadFired.add(name);
    this.onReloadEvent?.(name);
  }

  fire(): void {
    this.recoil = 1;
    this.heat.shot(0);
    this.boltKick = 1;
    this.flashTimer = 0.04;
    this.flashSprite.visible = true;
    this.flashSprite.material.rotation = Math.random() * Math.PI * 2;
    this.flashLight.intensity = 4;
    this.flashCam.worldToLocal(this.muzzle.getWorldPosition(this.flashLight.position));
    // The keychain gets a jolt off every shot
    this.charm.vSwing += 6 + Math.random() * 3;
    this.charm.vSide += (Math.random() - 0.5) * 5;
  }

  /** Where the fresh magazine is while it's in his hand (its lug, and how it's turned), gun-local. */
  private magAlong(t: number): { p: THREE.Vector3; q: THREE.Quaternion } {
    // [lug x, y, z (glb metres), tilt (its foot forward), roll, yaw]
    const key = (at: number, x: number, y: number, z: number, tilt: number, roll: number, yaw: number, stop = false): Key => ({ t: at, v: [x, y, z, tilt, roll, yaw], stop });
    const w = this.rTilt;
    const v = along(
      [
        key(T_GRAB, -0.1, -0.7, -0.4, 0.9, -0.5, 0.5, true),
        key(0.56, -0.035, -0.15, -0.095, 0.62 + w, -0.12, 0.12),
        key(T_HIT, 0.022, -0.042, -0.02, 0.44 + w * 0.5, 0, 0),
        key(0.79, 0.105, -0.062, -0.03, 0.34, 0.06, 0),
        key(0.94, 0.135, -0.085, -0.04, 0.42, 0.05, 0.03),
        key(T_HOOK, 0.109, 0, 0, 0.5, 0, 0, true),
        key(T_LET + 1, 0.109, 0, 0, 0.5, 0, 0, true)
      ],
      t
    );
    // Rocked back about its lug: gently on to the catch, then through it
    const rock = clamp01((t - T_HOOK) / (T_LATCH - T_HOOK));
    v[3] *= 1 - rock * rock * (0.6 + 0.4 * rock);
    // (nobody's hands are servo motors: it's never quite still till it's in something)
    const free = ease((t - 0.45) / 0.15) * (1 - ease((t - 0.95) / 0.12)) * this.rWob;
    v[0] += Math.sin(t * 9.7 + this.rP1) * 0.0035 * free;
    v[1] += Math.sin(t * 8.1 + this.rP2) * 0.0035 * free;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(v[4], Math.PI / 2 + v[5], 0, 'YXZ'));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), v[3]));
    return { p: gl(v[0], v[1], v[2]), q };
  }

  /** How far back the bolt is, 0..1: hauled, then let fly, and the last of the spring in it. */
  private boltAt(t: number): number {
    if (t < T_BACK) return ease((t - T_HANDLE - 0.02) / (T_BACK - T_HANDLE - 0.02));
    const u = (t - T_BACK) / 0.055;
    if (u < 1) return 1 - u * u;
    return 0.05 * Math.abs(Math.sin((u - 1) * 2.2)) * Math.exp(-(u - 1) * 1.6);
  }

  /**
   * Drives the reload. Returns [rotX, rotY, rotZ, posX, posY, posZ] offsets
   * for the gun root; mutates the model's pivots and works out the left hand.
   */
  private updateReload(dt: number): [number, number, number, number, number, number] {
    const mag = this.magPivot;
    const bolt = this.boltPivot;
    this.supportHand.position.copy(this.handHome);
    this.supportHand.rotation.set(0, 0, 0);
    if (!this.reloading) {
      this.reloadGrip = null;
      if (this.handMag) this.handMag.visible = false;
      if (this.releasePivot) this.releasePivot.rotation.z = 0;
      if (mag) {
        mag.visible = true;
        mag.rotation.set(0, 0, 0);
        mag.position.set(0.109, 0, 0);
      }
      return [0, 0, 0, 0, 0, 0];
    }
    // Cadence drifts a little per reload — some are hurried, some lazy
    this.reloadT += dt * this.rSpeed;
    const t = this.reloadT;
    const T = RifleViewmodel.RELOAD_TIME;

    // ---- the rifle: in and canted, the magazine well to the eye; turned the
    // other way to show the charging handle; and back out to the ready
    const g = along(
      [
        { t: 0, v: [0, 0, 0, 0, 0, 0] },
        { t: 0.34, v: [0.3, 0.2, -0.6, -0.12, 0.11, 0.04] },
        { t: T_HIT, v: [0.31, 0.21, -0.63, -0.122, 0.112, 0.04] },
        { t: T_LATCH, v: [0.3, 0.2, -0.58, -0.12, 0.112, 0.04] },
        { t: T_HANDLE, v: [0.2, 0.27, -0.3, -0.115, 0.105, 0.035] },
        { t: T_BACK + 0.04, v: [0.19, 0.28, -0.27, -0.11, 0.1, 0.045] },
        { t: T, v: [0, 0, 0, 0, 0, 0] }
      ],
      t
    ) as [number, number, number, number, number, number];
    // What's done to it: struck, the magazine going home, the handle dragged on, the bolt running in
    const struck = knock(t, T_HIT, 6, 14);
    const home = knock(t, T_LATCH - 0.02, 7, 16);
    const shut = knock(t, T_BACK + 0.05, 8, 17);
    const pull = this.boltAt(t);
    g[0] += -0.05 * struck + 0.045 * home + 0.05 * pull * (t < T_BACK ? 1 : 0.4) - 0.05 * shut;
    g[1] += 0.02 * struck;
    g[2] += 0.03 * struck - 0.02 * home + 0.015 * shut;
    g[4] += 0.006 * home;
    g[5] += 0.012 * pull - 0.012 * struck - 0.008 * shut;
    const held = ease(t / 0.3) * (1 - ease((t - T + 0.4) / 0.4)) * this.rWob;
    g[0] += 0.007 * held * Math.sin(t * 6.1 + this.rP2);
    g[2] += 0.009 * held * Math.sin(t * 4.7 + this.rP1);

    // ---- its parts
    if (bolt) bolt.position.x = BOLT_REST - BOLT_STROKE * pull;
    if (this.releasePivot) {
      // Batted forward by the fresh one, and pushed aside by it as it rocks home
      const by = Math.exp(-(((t - T_HIT - 0.012) / 0.03) ** 2)) + 0.75 * ease((t - T_LATCH + 0.09) / 0.07) * (t < T_LATCH ? 1 : Math.exp(-(t - T_LATCH) * 60));
      this.releasePivot.rotation.z = 0.5 * by;
    }

    // ---- the magazine in his hand, and his hand
    const frame = this.gun;
    const at = this.magAlong(t);
    const m = this.handMag;
    if (m) {
      m.visible = t >= T_GRAB && !this.reloadFired.has('magIn');
      m.position.copy(at.p);
      m.quaternion.copy(at.q);
    }
    const onMag = (when: number): Grip => {
      const a = this.magAlong(when);
      const flat = ease((when - 0.52) / 0.12) * (1 - ease((when - T_HIT - 0.06) / 0.16));
      const held = flat > 0 ? { ...GRIP_MAG, shape: mixShape(GRIP_MAG.shape, GRIP_MAG_FLAT, flat) } : GRIP_MAG;
      return reframe(held, new THREE.Matrix4().compose(a.p, a.q, new THREE.Vector3(SCALE, SCALE, SCALE)));
    };
    let handHome = reframe(GRIP_L, new THREE.Matrix4().makeTranslation(this.handHome));
    const rest = this.leftRest;
    if (rest) {
      // One-handed, the hand comes off the wheel for the magazine and goes back to it after the rack
      frame.updateWorldMatrix(true, false);
      rest.anchor.updateWorldMatrix(true, false);
      handHome = reframe(rest.grip, frame.matrixWorld.clone().invert().multiply(rest.anchor.matrixWorld));
    }
    const off = (g0: Grip, d: THREE.Vector3, shape = g0.shape): Grip => ({ ...g0, wrist: g0.wrist.clone().add(d), shape });
    const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    let hand: Grip;
    if (t < T_GRAB) {
      const grab = onMag(T_GRAB);
      hand = gripAlong([gripKey(0, handHome), gripKey(0.11, off(handHome, V(-0.022, -0.042, 0.004), GRIP_MAG_OPEN)), gripKey(T_GRAB, grab)], t);
    } else if (t < T_LATCH) hand = onMag(t);
    else if (t < T_BACK) {
      // Off it once it's in, his fingers opening, and up to the handle
      const seated = off(onMag(T_LATCH), V(-0.024, -0.006, 0.004), HAND_FLAT);
      const reach = off(GRIP_RACK, V(-0.034, -0.006, 0.0), GRIP_MAG_OPEN);
      hand = gripAlong([gripKey(T_LATCH, onMag(T_LATCH)), gripKey(T_LET, seated), gripKey(T_HANDLE - 0.11, reach), gripKey(T_HANDLE, GRIP_RACK)], t);
      hand.wrist.x -= CLEAR * pull;
      hand.wrist.z += BOLT_STROKE * SCALE * pull;
    } else {
      // Off the end of it: his hand goes on back a touch as it's snatched out of his fingers, and round to the handguard
      const end = off(GRIP_RACK, V(-CLEAR, 0, BOLT_STROKE * SCALE));
      hand = gripAlong(
        [gripKey(T_BACK, end), gripKey(T_BACK + 0.07, off(end, V(-0.032, -0.006, 0.014), HAND_FLAT)), gripKey(T_BACK + 0.15, off(GRIP_RACK, V(-0.048, -0.02, -0.085), HAND_FLAT)), gripKey(T - 0.12, off(handHome, V(-0.03, -0.06, 0.012), HAND_FLAT)), gripKey(T, handHome)],
        t
      );
    }
    this.reloadGrip = hand;

    // ---- what happens when
    if (t >= T_GRAB * 0.5) this.reloadEvent('grab');
    if (t >= T_HIT) {
      this.reloadEvent('strike');
      this.reloadEvent('magOut');
    }
    if (t >= T_HOOK) this.reloadEvent('hook');
    if (t >= T_LATCH - 0.078) this.reloadEvent('rock');
    if (t >= T_LATCH && !this.reloadFired.has('magIn')) {
      if (m) m.visible = false;
      if (mag) {
        mag.visible = true;
        mag.rotation.set(0, 0, 0);
        mag.position.set(0.109, 0, 0);
      }
      this.reloadEvent('magIn');
    }
    if (t >= T_HANDLE + 0.1) this.reloadEvent('rackBack');
    if (t >= T_BACK + 0.04) this.reloadEvent('rack');
    if (t >= T) {
      if (bolt) bolt.position.x = BOLT_REST;
      this.reloading = false;
      this.reloadEvent('done');
    }

    // The old mag's exit is driven off the moment of impact, not the hand:
    // batted forward, tumbling, gravity taking over — then the level's
    // physics copy takes it from there
    if (mag && this.reloadFired.has('magOut') && !this.reloadFired.has('magIn')) {
      const dI = t - T_HIT;
      if (dI < 0.085) {
        // Knocked clear rather than dropped: the fresh mag's spine drives it
        // out along the well and away to the gun's right, tumbling. It is
        // handed to the level's physics the moment it is clear of the well,
        // carrying that speed, so the arc and the landing are real.
        const travel = dI * ease(dI / 0.04);
        this.magSpin = 11 * this.rSpeed;
        mag.rotation.set(0, 0, Math.min(1.4, 11 * travel));
        mag.position.set(
          0.109 + 3.4 * travel, // driven forward along the magwell
          -2.2 * travel * travel - 0.5 * travel, // barely dropping yet — it was hit, not released
          1.5 * travel // and out, clear of the gun
        );
      } else if (mag.visible) {
        this.reloadEvent('magDrop');
        mag.visible = false;
      }
    }
    return g;
  }

  /**
   * The animated mag's world velocity, measured frame to frame. Measuring it
   * (rather than deriving it from the local animation) means the gun's own
   * motion — walking, turning, the reload swinging the rifle about — is
   * already in the number the physics copy launches with.
   */
  private trackMagVelocity(dt: number): void {
    const mag = this.magPivot;
    if (!mag || !this.reloading || dt <= 0) {
      this.magTracked = false;
      return;
    }
    this.root.updateWorldMatrix(true, true);
    const p = mag.getWorldPosition(new THREE.Vector3());
    if (this.magTracked) this.magVel.subVectors(p, this.magPrevWorld).divideScalar(dt);
    this.magPrevWorld.copy(p);
    this.magTracked = true;
  }

  /**
   * Keychain pendulum. Uses the hinge's world-space motion between frames as
   * the drive, so anything that moves the gun — walking, sprinting, jumping,
   * turning, recoil, the reload itself — swings it, and gravity always pulls
   * it toward the world's "down" however the rifle is tilted.
   */
  private updateCharm(dt: number): void {
    const pivot = this.charmPivot;
    if (!pivot || dt <= 0) return;
    const c = this.charm;
    const L = RifleViewmodel.CHARM_LENGTH;
    this.root.updateWorldMatrix(true, true);
    const pos = pivot.getWorldPosition(new THREE.Vector3());
    if (!c.ready || !this.root.visible) {
      this.charmPrevPos.copy(pos);
      this.charmPrevVel.set(0, 0, 0);
      c.ready = true;
      pivot.rotation.set(0, 0, 0);
      return;
    }
    const vel = pos.clone().sub(this.charmPrevPos).divideScalar(dt);
    const acc = vel.clone().sub(this.charmPrevVel).divideScalar(dt);
    this.charmPrevPos.copy(pos);
    this.charmPrevVel.copy(vel);

    // Into the glb frame (X forward, Y up, Z right) of the rifle
    const invQ = this.model.getWorldQuaternion(new THREE.Quaternion()).invert();
    acc.applyQuaternion(invQ);
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(invQ);
    const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    const ax = clamp(acc.x, 40);
    const az = clamp(acc.z, 40);
    const restSwing = Math.atan2(down.x, -down.y); // where it hangs with the gun tilted fore/aft
    const restSide = Math.atan2(-down.z, -down.y);
    const g = 9.81 / L;
    const damp = 2.4;
    c.vSwing += (-g * Math.sin(c.swing - restSwing) - damp * c.vSwing - ax / L) * dt;
    c.vSide += (-g * Math.sin(c.side - restSide) - damp * c.vSide + az / L) * dt;
    c.swing = clamp(c.swing + c.vSwing * dt, 1.35);
    c.side = clamp(c.side + c.vSide * dt, 1.35);
    pivot.rotation.set(c.side, 0, c.swing);
  }

  /** His left hand through the reload, his forearm where his shoulder and his elbow put it. */
  private reloadArm(): void {
    const g = this.reloadGrip!;
    const t = this.reloadT;
    // (off the handguard, and on to it again, it's the way he holds it there)
    const k = ease(t / 0.22) * (1 - ease((t - RifleViewmodel.RELOAD_TIME + 0.24) / 0.24));
    g.toward.lerp(this.arms.forearm('l', this.handFrame, g.wrist, ELBOW), k).normalize();
    this.handFrame.visible = !this.hideSupportHand;
    this.arms.set('l', this.handFrame, g);
  }

  update(dt: number, player: FPSPlayer, mouseDX: number, mouseDY: number, aiming: boolean): void {
    // Its barrel's heat and smoke, off where the muzzle is
    const out = this.root.visible && this.stow < 0.5;
    this.heat.update(dt, out ? [this.muzzleWorld(this.muzzleAt)] : [], out);
    this.supportHand.visible = !this.hideSupportHand;
    const sprinting = player.sprinting && player.currentSpeed > 4.5;
    const [rlX, rlY, rlZ, rlPosX, rlPosY, rlPosZ] = this.updateReload(dt);
    this.trackMagVelocity(dt);
    this.aimBlend += ((aiming && !sprinting && !this.reloading ? 1 : 0) - this.aimBlend) * Math.min(1, dt * 12);
    this.sprintBlend += ((sprinting ? 1 : 0) - this.sprintBlend) * Math.min(1, dt * 8);
    this.oneHand += ((this.leftRest ? 1 : 0) - this.oneHand) * Math.min(1, dt * 8);
    const a = this.aimBlend;
    const sp = this.sprintBlend;
    const oh = this.oneHand;

    const swayScale = 1 - 0.75 * a;
    this.swayX += (-mouseDX * 0.00009 * swayScale - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (mouseDY * 0.00009 * swayScale - this.swayY) * Math.min(1, dt * 10);

    const { phase, amount } = player.bob;
    const bobScale = (1 - 0.7 * a) * (1 + 1.6 * sp);
    const bobX = Math.sin(phase) * 0.012 * amount * bobScale;
    const bobY = -Math.abs(Math.sin(phase)) * 0.012 * amount * bobScale - (player.crouching ? 0.02 : 0) * (1 - a);
    const sprintSwayX = Math.sin(phase) * 0.035 * sp;
    const sprintSwayY = Math.sin(phase * 2) * 0.018 * sp;
    const sprintRoll = -Math.sin(phase) * 0.08 * sp;

    // Rifle recoil: sharp, and the bolt carrier cycles with every shot.
    // KICK holds the butt down — the stock was throwing itself around far
    // more than the round warrants.
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.boltKick = Math.max(0, this.boltKick - dt * 16);
    // One hand holds it down far less well
    const r = this.recoil * this.recoil * (1 - 0.35 * a) * RifleViewmodel.KICK * (1 + 0.7 * oh);
    if (this.boltPivot && !this.reloading) {
      const cycle = Math.sin(Math.min(1, this.boltKick) * Math.PI);
      this.boltPivot.position.x = 0.03 - 0.105 * cycle;
    }

    const lerp = THREE.MathUtils.lerp;
    const bp = this.basePos;
    const ohp = this.oneHandPos;
    const px = lerp(lerp(lerp(bp.x, ohp.x, oh), this.aimPos.x, a), this.sprintPos.x, sp);
    const py = lerp(lerp(lerp(bp.y, ohp.y, oh), this.aimPos.y, a), this.sprintPos.y, sp);
    const pz = lerp(lerp(lerp(bp.z, ohp.z, oh), this.aimPos.z, a), this.sprintPos.z, sp);
    const brX = lerp(this.baseRot.x, this.oneHandRot.x, oh);
    const brY = lerp(this.baseRot.y, this.oneHandRot.y, oh);
    const brZ = this.oneHandRot.z * oh;

    this.root.position.set(
      px + this.swayX + bobX + sprintSwayX + rlPosX,
      py + this.swayY + bobY + sprintSwayY + r * 0.022 + rlPosY,
      pz + r * 0.07 + rlPosZ
    );
    // (the kick: back into the shoulder and the muzzle climbing)
    this.root.rotation.set(
      r * 0.16 + this.swayY * 3 + this.sprintRot.x * sp + rlX + brX * (1 - a),
      this.swayX * 3 + this.sprintRot.y * sp + rlY + brY * (1 - a) + (Math.random() - 0.5) * r * 0.05 * oh,
      this.swayX * 1.5 + this.sprintRot.z * sp + sprintRoll + rlZ + brZ * (1 - a) + (Math.random() - 0.5) * r * (0.04 + 0.08 * oh)
    );

    // Draw / stow: swing down out of frame
    if (this.stow > 0.0001) {
      const s = this.stow;
      this.root.position.y -= s * 0.55;
      this.root.position.z += s * 0.14;
      this.root.rotation.x -= s * 1.1;
    }
    this.root.visible = this.stow < 0.995;
    const rest = this.leftRest;
    this.arms.shoulder('l', rest ? rest.shoulder : null, true);
    if (this.reloading && this.reloadGrip) this.reloadArm();
    else if (rest) this.arms.set('l', rest.anchor, rest.grip);
    else this.arms.set('l', this.supportHand, GRIP_L);
    this.arms.update();

    this.updateCharm(dt);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.flashCam.worldToLocal(this.muzzle.getWorldPosition(this.flashLight.position));
      this.flashLight.intensity *= 0.55;
      if (this.flashTimer <= 0) {
        this.flashSprite.visible = false;
        this.flashLight.intensity = 0;
      }
    }
  }
}
