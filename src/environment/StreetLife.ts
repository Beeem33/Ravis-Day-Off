import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { foldRig } from './mergeStatic';
import { car, seeded } from './MarketProps';

/**
 * The street outside the call centre, alive: people walking both ways along
 * both pavements, shoppers wandering between the market's stalls, a
 * stallholder behind each one, a couple sat on the benches, and traffic
 * going by on the road.
 *
 * The level's own people are full rigs, sixty-odd draw calls each; a crowd
 * of them through the glass would cost more than the rest of the level put
 * together. So these are drawn instanced: every body part is one
 * InstancedMesh shared by everyone on the street (a dozen draw calls for the
 * lot), each person a little skeleton of joints posed by hand each frame and
 * its parts' matrices written out. At thirty metres through the lobby glass,
 * walking, it reads as a street.
 *
 * Nothing out here is reachable or shootable: it's scenery that moves.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

type PartName = 'pelvis' | 'skirt' | 'torso' | 'head' | 'hair' | 'hairLong' | 'upperArm' | 'forearm' | 'hand' | 'thigh' | 'shin' | 'shoe' | 'bag' | 'phone';

/** Each part's shape, in its joint's frame (hanging down -y from it; forward is -z). */
function partGeometry(name: PartName): THREE.BufferGeometry {
  const T = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry => {
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  };
  // (everything merged here has to carry the same attributes: drop what the capsules and the rest disagree on)
  const clean = (gs: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const ok = gs.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
      return n;
    });
    return mergeGeometries(ok, false)!;
  };
  switch (name) {
    case 'pelvis':
      return T(new THREE.CylinderGeometry(0.165, 0.155, 0.22, 10), 0, -0.02, 0, 1, 1, 0.64);
    case 'skirt':
      return T(new THREE.CylinderGeometry(0.19, 0.27, 0.58, 12, 1, true), 0, -0.24, 0, 1, 1, 0.74);
    case 'torso':
      return clean([
        T(new THREE.CylinderGeometry(0.19, 0.16, 0.56, 12), 0, 0.28, 0, 1, 1, 0.6),
        T(new THREE.SphereGeometry(0.075, 8, 6), -0.16, 0.5, 0),
        T(new THREE.SphereGeometry(0.075, 8, 6), 0.16, 0.5, 0)
      ]);
    case 'head':
      return clean([
        T(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 8), 0, 0.04, 0),
        T(new THREE.SphereGeometry(0.1, 12, 9), 0, 0.17, 0, 0.9, 1.12, 1.0),
        T(new THREE.SphereGeometry(0.02, 6, 4), 0, 0.155, -0.098, 0.9, 1.2, 1),
        T(new THREE.SphereGeometry(0.02, 6, 4), -0.09, 0.165, 0.0, 0.6, 1.2, 0.9),
        T(new THREE.SphereGeometry(0.02, 6, 4), 0.09, 0.165, 0.0, 0.6, 1.2, 0.9)
      ]);
    case 'hair':
      return T(new THREE.SphereGeometry(0.106, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.52), 0, 0.185, 0.008, 0.95, 1.05, 1.04);
    case 'hairLong':
      return T(new THREE.BoxGeometry(0.19, 0.24, 0.06), 0, 0.1, 0.07);
    case 'upperArm':
      return T(new THREE.CapsuleGeometry(0.047, 0.22, 3, 8), 0, -0.14, 0);
    case 'forearm':
      return T(new THREE.CapsuleGeometry(0.039, 0.2, 3, 8), 0, -0.13, 0);
    case 'hand':
      return T(new THREE.SphereGeometry(0.042, 8, 6), 0, -0.05, 0, 0.75, 1.2, 0.5);
    case 'thigh':
      return T(new THREE.CapsuleGeometry(0.068, 0.32, 3, 8), 0, -0.22, 0);
    case 'shin':
      return T(new THREE.CapsuleGeometry(0.053, 0.34, 3, 8), 0, -0.22, 0);
    case 'shoe':
      return T(new THREE.BoxGeometry(0.1, 0.075, 0.25), 0, -0.035, -0.055);
    case 'bag':
      return clean([
        T(new THREE.BoxGeometry(0.26, 0.3, 0.12), 0, -0.24, 0),
        T(new THREE.TorusGeometry(0.06, 0.008, 4, 10, Math.PI), 0, -0.09, 0)
      ]);
    case 'phone':
      return T(new THREE.BoxGeometry(0.07, 0.01, 0.13), 0, -0.08, -0.02);
  }
}

/** How many of each part a person has. */
const PER: Record<PartName, number> = {
  pelvis: 1, skirt: 1, torso: 1, head: 1, hair: 1, hairLong: 1, upperArm: 2, forearm: 2, hand: 2, thigh: 2, shin: 2, shoe: 2, bag: 1, phone: 1
};

const SKIN = [0x8d5a3b, 0x6b4226, 0xc68e64, 0xe0b48e, 0x4a2c1a, 0xa8714a, 0xf0c8a4];
const HAIR = [0x1a1410, 0x2a1d14, 0x4a3020, 0x111111, 0x6a5a48, 0xb8b0a4, 0x3a2418];
const TOPS = [0x2f4a6b, 0xe8e6df, 0x6b2f3a, 0x3b5a3a, 0x5b5f66, 0x8a6a4a, 0x1f2a44, 0xc23b5a, 0xd8a03a, 0x2c6e8a, 0xf2ece0, 0x7a3a8a, 0x3a3d40, 0xc8643a];
const LEGS = [0x1f2a44, 0x2a2c30, 0x3a3d40, 0x4a5a78, 0x6a5a48, 0x1a1a1c, 0x5a6a7a, 0xc8b89a];
const SHOES = [0x111111, 0x3a2418, 0xf2f2f2, 0x5a3a24, 0x2a2c30];
const BAGS = [0xf2ece0, 0x2c6e8a, 0x3b5a3a, 0xc8a070, 0x1f1f22];

type Job = 'walk' | 'shop' | 'vendor' | 'sit';

interface Person {
  job: Job;
  /** Where they stand and which way they face (yaw, as the game's: forward is (−sin, 0, −cos)). */
  pos: THREE.Vector3;
  yaw: number;
  scale: number;
  /** Walking: the lane (x), which way along it (±1 in z), how fast; the stride's phase. */
  laneX: number;
  dir: number;
  speed: number;
  phase: number;
  /** Their own clock offset, so nobody moves in step with anyone else. */
  seed: number;
  /** What they wear and carry. */
  look: { skin: number; hair: number; top: number; legs: number; shoes: number; bag: number | null; phone: boolean; skirt: number | null; long: boolean; bald: boolean };
  /** Shopping: the stall they're at, how long before they move on, and the way there. */
  stall: number;
  linger: number;
  route: THREE.Vector3[];
  /** Hold a child's pace to this parent's. */
  follow?: Person;
  offset?: THREE.Vector3;
}

export interface StreetLayout {
  /** x of the lobby's glass: the street starts here. */
  x0: number;
  /** The stalls' fronts (where a shopper stands, facing +x) and where their stallholder stands behind. */
  stalls: { front: THREE.Vector3; back: THREE.Vector3 }[];
  /** Bench seats: where a sitter's hips are, and which way they face. */
  seats: { at: THREE.Vector3; yaw: number }[];
}

export class StreetLife {
  readonly group = new THREE.Group();
  private parts = new Map<PartName, THREE.InstancedMesh>();
  private people: Person[] = [];
  /** 0..1: how hard a wind's blowing down the street (toward +z) for them to lean into. */
  wind = 0;
  /** Nothing new down the near side of the road: there's somebody in it. */
  quiet = false;
  private cars: { g: THREE.Group; x: number; dir: number; speed: number; z: number; wait: number }[] = [];
  private t = 0;
  // The skeleton every person is posed on in turn
  private j = {
    root: new THREE.Object3D(),
    hips: new THREE.Object3D(),
    torso: new THREE.Object3D(),
    neck: new THREE.Object3D(),
    shoulder: [new THREE.Object3D(), new THREE.Object3D()],
    elbow: [new THREE.Object3D(), new THREE.Object3D()],
    wrist: [new THREE.Object3D(), new THREE.Object3D()],
    hip: [new THREE.Object3D(), new THREE.Object3D()],
    knee: [new THREE.Object3D(), new THREE.Object3D()],
    ankle: [new THREE.Object3D(), new THREE.Object3D()]
  };
  private static zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly L: StreetLayout) {
    const rnd = seeded(4242);
    this.rig();
    const x0 = L.x0;

    // ---- Who's out
    const dress = (p: Partial<Person['look']> = {}): Person['look'] => {
      const skirt = rnd() < 0.28 ? (rnd() < 0.5 ? TOPS[Math.floor(rnd() * TOPS.length)] : LEGS[Math.floor(rnd() * LEGS.length)]) : null;
      return {
        skin: SKIN[Math.floor(rnd() * SKIN.length)],
        hair: HAIR[Math.floor(rnd() * HAIR.length)],
        top: TOPS[Math.floor(rnd() * TOPS.length)],
        legs: LEGS[Math.floor(rnd() * LEGS.length)],
        shoes: SHOES[Math.floor(rnd() * SHOES.length)],
        bag: rnd() < 0.35 ? BAGS[Math.floor(rnd() * BAGS.length)] : null,
        phone: rnd() < 0.15,
        skirt,
        long: rnd() < (skirt !== null ? 0.7 : 0.15),
        bald: rnd() < 0.08,
        ...p
      };
    };
    const person = (job: Job, pos: THREE.Vector3, yaw: number, extra: Partial<Person> = {}): Person => {
      const p: Person = {
        job, pos: pos.clone(), yaw, scale: 0.94 + rnd() * 0.12, laneX: pos.x, dir: 1, speed: 1.25, phase: rnd() * 6.28,
        seed: rnd() * 100, look: dress(), stall: -1, linger: 0, route: [], ...extra
      };
      if (p.look.phone) p.look.bag = null;
      this.people.push(p);
      return p;
    };
    // Walking: two lanes each way on this pavement (one by the glass, one by the kerb), two on the far one
    const lanes: [number, number][] = [[x0 + 4.3, 1], [x0 + 4.9, -1], [x0 + 10.6, 1], [x0 + 11.3, -1], [x0 + 29.0, 1], [x0 + 29.7, -1]];
    lanes.forEach(([x, dir], li) => {
      const n = li < 2 ? 7 : 6;
      const speed = 1.15 + rnd() * 0.3;
      for (let i = 0; i < n; i++) {
        const z = -52 + (104 / n) * (i + rnd() * 0.6);
        const p = person('walk', V(x, 0, z), dir > 0 ? Math.PI : 0, { laneX: x, dir, speed: speed + (rnd() - 0.5) * 0.06 });
        // Now and then, a child alongside
        if (i % 3 === 1 && li % 2 === 0) {
          const kid = person('walk', V(x + 0.45, 0, z), p.yaw, { laneX: x + 0.45, dir, speed: p.speed, scale: 0.6 + rnd() * 0.08, follow: p, offset: V(0.45, 0, 0) });
          kid.look.bag = null;
          kid.look.phone = false;
          kid.look.skirt = null;
          p.look.phone = false;
        }
      }
    });
    // The stallholders, behind their stalls, facing out (−x)
    L.stalls.forEach((s) => person('vendor', s.back, Math.PI / 2, { look: dress({ bag: null, phone: false }) }));
    // Shoppers, at some of the stalls (facing +x, at the goods)
    for (const i of [0, 2, 3, 5, 6]) {
      const s = L.stalls[i];
      if (!s) continue;
      const p = person('shop', s.front.clone().add(V(0, 0, (rnd() - 0.5) * 0.8)), -Math.PI / 2, { stall: i, linger: 4 + rnd() * 10 });
      p.look.phone = false;
    }
    // On the benches
    for (const s of L.seats) person('sit', s.at, s.yaw, { look: dress({ phone: rnd() < 0.5, bag: null }) });

    // ---- The parts, instanced over everyone
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const n = this.people.length;
    for (const name of Object.keys(PER) as PartName[]) {
      const m = new THREE.InstancedMesh(partGeometry(name), white, n * PER[name]);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      this.parts.set(name, m);
      this.group.add(m);
    }
    this.colour();

    // ---- Traffic: two each way, parked cars are the builder's
    const colours = [0x3a6ea8, 0xb8262a, 0xe8e6df, 0x2a2c30, 0x9aa0a6, 0x2f5a46, 0xd8a03a, 0x5a2a4a];
    for (let i = 0; i < 4; i++) {
      const dir = i % 2 ? 1 : -1;
      const g = car(colours[i * 2 % colours.length]);
      foldRig([g]);
      g.rotation.y = dir > 0 ? Math.PI : 0;
      this.group.add(g);
      this.cars.push({ g, x: dir < 0 ? x0 + 17.6 : x0 + 24.4, dir, speed: 7 + rnd() * 4, z: -dir * (20 + i * 30), wait: 0 });
    }
    this.update(0);
  }

  /** Joints, parented as a body is. */
  private rig(): void {
    const j = this.j;
    j.root.add(j.hips);
    j.hips.add(j.torso);
    j.torso.add(j.neck);
    j.neck.position.set(0, 0.56, 0);
    for (let s = 0; s < 2; s++) {
      const x = s === 0 ? -1 : 1;
      j.torso.add(j.shoulder[s]);
      j.shoulder[s].position.set(x * 0.205, 0.5, 0);
      j.shoulder[s].add(j.elbow[s]);
      j.elbow[s].position.set(0, -0.29, 0);
      j.elbow[s].add(j.wrist[s]);
      j.wrist[s].position.set(0, -0.26, 0);
      j.hips.add(j.hip[s]);
      j.hip[s].position.set(x * 0.092, -0.02, 0);
      j.hip[s].add(j.knee[s]);
      j.knee[s].position.set(0, -0.44, 0);
      j.knee[s].add(j.ankle[s]);
      j.ankle[s].position.set(0, -0.44, 0);
    }
    j.torso.position.set(0, 0.06, 0);
  }

  /** Everyone's colours, part by part (set once). */
  private colour(): void {
    const c = new THREE.Color();
    this.people.forEach((p, i) => {
      const L = p.look;
      const set = (name: PartName, k: number, hex: number): void => this.parts.get(name)!.setColorAt(i * PER[name] + k, c.setHex(hex));
      const sleeve = (p.seed | 0) % 3 === 0 ? L.skin : L.top;
      set('pelvis', 0, L.skirt ?? L.legs);
      set('skirt', 0, L.skirt ?? L.legs);
      set('torso', 0, L.top);
      set('head', 0, L.skin);
      set('hair', 0, L.hair);
      set('hairLong', 0, L.hair);
      set('bag', 0, L.bag ?? 0);
      set('phone', 0, 0x1a1a1c);
      for (let k = 0; k < 2; k++) {
        set('upperArm', k, L.top);
        set('forearm', k, sleeve);
        set('hand', k, L.skin);
        set('thigh', k, L.skirt !== null ? L.skin : L.legs);
        set('shin', k, L.skirt !== null ? L.skin : L.legs);
        set('shoe', k, L.shoes);
      }
    });
    for (const m of this.parts.values()) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  /** Show or hide the lot (nobody on the call floor can see the street). */
  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  update(dt: number): void {
    if (!this.group.visible && dt > 0) return;
    this.t += dt;
    for (const p of this.people) this.move(p, dt);
    this.people.forEach((p, i) => this.pose(p, i));
    for (const m of this.parts.values()) m.instanceMatrix.needsUpdate = true;
    for (const c of this.cars) {
      if (this.quiet && c.dir < 0 && Math.abs(c.z) > 55) c.wait = Math.max(c.wait, 1 + Math.random() * 3);
      if (c.wait > 0) {
        c.wait -= dt;
        c.g.visible = false;
        continue;
      }
      c.g.visible = true;
      c.z += c.dir * c.speed * dt;
      if (Math.abs(c.z) > 145) {
        c.z = -c.dir * 145;
        c.wait = 2 + Math.random() * 9;
        c.speed = 7 + Math.random() * 4;
      }
      c.g.position.set(c.x, -0.12, c.z);
    }
  }

  private move(p: Person, dt: number): void {
    switch (p.job) {
      case 'walk': {
        if (p.follow) {
          p.pos.copy(p.follow.pos).add(p.offset!);
          p.yaw = p.follow.yaw;
          // Little legs: more steps to keep up
          p.phase = p.follow.phase * 1.45;
          return;
        }
        p.pos.z += p.dir * p.speed * dt;
        p.pos.x = p.laneX + 0.08 * Math.sin(this.t * 0.3 + p.seed);
        p.phase += (dt * p.speed * Math.PI * 2) / 1.45;
        if (p.pos.z * p.dir > 55) p.pos.z = -p.dir * 55;
        break;
      }
      case 'shop': {
        const L = this.L;
        if (p.route.length) {
          // Off to another stall: along the front of the stalls and in to it
          const to = p.route[0];
          const d = to.clone().sub(p.pos).setY(0);
          const len = d.length();
          const step = 1.1 * dt;
          if (len <= step) {
            p.pos.copy(to);
            p.route.shift();
            if (!p.route.length) p.linger = 5 + Math.random() * 12;
          } else {
            p.pos.addScaledVector(d.normalize(), step);
            p.yaw = this.turn(p.yaw, Math.atan2(-d.x, -d.z), dt * 6);
          }
          p.phase += (dt * 1.1 * Math.PI * 2) / 1.45;
        } else {
          p.yaw = this.turn(p.yaw, -Math.PI / 2, dt * 3);
          p.linger -= dt;
          if (p.linger <= 0 && L.stalls.length > 1) {
            // Somewhere else: a stall nobody's at
            const taken = new Set(this.people.filter((q) => q.job === 'shop').map((q) => q.stall));
            const free = L.stalls.map((_, i) => i).filter((i) => !taken.has(i));
            const next = free.length ? free[Math.floor(Math.random() * free.length)] : p.stall;
            if (next === p.stall) {
              p.linger = 6;
              break;
            }
            const at = L.stalls[next].front.clone().add(V(0, 0, (Math.random() - 0.5) * 0.8));
            const lane = L.x0 + 5.3;
            p.route = [V(lane, 0, p.pos.z), V(lane, 0, at.z), at];
            p.stall = next;
          }
        }
        break;
      }
      default:
        break;
    }
  }

  private turn(from: number, to: number, k: number): number {
    const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    return from + d * Math.min(1, k);
  }

  /** Pose the skeleton as this person is now, and write their parts out. */
  private pose(p: Person, i: number): void {
    const j = this.j;
    const t = this.t + p.seed;
    const walking = p.job === 'walk' || (p.job === 'shop' && p.route.length > 0);
    // Rest
    j.root.position.copy(p.pos);
    j.root.rotation.set(0, p.yaw, 0);
    j.root.scale.setScalar(p.scale);
    j.hips.position.set(0, 0.955, 0);
    j.hips.rotation.set(0, 0, 0);
    j.torso.rotation.set(0, 0, 0);
    j.neck.rotation.set(0, 0, 0);
    for (let s = 0; s < 2; s++) {
      const x = s === 0 ? -1 : 1;
      j.shoulder[s].rotation.set(0, 0, x * 0.07);
      j.elbow[s].rotation.set(0.15, 0, 0);
      j.wrist[s].rotation.set(0, 0, 0);
      j.hip[s].rotation.set(0, 0, 0);
      j.knee[s].rotation.set(-0.04, 0, 0);
      j.ankle[s].rotation.set(0, 0, 0);
    }
    let reachR = 0;
    if (walking) {
      const ph = p.phase;
      const s = Math.sin(ph);
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 1 : -1;
        const sw = side * s;
        const fwd = Math.max(0, side * Math.cos(ph));
        j.hip[k].rotation.x = 0.42 * sw;
        j.knee[k].rotation.x = -(0.08 + 0.75 * fwd);
        j.ankle[k].rotation.x = 0.25 * fwd - 0.1 * Math.max(0, -sw);
        j.shoulder[k].rotation.x = -0.36 * sw;
        j.elbow[k].rotation.x = 0.22 + 0.18 * Math.max(0, -sw);
      }
      j.hips.position.y = 0.955 + 0.022 * Math.cos(2 * ph);
      j.hips.rotation.y = -0.07 * s;
      j.torso.rotation.y = 0.12 * s;
      j.torso.rotation.x = -0.04;
      j.neck.rotation.y = -0.05 * s + 0.25 * Math.sin(t * 0.21) * Math.max(0, Math.sin(t * 0.13));
    } else if (p.job === 'sit') {
      j.hips.position.y = 0.53;
      j.torso.rotation.x = 0.08;
      for (let k = 0; k < 2; k++) {
        j.hip[k].rotation.set(1.45, 0, (k === 0 ? -1 : 1) * 0.06);
        j.knee[k].rotation.x = -1.4 + 0.08 * k;
        j.ankle[k].rotation.x = 0;
        // Hands in the lap
        j.shoulder[k].rotation.set(0.45, 0, (k === 0 ? -1 : 1) * 0.12);
        j.elbow[k].rotation.x = 0.85;
      }
      j.neck.rotation.set(-0.05, 0.35 * Math.sin(t * 0.17), 0);
    } else {
      // Standing: weight shifting from foot to foot
      const sway = Math.sin(t * 0.6);
      j.hips.position.x = 0.02 * sway;
      j.hips.rotation.z = 0.03 * sway;
      j.torso.rotation.z = -0.035 * sway;
      j.hip[0].rotation.z = -0.03 * sway - 0.03;
      j.hip[1].rotation.z = -0.03 * sway + 0.03;
      if (p.job === 'vendor') {
        // Hands on the counter, leaning on it; now and then one comes up to point something out
        j.torso.rotation.x = -0.18;
        const point = Math.max(0, Math.sin(t * 0.35) - 0.6) / 0.4;
        for (let k = 0; k < 2; k++) {
          j.shoulder[k].rotation.x = 0.55 + (k === 1 ? 0.6 * point : 0);
          j.elbow[k].rotation.x = 0.75 - (k === 1 ? 0.5 * point : 0);
        }
        j.neck.rotation.set(0.1, 0.4 * Math.sin(t * 0.23), 0);
      } else {
        // Shopping: looking over the goods, picking one up now and then
        j.torso.rotation.x = -0.12;
        reachR = Math.max(0, Math.sin(t * 0.5) - 0.4) / 0.6;
        j.shoulder[1].rotation.x = 0.25 + 0.75 * reachR;
        j.elbow[1].rotation.x = 0.35 + 0.35 * reachR;
        j.shoulder[0].rotation.x = 0.1;
        j.neck.rotation.set(0.35, 0.35 * Math.sin(t * 0.3), 0);
      }
    }
    // On the phone: one hand up in front of them, head down to it
    const phone = p.look.phone && p.job !== 'vendor';
    if (phone) {
      j.shoulder[1].rotation.x = 0.35;
      j.shoulder[1].rotation.z = 0.15;
      j.elbow[1].rotation.x = 1.45;
      j.wrist[1].rotation.x = 0.2;
      j.neck.rotation.x = 0.4;
      j.neck.rotation.y = -0.1;
    }
    // A gale down the street: bent into it (or shoved along by it), chin down, an arm up across the eyes
    if (this.wind > 0) {
      const w = this.wind * (0.9 + 0.1 * Math.sin(t * 2.3));
      const into = Math.cos(p.yaw); // 1: walking into it (his front's -z), -1: it's at his back
      const side = Math.sin(p.yaw);
      if (p.job !== 'sit') {
        j.torso.rotation.x -= w * (0.2 + 0.22 * Math.max(0, into));
        j.torso.rotation.z += w * 0.16 * side;
      }
      j.neck.rotation.x -= w * 0.22;
      if (!phone && p.job !== 'vendor' && into > -0.6 && Math.sin(p.seed * 5.1) > -0.45) {
        j.shoulder[0].rotation.set(1.35 * w, 0, 0.35 * w);
        j.elbow[0].rotation.x = 1.7 * w;
        j.elbow[0].rotation.z = 0;
      }
    }
    j.root.updateMatrixWorld(true);

    // ---- Out to the instances
    const L = p.look;
    const put = (name: PartName, k: number, node: THREE.Object3D | null): void => {
      const m = this.parts.get(name)!;
      m.setMatrixAt(i * PER[name] + k, node ? node.matrixWorld : StreetLife.zero);
    };
    put('pelvis', 0, j.hips);
    put('skirt', 0, L.skirt !== null ? j.hips : null);
    put('torso', 0, j.torso);
    put('head', 0, j.neck);
    put('hair', 0, L.bald ? null : j.neck);
    put('hairLong', 0, L.long && !L.bald ? j.neck : null);
    put('bag', 0, L.bag !== null && p.job === 'walk' ? j.wrist[0] : null);
    put('phone', 0, phone ? j.wrist[1] : null);
    for (let k = 0; k < 2; k++) {
      put('upperArm', k, j.shoulder[k]);
      put('forearm', k, j.elbow[k]);
      put('hand', k, j.wrist[k]);
      put('thigh', k, j.hip[k]);
      put('shin', k, j.knee[k]);
      put('shoe', k, j.ankle[k]);
    }
  }

  dispose(): void {
    for (const m of this.parts.values()) {
      m.geometry.dispose();
      m.dispose();
    }
  }
}
