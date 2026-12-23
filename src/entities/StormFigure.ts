import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { egg, limb, ramp, skinOf, smax, smin, type Field } from './sculpt';

/**
 * People out in the sandstorm who have to do what the level's rig can't: a
 * child, and an old woman, thrown about by the wind. Each is sculpted
 * (sculpt.ts) in their clothes round a small skeleton of their own size, layer
 * by layer (coat over trousers over shoes, hair over head), and it's all one
 * skinned mesh: a draw call each. Forward is -z; every joint at zero has the
 * arms and legs hanging straight down.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

export type Joint = 'hips' | 'torso' | 'head' | 'armL' | 'foreL' | 'handL' | 'armR' | 'foreR' | 'handR' | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR';
const JOINTS: Joint[] = ['hips', 'torso', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const PARENT: (Joint | null)[] = [null, 'hips', 'torso', 'torso', 'armL', 'foreL', 'torso', 'armR', 'foreR', 'hips', 'thighL', 'shinL', 'hips', 'thighR', 'shinR'];
/** How far out from the sides the arms are when they're sculpted. */
const OUT = 0.62;

export interface FigureLook {
  /** Heights off the ground, stood up: hips, neck, the middle of the head. */
  hip: number;
  neck: number;
  headY: number;
  /** The head's half width. */
  headR: number;
  shoulder: number;
  hipW: number;
  upper: number;
  fore: number;
  /** How thickset: 1 is the grown-up's coat. */
  girth: number;
  skin: number;
  hair: number;
  top: number;
  topDark: number;
  legs: number;
  shoes: number;
  /** A skirt to below the knee instead of trousers. */
  skirt?: boolean;
  style: 'short' | 'bun' | 'mop';
  /** Mouth wide open. */
  scream: boolean;
  beard?: boolean;
  glasses?: boolean;
}

export const DAD: FigureLook = {
  hip: 0.92, neck: 1.45, headY: 1.63, headR: 0.076, shoulder: 0.18, hipW: 0.09, upper: 0.28, fore: 0.25, girth: 1,
  skin: 0xa8714a, hair: 0x1a1410, top: 0x35506b, topDark: 0x22364a, legs: 0x3a3d40, shoes: 0x2a1c14, style: 'short', scream: false, beard: true
};
export const KID: FigureLook = {
  hip: 0.47, neck: 0.77, headY: 0.915, headR: 0.071, shoulder: 0.105, hipW: 0.056, upper: 0.165, fore: 0.145, girth: 0.63,
  skin: 0xb98058, hair: 0x2a1a10, top: 0xe0a81e, topDark: 0xb07c10, legs: 0x2f4a78, shoes: 0xd23c30, style: 'mop', scream: true
};
export const GRANNY: FigureLook = {
  hip: 0.8, neck: 1.27, headY: 1.43, headR: 0.073, shoulder: 0.155, hipW: 0.085, upper: 0.245, fore: 0.22, girth: 0.98,
  skin: 0xe0b48e, hair: 0xe4e2de, top: 0xc8588f, topDark: 0x8a3a66, legs: 0x5f8070, shoes: 0x5a3a2c, skirt: true, style: 'bun', scream: true, glasses: true
};

export class StormFigure {
  readonly root = new THREE.Group();
  readonly j = {} as Record<Joint, THREE.Bone>;
  private flap = { t: { value: 0 }, k: { value: 0 } };
  private mesh: THREE.SkinnedMesh;

  constructor(readonly look: FigureLook) {
    const L = look;
    const S = L.girth;
    // ---- The joints, as they are when it's sculpted: arms out a little, legs straight
    const at = {} as Record<Joint, THREE.Vector3>;
    at.hips = V(0, L.hip, 0);
    at.torso = V(0, L.hip + 0.06 * S, 0);
    at.head = V(0, L.neck, 0);
    const ankle = 0.075 * S;
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      const s = V(x * L.shoulder, L.neck - 0.055 * S, 0);
      const d = V(x * Math.sin(OUT), -Math.cos(OUT), 0);
      at[`arm${sd}`] = s;
      at[`fore${sd}`] = s.clone().addScaledVector(d, L.upper);
      at[`hand${sd}`] = s.clone().addScaledVector(d, L.upper + L.fore);
      at[`thigh${sd}`] = V(x * L.hipW, L.hip - 0.02, 0);
      at[`shin${sd}`] = V(x * L.hipW * 1.04, (L.hip - 0.02 + ankle) / 2 + 0.01, 0);
      at[`foot${sd}`] = V(x * L.hipW * 1.08, ankle, 0);
    }
    JOINTS.forEach((n, i) => {
      const b = (this.j[n] = new THREE.Bone());
      b.name = n;
      const p = PARENT[i];
      if (p) this.j[p].add(b);
      else this.root.add(b);
    });
    const place = (n: Joint, i: number): void => {
      const p = PARENT[i];
      this.j[n].position.copy(at[n]);
      if (p) this.j[n].position.sub(at[p]);
    };
    JOINTS.forEach(place);
    // (an arm's own frame hangs straight down: it's turned out for the sculpting, and its joints lie along it)
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      this.j[`arm${sd}`].rotation.z = x * OUT;
      this.j[`fore${sd}`].position.set(0, -L.upper, 0);
      this.j[`hand${sd}`].position.set(0, -L.fore, 0);
    }
    this.root.updateMatrixWorld(true);
    const bones = JOINTS.map((n) => this.j[n]);
    const skeleton = new THREE.Skeleton(bones);

    // ---- How near each bone a point is, for which of them carry it
    const seg: { i: number; f: Field }[] = [];
    const bone = (n: Joint, a: THREE.Vector3, b: THREE.Vector3, r: number): void => void seg.push({ i: JOINTS.indexOf(n), f: limb(a, b, r, r) });
    bone('hips', at.hips.clone().add(V(-0.05 * S)), at.hips.clone().add(V(0.05 * S)), 0.11 * S);
    bone('torso', V(0, L.hip + 0.16 * S, 0), V(0, L.neck - 0.1 * S, 0), 0.12 * S);
    bone('head', V(0, L.neck + 0.03, 0), V(0, L.headY, 0), 0.06);
    for (const sd of ['L', 'R'] as const) {
      const a = at[`arm${sd}`], e = at[`fore${sd}`], w = at[`hand${sd}`];
      bone(`arm${sd}`, a.clone().lerp(e, 0.12), e, 0.05 * S);
      bone(`fore${sd}`, e, w, 0.045 * S);
      bone(`hand${sd}`, w.clone().lerp(e, -0.1), w.clone().lerp(e, -0.4), 0.03 * S);
      const h = at[`thigh${sd}`], k = at[`shin${sd}`], f = at[`foot${sd}`];
      bone(`thigh${sd}`, h.clone().lerp(k, 0.2), k, 0.07 * S);
      bone(`shin${sd}`, k, f, 0.055 * S);
      bone(`foot${sd}`, f.clone().add(V(0, -0.02, 0)), f.clone().add(V(0, -0.04, -0.1 * S)), 0.04 * S);
    }

    const pos: number[] = [], nor: number[] = [], col: number[] = [], wav: number[] = [], SI: number[] = [], SW: number[] = [], idx: number[] = [];
    const c = new THREE.Color();
    const allow = (...n: string[]): Set<number> => new Set(JOINTS.map((q, i) => (n.some((p) => q.startsWith(p)) ? i : -1)).filter((i) => i >= 0));
    const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, colour: THREE.Color, wave: number, on: Set<number>): void => {
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      col.push(colour.r, colour.g, colour.b);
      wav.push(wave);
      const d = seg.filter((s) => on.has(s.i)).map((s) => ({ i: s.i, d: s.f(x, y, z) })).sort((a, b) => a.d - b.d).slice(0, 4);
      const w = d.map((q) => Math.exp((d[0].d - q.d) / (0.017 * S)));
      const sum = w.reduce((a, b) => a + b, 0);
      for (let k = 0; k < 4; k++) {
        SI.push(d[k]?.i ?? 0);
        SW.push(d[k] ? w[k] / sum : 0);
      }
    };
    /** A layer: sculpted, coloured by `paint` (or one colour), hung on the bones in `on`. */
    const layer = (f: Field, box: THREE.Box3, cell: number, paint: number | ((x: number, y: number, z: number, out: THREE.Color) => void), on: Set<number>, wave = 0): void => {
      const sk = skinOf(f, box, cell);
      const base = pos.length / 3;
      for (let i = 0; i < sk.pos.length; i += 3) {
        const x = sk.pos[i], y = sk.pos[i + 1], z = sk.pos[i + 2];
        if (typeof paint === 'number') c.setHex(paint);
        else paint(x, y, z, c);
        vertex(x, y, z, sk.nor[i], sk.nor[i + 1], sk.nor[i + 2], c, wave, on);
      }
      for (const i of sk.idx) idx.push(base + i);
    };
    /** Something small and hard, fixed to one bone. */
    const bit = (g: THREE.BufferGeometry, m: THREE.Matrix4, colour: number, on: Joint): void => {
      const q = g.applyMatrix4(m);
      const base = pos.length / 3;
      const p = q.attributes.position, n = q.attributes.normal;
      c.setHex(colour);
      for (let i = 0; i < p.count; i++) vertex(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c, 0, allow(on));
      const ix = q.index ? Array.from(q.index.array) : Array.from({ length: p.count }, (_, i) => i);
      for (const i of ix) idx.push(base + i);
    };
    const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);

    // ---- The coat (or cardigan, or anorak): body and sleeves
    const chest = egg(M(0, L.neck - 0.17 * S, 0.006), 0.168 * S, 0.19 * S, 0.112 * S);
    const belly = egg(M(0, L.hip + 0.1 * S, -0.006), 0.158 * S, 0.2 * S, 0.122 * S);
    const hem = L.hip - (L.skirt ? 0.06 : 0.12) * S;
    const skirtOf = limb(V(0, L.hip + 0.04 * S, 0), V(0, hem - 0.06 * S, 0), 0.142 * S, 0.165 * S);
    const collar = limb(V(0, L.neck - 0.045 * S, 0.004), V(0, L.neck + 0.012 * S, 0.002), 0.07 * S, 0.056 * S);
    const sleeves = (['L', 'R'] as const).map((sd) => {
      const a = at[`arm${sd}`], e = at[`fore${sd}`], w = at[`hand${sd}`];
      const top = limb(V(Math.sign(a.x) * 0.05 * S, L.neck - 0.035 * S, 0.004), a, 0.045 * S, 0.053 * S);
      const up = limb(a, e, 0.056 * S, 0.047 * S);
      const lo = limb(e, w, 0.047 * S, 0.041 * S);
      return ((x, y, z) => smin(top(x, y, z), smin(up(x, y, z), lo(x, y, z), 0.02 * S), 0.03 * S)) as Field;
    });
    const zip = 0.006 * S;
    const topDark = new THREE.Color(L.topDark), topC = new THREE.Color(L.top);
    layer(
      (x, y, z) => {
        const flat = Math.max(skirtOf(x, y, z), Math.abs(z) - 0.115 * S);
        let d = smin(smin(chest(x, y, z), belly(x, y, z), 0.09 * S), flat, 0.05 * S);
        d = smin(d, collar(x, y, z), 0.035 * S);
        d = smin(d, Math.min(sleeves[0](x, y, z), sleeves[1](x, y, z)), 0.035 * S);
        return smax(d, hem - y, 0.012 * S);
      },
      new THREE.Box3(V(at.handL.x - 0.07 * S, hem - 0.03, -0.16 * S), V(at.handR.x + 0.07 * S, L.neck + 0.09 * S, 0.16 * S)),
      0.0165 * Math.max(0.75, S),
      (x, y, z, o) => {
        // Zipped (or buttoned) up the front, dark at the hem, the cuffs and the collar
        const w = Math.max(Math.abs(x) > L.shoulder ? 1 - Math.min(at.handR.distanceTo(V(x, y, z)), at.handL.distanceTo(V(x, y, z))) / (0.055 * S) : 0, 1 - (y - hem) / (0.035 * S), (y - (L.neck - 0.012 * S)) / (0.02 * S));
        const front = Math.abs(x) < zip * 1.6 && z < 0 && Math.abs(x) < L.shoulder ? 1 : 0;
        o.copy(topC).lerp(topDark, THREE.MathUtils.clamp(Math.max(w > 0 ? 1 : 0, front), 0, 1));
      },
      allow('hips', 'torso', 'arm', 'fore'),
      1
    );

    // ---- Trousers, or a skirt and stockings
    const legs = (['L', 'R'] as const).map((sd) => {
      const h = at[`thigh${sd}`], k = at[`shin${sd}`], f = at[`foot${sd}`];
      return { sd, h, k, f, thigh: limb(h, k, 0.079 * S, 0.058 * S), shin: limb(k, f.clone().add(V(0, 0.015 * S, 0)), 0.057 * S, 0.047 * S), bare: limb(k, f, 0.044 * S, 0.031 * S) };
    });
    const pelvis = egg(M(0, L.hip + 0.0 * S, 0), 0.142 * S, 0.12 * S, 0.108 * S);
    const legBox = (y1: number): THREE.Box3 => new THREE.Box3(V(-L.hipW - 0.16 * S, 0.02, -0.16 * S), V(L.hipW + 0.16 * S, y1, 0.16 * S));
    if (L.skirt) {
      const hemY = at.shinL.y - 0.1;
      const cone = legs.map((g) => limb(g.h, V(g.k.x * 1.25, hemY - 0.05, 0), 0.093 * S, 0.108 * S));
      layer((x, y, z) => smax(smin(pelvis(x, y, z), smin(cone[0](x, y, z), cone[1](x, y, z), 0.1 * S), 0.05 * S), hemY - y, 0.01), legBox(L.hip + 0.13 * S), 0.019, (x, y, _z, o) => o.setHex(L.legs).multiplyScalar(Math.abs(Math.sin(x * 46)) > 0.82 || Math.abs(y - hemY - 0.05) < 0.012 ? 0.72 : 1), allow('hips', 'thigh'), 1.6);
      for (const g of legs) layer((x, y, z) => g.bare(x, y, z), new THREE.Box3(V(g.k.x - 0.08, 0.03, -0.08), V(g.k.x + 0.08, g.k.y + 0.05, 0.08)), 0.014, 0xc9a488, allow(`shin${g.sd}`, `foot${g.sd}`));
    } else
      layer((x, y, z) => smin(pelvis(x, y, z), Math.min(...legs.map((g) => smin(g.thigh(x, y, z), g.shin(x, y, z), 0.02 * S))), 0.035 * S), legBox(L.hip + 0.13 * S), 0.0165 * Math.max(0.75, S), L.legs, allow('hips', 'thigh', 'shin'), 0.8);

    // ---- Shoes
    for (const g of legs) {
      const heel = egg(M(g.f.x, 0.045 * S, 0.012 * S), 0.041 * S, 0.05 * S, 0.055 * S);
      const toe = egg(M(g.f.x, 0.034 * S, -0.1 * S), 0.044 * S, 0.04 * S, 0.075 * S);
      const mid = limb(V(g.f.x, 0.045 * S, 0.01 * S), V(g.f.x, 0.036 * S, -0.1 * S), 0.038 * S, 0.034 * S);
      layer((x, y, z) => smax(smin(smin(heel(x, y, z), toe(x, y, z), 0.04 * S), mid(x, y, z), 0.03 * S), 0.004 - y, 0.004), new THREE.Box3(V(g.f.x - 0.06 * S, -0.01, -0.19 * S), V(g.f.x + 0.06 * S, 0.11 * S, 0.08 * S)), 0.0115 * S, (_x, y, _z, o) => o.setHex(y < 0.018 * S ? 0xe8e4da : L.shoes), allow(`foot${g.sd}`));
    }

    // ---- Hands: half closed on whatever they've got hold of
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      const w = at[`hand${sd}`];
      const d = V(x * Math.sin(OUT), -Math.cos(OUT), 0);
      const k = 0.6 + 0.4 * S;
      const palm = egg(new THREE.Matrix4().makeBasis(V(-d.y, d.x, 0).multiplyScalar(1), d, V(0, 0, 1)).setPosition(w.clone().addScaledVector(d, 0.045 * k)), 0.019 * k, 0.046 * k, 0.038 * k);
      const fingers = [0, 1, 2, 3].map((i) => {
        const z = (-0.026 + i * 0.0172) * k;
        const a = w.clone().addScaledVector(d, 0.078 * k).add(V(0, 0, z));
        const b = a.clone().addScaledVector(d, 0.026 * k).add(V(-x * 0.012 * k, 0, 0));
        const e = b.clone().addScaledVector(d, 0.006 * k).add(V(-x * 0.028 * k, -0.004, 0));
        const f0 = limb(a, b, 0.0092 * k, 0.0086 * k), f1 = limb(b, e, 0.0086 * k, 0.0078 * k);
        return ((p, q, r) => Math.min(f0(p, q, r), f1(p, q, r))) as Field;
      });
      const thumb = limb(w.clone().addScaledVector(d, 0.03 * k).add(V(0, 0, -0.034 * k)), w.clone().addScaledVector(d, 0.066 * k).add(V(-x * 0.02 * k, 0, -0.054 * k)), 0.0115 * k, 0.0092 * k);
      const wrist = limb(w.clone().addScaledVector(d, -0.03 * k), w.clone().addScaledVector(d, 0.02 * k), 0.026 * k, 0.025 * k);
      layer((p, q, r) => smin(smin(smin(palm(p, q, r), wrist(p, q, r), 0.02), thumb(p, q, r), 0.012), Math.min(...fingers.map((f) => f(p, q, r))), 0.007), new THREE.Box3().setFromCenterAndSize(w.clone().addScaledVector(d, 0.05 * k), V(0.24 * k, 0.24 * k, 0.15 * k)), 0.0062 * k, L.skin, allow(`hand${sd}`));
    }

    // ---- The head
    const r = L.headR;
    const y0 = L.headY;
    const E = (x: number, y: number, z: number, a: number, b: number, d: number, rx = 0): Field => egg(M(x * r, y0 + y * r, z * r, rx), a * r, b * r, d * r);
    const skull = E(0, 0.18, 0.12, 1, 1.12, 1.18), face = E(0, -0.42, -0.3, 0.78, 0.92, 0.82), chin = E(0, -1.12, -0.62, 0.32, 0.24, 0.3);
    const cheek = [-1, 1].map((s) => E(s * 0.46, -0.42, -0.72, 0.34, 0.3, 0.3));
    const socket = [-1, 1].map((s) => E(s * 0.42, 0.02, -1.16, 0.29, 0.2, 0.2));
    const nose = limb(V(0, y0 + 0.02 * r, -1.02 * r), V(0, y0 - 0.38 * r, -1.24 * r), 0.1 * r, 0.155 * r);
    const ears = [-1, 1].map((s) => E(s * 1.0, -0.12, 0.12, 0.13, 0.3, 0.2));
    const neck = limb(V(0, L.neck - 0.06 * S, 0.012), V(0, y0 - 0.6 * r, 0.1 * r), 0.047 * (0.4 + 0.6 * S), 0.045 * (0.4 + 0.6 * S));
    const open = L.scream ? 1 : 0.3;
    const mouth = E(0, -0.83, -1.06, 0.3, 0.05 + 0.25 * open, 0.3);
    const lips = E(0, -0.83, -0.9, 0.38, 0.13 + 0.25 * open, 0.24);
    const hairC = new THREE.Color(L.hair), skinC = new THREE.Color(L.skin);
    layer(
      (x, y, z) => {
        let d = smin(skull(x, y, z), face(x, y, z), 0.4 * r);
        d = smin(d, chin(x, y, z), 0.35 * r);
        d = smin(d, Math.min(cheek[0](x, y, z), cheek[1](x, y, z)), 0.25 * r);
        d = smin(d, lips(x, y, z), 0.12 * r);
        d = smax(d, -Math.min(socket[0](x, y, z), socket[1](x, y, z)), 0.14 * r);
        d = smin(d, nose(x, y, z), 0.14 * r);
        d = smin(d, Math.min(ears[0](x, y, z), ears[1](x, y, z)), 0.06 * r);
        d = smin(d, neck(x, y, z), 0.3 * r);
        return smax(d, -mouth(x, y, z), 0.05 * r);
      },
      new THREE.Box3(V(-1.35 * r, L.neck - 0.05 * S, -1.6 * r), V(1.35 * r, y0 + 1.5 * r, 1.5 * r)),
      0.0066,
      (x, y, z, o) => {
        const yy = (y - y0) / r, ax = Math.abs(x) / r, zz = z / r;
        o.copy(skinC);
        const m = mouth(x, y, z), l = lips(x, y, z);
        if (m < 0.018 * r) o.setRGB(0.12, 0.02, 0.02);
        else if (l < 0.03 * r && zz < -0.95) o.lerp(new THREE.Color(0x9a3f38), 0.55);
        else {
          // Cheeks and nose raw from the wind
          const red = Math.exp(-(((ax - 0.5) / 0.28) ** 2 + ((yy + 0.42) / 0.26) ** 2)) * (zz < -0.5 ? 1 : 0) + Math.exp(-((ax / 0.16) ** 2 + ((yy + 0.34) / 0.18) ** 2)) * (zz < -1 ? 1 : 0);
          o.lerp(new THREE.Color(0xc84a38), 0.32 * Math.min(1, red));
          if (L.beard) o.lerp(hairC, 0.85 * ramp(-0.42, -0.62, yy + 0.35 * ramp(0.4, 0.9, ax)) * ramp(-1.75, -1.5, yy) * ramp(0.35, 0.1, zz) * (yy > -0.72 && ax < 0.3 && zz < -1 ? 0.5 : 1));
        }
      },
      allow('head', 'torso')
    );
    const R = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => M(x * r, y0 + y * r, z * r, rx, ry, rz);
    for (const s of [-1, 1]) {
      bit(new THREE.SphereGeometry(0.2 * r, 12, 8), R(s * 0.4, 0.0, -0.9), 0xf2efe8, 'head');
      bit(new THREE.SphereGeometry(0.095 * r, 10, 6), R(s * 0.39, 0.0, -1.03), 0x1c120c, 'head');
      bit(new THREE.CapsuleGeometry(0.045 * r, 0.3 * r, 3, 6), R(s * 0.42, L.scream ? 0.42 : 0.3, -1.03, 0, s * -0.35, Math.PI / 2 - s * (L.scream ? 0.34 : 0.22)), new THREE.Color(L.hair).multiplyScalar(0.8).getHex(), 'head');
      if (L.glasses) {
        bit(new THREE.TorusGeometry(0.27 * r, 0.032 * r, 6, 18), R(s * 0.41, -0.02, -1.2), 0x6a4a1c, 'head');
        bit(new THREE.CylinderGeometry(0.03 * r, 0.03 * r, 1.25 * r, 5), R(s * 0.86, 0.04, -0.58, Math.PI / 2, 0, s * 0.3), 0x6a4a1c, 'head');
      }
    }
    if (L.scream) bit(new THREE.SphereGeometry(0.17 * r, 10, 6), R(0, -1.0, -0.9).multiply(new THREE.Matrix4().makeScale(1, 0.5, 1)), 0xa8423c, 'head');

    // ---- The hair
    const shell = E(0, 0.26, 0.16, 1.13, 1.2, 1.28);
    const cut = (x: number, y: number, z: number): number => (-z / r) * 0.8 - (y - y0) / r + (L.style === 'mop' ? 0.05 : 0.18) + 0.12 * Math.sin((x / r) * 9);
    const locks: Field[] = [];
    if (L.style === 'bun') locks.push(E(0, 1.05, 1.05, 0.52, 0.48, 0.5));
    if (L.style === 'mop')
      for (let i = 0; i < 16; i++) {
        // Every lock of it stood off his head
        const a = i * 2.4, h = 0.35 + 0.6 * ((i * 0.618) % 1);
        const q = V(Math.cos(a) * Math.sqrt(1 - h * h) * 0.95, 0.2 + h * 1.0, 0.18 + Math.sin(a) * Math.sqrt(1 - h * h) * 1.05);
        if (q.z < -0.55 && q.y < 0.75) continue;
        const tip = V(q.x * 1.38, q.y * 1.16 + 0.05, q.z * 1.35 + 0.1);
        locks.push(limb(V(q.x * r, y0 + q.y * r, q.z * r), V(tip.x * r, y0 + tip.y * r, tip.z * r), 0.24 * r, 0.05 * r));
      }
    layer(
      (x, y, z) => {
        let d = smax(shell(x, y, z), cut(x, y, z) * 0.7 * r, 0.12 * r);
        d = smax(d, y0 - (L.style === 'mop' ? 0.62 : 0.5) * r - y + 0.35 * Math.max(0, -z), 0.1 * r);
        for (const l of locks) d = smin(d, l(x, y, z), 0.12 * r);
        return d;
      },
      new THREE.Box3(V(-1.75 * r, y0 - 0.9 * r, -1.75 * r), V(1.75 * r, y0 + 2.1 * r, 1.95 * r)),
      0.0085,
      (x, y, z, o) => o.copy(hairC).multiplyScalar(0.86 + 0.22 * Math.abs(Math.sin((x * 7 + z * 3 + y) * (30 / r) * 0.09))),
      allow('head')
    );

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aWave', new THREE.Float32BufferAttribute(wav, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    g.setIndex(idx);
    // Cloth, rippling hard in the wind
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uFlapT = this.flap.t;
      sh.uniforms.uFlapK = this.flap.k;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aWave;\nuniform float uFlapT, uFlapK;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += objectNormal * aWave * uFlapK * (0.007 * sin(position.y * 38.0 - uFlapT * 31.0 + position.x * 17.0) + 0.004 * sin(position.x * 61.0 + position.y * 23.0 - uFlapT * 47.0));');
    };
    mat.customProgramCacheKey = () => 'storm-figure';
    this.mesh = new THREE.SkinnedMesh(g, mat);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.mesh.bind(skeleton, new THREE.Matrix4());
    this.rest();
  }

  /** Everything hanging straight. */
  rest(): void {
    for (const n of JOINTS) this.j[n].rotation.set(0, 0, 0);
    this.j.hips.position.set(0, this.look.hip, 0);
    this.j.armL.rotation.z = -0.1;
    this.j.armR.rotation.z = 0.1;
  }

  /** The wind in their clothes. */
  ripple(dt: number, k: number): void {
    this.flap.t.value += dt;
    this.flap.k.value = k;
  }

  /**
   * An arm reached out so the hand's at `to` (in the torso's frame), the elbow
   * off toward `pole`.
   */
  reach(sd: 'L' | 'R', to: THREE.Vector3, pole: THREE.Vector3): void {
    const a = this.j[`arm${sd}`], f = this.j[`fore${sd}`];
    const { upper: u, fore } = this.look;
    const l = fore + 0.055 * this.look.girth;
    const dir = to.clone().sub(a.position);
    const d = THREE.MathUtils.clamp(dir.length(), 0.08, u + l - 0.004);
    dir.normalize();
    const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const k = Math.acos(THREE.MathUtils.clamp((u * u + d * d - l * l) / (2 * u * d), -1, 1));
    const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((u * u + l * l - d * d) / (2 * u * l), -1, 1));
    const down = dir.clone().multiplyScalar(Math.cos(k)).addScaledVector(p, Math.sin(k));
    const z = p.clone().multiplyScalar(Math.cos(k)).addScaledVector(dir, -Math.sin(k));
    const y = down.clone().negate();
    a.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
    f.rotation.set(bend, 0, 0);
  }

  jointWorld(n: Joint, out = V()): THREE.Vector3 {
    return out.setFromMatrixPosition(this.j[n].matrixWorld);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.skeleton.dispose();
  }
}

/** A scarf's loose end, or anything else long and light, streaming off downwind from where it's tied. */
export class Streamer {
  readonly mesh: THREE.Mesh;
  private t = Math.random() * 9;
  private static readonly N = 16;

  constructor(private len: number, private width: number, colour: number, stripe: number) {
    const g = new THREE.PlaneGeometry(1, 1, Streamer.N, 1);
    const a = new THREE.Color(colour), b = new THREE.Color(stripe);
    const col: number[] = [];
    for (let k = 0; k < 2; k++) for (let i = 0; i <= Streamer.N; i++) (i % 4 === 3 ? b : a).toArray(col, col.length);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  /** Tied at `at` (world); `k` how hard it's blowing. */
  update(dt: number, at: THREE.Vector3, k: number): void {
    this.t += dt;
    const p = this.mesh.geometry.attributes.position;
    const N = Streamer.N;
    let x = at.x, y = at.y, z = at.z;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const w = this.t * 13 - u * 8;
      const roll = 0.9 * Math.sin(w * 0.6 + 1);
      const hx = Math.sin(roll) * this.width * 0.5, hy = Math.cos(roll) * this.width * 0.5;
      p.setXYZ(i, x + hx, y + hy, z);
      p.setXYZ(i + N + 1, x - hx, y - hy, z);
      const s = this.len / N;
      const up = 0.5 * u * Math.sin(w) + (k - 0.9) * 0.5;
      const side = 0.45 * u * Math.sin(w * 0.73 + 2);
      const f = 1 / Math.hypot(1, up, side);
      x += s * side * f;
      y += s * up * f;
      z += s * f;
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Granny's wheelchair, electric. Its middle's on the ground between the back wheels; forward is -z. */
export function wheelchair(): { g: THREE.Group; wheels: THREE.Object3D[] } {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.3, metalness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.85 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.9 });
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (m: THREE.Material, q: THREE.BufferGeometry): void => {
    const n = q.index ? q.toNonIndexed() : q;
    parts.set(m, [...(parts.get(m) ?? []), n]);
  };
  const tube = (pts: [number, number, number][], r = 0.012, m: THREE.Material = steel): void => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(V(...pts[i - 1]), V(...pts[i])));
    add(m, new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, pts.length * 6, r, 7));
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0): void => {
    const q = new THREE.BoxGeometry(w, h, d);
    q.rotateX(rx);
    q.translate(x, y, z);
    add(m, q);
  };
  for (const s of [-1, 1]) {
    const x = s * 0.235;
    // The side frame: handle, back post, seat rail, down the front to the footplate; armrest over it
    tube([[x, 0.98, 0.2], [x, 0.98, 0.09], [x, 0.46, 0.03], [x, 0.16, 0.02]]);
    tube([[x, 0.46, 0.03], [x, 0.46, -0.4], [x, 0.12, -0.52]]);
    tube([[x, 0.2, 0.02], [x, 0.2, -0.34], [x, 0.46, -0.34]]);
    tube([[x, 0.7, 0.06], [x, 0.7, -0.28], [x, 0.46, -0.3]]);
    tube([[x, 0.985, 0.11], [x, 0.985, 0.22]], 0.019, dark);
    box(0.055, 0.03, 0.3, x, 0.722, -0.12, dark);
    box(0.17, 0.015, 0.15, s * 0.13, 0.115, -0.57, dark, 0.12);
    // Castors
    const c = new THREE.TorusGeometry(0.07, 0.022, 8, 18);
    c.rotateY(Math.PI / 2);
    c.translate(x, 0.092, -0.36);
    add(dark, c);
    tube([[x, 0.2, -0.36], [x, 0.092, -0.36]], 0.01);
  }
  tube([[-0.235, 0.2, 0.0], [0.235, 0.46, 0.0]]);
  tube([[0.235, 0.2, 0.0], [-0.235, 0.46, 0.0]]);
  box(0.45, 0.05, 0.42, 0, 0.475, -0.18, cloth);
  box(0.45, 0.44, 0.035, 0, 0.74, 0.055, cloth, 0.1);
  // Its battery and motor, slung under the seat, and the stick on the right arm
  box(0.34, 0.16, 0.26, 0, 0.3, -0.12, dark);
  box(0.07, 0.04, 0.09, 0.235, 0.755, -0.24, dark);
  tube([[0.235, 0.77, -0.24], [0.235, 0.83, -0.25]], 0.009, dark);
  for (const [m, q] of parts) g.add(new THREE.Mesh(mergeGeometries(q.map((n) => {
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    return n;
  }), false)!, m));
  const wheels: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group();
    const tyre = new THREE.TorusGeometry(0.285, 0.018, 8, 40);
    const rim = [new THREE.TorusGeometry(0.265, 0.008, 6, 40), new THREE.TorusGeometry(0.235, 0.008, 6, 40).translate(0, 0, s * 0.045), new THREE.CylinderGeometry(0.028, 0.028, 0.07, 12).rotateX(Math.PI / 2)];
    for (let i = 0; i < 12; i++) rim.push(new THREE.CylinderGeometry(0.0028, 0.0028, 0.25, 4).translate(0, 0.14, 0).rotateZ((i * Math.PI) / 6));
    w.add(new THREE.Mesh(tyre, dark), new THREE.Mesh(mergeGeometries(rim.map((q) => q.toNonIndexed()), false)!, steel));
    // (turned to roll about the axle)
    for (const c of w.children) c.rotation.y = Math.PI / 2;
    w.position.set(s * 0.285, 0.303, 0.03);
    g.add(w);
    wheels.push(w);
  }
  return { g, wheels };
}
