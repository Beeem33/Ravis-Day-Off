import { SEA_GLSL, seaTile } from '../fx/SeaTile';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm } from './Level16Builder';
import { skyDome } from './Level19Sky';
import { crewVan } from './VanProps';

/**
 * Level19Beach — where the sea puts him down: a white beach on the lee side
 * of the island he saw from the air, the reef's turquoise out in front, the
 * palms along the top of the sand and the island's green hill behind, the
 * sun high and hot.
 *
 * Frame: the waterline runs along X; the sea is toward +Z, the land toward
 * −Z, the sand at y ≈ 0 where he lies (the origin). The beach runs a couple
 * of hundred metres each way; the boss is dragging himself off toward −X.
 */

export const BEACH_SUN = new THREE.Vector3(0.35, 0.82, 0.45).normalize();

/** The sand's height: down under the water toward +Z, up into the dunes toward −Z. */
export function sandY(x: number, z: number): number {
  const ripple = fbm(x / 9, z / 9, 3) * 0.06;
  const dune = z < -6 ? Math.min(2.6, Math.pow((-z - 6) / 28, 1.4) * 2.6) + fbm(x / 22, z / 22, 3) * 0.5 * THREE.MathUtils.smoothstep(-z, 8, 30) : 0;
  const shelf = z > 0 ? -Math.pow(z / 18, 1.25) * 1.6 - Math.max(0, z - 40) * 0.08 : 0;
  // The shore swings out and back a little along the beach
  const bay = Math.sin(x / 70) * 1.2 + Math.sin(x / 23 + 1) * 0.4;
  return 0.12 - (z - bay) * 0.035 + dune + shelf + ripple + (z < -2 ? 0 : 0);
}

export interface Beach {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  water: THREE.ShaderMaterial;
  /** Where the boss starts crawling from and where his drag mark in the sand leads. */
  bossFrom: THREE.Vector3;
  /** Draw his drag mark on up to here (where his feet are now). */
  dragTo(p: THREE.Vector3): void;
  update(dt: number, time: number, cam: THREE.Camera): void;
}

function sandTexture(): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const x = i % S;
    const y = Math.floor(i / S);
    const n = 0.9 + 0.1 * Math.random() + 0.05 * Math.sin((x + y * 0.3) * 0.08 + Math.sin(y * 0.05) * 3);
    const v = Math.min(255, Math.round(255 * n));
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = Math.round(v * 0.985);
  }
  g.putImageData(img, 0, 0);
  // A few shells and bits of coral
  for (let i = 0; i < 60; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,240,225,0.9)' : 'rgba(190,170,150,0.7)';
    g.beginPath();
    g.ellipse(Math.random() * S, Math.random() * S, 1 + Math.random() * 2.5, 1 + Math.random() * 1.5, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(70, 35);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** One palm: a leaning, ringed trunk and a crown of drooping fronds, as geometry for merging. */
function palm(x: number, z: number, h: number, lean: number, yaw: number, seed: number): { trunk: THREE.BufferGeometry; fronds: THREE.BufferGeometry; nuts: THREE.BufferGeometry } {
  const y0 = sandY(x, z) - 0.2;
  const lx = Math.cos(yaw);
  const lz = Math.sin(yaw);
  const at = (u: number): THREE.Vector3 => {
    const bend = Math.pow(u, 1.6) * lean;
    return new THREE.Vector3(x + lx * bend, y0 + u * h, z + lz * bend);
  };
  const trunkParts: THREE.BufferGeometry[] = [];
  const segs = 12;
  for (let i = 0; i < segs; i++) {
    const a = at(i / segs);
    const b = at((i + 1) / segs);
    const r0 = 0.24 - (i / segs) * 0.09;
    const r1 = 0.24 - ((i + 1) / segs) * 0.09;
    const len = a.distanceTo(b);
    const c = new THREE.CylinderGeometry(r1, r0 * 1.06, len, 9, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    c.applyQuaternion(q);
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    // Ring by ring: each segment darker at its base
    const n = c.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    const uv = c.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < n; k++) {
      const s = 0.55 + 0.45 * uv.getY(k);
      col.set([0.52 * s, 0.42 * s, 0.31 * s], k * 3);
    }
    c.setAttribute('color', new THREE.BufferAttribute(col, 3));
    trunkParts.push(c.toNonIndexed());
  }
  const top = at(1);
  const frondParts: THREE.BufferGeometry[] = [];
  const nf = 9;
  for (let i = 0; i < nf; i++) {
    const ang = (i / nf) * Math.PI * 2 + seed;
    const len = 3.2 + ((i * 37 + seed * 11) % 7) * 0.12;
    const droop = 0.9 + ((i * 13) % 5) * 0.12;
    // A strip out from the crown, arching up then down, its leaflets as a wide sawtooth
    const pos: number[] = [];
    const col: number[] = [];
    const N = 10;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= N; k++) {
      const u = k / N;
      const out = u * len;
      const y = Math.sin(u * Math.PI * 0.5) * 0.9 - u * u * droop * 2.2;
      pts.push(new THREE.Vector3(Math.cos(ang) * out, y, Math.sin(ang) * out));
    }
    const side = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
    for (let k = 0; k < N; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const w0 = Math.sin(((k + 0.5) / N) * Math.PI) * 0.75 + 0.08;
      for (const sd of [1, -1]) {
        const tipA = a.clone().addScaledVector(side, sd * w0).add(new THREE.Vector3(0, -0.28, 0));
        const tipB = b.clone().addScaledVector(side, sd * w0 * 0.8).add(new THREE.Vector3(0, -0.3, 0));
        for (const p of [a, tipA, b, b, tipA, tipB]) pos.push(p.x + top.x, p.y + top.y, p.z + top.z);
        const g0 = 0.6 + 0.4 * (k / N);
        for (let m = 0; m < 6; m++) col.push(0.16 * g0, 0.42 * g0 + 0.05, 0.12 * g0);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    fg.computeVertexNormals();
    frondParts.push(fg);
  }
  const nutParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const s = new THREE.SphereGeometry(0.13, 7, 6);
    const a = (i / 4) * Math.PI * 2 + seed * 2;
    s.translate(top.x + Math.cos(a) * 0.2, top.y - 0.22, top.z + Math.sin(a) * 0.2);
    nutParts.push(s.toNonIndexed());
  }
  return { trunk: mergeGeometries(trunkParts, false)!, fronds: mergeGeometries(frondParts, false)!, nuts: mergeGeometries(nutParts, false)! };
}

function rock(x: number, z: number, s: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(s, 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const k = 1 + fbm(v.x * 1.3 + seed, v.y * 1.3 + v.z, 3) * 0.45;
    v.multiplyScalar(k);
    v.y *= 0.62;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.translate(x, sandY(x, z) + s * 0.2, z);
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}

export function buildBeach(): Beach {
  const scene = new THREE.Scene();
  const sky = skyDome();
  const su = (sky.material as THREE.ShaderMaterial).uniforms;
  su.uZenith.value.setHex(0x1f6fc4);
  su.uHorizon.value.setHex(0xcfe6f2);
  su.uSun.value.copy(BEACH_SUN);
  scene.add(sky);
  scene.fog = new THREE.Fog(0xcfe6f2, 260, 1800);

  const sun = new THREE.DirectionalLight(0xfff3dc, 3.1);
  sun.position.copy(BEACH_SUN).multiplyScalar(100);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xbfe3ff, 0xf1dfb6, 1.15));

  // ---- the sand
  const W = 520;
  const D = 260;
  const sand = new THREE.PlaneGeometry(W, D, 260, 160);
  sand.rotateX(-Math.PI / 2);
  sand.translate(0, 0, -D / 2 + 70);
  const sp = sand.getAttribute('position') as THREE.BufferAttribute;
  const scol = new Float32Array(sp.count * 3);
  const dry = new THREE.Color(0xf3e6c4);
  const wet = new THREE.Color(0xc9b384);
  const under = new THREE.Color(0xd8cfa8);
  const grass = new THREE.Color(0x7a9a4a);
  const c = new THREE.Color();
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const z = sp.getZ(i);
    const y = sandY(x, z);
    sp.setY(i, y);
    if (y < -0.05) c.copy(under);
    else if (y < 0.28) c.copy(wet).lerp(dry, THREE.MathUtils.smoothstep(y, 0.05, 0.28));
    else c.copy(dry);
    if (z < -30) c.lerp(grass, THREE.MathUtils.smoothstep(-z, 30, 46) * (0.6 + 0.4 * fbm(x / 8, z / 8, 2)));
    c.multiplyScalar(0.96 + 0.06 * fbm(x / 3, z / 3, 2));
    scol.set([c.r, c.g, c.b], i * 3);
  }
  sand.setAttribute('color', new THREE.BufferAttribute(scol, 3));
  sand.computeVertexNormals();
  const sandMesh = new THREE.Mesh(sand, new THREE.MeshStandardMaterial({ vertexColors: true, map: sandTexture(), roughness: 0.96 }));
  scene.add(sandMesh);

  // ---- the boss's drag mark: a wet, dark furrow from where he came out of the sea, the
  // scuffs of his toes down it, the sand banked up either side; it grows behind him as he goes
  const bossFrom = new THREE.Vector3(-22.5, 0, 2.4);
  const drag = dragTrail();
  scene.add(drag.mesh);
  {
    // (to under his thighs as he lies at the start: from there it's drawn on behind him)
    const to = new THREE.Vector3(-24.51, 0, -3.31);
    for (let k = 0; k <= 40; k++) {
      const p = bossFrom.clone().lerp(to, k / 40);
      p.x += Math.sin((k / 40) * 9) * 0.12;
      drag.add(p);
    }
  }

  // ---- the water: shallow and clear over the sand, turquoise out over the reef, deep blue past it
  const wg = new THREE.PlaneGeometry(2400, 1300, 240, 120);
  wg.rotateX(-Math.PI / 2);
  wg.translate(0, 0, 640);
  const wp = wg.getAttribute('position') as THREE.BufferAttribute;
  // (its points packed in along the shore where he is, a few hundred metres apart by the horizon: the
  // waves break along lines of its depth, and those want to be curves)
  for (let i = 0; i < wp.count; i++) {
    const u = wp.getX(i) / 1200;
    wp.setX(i, Math.sign(u) * Math.pow(Math.abs(u), 1.8) * 1200);
    wp.setZ(i, -10 + 1300 * Math.pow((wp.getZ(i) + 10) / 1300, 2.3));
  }
  const depth = new Float32Array(wp.count);
  for (let i = 0; i < wp.count; i++) depth[i] = -sandY(wp.getX(i), Math.min(wp.getZ(i), 120)) - Math.max(0, wp.getZ(i) - 120) * 0.12;
  wg.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
  const water = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uTile: { value: seaTile() },
      uSun: { value: BEACH_SUN.clone() },
      uShallow: { value: new THREE.Color(0x4cc6b6) },
      uMid: { value: new THREE.Color(0x0f8fa8) },
      uDeep: { value: new THREE.Color(0x064468) },
      uSky: { value: new THREE.Color(0x5f9fd0) },
      uFog: { value: new THREE.Color(0xcfe6f2) }
    },
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;
      varying float vDepth;
      varying vec3 vWorld;
      void main() {
        vec3 p = position;
        // The swell, dying away as it comes into the shallows
        float sw = smoothstep(0.0, 2.0, aDepth);
        p.y += (sin(p.z * 0.35 - uTime * 1.3) * 0.06 + sin(p.x * 0.21 + p.z * 0.1 - uTime * 0.9) * 0.04) * sw;
        // The wash running up the sand and back
        p.y += sin(uTime * 0.55) * 0.035 + 0.01;
        vDepth = aDepth;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSun, uShallow, uMid, uDeep, uSky, uFog;
      varying float vDepth;
      varying vec3 vWorld;
      ${SEA_GLSL}
      void main() {
        float wash = sin(uTime * 0.55) * 0.035 + 0.01;
        float d = vDepth + wash;
        if (d < -0.02) discard;
        vec2 p = vWorld.xz;
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 v = toCam / dist;
        float fp = max(length(dFdx(p)), length(dFdy(p)));
        // Hardly a ripple in the shallows, the breeze on it further out
        float patchy = texture2D(uTile, p / 410.0 + uTime * 0.0012).b;
        Sea w = seaAt(p + vec2(0.0, uTime * -0.7), fp, mix(0.42, 1.0, smoothstep(0.4, 14.0, d)) * (0.72 + 0.56 * patchy));
        vec3 n = normalize(vec3(-w.g.x, 1.0, -w.g.y));

        // Clear over the sand, going green and then blue as the bottom drops away
        vec3 body = mix(uShallow, uMid, 1.0 - exp(-d * 0.55));
        body = mix(body, uDeep, 1.0 - exp(-max(d - 2.0, 0.0) * 0.16));
        // Weed and rock down there, in patches
        float beds = smoothstep(0.52, 0.66, texture2D(uTile, p / 173.0 + 0.31).b * 0.6 + texture2D(uTile, p / 61.0).b * 0.4);
        body *= 1.0 - 0.34 * beds * smoothstep(0.7, 1.8, d) * (1.0 - smoothstep(6.0, 14.0, d));
        // The sun through the ripples, netted over the sand
        float net = abs(texture2D(uTile, p / 7.0 + vec2(uTime * 0.035, 0.0)).b + texture2D(uTile, p.yx / 6.1 - vec2(0.0, uTime * 0.03)).b - 1.0);
        float caus = pow(1.0 - clamp(net * 2.6, 0.0, 1.0), 5.0) * smoothstep(0.05, 0.4, d) * exp(-d * 0.7) * (1.0 - smoothstep(15.0, 90.0, dist));
        body += vec3(0.34, 0.36, 0.27) * caus;
        body += vec3(0.0, 0.05, 0.05) * max(w.h, 0.0) * smoothstep(1.0, 5.0, d);

        float fres = seaFresnel(max(dot(n, v), 0.02), w.rough);
        vec3 r = reflect(-v, n);
        vec3 col = mix(body, mix(uFog, uSky, pow(clamp(abs(r.y) + sqrt(w.rough) * 0.75, 0.0, 1.0), 0.55)), fres);
        float glit = min(seaGlitter(w.g, v, uSun, w.rough) * 1.2, 4.0);
        col += vec3(1.0, 0.95, 0.84) * glit;

        // Foam where it breaks on the sand: small waves rolling in one behind another, each with a
        // bright front and a net of old foam trailing out after it, and the last of it thin on the sand
        float lace = texture2D(uTile, p / 5.3 + vec2(0.0, uTime * 0.012)).b * 0.55 + texture2D(uTile, p.yx / 2.3 + uTime * 0.01).b * 0.45;
        float holes = 1.0 - smoothstep(0.02, 0.1, abs(lace - 0.5));
        float along = (texture2D(uTile, vec2(p.x / 95.0, uTime * 0.006)).b - 0.5) * 2.2;
        float ph = fract(d * 1.05 + uTime * 0.13 + along * 0.55);
        float shoaling = smoothstep(0.03, 0.16, d) * (1.0 - smoothstep(0.55, 1.25, d));
        float front = smoothstep(0.0, 0.035, ph) * (1.0 - smoothstep(0.07, 0.17, ph));
        float trail = (1.0 - smoothstep(0.12, 0.75, ph)) * holes;
        float edge = 1.0 - smoothstep(0.012, 0.05 + 0.06 * lace, d);
        float foam = clamp(front * shoaling * smoothstep(0.3, 0.55, lace + 0.12) + trail * shoaling * 0.62 + edge * (0.35 + 0.65 * holes), 0.0, 1.0);
        // Out past that, the odd crest going over
        foam = max(foam, smoothstep(0.46, 0.6, w.fold + (lace - 0.5) * 0.3 + (patchy - 0.5) * 0.4) * smoothstep(5.0, 14.0, d) * (1.0 - smoothstep(1.0, 6.0, fp)) * 0.8);
        col = mix(col, vec3(0.95, 0.97, 0.98), foam * 0.94);
        float alpha = clamp(max(mix(0.2, 0.97, 1.0 - exp(-max(d, 0.0) * 1.15)), max(fres, foam * 0.94)) + min(glit, 1.0) * 0.5, 0.0, 1.0);
        float fogF = smoothstep(260.0, 1800.0, dist);
        col = mix(col, uFog, fogF);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const waterMesh = new THREE.Mesh(wg, water);
  waterMesh.renderOrder = 1;
  scene.add(waterMesh);

  // ---- the palms along the top of the beach, and a couple leaning out over it
  const trunks: THREE.BufferGeometry[] = [];
  const fronds: THREE.BufferGeometry[] = [];
  const nuts: THREE.BufferGeometry[] = [];
  let s = 11;
  const rnd = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < 46; i++) {
    const x = -180 + i * 8 + (rnd() - 0.5) * 6;
    const z = -16 - rnd() * 22 - (Math.abs(x) < 12 ? 4 : 0);
    const p = palm(x, z, 7 + rnd() * 5, 1.2 + rnd() * 2.8, Math.PI / 2 + (rnd() - 0.5) * 1.6, rnd() * 6);
    trunks.push(p.trunk);
    fronds.push(p.fronds);
    nuts.push(p.nuts);
  }
  for (const [x, z, lean] of [[14, -11, 4.6], [-22, -10, 5.2], [38, -12, 3.8]] as const) {
    const p = palm(x, z, 8.5, lean, Math.PI / 2 + 0.2, x);
    trunks.push(p.trunk);
    fronds.push(p.fronds);
    nuts.push(p.nuts);
  }
  scene.add(new THREE.Mesh(mergeGeometries(trunks, false)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  scene.add(new THREE.Mesh(mergeGeometries(fronds, false)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })));
  scene.add(new THREE.Mesh(mergeGeometries(nuts, false)!, new THREE.MeshStandardMaterial({ color: 0x5a4126, roughness: 0.8 })));

  // ---- the jungle behind: a green hill, and bushes heaped along its foot
  {
    const g = new THREE.PlaneGeometry(900, 500, 120, 60);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -290);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const k = THREE.MathUtils.smoothstep(-z, 44, 140);
      const y = sandY(x, Math.max(z, -45)) + k * (26 + 52 * Math.exp(-Math.pow(x / 160, 2))) * (0.7 + 0.6 * (fbm(x / 70, z / 70, 4) * 0.5 + 0.5)) - (z > -46 ? 1 : 0);
      p.setY(i, y);
      const g0 = 0.75 + 0.5 * (fbm(x / 20, z / 20, 3) * 0.5 + 0.5);
      col.set([0.12 * g0, 0.33 * g0, 0.12 * g0], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ng = g.toNonIndexed();
    ng.computeVertexNormals();
    scene.add(new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true })));
    const bush = new THREE.IcosahedronGeometry(1, 1);
    const n = 260;
    const inst = new THREE.InstancedMesh(bush, new THREE.MeshStandardMaterial({ color: 0x2f6a2a, roughness: 0.9, flatShading: true }), n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const cc = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const x = -200 + rnd() * 400;
      const z = -38 - rnd() * 22;
      const sc = 1.2 + rnd() * 2.4;
      q.setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd()));
      m.compose(new THREE.Vector3(x, sandY(x, z) + sc * 0.3, z), q, new THREE.Vector3(sc * 1.3, sc, sc * 1.2));
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, cc.setHSL(0.27 + rnd() * 0.06, 0.55, 0.2 + rnd() * 0.12));
    }
    scene.add(inst);
    // The forest on the hill: round crowns on short trunks, a few hundred of them, one draw each
    const hillY = (x: number, z: number): number => {
      const k = THREE.MathUtils.smoothstep(-z, 44, 140);
      return sandY(x, Math.max(z, -45)) + k * (26 + 52 * Math.exp(-Math.pow(x / 160, 2))) * (0.7 + 0.6 * (fbm(x / 70, z / 70, 4) * 0.5 + 0.5)) - 1;
    };
    const nt = 1500;
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), nt);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 1, 5), new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.95 }), nt);
    for (let i = 0; i < nt; i++) {
      const x = -300 + rnd() * 600;
      const z = -44 - Math.pow(rnd(), 0.8) * 210;
      const y = hillY(x, z);
      const h = 3 + rnd() * 5;
      const r = 2.2 + rnd() * 2.8;
      m.compose(new THREE.Vector3(x, y + h * 0.5, z), q.identity(), new THREE.Vector3(1, h, 1));
      trunk.setMatrixAt(i, m);
      q.setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd()));
      m.compose(new THREE.Vector3(x, y + h + r * 0.5, z), q, new THREE.Vector3(r * 1.15, r * 0.85, r));
      crown.setMatrixAt(i, m);
      crown.setColorAt(i, cc.setHSL(0.24 + rnd() * 0.1, 0.5 + rnd() * 0.2, 0.16 + rnd() * 0.14));
    }
    scene.add(trunk, crown);
  }

  // ---- rocks: a dark spit of them out into the water at the far end, a few on the sand
  {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 18; i++) parts.push(rock(-84 - i * 2.6 + Math.sin(i) * 2, 4 + i * 1.9 + Math.cos(i * 1.7) * 2, 1.2 + (i % 4) * 0.7, i));
    for (let i = 0; i < 12; i++) parts.push(rock(70 + i * 3, 2 + i * 2.2 + Math.sin(i * 2) * 1.5, 1 + (i % 3) * 0.8, i + 40));
    for (const [x, z, sz] of [[9, -4, 0.45], [-14, -7, 0.6], [24, -2, 0.35], [-33, -9, 0.5]] as const) parts.push(rock(x, z, sz, x));
    scene.add(new THREE.Mesh(mergeGeometries(parts, false)!, new THREE.MeshStandardMaterial({ color: 0x4f4a45, roughness: 0.88, flatShading: true })));
  }

  // ---- driftwood, and the van they came in, nose up the beach, still dripping
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x9c8c78, roughness: 0.95 });
    for (const [x, z, r, l] of [[6, -6, 0.6, 2.8], [-9, -3.6, 2.1, 1.9], [19, -8.5, -0.4, 3.4]] as const) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, l, 7), wood);
      log.rotation.set(Math.PI / 2, 0, r);
      log.position.set(x, sandY(x, z) + 0.08, z);
      scene.add(log);
    }
    const van = crewVan();
    van.group.position.set(9.5, sandY(9.5, 3.5) - 0.18, 3.5);
    van.group.rotation.set(0.03, -2.5, 0.04);
    scene.add(van.group);
  }

  const update = (_dt: number, time: number, cam: THREE.Camera): void => {
    water.uniforms.uTime.value = time;
    sky.position.copy(cam.position);
  };
  return { scene, sun, water, bossFrom, update, dragTo: (p: THREE.Vector3) => drag.to(p) };
}

/** A furrow in the sand, laid point by point along the ground. */
function dragTrail(): { mesh: THREE.Mesh; add(p: THREE.Vector3): void; to(p: THREE.Vector3): void } {
  const MAX = 700;
  const W = 0.36;
  const pos = new Float32Array(MAX * 2 * 3);
  const uv = new Float32Array(MAX * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i < MAX - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const nrm = new Float32Array(MAX * 2 * 3);
  for (let i = 0; i < MAX * 2; i++) nrm[i * 3 + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.setDrawRange(0, 0);
  // Across it: banked-up pale lips, a dark wet trough, two toe scuffs; streaked along its run
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 128;
  const cg = cv.getContext('2d')!;
  const img = cg.createImageData(64, 128);
  const gauss = (u: number, c: number, w: number): number => Math.exp(-((u - c) * (u - c)) / (w * w));
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const u = x / 63;
      const streak = 0.75 + 0.25 * Math.sin(x * 1.3 + Math.sin(y * 0.09 + x) * 2.2);
      const trough = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.1) / 0.8))), 0.7) * 0.62 * streak;
      const toes = (gauss(u, 0.36, 0.035) + gauss(u, 0.64, 0.035)) * (0.6 + 0.4 * Math.sin(y * 0.4 + x * 0.2));
      const lip = gauss(u, 0.06, 0.04) + gauss(u, 0.94, 0.04);
      let r = 118, gg = 94, b = 62;
      let al = trough;
      if (toes > 0.05) {
        const t = Math.min(1, toes);
        r = r * (1 - t) + 88 * t;
        gg = gg * (1 - t) + 68 * t;
        b = b * (1 - t) + 44 * t;
        al = Math.max(al, 0.8 * t);
      }
      if (lip > al) {
        r = 252;
        gg = 243;
        b = 220;
        al = lip * 0.55;
      }
      const o = (y * 64 + x) * 4;
      img.data[o] = r;
      img.data[o + 1] = gg;
      img.data[o + 2] = b;
      img.data[o + 3] = Math.round(Math.min(1, al) * 255);
    }
  }
  cg.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  const pts: THREE.Vector3[] = [];
  let run = 0;
  const put = (i: number): void => {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = Math.hypot(dx, dz) || 1;
    const sx = (-dz / L) * W;
    const sz = (dx / L) * W;
    const v = p.y; // (the run so far, kept in y)
    pos.set([p.x - sx, sandY(p.x - sx, p.z - sz) + 0.012, p.z - sz, p.x + sx, sandY(p.x + sx, p.z + sz) + 0.012, p.z + sz], i * 6);
    uv.set([0, v, 1, v], i * 4);
  };
  const add = (q: THREE.Vector3): void => {
    if (pts.length >= MAX) return;
    const last = pts[pts.length - 1];
    if (last) run += Math.hypot(q.x - last.x, q.z - last.z) / 1.4;
    pts.push(new THREE.Vector3(q.x, run, q.z));
    const n = pts.length;
    put(n - 1);
    if (n > 1) put(n - 2);
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    g.setDrawRange(0, Math.max(0, (n - 1) * 6));
  };
  return {
    mesh,
    add,
    to(p: THREE.Vector3): void {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.12) add(p);
    }
  };
}
