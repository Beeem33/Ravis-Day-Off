import * as THREE from 'three';
import { FirstPersonArms, RaviRig, RaviVisual, grip, mixShape, type HandShape } from './RaviVisual';
import type { Crawler } from './Crawler';

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Clamped round something the size of its skull, knuckles up. */
const CLUTCH: HandShape = { fingers: [[26, 34, 22], [24, 36, 24], [28, 38, 26], [34, 40, 28]], thumb: [0.15, 0.25, 0.3], spread: 9 };
/** Off it, clawing for a new hold. */
const CLAW: HandShape = { fingers: [[4, 18, 12], [2, 18, 14], [4, 20, 14], [8, 24, 16]], thumb: [-0.1, 0.1, 0.1], spread: 15 };

/**
 * Where his hands get hold of it, in its head's own frame for its +x side
 * (his right as it faces him): the side of its skull, up under its jaw, the
 * root of a mandible. `palm`: which way his hand faces there.
 */
const HOLDS: { at: [number, number, number]; palm: [number, number, number]; roll: number }[] = [
  { at: [0.105, 0.015, 0.13], palm: [-1, -0.1, 0], roll: 0 },
  { at: [0.075, -0.085, 0.12], palm: [-0.55, 0.85, 0], roll: 0.1 },
  { at: [0.095, 0.075, 0.09], palm: [-0.75, -0.7, 0], roll: -0.1 }
];

/** His arms out this far show where the suit's sleeves stop, at the shoulder: these carry on back past him, out of sight. */
class LongArms extends FirstPersonArms {
  protected built(rig: RaviRig): void {
    super.built(rig);
    const mat = new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.62, metalness: 0.12 });
    for (const sd of ['l', 'r'] as const) {
      const upper = rig.bones.get(`upperarm_${sd}`);
      if (!upper) continue;
      const len = RaviRig.len(`upperarm_${sd}`, `lowerarm_${sd}`);
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 18; i++) {
        const u = i / 18;
        pts.push(new THREE.Vector2(0.092 - 0.017 * u + 0.003 * Math.sin(u * 40), len * (-1.5 + 1.6 * u)));
      }
      const sleeve = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mat);
      sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), RaviVisual.restBone(`lowerarm_${sd}`).localP.clone().normalize());
      sleeve.frustumCulled = false;
      upper.add(sleeve);
    }
  }
}

interface Hand {
  group: THREE.Group;
  /** Which hold it has, which it's going to, and how far there it is (1: there). */
  from: number;
  to: number;
  k: number;
}

/**
 * His arms with a crawler on him: both hands clamped on its head, holding its
 * jaws off his face — elbows bent and giving as it bears down on him, shoving
 * it out to arm's length as he heaves, one hand and then the other torn loose
 * and clapped back on somewhere better; and at the last a throw, both arms
 * out straight and off it.
 */
export class StruggleArms {
  private root = new THREE.Group();
  private hands: Record<'l' | 'r', Hand>;
  private arms: FirstPersonArms;
  private t = 0;
  private on: Crawler | null = null;
  private up = 0;
  /** The last shove: seconds since he let go of it (-1: he hasn't). */
  private off = -1;
  private threw = false;
  private next: 'l' | 'r' = 'r';
  /** How hard he's heaving this moment (0..1): it's shoved back by it. */
  heave = 0;
  private last: Record<'l' | 'r', { p: THREE.Vector3; q: THREE.Quaternion }> = {
    l: { p: new THREE.Vector3(), q: new THREE.Quaternion() },
    r: { p: new THREE.Vector3(), q: new THREE.Quaternion() }
  };

  constructor(private camera: THREE.Camera) {
    camera.add(this.root);
    const hand = (): Hand => ({ group: new THREE.Group(), from: 0, to: 0, k: 1 });
    this.hands = { l: hand(), r: hand() };
    this.root.add(this.hands.l.group, this.hands.r.group);
    this.arms = new LongArms(this.root, camera);
    this.root.visible = false;
  }

  /** Anything of his up in front of him still. */
  get busy(): boolean {
    return !!this.on || this.off >= 0;
  }

  start(c: Crawler): void {
    this.on = c;
    this.off = -1;
    this.up = 0;
    this.t = 0;
    this.heave = 0;
    this.hands.l.from = this.hands.l.to = 0;
    this.hands.r.from = this.hands.r.to = 1;
    this.hands.l.k = this.hands.r.k = 1;
    this.root.visible = true;
  }

  /** One great shove at it; and the hand that's had the worst of it gets a new hold. */
  push(): void {
    this.heave = 1;
    const h = this.hands[this.next];
    h.from = h.to;
    h.to = (h.to + 1 + (Math.random() < 0.4 ? 1 : 0)) % HOLDS.length;
    h.k = 0;
    this.next = this.next === 'r' ? 'l' : 'r';
  }

  /** It's off him: thrown (his arms go out after it) or just gone. */
  release(threw: boolean): void {
    if (!this.on) return;
    this.on = null;
    this.off = 0;
    this.threw = threw;
  }

  update(dt: number): void {
    if (!this.busy) {
      if (this.root.visible) this.root.visible = false;
      return;
    }
    this.t += dt;
    this.heave *= Math.exp(-dt * 5.5);
    this.camera.updateWorldMatrix(true, false);
    const inv = this.camera.matrixWorld.clone().invert();
    const camQ = new THREE.Quaternion().setFromRotationMatrix(inv);
    this.up = Math.min(1, this.up + dt * 6.5);
    if (this.off >= 0) {
      this.off += dt;
      if (this.off > 0.6) {
        this.off = -1;
        this.root.visible = false;
        return;
      }
    }
    for (const sd of ['l', 'r'] as const) {
      const s = sd === 'r' ? 1 : -1;
      const h = this.hands[sd];
      h.k = Math.min(1, h.k + dt / 0.26);
      const g = h.group;
      const last = this.last[sd];
      let shape = CLUTCH;
      if (this.on) {
        const a = this.hold(this.on, h.from, s, inv, camQ);
        const b = this.hold(this.on, h.to, s, inv, camQ);
        const k = smooth(h.k);
        const loose = Math.sin(Math.PI * k);
        // (torn off it, back and out, and slapped on again)
        const p = a.p.lerp(b.p, k).add(new THREE.Vector3(s * 0.09, 0.03, 0.12).multiplyScalar(loose));
        const q = a.q.slerp(b.q, k);
        // Up at it out of nowhere
        const u = smooth(this.up);
        p.lerpVectors(new THREE.Vector3(s * 0.24, -0.5, -0.12), p, u);
        // Shaking with the strain of it, the harder for how close it is
        const f = 0.0035 + 0.004 * this.heave;
        p.x += Math.sin(this.t * 47 + s) * f;
        p.y += Math.sin(this.t * 39 + s * 2) * f;
        last.p.copy(p);
        last.q.copy(q);
        shape = mixShape(CLUTCH, CLAW, Math.max(loose, 1 - u));
      } else {
        // Thrown off him: out straight after it, open; then down
        const o = this.off;
        const out = this.threw ? smooth(o / 0.12) * 0.2 : 0;
        const down = smooth((o - (this.threw ? 0.2 : 0)) / 0.36);
        g.position.copy(last.p).add(new THREE.Vector3(s * out * 0.35, out * 0.1 - down * 0.6, -out + down * 0.25));
        g.quaternion.copy(last.q);
        shape = mixShape(CLUTCH, CLAW, smooth(o / 0.1));
      }
      if (this.on) {
        g.position.copy(last.p);
        g.quaternion.copy(last.q);
      }
      g.updateMatrixWorld(true);
      const gr = grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [s * 0.3, -0.4, 1], shape);
      gr.toward = this.arms.forearm(sd, g, gr.wrist, new THREE.Vector3(s * 0.75, -1, 0.1));
      this.arms.set(sd, g, gr);
    }
    this.root.updateMatrixWorld(true);
    this.arms.update();
  }

  /** The wrist, in the camera's frame, for a hand with its palm on hold `i`: fingers away from him over its head, −Z along them and −Y out of the palm. */
  private hold(c: Crawler, i: number, s: number, inv: THREE.Matrix4, camQ: THREE.Quaternion): { p: THREE.Vector3; q: THREE.Quaternion } {
    const H = HOLDS[i];
    const at = c.headPoint(new THREE.Vector3(H.at[0] * s, H.at[1], H.at[2])).applyMatrix4(inv);
    const headQ = c.headTurn(new THREE.Quaternion()).premultiply(camQ);
    // (only some of its thrashing gets into his wrists)
    headQ.slerp(new THREE.Quaternion(), 0.45);
    const palm = new THREE.Vector3(H.palm[0] * s, H.palm[1], H.palm[2]).applyQuaternion(headQ).normalize();
    const along = new THREE.Vector3(-s * 0.12, 0.3, -1).normalize();
    // Square: palm across the fingers
    along.addScaledVector(palm, -along.dot(palm)).normalize();
    const y = palm.clone().negate();
    const z = along.clone().negate();
    const x = new THREE.Vector3().crossVectors(y, z);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), H.roll * s));
    // The heel of the hand's behind the hold, the back of it off the shell
    return { p: at.addScaledVector(along, -0.085).addScaledVector(palm, -0.028), q };
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
