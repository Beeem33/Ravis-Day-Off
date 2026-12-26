import * as THREE from 'three';

/**
 * BarrelHeat — what a long burst leaves on a gun: the air round the barrel
 * wavering with the heat coming off it (the barrel's edges, and what's seen
 * past them, bent and swimming), and smoke curling up off the muzzle, thin
 * and wandering, mostly once he lets off.
 *
 * Each barrel is a sleeve round it, hung on the gun: drawn after everything
 * else, it shows what's already on screen behind it (a copy of the frame so
 * far) shifted by a rippling offset, strongest at its silhouette, so the
 * barrel's own outline and whatever's beyond it ripple. The smoke is soft
 * puffs out in the world (it stays where it's left as the gun moves on).
 *
 * Every gun has its own: how much a round puts in depends on the gun (a
 * shell a lot, an Uzi's round a little), and one can be made to smoke only
 * (`haze: false`: the pistol).
 *
 * `shot(i)` each round out of barrel i; `update(dt, muzzles, firing)` each
 * frame; `smoke` goes in the scene (by itself, the first time there's any).
 */

/** Heat a round puts in (0..1), and how fast it goes off (per second). */
const PER_SHOT = 0.022;
const COOL = 0.12;
const MAX_PUFFS = 90;

export interface BarrelOpts {
  /** Heat a round puts in, 0..1. */
  perShot?: number;
  /** The air round it wavers (false: it only smokes). */
  haze?: boolean;
  /** How big and how much its smoke is, against the Uzis'. */
  smoke?: number;
}

let sceneCopy: THREE.FramebufferTexture | null = null;
let copiedFrame = -1;
const _size = new THREE.Vector2();
const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
blank.needsUpdate = true;

/** The frame so far, copied once a frame by whichever sleeve is drawn first. */
function grabFrame(renderer: THREE.WebGLRenderer, uniforms: { uScene: { value: THREE.Texture }; uRes: { value: THREE.Vector2 } }): void {
  renderer.getDrawingBufferSize(_size);
  if (!sceneCopy || sceneCopy.image.width !== _size.x || sceneCopy.image.height !== _size.y) {
    sceneCopy?.dispose();
    sceneCopy = new THREE.FramebufferTexture(_size.x, _size.y);
    copiedFrame = -1;
  }
  const frame = renderer.info.render.frame;
  if (frame !== copiedFrame) {
    renderer.copyFramebufferToTexture(sceneCopy);
    copiedFrame = frame;
  }
  uniforms.uScene.value = sceneCopy;
  uniforms.uRes.value.copy(_size);
}

let smokeMap: THREE.Texture | null = null;

function smokeTexture(): THREE.Texture {
  if (smokeMap) return smokeMap;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  // A soft blot, a little lumpy (a few overlapping blobs), so the puffs don't read as discs
  for (let i = 0; i < 6; i++) {
    const x = 32 + (Math.random() - 0.5) * 16;
    const y = 32 + (Math.random() - 0.5) * 16;
    const r = 14 + Math.random() * 12;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.45)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  smokeMap = t;
  return t;
}

interface Puff {
  s: THREE.Sprite;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  spin: number;
  ph: number;
  on: boolean;
}

interface Barrel {
  heat: number;
  /** Seconds since its last round. */
  since: number;
  emit: number;
  perShot: number;
  smoke: number;
  haze: boolean;
  gun: THREE.Object3D;
  sleeve: THREE.Mesh;
  mat: THREE.ShaderMaterial;
}

export class BarrelHeat {
  readonly smoke = new THREE.Group();
  private barrels: Barrel[] = [];
  private puffs: Puff[] = [];
  private next = 0;
  private t = 0;

  /** `puffs`: as many as can be in the air at once. */
  constructor(puffs = MAX_PUFFS) {
    const tex = smokeTexture();
    for (let i = 0; i < puffs; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xd6d6d2, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      s.frustumCulled = false;
      this.smoke.add(s);
      this.puffs.push({ s, v: new THREE.Vector3(), age: 0, life: 1, size: 0.05, spin: 0, ph: 0, on: false });
    }
  }

  /**
   * A barrel to heat: a sleeve round it on `gun` (its own frame), from z0 to
   * z1 along its −Z, centred at (x, y) across it, `r` round. Returns its index.
   */
  attach(gun: THREE.Object3D, x: number, y: number, z0: number, z1: number, r: number, o: BarrelOpts = {}): number {
    const len = Math.abs(z1 - z0);
    const geo = new THREE.CylinderGeometry(r, r, len, 20, 6, true);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScene: { value: blank as THREE.Texture }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uHeat: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uScene;
        uniform vec2 uRes;
        uniform float uTime, uHeat;
        varying vec3 vN;
        varying vec3 vV;
        varying vec2 vUv;
        void main() {
          if (uHeat < 0.002) discard;
          // Strongest at the sleeve's silhouette (round the barrel's edges), nothing straight through its middle
          float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float edge = smoothstep(0.04, 0.55, rim);
          // Fading off at both ends of it
          float ends = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
          float k = uHeat * edge * ends;
          if (k < 0.003) discard;
          // The shimmer: ripples running up and along it, wobbling, never still
          float a = vUv.y * 13.0 - uTime * 7.5 + sin(vUv.x * 12.6 + uTime * 3.1) * 1.2;
          float b = vUv.x * 12.6 + uTime * 5.3 + sin(vUv.y * 9.0 - uTime * 2.7) * 1.1;
          vec2 off = vec2(sin(a) + 0.35 * sin(b * 1.7), cos(b) * 0.6 + 0.6 * cos(a * 1.3)) * (0.0032 * uHeat);
          vec2 uv = gl_FragCoord.xy / uRes;
          vec3 c = texture2D(uScene, uv + off).rgb;
          gl_FragColor = vec4(c, min(1.0, k * 1.4));
        }
      `
    });
    const sleeve = new THREE.Mesh(geo, mat);
    sleeve.position.set(x, y, (z0 + z1) / 2);
    sleeve.renderOrder = 10;
    sleeve.frustumCulled = false;
    sleeve.onBeforeRender = (renderer) => {
      if (mat.uniforms.uHeat.value < 0.002) return;
      // (drawn into a picture rather than on the screen — a blow's blur: nothing to copy from, so no shimmer in it)
      if (renderer.getRenderTarget() !== null) mat.uniforms.uHeat.value = 0;
      else grabFrame(renderer, mat.uniforms as never);
    };
    const haze = o.haze ?? true;
    if (haze) gun.add(sleeve);
    this.barrels.push({ heat: 0, since: 99, emit: 0, perShot: o.perShot ?? PER_SHOT, smoke: o.smoke ?? 1, haze, gun, sleeve, mat });
    return this.barrels.length - 1;
  }

  /** Barrel i swapped for another shape of it: the sleeve let out to go round that (as in `attach`). */
  fit(i: number, x: number, y: number, z0: number, z1: number, r: number): void {
    const s = this.barrels[i].sleeve;
    s.geometry.dispose();
    s.geometry = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), 20, 6, true).rotateX(Math.PI / 2);
    s.position.set(x, y, (z0 + z1) / 2);
  }

  /** A round out of barrel i. */
  shot(i: number): void {
    const b = this.barrels[i];
    if (!b) return;
    b.heat = Math.min(1, b.heat + b.perShot);
    b.since = 0;
  }

  /** How hot barrel i is, 0..1. */
  heat(i: number): number {
    return this.barrels[i]?.heat ?? 0;
  }

  /** Everything cold again (a new life, a fresh pair). */
  reset(): void {
    for (const b of this.barrels) {
      b.heat = 0;
      b.emit = 0;
      b.mat.uniforms.uHeat.value = 0;
    }
    for (const p of this.puffs) {
      p.on = false;
      p.s.visible = false;
    }
  }

  /**
   * One frame: the barrels cool, the shimmer follows their heat, and smoke
   * comes off the hot ones at `muzzles[i]` (world) — `shown`: the guns are
   * out (no smoke off guns he's put away).
   */
  update(dt: number, muzzles: THREE.Vector3[], shown: boolean): void {
    this.t += dt;
    this.barrels.forEach((b, i) => {
      b.since += dt;
      b.heat = Math.max(0, b.heat - COOL * dt * (b.since < 0.2 ? 0.25 : 1));
      // The shimmer: nothing on a cool gun, in from about a third of the way hot
      const sh = THREE.MathUtils.smoothstep(b.heat, 0.25, 0.85);
      b.mat.uniforms.uHeat.value = sh;
      b.mat.uniforms.uTime.value = this.t;
      // Smoke: a trickle while it's going (the burst blows it away), a thick curling wisp once he stops
      const m = muzzles[i];
      if (!shown || !m || b.heat < 0.2) return;
      const hot = (b.heat - 0.2) / 0.8;
      const rate = (b.since < 0.12 ? 6 : 34) * hot * b.smoke;
      b.emit += rate * dt;
      while (b.emit >= 1) {
        b.emit -= 1;
        if (!this.smoke.parent) {
          let top: THREE.Object3D = b.gun;
          while (top.parent) top = top.parent;
          top.add(this.smoke);
        }
        this.puff(m, hot * Math.min(1, b.smoke));
      }
    });
    for (const p of this.puffs) {
      if (!p.on) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.on = false;
        p.s.visible = false;
        continue;
      }
      // Up, slowing, curling about as it goes
      p.v.y *= 1 - 0.6 * dt;
      p.v.x += Math.sin(this.t * 2.3 + p.ph) * 0.12 * dt;
      p.v.z += Math.cos(this.t * 1.9 + p.ph * 1.3) * 0.12 * dt;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.size * (0.35 + k * 1.9));
      p.s.material.rotation += p.spin * dt;
      // In quickly, out slowly
      p.s.material.opacity = Math.min(1, k * 7) * (1 - k) * (1 - k) * 0.42;
    }
  }

  private puff(at: THREE.Vector3, hot: number): void {
    const p = this.puffs[this.next];
    this.next = (this.next + 1) % this.puffs.length;
    p.on = true;
    p.age = 0;
    p.life = 1.2 + Math.random() * 1.0;
    p.size = 0.05 + hot * 0.05 + Math.random() * 0.03;
    p.spin = (Math.random() - 0.5) * 1.2;
    p.ph = Math.random() * 6.28;
    p.s.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.01, Math.random() * 0.01, (Math.random() - 0.5) * 0.01));
    p.v.set((Math.random() - 0.5) * 0.05, 0.12 + Math.random() * 0.12, (Math.random() - 0.5) * 0.05);
    p.s.material.rotation = Math.random() * 6.28;
    p.s.material.opacity = 0;
    p.s.scale.setScalar(p.size * 0.35);
    p.s.visible = true;
  }

  dispose(): void {
    this.smoke.removeFromParent();
    for (const b of this.barrels) {
      b.sleeve.removeFromParent();
      b.sleeve.geometry.dispose();
      b.mat.dispose();
    }
  }
}
