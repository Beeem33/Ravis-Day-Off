import * as THREE from 'three';

/**
 * EyeBlood — somebody else's blood dripping into the eyes that are the
 * camera: each drop lands as a torn splash, sits there thick a moment, and
 * runs, slowing and starting again, leaving a thinner track behind it; where
 * two meet they're one. How deep it is over the picture is kept in a small
 * canvas; the shader turns that into something wet — dark where it's thick,
 * red where the light gets through it, the sky catching on its rounded edge.
 *
 * `mesh` goes in the scene and covers the view, drawn last.
 */
const W = 640;
const H = 400;

interface Run {
  x: number;
  y: number;
  r: number;
  /** Down the picture, pixels a second; how much it's still got to give the track. */
  v: number;
  left: number;
  wait: number;
  seed: number;
}

export class EyeBlood {
  readonly mesh: THREE.Mesh;
  /** How many have landed. */
  landed = 0;
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private blob: HTMLCanvasElement;
  private runs: Run[] = [];
  private mat: THREE.ShaderMaterial;
  private t = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.g = c.getContext('2d')!;
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, W, H);
    this.g.globalCompositeOperation = 'lighter';
    // One soft lump of it, stamped at every size
    this.blob = document.createElement('canvas');
    this.blob.width = this.blob.height = 64;
    const b = this.blob.getContext('2d')!;
    const l = b.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [k, a] of [[0, 1], [0.3, 0.86], [0.55, 0.5], [0.8, 0.13], [1, 0]]) l.addColorStop(k, `rgba(255,255,255,${a})`);
    b.fillStyle = l;
    b.fillRect(0, 0, 64, 64);
    this.tex = new THREE.CanvasTexture(c);
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      uniforms: { uDepth: { value: this.tex }, uPx: { value: new THREE.Vector2(1 / W, 1 / H) }, uShut: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = position.xy * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uDepth;
        uniform vec2 uPx;
        uniform float uShut;
        varying vec2 vUv;
        float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float n2(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float deep(vec2 uv) {
          // (its edge pulled about, so nothing of it's ever a circle)
          vec2 q = uv / uPx;
          uv += (vec2(n2(q * 0.045), n2(q * 0.045 + 31.0)) - 0.5) * uPx * 15.0 + (vec2(n2(q * 0.14), n2(q * 0.14 + 17.0)) - 0.5) * uPx * 5.0;
          return (texture2D(uDepth, uv).r * 2.0 + texture2D(uDepth, uv + vec2(uPx.x, 0.0)).r + texture2D(uDepth, uv - vec2(uPx.x, 0.0)).r
            + texture2D(uDepth, uv + vec2(0.0, uPx.y)).r + texture2D(uDepth, uv - vec2(0.0, uPx.y)).r) / 6.0;
        }
        void main() {
          float d = deep(vUv);
          // The sight going, in from the sides
          vec2 o = abs(vUv - 0.5) * vec2(2.0, 1.2);
          float shut = uShut * smoothstep(0.46, 0.86, pow(pow(o.x, 3.0) + pow(o.y, 3.0), 0.3333));
          if (d < 0.1) {
            gl_FragColor = vec4(0.0, 0.0, 0.0, shut);
            return;
          }
          vec2 e = uPx * 2.0;
          vec2 g = vec2(deep(vUv + vec2(e.x, 0.0)) - deep(vUv - vec2(e.x, 0.0)), deep(vUv + vec2(0.0, e.y)) - deep(vUv - vec2(0.0, e.y)));
          vec3 n = normalize(vec3(-g * 3.2, 1.0));
          float thick = smoothstep(0.24, 0.95, d);
          // Light through it: bright red where it's a film, nearly black where it's pooled
          vec3 col = mix(vec3(0.17, 0.004, 0.003), vec3(0.030, 0.0008, 0.0010), pow(thick, 0.6));
          col *= 0.8 + 0.45 * clamp(dot(n, normalize(vec3(-0.35, 0.6, 0.72))), 0.0, 1.0);
          // The sky on its shoulder, thin and broken
          float s = pow(clamp(dot(n, normalize(vec3(-0.42, 0.70, 0.60))), 0.0, 1.0), 46.0);
          col += vec3(0.62, 0.50, 0.47) * s * smoothstep(0.3, 0.6, d) * 0.4;
          float a = smoothstep(0.17, 0.34, d) * mix(0.88, 0.985, thick);
          gl_FragColor = vec4(col * (1.0 - shut), a + shut * (1.0 - a));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9999;
    this.mesh.visible = false;
  }

  /** How far his sight's gone dark round the edges, 0..1. */
  set shut(k: number) {
    this.mat.uniforms.uShut.value = k;
    this.mesh.visible = k > 0 || this.landed > 0;
  }

  private stamp(x: number, y: number, rx: number, ry: number, a: number): void {
    this.g.globalAlpha = a;
    this.g.drawImage(this.blob, x - rx, y - ry, rx * 2, ry * 2);
  }

  /** One's landed at (x, y) across and down the picture, 0..1; `size` about 1. */
  hit(x: number, y: number, size: number): void {
    const px = x * W;
    const py = y * H;
    const R = 30 * size;
    this.landed++;
    this.mesh.visible = true;
    this.stamp(px, py, R, R * 0.92, 0.95);
    // Thrown out of it on landing: lobes joined on, and specks past them
    const n = 5 + Math.floor(Math.random() * 4);
    const a0 = Math.random() * 7;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.7;
      const far = R * (0.55 + Math.random() * 0.45);
      this.stamp(px + Math.cos(a) * far, py + Math.sin(a) * far, R * (0.28 + Math.random() * 0.3), R * (0.28 + Math.random() * 0.3), 0.7);
      if (Math.random() < 0.6) {
        const s = R * (1.4 + Math.random() * 1.3);
        const r = 2.5 + Math.random() * 5 * size;
        this.stamp(px + Math.cos(a) * s, py + Math.sin(a) * s, r * 1.3, r * 1.3, 0.85);
      }
    }
    const runs = Math.random() < 0.35 ? 2 : 1;
    for (let i = 0; i < runs; i++) {
      this.runs.push({
        x: px + (Math.random() - 0.5) * R * 0.9,
        y: py + R * 0.35,
        r: (8.5 + Math.random() * 5) * Math.sqrt(size),
        v: 0,
        left: 70 + Math.random() * 230 * size,
        wait: 0.25 + Math.random() * 0.7,
        seed: Math.random() * 100
      });
    }
    this.tex.needsUpdate = true;
  }

  update(dt: number): void {
    this.t += dt;
    let moved = false;
    for (const q of this.runs) {
      if (q.left <= 0) continue;
      if (q.wait > 0) {
        q.wait -= dt;
        continue;
      }
      // It creeps, lets go, and catches again
      const urge = 0.35 + 0.65 * Math.max(0, Math.sin(this.t * 1.3 + q.seed) + 0.4 * Math.sin(this.t * 3.1 + q.seed * 2));
      q.v += (105 * urge * Math.min(1, q.left / 60) - q.v) * Math.min(1, dt * 3);
      let go = q.v * dt;
      q.left -= go;
      while (go > 0) {
        const step = Math.min(go, 1.5);
        go -= step;
        q.y += step;
        q.x += (Math.sin(q.y * 0.045 + q.seed) * 0.32 + Math.sin(q.y * 0.017 + q.seed * 3) * 0.3) * step;
        q.r = Math.max(4.5, q.r - step * 0.012);
        this.stamp(q.x, q.y, q.r, q.r * 1.15, 0.2);
        moved = true;
      }
      // (what's left of it hangs in a bead at the end)
      if (q.left <= 0) this.stamp(q.x, q.y + 1, q.r * 1.35, q.r * 1.7, 0.55);
    }
    if (moved) this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
    this.mat.dispose();
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}
