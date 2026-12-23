import * as THREE from 'three';
import { Enemy } from '../src/entities/Enemy';
import { HitmanVisual } from '../src/entities/HitmanVisual';
import { RaviVisual, HAND, grip, type RaviRig, type SeatPose, type HandShape, type Grip, type Side } from '../src/entities/RaviVisual';
import { Receptionist, RECEPTION_LOOKS, type StandAct } from '../src/entities/Receptionist';
import { loadGunModels, withGlock, withShotgun } from '../src/entities/GunModels';
import { loadAK, armWithAK, rackAK } from '../src/entities/AkModel';
import { GRIP_R } from '../src/entities/WeaponViewmodel';
import { uziModel, UZI_GRIP_R, UZI_GRIP_L } from '../src/entities/DualUzis';
import { heliModel } from '../src/entities/Helicopter';
import { bossCar, civic } from '../src/environment/VehicleProps';
import { bossWidebody, airliner } from '../src/environment/Level19Sky';
import { buildBeach, sandY } from '../src/environment/Level19Beach';
import { lucilleBat, rollableSleeves, headCave, bloodPool } from '../src/environment/Level20Props';
import { battleTank } from '../src/environment/MilitaryProps';
import { bloodyShirt, skinUnderShirt } from './menuBlood';
import { Fx, inkTo, type InkOpts } from './ink';
import { carbine, cigar } from './props';

export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const log = (s: string): void => { document.getElementById('log')!.textContent = s; };

export const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.width = '500px';
export const fx = new Fx(renderer);

// ------------------------------------------------------------------ light

export interface Rig {
  /** Each: colour, strength, where from (x right, y up, z toward the camera, in the camera's own frame). */
  key?: [number, number, THREE.Vector3];
  rimL?: [number, number, THREE.Vector3];
  rimR?: [number, number, THREE.Vector3];
  extra?: [number, number, THREE.Vector3][];
  sky?: [number, number, number];
  env?: number;
}

const envs = new Map<string, THREE.Texture>();
/** Something for paint and steel to reflect: a sky from `top` to `hor`, a dark ground, a couple of soft boxes. */
function envOf(top: number, hor: number, gnd: number): THREE.Texture {
  const key = `${top},${hor},${gnd}`;
  const had = envs.get(key);
  if (had) return had;
  const s = new THREE.Scene();
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { a: { value: new THREE.Color(top) }, b: { value: new THREE.Color(hor) }, c: { value: new THREE.Color(gnd) } },
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec3 p; uniform vec3 a,b,c; void main(){ float h = normalize(p).y; vec3 k = h>0.0 ? mix(b*2.2, a, pow(h,0.5)) : mix(b*0.7, c, pow(-h,0.3)); gl_FragColor = vec4(k,1.0); }'
  });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), m));
  for (const [x, y, z, w, h, k] of [[-20, 18, 14, 14, 5, 9], [24, 10, 10, 6, 14, 6], [0, 30, -8, 26, 5, 7]] as const) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    b.position.set(x, y, z);
    b.lookAt(0, 0, 0);
    s.add(b);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.02).texture;
  envs.set(key, t);
  return t;
}

// ------------------------------------------------------------------ the shot

export interface Shot {
  w: number;
  h: number;
  at: THREE.Vector3;
  to: THREE.Vector3;
  fov: number;
  roll?: number;
  /** Picture shifted (fraction of the frame), as a view camera's back is. */
  shift?: [number, number];
  rig?: Rig;
  /** What the shadows have to cover: middle and radius. */
  focus?: THREE.Vector3;
  reach?: number;
  ink?: InkOpts;
  bg?: THREE.Texture | THREE.Color | null;
  scene?: THREE.Scene;
  near?: number;
  far?: number;
}

/** The camera a shot's taken with. */
export function lens(s: Shot): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(s.fov, s.w / s.h, s.near ?? 0.05, s.far ?? 4000);
  cam.position.copy(s.at);
  cam.lookAt(s.to);
  if (s.roll) cam.rotateZ(s.roll);
  if (s.shift) cam.setViewOffset(s.w, s.h, s.shift[0] * s.w, s.shift[1] * s.h, s.w, s.h);
  cam.updateMatrixWorld(true);
  return cam;
}
/** Where in the picture a point of the scene comes out (px). */
export function spot(s: Shot, p: THREE.Vector3): [number, number] {
  const q = p.clone().project(lens(s));
  return [(q.x * 0.5 + 0.5) * s.w, (0.5 - q.y * 0.5) * s.h];
}

/** Photograph `objs`, ink it, and give it back as its own canvas. */
export function shoot(objs: THREE.Object3D[], s: Shot): HTMLCanvasElement {
  const scene = s.scene ?? new THREE.Scene();
  const cam = lens(s);
  const parents = objs.map((o) => o.parent);
  for (const o of objs) scene.add(o);
  const lights: THREE.Object3D[] = [];
  const f = s.focus ?? s.to;
  const R = s.reach ?? 1.6;
  const dir = (v: THREE.Vector3): THREE.Vector3 => v.clone().normalize().applyQuaternion(cam.quaternion);
  const rig = s.rig ?? {};
  const add = (l: [number, number, THREE.Vector3] | undefined, shadow: boolean): void => {
    if (!l) return;
    const d = new THREE.DirectionalLight(l[0], l[1]);
    d.position.copy(f).addScaledVector(dir(l[2]), R * 6);
    d.target.position.copy(f);
    if (shadow) {
      d.castShadow = true;
      d.shadow.mapSize.set(4096, 4096);
      const c = d.shadow.camera;
      c.left = c.bottom = -R;
      c.right = c.top = R;
      c.near = R * 1.5;
      c.far = R * 12;
      d.shadow.bias = -0.0004;
      d.shadow.normalBias = 0.004 * R;
      d.shadow.radius = 5;
    }
    lights.push(d, d.target);
  };
  add(rig.key, true);
  add(rig.rimL, true);
  add(rig.rimR, true);
  for (const e of rig.extra ?? []) add(e, false);
  const sky = rig.sky ?? [0x8070c0, 0x402050, 0.6];
  if (sky[2] > 0) lights.push(new THREE.HemisphereLight(sky[0], sky[1], sky[2]));
  for (const l of lights) scene.add(l);
  scene.environment = envOf(sky[0], rig.key?.[0] ?? 0xffffff, sky[1]);
  scene.environmentIntensity = rig.env ?? 0.35;
  scene.background = s.bg ?? null;
  for (const o of objs) o.traverse((q) => {
    const m = q as THREE.Mesh;
    if (!m.isMesh) return;
    m.frustumCulled = false;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
    m.castShadow = m.receiveShadow = !mat.transparent;
  });
  const rt = new THREE.WebGLRenderTarget(s.w, s.h, { type: THREE.HalfFloatType, samples: 4 });
  renderer.setSize(s.w, s.h, false);
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scene, cam);
  inkTo(fx, rt.texture, s.w, s.h, s.ink ?? {});
  rt.dispose();
  const cv = document.createElement('canvas');
  cv.width = s.w;
  cv.height = s.h;
  cv.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  for (const l of lights) {
    scene.remove(l);
    (l as THREE.DirectionalLight).shadow?.map?.dispose();
  }
  objs.forEach((o, i) => (parents[i] ? parents[i]!.add(o) : scene.remove(o)));
  return cv;
}

/** Put a canvas on disk (.shots/): a small jpeg to look at, or the whole thing as a png. */
export async function save(cv: HTMLCanvasElement, name: string, full = false, width = 1000): Promise<string> {
  let c = cv;
  if (!full && cv.width > width) {
    c = document.createElement('canvas');
    c.width = width;
    c.height = Math.round((cv.height * width) / cv.width);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#8a8f98';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(cv, 0, 0, c.width, c.height);
  }
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), full ? 'image/png' : 'image/jpeg', 0.92));
  const b64 = await new Promise<string>((r) => {
    const f = new FileReader();
    f.onload = () => r((f.result as string).split(',')[1]);
    f.readAsDataURL(blob);
  });
  const res = await fetch('/__shot', { method: 'POST', headers: { 'x-shot-name': name }, body: b64 });
  return JSON.stringify(await res.json());
}

// ------------------------------------------------------------------ Ravi

const GRIP_AT = V(0, -0.055, 0.058);
const GRIP_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0, 0));
const GUN = 0.9;
/** The Glock's hold, in the gun's own frame (muzzle −Z, slide +Y), as the menu has it. */
const GLOCK: Grip = (() => {
  const w = GRIP_R.wrist.clone().applyQuaternion(GRIP_Q).add(GRIP_AT.clone().multiplyScalar(GUN)).add(V(0, 0.022, 0));
  return { wrist: w, along: GRIP_R.along.clone().applyQuaternion(GRIP_Q), palm: GRIP_R.palm.clone().applyQuaternion(GRIP_Q), toward: GRIP_R.toward, shape: GRIP_R.shape };
})();
const mirror = (g: Grip): Grip => ({ wrist: g.wrist.clone().setX(-g.wrist.x), along: g.along.clone().setX(-g.along.x), palm: g.palm.clone().setX(-g.palm.x), toward: g.toward, shape: g.shape });

export interface Held {
  kind: 'glock' | 'uzi' | 'ar' | 'bat' | 'none';
  /** Where the thing is held (model space), which way it points, which way its top is. */
  at: THREE.Vector3;
  aim: THREE.Vector3;
  up: THREE.Vector3;
  /** Which way the elbow goes. */
  elbow: THREE.Vector3;
  twist?: number;
  /** Blued darker, so a strong rim doesn't turn it to brass. */
  dark?: boolean;
}
export interface Free { wrist: THREE.Vector3; along: THREE.Vector3; palm: THREE.Vector3; elbow: THREE.Vector3; shape?: HandShape; twist?: number }
export interface RaviPose {
  hips?: THREE.Vector3;
  lean?: number[];
  twist?: number[];
  roll?: number[];
  legs?: SeatPose['legs'];
  r?: Held | Free;
  l?: Held | Free;
  /** Second hand on what the right hand has. */
  both?: boolean;
}
const STAND: SeatPose['legs'] = {
  l: { ankle: V(0.17, 0.078, 0.05), knee: V(0.2, 0, 1), turn: 16 },
  r: { ankle: V(-0.17, 0.078, -0.05), knee: V(-0.2, 0, 1), turn: -14 }
};

function glock(): THREE.Group {
  const g = new THREE.Group();
  g.scale.setScalar(GUN);
  const m = new THREE.Group();
  m.rotation.y = Math.PI / 2;
  g.add(m);
  withGlock((glb) => {
    glb.traverse((o) => {
      const q = o as THREE.Mesh;
      if (!q.isMesh) return;
      const mat = (q.material as THREE.MeshStandardMaterial).clone();
      mat.metalness = Math.min(mat.metalness, 0.6);
      mat.roughness = Math.min(mat.roughness, 0.42);
      q.material = mat;
    });
    m.add(glb);
  });
  return g;
}

/** Ravi: 'menu' in the bloodied white suit, 'work' in his own shirt, sleeves rolled, off the last fight. */
export class Ravi {
  readonly root = new THREE.Group();
  readonly rig: RaviRig;
  constructor(dress: 'menu' | 'work') {
    const rig = (this.rig = RaviVisual.rig('body'));
    this.root.add(rig.root);
    if (dress === 'menu') {
      const white = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.78 });
      bloodyShirt(white);
      const whiteT = new THREE.MeshStandardMaterial({ color: 0xdcd9d0, roughness: 0.82 });
      const tie = new THREE.MeshStandardMaterial({ color: 0xd2cfc6, roughness: 0.5 });
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const n = (m.material as THREE.Material).name;
        if (/G_Shirt/.test(n)) {
          m.material = white;
          m.geometry = m.geometry.clone();
          m.geometry.computeVertexNormals();
        } else if (/G_Button/.test(n)) m.material = white;
        else if (/G_Trousers|G_Belt/.test(n)) m.material = whiteT;
        else if (/G_Tie/.test(n)) m.material = tie;
        else if (n === 'SkinGame') m.material = skinUnderShirt(m.material as THREE.Material);
      });
    } else rollableSleeves(rig).set(1, 1);
  }
  private props: THREE.Object3D[] = [];
  pose(p: RaviPose): this {
    for (const o of this.props) o.removeFromParent();
    this.props = [];
    const arms: SeatPose['arms'] = {};
    const held: { o: THREE.Object3D; q: THREE.Quaternion; g: Grip; side: Side }[] = [];
    const lay = (side: Side, a: Held | Free): void => {
      if (!('kind' in a)) {
        arms[side] = { wrist: a.wrist, along: a.along.clone().normalize(), palm: a.palm.clone().normalize(), elbow: a.elbow.clone().normalize(), shape: a.shape ?? HAND.relaxed, twist: a.twist ?? 0.8 };
        return;
      }
      let o: THREE.Object3D;
      let g: Grip;
      const z = a.aim.clone().normalize().negate();
      const y = a.up.clone().addScaledVector(z, -a.up.dot(z)).normalize();
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
      if (a.kind === 'bat') {
        // Gun frame for the bat: up the barrel is −Z; the fist round it, the thumb side toward the barrel
        o = new THREE.Group();
        const bat = lucilleBat();
        bat.rotation.x = -Math.PI / 2;
        bat.position.z = 0.1;
        o.add(bat);
        const sd = side === 'r' ? 1 : -1;
        g = grip([sd * 0.028, -0.004, 0.0], [0, 0, 0], [0, 0, 0], [0, 0, 1], { ...HAND.fist, fingers: [[62, 78, 40], [64, 80, 42], [66, 80, 42], [68, 80, 42]], thumb: [0.4, 0.55, 0.5] });
        g.palm.set(-sd, 0, 0);
        g.along.copy(side === 'r' ? new THREE.Vector3().crossVectors(g.palm, V(0, 0, -1)) : new THREE.Vector3().crossVectors(V(0, 0, -1), g.palm));
        g.wrist.addScaledVector(g.along, -0.082);
      } else if (a.kind === 'ar') {
        o = carbine();
        g = side === 'r' ? UZI_GRIP_R : UZI_GRIP_L;
      } else if (a.kind === 'uzi') {
        o = uziModel().group;
        g = side === 'r' ? UZI_GRIP_R : UZI_GRIP_L;
        o.traverse((s) => { if ((s as THREE.Sprite).isSprite) s.visible = false; });
        if (a.dark) o.traverse((s) => {
          const m = s as THREE.Mesh;
          if (!m.isMesh) return;
          const was = m.material as THREE.MeshStandardMaterial;
          const k = new THREE.MeshLambertMaterial({ map: was.map, color: was.color.clone().multiply(new THREE.Color(0.3, 0.5, 0.86)) });
          m.material = k;
        });
      } else {
        o = glock();
        g = side === 'r' ? GLOCK : mirror(GLOCK);
      }
      arms[side] = { wrist: a.at.clone().add(g.wrist.clone().applyQuaternion(q)), along: g.along.clone().applyQuaternion(q), palm: g.palm.clone().applyQuaternion(q), elbow: a.elbow.clone().normalize(), shape: g.shape, twist: a.twist ?? 0.9 };
      held.push({ o, q, g, side });
    };
    if (p.r) lay('r', p.r);
    if (p.l) lay('l', p.l);
    this.rig.seat({ hips: p.hips ?? V(0, 0.89, 0), lean: p.lean ?? [0, 2, 2, 1, 0, -2], twist: p.twist, roll: p.roll, legs: p.legs ?? STAND, arms });
    this.rig.root.updateMatrixWorld(true);
    for (const h of held) {
      const w = this.rig.at(`hand_${h.side}`);
      h.o.quaternion.copy(h.q);
      h.o.position.copy(w).sub(h.g.wrist.clone().applyQuaternion(h.q));
      this.rig.root.add(h.o);
      this.props.push(h.o);
    }
    return this;
  }
  /** A lit cigar in the corner of his mouth (`at` and `to` on his face at rest); gives back where its tip is, for the smoke. */
  smoke(at: THREE.Vector3, to: THREE.Vector3): THREE.Object3D {
    const c = cigar();
    c.quaternion.setFromUnitVectors(V(0, 0, 1), to.clone().normalize());
    c.position.copy(at);
    c.updateMatrix();
    const head = this.rig.bones.get('head')!;
    let inv: THREE.Matrix4 | null = null;
    this.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (inv || !m.isSkinnedMesh) return;
      const i = m.skeleton.bones.findIndex((b) => b === head);
      if (i >= 0) inv = m.skeleton.boneInverses[i].clone().multiply(m.bindMatrix);
    });
    new THREE.Matrix4().multiplyMatrices(inv!, c.matrix).decompose(c.position, c.quaternion, c.scale);
    head.add(c);
    const tip = new THREE.Object3D();
    tip.position.z = 0.1;
    c.add(tip);
    return tip;
  }
  head(): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.rig.bones.get('head')!.getWorldPosition(new THREE.Vector3());
  }
}

// ------------------------------------------------------------------ the boss

type EPose = NonNullable<Enemy['pose']>;
const driveOf = (e: Enemy): Record<string, THREE.Object3D> => (e as unknown as { drive: Record<string, THREE.Object3D> }).drive;

/** The boss as Level 20 leaves him: soaked, sandy, furious, and bleeding. He faces −Z in his own frame. */
export class Boss {
  readonly e: Enemy;
  readonly root: THREE.Object3D;
  private cave: ReturnType<typeof headCave>;
  constructor(cap = true) {
    const b = (this.e = new Enemy(V(0, 0, 0), 0, 7, { name: 'THE BOSS', boss: true }));
    b.setFurious();
    b.freeHands = true;
    b.hideWeapon();
    this.root = b.root;
    const h = b.visual!;
    const sand = new THREE.Color(0xcdb58a);
    void sand;
    h.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (!cap && o.name === 'HitmanCap') o.visible = false;
      const f = (mm: THREE.Material): THREE.Material => {
        const s = mm as THREE.MeshStandardMaterial;
        if (!/Suit|Shirt/.test(s.name)) return mm;
        const c = s.clone();
        c.onBeforeCompile = s.onBeforeCompile;
        c.customProgramCacheKey = s.customProgramCacheKey;
        c.roughness = Math.min(c.roughness, 0.5);
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(f) : f(m.material);
    });
    this.cave = headCave(h.model, () => this.headFrame(), (o) => o.name === 'HitmanCap', () => {
      const q = driveOf(b).torso.getWorldQuaternion(new THREE.Quaternion());
      return { c: h.boneWorld('Neck', new THREE.Vector3()), up: V(0, 1, 0).applyQuaternion(q), fw: V(0, 0, -1).applyQuaternion(q) };
    });
  }
  headFrame(): { c: THREE.Vector3; up: THREE.Vector3; fw: THREE.Vector3 } {
    const h = this.e.visual!;
    const q = h.model.getObjectByName('Head')!.getWorldQuaternion(new THREE.Quaternion()).multiply(HitmanVisual.restOf('Head').modelQ.clone().invert());
    const up = V(0, 1, 0).applyQuaternion(q);
    return { c: h.boneWorld('Head', new THREE.Vector3()).addScaledVector(up, 0.085), up, fw: V(0, 0, -1).applyQuaternion(q) };
  }
  /** `beat` how bad his face is, `stain` how far it's run down him, `open` his mouth. */
  pose(p: EPose, beat = 0, stain = 0, open = 0.5): this {
    this.e.pose = p;
    for (let i = 0; i < 40; i++) this.e.update(0.03);
    this.e.visual!.setScream(open);
    this.root.updateMatrixWorld(true);
    this.cave.update(0, beat, stain);
    return this;
  }
}

// ------------------------------------------------------------------ everybody else

export interface ManOpts { kind: 'agent' | 'staff' | 'crew'; seed?: number; shirt?: number; glasses?: boolean; cap?: boolean; headset?: boolean; ak?: boolean; hair?: string; armour?: boolean; peace?: boolean }
export function man(o: ManOpts): Enemy {
  const e = new Enemy(V(0, 0, 0), 0, o.seed ?? 1, { name: 'X', civilian: o.kind !== 'agent' });
  if (o.kind !== 'agent') {
    e.restyleCrew({ cap: o.cap ?? false, shirt: o.shirt, glasses: o.glasses ?? false });
    if (o.kind === 'crew') e.wearCrewKit();
    if (o.hair !== undefined) e.setHair(o.hair);
    if (!o.ak) e.hideWeapon();
  } else if (o.armour) e.wearArmour();
  if (o.ak) armWithAK(e, true);
  if (o.headset) e.wear(headset());
  if (o.peace) e.setPeace(false, true);
  return e;
}
export function settle(e: Enemy, pose: EPose | null, extra?: (e: Enemy) => void): Enemy {
  e.pose = pose;
  extra?.(e);
  for (let i = 0; i < 50; i++) e.update(0.03);
  return e;
}
/** As PrologueScene.wornHeadset. */
function headset(): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.5 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.106, 0.008, 10, 40, Math.PI), dark);
  band.position.set(0, 1.62, 0);
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 28), dark);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(s * 0.104, 1.6, 0.005);
    g.add(cup);
  }
  const from = V(-0.11, 1.585, -0.01), to = V(-0.035, 1.5, -0.1);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, from.distanceTo(to), 10), dark);
  boom.position.copy(from).add(to).multiplyScalar(0.5);
  boom.quaternion.setFromUnitVectors(V(0, 1, 0), to.clone().sub(from).normalize());
  const mic = new THREE.Mesh(new THREE.SphereGeometry(0.009, 16, 12), dark);
  mic.position.copy(to);
  g.add(boom, mic);
  return g;
}

/** How much further up her lids go than she'd have them (radians). */
const WIDE = 0.04;
/** One of the front desk, on her feet, doing `act`, looking at `eye`. */
export function reception(which: 0 | 1, act: StandAct, eye: THREE.Vector3, speaking = false, secs = 3.2): Receptionist {
  const r = new Receptionist(V(0, 0, 0), 0, RECEPTION_LOOKS[which], which * 2.4);
  for (let t = 0; t < secs; t += 1 / 30) r.update(1 / 30, t, eye, true, act, speaking);
  // Wide awake for the picture
  for (const y of (r as unknown as { eyes: { root: THREE.Object3D; lid: THREE.Object3D }[] }).eyes) {
    y.root.scale.multiplyScalar(1.2);
    // (the lower lid's shell makes a bag of itself this close)
    y.lid.parent!.children[1].visible = false;
    y.lid.rotation.x += WIDE;
  }
  return r;
}

export const kit = { heliModel, bossCar, civic, bossWidebody, airliner, buildBeach, sandY, lucilleBat, bloodPool, battleTank, rackAK, withShotgun, HAND, Enemy, HitmanVisual, THREE, renderer, uziModel, glock };

const base = import.meta.env.BASE_URL;
export const ready = Promise.all([RaviVisual.load(`${base}models/ravi.glb`), HitmanVisual.load(`${base}models/hitman.glb`), loadGunModels(), loadAK()]).then(() => {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  log(`ready: ${ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?'} max ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}`);
});
Object.assign(window as unknown as Record<string, unknown>, { P: { V, shoot, save, Ravi, Boss, man, settle, reception, ready, ...kit } });
import { bake, restFace } from './smooth';
Object.assign((window as unknown as { P: object }).P, { bake, restFace });

import * as paint from './paint';

const LEVELS = (m: string, n: string): number => (/Eye|Metal|Strap|Dial|Markers|Teeth/.test(m) ? 0 : /Skin|Lip|Brow|Mouth|Lid|Hair|Hand/.test(m) || /Face|Hair/.test(n) ? 2 : 1);

/** Ravi as a still. `blood` paints his shirt (null: clean). */
export function stillRavi(r: Ravi, blood: ((g: paint.G) => void) | null = null, clean = false): THREE.Group {
  const face = paint.raviFace(clean);
  const ch = blood ? paint.chest(blood) : undefined;
  return bake(r.root, {
    levels: LEVELS,
    sculpt: (m) => (m === 'SkinGame' ? paint.raviSculpt : /Hair/.test(m) ? paint.hairSculpt(0.0016) : null),
    dress: (m, mesh) => {
      if (/Skin/.test(m.name)) return paint.coat(m, { face, front: 1, pores: 0.12 });
      if (/G_Hair/.test(m.name)) return paint.coat(m, { hair: [0x070506, 0x3a2c28], front: 1 });
      if (/Shirt|Tie|Button/.test(m.name) || (ch && (mesh as THREE.SkinnedMesh).isSkinnedMesh && !m.name)) return ch ? paint.coat(m, { chest: ch, front: 1 }) : null;
      return null;
    }
  });
}
/** One of the hitman's lot as a still. */
export function stillMan(e: Enemy, o: { boss?: boolean; staff?: boolean; age?: number; stubble?: number; seed?: number; blood?: ((g: paint.G) => void) | null } = {}): THREE.Group {
  const face = paint.manFace({ age: o.age ?? 0.5, stubble: o.stubble ?? 0.4, seed: o.seed ?? 1, boss: o.boss });
  const ch = o.blood ? paint.chest(o.blood) : undefined;
  return bake(e.root, {
    levels: (m, n) => (o.staff && /HitmanBody|Button|Staff/.test(n) && !/Hand/.test(m) ? 0 : LEVELS(m, n)),
    sculpt: (m, n) => {
      const f = paint.manSculpt({ heavy: o.boss, beard: o.boss });
      return n === 'HitmanFace_1' ? f : n === 'HitmanFace_5' ? (x, y, z) => f(x, y, z, 0, 0, -1) + (o.boss ? 0.0018 : 0.0004) : null;
    },
    mask: (m, n) => (o.boss && n === 'HitmanFace_1' ? paint.beardAt : null),
    dress: (m, mesh) => {
      if (o.boss && mesh.name === 'HitmanBeard') return false;
      if (mesh.name === 'HitmanFace_1') return paint.coat(m, { face, front: -1, pores: 0.12, beard: o.boss });
      if (o.boss && m.name === 'HM_Tie') return paint.coat(new THREE.MeshStandardMaterial({ color: 0xf0ede6, roughness: 0.5 }), { chest: ch, front: -1, tie: true });
      if (ch && /Suit|Shirt|Tie/.test(m.name)) return paint.coat(m, { chest: ch, front: -1 });
      return null;
    }
  });
}
export function stillHer(r: Receptionist, which: 0 | 1): THREE.Group {
  const face = paint.herFace(which ? 'deep' : 'fair');
  return bake(r.e.root, {
    levels: (m, n) => (/ReceptionHair/.test(n) ? 0 : LEVELS(m, n)),
    sculpt: (m, n) => (n === 'HitmanFace_1' ? paint.herSculpt : null),
    dress: (m, mesh) => (mesh.name === 'HitmanFace_1' ? paint.coat(m, { face, front: -1, pores: 0.04 }) : null)
  });
}
Object.assign((window as unknown as { P: object }).P, { paint, stillRavi, stillMan, stillHer });

/** The helicopter, repainted (the game's is near-black: it's only ever seen against the sky). */
export function heli(paintC = 0x1f6f8f): THREE.Group {
  const h = heliModel();
  h.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const l = m.material as THREE.MeshLambertMaterial;
    if (l.transparent && l.opacity < 0.5) { m.visible = false; return; }
    const hex = l.color.getHex();
    const c = hex === 0x1e2530 ? paintC : hex === 0x0c0e11 ? 0x16181d : hex === 0x24384c ? 0x0d2a40 : hex;
    m.material = new THREE.MeshStandardMaterial({ color: c, roughness: hex === 0x24384c ? 0.08 : 0.35, metalness: hex === 0x24384c ? 0.6 : 0.25 });
  });
  return h.group;
}

/** Level 20's beach with its sun gone down: `c` = zenith, horizon, sea (shallow, mid, deep), sun colour. */
export function duskBeach(c: { zenith: number; hor: number; sea: [number, number, number]; sun: number; sunAt: THREE.Vector3; sunK?: number; sky?: number; skyK?: number; near?: number; far?: number }): THREE.Scene {
  const b = buildBeach();
  b.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    const u = m?.uniforms;
    if (u?.uZenith) {
      u.uZenith.value.setHex(c.zenith);
      u.uHorizon.value.setHex(c.hor);
      u.uSun.value.copy(c.sunAt).normalize();
    }
    const h = o as THREE.HemisphereLight;
    if (h.isHemisphereLight) { h.color.setHex(c.sky ?? c.zenith); h.groundColor.setHex(c.hor); h.intensity = c.skyK ?? 1.2; }
  });
  const w = b.water.uniforms;
  w.uShallow.value.setHex(c.sea[0]);
  w.uMid.value.setHex(c.sea[1]);
  w.uDeep.value.setHex(c.sea[2]);
  w.uSky.value.setHex(c.zenith);
  w.uFog.value.setHex(c.hor);
  w.uSun.value.copy(c.sunAt).normalize();
  w.uTime.value = 3.3;
  b.sun.color.setHex(c.sun);
  b.sun.intensity = c.sunK ?? 3;
  b.sun.position.copy(c.sunAt).normalize().multiplyScalar(100);
  const fg = b.scene.fog as THREE.Fog;
  fg.color.setHex(c.hor);
  fg.near = c.near ?? 90;
  fg.far = c.far ?? 900;
  return b.scene;
}
Object.assign((window as unknown as { P: object }).P, { heli, duskBeach });
