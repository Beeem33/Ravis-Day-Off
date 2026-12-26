import * as THREE from 'three';
import { CameraFX } from '../core/CameraFX';
import { visorOutline } from '../ui/HelmetModel';

/**
 * FisheyeLens — the world through the curved glass of a helmet.
 *
 * Straight lines bow outward, what's dead ahead is as big as it always was,
 * and the further out he looks the more is squeezed in: the eye sees a good
 * deal further round than it would through a flat window. The scene is drawn
 * through a wider lens onto a picture as sharp in the middle as the screen
 * is, and that's bent onto the screen. Only what the visor's opening shows is
 * drawn: the helmet covers the rest.
 *
 * Nothing of it reaches the game: he aims and shoots from the same camera,
 * down the middle, where nothing is bent.
 */

/** How bowed it is: how much more of the world there is at the edge of the screen (squared, in half-heights out). */
const BEND = 0.27;
/**
 * That's for the levels' own field of view (74, and a sprint's 5). With a wider one set he already sees most of what
 * the bend would bring in, and any more would show the back ends of the guns: the bend gives way to it.
 */
const WIDE = Math.tan(THREE.MathUtils.degToRad(80 / 2));

const VERT = /* glsl */ `
  varying vec2 vP; uniform float uAspect;
  void main() { vP = vec2(position.x * uAspect, position.y); gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const FRAG = /* glsl */ `
  uniform sampler2D uMap; uniform vec2 uReach, uTexel; uniform float uBend, uAspect;
  varying vec2 vP;
  vec2 at(float k) { return clamp(vP * k / uReach, -0.998, 0.998) * 0.5 + 0.5; }
  void main() {
    float r2 = dot(vP, vP);
    float bend = 1.0 + uBend * r2;
    vec2 uv = at(bend);
    vec3 c = texture2D(uMap, uv).rgb;
    // The picture's been sampled twice: the edge that costs it put back
    vec3 n = texture2D(uMap, uv + vec2(uTexel.x, 0.0)).rgb + texture2D(uMap, uv - vec2(uTexel.x, 0.0)).rgb
           + texture2D(uMap, uv + vec2(0.0, uTexel.y)).rgb + texture2D(uMap, uv - vec2(0.0, uTexel.y)).rgb;
    c = clamp(c + (c - n * 0.25) * 0.35, 0.0, 1.0);
    // Thick glass seen at a slant, out by the seal: the colours part a little, and it's darker
    float rim = smoothstep(0.55, 1.05, length(vec2(vP.x / uAspect, vP.y)));
    if (rim > 0.0) {
      float s = 0.004 * rim;
      c.r = mix(c.r, texture2D(uMap, at(bend * (1.0 - s))).r, rim);
      c.b = mix(c.b, texture2D(uMap, at(bend * (1.0 + s))).b, rim);
      c *= 1.0 - 0.42 * rim * rim;
    }
    gl_FragColor = vec4(c, 1.0);
  }
`;

export class FisheyeLens {
  private target: THREE.WebGLRenderTarget | null = null;
  private size = new THREE.Vector2();
  /** Half the width and height of what's drawn, against half the height of what the screen would show flat. */
  private reach = new THREE.Vector2();
  private aspect = 0;
  /** How far out the visor's opening goes, all the way round. */
  private rim: { x: number; y: number; r2: number }[] = [];
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uMap: { value: null }, uReach: { value: this.reach }, uTexel: { value: new THREE.Vector2() }, uBend: { value: BEND }, uAspect: { value: 1 } },
    depthTest: false,
    depthWrite: false,
    // (the picture's already the colours it'll be on the screen)
    toneMapped: false,
    fog: false
  });
  private quad: THREE.Mesh;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** In place of `renderer.render(scene, camera)`. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const s = renderer.getDrawingBufferSize(this.size);
    if (s.x < 2 || s.y < 2) return;
    this.fit(s.x, s.y);
    const t = this.target!;
    CameraFX.lens = (cam) => {
      const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
      this.bend(BEND * Math.min(1, WIDE / tan) ** 3);
      const x = this.reach.x * tan * cam.near;
      const y = this.reach.y * tan * cam.near;
      cam.projectionMatrix.makePerspective(-x, x, y, -y, cam.near, cam.far, renderer.coordinateSystem);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    };
    try {
      renderer.setRenderTarget(t);
      renderer.render(scene, camera);
    } finally {
      CameraFX.lens = null;
      renderer.setRenderTarget(null);
    }
    this.mat.uniforms.uMap.value = t.texture;
    renderer.render(this.scene, this.cam);
  }

  private bend(b: number): void {
    this.mat.uniforms.uBend.value = b;
    this.reach.set(0, 0);
    for (const p of this.rim) {
      const k = 1 + b * p.r2;
      this.reach.set(Math.max(this.reach.x, p.x * k), Math.max(this.reach.y, p.y * k));
    }
  }

  private fit(w: number, h: number): void {
    const aspect = w / h;
    if (aspect !== this.aspect) {
      this.aspect = aspect;
      this.rim = visorOutline(aspect, 180).map((p) => {
        // (a little past the opening: the helmet shifts about)
        const x = Math.abs(p.x + p.nx * 0.05);
        const y = Math.abs(p.y + p.ny * 0.05);
        return { x, y, r2: x * x + y * y };
      });
      this.mat.uniforms.uAspect.value = aspect;
    }
    // (big enough for all the bend there ever is)
    this.bend(BEND);
    const tw = Math.min(4096, Math.round(h * this.reach.x));
    const th = Math.min(4096, Math.round(h * this.reach.y));
    if (this.target?.width === tw && this.target.height === th) return;
    this.target?.dispose();
    const t = new THREE.WebGLRenderTarget(tw, th, { samples: 4, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace });
    // Drawn to exactly as the screen is, tone and colour and all, with the shaders already made for that:
    // three only does so for a target it takes for a headset's
    (t as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    // (and its plain bytes, both the smoothed copy and what it's smoothed into: left to itself three makes one of each kind)
    t.texture.internalFormat = 'RGBA8';
    this.target = t;
    (this.mat.uniforms.uTexel.value as THREE.Vector2).set(1 / tw, 1 / th);
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}
