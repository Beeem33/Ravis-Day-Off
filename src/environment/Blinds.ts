import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Venetian blinds, slat by slat. Every slat is a rigid strip hung on the
 * ladder cords: with the bottom rail part way up, the lowest ones have come
 * to rest on it, flat, one on the next, and the rest hang above as they were.
 * That's how they go up and it's how they come down; nothing stretches.
 *
 * Origin at the top middle, facing +Z, hanging down.
 */

/** Slat to slat, hanging; and stacked on the rail. */
const PITCH = 0.042;
const STACK = 0.0046;
const DEPTH = 0.047;
/** From the top of the blinds down to the first slat. */
const FIRST = 0.045;

export interface BlindOpts {
  /** How far down the bottom rail is. The slats that don't fit above it are stacked on it. */
  drop: number;
  /** How far down it comes with the blinds let right down. */
  full: number;
  /** Slats' tilt, radians: 0 flat (open), 1.2 nearly shut. */
  tilt?: number;
  /** Chance of a slat having gone, or hanging by one end. */
  wreck?: number;
  /** One end lower than the other, metres. */
  crooked?: number;
  seed?: number;
}

export interface BlindLooks {
  slat: THREE.Material;
  rail: THREE.Material;
  tape: THREE.Material;
  cord: THREE.Material;
}

function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** One slat, flat, `w` long: a strip with a slight crown to it. */
function slat(w: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, DEPTH, 1, 2);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, 0.0035 * (1 - (p.getZ(i) / (DEPTH / 2)) ** 2));
  g.computeVertexNormals();
  return g;
}

/** Where slat `i` of `n` is with the rail `drop` down: how far below the top, and how much of its tilt it still has. */
function hang(i: number, n: number, drop: number): { y: number; k: number } {
  const free = FIRST + i * PITCH;
  const rest = drop - 0.016 - (n - 1 - i) * STACK;
  if (rest >= free) return { y: free, k: THREE.MathUtils.clamp((rest - free) / PITCH, 0, 1) };
  return { y: rest, k: 0 };
}

/** How deep the pile of them on the rail is (they're too thin to see edge on: a block a touch narrower than they are goes in behind their edges). */
function piled(n: number, drop: number): number {
  let k = 0;
  for (let i = n - 1; i >= 0 && hang(i, n, drop).k === 0; i--) k++;
  return k > 1 ? k * STACK : 0;
}

const count = (full: number): number => Math.floor((full - FIRST - 0.02) / PITCH) + 1;

/** Blinds nobody's going to touch: one mesh of slats, the rail, the tapes and the cord. */
export function fixedBlinds(w: number, o: BlindOpts, looks: BlindLooks): THREE.Group {
  const r = rng(o.seed ?? 7);
  const g = new THREE.Group();
  const n = count(o.full);
  const tilt = o.tilt ?? 1.1;
  const crooked = o.crooked ?? 0;
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const roll = r();
    const twist = (r() - 0.5) * 0.06;
    const { y, k } = hang(i, n, o.drop);
    const loose = !!o.wreck && k > 0.5 && roll < o.wreck;
    if (loose && roll < o.wreck! * 0.35) continue;
    const s = slat(w);
    s.rotateX(tilt * k + twist * k);
    if (loose) {
      // One cord's gone: it hangs down off the other, behind the rest of them
      const side = r() < 0.5 ? -1 : 1;
      const room = Math.max(0.08, o.full - y - 0.03);
      const fall = Math.min(0.14 + r() * 0.36, Math.asin(Math.min(1, room / (0.92 * w))));
      s.translate(side * w * 0.42, 0, 0);
      s.rotateZ(-side * fall);
      s.translate(-side * w * 0.42, 0, -0.03);
    }
    s.translate(0, -y, 0);
    if (crooked) {
      const p = s.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < p.count; v++) p.setY(v, p.getY(v) - crooked * (p.getX(v) / w + 0.5) * (y / o.drop));
    }
    geos.push(s);
  }
  g.add(new THREE.Mesh(mergeGeometries(geos, false)!, looks.slat));
  const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.022, 0.05), looks.rail);
  rail.position.y = -o.drop - crooked / 2;
  rail.rotation.z = -Math.atan2(crooked, w);
  g.add(rail);
  const pile = piled(n, o.drop);
  if (pile) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w - 0.002, pile, DEPTH - 0.006), looks.slat);
    b.position.y = rail.position.y + 0.013 + pile / 2;
    b.rotation.z = rail.rotation.z;
    g.add(b);
  }
  for (const s of [-0.36, 0.36]) {
    const len = o.drop + crooked * (s + 0.5);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.012, len, 0.002), looks.tape);
    t.position.set(s * w, -len / 2, 0.026);
    g.add(t);
  }
  // The cord it's worked by, on the room's side: the further up they are the longer it hangs
  const len = 0.5 + (o.full - o.drop) * 0.6;
  const cord = new THREE.Mesh(new THREE.BoxGeometry(0.007, len, 0.007), looks.cord);
  cord.position.set(w / 2 - 0.09, -len / 2, -0.06);
  g.add(cord);
  return g;
}

/**
 * Blinds somebody works: `set(lift)` puts the bottom rail that far up off the
 * bottom, with however many slats that gathers sat on it.
 */
export class LiftingBlinds {
  readonly group = new THREE.Group();
  private readonly n: number;
  private readonly slats: THREE.InstancedMesh;
  private readonly rail: THREE.Mesh;
  private readonly pile: THREE.Mesh;
  private readonly tapes: THREE.Mesh[] = [];
  private readonly pull = new THREE.Group();
  private readonly line: THREE.Mesh;
  private at = -1;
  private sway = 0;
  private static m = new THREE.Matrix4();
  private static q = new THREE.Quaternion();
  private static e = new THREE.Euler();
  private static p = new THREE.Vector3();
  private static one = new THREE.Vector3(1, 1, 1);

  /** `cordX`: where the cord hangs, along the window; `grip`: how far below the top the end of it is with the blinds down. */
  constructor(
    w: number,
    private full: number,
    private tilt: number,
    looks: BlindLooks,
    readonly cordX: number,
    private grip: number
  ) {
    this.n = count(full);
    this.slats = new THREE.InstancedMesh(slat(w), looks.slat.clone(), this.n);
    this.rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.022, 0.05), looks.rail);
    this.pile = new THREE.Mesh(new THREE.BoxGeometry(w - 0.002, 1, DEPTH - 0.006).translate(0, 0.5, 0), looks.slat);
    this.group.add(this.slats, this.rail, this.pile);
    for (const s of [-0.36, 0.36]) {
      const g = new THREE.BoxGeometry(0.012, 1, 0.002);
      g.translate(0, -0.5, 0);
      const t = new THREE.Mesh(g, looks.tape);
      t.position.set(s * w, 0, 0.026);
      this.tapes.push(t);
      this.group.add(t);
    }
    const lg = new THREE.CylinderGeometry(0.0045, 0.0045, 1, 6);
    lg.translate(0, -0.5, 0);
    this.line = new THREE.Mesh(lg, looks.cord);
    this.pull.position.set(cordX, 0, LiftingBlinds.CORD_Z);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.013, 0.045, 8), looks.cord);
    knob.name = 'knob';
    this.pull.add(this.line, knob);
    this.group.add(this.pull);
    this.set(0);
    // (shut is as big as it gets: culled by that however far up they are)
    this.slats.computeBoundingSphere();
  }

  /** How far into the room the cord hangs clear of the slats. */
  static readonly CORD_Z = -0.075;

  /** Where along the cord the hand is, below the top, with the rail `lift` up. */
  hold(lift: number): number {
    return this.grip + lift;
  }

  /** The rail `lift` up off the bottom, and rocked by `sway` radians (jerked up, or just dropped). */
  set(lift: number, sway = 0): void {
    if (Math.abs(lift - this.at) < 1e-4 && Math.abs(sway - this.sway) < 1e-4) return;
    this.at = lift;
    this.sway = sway;
    const L = LiftingBlinds;
    const drop = this.full - lift;
    for (let i = 0; i < this.n; i++) {
      const { y, k } = hang(i, this.n, drop);
      L.q.setFromEuler(L.e.set(this.tilt * k + ((i * 7919) % 13) * 0.004 * k, 0, sway * (1 - k)));
      this.slats.setMatrixAt(i, L.m.compose(L.p.set(0, -y, 0), L.q, L.one));
    }
    this.slats.instanceMatrix.needsUpdate = true;
    this.rail.position.y = -drop;
    this.rail.rotation.z = sway;
    const pile = piled(this.n, drop);
    this.pile.visible = pile > 0;
    this.pile.scale.y = Math.max(0.001, pile);
    this.pile.position.y = 0.013 - drop;
    this.pile.rotation.z = sway;
    for (const t of this.tapes) t.scale.y = drop;
    const end = this.hold(lift) + 0.09;
    this.line.scale.y = end;
    this.pull.getObjectByName('knob')!.position.y = -end - 0.02;
  }
}
