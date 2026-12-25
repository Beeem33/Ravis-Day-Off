import * as THREE from 'three';

/**
 * HurtBlur — the picture gone soft and drained, as a CSS `blur() saturate()`
 * over the canvas would have it, done here instead.
 *
 * The browser's own filter works on the canvas after it's been stretched to
 * the screen's real pixels, all of them, twice over, every time the number in
 * it changes: on a big sharp screen that was longer than drawing the level.
 * This takes the finished frame back off the canvas, blurs it at half its size
 * (nobody can tell: it's a blur) and lays it over again.
 */
const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
/** One way across, a bell curve `uS` texels wide: pairs of texels at a time, between which the sampler does half the work. */
const BLUR = /* glsl */ `
  uniform sampler2D uMap; uniform vec2 uDir; uniform float uS;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(uMap, vUv).rgb;
    float sum = 1.0;
    float k = -0.5 / (uS * uS);
    for (int i = 0; i < 7; i++) {
      float a = float(i) * 2.0 + 1.0;
      float wa = exp(k * a * a), wb = exp(k * (a + 1.0) * (a + 1.0));
      float w = wa + wb;
      if (w < 0.002) break;
      vec2 o = uDir * (a + wb / w);
      c += (texture2D(uMap, vUv + o).rgb + texture2D(uMap, vUv - o).rgb) * w;
      sum += 2.0 * w;
    }
    gl_FragColor = vec4(c / sum, 1.0);
  }
`;
const LAY = /* glsl */ `
  uniform sampler2D uSharp, uSoft; uniform float uMix, uSat;
  varying vec2 vUv;
  void main() {
    vec3 c = mix(texture2D(uSharp, vUv).rgb, texture2D(uSoft, vUv).rgb, uMix);
    gl_FragColor = vec4(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat), 1.0);
  }
`;

export class HurtBlur {
  /** How soft (the CSS filter's own number: pixels on the page), and how much of the colour's left. */
  blur = 0;
  saturate = 1;

  private frame: THREE.FramebufferTexture | null = null;
  private a: THREE.WebGLRenderTarget | null = null;
  private b: THREE.WebGLRenderTarget | null = null;
  private size = new THREE.Vector2();
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private soften = HurtBlur.mat(BLUR, { uMap: { value: null }, uDir: { value: new THREE.Vector2() }, uS: { value: 1 } });
  private lay = HurtBlur.mat(LAY, { uSharp: { value: null }, uSoft: { value: null }, uMix: { value: 1 }, uSat: { value: 1 } });

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.soften);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private static mat(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
    // (the frame's already the colours it'll be on the screen: nothing's to be done to them again)
    return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
  }

  /** Its shaders and its pictures, ready before they're wanted. */
  warm(renderer: THREE.WebGLRenderer): void {
    const [b, s] = [this.blur, this.saturate];
    this.blur = 1;
    this.render(renderer);
    [this.blur, this.saturate] = [b, s];
  }

  /** Straight after the frame's been drawn to the canvas. */
  render(renderer: THREE.WebGLRenderer): void {
    if (this.blur <= 0.05) return;
    const s = renderer.getDrawingBufferSize(this.size);
    const w = Math.max(2, s.x >> 1);
    const h = Math.max(2, s.y >> 1);
    if (!this.frame || !this.a || !this.b || this.frame.image.width !== s.x || this.frame.image.height !== s.y) {
      this.free();
      this.frame = new THREE.FramebufferTexture(s.x, s.y);
      this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter;
      const o = { depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
      this.a = new THREE.WebGLRenderTarget(w, h, o);
      this.b = new THREE.WebGLRenderTarget(w, h, o);
    }
    renderer.copyFramebufferToTexture(this.frame);
    const was = renderer.getRenderTarget();
    const u = this.soften.uniforms;
    // (from pixels on the page to these)
    u.uS.value = Math.max(0.35, (this.blur * renderer.getPixelRatio()) / 2);
    this.quad.material = this.soften;
    u.uMap.value = this.frame;
    u.uDir.value.set(1 / w, 0);
    renderer.setRenderTarget(this.a);
    renderer.render(this.scene, this.cam);
    u.uMap.value = this.a.texture;
    u.uDir.value.set(0, 1 / h);
    renderer.setRenderTarget(this.b);
    renderer.render(this.scene, this.cam);
    const l = this.lay.uniforms;
    l.uSharp.value = this.frame;
    l.uSoft.value = this.b.texture;
    // (half size is itself a touch soft: a little blur is let in over the sharp one)
    l.uMix.value = THREE.MathUtils.smoothstep(this.blur, 0, 1.1);
    l.uSat.value = this.saturate;
    this.quad.material = this.lay;
    renderer.setRenderTarget(was);
    renderer.render(this.scene, this.cam);
  }

  private free(): void {
    this.frame?.dispose();
    this.a?.dispose();
    this.b?.dispose();
    this.frame = this.a = this.b = null;
  }

  dispose(): void {
    this.free();
    this.soften.dispose();
    this.lay.dispose();
    this.quad.geometry.dispose();
  }
}
