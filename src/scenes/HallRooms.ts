import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { HallwayData, RoomLight } from '../environment/OfficeHallwayBuilder';

/** What a tube that's going does with itself. */
interface Tube {
  room: RoomLight;
  /** What's left of it: how long at each brightness, one after another. */
  plan: [number, number][];
  buzz: boolean;
}

/**
 * HallRooms — the lights in the rooms off level two's hallways. The staff in
 * there have them off. Two of the rooms have a tube that won't stay off: it
 * catches, shows everybody up for a second or two and goes again. And the
 * one room somebody has left lit goes dark as Ravi gets to it.
 */
export class HallRooms {
  private tubes: Tube[] = [];
  /** The lit room: 1 lit, 0 switched off; seconds since that changed. */
  private hr = 1;
  private hrT = 9;
  private t = 0;
  private readonly slat: THREE.Color;
  private readonly tubeOff = new THREE.Color(0x20262a);
  private readonly tubeOn = new THREE.Color(0xf4fbff);

  constructor(private hall: HallwayData, private audio: AudioManager) {
    this.slat = hall.glowSlats.emissive.clone();
    hall.rooms.filter((r) => r.kind === 'failing').forEach((room, i) => this.tubes.push({ room, plan: [[1.2 + i * 2.5, 0]], buzz: false }));
    for (const r of hall.rooms) this.apply(r, 0);
  }

  /** Is there a light on in the room behind this window, this moment? */
  lit(window: THREE.Vector3): boolean {
    return this.hall.rooms.some((r) => r.k > 0.5 && r.window.distanceToSquared(window) < 9);
  }

  /** Catch, stutter, hold a bit, stutter out, and a while of nothing. */
  private replan(tube: Tube): void {
    const r = Math.random;
    const p: [number, number][] = [];
    for (let i = 0, n = 2 + Math.floor(r() * 4); i < n; i++) p.push([0.03 + r() * 0.05, 0.35 + r() * 0.5], [0.04 + r() * 0.14, 0]);
    if (r() < 0.75) {
      p.push([0.5 + r() * 1.7, 1]);
      for (let i = 0, n = 1 + Math.floor(r() * 3); i < n; i++) p.push([0.05 + r() * 0.06, 0.08], [0.05 + r() * 0.16, 0.8]);
    }
    p.push([2.2 + r() * 4.2, 0]);
    tube.plan = p;
  }

  private apply(room: RoomLight, k: number): void {
    room.k = k;
    room.shade.opacity = room.off + (room.on - room.off) * k;
    room.lamp.intensity = room.lampOff + (room.lampOn - room.lampOff) * k;
    room.tube?.color.lerpColors(this.tubeOff, this.tubeOn, k);
  }

  update(dt: number, eye: THREE.Vector3): void {
    this.t += dt;
    for (const tube of this.tubes) {
      const now = tube.plan[0];
      now[0] -= dt;
      if (now[0] <= 0) {
        tube.plan.shift();
        if (!tube.plan.length) this.replan(tube);
        const [secs, k] = tube.plan[0];
        const d = Math.hypot(tube.room.window.x - eye.x, tube.room.window.z - eye.z);
        if (k > 0.3 && d < 9) this.audio.fluorescentBuzz(Math.min(0.9, secs + 0.05), 0.2 * (1 - d / 9));
      }
      const k = tube.plan[0][1];
      // (a tube held on isn't steady: a hum in the light)
      this.apply(tube.room, k * (0.94 + 0.06 * Math.sin(this.t * 61)));
    }

    // The room with its light on: whoever's in there hears him and goes for the switch
    const h = this.hall;
    const d = Math.hypot(h.glowAt.x - eye.x, h.glowAt.z - eye.z);
    this.hrT += dt;
    if (this.hr && d < 4.6 && this.hrT > 1) {
      this.hr = 0;
      this.hrT = 0;
      this.audio.vendClick();
    } else if (!this.hr && d > 10 && this.hrT > 5) {
      this.hr = 1;
      this.hrT = 0;
    }
    const s = h.shadow;
    s.mesh.visible = !!this.hr;
    const f = this.hr ? (Math.sin(this.t * 1.7) + Math.sin(this.t * 7.3) > 1.72 ? 0.35 : 1) : 0.035;
    h.glow.color.setRGB(0.82 * f, 0.6 * f, 0.36 * f);
    h.glowSlats.emissive.copy(this.slat).multiplyScalar(this.hr ? f : 0);
    if (!this.hr) return;
    // The one going up and down in there
    const t = this.t;
    const u = (Math.sin(t * 0.62) + Math.sin(t * 0.62 * 3) / 14 + 1.07) / 2.14;
    s.mesh.position.x = s.x0 + (s.x1 - s.x0) * u;
    s.mesh.position.y = 1.5 + 0.018 * Math.sin(t * 5.6);
    s.mesh.scale.x = Math.cos(t * 0.62) > 0 ? 1 : -1;
  }
}
