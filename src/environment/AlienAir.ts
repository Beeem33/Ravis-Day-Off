import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from '../core/mergeVertices';

/**
 * AlienAir — what the alien levels' light and air are made of, shared by
 * everything in them for next to nothing:
 *
 *  - The haze isn't one flat colour: it's brighter toward the low star and
 *    down near the ground, so whatever stands between him and it stands out
 *    dark against it; and a mist lies on the ground.
 *  - Everything that glows (ponds, fungus, bulbs, crystals) is painted into
 *    one map from above, and whatever's near it is lit by it: hundreds of
 *    lights for the price of two texture reads.
 *  - Leaves and grass move in the wind, and let the star's light through.
 */
export const AIR = {
  uAirT: { value: 0 },
  /** 1 out under the sky, 0 under water or in rock. */
  uAirOn: { value: 0 },
  /** Which way the star is. */
  uAirSun: { value: new THREE.Vector3(-0.28, 0.36, -0.89).normalize() },
  /** What it adds to the haze toward it, and what lies along the ground (display colours, not linear). */
  uAirStar: { value: new THREE.Vector3(0.2, 0.27, 0.42) },
  uAirLow: { value: new THREE.Vector3(0.03, 0.045, 0.07) },
  /** The haze's own colour (display), as the fog has it. */
  uHaze: { value: new THREE.Vector3() },
  /** The mist: how thick, and the height it lies at. */
  uMistK: { value: 0 },
  uMistY: { value: 0 },
  uGlowMap: { value: null as THREE.Texture | null },
  uGlowH: { value: null as THREE.Texture | null },
  /** The map's corner (x, z) and one over its size. */
  uGlowBox: { value: new THREE.Vector4(0, 0, 1, 1) },
  uGlowK: { value: 0 },
  /** 1 in the cave: the haze there takes the colour of whatever's glowing by it, and lies on the floor. */
  uCave: { value: 0 },
  /** How bright the light baked on the rock is (a slow breathing). */
  uBakeK: { value: 1 },
  /** The suit's lamp in the haze: which way it's pointing, and its colour times its strength. */
  uBeamDir: { value: new THREE.Vector3(0, 0, -1) },
  uBeamC: { value: new THREE.Vector3() }
};

/** The haze's colour that way, over its own: used by the sky too, so the walls melt into it. */
export const AIR_TINT = `
  uniform vec3 uAirSun; uniform vec3 uAirStar; uniform vec3 uAirLow;
  vec3 airTint(vec3 d) {
    float s = max(dot(d, uAirSun), 0.0);
    float low = 1.0 - smoothstep(-0.05, 0.4, d.y);
    return uAirStar * (s * s * 0.3 + pow(s, 7.0) * 0.75) + uAirLow * low;
  }
  // Up from the horizon it goes dark, the sky's way: so high rock far off goes into the night behind it, not a pale slab against it
  vec3 airUp(vec3 c, vec3 d, float k) { return mix(c, vec3(0.012, 0.012, 0.05), smoothstep(0.02, 0.62, d.y) * k); }`;

interface AirOpts {
  /** Metres its top moves in the wind for each metre it stands up, squared off toward the ground. */
  sway?: number;
  /** Instances shrink away to nothing by this far off (m). */
  fade?: number;
  /** How much of the star's light comes through it from behind. */
  back?: number;
  /** Per vertex: `lum`, how much it glows in its own colour. */
  lum?: boolean;
  /** Per vertex: `kind` 0 is leaf, in the instance's colour; 1 wood (its own colour and `bark`'s grain, light running up the cracks); 2 anything else, its own colour. */
  bark?: THREE.Texture;
  /** How much of the ground's light is thrown on it (1 if not said). */
  glow?: number;
  /** It's one of the plain ones (Lambert), and lit all the same. */
  plain?: boolean;
  /** Makes its own light: none of the ground's thrown on it. */
  own?: boolean;
  /** Growth on whatever faces up. */
  moss?: THREE.Color;
  /** The cave's rock (and what's made of it): `map` is its height, its wet patches and its threads; its light baked in, per vertex or per instance (`bake`, `bakeDir`). */
  rock?: boolean;
}

/** Where triplanar() (Level16Builder) puts the texture on. */
export const TP_MAP = '#ifdef USE_MAP\n diffuseColor *= tpSample(map, tpScale);\n#endif';
const done = new WeakSet<THREE.Material>();

/** This one sees to its own air: left alone by airOn. */
export const ownAir = (mat: THREE.Material): void => void done.add(mat);

/** The alien air on a material, over whatever else has been done to its shader. */
export function air<M extends THREE.Material>(mat: M, o: AirOpts = {}): M {
  if (done.has(mat)) return mat;
  done.add(mat);
  const lit = (mat as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial || !!o.plain;
  const add = mat.blending === THREE.AdditiveBlending;
  // (its bumps are its own picture's: read once, for both)
  const std = mat as unknown as THREE.MeshStandardMaterial;
  const once = !!std.map && std.map === std.bumpMap;
  const was = mat.onBeforeCompile;
  const wasKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    was.call(mat, sh, r);
    Object.assign(sh.uniforms, AIR);
    if (o.bark) sh.uniforms.barkMap = { value: o.bark };
    if (o.moss) sh.uniforms.uMoss = { value: o.moss };
    const vars = `varying vec3 vAirW;\n${o.rock ? 'varying vec3 vBake; varying vec3 vBakeDir;' : ''}\n${o.lum || o.bark ? 'varying float vLum; varying float vKind; varying float vSeed;' : ''}`;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uAirT;\n${vars}\n${o.lum || o.bark ? 'attribute float lum;' : ''}\n${o.bark ? 'attribute float kind;' : ''}\n${o.rock ? 'attribute vec3 bake; attribute vec3 bakeDir;' : ''}`
      )
      .replace('#include <color_vertex>', `#include <color_vertex>\n${o.bark ? 'vColor.rgb = mix(vColor.rgb, color.rgb, step(0.5, kind));' : ''}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 airAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 airAt = modelMatrix[3].xyz;
        #endif
        ${o.rock ? 'vBake = bake; vBakeDir = bakeDir;' : ''}
        ${o.lum || o.bark ? 'vLum = lum; vSeed = fract(airAt.x * 0.37 + airAt.z * 0.73); vKind = ' + (o.bark ? 'kind' : '0.0') + ';' : ''}
        ${
          o.sway
            ? `{
          float airH = max(transformed.y, 0.0);
          float airG = 0.6 + 0.4 * sin(uAirT * 0.31 + airAt.x * 0.05 + airAt.z * 0.04);
          transformed.x += (sin(uAirT * 1.3 + airAt.x * 0.4 + airAt.z * 0.25 + airH * 0.5) + 0.4 * sin(uAirT * 2.9 + airAt.z + position.x * 3.0)) * airG * airH * ${o.sway.toFixed(4)};
          transformed.z += sin(uAirT * 1.1 + airAt.z * 0.5 + airH * 0.4) * airG * airH * ${(o.sway * 0.7).toFixed(4)};
        }`
            : ''
        }
        ${o.fade ? `transformed *= 1.0 - smoothstep(${(o.fade * 0.72).toFixed(1)}, ${o.fade.toFixed(1)}, distance(airAt, cameraPosition));` : ''}`
      )
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvAirW = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;');
    let f = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uAirT; uniform float uAirOn; uniform float uMistK; uniform float uMistY;
        uniform sampler2D uGlowMap; uniform sampler2D uGlowH; uniform vec4 uGlowBox; uniform float uGlowK;
        uniform float uCave; uniform vec3 uBeamDir; uniform vec3 uBeamC; ${o.rock ? 'uniform float uBakeK; float airWet;' : ''}
        ${o.bark ? 'uniform sampler2D barkMap;' : ''} ${o.moss ? 'uniform vec3 uMoss;' : ''}
        ${vars}
        ${AIR_TINT}`
      )
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
          // (the thickening kind of fog, as shaderPatches gives it)
          float airF = fogNear < -100000.0 ? 1.0 - exp(-fogFar * fogFar * vFogDepth * vFogDepth) : smoothstep(fogNear, fogFar, vFogDepth);
          ${o.lum ? 'airF *= 1.0 - 0.45 * min(vLum, 1.0);' : ''}
          ${
            add
              ? 'gl_FragColor.rgb *= 1.0 - airF;'
              : `vec3 airD = normalize(vAirW);
          vec3 airC = airUp(fogColor + airTint(airD) * uAirOn, airD, 0.93 * uAirOn);
          if (uCave > 0.0) {
            vec3 airQ = sqrt(texture2D(uGlowMap, (vAirW.xz + cameraPosition.xz - uGlowBox.xy) * uGlowBox.zw).rgb);
            airC += airQ * 0.17 * uCave;
          }
          float airM = max(uAirOn, uCave * 0.75) * uMistK * (1.0 - exp(-max(0.0, vFogDepth - 4.0) * 0.035)) * exp(-max(0.0, vAirW.y + cameraPosition.y - uMistY) * 0.5);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, airC, airF);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, airC * 1.25 + uAirLow * 0.6 * uAirOn, airM);
          float airL = smoothstep(0.86, 0.985, dot(airD, uBeamDir));
          gl_FragColor.rgb += uBeamC * airL * airL * (1.0 - exp(-vFogDepth * 0.11));`
          }
        #endif`
      );
    if (o.bark)
      f = f.replace(
        TP_MAP,
        `vec4 airLeaf = tpSample(map, tpScale);
        float airBark = tpSample(barkMap, tpScale * 1.5).r;
        float airWood = step(0.5, vKind) * step(vKind, 1.5);
        // (bumps: a leaf's, the bark's own, or none)
        tpH = mix(mix(airLeaf.r, airBark * 0.8, airWood), 0.5, step(1.5, vKind));
        diffuseColor *= mix(mix(airLeaf, vec4(vec3(airBark * 1.7), 1.0), airWood), vec4(1.0), step(1.5, vKind));`
      );
    if (o.rock)
      f = f
        .replace(
          TP_MAP,
          `vec4 airFine = tpSample(map, tpScale);
        tpH = airFine.r;
        vec4 airBig = tpSample(map, tpScale * 0.21);
        // Wet where water's found its way down it, and in its hollows; darker for it
        airWet = clamp(smoothstep(0.44, 0.6, airBig.g + (0.5 - airFine.r) * 0.35), 0.0, 1.0);
        diffuseColor.rgb *= (0.3 + 0.95 * airFine.r) * (0.5 + 0.9 * airBig.r) * (1.0 - 0.34 * airWet);`
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.17 + 0.3 * smoothstep(4.0, 16.0, vViewPosition.z), airWet);');
    if (once && !o.bark && !o.rock && !o.moss) f = f.replace(TP_MAP, '#ifdef USE_MAP\n vec4 airTex = tpSample(map, tpScale);\n diffuseColor *= airTex;\n tpH = airTex.r;\n#endif');
    if (o.moss)
      f = f.replace(
        TP_MAP,
        `${TP_MAP}
        {
          float mUp = smoothstep(0.45, 0.85, normalize(vTpNrm).y + (tpSample(map, tpScale * 0.35).r - 0.5) * 0.9);
          // (patches of it lighter and darker, far bigger than the grain: no two stretches of wall alike)
          diffuseColor.rgb *= 0.45 + 1.5 * tpSample(map, tpScale * 0.11).g;
          diffuseColor.rgb = mix(diffuseColor.rgb, uMoss * (0.5 + diffuseColor.r), mUp * 0.75);
        }`
      );
    if (lit) {
      f = f.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 airP = vAirW + cameraPosition;
          vec2 airUv = (airP.xz - uGlowBox.xy) * uGlowBox.zw;
          float airH = texture2D(uGlowH, airUv).r * 64.0 - 34.0;
          ${
            o.rock
              ? `// What's been laid on it by everything glowing near: from its own side, over the rock's own relief; and shining back off the wet
          vec3 bN = inverseTransformDirection(normal, viewMatrix);
          vec3 bD = normalize(vBakeDir + vec3(1e-4));
          float bW = dot(bN, bD) * 0.5 + 0.5;
          totalEmissiveRadiance += diffuseColor.rgb * vBake * uBakeK * bW * bW * 1.5;
          float bS = pow(max(dot(reflect(normalize(vAirW), bN), bD), 0.0), 14.0);
          totalEmissiveRadiance += vBake * uBakeK * bS * airWet * 0.2;
          // Threads of whatever it is, growing out from the lights through the rock
          float bT = 1.0 - smoothstep(0.0, 0.055, abs(airBig.b - 0.5));
          float bL = dot(vBake, vec3(0.333));
          totalEmissiveRadiance += vBake * uBakeK * bT * smoothstep(0.1, 0.7, bL) * (0.4 + 0.6 * sin(uAirT * 0.9 + airP.z * 1.3 + airP.y * 2.0) * sin(uAirT * 0.37 + airP.x)) * 0.55;`
              : ''
          }
          ${o.own || o.rock ? '' : 'totalEmissiveRadiance += (diffuseColor.rgb + 0.02) * texture2D(uGlowMap, airUv).rgb * uGlowK * ' + (o.glow ?? 1).toFixed(2) + ' * exp(-abs(airP.y - airH) * 0.42);'}
          ${o.lum ? 'float airFace = abs(dot(normalize(vNormal), normalize(vViewPosition)));\n          totalEmissiveRadiance += vColor.rgb * vLum * (0.3 + 0.75 * airFace * airFace) * (0.75 + 0.25 * sin(uAirT * 1.2 + vSeed * 40.0));' : ''}
          ${
            o.bark
              ? `// The light in the wood: running up the cracks, in some trees and not others
          float airRun = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(airP.y * 1.7 - uAirT * 1.4 + vSeed * 30.0), 3.0);
          totalEmissiveRadiance += vec3(0.04, 0.6, 0.75) * airWood * step(0.5, vSeed) * (1.0 - smoothstep(0.05, 0.13, airBark)) * airRun * exp(-vFogDepth * 0.05) * (1.0 - smoothstep(1.0, 3.6, airP.y - airH));`
              : ''
          }
        }`
      );
      if (o.rock)
        f = f.replace('#include <opaque_fragment>', '// (his own lamp, straight back at him off the wet: a sheen, not sparks)\noutgoingLight -= reflectedLight.directSpecular * 0.8;\noutgoingLight = min(outgoingLight, vec3(3.0));\n#include <opaque_fragment>');
      if (o.back)
        f = f.replace(
          '#include <opaque_fragment>',
          `{
          ${o.bark ? '// (no shine on a leaf or on bark)\n          outgoingLight -= reflectedLight.directSpecular * 0.88;' : ''}
          float airB = pow(max(dot(normalize(vAirW), uAirSun), 0.0), 3.0) * uAirOn;
          float airE = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
          outgoingLight += diffuseColor.rgb * uAirStar * airB * (0.25 + airE * airE * 2.2) * ${o.back.toFixed(2)}${o.bark ? ' * step(vKind, 0.5)' : ''};
        }
        #include <opaque_fragment>`
        );
    }
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `${wasKey.call(mat)}|air${o.sway ?? 0},${o.fade ?? 0},${o.back ?? 0},${o.lum ? 1 : 0}${o.bark ? 1 : 0}${o.moss ? 1 : 0}${o.own ? 1 : 0}${o.glow ?? 1}${o.rock ? 1 : 0}${add ? 1 : 0}${lit ? 1 : 0}${once ? 1 : 0}`;
  mat.needsUpdate = true;
  return mat;
}

/** The alien air on everything under `root` that has fog on it, bar what hangs off `skip`. */
export function airOn(root: THREE.Object3D, skip?: THREE.Object3D): void {
  if (root === skip) return;
  const m = (root as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (m)
    for (const x of Array.isArray(m) ? m : [m])
      if ((x as THREE.MeshStandardMaterial).fog && !(x as THREE.ShaderMaterial).isShaderMaterial && x.visible) air(x);
  for (const c of root.children) airOn(c, skip);
}

// ================================================================ the glow map

export interface Glow {
  x: number;
  z: number;
  /** How far its light reaches. */
  r: number;
  color: number;
  /** 0..1. */
  k: number;
  /** Threads of light in the ground, spreading from it. */
  veins?: number;
}

/**
 * The map of everything that glows, seen from above, and the height of the
 * ground under it. Drawn once; nothing to do each frame.
 */
export function paintGlow(box: { x0: number; x1: number; z0: number; z1: number }, glows: Glow[], height: (x: number, z: number) => number, px = 5): () => void {
  const w = box.x1 - box.x0;
  const d = box.z1 - box.z0;
  const c = document.createElement('canvas');
  c.width = Math.min(2048, Math.round(w * px));
  c.height = Math.min(2048, Math.round(d * px));
  const sx = c.width / w;
  const sz = c.height / d;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  const col = new THREE.Color();
  for (const l of glows) {
    col.set(l.color);
    const rgb = `${Math.round(col.r ** (1 / 2.2) * 255)},${Math.round(col.g ** (1 / 2.2) * 255)},${Math.round(col.b ** (1 / 2.2) * 255)}`;
    g.save();
    g.translate((l.x - box.x0) * sx, (l.z - box.z0) * sz);
    g.scale(sx, sz);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, l.r);
    gr.addColorStop(0, `rgba(${rgb},${l.k})`);
    gr.addColorStop(0.25, `rgba(${rgb},${l.k * 0.55})`);
    gr.addColorStop(0.6, `rgba(${rgb},${l.k * 0.16})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(-l.r, -l.r, l.r * 2, l.r * 2);
    for (let v = 0; v < (l.veins ?? 0); v++) {
      let a = Math.random() * 6.28;
      let x = Math.cos(a) * l.r * 0.12;
      let z = Math.sin(a) * l.r * 0.12;
      const n = 7 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++) {
        const s = (l.r / n) * (0.5 + Math.random() * 0.5);
        a += (Math.random() - 0.5) * 1.1;
        const nx = x + Math.cos(a) * s;
        const nz = z + Math.sin(a) * s;
        g.strokeStyle = `rgba(${rgb},${0.5 * l.k * (1 - i / n)})`;
        g.lineWidth = 0.22 * (1 - i / n) + 0.1;
        g.beginPath();
        g.moveTo(x, z);
        g.lineTo(nx, nz);
        g.stroke();
        x = nx;
        z = nz;
      }
    }
    g.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const nx = 128;
  const nz = 256;
  const h = new Uint8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const y = height(box.x0 + ((i + 0.5) / nx) * w, box.z0 + ((j + 0.5) / nz) * d);
      h[(j * nx + i) * 4] = Math.max(0, Math.min(255, Math.round(((y + 34) / 64) * 255)));
    }
  const hm = new THREE.DataTexture(h, nx, nz, THREE.RGBAFormat);
  hm.magFilter = hm.minFilter = THREE.LinearFilter;
  hm.needsUpdate = true;
  AIR.uGlowMap.value = map;
  AIR.uGlowH.value = hm;
  AIR.uGlowBox.value.set(box.x0, box.z0, 1 / w, 1 / d);
  return () => {
    map.dispose();
    hm.dispose();
    if (AIR.uGlowMap.value === map) clearAir();
  };
}

let black: THREE.DataTexture | null = null;
/** Out of the alien levels: nothing of theirs left on anything that's used elsewhere too. */
export function clearAir(): void {
  if (!black) {
    black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    black.needsUpdate = true;
  }
  AIR.uGlowMap.value = AIR.uGlowH.value = black;
  AIR.uAirOn.value = AIR.uGlowK.value = AIR.uMistK.value = AIR.uCave.value = 0;
  AIR.uBeamC.value.set(0, 0, 0);
}

// ================================================================ fewer, fuller meshes

/** One part of a plant: its colour, how much it glows, and whether it's wood. Ready to merge. */
export function part(g: THREE.BufferGeometry, color: number | ((p: THREE.Vector3, c: THREE.Color) => void), lum: number | ((p: THREE.Vector3) => number) = 0, kind = 0): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (!n.getAttribute('normal')) n.computeVertexNormals();
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
  const p = n.getAttribute('position') as THREE.BufferAttribute;
  const cs = new Float32Array(p.count * 3);
  const ls = new Float32Array(p.count);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (typeof color === 'number') c.set(color);
    else color(v, c);
    c.toArray(cs, i * 3);
    ls[i] = typeof lum === 'number' ? lum : lum(v);
  }
  n.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  n.setAttribute('lum', new THREE.BufferAttribute(ls, 1));
  n.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(p.count).fill(kind), 1));
  return n;
}

/** Parts as one, corners shared. */
export function whole(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeVertices(mergeGeometries(parts, false)!, 1e-4);
  g.computeBoundingSphere();
  return g;
}

/**
 * Everything standing still under `root` with the same material, as one mesh
 * under it: a body of a hundred and forty parts drawn as a dozen. What's in
 * `keep` stays its own; `hits` (what shots can strike) is kept up to date.
 */
export function fold(root: THREE.Object3D, keep: THREE.Object3D[] = [], hits?: THREE.Object3D[]): void {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.Mesh[]>();
  const walk = (o: THREE.Object3D): void => {
    if (keep.includes(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m.material) && m.visible && m.material.visible) {
      const l = by.get(m.material) ?? [];
      l.push(m);
      by.set(m.material, l);
    }
    for (const c of o.children) walk(c);
  };
  for (const c of root.children) walk(c);
  for (const [mat, list] of by) {
    if (list.length < 2) continue;
    const uv = list.every((m) => m.geometry.getAttribute('uv'));
    const color = (mat as THREE.MeshStandardMaterial).vertexColors;
    const geos = list.map((m) => {
      let g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      if (g.index) g = g.toNonIndexed();
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      if (color && !g.getAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
      for (const k of Object.keys(g.attributes)) if (!(k === 'position' || k === 'normal' || (k === 'uv' && uv) || (k === 'color' && color))) g.deleteAttribute(k);
      return g;
    });
    const one = mergeGeometries(geos, false);
    if (!one) continue;
    const mesh = new THREE.Mesh(mergeVertices(one, 1e-4), mat);
    mesh.userData = { ...list[0].userData };
    mesh.renderOrder = list[0].renderOrder;
    let hit = false;
    for (const m of list) {
      const k = hits ? hits.indexOf(m) : -1;
      if (k >= 0) {
        hits!.splice(k, 1);
        hit = true;
      }
      // (a mesh with things hung on it stays, as a bare node)
      if (m.children.length) {
        const n = new THREE.Group();
        n.position.copy(m.position);
        n.quaternion.copy(m.quaternion);
        n.scale.copy(m.scale);
        n.add(...m.children);
        m.parent!.add(n);
      }
      m.removeFromParent();
    }
    root.add(mesh);
    if (hit) hits!.push(mesh);
  }
}

/**
 * Plain materials that are the same as each other in all but name made the
 * one: furniture built a piece at a time has a new one for every knob. (Not
 * those that glow, or are seen through, or have a picture on: something may
 * be turning those up and down.)
 */
export function oneOfEach(root: THREE.Object3D): void {
  const by = new Map<string, THREE.Material>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
    if (!m || Array.isArray(m) || !m.isMeshStandardMaterial || m.transparent || m.emissive.getHex() || Object.values(m).some((v) => (v as THREE.Texture)?.isTexture)) return;
    const k = [m.type, m.color.getHex(), m.roughness, m.metalness, m.side, m.vertexColors, m.flatShading, m.clearcoat, m.clearcoatRoughness, m.sheen, m.envMapIntensity, m.polygonOffset, m.depthWrite, m.visible].join();
    const one = by.get(k);
    if (one) (o as THREE.Mesh).material = one;
    else by.set(k, m);
  });
}

/**
 * Everything under each node that shares a material, as one mesh: a crawler
 * built of a hundred and more little parts drawn as a third as many (each
 * node still its own, to be moved).
 */
export function foldNodes(root: THREE.Object3D, keep: Set<THREE.Object3D>): void {
  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => nodes.push(o));
  for (const node of nodes) {
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of node.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !(m.material as THREE.Material).visible || m.children.length || keep.has(m) || Array.isArray(m.material)) continue;
      const list = byMat.get(m.material as THREE.Material) ?? [];
      list.push(m);
      byMat.set(m.material as THREE.Material, list);
    }
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        m.updateMatrix();
        let g = m.geometry.clone().applyMatrix4(m.matrix);
        if (g.index) g = g.toNonIndexed();
        const n = g.getAttribute('position').count;
        if (!g.getAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
        return g;
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      for (const m of list) node.remove(m);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = false;
      mesh.renderOrder = list[0].renderOrder;
      mesh.userData = { ...list[0].userData };
      node.add(mesh);
    }
  }
}
