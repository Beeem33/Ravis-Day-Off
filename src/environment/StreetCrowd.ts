import * as THREE from 'three';
import { HitmanVisual, type HandGoal, type HitmanDrive } from '../entities/HitmanVisual';
import { thinned } from '../fx/CrowdLod';

/**
 * StreetCrowd — a street's worth of the game's own people.
 *
 * The same modelled man as everybody else in the game (HitmanVisual), with
 * his face, his hands, his hair and the creases in his shirt; but one of him
 * is twenty-odd draw calls and a hundred nodes, and there are forty-five out
 * here. So he's taken apart once: every piece of him merged into one mesh,
 * each vertex knowing which piece it came off, and everyone's drawn from that
 * in a handful of calls. What each of them is doing — the 53 bones — and what
 * colour each piece of him is go up in one row of a texture; the shader picks
 * his row and bends him to it.
 *
 * One real HitmanVisual poses them all, one after another, off the same rig
 * of joints that drives an agent, so a shoulder or a knee here bends as one
 * does anywhere else. Far off they're drawn from fewer triangles and posed
 * every second or third frame; behind the camera, not at all.
 */

/** What each piece can be coloured: the place of each in a person's row, after his bones. */
const PAINT = ['skin', 'lip', 'brow', 'hair', 'top', 'sleeve', 'legs', 'shoe', 'sole', 'mouth', 'teeth', 'eye', 'iris', 'button', 'cap'] as const;
type Paint = (typeof PAINT)[number];
const BONES = 53;
const WIDE = BONES * 4 + PAINT.length;

/** Which of them each of the model's materials is. */
const PIECE: Record<string, Paint> = {
  HM_Skin: 'skin', HM_Hand: 'skin', HM_Lip: 'lip', HM_Brow: 'brow', HM_Hair: 'hair', HM_StaffShirt: 'top', HM_Chinos: 'legs', HM_Shoe: 'shoe', HM_Sole: 'sole',
  HM_Mouth: 'mouth', HM_Teeth: 'teeth', HM_EyeWhite: 'eye', HM_Iris: 'iris', HM_Button: 'button', HM_Cap: 'cap'
};

/** The styles anybody out here has. */
export const STREET_HAIR = ['SidePart', 'Slick', 'Crew', 'CurlyTop', 'Afro', 'Bun', 'Undercut', 'Pompadour', 'Buzz'] as const;

export interface StreetLook {
  skin: number;
  hair: number;
  top: number;
  /** Bare forearms under short sleeves, or the shirt's own colour. */
  shortSleeves: boolean;
  legs: number;
  shoes: number;
  /** One of STREET_HAIR, or null for none. */
  style: string | null;
  cap: number | null;
  /** How broad he is (1 as modelled), and how big his head is for him (a child's is bigger). */
  girth: number;
  head: number;
}

/** What a person's joints are doing (see StreetLife's rig: each at rest hangs straight down, forward -z, the hips over the origin). */
export interface StreetJoints {
  hips: THREE.Object3D;
  torso: THREE.Object3D;
  neck: THREE.Object3D;
  shoulder: THREE.Object3D[];
  elbow: THREE.Object3D[];
  hip: THREE.Object3D[];
  knee: THREE.Object3D[];
}

/** How coarse each step down is (the clothes, the face and hands), and how near it's still used. */
const STEPS: { body: number; fine: number; to: number }[] = [
  { body: 0, fine: 0, to: 4.5 },
  { body: 0.012, fine: 0.007, to: 9 },
  { body: 0.022, fine: 0.012, to: 18 },
  { body: 0.036, fine: 0.021, to: Infinity }
];

interface Piece {
  /** A mesh a step, near to far. */
  steps: THREE.InstancedMesh[];
  rows: THREE.InstancedBufferAttribute[];
}

const M = new THREE.Matrix4();
const M2 = new THREE.Matrix4();

export class StreetCrowd {
  readonly group = new THREE.Group();
  private puppet: HitmanVisual;
  private bones: THREE.Bone[] = [];
  private inverses: THREE.Matrix4[] = [];
  private data: Float32Array<ArrayBuffer>;
  private tex: THREE.DataTexture;
  private pieces = new Map<string, Piece>();
  private place: THREE.Matrix4[];
  private hand: THREE.Vector3[][];
  private drop: Float32Array;
  private lod: Uint8Array;
  private frustum = new THREE.Frustum();
  private ball = new THREE.Sphere(new THREE.Vector3(), 1.3);
  private feet: THREE.Bone[] = [];
  private ankle = 0;
  private hands: THREE.Bone[] = [];
  private headBone!: THREE.Bone;
  private goal = (): HandGoal => ({ w: 0, at: new THREE.Vector3(), thumb: null, palm: null, curl: 0.12 });
  private drive: HitmanDrive;

  constructor(private readonly looks: StreetLook[], joints: StreetJoints) {
    const n = looks.length;
    this.place = looks.map(() => new THREE.Matrix4());
    this.hand = looks.map(() => [new THREE.Vector3(), new THREE.Vector3()]);
    this.drop = new Float32Array(n);
    this.lod = new Uint8Array(n);
    this.drive = {
      pelvis: joints.hips, torso: joints.torso, head: joints.neck,
      armL: joints.shoulder[0], armR: joints.shoulder[1], foreL: joints.elbow[0], foreR: joints.elbow[1],
      legL: joints.hip[0], legR: joints.hip[1], shinL: joints.knee[0], shinR: joints.knee[1],
      kneel: 0, handL: this.goal(), handR: this.goal()
    };
    this.data = new Float32Array(WIDE * n * 4);
    this.tex = new THREE.DataTexture(this.data, WIDE, n, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    this.puppet = new HitmanVisual({ ...HitmanVisual.lookFor(1, 'staff') });
    this.takeApart();
    looks.forEach((l, i) => this.paint(l, i));
  }

  // -------------------------------------------------------------- the mesh

  /** The puppet's pieces out of him and into the meshes everybody's drawn with; only his bones are left. */
  private takeApart(): void {
    const model = this.puppet.model;
    model.updateMatrixWorld(true);
    let skeleton: THREE.Skeleton | null = null;
    model.traverse((o) => {
      const s = o as THREE.SkinnedMesh;
      if (s.isSkinnedMesh) skeleton = s.skeleton;
    });
    this.bones = skeleton!.bones;
    this.inverses = skeleton!.boneInverses;
    const by = (name: string): number => this.bones.findIndex((b) => b.name === name);
    const head = by('Head');
    this.headBone = this.bones[head];
    this.feet = [this.bones[by('Foot_L')], this.bones[by('Foot_R')]];
    this.hands = [this.bones[by('Hand_L')], this.bones[by('Hand_R')]];
    const arms = new Set(['LowerArm_L', 'LowerArm_R', 'Hand_L', 'Hand_R'].map(by));
    this.ankle = new THREE.Vector3().setFromMatrixPosition(M.copy(this.inverses[by('Foot_L')]).invert()).y;

    // Every mesh of him, by what he'd be without it: his body, each head of hair, a cap
    const parts = new Map<string, { geo: THREE.BufferGeometry; fine: boolean }[]>();
    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) meshes.push(m);
    });
    const headRest = M2.copy(this.inverses[head]).multiply(this.headBone.matrixWorld).invert().clone();
    for (const m of meshes) {
      const hair = m.name.startsWith('Hair_') ? m.name.slice(5) : null;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats[0].type === 'MeshBasicMaterial') continue;
      if (hair ? !(STREET_HAIR as readonly string[]).includes(hair) : !m.visible) continue;
      const src = m.geometry;
      const groups = src.groups.length && mats.length > 1 ? src.groups : [{ start: 0, count: src.index ? src.index.count : src.attributes.position.count, materialIndex: 0 }];
      for (const g of groups) {
        const what = PIECE[mats[g.materialIndex ?? 0].name];
        if (!what) continue;
        const key = hair ?? (what === 'cap' ? 'cap' : 'body');
        // (skinned to his bones, or riding on his head)
        const skinned = (m as THREE.SkinnedMesh).isSkinnedMesh;
        const geo = this.piece(src, g.start, g.count, what, arms, skinned ? null : headRest.clone().multiply(m.matrixWorld), head);
        const list = parts.get(key) ?? [];
        list.push({ geo, fine: what !== 'top' && what !== 'legs' && what !== 'shoe' && what !== 'hair' });
        parts.set(key, list);
      }
    }
    const mat = this.material();
    for (const [key, list] of parts) {
      const steps: THREE.InstancedMesh[] = [];
      const rows: THREE.InstancedBufferAttribute[] = [];
      const whole = this.welded(list.map((p) => p.geo));
      for (const s of STEPS) {
        const g = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(whole.attributes)) g.setAttribute(k, a);
        const idx: number[] = [];
        let at = 0;
        for (const p of list) {
          const cell = p.fine ? s.fine : s.body;
          const t = cell ? thinned(p.geo, cell) : p.geo;
          for (let i = 0; i < t.index!.count; i++) idx.push(t.index!.getX(i) + at);
          at += p.geo.attributes.position.count;
        }
        g.setIndex(idx);
        const row = new THREE.InstancedBufferAttribute(new Float32Array(this.looks.length), 1);
        row.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aRow', row);
        const im = new THREE.InstancedMesh(g, mat, this.looks.length);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false;
        im.count = 0;
        this.group.add(im);
        steps.push(im);
        rows.push(row);
      }
      this.pieces.set(key, { steps, rows });
    }
    for (const m of meshes) m.removeFromParent();
  }

  /** Some of a geometry on its own, in the pose his bones were bound in, with what it's painted and which bones carry it. */
  private piece(src: THREE.BufferGeometry, start: number, count: number, what: Paint, arms: Set<number>, on: THREE.Matrix4 | null, head: number): THREE.BufferGeometry {
    const to = new Map<number, number>();
    const idx: number[] = [];
    const from: number[] = [];
    for (let i = start; i < start + count; i++) {
      const v = src.index ? src.index.getX(i) : i;
      let k = to.get(v);
      if (k === undefined) {
        to.set(v, (k = from.length));
        from.push(v);
      }
      idx.push(k);
    }
    const n = from.length;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const tone = new Float32Array(n * 4);
    const bone = new Float32Array(n * 4);
    const weight = new Float32Array(n * 4);
    const v = new THREE.Vector3();
    const turn = on ? new THREE.Matrix3().getNormalMatrix(on) : null;
    const { position, normal, color, skinIndex, skinWeight, lipInner } = src.attributes as Record<string, THREE.BufferAttribute>;
    from.forEach((f, i) => {
      v.fromBufferAttribute(position, f);
      if (on) v.applyMatrix4(on);
      v.toArray(pos, i * 3);
      v.fromBufferAttribute(normal, f);
      if (turn) v.applyMatrix3(turn).normalize();
      v.toArray(nor, i * 3);
      let paint = what;
      if (on) {
        bone[i * 4] = head;
        weight[i * 4] = 1;
      } else {
        let low = 0;
        for (let k = 0; k < 4; k++) {
          bone[i * 4 + k] = skinIndex.getComponent(f, k);
          weight[i * 4 + k] = skinWeight.getComponent(f, k);
          if (arms.has(bone[i * 4 + k])) low += weight[i * 4 + k];
        }
        if (what === 'top' && low > 0.62) paint = 'sleeve';
      }
      // (the face's shading, and how thick the hair is, are in the model's own vertex colours)
      const shaded = (what === 'skin' || what === 'hair') && color && lipInner === undefined && (what === 'hair' || !arms.has(bone[i * 4]));
      const inner = what === 'lip' && lipInner ? 1 - 0.82 * lipInner.getX(f) : 1;
      tone[i * 4] = shaded ? color.getX(f) : inner;
      tone[i * 4 + 1] = shaded ? color.getY(f) : inner;
      tone[i * 4 + 2] = shaded ? color.getZ(f) : inner;
      tone[i * 4 + 3] = PAINT.indexOf(paint);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aTone', new THREE.BufferAttribute(tone, 4));
    g.setAttribute('aBone', new THREE.BufferAttribute(bone, 4));
    g.setAttribute('aWeight', new THREE.BufferAttribute(weight, 4));
    g.setIndex(idx);
    return g;
  }

  /** The same attributes of each, end to end. */
  private welded(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const out = new THREE.BufferGeometry();
    const n = gs.reduce((s, g) => s + g.attributes.position.count, 0);
    for (const [k, a] of Object.entries(gs[0].attributes)) {
      const all = new Float32Array(n * a.itemSize);
      let at = 0;
      for (const g of gs) {
        all.set(g.attributes[k].array as Float32Array, at);
        at += g.attributes[k].array.length;
      }
      out.setAttribute(k, new THREE.BufferAttribute(all, a.itemSize));
    }
    return out;
  }

  private material(): THREE.Material {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const uRows = { value: this.tex };
    const HAIR = PAINT.indexOf('hair').toFixed(1);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRows = uRows;
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aTone; attribute vec4 aBone; attribute vec4 aWeight; attribute float aRow;
          uniform highp sampler2D uRows;
          varying vec3 vTint; varying float vRough;
          vec4 rowAt( int x ) { return texelFetch( uRows, ivec2( x, int( aRow + 0.5 ) ), 0 ); }
          mat4 boneAt( float b ) { int x = int( b + 0.5 ) * 4; return mat4( rowAt( x ), rowAt( x + 1 ), rowAt( x + 2 ), rowAt( x + 3 ) ); }`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          mat4 bend = boneAt( aBone.x ) * aWeight.x;
          if ( aWeight.y > 0.0 ) bend += boneAt( aBone.y ) * aWeight.y;
          if ( aWeight.z > 0.0 ) bend += boneAt( aBone.z ) * aWeight.z;
          if ( aWeight.w > 0.0 ) bend += boneAt( aBone.w ) * aWeight.w;
          objectNormal = mat3( bend ) * objectNormal;
          vec4 paint = rowAt( ${BONES * 4} + int( aTone.w + 0.5 ) );
          vRough = paint.a;
          vTint = abs( aTone.w - ${HAIR} ) < 0.5 ? mix( rowAt( ${BONES * 4} ).rgb, paint.rgb, aTone.r ) : paint.rgb * aTone.rgb;`
        )
        .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed = ( bend * vec4( transformed, 1.0 ) ).xyz;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying float vRough;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRough;');
    };
    mat.customProgramCacheKey = () => 'street-crowd';
    return mat;
  }

  private paint(l: StreetLook, i: number): void {
    const c = new THREE.Color();
    const set = (what: Paint, hex: number | THREE.Color, rough: number): void => {
      c.set(hex);
      this.data.set([c.r, c.g, c.b, rough], (i * WIDE + BONES * 4 + PAINT.indexOf(what)) * 4);
    };
    set('skin', l.skin, 0.55);
    set('lip', new THREE.Color(l.skin).multiplyScalar(0.74).offsetHSL(-0.012, 0.06, 0), 0.5);
    set('brow', new THREE.Color(l.hair).multiplyScalar(0.8), 0.7);
    set('hair', l.hair, 0.62);
    set('top', l.top, 0.85);
    set('sleeve', l.shortSleeves ? l.skin : l.top, l.shortSleeves ? 0.6 : 0.85);
    set('legs', l.legs, 0.9);
    set('shoe', l.shoes, 0.42);
    set('sole', 0x1e1e20, 0.6);
    set('mouth', 0x301413, 0.55);
    set('teeth', 0xb4ada1, 0.35);
    set('eye', 0xf0ece4, 0.35);
    set('iris', 0x1f140d, 0.3);
    set('button', new THREE.Color(l.top).multiplyScalar(0.55), 0.4);
    set('cap', l.cap ?? 0, 0.85);
  }

  // -------------------------------------------------------------- a frame

  /** Whoever's in the picture, and how finely each is drawn; asked before anyone's posed. */
  see(cam: THREE.PerspectiveCamera): void {
    cam.updateWorldMatrix(true, false);
    M.copy(cam.matrixWorld).invert().premultiply(cam.projectionMatrix);
    this.frustum.setFromProjectionMatrix(M);
  }

  /** Whether this one's posed this frame: 0 no need at all (he's out of the picture), 1 leave him as he was, 2 yes. */
  wanted(i: number, pos: THREE.Vector3, eye: THREE.Vector3, frame: number): 0 | 1 | 2 {
    this.ball.center.copy(pos).setY(pos.y + 0.9);
    if (!this.frustum.intersectsSphere(this.ball)) {
      this.lod[i] = 255;
      return 0;
    }
    const d = Math.hypot(pos.x - eye.x, pos.z - eye.z);
    const was = this.lod[i];
    this.lod[i] = STEPS.findIndex((s, k) => d < s.to + (was === k ? 0.4 : 0));
    if (was === 255) return 2;
    const every = d < 14 ? 1 : d < 30 ? 2 : 3;
    return (frame + i) % every === 0 ? 2 : 1;
  }

  /**
   * The rig's joints as they stand now (its root at the origin, unturned),
   * into this one's row. `flat`: how flat on the floor each foot is; `curl`
   * how shut each hand; `sat` leaves him at the height the rig has him;
   * `shield` how far up his left hand is, flat over his eyes against the wind.
   */
  pose(i: number, flat: [number, number], curl: [number, number], sat: boolean, shield = 0): void {
    const d = this.drive;
    d.plantL = flat[0];
    d.plantR = flat[1];
    d.handL.curl = curl[0];
    d.handR.curl = curl[1];
    d.handL.w = shield;
    d.handL.onHead = shield > 0 ? StreetCrowd.BROW : null;
    d.handL.thumb = shield > 0 ? StreetCrowd.IN : null;
    d.handL.palm = shield > 0 ? StreetCrowd.DOWN : null;
    this.puppet.sync(d);
    this.headBone.scale.setScalar(this.looks[i].head);
    this.puppet.model.updateMatrixWorld(true);
    const at = i * WIDE * 4;
    for (let b = 0; b < BONES; b++) M.multiplyMatrices(this.bones[b].matrixWorld, this.inverses[b]).toArray(this.data as unknown as number[], at + b * 16);
    // (his legs aren't quite the rig's: whichever foot's lower is on the ground)
    this.drop[i] = sat ? 0 : this.ankle - Math.min(this.feet[0].matrixWorld.elements[13], this.feet[1].matrixWorld.elements[13]);
    for (let k = 0; k < 2; k++) this.hand[i][k].setFromMatrixPosition(this.hands[k].matrixWorld);
    this.tex.needsUpdate = true;
  }

  /** Where the hand goes against the wind, on his own head as modelled, and how it's turned. */
  private static BROW = new THREE.Vector3(-0.075, 1.67, -0.15);
  private static IN = new THREE.Vector3(0.25, 0.1, 1).normalize();
  private static DOWN = new THREE.Vector3(0.1, -1, 0.35).normalize();
  private static q = new THREE.Quaternion();
  private static up = new THREE.Vector3(0, 1, 0);
  private static p = new THREE.Vector3();
  private static s = new THREE.Vector3();

  /** Where he's stood. */
  stand(i: number, pos: THREE.Vector3, yaw: number, scale: number): void {
    const g = this.looks[i].girth;
    this.place[i].compose(
      StreetCrowd.p.copy(pos).setY(pos.y + this.drop[i] * scale),
      StreetCrowd.q.setFromAxisAngle(StreetCrowd.up, yaw),
      StreetCrowd.s.set(scale * g, scale, scale * g)
    );
  }

  /** Where a hand of his is, in the street. */
  handAt(i: number, k: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.hand[i][k]).applyMatrix4(this.place[i]);
  }

  seen(i: number): boolean {
    return this.lod[i] !== 255;
  }

  /** Everybody dealt out to the meshes. */
  flush(): void {
    for (const p of this.pieces.values()) for (const m of p.steps) m.count = 0;
    const put = (key: string, i: number): void => {
      const p = this.pieces.get(key);
      if (!p) return;
      const k = this.lod[i];
      const m = p.steps[k];
      m.setMatrixAt(m.count, this.place[i]);
      p.rows[k].setX(m.count++, i);
    };
    this.looks.forEach((l, i) => {
      if (this.lod[i] === 255) return;
      put('body', i);
      if (l.style) put(l.style, i);
      if (l.cap !== null) put('cap', i);
    });
    for (const p of this.pieces.values())
      p.steps.forEach((m, k) => {
        m.visible = m.count > 0;
        if (!m.count) return;
        m.instanceMatrix.needsUpdate = true;
        p.rows[k].needsUpdate = true;
      });
  }

  dispose(): void {
    this.tex.dispose();
    for (const p of this.pieces.values())
      for (const m of p.steps) {
        m.geometry.dispose();
        m.dispose();
      }
  }
}
