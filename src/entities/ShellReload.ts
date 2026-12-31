import * as THREE from 'three';
import { grip, reframe, type FirstPersonArms, type Grip, type HandShape } from './RaviVisual';
import { along, clamp01, ease, gripAlong, gripKey, knock, type Key } from './HandTrack';

/**
 * ShellReload — thumbing shells into a pump gun, one after another, for
 * whichever gun has a port to put them in. A shell's carried up pinched
 * between his thumb and first two fingers, its nose put in the port, and his
 * thumb runs it on past the lifter into the tube; his hand drops away for the
 * next one, and after the last goes back to the pump. All of it's in the
 * gun's own space, on one unbroken line (HandTrack), his elbow wherever his
 * shoulder leaves it.
 */

/** Somewhere a shell (or his hand round one) can be: its middle, the way its nose points, and which way the gun is from it. */
export interface Lie {
  p: [number, number, number];
  nose: [number, number, number];
}

export interface ShellReloadGun {
  /** The gun's own space: where everything here is. */
  gun: THREE.Object3D;
  shell: THREE.Object3D;
  /** Seconds a shell; before the first; and from the last one going in to his hand on the pump. */
  shellTime: number;
  lead: number;
  tail: number;
  /** How the gun's turned to load it: [pitch, yaw, roll] and [x, y, z]. */
  rot: [number, number, number];
  pos: [number, number, number];
  /** Down where he gets them from, out of sight. */
  pocket: Lie;
  /** On the way up from there. */
  rise: Lie;
  /** Its nose in the port. */
  enter: Lie;
  /** In past the lifter, levelling out. */
  mid: Lie;
  /** Home in the tube. */
  seat: Lie;
  /** Where his hand's got to by then (as if there were still a shell in it). */
  push: Lie;
  /** Coming away from there. */
  away: Lie;
}

/** Round a shell, in the shell's own space (Y its nose, Z toward the gun): pinched across the middle of it, thumb to its left. */
const PINCH = grip([-0.0685, -0.102, -0.0642], [0.591, 0.806, -0.035], [0.261, -0.15, 0.954], [-0.3, -0.9, -0.3], {
  fingers: [[17, 33, 5], [30, 53, 11], [44, 50, 25], [48, 54, 25]],
  thumb: [0.48, -0.3, -0.3]
});
/** Thumb through, shoving it home; the fingers off it. */
const SHOVE: HandShape = { fingers: [[8, 24, 5], [16, 34, 9], [34, 42, 20], [40, 46, 22]], thumb: [0.36, -0.2, -0.1] };
/** Nothing in it. */
const LOOSE: HandShape = { fingers: [[26, 24, 12], [28, 28, 14], [32, 32, 16], [36, 35, 18]], thumb: [0.1, 0.2, 0.15] };
/** Which way his elbow hangs (camera space). */
const ELBOW = new THREE.Vector3(-0.55, -1, 0.15);

/** Of a shell's time: when, before it's home, its nose goes in; and after it, when he's got the next. */
const ENTER = 0.29;
const POCKET = 0.33;
const SEAT = 0.62;

export class ShellReload {
  reloading = false;
  private t = 0;
  private want = 0;
  private done = 0;
  private wob = 1;
  private ph = 0;
  private hand: Grip | null = null;
  private frame = new THREE.Object3D();
  /** 0..1: how far the shell going in has the lifter pushed up. */
  lifter = 0;
  /** 'shellTouch': the next one's nose at the port, a tenth of a second off being home (its sound clicks as it seats). */
  onEvent: ((e: 'shellTouch' | 'shellIn' | 'done') => void) | null = null;
  private touched = 0;

  constructor(private g: ShellReloadGun) {
    g.gun.add(this.frame);
    g.gun.add(g.shell);
    g.shell.visible = false;
  }

  start(count: number): boolean {
    if (this.reloading || count <= 0) return false;
    this.reloading = true;
    this.t = 0;
    this.want = count;
    this.done = 0;
    this.touched = 0;
    this.wob = 0.7 + Math.random() * 0.6;
    this.ph = Math.random() * 6;
    return true;
  }

  /** Finish the shell in hand and stop: pinned now, so it doesn't creep up one at a time as each goes in. */
  cancel(): void {
    if (this.reloading) this.want = Math.min(this.want, this.done + 1);
  }

  private seatAt(i: number): number {
    return this.g.lead + (i + SEAT) * this.g.shellTime;
  }

  private static key(t: number, l: Lie, stop = false): Key {
    return { t, v: [...l.p, ...l.nose], stop };
  }

  private static lie(v: number[]): THREE.Matrix4 {
    const y = new THREE.Vector3(v[3], v[4], v[5]).normalize();
    const z = new THREE.Vector3(0, 1, 0);
    z.addScaledVector(y, -z.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    return new THREE.Matrix4().makeBasis(x, y, z).setPosition(v[0], v[1], v[2]);
  }

  /** His hand as it'd be round a shell lying there. */
  private static hold(l: Lie, shape: HandShape = PINCH.shape): Grip {
    return { ...reframe(PINCH, ShellReload.lie([...l.p, ...l.nose])), shape };
  }

  /**
   * On by `dt`; `home` is his hand on the pump, in the gun's space. Returns
   * [rotX, rotY, rotZ, posX, posY, posZ] for the gun.
   */
  update(dt: number, home: () => Grip): [number, number, number, number, number, number] {
    const g = this.g;
    const shell = g.shell;
    this.lifter = 0;
    if (!this.reloading) {
      shell.visible = false;
      this.hand = null;
      return [0, 0, 0, 0, 0, 0];
    }
    this.t += dt;
    const t = this.t;
    const S = g.shellTime;
    if (this.touched < this.want && t >= this.seatAt(this.touched) - 0.1) {
      this.touched++;
      this.onEvent?.('shellTouch');
    }
    // (every shell whose moment's gone by is in, however long the frame)
    while (this.done < this.want && t >= this.seatAt(this.done)) {
      this.done++;
      this.onEvent?.('shellIn');
    }
    const end = this.seatAt(this.want - 1) + g.tail;
    if (t >= end) {
      this.reloading = false;
      shell.visible = false;
      this.hand = null;
      this.onEvent?.('done');
      return [0, 0, 0, 0, 0, 0];
    }

    // ---- his hand, and the shell in it
    const i = this.done;
    const { key, lie, hold } = ShellReload;
    const seat = this.seatAt(i);
    const last = this.seatAt(i - 1);
    const enter = seat - ENTER * S;
    const pocket = i === 0 ? enter * 0.52 : last + POCKET * S;
    shell.visible = false;
    if (i >= this.want) {
      // The last one's in: back to the pump
      const h = home();
      const near = { ...h, wrist: h.wrist.clone().add(new THREE.Vector3(-0.03, -0.035, 0.03)), shape: LOOSE };
      this.hand = gripAlong([gripKey(last, hold(g.push, SHOVE), true), gripKey(last + g.tail * 0.3, hold(g.away, LOOSE)), gripKey(last + g.tail * 0.72, near), gripKey(end, h)], t);
    } else if (t < pocket) {
      if (i === 0) {
        const h = home();
        const off = { ...h, wrist: h.wrist.clone().add(new THREE.Vector3(-0.03, -0.035, 0.02)), shape: LOOSE };
        this.hand = gripAlong([gripKey(0, h), gripKey(pocket * 0.42, off), gripKey(pocket, hold(g.pocket))], t);
      } else {
        this.hand = gripAlong([gripKey(last, hold(g.push, SHOVE), true), gripKey(last + POCKET * S * 0.45, hold(g.away, LOOSE)), gripKey(pocket, hold(g.pocket))], t);
      }
    } else {
      const up = pocket + (enter - pocket) * 0.6;
      const at = lie(along([key(pocket, g.pocket, true), key(up, g.rise), key(enter, g.enter), key(seat, g.push, true)], t));
      const k = ease((t - enter) / (seat - enter));
      const shape = gripAlong([gripKey(enter, PINCH), gripKey(seat, { ...PINCH, shape: SHOVE })], t).shape;
      this.hand = { ...reframe(PINCH, at), shape };
      // Out of his fingers and on into it, his thumb behind it
      const m = t < enter ? at : lie(along([key(up, g.rise), key(enter, g.enter), key(enter + (seat - enter) * 0.5, g.mid), key(seat, g.seat, true)], t));
      shell.visible = true;
      shell.position.setFromMatrixPosition(m);
      shell.quaternion.setFromRotationMatrix(m);
      this.lifter = ease(k * 1.7);
    }
    // (it drops back behind the shell)
    if (i > 0) this.lifter = Math.max(this.lifter, 1 - ease((t - last) / 0.09));

    // ---- the gun: up and over to his hand, leant on by every shell, and back
    const k = ease(t / Math.min(0.26, enter)) * (1 - ease((t - end + g.tail * 0.85) / (g.tail * 0.85)));
    const out = [...g.rot.map((v) => v * k), ...g.pos.map((v) => v * k)] as [number, number, number, number, number, number];
    const press = i < this.want ? ease((t - enter) / (seat - enter)) : 0;
    const spring = i > 0 ? Math.exp(-(t - last) * 16) : 0;
    const lean = Math.max(press, spring);
    const home1 = i > 0 ? knock(t, last, 7, 17) : 0;
    out[0] += 0.022 * lean + 0.02 * home1;
    out[2] += -0.03 * lean - 0.012 * home1;
    out[4] += 0.004 * lean + 0.003 * home1;
    out[5] -= 0.005 * lean;
    out[0] += Math.sin(t * 5.3 + this.ph) * 0.006 * k * this.wob;
    out[2] += Math.sin(t * 4.1 + this.ph * 2) * 0.008 * k * this.wob;
    return out;
  }

  /** Lay his left arm on it. False when it's not loading: the hand's the pump's. */
  arm(arms: FirstPersonArms, hidden: boolean): boolean {
    if (!this.reloading || !this.hand) return false;
    const end = this.seatAt(this.want - 1) + this.g.tail;
    const k = ease(this.t / 0.16) * (1 - ease((this.t - end + 0.2) / 0.2));
    const h = this.hand;
    h.toward.lerp(arms.forearm('l', this.frame, h.wrist, ELBOW), clamp01(k)).normalize();
    this.frame.visible = !hidden;
    arms.set('l', this.frame, h);
    return true;
  }
}

/** A shell to load: his fingers' size of it, nose up its Y. */
export function handShell(): THREE.Mesh {
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.0103, 0.0105, 0.058, 18), new THREE.MeshStandardMaterial({ color: 0xb32222, roughness: 0.55 }));
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35 });
  const add = (r: number, h: number, y: number): void => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 18), brass);
    m.position.y = y;
    m.frustumCulled = false;
    hull.add(m);
  };
  add(0.0109, 0.013, -0.0285);
  add(0.012, 0.0022, -0.0355);
  hull.frustumCulled = false;
  return hull;
}
