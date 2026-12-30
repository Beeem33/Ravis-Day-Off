import * as THREE from 'three';

/**
 * A level's lamps drawn with a handful of real lights.
 *
 * three.js shades every lit fragment against every light in the scene, so a
 * level with forty ceiling lamps pays for forty lights on every pixel of
 * every surface, even though any one room is lit by four or five of them.
 * Here the lamps the builder made are taken out of the scene and kept as
 * records; a fixed set of real PointLights (never added or removed, never
 * hidden: that would recompile every material, see MuzzleFlashPool) is
 * handed each frame to the lamps that matter from where the camera is — the
 * nearest ones in the rooms that can be seen from its room. A light that
 * changes hands fades out and back in over a few frames.
 *
 * A lamp's own light object is kept and still driven by whoever drove it (a
 * FlickeringLight writes its intensity), so flicker carries over as it was.
 */
export interface Lamp {
  src: THREE.PointLight;
  pos: THREE.Vector3;
  /** Whatever the scene tags it with (its room, say), for `update`'s filter. */
  tag: number;
  /** How long its own light has been at nothing: one switched off for good gives up its slot. */
  off?: number;
}

interface Slot {
  light: THREE.PointLight;
  owner: Lamp | null;
  next: Lamp | null;
  k: number;
}

export class LightBudget {
  readonly lamps: Lamp[] = [];
  private slots: Slot[] = [];
  private chosen = new Set<Lamp>();
  private static tmp = new THREE.Vector3();

  constructor(scene: THREE.Scene, count = 8) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      l.position.set(0, -80, 0);
      scene.add(l);
      this.slots.push({ light: l, owner: null, next: null, k: 0 });
    }
  }

  /** Take every PointLight under `root` (bar those in `keep`) into the budget. */
  adopt(root: THREE.Object3D, tagOf: (p: THREE.Vector3) => number, keep: Set<THREE.Object3D> = new Set()): void {
    root.updateMatrixWorld(true);
    const found: THREE.PointLight[] = [];
    root.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight && !keep.has(o)) found.push(o as THREE.PointLight);
    });
    for (const l of found) {
      const pos = l.getWorldPosition(new THREE.Vector3());
      l.removeFromParent();
      this.lamps.push({ src: l, pos, tag: tagOf(pos) });
    }
  }

  /**
   * Hand the lights out for this frame: the nearest lamps to `eye` that pass
   * `ok` (a room seen from the camera's room), by how far their light reaches.
   */
  update(dt: number, eye: THREE.Vector3, ok: (lamp: Lamp) => boolean): void {
    const n = this.slots.length;
    // The lamps that should be lit: nearest first, those already lit given a little grace
    const cand: { l: Lamp; s: number }[] = [];
    for (const l of this.lamps) {
      // (one that's carried about: its own object says where it's got to)
      if (l.src.userData.carried) l.pos.copy(l.src.position);
      if (!ok(l)) continue;
      // A lamp turned off (a blackout, a region the scene has switched off)
      // is no light at all; one that only flickers off keeps its place
      l.off = l.src.intensity > 0 ? 0 : (l.off ?? 0) + dt;
      if (l.off > 0.4) continue;
      const d = LightBudget.tmp.copy(l.pos).sub(eye).length();
      if (d > l.src.distance + 14) continue;
      const held = this.slots.some((s) => s.owner === l);
      // (a lamp can ask to be first in line: userData.priority, in metres)
      const pri = (l.src.userData.priority as number | undefined) ?? 0;
      cand.push({ l, s: d - l.src.distance * 0.35 - (held ? 1.5 : 0) - pri });
    }
    cand.sort((a, b) => a.s - b.s);
    this.chosen.clear();
    for (let i = 0; i < Math.min(n, cand.length); i++) this.chosen.add(cand[i].l);

    // Slots whose lamp is still wanted keep it; the rest fade out and pick up a lamp nobody has
    const unowned = [...this.chosen].filter((l) => !this.slots.some((s) => s.owner === l || s.next === l));
    for (const s of this.slots) {
      if (s.owner && this.chosen.has(s.owner)) s.next = null;
      else if (!s.next && unowned.length) s.next = unowned.shift()!;
    }
    const fade = Math.min(1, dt * 9);
    for (const s of this.slots) {
      const keepIt = s.owner && this.chosen.has(s.owner);
      if (keepIt) s.k = Math.min(1, s.k + fade);
      else {
        s.k = Math.max(0, s.k - fade);
        if (s.k <= 0) {
          s.owner = s.next;
          s.next = null;
          if (s.owner) {
            const o = s.owner;
            s.light.position.copy(o.pos);
            s.light.color.copy(o.src.color);
            s.light.distance = o.src.distance;
            s.light.decay = o.src.decay;
          } else s.light.position.set(0, -80, 0);
        }
      }
      if (s.owner) {
        s.light.color.copy(s.owner.src.color); // (a lamp may change colour: a panel going green)
        s.light.position.copy(s.owner.pos); // (or move: a lamp riding a lift)
      }
      s.light.intensity = s.owner ? s.owner.src.intensity * s.k : 0;
    }
  }

  dispose(): void {
    for (const s of this.slots) s.light.removeFromParent();
    this.slots.length = 0;
  }
}
