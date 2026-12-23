import * as THREE from 'three';
import { fx, renderer } from './studio';
import { rng } from './paint';

export type C2 = CanvasRenderingContext2D;
export type Pt = [number, number];
export const canvas = (w: number, h: number): [HTMLCanvasElement, C2] => {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  return [c, g];
};
/** #rrggbb as the numbers on the page (no colour management: the shaders here write what they mean). */
export const col = (n: number): THREE.Vector3 => new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
export const css = (n: number, a = 1): string => `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;

/** Run one full-frame shader and keep it as a canvas. */
export function glsl(key: string, frag: string, uni: Record<string, unknown>, w: number, h: number, strips = 4): HTMLCanvasElement {
  renderer.setSize(w, h, false);
  renderer.setRenderTarget(null);
  fx.pass(key, frag, uni, null, w, h, 1);
  void strips;
  const [c, g] = canvas(w, h);
  g.drawImage(renderer.domElement, 0, 0);
  return c;
}

const NOISE = `
float h2(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.0-15.0)+10.0); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<7;i++){ s+=a*n2(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=0.5; } return s; }
float bil(vec2 p){ float s=0.0,a=0.55; for(int i=0;i<6;i++){ s+=a*(1.0-abs(2.0*n2(p)-1.0)); p=mat2(1.5,1.1,-1.1,1.5)*p+3.7; a*=0.48; } return s; }
`;
export interface Sky {
  /** Top, middle, horizon. */
  c: [number, number, number];
  /** Where the horizon is (fraction up). */
  hor?: number;
  sun?: [number, number];
  /** Radius, of the picture's width. */
  sunR?: number;
  sunC?: [number, number];
  glow?: number;
  rays?: number;
  lit?: number;
  dark?: number;
  /** How much cloud, how big, which. */
  cloud?: number;
  size?: number;
  seed?: number;
  /** Bars across the sun, the old way. */
  bars?: number;
  /** How far the sun shows through the cloud in front of it. */
  over?: number;
}
/** A painted sky: three colours, a sun, heaped cloud lit from where the sun is. */
export function sky(w: number, h: number, o: Sky): HTMLCanvasElement {
  const sun = o.sun ?? [0.5, 0.4];
  return glsl('sky', `${NOISE}
uniform vec3 c0,c1,c2,s0,s1,lit,dark; uniform vec2 sun; uniform float over,hor,sunR,glow,rays,cloud,size,seed,bars;
float dens(vec2 p){ vec2 q = vec2(p.x*size, p.y*size*2.1)+seed; float b = bil(q*0.7+fbm(q*0.5)*0.9); return b*0.75+fbm(q*2.3)*0.35; }
void main(){
  float asp = px.x/px.y; vec2 p = vec2(vUv.x, vUv.y*asp); // both in widths
  vec2 s = vec2(sun.x, sun.y*asp);
  float t = clamp((vUv.y-hor)/(1.0-hor),0.0,1.0);
  vec3 k = t<0.45 ? mix(c2,c1,smoothstep(0.0,1.0,t/0.45)) : mix(c1,c0,smoothstep(0.0,1.0,(t-0.45)/0.55));
  vec2 d = p-s; float r = length(d); float an = atan(d.y,d.x);
  k = mix(k, s1, glow*exp(-r*r/(sunR*sunR*9.0))*0.85);
  float ry = smoothstep(0.42,0.62,n2(vec2(an*7.0,seed))*0.7+n2(vec2(an*19.0,seed+4.0))*0.3);
  k += rays*ry*s1*exp(-r*1.6)*0.28;
  // the sun
  float bar = 1.0; if (bars>0.0){ float v = (d.y/sunR+1.0)*0.5; float b = fract(v*11.0); bar = v<0.55 ? smoothstep(0.02,0.05,b-(0.55-v)*0.85) : 1.0; }
  float disc = smoothstep(sunR+1.5*px.x,sunR-1.5*px.x,r)*bar;
  k = mix(k, mix(s1,s0,clamp((d.y/sunR+1.0)*0.5,0.0,1.0)), disc);
  // cloud
  float hi = smoothstep(0.02,0.2,t)*(1.0-0.35*t);
  float th = 1.02 - cloud*0.42*hi - (1.0-hi)*0.5;
  float a = dens(p); vec2 L = normalize(s-p+1e-4)*0.05/size*3.0;
  float b = dens(p+L*0.35), c = dens(p+L);
  float m = smoothstep(th,th+0.035,a);
  float li = clamp(0.5+(a-b)*4.2+(a-c)*2.0,0.0,1.0);
  li = mix(li, floor(li*4.0+0.5)/4.0, 0.45);
  vec3 cl = mix(dark, lit, li); cl = mix(cl, lit, exp(-r*3.0)*0.5);
  cl = mix(k, cl, 0.55+0.45*smoothstep(th,th+0.22,a));
  k = mix(k, cl, m*step(0.001,cloud)*(1.0-over*disc));
  gl_FragColor = vec4(k,1.0);
}`, {
    c0: col(o.c[0]), c1: col(o.c[1]), c2: col(o.c[2]), s0: col(o.sunC?.[0] ?? 0xfff2c0), s1: col(o.sunC?.[1] ?? 0xffb060), lit: col(o.lit ?? 0xffe0b0), dark: col(o.dark ?? 0xb0507a),
    sun: new THREE.Vector2(...sun), hor: o.hor ?? 0.1, sunR: o.sunR ?? 0.12, glow: o.glow ?? 0.7, rays: o.rays ?? 0, cloud: o.cloud ?? 1, size: o.size ?? 3, seed: o.seed ?? 1, bars: o.bars ?? 0, over: o.over ?? 0
  }, w, h);
}

/** Drifting smoke or haze, white with its own alpha, thicker toward the bottom of the frame by `low`. */
export function mist(w: number, h: number, colour: number, o: { size?: number; seed?: number; low?: number; amt?: number; top?: number } = {}): HTMLCanvasElement {
  return glsl('mist', `${NOISE} uniform vec3 cc; uniform float size,seed,low,amt,top;
void main(){ float asp=px.x/px.y; vec2 p=vec2(vUv.x,vUv.y*asp)*size+seed; float f=fbm(p*vec2(1.0,2.0)+fbm(p*1.7)*1.1);
 float a=smoothstep(0.28,0.75,f)*amt; a=mix(a,min(1.0,a+0.55),low*smoothstep(top,0.0,vUv.y)); a*=smoothstep(top,top*0.35,vUv.y);
 gl_FragColor=vec4(cc*a,a); }`, { cc: col(colour), size: o.size ?? 3, seed: o.seed ?? 1, low: o.low ?? 1, amt: o.amt ?? 0.8, top: o.top ?? 1 }, w, h);
}

/** The last pass over a finished poster: light bleeding off the brights, a lens's edges, grain. */
export function finish(src: HTMLCanvasElement, o: { bloom?: number; thresh?: number; grain?: number; vig?: number; vigC?: number; ca?: number; contrast?: number; sat?: number } = {}): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const t = new THREE.CanvasTexture(src);
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  const q = 4, bw = Math.round(w / q), bh = Math.round(h / q);
  const a = fx.rt(bw, bh), b = fx.rt(bw, bh);
  fx.pass('bright', `uniform float thresh; void main(){ vec3 s=vec3(0.0); for(int i=0;i<4;i++) for(int j=0;j<4;j++) s+=texture2D(tA,vUv+(vec2(float(i),float(j))-1.5)*0.25*px).rgb; s/=16.0; float l=max(s.r,max(s.g,s.b)); gl_FragColor=vec4(s*smoothstep(thresh,1.0,l)*smoothstep(thresh-0.15,1.0,dot(s,vec3(0.3,0.59,0.11))+0.12),1.0); }`, { tA: t, thresh: o.thresh ?? 0.72 }, a, bw, bh);
  const blur = `uniform vec2 dir; uniform float sg; void main(){ vec4 s=vec4(0.0); float w=0.0; for(int i=-32;i<=32;i++){ float f=float(i); float k=exp(-f*f/(2.0*sg*sg)); s+=texture2D(tA,vUv+dir*px*f)*k; w+=k; } gl_FragColor=s/w; }`;
  const sum = fx.rt(bw, bh);
  fx.pass('gblur', blur, { tA: a.texture, dir: new THREE.Vector2(1, 0), sg: 6 }, b, bw, bh);
  fx.pass('gblur', blur, { tA: b.texture, dir: new THREE.Vector2(0, 1), sg: 6 }, sum, bw, bh);
  fx.pass('gblur', blur, { tA: sum.texture, dir: new THREE.Vector2(3, 0), sg: 14 }, b, bw, bh);
  fx.pass('gblur', blur, { tA: b.texture, dir: new THREE.Vector2(0, 3), sg: 14 }, a, bw, bh);
  renderer.setSize(w, h, false);
  fx.pass('finish', `${NOISE} float gr(vec2 p){ vec3 a=fract(vec3(p.xyx)*0.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
uniform float bloom,grain,vig,ca,contrast,sat; uniform vec3 vigC;
void main(){ vec2 d=vUv-0.5; vec2 o=d*dot(d,d)*ca;
 vec3 k=vec3(texture2D(tA,vUv+o).r,texture2D(tA,vUv).g,texture2D(tA,vUv-o).b);
 vec3 g=texture2D(tB,vUv).rgb*0.6+texture2D(tC,vUv).rgb*0.8; k=1.0-(1.0-k)*(1.0-clamp(g*bloom,0.0,1.0));
 k=(k-0.5)*contrast+0.5; float l=dot(k,vec3(0.3,0.59,0.11)); k=mix(vec3(l),k,sat);
 k=mix(k,vigC,vig*smoothstep(0.32,0.85,length(d*vec2(0.92,1.0))));
 vec2 q=vUv/px; float n=gr(q)*0.6+gr(floor(q*0.5)+9.1)*0.4-0.5; k+=n*grain*(1.0-0.5*abs(l*2.0-1.0));
 gl_FragColor=vec4(clamp(k,0.0,1.0),1.0); }`, { tA: t, tB: sum.texture, tC: a.texture, bloom: o.bloom ?? 0.45, grain: o.grain ?? 0.035, vig: o.vig ?? 0.4, vigC: col(o.vigC ?? 0x0a0414), ca: o.ca ?? 0.006, contrast: o.contrast ?? 1.05, sat: o.sat ?? 1.06 }, null, w, h);
  const [c, g] = canvas(w, h);
  g.drawImage(renderer.domElement, 0, 0);
  for (const r of [a, b, sum]) r.dispose();
  t.dispose();
  return c;
}

export const path = (g: C2, p: Pt[]): void => {
  g.beginPath();
  p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
};
export const grad = (g: C2, x0: number, y0: number, x1: number, y1: number, s: [number, string][]): CanvasGradient => {
  const k = g.createLinearGradient(x0, y0, x1, y1);
  s.forEach(([t, c]) => k.addColorStop(t, c));
  return k;
};
export function glow(g: C2, x: number, y: number, r: number, c: number, a: number, mode: GlobalCompositeOperation = 'screen', sy = 1): void {
  g.save();
  g.globalCompositeOperation = mode;
  g.translate(x, y);
  g.scale(1, sy);
  const k = g.createRadialGradient(0, 0, 0, 0, 0, r);
  k.addColorStop(0, css(c, a));
  k.addColorStop(0.35, css(c, a * 0.5));
  k.addColorStop(1, css(c, 0));
  g.fillStyle = k;
  g.fillRect(-r, -r, r * 2, r * 2);
  g.restore();
}
/** Fade a cut-out away toward its foot (from `y0` to `y1`, px). */
export function fadeFoot(c: HTMLCanvasElement, y0: number, y1: number): HTMLCanvasElement {
  const g = c.getContext('2d')!;
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = grad(g, 0, y0, 0, y1, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,1)']]);
  g.fillRect(0, y0, c.width, c.height - y0);
  g.restore();
  return c;
}
/** Colour laid only where the cut-out is, from the foot up: the light and haze of the place on him. */
export function tint(c: HTMLCanvasElement, s: [number, string][], mode: GlobalCompositeOperation = 'source-atop', x0 = 0, y0 = 0, x1 = 0, y1 = c.height): HTMLCanvasElement {
  const [k, q] = canvas(c.width, c.height);
  q.fillStyle = grad(q, x0, y0, x1, y1, s);
  q.fillRect(0, 0, k.width, k.height);
  q.globalCompositeOperation = 'destination-in';
  q.drawImage(c, 0, 0);
  const g = c.getContext('2d')!;
  g.save();
  g.globalCompositeOperation = mode === 'source-atop' ? 'source-over' : mode;
  g.drawImage(k, 0, 0);
  g.restore();
  return c;
}
/** A solid shape of the cut-out. */
export function shade(c: HTMLCanvasElement, colour: string): HTMLCanvasElement {
  const [k, q] = canvas(c.width, c.height);
  q.drawImage(c, 0, 0);
  q.globalCompositeOperation = 'source-in';
  q.fillStyle = colour;
  q.fillRect(0, 0, k.width, k.height);
  return k;
}
/** Hot specks on the air: streaks and points, blurred big near the lens. */
export function embers(g: C2, w: number, h: number, n: number, seed: number, cols: number[], o: { size?: number; dir?: number; big?: number; from?: number; clear?: [number, number, number][] } = {}): void {
  const q = rng(seed);
  g.save();
  g.globalCompositeOperation = 'screen';
  for (let i = 0; i < n; i++) {
    const x = q() * w, y = (1 - Math.pow(q(), 1.4) * (o.from ?? 1)) * h;
    const near = q() < (o.big ?? 0.05);
    // (none in anybody's face)
    if (o.clear?.some(([a, b, r]) => Math.hypot(x - a, (y - b) * 0.8) < r)) continue;
    const s = (o.size ?? 5) * (near ? 5 + q() * 7 : 0.4 + Math.pow(q(), 3) * 2.4);
    const c = cols[Math.floor(q() * cols.length)];
    if (near) {
      const k = g.createRadialGradient(x, y, 0, x, y, s);
      k.addColorStop(0, css(c, 0.22));
      k.addColorStop(0.75, css(c, 0.16));
      k.addColorStop(1, css(c, 0));
      g.fillStyle = k;
      g.fillRect(x - s, y - s, s * 2, s * 2);
      continue;
    }
    g.save();
    g.translate(x, y);
    g.rotate((o.dir ?? -1.1) + (q() - 0.5) * 1.1);
    const l = s * (1 + q() * 4);
    glow(g, 0, 0, s * 4, c, 0.28);
    g.fillStyle = css(c, 0.95);
    g.beginPath();
    g.ellipse(0, 0, l, s * 0.5, 0, 0, 7);
    g.fill();
    g.fillStyle = 'rgba(255,255,235,0.9)';
    g.beginPath();
    g.ellipse(0, 0, l * 0.5, s * 0.22, 0, 0, 7);
    g.fill();
    g.restore();
  }
  g.restore();
}
/** Printer's dots across a box, growing from one side to the other. */
export function dots(g: C2, x: number, y: number, w: number, h: number, step: number, colour: string, dir: [number, number], k = 0.62): void {
  g.save();
  g.fillStyle = colour;
  const a = 0.38, ca = Math.cos(a), sa = Math.sin(a), R = Math.hypot(w, h) / 2;
  g.beginPath();
  for (let i = -R; i < R; i += step) for (let j = -R; j < R; j += step) {
    const px = x + w / 2 + i * ca - j * sa, py = y + h / 2 + i * sa + j * ca;
    const u = ((px - x) / w) * dir[0] + ((py - y) / h) * dir[1] + (dir[0] < 0 ? -dir[0] : 0) + (dir[1] < 0 ? -dir[1] : 0);
    const r = step * k * Math.max(0, Math.min(1, u));
    if (r < 0.6) continue;
    g.moveTo(px + r, py);
    g.arc(px, py, r, 0, 7);
  }
  g.fill();
  g.restore();
}

export interface Word { t: string; x: number; y: number; s: number; font: string; sx?: number; rot?: number; ls?: number }
/** Set words with rings round them, widest first, then their own fill. */
export function lettering(g: C2, ws: Word[], rings: [number, string | CanvasGradient][], fill: (w: Word, i: number) => string | CanvasGradient, after?: (g: C2, w: Word, i: number) => void): void {
  const each = (f: (w: Word, i: number) => void): void => ws.forEach((w, i) => {
    g.save();
    g.translate(w.x, w.y);
    g.rotate(w.rot ?? 0);
    g.scale(w.sx ?? 1, 1);
    g.font = `${w.s}px "${w.font}"`;
    g.textAlign = 'center';
    g.lineJoin = 'round';
    (g as unknown as { letterSpacing: string }).letterSpacing = `${w.ls ?? 0}px`;
    f(w, i);
    g.restore();
  });
  for (const [lw, c] of rings) each((w) => {
    g.lineWidth = lw / Math.max(0.5, Math.min(1, w.sx ?? 1));
    g.strokeStyle = c;
    g.strokeText(w.t, 0, 0);
  });
  each((w, i) => {
    g.fillStyle = fill(w, i);
    g.fillText(w.t, 0, 0);
    after?.(g, w, i);
  });
}
Object.assign((window as unknown as { P: object }).P, { sky, mist, finish, embers, dots, lettering, canvas, glowOn: glow });

/** A palm against the light: a leaning trunk and a head of split fronds. */
export function palm(g: C2, x: number, y: number, h: number, lean: number, seed: number, colour: string, rimC?: string): void {
  const q = rng(seed);
  const at = (t: number): Pt => [x + lean * h * (t * t * 0.75 + t * 0.25), y - h * t];
  g.save();
  g.lineCap = 'round';
  g.fillStyle = g.strokeStyle = colour;
  const L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60, p = at(t), w = h * (0.017 - 0.008 * t + (t < 0.06 ? (0.06 - t) * 0.25 : 0)) * (1 + 0.12 * (i % 3 === 0 ? 1 : 0));
    L.push([p[0] - w, p[1]]);
    R.push([p[0] + w, p[1]]);
  }
  path(g, L.concat(R.reverse()));
  g.fill();
  const [cx, cy] = at(1);
  const n = 15;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * 0.5 + (i / (n - 1) - 0.5) * Math.PI * 1.75 + (q() - 0.5) * 0.2;
    const len = h * (0.215 + q() * 0.07);
    const drop = h * (0.08 + 0.08 * Math.abs(Math.cos(a)) + q() * 0.03);
    const e: Pt = [cx + Math.cos(a) * len, cy + Math.sin(a) * len * 0.72 + drop];
    const c: Pt = [cx + Math.cos(a) * len * 0.55, cy + Math.sin(a) * len * 0.85 - h * 0.03];
    const B = (t: number): Pt => [(1 - t) ** 2 * cx + 2 * t * (1 - t) * c[0] + t * t * e[0], (1 - t) ** 2 * cy + 2 * t * (1 - t) * c[1] + t * t * e[1]];
    g.lineWidth = h * 0.006;
    g.beginPath();
    g.moveTo(cx, cy);
    g.quadraticCurveTo(c[0], c[1], e[0], e[1]);
    g.stroke();
    for (let k = 3; k < 34; k++) {
      const t = k / 34, p = B(t), p2 = B(Math.min(1, t + 0.02));
      const d = Math.atan2(p2[1] - p[1], p2[0] - p[0]);
      const l = h * 0.066 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)) * (0.75 + q() * 0.4);
      for (const sd of [-1, 1]) {
        const b = d + sd * (0.95 - t * 0.45);
        const tx = p[0] + Math.cos(b) * l, ty = p[1] + Math.sin(b) * l + l * 0.35;
        const wx = Math.cos(d) * h * 0.0036, wy = Math.sin(d) * h * 0.0036;
        g.beginPath();
        g.moveTo(p[0] - wx, p[1] - wy);
        g.quadraticCurveTo((p[0] + tx) / 2, (p[1] + ty) / 2 - l * 0.1, tx, ty);
        g.quadraticCurveTo((p[0] + tx) / 2 + wx, (p[1] + ty) / 2 + wy, p[0] + wx, p[1] + wy);
        g.fill();
      }
    }
    if (rimC && Math.sin(a) < 0.2) {
      g.strokeStyle = rimC;
      g.lineWidth = h * 0.003;
      g.beginPath();
      g.moveTo(cx, cy);
      g.quadraticCurveTo(c[0], c[1] - h * 0.004, e[0], e[1] - h * 0.004);
      g.stroke();
      g.strokeStyle = colour;
    }
  }
  g.restore();
}
Object.assign((window as unknown as { P: object }).P, { palm });
