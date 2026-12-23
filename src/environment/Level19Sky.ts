import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm } from './Level16Builder';
import { SEA_GLSL, seaTile } from '../fx/SeaTile';

/**
 * Level19Sky — everything outside the boss's plane, for the fall: the sky
 * and its sun, the sea four kilometres down with islands in it, two decks of
 * cloud to fall through, the aircraft that cross the fall (the boss's own
 * widebody going away nose-down above, airliners and a turboprop below),
 * the gulls, and the parachutes.
 *
 * Scale is real: metres, the sea at y = 0, Ravi leaving the door at 4 km.
 * The haze is the scene's FogExp2; the shaders here that draw their own
 * colour (sky, sea, clouds) work the same haze out for themselves so the
 * horizon is one colour whatever it is made of.
 */

export const SUN_DIR = new THREE.Vector3(-0.42, 0.62, -0.66).normalize();
export const HAZE = new THREE.Color(0xbfd3e2);
export const HAZE_DENSITY = 0.000105;
export const ZENITH = new THREE.Color(0x2c64ab);

const HAZE_GLSL = /* glsl */ `
  uniform vec3 uHaze;
  uniform float uHazeDensity;
  vec3 haze(vec3 col, float d) {
    float f = 1.0 - exp(-uHazeDensity * uHazeDensity * d * d);
    return mix(col, uHaze, clamp(f, 0.0, 1.0));
  }
`;

// ================================================================ sky

/**
 * The sky: a dome kept centred on the camera, deep blue overhead down to the
 * pale haze at the horizon, and below the horizon the haze itself (the sea
 * fades into it long before the dome is reached). The sun is a hot disc
 * with a wide soft bloom round it, stronger toward the horizon.
 */
export function skyDome(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: ZENITH.clone() },
      uHorizon: { value: HAZE.clone() },
      uSun: { value: SUN_DIR.clone() },
      uBright: { value: 1 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uSun;
      uniform float uBright;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, -1.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(clamp(up, 0.0, 1.0), 0.55));
        // A little warmth low down toward the sun's side
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.86, 0.62) * pow(s, 6.0) * 0.18 * (1.0 - clamp(up, 0.0, 1.0));
        col += vec3(1.0, 0.95, 0.85) * (pow(s, 64.0) * 0.55 + pow(s, 900.0) * 6.0);
        if (up < 0.0) col = mix(col, uHorizon, clamp(-up * 6.0, 0.0, 1.0));
        gl_FragColor = vec4(col * uBright, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 24), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  m.name = 'sky';
  return m;
}

// ================================================================ sea

/**
 * The sea: one huge quad, coloured per pixel off a real wave spectrum laid
 * over it at five sizes (see SeaTile) — the deep's own blue looking down,
 * the sky in it toward the horizon, the sun a road of glitter that breaks
 * into single sparks close to; wind patches and the clouds' shadows moving
 * over it, white water where the crests fold. Inside `uShoals` (the
 * islands' reefs) the bottom comes up and shows through, bluer the deeper.
 */
export function ocean(shoals: THREE.Vector4[]): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uTile: { value: seaTile() },
      uSun: { value: SUN_DIR.clone() },
      uHaze: { value: HAZE.clone() },
      uHazeDensity: { value: HAZE_DENSITY },
      uDeep: { value: new THREE.Color(0x04334f) },
      uSky: { value: ZENITH.clone() },
      uShoals: { value: shoals.slice(0, 12).concat(Array.from({ length: Math.max(0, 12 - shoals.length) }, () => new THREE.Vector4(0, 0, 0, 0))) }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSun, uDeep, uSky;
      uniform vec4 uShoals[12];
      varying vec3 vWorld;
      ${HAZE_GLSL}
      ${SEA_GLSL}
      float hsh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float vnoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hsh(i), hsh(i + vec2(1.0, 0.0)), f.x), mix(hsh(i + vec2(0.0, 1.0)), hsh(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm3(vec2 p) { return vnoise(p) * 0.57 + vnoise(p * 2.13 + 7.7) * 0.29 + vnoise(p * 4.41 + 3.1) * 0.14; }
      void main() {
        vec2 p = vWorld.xz;
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 v = toCam / dist;
        // A pixel's width on the water (as far off, on its own)
        float fp = max(length(dFdx(p)), length(dFdy(p)));

        // Shallow water over the reefs, fading out to the deep
        float sh = 0.0;
        for (int i = 0; i < 12; i++) {
          vec4 s = uShoals[i];
          if (s.w <= 0.0) continue;
          vec2 q = p - s.xy;
          if (dot(q, q) > s.w * s.w * 3.4) continue;
          // Not rings: the shallows go out further off the bays and the points, broken up along their edge
          vec2 a = normalize(q + 0.001);
          float wob = 1.0 + 0.55 * (vnoise(a * 1.9 + float(i) * 3.7) - 0.5) + 0.42 * (fbm3(p * 0.0045 + float(i)) - 0.5);
          sh = max(sh, 1.0 - smoothstep(s.z, s.w, length(q) / wob));
        }

        // The wind on it: gusts darkening one stretch and leaving the next slick; less of it in a lagoon
        float gust = fbm3(p * vec2(0.00115, 0.0019) + uTime * 0.004);
        float streak = fbm3(vec2(dot(p, vec2(0.95, 0.31)) * 0.0011, dot(p, vec2(-0.31, 0.95)) * 0.0105));
        float wind = (0.62 + 0.62 * gust + 0.2 * (streak - 0.5)) * (1.0 - 0.6 * smoothstep(0.25, 0.9, sh));
        Sea w = seaAt(p, fp, wind);
        vec3 n = normalize(vec3(-w.g.x, 1.0, -w.g.y));

        // Down into it. The deep: nearly all of what comes back up is blue
        vec3 deep = uDeep * (0.86 + 0.28 * fbm3(p * 0.00042 + 3.0));
        // Where there's a bottom: sand and dark reef, its light going red first, then green, the deeper it is
        float depth = 1.5 + 34.0 * pow(1.0 - sh, 1.55) + 1.6 * fbm3(p * 0.013 + 20.0);
        float reef = smoothstep(0.5, 0.68, fbm3(p * 0.021 + 11.0)) * smoothstep(0.35, 0.62, sh) * (1.0 - smoothstep(0.86, 0.97, sh));
        float lumps = fbm3(p * 0.07 + 5.0);
        vec3 bed = mix(vec3(0.60, 0.55, 0.41), vec3(0.10, 0.115, 0.07), reef * (0.6 + 0.4 * lumps));
        // (the light focused by the waves, playing over it)
        float near = 1.0 - smoothstep(20.0, 220.0, dist);
        float caus = pow(1.0 - abs(vnoise(p * 0.55 + vec2(uTime * 0.5, 0.0) + w.g * 6.0) + vnoise(p * 0.63 - vec2(0.0, uTime * 0.45)) - 1.0), 7.0);
        bed *= 1.0 + (caus * 1.3 - 0.25) * near * exp(-depth * 0.12);
        vec3 through = exp(-depth * vec3(0.30, 0.052, 0.038) * (1.0 + 1.0 / max(v.y, 0.35)));
        vec3 scatter = mix(deep, vec3(0.012, 0.16, 0.20), smoothstep(0.02, 0.6, sh) * 0.75);
        vec3 body = mix(scatter, bed * vec3(0.86, 0.95, 0.98), through * step(0.0001, sh));
        // The clouds between it and the sun
        float shade = smoothstep(0.52, 0.74, fbm3(p * 0.00062 + vec2(uTime * 0.0035, 2.0)));
        // Light through the tops of the waves, on the side away from the sun
        float crest = max(w.h, 0.0) * (0.35 + 0.65 * pow(max(dot(-v.xz, uSun.xz), 0.0), 2.0));
        body += vec3(0.0, 0.040, 0.042) * crest * (1.0 - smoothstep(150.0, 1600.0, dist));
        body *= 1.0 - 0.3 * shade;

        // The sky in it (rougher water reflects from higher up)
        vec3 r = reflect(-v, n);
        float up = clamp(abs(r.y) + sqrt(w.rough) * 0.75, 0.0, 1.0);
        vec3 skyC = mix(uHaze, uSky, pow(up, 0.55)) * (1.0 - 0.1 * shade);
        float fres = seaFresnel(max(dot(n, v), 0.02), w.rough);
        vec3 col = mix(body, skyC, fres);
        float glit = seaGlitter(w.g, v, uSun, w.rough);
        col += vec3(1.0, 0.93, 0.78) * min(glit * 1.5, 5.0) * (1.0 - 0.8 * shade);

        // White water: where the crests are folding over, in the gusts; torn up by the chop; and old foam, thin, behind it
        float torn = texture2D(uTile, p / 13.0 + uTime * 0.02).b * 0.6 + texture2D(uTile, p.yx / 4.1 - uTime * 0.03).b * 0.4;
        float brk = w.fold + (gust - 0.5) * 0.42 + (torn - 0.5) * 0.35 * (1.0 - smoothstep(0.5, 6.0, fp));
        float caps = smoothstep(0.42, 0.56, brk) + 0.3 * smoothstep(0.3, 0.5, brk) * smoothstep(0.45, 0.62, torn);
        caps *= (1.0 - smoothstep(0.2, 0.7, sh)) * (1.0 - smoothstep(3.0, 14.0, fp));
        // Surf: it breaks along the outside of the reef, a line of it here and a gap there, another rolling in behind
        float ragged = sh + 0.05 * (fbm3(p * 0.03 + 9.0) - 0.5) + 0.012 * sin(uTime * 0.5 + p.x * 0.01);
        float surf = (1.0 - smoothstep(0.0, 0.035, abs(ragged - 0.8))) + 0.7 * (1.0 - smoothstep(0.0, 0.02, abs(ragged - 0.88 - 0.02 * sin(uTime * 0.37 + p.y * 0.012))));
        surf *= smoothstep(0.42, 0.6, vnoise(p * 0.0085 + 4.0)) * smoothstep(0.3, 0.56, torn + 0.12 * (1.0 - near));
        float white = clamp(caps * 0.85 + surf * 0.8, 0.0, 0.92);
        col = mix(col, vec3(0.86, 0.91, 0.94) * (1.0 - 0.22 * shade), white);

        col = haze(col, dist);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  // Rings out from under the camera, wherever that is, each a half as far again as the last: one great
  // quad, seen from just over the water, ran out of numbers to say where on it a pixel was
  const AROUND = 72;
  const pos: number[] = [0, 0, 0];
  const idx: number[] = [];
  let rings = 0;
  for (let r = 0.8; r < 150000; r *= 1.4) {
    for (let a = 0; a < AROUND; a++) pos.push(Math.cos((a / AROUND) * Math.PI * 2) * r, 0, Math.sin((a / AROUND) * Math.PI * 2) * r);
    for (let a = 0; a < AROUND; a++) {
      const out = 1 + rings * AROUND + a;
      const next = 1 + rings * AROUND + ((a + 1) % AROUND);
      if (rings === 0) idx.push(0, next, out);
      else idx.push(out - AROUND, next - AROUND, out, next - AROUND, next, out);
    }
    rings++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.onBeforeRender = (_r, _s, camera): void => {
    m.position.set(camera.matrixWorld.elements[12], m.position.y, camera.matrixWorld.elements[14]);
    m.updateMatrixWorld(true);
  };
  m.name = 'sea';
  return m;
}

// ================================================================ islands

export interface IslandSite {
  x: number;
  z: number;
  /** Radius of the land at the waterline. */
  r: number;
  /** Height of its peak. */
  h: number;
  seed: number;
}

/** Height of an island's land above the sea at a point, metres (negative off it). */
export function islandHeight(s: IslandSite, x: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const a = Math.atan2(dz, dx);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // The coast: big bays and points, and a finer crinkle along it
  const wob = 1 + 0.28 * fbm(ca * 1.7 + s.seed, sa * 1.7 - s.seed, 3) + 0.07 * fbm(ca * 6.3 + s.seed * 3, sa * 6.3 - s.seed, 2);
  const k = Math.hypot(dx, dz) / (s.r * wob);
  if (k > 1.25) return -4;
  // How much beach each stretch of the coast has: wide strands round the bays, none where a headland
  // comes right down to the water
  const bw = THREE.MathUtils.clamp(0.5 + 1.1 * fbm(ca * 2.6 - s.seed * 1.7, sa * 2.6 + s.seed, 3), 0, 1);
  const headland = 1 + (1 - bw) * 1.8 * THREE.MathUtils.smoothstep(k, 0.55, 0.97);
  // Rain's cut valleys down it, with sharp spurs between them, and gullies down those
  const spur = 1 - Math.min(1, Math.abs(fbm(dx / (s.r * 0.36) + s.seed * 2, dz / (s.r * 0.36) - s.seed, 3)) * 2.7);
  const gully = 1 - Math.min(1, Math.abs(fbm(dx / (s.r * 0.1) - s.seed, dz / (s.r * 0.1) + s.seed * 3, 3)) * 2.4);
  const cut = 0.5 + 0.62 * Math.pow(spur, 1.4) + 0.2 * gully * THREE.MathUtils.smoothstep(k, 0.05, 0.3);
  const hill = Math.pow(Math.max(0, 1 - k), 1.6) * s.h * (0.75 + 0.5 * fbm(dx / 180 + s.seed, dz / 180, 4)) * headland * cut;
  const k0 = 0.97 - 0.22 * bw;
  // The sand: a strand of it, humped into low dunes at the back
  const dune = 1 + 0.35 * fbm(dx / 40 + s.seed, dz / 40 - s.seed, 2);
  const beach = (1 - THREE.MathUtils.smoothstep(k, k0, 1.05)) * (2.0 + 1.6 * bw) * dune;
  return Math.max(hill, beach) - THREE.MathUtils.smoothstep(k, 0.98, 1.2) * 6;
}

/**
 * What's on an island, worked out per pixel: forest, crown by crown, each
 * lit as the round thing it is and dark down between them; open grass here
 * and there in it; rock where it's too steep to hold any, banded; the edge
 * of the trees ragged along the back of the sand and shading it. Crowns too
 * small to be told apart from where it's seen go into their average.
 */
let land: THREE.MeshStandardMaterial | null = null;
function islandMaterial(): THREE.MeshStandardMaterial {
  if (land) return land;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLand; varying float vLand; varying vec3 vIs; varying vec3 vIn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = aLand; vIs = position; vIn = normal;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying float vLand; varying vec3 vIs; varying vec3 vIn;
        vec2 iLean = vec2(0.0);
        vec2 ih2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
        float ih(vec2 p) { return ih2(p).x; }
        float in2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(ih(i), ih(i + vec2(1, 0)), f.x), mix(ih(i + vec2(0, 1)), ih(i + vec2(1, 1)), f.x), f.y); }
        float ifb(vec2 p) { return in2(p) * 0.55 + in2(p * 2.13 + 7.7) * 0.29 + in2(p * 4.41 + 3.1) * 0.16; }
        // The crown over a point: how high up it (0 between them .. 1 its top), which way it falls away there, whose it is
        vec4 crowns(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec4 best = vec4(0.0);
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
            vec2 o = vec2(float(x), float(y));
            vec2 h = ih2(i + o);
            vec2 d = f - o - 0.5 - (h - 0.5) * 0.8;
            float r = 0.62 + 0.3 * fract(h.x * 17.3 + h.y * 5.1);
            float t = 1.0 - dot(d, d) / (r * r);
            float up = t > 0.0 ? sqrt(t) * (0.75 + 0.25 * r) : 0.0;
            if (up > best.x) best = vec4(up, d / r, fract(h.x * 57.0 + h.y * 91.0));
          }
          return best;
        }`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          vec2 p = vIs.xz;
          float fp = max(length(dFdx(p)), length(dFdy(p)));
          vec3 nrm = normalize(vIn);
          float big = ifb(p / 95.0), mid = ifb(p / 24.0 + 5.0), small = in2(p / 3.1);
          // Where the trees stop: in and out along the back of the beach, and one or two out on their own
          float edge = vLand + (mid - 0.5) * 0.85 + (small - 0.5) * 0.35;
          float soft = clamp(fp * 0.05, 0.05, 0.35);
          float wood = smoothstep(0.5 - soft, 0.5 + soft, edge);
          float shadeOn = smoothstep(0.12, 0.5, edge) * (1.0 - wood);
          // The sand: drifts, weed left in a line by the tide
          vec3 sandy = diffuseColor.rgb * (0.86 + 0.2 * in2(p / 7.0) + 0.1 * small);
          float line = 1.0 - smoothstep(0.0, 0.22, abs(vIs.y - 1.35 - 0.5 * (mid - 0.5)));
          sandy = mix(sandy, vec3(0.2, 0.15, 0.08), line * 0.4 * smoothstep(0.35, 0.65, in2(p / 1.7)) * (1.0 - smoothstep(0.6, 3.0, fp)));
          sandy *= 1.0 - 0.5 * shadeOn;
          // The forest: two sorts of tree, the big ones stood up out of the rest
          float k1 = 1.0 - smoothstep(1.8, 5.5, fp), k2 = 1.0 - smoothstep(4.5, 13.0, fp);
          // (near to, not balls: boughs and leaves break up the edge and the top of each)
          float leafy = 1.0 - smoothstep(0.4, 2.2, fp);
          vec2 rough = vec2(in2(p / 1.5) + 0.5 * in2(p / 0.6), in2(p / 1.5 + 17.0) + 0.5 * in2(p / 0.6 + 5.0)) - 0.75;
          vec2 pw = p + rough * 2.6 * leafy + (vec2(in2(p / 5.0), in2(p / 5.0 + 9.0)) - 0.5) * 3.0;
          vec4 a = k1 > 0.0 ? crowns(pw / 7.5) : vec4(0.0);
          vec4 b = k2 > 0.0 ? crowns(pw / 17.0 + 31.0) : vec4(0.0);
          float over = step(0.55, b.w) * smoothstep(0.1, 0.35, b.x) * k2;
          float up = mix(mix(0.6, a.x, k1), mix(0.6, b.x, k2), over);
          vec2 fall = mix(a.yz * k1, b.yz * k2, over) + rough * 0.9 * leafy;
          float who = mix(mix(0.5, a.w, k1), b.w * 1.7 - 0.8, over);
          vec3 leaf = mix(vec3(0.030, 0.062, 0.018), vec3(0.075, 0.125, 0.032), clamp(big * 1.5 - 0.3, 0.0, 1.0));
          leaf = mix(leaf, vec3(0.105, 0.14, 0.036), smoothstep(0.55, 0.95, who) * 0.6 + 0.28 * smoothstep(0.5, 0.75, mid));
          leaf = mix(leaf, vec3(0.018, 0.042, 0.018), 0.7 * smoothstep(0.35, 0.0, who));
          // (greyer and thinner up where the cloud sits, brighter down by the shore: palms)
          leaf = mix(leaf, vec3(0.105, 0.155, 0.045), 0.55 * (1.0 - smoothstep(4.0, 22.0, vIs.y)) * smoothstep(0.3, 0.6, mid));
          leaf *= 1.4 * mix(0.2, 1.2, smoothstep(0.05, 0.95, up)) * (0.86 + 0.28 * small * k1) * (1.0 + 0.7 * rough.x * leafy);
          // Openings in it, gone to grass
          float open = smoothstep(0.64, 0.7, ifb(p / 70.0 + 40.0) + 0.1 * (small - 0.5) - 0.12 * smoothstep(0.86, 0.7, nrm.y));
          vec3 grassy = mix(vec3(0.15, 0.19, 0.06), vec3(0.23, 0.215, 0.09), mid) * (0.8 + 0.4 * small);
          leaf = mix(leaf, grassy, open);
          // Too steep for any: bare rock, in beds, stained down it, ferns hanging on in the cracks
          float steep = smoothstep(0.74, 0.6, nrm.y + (mid - 0.5) * 0.22 + (small - 0.5) * 0.08);
          float bed = in2(vec2(vIs.y / 3.2 + mid * 2.0, big * 3.0));
          vec3 stone = mix(vec3(0.115, 0.095, 0.075), vec3(0.27, 0.235, 0.19), bed) * (0.65 + 0.6 * in2(vec2((p.x + p.y) / 3.6, vIs.y / 19.0)));
          stone = mix(stone, leaf, 0.55 * smoothstep(0.5, 0.7, in2(p / 6.0 + 9.0)));
          vec3 ground = mix(leaf, stone, steep);
          iLean = fall * (1.0 - open) * (1.0 - steep) * wood;
          diffuseColor.rgb = mix(sandy, ground, wood);
        }`
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(iLean.x, 0.0, iLean.y, 0.0)).xyz * 0.95);');
  };
  m.customProgramCacheKey = () => 'island';
  return (land = m);
}

/**
 * One island seen from altitude: a disc of land, sand round its edge, and
 * the forest on it (see islandMaterial).
 */
export function islandMesh(s: IslandSite, fine = false, far = false): THREE.Mesh {
  const rings = fine ? 110 : far ? 18 : 74;
  const segs = fine ? 380 : far ? 64 : 260;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const wood: number[] = [1];
  const sand = new THREE.Color(0xeee2bd);
  const gold = new THREE.Color(0xdcc690);
  const wet = new THREE.Color(0xb3a27a);
  const shallowC = new THREE.Color(0x47c4b8);
  const dark = new THREE.Color(0x225f2b);
  const rock = new THREE.Color(0x857a6a);
  const c = new THREE.Color();
  const R = s.r * 1.3;
  pos.push(s.x, islandHeight(s, s.x, s.z), s.z);
  c.copy(dark);
  col.push(c.r, c.g, c.b);
  for (let i = 1; i <= rings; i++) {
    const rr = R * Math.pow(i / rings, 0.8);
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const x = s.x + Math.cos(a) * rr;
      const z = s.z + Math.sin(a) * rr;
      const y = islandHeight(s, x, z);
      pos.push(x, y, z);
      const n = fbm(x / 60, z / 60, 2) * 0.5 + 0.5;
      // Fine grain: the sand's ripples and drifts, scrub and trees breaking into the back of the beach
      const fine = fbm(x / 13 + s.seed, z / 13, 2) * 0.5 + 0.5;
      const edge = 3.4 + (fine - 0.5) * 2.6 + (n - 0.5) * 1.5;
      const dx = x - s.x;
      const dz = z - s.z;
      const aa = Math.atan2(dz, dx);
      const bw = THREE.MathUtils.clamp(0.5 + 1.1 * fbm(Math.cos(aa) * 2.6 - s.seed * 1.7, Math.sin(aa) * 2.6 + s.seed, 3), 0, 1);
      // Sand: pale where it's dry, golden in drifts, darker in a line where the tide's been; rock on the points
      const sandC = new THREE.Color().copy(sand).lerp(gold, THREE.MathUtils.clamp(fine * 1.3 - 0.35, 0, 1) * 0.7);
      if (y < 1.2) sandC.lerp(wet, 0.45 * (1 - Math.max(0, y) / 1.2));
      // (rocky where the headlands come down to the water, fading into the sand either side)
      sandC.lerp(rock, (1 - THREE.MathUtils.smoothstep(bw, 0.08, 0.32)) * (0.45 + 0.3 * fine));
      // (what grows on it past the back of the sand is the material's to say)
      c.copy(sandC);
      wood.push(THREE.MathUtils.smoothstep(y, edge - 1.1, edge + 1.3));
      // Under the water: what shows (the island is drawn a hair in front of the sea) is the shallows, not sand
      if (y < 0.15) c.lerp(shallowC, THREE.MathUtils.smoothstep(-y, -0.15, 1.2));
      col.push(c.r, c.g, c.b);
    }
  }
  // (only the land: a triangle wholly under the sea is left out — drawn in front of the sea, it was a disc of sand round every island)
  const dry = (a: number, b: number, c2: number): boolean => pos[a * 3 + 1] > -0.6 || pos[b * 3 + 1] > -0.6 || pos[c2 * 3 + 1] > -0.6;
  const tri = (a: number, b: number, c2: number): void => {
    if (dry(a, b, c2)) idx.push(a, b, c2);
  };
  for (let j = 0; j < segs; j++) tri(0, 1 + ((j + 1) % segs), 1 + j);
  for (let i = 1; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = 1 + (i - 1) * segs + j;
      const b = 1 + (i - 1) * segs + ((j + 1) % segs);
      const cc = 1 + i * segs + j;
      const d = 1 + i * segs + ((j + 1) % segs);
      tri(a, b, cc);
      tri(b, d, cc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aLand', new THREE.Float32BufferAttribute(wood, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, islandMaterial());
  m.name = 'island';
  return m;
}

/** The islands down below: the one he will wash up on dead ahead, the rest scattered. */
export const ISLANDS: IslandSite[] = [
  { x: 260, z: -2600, r: 520, h: 120, seed: 1.3 },
  { x: -2400, z: -5200, r: 900, h: 340, seed: 4.1 },
  { x: 3100, z: -6900, r: 640, h: 210, seed: 7.7 },
  { x: -4700, z: -1500, r: 380, h: 70, seed: 2.2 },
  { x: 5200, z: -2200, r: 1100, h: 420, seed: 9.4 },
  { x: 1600, z: 2600, r: 300, h: 50, seed: 5.5 },
  { x: -1900, z: 3900, r: 700, h: 260, seed: 3.8 },
  { x: 7600, z: -9800, r: 1500, h: 600, seed: 6.6 },
  { x: -8200, z: -8600, r: 1300, h: 520, seed: 8.1 }
];

/**
 * The rest of the archipelago, out to the horizon: islands every few
 * kilometres in every direction, so wherever he looks from four kilometres
 * up there is more of it going away into the haze, not a sea that stops.
 */
export function farIslands(): IslandSite[] {
  const out: IslandSite[] = [];
  let s = 4242;
  const rnd = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 9000 + Math.pow(rnd(), 0.8) * 26000;
    const r = 300 + Math.pow(rnd(), 2) * 2600;
    out.push({ x: Math.cos(a) * d, z: Math.sin(a) * d - 3000, r, h: r * (0.15 + rnd() * 0.35), seed: rnd() * 10 });
  }
  return out;
}

// ================================================================ clouds

function puffTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S * 2;
  const g = cv.getContext('2d')!;
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * S;
    const oy = Math.floor(v / 2) * S;
    // A heap of soft round blobs, denser in the middle and flatter underneath
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.pow(rnd(), 0.7) * S * 0.3;
      const x = ox + S / 2 + Math.cos(a) * rr;
      const y = oy + S * 0.52 + Math.sin(a) * rr * 0.62 - rnd() * S * 0.06;
      const r = S * (0.08 + rnd() * 0.13) * (1 - rr / (S * 0.45));
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.55)');
      grd.addColorStop(0.55, 'rgba(255,255,255,0.28)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/**
 * A deck of cloud: hundreds of big soft billboards, one draw. Each puff is
 * lit from the sun's side (bright on top, blue-grey underneath where it
 * shades itself), goes into the haze with distance like everything else,
 * and fades out as the camera comes into it so falling through a deck is a
 * white-out that comes and goes, not cards slicing past the lens.
 */
export class CloudDeck {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(
    readonly y: number,
    readonly thick: number,
    count: number,
    spread: number,
    seed: number,
    /** Kept clear in a ring of this radius round the origin (0: none). */
    private hole = 0
  ) {
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    const off = new Float32Array(count * 3);
    const info = new Float32Array(count * 3);
    let s = seed * 9301 + 49297;
    const rnd = (): number => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    // Clustered: puffs gathered round centres, not sprinkled evenly. The centres thin out with
    // distance — thick round the fall, scattered and bigger out toward the horizon, where the
    // haze takes them — so the deck has no edge anywhere you can see. `spread` is how far the
    // thick of it reaches; it goes on, thinning, to eight times that.
    const centres: [number, number, number, number][] = [];
    const nc = Math.max(8, Math.floor(count / 16));
    const far = spread * 8;
    for (let i = 0; i < nc; i++) {
      let r = 0;
      let a = 0;
      do {
        r = far * Math.pow(rnd(), 1.9);
        a = rnd() * Math.PI * 2;
      } while (this.hole > 0 && r < this.hole);
      // Further out, each cluster stands for more sky: bigger, so the coverage holds up
      const sc = 1 + Math.max(0, r - spread) / (spread * 1.2);
      centres.push([Math.cos(a) * r, Math.sin(a) * r, (160 + rnd() * 420) * sc, sc]);
    }
    for (let i = 0; i < count; i++) {
      const c = centres[i % nc];
      const a = rnd() * Math.PI * 2;
      const r = Math.pow(rnd(), 0.6) * c[2];
      off[i * 3] = c[0] + Math.cos(a) * r;
      off[i * 3 + 1] = y + (rnd() - 0.35) * thick * (1 - (r / c[2]) * 0.6);
      off[i * 3 + 2] = c[1] + Math.sin(a) * r;
      info[i * 3] = (150 + rnd() * 260) * (0.6 + 0.6 * (1 - r / c[2])) * c[3]; // size
      info[i * 3 + 1] = Math.floor(rnd() * 4); // which of the four puffs
      info[i * 3 + 2] = rnd(); // shade jitter
    }
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
    g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 3));
    g.instanceCount = count;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uMap: { value: puffTexture() },
        uSun: { value: SUN_DIR.clone() },
        uHaze: { value: HAZE.clone() },
        uHazeDensity: { value: HAZE_DENSITY },
        uBase: { value: y },
        uThick: { value: thick },
        uOpacity: { value: 1 }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute vec3 aInfo;
        uniform float uBase, uThick;
        varying vec2 vUv;
        varying float vShade, vNear, vDist;
        void main() {
          vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
          float size = aInfo.x;
          // Turned by the world, never by the view. Each puff's up is worked out in the world from where it is
          // relative to his eye — the sky's up, as seen along the line to it — plus a little of its own fixed
          // bearing on the ground (which takes over looking straight down onto it, where up is no direction).
          // None of that depends on which way his head is turned, so turning, looking round or rolling never
          // turns a cloud: it only changes as he actually moves past it.
          vec3 wp = (modelMatrix * vec4(aOffset, 1.0)).xyz;
          vec3 ray = normalize(wp - cameraPosition);
          vec3 upPerp = vec3(0.0, 1.0, 0.0) - ray * ray.y;
          float ang = aInfo.z * 6.2832;
          vec3 own = vec3(cos(ang), 0.0, sin(ang));
          vec3 wUp = upPerp + (own - ray * dot(own, ray)) * 0.18;
          vec2 ax = (viewMatrix * vec4(wUp, 0.0)).xy;
          ax = length(ax) > 1e-5 ? normalize(ax) : vec2(0.0, 1.0);
          vec2 rx = vec2(ax.y, -ax.x);
          mv.xy += (rx * position.x + ax * position.y) * size;
          // (lit from above: seen from over it, it's the top he sees, not one side lit and one in shade)
          float side = length(upPerp);
          vec2 tile = vec2(mod(aInfo.y, 2.0), floor(aInfo.y / 2.0)) * 0.5;
          vUv = tile + uv * 0.5;
          vShade = clamp((aOffset.y - uBase) / uThick + 0.55, 0.0, 1.0) * 0.6 + aInfo.z * 0.25 + position.y * 0.35 * side + (1.0 - side) * 0.2;
          float d = -mv.z;
          vDist = length(mv.xyz);
          // Gone as the lens comes into it, back when it is behind
          vNear = smoothstep(size * 0.15, size * 0.75, d);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec2 vUv;
        varying float vShade, vNear, vDist;
        ${HAZE_GLSL}
        void main() {
          float a = texture2D(uMap, vUv).a;
          if (a < 0.01) discard;
          vec3 lit = vec3(1.0, 0.99, 0.96);
          vec3 shade = vec3(0.62, 0.69, 0.79);
          vec3 col = mix(shade, lit, clamp(vShade, 0.0, 1.0));
          col = haze(col, vDist * 0.8);
          gl_FragColor = vec4(col, min(1.0, a * 1.45) * vNear * uOpacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'clouds';
  }

  /** How deep into the deck a height is: 0 clear of it, 1 in the middle. */
  inside(y: number): number {
    const d = Math.abs(y - (this.y + this.thick * 0.1)) / (this.thick * 0.4);
    return Math.max(0, 1 - d);
  }

  set opacity(k: number) {
    this.mat.uniforms.uOpacity.value = k;
  }
}

// ================================================================ aircraft

export interface Livery {
  body: number;
  belly: number;
  stripe: number;
  cheat?: number;
  tail: number;
  windows?: number;
}

export interface Aircraft {
  group: THREE.Group;
  /** Nose to tail, and wingtip to wingtip. */
  length: number;
  span: number;
  radius: number;
  /** Where the wing's quarter-chord crosses the fuselage (local z), and its chord there. */
  wingZ: number;
  chord: number;
  /** Engine exhausts, local: where the trails and the roar come from. */
  exhausts: THREE.Vector3[];
  /** Propellers to spin, if any (about their local Z). */
  props: THREE.Object3D[];
  /** Is a local point inside the airframe (with `pad` metres to spare)? */
  hits(p: THREE.Vector3, pad: number): boolean;
  /**
   * The flight deck's glass, on the nose: the two front panes (`front`) and
   * the side ones (`sides`); `screenAt` the middle of the front pair, on the
   * glass, and `screenN` straight out of it (all local).
   */
  cockpit?: { front: THREE.Mesh; sides: THREE.Mesh; screenAt: THREE.Vector3; screenN: THREE.Vector3 };
}

function liveryTexture(L: Livery, len: number, R: number, cabin: [number, number]): THREE.CanvasTexture {
  const W = 1024;
  const H = 1024;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
  g.fillStyle = hex(L.body);
  g.fillRect(0, 0, W, H);
  // u: round from the crown (0) through his right (0.25), the keel (0.5), the left (0.75)
  const band = (c0: number, c1: number, colour: number): void => {
    // Between two heights on the side (as cosines of the angle from the crown), down both sides
    g.fillStyle = hex(colour);
    const a = Math.acos(Math.max(c0, c1)) / (2 * Math.PI);
    const b = Math.acos(Math.min(c0, c1)) / (2 * Math.PI);
    g.fillRect(a * W, 0, (b - a) * W, H);
    g.fillRect((1 - b) * W, 0, (b - a) * W, H);
  };
  // Belly
  g.fillStyle = hex(L.belly);
  const bellyA = Math.acos(-0.42) / (2 * Math.PI);
  g.fillRect(bellyA * W, 0, (1 - 2 * bellyA) * W, H);
  band(-0.18, -0.3, L.stripe);
  if (L.cheat !== undefined) band(-0.08, -0.12, L.cheat);
  // Windows: a row of rounded dark ovals each side over the cabin
  g.fillStyle = hex(L.windows ?? 0x1c2630);
  const uWin = Math.acos(0.32) / (2 * Math.PI);
  const n = Math.floor(((cabin[1] - cabin[0]) * len) / 0.95);
  for (let i = 0; i < n; i++) {
    const v = cabin[0] + ((i + 0.5) / n) * (cabin[1] - cabin[0]);
    for (const u of [uWin, 1 - uWin]) {
      g.beginPath();
      g.ellipse(u * W, v * H, (0.24 / (2 * Math.PI * R)) * W, (0.3 / len) * H, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Every vertex's uv at the middle of its texture (for the fan texture: its dark hub, a flat dark). */
function centreUV(g: THREE.BufferGeometry): void {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.5);
}

/** Turned inside out (a non-indexed geometry): its faces and normals facing in, for a duct seen from inside. */
function inward(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of ['position', 'normal', 'uv']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute;
    const n = a.itemSize;
    for (let t = 0; t < a.count; t += 3) {
      // swap the triangle's second and third corners
      for (let k = 0; k < n; k++) {
        const i1 = (t + 1) * n + k;
        const i2 = (t + 2) * n + k;
        const tmp = a.array[i1];
        (a.array as Float32Array)[i1] = a.array[i2];
        (a.array as Float32Array)[i2] = tmp;
      }
    }
    if (name === 'normal') for (let i = 0; i < a.array.length; i++) (a.array as Float32Array)[i] = -a.array[i];
    a.needsUpdate = true;
  }
  return g;
}

let fanTex: THREE.CanvasTexture | null = null;
/** A turbofan's face from in front: wide swept blades round a dark hub, the shadow deep between them. */
function fanTexture(): THREE.CanvasTexture {
  if (fanTex) return fanTex;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#0b0c0e';
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  const N = 22;
  for (let i = 0; i < N; i++) {
    g.save();
    g.rotate((i / N) * Math.PI * 2);
    // one blade: from the hub out to the tip, swept round as it goes, lit along its leading edge
    const grd = g.createLinearGradient(0, -S * 0.5, S * 0.06, -S * 0.12);
    grd.addColorStop(0, '#6b7078');
    grd.addColorStop(0.6, '#3a3e44');
    grd.addColorStop(1, '#202226');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-S * 0.02, -S * 0.1);
    g.quadraticCurveTo(-S * 0.01, -S * 0.32, S * 0.08, -S * 0.49);
    g.lineTo(S * 0.155, -S * 0.47);
    g.quadraticCurveTo(S * 0.06, -S * 0.3, S * 0.035, -S * 0.1);
    g.closePath();
    g.fill();
    g.restore();
  }
  // The hub, and the rim's shadow round the outside
  g.fillStyle = '#101114';
  g.beginPath();
  g.arc(0, 0, S * 0.12, 0, Math.PI * 2);
  g.fill();
  const rim = g.createRadialGradient(0, 0, S * 0.38, 0, 0, S * 0.5);
  rim.addColorStop(0, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(0,0,0,0.75)');
  g.fillStyle = rim;
  g.fillRect(-S / 2, -S / 2, S, S);
  fanTex = new THREE.CanvasTexture(cv);
  fanTex.colorSpace = THREE.SRGBColorSpace;
  fanTex.anisotropy = 4;
  return fanTex;
}

/** A swept, tapered lifting surface in its own XZ plane (root along z at x = 0), `t` thick. */
function surface(span: number, rootChord: number, tipChord: number, sweep: number, t: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, -rootChord * 0.25);
  sh.lineTo(span, -tipChord * 0.25 + sweep);
  sh.lineTo(span, tipChord * 0.75 + sweep);
  sh.lineTo(0, rootChord * 0.75);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: true, bevelThickness: t * 0.4, bevelSize: t * 0.4, bevelSegments: 1, steps: 1 });
  // Shape XY → our XZ, extruded up Y
  g.rotateX(Math.PI / 2);
  g.translate(0, t / 2, 0);
  return g;
}

/**
 * An airliner, built in its own frame: nose toward −Z, +Y up, its middle at
 * the origin. A lathed fuselage carrying the livery (belly, stripe, a row of
 * windows each side), low swept wings with winglets, two engines on pylons
 * under them (or turboprops on a straight high wing, `props`), a fin and
 * tailplane. Five draws.
 */
export function aircraft(o: { length: number; radius: number; span: number; livery: Livery; props?: boolean }): Aircraft {
  const { length: L, radius: R, span: S } = o;
  const props = !!o.props;
  const group = new THREE.Group();
  // ---- fuselage: lathed profile, nose (top of the profile) to tail
  const prof: THREE.Vector2[] = [];
  // (the nose: the last 14% of it, an ogive rather than a blunt dome, and close-spaced so its curve is smooth)
  const NOSE = props ? 0.1 : 0.14;
  const noseR = (k: number): number => Math.sqrt(Math.max(0, 1 - Math.pow(k, 2.3)));
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const w = i / N;
    // More of the rings out toward the nose
    const u = w < 0.7 ? (w / 0.7) * (1 - NOSE) : 1 - NOSE + ((w - 0.7) / 0.3) * NOSE;
    const y = -L / 2 + u * L;
    let r = R;
    if (u > 1 - NOSE) r = R * noseR((u - (1 - NOSE)) / NOSE);
    if (u < 0.22) r = R * (0.18 + 0.82 * Math.pow(u / 0.22, 0.75));
    prof.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const fus = new THREE.LatheGeometry(prof, 48);
  // Lathe's v runs up the profile, tail (0) to nose (1); the canvas is flipped onto it, so its top row is the nose
  fus.rotateX(-Math.PI / 2);
  // Tail cone swept up: lift the aft end so the keel line rises to the tail; and the nose drooped,
  // its tip well below the cabin's centreline, the crown curving down over the flight deck to it
  const noseStart = -L / 2 + NOSE * L;
  const droop = (z: number): number => {
    if (z >= noseStart) return 0;
    const k = (noseStart - z) / (NOSE * L);
    return -R * 0.3 * Math.pow(k, 1.7);
  };
  const p = fus.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const u = (z + L / 2) / L; // 0 nose .. 1 tail
    if (u > 0.74) p.setY(i, p.getY(i) + Math.pow((u - 0.74) / 0.26, 1.6) * R * 0.72);
    p.setY(i, p.getY(i) + droop(z));
  }
  fus.computeVertexNormals();
  // A point on the skin of the nose: `k` along it (0 where it starts to taper, 1 the tip), `phi` round from the crown
  const skin = (k: number, phi: number, out: THREE.Vector3): THREE.Vector3 => {
    const z = noseStart - k * NOSE * L;
    const r = R * noseR(k);
    return out.set(r * Math.sin(phi), r * Math.cos(phi) + droop(z), z);
  };
  const tex = liveryTexture(o.livery, L, R, [0.12, 0.8]);
  const skinMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.25 });
  group.add(new THREE.Mesh(fus, skinMat));
  // ---- the flight deck's glass: dark panes on the skin of the nose, wrapped round it —
  // the two big ones at the front, two smaller each side, the frames between them the paint
  let cockpit: Aircraft['cockpit'];
  {
    const pane = (k0: number, k1: number, p0: number, p1: number): THREE.BufferGeometry => {
      const pos: number[] = [];
      const idx: number[] = [];
      const nu = 6;
      const nv = 4;
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const c = new THREE.Vector3();
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          const k = k0 + ((k1 - k0) * j) / nv;
          const phi = p0 + ((p1 - p0) * i) / nu;
          skin(k, phi, a);
          // Out along the skin's normal a touch, so it sits on it
          skin(k + 0.01, phi, b).sub(a);
          skin(k, phi + 0.01, c).sub(a);
          const n = new THREE.Vector3().crossVectors(c, b).normalize();
          if (n.dot(a.clone().setZ(0)) < 0) n.negate();
          a.addScaledVector(n, 0.018);
          pos.push(a.x, a.y, a.z);
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const q = j * (nu + 1) + i;
          idx.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0c131b, roughness: 0.06, metalness: 0.85, emissive: 0x05090e, side: THREE.DoubleSide });
    const k0 = props ? 0.42 : 0.56;
    const k1 = props ? 0.6 : 0.72;
    const front = new THREE.Mesh(mergeGeometries([pane(k0, k1, -0.66, -0.03), pane(k0, k1, 0.03, 0.66)].map((g) => g.toNonIndexed()), false)!, glassMat);
    const sides = new THREE.Mesh(
      mergeGeometries(
        [pane(k0 - 0.03, k1 - 0.05, 0.72, 1.04), pane(k0 - 0.03, k1 - 0.05, -1.04, -0.72), pane(k0 - 0.06, k1 - 0.1, 1.1, 1.34), pane(k0 - 0.06, k1 - 0.1, -1.34, -1.1)].map((g) => g.toNonIndexed()),
        false
      )!,
      glassMat
    );
    group.add(front, sides);
    const at = skin((k0 + k1) / 2, 0, new THREE.Vector3());
    const n = skin((k0 + k1) / 2 + 0.01, 0, new THREE.Vector3()).sub(at);
    // (out of the glass: square to the skin, up and forward)
    const screenN = new THREE.Vector3(0, n.z, -n.y).normalize();
    if (screenN.y < 0) screenN.negate();
    cockpit = { front, sides, screenAt: at, screenN };
    // The radome: the very tip of the nose in a darker grey, a shell just proud of the skin (its rings close-spaced
    // toward the point, where the nose curves hardest, and round it in step with the fuselage's own, so the
    // fuselage never shows through it)
    {
      const nu = 48;
      const nv = 16;
      const pos: number[] = [];
      const idx: number[] = [];
      const a = new THREE.Vector3();
      for (let j = 0; j <= nv; j++) {
        const k = 1 - 0.1 * (1 - j / nv) ** 2;
        for (let i = 0; i <= nu; i++) {
          const phi = (i / nu) * Math.PI * 2;
          skin(k, phi, a);
          pos.push(a.x + Math.sin(phi) * 0.012, a.y + Math.cos(phi) * 0.012, a.z - 0.012);
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const q = j * (nu + 1) + i;
          idx.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6f747b, roughness: 0.45, metalness: 0.15 })));
    }
  }
  // ---- wings, tailplane, fin (one material, merged)
  const parts: THREE.BufferGeometry[] = [];
  const wingZ = props ? -L * 0.06 : L * 0.02;
  const chord = props ? R * 1.25 : R * 2.6;
  const wy = props ? R * 0.85 : -R * 0.55;
  for (const side of [1, -1]) {
    const w = surface(S / 2 - R * 0.5, chord, chord * (props ? 0.6 : 0.3), props ? 0.4 : S * 0.2, props ? 0.22 : 0.42);
    // Dihedral, built on the right wing; the mirror makes the left
    w.rotateZ(props ? -0.02 : 0.09);
    if (side < 0) w.scale(-1, 1, 1);
    w.translate(side * R * 0.5, wy, wingZ);
    parts.push(w);
    if (!props) {
      // Winglet
      const wl = surface(1.9, chord * 0.32, chord * 0.14, 0.9, 0.16);
      wl.rotateZ(Math.PI / 2 - 0.25);
      if (side < 0) wl.scale(-1, 1, 1);
      wl.translate(side * (S / 2 - 0.05), wy + (S / 2) * 0.09 + 0.1, wingZ + S * 0.2);
      parts.push(wl);
    }
    const hs = surface(S * 0.17, R * 1.3, R * 0.5, S * 0.07, 0.2);
    if (side < 0) hs.scale(-1, 1, 1);
    hs.translate(side * R * 0.25, R * 0.45, L / 2 - R * 1.6);
    parts.push(hs);
  }
  const fin = surface(R * 2.4, R * 2.0, R * 0.85, R * 1.5, 0.24);
  fin.rotateZ(Math.PI / 2);
  fin.translate(0.12, R * 0.62, L / 2 - R * 2.15);
  parts.push(fin);
  const wingMat = new THREE.MeshStandardMaterial({ color: o.livery.body, roughness: 0.42, metalness: 0.3, side: THREE.DoubleSide });
  const wings = mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
  wings.computeVertexNormals();
  group.add(new THREE.Mesh(wings, wingMat));
  // The fin in the tail colour, a thin skin over the merged one
  const tailG = surface(R * 2.35, R * 1.92, R * 0.82, R * 1.5, 0.3);
  tailG.rotateZ(Math.PI / 2);
  tailG.translate(0.15, R * 0.7, L / 2 - R * 2.15);
  group.add(new THREE.Mesh(tailG, new THREE.MeshStandardMaterial({ color: o.livery.tail, roughness: 0.4, metalness: 0.25 })));
  // ---- engines
  const exhausts: THREE.Vector3[] = [];
  const propList: THREE.Object3D[] = [];
  const engParts: THREE.BufferGeometry[] = [];
  // (the dark parts — fan faces, exhaust annuli, the APU's outlet — one mesh; spinners, lips and cones one each)
  const fanParts: THREE.BufferGeometry[] = [];
  const spinParts: THREE.BufferGeometry[] = [];
  const lipParts: THREE.BufferGeometry[] = [];
  const coneParts: THREE.BufferGeometry[] = [];
  const engR = props ? R * 0.32 : R * 0.42;
  const engL = props ? R * 2.0 : R * 1.75;
  // The tail cone's end is an open ring where the lathe stops: close it with the APU's stub, its outlet dark
  {
    const tr = R * 0.18;
    const ty = R * 0.72;
    const h = R * 0.16;
    const stub = new THREE.CylinderGeometry(tr * 0.78, tr * 1.02, h, 20, 1, false);
    stub.rotateX(Math.PI / 2);
    stub.translate(0, ty, L / 2 + h / 2 - 0.02);
    engParts.push(stub);
    const outlet = new THREE.CircleGeometry(tr * 0.55, 16);
    centreUV(outlet);
    outlet.translate(0, ty, L / 2 + h - 0.015);
    fanParts.push(outlet);
  }
  for (const side of [1, -1]) {
    const x = side * S * (props ? 0.2 : 0.18);
    // The wing where the engine hangs: it's swept back and set up at a dihedral, so at this station its
    // leading edge is well aft of the root's and its underside higher — hang the engine from there
    const along = Math.abs(x) - R * 0.5;
    const f = along / (S / 2 - R * 0.5);
    const c = chord * (1 - f * (props ? 0.4 : 0.7));
    const le = wingZ - c * 0.25 + (props ? 0 : f * S * 0.2);
    const under = wy + along * (props ? -0.02 : 0.09);
    // Jets: slung under it on a pylon, the intake out ahead of the leading edge, the exhaust under the wing.
    // Props: on the wing, the spinner out in front
    const y = props ? under - engR * 0.2 : under - engR - 0.35;
    const zc = props ? le - engL * 0.2 : le + c * 0.22 - engL * 0.42;
    // (a jet's nacelle is open at the front, down a short duct to the fan; its back closed round the exhaust)
    const nac = new THREE.CylinderGeometry(engR * (props ? 0.6 : 0.82), engR, engL, 24, 1, !props);
    nac.rotateX(Math.PI / 2);
    nac.translate(x, y, zc);
    engParts.push(nac);
    if (!props) {
      const back = new THREE.CircleGeometry(engR * 0.82, 24);
      back.translate(x, y, zc + engL / 2);
      engParts.push(back);
      const duct = new THREE.CylinderGeometry(engR * 0.9, engR * 0.84, engL * 0.2, 24, 1, true);
      duct.rotateX(-Math.PI / 2);
      duct.translate(x, y, zc - engL / 2 + engL * 0.1);
      engParts.push(inward(duct.toNonIndexed()));
    }
    if (!props) {
      // The pylon: from the top of the nacelle up into the wing, back along under it
      const top = y + engR * 0.75;
      const ph = under + 0.3 - top;
      const pl = engL * 0.5 + c * 0.3;
      const py = new THREE.BoxGeometry(0.4, ph, pl);
      py.translate(x, top + ph / 2, zc + pl / 2 - engL * 0.05);
      engParts.push(py);
    }
    const z = zc - engL * 0.3;
    exhausts.push(new THREE.Vector3(x, y, zc + engL * 0.5));
    if (!props) {
      // Down the intake: the fan (its blades), the spinner out of its middle; round the mouth, the polished lip
      // joining the skin to the duct; out of the back, the dark exhaust round its cone
      const fanZ = zc - engL / 2 + engL * 0.2;
      const fan = new THREE.CircleGeometry(engR * 0.85, 28);
      fan.rotateY(Math.PI);
      fan.translate(x, y, fanZ);
      fanParts.push(fan);
      const spin = new THREE.ConeGeometry(engR * 0.24, engR * 0.46, 18);
      spin.rotateX(-Math.PI / 2);
      spin.translate(x, y, fanZ - engR * 0.23);
      spinParts.push(spin);
      const lip = new THREE.TorusGeometry(engR * 0.95, engR * 0.055, 8, 32);
      lip.translate(x, y, zc - engL / 2);
      lipParts.push(lip);
      const ex = new THREE.RingGeometry(engR * 0.42, engR * 0.8, 24);
      centreUV(ex);
      ex.translate(x, y, zc + engL / 2 + 0.01);
      fanParts.push(ex);
      const cone = new THREE.ConeGeometry(engR * 0.42, engR * 0.9, 18);
      cone.rotateX(Math.PI / 2);
      cone.translate(x, y, zc + engL / 2 + engR * 0.45);
      coneParts.push(cone);
    }
    if (props) {
      const hub = new THREE.Group();
      hub.position.set(x, y, z - engL * 0.22);
      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x202124, roughness: 0.6 });
      for (let b = 0; b < 4; b++) {
        const bl = new THREE.Mesh(new THREE.BoxGeometry(0.22, R * 1.05, 0.05), bladeMat);
        bl.position.y = R * 0.52;
        const arm = new THREE.Group();
        arm.rotation.z = (b / 4) * Math.PI * 2;
        arm.add(bl);
        hub.add(arm);
      }
      group.add(hub);
      propList.push(hub);
    }
  }
  const engMat = new THREE.MeshStandardMaterial({ color: props ? o.livery.body : 0xc9ced3, roughness: 0.35, metalness: 0.55 });
  const merged = (parts: THREE.BufferGeometry[], mat: THREE.Material): void => {
    if (parts.length) group.add(new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false)!, mat));
  };
  merged(engParts, engMat);
  merged(fanParts, new THREE.MeshStandardMaterial({ map: fanTexture(), roughness: 0.5, metalness: 0.3 }));
  merged(spinParts, new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.3, metalness: 0.6 }));
  merged(lipParts, new THREE.MeshStandardMaterial({ color: 0xe8ebee, roughness: 0.25, metalness: 0.7 }));
  merged(coneParts, new THREE.MeshStandardMaterial({ color: 0x5a5e64, roughness: 0.5, metalness: 0.5 }));
  group.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.isMesh) m.frustumCulled = false;
  });
  const hits = (q: THREE.Vector3, pad: number): boolean => {
    // Fuselage
    if (Math.abs(q.z) < L / 2 + pad && Math.hypot(q.x, q.y) < R + pad) return true;
    // Wings: a slab from the root to the tip, swept back
    const ax = Math.abs(q.x);
    if (ax < S / 2 + pad && Math.abs(q.y - wy - (props ? 0 : ax * 0.09)) < 0.9 + pad) {
      const sw = props ? 0 : (ax / (S / 2)) * S * 0.2;
      const c = chord * (1 - (ax / (S / 2)) * (props ? 0.4 : 0.7));
      if (q.z > wingZ + sw - c * 0.25 - pad && q.z < wingZ + sw + c * 0.75 + pad) return true;
    }
    // Tailplane and fin
    if (q.z > L / 2 - R * 3 - pad && q.z < L / 2 + pad) {
      if (ax < S * 0.18 + pad && Math.abs(q.y - R * 0.45) < 0.6 + pad) return true;
      if (ax < 0.6 + pad && q.y > 0 && q.y < R * 3.1 + pad) return true;
    }
    return false;
  };
  return { group, length: L, span: S, radius: R, wingZ, chord, exhausts, props: propList, hits, cockpit };
}

/** The boss's widebody: white, the navy belly and stripe, the thin gold line between. */
export function bossWidebody(): Aircraft {
  return aircraft({ length: 58, radius: 2.95, span: 56, livery: { body: 0xf4f4f1, belly: 0x15264a, stripe: 0x15264a, cheat: 0xc9a245, tail: 0x15264a } });
}

/** Somebody's ordinary airliner, on its way somewhere else. */
export function airliner(variant: number): Aircraft {
  const liveries: Livery[] = [
    { body: 0xf6f6f6, belly: 0xb9bec4, stripe: 0xc2272d, tail: 0xc2272d },
    { body: 0xf3f5f8, belly: 0x2f6db5, stripe: 0x2f6db5, cheat: 0xf2b134, tail: 0x2f6db5 },
    { body: 0xeef1ee, belly: 0xd6d9dc, stripe: 0x1f8a5b, tail: 0x1f8a5b }
  ];
  return aircraft({ length: 38, radius: 2.0, span: 35, livery: liveries[variant % liveries.length] });
}

/** A twin turboprop island-hopper: high straight wing, four-bladed props. */
export function turboprop(): Aircraft {
  return aircraft({ length: 22, radius: 1.35, span: 25, props: true, livery: { body: 0xf7f7f2, belly: 0xf7f7f2, stripe: 0xe07a1f, cheat: 0x1b3d6e, tail: 0xe07a1f } });
}

/**
 * A fading ribbon behind an aircraft's engine, laid flat in the air: what
 * the eye catches first of something crossing below at a hundred metres a
 * second. One quad, its alpha a gradient from the engine back.
 */
export function exhaustTrail(len: number, width: number): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 8;
  cv.height = 256;
  const g = cv.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, 'rgba(255,255,255,0.4)');
  grd.addColorStop(0.15, 'rgba(255,255,255,0.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(cv);
  const geo = new THREE.PlaneGeometry(width, len);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, len / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }));
  m.frustumCulled = false;
  return m;
}

// ================================================================ birds

export interface Flock {
  /** Where the middle of it is, and which way (and how fast) it is going. */
  centre: THREE.Vector3;
  vel: THREE.Vector3;
  /** Each bird's place in it, its own phase, and whether it has been hit. */
  birds: { off: THREE.Vector3; phase: number; rate: number; gone: boolean; scatter: THREE.Vector3 }[];
  /** How far the flock reaches from its middle (for the warning, and the cull). */
  radius: number;
  /** Slot range in the instanced meshes. */
  first: number;
  alive: boolean;
  warned: boolean;
  /** The gulls' cry, as it comes up: once. */
  cried?: boolean;
}

/**
 * The gulls: every bird in every flock is one instance in each of three
 * instanced meshes (the body, and each wing on a hinge at the shoulder),
 * so a sky full of them is three draws. White with grey backs and black
 * wingtips, so they stand out over the dark sea a long way down.
 */
export class Birds {
  readonly group = new THREE.Group();
  readonly flocks: Flock[] = [];
  private body: THREE.InstancedMesh;
  private wingL: THREE.InstancedMesh;
  private wingR: THREE.InstancedMesh;
  private used = 0;
  private t = 0;
  private static _m = new THREE.Matrix4();
  private static _w = new THREE.Matrix4();
  private static _q = new THREE.Quaternion();
  private static _e = new THREE.Euler();
  private static _p = new THREE.Vector3();
  private static _s = new THREE.Vector3(1, 1, 1);
  private static _z = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(readonly max: number) {
    const bodyG = new THREE.SphereGeometry(0.16, 8, 6);
    bodyG.scale(0.8, 0.75, 2.6);
    const head = new THREE.SphereGeometry(0.1, 6, 5);
    head.translate(0, 0.05, -0.42);
    const tail = new THREE.ConeGeometry(0.12, 0.3, 4);
    tail.rotateX(Math.PI / 2);
    tail.scale(1.4, 0.3, 1);
    tail.translate(0, 0, 0.5);
    const colour = (g: THREE.BufferGeometry, c: number): THREE.BufferGeometry => {
      const n = g.getAttribute('position').count;
      const col = new THREE.Color(c);
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g.index ? g.toNonIndexed() : g;
    };
    const beak = new THREE.ConeGeometry(0.03, 0.12, 4);
    beak.rotateX(-Math.PI / 2);
    beak.translate(0, 0.04, -0.56);
    const b = mergeGeometries([colour(bodyG, 0xf2f2ee), colour(head, 0xf7f7f4), colour(tail, 0xe6e6e2), colour(beak, 0xe8b23a)], false)!;
    b.computeVertexNormals();
    // A wing: out along +X from the shoulder, swept back, grey on top with a black tip
    const wing = (): THREE.BufferGeometry => {
      const pos: number[] = [];
      const col: number[] = [];
      const grey = new THREE.Color(0x9ba3ab);
      const black = new THREE.Color(0x1b1c1e);
      const quad = (pts: number[][], c: THREE.Color): void => {
        for (const i of [0, 1, 2, 0, 2, 3]) {
          pos.push(...pts[i]);
          col.push(c.r, c.g, c.b);
        }
      };
      quad([[0, 0, -0.16], [0.55, 0.02, -0.12], [0.55, 0.02, 0.16], [0, 0, 0.2]], grey);
      quad([[0.55, 0.02, -0.12], [0.95, 0.0, 0.02], [0.95, 0.0, 0.18], [0.55, 0.02, 0.16]], grey);
      quad([[0.95, 0.0, 0.02], [1.15, -0.02, 0.16], [1.15, -0.02, 0.26], [0.95, 0.0, 0.18]], black);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    };
    const wl = wing();
    const wr = wing();
    wr.scale(-1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    this.body = new THREE.InstancedMesh(b, mat, max);
    this.wingL = new THREE.InstancedMesh(wl, mat, max);
    this.wingR = new THREE.InstancedMesh(wr, mat, max);
    for (const m of [this.body, this.wingL, this.wingR]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < max; i++) m.setMatrixAt(i, Birds._z);
      this.group.add(m);
    }
  }

  /**
   * A flock of `n` with its middle at `centre`, flying at `vel`: a loose
   * murmuring ball, or a V of geese-style gulls (`v`), each bird a size `scale`.
   */
  add(centre: THREE.Vector3, vel: THREE.Vector3, n: number, shape: 'ball' | 'v', radius: number, seed: number): Flock | null {
    if (this.used + n > this.max) return null;
    let s = seed * 7919 + 13;
    const rnd = (): number => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    const dir = vel.clone().setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const birds: Flock['birds'] = [];
    for (let i = 0; i < n; i++) {
      const off = new THREE.Vector3();
      if (shape === 'v') {
        const k = Math.ceil(i / 2);
        const sd = i % 2 ? 1 : -1;
        off.addScaledVector(dir, -k * 2.4).addScaledVector(side, sd * k * 2.1).add(new THREE.Vector3(0, (rnd() - 0.5) * 1.2, 0));
        off.addScaledVector(dir, radius * 0.45);
      } else {
        const a = rnd() * Math.PI * 2;
        const r = Math.pow(rnd(), 0.5) * radius;
        off.set(Math.cos(a) * r, (rnd() - 0.5) * radius * 0.35, Math.sin(a) * r);
      }
      birds.push({ off, phase: rnd() * 10, rate: 7 + rnd() * 3, gone: false, scatter: new THREE.Vector3((rnd() - 0.5) * 8, rnd() * 6, (rnd() - 0.5) * 8) });
    }
    const f: Flock = { centre: centre.clone(), vel: vel.clone(), birds, radius: shape === 'v' ? Math.max(radius, n * 1.3) : radius, first: this.used, alive: true, warned: false };
    this.used += n;
    this.flocks.push(f);
    return f;
  }

  /** Where one bird is right now. */
  birdAt(f: Flock, i: number, out: THREE.Vector3): THREE.Vector3 {
    const b = f.birds[i];
    out.copy(f.centre).add(b.off);
    // A ball murmurs: each bird wanders round its place
    out.x += Math.sin(this.t * 0.9 + b.phase) * 0.8;
    out.y += Math.sin(this.t * 1.3 + b.phase * 1.7) * 0.5;
    out.z += Math.cos(this.t * 0.8 + b.phase * 0.6) * 0.8;
    return out;
  }

  update(dt: number): void {
    this.t += dt;
    const m = Birds._m;
    const w = Birds._w;
    const q = Birds._q;
    const p = Birds._p;
    let dirty = false;
    for (const f of this.flocks) {
      if (!f.alive) continue;
      f.centre.addScaledVector(f.vel, dt);
      const yaw = Math.atan2(-f.vel.x, -f.vel.z);
      for (let i = 0; i < f.birds.length; i++) {
        const b = f.birds[i];
        const slot = f.first + i;
        if (b.gone) {
          this.body.setMatrixAt(slot, Birds._z);
          this.wingL.setMatrixAt(slot, Birds._z);
          this.wingR.setMatrixAt(slot, Birds._z);
          continue;
        }
        this.birdAt(f, i, p);
        const flap = Math.sin(this.t * b.rate + b.phase);
        q.setFromEuler(Birds._e.set(Math.sin(this.t + b.phase) * 0.08, yaw + Math.sin(this.t * 0.7 + b.phase) * 0.2, flap * 0.05));
        m.compose(p, q, Birds._s.set(1.6, 1.6, 1.6));
        this.body.setMatrixAt(slot, m);
        const lift = flap * 0.75 + 0.15;
        w.makeRotationZ(lift);
        this.wingL.setMatrixAt(slot, w.premultiply(m));
        w.makeRotationZ(-lift);
        this.wingR.setMatrixAt(slot, w.premultiply(m));
      }
      dirty = true;
    }
    if (dirty) {
      this.body.instanceMatrix.needsUpdate = true;
      this.wingL.instanceMatrix.needsUpdate = true;
      this.wingR.instanceMatrix.needsUpdate = true;
    }
  }

  /** A flock done with: every bird of it gone from the sky. */
  retire(f: Flock): void {
    f.alive = false;
    for (let i = 0; i < f.birds.length; i++) {
      const slot = f.first + i;
      this.body.setMatrixAt(slot, Birds._z);
      this.wingL.setMatrixAt(slot, Birds._z);
      this.wingR.setMatrixAt(slot, Birds._z);
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.wingL.instanceMatrix.needsUpdate = true;
    this.wingR.instanceMatrix.needsUpdate = true;
  }
}

// ================================================================ parachutes

/**
 * A ram-air canopy: a span of cells, cambered on top and arched across,
 * with the lines fanning down from its underside to two risers. In its own
 * frame the risers meet at the origin, the canopy `rise` above, its span
 * along X and its leading edge toward −Z. `holes` punches bullet holes
 * right through it — the sky shows through them — with a few torn flaps
 * hanging off the worst.
 */
export interface Canopy {
  group: THREE.Group;
  /** The fabric, to swell and sag. */
  wing: THREE.Mesh;
  lines: THREE.LineSegments;
  tatters: THREE.Mesh[];
  /** Where each riser hangs from, local. */
  risers: [THREE.Vector3, THREE.Vector3];
  /** 0 a bundle .. 1 open. */
  setOpen(k: number): void;
  /** Torn away: the wing (replaced by its pieces) and the lines (gone slack) stay hidden. */
  state: { ripped: boolean; slack: boolean };
}

export function canopy(o: { span: number; chord: number; rise: number; colours: number[]; holes?: { u: number; v: number; r: number }[] }): Canopy {
  const { span, chord, rise } = o;
  const cells = o.colours.length;
  // ---- the fabric's texture: cell colours, rib seams, and the holes cut out of the alpha
  const W = 512;
  const H = 256;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
  for (let i = 0; i < cells; i++) {
    g.fillStyle = hex(o.colours[i]);
    g.fillRect((i / cells) * W, 0, W / cells + 1, H);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect((i / cells) * W, 0, 2, H);
  }
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(0, 0, W, 6);
  const am = document.createElement('canvas');
  am.width = W;
  am.height = H;
  const a = am.getContext('2d')!;
  a.fillStyle = '#fff';
  a.fillRect(0, 0, W, H);
  let seed = 31;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const h of o.holes ?? []) {
    // A ragged hole: a jagged ring of points round its middle, scorched round the rim
    const cx = h.u * W;
    const cy = h.v * H;
    const r = h.r * W;
    g.fillStyle = 'rgba(30,20,10,0.55)';
    g.beginPath();
    g.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
    g.fill();
    a.fillStyle = '#000';
    a.beginPath();
    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2;
      const rr = r * (0.65 + rnd() * 0.7);
      const x = cx + Math.cos(ang) * rr;
      const y = cy + Math.sin(ang) * rr;
      if (k === 0) a.moveTo(x, y);
      else a.lineTo(x, y);
    }
    a.closePath();
    a.fill();
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const alpha = new THREE.CanvasTexture(am);
  // Lit from above, so from underneath it glows with the sun through it
  const fabric = new THREE.MeshStandardMaterial({ map, alphaMap: alpha, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.5 });
  // ---- the wing's surface: span along X (arched down at the tips), chord along Z (cambered up)
  const geo = new THREE.PlaneGeometry(span, chord, 28, 8);
  geo.rotateX(-Math.PI / 2);
  const base = (geo.getAttribute('position') as THREE.BufferAttribute).array.slice() as Float32Array;
  const group = new THREE.Group();
  const wing = new THREE.Mesh(geo, fabric);
  wing.frustumCulled = false;
  group.add(wing);
  // Lines: from points under each rib down to the two risers
  const risers: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(-0.22, 0, 0), new THREE.Vector3(0.22, 0, 0)];
  const lineGeo = new THREE.BufferGeometry();
  const ribs = cells + 1;
  const lineCount = ribs * 3;
  lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lineCount * 6), 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x3a3a3a, transparent: true, opacity: 0.75 }));
  lines.frustumCulled = false;
  group.add(lines);
  // A few torn flaps hanging from the worst holes
  const tatters: THREE.Mesh[] = [];
  const tatMat = new THREE.MeshStandardMaterial({ color: o.colours[0], side: THREE.DoubleSide, roughness: 0.9 });
  for (const h of (o.holes ?? []).filter((x) => x.r > 0.03).slice(0, 4)) {
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.55, 1, 4), tatMat.clone());
    (t.material as THREE.MeshStandardMaterial).color.setHex(o.colours[Math.min(cells - 1, Math.floor(h.u * cells))]);
    t.geometry.translate(0, -0.27, 0);
    t.userData.uv = [h.u, h.v];
    tatters.push(t);
    group.add(t);
  }
  const state = { ripped: false, slack: false };
  const shapeAt = (u: number, v: number, k: number, out: THREE.Vector3): THREE.Vector3 => {
    // u 0..1 across the span, v 0..1 leading edge to trailing; k how open
    const x = (u - 0.5) * span * (0.18 + 0.82 * k);
    const arch = Math.pow(Math.abs(u - 0.5) * 2, 2) * span * 0.2 * k;
    const camber = Math.sin(Math.min(1, v * 1.15) * Math.PI) * chord * 0.09 * k;
    out.set(x, rise * (0.25 + 0.75 * k) - arch + camber, (v - 0.4) * chord * (0.3 + 0.7 * k));
    return out;
  };
  const tmp = new THREE.Vector3();
  const setOpen = (k: number): void => {
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const nx = 29;
    for (let i = 0; i < p.count; i++) {
      const ix = i % nx;
      const iz = Math.floor(i / nx);
      shapeAt(ix / 28, iz / 8, k, tmp);
      // A wave of breathing in the cells
      tmp.y += Math.sin(ix * 1.7) * 0.03 * k;
      p.setXYZ(i, tmp.x, tmp.y, tmp.z);
    }
    void base;
    p.needsUpdate = true;
    geo.computeVertexNormals();
    const lp = lineGeo.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    for (let r = 0; r < ribs; r++) {
      for (const v of [0.15, 0.5, 0.85]) {
        shapeAt(r / cells, v, k, tmp);
        tmp.y -= 0.05;
        const riser = r / cells < 0.5 ? risers[0] : risers[1];
        lp.setXYZ(n++, tmp.x, tmp.y, tmp.z);
        lp.setXYZ(n++, riser.x, riser.y, riser.z);
      }
    }
    lp.needsUpdate = true;
    for (const t of tatters) {
      const [u, v] = t.userData.uv as [number, number];
      shapeAt(u, v, k, tmp);
      t.position.copy(tmp);
      t.visible = k > 0.5;
    }
    wing.visible = !state.ripped && k > 0.02;
    lines.visible = !state.slack && k > 0.02;
  };
  setOpen(1);
  return { group, wing, lines, tatters, risers, setOpen, state };
}

/** The pack on a jumper's back, the pilot chute's handle at the bottom of it. */
export function chutePack(colour = 0x1d2636, trim = 0xc9a245): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.85 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.15), mat);
  g.add(box);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.03), new THREE.MeshStandardMaterial({ color: trim, roughness: 0.6 }));
  flap.position.set(0, 0.2, 0.08);
  g.add(flap);
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  for (const sx of [-0.13, 0.13]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.03), strapMat);
    s.position.set(sx, 0, -0.07);
    g.add(s);
  }
  return g;
}

/** Big yellow letters on a dark ground, for the FBI's backs. */
export function letterPatch(text: string, w: number, h: number): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, 256, 128);
  g.fillStyle = '#f2c919';
  g.font = 'bold 104px Arial Black, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 70);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, emissive: 0x3a2e00, emissiveMap: t, polygonOffset: true, polygonOffsetFactor: -2 }));
  return m;
}

/**
 * A canopy torn apart by the wind: its cells ripped off one after another,
 * each a panel of the same fabric (holes and all) cut out of the wing where
 * it was, left behind in the air as he drops away from it — flapping,
 * turning over, crumpling as it goes. The lines go slack with the first.
 *
 *   const rip = new CanopyRip(canopy, scene);   // at the moment it goes
 *   rip.update(dt, k);                         // k: seconds since
 *   rip.torn                                   // how many have gone (for the sound)
 */
export class CanopyRip {
  private panels: { mesh: THREE.Mesh; base: Float32Array; at: number; vel: THREE.Vector3; spin: THREE.Vector3; gone: boolean; seed: number }[] = [];
  torn = 0;

  constructor(private c: Canopy, private scene: THREE.Scene, layer = 0) {
    const src = c.wing.geometry as THREE.BufferGeometry;
    const pos = src.getAttribute('position') as THREE.BufferAttribute;
    const uv = src.getAttribute('uv') as THREE.BufferAttribute;
    const nx = 29;
    const ny = 9;
    const cells = 7;
    const per = (nx - 1) / cells;
    c.group.updateMatrixWorld(true);
    const order = [3, 1, 5, 0, 6, 2, 4];
    // The wing is the panels now: each stays with him till it goes
    c.state.ripped = true;
    c.wing.visible = false;
    for (let cell = 0; cell < cells; cell++) {
      const cols = per + 1;
      const p = new Float32Array(cols * ny * 3);
      const u = new Float32Array(cols * ny * 2);
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < cols; i++) {
          const s = j * nx + cell * per + i;
          const d = j * cols + i;
          p.set([pos.getX(s), pos.getY(s), pos.getZ(s)], d * 3);
          u.set([uv.getX(s), uv.getY(s)], d * 2);
        }
      }
      const idx: number[] = [];
      for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
          const a = j * cols + i;
          idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, c.wing.material);
      mesh.frustumCulled = false;
      mesh.layers.set(layer);
      // Into the world where the wing is: from here on it's the air's, not his
      mesh.matrix.copy(c.wing.matrixWorld);
      mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      scene.add(mesh);
      const side = (cell + 0.5) / cells - 0.5;
      this.panels.push({
        mesh,
        base: p.slice(),
        at: order.indexOf(cell) * 0.11 + Math.random() * 0.05,
        vel: new THREE.Vector3(side * 14 + (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 6).applyQuaternion(mesh.quaternion),
        spin: new THREE.Vector3((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6),
        gone: false,
        seed: Math.random() * 10
      });
    }
  }

  update(dt: number, k: number): void {
    this.c.wing.updateMatrixWorld(true);
    for (const pn of this.panels) {
      if (k < pn.at) {
        // Still on: riding the canopy over him, straining
        pn.mesh.matrix.copy(this.c.wing.matrixWorld);
        pn.mesh.matrix.decompose(pn.mesh.position, pn.mesh.quaternion, pn.mesh.scale);
        continue;
      }
      if (!pn.gone) {
        pn.gone = true;
        this.torn++;
        if (this.torn === 1) {
          this.c.state.slack = true;
          this.c.lines.visible = false;
        }
      }
      const a = k - pn.at;
      pn.vel.multiplyScalar(1 - Math.min(1, dt * 0.6));
      pn.mesh.position.addScaledVector(pn.vel, dt);
      pn.mesh.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pn.spin.x * dt, pn.spin.y * dt, pn.spin.z * dt)));
      // Flapping: waves down the panel, harder as it goes, crumpling in on itself
      const p = pn.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const crumple = Math.min(0.6, a * 0.35);
      for (let v = 0; v < p.count; v++) {
        const bx = pn.base[v * 3];
        const by = pn.base[v * 3 + 1];
        const bz = pn.base[v * 3 + 2];
        const w = Math.sin(bz * 2.2 + a * 17 + pn.seed) * 0.35 * Math.min(1, a * 3) + Math.sin(bx * 3 + a * 11) * 0.15;
        p.setXYZ(v, bx * (1 - crumple * 0.6), by + w, bz * (1 - crumple));
      }
      p.needsUpdate = true;
      pn.mesh.geometry.computeVertexNormals();
    }
  }

  /** Every panel gone: whatever is left of the wing over him is nothing. */
  get done(): boolean {
    return this.panels.every((p) => p.gone);
  }

  dispose(): void {
    for (const pn of this.panels) this.scene.remove(pn.mesh);
  }
}
