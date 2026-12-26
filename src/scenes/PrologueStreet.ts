import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { Enemy } from '../entities/Enemy';
import { StormBody } from '../entities/StormBody';
import { DAD, GRANNY, KID, StormFigure, Streamer, wheelchair } from '../entities/StormFigure';

/**
 * What the sandstorm's doing to people outside the call centre's front doors,
 * while the rest of the street gets on with its morning:
 *
 *  - a man comes running down the pavement, beats on the glass doors screaming
 *    for help, gets none, and runs on;
 *  - a father walks up past the windows, bent double into it, with his boy
 *    straight out behind him on the wind, holding on to his hand;
 *  - an old lady drives her wheelchair up the road till a gust
 *    gets under it: it goes off over the rooftops, and she goes off down the
 *    street, end over end.
 *
 * It all waits till Ravi's in the lobby looking out at it, so it isn't missed.
 * The wind blows along +z.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const ramp = THREE.MathUtils.smoothstep;
const TAU = Math.PI * 2;
/** The road's surface. */
const ROAD = -0.12;
/** How far down the street the wind carries what it's got before it's gone from sight. */
const GONE = 135;

export interface StreetView {
  /** Ravi's eye, and which way he's looking. */
  eye: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  /** In the lobby, with the street in front of him to see. */
  inside: boolean;
  gust: number;
}

type ManDo = 'away' | 'run' | 'beat' | 'plead' | 'off';

export class PrologueStreet {
  readonly group = new THREE.Group();
  /** What he's shouting and where from, for the screen; null when he isn't. */
  shout: { text: string; at: THREE.Vector3 } | null = null;
  private t = 0;

  // ---- The man at the doors
  private man: { do: ManDo; t: number; wait: number; hit: [number, number]; next: number; cry: number; mouth: number; look: number; rounds: number } = {
    do: 'away', t: 0, wait: 2.5, hit: [1, 1], next: 0, cry: 0, mouth: 0, look: 0, rounds: 0
  };

  // ---- The father and his boy
  private dad = new StormFigure(DAD);
  private kid = new StormFigure(KID);
  private dadBody = new StormBody(this.dad, { scale: 0.965, head: 1, skin: 0xa8744e, hair: 0x121010, style: 'SidePart', top: 0x35506b, legs: 0x3a3d40, shoes: 0x2a1c14, girth: 1.03 });
  private kidBody = new StormBody(this.kid, { scale: 0.535, head: 1.32, skin: 0xbf8a62, hair: 0x2a1c14, style: 'CurlyTop', top: 0xe0a81e, legs: 0x2f4a78, shoes: 0xd23c30, girth: 1.06 });
  private kidScarf = new Streamer(0.62, 0.085, 0xc23b3b, 0xf2ece0);
  private walk = { z: 0, on: false, phase: 0, wait: 0, slip: 0, slipIn: 5, cry: 3 };

  // ---- The old lady
  private gran = new StormFigure(GRANNY);
  private granBody = new StormBody(this.gran, { scale: 0.875, head: 1.04, skin: 0xe6bf9f, hair: 0xd8d6d2, style: 'Bun', top: 0xc8588f, legs: 0x5f8070, shoes: 0x5a3a2c, girth: 1.02 });
  private shawl = new Streamer(0.75, 0.16, 0x3f7d7a, 0xe8d9b0);
  private chair = wheelchair();
  private ride: { do: 'away' | 'drive' | 'tip' | 'fly' | 'gone'; t: number; wait: number; z: number; v: number } = { do: 'away', t: 0, wait: 6, z: 0, v: 0 };
  private chairV = V();
  private granV = V();
  /** Her middle, once she's out of the chair; and how far round she's gone. */
  private granAt = V();
  private roll = 0;
  private hops = 0;

  constructor(private x0: number, private person: Enemy, private audio: AudioManager) {
    this.group.add(this.dad.root, this.kid.root, this.kidScarf.mesh, this.gran.root, this.shawl.mesh, this.chair.g);
    for (const o of this.group.children) o.visible = false;
    person.root.visible = false;
    person.setScared();
    // (nothing lights him out there but the sky: his face has to be seen from inside)
    person.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material) || !/^HM_(Skin|Hand)$/.test(m.material.name)) return;
      const own = (m.material as THREE.MeshStandardMaterial).clone();
      own.color.setHex(0xc08a62);
      own.emissive.setHex(0x3a2416);
      m.material = own;
    });
    // Out on the pavement already when Ravi first turns round
    this.walk.z = 9;
    this.walk.on = true;
  }

  update(dt: number, view: StreetView): void {
    this.t += dt;
    // Out of the lobby and looking the other way, none of it starts
    const watching = view.inside && view.forward.x > 0.35;
    this.updateMan(dt, view, watching);
    this.updateWalk(dt, view, watching);
    this.updateRide(dt, view, watching);
  }

  /** Ravi's through to the back: nobody to draw him for. */
  hide(): void {
    this.person.root.visible = false;
    this.shout = null;
  }

  private heard(at: THREE.Vector3, view: StreetView): [number, number] {
    const to = at.clone().sub(view.eye);
    const d = to.length();
    return [d, THREE.MathUtils.clamp(to.dot(view.right) / Math.max(1, d), -1, 1) * 0.8];
  }

  // ------------------------------------------------------ the man at the doors

  private updateMan(dt: number, view: StreetView, watching: boolean): void {
    const m = this.man;
    const e = this.person;
    const x = this.x0;
    m.t += dt;
    const go = (d: ManDo): void => {
      m.do = d;
      m.t = 0;
    };
    this.shout = null;
    if (m.do === 'away') {
      m.wait -= dt;
      // (the first time he's coming whichever way Ravi's looking: he'll be heard)
      if (m.wait > 0 || !view.inside || (m.rounds > 0 && !watching)) return;
      m.rounds++;
      e.root.visible = true;
      e.position.set(x + 1.25, 0, -17);
      e.yaw = Math.PI;
      go('run');
    }
    const p = e.position;
    let mouth = 0;
    let pose: Enemy['pose'] = null;
    if (m.do === 'run' || m.do === 'off') {
      // Blown along as much as running, and never quite straight
      const to = m.do === 'run' ? V(x + 0.62, 0, 0.72) : V(x + 1.6, 0, 60);
      const d = to.clone().sub(p).setY(0);
      const left = d.length();
      const v = Math.min(5.2 + 0.7 * Math.sin(this.t * 2.1), m.do === 'run' ? 1.4 + left * 1.6 : 1.2 + m.t * 4);
      d.normalize();
      p.addScaledVector(d, Math.min(left, v * dt));
      if (left > 2) p.x += Math.sin(this.t * 3.1) * 0.25 * dt;
      e.setWalk(THREE.MathUtils.clamp(v / 3, 0.35, 1));
      e.setRun(v > 2.6);
      this.turn(e, Math.atan2(-d.x, -d.z), dt * 7);
      mouth = 0.55 + 0.35 * Math.sin(this.t * 7);
      if (m.do === 'off') {
        // Arms over his head, off down the road
        const w = Math.sin(this.t * 11);
        pose = { handR: V(0.3, 1.78 + 0.08 * w, -0.16), handL: V(-0.3, 1.78 - 0.08 * w, -0.16), curl: 0.1, lean: -0.12 };
      }
      m.cry -= dt;
      if (m.cry <= 0) {
        m.cry = 1.5 + Math.random();
        const [dist, pan] = this.heard(p, view);
        this.audio.stormScream('aah', dist, pan, 185, 0.9);
      }
      if (m.do === 'run' && left < 0.06) {
        go('beat');
        m.next = 0;
        m.cry = 0.15;
      } else if (m.do === 'off' && p.z > 52) {
        e.root.visible = false;
        m.wait = 38 + Math.random() * 20;
        go('away');
        return;
      }
    } else {
      // At the glass, facing in
      this.turn(e, Math.PI / 2, dt * 9);
      e.setWalk(0);
      e.setRun(false);
      p.x = x + 0.6 + 0.02 * Math.sin(this.t * 5);
      const beating = m.do === 'beat';
      m.next -= dt;
      if (beating && m.next <= 0) {
        // One fist then the other, fast, not quite in time; both together now and then
        const both = Math.random() < 0.2;
        const k = m.hit[0] > m.hit[1] ? 0 : 1;
        m.hit[k] = 0;
        if (both) m.hit[1 - k] = 0;
        m.next = 0.19 + Math.random() * 0.1 + (both ? 0.16 : 0);
        const [dist, pan] = this.heard(p, view);
        setTimeout(() => this.audio.glassPound(dist, pan, both ? 1.15 : 0.75 + Math.random() * 0.3), 70);
      }
      m.hit[0] += dt;
      m.hit[1] += dt;
      m.cry -= dt;
      if (m.cry <= 0) {
        m.cry = 1.45 + Math.random() * 0.5;
        m.mouth = 0.85;
        const [dist, pan] = this.heard(p, view);
        this.audio.stormScream('help', dist, pan, 200 + Math.random() * 30, 0.62);
      }
      m.mouth = Math.max(0, m.mouth - dt);
      mouth = m.mouth > 0 ? 0.55 + 0.45 * Math.sin(Math.min(1, (0.85 - m.mouth) / 0.7) * Math.PI) : 0.25 + 0.15 * Math.sin(this.t * 9);
      if (m.mouth > 0) this.shout = { text: 'HELP!', at: p.clone().setY(2.12) };
      if (beating) {
        // Up by his head, down onto the glass, and back
        const fist = (t: number, s: number): THREE.Vector3 => {
          const out = t < 0.07 ? t / 0.07 : 1 - ramp(t, 0.09, 0.3);
          return V(s * (0.17 + 0.03 * (1 - out)), 1.6 - 0.1 * out, -0.27 - 0.25 * out);
        };
        pose = {
          handR: fist(m.hit[0], 1), handL: fist(m.hit[1], -1),
          palmR: V(-1, 0, -0.1), thumbR: V(-0.1, 0.1, 1), palmL: V(1, 0, -0.1), thumbL: V(0.1, 0.1, 1),
          curl: 1, elbow: V(0.55, -1, 0.1), lean: -0.07 - 0.05 * Math.sin(this.t * 15), twist: 0.12 * Math.sin(this.t * 7.3)
        };
        if (m.t > 4.4) go('plead');
      } else {
        // Hands flat to it, looking for anybody in there; over his shoulder at what's coming; and at it again
        const back = ramp(m.t, 0.9, 1.2) * (1 - ramp(m.t, 1.7, 2.0));
        const j = 0.01 * Math.sin(this.t * 31);
        pose = {
          handR: V(0.23, 1.48 + j, -0.46), handL: V(-0.23, 1.5 - j, -0.46),
          palmR: V(0, 0.05, -1), thumbR: V(-1, 0.1, 0), palmL: V(0, 0.05, -1), thumbL: V(1, 0.1, 0),
          curl: 0, elbow: V(0.7, -1, 0.1), lean: -0.13, twist: 0.35 * back
        };
        m.look = back;
        if (m.t > 2.2) {
          m.look = 0;
          if (++m.rounds % 3 === 0) go('off');
          else go('beat');
        }
      }
    }
    e.root.visible = true;
    e.pose = pose;
    const atGlass = m.do === 'beat' || m.do === 'plead';
    e.setHeadLook(atGlass ? (m.look > 0.4 ? V(p.x + 0.6, 1.6, p.z - 4) : view.inside ? view.eye : V(p.x - 3, 1.5, p.z)) : null);
    e.update(dt);
    e.visual?.setScream(mouth);
  }

  private turn(e: Enemy, to: number, k: number): void {
    e.yaw += Math.atan2(Math.sin(to - e.yaw), Math.cos(to - e.yaw)) * Math.min(1, k);
    e.root.rotation.y = e.yaw;
  }

  // --------------------------------------------------------- father and son

  private updateWalk(dt: number, view: StreetView, watching: boolean): void {
    const w = this.walk;
    const D = this.dad, K = this.kid;
    if (!w.on) {
      w.wait -= dt;
      if (w.wait > 0 || !watching) return this.showWalk(false);
      w.on = true;
      w.z = 16;
    }
    this.showWalk(true);
    const t = this.t;
    const g = view.gust;
    // Up the pavement into the wind: slower when it gusts
    const v = 0.98 - 0.42 * THREE.MathUtils.clamp((g - 0.45) / 0.5, 0, 1);
    w.z -= v * dt;
    if (w.z < -19) {
      w.on = false;
      w.wait = 25 + Math.random() * 20;
      return;
    }
    const swing = 0.36;
    w.phase += (dt * v * TAU) / (4 * 0.84 * Math.sin(swing));
    const s = Math.sin(w.phase), c = Math.cos(w.phase);
    const j = D.j;
    D.rest();
    D.root.position.set(this.x0 + 2.05 + 0.05 * Math.sin(t * 0.8), 0, w.z);
    const lean = 0.34 + 0.16 * g + 0.02 * Math.sin(t * 2.7);
    j.hips.rotation.y = -0.06 * s + 0.12;
    for (const [sd, side] of [['L', 1], ['R', -1]] as const) {
      const sw = side * s;
      const lift = Math.max(0, side * c);
      j[`thigh${sd}`].rotation.x = swing * sw + 0.16;
      j[`shin${sd}`].rotation.x = -(0.26 + 0.75 * lift);
      j[`foot${sd}`].rotation.x = 0.12 + 0.2 * lift - 0.12 * Math.max(0, -sw);
    }
    // (hips low enough for whichever foot's down to be on the ground)
    const low = Math.min(...(['L', 'R'] as const).map((sd) => {
      const a = j[`thigh${sd}`].rotation.x, b = a + j[`shin${sd}`].rotation.x;
      return -0.41 * Math.cos(a) - 0.415 * Math.cos(b) - 0.075;
    }));
    j.hips.position.y = -low + 0.02;
    // Bent into it, turned a little to the hand that's got the boy
    j.torso.rotation.set(-lean, 0.32 + 0.05 * s, 0);
    j.head.rotation.set(lean * 0.45 - 0.1, -0.25 + 0.55 * ramp(Math.sin(t * 0.45), 0.55, 0.8), 0);
    D.root.updateMatrixWorld(true);
    // An arm up across his eyes; the other back, with all the boy's weight on it
    D.reach('R', V(-0.03, 0.7, -0.26).add(V(0, 0.012 * Math.sin(t * 9), 0)), V(1, -0.4, -0.2));
    const tug = 0.03 * Math.sin(t * 6.1) + 0.02 * Math.sin(t * 9.7);
    const hold = D.root.localToWorld(V(-0.4 + 0.04 * Math.sin(t * 1.9), 1.12 + tug + 0.12 * (g - 0.6), 0.44));
    D.reach('L', j.torso.worldToLocal(hold.clone()), V(-0.6, -0.4, 0.5));
    D.root.updateMatrixWorld(true);
    this.dadBody.update([1, 0.85], [0.9, 0.15], 0.25 + 0.2 * Math.max(0, Math.sin(t * 0.9)), true);
    D.jointWorld('handL', hold);
    hold.add(V(0, 0, 0.005));

    // ---- The boy: out flat on the wind, face down, hanging on by his hands
    K.rest();
    const L = K.look;
    const k = K.j;
    // Let go of with one hand, now and then, and grabbed back
    w.slipIn -= dt;
    if (w.slipIn < 0) {
      w.slip = 1.5;
      w.slipIn = 6 + Math.random() * 4;
    }
    w.slip = Math.max(0, w.slip - dt);
    const off = ramp(1.5 - w.slip, 0, 0.18) * ramp(w.slip, 0, 0.35);
    // Lifted on the gusts, sinking between them, never still
    const drop = THREE.MathUtils.clamp(0.42 - 0.75 * (g - 0.45), -0.12, 0.5) + 0.13 * Math.sin(t * 2.3) + 0.05 * Math.sin(t * 5.9);
    const yaw = 0.16 * Math.sin(t * 1.7) + 0.07 * Math.sin(t * 4.3) - 0.05;
    K.root.rotation.set(-Math.PI / 2 - drop, 0, 0, 'YXZ');
    K.root.rotation.y = yaw;
    K.root.rotation.z = 0.35 * Math.sin(t * 1.35) + 0.25 * off;
    // His shoulders an arm's length off his father's hand
    const grip = L.neck - 0.055 * L.girth + (L.upper + L.fore) * 0.97;
    K.root.position.copy(hold).sub(V(0, grip, 0).applyEuler(K.root.rotation));
    const wave = (n: number): number => Math.sin(t * 10.5 - n * 1.15);
    k.hips.rotation.x = 0.13 * wave(1);
    k.torso.rotation.x = 0.1 * wave(0) + 0.1;
    // (his face up, to see where he's going, or round to the glass)
    k.head.rotation.set(0.75 + 0.1 * wave(0), 0.5 * Math.sin(t * 0.9), 0);
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      k[`thigh${sd}`].rotation.set(-0.12 + 0.34 * Math.sin(t * 10.5 - 2.3 + x * 1.2), 0, x * (0.1 + 0.09 * Math.sin(t * 3.7 + x)));
      k[`shin${sd}`].rotation.x = -0.45 + 0.4 * Math.sin(t * 10.5 - 3.6 + x * 1.2);
      k[`foot${sd}`].rotation.x = -0.6;
    }
    K.root.updateMatrixWorld(true);
    const to = k.torso.worldToLocal(hold.clone());
    K.reach('L', to.clone().add(V(-0.012, 0, 0)), V(-1, 0, 0.4));
    const flail = V(0.24 + 0.05 * Math.sin(t * 17), 0.1 + 0.1 * Math.sin(t * 13), 0.02 + 0.1 * Math.cos(t * 15));
    K.reach('R', to.add(V(0.018, -0.02, 0)).lerp(flail, off), V(1, 0, 0.4));
    K.root.updateMatrixWorld(true);
    this.kidBody.update([1, 1 - off], [1, 1 - 0.8 * off], 0.55 + 0.35 * Math.sin(t * 2.2) + 0.2 * off);
    this.kidScarf.update(dt, K.jointWorld('head').add(V(0, 0.035, 0)), 0.85 + 0.3 * (g - 0.6));
    w.cry -= dt;
    if (w.cry < 0 || (w.slip > 1.4 && w.cry < 2.5)) {
      w.cry = 3.2 + Math.random() * 2.5;
      const [d, pan] = this.heard(K.root.position, view);
      this.audio.stormScream('aah', d + 5, pan, 380, 0.9);
    }
  }

  private showWalk(on: boolean): void {
    this.dad.root.visible = this.kid.root.visible = this.kidScarf.mesh.visible = on;
  }

  // ------------------------------------------------------------ the old lady

  private updateRide(dt: number, view: StreetView, watching: boolean): void {
    const r = this.ride;
    const G = this.gran, C = this.chair.g;
    const j = G.j;
    // (the near side: any further over and the dust has her)
    const x = this.x0 + 15.1;
    const t = this.t;
    r.t += dt;
    if (r.do === 'away') {
      r.wait -= dt;
      // (one thing at a time: not while there's a man across the doors, or the father going by)
      const blocked = (this.walk.on && this.walk.z > -4.5 && this.walk.z < 14) || this.man.do === 'beat' || this.man.do === 'plead' || (this.man.do === 'run' && !!this.man.rounds);
      if (r.wait > 0 || !watching || blocked) return this.showRide(false);
      r.do = 'drive';
      r.t = 0;
      r.z = 9;
      r.v = 1.9;
      C.rotation.set(0, 0, 0);
    }
    this.showRide(true);
    G.rest();
    if (r.do === 'drive' || r.do === 'tip') {
      // Up the side of the road, into the teeth of it
      let tip = 0;
      if (r.do === 'drive') {
        r.v += (1.95 - 0.5 * view.gust - r.v) * Math.min(1, dt * 2);
        if (r.z < -4.2) {
          r.do = 'tip';
          r.t = 0;
        }
      } else {
        // It stops dead, rears up, and starts to go backwards
        r.v += (-1.7 - r.v) * Math.min(1, dt * 2.4);
        tip = 0.12 * ramp(r.t, 0.15, 0.4) - 0.06 * ramp(r.t, 0.4, 0.62) + 0.62 * ramp(r.t, 0.6, 1.5);
        if (r.t > 1.5) {
          r.do = 'fly';
          r.t = 0;
          // (thrown in toward the front of the building before it takes them off down the road)
          this.chairV.set(-5.2, 5.6, 2.2);
          this.granV.set(-4.6, 7.8, 2.3);
          const [d, pan] = this.heard(C.position, view);
          this.audio.stormScream('aah', d * 0.6, pan, 330, 2.6);
        }
      }
      r.z -= r.v * dt;
      for (const w of this.chair.wheels) w.rotation.x -= (r.v * dt) / 0.303;
      const shake = r.do === 'drive' ? 0.012 * Math.sin(t * 23) : 0.03 * Math.sin(t * 29);
      // (tipping about the back wheels' axle)
      C.position.set(x + 0.12 * Math.sin(t * 1.1), ROAD, r.z);
      C.rotation.set(tip, 0.07 * Math.sin(t * 1.1 + 1.5) + shake, shake * 0.6);
      C.updateMatrixWorld(true);
      const panic = r.do === 'tip' ? ramp(r.t, 0.5, 0.9) : 0;
      this.sit(panic);
      this.granAt.copy(C.localToWorld(V(0, 0.66, -0.13)));
      G.root.quaternion.copy(C.quaternion);
      G.root.position.copy(C.localToWorld(V(0, 0.585 - G.look.hip, -0.1)));
      G.root.updateMatrixWorld(true);
      this.roll = tip;
    } else {
      // ---- The chair: up, over and away, turning as it goes
      const far = ramp(r.t, 0, 2.5);
      this.chairV.y += (3.4 + 1.4 * Math.sin(r.t * 1.7) - this.chairV.y) * 1.1 * dt;
      this.chairV.x += (1.6 - this.chairV.x) * 0.6 * dt;
      this.chairV.z += (15 - this.chairV.z) * 0.32 * dt;
      C.position.addScaledVector(this.chairV, dt);
      C.position.x += 1.2 * Math.sin(r.t * 1.3) * dt;
      C.rotation.x += (2.2 + 2.6 * far) * dt;
      C.rotation.y += 1.7 * far * dt;
      C.rotation.z += 1.3 * Math.sin(r.t * 0.9) * dt;
      for (const w of this.chair.wheels) w.rotation.x += 14 * dt;
      C.visible = C.position.z < GONE && C.position.y < 60;

      // ---- And her: out of it, down on the road, and end over end after it
      const at = this.granAt;
      const down = (at.x < this.x0 + 14 ? 0 : ROAD) + 0.4;
      this.granV.y -= 13 * dt;
      this.granV.z += ((this.hops ? 7.4 + 1.6 * view.gust : 2.3) - this.granV.z) * Math.min(1, dt * 0.5);
      // (out toward the middle, past what's parked)
      if (this.hops) this.granV.x += ((this.x0 + 19.6 - at.x) * 0.75 - this.granV.x) * Math.min(1, dt * 1.6);
      at.addScaledVector(this.granV, dt);
      if (at.y < down) {
        at.y = down;
        // (never the same bounce twice)
        this.granV.y = this.hops === 0 ? 3.1 : 1.1 + 2.3 * Math.abs(Math.sin(this.hops * 2.17));
        if (this.hops % 3 === 1) {
          const [d, pan] = this.heard(at, view);
          if (d < 55) this.audio.stormScream('aah', d * 0.75, pan, 340 + Math.random() * 40, 0.7);
        }
        this.hops++;
      }
      this.roll += dt * (this.hops ? this.granV.z * 1.25 : 3.2);
      this.tumble(ramp(r.t, 0, 0.35));
      G.root.rotation.set(this.roll, 0.35 * Math.sin(t * 1.3), 0.28 * Math.sin(t * 1.9), 'YXZ');
      G.root.position.copy(at).sub(V(0, G.look.hip + 0.08, -0.08).applyEuler(G.root.rotation));
      G.root.updateMatrixWorld(true);
      if (at.z > GONE) {
        r.do = 'away';
        r.wait = 40 + Math.random() * 25;
        this.hops = 0;
        return this.showRide(false);
      }
    }
    const sat = r.do === 'drive' || r.do === 'tip';
    this.granBody.update(sat ? [1, 1] : [0, 0], sat ? [0.8, 0.9] : [0.1, 0.1], r.do === 'drive' ? 0.12 : 0.75 + 0.25 * Math.sin(t * 5));
    this.shawl.update(dt, G.jointWorld('head').add(V(0, -0.01, 0.05)), 0.85 + 0.35 * (view.gust - 0.6));
  }

  /** In the chair, hand on the stick; `panic` 0..1: hanging on to both arms of it, feet up. */
  private sit(panic: number): void {
    const j = this.gran.j;
    const t = this.t;
    const kick = panic * Math.sin(t * 14);
    j.torso.rotation.x = -0.16 - 0.2 * panic + 0.03 * Math.sin(t * 3);
    j.head.rotation.set(0.12 + 0.1 * panic, 0.18 * Math.sin(t * 1.4), 0);
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      j[`thigh${sd}`].rotation.set(1.42 + 0.22 * panic + 0.2 * kick * x, 0, x * 0.05);
      j[`shin${sd}`].rotation.x = -1.22 + 0.75 * panic + 0.3 * kick * x;
      j[`foot${sd}`].rotation.x = 0.05;
      this.gran.reach(sd, V(x * 0.235, 0.115 + (x > 0 ? 0.05 : 0), -0.2 - (x > 0 ? 0.05 : 0)), V(x * 0.8, -0.3, 0.6));
    }
  }

  /** Going over and over: arms and legs wherever they're flung. */
  private tumble(k: number): void {
    const j = this.gran.j;
    const t = this.t;
    j.torso.rotation.set(-0.5 + 0.25 * Math.sin(t * 5.3), 0.2 * Math.sin(t * 3.1), 0);
    j.head.rotation.set(0.25 * Math.sin(t * 6.1), 0.3 * Math.sin(t * 4.1), 0);
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      const p = x * 1.3;
      j[`thigh${sd}`].rotation.set(1.42 - k * (0.55 - 0.5 * Math.sin(t * 7.1 + p)), 0, x * (0.12 + 0.2 * k));
      j[`shin${sd}`].rotation.x = -0.9 - 0.55 * k * Math.sin(t * 8.3 + p * 2);
      j[`arm${sd}`].rotation.set(1.3 + 1.5 * k * Math.sin(t * 6.3 + p), 0, x * (0.3 + 0.75 * k + 0.3 * Math.sin(t * 5.1 + p)));
      j[`fore${sd}`].rotation.set(0.6 + 0.45 * Math.sin(t * 9.1 + p), 0, 0);
    }
  }

  /** She's in the near side of the road. */
  get inRoad(): boolean {
    return this.ride.do !== 'away';
  }

  private showRide(on: boolean): void {
    this.gran.root.visible = this.shawl.mesh.visible = this.chair.g.visible = on;
  }

  dispose(): void {
    for (const b of [this.dadBody, this.kidBody, this.granBody]) b.dispose();
    this.kidScarf.dispose();
    this.shawl.dispose();
  }
}
