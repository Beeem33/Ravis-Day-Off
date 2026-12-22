import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';

/**
 * Water getting in where it shouldn't: a drip off a ceiling tile or a steady
 * run out of a split pipe, the puddle under it, the rings going out across
 * it and the drops it kicks up.
 *
 * Everything is made up front and only moved, so nothing compiles or
 * allocates once the level is running.
 */

export interface LeakSpec {
  x: number;
  z: number;
  /** Where the water comes from, and what it lands on. */
  top: number;
  floor?: number;
  kind: 'drip' | 'stream';
  /** The puddle: how far it's spread. 0 for none (it lands in a bucket). */
  radius: number;
  /** Seconds between drips. */
  every?: number;
}

const G = 9.8;
const DROPS = 14;
const RINGS = 4;

let blobs: THREE.CanvasTexture[] | null = null;
/** Puddle outlines: a few lobes run together, soft at the edge. */
function blobTex(i: number): THREE.CanvasTexture {
  if (!blobs) {
    blobs = [3, 11, 29].map((seed) => {
      let s = seed;
      const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const g = c.getContext('2d')!;
      g.fillStyle = '#000';
      g.fillRect(0, 0, 256, 256);
      g.filter = 'blur(3px)';
      g.fillStyle = '#fff';
      for (let k = 0; k < 15; k++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * 62;
        g.beginPath();
        g.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 22 + r() * 34, 18 + r() * 28, r() * 3, 0, Math.PI * 2);
        g.fill();
      }
      // A finger or two of it run off along the grout
      for (let k = 0; k < 3; k++) {
        const a = Math.floor(r() * 4) * (Math.PI / 2);
        g.save();
        g.translate(128, 128);
        g.rotate(a);
        g.fillRect(40, (r() - 0.5) * 70, 50 + r() * 25, 6 + r() * 7);
        g.restore();
      }
      return new THREE.CanvasTexture(c);
    });
  }
  return blobs[i % blobs.length];
}

let streakTex: THREE.CanvasTexture | null = null;
function streaks(): THREE.CanvasTexture {
  if (!streakTex) {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 32, 256);
    for (let i = 0; i < 90; i++) {
      const y = Math.random() * 256;
      const len = 20 + Math.random() * 70;
      g.fillStyle = `rgba(255,255,255,${0.12 + Math.random() * 0.4})`;
      const x = Math.random() * 32;
      const w = 1 + Math.random() * 3;
      g.fillRect(x, y, w, len);
      g.fillRect(x, y - 256, w, len);
    }
    streakTex = new THREE.CanvasTexture(c);
    streakTex.wrapS = streakTex.wrapT = THREE.RepeatWrapping;
  }
  return streakTex;
}

let count = 0;

export class WaterLeak {
  readonly group = new THREE.Group();
  readonly at: THREE.Vector3;
  readonly radius: number;
  readonly kind: 'drip' | 'stream';
  private readonly top: number;
  private readonly every: number;
  private readonly floor: number;
  private rings: { m: THREE.Mesh; t: number; life: number }[] = [];
  private nextRing = 0;
  private drops: THREE.InstancedMesh;
  private dropP: THREE.Vector3[] = [];
  private dropV: THREE.Vector3[] = [];
  private nextDrop = 0;
  private bead: THREE.Mesh;
  private beadY: number;
  private beadV = 0;
  private wait: number;
  private column: THREE.Mesh | null = null;
  private columnMap: THREE.Texture | null = null;
  private ringT = 0;
  private static m4 = new THREE.Matrix4();

  constructor(parent: THREE.Object3D, s: LeakSpec) {
    this.kind = s.kind;
    this.top = s.top;
    this.floor = s.floor ?? 0;
    this.radius = s.radius;
    this.every = s.every ?? 1.1;
    this.wait = Math.random() * this.every;
    this.at = new THREE.Vector3(s.x, this.floor, s.z);
    this.beadY = this.top;
    const n = count++;

    if (s.radius > 0) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x121a1e, roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.66,
        alphaMap: blobTex(n), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
      });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(s.radius * 2.5, s.radius * 2.5), mat);
      p.rotation.x = -Math.PI / 2;
      p.rotation.z = n * 1.7;
      p.position.set(s.x, this.floor + 0.006, s.z);
      p.renderOrder = 1;
      this.group.add(p);
    }
    const ringGeo = new THREE.RingGeometry(0.9, 1, 28);
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xcfe2ea, transparent: true, opacity: 0, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(s.x, this.floor + 0.012, s.z);
      m.renderOrder = 2;
      this.group.add(m);
      this.rings.push({ m, t: 9, life: 1 });
    }
    const wet = new THREE.MeshStandardMaterial({ color: 0xbfd6e2, roughness: 0.1, transparent: true, opacity: 0.75 });
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.008, 6, 5), wet, DROPS);
    this.drops.frustumCulled = false;
    for (let i = 0; i < DROPS; i++) {
      this.dropP.push(new THREE.Vector3(0, -50, 0));
      this.dropV.push(new THREE.Vector3());
    }
    this.group.add(this.drops);
    this.bead = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), wet);
    this.bead.scale.set(1, 1.9, 1);
    this.bead.position.set(s.x, this.top, s.z);
    this.group.add(this.bead);

    if (s.kind === 'stream') {
      const h = this.top - this.floor;
      this.columnMap = streaks().clone();
      this.columnMap.repeat.set(2, h / 1.3);
      const geo = new THREE.CylinderGeometry(0.02, 0.045, h, 9, 1, true);
      this.column = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ color: 0xd3e6ee, roughness: 0.2, map: this.columnMap, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
      );
      this.column.position.set(s.x, this.floor + h / 2, s.z);
      this.group.add(this.column);
      this.bead.visible = false;
    }
    parent.add(this.group);
  }

  private ring(size: number): void {
    const r = this.rings[this.nextRing++ % RINGS];
    r.t = 0;
    r.life = size;
    const j = this.kind === 'stream' ? 0.05 : 0;
    r.m.position.x = this.at.x + (Math.random() - 0.5) * j;
    r.m.position.z = this.at.z + (Math.random() - 0.5) * j;
  }

  private kick(n: number, v: number): void {
    for (let i = 0; i < n; i++) {
      const k = this.nextDrop++ % DROPS;
      const a = Math.random() * Math.PI * 2;
      const s = v * (0.3 + Math.random() * 0.7);
      this.dropP[k].set(this.at.x, this.floor + 0.02, this.at.z);
      this.dropV[k].set(Math.cos(a) * s * 0.6, 0.8 + Math.random() * v, Math.sin(a) * s * 0.6);
    }
  }

  /** `eye`: where it's heard from. Nothing moves while nobody is near enough to see it. */
  update(dt: number, eye: THREE.Vector3, audio: AudioManager | null): void {
    const dist = Math.hypot(eye.x - this.at.x, eye.z - this.at.z);
    if (dist > 26 || dt <= 0) return;
    if (this.kind === 'stream') {
      this.columnMap!.offset.y += dt * 3.1;
      this.columnMap!.offset.x = Math.sin(performance.now() * 0.004) * 0.04;
      this.column!.scale.x = this.column!.scale.z = 1 + Math.sin(performance.now() * 0.013) * 0.12;
      this.ringT -= dt;
      if (this.ringT <= 0) {
        this.ringT = 0.16;
        this.ring(0.75);
        this.kick(3, 1.5);
      }
    } else if (this.wait > 0) {
      // Gathering on the lip, till it's heavy enough to go
      this.wait -= dt;
      const k = 1 - Math.max(0, this.wait) / this.every;
      this.bead.scale.set(0.4 + k * 0.6, (0.4 + k * 0.6) * (1 + k * 0.8), 0.4 + k * 0.6);
      this.bead.position.y = this.top - 0.012 * k;
      this.beadY = this.bead.position.y;
      this.beadV = 0;
    } else {
      this.beadV += G * dt;
      this.beadY -= this.beadV * dt;
      this.bead.position.y = this.beadY;
      if (this.beadY <= this.floor + 0.01) {
        this.wait = this.every * (0.75 + Math.random() * 0.5);
        this.ring(1);
        this.kick(4, 1.2);
        if (audio && dist < 11) audio.drip(dist);
      }
    }
    const reach = Math.max(0.12, Math.min(0.42, this.radius * 0.55));
    for (const r of this.rings) {
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      r.m.scale.setScalar(0.02 + reach * k);
      (r.m.material as THREE.MeshBasicMaterial).opacity = r.t > r.life ? 0 : 0.4 * (1 - k);
    }
    for (let i = 0; i < DROPS; i++) {
      const p = this.dropP[i];
      const v = this.dropV[i];
      if (p.y > this.floor - 1) {
        v.y -= G * dt;
        p.addScaledVector(v, dt);
        if (p.y < this.floor) p.y = -50;
      }
      this.drops.setMatrixAt(i, WaterLeak.m4.makeTranslation(p.x, p.y, p.z));
    }
    this.drops.instanceMatrix.needsUpdate = true;
  }
}
