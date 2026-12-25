import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * WellCrowd — the people round the top of the Maut ka Kuan, three deep and
 * hanging over the rail: one mesh, one draw. Everything they do — up on their
 * toes, waving, clapping, a fistful of rupees held down for a rider to
 * snatch, a phone held up — is done in the vertex shader from a few numbers
 * each of them carries, so six hundred of them cost the CPU nothing a frame.
 * They go off when he comes by under them.
 */

/** What each vertex belongs to. */
const SHIRT = 0;
const SKIN = 1;
const HAIR = 2;
const TROUSERS = 3;

/** (up from the shoulder; `limb` −1 his right arm, 1 his left, 0 the rest of him) */
function part(g: THREE.BufferGeometry, what: number, limb = 0): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const n = out.attributes.position.count;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    a[i * 2] = what;
    a[i * 2 + 1] = limb;
  }
  out.setAttribute('aPart', new THREE.BufferAttribute(a, 2));
  return out;
}

function personGeometry(): THREE.BufferGeometry {
  const lathe = (pts: [number, number][], seg: number): THREE.LatheGeometry => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const list = [
    // Shirt: hem, waist, chest, over the shoulders to the collar
    part(lathe([[0.17, 0.7], [0.158, 0.86], [0.178, 1.1], [0.2, 1.27], [0.165, 1.37], [0.06, 1.42]], 9).scale(1.16, 1, 0.72), SHIRT),
    part(new THREE.CylinderGeometry(0.048, 0.058, 0.14, 6, 1, true).translate(0, 1.45, 0), SKIN),
    part(new THREE.SphereGeometry(0.115, 9, 7).scale(0.9, 1.16, 1).translate(0, 1.6, 0.005), SKIN),
    part(new THREE.SphereGeometry(0.124, 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.93, 1.15, 1.02).rotateX(-0.42).translate(0, 1.615, -0.008), HAIR)
  ];
  for (const s of [-1, 1]) {
    list.push(part(lathe([[0.05, 0.05], [0.062, 0.4], [0.092, 0.76]], 6).translate(s * 0.095, 0, 0), TROUSERS));
    list.push(part(new THREE.BoxGeometry(0.09, 0.07, 0.24).translate(s * 0.1, 0.035, 0.05), HAIR));
    // An arm, straight up off its own shoulder (the shader puts it there), a bend in it, half a sleeve
    list.push(part(new THREE.CylinderGeometry(0.047, 0.056, 0.24, 6, 1, true).translate(0, 0.11, 0), SHIRT, s));
    list.push(part(new THREE.CylinderGeometry(0.03, 0.04, 0.34, 6, 1, true).rotateX(0.12).translate(0, 0.38, 0.02), SKIN, s));
    list.push(part(new THREE.SphereGeometry(0.046, 6, 5).scale(0.8, 1.35, 0.6).translate(0, 0.59, 0.045), SKIN, s));
  }
  return mergeGeometries(list, false)!;
}

const SHIRTS = [0xd8d2c4, 0x2e5e8c, 0xa8322a, 0xe0b040, 0xf0ece2, 0x3c6e4a, 0x54402f, 0xc9693a, 0x7d8fa6, 0x23262e, 0x9c4a62, 0xb9c7cf, 0x6e7a46, 0xe8dcc0];
const SKINS = [0x8d5524, 0xa0683c, 0x6f4422, 0xb87f52, 0x5a3a22, 0x7d4e2c];
const HAIRS = [0x14100d, 0x1b1511, 0x120e0c, 0x2a1c12, 0x19130f, 0x4a4a4c, 0x8c2a20, 0xe8e2d4];
const TROUSER = [0x2b2d3a, 0x3a3430, 0x20242c, 0x5a5344, 0x34465e];

export class WellCrowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly u = {
    uT: { value: 0 },
    /** Where the show is: the angle round the drum they're all watching, and how hard. */
    uNear: { value: new THREE.Vector2(0, 0) }
  };

  /** `count` of them round a rail of radius `R`, their feet at `y`. */
  constructor(R: number, y: number, count: number) {
    const geo = personGeometry();
    const mat = new THREE.MeshLambertMaterial();
    const col = { iShirt: new Float32Array(count * 3), iSkin: new Float32Array(count * 3), iHair: new Float32Array(count * 3), iTrouser: new Float32Array(count * 3) };
    const how = new Float32Array(count * 4);
    const ang = new Float32Array(count * 2);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    const rows = 3;
    for (let i = 0; i < count; i++) {
      const row = i % rows;
      const a = ((i + row * 0.33) / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.012;
      const r = R + 0.42 + row * 0.62 + Math.random() * 0.16;
      // (a child here and there, up on something at the rail)
      const s = 0.93 + Math.random() * 0.15;
      m4.compose(new THREE.Vector3(Math.sin(a) * r, y + row * 0.17, Math.cos(a) * r), q.setFromAxisAngle(up, a + Math.PI + (Math.random() - 0.5) * 0.3), new THREE.Vector3(s * (0.94 + Math.random() * 0.14), s, s));
      mesh.setMatrixAt(i, m4);
      const pick = (list: number[]): THREE.Color => c.setHex(list[Math.floor(Math.random() * list.length)]);
      pick(SHIRTS).toArray(col.iShirt, i * 3);
      pick(SKINS).toArray(col.iSkin, i * 3);
      pick(HAIRS).toArray(col.iHair, i * 3);
      pick(TROUSER).toArray(col.iTrouser, i * 3);
      // Phase, pace, how worked up, and which of the things they do (those behind can't reach the rail)
      const d = Math.random();
      const act = row === 0 ? (d < 0.32 ? 2 : d < 0.52 ? 3 : d < 0.66 ? 4 : d < 0.8 ? 1 : 0) : d < 0.5 ? 0 : d < 0.72 ? 1 : d < 0.88 ? 4 : 2;
      how.set([Math.random() * 10, 0.8 + Math.random() * 0.5, Math.random(), act], i * 4);
      ang.set([a, row === 0 ? 0.3 + Math.random() * 0.22 : 0.08 + Math.random() * 0.08], i * 2);
    }
    for (const [k, v] of Object.entries(col)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(v, 3));
    geo.setAttribute('iHow', new THREE.InstancedBufferAttribute(how, 4));
    geo.setAttribute('iAng', new THREE.InstancedBufferAttribute(ang, 2));
    mesh.frustumCulled = false;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', /* glsl */ `#include <common>
          uniform float uT; uniform vec2 uNear;
          attribute vec2 aPart; attribute vec3 iShirt, iSkin, iHair, iTrouser; attribute vec4 iHow; attribute vec2 iAng;
          varying vec3 vWho;
          vec3 rx(vec3 p, float a){ float s = sin(a), c = cos(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
          vec3 rz(vec3 p, float a){ float s = sin(a), c = cos(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
          // How worked up he is: his own nature, and whether it's all going by under him
          float worked(){
            float d = abs(mod(iAng.x - uNear.x + PI, PI2) - PI);
            return clamp(0.35 + 0.4 * iHow.z + uNear.y * (1.0 - smoothstep(0.15, 0.9, d)), 0.0, 1.5);
          }
          vec3 person(vec3 p, bool at){
            float k = worked();
            float t = uT * iHow.y * 6.2 + iHow.x;
            if (aPart.y != 0.0) {
              float s = aPart.y, a = iHow.w;
              float fwd, out_;
              if (a < 0.5) { fwd = 0.3 + 0.25 * sin(t); out_ = 0.3 + 0.32 * sin(t * 1.1 + s) * k; }
              else if (a < 1.5) { fwd = 1.15; out_ = -0.2 + 0.2 * sin(t * 1.9); }
              else if (a < 2.5) { fwd = 2.35 - 1.6 * smoothstep(0.75, 1.3, k) ; out_ = 0.28; }
              else if (a < 3.5) { if (s > 0.0) { fwd = 1.95 + 0.14 * sin(t * 1.4); out_ = 0.05 + 0.2 * sin(t * 1.7); } else { fwd = 2.4; out_ = 0.3; } }
              else { fwd = 1.12; out_ = -0.24; }
              p = rx(rz(p, -s * out_), fwd);
              if (at) p += vec3(s * 0.215, 1.31, 0.0);
            }
            p = rx(p, iAng.y * (0.8 + 0.35 * min(k, 1.0)) + 0.04 * sin(uT * 0.7 + iHow.x));
            if (at) p.y += abs(sin(t * 0.5)) * 0.11 * k * step(0.25, iHow.z);
            return p;
          }`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = person(normal, false);')
        .replace('#include <begin_vertex>', `vec3 transformed = person(position, true);
          vWho = aPart.x < 0.5 ? iShirt : aPart.x < 1.5 ? iSkin : aPart.x < 2.5 ? iHair : iTrouser;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWho;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= vWho;');
    };
    this.mesh = mesh;
  }

  /** `near`: the angle he's at round the drum; `k` how much it's worth shouting about (0..1). */
  update(t: number, near: number, k: number): void {
    this.u.uT.value = t;
    this.u.uNear.value.set(near, k);
  }
}
