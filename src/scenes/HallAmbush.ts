import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import type { AudioManager } from '../core/AudioManager';
import type { InputManager } from '../core/InputManager';
import { Controls } from '../core/Controls';
import { CameraFX } from '../core/CameraFX';
import { STORE, type HallwayData } from '../environment/OfficeHallwayBuilder';
import { WorldHandsViewmodel, HAND_HOOK, HAND_OPEN, mixShape } from '../entities/WorldHandsViewmodel';
import { QtePrompt } from '../ui/QtePrompt';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const smooth = (x: number): number => {
  const k = THREE.MathUtils.clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};

/** Where it happens: Ravi put back against B's east wall, opposite the store cupboard. */
const WALL_AT = V(-34.02, 0, (STORE.z0 + STORE.z1) / 2);
const HIS_YAW = -Math.PI / 2;
const RAVI_YAW = Math.PI / 2;
const REACH = 0.66;
/** Presses to get the knife off him, near enough. */
const PRESS = 0.135;

interface Host {
  scene: THREE.Scene;
  player: FPSPlayer;
  audio: AudioManager;
  input: InputManager;
  hall: HallwayData;
  ui: HTMLElement;
  shootables: () => THREE.Object3D[];
  /** Both feet on the floor, nothing in his hands but the gun: fit to be jumped. */
  ready: () => boolean;
  /** He's got loose: straight into a move on the man. */
  strike: (e: Enemy) => void;
  /** He's on him: whatever else was going on, stop it. */
  caught: () => void;
  /** It's over and he's his own man. */
  after: () => void;
}

/** A plain fighting knife: clip point, a guard, a taped grip. Points down −Z, grip at the origin. */
function knife(): THREE.Group {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-0.014, 0);
  s.lineTo(0.016, 0);
  s.lineTo(0.016, 0.115);
  s.quadraticCurveTo(0.012, 0.155, -0.012, 0.185);
  s.quadraticCurveTo(-0.004, 0.13, -0.014, 0.118);
  s.closePath();
  const blade = new THREE.Mesh(
    new THREE.ExtrudeGeometry(s, { depth: 0.0035, bevelEnabled: true, bevelThickness: 0.0014, bevelSize: 0.003, bevelSegments: 1 }),
    new THREE.MeshStandardMaterial({ color: 0xd2d7dc, roughness: 0.24, metalness: 0.55, emissive: 0x1a1d20 })
  );
  blade.rotation.x = -Math.PI / 2;
  blade.position.set(0, 0.0017, -0.06);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.75 });
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.014, 0.01), new THREE.MeshStandardMaterial({ color: 0x4a4e54, roughness: 0.4, metalness: 0.7 }));
  guard.position.z = -0.058;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0135, 0.115, 12), dark);
  grip.rotation.x = Math.PI / 2;
  g.add(blade, guard, grip);
  for (let i = 0; i < 5; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.0135, 0.0016, 5, 12), dark);
    r.position.z = -0.04 + i * 0.02;
    g.add(r);
  }
  return g;
}

/**
 * HallAmbush — the man in the store cupboard. As Ravi goes by, the door comes
 * open and he's on him: back against the far wall by the collar, a knife
 * coming at his face with both of Ravi's hands on the wrist. Hammer the key
 * and it goes back, stop and it comes on; get it far enough and the arm's
 * thrown wide, everything slows down, and the melee key is there to be hit —
 * which is the same key, and the same moves, for the rest of the game.
 */
export class HallAmbush {
  readonly enemy: Enemy;
  state: 'wait' | 'burst' | 'struggle' | 'open' | 'strike' | 'done' = 'wait';
  private t = 0;
  private push = 0.34;
  private jolt = 0;
  private from = new THREE.Vector3();
  private fromYaw = 0;
  private fromPitch = 0;
  private hands: WorldHandsViewmodel;
  private blade = knife();
  /** What the knife is in: his fist (its +X out past the thumb, so the blade comes out of the bottom of it), or the air. */
  private held = new THREE.Group();
  private prompt: QtePrompt;
  private beat = 0;
  private strain = 0;
  private nick = 0;
  private doorA = 0;
  private bladeV = new THREE.Vector3();
  private dropped = false;

  constructor(private h: Host) {
    this.enemy = new Enemy(V(-36.85, 0, WALL_AT.z), HIS_YAW, 3, { name: 'POLICE FORCE AGENT' });
    this.enemy.hideWeapon();
    this.enemy.root.visible = false;
    this.enemy.freeHands = true;
    h.scene.add(this.enemy.root);
    this.held.add(this.blade);
    this.blade.rotation.y = Math.PI / 2;
    this.takeBlade();
    this.held.visible = false;
    this.hands = new WorldHandsViewmodel(h.player.camera, h.scene);
    this.prompt = new QtePrompt(h.ui);
  }

  /** He has hold of Ravi: nothing else goes on. */
  get active(): boolean {
    return this.state === 'burst' || this.state === 'struggle' || this.state === 'open';
  }

  /** Before the player's own update. */
  update(dt: number): void {
    const { player, audio, input } = this.h;
    const e = this.enemy;
    const p = player.position;
    this.t += dt;
    // The door, once it's been thrown open, goes on and knocks off the wall
    if (this.state !== 'wait') {
      const was = this.doorA;
      this.doorA += (1.95 - this.doorA) * Math.min(1, dt * 13);
      this.h.hall.storeDoor.rotation.y = this.doorA + 0.05 * Math.exp(-this.t * 3) * Math.sin(this.t * 26);
      if (was < 1.7 && this.doorA >= 1.7) audio.stairDoorBang();
    }

    if (this.state === 'wait') {
      if (!player.alive || player.cinematic || p.x > -33.7 || p.z > 4.75 || p.z < 1.4 || !this.h.ready()) return;
      this.state = 'burst';
      this.t = 0;
      this.from.copy(p);
      this.fromYaw = player.yaw;
      this.fromPitch = player.pitch;
      player.cinematic = true;
      player.aiming = false;
      e.root.visible = true;
      this.held.visible = true;
      for (const part of e.parts) this.h.shootables().push(part);
      this.h.hall.storeCollider.disabled = true;
      this.h.caught();
      audio.doorBreach();
      audio.enemyShout(1);
      return;
    }

    if (this.state === 'burst') {
      // Out of the cupboard and across, Ravi carried back into the wall
      const k = smooth(this.t / 0.36);
      const slam = smooth((this.t - 0.16) / 0.26);
      e.position.set(THREE.MathUtils.lerp(-36.7, WALL_AT.x - REACH, k), 0, WALL_AT.z);
      this.place(e);
      e.setWalk(1 - k);
      p.x = THREE.MathUtils.lerp(this.from.x, WALL_AT.x, slam);
      p.z = THREE.MathUtils.lerp(this.from.z, WALL_AT.z, slam);
      const turn = smooth(this.t / 0.24);
      let d = RAVI_YAW - this.fromYaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      player.yaw = this.fromYaw + d * turn;
      player.pitch = this.fromPitch + (0.02 - this.fromPitch) * turn;
      const u = smooth(this.t / 0.3);
      e.pose = {
        handR: V(0.2, 1.7, -0.3),
        handL: V(-0.12, 1.36, -0.3 - 0.24 * u),
        palmL: V(0, 0, -1),
        thumbL: V(1, 0, 0),
        curl: 0.85,
        lean: -0.3,
        shift: V(0, 0, -0.1)
      };
      this.stab(e, 0.34, 1 - smooth(this.t / 0.4), 0, 0);
      if (this.t >= 0.42) {
        this.state = 'struggle';
        this.t = 0;
        this.jolt = 1;
        this.push = 0.34;
        CameraFX.jolt(1);
        audio.punchImpact(false);
        audio.bodyThud(1);
        audio.effortGrunt(0.9);
        this.prompt.show(Controls.label('F'), 'MASH — GET IT OFF YOU');
      }
      return;
    }

    if (this.state === 'struggle') {
      if (!player.alive) return this.letGo();
      e.position.set(WALL_AT.x - REACH, 0, WALL_AT.z);
      this.place(e);
      e.setWalk(0);
      p.x = WALL_AT.x;
      p.z = WALL_AT.z;
      if (input.wasPressed('KeyF')) {
        this.push += PRESS * (this.push > 0.75 ? 0.8 : 1);
        this.jolt = Math.max(this.jolt, 0.45);
        this.strain -= 1;
        if (this.strain <= 0) {
          this.strain = 4;
          audio.effortGrunt(0.6);
        } else audio.scuff();
      }
      this.push = Math.max(0, this.push - dt * (0.2 + 0.1 * this.push));
      this.beat -= dt;
      if (this.beat <= 0) {
        this.beat = 0.62 + 0.3 * this.push;
        audio.heartbeat();
      }
      // Left alone long enough, it gets there: a cut, never the end of him
      if (this.push <= 0.02) this.nick += dt;
      if (this.nick > 1.3) {
        this.nick = 0;
        this.push = 0.4;
        this.jolt = 1;
        audio.knifeStab();
        if (player.health > 1) player.hit(e.name, e.position);
        this.prompt.show(Controls.label('F'), 'MASH — GET IT OFF YOU');
      }
      this.wrestle(dt);
      if (this.push >= 1) {
        this.state = 'open';
        this.t = 0;
        this.jolt = 0.8;
        audio.punchSwish();
        audio.timeSlow();
        audio.enemyGrunt('strain');
        this.dropBlade();
        this.prompt.show(Controls.label('H'), 'MELEE — HIT HIM');
      }
      return;
    }

    if (this.state === 'open') {
      if (!player.alive) return this.letGo();
      // Knocked wide, off balance, a long half-second of it
      const s = dt * 0.35;
      const k = smooth(this.t / 0.5);
      e.position.set(WALL_AT.x - REACH - 0.34 * k, 0, WALL_AT.z);
      this.place(e);
      e.pose = {
        handR: V(0.1 + 0.44 * k, 1.5 + 0.02 * Math.sin(this.t * 3), -0.24 + 0.26 * k),
        handL: V(-0.12 - 0.3 * k, 1.36 - 0.1 * k, -0.5 + 0.34 * k),
        curl: 0.3,
        lean: -0.1 + 0.34 * k,
        shift: V(0.02 * k, 0, 0.1 * k),
        stance: 0.5 * k,
        twist: -0.25 * k,
        head: new THREE.Euler(0.2 * k, 0.3 * k, 0.1 * k)
      };
      void s;
      if (input.wasPressed('KeyH')) {
        this.prompt.hit();
        audio.timeSnap();
        this.state = 'strike';
        this.t = 0;
        this.hands.visible = false;
        e.pose = null;
        player.cinematic = false;
        this.h.strike(e);
      } else if (this.t > 5) {
        // Didn't take it: he comes back on
        this.state = 'struggle';
        this.t = 0;
        this.push = 0.62;
        this.jolt = 0.8;
        audio.timeSnap();
        audio.enemyGrunt('strain');
        audio.punchImpact(false);
        this.dropped = false;
        this.takeBlade();
        this.prompt.show(Controls.label('F'), 'MASH — GET IT OFF YOU');
      }
      return;
    }

    if (this.state === 'strike' && this.t > 0.9 && !e.alive) {
      this.state = 'done';
      this.h.after();
    }
  }

  private place(e: Enemy): void {
    e.yaw = HIS_YAW;
    e.root.position.copy(e.position);
    e.root.rotation.y = e.yaw;
  }

  /** Knife hand against two of Ravi's: where `push` has got it. */
  private wrestle(dt: number): void {
    void dt;
    const t = this.t;
    const k = this.push;
    const w = 0.012 + 0.012 * (1 - k);
    const wx = Math.sin(t * 17) * w + Math.sin(t * 29) * w * 0.5;
    const wy = Math.sin(t * 21 + 1) * w;
    this.stab(this.enemy, k, 0, wx, wy);
    this.enemy.pose = {
      handR: V(0.17 + 0.07 * k, 1.66, -0.34 + 0.1 * k),
      handL: V(-0.13 + wx * 0.4, 1.37, -0.55),
      palmL: V(0.5, 0, -0.85).normalize(),
      thumbL: V(0.5, 0.8, 0).normalize(),
      elbow: V(0.9, -0.35, 0.1),
      curl: 0.92,
      lean: -0.3 + 0.16 * k + 0.02 * Math.sin(t * 13),
      shift: V(wx * 0.5, 0, -0.13 + 0.1 * k),
      stance: 0.5,
      crouch: 0.08,
      head: new THREE.Euler(-0.02 + 0.03 * Math.sin(t * 11), 0.1 * Math.sin(t * 2.2), 0.09 * Math.sin(t * 3.1))
    };
  }

  /**
   * His knife arm, exactly: fist up beside Ravi's face, the blade coming out
   * of the bottom of it and at him, the elbow out and low so the forearm
   * stands up between them to be got hold of. `raise` has it back over his
   * own shoulder, on the way in.
   */
  private stab(e: Enemy, k: number, raise: number, wx: number, wy: number): void {
    const o = e.position;
    // (his body's frame: out ahead of him, up, and out to his right)
    const at = V(o.x + 0.36 - 0.12 * k - 0.3 * raise, o.y + 1.67 + 0.05 * k + 0.24 * raise + wy, o.z + 0.13 + 0.1 * k + 0.1 * raise + wx);
    const eye = this.h.player.eyePosition();
    // A point a hand's breadth in front of Ravi's eyes and just past the middle, so the blade's seen all along its length
    const thumb = at.clone().sub(V(eye.x - 0.12, eye.y - 0.03, eye.z - 0.05)).normalize();
    if (raise > 0) thumb.lerp(V(-0.25, 0.9, 0.2), raise * 0.7).normalize();
    // The hand carries on up the line of the forearm, square to the grip
    const along = V(0.33, 0.76, -0.56);
    along.addScaledVector(thumb, -along.dot(thumb)).normalize();
    const palm = new THREE.Vector3().crossVectors(thumb, along).normalize();
    e.armGoal.R = { at, thumb, palm, pole: V(-0.1, -0.75, 0.75).normalize(), curl: 1 };
  }

  /** The knife in his fist. */
  private takeBlade(): void {
    this.held.removeFromParent();
    this.held.scale.setScalar(1);
    this.enemy.holdProp(this.held, 0);
  }

  private dropBlade(): void {
    this.dropped = true;
    delete this.enemy.armGoal.R;
    this.h.scene.attach(this.held);
    this.bladeV.set(-0.4, 1.2, -1.1);
    this.h.audio.pistolClatter(1.5);
  }

  /** After the player's own update has put the camera down: what the struggle does to it, and the hands. */
  late(dt: number): void {
    const { player } = this.h;
    const e = this.enemy;
    // The knife: in his fist, its point at Ravi's face; then on its way to the floor
    if (this.held.visible) {
      if (this.dropped) {
        if (this.held.position.y > 0.012) {
          this.bladeV.y -= 9.8 * dt * (this.state === 'open' ? 0.35 : 1);
          this.held.position.addScaledVector(this.bladeV, dt * (this.state === 'open' ? 0.35 : 1));
          this.held.rotation.x += dt * 5;
          this.held.rotation.y += dt * 3;
          if (this.held.position.y <= 0.012) {
            this.held.position.y = 0.01;
            this.held.rotation.set(0, 0.7, 0);
            this.h.audio.pistolClatter(1);
          }
        }
      }
    }
    if (!this.active) {
      this.hands.visible = false;
      return;
    }
    this.jolt = Math.max(0, this.jolt - dt * 3.2);
    const cam = player.camera;
    const t = this.t;
    const j = this.jolt * this.jolt;
    const fight = this.state === 'struggle' ? 1 : 0.25;
    cam.position.x += 0.05 * j;
    cam.position.y += 0.035 * fight + 0.008 * Math.sin(t * 19) * fight - 0.03 * j;
    cam.position.z += 0.012 * Math.sin(t * 14) * fight;
    cam.rotation.z += 0.05 * Math.sin(t * 2.4) * fight + 0.07 * j * Math.sin(t * 40) + 0.03;
    cam.rotation.x += 0.012 * Math.sin(t * 17) * fight + 0.05 * j;
    cam.rotation.y += 0.014 * Math.sin(t * 11) * fight;
    cam.updateMatrixWorld(true);

    // Ravi's hands: up out of the bottom of the frame and on to the wrist, both of them; then thrown wide
    const on = this.state === 'burst' ? smooth((this.t - 0.22) / 0.2) : this.state === 'struggle' ? 1 : 1 - smooth(this.t / 0.28);
    this.hands.visible = on > 0.02;
    if (on <= 0.02) return;
    const m = cam.matrixWorld.elements;
    const eye = V(m[12], m[13], m[14]);
    const fwd = V(-m[8], 0, -m[10]).normalize();
    const right = V(-fwd.z, 0, fwd.x);
    const up = V(0, 1, 0);
    const K = e.rightHandWorld();
    const mix = (a: number, b: number, c: number): THREE.Vector3 => new THREE.Vector3().addScaledVector(right, a).addScaledVector(up, b).addScaledVector(fwd, c);
    const lowL = eye.clone().add(mix(-0.26, -0.62, 0.2));
    const lowR = eye.clone().add(mix(0.26, -0.62, 0.2));
    // His forearm stands up between them, a little to Ravi's left. A hand round it from either side, the way you'd hold a post
    // that was falling on you: the right just under the wrist, the left below that; palms on the sides of it, the fingers
    // round the back, the heels of the hands shoving it off him
    const A = K.clone().sub(e.boneWorld('LowerArm_R')).normalize();
    const hold = (s: number, down: number): { wrist: THREE.Vector3; along: THREE.Vector3; palm: THREE.Vector3 } => {
      const palm = mix(-s * 0.85, 0, 0.5);
      palm.addScaledVector(A, -palm.dot(A)).normalize();
      const along = new THREE.Vector3().crossVectors(A, palm).normalize();
      if (along.dot(fwd) < 0) along.negate();
      const wrist = K.clone().addScaledVector(A, -down).addScaledVector(palm, -0.062).addScaledVector(along, -0.082);
      return { wrist, along, palm };
    };
    const gl = hold(-1, 0.155);
    const gr = hold(1, 0.06);
    const wl = gl.wrist;
    const wr = gr.wrist;
    if (this.state === 'open') {
      wl.add(mix(-0.2, -0.05, 0.05).multiplyScalar(1 - on));
      wr.add(mix(-0.05, -0.1, 0).multiplyScalar(1 - on));
    }
    const shape = mixShape(HAND_OPEN, HAND_HOOK, smooth(on * 1.3 - 0.3));
    this.hands.hand('l', { wrist: lowL.lerp(wl, on), along: mix(0.1, 0.6, 0.7).lerp(gl.along, on).normalize(), palm: mix(0.86, -0.42, 0).lerp(gl.palm, on).normalize(), shape, lean: 0.1 });
    this.hands.hand('r', { wrist: lowR.lerp(wr, on), along: mix(-0.1, 0.6, 0.7).lerp(gr.along, on).normalize(), palm: mix(-0.86, -0.4, 0).lerp(gr.palm, on).normalize(), shape, lean: 0.1 });
    this.hands.update();
  }

  private letGo(): void {
    this.prompt.hide();
    this.hands.visible = false;
    delete this.enemy.armGoal.R;
    this.h.player.cinematic = false;
    this.state = 'done';
  }

  /** Slow while he's open to be hit. */
  get slow(): number {
    return this.state === 'open' ? 0.35 : 1;
  }

  dispose(): void {
    this.prompt.destroy();
    this.hands.dispose();
  }
}
