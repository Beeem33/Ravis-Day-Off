import * as THREE from 'three';
import { cabin } from '../environment/PlaneKit';

/**
 * CabinSun — the low sun in at the plane's starboard windows.
 *
 * What it can see of the cabin is drawn once from where it is (a depth
 * picture, the length of the plane): the walls with their windows cut in
 * them, and everything that stands still inside. inCabin's surfaces look
 * themselves up in it, so there's an oval of sun through every window, lying
 * across whatever's in its way, with the table's shadow under the table. It
 * costs that one drawing, and is only done again when she noses over and the
 * light swings (aim).
 *
 * And the shafts themselves: a pale beam from each window along the way the
 * light's going, stopping where it lands, with the dust turning in it.
 */

export interface SunWindow {
  /** Along the plane; its middle's height and its half-sizes are the same for all of them. */
  z: number;
  /** How far in the light gets before there's a wall: the wall's x. */
  stop: number;
}

const MAP_W = 4096;
const MAP_H = 512;
const RIM = 20;

export class CabinSun {
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  private readonly target: THREE.WebGLRenderTarget;
  private readonly stage = new THREE.Scene();
  private readonly flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private readonly dir = new THREE.Vector3();
  private readonly drawn = new THREE.Vector3();
  private readonly base: THREE.Vector3;
  readonly beams: THREE.Group = new THREE.Group();
  private readonly u = {
    uDir: { value: new THREE.Vector3() },
    uCol: { value: new THREE.Color() },
    uT: { value: 0 },
    uX: { value: 0 }
  };
  private strength = 1;

  /**
   * @param casts what stands in its light (the cabin; not its outside skin)
   * @param o.x the inside of the starboard wall; o.y, o.ry, o.rz: a window's middle height and half-sizes
   */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly casts: THREE.Object3D,
    private readonly o: { dir: THREE.Vector3; colour: THREE.Color; windows: SunWindow[]; x: number; y: number; ry: number; rz: number; z0: number; z1: number }
  ) {
    this.base = o.dir.clone().normalize();
    this.target = new THREE.WebGLRenderTarget(MAP_W, MAP_H, { depthTexture: new THREE.DepthTexture(MAP_W, MAP_H, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.stage.overrideMaterial = this.flat;
    this.stage.background = null;
    this.u.uX.value = o.x;
    this.buildBeams();
    this.aim(0, true);
    this.set(1);
  }

  /** How bright: 1 in the cruise. */
  set(k: number): void {
    this.strength = k;
    cabin.sunCol.value.copy(this.o.colour).multiplyScalar(k);
    this.u.uCol.value.copy(this.o.colour).multiplyScalar(k);
  }

  /** The nose down by this much (radians), so the sun stood round by it. Drawn again only if it's moved enough to see. */
  aim(pitch: number, force = false): void {
    this.dir.copy(this.base).applyAxisAngle(CabinSun.X, pitch);
    if (!force && this.dir.angleTo(this.drawn) < 0.004) return;
    this.drawn.copy(this.dir);
    cabin.sunDir.value.copy(this.dir);
    this.u.uDir.value.copy(this.dir).negate();
    this.draw();
  }
  private static readonly X = new THREE.Vector3(1, 0, 0);

  private draw(): void {
    const { z0, z1 } = this.o;
    const c = this.cam;
    const mid = new THREE.Vector3(0, 1.2, (z0 + z1) / 2);
    // Its picture's long side along the plane
    const right = new THREE.Vector3(0, 0, 1).addScaledVector(this.dir, -this.dir.z).normalize();
    const up = new THREE.Vector3().crossVectors(this.dir, right).normalize();
    c.position.copy(mid).addScaledVector(this.dir, 20);
    c.matrix.makeBasis(right, up, this.dir).setPosition(c.position);
    c.matrix.decompose(c.position, c.quaternion, c.scale);
    // Just what it needs to take in: the cabin's eight corners
    const v = new THREE.Vector3();
    let a = 0;
    let b = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of [-2.9, 3]) for (const y of [-0.05, 2.5]) for (const z of [z0, z1]) {
      v.set(x, y, z).sub(mid);
      a = Math.max(a, Math.abs(v.dot(right)));
      b = Math.max(b, Math.abs(v.dot(up)));
      const d = 20 - v.dot(this.dir);
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    c.left = -a;
    c.right = a;
    c.top = b;
    c.bottom = -b;
    c.near = Math.max(0.05, lo - 0.3);
    c.far = hi + 0.3;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    const hidden: THREE.Object3D[] = [];
    this.casts.updateMatrixWorld(true);
    this.casts.traverse((o) => {
      const m = o as THREE.Mesh;
      const mat = m.isMesh ? (Array.isArray(m.material) ? m.material[0] : m.material) : null;
      if (o.visible && ((mat && mat.transparent) || (o as THREE.Light).isLight || o.userData.noSun)) {
        o.visible = false;
        hidden.push(o);
      }
    });
    const r = this.renderer;
    const was = r.getRenderTarget();
    const auto = r.autoClear;
    // (borrowed, not moved: it stays where it is in its own scene)
    this.stage.children = [this.casts];
    r.autoClear = true;
    r.setRenderTarget(this.target);
    r.clear();
    r.render(this.stage, c);
    r.setRenderTarget(was);
    r.autoClear = auto;
    this.stage.children = [];
    for (const o of hidden) o.visible = true;
    cabin.sunMap.value = this.target.depthTexture;
    cabin.sunMat.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    cabin.sunPx.value.set(MAP_W, MAP_H);
  }

  // ------------------------------------------------------------- the shafts

  private buildBeams(): void {
    const { windows, y, ry, rz } = this.o;
    // Each window's rim, once at the glass and once where its light ends: the shader takes the far end there
    const pos: number[] = [];
    const out: number[] = [];
    const stop: number[] = [];
    const id: number[] = [];
    const idx: number[] = [];
    windows.forEach((w, n) => {
      const first = pos.length / 3;
      for (let i = 0; i <= RIM; i++) {
        const a = (i / RIM) * Math.PI * 2;
        for (const t of [0, 1]) {
          pos.push(t, y + Math.sin(a) * ry * 0.98, w.z + Math.cos(a) * rz * 0.98);
          out.push(0, Math.sin(a), Math.cos(a));
          stop.push(w.stop);
          id.push(n);
        }
        if (i < RIM) {
          const k = first + i * 2;
          idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 3));
    g.setAttribute('aStop', new THREE.Float32BufferAttribute(stop, 1));
    g.setAttribute('aId', new THREE.Float32BufferAttribute(id, 1));
    g.setIndex(idx);
    const AT = `
      uniform vec3 uDir; uniform float uX;
      // How far along the light a point off the glass at this height goes before the floor, or the wall
      float reach(float y, float stop) { return min(max(0.0, y) / max(0.02, -uDir.y), (uX - stop) / max(0.02, -uDir.x)); }`;
    const shaft = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `${AT}
        attribute vec3 aOut; attribute float aStop; attribute float aId;
        varying float vT; varying vec3 vN; varying vec3 vP; varying float vId;
        void main() {
          float t = position.x * reach(position.y, aStop);
          vec3 p = vec3(uX, position.yz) + uDir * t;
          vT = t;
          vId = aId;
          vP = p;
          // Out from its middle, square to the way it's going
          vN = normalize(aOut - uDir * dot(aOut, uDir));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uCol; uniform float uT; uniform vec3 uDir;
        varying float vT; varying vec3 vN; varying vec3 vP; varying float vId;
        void main() {
          vec3 v = normalize(cameraPosition - vP);
          // Thickest looked at square on, nothing at its edges
          float f = abs(dot(normalize(vN), normalize(v - uDir * dot(v, uDir))));
          f = f * f;
          float mote = 0.8 + 0.2 * sin(vP.z * 5.0 + vP.y * 7.0 + uT * 0.35 + vId) * sin(vP.x * 4.0 - uT * 0.22 + vId * 2.0);
          float near = smoothstep(0.2, 1.1, distance(cameraPosition, vP));
          float a = f * mote * near * exp(-vT * 0.3) * smoothstep(0.0, 0.25, vT);
          // (added on after everything's been turned to what the screen wants: so in that, not in light)
          gl_FragColor = vec4(uCol * a * 0.045, 1.0);
        }`
    }));
    shaft.frustumCulled = false;
    shaft.renderOrder = 3;
    // The dust in them: each speck keeps to its own beam, going slowly round and down it
    const N = windows.length * 42;
    const seed: number[] = [];
    const where: number[] = [];
    const ends: number[] = [];
    let s = 7;
    const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < N; i++) {
      const w = windows[i % windows.length];
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 0.92;
      where.push(r(), y + Math.sin(a) * ry * d, w.z + Math.cos(a) * rz * d);
      seed.push(r() * 100, 0.4 + r() * 0.6);
      ends.push(w.stop);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(where, 3));
    dg.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 2));
    dg.setAttribute('aStop', new THREE.Float32BufferAttribute(ends, 1));
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `${AT}
        attribute vec2 aSeed; attribute float aStop; uniform float uT; varying float vA;
        void main() {
          float L = reach(position.y, aStop);
          float t = fract(position.x + uT * 0.006 * aSeed.y + aSeed.x) * L;
          vec3 p = vec3(uX, position.yz) + uDir * t;
          p += 0.05 * vec3(sin(uT * 0.31 + aSeed.x), sin(uT * 0.23 + aSeed.x * 1.7), cos(uT * 0.27 + aSeed.x * 2.3));
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = clamp(projectionMatrix[1][1] * 3.6 * aSeed.y / d, 1.0, 3.5);
          vA = aSeed.y * smoothstep(0.0, 0.15, t / L) * smoothstep(1.0, 0.85, t / L) * smoothstep(0.25, 0.7, d) * smoothstep(9.0, 3.0, d) * (0.55 + 0.45 * sin(uT * 0.9 + aSeed.x * 3.0));
        }`,
      fragmentShader: `
        uniform vec3 uCol; varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(uCol * vA * smoothstep(0.5, 0.1, r) * 0.13, 1.0);
        }`
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 4;
    this.beams.add(shaft, dust);
  }

  update(dt: number): void {
    this.u.uT.value += dt;
    this.beams.visible = this.strength > 0.02;
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.flat.dispose();
    for (const m of this.beams.children as THREE.Mesh[]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.beams.removeFromParent();
    cabin.sunMap.value = null;
    cabin.sunCol.value.setRGB(0, 0, 0);
  }
}
