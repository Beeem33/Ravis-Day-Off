import * as THREE from 'three';
import { RaviVisual, HAND, mixShape, type HandShape, type RaviRig, type SeatPose } from './RaviVisual';
import { rollableSleeves } from '../environment/Level20Props';

/**
 * Ravi on the roof of the van with a cigar: sat back on his left hand, one
 * leg out in front of him, the other knee up with his right forearm across
 * it. `puff` brings the cigar up to his mouth and back. The wind's in his
 * hair, his tie and his shirt.
 *
 * Model space throughout (he faces +Z, his left on +X), sat at the origin.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const mix = THREE.MathUtils.lerp;

/** The cigar between his first two fingers: held loose, straight-ish, the rest curled under. */
const CIGAR_HAND: HandShape = { fingers: [[24, 30, 16], [27, 33, 18], [44, 52, 30], [52, 58, 34]], thumb: [0.2, 0.42, 0.4], splay: [5, -4, 0, 0] };
const CIGAR_LIPS: HandShape = { fingers: [[14, 24, 14], [17, 27, 16], [52, 62, 36], [60, 68, 40]], thumb: [0.12, 0.35, 0.35], splay: [6, -5, 0, 0] };
/** His other hand flat on the roof behind him. */
const PROP_HAND: HandShape = { ...HAND.open, spread: 9 };

/** The back of his shirt between the belt and the collar, and out to the sleeves (model space, m). */
const BACK = { low: 1.0, high: 1.47, wide: 0.2 };

export interface SmokerState {
  /** 0 the hand on his knee .. 1 the cigar in his mouth. */
  puff: number;
  /** How hard he's drawing on it, 0..1: the end glows. */
  draw: number;
  /** His head: degrees to his left, degrees up. */
  yaw: number;
  tilt: number;
  /** 0..1, the wind. */
  wind: number;
}

export class RaviSmoker {
  readonly rig: RaviRig;
  /** The lit end, and his mouth, in the world (after update). */
  readonly ember = new THREE.Vector3();
  readonly mouth = new THREE.Vector3();
  /** The middle of his head, in the world. */
  readonly head = new THREE.Vector3();
  private readonly cigar = new THREE.Group();
  private readonly glow: THREE.MeshStandardMaterial;
  private readonly time = { value: 0 };
  private readonly windK = { value: 1 };

  constructor() {
    const rig = (this.rig = RaviVisual.rig('body'));
    // As the fight left him: sleeves up
    rollableSleeves(rig).set(1, 1);
    for (const m of rig.meshes) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
    }
    this.pressShirt();
    this.blowClothes();
    this.growHair();

    // ---- the cigar: +Y toward the lit end, its middle where his fingers have it
    const wrap = new THREE.MeshStandardMaterial({ map: leafTexture(), roughness: 0.82 });
    const roll = new THREE.Mesh(
      new THREE.LatheGeometry([[0.0045, -0.062], [0.0066, -0.06], [0.0082, -0.05], [0.0089, -0.02], [0.0089, 0.066]].map(([x, y]) => new THREE.Vector2(x, y)), 20),
      wrap
    );
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0093, 0.0093, 0.012, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xb8862c, roughness: 0.3, metalness: 0.55 }));
    band.position.y = -0.034;
    const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.005, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x9c1b1b, roughness: 0.4 }));
    band2.position.y = -0.034;
    const ash = new THREE.Mesh(
      new THREE.LatheGeometry([[0.0087, 0.071], [0.0086, 0.079], [0.0072, 0.085], [0.0001, 0.087]].map(([x, y]) => new THREE.Vector2(x, y)), 16),
      new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 1 })
    );
    this.glow = new THREE.MeshStandardMaterial({ color: 0x2a0d06, emissive: 0xff4a10, emissiveIntensity: 2 });
    const coal = new THREE.Mesh(new THREE.CylinderGeometry(0.0091, 0.0091, 0.006, 20), this.glow);
    coal.position.y = 0.0685;
    this.cigar.add(roll, band, band2, ash, coal);
    this.cigar.traverse((o) => (o.castShadow = true));
    rig.root.add(this.cigar);
  }

  /**
   * The back of his shirt's cut with a round ridge in it, the shape of his ribs; with the light
   * this low along it, that's a circle on his back. His own copy, eased flat there and nowhere else.
   */
  private pressShirt(): void {
    const m = this.rig.meshes.find((o) => (o.material as THREE.Material).name === 'G_Shirt');
    if (!m) return;
    const g = (m.geometry = m.geometry.clone());
    const P = g.attributes.position as THREE.BufferAttribute;
    const N = g.attributes.normal as THREE.BufferAttribute;
    const bind = (m as THREE.SkinnedMesh).bindMatrix;
    // Corners at the same place are one point of the cloth
    const id = new Map<string, number>();
    const of: number[] = [];
    const p: THREE.Vector3[] = [];
    const n: THREE.Vector3[] = [];
    for (let i = 0; i < P.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(P, i);
      const key = `${Math.round(v.x * 5e4)},${Math.round(v.y * 5e4)},${Math.round(v.z * 5e4)}`;
      let k = id.get(key);
      if (k === undefined) {
        id.set(key, (k = p.length));
        p.push(v);
        n.push(new THREE.Vector3());
      }
      n[k].add(new THREE.Vector3().fromBufferAttribute(N, i));
      of.push(k);
    }
    n.forEach((v) => v.normalize());
    const near = p.map(() => new Set<number>());
    const ix = g.index!;
    for (let i = 0; i < ix.count; i += 3)
      for (let j = 0; j < 3; j++) {
        const a = of[ix.getX(i + j)];
        const b = of[ix.getX(i + ((j + 1) % 3))];
        near[a].add(b).delete(a);
        near[b].add(a).delete(b);
      }
    // How much each gives: all of it across his back, none by the collar, the belt and the sleeves
    const S = THREE.MathUtils.smoothstep;
    const give = p.map((v, k) => {
      const w = v.clone().applyMatrix4(bind);
      const back = n[k].clone().transformDirection(bind);
      return S(-back.z, 0.0, 0.35) * S(w.y, BACK.low, BACK.low + 0.06) * (1 - S(w.y, BACK.high - 0.05, BACK.high)) * (1 - S(Math.abs(w.x), BACK.wide - 0.04, BACK.wide));
    });
    const ease = (of3: THREE.Vector3[], times: number): THREE.Vector3[] => {
      let now = of3;
      for (let t = 0; t < times; t++)
        now = now.map((v, k) => {
          if (!give[k] || !near[k].size) return v;
          const mid = new THREE.Vector3();
          for (const o of near[k]) mid.add(now[o]);
          return v.clone().lerp(mid.divideScalar(near[k].size), give[k] * 0.6);
        });
      return now;
    };
    const p2 = ease(p, 24);
    const n2 = ease(n, 60);
    for (let i = 0; i < P.count; i++) {
      const k = of[i];
      if (!give[k]) continue;
      P.setXYZ(i, p2[k].x, p2[k].y, p2[k].z);
      const v = n2[k].clone().normalize();
      N.setXYZ(i, v.x, v.y, v.z);
    }
  }

  /** His own copies of what the wind gets into. */
  private blowClothes(): void {
    for (const m of this.rig.meshes) {
      const src = m.material as THREE.MeshStandardMaterial;
      if (src.name !== 'G_Shirt' && src.name !== 'G_Tie') continue;
      const tie = src.name === 'G_Tie';
      const own = src.clone();
      const before = src.onBeforeCompile;
      const key = src.customProgramCacheKey();
      own.onBeforeCompile = (sh, r) => {
        if (!tie) before.call(src, sh, r);
        sh.uniforms.uT = this.time;
        sh.uniforms.uWind = this.windK;
        const move = tie
          ? /* glsl */ `
            {
              // Off his chest and out to his left, from the knot down, snapping
              float k = clamp((1.385 - position.y) / 0.35, 0.0, 1.0);
              float a = uWind * k * (0.72 + 0.2 * sin(uT * 2.3) + 0.10 * sin(k * 5.0 - uT * 9.0));
              vec2 q = position.xy - vec2(0.0, 1.385);
              float c = cos(a), s = sin(a);
              q = mat2(c, s, -s, c) * q;
              transformed.xy = q + vec2(0.0, 1.385);
              transformed.z += uWind * k * (0.055 + 0.045 * sin(k * 7.5 - uT * 15.0) + 0.02 * sin(k * 13.0 - uT * 23.0));
              transformed.y += uWind * k * 0.02 * sin(k * 6.0 - uT * 13.0);
            }`
          : /* glsl */ `
            {
              // Pressed on to his chest, filling and shaking at the back, the sides and the sleeves
              float loose = smoothstep(0.03, -0.09, position.z) * 0.8 + smoothstep(0.10, 0.19, abs(position.x)) * 0.55;
              loose *= smoothstep(0.96, 1.08, position.y);
              float w = sin(position.y * 34.0 + position.x * 21.0 - uT * 17.0) * 0.55 + sin(position.y * 19.0 - position.x * 33.0 + uT * 11.0) * 0.45;
              transformed += normal * uWind * loose * (0.007 + 0.0075 * w);
            }`;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; uniform float uWind;').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + move);
      };
      own.customProgramCacheKey = () => `l21-blown-${tie ? 'tie' : key}`;
      m.material = own;
    }
  }

  /**
   * His hair, let go in the wind: locks rooted over the top and back of his
   * own, combed back off his face and streaming.
   */
  private growHair(): void {
    const cap = this.rig.meshes.find((m) => (m.material as THREE.Material).name === 'G_Hair');
    const bone = this.rig.bones.get('head');
    if (!cap || !bone) return;
    const P = cap.geometry.attributes.position as THREE.BufferAttribute;
    const N = cap.geometry.attributes.normal as THREE.BufferAttribute;
    let s = 1234;
    const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    // Roots, spread out over it
    const order = Array.from({ length: P.count }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const roots: { p: THREE.Vector3; n: THREE.Vector3 }[] = [];
    const mid = V(0, 1.655, 0);
    for (const i of order) {
      const p = new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(cap.bindMatrix);
      if (p.y < 1.665 - Math.max(0, -p.z) * 0.35) continue;
      const n = new THREE.Vector3().fromBufferAttribute(N, i).transformDirection(cap.bindMatrix);
      if (n.dot(p.clone().sub(mid)) < 0) continue;
      if (roots.some((r) => r.p.distanceToSquared(p) < 0.0066 ** 2)) continue;
      roots.push({ p, n });
      if (roots.length >= 420) break;
    }
    const SEG = 9;
    const pos: number[] = [];
    const nor: number[] = [];
    const how: number[] = [];
    const idx: number[] = [];
    for (const { p, n } of roots) {
      const front = THREE.MathUtils.smoothstep(p.z, -0.03, 0.08);
      const top = THREE.MathUtils.smoothstep(p.y, 1.69, 1.74);
      const len = (0.038 + 0.05 * top + 0.03 * front * top) * (0.7 + 0.6 * rnd());
      const ph = rnd() * 6.28;
      const wide = 0.0052 + 0.003 * rnd();
      // Up out of his head, then over and back
      const d = n.clone().multiplyScalar(0.34).add(V((rnd() - 0.5) * 0.3, 0.05 + 0.34 * front, -0.8)).normalize();
      const back = V(p.x * 2.2 + (rnd() - 0.5) * 0.4, -0.32 + (rnd() - 0.5) * 0.26, -1).normalize();
      const at = p.clone().addScaledVector(n, -0.003);
      const base = pos.length / 3;
      for (let k = 0; k <= SEG; k++) {
        const u = k / SEG;
        const dir = d.clone().lerp(back, Math.min(1, u * 2.2)).normalize();
        if (k) at.addScaledVector(dir, len / SEG);
        const side = new THREE.Vector3().crossVectors(dir, n).normalize();
        const out = new THREE.Vector3().crossVectors(side, dir).normalize();
        const w = wide * Math.pow(1 - u, 0.65);
        for (const [a, b] of [[1, 0], [-0.5, 0.87], [-0.5, -0.87]]) {
          const o = side.clone().multiplyScalar(b).addScaledVector(out, a * 0.55);
          pos.push(at.x + o.x * w, at.y + o.y * w, at.z + o.z * w);
          o.normalize();
          nor.push(o.x, o.y, o.z);
          how.push(u, ph, len);
        }
        if (k)
          for (let j = 0; j < 3; j++) {
            const a = base + (k - 1) * 3 + j;
            const b = base + (k - 1) * 3 + ((j + 1) % 3);
            idx.push(a, b, a + 3, b, b + 3, a + 3);
          }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('aHow', new THREE.Float32BufferAttribute(how, 3));
    g.setIndex(idx);
    const mat = new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: 0.62, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.time;
      sh.uniforms.uWind = this.windK;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aHow; uniform float uT; uniform float uWind;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float u = aHow.x, ph = aHow.y;
          float k = u * u * aHow.z * uWind;
          // Gusts go back over him from the front
          float gust = 0.62 + 0.38 * sin(uT * 2.1 + position.z * 14.0) * sin(uT * 0.83 + 1.0);
          float a = uT * 13.0 - u * 3.4 + ph + position.z * 22.0;
          transformed.y += k * gust * (0.62 * sin(a) + 0.30 * sin(a * 1.73 + ph) + 0.12);
          transformed.x += k * gust * (0.46 * sin(a * 0.81 + ph * 2.0) + 0.2 * sin(uT * 3.1 + ph));
          transformed.z += k * 0.16 * sin(a * 1.31);
        }`
      );
    };
    mat.customProgramCacheKey = () => 'l21-hair';
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    // Its own space is his rest pose's: undo where the head bone was in that
    const r = RaviVisual.restBone('head');
    const hold = new THREE.Group();
    hold.matrixAutoUpdate = false;
    hold.matrix.compose(r.modelP, r.modelQ, V(1, 1, 1)).invert();
    hold.add(mesh);
    bone.add(hold);
  }

  update(t: number, s: SmokerState): void {
    this.time.value = t;
    this.windK.value = s.wind;
    const br = Math.sin(t * 1.5);
    const sway = Math.sin(t * 0.9) * 0.7 + Math.sin(t * 1.63 + 1) * 0.4;
    const k = s.puff;
    const lean = [-20 + sway * 0.5, 5, 6 + br * 0.5, 5 + br * 0.4, 5, 7 - s.tilt + k * 3];
    const pose = (hand: { wrist: THREE.Vector3; along: THREE.Vector3; palm: THREE.Vector3; elbow: THREE.Vector3; shape: HandShape }): SeatPose => ({
      hips: V(0, 0.115, 0),
      lean,
      twist: [0, -2, -3, -2, s.yaw * 0.35, s.yaw * 0.65],
      roll: [0, 2, 2, 1, -2 - sway * 0.5, -3],
      legs: {
        l: { ankle: V(0.15, 0.085, 0.86), knee: V(0.12, 1, 0.15), turn: 8 },
        r: { ankle: V(-0.17, 0.088, 0.41), knee: V(-0.16, 1, 0.5), turn: -8 }
      },
      arms: {
        l: { wrist: V(0.31, 0.052, -0.43), along: V(0.75, -0.12, -0.55), palm: V(0, -1, 0.1), elbow: V(0.6, 0.1, -1), shape: PROP_HAND },
        r: hand
      }
    });
    const rest = { wrist: V(-0.185, 0.565 + br * 0.003, 0.445), along: V(0.22, -0.42, 0.88), palm: V(0.62, -0.72, -0.3), elbow: V(-0.8, -0.25, -0.5), shape: CIGAR_HAND };
    // Up at his mouth: the back of the hand out ahead, his fingers across his face
    const up = { along: V(0.66, 0.70, 0.1), palm: V(0.1, 0.12, -1), elbow: V(-0.75, -0.75, 0.25), shape: CIGAR_LIPS };
    const rig = this.rig;
    const mouthAt = (): THREE.Vector3 => {
      const h = rig.bones.get('head')!;
      rig.root.updateMatrixWorld(true);
      const r = RaviVisual.restBone('head');
      const m = new THREE.Matrix4().copy(rig.root.matrixWorld).invert().multiply(h.matrixWorld);
      const inv = new THREE.Matrix4().compose(r.modelP, r.modelQ, V(1, 1, 1)).invert();
      return V(-0.012, 1.567, 0.104).applyMatrix4(inv).applyMatrix4(m);
    };
    // (sat once with the hand on his knee, to find his mouth; then the hand's laid to it, and corrected)
    rig.seat(pose({ ...rest }));
    if (k > 0.001) {
      const mouth = mouthAt();
      const wrist = mouth.clone().add(V(-0.09, -0.09, 0.075));
      const shape = mixShape(rest.shape, up.shape, k);
      // (turned, too, so that it's pointing out ahead of his face and not up it)
      const turn = new THREE.Quaternion();
      const at = (w: THREE.Vector3): void => {
        const p = rest.wrist.clone().lerp(w, k);
        // (out in front of him on the way, not through his leg)
        p.add(V(-0.05, 0.02, 0.1).multiplyScalar(Math.sin(Math.PI * k)));
        rig.seat(
          pose({
            wrist: p,
            along: rest.along.clone().lerp(up.along.clone().applyQuaternion(turn), k).normalize(),
            palm: rest.palm.clone().lerp(up.palm.clone().applyQuaternion(turn), k).normalize(),
            elbow: rest.elbow.clone().lerp(up.elbow, k).normalize(),
            shape
          })
        );
      };
      at(wrist);
      if (k > 0.5) {
        const want = mouthAt().sub(rig.at('head')).setY(0).normalize().add(V(-0.3, 0.06, 0)).normalize();
        for (let i = 0; i < 4; i++) {
          const c = this.hold();
          turn.premultiply(new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(c.dir, want), i < 3 ? 0.8 : 0));
          // The wet end of it is what has to be at his lips
          wrist.add(mouth.clone().sub(c.mid.clone().addScaledVector(c.dir, -0.054)));
          at(wrist);
        }
      }
    }
    // The leg he has out: on its heel, toes up
    const toe = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(-58 + Math.sin(t * Math.PI * 2) * 3), 0, THREE.MathUtils.degToRad(-9), 'ZXY'));
    rig.abs('foot_l', toe).apply();

    const c = this.hold();
    this.cigar.position.copy(c.mid);
    this.cigar.quaternion.setFromUnitVectors(V(0, 1, 0), c.dir);
    this.glow.emissiveIntensity = 1.6 + 0.5 * Math.sin(t * 7.3) * Math.sin(t * 3.1) + 26 * s.draw;
    rig.root.updateMatrixWorld(true);
    this.ember.copy(c.mid).addScaledVector(c.dir, 0.086).applyMatrix4(rig.root.matrixWorld);
    this.mouth.copy(mouthAt()).applyMatrix4(rig.root.matrixWorld);
    this.head.copy(rig.at('head')).add(V(0, 0.09, 0.02)).applyMatrix4(rig.root.matrixWorld);
  }

  /** Where the cigar goes: between his first two fingers, square across them, the lit end out of the back of his hand. */
  private hold(): { mid: THREE.Vector3; dir: THREE.Vector3 } {
    const r = this.rig;
    const i1 = r.at('index_02_r');
    const i2 = r.at('index_03_r');
    const m1 = r.at('middle_02_r');
    const m2 = r.at('middle_03_r');
    const mid = i1.clone().add(i2).add(m1).add(m2).multiplyScalar(0.25);
    const finger = i2.clone().sub(i1).add(m2).sub(m1).normalize();
    const across = m1.clone().add(m2).sub(i1).sub(i2).normalize();
    const dir = new THREE.Vector3().crossVectors(finger, across).normalize();
    // (out of the back of the hand: away from the palm)
    const palm = RaviVisual.handRest!.r.palm.clone();
    const h = r.bones.get('hand_r')!;
    const q = r.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(h.getWorldQuaternion(new THREE.Quaternion())).multiply(RaviVisual.restBone('hand_r').modelQ.clone().invert());
    palm.applyQuaternion(q);
    if (dir.dot(palm) > 0) dir.negate();
    // (it lies in the crook of them, tipped toward the fingers' ends a little)
    dir.addScaledVector(finger, 0.18).normalize();
    return { mid, dir };
  }
}

export const puffCurve = (t: number, t0: number, rise = 0.95, held = 1.5, down = 1.1): { puff: number; draw: number; blow: number } => {
  const s = (x: number): number => {
    const u = THREE.MathUtils.clamp(x, 0, 1);
    return u * u * (3 - 2 * u);
  };
  const u = t - t0;
  const puff = s(u / rise) * (1 - s((u - rise - held) / down));
  const draw = s((u - rise - 0.1) / 0.35) * (1 - s((u - rise - held + 0.35) / 0.45));
  const b = u - rise - held - 0.55;
  const blow = b > 0 ? s(b / 0.15) * (1 - s((b - 0.9) / 0.7)) : 0;
  return { puff: mix(0, 1, puff), draw, blow };
};

function leafTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a3218';
  g.fillRect(0, 0, 128, 256);
  let s = 9;
  const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 240; i++) {
    g.strokeStyle = r() < 0.5 ? `rgba(120,72,36,${r() * 0.35})` : `rgba(38,18,8,${r() * 0.35})`;
    g.lineWidth = 0.6 + r() * 1.6;
    const x = r() * 128;
    const y = r() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 14, y + 10, x + 30, y + 14 + r() * 18);
    g.stroke();
  }
  // The leaf's edge, wound round it
  g.strokeStyle = 'rgba(30,14,6,0.75)';
  g.lineWidth = 2;
  for (let y = -80; y < 300; y += 62) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(128, y + 62);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
