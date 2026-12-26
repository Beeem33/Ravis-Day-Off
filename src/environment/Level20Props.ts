import * as THREE from 'three';
import { RaviVisual, type RaviRig } from '../entities/RaviVisual';

/**
 * Level 20's props and effects: Lucille (the bat), the sleeves he rolls up,
 * the boss's face getting worse, and what comes out of it into the sand.
 */

// ------------------------------------------------------------------ Lucille

/** The bat's length (m). */
export const BAT_LEN = 0.84;

/**
 * A wooden baseball bat with LUCILLE dug into the side of the barrel in big
 * scratched capitals, and black tape round the handle. The knob is at the
 * origin, the barrel up +Y; the lettering faces +Z.
 */
export function lucilleBat(): THREE.Group {
  const pts: THREE.Vector2[] = [];
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const y = (i / N) * BAT_LEN;
    let r: number;
    if (y < 0.012) r = 0.016 + (y / 0.012) * 0.016; // the knob's face
    else if (y < 0.03) r = 0.032 - ((y - 0.012) / 0.018) * 0.018;
    else if (y < 0.3) r = 0.0135 + (y - 0.03) * 0.004;
    else if (y < 0.58) r = 0.0146 + Math.pow((y - 0.3) / 0.28, 1.6) * 0.0194;
    else if (y < BAT_LEN - 0.03) r = 0.034;
    else r = 0.034 * Math.sqrt(Math.max(0, 1 - Math.pow((y - (BAT_LEN - 0.03)) / 0.03, 2)));
    pts.push(new THREE.Vector2(Math.max(0.0005, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 28, -Math.PI);
  const mat = new THREE.MeshStandardMaterial({ map: batTexture(), roughness: 0.55, metalness: 0 });
  const bat = new THREE.Mesh(geo, mat);
  bat.castShadow = true;
  const g = new THREE.Group();
  g.add(bat);
  return g;
}

/** What she's been in: blood over the end of the barrel, splashed and run, and hair-fine spatter down from it. */
export function bloodyBat(bat: THREE.Group): void {
  const m = (bat.children[0] as THREE.Mesh | undefined)?.material as THREE.MeshStandardMaterial | undefined;
  const t = m?.map as THREE.CanvasTexture | undefined;
  const cv = t?.image as HTMLCanvasElement | undefined;
  if (!m || !t || !cv?.getContext) return;
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const H = cv.height;
  const spot = (x: number, y: number, r: number, a: number): void => {
    g.fillStyle = `rgba(${70 + Math.random() * 40},${2 + Math.random() * 5},4,${a})`;
    // (the canvas goes twice round the barrel for every bit of its length: a round spot on it is squashed here)
    for (const dx of [-W, 0, W]) {
      g.beginPath();
      g.ellipse(x + dx, y, r * 2.4, r, 0, 0, Math.PI * 2);
      g.fill();
    }
  };
  // Where she landed: a smear along her, thickest a hand from the end
  for (let i = 0; i < 150; i++) {
    const u = Math.random() * Math.random();
    spot(W * 0.5 + (Math.random() - 0.5) * 90 + W * 0.16, H * 0.12 + (Math.random() - 0.5) * H * 0.2, 2 + 15 * (1 - u) * Math.random(), 0.75);
  }
  for (let i = 0; i < 260; i++) spot(Math.random() * W, Math.pow(Math.random(), 1.7) * H * 0.62, 0.6 + Math.random() * Math.random() * 4, 0.85);
  // and run round her
  for (let i = 0; i < 9; i++) {
    const y = H * (0.04 + Math.random() * 0.18);
    const x = W * (0.55 + Math.random() * 0.2);
    for (let k = 0; k < 60; k++) spot(x + k * 2.6, y + Math.sin(k * 0.13 + i) * 3, 1.8 + (k > 52 ? 1.4 : 0), 0.6);
  }
  t.needsUpdate = true;
  m.roughness = 0.42;
}

/** Around the bat across, along it up; the top of the canvas is the barrel's end. */
function batTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 1024;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  // Stained ash, the grain running the length of it
  const grad = g.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#7a4a26');
  grad.addColorStop(0.25, '#8d5a30');
  grad.addColorStop(0.5, '#7c4c27');
  grad.addColorStop(0.75, '#6b3f20');
  grad.addColorStop(1, '#7a4a26');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * W;
    g.strokeStyle = `rgba(${40 + Math.random() * 30},${20 + Math.random() * 15},8,${0.15 + Math.random() * 0.25})`;
    g.lineWidth = 0.6 + Math.random() * 2;
    g.beginPath();
    g.moveTo(x, 0);
    for (let y = 0; y <= H; y += 64) g.lineTo(x + Math.sin(y * 0.01 + i) * 3, y);
    g.stroke();
  }
  // Knocks and dents from use
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(40,20,8,${0.15 + Math.random() * 0.3})`;
    g.beginPath();
    g.ellipse(Math.random() * W, Math.random() * H * 0.6, 1 + Math.random() * 4, 1 + Math.random() * 2, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // The handle (the bottom third): black tape, wound
  const tapeTop = H * (1 - 0.34);
  g.fillStyle = '#141212';
  g.fillRect(0, tapeTop, W, H - tapeTop);
  g.strokeStyle = 'rgba(90,90,90,0.5)';
  g.lineWidth = 2;
  for (let y = tapeTop; y < H; y += 26) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y + 26);
    g.stroke();
  }
  // LUCILLE, dug into the barrel with a knife: written along it, reading from the handle up
  g.save();
  const cx = W * 0.5;
  const cy = H * 0.25;
  g.translate(cx, cy);
  g.rotate(-Math.PI / 2);
  g.font = 'bold 116px Impact, "Arial Black", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // The cut: dark in the groove, pale raw wood on the lip, gone over and over
  g.lineJoin = 'miter';
  for (let pass = 0; pass < 9; pass++) {
    const jx = (Math.random() - 0.5) * 5;
    const jy = (Math.random() - 0.5) * 4;
    g.strokeStyle = pass < 3 ? 'rgba(25,12,4,0.8)' : `rgba(${225 + Math.random() * 25},${195 + Math.random() * 25},${150 + Math.random() * 30},${0.35 + Math.random() * 0.3})`;
    g.lineWidth = pass < 3 ? 9 : 1.5 + Math.random() * 2.5;
    g.strokeText('LUCILLE', jx, jy);
  }
  g.fillStyle = 'rgba(55,28,10,0.55)';
  g.fillText('LUCILLE', 0, 0);
  // Stray scratches off the letters where the blade slipped
  for (let i = 0; i < 26; i++) {
    const x = (Math.random() - 0.5) * 470;
    const y = (Math.random() - 0.5) * 110;
    g.strokeStyle = `rgba(230,205,165,${0.3 + Math.random() * 0.4})`;
    g.lineWidth = 1 + Math.random();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 30);
    g.stroke();
  }
  g.restore();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ the sleeves

export interface Sleeves {
  /** How far each sleeve is rolled: 0 down at the wrist, buttoned .. 1 up at the elbow. */
  set(l: number, r: number): void;
}

/** Where a sleeve's edge is at the wrist, and rolled right up: along the forearm, elbow 0 .. wrist 1. */
const SLEEVE_DOWN = 0.95;
const SLEEVE_UP = 0.3;
/** The width of cloth he turns back at a time. */
const TURN = 0.2;

/** Where the bottom edge of a sleeve rolled `k` of the way is: elbow 0 .. wrist 1. */
export const sleeveEdge = (k: number): number => THREE.MathUtils.lerp(SLEEVE_DOWN, SLEEVE_UP, k);

/**
 * Let a rig's shirt sleeves be let down and rolled up. The shirt's modelled
 * with them already up, in a cuff under the elbow, and rolled right up it's
 * left as it is. Down, or on the way, that cuff's not drawn and the sleeve
 * carries on from it: the same cloth, hung on the same bones (so it bends at
 * the elbow with the rest of the shirt), a little loose, folded where it
 * hangs, gathered into a buttoned cuff at the wrist; and rolled, turned back
 * over itself, fatter with every turn.
 */
export function rollableSleeves(rig: RaviRig): Sleeves {
  const shirt = rig.meshes.find((m) => (m.material as THREE.Material).name === 'G_Shirt') as THREE.SkinnedMesh | undefined;
  if (!shirt) return { set() {} };
  const src = shirt.material as THREE.MeshStandardMaterial;
  const uni = {
    uElL: { value: new THREE.Vector3() },
    uDirL: { value: new THREE.Vector3() },
    uElR: { value: new THREE.Vector3() },
    uDirR: { value: new THREE.Vector3() },
    uCutL: { value: 9 },
    uCutR: { value: 9 }
  };
  const fore = {} as Record<'l' | 'r', { el: THREE.Vector3; dir: THREE.Vector3; len: number }>;
  for (const sd of ['l', 'r'] as const) {
    const el = RaviVisual.restBone(`lowerarm_${sd}`).modelP.clone();
    const dir = RaviVisual.restBone(`hand_${sd}`).modelP.clone().sub(el);
    const len = dir.length();
    dir.normalize();
    fore[sd] = { el, dir, len };
    (sd === 'l' ? uni.uElL : uni.uElR).value.copy(el);
    (sd === 'l' ? uni.uDirL : uni.uDirR).value.copy(dir);
  }
  const cloth = src.clone();
  cloth.side = THREE.DoubleSide; // (turned back, it is the inside of it that shows)
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRestP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRestP;
uniform vec3 uElL, uDirL, uElR, uDirR;
uniform float uCutL, uCutR;
float sleeveCut(vec3 p, vec3 el, vec3 d, float cut) {
  vec3 q = p - el;
  float u = dot(q, d);
  return (u > cut && length(q - d * u) < 0.11) ? 1.0 : 0.0;
}`
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
if (sleeveCut(vRestP, uElL, uDirL, uCutL) + sleeveCut(vRestP, uElR, uDirR, uCutR) > 0.5) discard;`
      );
  };
  m.customProgramCacheKey = () => 'rollableSleeves';
  shirt.material = m;
  const made: Record<'l' | 'r', Sleeve | null> = { l: null, r: null };
  const last = { l: -1, r: -1 };
  const place = (sd: 'l' | 'r', k: number): void => {
    // (the same cloth as the shirt, wet or not, as it is now)
    cloth.color.copy(m.color);
    cloth.roughness = m.roughness;
    if (Math.abs(last[sd] - k) < 1e-4) return;
    last[sd] = k;
    const up = k >= 0.999;
    if (!up && !made[sd]) made[sd] = new Sleeve(rig, shirt, cloth, sd, fore[sd]);
    const s = made[sd];
    // (once it's been let down it stays the same cloth all the way back up: nothing swapped in front of him)
    (sd === 'l' ? uni.uCutL : uni.uCutR).value = s ? 0 : 9;
    s?.shape(k);
  };
  return {
    set(l: number, r: number) {
      place('l', l);
      place('r', r);
    }
  };
}

/** One sleeve, elbow to wrist: rings of cloth round the forearm in the shirt's rest pose, on the shirt's skeleton. */
class Sleeve {
  private static readonly SEG = 40;
  /** Rings down the sleeve, and over the turned-back edge of it. */
  private static readonly BODY = 34;
  private static readonly EDGE = 14;
  /** Its top end, tucked up inside the shirt's (along the forearm, elbow 0). */
  private static readonly TOP = -0.1;
  private static readonly US = 28;
  private readonly geo = new THREE.BufferGeometry();
  private readonly e1: THREE.Vector3;
  private readonly e2: THREE.Vector3;
  /** Round the arm and down it: how far out his skin is, and the bones that move it. */
  private readonly skinR: Float32Array;
  private readonly topR: Float32Array;
  private readonly wI: Uint16Array;
  private readonly wW: Float32Array;
  private readonly button: THREE.Mesh;
  private readonly mesh: THREE.SkinnedMesh;

  constructor(rig: RaviRig, shirt: THREE.SkinnedMesh, cloth: THREE.Material, private sd: 'l' | 'r', private f: { el: THREE.Vector3; dir: THREE.Vector3; len: number }) {
    const { SEG, BODY, EDGE, US } = Sleeve;
    const x = Math.abs(f.dir.y) > 0.9 ? V3(1, 0, 0) : V3(0, 1, 0);
    this.e1 = x.addScaledVector(f.dir, -x.dot(f.dir)).normalize();
    this.e2 = new THREE.Vector3().crossVectors(f.dir, this.e1);
    // ---- What's near the forearm: his skin, and the bit of shirt over the elbow
    const near = (mesh: THREE.SkinnedMesh, lo: number, hi: number): { p: THREE.Vector3; u: number; th: number; r: number; i: number; mesh: THREE.SkinnedMesh }[] => {
      const out: { p: THREE.Vector3; u: number; th: number; r: number; i: number; mesh: THREE.SkinnedMesh }[] = [];
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const p = v.clone();
        v.sub(f.el);
        const u = v.dot(f.dir) / f.len;
        if (u < lo || u > hi) continue;
        v.addScaledVector(f.dir, -u * f.len);
        const r = v.length();
        if (r > 0.075) continue;
        out.push({ p, u, th: Math.atan2(v.dot(this.e2), v.dot(this.e1)), r, i, mesh });
      }
      return out;
    };
    const skinMesh = (rig.meshes.find((mm) => (mm.material as THREE.Material).name === 'SkinGame') ?? shirt) as THREE.SkinnedMesh;
    const flesh = near(skinMesh, 0.02, 1.02);
    const top = near(shirt, -0.3, 0.04);
    // ---- How far out each is, by angle: the nearest few, weighed by how near
    const radius = (from: typeof flesh, u: number, th: number, su: number): number => {
      let sum = 0;
      let w = 0;
      for (const q of from) {
        const du = (q.u - u) / su;
        const da = Math.atan2(Math.sin(q.th - th), Math.cos(q.th - th)) / 0.35;
        const k = Math.exp(-(du * du + da * da));
        sum += q.r * k;
        w += k;
      }
      return w > 1e-6 ? sum / w : 0.04;
    };
    this.skinR = new Float32Array(US * SEG);
    this.topR = new Float32Array(SEG);
    this.wI = new Uint16Array(US * SEG * 4);
    this.wW = new Float32Array(US * SEG * 4);
    const p = new THREE.Vector3();
    for (let j = 0; j < SEG; j++) {
      const th = (j / SEG) * Math.PI * 2;
      this.topR[j] = radius(top, -0.03, th, 0.05);
      for (let a = 0; a < US; a++) {
        const u = this.uAt(a);
        this.skinR[a * SEG + j] = radius(flesh, Math.max(0.05, u), th, 0.05);
        // The bones: as the cloth (at the top) or the skin (below) nearest it has them, a few of them averaged
        this.point(u, th, 0.05, p);
        const from = u < 0.03 ? top : flesh;
        const best: { d: number; q: (typeof flesh)[0] }[] = [];
        for (const q of from) {
          const d = q.p.distanceToSquared(p);
          if (best.length < 6 || d < best[best.length - 1].d) {
            best.push({ d, q });
            best.sort((m, n) => m.d - n.d);
            if (best.length > 6) best.pop();
          }
        }
        const acc = new Map<number, number>();
        for (const { d, q } of best) {
          const g = q.mesh.geometry;
          const k = 1 / (Math.sqrt(d) + 0.004);
          for (let c = 0; c < 4; c++) {
            const w = (g.attributes.skinWeight as THREE.BufferAttribute).getComponent(q.i, c) * k;
            if (w <= 0) continue;
            // (by the bone, not its number: the skin and the shirt may count them differently)
            const bone = q.mesh.skeleton.bones[(g.attributes.skinIndex as THREE.BufferAttribute).getComponent(q.i, c)];
            const at = shirt.skeleton.bones.indexOf(bone);
            if (at >= 0) acc.set(at, (acc.get(at) ?? 0) + w);
          }
        }
        const four = [...acc].sort((m, n) => n[1] - m[1]).slice(0, 4);
        const all = four.reduce((m, n) => m + n[1], 0) || 1;
        four.forEach(([i, w], c) => {
          this.wI[(a * SEG + j) * 4 + c] = i;
          this.wW[(a * SEG + j) * 4 + c] = w / all;
        });
      }
    }
    // ---- The mesh
    const N = (BODY + EDGE) * SEG;
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(N * 4), 4));
    this.geo.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(N * 4), 4));
    const idx: number[] = [];
    for (let r = 0; r < BODY + EDGE - 1; r++) {
      for (let j = 0; j < SEG; j++) {
        const a = r * SEG + j;
        const b = r * SEG + ((j + 1) % SEG);
        idx.push(a, b, a + SEG, b, b + SEG, a + SEG);
      }
    }
    this.geo.setIndex(idx);
    this.mesh = new THREE.SkinnedMesh(this.geo, cloth);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    shirt.parent!.add(this.mesh);
    this.mesh.position.copy(shirt.position);
    this.mesh.quaternion.copy(shirt.quaternion);
    this.mesh.scale.copy(shirt.scale);
    this.mesh.bind(shirt.skeleton, shirt.bindMatrix);
    // The button on the cuff, on the outside of his wrist
    const b = new THREE.CylinderGeometry(0.0052, 0.0052, 0.0022, 14);
    const white = rig.meshes.find((mm) => (mm.material as THREE.Material).name === 'G_Button')?.material as THREE.Material | undefined;
    this.button = new THREE.Mesh(b, white ?? new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.4 }));
    rig.bones.get(`lowerarm_${sd}`)?.add(this.button);
  }

  private uAt(a: number): number {
    return THREE.MathUtils.lerp(Sleeve.TOP, 1, a / (Sleeve.US - 1));
  }

  private point(u: number, th: number, r: number, out: THREE.Vector3): THREE.Vector3 {
    return out
      .copy(this.f.el)
      .addScaledVector(this.f.dir, u * this.f.len)
      .addScaledVector(this.e1, Math.cos(th) * r)
      .addScaledVector(this.e2, Math.sin(th) * r);
  }

  /** The cloth of the sleeve at u down the arm, ring angle j: how far out it lies, its edge being at `edge`. */
  private lie(u: number, j: number, edge: number, k: number): number {
    const { SEG, US } = Sleeve;
    const a = THREE.MathUtils.clamp(((u - Sleeve.TOP) / (1 - Sleeve.TOP)) * (US - 1), 0, US - 1.001);
    const i = Math.floor(a);
    const skin = THREE.MathUtils.lerp(this.skinR[i * SEG + j], this.skinR[(i + 1) * SEG + j], a - i);
    const th = (j / SEG) * Math.PI * 2;
    // Cut to taper, looser than the arm in it; on from the shirt's own at the top
    const cut = THREE.MathUtils.lerp(0.053, 0.0385, THREE.MathUtils.smoothstep(u, 0.1, 0.95));
    const on = THREE.MathUtils.smoothstep(u, -0.02, 0.16);
    let r = THREE.MathUtils.lerp(this.topR[j] - 0.0012 * (1 - THREE.MathUtils.smoothstep(u, -0.06, 0.0)), Math.max(cut, skin + 0.0055), on);
    // Folds: long slack ones slanting down it, shorter ones where it breaks at the elbow, and it bunching up over the cuff
    const down = 1 - THREE.MathUtils.smoothstep(k, 0, 0.12);
    const ends = on * THREE.MathUtils.smoothstep(edge - 0.02 - u, 0, 0.1 + 0.1 * down);
    const wob = Math.sin(u * 9 + 1.3 * Math.sin(th + 1));
    r += ends * 0.0017 * Math.sin(th * 2 + u * 11 + wob);
    r += ends * 0.0013 * Math.sin(th * 3 - u * 17 + 2.1 + wob * 1.4);
    r += on * (1 - THREE.MathUtils.smoothstep(u, 0.2, 0.45)) * 0.0014 * Math.sin(u * 62 + 1.6 * Math.sin(th * 1 + 0.6));
    const bunch = Math.exp(-(((edge - (down > 0 ? 0.2 * down : 0) - 0.06 - u) / 0.09) ** 2));
    r += bunch * (0.0022 + 0.0016 * Math.sin(u * 95 + 2 * Math.sin(th * 2 + 1)));
    return r;
  }

  /** Rolled `k` of the way. */
  shape(k: number): void {
    const { SEG, BODY, EDGE, US, TOP } = Sleeve;
    const edge = sleeveEdge(k);
    // How much of it's turned back, and how thick that's got: every turn more cloth inside it
    const turned = Math.min(TURN, SLEEVE_DOWN - edge);
    const layers = (SLEEVE_DOWN - edge) / TURN;
    const thick = 0.0016 + 0.0021 * Math.min(3.4, layers);
    // The cuff, buttoned: a stiff band the last of the way, till it's turned over
    const band = 1 - THREE.MathUtils.smoothstep(k, 0.0, 0.1);
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const sI = this.geo.attributes.skinIndex as THREE.BufferAttribute;
    const sW = this.geo.attributes.skinWeight as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    const cuffTop = SLEEVE_DOWN - TURN * 0.92;
    for (let r = 0; r < BODY + EDGE; r++) {
      let u: number;
      let out = 0;
      if (r < BODY) {
        u = THREE.MathUtils.lerp(TOP, edge, r / (BODY - 1));
      } else {
        // Over the edge: out round it, back up the outside, and in under its own hem
        const q = (r - BODY + 1) / EDGE;
        const lip = Math.min(1, q / 0.3);
        const back = THREE.MathUtils.clamp((q - 0.3) / 0.5, 0, 1);
        const hem = THREE.MathUtils.clamp((q - 0.8) / 0.2, 0, 1);
        const swell = 0.006 * Math.min(1, turned / 0.05);
        u = edge + (swell / this.f.len) * Math.sin(lip * Math.PI) * (1 - back) - turned * back;
        if (turned < 0.004) {
          // (not turned back at all: just the edge of the cloth, and in)
          u = edge - 0.03 * q;
          out = -0.0022 * Math.min(1, q * 4);
        } else out = thick * 2 * (0.5 - 0.5 * Math.cos(lip * Math.PI)) + 0.0014 * Math.sin(back * Math.PI) - thick * 2.2 * hem;
      }
      for (let j = 0; j < SEG; j++) {
        const th = (j / SEG) * Math.PI * 2;
        let rad: number;
        if (r < BODY) {
          rad = this.lie(u, j, edge, k);
          // The buttoned cuff: flat and even, a seam where the sleeve's gathered into it
          const inCuff = THREE.MathUtils.smoothstep(u, cuffTop - 0.012, cuffTop + 0.012) * band;
          if (inCuff > 0) rad = THREE.MathUtils.lerp(rad, 0.0375 + 0.0012 * Math.cos(th * 2), inCuff);
          rad -= 0.0016 * band * Math.exp(-(((u - cuffTop) / 0.012) ** 2));
        } else {
          rad = this.lie(Math.min(u, edge), j, edge, k);
          if (band > 0) rad = THREE.MathUtils.lerp(rad, 0.0375 + 0.0012 * Math.cos(th * 2), band);
          // (a roll done by hand: not quite even)
          rad += out * (1 + 0.14 * Math.sin(th * 2 + 1 + layers) + 0.08 * Math.sin(th * 5 + layers * 2));
        }
        const uu = r < BODY ? u : u + (turned / TURN) * 0.012 * Math.sin(th + layers * 1.7) * Math.max(0, (r - BODY) / EDGE - 0.3);
        this.point(uu, th, rad, p);
        const n = r * SEG + j;
        pos.setXYZ(n, p.x, p.y, p.z);
        const a = THREE.MathUtils.clamp(Math.round(((uu - TOP) / (1 - TOP)) * (US - 1)), 0, US - 1);
        for (let c = 0; c < 4; c++) {
          sI.setComponent(n, c, this.wI[(a * SEG + j) * 4 + c]);
          sW.setComponent(n, c, this.wW[(a * SEG + j) * 4 + c]);
        }
      }
    }
    pos.needsUpdate = sI.needsUpdate = sW.needsUpdate = true;
    this.geo.computeVertexNormals();
    // The button, till the cuff's undone
    this.button.visible = k < 0.03;
    if (this.button.visible) {
      const rest = RaviVisual.restBone(`lowerarm_${this.sd}`);
      const inv = rest.modelQ.clone().invert();
      const th = Math.PI * 0.5;
      this.point(SLEEVE_DOWN - TURN * 0.45, th, 0.0375 + 0.0012 * Math.cos(th * 2) + 0.0006, p);
      const n = this.e1.clone().multiplyScalar(Math.cos(th)).addScaledVector(this.e2, Math.sin(th));
      this.button.position.copy(p).sub(rest.modelP).applyQuaternion(inv);
      this.button.quaternion.setFromUnitVectors(V3(0, 1, 0), n.applyQuaternion(inv));
    }
  }
}

const V3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ the head

/**
 * A run of blood down a face, from `a`, `len` long and about `w` either side: it wanders, thickens
 * and thins, and ends in the bead it's running from.
 */
/** What the noise's hash makes of a whole number, worked out here (it's touchy about how it's rounded). */
const hashed = (v: number): number => Math.fround(Math.fround(Math.fround(Math.fround(v * Math.fround(0.3183099)) + Math.fround(0.1)) % 1) * 17);
const BLOOD_RUN = /* glsl */ `
// (cvNoise along a line: at (x, whole, whole), those two hashed already)
float cvLine(float x, float y, float z) {
  float i = floor(x), f = fract(x);
  vec2 h = fract(vec2(i, i + 1.0) * 0.3183099 + 0.1) * 17.0;
  h = fract(h * y * z * (h + y + z));
  return mix(h.x, h.y, f * f * (3.0 - 2.0 * f));
}
float bloodRun(vec2 p, vec2 a, float len, float w, float s) {
  float d = a.y - p.y;
  if (d < -0.004 || len < 0.002) return 0.0;
  float t = d / len;
  float x = a.x + (cvLine(p.y * 55.0, s, ${hashed(1)}) - 0.5) * 0.013 * smoothstep(0.0, 0.025, d);
  float b = (t - 0.93) / 0.07;
  float ww = w * (mix(1.2, 0.62, smoothstep(0.0, 0.6, t)) + 0.6 * exp(-b * b)) * (0.7 + 0.6 * cvLine(p.y * 170.0, s, ${hashed(4)}));
  return (1.0 - smoothstep(ww * 0.45, ww, abs(p.x - x))) * smoothstep(-0.004, 0.0, d) * (1.0 - smoothstep(0.96, 1.04, t));
}`;

// Every run of blood on him, and all the noise: from the top of it, how wide, its seed. One loop
// apiece (to uOne, which is 1, so it stays a loop): Windows' shader compiler took over a second on
// each of his thirteen materials with them written out one after another.
const RUNS = /* glsl */ `
const vec4 RUN[9] = vec4[9](
  vec4(0.0055, -0.043, 0.0048, ${hashed(3)}), vec4(-0.0055, -0.043, 0.0036, ${hashed(11)}), vec4(0.012, -0.05, 0.0028, ${hashed(23)}),
  vec4(0.036, 0.05, 0.004, ${hashed(37)}), vec4(-0.02, -0.066, 0.0036, ${hashed(51)}),
  vec4(-0.02, 0.002, 0.0048, ${hashed(61)}), vec4(0.021, 0.0, 0.0044, ${hashed(73)}), vec4(0.012, -0.012, 0.004, ${hashed(89)}),
  vec4(-0.036, -0.05, 0.0042, ${hashed(97)}));`;

export interface BeatenFace {
  /**
   * How beaten his face is, how much of it's run down his front, and what the bat's done to his
   * jaw (each 0..1). Call every frame any of them is > 0, after the boss has posed.
   */
  update(beat: number, stain?: number, jaw?: number): void;
}

const CAVE_NOISE = `
float cvHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float cvNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(cvHash(i), cvHash(i + vec3(1, 0, 0)), f.x), mix(cvHash(i + vec3(0, 1, 0)), cvHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(cvHash(i + vec3(0, 0, 1)), cvHash(i + vec3(1, 0, 1)), f.x), mix(cvHash(i + vec3(0, 1, 1)), cvHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z
  );
}
`;

type Frame = { c: THREE.Vector3; up: THREE.Vector3; fw: THREE.Vector3 };
/** Marks a skinned mesh's hands and arms (`aArm` 1), so what's on his face isn't on a fist held up by it. */
function markArms(m: THREE.SkinnedMesh): void {
  const g = m.geometry;
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  if (!si || !sw || g.getAttribute('aArm')) return;
  const arm = m.skeleton.bones.map((b) => /Arm|Hand|Thumb|Index|Middle|Ring|Little|Pinky/i.test(b.name));
  const a = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (arm[si.getComponent(i, k)]) w += sw.getComponent(i, k);
    a[i] = w > 0.5 ? 1 : 0;
  }
  g.setAttribute('aArm', new THREE.BufferAttribute(a, 1));
}

/**
 * What the fight does to the boss's face: bruises, splits, blood from his nose and brow and lip and
 * down his shirt, and at the end of it the bat's mark on his jaw and what's come out of his mouth.
 * Painted on in his own materials (cloned, so nobody else's face goes with his), after the skinning.
 */
export function beatenFace(model: THREE.Object3D, head: () => Frame, skip: (o: THREE.Object3D) => boolean = () => false, chest?: () => Frame): BeatenFace {
  const uni = {
    uJaw: { value: 0 },
    uBeat: { value: 0 },
    uStain: { value: 0 },
    uOne: { value: 1 },
    uChestC: { value: new THREE.Vector3() },
    uChestU: { value: new THREE.Vector3(0, 1, 0) },
    uChestF: { value: new THREE.Vector3(0, 0, 1) },
    uChestR: { value: new THREE.Vector3(1, 0, 0) },
    uCaveC: { value: new THREE.Vector3() },
    uCaveU: { value: new THREE.Vector3(0, 1, 0) },
    uCaveF: { value: new THREE.Vector3(0, 0, 1) },
    uCaveR: { value: new THREE.Vector3(1, 0, 0) }
  };
  model.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (skip(p)) return;
    if (m.isSkinnedMesh) markArms(m);
    const patch = (src: THREE.Material): THREE.Material => {
      const c = src.clone();
      if (src.name === 'HM_Beard') c.defines = { ...c.defines, BEARD: 1 };
      c.onBeforeCompile = (sh, r) => {
        src.onBeforeCompile?.call(src, sh, r);
        Object.assign(sh.uniforms, uni);
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uBeat;
uniform vec3 uCaveC, uCaveU, uCaveF, uCaveR;
attribute float aArm;
uniform float uStain;
uniform vec3 uChestC, uChestU, uChestF, uChestR;
varying vec3 vCave;
varying vec3 vChest;
varying vec3 vRest;`
          )
          .replace(
            '#include <skinning_vertex>',
            `#include <skinning_vertex>
// (where it is on him at rest: a mark on flesh that's moving goes with the flesh)
vRest = vec3(0.0);
#ifdef USE_SKINNING
if (aArm < 0.5) vRest = position;
#endif
vCave = vec3(0.0, 0.0, -1.0);
vChest = vec3(0.0, 0.0, -1.0);
if (uStain > 0.0 && aArm < 0.5) {
  vec3 sd = (modelMatrix * vec4(transformed, 1.0)).xyz - uChestC;
  vChest = vec3(dot(sd, uChestR), dot(sd, uChestU), dot(sd, uChestF));
}
if (uBeat > 0.0 && aArm < 0.5) {
  vec3 cd = (modelMatrix * vec4(transformed, 1.0)).xyz - uCaveC;
  vCave = vec3(dot(cd, uCaveR), dot(cd, uCaveU), dot(cd, uCaveF));
}
`
          );
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
uniform float uBeat;
uniform float uStain;
uniform float uJaw;
uniform int uOne;
varying vec3 vCave;
varying vec3 vChest;
varying vec3 vRest;
float vWet = 0.0;
${CAVE_NOISE}
${BLOOD_RUN}
${RUNS}`)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
// Beaten: bruised round the eyes and down one cheek and his jaw, blood from his nose,
// a split brow and the corner of his mouth (head frame: y up, z out of his face)
bool onFace = uBeat > 0.0 && vCave.z > 0.02;
bool onChest = uStain > 0.0 && vChest.z > 0.02 && vChest.z < 0.42 && vChest.y < -0.02 && vChest.y > -0.62;
bool onJaw = uJaw > 0.0 && vRest.y > 1.46 && vRest.y < 1.64 && vRest.z < 0.02;
float nz[9];
float rn[9];
if (onFace || onChest || onJaw) {
  // (what each needs, and how far each has run: nothing, for a part of him this isn't)
  vec3 at[9];
  at[0] = vCave * 140.0;
  at[1] = vCave * 230.0;
  at[2] = vChest * 90.0;
  at[3] = vRest * 160.0;
  at[4] = vRest * 420.0 + 9.0;
  at[5] = vec3(vRest.x * 120.0, vRest.y * 38.0, 4.0);
  at[6] = vRest * 210.0 + 6.0;
  at[7] = vRest * 70.0;
  at[8] = vec3(vRest.x * 75.0, vRest.y * 45.0, 3.0);
  for (int i = 0; i < 9 * uOne; i++) {
    bool on = i < 2 ? onFace : i == 2 ? onChest : onJaw;
    nz[i] = on ? cvNoise(at[i]) : 0.0;
  }
  float far = smoothstep(0.35, 0.7, uBeat);
  float len[9];
  len[0] = 0.034 + 0.035 * far;
  len[1] = 0.02 + 0.03 * far;
  len[2] = 0.02 + 0.03 * far;
  len[3] = 0.13 * smoothstep(0.55, 0.95, uBeat);
  len[4] = 0.06 * smoothstep(0.45, 0.85, uBeat);
  len[5] = 0.085 * uJaw;
  len[6] = 0.075 * uJaw;
  len[7] = 0.085 * uJaw;
  len[8] = 0.07 * uJaw;
  for (int i = 0; i < 9 * uOne; i++) {
    vec2 p = i < 5 ? vCave.xy : i < 8 ? vec2(vRest.x, vRest.y - 1.544) : vec2(vRest.z, vRest.y - 1.6);
    rn[i] = bloodRun(p, RUN[i].xy, (i < 5 ? onFace : onJaw) ? len[i] : 0.0, RUN[i].z, RUN[i].w);
  }
}
if (onFace) {
  vec3 f = vCave;
  float front = smoothstep(0.03, 0.075, f.z) * (1.0 - smoothstep(0.16, 0.2, length(f)));
  float n = nz[0];
  float b1 = (1.0 - smoothstep(0.012, 0.032, length(f.xy - vec2(0.034, 0.016)))) * smoothstep(0.12, 0.32, uBeat);
  float b2 = (1.0 - smoothstep(0.012, 0.03, length(f.xy - vec2(-0.034, 0.016)))) * smoothstep(0.5, 0.7, uBeat);
  float b3 = (1.0 - smoothstep(0.01, 0.036, length((f.xy - vec2(-0.05, -0.034)) * vec2(1.0, 1.3)))) * smoothstep(0.3, 0.5, uBeat);
  float b4 = (1.0 - smoothstep(0.008, 0.03, length((f.xy - vec2(0.045, -0.07)) * vec2(1.2, 1.0)))) * smoothstep(0.7, 0.9, uBeat);
  float bruise = clamp(max(max(b1, b2), max(b3, b4)) * (0.7 + 0.4 * n), 0.0, 1.0) * front;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.36, 0.13, 0.24), vec3(0.16, 0.05, 0.11), n), bruise * 0.78);
  // (from both nostrils, one worse than the other, over his lips and down his chin; caught and smeared round his mouth)
  float nose = max(max(rn[0], rn[1]), rn[2]);
  float smear = 1.0 - length((f.xy - vec2(0.003, -0.05)) * vec2(52.0, 95.0));
  nose = max(nose, smoothstep(0.42, 0.62, smear * 0.7 + nz[1] * 0.45) * 0.75);
  nose *= smoothstep(0.22, 0.38, uBeat);
  float brow = 1.0 - smoothstep(0.004, 0.009, length(f.xy - vec2(0.032, 0.05)) + 0.004 * (n - 0.5));
  brow = max(brow, rn[3]) * smoothstep(0.55, 0.7, uBeat);
  float lip = rn[4] * smoothstep(0.45, 0.6, uBeat);
  float bl = clamp(max(nose, max(brow, lip)), 0.0, 1.0) * front;
  // Thick and dark down the middle of a run, thinner and redder at its edges
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.34, 0.016, 0.012), vec3(0.15, 0.004, 0.005), smoothstep(0.35, 1.0, bl) * (0.55 + 0.45 * n)), smoothstep(0.0, 0.45, bl) * 0.95);
  vWet = bl;
}
// What's run off his chin: down the front of him from under his collar, soaked into the
// shirt and the suit, more of it the longer it goes on (chest frame: origin the base of his
// neck, y up his spine, z out of his chest)
if (onChest) {
  vec3 c = vChest;
  float n = nz[2];
  // a soak under the chin, spreading
  float soak = 1.0 - smoothstep(0.0, 0.03 + 0.05 * uStain, length((c.xy - vec2(0.008, -0.075)) * vec2(1.0, 0.75)) - 0.02 * n);
  // (how it goes on down the front of him from there is in his clothes: see soakShirt)
  float st = clamp(soak * smoothstep(0.0, 0.25, uStain), 0.0, 1.0) * (1.0 - smoothstep(0.34, 0.42, c.z));
  // (from under his chin down; soaked or not, nothing pink between)
  st = smoothstep(0.22, 0.6, st) * smoothstep(-0.03, -0.055, c.y);
  vWet = max(vWet, st);
  vec3 blood = mix(vec3(0.2, 0.009, 0.01), vec3(0.09, 0.003, 0.004), n);
  diffuseColor.rgb = mix(diffuseColor.rgb, blood, st * 0.9);
}
// Where the bat caught him, and what came out of his mouth (his face's own rest frame: his left −X, the
// mouth at y 1.544, z out behind him)
if (onJaw) {
  vec3 r = vRest;
  vec2 m = vec2(r.x, r.y - 1.544);
  float front = 1.0 - smoothstep(-0.05, -0.028, r.z);
  float side = 1.0 - smoothstep(-0.012, 0.012, r.z);
  float n = nz[3];
  float n2 = nz[4];
  // The whole of that cheek and jaw: swelling dark, the weal of the barrel redder across the middle of it
  vec2 q = vec2(r.z + 0.03, r.y - 1.552);
  float left = 1.0 - smoothstep(-0.034, -0.02, r.x);
  float weal = left * side * exp(-dot(q * vec2(20.0, 38.0), q * vec2(20.0, 38.0)));
  float deep = left * side * exp(-dot(q * vec2(15.0, 21.0), q * vec2(15.0, 21.0)));
#ifdef BEARD
  // (soaked into it, not lying on it; and no seeing the skin under it)
  weal *= 0.35;
  deep = 0.0;
#endif
  vec3 hurt = mix(vec3(0.3, 0.07, 0.15), vec3(0.11, 0.025, 0.08), n);
  diffuseColor.rgb = mix(diffuseColor.rgb, hurt, clamp(deep * (0.75 + 0.5 * n), 0.0, 0.86) * uJaw);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.03, 0.035), clamp(weal * smoothstep(0.25, 0.7, n * 0.6 + n2 * 0.5) * 1.1, 0.0, 0.85) * uJaw);
  // Split open along the bone: ragged, dark down in it, wet at the lips of it
  float gx = r.z + 0.034;
  float line = abs(r.y - 1.549 - gx * 0.42 - 0.0035 * (cvLine(gx * 260.0, ${hashed(3)}, ${hashed(1)}) - 0.5) * 2.0);
  float open = 0.0042 * (1.0 - smoothstep(0.004, 0.021, abs(gx))) * (0.7 + 0.6 * n);
  float gash = left * (1.0 - smoothstep(open * 0.6, open + 0.0009, line)) * step(0.0004, open);
  float lipG = left * (1.0 - smoothstep(open + 0.0006, open + 0.0042, line)) * step(0.0004, open);
  // From his mouth: over both lips, down his chin in sheets and strings, flung across his far cheek
  float pour = 0.0;
  if (front > 0.0) {
    float wide = 0.021 + 0.012 * cvLine(r.y * 90.0, ${hashed(2)}, ${hashed(5)});
    float sheet = (1.0 - smoothstep(wide * 0.75, wide, abs(m.x - 0.003))) * smoothstep(0.0135, 0.008, m.y);
    float gone = 0.02 + 0.075 * uJaw;
    float ends = smoothstep(-gone, -gone + 0.02 + 0.03 * cvLine(r.x * 150.0, ${hashed(1)}, ${hashed(8)}), m.y);
    pour = sheet * ends * smoothstep(0.26, 0.48, nz[5] + 0.3 * smoothstep(-0.03, 0.0, m.y));
    pour = max(pour, rn[5]);
    pour = max(pour, rn[6]);
    pour = max(pour, rn[7]);
    pour *= front * smoothstep(1.468, 1.49, r.y);
  }
  float flung = smoothstep(-0.01, 0.03, r.x) * side * smoothstep(0.7, 0.76, nz[6] * 0.7 + nz[7] * 0.3) * smoothstep(1.6, 1.575, r.y) * smoothstep(1.485, 1.5, r.y);
  float run = left * side * rn[8];
  float b = clamp(max(max(pour, flung), max(run, lipG * 0.85)), 0.0, 1.0) * smoothstep(0.0, 0.3, uJaw);
  // (thin where it's run over him, near black where it lies thick)
  float thick = smoothstep(0.3, 0.75, nz[8] * 0.7 + n2 * 0.3);
  vec3 blood = mix(vec3(0.25, 0.011, 0.01), vec3(0.055, 0.001, 0.003), smoothstep(0.35, 1.0, b) * thick);
#ifdef BEARD
  blood *= 0.4;
#endif
  diffuseColor.rgb = mix(diffuseColor.rgb, blood, smoothstep(0.0, 0.5, b) * 0.96);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.002, 0.004), gash * uJaw);
  vWet = max(vWet, max(b, gash * uJaw));
}`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.36 + 0.3 * cvNoise(vRest * 230.0), vWet);`
          );
      };
      c.customProgramCacheKey = () => `beatenFace:${src.customProgramCacheKey?.() ?? ''}`;
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(patch) : patch(m.material);
  });
  return {
    update(beat: number, stain = 0, jaw = 0) {
      uni.uJaw.value = jaw;
      uni.uBeat.value = beat;
      uni.uStain.value = chest ? stain : 0;
      if (chest && stain > 0) {
        const f = chest();
        uni.uChestC.value.copy(f.c);
        uni.uChestU.value.copy(f.up);
        const fw = f.fw.clone().addScaledVector(f.up, -f.fw.dot(f.up)).normalize();
        uni.uChestF.value.copy(fw);
        uni.uChestR.value.crossVectors(fw, f.up).normalize();
      }
      if (beat <= 0) return;
      const h = head();
      uni.uCaveC.value.copy(h.c);
      uni.uCaveU.value.copy(h.up);
      const f = h.fw.clone().addScaledVector(h.up, -h.fw.dot(h.up)).normalize();
      uni.uCaveF.value.copy(f);
      uni.uCaveR.value.crossVectors(f, h.up).normalize();
    }
  };
}
