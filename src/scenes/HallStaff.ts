import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import type { AudioManager } from '../core/AudioManager';
import type { HallwayData, StaffSpot } from '../environment/OfficeHallwayBuilder';
import type { Pose } from './StaffPoses';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const PALM_OUT = { palm: V(0, 0, -1), r: V(-1, 0, 0), l: V(1, 0, 0) };

interface Hider {
  e: Enemy;
  spot: StaffSpot;
  ph: number;
  /** 0..1, whatever the job blends on: the blinds open, down behind the table, the arm up. */
  k: number;
  want: number;
  /** Seconds in the state they're in; and to the next thing they do. */
  t: number;
  next: number;
  said: boolean;
}

/**
 * HallStaff — the coworkers who didn't get out, in the dark rooms off level
 * two's hallways. Nobody runs anywhere: one watches through the blinds and
 * lets them snap shut when he's looked at, one's got his weight against the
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

  constructor(
    scene: THREE.Scene,
    private hall: HallwayData,
    private audio: AudioManager,
    private say: (who: string, text: string, seconds?: number) => void
  ) {
    const names: Record<StaffSpot['job'], string> = {
      peek: 'ANIL — PAYROLL', brace: 'STAFF', under: 'STAFF', shush: 'FARAH — FACILITIES', huddle: 'STAFF', phone: 'STAFF', dive: 'STAFF', wounded: 'DEV — ACCOUNTS', pace: 'STAFF'
    };
    hall.staff.forEach((spot, i) => {
      const e = new Enemy(spot.pos.clone(), spot.yaw, i + 11, { name: names[spot.job], civilian: true });
      scene.add(e.root);
      e.setScared();
      if (spot.job === 'wounded') e.setSlumped(true);
      if (spot.job === 'huddle' || spot.job === 'phone') e.setKneeling(true);
      if (spot.job === 'phone') {
        const p = new THREE.Group();
        p.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.145, 0.009), new THREE.MeshLambertMaterial({ color: 0x15171a })));
        const s = new THREE.Mesh(new THREE.PlaneGeometry(0.062, 0.13), new THREE.MeshBasicMaterial({ color: 0xa8d4ff }));
        s.position.z = 0.0055;
        p.add(s);
        e.holdProp(p, 0.03, 'R');
      }
      if (spot.job === 'wounded') {
        const stain = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.24), new THREE.MeshStandardMaterial({ color: 0x6e0a0a, roughness: 0.6 }));
        stain.position.set(0.03, -0.12, -0.16);
        e.addChestPatch(stain);
      }
      this.people.push(e);
      this.hiders.push({ e, spot, ph: i * 1.9, k: 0, want: 0, t: 3, next: 2 + i * 0.7, said: false });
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
        const near = d < 9 && spot.job !== 'huddle';
        if (near) e.setHeadLook(HallStaff.lookAt.copy(eye).clone());
        else e.setHeadLook(null);
      } else if (spot.job === 'peek') h.k = Math.max(0, h.k - dt * 8);
      if (spot.job === 'peek') this.hall.peekBlinds.morphTargetInfluences![0] = h.k * h.k * (3 - 2 * h.k);
      e.update(dt);
      void ph;
    }
    // Whispering behind the glass
    this.whisper -= dt;
    if (this.whisper <= 0) {
      this.whisper = 2.2 + Math.random() * 3.5;
      if (nearest < 8) this.audio.murmur(6 + nearest, Math.random() < 0.5);
    }
    // The one going up and down behind the lit blinds
    const s = this.hall.shadow;
    const u = (Math.sin(t * 0.62) + Math.sin(t * 0.62 * 3) / 14 + 1.07) / 2.14;
    s.mesh.position.x = s.x0 + (s.x1 - s.x0) * u;
    s.mesh.position.y = 1.5 + 0.018 * Math.sin(t * 5.6);
    s.mesh.scale.x = Math.cos(t * 0.62) > 0 ? 1 : -1;
    const f = Math.sin(t * 1.7) + Math.sin(t * 7.3) > 1.72 ? 0.35 : 1;
    this.hall.glow.color.setRGB(0.82 * f, 0.6 * f, 0.36 * f);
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
        // Two fingers in the blinds: open while he's coming, shut the moment he's near and looking
        const seen = this.looked(h, eye, yaw, 2.45, 0.86);
        if (h.want > 0.5 ? seen : false) {
          h.want = 0;
          h.t = 0;
          this.audio.magOut(); // (the slats clacking to)
          if (!h.said) {
            h.said = true;
            this.say('ANIL — PAYROLL', 'Nope. Nope nope nope.', 2.4);
          }
        } else if (h.want < 0.5 && d < 11 && d > 1.2 && !seen && h.t > 2.2) {
          h.want = 1;
          h.t = 0;
        }
        h.k += (h.want - h.k) * Math.min(1, dt * (h.want > 0.5 ? 4 : 22));
        const k = h.k;
        return {
          handR: V(0.075 + 0.05 * (1 - k), 1.53 - 0.32 * (1 - k), -0.33 + 0.12 * (1 - k)),
          palmR: V(0, -0.3, -1).normalize(),
          thumbR: V(-1, 0, 0),
          handL: V(-0.16, 1.12 + breath, -0.2),
          curl: 0.3,
          elbow: V(1, -0.5, 0),
          crouch: 0.35 * (1 - k),
          shift: V(0, 0.0, -0.05 * k + 0.06 * (1 - k)),
          head: new THREE.Euler(0.02, 0, 0.09 * Math.sin(t * 0.8) * k)
        };
      }
      case 'brace': {
        // His weight on the pile, feet back, and a hand out at anyone who comes to the glass: don't
        h.want = d < 3.4 ? 1 : 0;
        ease(5);
        const push = 0.03 * Math.max(0, Math.sin(t * 1.4 + ph));
        const no = h.k > 0.6 ? 0.22 * Math.sin(t * 6.5) : 0;
        return {
          handR: V(0.22 + 0.16 * h.k, 1.18 + 0.2 * h.k, -0.5 - push + 0.1 * h.k + shake),
          ...(h.k > 0.5 ? { palmR: PALM_OUT.palm, thumbR: PALM_OUT.r } : { palmR: V(0, 0, -1), thumbR: V(-1, 0, 0) }),
          handL: V(-0.2, 1.02, -0.52 - push),
          palmL: PALM_OUT.palm,
          thumbL: PALM_OUT.l,
          curl: 0.12,
          lean: -0.38,
          shift: V(0, -0.05, -0.16 - push),
          crouch: 0.32,
          stance: 0.7,
          head: new THREE.Euler(-0.1, (h.k > 0.3 ? -0.75 : 0.25 * Math.sin(t * 0.7)) * (h.k > 0.3 ? h.k : 1) + no, 0)
        };
      }
      case 'under': {
        // Behind the table: up to see, and straight back down
        const seen = this.looked(h, eye, yaw, 4.6, 0.8);
        if (seen) h.want = 1;
        else if (h.t > h.next) {
          h.t = 0;
          h.next = h.want > 0.5 ? 1.6 + Math.random() * 1.5 : 1.3 + Math.random() * 2.4;
          h.want = h.want > 0.5 ? 0 : 1;
        }
        ease(h.want > 0.5 ? 11 : 3.5);
        const low = 0.55 + 0.45 * h.k;
        return {
          handR: V(0.2, 1.1 - 0.1 * h.k, -0.33),
          handL: V(-0.2, 1.1 - 0.1 * h.k, -0.33),
          palmR: V(0, -0.4, -1).normalize(),
          thumbR: V(-1, 0, 0),
          palmL: V(0, -0.4, -1).normalize(),
          thumbL: V(1, 0, 0),
          curl: 0.55,
          crouch: low,
          lean: -0.3 - 0.35 * h.k,
          shift: V(shake, -0.14 * h.k, -0.12 - 0.1 * h.k),
          head: new THREE.Euler(0.12 - 0.5 * h.k, 0, 0)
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
        const p: Pose = sh
          ? { handR: V(0.025, 1.515 + shake, -0.18), palmR: V(-1, 0, 0), thumbR: V(0, 0.2, 1).normalize(), curl: 0.7 }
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
          handR: V(0.115, 1.12, -0.05),
          palmR: V(-1, 0, 0),
          thumbR: V(0, 1, 0),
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
        const e = h.e;
        // (below the sill nobody sees his feet)
        e.position.y = -0.52 * h.k;
        e.root.position.y = e.position.y;
        return {
          handR: jump ? V(0.2, 1.5, -0.24) : V(0.21, 1.32, -0.42 + 0.2 * h.k),
          handL: jump ? V(-0.2, 1.5, -0.24) : V(-0.21, 1.3, -0.42 + 0.2 * h.k),
          palmR: PALM_OUT.palm,
          thumbR: PALM_OUT.r,
          palmL: PALM_OUT.palm,
          thumbL: PALM_OUT.l,
          curl: 0.1,
          crouch: 0.9 * h.k,
          lean: jump ? 0.18 : -0.08 - 0.4 * h.k,
          shift: V(0, 0, jump ? 0.08 : -0.04),
          head: new THREE.Euler(-0.3 * h.k, 0, 0)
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
        return {
          handL: V(-0.02, 0.36 + b, -0.2),
          palmL: V(0.2, 0, 1).normalize(),
          thumbL: V(0, 1, 0),
          handR: k > 0.04 ? V(0.24 + 0.3 * k, 0.18 + 0.6 * k + shake * 2 * k, -0.24 + 0.02 * k) : undefined,
          palmR: k > 0.04 ? V(0, -1, 0) : undefined,
          thumbR: k > 0.04 ? V(0, 0, -1) : undefined,
          curl: 0.3,
          head: k > 0.5 && h.t > 1.6 && h.t < 3.2 ? new THREE.Euler(0.05, -0.9, 0) : undefined
        };
      }
      default:
        return null;
    }
  }
}
