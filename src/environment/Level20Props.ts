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
  /** How far each sleeve is rolled: 0 down at the wrist .. 1 up at the elbow. */
  set(l: number, r: number): void;
}

/**
 * Let a rig's shirt sleeves roll up: the shirt over the forearm stops being
 * drawn below the roll (his own skin is modelled under it), and a turned-back
 * cuff of shirt rides the forearm at the roll's edge.
 */
export function rollableSleeves(rig: RaviRig): Sleeves {
  const shirtMesh = rig.meshes.find((m) => (m.material as THREE.Material).name === 'G_Shirt');
  const uni = {
    uElL: { value: new THREE.Vector3() },
    uDirL: { value: new THREE.Vector3() },
    uElR: { value: new THREE.Vector3() },
    uDirR: { value: new THREE.Vector3() },
    uLenL: { value: 0.25 },
    uLenR: { value: 0.25 },
    uCutL: { value: 2 },
    uCutR: { value: 2 }
  };
  const fore: Record<'l' | 'r', { el: THREE.Vector3; dir: THREE.Vector3; len: number; rad: number[] }> = { l: null!, r: null! };
  for (const sd of ['l', 'r'] as const) {
    const el = RaviVisual.restBone(`lowerarm_${sd}`).modelP.clone();
    const wr = RaviVisual.restBone(`hand_${sd}`).modelP.clone();
    const dir = wr.clone().sub(el);
    const len = dir.length();
    dir.normalize();
    fore[sd] = { el, dir, len, rad: [] };
    const U = sd === 'l' ? uni.uElL : uni.uElR;
    U.value.copy(el);
    (sd === 'l' ? uni.uDirL : uni.uDirR).value.copy(dir);
    (sd === 'l' ? uni.uLenL : uni.uLenR).value = len;
  }
  let cuffMat: THREE.MeshStandardMaterial | null = null;
  let shirtMat: THREE.MeshStandardMaterial | null = null;
  let tubeMat: THREE.MeshStandardMaterial | null = null;
  if (shirtMesh) {
    const src = shirtMesh.material as THREE.MeshStandardMaterial;
    // How thick the forearm is down its length, from his skin
    const skin = rig.meshes.find((mm) => (mm.material as THREE.Material).name === 'SkinGame') ?? shirtMesh;
    const pos = skin.geometry.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (const sd of ['l', 'r'] as const) {
      const f = fore[sd];
      const sum = new Array(10).fill(0);
      const cnt = new Array(10).fill(0);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).sub(f.el);
        const u = v.dot(f.dir) / f.len;
        if (u < 0 || u >= 1) continue;
        const r = v.addScaledVector(f.dir, -u * f.len).length();
        if (r > 0.07) continue;
        const b = Math.floor(u * 10);
        sum[b] += r;
        cnt[b]++;
      }
      f.rad = sum.map((s, i) => (cnt[i] ? s / cnt[i] : 0.035));
    }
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
uniform float uLenL, uLenR, uCutL, uCutR;
float sleeveCut(vec3 p, vec3 el, vec3 d, float len, float cut) {
  vec3 q = p - el;
  float u = dot(q, d) / len;
  float r = length(q - d * u * len);
  return (u > cut && u < 1.4 && r < 0.11) ? 1.0 : 0.0;
}`
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
if (sleeveCut(vRestP, uElL, uDirL, uLenL, uCutL) + sleeveCut(vRestP, uElR, uDirR, uLenR, uCutR) > 0.5) discard;`
        );
    };
    m.customProgramCacheKey = () => 'rollableSleeves';
    shirtMesh.material = m;
    shirtMat = m;
    cuffMat = new THREE.MeshStandardMaterial({ color: src.color.clone().multiplyScalar(0.92), roughness: 0.9, side: THREE.DoubleSide });
    tubeMat = new THREE.MeshStandardMaterial({ color: src.color.clone(), roughness: src.roughness, side: THREE.DoubleSide });
  }
  // The cuffs: a fat roll of shirt round each forearm, on the forearm bone
  const cuffs: Record<'l' | 'r', THREE.Group | null> = { l: null, r: null };
  if (cuffMat) {
    for (const sd of ['l', 'r'] as const) {
      const bone = rig.bones.get(`lowerarm_${sd}`);
      if (!bone) continue;
      const g = new THREE.Group();
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 1, 18, 1, true), cuffMat);
      band.scale.set(1, 0.058, 1);
      const lipA = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.13, 6, 18), cuffMat);
      lipA.rotation.x = Math.PI / 2;
      lipA.position.y = 0.029;
      lipA.scale.z = 0.09;
      const lipB = lipA.clone();
      lipB.position.y = -0.029;
      g.add(band, lipA, lipB);
      g.visible = false;
      bone.add(g);
      cuffs[sd] = g;
    }
  }
  // The rest of each sleeve, elbow to wrist: his own shirt stops just under the elbow, so
  // down to the cuff it's this, a tube round the forearm bone, cut back as it's rolled up
  const RINGS = 6;
  const SEG = 18;
  const tubes: Record<'l' | 'r', { mesh: THREE.Mesh; to: number } | null> = { l: null, r: null };
  if (tubeMat) {
    for (const sd of ['l', 'r'] as const) {
      const bone = rig.bones.get(`lowerarm_${sd}`);
      if (!bone) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RINGS * SEG * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(RINGS * SEG * 3), 3));
      const idx: number[] = [];
      for (let r = 0; r < RINGS - 1; r++) {
        for (let j = 0; j < SEG; j++) {
          const a = r * SEG + j;
          const b = r * SEG + ((j + 1) % SEG);
          idx.push(a, a + SEG, b, b, a + SEG, b + SEG);
        }
      }
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, tubeMat);
      mesh.frustumCulled = false;
      bone.add(mesh);
      tubes[sd] = { mesh, to: -1 };
    }
  }
  const shapeTube = (sd: 'l' | 'r', to: number): void => {
    const t = tubes[sd];
    if (!t) return;
    t.mesh.visible = to > 0.26;
    if (!t.mesh.visible || Math.abs(t.to - to) < 1e-4) return;
    t.to = to;
    const f = fore[sd];
    const rest = RaviVisual.restBone(`lowerarm_${sd}`);
    const inv = rest.modelQ.clone().invert();
    const dl = f.dir.clone().applyQuaternion(inv);
    const a = new THREE.Vector3(1, 0, 0);
    if (Math.abs(a.dot(dl)) > 0.9) a.set(0, 0, 1);
    const e1 = a.addScaledVector(dl, -a.dot(dl)).normalize();
    const e2 = new THREE.Vector3().crossVectors(dl, e1);
    const pos = t.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const nrm = t.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    const from = 0.2;
    for (let r = 0; r < RINGS; r++) {
      const u = from + ((to - from) * r) / (RINGS - 1);
      const bin = Math.max(0, Math.min(9, Math.floor(u * 10)));
      // Loose on him, a little fuller at the cuff
      const rad = f.rad[bin] + 0.014 + (r === RINGS - 1 && to > 0.85 ? 0.004 : 0);
      for (let j = 0; j < SEG; j++) {
        const th = (j / SEG) * Math.PI * 2;
        const n = e1.clone().multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th));
        const p = dl.clone().multiplyScalar(u * f.len).addScaledVector(n, rad);
        pos.setXYZ(r * SEG + j, p.x, p.y, p.z);
        nrm.setXYZ(r * SEG + j, n.x, n.y, n.z);
      }
    }
    pos.needsUpdate = true;
    nrm.needsUpdate = true;
  };
  const place = (sd: 'l' | 'r', k: number): void => {
    const c = cuffs[sd];
    const cut = k <= 0.001 ? 2 : THREE.MathUtils.lerp(1.0, 0.16, k);
    (sd === 'l' ? uni.uCutL : uni.uCutR).value = cut;
    // (the same cloth as the shirt, wet or not, as it is now)
    if (shirtMat && tubeMat && cuffMat) {
      tubeMat.color.copy(shirtMat.color);
      tubeMat.roughness = shirtMat.roughness;
      cuffMat.color.copy(shirtMat.color).multiplyScalar(0.92);
    }
    // Down to his wrist till it's rolled; then only as far as the roll
    shapeTube(sd, Math.min(cut, 0.92));
    if (!c) return;
    c.visible = k > 0.02;
    if (!c.visible) return;
    const f = fore[sd];
    const rest = RaviVisual.restBone(`lowerarm_${sd}`);
    // The forearm's line in the bone's own frame
    const inv = rest.modelQ.clone().invert();
    const dl = f.dir.clone().applyQuaternion(inv);
    const u = Math.min(cut, 0.92);
    c.position.copy(dl).multiplyScalar(u * f.len - 0.01);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dl);
    const bin = Math.max(0, Math.min(9, Math.floor(u * 10)));
    const r = f.rad[bin] + 0.011 + k * 0.003;
    c.scale.set(r, 1, r);
  };
  return {
    set(l: number, r: number) {
      place('l', l);
      place('r', r);
    }
  };
}

// ------------------------------------------------------------------ the head

/**
 * A run of blood down a face, from `a`, `len` long and about `w` either side: it wanders, thickens
 * and thins, and ends in the bead it's running from.
 */
const BLOOD_RUN = /* glsl */ `
float bloodRun(vec2 p, vec2 a, float len, float w, float s) {
  float d = a.y - p.y;
  if (d < -0.004 || len < 0.002) return 0.0;
  float t = d / len;
  float x = a.x + (cvNoise(vec3(p.y * 55.0, s, 1.0)) - 0.5) * 0.013 * smoothstep(0.0, 0.025, d);
  float b = (t - 0.93) / 0.07;
  float ww = w * (mix(1.2, 0.62, smoothstep(0.0, 0.6, t)) + 0.6 * exp(-b * b)) * (0.7 + 0.6 * cvNoise(vec3(p.y * 170.0, s, 4.0)));
  return (1.0 - smoothstep(ww * 0.45, ww, abs(p.x - x))) * smoothstep(-0.004, 0.0, d) * (1.0 - smoothstep(0.96, 1.04, t));
}`;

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
if (uStain > 0.0) {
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
varying vec3 vCave;
varying vec3 vChest;
varying vec3 vRest;
float vWet = 0.0;
${CAVE_NOISE}
${BLOOD_RUN}`)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
// Beaten: bruised round the eyes and down one cheek and his jaw, blood from his nose,
// a split brow and the corner of his mouth (head frame: y up, z out of his face)
if (uBeat > 0.0 && vCave.z > 0.02) {
  vec3 f = vCave;
  float front = smoothstep(0.03, 0.075, f.z) * (1.0 - smoothstep(0.16, 0.2, length(f)));
  float n = cvNoise(f * 140.0);
  float b1 = (1.0 - smoothstep(0.012, 0.032, length(f.xy - vec2(0.034, 0.016)))) * smoothstep(0.12, 0.32, uBeat);
  float b2 = (1.0 - smoothstep(0.012, 0.03, length(f.xy - vec2(-0.034, 0.016)))) * smoothstep(0.5, 0.7, uBeat);
  float b3 = (1.0 - smoothstep(0.01, 0.036, length((f.xy - vec2(-0.05, -0.034)) * vec2(1.0, 1.3)))) * smoothstep(0.3, 0.5, uBeat);
  float b4 = (1.0 - smoothstep(0.008, 0.03, length((f.xy - vec2(0.045, -0.07)) * vec2(1.2, 1.0)))) * smoothstep(0.7, 0.9, uBeat);
  float bruise = clamp(max(max(b1, b2), max(b3, b4)) * (0.7 + 0.4 * n), 0.0, 1.0) * front;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.36, 0.13, 0.24), vec3(0.16, 0.05, 0.11), n), bruise * 0.78);
  // (from both nostrils, one worse than the other, over his lips and down his chin; caught and smeared round his mouth)
  float far = smoothstep(0.35, 0.7, uBeat);
  float nose = max(bloodRun(f.xy, vec2(0.0055, -0.043), 0.034 + 0.035 * far, 0.0048, 3.0), bloodRun(f.xy, vec2(-0.0055, -0.043), 0.02 + 0.03 * far, 0.0036, 11.0));
  nose = max(nose, bloodRun(f.xy, vec2(0.012, -0.05), 0.02 + 0.03 * far, 0.0028, 23.0));
  float smear = 1.0 - length((f.xy - vec2(0.003, -0.05)) * vec2(52.0, 95.0));
  nose = max(nose, smoothstep(0.42, 0.62, smear * 0.7 + cvNoise(f * 230.0) * 0.45) * 0.75);
  nose *= smoothstep(0.22, 0.38, uBeat);
  float brow = 1.0 - smoothstep(0.004, 0.009, length(f.xy - vec2(0.032, 0.05)) + 0.004 * (n - 0.5));
  brow = max(brow, bloodRun(f.xy, vec2(0.036, 0.05), 0.13 * smoothstep(0.55, 0.95, uBeat), 0.004, 37.0)) * smoothstep(0.55, 0.7, uBeat);
  float lip = bloodRun(f.xy, vec2(-0.02, -0.066), 0.06 * smoothstep(0.45, 0.85, uBeat), 0.0036, 51.0) * smoothstep(0.45, 0.6, uBeat);
  float bl = clamp(max(nose, max(brow, lip)), 0.0, 1.0) * front;
  // Thick and dark down the middle of a run, thinner and redder at its edges
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.34, 0.016, 0.012), vec3(0.15, 0.004, 0.005), smoothstep(0.35, 1.0, bl) * (0.55 + 0.45 * n)), smoothstep(0.0, 0.45, bl) * 0.95);
  vWet = bl;
}
// What's run off his chin: down the front of him from under his collar, soaked into the
// shirt and the suit, more of it the longer it goes on (chest frame: origin the base of his
// neck, y up his spine, z out of his chest)
if (uStain > 0.0 && vChest.z > 0.02 && vChest.z < 0.24 && vChest.y < -0.02 && vChest.y > -0.62) {
  vec3 c = vChest;
  float n = cvNoise(c * 90.0);
  float top = -0.04;
  // a soak under the chin, spreading
  float soak = 1.0 - smoothstep(0.0, 0.03 + 0.05 * uStain, length((c.xy - vec2(0.008, -0.075)) * vec2(1.0, 0.75)) - 0.02 * n);
  // runs straight down from it, each its own length
  float col = cvNoise(vec3(c.x * 46.0, 0.5, 2.0));
  float lane = smoothstep(0.52, 0.66, cvNoise(vec3(c.x * 85.0, 1.0, 7.0)));
  float len = (0.08 + 0.4 * col) * uStain;
  float runs = lane * (1.0 - smoothstep(len * 0.85, len, top - c.y)) * (1.0 - smoothstep(0.07, 0.11 + 0.04 * uStain, abs(c.x - 0.01)));
  // and spots where drops landed
  float spots = smoothstep(0.8 - 0.06 * uStain, 0.84 - 0.06 * uStain, cvNoise(c * 75.0)) * (1.0 - smoothstep(0.07, 0.13, abs(c.x))) * step(-0.36, c.y) * smoothstep(0.2, 0.45, uStain);
  float st = clamp(max(max(soak * smoothstep(0.0, 0.25, uStain), runs), spots), 0.0, 1.0) * (1.0 - smoothstep(0.17, 0.24, c.z));
  // (from under his chin down; soaked or not, nothing pink between)
  st = smoothstep(0.22, 0.6, st) * smoothstep(-0.03, -0.055, c.y);
  vWet = max(vWet, st);
  vec3 blood = mix(vec3(0.42, 0.03, 0.03), vec3(0.22, 0.01, 0.01), n);
  diffuseColor.rgb = mix(diffuseColor.rgb, blood, st * 0.9);
}
// Where the bat caught him, and what came out of his mouth (his face's own rest frame: his left −X, the
// mouth at y 1.544, z out behind him)
if (uJaw > 0.0 && vRest.y > 1.46 && vRest.y < 1.64 && vRest.z < 0.02) {
  vec3 r = vRest;
  vec2 m = vec2(r.x, r.y - 1.544);
  float front = 1.0 - smoothstep(-0.05, -0.028, r.z);
  float side = 1.0 - smoothstep(-0.012, 0.012, r.z);
  float n = cvNoise(r * 160.0);
  float n2 = cvNoise(r * 420.0 + 9.0);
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
  float line = abs(r.y - 1.549 - gx * 0.42 - 0.0035 * (cvNoise(vec3(gx * 260.0, 3.0, 1.0)) - 0.5) * 2.0);
  float open = 0.0042 * (1.0 - smoothstep(0.004, 0.021, abs(gx))) * (0.7 + 0.6 * n);
  float gash = left * (1.0 - smoothstep(open * 0.6, open + 0.0009, line)) * step(0.0004, open);
  float lipG = left * (1.0 - smoothstep(open + 0.0006, open + 0.0042, line)) * step(0.0004, open);
  // From his mouth: over both lips, down his chin in sheets and strings, flung across his far cheek
  float pour = 0.0;
  if (front > 0.0) {
    float wide = 0.021 + 0.012 * cvNoise(vec3(r.y * 90.0, 2.0, 5.0));
    float sheet = (1.0 - smoothstep(wide * 0.75, wide, abs(m.x - 0.003))) * smoothstep(0.0135, 0.008, m.y);
    float gone = 0.02 + 0.075 * uJaw;
    float ends = smoothstep(-gone, -gone + 0.02 + 0.03 * cvNoise(vec3(r.x * 150.0, 1.0, 8.0)), m.y);
    pour = sheet * ends * smoothstep(0.26, 0.48, cvNoise(vec3(r.x * 120.0, r.y * 38.0, 4.0)) + 0.3 * smoothstep(-0.03, 0.0, m.y));
    pour = max(pour, bloodRun(m, vec2(-0.02, 0.002), 0.085 * uJaw, 0.0048, 61.0));
    pour = max(pour, bloodRun(m, vec2(0.021, 0.0), 0.075 * uJaw, 0.0044, 73.0));
    pour = max(pour, bloodRun(m, vec2(0.012, -0.012), 0.085 * uJaw, 0.004, 89.0));
    pour *= front * smoothstep(1.468, 1.49, r.y);
  }
  float flung = smoothstep(-0.01, 0.03, r.x) * side * smoothstep(0.7, 0.76, cvNoise(r * 210.0 + 6.0) * 0.7 + cvNoise(r * 70.0) * 0.3) * smoothstep(1.6, 1.575, r.y) * smoothstep(1.485, 1.5, r.y);
  float run = left * side * bloodRun(vec2(r.z, r.y - 1.6), vec2(-0.036, -0.05), 0.07 * uJaw, 0.0042, 97.0);
  float b = clamp(max(max(pour, flung), max(run, lipG * 0.85)), 0.0, 1.0) * smoothstep(0.0, 0.3, uJaw);
  // (thin where it's run over him, near black where it lies thick)
  float thick = smoothstep(0.3, 0.75, cvNoise(vec3(r.x * 75.0, r.y * 45.0, 3.0)) * 0.7 + n2 * 0.3);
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

// ------------------------------------------------------------------ blood in the sand

function poolTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const c = S / 2;
  // A wet, dark middle, and round it blood soaked into sand: browner, patchier, fading out
  const blob = (r: number, fill: string, n: number, wob: number): void => {
    g.fillStyle = fill;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (1 + wob * (Math.sin(a * 3 + 1) * 0.5 + Math.sin(a * 5 + 2) * 0.3 + Math.sin(a * 9) * 0.2));
      const x = c + Math.cos(a) * rr;
      const y = c + Math.sin(a) * rr * 0.85;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.fill();
  };
  g.filter = 'blur(6px)';
  blob(118, 'rgba(110,40,25,0.45)', 64, 0.12);
  g.filter = 'blur(3px)';
  blob(98, 'rgba(105,12,8,0.8)', 64, 0.14);
  g.filter = 'none';
  blob(80, 'rgba(70,4,4,0.97)', 64, 0.12);
  // Sand stuck in it, and a shine where it's still pooled
  for (let i = 0; i < 400; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 110;
    g.fillStyle = `rgba(${150 + Math.random() * 60},${100 + Math.random() * 40},70,${Math.random() * 0.35})`;
    g.fillRect(c + Math.cos(a) * r, c + Math.sin(a) * r * 0.85, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface BloodPool {
  mesh: THREE.Mesh;
  /** Lay it at a spot, following the sand. */
  at(x: number, z: number, ground: (x: number, z: number) => number): void;
  /** 0..1, how far it has spread. */
  grow(k: number): void;
}

/** A pool of blood soaking into the sand, laid on the sand's own shape. */
export function bloodPool(size = 2.4): BloodPool {
  const geo = new THREE.PlaneGeometry(size, size, 12, 12);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: poolTexture(), transparent: true, depthWrite: false, roughness: 0.25, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.visible = false;
  const base = (geo.attributes.position as THREE.BufferAttribute).array.slice();
  let ground: ((x: number, z: number) => number) | null = null;
  const fit = (): void => {
    if (!ground) return;
    const p = geo.attributes.position as THREE.BufferAttribute;
    const s = mesh.scale.x || 1;
    const cs = Math.cos(mesh.rotation.y);
    const sn = Math.sin(mesh.rotation.y);
    for (let i = 0; i < p.count; i++) {
      const bx = base[i * 3] * s;
      const bz = base[i * 3 + 2] * s;
      const x = bx * cs + bz * sn + mesh.position.x;
      const z = -bx * sn + bz * cs + mesh.position.z;
      p.setY(i, (ground(x, z) - mesh.position.y + 0.012) / s);
    }
    p.needsUpdate = true;
    geo.computeBoundingSphere();
  };
  return {
    mesh,
    at(x, z, g) {
      ground = g;
      mesh.position.set(x, g(x, z), z);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      fit();
    },
    grow(k) {
      const s = Math.max(0.02, k);
      mesh.visible = k > 0.001;
      if (Math.abs(mesh.scale.x - s) < 0.01) return;
      mesh.scale.setScalar(s);
      fit();
    }
  };
}
