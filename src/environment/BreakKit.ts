import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from '../core/mergeVertices';
import { atriumReflection } from './GalleryKit';

/**
 * BreakKit — a place put together out of loose parts: every panel, pane,
 * tile, slab of floor and chair in it is a part of its own, stood where it
 * belongs until something lets go of it. Then it falls, or it's thrown, and
 * comes down on whatever's still there to come down on.
 *
 * Each kind of part is modelled once and drawn as many times as there are of
 * it (one draw a material, however many), so a hundred bays of building cost
 * a few dozen draws, and only the parts on the move cost anything to run.
 *
 * What the light does this far in from the glass is worked out in the
 * shader: the sky through the windows gets weaker into the building.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

// -------------------------------------------------------------- the finishes

/** Shared by every material here: the ceiling lights being on (1) or dead (0), and how strong the sky is through the glass. */
export const kitLight = {
  uPower: { value: 1 },
  uSky: { value: 1 },
  /** Seconds, for what flickers. */
  uTime: { value: 0 },
  uFlash: { value: 0 },
  /** The alarm's red going round: how strong. */
  uAlarm: { value: 0 },
  /** Where something's gone off, and how far round it everything's black (w). */
  uBurn: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, -999, 0, 0)) },
  /** What a set of blades has been through: about where they turn, and how far out they reach (w: 0, nothing); the way they face; between how far down their mast and how far up it, and how hot the edges of it are. */
  uCut: { value: new THREE.Vector4(0, -999, 0, 0) },
  uCutUp: { value: new THREE.Vector3(0, 1, 0) },
  uCutIn: { value: new THREE.Vector3(0, 0, 0) },
  /** The end of the building, sinking before it goes: how far along the edge of it is, how far ahead of that it starts, and how far down it's got by the time it's there. */
  uSag: { value: new THREE.Vector3(-1e4, 1, 0) },
  /** The dust under it all: what colour it is, and how thick (0: there isn't any yet). */
  uDust: { value: new THREE.Vector4(0.3, 0.2, 0.14, 0) },
  /** How many of those burns there are near enough to look at. */
  uBurns: { value: 0 }
};
/** How far down that is, there. */
export function sagAt(z: number): number {
  const s = kitLight.uSag.value;
  return s.z * (1 - Math.min(1, Math.max(0, (-z - s.x) / s.y))) ** 2;
}
/** (and the same, for the graphics card: after it's worked out where a corner is, `at` in the world) */
const sinks = (at: string): string => `
  if (uSag.z > 0.0) {
    float sk = 1.0 - clamp((-${at}.z - uSag.x) / uSag.y, 0.0, 1.0);
    mvPosition += viewMatrix * vec4(0.0, -uSag.z * sk * sk, 0.0, 0.0);
    gl_Position = projectionMatrix * mvPosition;
  }`;
/** For what's put on a wall that isn't one of the parts: down with it, as the end of the building sinks. */
export function sinking(m: THREE.Material): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uSag = kitLight.uSag;
    s.vertexShader = 'uniform vec3 uSag;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  vec4 sW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    sW = instanceMatrix * sW;
  #endif
  sW = modelMatrix * sW;${sinks('sW')}`);
  };
  m.customProgramCacheKey = () => 'sinks';
}
const burns: THREE.Vector4[] = [];
/** Everything within `r` of there, scorched: walls, floor, ceiling, what's stood in it. */
export function scorch(at: THREE.Vector3, r: number): void {
  burns.push(new THREE.Vector4(at.x, at.y, at.z, r));
  if (burns.length > 40) burns.shift();
}
export function unscorch(): void {
  burns.length = 0;
  kitLight.uBurns.value = 0;
  for (const v of kitLight.uBurn.value) v.set(0, -999, 0, 0);
}
/** The burns there are from `z1` up to `z0`: only those are looked for, on each spot that's drawn. */
export function burnsNear(z0: number, z1: number): void {
  let n = 0;
  for (let i = burns.length - 1; i >= 0 && n < 12; i--) {
    const b = burns[i];
    if (b.z - b.w < z0 && b.z + b.w > z1) kitLight.uBurn.value[n++].copy(b);
  }
  kitLight.uBurns.value = n;
}

/** The sky's light falling off into the building, and the ceiling lights' over it while there's power. */
export function insideLight<T extends THREE.Material>(m: T, fins = false): T {
  m.userData.inside = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, kitLight);
    s.vertexShader =
      'varying vec3 vIn;\nvarying float vUp;\nuniform vec3 uSag;\n' +
      (fins ? 'attribute vec4 aFin;\nvarying vec4 vFin;\n' : '') +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vec4 inW = vec4(transformed, 1.0);
  vec3 inN = normal;
  #ifdef USE_INSTANCING
    inW = instanceMatrix * inW;
    inN = mat3(instanceMatrix) * inN;
  #endif
  vIn = (modelMatrix * inW).xyz;
  vUp = normalize(mat3(modelMatrix) * inN + vec3(0.0, 1e-5, 0.0)).y;${fins ? '\n  vFin = aFin;' : ''}${sinks('vIn')}`
      );
    s.fragmentShader =
      'varying vec3 vIn;\nvarying float vUp;\nuniform float uPower;\nuniform float uSky;\nuniform float uFlash;\nuniform float uTime;\nuniform float uAlarm;\nuniform vec4 uDust;\nuniform int uBurns;\nuniform vec4 uBurn[12];\nuniform vec4 uCut;\nuniform vec3 uCutUp;\nuniform vec3 uCutIn;\nfloat cutN(vec2 p) {\n  vec2 i = floor(p);\n  vec2 f = p - i;\n  f = f * f * (3.0 - 2.0 * f);\n  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5453);\n  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y) - 0.5;\n}\n' +
      s.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
  // Cut clean through, along the way the blades went; ragged, and glowing, at the edges of it
  float hotCut = 0.0;
  if (uCut.w > 0.0) {
    vec3 cd = vIn - uCut.xyz;
    float ch = dot(cd, uCutUp);
    float cr = length(cd - uCutUp * ch);
    vec2 cp = vec2(vIn.x + vIn.y * 0.8, vIn.z - vIn.y * 0.55);
    float rag = 0.17 * cutN(cp * 2.3) + 0.1 * cutN(cp * 7.0) + 0.05 * cutN(cp * 19.0);
    float ins = min(min(ch - uCutIn.x, uCutIn.y - ch), uCut.w - cr) + rag;
    if (ins > 0.0) discard;
    hotCut = smoothstep(-0.17, 0.0, ins) * uCutIn.z;
  }`
      ).replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  {
    float deep = clamp(vIn.x / 10.0, 0.0, 1.0);
    // (the hall he comes in by has the south side's glass at the end of it)
    if (vIn.z > 0.14 || (vIn.x > 11.9 && vIn.z > -15.2)) deep = clamp(min(vIn.x, 3.0 - vIn.z) / 10.0, 0.0, 1.0);
    // (outside, or down in the broken side of the tower, it has the whole sky)
    float open = max(max(smoothstep(0.1, -0.6, vIn.x), smoothstep(3.0, 3.6, vIn.z)), smoothstep(-0.6, -2.5, vIn.y) * 0.75);
    float sky = mix(mix(1.0, mix(0.4, 0.2, uPower), pow(deep, 0.62)), 1.15, open) * uSky * 0.62;
    // Down through the floor: no sun, less and less sky, and the dust round it lit by what's burning in it
    float pit = step(0.03, vIn.x) * step(vIn.x, 28.0) * smoothstep(-0.4, -2.6, vIn.y);
    reflectedLight.directDiffuse *= 1.0 - 0.9 * pit;
    reflectedLight.directSpecular *= 1.0 - 0.9 * pit;
    sky *= mix(1.0, 0.75 * exp(vIn.y * 0.055), pit);
    // Up in the angle of the ceiling, and along the foot of the wall, less of it gets there
    float nook = 0.7 + 0.3 * smoothstep(0.0, 0.35, vIn.y) * smoothstep(3.7, 2.7, vIn.y);
    reflectedLight.indirectDiffuse *= sky * mix(nook, 1.0, open);
    vec3 lamp = vec3(1.0, 0.83, 0.62) * uPower * (1.0 - open) * (0.34 + 0.24 * max(vUp, 0.0) + 0.1 * abs(vUp)) * smoothstep(-0.4, 0.3, vIn.y);
    reflectedLight.indirectDiffuse += lamp * diffuseColor.rgb;
    reflectedLight.indirectDiffuse += vec3(1.0, 0.72, 0.42) * uFlash * diffuseColor.rgb;
    // The alarm: red, sweeping along it the way out, over and over
    float swing = pow(0.5 + 0.5 * sin(uTime * 5.2 + vIn.z * 0.42), 3.0);
    reflectedLight.indirectDiffuse += vec3(1.0, 0.07, 0.03) * uAlarm * swing * (1.0 - open) * (0.35 + 0.65 * smoothstep(0.0, 2.6, vIn.y)) * diffuseColor.rgb;
    float lick = 0.75 + 0.25 * sin(uTime * 7.0 + vIn.z * 0.7) * sin(uTime * 4.3 + vIn.z * 0.31 + vIn.x);
    reflectedLight.indirectDiffuse += vec3(1.0, 0.34, 0.08) * pit * smoothstep(-0.5, -4.0, vIn.y) * (0.75 - 0.5 * vUp) * lick * 0.5 * diffuseColor.rgb;
    float soot = 0.0;
    float ragged = 0.45 * sin(vIn.x * 5.1 + vIn.z * 3.3) * sin(vIn.z * 4.7 - vIn.y * 6.1) + 0.25 * sin(vIn.x * 13.0 - vIn.z * 9.0 + vIn.y * 11.0);
    for (int i = 0; i < uBurns; i++) soot = max(soot, 1.0 - smoothstep(uBurn[i].w * 0.25, uBurn[i].w, distance(vIn, uBurn[i].xyz) + ragged));
    if (uCut.w > 0.0) {
      vec3 cq = vIn - uCut.xyz;
      float cl = dot(cq, uCutUp);
      float co = max(max(uCutIn.x - cl, cl - uCutIn.y), length(cq - uCutUp * cl) - uCut.w);
      soot = max(soot, 0.8 * (1.0 - smoothstep(0.0, 0.6, co + ragged * 0.3)));
    }
    soot = 1.0 - 0.84 * soot;
    reflectedLight.directDiffuse *= soot;
    reflectedLight.indirectDiffuse *= soot;
    reflectedLight.directSpecular *= soot * soot;
    reflectedLight.indirectSpecular *= soot * soot;
    totalEmissiveRadiance += vec3(3.0, 0.62, 0.07) * hotCut * hotCut * (0.8 + 0.2 * sin(uTime * 31.0 + vIn.x * 7.0));
  }`
      ).replace(
        '#include <opaque_fragment>',
        `// Into the dust as it goes down
  outgoingLight = mix(outgoingLight, uDust.rgb, uDust.a * step(-0.6, vIn.x) * smoothstep(-0.7, -3.6, vIn.y));
  #include <opaque_fragment>`
      );
    if (!fins) return;
    s.fragmentShader = 'varying vec4 vFin;\n' + s.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFin.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFin.y;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
    iblIrradiance *= vFin.z;
    radiance *= vFin.z;
  #endif`)
      // (what's lit's lit off the mains, and as bright as it says)
      .replace('#include <tonemapping_fragment>', '#include <tonemapping_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vColor * (0.045 + 0.955 * uPower), vFin.w);');
  };
  m.customProgramCacheKey = () => (fins ? 'insideFin3' : 'inside3');
  return m;
}

export type Fin = 'matte' | 'satin' | 'metal' | 'glow' | 'glass';
let fins: { kit: THREE.Material; glass: THREE.Material } | null = null;
/** What each of them is: how rough, how metal, how much of the room's in it, and whether it's a light. */
const FINS: Record<Exclude<Fin, 'glass'>, [number, number, number, number]> = { matte: [0.86, 0, 0, 0], satin: [0.36, 0, 0.22, 0], metal: [0.28, 0.85, 0.6, 0], glow: [1, 0, 0, 1] };
/** The one material everything plain is drawn in (however many finishes a thing has, it's one draw), and glass. */
export function kitMats(): { kit: THREE.Material; glass: THREE.Material } {
  if (fins) return fins;
  const e = atriumReflection();
  return (fins = {
    kit: insideLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMap: e, envMapIntensity: 1 }), true),
    glass: new THREE.MeshStandardMaterial({ color: 0xcfe2ea, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.14, depthWrite: false, envMap: e, envMapIntensity: 0.7 })
  });
}

// ------------------------------------------------------------------- baking

interface Surface {
  mat: THREE.Material;
  geo: THREE.BufferGeometry;
}

const strip = (g: THREE.BufferGeometry, keep: string[]): void => {
  for (const a of Object.keys(g.attributes)) if (!keep.includes(a)) g.deleteAttribute(a);
};

/** A model, however it was put together, as one geometry a material: plain colours go on the vertices, and share the kit's own finishes. */
export function bake(root: THREE.Object3D): Surface[] {
  root.updateMatrixWorld(true);
  const M = kitMats();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (mat: THREE.Material, g: THREE.BufferGeometry): void => {
    const l = by.get(mat);
    if (l) l.push(g);
    else by.set(mat, [g]);
  };
  const plain = (f: Exclude<Fin, 'glass'>, g: THREE.BufferGeometry): void => {
    const n = g.attributes.position.count;
    const d = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) d.set(FINS[f], i * 4);
    g.setAttribute('aFin', new THREE.BufferAttribute(d, 4));
    put(M.kit, g);
  };
  const looks = new Map<string, THREE.Material>();
  const c = new THREE.Color();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible || !m.geometry) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const whole = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    whole.applyMatrix4(m.matrixWorld);
    if (m.matrixWorld.determinant() < 0) {
      // (mirrored: its faces the right way out again)
      for (const a of Object.values(whole.attributes)) {
        const b = a as THREE.BufferAttribute;
        for (let i = 0; i < b.count; i += 3) for (let k = 0; k < b.itemSize; k++) {
          const u = b.getComponent(i + 1, k);
          b.setComponent(i + 1, k, b.getComponent(i + 2, k));
          b.setComponent(i + 2, k, u);
        }
      }
    }
    if (!whole.attributes.normal) whole.computeVertexNormals();
    mats.forEach((mat, mi) => {
      let g = whole;
      if (mats.length > 1) {
        const parts: number[] = [];
        for (const gr of m.geometry.groups) if (gr.materialIndex === mi) for (let i = 0; i < gr.count; i++) parts.push(gr.start + i);
        if (!parts.length) return;
        g = new THREE.BufferGeometry();
        for (const [n, a] of Object.entries(whole.attributes)) {
          const b = a as THREE.BufferAttribute;
          const d = new Float32Array(parts.length * b.itemSize);
          parts.forEach((from, i) => {
            for (let k = 0; k < b.itemSize; k++) d[i * b.itemSize + k] = b.getComponent(from, k);
          });
          g.setAttribute(n, new THREE.BufferAttribute(d, b.itemSize));
        }
      }
      const s = mat as THREE.MeshStandardMaterial;
      const kit = mat.userData.kit as string | undefined;
      const n = g.attributes.position.count;
      const paint = (col: THREE.Color): void => {
        const had = (kit || s.vertexColors) ? (g.attributes.color as THREE.BufferAttribute | undefined) : undefined;
        const d = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          d[i * 3] = col.r * (had ? had.getX(i) : 1);
          d[i * 3 + 1] = col.g * (had ? had.getY(i) : 1);
          d[i * 3 + 2] = col.b * (had ? had.getZ(i) : 1);
        }
        g.setAttribute('color', new THREE.BufferAttribute(d, 3));
        strip(g, ['position', 'normal', 'color']);
      };
      if (kit === 'glass' || (mat.transparent && !s.map && s.opacity < 0.6)) {
        strip(g, ['position', 'normal']);
        put(M.glass, g);
      } else if (kit && kit !== 'label' && kit !== 'lit') {
        paint(c.setRGB(1, 1, 1));
        plain((kit === 'fluid' ? 'satin' : kit) as Exclude<Fin, 'glass'>, g);
      } else if (!s.map && !mat.transparent && !(mat as THREE.ShaderMaterial).isShaderMaterial) {
        const lit = s.emissive && s.emissive.getHex() !== 0 && s.emissiveIntensity > 0.2;
        if (lit || (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
          paint(lit ? c.copy(s.emissive).multiplyScalar(Math.min(1.2, s.emissiveIntensity)) : c.copy(s.color));
          plain('glow', g);
        } else {
          paint(c.copy(s.color));
          plain((s.metalness ?? 0) > 0.45 ? 'metal' : (s.roughness ?? 0.8) < 0.55 || (mat as THREE.MeshPhongMaterial).shininess > 40 ? 'satin' : 'matte', g);
        }
      } else {
        // One with a picture on it: its own material, the same one for every copy that looks the same
        const key = [mat.type, s.map?.uuid, s.color?.getHexString(), s.opacity, s.side, kit].join('|');
        let own = looks.get(key);
        if (!own) {
          own = mat;
          // (in the same light as the rest of it)
          if (!mat.userData.inside && kit !== 'lit' && ((s as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial)) own = insideLight(mat.clone());
          looks.set(key, own);
        }
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        if (s.vertexColors && g.attributes.color) strip(g, ['position', 'normal', 'uv', 'color']);
        else strip(g, ['position', 'normal', 'uv']);
        put(own, g);
      }
    });
  });
  const out: Surface[] = [];
  for (const [mat, list] of by) {
    const one = list.length > 1 ? mergeGeometries(list, false) : list[0];
    if (!one) continue;
    out.push({ mat, geo: mergeVertices(one, 1e-4) });
  }
  return out;
}

// -------------------------------------------------------------------- parts

export const STILL = 0;
/** About to go: counting down. */
export const DUE = 1;
export const FLY = 2;
/** Come to rest somewhere it didn't start. */
export const REST = 3;
export const GONE = 4;

export interface Part {
  kind: Kind;
  i: number;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
  v: THREE.Vector3;
  /** How it's turning (rad/s, about each axis of the world). */
  w: THREE.Vector3;
  state: number;
  /** Seconds till it goes, while it's due; since it went, after. */
  t: number;
  /** What it does when its time comes (let go of, if nothing else): the push it's given. */
  push: THREE.Vector3 | null;
  /** Down a little, and tipping, before it goes: how far (m). */
  sag: number;
  /** How it's turning as it goes, if it's a certain way (or whichever way it likes). */
  turn: THREE.Vector3 | null;
  /** How long it's been touching something, and how long it's hardly moved. */
  on: number;
  calm: number;
  /** What it's come down on top of, if that's not the floor. */
  base: { disabled?: boolean } | null;
  /** Where that leaves it, to be drawn. */
  m: Float32Array;
}

/** ('frame': what holds the roof up, and the roof. Nothing shifts it but the floor going from under it.) */
export type Fall = 'floor' | 'ceiling' | 'wall' | 'thing' | 'glass' | 'frame' | 'stays';

export interface KindOpts {
  /** How it behaves when what it's on goes. */
  fall?: Fall;
  shadow?: boolean;
  /** Light stuff's thrown further, and heavy stuff not as far (1). */
  light?: number;
  order?: number;
  /** How far off it's drawn (110). */
  far?: number;
  /** Only there to be seen once what's in front of it's gone. */
  behind?: boolean;
}

export class Kind {
  readonly parts: Part[] = [];
  readonly meshes: THREE.InstancedMesh[] = [];
  dirty = true;
  /** Middle of it above its origin, and how far it reaches from there. */
  readonly mid = V();
  reach = 0.5;
  /** Half of its smallest side; and half of each. */
  thin = 0.05;
  readonly half = V();
  /** One over how hard it is to turn, about each of its own axes (a kilo of it). */
  readonly ease = V();
  constructor(readonly name: string, readonly surfaces: Surface[], readonly o: KindOpts) {
    const box = new THREE.Box3();
    for (const s of surfaces) {
      s.geo.computeBoundingBox();
      box.union(s.geo.boundingBox!);
    }
    box.getCenter(this.mid);
    const d = box.getSize(V());
    this.reach = d.length() / 2;
    this.thin = Math.max(0.02, Math.min(d.x, d.y, d.z) / 2);
    this.half.copy(d).multiplyScalar(0.5);
    // (a sheet of nothing would spin like a coin: thicker than it is, for this)
    const h = this.half.clone().max(V(0.07, 0.07, 0.07));
    this.ease.set(3 / (h.y * h.y + h.z * h.z), 3 / (h.x * h.x + h.z * h.z), 3 / (h.x * h.x + h.y * h.y));
  }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _a = V();
const _b = V();
const _t = V();
const GRAV = 15;

export class BreakKit {
  readonly kinds = new Map<string, Kind>();
  readonly group = new THREE.Group();
  private readonly moving: Part[] = [];
  /** Lying somewhere they didn't start. */
  readonly rested: Part[] = [];
  /** Where he is along it, and how far the end of it's come: what's worth drawing. */
  private eye = 0;
  private front = 1e9;
  private shownAt = 1e9;
  /** What's under a thing at (x, z): the floor's height there, or −Infinity where there's none left. */
  floorAt: (x: number, z: number) => number = () => 0;
  /** What's stood up near there that a thing thrown at it comes back off; and how high it can go before it's in the roof. */
  solidAt: ((z: number) => readonly { box: THREE.Box3; disabled?: boolean }[]) | null = null;
  roof = Infinity;
  /** Where the dust under it all closes over a thing. */
  under: (z: number) => number = () => -30;
  /** The far wall, there: as far across as anything thrown gets. */
  backAt: (z: number) => number = () => 9.8;
  /** Something heavy's come down (or hit something): where, how fast, what. */
  onLand: ((p: Part, speed: number) => void) | null = null;
  onGo: ((p: Part) => void) | null = null;

  /** A kind of part, from a model of it (its own origin where it's put). */
  kind(name: string, model: THREE.Object3D, o: KindOpts = {}): Kind {
    const k = new Kind(name, bake(model), o);
    this.kinds.set(name, k);
    return k;
  }

  /** One of it, there: turned about Y. */
  put(name: string, x: number, y: number, z: number, ry = 0, o: { rx?: number; rz?: number; s?: number | [number, number, number] } = {}): Part {
    const k = this.kinds.get(name);
    if (!k) throw new Error(`no part called ${name}`);
    const s = o.s ?? 1;
    const p: Part = {
      kind: k,
      i: k.parts.length,
      p: V(x, y, z),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, ry, o.rz ?? 0, 'YXZ')),
      s: typeof s === 'number' ? V(s, s, s) : V(...s),
      v: V(),
      w: V(),
      state: STILL,
      t: 0,
      push: null,
      sag: 0,
      turn: null,
      on: 0,
      calm: 0,
      base: null,
      m: new Float32Array(16)
    };
    k.parts.push(p);
    return p;
  }

  /** Everything put where it's going: made ready to draw. */
  finish(): THREE.Group {
    for (const k of this.kinds.values()) {
      const n = k.parts.length;
      if (!n) continue;
      for (const s of k.surfaces) {
        const m = new THREE.InstancedMesh(s.geo, s.mat, n);
        m.frustumCulled = false;
        const clear = s.mat.transparent;
        // (only what's near enough to throw one that's seen: see flush)
        m.castShadow = m.userData.casts = (k.o.shadow ?? true) && !clear;
        m.receiveShadow = !clear;
        m.onBeforeShadow = () => void (m.count = m.userData.near as number);
        m.onAfterShadow = () => void (m.count = m.userData.all as number);
        m.renderOrder = k.o.order ?? (clear ? 3 : k.o.fall === 'wall' ? -3 : k.o.fall === 'floor' ? -2 : k.o.fall === 'thing' ? -1.5 : -1);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.name = k.name;
        k.meshes.push(m);
        this.group.add(m);
      }
      for (const p of k.parts) this.draw(p);
    }
    this.flush();
    return this.group;
  }

  private draw(p: Part): void {
    p.kind.dirty = true;
    _m.compose(p.p, p.q, p.s).toArray(p.m);
  }

  /** What's worth drawing: he's at `z` (going −z), looking out of `cam`; it's all gone behind `front`, and behind `dust` there's nothing to see but dust. */
  look(z: number, front = 1e9, cam: THREE.PerspectiveCamera | null = null, dust = 1e9): void {
    this.eye = z;
    this.cam = cam?.position ?? null;
    this.front = front;
    this.dust = dust;
    // On, back, or across (then there's some of both to be seen)
    let way: -1 | 0 | 1 = 0;
    if (cam) {
      const on = -cam.getWorldDirection(this.tmp).z;
      const t = Math.tan((cam.fov * Math.PI) / 360);
      const wide = Math.sin(Math.atan(t * Math.hypot(1, cam.aspect)));
      const over = this.way ? 0.01 : 0.05;
      way = on > wide + over ? 1 : on < -wide - over ? -1 : 0;
    }
    if (Math.abs(z - this.shownAt) > 2 || way !== this.way) {
      this.shownAt = z;
      this.way = way;
      for (const k of this.kinds.values()) k.dirty = true;
    }
  }
  private way: -1 | 0 | 1 = 0;
  private dust = 1e9;
  private just: ReadonlySet<Part> | null = null;

  /** Only these, while he's somewhere there's no seeing the rest from (null: all of it). */
  only(parts: ReadonlySet<Part> | null): void {
    if (parts === this.just) return;
    this.just = parts;
    for (const k of this.kinds.values()) k.dirty = true;
  }

  private cam: THREE.Vector3 | null = null;
  private readonly tmp = V();
  private readonly rest: Part[] = [];

  /** Everything within sight, packed to the front of what's drawn, whatever throws a shadow he can see first. (`all`: the lot, to have it all sent to the card.) */
  flush(all = false): void {
    const { eye, way } = this;
    // How far on and back a shadow's looked for: the sun's low, ahead of him, so what's behind him only throws one behind him
    const s0 = eye - (way < 0 ? 12 : 32);
    const s1 = eye + (way > 0 ? 4 : 24);
    for (const k of this.kinds.values()) {
      if (!k.dirty && !all) continue;
      k.dirty = false;
      if (!k.meshes.length) continue;
      const far = k.o.far ?? (k.o.fall === 'thing' ? 62 : 112);
      const lo = way < 0 ? eye - 2 - k.reach : eye - far;
      const hi = Math.min(way > 0 ? eye + 1 + k.reach : eye + Math.min(far, 66), this.dust + k.reach);
      const casts = k.meshes.some((m) => m.userData.casts);
      const c0 = Math.max(s0, eye - far);
      const c1 = Math.min(s1, this.dust);
      const first = k.meshes[0].instanceMatrix.array as Float32Array;
      const rest = this.rest;
      rest.length = 0;
      let n = 0;
      for (const p of k.parts) {
        if (p.state === GONE || (this.just && !all && !this.just.has(p))) continue;
        const z = p.p.z;
        const near = casts && z > c0 && z < c1;
        if (!all && !near && (z < lo || z > hi)) continue;
        if (!all && k.o.behind && z < this.front - 5) continue;
        // (nothing in the air right across his eyes)
        if (p.state === FLY && this.cam && this.middle(p, this.tmp).distanceTo(this.cam) < k.reach * 0.6 + 0.35) continue;
        if (!near && !all) {
          rest.push(p);
          continue;
        }
        first.set(p.m, n * 16);
        n++;
      }
      const cast = n;
      for (const p of rest) first.set(p.m, n++ * 16);
      k.meshes.forEach((im, i) => {
        if (i) (im.instanceMatrix.array as Float32Array).set(first.subarray(0, n * 16));
        im.count = im.userData.all = n;
        im.userData.near = cast;
        im.castShadow = im.userData.casts && cast > 0;
        im.visible = n > 0;
        im.instanceMatrix.clearUpdateRanges();
        im.instanceMatrix.addUpdateRange(0, n * 16);
        im.instanceMatrix.needsUpdate = true;
      });
    }
  }

  /** The middle of a part, in the world. */
  middle(p: Part, out = V()): THREE.Vector3 {
    return out.copy(p.kind.mid).multiply(p.s).applyQuaternion(p.q).add(p.p);
  }

  /** Gone, there and then (a pane that's shattered). */
  drop(p: Part): void {
    if (p.state === GONE) return;
    p.state = GONE;
    this.draw(p);
  }

  /** Put somewhere else, still. */
  place(p: Part, x: number, y: number, z: number, ry = 0): void {
    p.p.set(x, y, z);
    p.q.setFromEuler(new THREE.Euler(0, ry, 0));
    p.state = STILL;
    this.draw(p);
  }

  redraw(p: Part): void {
    this.draw(p);
  }

  /** It'll go in `t` seconds, sagging `sag` metres first; `push` what it's given when it does. */
  due(p: Part, t: number, push: THREE.Vector3 | null = null, sag = 0): void {
    if (p.state === GONE || p.kind.o.fall === 'stays') return;
    if (p.state === DUE) {
      if (t < p.t) p.t = t;
      return;
    }
    const wasOff = p.state === STILL;
    p.state = DUE;
    p.t = t;
    p.push = push;
    p.sag = sag;
    if (wasOff || !this.moving.includes(p)) this.moving.push(p);
  }

  /** Thrown: this fast, turning over this hard. */
  throw(p: Part, v: THREE.Vector3, spin = 4): void {
    if (p.state === GONE || p.kind.o.fall === 'stays') return;
    if (p.state === STILL || p.state === REST) this.moving.push(p);
    p.state = FLY;
    p.t = 0;
    p.on = p.calm = 0;
    p.v.copy(v);
    p.w.set((Math.random() - 0.5) * 2 * spin, (Math.random() - 0.5) * 1.4 * spin, (Math.random() - 0.5) * 2 * spin);
    this.onGo?.(p);
  }

  /**
   * A blast at `at`: everything within `r` of it thrown out from it, harder
   * the nearer it was. `which` picks what goes (a floor only where it's
   * meant to). Returns how many went.
   */
  blast(at: THREE.Vector3, r: number, power: number, which: (p: Part) => boolean = () => true, bias: THREE.Vector3 | null = null): number {
    let n = 0;
    for (const k of this.kinds.values()) {
      if (k.o.fall === 'stays' || k.o.fall === 'frame') continue;
      const light = k.o.light ?? 1;
      for (const p of k.parts) {
        if (p.state === GONE) continue;
        if (Math.abs(p.p.z - at.z) > r + 2) continue;
        const c = this.middle(p, _a);
        const d = c.distanceTo(at);
        if (d > r || !which(p)) continue;
        const f = 1 - d / r;
        const out = _b.copy(c).sub(at);
        if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, 0.5, Math.random() - 0.5);
        out.normalize();
        const v = V().copy(out).multiplyScalar(power * light * (0.35 + 0.65 * f) * (0.7 + Math.random() * 0.6));
        v.y += power * 0.28 * light * (0.4 + Math.random() * 0.8);
        if (bias) v.addScaledVector(bias, light * (0.5 + Math.random()));
        this.throw(p, v, 3 + 6 * f);
        n++;
      }
    }
    return n;
  }

  /** Every part of these kinds between two places along it. */
  *between(z0: number, z1: number, names?: string[]): Generator<Part> {
    const lo = Math.min(z0, z1);
    const hi = Math.max(z0, z1);
    for (const k of this.kinds.values()) {
      if (names && !names.includes(k.name)) continue;
      for (const p of k.parts) if (p.p.z >= lo && p.p.z <= hi) yield p;
    }
  }

  get loose(): number {
    return this.moving.length;
  }

  update(dt: number): void {
    const list = this.moving;
    for (let n = list.length - 1; n >= 0; n--) {
      const p = list[n];
      if (p.state === DUE) {
        p.t -= dt;
        if (p.t > 0) {
          // Giving: a little lower, a little off true, with a tremble in it
          if (p.sag > 0 && p.t < 0.5) {
            const k = 1 - p.t / 0.5;
            _m.compose(_a.copy(p.p).setY(p.p.y - p.sag * k * k + (Math.random() - 0.5) * 0.012), _q.copy(p.q), p.s).toArray(p.m);
            p.kind.dirty = true;
          }
          continue;
        }
        p.p.y -= p.sag;
        p.state = FLY;
        // (what had been lying there just drops)
        const was = p.on > 0 ? 0.3 : 1;
        p.t = p.on = p.calm = 0;
        if (p.push) p.v.copy(p.push);
        else p.v.set((Math.random() - 0.5) * 0.8, -0.4 - Math.random(), (Math.random() - 0.5) * 0.8);
        if (p.turn) p.w.copy(p.turn);
        else p.w.set((Math.random() - 0.5) * 2.6 * was, (Math.random() - 0.5) * 1.2 * was, (Math.random() - 0.5) * 2.6 * was);
        this.onGo?.(p);
      }
      if (p.state !== FLY) {
        list[n] = list[list.length - 1];
        list.pop();
        continue;
      }
      // (in as many goes as it takes: what a corner does on the floor can't be told in jumps of a thirtieth of a second)
      const goes = p.p.y > -1.5 && p.p.y < 5 ? Math.min(5, Math.ceil(dt * 118 - 0.01)) : 1;
      for (let i = 0; i < goes && p.state === FLY; i++) this.fly(p, dt / goes);
      this.draw(p);
      if (p.state !== FLY) {
        list[n] = list[list.length - 1];
        list.pop();
      }
    }
    this.flush();
  }

  private fly(p: Part, dt: number): void {
    p.t += dt;
    p.v.y -= GRAV * dt;
    // (sheets of things catch the air; lumps don't)
    p.v.multiplyScalar(Math.exp(-dt * ((p.kind.o.light ?? 1) > 1.2 ? 0.8 : 0.12)));
    // Turned about its own middle, not about where it stood
    const c = this.middle(p, _a);
    const w = p.w.length();
    if (w > 1e-3) {
      _q.setFromAxisAngle(_b.copy(p.w).divideScalar(w), w * dt);
      p.q.premultiply(_q);
    }
    const x0 = c.x;
    const y0 = c.y;
    const z0 = c.z;
    c.addScaledVector(p.v, dt);
    if (this.solidAt && c.y > -0.4 && p.kind.reach > 0.14) this.bounce(p, c, x0, y0, z0);
    if (c.y > this.roof && y0 <= this.roof && p.v.y > 0 && c.x > -0.3) {
      c.y = this.roof;
      p.v.y *= -0.25;
    }
    // As low as it'll touch, whichever way up it is
    if (p.v.y < 1 && c.y < p.kind.reach * p.s.y + 4 && c.y > -1.4) this.touch(p, c, dt);
    // (the far wall and the end of the building stop it; the glass doesn't)
    if (c.x > this.backAt(c.z) && c.y > -1 && p.v.x > 0) p.v.x *= -0.35;
    p.p.copy(c).sub(_b.copy(p.kind.mid).multiply(p.s).applyQuaternion(p.q));
    // (in the dust it's gone; out past the glass there's a long way to see it go)
    if (c.y + p.kind.reach < (c.x > -0.8 ? this.under(c.z) : -60)) p.state = GONE;
  }

  /** Into something solid: back off it, or down on top of it. (One that started inside it, a picture on its wall, comes out as it likes.) */
  private bounce(p: Part, c: THREE.Vector3, x0: number, y0: number, z0: number): void {
    const m = Math.min(0.24, 0.05 + p.kind.thin * p.s.x);
    for (const b of this.solidAt!(c.z)) {
      if (b.disabled) continue;
      const lo = b.box.min;
      const hi = b.box.max;
      if (c.x <= lo.x - m || c.x >= hi.x + m || c.z <= lo.z - m || c.z >= hi.z + m || c.y <= lo.y - m || c.y >= hi.y + m) continue;
      const inX = x0 > lo.x - m && x0 < hi.x + m;
      const inY = y0 > lo.y - m && y0 < hi.y + m;
      const inZ = z0 > lo.z - m && z0 < hi.z + m;
      if (inX && inY && inZ) continue;
      if (!inY && inX && inZ) {
        // (down on top of it: that's for its corners to say)
        if (y0 >= hi.y) continue;
        c.y = y0;
        p.v.y *= -0.24;
        p.v.x *= 0.7;
        p.v.z *= 0.7;
      } else if (!inX) {
        c.x = x0;
        p.v.x *= -0.3;
      } else {
        c.z = z0;
        p.v.z *= -0.3;
      }
      p.w.multiplyScalar(0.75);
      return;
    }
  }

  /**
   * On to the floor: whichever of its corners are in it are pushed out of it,
   * each by itself, and that's what tips it, rocks it, slides it along and lays
   * it down in the end: nothing's put where it's meant to finish up. Off an
   * edge, there's nothing under those corners, and it goes on over. (`c`: its
   * middle.)
   */
  private touch(p: Part, c: THREE.Vector3, dt: number): void {
    const { half, ease } = p.kind;
    const hx = half.x * p.s.x;
    const hy = half.y * p.s.y;
    const hz = half.z * p.s.z;
    const { x, y, z, w } = p.q;
    // Its own three axes, in the world
    const ax = 1 - 2 * (y * y + z * z), ay = 2 * (x * y + z * w), az = 2 * (x * z - y * w);
    const bx = 2 * (x * y - z * w), by = 1 - 2 * (x * x + z * z), bz = 2 * (y * z + x * w);
    const cx = 2 * (x * z + y * w), cy = 2 * (y * z - x * w), cz = 1 - 2 * (x * x + y * y);
    const drop = Math.abs(ay) * hx + Math.abs(by) * hy + Math.abs(cy) * hz;
    if (c.y - drop > 4) return;
    let mid = this.floorAt(c.x, c.z);
    let high = mid < -50 ? 0 : mid;
    // Anything it's over the top of: a desk, a cabinet
    const under = this.unders;
    under.length = 0;
    if (this.solidAt && c.y > 0.2) {
      const ex = Math.abs(ax) * hx + Math.abs(bx) * hy + Math.abs(cx) * hz;
      const ez = Math.abs(az) * hx + Math.abs(bz) * hy + Math.abs(cz) * hz;
      for (const b of this.solidAt(c.z)) {
        const lo = b.box.min;
        const hi = b.box.max;
        if (b.disabled || hi.y > c.y || hi.y > 1.8 || c.x + ex < lo.x || c.x - ex > hi.x || c.z + ez < lo.z || c.z - ez > hi.z) continue;
        under.push(b);
        high = Math.max(high, hi.y);
        if (c.x > lo.x && c.x < hi.x && c.z > lo.z && c.z < hi.z) mid = Math.max(mid, hi.y);
      }
    }
    if (c.y - drop > high + 0.004 + this.lie(p)) return;
    const far = 0.1 + (Math.abs(p.v.y) + p.w.length() * drop) * dt * 1.3;
    let deep = 0;
    let hit = 0;
    let n = 0;
    const v = p.v;
    const W = p.w;
    // (one over how hard it is to turn, about a line through the world: d)
    const turn = (dx: number, dy: number, dz: number, out: THREE.Vector3): THREE.Vector3 => {
      const a = (dx * ax + dy * ay + dz * az) * ease.x;
      const b = (dx * bx + dy * by + dz * bz) * ease.y;
      const e = (dx * cx + dy * cy + dz * cz) * ease.z;
      return out.set(a * ax + b * bx + e * cx, a * ay + b * by + e * cy, a * az + b * bz + e * cz);
    };
    let base: Part['base'] = null;
    // (and halfway in from its corners, over a desk: it can hang off both ends of one)
    for (let i = 0; i < (under.length ? 16 : 8); i++) {
      const o = i < 8 ? 1 : 0.42;
      const sx = i & 1 ? hx * o : -hx * o;
      const sy = i & 2 ? hy : -hy;
      const sz = i & 4 ? hz * o : -hz * o;
      const rx = sx * ax + sy * bx + sz * cx;
      const ry = sx * ay + sy * by + sz * cy;
      const rz = sx * az + sy * bz + sz * cz;
      let f = this.floorAt(c.x + rx, c.z + rz);
      let on: Part['base'] = null;
      for (const b of under) {
        const lo = b.box.min;
        const hi = b.box.max;
        if (hi.y <= f || c.x + rx < lo.x || c.x + rx > hi.x || c.z + rz < lo.z || c.z + rz > hi.z || hi.y - c.y - ry > far) continue;
        f = hi.y;
        on = b;
      }
      if (f < -50) continue;
      const in_ = f + this.lie(p) - (c.y + ry);
      // (further in than it could have come since the last look: that corner's down past the edge of it, not on it)
      if (in_ < -0.012 || in_ > far) continue;
      n++;
      base ??= on;
      deep = Math.max(deep, in_);
      const vy = v.y + W.z * rx - W.x * rz;
      if (vy >= 0) continue;
      hit = Math.max(hit, -vy);
      // Up at that corner: a little of it back if it came down hard
      const T = turn(-rz, 0, rx, _t);
      const k = 1 + T.z * rx - T.x * rz;
      const j = (-vy * (vy < -2.2 ? 1.2 : 1)) / k;
      v.y += j;
      W.addScaledVector(T, j);
      // And dragging along it
      const vx = v.x + W.y * rz - W.z * ry;
      const vz = v.z + W.x * ry - W.y * rx;
      const slip = Math.hypot(vx, vz);
      if (slip < 1e-3) continue;
      const tx = -vx / slip;
      const tz = -vz / slip;
      const D = turn(ry * tz, rz * tx - rx * tz, -ry * tx, _t);
      const q = 1 + (D.y * rz - D.z * ry) * tx + (D.x * ry - D.y * rx) * tz;
      const g = Math.min(j * 0.6, slip / q);
      v.x += tx * g;
      v.z += tz * g;
      W.addScaledVector(D, g);
    }
    if (!n) return;
    c.y += deep;
    if (hit > (p.on === 0 ? 1.8 : 3)) this.onLand?.(p, hit);
    p.on += dt;
    const slow = Math.exp(-dt * (1.6 + p.on * 1.8));
    W.multiplyScalar(slow);
    v.x *= slow;
    v.z *= slow;
    // Hardly moving, and for long enough: that's where it lies
    p.calm = v.lengthSq() < 0.09 && W.lengthSq() < 0.3 && mid > -50 ? p.calm + dt : 0;
    if (p.calm < 0.22 && p.on < 4) return;
    p.base = base;
    v.set(0, 0, 0);
    p.state = REST;
    this.rested.push(p);
  }

  private readonly unders: { box: THREE.Box3; disabled?: boolean }[] = [];

  /** (No two of them lie at quite the same height, or they'd fight over which is on top.) */
  private lie(p: Part): number {
    return 0.004 + (p.i % 7) * 0.0045;
  }

  dispose(): void {
    for (const k of this.kinds.values()) for (const m of k.meshes) m.dispose();
  }
}
