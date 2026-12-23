import * as THREE from 'three';

/**
 * The poster look: a rendered shot (HDR, see-through where there's nothing)
 * turned into an inked, painted illustration. Smoothed the way a brush would
 * (anisotropic Kuwahara, along the form), its tones gathered into a few soft
 * steps, its shadows pushed toward a colour, and lines drawn over it that
 * follow the form (a flow-guided difference of Gaussians) with a heavier one
 * round the outside. Everything is worked in pixels of `unit`, so the same
 * settings look the same at any size.
 */
export interface InkOpts {
  /** 0 the plain render … 1 all paint and ink. */
  paint?: number;
  /** Pixels a brush is across. */
  brush?: number;
  steps?: number;
  /** How hard the tone steps are, 0..1. */
  posterise?: number;
  /** Ink: strength 0..1, and how wide (px). */
  ink?: number;
  line?: number;
  /** How easily an edge gets a line (higher: more of them). */
  inkBias?: number;
  /** Round the outside (px), and its colour. */
  outline?: number;
  outlineColor?: number;
  shadow?: number;
  shadowAmt?: number;
  light?: number;
  lightAmt?: number;
  sat?: number;
  exposure?: number;
  contrast?: number;
}

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const HEAD = `precision highp float; varying vec2 vUv; uniform vec2 px; uniform sampler2D tA; uniform sampler2D tB; uniform sampler2D tC;`;

export class Fx {
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private scene = new THREE.Scene();
  private mats = new Map<string, THREE.ShaderMaterial>();
  constructor(private r: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  rt(w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  /** Draw one full-frame pass, in strips (a whole 4K frame of a heavy one would trip the driver's watchdog). */
  pass(key: string, frag: string, uni: Record<string, unknown>, out: THREE.WebGLRenderTarget | null, w: number, h: number, strips = 1): void {
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: HEAD + frag, uniforms: { px: { value: new THREE.Vector2() }, tA: { value: null }, tB: { value: null }, tC: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
      this.mats.set(key, m);
    }
    m.uniforms.px.value.set(1 / w, 1 / h);
    for (const [k, v] of Object.entries(uni)) {
      if (m.uniforms[k]) m.uniforms[k].value = v;
      else m.uniforms[k] = { value: v };
    }
    this.quad.material = m;
    const r = this.r;
    r.setRenderTarget(out);
    for (let i = 0; i < strips; i++) {
      const y0 = Math.floor((h * i) / strips), y1 = Math.floor((h * (i + 1)) / strips);
      if (out) {
        out.scissorTest = true;
        out.scissor.set(0, y0, w, y1 - y0);
        r.setRenderTarget(out);
      }
      r.render(this.scene, this.cam);
      if (strips > 1) r.getContext().finish();
    }
    if (out) out.scissorTest = false;
  }
}

// Tone the HDR down to something to paint from (straight colour, alpha kept)
const TONE = `
uniform float exposure, contrast, sat;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
void main(){
  vec4 c = texture2D(tA, vUv);
  vec3 k = c.a > 0.001 ? c.rgb / c.a : vec3(0.0);
  k = aces(max(k, 0.0) * exposure * 0.72);
  k = pow(k, vec3(1.0/2.2));
  k = mix(vec3(0.5), k, contrast);
  float l = dot(k, vec3(0.3,0.59,0.11));
  k = mix(vec3(l), k, sat);
  gl_FragColor = vec4(clamp(k,0.0,1.0), clamp(c.a,0.0,1.0));
}`;
// Which way the form runs: the structure tensor, smoothed after
const SOBEL = `
vec3 g(vec2 o){ vec4 c = texture2D(tA, vUv + o*px); return c.rgb * c.a; }
void main(){
  vec3 u = (-g(vec2(-1,-1)) - 2.0*g(vec2(-1,0)) - g(vec2(-1,1)) + g(vec2(1,-1)) + 2.0*g(vec2(1,0)) + g(vec2(1,1)))/4.0;
  vec3 v = (-g(vec2(-1,-1)) - 2.0*g(vec2(0,-1)) - g(vec2(1,-1)) + g(vec2(-1,1)) + 2.0*g(vec2(0,1)) + g(vec2(1,1)))/4.0;
  gl_FragColor = vec4(dot(u,u), dot(v,v), dot(u,v), 1.0);
}`;
const BLUR = `
uniform vec2 dir; uniform float sigma;
void main(){
  vec4 s = vec4(0.0); float w = 0.0; int n = int(ceil(sigma*2.5));
  for (int i=-40;i<=40;i++){ if (abs(i)>n) continue; float f = float(i); float k = exp(-f*f/(2.0*sigma*sigma)); s += texture2D(tA, vUv + dir*px*f)*k; w += k; }
  gl_FragColor = s/w;
}`;
const FLOW = `
vec3 flow(sampler2D t, vec2 uv){
  vec3 g = texture2D(t, uv).xyz;
  float d = sqrt(max(0.0,(g.y-g.x)*(g.y-g.x)+4.0*g.z*g.z));
  float l1 = 0.5*(g.y+g.x+d), l2 = 0.5*(g.y+g.x-d);
  vec2 v = vec2(l1-g.x, -g.z);
  vec2 t0 = length(v) > 1e-7 ? normalize(v) : vec2(0.0,1.0);
  float a = (l1+l2) > 1e-7 ? (l1-l2)/(l1+l2) : 0.0;
  return vec3(t0, a);
}`;
// Anisotropic Kuwahara, eight sectors
const KUWA = FLOW + `
uniform float radius;
void main(){
  vec4 c0 = texture2D(tA, vUv);
  vec3 f = flow(tB, vUv);
  float a = radius*clamp((1.0+f.z)/1.0,0.7,1.8), b = radius*clamp(1.0/(1.0+f.z),0.45,1.0);
  mat2 R = mat2(f.x, f.y, -f.y, f.x);
  vec4 m[8]; vec3 s[8];
  for (int k=0;k<8;k++){ m[k]=vec4(0.0); s[k]=vec3(0.0); }
  int n = int(ceil(radius));
  for (int j=-16;j<=16;j++) for (int i=-16;i<=16;i++){
    if (abs(i)>n||abs(j)>n) continue;
    vec2 q = vec2(float(i),float(j))/radius;
    float r2 = dot(q,q); if (r2>1.0) continue;
    vec2 o = R*vec2(q.x*a, q.y*b);
    vec4 cc = texture2D(tA, vUv+o*px);
    vec3 c = cc.rgb;
    float g = exp(-3.0*r2)*(cc.a*0.999+0.001);
    float an = atan(q.y,q.x)/6.2831853*8.0;
    for (int k=0;k<8;k++){
      float d = abs(mod(an-float(k)+4.0,8.0)-4.0);
      float w = (r2<1e-4?0.125:max(0.0,1.0-d))*g;
      m[k] += vec4(c*w,w); s[k] += c*c*w;
    }
  }
  vec4 o = vec4(0.0);
  for (int k=0;k<8;k++){
    if (m[k].w<1e-6) continue;
    vec3 mu = m[k].rgb/m[k].w; vec3 v = abs(s[k]/m[k].w - mu*mu);
    float w = 1.0/(1.0+pow(400.0*(v.r+v.g+v.b),4.0));
    o += vec4(mu*w,w);
  }
  gl_FragColor = vec4(o.w>0.0 ? o.rgb/o.w : c0.rgb, c0.a);
}`;
// Lines: a difference of Gaussians across the form...
const DOG = FLOW + `
uniform float sigma, tau;
float L(vec2 uv){ vec4 c = texture2D(tA, uv); return dot(c.rgb, vec3(0.3,0.59,0.11))*c.a; }
void main(){
  vec3 f = flow(tB, vUv); vec2 n = vec2(f.y, -f.x);
  float s1 = 0.0, s2 = 0.0, w1 = 0.0, w2 = 0.0; float sb = sigma*1.6;
  int N = int(ceil(sb*2.4));
  for (int i=-30;i<=30;i++){ if (abs(i)>N) continue; float x = float(i); float l = L(vUv+n*px*x);
    float a = exp(-x*x/(2.0*sigma*sigma)), b = exp(-x*x/(2.0*sb*sb)); s1+=l*a; w1+=a; s2+=l*b; w2+=b; }
  float d = s1/w1 - tau*s2/w2;
  gl_FragColor = vec4(d, d, d, 1.0);
}`;
// ...then run together along it, so they come out as strokes
const LIC = FLOW + `
uniform float len;
void main(){
  float s = texture2D(tA, vUv).r, w = 1.0;
  for (int sd=0; sd<2; sd++){
    vec2 p = vUv; vec2 last = flow(tB, p).xy*(sd==0?1.0:-1.0);
    for (int i=1;i<=24;i++){ if (float(i)>len*2.0) break; vec2 t = flow(tB,p).xy; if (dot(t,last)<0.0) t=-t; last=t; p += t*px*1.5; float k = exp(-float(i*i)/(2.0*len*len*0.4)); s += texture2D(tA,p).r*k; w += k; }
  }
  gl_FragColor = vec4(vec3(s/w),1.0);
}`;
const FINAL = `
uniform float paint, steps, posterise, ink, inkBias, outline, shadowAmt, lightAmt; uniform vec3 shadowC, lightC, outlineC;
void main(){
  vec4 raw = texture2D(tB, vUv); vec4 c = texture2D(tA, vUv); c.rgb = mix(raw.rgb, c.rgb, paint);
  float l = dot(c.rgb, vec3(0.3,0.59,0.11));
  float q = l*steps; float fl = floor(q); float fr = fract(q);
  float lq = (fl + smoothstep(0.32,0.68,fr))/steps;
  float ln = mix(l, lq, posterise*paint);
  vec3 k = c.rgb*(ln+0.02)/(l+0.02);
  // shadows toward one colour, lights toward another
  k = mix(k, shadowC*(0.35+1.6*ln), shadowAmt*(1.0-smoothstep(0.0,0.5,ln)));
  k = mix(k, 1.0-(1.0-k)*(1.0-lightC*0.55), lightAmt*smoothstep(0.55,1.0,ln));
  float d = texture2D(tC, vUv).r;
  float e = 1.0 - (d >= -inkBias ? 1.0 : 1.0 + tanh(38.0*(d+inkBias)));
  k = mix(k, outlineC, clamp(e*ink,0.0,1.0)*step(0.02,raw.a));
  // and round the outside
  float a = raw.a; float o = a;
  if (outline>0.0) { for (int i=0;i<24;i++){ float t=float(i)*0.2617994; vec2 v=vec2(cos(t),sin(t)); o=max(o,texture2D(tB,vUv+v*px*outline).a); o=max(o,texture2D(tB,vUv+v*px*outline*0.55).a);} }
  vec3 rgb = mix(outlineC, k, a);
  gl_FragColor = vec4(rgb*o, o);
}`;

/** Ink `src` (premultiplied HDR) onto the renderer's own canvas, which must be w×h. */
export function inkTo(fx: Fx, src: THREE.Texture, w: number, h: number, o: InkOpts): void {
  const C = (n: number): THREE.Vector3 => new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  const a = fx.rt(w, h), b = fx.rt(w, h), t = fx.rt(w, h), d = fx.rt(w, h), k = fx.rt(w, h);
  const paint = o.paint ?? 1;
  fx.pass('tone', TONE, { tA: src, exposure: o.exposure ?? 1, contrast: o.contrast ?? 1.08, sat: o.sat ?? 1.15 }, a, w, h);
  fx.pass('sobel', SOBEL, { tA: a.texture }, b, w, h);
  const ts = Math.max(1.5, (o.brush ?? 6) * 0.5);
  fx.pass('blur', BLUR, { tA: b.texture, dir: new THREE.Vector2(1, 0), sigma: ts }, d, w, h);
  fx.pass('blur', BLUR, { tA: d.texture, dir: new THREE.Vector2(0, 1), sigma: ts }, t, w, h);
  if (paint > 0) fx.pass('kuwa', KUWA, { tA: a.texture, tB: t.texture, radius: o.brush ?? 6 }, k, w, h, 24);
  fx.pass('dog', DOG, { tA: a.texture, tB: t.texture, sigma: o.line ?? 1.6, tau: 1 }, b, w, h, 4);
  fx.pass('lic', LIC, { tA: b.texture, tB: t.texture, len: (o.line ?? 1.6) * 3.5 }, d, w, h, 4);
  fx.pass('final', FINAL, {
    tA: paint > 0 ? k.texture : a.texture, tB: a.texture, tC: d.texture, paint, steps: o.steps ?? 6, posterise: o.posterise ?? 0.55, ink: o.ink ?? 0.9, inkBias: o.inkBias ?? 0.012,
    outline: o.outline ?? 5, outlineC: C(o.outlineColor ?? 0x0a0510), shadowC: C(o.shadow ?? 0x2a1050), shadowAmt: o.shadowAmt ?? 0.35, lightC: C(o.light ?? 0xffd9a0), lightAmt: o.lightAmt ?? 0.25
  }, null, w, h);
  for (const x of [a, b, t, d, k]) x.dispose();
}
