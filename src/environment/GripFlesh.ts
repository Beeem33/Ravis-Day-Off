import * as THREE from 'three';
import { glowSprite, paint, profiledTube, wetFlesh } from '../entities/AlienCreatures';
import type { GripKind } from './SinkholeBuilder';

/**
 * GripFlesh — what the grabber's tongue can take hold of and haul him up by:
 * a knot of raw muscle grown on the end of a horn of rock, a ring of thick
 * petals round a wet pink eye of it that glows, and pulses, and closes on
 * the tongue.
 *
 *  plain   always open
 *  crust   sealed in a shell of its own dried resin: acid has it off
 *  breath  opens and shuts, slowly, on its own time
 *  shy     shut fast in the dark; opens in the light
 */
const PETALS = 9;
const _v = new THREE.Vector3();

let petalGeo: THREE.BufferGeometry | null = null;
let cupGeo: THREE.BufferGeometry | null = null;
let eyeGeo: THREE.BufferGeometry | null = null;
let shellGeo: THREE.BufferGeometry[] | null = null;
const fleshes = new Map<string, THREE.MeshPhysicalMaterial>();

function petal(): THREE.BufferGeometry {
  if (petalGeo) return petalGeo;
  // From its root at the origin along +z, curling up at its tip: thick, ribbed, a row of suckers on its face
  const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.05, 0.2), new THREE.Vector3(0, -0.02, 0.42), new THREE.Vector3(0, 0.12, 0.6), new THREE.Vector3(0, 0.26, 0.64)]);
  petalGeo = profiledTube(c, 26, 12, (u, a) => (0.115 + 0.05 * Math.sin(u * Math.PI)) * (1 - Math.pow(u, 3) * 0.86) * (1 + 0.45 * Math.abs(Math.cos(a))) * (1 + 0.07 * Math.sin(u * 46)));
  paint(petalGeo, (p, n, o) => {
    const u = Math.min(1, p.z / 0.6);
    o.setRGB(0.5, 0.1, 0.24).lerp(new THREE.Color(0.95, 0.42, 0.52), Math.max(0, n.y) * 0.8);
    o.lerp(new THREE.Color(0.24, 0.05, 0.22), u * 0.7);
  });
  return petalGeo;
}
function cup(): THREE.BufferGeometry {
  if (cupGeo) return cupGeo;
  const pts = [[0.02, -0.5], [0.3, -0.46], [0.46, -0.3], [0.5, -0.12], [0.44, 0.02], [0.36, 0.05], [0.28, 0.0], [0.02, -0.08]].map(([x, y]) => new THREE.Vector2(x, y));
  cupGeo = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(26), 40);
  const p = cupGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const a = Math.atan2(_v.z, _v.x);
    const k = 1 + 0.09 * Math.sin(a * 9 + _v.y * 9) + 0.05 * Math.sin(a * 23 + _v.y * 31);
    p.setXYZ(i, _v.x * k, _v.y, _v.z * k);
  }
  cupGeo.computeVertexNormals();
  paint(cupGeo, (q, _n, o) => void o.setRGB(0.34, 0.08, 0.2).lerp(new THREE.Color(0.8, 0.26, 0.4), Math.max(0, Math.min(1, (q.y + 0.25) * 3))));
  return cupGeo;
}
function eye(): THREE.BufferGeometry {
  if (eyeGeo) return eyeGeo;
  eyeGeo = new THREE.SphereGeometry(0.3, 32, 22);
  const p = eyeGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const a = Math.atan2(_v.z, _v.x);
    // Puckered in to its middle, like a knot
    const r = Math.hypot(_v.x, _v.z);
    const k = 1 + 0.08 * Math.sin(a * 13) * Math.min(1, r * 6);
    p.setXYZ(i, _v.x * k, _v.y * 0.62 - (_v.y > 0 ? 0.1 * Math.exp(-r * r * 90) : 0), _v.z * k);
  }
  eyeGeo.computeVertexNormals();
  paint(eyeGeo, (q, _n, o) => void o.setRGB(1, 0.45, 0.55).lerp(new THREE.Color(1, 0.86, 0.62), Math.exp(-(q.x * q.x + q.z * q.z) * 40)));
  return eyeGeo;
}
/** The resin, cracked into plates: each its own piece, to come off. */
function shell(): THREE.BufferGeometry[] {
  if (shellGeo) return shellGeo;
  shellGeo = [];
  const N = 11;
  for (let k = 0; k < N; k++) {
    const y = 1 - (k / (N - 1)) * 1.45;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * 2.399;
    const c = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    const g = new THREE.IcosahedronGeometry(0.34, 3);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), c);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i);
      const n = 1 + 0.16 * Math.sin(_v.x * 17 + k) + 0.12 * Math.sin(_v.z * 23 + k * 2);
      _v.set(_v.x * n, _v.y * 0.42, _v.z * n).applyQuaternion(q);
      _v.addScaledVector(c, 0.52 + 0.05 * Math.sin(k * 5));
      p.setXYZ(i, _v.x, _v.y * 0.86, _v.z);
    }
    g.computeVertexNormals();
    shellGeo.push(g);
  }
  return shellGeo;
}
function flesh(id: string): THREE.MeshPhysicalMaterial {
  let m = fleshes.get(id);
  if (!m) {
    m = wetFlesh(2, { clearcoat: 1, rough: 0.3 });
    m.sheen = 0;
    fleshes.set(id, m);
  }
  return m;
}

export class GripFlesh {
  readonly group = new THREE.Group();
  private petals: THREE.Group[] = [];
  private eye: THREE.Mesh;
  private eyeMat: THREE.MeshPhysicalMaterial;
  private halo: THREE.Sprite;
  private plates: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; t: number }[] = [];
  private resin: THREE.MeshPhysicalMaterial | null = null;
  /** 0 shut .. 1 wide open. */
  open: number;
  /** The resin on it still (crust). */
  sealed: boolean;
  /** The light on it (shy). */
  lit = false;
  /** The tongue has hold of it. */
  taken = false;
  private squeeze = 0;
  private melt = -1;
  /** Where the tongue takes hold (world). */
  readonly at = new THREE.Vector3();
  readonly seed: number;

  constructor(
    readonly kind: GripKind,
    at: THREE.Vector3,
    n: THREE.Vector3
  ) {
    this.seed = Math.abs(Math.sin(at.x * 3.1 + at.z)) * 10;
    this.open = kind === 'plain' ? 1 : 0;
    this.sealed = kind === 'crust';
    const g = this.group;
    g.position.copy(at);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    g.scale.setScalar(1.25);
    this.at.copy(at).addScaledVector(n, 0.3);
    g.add(new THREE.Mesh(cup(), flesh('cup')));
    this.eyeMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 1, emissive: 0xff5a78, emissiveIntensity: 0.9 });
    this.eye = new THREE.Mesh(eye(), this.eyeMat);
    g.add(this.eye);
    for (let k = 0; k < PETALS; k++) {
      const h = new THREE.Group();
      h.rotation.y = (k / PETALS) * Math.PI * 2;
      const t = new THREE.Group();
      t.position.set(0, -0.02, 0.36);
      t.add(new THREE.Mesh(petal(), flesh('petal')));
      h.add(t);
      g.add(h);
      this.petals.push(t);
    }
    this.halo = glowSprite(0xff6a88, 3.2, 0.35);
    this.halo.position.y = 0.25;
    g.add(this.halo);
    if (this.sealed) {
      this.resin = new THREE.MeshPhysicalMaterial({ color: 0xc87a18, emissive: 0x5a2606, emissiveIntensity: 0.6, roughness: 0.18, clearcoat: 1, transparent: true, opacity: 0.88 });
      for (const s of shell()) {
        const m = new THREE.Mesh(s, this.resin);
        g.add(m);
        this.plates.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), t: -1 });
      }
    }
    this.pose(0);
  }

  /** Open enough for the tongue to take it. */
  get ready(): boolean {
    return !this.sealed && this.open > 0.55;
  }

  /** Acid on it: the resin goes. */
  burn(): boolean {
    if (!this.sealed || this.melt >= 0) return false;
    this.melt = 0;
    return true;
  }

  private pose(t: number): void {
    const o = this.open;
    this.petals.forEach((p, k) => {
      const w = Math.sin(t * 1.7 + k * 1.3 + this.seed) * 0.07 * o;
      // Shut: up and in over the eye; open: laid right back; on the tongue: clenched round it
      const shut = -1.5;
      const wide = 0.28;
      p.rotation.x = shut + (wide - shut) * o + w - this.squeeze * 1.05;
      p.scale.setScalar(0.9 + 0.1 * o);
    });
    const beat = 0.5 + 0.5 * Math.sin(t * 2.6 + this.seed);
    this.eyeMat.emissiveIntensity = (0.15 + 1.3 * o) * (0.7 + 0.5 * beat) + this.squeeze * 0.8;
    this.eye.scale.setScalar((0.9 + 0.06 * beat) * (1 - this.squeeze * 0.15));
    (this.halo.material as THREE.SpriteMaterial).opacity = (this.sealed ? 0.1 : 0.05 + 0.34 * o) * (0.7 + 0.4 * beat);
  }

  /** True on the frame the resin's all gone. */
  update(dt: number, t: number): boolean {
    let want = 1;
    if (this.sealed) want = 0.15;
    else if (this.kind === 'breath') {
      // Wide for a little under three seconds in every five
      const c = (t * 0.2 + this.seed * 0.1) % 1;
      want = this.taken ? 1 : c < 0.56 ? 1 : 0;
    } else if (this.kind === 'shy') want = this.lit ? 1 : 0;
    this.open += (want - this.open) * Math.min(1, dt * (want > this.open ? 3.4 : 4.4));
    this.squeeze += ((this.taken ? 1 : 0) - this.squeeze) * Math.min(1, dt * 9);
    this.pose(t);
    let gone = false;
    if (this.melt >= 0) {
      this.melt += dt;
      const k = this.melt / 1.3;
      if (this.resin) this.resin.emissive.setRGB(0.35 + 0.1 * k, 0.15 + k * 0.6, 0.02);
      this.plates.forEach((p, i) => {
        if (p.t < 0 && this.melt > 0.25 + i * 0.085) {
          p.t = 0;
          p.v.set(Math.sin(i * 2.4) * 0.8, 0.6 + (i % 3) * 0.4, Math.cos(i * 2.4) * 0.8);
          p.w.set(i % 2 ? 3 : -3, 2, i % 3);
        }
        if (p.t < 0) return;
        p.t += dt;
        // (its "up" is out of the rock: falling's that way too, on the horns he hangs from)
        p.v.y += dt * 11;
        p.m.position.addScaledVector(p.v, dt);
        p.m.rotation.x += p.w.x * dt;
        p.m.rotation.z += p.w.y * dt;
        p.m.scale.setScalar(Math.max(0.01, 1 - p.t * 0.7));
        p.m.visible = p.t < 1.4;
      });
      if (this.sealed && k >= 1) {
        this.sealed = false;
        gone = true;
      }
      if (this.melt > 4) this.melt = -1;
    }
    return gone;
  }
}
