import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Enemy } from '../entities/Enemy';
import type { HitmanVisual } from '../entities/HitmanVisual';
import type { ParticleManager } from '../fx/ParticleManager';
import type { BloodDecalSystem } from '../fx/BloodDecalSystem';
import type { AudioManager } from '../core/AudioManager';

/** What the gore needs of the range. */
export interface GoreHost {
  scene: THREE.Scene;
  world: () => CANNON.World;
  particles: () => ParticleManager;
  decals: () => BloodDecalSystem;
  audio: AudioManager;
  spatter: (point: THREE.Vector3, dir: THREE.Vector3, big: boolean) => void;
  floorAt: (p: THREE.Vector3) => number;
  addDebris: (mesh: THREE.Object3D, body: CANNON.Body) => void;
}

/**
 * Where a limb comes off: the bone the cut is made at, the ragdoll joint
 * that is broken (parent body → child body), and the bones of the loose
 * piece that ride which of its bodies.
 */
interface Cut {
  limb: string;
  bone: string;
  parent: string;
  child: string;
  drive: [string, string][];
  /** Stump size, metres. */
  r: number;
}

const CUTS: Record<string, Cut> = {};
for (const sd of ['L', 'R']) {
  const s = sd === 'L' ? 'L' : 'R';
  CUTS[`UpperArm_${sd}`] = { limb: `arm${s}`, bone: `UpperArm_${sd}`, parent: 'torso', child: `arm${s}`, drive: [[`UpperArm_${sd}`, `arm${s}`], [`LowerArm_${sd}`, `fore${s}`]], r: 0.055 };
  CUTS[`LowerArm_${sd}`] = { limb: `arm${s}`, bone: `LowerArm_${sd}`, parent: `arm${s}`, child: `fore${s}`, drive: [[`LowerArm_${sd}`, `fore${s}`]], r: 0.045 };
  CUTS[`UpperLeg_${sd}`] = { limb: `leg${s}`, bone: `UpperLeg_${sd}`, parent: 'pelvis', child: `leg${s}`, drive: [[`UpperLeg_${sd}`, `leg${s}`], [`LowerLeg_${sd}`, `shin${s}`]], r: 0.08 };
  CUTS[`LowerLeg_${sd}`] = { limb: `leg${s}`, bone: `LowerLeg_${sd}`, parent: `leg${s}`, child: `shin${s}`, drive: [[`LowerLeg_${sd}`, `shin${s}`]], r: 0.065 };
}
CUTS.Head = { limb: 'head', bone: 'Head', parent: 'torso', child: 'head', drive: [['Head', 'head']], r: 0.06 };

/** The bone a hitbox hangs on → the cut that takes it off. */
const CUT_FOR: Record<string, string> = {
  Shoulder_L: 'UpperArm_L',
  Shoulder_R: 'UpperArm_R',
  UpperArm_L: 'UpperArm_L',
  UpperArm_R: 'UpperArm_R',
  LowerArm_L: 'LowerArm_L',
  LowerArm_R: 'LowerArm_R',
  Hand_L: 'LowerArm_L',
  Hand_R: 'LowerArm_R',
  UpperLeg_L: 'UpperLeg_L',
  UpperLeg_R: 'UpperLeg_R',
  LowerLeg_L: 'LowerLeg_L',
  LowerLeg_R: 'LowerLeg_R',
  Foot_L: 'LowerLeg_L',
  Foot_R: 'LowerLeg_R',
  Toe_L: 'LowerLeg_L',
  Toe_R: 'LowerLeg_R',
  Head: 'Head'
};

/** Small enough that what it scales is gone; big enough to be undone in a matrix. */
const GONE = 1e-3;

interface Piece {
  enemy: Enemy;
  model: THREE.Object3D;
  rootBone: THREE.Object3D;
  bones: { bone: THREE.Object3D; body: CANNON.Body; offset: THREE.Matrix4 }[];
  first: CANNON.Body;
  /** Off a man still alive: the limb's own bodies (and the knee between them), not his ragdoll's — taken out with it. */
  own?: { bodies: CANNON.Body[]; joints: CANNON.Constraint[] };
}

interface Bleed {
  at: THREE.Object3D;
  out: THREE.Vector3;
  t: number;
  next: number;
  /** A stump on a man still moving: it points out of him along the bone it's on, wherever he's got to. */
  living?: boolean;
}

/**
 * Shotgun V2's gore, in every level and the range: a limb shot off a
 * dead man. Its ragdoll joint is broken so the limb flies on its own body; on
 * the skinned model the limb is shrunk away to nothing at the joint (a
 * wet stump capped over it, pumping blood for a moment), and a copy of the
 * man with everything BUT that limb shrunk away rides the loose body.
 */
export class RangeGore {
  private pieces: Piece[] = [];
  private bleeds: Bleed[] = [];
  private cut = new Map<Enemy, Set<string>>();
  /** Limbs off men still alive: when they die, their ragdoll's copy of it is let go of too. */
  private living = new Map<Enemy, Cut[]>();
  /** Meat: a few lumpy shapes, and matte, textured flesh to cover them (made on first use). */
  private static meatGeos: THREE.BufferGeometry[] = [];
  private static meatMats: THREE.Material[] = [];
  private static stumpMat: THREE.Material | null = null;
  private static boneMat: THREE.Material | null = null;
  private static boneGeo: THREE.BufferGeometry | null = null;
  private static MAX_PIECES = 24;
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();

  constructor(private host: GoreHost) {}

  /** Which cut a hit at `point` on this man would make (null: the torso, or he has no model). */
  cutAt(e: Enemy, point: THREE.Vector3, part: string): string | null {
    if (part === 'torso') return null;
    const hm = (e as unknown as { hitman?: HitmanVisual }).hitman;
    if (hm) return CUT_FOR[hm.boneNear(point).name] ?? (part === 'head' ? 'Head' : null);
    // (the primitive build: by part and side)
    if (part === 'head') return 'Head';
    // (their right as die() reckons it)
    const f = e.forwardDir(new THREE.Vector3());
    const right = new THREE.Vector3().subVectors(point, e.position).dot(new THREE.Vector3(-f.z, 0, f.x)) > 0;
    const sd = right ? 'R' : 'L';
    const low = part === 'leg' ? point.y - e.position.y < 0.41 : point.y - e.position.y < 1.11;
    return part === 'leg' ? (low ? `LowerLeg_${sd}` : `UpperLeg_${sd}`) : low ? `LowerArm_${sd}` : `UpperArm_${sd}`;
  }

  /**
   * Take a limb off a man who has just died (call straight after die()).
   * `dir` the shot's direction; `power` how hard the piece is thrown.
   * `far`: how far off he is to hear it, and one of several coming off at
   * once (a blast's: the blood they share is the blast's own).
   */
  sever(e: Enemy, cutName: string, point: THREE.Vector3, dir: THREE.Vector3, power = 1, far: number | null = null): boolean {
    const cut = CUTS[cutName];
    if (!cut) return false;
    const done = this.cut.get(e) ?? new Set<string>();
    if (done.has(cut.limb)) return false;
    const parts = e.ragdollParts();
    const pb = parts.get(cut.parent);
    const cb = parts.get(cut.child);
    if (!pb || !cb) return false;
    done.add(cut.limb);
    this.cut.set(e, done);
    const world = this.host.world();

    // The joint goes
    for (const c of [...world.constraints]) {
      if ((c.bodyA === pb && c.bodyB === cb) || (c.bodyA === cb && c.bodyB === pb)) world.removeConstraint(c);
    }

    // The model: the loose piece copied off him first, then his limb shrunk away
    const model = e.model;
    let stumpAt: THREE.Object3D | null = null;
    if (model && model.parent) {
      model.updateWorldMatrix(true, true);
      const orig = new Map<string, THREE.Object3D>();
      model.traverse((o) => {
        if ((o as THREE.Bone).isBone) orig.set(o.name, o);
      });
      const S = orig.get(cut.bone);
      if (S && S.parent) {
        this.makePiece(e, model, orig, cut, parts);
        S.scale.setScalar(GONE);
        // The stump on him: on the bone above, where the cut bone began
        stumpAt = this.stump(S.parent, S.position, cut.r, S.parent.getWorldScale(this.v).x);
        S.parent.add(stumpAt);
      }
    }

    // Thrown off along the shot, tumbling
    const mag = (6 + Math.random() * 3) * power * cb.mass;
    cb.wakeUp();
    pb.wakeUp();
    cb.applyImpulse(new CANNON.Vec3(dir.x * mag, Math.abs(dir.y) * mag * 0.4 + 2.2 * cb.mass * power, dir.z * mag));
    cb.angularVelocity.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22);
    e.unleash(0.6, 14);

    // Blood: a burst where it came off, a jet out of the stump for a second, chunks
    const { audio } = this.host;
    const particles = this.host.particles();
    const floor = this.host.floorAt(point);
    // (a lighter burst than the kill's own: two limbs off one man was four big clouds at once, a
    // screenful of red from close in, and the cost of it on the frame)
    if (far === null) {
      this.host.spatter(point, dir, false);
      particles.bloodMist(point, dir, false, floor);
    }
    // (on along the shot and up, away from whoever fired it: thrown back at him, or across, from
    // close in it was a screenful of it)
    particles.bloodSpray(point, dir.clone().setY(Math.max(0.35, dir.y + 0.45)).normalize(), false, floor);
    this.host.decals().place('pool', new THREE.Vector3(point.x, floor + 0.012, point.z), new THREE.Vector3(0, 1, 0), 0.9 + Math.random() * 0.6);
    if (far === null) {
      audio.gooSplat(0);
      audio.neckCrack();
    }
    if (stumpAt) {
      const out = new THREE.Vector3().subVectors(point, pb.position as unknown as THREE.Vector3).normalize();
      this.bleeds.push({ at: stumpAt, out, t: 1.3, next: 0 });
    }
    this.chunks(point, dir);
    return true;
  }

  /** Where each of a dead man's limbs (and his head) joins on, and what cuts there are to make in it: at the joint, then halfway. */
  limbs(e: Enemy): { cuts: string[]; at: THREE.Vector3; head: boolean }[] {
    const parts = e.ragdollParts();
    const done = this.cut.get(e);
    const out: { cuts: string[]; at: THREE.Vector3; head: boolean }[] = [];
    for (const [limb, cuts] of [
      ['legL', ['UpperLeg_L', 'LowerLeg_L']],
      ['legR', ['UpperLeg_R', 'LowerLeg_R']],
      ['armL', ['UpperArm_L', 'LowerArm_L']],
      ['armR', ['UpperArm_R', 'LowerArm_R']],
      ['head', ['Head']]
    ] as [string, string[]][]) {
      const b = parts.get(limb);
      if (b && !done?.has(limb)) out.push({ cuts, at: new THREE.Vector3(b.position.x, b.position.y, b.position.z), head: limb === 'head' });
    }
    return out;
  }

  /** Lumps of him, thrown. */
  meat(point: THREE.Vector3, dir: THREE.Vector3, times: number): void {
    for (let i = 0; i < times; i++) this.chunks(point, dir);
  }

  /**
   * A leg off a man still on his feet (the slow deaths' crawl): no ragdoll
   * to break, so the leg is given bodies of its own — thigh and shin, a knee
   * between them, as his ragdoll's would be — and flies on those; on him the
   * leg is shrunk away to a stump that goes on pumping as he drags himself
   * off. When he dies, afterDeath lets his ragdoll's own (unseen) leg go.
   */
  severAlive(e: Enemy, cutName: string, point: THREE.Vector3, dir: THREE.Vector3, power = 1): boolean {
    const cut = CUTS[cutName];
    const model = e.model;
    if (!cut || !cut.limb.startsWith('leg') || !model || !model.parent || !e.breathing) return false;
    const done = this.cut.get(e) ?? new Set<string>();
    if (done.has(cut.limb)) return false;
    model.updateWorldMatrix(true, true);
    const orig = new Map<string, THREE.Object3D>();
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) orig.set(o.name, o);
    });
    const S = orig.get(cut.bone);
    if (!S || !S.parent) return false;
    done.add(cut.limb);
    this.cut.set(e, done);
    const world = this.host.world();
    // The leg's bodies, where its bones are: a box down each, its +y towards the joint above
    const half: Record<string, CANNON.Vec3> = { leg: new CANNON.Vec3(0.085, 0.205, 0.095), shin: new CANNON.Vec3(0.08, 0.205, 0.09) };
    const parts = new Map<string, CANNON.Body>();
    const bodies: CANNON.Body[] = [];
    for (const [bone, bodyName] of cut.drive) {
      const b = orig.get(bone);
      const sd = bone.split('_')[1];
      const end = orig.get(bone.startsWith('Upper') ? `LowerLeg_${sd}` : `Foot_${sd}`);
      if (!b || !end) continue;
      const top = b.getWorldPosition(new THREE.Vector3());
      const bottom = end.getWorldPosition(new THREE.Vector3());
      const mid = top.clone().lerp(bottom, 0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bottom).normalize());
      const body = new CANNON.Body({
        mass: bodyName.startsWith('leg') ? 6 : 4,
        shape: new CANNON.Box(half[bodyName.startsWith('leg') ? 'leg' : 'shin']),
        position: new CANNON.Vec3(mid.x, mid.y, mid.z),
        linearDamping: 0.04,
        angularDamping: 0.5,
        collisionFilterGroup: 2,
        collisionFilterMask: 1
      });
      body.quaternion.set(q.x, q.y, q.z, q.w);
      world.addBody(body);
      parts.set(bodyName, body);
      bodies.push(body);
    }
    if (!bodies.length) return false;
    const joints: CANNON.Constraint[] = [];
    if (bodies.length === 2) {
      // The knee: the bottom of the thigh's box on the top of the shin's
      const knee = new CANNON.PointToPointConstraint(bodies[0], new CANNON.Vec3(0, -0.205, 0), bodies[1], new CANNON.Vec3(0, 0.205, 0), 1e4);
      knee.collideConnected = false;
      world.addConstraint(knee);
      joints.push(knee);
    }
    this.makePiece(e, model, orig, cut, parts, { bodies, joints });
    S.scale.setScalar(GONE);
    const stumpAt = this.stump(S.parent, S.position, cut.r, S.parent.getWorldScale(this.v).x);
    S.parent.add(stumpAt);
    // Off along the shot, tumbling
    const child = bodies[0];
    const mag = (6 + Math.random() * 3) * power * child.mass;
    child.applyImpulse(new CANNON.Vec3(dir.x * mag, Math.abs(dir.y) * mag * 0.4 + 2.2 * child.mass * power, dir.z * mag));
    for (const b of bodies) b.angularVelocity.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22);
    const list = this.living.get(e) ?? [];
    list.push(cut);
    this.living.set(e, list);
    // Blood: a burst where it came off, chunks, and the stump going on pumping a while as he crawls
    const { audio } = this.host;
    const particles = this.host.particles();
    const floor = this.host.floorAt(point);
    this.host.spatter(point, dir, true);
    particles.bloodMist(point, dir, true, floor);
    particles.bloodSpray(point, dir.clone().negate().setY(0.5).normalize(), true, floor);
    this.host.decals().place('pool', new THREE.Vector3(point.x, floor + 0.012, point.z), new THREE.Vector3(0, 1, 0), 0.9 + Math.random() * 0.6);
    audio.gooSplat(0);
    audio.neckCrack();
    this.bleeds.push({ at: stumpAt, out: new THREE.Vector3(0, -1, 0), t: 3.2, next: 0, living: true });
    this.chunks(point, dir);
    return true;
  }

  /** He's died with a limb already off him: his ragdoll's copy of it, unseen, is let go of rather than propping him up. */
  afterDeath(e: Enemy): void {
    const list = this.living.get(e);
    if (!list) return;
    this.living.delete(e);
    const parts = e.ragdollParts();
    const world = this.host.world();
    for (const cut of list) {
      const pb = parts.get(cut.parent);
      const cb = parts.get(cut.child);
      if (!pb || !cb) continue;
      for (const c of [...world.constraints]) {
        if ((c.bodyA === pb && c.bodyB === cb) || (c.bodyA === cb && c.bodyB === pb)) world.removeConstraint(c);
      }
    }
  }

  /** A copy of the man that shows only the severed limb, riding its loose bodies. */
  private makePiece(
    e: Enemy,
    model: THREE.Object3D,
    orig: Map<string, THREE.Object3D>,
    cut: Cut,
    parts: ReadonlyMap<string, CANNON.Body>,
    own?: Piece['own']
  ): void {
    // (cloning copies userData through JSON, and his hitboxes' point back at him: set aside for the copy)
    const saved: [THREE.Object3D, Record<string, unknown>][] = [];
    model.traverse((o) => {
      saved.push([o, o.userData]);
      o.userData = {};
    });
    let piece: THREE.Object3D;
    try {
      piece = cloneSkinned(model);
    } finally {
      for (const [o, u] of saved) o.userData = u;
    }
    piece.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.frustumCulled = false;
    });
    model.parent!.add(piece);
    const bones = new Map<string, THREE.Object3D>();
    piece.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones.set(o.name, o);
    });
    // The top bone of the skeleton: everything under it is shrunk to a point
    let rootBone: THREE.Object3D | null = bones.get(cut.bone) ?? null;
    while (rootBone?.parent && (rootBone.parent as THREE.Bone).isBone) rootBone = rootBone.parent;
    if (!rootBone) {
      piece.removeFromParent();
      return;
    }
    rootBone.scale.multiplyScalar(GONE);
    const driven: Piece['bones'] = [];
    for (const [name, bodyName] of cut.drive) {
      const bone = bones.get(name);
      const src = orig.get(name);
      const body = parts.get(bodyName);
      if (!bone || !src || !body) continue;
      // The bone's pose in its body's frame, as it is at the moment of the cut
      const bodyM = this.m.compose(
        this.v.set(body.position.x, body.position.y, body.position.z),
        this.q.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w),
        this.s.set(1, 1, 1)
      );
      const offset = bodyM.clone().invert().multiply(src.matrixWorld);
      // The model's limb isn't quite where the rig's box is: put the middle of
      // its bone on the box's centre, or a limb lying flat sinks into the floor
      const mid = RangeGore.segmentMid(src, orig);
      const inBody = mid.applyMatrix4(bodyM.clone().invert());
      offset.premultiply(new THREE.Matrix4().makeTranslation(-inBody.x, -inBody.y, -inBody.z));
      driven.push({ bone, body, offset });
    }
    if (!driven.length) {
      piece.removeFromParent();
      return;
    }
    // The cut end, capped
    const S = driven[0].bone;
    const ws = new THREE.Vector3();
    orig.get(cut.bone)!.getWorldScale(ws);
    S.add(this.stump(S, new THREE.Vector3(), cut.r * 0.95, ws.x));
    const p: Piece = { enemy: e, model: piece, rootBone, bones: driven, first: driven[0].body, own };
    this.pieces.push(p);
    this.follow(p);
    while (this.pieces.length > RangeGore.MAX_PIECES) this.drop(this.pieces[0]);
  }

  /** World middle of a limb bone: halfway to the next joint down (the head: its middle, above the neck). */
  private static segmentMid(bone: THREE.Object3D, orig: Map<string, THREE.Object3D>): THREE.Vector3 {
    const from = bone.getWorldPosition(new THREE.Vector3());
    const next: Record<string, [string, number]> = {
      UpperArm: ['LowerArm', 1],
      LowerArm: ['Hand', 1.35],
      UpperLeg: ['LowerLeg', 1],
      LowerLeg: ['Foot', 1]
    };
    const [kind, sd] = bone.name.split('_');
    const n = next[kind];
    const end = n ? orig.get(`${n[0]}_${sd}`) : null;
    if (!n || !end) return from.add(new THREE.Vector3(0, 0.11, 0));
    const to = end.getWorldPosition(new THREE.Vector3());
    return from.lerp(to, 0.5 * n[1]);
  }

  /**
   * Torn flesh: a red-brown ground with darker clots, paler streaks of
   * muscle running one way, and flecks of yellowish fat. Also its own bump
   * map, so the light picks the surface out rather than sliding off a ball.
   */
  private static meatTexture(): THREE.CanvasTexture {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    g.fillStyle = '#5c0d0b';
    g.fillRect(0, 0, S, S);
    const blot = (n: number, col: () => string, r0: number, r1: number): void => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = col();
        g.beginPath();
        g.ellipse(Math.random() * S, Math.random() * S, r0 + Math.random() * (r1 - r0), r0 + Math.random() * (r1 - r0), Math.random() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    };
    blot(60, () => `rgba(${120 + Math.random() * 40},${18 + Math.random() * 14},${16 + Math.random() * 10},0.45)`, 4, 14);
    blot(50, () => `rgba(${36 + Math.random() * 20},4,4,0.55)`, 2, 9);
    // Grain of the muscle
    g.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      g.strokeStyle = `rgba(${150 + Math.random() * 50},${40 + Math.random() * 30},${40 + Math.random() * 25},${0.25 + Math.random() * 0.3})`;
      g.lineWidth = 0.8 + Math.random() * 1.6;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 10 + Math.random() * 10, y + (Math.random() - 0.5) * 8, x + 22 + Math.random() * 18, y + (Math.random() - 0.5) * 10);
      g.stroke();
    }
    blot(26, () => `rgba(${205 + Math.random() * 30},${180 + Math.random() * 30},${120 + Math.random() * 30},0.75)`, 0.8, 2.6);
    // Fine grit over the lot
    const img = g.getImageData(0, 0, S, S);
    for (let i = 0; i < img.data.length; i += 4) {
      const k = 0.82 + Math.random() * 0.3;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  /** A lump: a ball knocked out of shape — dents, a flattish torn face — with its corners left hard. */
  private static lump(seed: number): THREE.BufferGeometry {
    let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
    geo.deleteAttribute('uv');
    geo.deleteAttribute('normal');
    geo = mergeVertices(geo);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    const rnd = (n: number): number => {
      const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const flat = new THREE.Vector3(rnd(1) - 0.5, rnd(2) - 0.5, rnd(3) - 0.5).normalize();
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Big dents and bulges, then grit
      let r = 0.78 + 0.22 * Math.sin(v.x * 2.3 + seed) * Math.cos(v.y * 2.9 - seed * 0.7) + 0.16 * (rnd(i + 10) - 0.5);
      // One side sheared off flat: where it tore
      const d = v.dot(flat);
      if (d > 0.35) r *= 0.35 / d + 0.08 * rnd(i + 99);
      v.multiplyScalar(r);
      pos.setXYZ(i, v.x, v.y, v.z);
      uv[i * 2] = v.x * 0.45 + v.z * 0.25 + 0.5;
      uv[i * 2 + 1] = v.y * 0.45 + 0.5;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const out = geo.toNonIndexed();
    out.computeVertexNormals();
    return out;
  }

  private static makeMeat(): void {
    if (RangeGore.meatGeos.length) return;
    for (let i = 0; i < 5; i++) RangeGore.meatGeos.push(RangeGore.lump(i + 1));
    const tex = RangeGore.meatTexture();
    // Matte: wet flesh still isn't a snooker ball
    RangeGore.meatMats = [0xffffff, 0xd8b0aa, 0xb08a86].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, map: tex, bumpMap: tex, bumpScale: 2.2, roughness: 0.88, metalness: 0, flatShading: true })
    );
    RangeGore.stumpMat = new THREE.MeshStandardMaterial({ color: 0xe0b0aa, map: tex, bumpMap: tex, bumpScale: 2.6, roughness: 0.8, metalness: 0, flatShading: true });
    RangeGore.boneMat = new THREE.MeshStandardMaterial({ color: 0xd9ceb4, roughness: 0.92, metalness: 0, flatShading: true });
    RangeGore.boneGeo = RangeGore.lump(42);
  }

  /** A torn red end with a knob of bone in it, sized in world metres whatever the bone's scale. */
  private stump(_on: THREE.Object3D, at: THREE.Vector3, r: number, boneScale: number): THREE.Object3D {
    RangeGore.makeMeat();
    const g = new THREE.Group();
    g.position.copy(at);
    const k = 1 / Math.max(1e-6, boneScale);
    g.scale.setScalar(k);
    const geos = RangeGore.meatGeos;
    const cap = new THREE.Mesh(geos[Math.floor(Math.random() * geos.length)], RangeGore.stumpMat!);
    cap.scale.set(r, r * 0.7, r);
    cap.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    cap.frustumCulled = false;
    g.add(cap);
    // A smaller ragged lump on it, for an uneven edge
    const tag = new THREE.Mesh(geos[Math.floor(Math.random() * geos.length)], RangeGore.stumpMat!);
    tag.scale.setScalar(r * 0.55);
    tag.position.set((Math.random() - 0.5) * r * 0.8, r * 0.25, (Math.random() - 0.5) * r * 0.8);
    tag.frustumCulled = false;
    g.add(tag);
    const bone = new THREE.Mesh(RangeGore.boneGeo!, RangeGore.boneMat!);
    bone.scale.set(r * 0.3, r * 0.42, r * 0.3);
    bone.position.y = r * 0.55;
    bone.frustumCulled = false;
    g.add(bone);
    return g;
  }

  /**
   * One of everything the gore draws (the meat's three, the stump's, the
   * bone's), in a group for a scene's warm-up to draw once and throw away:
   * the first limb shot off then compiles nothing.
   */
  static samples(): THREE.Group {
    RangeGore.makeMeat();
    const g = new THREE.Group();
    for (const m of [...RangeGore.meatMats, RangeGore.stumpMat!]) g.add(new THREE.Mesh(RangeGore.meatGeos[0], m));
    g.add(new THREE.Mesh(RangeGore.boneGeo!, RangeGore.boneMat!));
    return g;
  }

  /** A lump or two of meat thrown off with the limb: big ones, and few (each is a body in the physics). */
  private chunks(point: THREE.Vector3, dir: THREE.Vector3): void {
    RangeGore.makeMeat();
    const n = Math.random() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const s = 0.05 + Math.random() * 0.035;
      const geos = RangeGore.meatGeos;
      const mesh = new THREE.Mesh(geos[Math.floor(Math.random() * geos.length)], RangeGore.meatMats[i % RangeGore.meatMats.length]);
      mesh.scale.set(s * (0.8 + Math.random() * 0.6), s * (0.6 + Math.random() * 0.5), s);
      mesh.position.copy(point);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const body = new CANNON.Body({
        mass: 0.25,
        shape: new CANNON.Sphere(s * 0.8),
        position: new CANNON.Vec3(point.x, point.y, point.z),
        linearDamping: 0.1,
        angularDamping: 0.4,
        collisionFilterGroup: 4,
        collisionFilterMask: 1
      });
      const sp = 3 + Math.random() * 4;
      body.velocity.set(
        dir.x * sp + (Math.random() - 0.5) * 3,
        1.5 + Math.random() * 3,
        dir.z * sp + (Math.random() - 0.5) * 3
      );
      body.angularVelocity.set(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      this.host.addDebris(mesh, body);
    }
  }

  /** Put the piece's bones where its bodies are. */
  private follow(p: Piece): void {
    const parent = p.model.parent;
    if (!parent) return;
    const target = (b: Piece['bones'][number]): THREE.Matrix4 =>
      this.m
        .compose(
          this.v.set(b.body.position.x, b.body.position.y, b.body.position.z),
          this.q.set(b.body.quaternion.x, b.body.quaternion.y, b.body.quaternion.z, b.body.quaternion.w),
          this.s.set(1, 1, 1)
        )
        .multiply(b.offset);
    // The shrunk rest of him sits on the cut end, so what's skinned to both pinches in there
    const first = target(p.bones[0]);
    const want = new THREE.Vector3().setFromMatrixPosition(first);
    p.model.updateWorldMatrix(true, true);
    const have = p.rootBone.getWorldPosition(new THREE.Vector3());
    const d = want.sub(have);
    parent.updateWorldMatrix(true, false);
    // (the delta in the parent's frame: the range's is the scene, unmoved, but say so properly)
    const inv = this.m2.copy(parent.matrixWorld).invert();
    const a = p.model.position.clone().applyMatrix4(parent.matrixWorld).add(d).applyMatrix4(inv);
    p.model.position.copy(a);
    p.model.updateWorldMatrix(true, true);
    for (const b of p.bones) {
      const t = target(b);
      const par = b.bone.parent!;
      par.updateWorldMatrix(true, false);
      this.m2.copy(par.matrixWorld).invert().multiply(t);
      this.m2.decompose(b.bone.position, b.bone.quaternion, b.bone.scale);
      b.bone.updateMatrixWorld(true);
    }
  }

  private drop(p: Piece): void {
    p.model.removeFromParent();
    if (p.own) {
      const world = this.host.world();
      for (const c of p.own.joints) world.removeConstraint(c);
      for (const b of p.own.bodies) world.removeBody(b);
    }
    const i = this.pieces.indexOf(p);
    if (i >= 0) this.pieces.splice(i, 1);
  }

  /** Every piece `gone` says there's no seeing any more. */
  dropWhere(gone: (at: THREE.Vector3) => boolean): void {
    for (const p of [...this.pieces]) if (gone(this.v.set(p.first.position.x, p.first.position.y, p.first.position.z))) this.drop(p);
  }

  /** A body taken off the floor: its pieces go with it. */
  dropFor(e: Enemy): void {
    for (const p of [...this.pieces]) if (p.enemy === e) this.drop(p);
    this.cut.delete(e);
    this.living.delete(e);
    this.bleeds = this.bleeds.filter((b) => b.at.parent && !this.isOn(b.at, e));
  }

  /** Is `o` part of his model? */
  private isOn(o: THREE.Object3D, e: Enemy): boolean {
    const m = e.model;
    for (let n: THREE.Object3D | null = o; n; n = n.parent) if (n === m) return true;
    return false;
  }

  reset(): void {
    for (const p of [...this.pieces]) this.drop(p);
    this.cut.clear();
    this.living.clear();
    this.bleeds = [];
  }

  update(dt: number): void {
    for (const p of [...this.pieces]) {
      // His corpse cleared away (bodies gone from his ragdoll): so is the piece
      if (!p.own && !Array.from(p.enemy.ragdollParts().values()).includes(p.first)) {
        this.drop(p);
        continue;
      }
      if (p.first.sleepState === CANNON.Body.SLEEPING && p.bones.every((b) => b.body.sleepState === CANNON.Body.SLEEPING)) continue;
      this.follow(p);
    }
    // The stumps pump for a moment
    const particles = this.host.particles();
    for (let i = this.bleeds.length - 1; i >= 0; i--) {
      const b = this.bleeds[i];
      b.t -= dt;
      b.next -= dt;
      if (b.t <= 0 || !b.at.parent) {
        this.bleeds.splice(i, 1);
        continue;
      }
      if (b.next > 0) continue;
      b.next = b.living ? 0.14 : 0.09;
      const at = b.at.getWorldPosition(new THREE.Vector3());
      // (a living one: out of the stump's own end — down the bone it's capping)
      if (b.living) b.out.set(0, -1, 0).transformDirection(b.at.matrixWorld);
      const d = b.out.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.35, (Math.random() - 0.5) * 0.4)).normalize();
      particles.bloodSpray(at, d, b.t > 0.7, this.host.floorAt(at));
    }
  }
}
