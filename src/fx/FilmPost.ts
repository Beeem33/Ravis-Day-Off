import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * FilmPost — how the last level looks through a lens: 2.39:1, with the
 * picture drawn only where the bars aren't. Depth of field, bloom, shafts of
 * sun round whatever's in front of it, an anamorphic streak across it, then
 * the grade, a vignette and grain.
 */

export const FILM_ASPECT = 2.39;

export interface Look {
  /** Metres to what's sharp. */
  focus: number;
  /** 0 everything sharp .. 1 a fast lens, close to. */
  blur: number;
  /** Shafts and streak, 0..1. */
  rays: number;
  /** 0 black .. 1. */
  fade: number;
  exposure: number;
  /** The lens's own discs of light, back through the middle from the sun: 0 none. */
  ghosts: number;
}

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class FilmPost {
  readonly camera = new THREE.PerspectiveCamera(30, FILM_ASPECT, 0.05, 12000);
  readonly look: Look = { focus: 10, blur: 0, rays: 1, fade: 1, exposure: 1, ghosts: 1 };
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly dofRT: THREE.WebGLRenderTarget;
  private readonly raysRT: THREE.WebGLRenderTarget;
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(512, 214), 0.15, 0.55, 2.2);
  private readonly dof: FullScreenQuad;
  private readonly rays: FullScreenQuad;
  private readonly final: FullScreenQuad;
  private readonly size = new THREE.Vector2();
  private readonly drawn = new THREE.Vector2();
  private readonly sunAt = new THREE.Vector3();

  constructor(private readonly fine: boolean) {
    const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.sceneRT = new THREE.WebGLRenderTarget(4, 4, { ...hdr, samples: fine ? 4 : 0, depthTexture: depth });
    this.dofRT = new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false });
    this.raysRT = new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false });
    const quad = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, toneMapped = false): FullScreenQuad =>
      new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped }));

    this.dof = quad(
      {
        tMap: { value: this.sceneRT.texture },
        tDepth: { value: depth },
        uNear: { value: 0.05 },
        uFar: { value: 12000 },
        uFocus: { value: 10 },
        uBlur: { value: 0 },
        uTexel: { value: new THREE.Vector2() }
      },
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap, tDepth;
        uniform float uNear, uFar, uFocus, uBlur;
        uniform vec2 uTexel;
        float distAt(vec2 uv) {
          float z = texture2D(tDepth, uv).x;
          return uNear * uFar / (uFar - z * (uFar - uNear));
        }
        // How wide a point is spread, in pixels of a picture 1000 high
        float spread(float d) { return min(abs(1.0 - uFocus / d) * uBlur * 26.0, 26.0); }
        void main() {
          float d0 = distAt(vUv);
          float c0 = spread(d0);
          vec3 sum = texture2D(tMap, vUv).rgb;
          float n = 1.0;
          float r = 0.9;
          float px = 1.0 / (uTexel.y * 1000.0);
          for (int i = 0; i < ${fine ? 72 : 30}; i++) {
            float a = float(i) * 2.39996323;
            r += ${fine ? '1.15' : '2.8'} / r;
            r = min(r, 26.0);
            // (an anamorphic lens: what's out of focus is taller than it's wide)
            vec2 uv = vUv + vec2(cos(a) * 0.74, sin(a)) * r * px * uTexel;
            float d = distAt(uv);
            float c = spread(d);
            // What's behind doesn't bleed over what's sharp in front of it
            if (d > d0) c = clamp(c, 0.0, c0 * 2.0);
            float m = smoothstep(r - 1.2, r + 1.2, c);
            sum += mix(sum / n, min(texture2D(tMap, uv).rgb, vec3(30.0)), m);
            n += 1.0;
          }
          gl_FragColor = vec4(sum / n, 1.0);
        }`
    );
    this.rays = quad(
      { tMap: { value: this.sceneRT.texture }, tDepth: { value: depth }, uSun: { value: new THREE.Vector2() } },
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap, tDepth;
        uniform vec2 uSun;
        void main() {
          vec2 step1 = (uSun - vUv) / 44.0;
          float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          vec2 uv = vUv + step1 * j;
          vec3 sum = vec3(0.0);
          float w = 1.0;
          for (int i = 0; i < 44; i++) {
            float sky = step(0.99999, texture2D(tDepth, uv).x);
            vec2 o = (uv - uSun) * vec2(${FILM_ASPECT.toFixed(2)}, 1.0);
            sum += min(texture2D(tMap, uv).rgb, vec3(6.0)) * sky * exp(-dot(o, o) * 16.0) * w;
            w *= 0.972;
            uv += step1;
          }
          gl_FragColor = vec4(sum / 44.0, 1.0);
        }`
    );
    this.final = quad(
      {
        tMap: { value: null },
        tRays: { value: this.raysRT.texture },
        tDepth: { value: depth },
        uSun: { value: new THREE.Vector2() },
        uRays: { value: 0 },
        uFade: { value: 1 },
        uExposure: { value: 1 },
        uGhosts: { value: 1 },
        uTime: { value: 0 }
      },
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap, tRays, tDepth;
        uniform vec2 uSun;
        uniform float uRays, uFade, uExposure, uGhosts, uTime;
        void main() {
          vec2 q = vUv - 0.5;
          // The colours part a hair toward the edges
          vec2 ca = q * dot(q, q) * 0.0035;
          vec3 col = vec3(texture2D(tMap, vUv + ca).r, texture2D(tMap, vUv).g, texture2D(tMap, vUv - ca).b);
          col += texture2D(tRays, vUv).rgb * uRays * 0.20;
          // How much of the sun's showing
          float vis = 0.0;
          for (int i = 0; i < 9; i++) {
            float a = float(i) * 2.4;
            vec2 uv = uSun + vec2(cos(a) / ${FILM_ASPECT.toFixed(2)}, sin(a)) * 0.004 * float(i);
            vis += (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? step(0.99999, texture2D(tDepth, uv).x) : 0.0;
          }
          vis = vis / 9.0 * uRays;
          vec2 s = (vUv - uSun) * vec2(${FILM_ASPECT.toFixed(2)}, 1.0);
          float streak = exp(-abs(s.y) * 190.0) * exp(-abs(s.x) * 1.5) + 0.35 * exp(-abs(s.y) * 46.0) * exp(-abs(s.x) * 3.2);
          col += vis * streak * vec3(0.95, 0.46, 0.30) * 0.55;
          col += vis * exp(-dot(s, s) * 5.0) * vec3(0.95, 0.36, 0.10) * 0.045;
          // Ghosts, back through the middle
          for (int i = 0; i < 3; i++) {
            float f = i == 0 ? 0.55 : i == 1 ? 1.35 : 1.7;
            float r = i == 0 ? 0.035 : i == 1 ? 0.075 : 0.022;
            vec2 g = (vUv - mix(uSun, vec2(1.0) - uSun, f * 0.6)) * vec2(${FILM_ASPECT.toFixed(2)}, 1.0);
            col += uGhosts * vis * smoothstep(r, r * 0.8, length(g)) * (i == 1 ? vec3(0.10, 0.16, 0.20) : vec3(0.30, 0.14, 0.05)) * 0.10;
          }
          col *= uExposure;
          // Warm up top, a little teal kept in the darks
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, 1.06);
          col += vec3(-0.0015, 0.0015, 0.0045) * (1.0 - smoothstep(0.0, 0.25, l));
          col = max(col, 0.0);
          col *= 1.0 - 0.52 * smoothstep(0.16, 0.95, dot(q * vec2(1.35, 1.0), q * vec2(1.35, 1.0)) * 2.0);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 7.31) * 531.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          gl_FragColor.rgb += g * 0.026;
          gl_FragColor.rgb *= uFade;
        }`,
      true
    );
  }

  /** The picture's height, in the canvas's pixels. */
  get height(): number {
    return this.drawn.y;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sun: THREE.Vector3, time: number): void {
    renderer.getDrawingBufferSize(this.size);
    const w = this.size.x;
    const h = Math.max(2, Math.min(this.size.y, Math.round(w / FILM_ASPECT)));
    if (this.drawn.x !== w || this.drawn.y !== h) {
      this.drawn.set(w, h);
      this.sceneRT.setSize(w, h);
      this.dofRT.setSize(w, h);
      this.raysRT.setSize(Math.ceil(w / 3), Math.ceil(h / 3));
      this.bloom.setSize(w, h);
    }
    const cam = this.camera;
    if (Math.abs(cam.aspect - w / h) > 1e-4) {
      cam.aspect = w / h;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    const autoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(scene, cam);

    // Where the sun is on the picture
    this.sunAt.copy(sun).multiplyScalar(5000).add(cam.position);
    const ahead = this.sunAt.clone().sub(cam.position).dot(cam.getWorldDirection(new THREE.Vector3())) > 0;
    this.sunAt.project(cam);
    const sx = this.sunAt.x * 0.5 + 0.5;
    const sy = this.sunAt.y * 0.5 + 0.5;
    const off = Math.max(Math.abs(this.sunAt.x), Math.abs(this.sunAt.y));
    const rays = ahead ? this.look.rays * (1 - THREE.MathUtils.smoothstep(off, 1, 1.5)) : 0;

    let from = this.sceneRT;
    if (this.look.blur > 0.001) {
      const u = (this.dof.material as THREE.ShaderMaterial).uniforms;
      u.uFocus.value = this.look.focus;
      u.uBlur.value = this.look.blur;
      u.uNear.value = cam.near;
      u.uFar.value = cam.far;
      u.uTexel.value.set(1 / w, 1 / h);
      renderer.setRenderTarget(this.dofRT);
      this.dof.render(renderer);
      from = this.dofRT;
    }
    renderer.setRenderTarget(this.raysRT);
    if (rays > 0) {
      (this.rays.material as THREE.ShaderMaterial).uniforms.uSun.value.set(sx, sy);
      this.rays.render(renderer);
    } else renderer.clear();
    // (adds itself on to what it's given)
    this.bloom.render(renderer, this.dofRT, from, 0, false);

    const u = (this.final.material as THREE.ShaderMaterial).uniforms;
    u.tMap.value = from.texture;
    u.uSun.value.set(sx, sy);
    u.uRays.value = rays;
    u.uFade.value = this.look.fade;
    u.uExposure.value = this.look.exposure;
    u.uGhosts.value = this.look.ghosts;
    u.uTime.value = time;
    renderer.setRenderTarget(null);
    renderer.clear();
    const pr = renderer.getPixelRatio();
    renderer.setViewport(0, (this.size.y - h) / 2 / pr, w / pr, h / pr);
    this.final.render(renderer);
    renderer.setViewport(0, 0, w / pr, this.size.y / pr);
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.dofRT.dispose();
    this.raysRT.dispose();
    this.bloom.dispose();
    for (const q of [this.dof, this.rays, this.final]) {
      q.material.dispose();
      q.dispose();
    }
  }
}
