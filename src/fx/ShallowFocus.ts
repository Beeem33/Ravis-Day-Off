import * as THREE from 'three';

/**
 * A long lens, close in: what the shot's of is sharp, and all that's behind
 * it soft. What's in focus is on a layer of its own; the rest is drawn first,
 * small, blurred, and put up behind it.
 */
export class ShallowFocus {
  /** The layer the sharp things are on, while a shot has them. */
  static readonly LAYER = 5;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private blur: THREE.ShaderMaterial;
  private put: THREE.ShaderMaterial;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private screen = new THREE.Scene();
  private size = new THREE.Vector2();
  private sharp: THREE.Object3D[] = [];

  constructor() {
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.a = new THREE.WebGLRenderTarget(4, 4, { ...o, samples: 4 });
    this.b = new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false });
    const vert = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
    this.blur = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uT: { value: null }, uStep: { value: new THREE.Vector2() } },
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        uniform sampler2D uT;
        uniform vec2 uStep;
        varying vec2 vUv;
        void main() {
          // (a disc's worth: sixteen taps on a sunflower, so a glint opens into a round of light)
          vec4 c = vec4(0.0);
          float w = 0.0;
          for (int i = 0; i < 28; i++) {
            float f = (float(i) + 0.5) / 28.0;
            float a = float(i) * 2.399963;
            vec4 s = texture2D(uT, vUv + vec2(cos(a), sin(a)) * sqrt(f) * uStep);
            s.rgb = min(s.rgb, vec3(6.0));
            float k = 1.0 + 0.6 * dot(s.rgb, vec3(0.33));
            c += s * k;
            w += k;
          }
          gl_FragColor = c / w;
        }`
    });
    this.put = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uT: { value: null } },
      vertexShader: vert,
      fragmentShader: /* glsl */ `
        uniform sampler2D uT;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(uT, vUv).rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blur);
    this.quad.frustumCulled = false;
    this.screen.add(this.quad);
  }

  /** What's in focus (all of each): null when the shot's over, and everything goes back. */
  focus(on: THREE.Object3D[] | null): void {
    for (const o of this.sharp) o.traverse((c) => c.layers.set(0));
    this.sharp = on ?? [];
    for (const o of this.sharp) o.traverse((c) => c.layers.set(ShallowFocus.LAYER));
  }

  get on(): boolean {
    return this.sharp.length > 0;
  }

  /** `soft`: how far a point spreads, as a part of the picture's height. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, soft: number): void {
    // (things put in the shot since: a tooth, a drop)
    for (const o of this.sharp) o.traverse((c) => c.layers.set(ShallowFocus.LAYER));
    scene.traverse((o) => {
      if ((o as THREE.Light).isLight) o.layers.enable(ShallowFocus.LAYER);
    });
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(4, Math.round(this.size.x / 3));
    const h = Math.max(4, Math.round(this.size.y / 3));
    if (this.a.width !== w || this.a.height !== h) {
      this.a.setSize(w, h);
      this.b.setSize(w, h);
    }
    const auto = renderer.autoClear;
    const mask = camera.layers.mask;
    renderer.autoClear = true;
    camera.layers.set(0);
    renderer.setRenderTarget(this.a);
    renderer.render(scene, camera);
    renderer.autoClear = false;
    const step = this.blur.uniforms.uStep.value as THREE.Vector2;
    this.quad.material = this.blur;
    // Twice over, the second closer in: no pattern left of the taps
    this.blur.uniforms.uT.value = this.a.texture;
    step.set((soft * h) / w, soft);
    renderer.setRenderTarget(this.b);
    renderer.render(this.screen, this.cam);
    this.blur.uniforms.uT.value = this.b.texture;
    step.multiplyScalar(0.42);
    renderer.setRenderTarget(this.a);
    renderer.render(this.screen, this.cam);
    this.quad.material = this.put;
    this.put.uniforms.uT.value = this.a.texture;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.screen, this.cam);
    renderer.clearDepth();
    camera.layers.set(ShallowFocus.LAYER);
    renderer.render(scene, camera);
    camera.layers.mask = mask;
    renderer.autoClear = auto;
  }

  dispose(): void {
    this.focus(null);
    this.a.dispose();
    this.b.dispose();
    this.blur.dispose();
    this.put.dispose();
    this.quad.geometry.dispose();
  }
}
