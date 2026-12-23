import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import { ribsGeometry, wholeGeometry } from './Bones';
import type { Slobber } from './Slobber';

/**
 * A man with a tankful of acid over him.
 *
 * It's on him first: a skin of it, running down him, clinging in his folds.
 * Then his clothes go: holes open in the white coat with brown burnt edges
 * that fizz, run together, and leave rags; the shirt and the trousers under
 * it scorch through to what's under them. Then him: skin blisters and goes,
 * raw and wet, sagging the way it's hanging, till there's bone in it — his
 * skull through his face, his ribs through his chest.
 *
 * All of it's in his own materials (copies, so nobody else's go with him),
 * worked out per pixel from where each bit of him is on the model at rest,
 * so it stays put on him however he's thrashing. `wet` is how much acid's on
 * him and `eat` how far it's got, 0..1 each.
 */

const NOISE = /* glsl */ `
  float mh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float mn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(mh(i), mh(i + vec3(1,0,0)), f.x), mix(mh(i + vec3(0,1,0)), mh(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(mh(i + vec3(0,0,1)), mh(i + vec3(1,0,1)), f.x), mix(mh(i + vec3(0,1,1)), mh(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float mf(vec3 p) { return 0.55 * mn(p) + 0.29 * mn(p * 2.13 + 7.1) + 0.16 * mn(p * 4.4 + 3.7); }
  // Foam: round bubbles packed together, each one swelling and going in its own time. 0 between them .. 1 on top of one
  float mFoam(vec3 p, float t) {
    vec3 i = floor(p), f = fract(p);
    float best = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(float(x), float(y), float(z));
      float h = mh(i + o);
      vec3 c = o + 0.5 + 0.42 * (vec3(h, fract(h * 57.3), fract(h * 113.7)) * 2.0 - 1.0) - f;
      float r = 0.62 * fract(h * 7.7 + t * (0.5 + h));
      best = max(best, r * (1.0 - smoothstep(r * 0.55, r + 0.001, length(c))) / 0.62);
    }
    return best;
  }
  // How soon the acid's through at a point: 0 at once .. 1 last of all
  float mSoon(vec3 r) { return clamp((mf(r * 13.0 + uSeed) - 0.24) / 0.5, 0.0, 1.0); }`;

const enum Kind {
  Coat,
  Shirt,
  Trousers,
  Skin,
  Hand,
  Hair,
  Other
}

/** [how far ahead of the rest it goes, how much of it goes in the end] */
const RATE: Record<Kind, [number, number]> = {
  [Kind.Coat]: [0.34, 1.62],
  [Kind.Shirt]: [0.02, 1.5],
  [Kind.Trousers]: [-0.06, 0.95],
  [Kind.Skin]: [0.1, 1.45],
  [Kind.Hand]: [0.1, 1.4],
  [Kind.Hair]: [0.35, 1.9],
  [Kind.Other]: [-0.2, 0.9]
};

type Uni = Record<'uEat' | 'uWet' | 'uT' | 'uSeed', { value: number }>;

/** A copy of `m`, that the acid eats. */
function eaten(m: THREE.MeshStandardMaterial, kind: Kind, uni: Uni): THREE.MeshStandardMaterial {
  const c = m.clone();
  const [early, much] = RATE[kind];
  const was = m.onBeforeCompile;
  c.onBeforeCompile = (s, r): void => {
    Object.assign(s.uniforms, uni);
    const head = `uniform float uEat, uWet, uT, uSeed; varying vec3 vRest;\n${NOISE}
      float mGone(vec3 r) {
        float k = uEat * ${(much + 0.0001).toFixed(4)} + ${early.toFixed(4)} * smoothstep(0.0, 0.12, uEat) - 0.06;
        ${kind === Kind.Trousers ? '// (whatever else goes, he keeps his underwear)\n        k -= 1.6 * smoothstep(0.735, 0.79, r.y);' : ''}
        ${kind === Kind.Shirt ? 'k -= 0.5 * (1.0 - smoothstep(1.0, 1.1, r.y));' : ''}
        return k - mSoon(r);
      }`;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${head}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRest = position;
        if (uEat > 0.0) {
          float mg = mGone(position);
          ${kind === Kind.Coat || kind === Kind.Hair ? '' : `// Sunk in, where it's gone; lumped up with blisters where it's going
          transformed -= objectNormal * (0.0085 * smoothstep(0.0, 0.7, mg) - 0.0045 * smoothstep(-0.16, -0.02, mg) * (1.0 - smoothstep(-0.02, 0.1, mg)) * mn(position * 90.0 + vec3(0.0, uT * 1.6, 0.0)));`}
        }`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        // What's loose of him hangs down, whichever way up he is
        if (uEat > 0.25) {
          float hang = smoothstep(0.25, 1.0, uEat) * ${kind === Kind.Skin ? '0.021' : kind === Kind.Coat ? '0.03' : '0.011'} * pow(mn(position * 21.0 + 4.0), 2.0);
          mvPosition.xyz += (viewMatrix * vec4(0.0, -hang, 0.0, 0.0)).xyz;
          gl_Position = projectionMatrix * mvPosition;
        }`
      );
    const cloth = kind === Kind.Coat || kind === Kind.Hair;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${head}\nfloat mG = -1.0, mFizz = 0.0, mRaw = 0.0, mBone = 0.0;
      float mLie(vec3 r) { return 0.55 * mn(r * vec3(130.0, 24.0, 130.0) + 3.0) + 0.45 * mn(r * 62.0 + 11.0); }`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (uWet > 0.0 || uEat > 0.0) {
          // Soaked: dark, and green with it
          float soak = smoothstep(0.0, 0.5, uWet * 1.4 - mn(vRest * 9.0 + uSeed) * 0.5);
          diffuseColor.rgb *= mix(vec3(1.0), ${cloth ? 'vec3(0.62, 0.86, 0.56)' : 'vec3(0.7, 0.9, 0.62)'}, soak);
        }
        if (uEat > 0.0) {
          mG = mGone(vRest) + (mn(vRest * 110.0) - 0.5) * 0.07;
          // Coming up to it: yellowed, then brown, then black
          float scorch = smoothstep(-0.34, -0.03, mG);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.42, 0.16), smoothstep(0.0, 0.5, scorch));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.028, 0.017, 0.01), smoothstep(0.45, 1.0, scorch) * ${cloth ? '0.96' : '0.85'});
          mFizz = smoothstep(-0.075, -0.01, mG) * (1.0 - smoothstep(0.02, ${cloth ? '0.05' : '0.16'}, mG));
          ${
            cloth
              ? 'if (mG > 0.0) discard;'
              : `// Through: raw, stranded, wet; yellow where there was fat; burnt in patches; and then what's under it
          mRaw = smoothstep(0.0, 0.05, mG);
          float str = mf(vRest * vec3(120.0, 17.0, 120.0) + 3.0);
          float pits = mf(vRest * 58.0 + 11.0);
          vec3 meat = mix(vec3(0.09, 0.006, 0.007), vec3(0.32, 0.036, 0.028), str);
          meat = mix(meat, vec3(0.52, 0.31, 0.12), smoothstep(0.6, 0.75, pits) * (1.0 - smoothstep(0.12, 0.45, mG)) * 0.75);
          meat = mix(meat, vec3(0.025, 0.013, 0.01), smoothstep(0.52, 0.72, mf(vRest * 24.0 + 31.0)) * 0.85);
          ${
            kind === Kind.Skin
              ? `// (his neck stays on him: up under the back of his skull)
        float nape = mix(1.498, 1.542, smoothstep(-0.045, -0.02, vRest.z));
        if (mG > 0.44 + 2.0 * (1.0 - smoothstep(nape, nape + 0.017, vRest.y))) discard;`
              : kind === Kind.Shirt
                ? `if (mG > 0.5 + 2.0 * (1.0 - smoothstep(1.1, 1.2, vRest.y)) + 2.0 * smoothstep(0.11, 0.17, abs(vRest.x))) discard;`
                : `// (a long bone down the middle of it)
          mBone = smoothstep(0.42, 0.62, mG) * smoothstep(0.4, 0.55, mn(vRest * vec3(34.0, 11.0, 34.0) + 5.0));
          meat = mix(meat, vec3(0.6, 0.52, 0.36) * (0.7 + 0.4 * pits), mBone);`
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, meat, mRaw);`
          }
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.16, clamp(uWet * 0.8, 0.0, 0.8));
        roughnessFactor = mix(roughnessFactor, 0.33 + 0.25 * mBone, mRaw);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (mRaw > 0.0) {
          // Its lie, out of its own height (slope taken on him, not between pixels, which comes out in blocks)
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
          float near = 1.0 - smoothstep(1.2, 5.0, length(vViewPosition));
          float h0 = mLie(vRest);
          vec3 sl = (vec3(mLie(vRest + vec3(0.0016, 0.0, 0.0)), mLie(vRest + vec3(0.0, 0.0016, 0.0)), mLie(vRest + vec3(0.0, 0.0, 0.0016))) - h0) / 0.0016;
          float amp = 0.0042 * mRaw * near;
          float hx = dot(sl, dFdx(vRest)) * amp, hy = dot(sl, dFdy(vRest)) * amp;
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1);
          vec3 gr = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - gr);
        }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (mFizz > 0.0) {
          // The edge of it, working: a scum of pale froth on it, bubbles in bubbles
          float live = clamp(uWet * 1.6 - 0.1, 0.0, 1.0);
          float patchy = smoothstep(0.3, 0.62, mn(vRest * 31.0 + vec3(0.0, uT * 0.5, 9.0)));
          // (too far off to see one from the next: the colour of the lot of them)
          float fine = length(fwidth(vRest));
          float b = max(mix(mFoam(vRest * 190.0, uT * 1.1), 0.42, smoothstep(0.0012, 0.0032, fine)), 0.75 * mix(mFoam(vRest * 390.0 + 5.0, uT * 1.7), 0.42, smoothstep(0.0006, 0.0016, fine)));
          float k = mFizz * live * patchy * smoothstep(0.03, 0.45, b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.43, 0.21) * (0.35 + 0.65 * b), k * mix(0.85, 0.6, smoothstep(0.0012, 0.0032, fine)));
          totalEmissiveRadiance += vec3(0.16, 0.3, 0.07) * k * b * 0.45;
        }`
      );
    // (its own after: some of them put something of theirs in a chunk's place)
    was?.call(c, s, r);
  };
  c.customProgramCacheKey = (): string => `melt:${kind}:${m.customProgramCacheKey?.() ?? ''}`;
  return c;
}

/** The acid itself, on him: his own shape let out a few millimetres, running. */
function film(uni: Uni, out: number, kind: Kind): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: /* glsl */ `
      #include <common>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      uniform float uEat, uWet, uT, uSeed;
      varying vec3 vN; varying vec3 vE; varying vec3 vRest; varying vec3 vW;
      ${NOISE}
      void main() {
        #include <beginnormal_vertex>
        #include <morphnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <morphtarget_vertex>
        vRest = position;
        // (thick and thin, and beads of it going down him)
        float lump = mn(position * 26.0 + vec3(0.0, uT * 1.7, 0.0));
        transformed += objectNormal * (${out.toFixed(4)} + 0.006 * lump * lump * uWet - 0.0095 * smoothstep(0.1, 0.6, uEat));
        #include <skinning_vertex>
        vec4 w = modelMatrix * vec4(transformed, 1.0);
        w.y -= 0.012 * lump * uWet;
        vW = w.xyz;
        vec4 mv = viewMatrix * w;
        vN = normalize(normalMatrix * objectNormal); vE = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uEat, uWet, uT, uSeed;
      varying vec3 vN; varying vec3 vE; varying vec3 vRest; varying vec3 vW;
      ${NOISE}
      void main() {
        // (nothing to be on, where there's nothing left of him)
        float gone = uEat * ${(RATE[kind][1] + 0.0001).toFixed(4)} + ${(RATE[kind][0] + 0.0001).toFixed(4)} * smoothstep(0.0, 0.12, uEat) - 0.06 - mSoon(vRest);
        if (uEat > 0.0 && gone > ${kind === Kind.Coat ? '-0.03' : '0.3'}) discard;
        // Runs of it, coming down; the sheet they're in breaks up as it drains
        float run = mn(vec3(vW.x * 34.0, vW.y * 5.0 + uT * 1.9, vW.z * 34.0));
        float sheet = mf(vec3(vW.x * 11.0, vW.y * 4.0 + uT * 0.7, vW.z * 11.0) + uSeed);
        float on = uWet * 1.25 - 0.62 * sheet - 0.2 * run;
        float a = smoothstep(0.0, 0.16, on);
        if (a < 0.01) discard;
        vec3 e = normalize(vE);
        vec3 n = normalize(vN);
        float d1 = mn(vRest * 46.0 + vec3(0.0, uT * 2.2, 0.0)) - 0.5;
        float d2 = mn(vRest * 46.0 + vec3(9.0, uT * 2.2, 5.0)) - 0.5;
        n = normalize(n + vec3(d1, d2, 0.0) * 0.8);
        if (dot(n, e) < 0.0) n = -n;
        float ne = clamp(dot(n, e), 0.0, 1.0);
        float f = pow(1.0 - ne, 2.4);
        vec3 r = reflect(-e, n);
        float s1 = pow(clamp(dot(r, normalize(vec3(-0.35, 0.8, 0.5))), 0.0, 1.0), 60.0);
        float s2 = pow(clamp(dot(r, normalize(vec3(0.75, 0.45, 0.3))), 0.0, 1.0), 26.0) * 0.4;
        // Bubbles coming up through it, here and there
        float froth = 0.0;
        float where = smoothstep(0.5, 0.75, mn(vRest * 27.0 + vec3(3.0, uT * 0.6, 0.0))) * smoothstep(0.0, 0.2, uEat);
        if (where > 0.01) froth = where * mix(mFoam(vRest * 210.0, uT * 1.2), 0.35, smoothstep(0.0011, 0.003, length(fwidth(vRest))));
        vec3 col = mix(vec3(0.02, 0.2, 0.035), vec3(0.16, 0.85, 0.2), 0.3 + 0.7 * f + 0.25 * run);
        col += vec3(0.9, 1.0, 0.85) * (s1 * 1.3 + s2) + vec3(0.42, 0.6, 0.3) * froth * 0.4;
        float thick = mix(0.13, 0.6, f) + 0.12 * run + froth * 0.3 + s1 + s2;
        gl_FragColor = vec4(col, clamp(a * thick, 0.0, 0.95));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false
  });
}

const BUBBLES = 130;
const PUFFS = 46;

interface Bubble {
  mesh: number;
  v: number;
  t: number;
  T: number;
  r: number;
}
interface Puff {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  T: number;
  s: number;
}

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _i = new THREE.Quaternion();
const _s = new THREE.Vector3();

let puffTex: THREE.Texture | null = null;
function smokeTexture(): THREE.Texture {
  if (puffTex) return puffTex;
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * 6.28;
    const d = Math.random() ** 0.7 * N * 0.27;
    const r = N * (0.08 + 0.17 * Math.random());
    const x = N / 2 + Math.cos(a) * d;
    const y = N / 2 + Math.sin(a) * d;
    const k = g.createRadialGradient(x, y, 0, x, y, r);
    k.addColorStop(0, 'rgba(255,255,255,0.13)');
    k.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = k;
    g.fillRect(0, 0, N, N);
  }
  return (puffTex = new THREE.CanvasTexture(c));
}

export class AcidMelt {
  /** What goes in the scene: bubbles and smoke. (The rest's on him.) */
  readonly group = new THREE.Group();
  wet = 0;
  eat = 0;
  private uni: Uni = { uEat: { value: 0 }, uWet: { value: 0 }, uT: { value: 0 }, uSeed: { value: 0 } };
  private mine: THREE.Material[] = [];
  private films: THREE.SkinnedMesh[] = [];
  private skins: THREE.SkinnedMesh[] = [];
  private bones: THREE.Object3D[] = [];
  private jaw = new THREE.Group();
  private bits: THREE.Object3D[] = [];
  private lids: THREE.Object3D[] = [];
  private gore: THREE.Object3D | null = null;
  private bubble: Bubble[] = [];
  private balls: THREE.InstancedMesh;
  private puff: Puff[] = [];
  private smoke: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private smokeA: THREE.InstancedBufferAttribute;
  private smokeB: THREE.InstancedBufferAttribute;
  private drip = 0;
  private emit = 0;
  /** Nothing left to do to him: nothing's moving. */
  private still = false;

  /** Once he's dressed, and his face is as it'll be (mashable). */
  constructor(private e: Enemy, seed: number, private slobber: Slobber | null = null) {
    this.uni.uSeed.value = seed * 7.31;
    const model = e.model;
    model?.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      const mats = ([] as THREE.Material[]).concat(m.material);
      const name = mats[0]?.name ?? '';
      if (name === 'HM_Gore') {
        this.gore = m;
        return;
      }
      if (name === 'HM_Cap' || name === 'HM_Mouth' || name === 'HM_Teeth') this.lids.push(m);
      if (name === 'HM_Button' || name === 'HM_Sweat' || (!name && !m.isSkinnedMesh && (mats[0] as THREE.MeshStandardMaterial).isMeshStandardMaterial)) this.bits.push(m);
      const swap = (x: THREE.Material): THREE.Material => {
        const kind = this.kindOf(x.name, m);
        if (kind === null || !(x as THREE.MeshStandardMaterial).isMeshStandardMaterial) return x;
        const c = eaten(x as THREE.MeshStandardMaterial, kind, this.uni);
        this.mine.push(c);
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
      if (m.isSkinnedMesh && m.visible && ['HM_LabCoat', 'HM_StaffShirt', 'HM_Skin', 'HM_Hand', 'HM_Shoe'].includes(name)) this.skins.push(m);
    });
    // The acid on him
    const films = new Map<Kind, THREE.ShaderMaterial>();
    const filmFor = (k: Kind): THREE.ShaderMaterial => {
      let f = films.get(k);
      if (!f) {
        films.set(k, (f = film(this.uni, k === Kind.Coat ? 0.003 : 0.0018, k)));
        this.mine.push(f);
      }
      return f;
    };
    for (const m of this.skins) {
      const f = new THREE.SkinnedMesh(m.geometry, filmFor(this.kindOf(([] as THREE.Material[]).concat(m.material)[0].name, m) ?? Kind.Other));
      f.name = 'acid';
      m.parent!.add(f);
      f.position.copy(m.position);
      f.quaternion.copy(m.quaternion);
      f.scale.copy(m.scale);
      f.bind(m.skeleton, m.bindMatrix);
      f.boundingSphere = m.boundingSphere;
      f.frustumCulled = false;
      f.renderOrder = 6;
      if (m.morphTargetInfluences) f.morphTargetInfluences = m.morphTargetInfluences;
      f.visible = false;
      this.films.push(f);
    }
    // What's in him
    const bone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
    const meat = new THREE.MeshStandardMaterial({ color: 0x3a0406, roughness: 0.28 });
    this.mine.push(bone, meat);
    const skull = new THREE.Mesh(wholeGeometry('skull'), bone);
    const brainpan = new THREE.Group();
    brainpan.add(skull);
    const hinge = new THREE.Vector3(0, 1.594, 0.002);
    const lower = new THREE.Mesh(wholeGeometry('jaw'), bone);
    lower.position.copy(hinge).negate();
    this.jaw.position.copy(hinge);
    this.jaw.add(lower);
    brainpan.add(this.jaw);
    // (the pit of his mouth and what's behind his face: dark, not daylight)
    const back = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), meat);
    back.scale.set(0.04, 0.062, 0.044);
    back.position.set(0, 1.598, 0.004);
    brainpan.add(back);
    const cage = new THREE.Group();
    cage.add(new THREE.Mesh(ribsGeometry(), bone));
    const lungs = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), meat);
    lungs.scale.set(0.09, 0.15, 0.052);
    lungs.position.set(0, 1.27, 0.018);
    cage.add(lungs);
    e.wear(brainpan, 'Head');
    e.wear(cage, 'UpperChest');
    this.bones.push(brainpan, cage);
    for (const b of this.bones) {
      b.visible = false;
      b.traverse((o) => (o.frustumCulled = false));
    }

    // Froth: beads that swell on him and burst
    const ball = new THREE.MeshStandardMaterial({ color: 0x9dff7a, emissive: 0x2f9a24, emissiveIntensity: 0.4, roughness: 0.06, transparent: true, opacity: 0.5, depthWrite: false });
    this.mine.push(ball);
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), ball, BUBBLES);
    this.balls.frustumCulled = false;
    this.balls.renderOrder = 7;
    // Smoke off him: soft, lit from under by what's making it
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.smokeA = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
    this.smokeB = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 2), 2);
    g.setAttribute('aA', this.smokeA);
    g.setAttribute('aB', this.smokeB);
    g.instanceCount = PUFFS;
    const sm = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: smokeTexture() } },
      vertexShader: 'attribute vec4 aA; attribute vec2 aB; varying vec2 vUv; varying float vK; varying float vU; void main(){ float c = cos(aB.y), s = sin(aB.y); vUv = mat2(c, s, -s, c) * position.xy * 0.5 + 0.5; vK = aB.x; vU = position.y; vec4 mv = viewMatrix * vec4(aA.xyz, 1.0); mv.xy += position.xy * aA.w; vK *= smoothstep(0.15, 0.7, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D uTex; varying vec2 vUv; varying float vK; varying float vU; void main(){ float a = texture2D(uTex, vUv).a * vK; gl_FragColor = vec4(mix(vec3(0.17, 0.27, 0.13), vec3(0.42, 0.46, 0.4), 0.5 + 0.5 * vU), a); }',
      transparent: true,
      depthWrite: false
    });
    this.mine.push(sm);
    this.smoke = new THREE.Mesh(g, sm);
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 9;
    for (let i = 0; i < PUFFS; i++) this.puff.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 1, T: 1, s: 0 });
    for (let i = 0; i < BUBBLES; i++) this.bubble.push({ mesh: 0, v: 0, t: 1, T: 0, r: 0 });
    this.balls.visible = this.smoke.visible = false;
    this.group.add(this.balls, this.smoke);
  }

  private kindOf(name: string, m: THREE.Mesh): Kind | null {
    switch (name) {
      case 'HM_LabCoat':
        return Kind.Coat;
      case 'HM_StaffShirt':
        return Kind.Shirt;
      case 'HM_Chinos':
        return Kind.Trousers;
      case 'HM_Skin':
      case 'HM_Lip':
        return Kind.Skin;
      case 'HM_Hand':
        return Kind.Hand;
      case 'HM_Hair':
      case 'HM_Brow':
      case 'HM_Tie':
        return Kind.Hair;
      case 'HM_Shoe':
        return Kind.Other;
      default:
        void m;
        return null;
    }
  }

  /** A point on the skin of him, in the world. */
  private at(mesh: number, v: number, out: THREE.Vector3): THREE.Vector3 {
    const m = this.skins[mesh];
    m.getVertexPosition(v, out);
    return out.applyMatrix4(m.matrixWorld);
  }

  private pick(b: { mesh: number; v: number }): void {
    b.mesh = Math.floor(Math.random() * Math.min(4, this.skins.length));
    b.v = Math.floor(Math.random() * this.skins[b.mesh].geometry.attributes.position.count);
  }

  /** `dt`: the world's. `mouth`: how far open his jaw is, 0..1. Call once he's been posed. */
  update(dt: number, mouth = 0.4): void {
    const u = this.uni;
    u.uEat.value = this.eat;
    u.uWet.value = this.wet;
    u.uT.value += dt;
    const on = this.wet > 0.01;
    for (const f of this.films) f.visible = on;
    for (const b of this.bones) b.visible = this.eat > 0.3;
    this.jaw.rotation.x = 0.1 + 0.3 * mouth;
    for (const b of this.bits) if (this.eat > 0.3) b.visible = false;
    for (const l of this.lids) if (this.eat > 0.55) l.visible = false;
    if (this.gore && this.eat > 0.24) this.gore.visible = false;
    if (this.still) return;
    if (this.wet <= 0.01 && this.eat <= 0 && !this.balls.visible) return;

    // Froth
    const much = Math.min(1, this.wet * 1.5) * Math.min(1, 0.3 + this.eat * 2.4);
    let any = false;
    this.bubble.forEach((b, i) => {
      b.t += dt;
      if (b.t >= b.T) {
        if (Math.random() < much && dt > 0) {
          this.pick(b);
          b.t = 0;
          b.T = 0.12 + 0.5 * Math.random();
          b.r = 0.002 + 0.0085 * Math.random() ** 2.6;
        } else {
          b.t = b.T = 0;
          b.r = 0;
        }
      }
      if (b.r > 0) {
        any = true;
        const k = b.t / b.T;
        // (swells, and goes all at once)
        const r = k > 0.94 ? 0 : b.r * Math.pow(k, 0.55);
        this.balls.setMatrixAt(i, _m.compose(this.at(b.mesh, b.v, _p), _i, _s.setScalar(r)));
      } else this.balls.setMatrixAt(i, _m.makeScale(0, 0, 0));
    });
    this.balls.instanceMatrix.needsUpdate = true;
    this.balls.visible = any;

    // Smoke
    this.emit += dt * 26 * much * (0.25 + this.eat);
    let live = false;
    this.puff.forEach((q, i) => {
      q.t += dt;
      if (q.t >= q.T && this.emit >= 1 && this.eat > 0.02) {
        this.emit -= 1;

        const mesh = Math.floor(Math.random() * Math.min(4, this.skins.length));
        this.at(mesh, Math.floor(Math.random() * this.skins[mesh].geometry.attributes.position.count), q.p);
        q.v.set((Math.random() - 0.5) * 0.12, 0.28 + 0.4 * Math.random(), (Math.random() - 0.5) * 0.12);
        q.t = 0;
        q.T = 1.1 + 1.5 * Math.random();
        q.s = 0.05 + 0.09 * Math.random();
      }
      const k = q.t / q.T;
      if (k < 1) {
        live = true;
        q.p.addScaledVector(q.v, dt);
        q.v.multiplyScalar(Math.exp(-dt * 0.5));
        this.smokeA.setXYZW(i, q.p.x, q.p.y, q.p.z, q.s * (1 + 3.4 * k));
        this.smokeB.setXY(i, 0.5 * Math.min(1, k * 7) * (1 - k) ** 1.5, i * 1.7 + k * (i % 2 ? 0.7 : -0.7));
      } else this.smokeB.setX(i, 0);
    });
    this.emit = Math.min(this.emit, 3);
    this.smokeA.needsUpdate = this.smokeB.needsUpdate = true;
    this.smoke.visible = live;

    // And running off him: acid, and him with it
    if (this.slobber && this.wet > 0.05) {
      this.drip += dt * (16 + 40 * this.wet);
      while (this.drip >= 1) {
        this.drip -= 1;
        const mesh = Math.floor(Math.random() * Math.min(4, this.skins.length));
        this.at(mesh, Math.floor(Math.random() * this.skins[mesh].geometry.attributes.position.count), _p);
        const gore = Math.random() < this.eat * 0.75;
        _q.set((Math.random() - 0.5) * 0.35, -0.1, (Math.random() - 0.5) * 0.35);
        if (Math.random() < 0.1) this.slobber.fling(_p, _q.set(_q.x, -0.4, _q.z), 0.03 + 0.07 * Math.random(), { r: 0.0012 + 0.0022 * Math.random(), kind: gore ? 'blood' : 'acid', bead: 2.6, life: 1.2 });
        else this.slobber.drop(_p, _q, 0.0012 + 0.0042 * Math.random() ** 2.2, gore ? 'blood' : 'acid');
      }
    }
    if (this.wet <= 0.01 && !live && !any) this.still = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.mine) m.dispose();
    this.balls.geometry.dispose();
    this.smoke.geometry.dispose();
  }
}
