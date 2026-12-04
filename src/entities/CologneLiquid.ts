import * as THREE from 'three';
import type { CologneId } from './Colognes';

/**
 * CologneLiquid — the scent inside a bottle in the menu's display case: its
 * own colour each, filled part way, and sloshing when the bottle's turned.
 *
 * The liquid is the bottle's own body shrunk inside the glass, cut off by a
 * plane in its shader: everything above the surface is thrown away, and the
 * inside faces showing through the cut are drawn as the flat top of it. The
 * plane passes through a point fixed in the bottle at the fill line, and its
 * normal is the surface's: straight up when the bottle's left alone however
 * it's tipped, tilted while it's moving. That tilt is a damped spring toward
 * where the liquid would settle: square to gravity less the acceleration of
 * the liquid itself (pushed by the walls round it as the bottle turns about
 * the stand's centre), with a kick from the walls swinging round it and a
 * ripple across the top while it's moving.
 */

/** Each one's own colour, its top (lit from above, paler) and how full. */
const LIQUID: Record<CologneId, { color: number; fill: number }> = {
  keypad: { color: 0x8c8a6a, fill: 0.62 }, // dusty khaki: old handset
  scam: { color: 0x1f9e4a, fill: 0.7 }, // banknote green
  declined: { color: 0xb8650f, fill: 0.68 }, // whisky
  tikka: { color: 0xb3121a, fill: 0.55 }, // tikka red
  sweat: { color: 0x4fb2dc, fill: 0.66 }, // pale, fresh, a little salty
  davi: { color: 0x5e2c12, fill: 0.72 }, // leather-chair brown
  delhi: { color: 0xffb000, fill: 0.7 }, // marigold
  pit: { color: 0x3f4f2a, fill: 0.6 }, // pit water
  deadbull: { color: 0xff2d6f, fill: 0.7 }, // neon energy-drink pink
  curry: { color: 0xe0661a, fill: 0.75 }, // butter chicken
  haheed: { color: 0x7b2fbf, fill: 0.66 }, // night-flight purple
  microsuf: { color: 0x0a9fc4, fill: 0.68 }, // screen cyan
  pubjae: { color: 0xf2d21a, fill: 0.7 }, // winner winner gold
  odore: { color: 0xeec25e, fill: 0.7 }, // champagne
  maw: { color: 0x8cff1a, fill: 0.64 } // acid green
};

const G = 9.8;
/** The surface's own swing: ~2 Hz, settling in a couple of seconds. */
const W0 = 2 * Math.PI * 2.0;
const ZETA = 0.11;
/** How much of the walls' swing about it the liquid is carried with, and the most it ever tilts. */
const CARRY = 0.06;
const MAX_TILT = 1.1;

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _a = new THREE.Vector3();
const _m = new THREE.Matrix3();

export class CologneLiquid {
  readonly mesh: THREE.Mesh;
  private uniforms = {
    uP: { value: new THREE.Vector3() },
    uN: { value: new THREE.Vector3(0, 1, 0) },
    uTop: { value: new THREE.Color() },
    uRipple: { value: 0 },
    uTime: { value: 0 },
    uDir: { value: new THREE.Vector3(1, 0, 0) }
  };
  /** The fill line's point, in the liquid's own frame. */
  private local = new THREE.Vector3();
  /** The surface's tilt off level (a horizontal vector: the normal is up + this) and how fast it's going. */
  private tilt = new THREE.Vector3();
  private tiltV = new THREE.Vector3();
  // Where the liquid was, how it was moving, and the bottle's turn, last step
  private prevC: THREE.Vector3 | null = null;
  private prevV = new THREE.Vector3();
  private prevQ = new THREE.Quaternion();
  private prevW = new THREE.Vector3();
  private time = 0;

  constructor(id: CologneId, body: THREE.Mesh) {
    const spec = LIQUID[id];
    const color = new THREE.Color(spec.color);
    this.uniforms.uTop.value.copy(color).lerp(new THREE.Color(0xffffff), 0.12);
    // The body's shape, a little inside its glass: a wall's thickness all round, the floor thicker
    const geo = body.geometry.clone();
    geo.computeBoundingBox();
    // (copied: moving the geometry recomputes its bounding box in place)
    const bb = geo.boundingBox!.clone();
    const size = bb.getSize(new THREE.Vector3());
    const c = bb.getCenter(new THREE.Vector3());
    const wall = 0.0035;
    const sx = Math.max(0.5, (size.x - 2 * wall) / size.x);
    const sz = Math.max(0.5, (size.z - 2 * wall) / size.z);
    const sy = Math.max(0.5, (size.y - 3 * wall) / size.y);
    geo.translate(-c.x, -bb.min.y, -c.z);
    geo.scale(sx, sy, sz);
    geo.translate(c.x, bb.min.y + 2.2 * wall, c.z);
    // Its faces must face out (the shader tells the walls from the top by which side it's seeing);
    // some bodies are built inside out, which a solid bottle never shows
    if (signedVolume(geo) < 0) flipWinding(geo);
    geo.computeVertexNormals();
    const inner = size.y * sy;
    this.local.set(c.x, bb.min.y + 2.2 * wall + inner * spec.fill, c.z);

    const mat = new THREE.MeshStandardMaterial({
      color,
      // (the glass round it does the shine: a mirror-smooth liquid just reflects the studio's lights, white)
      roughness: 0.45,
      metalness: 0,
      envMapIntensity: 0.25,
      emissive: color,
      emissiveIntensity: 0.12,
      side: THREE.DoubleSide
    });
    const u = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLiqW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLiqW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vLiqW;
uniform vec3 uP;
uniform vec3 uN;
uniform vec3 uTop;
uniform vec3 uDir;
uniform float uRipple;
uniform float uTime;`
        )
        .replace(
          'void main() {',
          `void main() {
  // Above the surface: none of it. The top ripples while it's moving.
  vec3 rel = vLiqW - uP;
  float along = dot(rel, uDir);
  float across = dot(rel, normalize(cross(uN, uDir)));
  float wave = uRipple * (sin(along * 260.0 - uTime * 9.0) * 0.6 + sin(across * 210.0 + uTime * 7.0) * 0.4);
  if (dot(rel, uN) > wave) discard;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  // Seen through the cut, the inside of the far wall is the top of the liquid: paler, flat
  if (!gl_FrontFacing) diffuseColor.rgb = uTop;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
  if (!gl_FrontFacing) normal = normalize((viewMatrix * vec4(uN, 0.0)).xyz);`
        );
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(body.position);
    this.mesh.quaternion.copy(body.quaternion);
    this.mesh.scale.copy(body.scale);
    this.mesh.name = 'liquid';
    // The surface as it is for this very draw: the fill point carried by the bottle, the normal off the spring
    this.mesh.onBeforeRender = () => {
      u.uP.value.copy(this.local).applyMatrix4(this.mesh.matrixWorld);
      u.uN.value.set(this.tilt.x, 1, this.tilt.z).normalize();
      u.uTime.value = this.time;
    };
    body.parent!.add(this.mesh);
  }

  /** One step of the slosh, after the bottle's been moved for the frame (its world matrix from the last draw is fine). */
  step(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const m = this.mesh;
    m.updateWorldMatrix(true, false);
    const c = _v.copy(this.local).applyMatrix4(m.matrixWorld);
    m.getWorldQuaternion(_q);
    if (!this.prevC) {
      this.prevC = c.clone();
      this.prevQ.copy(_q);
      return;
    }
    // The liquid's own acceleration (it rides round the stand's centre as the bottle turns)
    const vel = _w.copy(c).sub(this.prevC).divideScalar(dt);
    const acc = _a.copy(vel).sub(this.prevV).divideScalar(dt);
    this.prevV.copy(vel);
    this.prevC.copy(c);
    // The bottle's turn this step, as an angular velocity
    _qp.copy(this.prevQ).invert().premultiply(_q);
    if (_qp.w < 0) _qp.set(-_qp.x, -_qp.y, -_qp.z, -_qp.w);
    const s = Math.sqrt(Math.max(0, 1 - _qp.w * _qp.w));
    const ang = 2 * Math.acos(Math.min(1, _qp.w));
    const omega = new THREE.Vector3();
    if (s > 1e-6) omega.set(_qp.x / s, _qp.y / s, _qp.z / s).multiplyScalar(ang / dt);
    this.prevQ.copy(_q);
    const alpha = omega.clone().sub(this.prevW).divideScalar(dt);
    this.prevW.copy(omega);
    // Where it would settle: square to gravity less its acceleration (a hard jerk is capped, as the glass would)
    const want = new THREE.Vector3(-acc.x / G, 0, -acc.z / G);
    // The walls swinging about a level axis drag the liquid after them before it can run back
    want.add(_a.copy(omega).cross(UP).multiplyScalar(-CARRY));
    // And a turn about the upright, sped up or slowed, slops it across the bottle's flat way
    const across = new THREE.Vector3(1, 0, 0).applyMatrix3(_m.setFromMatrix4(m.matrixWorld)).setY(0);
    if (across.lengthSq() > 1e-6) want.addScaledVector(across.normalize(), THREE.MathUtils.clamp(alpha.y * 0.004, -0.4, 0.4));
    if (want.length() > MAX_TILT) want.setLength(MAX_TILT);
    // The spring: toward it, swinging past and back, dying away (in small steps: a slow frame mustn't blow it up)
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const f = want.clone().sub(this.tilt).multiplyScalar(W0 * W0).addScaledVector(this.tiltV, -2 * ZETA * W0);
      this.tiltV.addScaledVector(f, h);
      this.tilt.addScaledVector(this.tiltV, h);
    }
    if (this.tilt.length() > MAX_TILT) this.tilt.setLength(MAX_TILT);
    // The ripple across the top, as big as the slosh is lively; along the way it's swinging
    const lively = this.tiltV.length();
    this.uniforms.uRipple.value = Math.min(0.0016, lively * 0.0009);
    if (lively > 1e-3) this.uniforms.uDir.value.copy(this.tiltV).setY(0).normalize();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * Fill a bottle for the display case: its body made glass you can see the
 * liquid through (tinted the body's own colour, so a black bottle is smoked
 * glass), and the liquid put in it. The body is the first thing built.
 */
export function fillBottle(id: CologneId, bottle: THREE.Group): CologneLiquid | null {
  // (the whisky and the champagne that were painted in, solid, make way for the real thing)
  if (id === 'declined' || id === 'odore') {
    const solid = bottle.children[1] as THREE.Mesh;
    if (solid?.isMesh) {
      solid.removeFromParent();
      solid.geometry.dispose();
    }
  }
  const body = bottle.children[0] as THREE.Mesh;
  if (!body?.isMesh) return null;
  const old = body.material as THREE.MeshStandardMaterial;
  const tint = old.color.clone();
  // Dark bodies lifted so the smoke still reads as glass; the light ones cleared a little
  const lum = tint.r * 0.3 + tint.g * 0.59 + tint.b * 0.11;
  if (lum < 0.12) tint.lerp(new THREE.Color(0x3a3d44), 0.6);
  body.material = new THREE.MeshPhysicalMaterial({
    color: tint,
    roughness: 0.05,
    metalness: 0.1,
    transparent: true,
    opacity: lum < 0.12 ? 0.34 : 0.2,
    depthWrite: false,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.0,
    flatShading: old.flatShading
  });
  old.dispose();
  return new CologneLiquid(id, body);
}

/** The volume a closed mesh encloses: negative if its faces are wound inside out. */
function signedVolume(geo: THREE.BufferGeometry): number {
  const p = geo.attributes.position;
  const idx = geo.index;
  const n = idx ? idx.count : p.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, idx ? idx.getX(i) : i);
    b.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1);
    c.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2);
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

/** Every triangle turned the other way round. */
function flipWinding(geo: THREE.BufferGeometry): void {
  const idx = geo.index;
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const t = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, t);
    }
    idx.needsUpdate = true;
    return;
  }
  for (const name of Object.keys(geo.attributes)) {
    const at = geo.attributes[name] as THREE.BufferAttribute;
    const k = at.itemSize;
    for (let i = 0; i < at.count; i += 3) {
      for (let j = 0; j < k; j++) {
        const t = at.array[(i + 1) * k + j];
        (at.array as Float32Array)[(i + 1) * k + j] = at.array[(i + 2) * k + j];
        (at.array as Float32Array)[(i + 2) * k + j] = t;
      }
    }
    at.needsUpdate = true;
  }
}
