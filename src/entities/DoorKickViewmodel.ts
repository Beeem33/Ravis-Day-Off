import * as THREE from 'three';
import type { FPSPlayer } from './FPSPlayer';
import { FirstPersonLegs } from './RaviVisual';

/**
 * DoorKickViewmodel — a front kick, straight through a shut door: the right
 * knee comes up into frame, the boot snaps out flat into the door at the
 * height of its lock, stops dead, and comes back down. The camera dips to
 * watch the foot go and takes the jolt of it landing.
 *
 * The scene says what's kicked: it gets `onImpact` the instant the boot
 * lands, and calls applyCamera() right after player.update().
 */
export class DoorKickViewmodel {
  readonly root = new THREE.Group();
  private leg = new THREE.Group();
  private knee = new THREE.Group();
  private legs: FirstPersonLegs;
  active = false;
  private t = 0;
  private hit = false;
  onImpact: (() => void) | null = null;

  static readonly CHAMBER_T = 0.15;
  static readonly IMPACT_T = 0.27;
  static readonly TOTAL_T = 0.78;

  /** `high`: a big one, his whole leg up in front of him, held on the door a beat, the camera down to watch it. */
  constructor(camera: THREE.PerspectiveCamera, private high = false) {
    camera.add(this.root);
    this.root.visible = false;
    const denim = new THREE.MeshStandardMaterial({ color: 0x415270, roughness: 0.92, emissive: 0x0a0e16 });
    const boot = new THREE.MeshStandardMaterial({ color: 0x2c2724, roughness: 0.7, emissive: 0x0a0908 });
    const sole = new THREE.MeshStandardMaterial({ color: 0x494949, roughness: 0.95, emissive: 0x0b0b0b });
    // The box leg the real one rides: built along -Z from the hip, so rotation.x swings it up
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.15, 0.44), denim);
    thigh.position.set(0, 0, -0.22);
    this.leg.add(thigh);
    this.knee.position.set(0, 0, -0.44);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.125, 0.42), denim);
    shin.position.set(0, 0, -0.21);
    this.knee.add(shin);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.115, 0.27), boot);
    shoe.position.set(0, -0.012, -0.55);
    this.knee.add(shoe);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.03, 0.28), sole);
    tread.position.set(0, -0.062, -0.555);
    this.knee.add(tread);
    this.leg.add(this.knee);
    this.leg.position.set(0.1, -0.26, 0.1);
    this.root.add(this.leg);
    this.root.traverse((o) => {
      o.frustumCulled = false;
    });
    this.legs = new FirstPersonLegs(this.root, camera, 0x0a0e16).set('r', this.leg, () => this.knee.rotation.x).lengthen(1.15);
    this.legs.replaces(denim, boot, sole);
  }

  start(): boolean {
    if (this.active) return false;
    this.active = true;
    this.hit = false;
    this.t = 0;
    this.root.visible = true;
    return true;
  }

  get engaged(): boolean {
    return this.active;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    const t = this.t;
    const D = DoorKickViewmodel;
    const ease = (x: number): number => x * x * (3 - 2 * x);
    const up = this.high ? 0.2 : 0;
    const HOLD = this.high ? 0.22 : 0.12;
    const c01 = (x: number): number => Math.min(1, Math.max(0, x));
    let hip: number;
    let knee: number;
    if (t < D.CHAMBER_T) {
      // The knee up, tucked
      const k = ease(c01(t / D.CHAMBER_T));
      hip = -1.5 + 0.85 * k;
      knee = 0.5 + 1.4 * k;
    } else if (t < D.IMPACT_T) {
      // The snap: the hip drives on and the knee straightens late, the sole flat to the door
      const k = c01((t - D.CHAMBER_T) / (D.IMPACT_T - D.CHAMBER_T));
      const late = ease(c01((k - 0.25) / 0.75));
      hip = -0.65 + 0.42 * ease(k);
      knee = 1.9 - 1.84 * late;
    } else if (t < D.IMPACT_T + HOLD) {
      // Stopped dead on it; it gives, the knee gives a little
      if (!this.hit) {
        this.hit = true;
        this.onImpact?.();
      }
      const k = ease(c01((t - D.IMPACT_T) / HOLD));
      hip = -0.23 - 0.12 * k;
      knee = 0.06 + 0.4 * k;
    } else {
      // Back down under him
      const k = ease(c01((t - D.IMPACT_T - HOLD) / (D.TOTAL_T - D.IMPACT_T - HOLD)));
      hip = -0.35 - 1.15 * k;
      knee = 0.46 - 0.1 * k;
    }
    // (the higher kick: the hip on up as the foot goes out, and down with it again)
    const lift = up * ease(c01(t / D.IMPACT_T)) * (1 - ease(c01((t - D.IMPACT_T - HOLD) / 0.25)));
    this.leg.rotation.set(hip + lift, -0.05, -0.03);
    this.knee.rotation.x = knee;
    this.legs.update();
    if (t >= D.TOTAL_T) {
      this.active = false;
      this.root.visible = false;
    }
  }

  /** The dip to watch the boot, the drive into it, the jolt. Call right after player.update(). */
  applyCamera(player: FPSPlayer): void {
    if (!this.active) return;
    const t = this.t;
    const D = DoorKickViewmodel;
    const s = Math.sin(Math.min(1, t / D.TOTAL_T) * Math.PI);
    const pitch = -(this.high ? 0.42 : 0.16) * s;
    const drive = t > D.CHAMBER_T && t < D.IMPACT_T + 0.1 ? 0.05 : 0;
    const jolt = t > D.IMPACT_T && t < D.IMPACT_T + 0.16 ? Math.sin((t - D.IMPACT_T) * 70) * (1 - (t - D.IMPACT_T) / 0.16) * 0.02 : 0;
    const cam = player.camera;
    cam.position.y += -0.04 * s + jolt;
    cam.translateZ(-drive);
    cam.rotation.set(player.pitch + pitch, player.yaw, jolt * 2);
  }
}
