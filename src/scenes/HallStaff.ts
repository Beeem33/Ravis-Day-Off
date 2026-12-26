import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import type { AudioManager } from '../core/AudioManager';
import type { HallwayData, StaffSpot } from '../environment/OfficeHallwayBuilder';
import { handPhone, type Pose } from './StaffPoses';
import { HallRooms } from './HallRooms';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const PALM_OUT = { palm: V(0, 0, -1), r: V(-1, 0, 0), l: V(1, 0, 0) };

interface Hider {
  e: Enemy;
  spot: StaffSpot;
  ph: number;
  /** 0..1, whatever the job blends on: the blinds up, down behind the table, the arm up. */
  k: number;
  want: number;
  /** Seconds in the state they're in; and to the next thing they do. */
  t: number;
  next: number;
  said: boolean;
  /** 0..1: still down from ducking. */
  low: number;
}

/**
 * HallStaff — the coworkers who didn't get out, in the dark rooms off level
 * two's hallways. Nobody runs anywhere: one pulls the blinds up for a look
 * under them and lets go of the cord when he's looked at, one's got his weight against the
 * chairs, one keeps coming up from behind a table to see, one at the glass
 * wants him to be quiet and go on, two are on the floor with a phone, one
 * drops out of sight as he comes round the corner, and one in the hallway
 * itself has been shot.
 *
 * All held poses; the scene draws them and takes the bullets.
 */
export class HallStaff {
  readonly people: Enemy[] = [];
  private hiders: Hider[] = [];
  private t = 0;
  private whisper = 3;
  private static lookAt = new THREE.Vector3();
  private rooms: HallRooms;
  /** The blinds: how far up the rail is, how fast it's coming down, how far up they go this time, how long since they were let go. */
  private lift = 0;
  private fall = 0;
  private rise = 0.56;
  private since = 9;

  constructor(
    scene: THREE.Scene,
    private hall: HallwayData,
    private audio: AudioManager,
    private say: (who: string, text: string, seconds?: number) => void
  ) {
    this.rooms = new HallRooms(hall, audio);
    const names: Record<StaffSpot['job'], string> = {
      peek: 'ANIL — PAYROLL', brace: 'STAFF', under: 'STAFF', shush: 'FARAH — FACILITIES', huddle: 'STAFF', phone: 'STAFF', dive: 'STAFF', wounded: 'DEV — ACCOUNTS', pace: 'STAFF'
    };
    hall.staff.forEach((spot, i) => {
      const e = new Enemy(spot.pos.clone(), spot.yaw, i + 11, { name: names[spot.job], civilian: true });
      scene.add(e.root);
      e.setScared();
      e.naturalArms = true;
      if (spot.job === 'wounded') e.setSlumped(true);
      if (spot.job === 'huddle' || spot.job === 'phone') e.setKneeling(true);
      if (spot.job === 'phone') {
        e.holdProp(handPhone(), 0.03, 'R');
      }
      if (spot.job === 'wounded') {
        const stain = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.24), new THREE.MeshStandardMaterial({ color: 0x6e0a0a, roughness: 0.6 }));
        stain.position.set(0.03, -0.12, -0.16);
        e.addChestPatch(stain);
      }
      this.people.push(e);
      this.hiders.push({ e, spot, ph: i * 1.9, k: 0, want: 0, t: 3, next: 2 + i * 0.7, said: false, low: 0 });
    });
  }

  /** Is he turned to look at this window, near enough to see in? */
  private looked(h: Hider, eye: THREE.Vector3, yaw: number, within: number, cone = 0.8): boolean {
    const w = h.spot.window;
    if (!w) return false;
    const dx = w.x - eye.x;
    const dz = w.z - eye.z;
    const d = Math.hypot(dx, dz);
    return d < within && (d < 0.4 || (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d > cone);
  }

  update(dt: number, eye: THREE.Vector3, yaw: number): void {
    this.t += dt;
    const t = this.t;
    let nearest = 99;
    for (const h of this.hiders) {
      const { e, spot, ph } = h;
      const at = spot.window ?? spot.pos;
      const d = Math.hypot(at.x - eye.x, at.z - eye.z);
      // Out of the way round a corner, they don't need drawing at all
      e.root.visible = d < 24 || !e.alive;
      if (e.alive && spot.job !== 'wounded') nearest = Math.min(nearest, d);
      if (!e.root.visible) continue;
      if (e.alive) {
        h.t += dt;
        e.pose = this.pose(h, dt, d, eye, yaw);
        const near = d < (spot.job === 'peek' ? 12 : 9) && spot.job !== 'huddle';
        if (near) e.setHeadLook(HallStaff.lookAt.copy(eye).clone());
        else e.setHeadLook(null);
      } else h.want = 0;
      if (spot.job === 'peek') this.workBlinds(h, dt);
      e.update(dt);
      void ph;
    }
    // Whispering behind the glass
    this.whisper -= dt;
    if (this.whisper <= 0) {
      this.whisper = 2.2 + Math.random() * 3.5;
      if (nearest < 8) this.audio.murmur(6 + nearest, Math.random() < 0.5);
    }
    this.rooms.update(dt, eye);
  }

  /** The blinds go up hand over hand while he's got the cord, and drop the moment he hasn't. */
  private workBlinds(h: Hider, dt: number): void {
    this.since += dt;
    if (h.want > 0.5 && h.e.alive) {
      this.fall = 0;
      this.lift = this.rise * h.k * h.k * (3 - 2 * h.k);
    } else if (this.lift > 0 || this.fall < 0) {
      if (this.since > 5) this.since = 0;
      this.fall += 11 * dt;
      this.lift -= this.fall * dt;
      if (this.lift <= 0) {
        this.lift = 0;
        // (off the sill, once or twice)
        this.fall = this.fall > 0.7 ? -this.fall * 0.2 : 0;
        if (this.fall < 0) this.lift = 0.0001;
      }
    }
    const pulling = h.want > 0.5 && h.k > 0.02 && h.k < 0.98 ? 0.012 * Math.sin(h.k * 21) : 0;
    this.hall.peekBlinds.set(this.lift, pulling + (this.since < 1 ? 0.022 * Math.exp(-this.since * 5) * Math.sin(this.since * 34) : 0));
  }

  private pose(h: Hider, dt: number, d: number, eye: THREE.Vector3, yaw: number): Pose | null {
    const t = this.t;
    const { ph } = h;
    const shake = 0.006 * Math.sin(t * 23 + ph) + 0.004 * Math.sin(t * 31 + ph * 2);
    const breath = 0.012 * Math.sin(t * 3.1 + ph);
    const ease = (rate: number): void => {
      h.k += (h.want - h.k) * Math.min(1, dt * rate);
    };
    switch (h.spot.job) {
      case 'peek': {
        // Up go the blinds for a look out under them while Ravi's coming; let go of the moment he's near and looking
        const seen = this.looked(h, eye, yaw, 3.1, 0.86);
        if (h.want > 0.5) {
          // (his hand has to get to the cord first)
          if (h.t > 0.55) {
            if (h.k === 0) this.audio.blinds(d, true);
            h.k = Math.min(1, h.k + dt / 0.95);
          }
          if (seen && h.k > 0.3) {
            h.want = 0;
            h.t = 0;
            this.since = 0;
            this.audio.blinds(d, false);
            if (!h.said) {
              h.said = true;
              this.say('ANIL — PAYROLL', 'Nope. Nope nope nope.', 2.4);
            }
          }
        } else {
          h.k = 0;
          if (d < 11 && d > 1.2 && !seen && h.t > 2.6) {
            // Not so far up the next time, and himself lower down
            this.rise = h.said ? 0.3 : 0.56;
            h.want = 1;
            h.t = 0;
          }
        }
        const top = 2.07; // of the blinds; and 1.055 down to the rail
        const blinds = this.hall.peekBlinds;
        if (h.want < 0.5) {
          // Down under the sill, arms over his head
          const s = Math.min(1, h.t / 0.16);
          h.low = Math.max(h.low, s);
          return {
            handR: V(0.09, 1.3 - 0.02 * s + shake, -0.22),
            handL: V(-0.09, 1.3 - 0.02 * s - shake, -0.22),
            elbow: V(1, 0.1, -0.7),
            curl: 0.4,
            crouch: 0.95 * s,
            lean: -0.45 * s,
            shift: V(0, -0.06 * s, -0.08 * s),
            head: new THREE.Euler(-0.4 * s, 0, 0)
          };
        }
        // His eyes a hand's breadth under the rail
        const eyes = top - 1.055 + this.rise - 0.2;
        const crouch = THREE.MathUtils.clamp((1.56 - eyes) / 0.42, 0, 0.95);
        const up = Math.min(1, h.t / 0.5);
        h.low += ((1 - up) - h.low) * Math.min(1, dt * 12);
        const c = crouch + (0.95 - crouch) * h.low;
        return {
          // The left on the cord, going down with it; the right on the sill
          handL: V(-0.34, top - blinds.hold(this.lift), -0.38),
          palmL: V(1, 0, -0.25).normalize(),
          thumbL: V(0, 1, 0),
          handR: V(0.21, 1.05 - 0.02 * h.k, -0.3 - 0.065 * h.k),
          palmR: V(0, -0.8, -0.6).normalize(),
          thumbR: V(-1, 0, 0),
          curl: 0.7,
          crouch: c,
          lean: -0.2,
          shift: V(0, -0.02, -0.05),
          head: h.k > 0.45 && d < 12 ? undefined : new THREE.Euler(-0.05, 0.12 * Math.sin(t * 1.1), 0.1)
        };
      }
      case 'brace': {
        // His weight on the desk they've got across the door, feet back; a hand out at anyone who comes to the glass: don't
        h.want = d < 3.4 ? 1 : 0;
        ease(5);
        const push = 0.03 * Math.max(0, Math.sin(t * 1.4 + ph));
        const no = h.k > 0.6 ? 0.22 * Math.sin(t * 6.5) : 0;
        const k = h.k;
        const lit = this.rooms.lit(h.spot.window!);
        return {
          handR: V(0.22 + 0.2 * k, 0.8 + 0.42 * k, -0.53 + 0.17 * k + shake * k),
          palmR: V(0.9 * k, -0.7 * (1 - k), -0.7 + 0.25 * k).normalize(),
          thumbR: V(-1 + 0.6 * k, 0, -0.9 * k).normalize(),
          handL: V(-0.22, 0.8, -0.53),
          palmL: V(0, -0.7, -0.7).normalize(),
          thumbL: PALM_OUT.l,
          curl: 0.18,
          lean: -0.48,
          shift: V(0, -0.1 - push * 0.4, -0.2 - push),
          crouch: 0.26,
          stance: 0.6,
          // (the light coming on over him has him looking up at it)
          head: new THREE.Euler(lit && k < 0.3 ? 0.35 : 0.05, (k > 0.3 ? -0.8 : 0.25 * Math.sin(t * 0.7)) * (k > 0.3 ? k : 1) + no, 0)
        };
      }
      case 'under': {
        // Behind the table: up to see, and straight back down; down like a shot if the light catches him at it
        const seen = this.looked(h, eye, yaw, 4.6, 0.8) || this.rooms.lit(h.spot.window!);
        if (seen) h.want = 1;
        else if (h.t > h.next) {
          h.t = 0;
          h.next = h.want > 0.5 ? 1.6 + Math.random() * 1.5 : 1.3 + Math.random() * 2.4;
          h.want = h.want > 0.5 ? 0 : 1;
        }
        ease(h.want > 0.5 ? 11 : 3.5);
        const k = h.k;
        return {
          // Up, his fingers are over the edge of it; down, they're on his head
          handR: V(0.21 - 0.12 * k, 1.09 + 0.08 * k + shake * k, -0.44 + 0.19 * k),
          handL: V(-0.21 + 0.12 * k, 1.09 + 0.08 * k - shake * k, -0.44 + 0.19 * k),
          elbow: V(0.42 + 0.5 * k, -1 + 1.05 * k, 0.4 - k),
          curl: 0.55,
          crouch: 0.55 + 0.45 * k,
          lean: -0.3 - 0.35 * k,
          shift: V(shake, -0.14 * k, -0.08 - 0.08 * k),
          head: new THREE.Euler(0.12 - 0.5 * k, 0, 0)
        };
      }
      case 'shush': {
        // A finger to the lips, then away with the other hand: go on, that way
        h.want = d < 7 ? 1 : 0;
        ease(4);
        if (d < 3.4 && !h.said) {
          h.said = true;
          this.say('FARAH — FACILITIES', 'Shhh! There is one still out there.', 3);
        }
        const c = (t + ph) % 5.2;
        const sh = c < 2.6 ? 1 : 0;
        const wave = Math.sin(t * 8) * 0.09;
        h.e.fingerOut('R', sh ? 'Index' : null);
        const p: Pose = sh
          ? { handR: V(-0.035, 1.42 + shake, -0.19), palmR: V(-1, 0, 0.1).normalize(), thumbR: V(0, 0.2, 1).normalize(), curl: 0.85 }
          : { handR: V(0.34 + wave, 1.3, -0.36), palmR: V(-0.4, 0, -1).normalize(), thumbR: V(0, 1, 0), curl: 0.1 };
        return {
          ...p,
          handL: V(-0.2, 1.36 + breath, -0.46),
          palmL: PALM_OUT.palm,
          thumbL: PALM_OUT.l,
          crouch: 0.2,
          lean: -0.12,
          shift: V(0, 0, -0.07),
          head: new THREE.Euler(sh ? 0 : 0.06 * Math.sin(t * 8), 0, 0.07)
        };
      }
      case 'huddle':
        // Knees to the floor, arms round herself, rocking
        return {
          handR: V(-0.13, 0.86 + breath, -0.2),
          handL: V(0.13, 0.82 + breath, -0.22),
          curl: 0.7,
          lean: -0.42 + 0.07 * Math.sin(t * 1.9),
          shift: V(shake, -0.05, -0.16 + 0.03 * Math.sin(t * 1.9)),
          head: new THREE.Euler(-0.45 + 0.05 * Math.sin(t * 1.9), 0.2, 0)
        };
      case 'phone':
        // Whispering to somebody, a hand cupped round it
        return {
          handR: V(0.125, 1.17, -0.1),
          palmR: V(-1, 0, 0.1).normalize(),
          thumbR: V(0, 1, 0.8).normalize(),
          handL: V(-0.02, 1.07 + breath, -0.2),
          palmL: V(1, 0, 0.3).normalize(),
          thumbL: V(0, 1, 0),
          curl: 0.5,
          lean: -0.26,
          shift: V(0, 0, -0.08),
          head: new THREE.Euler(-0.12 + 0.05 * Math.sin(t * 5.2) * (Math.sin(t * 0.9) > -0.3 ? 1 : 0), 0.35 * Math.sin(t * 0.5), 0.1)
        };
      case 'dive': {
        // Hands on the glass watching for him; sees him, and is gone under the sill. Up again a while after, for a look
        const near = d < 6.8 && Math.abs(eye.z) < 1.6;
        if (h.want < 0.5 && near && (h.t > 1 || !h.said)) {
          h.want = 1;
          h.t = 0;
          if (!h.said) this.audio.scuff();
          h.said = true;
        } else if (h.want > 0.5 && h.t > 3.6 && !this.looked(h, eye, yaw, 3.6, 0.75)) {
          h.want = 0;
          h.t = 0;
        }
        const jump = h.want > 0.5 && h.t < 0.28 ? 1 : 0;
        if (!jump) h.k += (h.want - h.k) * Math.min(1, dt * (h.want > 0.5 ? 10 : 1.6));
        const k = h.k;
        const down = k > 0.35;
        h.e.setKneeling(h.want > 0.5 && !jump);
        return {
          // Flat on the glass; then over his head, folded up under the sill
          handR: jump ? V(0.24, 1.38, -0.3) : V(0.21 - 0.13 * k, 1.3 - 0.33 * k, -0.47 + 0.05 * k),
          handL: jump ? V(-0.24, 1.36, -0.3) : V(-0.21 + 0.13 * k, 1.28 - 0.31 * k, -0.47 + 0.05 * k),
          ...(down ? {} : { palmR: PALM_OUT.palm, thumbR: PALM_OUT.r, palmL: PALM_OUT.palm, thumbL: PALM_OUT.l }),
          elbow: down ? V(1, 0.1, -0.6) : undefined,
          curl: 0.1 + 0.3 * k,
          lean: jump ? 0.12 : -0.08 - 0.9 * k,
          shift: V(0, -0.2 * k, jump ? 0.06 : -0.04 - 0.26 * k),
          head: new THREE.Euler(-0.4 * k, 0, 0)
        };
      }
      case 'wounded': {
        // Sat against the wall with a hand on it; the other comes up to show him where they are
        const close = d < 3.6;
        if (close && !h.said) {
          h.said = true;
          h.want = 1;
          h.t = 0;
          this.audio.groan(0.5);
          this.say('DEV — ACCOUNTS', 'In there... five of them. Five.', 3.6);
        } else if (h.want > 0.5 && h.t > 4.4) h.want = 0;
        ease(2.6);
        const k = h.k;
        const b = 0.012 * Math.sin(t * 2.4);
        h.e.fingerOut('R', k > 0.4 ? 'Index' : null);
        return {
          handL: V(-0.02, 0.36 + b, -0.2),
          palmL: V(0.2, 0, 1).normalize(),
          thumbL: V(0, 1, 0),
          handR: k > 0.04 ? V(0.24 + 0.3 * k, 0.18 + 0.6 * k + shake * 2 * k, -0.24 + 0.02 * k) : undefined,
          palmR: k > 0.04 ? V(0, -1, 0) : undefined,
          thumbR: k > 0.04 ? V(0, 0, -1) : undefined,
          curl: 0.3 + 0.4 * k,
          // (his whole back against the wall, his head resting on it)
          lean: 0.06 + 0.01 * Math.sin(t * 2.4),
          head: k > 0.5 && h.t > 1.6 && h.t < 3.2 ? new THREE.Euler(0.05, -0.9, 0) : undefined
        };
      }
      default:
        return null;
    }
  }
}
