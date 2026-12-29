import * as THREE from 'three';
import { CameraFX } from '../core/CameraFX';
import type { InputManager } from '../core/InputManager';
import type { AudioManager } from '../core/AudioManager';
import { EventBus, Events } from '../core/EventBus';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { AimSway } from './AimSway';

const GRAVITY = 18;
const WALK_SPEED = 4.3;
const SPRINT_SPEED = 6.6;
const CROUCH_SPEED = 2.3;
const JUMP_SPEED = 5.6;
const ACCEL_GROUND = 40;
const ACCEL_AIR = 8;
const STAND_HEIGHT = 1.75;
const CROUCH_HEIGHT = 1.05;
const RADIUS = 0.34;
const STEP_UP = 0.42; // auto-step height for stairs
/**
 * Walking down stairs: off one step he would drop the 17 cm to the next and
 * spend most of every step in the air, where a jump does nothing. Ground
 * this far below his feet is stepped down onto instead; anything further is
 * a real drop.
 */
const STEP_DOWN = 0.45;
/** A jump still counts this long after his feet have left an edge... */
const COYOTE_TIME = 0.12;
/** ...and a press this long before they land is kept for the landing. */
const JUMP_BUFFER = 0.12;
const EYE_INSET = 0.12;
const MAX_HEALTH = 5;
const REGEN_SECONDS = 30; // seconds of being hurt before you claw back 1 HP

/**
 * Takes over his death from the moment he dies (see RaviRagdoll, wired by
 * CombatScene.ragdollOnDeath). `begin` runs inside kill(); return false and
 * the old floor-roll plays instead. `update` then runs in place of it from
 * update() every frame he is dead, and owns the camera.
 */
export interface DeathHandler {
  /** `from`: where the round that killed him came from, if known. */
  begin(from: THREE.Vector3 | null): boolean;
  update(dt: number): void;
}

/**
 * FPSPlayer — pointer-lock mouse look, WASD + sprint/jump/crouch movement,
 * swept AABB collision with auto-stepping (stairs), head bob, and health
 * with slow regeneration. Position is at the FEET.
 */
export class FPSPlayer {
  readonly camera: THREE.PerspectiveCamera;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  /** The settings menu's mouse sensitivity (a multiplier) and invert-Y, for every level. */
  static lookScale = 1;
  static invertY = false;
  /** His top speed, scaled (Amped). */
  static speedScale = 1;
  /** Held where he stands: no walking, no jumping (a drinks machine open in front of him). */
  static hold = false;
  sensitivity = 0.0021;
  alive = true;
  readonly maxHealth = MAX_HEALTH;
  health = MAX_HEALTH;
  private regenTimer = 0;
  grounded = false;
  crouching = false;
  sprinting = false;
  /** Aiming down sights (set by the scene from right-mouse). */
  aiming = false;
  /** The drift and the odd twitch in a held aim, on top of where he's looking. */
  readonly sway = new AimSway();
  /**
   * Cutscene mode: input is ignored and the scene drives position/yaw/pitch
   * directly. The camera is the same object either way, so handing control
   * back is seamless — no cut, no re-parenting.
   */
  cinematic = false;
  /** Mid drop kick, in a level that knows nothing about it (CombatScene's): held still as for cinematic, by the kick. */
  kicking = false;

  private height = STAND_HEIGHT;
  private bobPhase = 0;
  private bobAmount = 0;
  private footstepTimer = 0;
  private deathAnim = 0;
  private landedHard = false;

  /**
   * Speed he's been thrown with (a blast, a shove), over and above his own
   * walking: it isn't held to walking pace, it barely fades in the air, and
   * the floor takes it off him quickly once he's down.
   */
  readonly boost = new THREE.Vector3();
  /** Knocked silly: he goes where he's thrown, the keys do nothing. */
  stunned = false;
  /**
   * Open ground: a height at every (x, z), walked on as well as the boxes. Up
   * a slope steeper than `groundMaxSlope` he can't walk; a face higher than
   * his knee he can't jump into either.
   */
  ground: ((x: number, z: number) => number) | null = null;
  groundMaxSlope = 1.1;
  /**
   * Open ground steeper than groundMaxSlope is a face he can't get up at
   * all: not walked, not jumped at and scrambled onto (the lip of a ledge
   * he reaches the top of is still fine), and landed on, he slides back
   * down it. Off, a jump into a slope too steep to walk lifts him onto it
   * anyway, and jump after jump he can go up a mountainside.
   */
  steepSlides = false;
  /** Where a face can still be scrambled up as before (a cliff a level means him to get up with a blast). */
  climbable: ((x: number, z: number) => boolean) | null = null;
  /** Open ground further over his feet than this is rock beside him (a ledge's face), not a floor he's sunk into: he isn't lifted on to it. */
  noLift = Infinity;
  /** Rock over him at (x, z) (a cave's roof): the top of his head stops under it, however he's going up. */
  ceiling: ((x: number, z: number) => number) | null = null;
  /** Sliding down a face this frame: downhill, flat (set by moveVertical, acted on in update). */
  private slideDir = new THREE.Vector2();
  private sliding = false;
  private static _g = new THREE.Vector2();
  /**
   * In deep water: no gravity, he swims where he looks (W), Space up, C down;
   * `swimTop` is the highest his feet can float (head just out of the surface).
   */
  swimming = false;
  /** Pull of gravity (m/s²) and the speed a jump leaves the ground at: a level on another world changes them. */
  gravity = GRAVITY;
  jumpSpeed = JUMP_SPEED;
  swimTop = Infinity;

  /**
   * Thrown along `n` (a unit vector) at `speed`. What he was already doing
   * along it counts toward it, up to a fifth more; anything against it (a
   * fall, when he's blasted up) is cancelled first. Stood on the ground and
   * thrown mostly sideways, his feet hold half of it back.
   */
  launch(n: THREE.Vector3, speed: number): void {
    const k = Math.min(1, Math.max(0, (n.y - 0.2) / 0.35));
    const planted = this.grounded ? 0.5 + 0.5 * k * k * (3 - 2 * k) : 1;
    const c = (this.velocity.x + this.boost.x) * n.x + this.velocity.y * n.y + (this.velocity.z + this.boost.z) * n.z;
    const target = Math.max(c, Math.min(Math.max(c, 0) + speed * planted, speed * 1.2));
    const d = target - c;
    this.boost.x += d * n.x;
    this.boost.z += d * n.z;
    this.velocity.y += d * n.y;
    if (this.velocity.y > 0.5) {
      this.grounded = false;
      this.coyote = 0;
    }
  }

  /** Pushed by something solid moving into him: walls still stop him. True if he couldn't go all the way. */
  push(dx: number, dz: number, colliders: Collider[]): boolean {
    const x = this.position.x;
    const z = this.position.z;
    this.moveAxis(dx, 0, colliders, false);
    this.moveAxis(dz, 2, colliders, false);
    return Math.abs(this.position.x - x - dx) > 1e-4 || Math.abs(this.position.z - z - dz) > 1e-4;
  }

  /** Horizontal speed of last frame, used by AI accuracy + weapon spread. */
  currentSpeed = 0;
  /** >0 while vaulting: step-up limit is raised and glass ahead gets smashed. */
  private vaultTimer = 0;
  /** Since his feet were last on something, and since Space was pressed (counting down). */
  private coyote = 0;
  private jumpBuffer = 0;
  /** Scene hook: shatter this glass collider (the player is crashing through it). */
  onVaultGlass: ((c: Collider) => void) | null = null;

  /** Is there something vaultable right in front of us? (waist-high obstacle, or any glass) */
  private canVault(colliders: Collider[]): boolean {
    const f = this.forwardDir();
    const probe = new THREE.Box3(
      new THREE.Vector3(this.position.x + f.x * 0.55 - 0.3, this.position.y + 0.3, this.position.z + f.z * 0.55 - 0.3),
      new THREE.Vector3(this.position.x + f.x * 0.55 + 0.3, this.position.y + 1.4, this.position.z + f.z * 0.55 + 0.3)
    );
    for (const c of colliders) {
      if (c.disabled || !probe.intersectsBox(c.box)) continue;
      if (c.glass) return true;
      const top = c.box.max.y - this.position.y;
      if (top >= 0.45 && top <= 1.3) return true;
    }
    return false;
  }

  /** Raw mouse delta of the last frame (consumed here, shared with the viewmodel). */
  lastMouseDX = 0;
  lastMouseDY = 0;

  constructor(
    spawn: THREE.Vector3,
    spawnYaw: number,
    private input: InputManager,
    private audio: AudioManager,
    private bus: EventBus
  ) {
    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.05, 120);
    this.camera.rotation.order = 'YXZ';
    // (the settings' field of view, the sprint's widening, the guns' shake: applied as it's drawn)
    CameraFX.track(this.camera, this);
    this.position.copy(spawn);
    this.yaw = spawnYaw;
  }

  get eyeHeight(): number {
    return this.height - EYE_INSET;
  }

  /** 0..1 progress towards the next regenerated HP (0 when at full health). */
  get regenProgress(): number {
    return this.health >= MAX_HEALTH ? 0 : this.regenTimer / REGEN_SECONDS;
  }

  /** World-space eye position. */
  eyePosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + this.eyeHeight, this.position.z);
  }

  forwardDir(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /**
   * Player AABB. Box3.intersectsBox treats *touching* as intersecting, so
   * horizontal tests lift the box slightly off the floor and vertical tests
   * shrink it sideways — otherwise the floor blocks walking and walls you
   * brush against read as ground.
   */
  private box(
    height = this.height,
    pos = this.position,
    mode: 'horizontal' | 'vertical' = 'horizontal',
    movingAxis: 0 | 2 | -1 = -1
  ): THREE.Box3 {
    const SKIN = 0.03;
    if (mode === 'horizontal') {
      // Inset the axis we're NOT moving along, so being flush against a wall
      // doesn't block sliding along it.
      const ix = movingAxis === 2 ? SKIN : 0;
      const iz = movingAxis === 0 ? SKIN : 0;
      return new THREE.Box3(
        new THREE.Vector3(pos.x - RADIUS + ix, pos.y + SKIN, pos.z - RADIUS + iz),
        new THREE.Vector3(pos.x + RADIUS - ix, pos.y + height - SKIN, pos.z + RADIUS - iz)
      );
    }
    return new THREE.Box3(
      new THREE.Vector3(pos.x - RADIUS + SKIN, pos.y, pos.z - RADIUS + SKIN),
      new THREE.Vector3(pos.x + RADIUS - SKIN, pos.y + height, pos.z + RADIUS - SKIN)
    );
  }

  update(dt: number, colliders: Collider[]): void {
    if (!this.alive) {
      if (this.deathHandled && this.deathHandler) this.deathHandler.update(dt);
      else this.updateDeath(dt);
      return;
    }
    const input = this.input;
    // The aim's own small life (none in a cutscene: the scene has the camera then)
    this.sway.update(dt, this.aiming && !this.cinematic);

    if (this.cinematic || this.kicking) {
      // Drop any buffered look so control doesn't jerk on handover
      input.consumeMouseDelta();
      this.lastMouseDX = 0;
      this.lastMouseDY = 0;
      this.currentSpeed = 0;
      this.velocity.set(0, 0, 0);
      this.bobAmount = Math.max(0, this.bobAmount - dt * 6);
      this.height += ((this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT) - this.height) * Math.min(1, dt * 12);
      this.applyCamera();
      return;
    }

    // ---- Slow regeneration: 1 HP per REGEN_SECONDS spent below full health
    if (this.health < MAX_HEALTH) {
      this.regenTimer += dt;
      if (this.regenTimer >= REGEN_SECONDS) {
        this.regenTimer -= REGEN_SECONDS;
        this.health = Math.min(MAX_HEALTH, this.health + 1);
      }
    } else {
      this.regenTimer = 0;
    }

    // ---- Mouse look
    const { dx, dy } = input.consumeMouseDelta();
    this.lastMouseDX = dx;
    this.lastMouseDY = dy;
    this.yaw -= dx * this.sensitivity * FPSPlayer.lookScale;
    this.pitch -= dy * this.sensitivity * FPSPlayer.lookScale * (FPSPlayer.invertY ? -1 : 1);
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch));

    // ---- Crouch, on C or Ctrl (with headroom check before standing). Ctrl+W, crouch-walking, is the
    // browser's close-the-tab: the keyboard lock (InputManager) keeps it for the game in fullscreen
    const wantCrouch = !this.swimming && (input.isDown('ControlLeft') || input.isDown('KeyC'));
    if (wantCrouch) {
      this.crouching = true;
    } else if (this.crouching) {
      const standBox = this.box(STAND_HEIGHT);
      if (!this.collides(standBox, colliders)) this.crouching = false;
    }
    const targetH = this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT;
    this.height += (targetH - this.height) * Math.min(1, dt * 12);

    // ---- Wish direction
    let fwd = 0;
    let strafe = 0;
    if (!this.stunned && !FPSPlayer.hold) {
      if (input.isDown('KeyW')) fwd += 1;
      if (input.isDown('KeyS')) fwd -= 1;
      if (input.isDown('KeyD')) strafe += 1;
      if (input.isDown('KeyA')) strafe -= 1;
    }
    const moving = fwd !== 0 || strafe !== 0;
    this.sprinting = input.isDown('ShiftLeft') && fwd > 0 && !this.crouching && !this.aiming;
    let maxSpeed = this.crouching ? CROUCH_SPEED : this.sprinting ? SPRINT_SPEED : WALK_SPEED;
    if (this.aiming) maxSpeed *= 0.62; // ADS walk
    maxSpeed *= FPSPlayer.speedScale;

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const wishX = (-sin * fwd + cos * strafe) || 0;
    const wishZ = (-cos * fwd - sin * strafe) || 0;
    const wishLen = Math.hypot(wishX, wishZ);

    if (this.swimming) {
      this.swim(dt, fwd, strafe, colliders);
      return;
    }
    const accel = this.grounded ? ACCEL_GROUND : ACCEL_AIR;
    if (wishLen > 0.001) {
      const nx = wishX / wishLen;
      const nz = wishZ / wishLen;
      this.velocity.x += nx * accel * dt;
      this.velocity.z += nz * accel * dt;
    } else if (this.grounded) {
      // Friction
      const f = Math.max(0, 1 - dt * 12);
      this.velocity.x *= f;
      this.velocity.z *= f;
    }
    // Clamp horizontal speed
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (hSpeed > maxSpeed) {
      const s = maxSpeed / hSpeed;
      this.velocity.x *= s;
      this.velocity.z *= s;
    }
    this.currentSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // ---- Jump / gravity
    const onGround = this.grounded;
    let jumped = false;
    if (input.wasPressed('Space') && !this.stunned && !FPSPlayer.hold) this.jumpBuffer = JUMP_BUFFER;
    if ((this.grounded || this.coyote > 0) && this.jumpBuffer > 0) {
      jumped = true;
      this.jumpBuffer = 0;
      this.coyote = 0;
      // Something waist-high (a sill, a desk) or a pane of glass right ahead? Vault it.
      if (this.canVault(colliders)) {
        this.vaultTimer = 0.7;
        this.velocity.y = 4.4;
        const f = this.forwardDir();
        this.velocity.x += f.x * 3.2;
        this.velocity.z += f.z * 3.2;
      } else {
        this.velocity.y = this.jumpSpeed;
      }
      this.grounded = false;
    }
    if (this.vaultTimer > 0) this.vaultTimer -= dt;
    this.velocity.y -= this.gravity * dt;

    // ---- Move with collision (axis separated, with step-up on X/Z)
    const bx = this.boost.x;
    const bz = this.boost.z;
    const x0 = this.position.x;
    const z0 = this.position.z;
    this.moveAxis((this.velocity.x + bx) * dt, 0, colliders);
    this.moveAxis((this.velocity.z + bz) * dt, 2, colliders);
    this.sliding = false;
    this.moveVertical(this.velocity.y * dt, colliders);
    if (this.sliding) {
      // Down the face, faster the longer he's on it (a scramble, not a fall); trying to go up it gets him nowhere
      const d = this.slideDir;
      const up = this.velocity.x * d.x + this.velocity.z * d.y;
      if (up < 0) {
        this.velocity.x -= d.x * up;
        this.velocity.z -= d.y * up;
      }
      const along = this.boost.x * d.x + this.boost.z * d.y;
      const add = Math.max(0, Math.min(7, along + 16 * dt) - along);
      this.boost.x += d.x * add;
      this.boost.z += d.y * add;
    }
    if (bx || bz) {
      // Into a wall: that's the end of it that way. Otherwise the air keeps most of it, the floor very little
      if (bx && Math.abs(this.position.x - x0) < Math.abs((this.velocity.x + bx) * dt) * 0.3) this.boost.x = 0;
      if (bz && Math.abs(this.position.z - z0) < Math.abs((this.velocity.z + bz) * dt) * 0.3) this.boost.z = 0;
      this.boost.multiplyScalar(Math.exp(-(this.grounded ? 9 : 0.4) * dt));
      if (this.boost.lengthSq() < 0.01) this.boost.set(0, 0, 0);
    }
    // Off the edge of a step: down onto the next one, still on his feet
    // (and for a moment after, in case the first frame off it found nothing yet)
    if (!this.grounded && (onGround || this.coyote > 0) && !jumped && this.velocity.y <= 0) this.stepDown(colliders);
    this.coyote = this.grounded ? COYOTE_TIME : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;

    // Fell out of the world? (shouldn't happen, but be safe)
    if (this.position.y < -10) this.position.set(0, 0.1, 8);

    // ---- Footsteps + noise events
    if (this.grounded && moving && this.currentSpeed > 0.6) {
      this.footstepTimer -= dt * (this.sprinting ? 1.65 : this.crouching ? 0.7 : 1);
      if (this.footstepTimer <= 0) {
        this.footstepTimer = 0.42;
        this.audio.footstep(this.sprinting, this.crouching);
        const radius = this.crouching ? 1.5 : this.sprinting ? 12 : 6;
        this.bus.emit(Events.Sound, { position: this.position.clone(), radius, kind: 'footstep' });
      }
    }
    if (this.landedHard) {
      this.landedHard = false;
      this.audio.footstep(true, false);
      this.bus.emit(Events.Sound, { position: this.position.clone(), radius: 10, kind: 'footstep' });
    }

    // ---- Head bob + camera
    if (this.grounded && moving) {
      this.bobPhase += dt * (this.sprinting ? 13 : this.crouching ? 7 : 10);
      this.bobAmount = Math.min(1, this.bobAmount + dt * 6);
    } else {
      this.bobAmount = Math.max(0, this.bobAmount - dt * 6);
    }
    this.applyCamera();
  }

  /**
   * Swimming: along where he's looking, slow, the water dragging at him;
   * Space up, C (or Ctrl) down, and a little drift up when he does nothing.
   */
  private swim(dt: number, fwd: number, strafe: number, colliders: Collider[]): void {
    const input = this.input;
    const SWIM = this.sprinting ? 3.6 : 2.7;
    const cp = Math.cos(this.pitch);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let tx = (-sin * cp * fwd + cos * strafe) * SWIM;
    let tz = (-cos * cp * fwd - sin * strafe) * SWIM;
    let ty = Math.sin(this.pitch) * fwd * SWIM;
    if (input.isDown('Space')) ty += 2.4;
    if (input.isDown('KeyC') || input.isDown('ControlLeft')) ty -= 2.4;
    if (!fwd && !strafe && !input.isDown('Space') && !input.isDown('KeyC') && !input.isDown('ControlLeft')) ty = 0.25;
    const len = Math.hypot(tx, tz);
    if (len > SWIM) {
      tx *= SWIM / len;
      tz *= SWIM / len;
    }
    const k = Math.min(1, dt * 2.6);
    this.velocity.x += (tx - this.velocity.x) * k;
    this.velocity.z += (tz - this.velocity.z) * k;
    this.velocity.y += (ty - this.velocity.y) * k;
    this.boost.multiplyScalar(Math.exp(-4 * dt));
    this.currentSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.moveAxis((this.velocity.x + this.boost.x) * dt, 0, colliders, false);
    this.moveAxis((this.velocity.z + this.boost.z) * dt, 2, colliders, false);
    this.moveVertical(this.velocity.y * dt, colliders);
    // (not where the bottom comes up higher than that: he's wading out)
    const g = this.ground ? this.ground(this.position.x, this.position.z) : -Infinity;
    if (this.position.y > Math.max(this.swimTop, g)) {
      this.position.y = Math.max(this.swimTop, g);
      this.velocity.y = Math.min(0, this.velocity.y);
    }
    this.grounded = false;
    // A slow stroke: the view rocks gently
    this.bobPhase += dt * (1.6 + this.currentSpeed);
    this.bobAmount += ((this.currentSpeed > 0.4 ? 0.6 : 0.25) - this.bobAmount) * Math.min(1, dt * 3);
    this.applyCamera();
  }

  /** Write position/yaw/pitch (plus head bob) onto the camera. */
  private applyCamera(): void {
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.045 * this.bobAmount;
    const bobX = Math.sin(this.bobPhase) * 0.02 * this.bobAmount;
    const roll = Math.sin(this.bobPhase) * 0.006 * this.bobAmount;

    this.camera.position.set(
      this.position.x + Math.cos(this.yaw) * bobX,
      this.position.y + this.eyeHeight + bobY,
      this.position.z - Math.sin(this.yaw) * bobX
    );
    this.camera.rotation.set(this.pitch + this.sway.pitch, this.yaw + this.sway.yaw, roll);
  }

  /** Bob phase shared with the weapon viewmodel. */
  get bob(): { phase: number; amount: number } {
    return { phase: this.bobPhase, amount: this.bobAmount };
  }

  private collides(box: THREE.Box3, colliders: Collider[]): boolean {
    for (const c of colliders) {
      if (c.disabled) continue;
      if (box.intersectsBox(c.box)) return true;
    }
    return false;
  }

  /**
   * Scripted travel with the level still solid — the drop kick carrying him
   * on after he leaves the floor. Walls stop him exactly as they stop a walk,
   * but nothing else in update() runs: no step-up, because he is in the air
   * or on his back and not climbing a stair, and no going over an edge. The
   * kick's camera is authored against a floor under him, and gravity is off
   * while it plays, so a slide off the mezzanine would leave him lying on
   * thin air until he got up.
   */
  shove(dx: number, dz: number, colliders: Collider[]): void {
    const x = this.position.x;
    const z = this.position.z;
    this.moveAxis(dx, 0, colliders, false);
    this.moveAxis(dz, 2, colliders, false);
    if (!this.floorUnder(colliders)) {
      this.position.x = x;
      this.position.z = z;
    }
  }

  /** Anything solid in the 30cm under his feet, near enough to his centre to stand on. */
  private floorUnder(colliders: Collider[]): boolean {
    const p = this.position;
    return this.collides(
      new THREE.Box3(new THREE.Vector3(p.x - 0.15, p.y - 0.3, p.z - 0.15), new THREE.Vector3(p.x + 0.15, p.y - 0.005, p.z + 0.15)),
      colliders
    );
  }

  /** Move along one horizontal axis; try stepping up low obstacles (stairs). */
  private moveAxis(delta: number, axis: 0 | 2, colliders: Collider[], allowStep = true): void {
    if (Math.abs(delta) < 1e-8) return;
    const pos = this.position;
    const key = axis === 0 ? 'x' : 'z';
    // (anything he's already stuck inside doesn't hold him: he can always walk back out of it)
    const before = this.box(this.height, pos, 'horizontal', axis).expandByScalar(-0.01);
    pos[key] += delta;
    if (this.ground) {
      const rise = this.ground(pos.x, pos.z) - pos.y;
      if (rise > 0.02) {
        // Walking up it, if it isn't too steep; in the air (or swimming), onto it if it's only a lip
        let ok = this.grounded ? rise <= Math.abs(delta) * this.groundMaxSlope + 0.03 : rise < 0.7;
        // (a face: not a lip, however close its height)
        if (ok && this.faceAt(pos.x, pos.z)) ok = false;
        if (!ok) {
          pos[key] -= delta;
          this.velocity[key] = 0;
          if (key === 'x') this.boost.x = 0;
          else this.boost.z = 0;
          return;
        }
        if (this.grounded) pos.y += rise;
      }
    }
    const box = this.box(this.height, pos, 'horizontal', axis);
    let blockedTop = -Infinity;
    let hit = false;
    for (const c of colliders) {
      if (c.disabled) continue;
      if (box.intersectsBox(c.box) && !before.intersectsBox(c.box)) {
        // Mid-vault, glass in the way gets crashed through rather than stopping us
        if (c.glass && this.vaultTimer > 0 && this.onVaultGlass) {
          this.onVaultGlass(c);
          if (c.disabled) continue;
        }
        hit = true;
        blockedTop = Math.max(blockedTop, c.box.max.y);
      }
    }
    if (!hit) return;
    // Attempt step-up (stairs / thresholds; much higher while vaulting)
    const stepH = blockedTop - pos.y;
    const stepLimit = this.vaultTimer > 0 ? 1.25 : STEP_UP;
    if (allowStep && (this.grounded || this.vaultTimer > 0) && stepH > 0 && stepH <= stepLimit) {
      const stepped = pos.clone();
      stepped.y = blockedTop + 0.001;
      if (!this.collides(this.box(this.height, stepped, 'horizontal', axis), colliders)) {
        pos.y = stepped.y;
        return;
      }
    }
    // Blocked: undo and zero velocity on that axis
    pos[key] -= delta;
    this.velocity[key] = 0;
  }

  /**
   * The highest walkable top within STEP_DOWN under his feet, anywhere under
   * his footprint: if there is one, and he fits standing there, he is put
   * down on it.
   */
  private stepDown(colliders: Collider[]): void {
    const p = this.position;
    const r = RADIUS - 0.03;
    const probe = new THREE.Box3(new THREE.Vector3(p.x - r, p.y - STEP_DOWN, p.z - r), new THREE.Vector3(p.x + r, p.y, p.z + r));
    let top = -Infinity;
    for (const c of colliders) {
      if (c.disabled || c.box.max.y > p.y + 1e-3) continue;
      if (probe.intersectsBox(c.box)) top = Math.max(top, c.box.max.y);
    }
    if (this.ground) {
      const g = this.ground(p.x, p.z);
      if (g <= p.y + 1e-3 && g >= p.y - STEP_DOWN && !this.faceAt(p.x, p.z)) top = Math.max(top, g);
    }
    if (top === -Infinity) return;
    // Does he fit there? The landing test's footprint, a hair inside his radius:
    // leaving a step, the full one still grazes the step he has just left
    const fit = new THREE.Box3(new THREE.Vector3(p.x - r, top + 0.02, p.z - r), new THREE.Vector3(p.x + r, top + this.height, p.z + r));
    if (this.collides(fit, colliders)) return;
    p.y = top + 0.001;
    this.velocity.y = 0;
    this.grounded = true;
  }

  private moveVertical(delta: number, colliders: Collider[]): void {
    const pos = this.position;
    const feetWere = pos.y;
    pos.y += delta;
    const box = this.box(this.height, pos, 'vertical');
    const wasGrounded = this.grounded;
    this.grounded = false;
    for (const c of colliders) {
      if (c.disabled) continue;
      if (!box.intersectsBox(c.box)) continue;
      // Stood inside something too tall to have stepped onto (shoved into a seat): that's no floor.
      // Lifted onto it, his head would be in the ceiling, and he'd be put on top of that next.
      if (delta <= 0 && c.box.max.y > feetWere + STEP_UP + 0.02) continue;
      if (delta <= 0) {
        // Landing
        pos.y = c.box.max.y;
        if (!wasGrounded && this.velocity.y < -8) this.landedHard = true;
        this.velocity.y = 0;
        this.grounded = true;
      } else {
        // Bumped head
        pos.y = c.box.min.y - this.height - 0.001;
        this.velocity.y = 0;
      }
      // Recompute box after correction
      box.copy(this.box(this.height, pos, 'vertical'));
    }
    if (this.ceiling) {
      const top = this.ceiling(pos.x, pos.z) - this.height;
      if (pos.y > top) {
        // Head against the rock (never pushed down through the floor for it)
        pos.y = this.ground ? Math.max(top, Math.min(pos.y, this.ground(pos.x, pos.z))) : top;
        this.velocity.y = Math.min(0, this.velocity.y);
      }
    }
    if (this.ground) {
      const g = this.ground(pos.x, pos.z);
      if (pos.y < g && g - feetWere < this.noLift) {
        pos.y = g;
        if (this.velocity.y <= 0) {
          if (this.faceAt(pos.x, pos.z)) {
            // On a face: no footing — down it he goes
            this.velocity.y = 0;
            this.sliding = true;
            const d = FPSPlayer._g;
            this.slideDir.set(-d.x, -d.y).normalize();
            return;
          }
          if (!wasGrounded && this.velocity.y < -8) this.landedHard = true;
          this.velocity.y = 0;
          this.grounded = true;
        }
      }
    }
  }

  /**
   * How steep the ground is at (x, z), rise over run, and (in _g) which way
   * is up it. Measured both sides of the point along each axis and only
   * where both agree: on a face both sides climb, while at a ledge's lip or
   * a wall's foot one side's flat — that's an edge to stand by, not a slope.
   */
  private steepness(x: number, z: number): number {
    const g = this.ground!;
    const e = 0.15;
    const g0 = g(x, z);
    const along = (a: number, b: number): number => (a * b > 0 ? Math.sign(a) * Math.min(Math.abs(a), Math.abs(b)) / e : 0);
    const sx = along(g(x + e, z) - g0, g0 - g(x - e, z));
    const sz = along(g(x, z + e) - g0, g0 - g(x, z - e));
    FPSPlayer._g.set(sx, sz);
    return Math.hypot(sx, sz);
  }

  /** A face he can't get up at (x, z) (steepSlides): too steep, and not somewhere it's allowed. Leaves its uphill in _g. */
  private faceAt(x: number, z: number): boolean {
    if (!this.steepSlides || this.swimming || !this.ground) return false;
    if (this.climbable?.(x, z)) return false;
    return this.steepness(x, z) > this.groundMaxSlope;
  }

  // ------------------------------------------------------------------ death

  /**
   * What one round costs. Levels set their own — the dark floor puts it at
   * full health, so being seen at all is fatal.
   */
  damagePerHit = 1;

  /** Take a hit from `killerName` (fired from `from`, if known); dies once health runs out. */
  /** `k`: how much of a hit it is (a small thing's bite, less than one). */
  hit(killerName: string, from?: THREE.Vector3, k = 1): void {
    if (!this.alive) return;
    this.health = Math.max(0, Math.round((this.health - this.damagePerHit * k) * 100) / 100);
    this.bus.emit(Events.PlayerDamaged, { health: this.health, maxHealth: this.maxHealth });
    if (this.health <= 0) this.kill(killerName, from);
  }

  /**
   * Straight back to full — the Deadbull. No event: the HUD reads health
   * off the scene every frame and pulses green on its own when it goes up,
   * and PlayerDamaged would flash the hurt vignette at him for healing.
   */
  healFull(): void {
    if (!this.alive) return;
    this.health = MAX_HEALTH;
    this.regenTimer = 0;
  }

  /** Set by the scene: plays his death instead of the floor-roll (a ragdoll, seen from outside). */
  deathHandler: DeathHandler | null = null;
  private deathHandled = false;

  kill(killerName: string, from?: THREE.Vector3): void {
    if (!this.alive) return;
    this.alive = false;
    this.deathAnim = 0;
    this.aiming = false;
    this.deathHandled = this.deathHandler?.begin(from ?? null) ?? false;
    this.bus.emit(Events.PlayerDied, { killer: killerName });
  }

  private updateDeath(dt: number): void {
    // Collapse: camera drops to the floor and rolls sideways
    this.deathAnim = Math.min(1, this.deathAnim + dt * 1.6);
    const t = 1 - Math.pow(1 - this.deathAnim, 3);
    const eyeY = this.position.y + this.eyeHeight * (1 - t) + 0.25 * t;
    this.camera.position.set(this.camera.position.x, eyeY, this.camera.position.z);
    this.camera.rotation.set(this.pitch * (1 - t), this.yaw, t * 1.35);
  }
}
