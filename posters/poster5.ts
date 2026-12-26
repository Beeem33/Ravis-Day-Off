import * as THREE from 'three';
import { V, shoot, spot, type Rig, type Shot } from './studio';
import { port, shotOf, type Frame, type Still } from './cast';
import { canvas, sky, grad, glow, finish, lettering, tint, embers, mist, palm, fadeFoot, glsl, col, type C2, type Word } from './art';
import { chopper } from './props';
import { hero } from './hero';
import { rng } from './paint';
import { officeChair, deskMonitor, deskPhone } from '../src/environment/OfficeProps';

/**
 * Poster 5: the one-sheet. One man, one building, and he isn't looking at it.
 * Two by three, as they hang in the foyer.
 */
export const W = 2700, H = 4050;
const INK = { brush: 8, line: 2.7, outline: 9, inkBias: 0.012, steps: 6, shadow: 0x14203c, shadowAmt: 0.4, light: 0xffdca0, lightAmt: 0.24, sat: 1.18 };
/** Fire behind him on both sides, what's left of the evening on his front. */
const RIG: Rig = { key: [0xffe6d0, 3.6, V(0.15, 0.9, 0.85)], rimL: [0xff7a22, 9, V(-1, 0.3, -1.1)], rimR: [0xffa030, 10, V(1, 0.6, -0.75)], sky: [0xa8dce6, 0x4a5a64, 2.0], env: 0.22 };

// ------------------------------------------------------------------ the building

/** One face of it: floors of glass, some still lit, some on fire. */
function facade(seed: number, burn: (u: number, v: number) => number): { map: THREE.Texture; emissive: THREE.Texture } {
  const NX = 14, NY = 26, cw = 74, ch = 78;
  const [a, g] = canvas(NX * cw, NY * ch), [b, e] = canvas(NX * cw, NY * ch);
  const q = rng(seed);
  g.fillStyle = '#3a4c5c';
  g.fillRect(0, 0, a.width, a.height);
  e.fillStyle = '#000';
  e.fillRect(0, 0, b.width, b.height);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const x = i * cw, y = j * ch, k = burn((i + 0.5) / NX, 1 - (j + 0.5) / NY) + (q() - 0.5) * 0.35;
      g.fillStyle = k > 0.75 ? '#0a0607' : '#16323f';
      g.fillRect(x + 7, y + 18, cw - 14, ch - 26);
      if (k > 0.45) {
        const f = grad(e, 0, y + ch, 0, y, [[0, '#fff0a0'], [0.4, '#ff9a20'], [1, '#d02a06']]);
        e.fillStyle = f;
        e.fillRect(x + 7, y + 18, cw - 14, ch - 26);
      } else if (q() < 0.34) {
        const c = q() < 0.7 ? '#ffd890' : '#9fe4f0';
        e.globalAlpha = 0.3 + q() * 0.4;
        e.fillStyle = c;
        e.fillRect(x + 7, y + 18, cw - 14, ch - 26);
        e.globalAlpha = 1;
      }
      g.fillStyle = 'rgba(255,255,255,0.09)';
      g.fillRect(x + 7, y + 18, cw - 14, 8);
    }
    g.fillStyle = '#5b7080';
    g.fillRect(0, j * ch, a.width, 12);
  }
  const t = (c: HTMLCanvasElement): THREE.Texture => {
    const k = new THREE.CanvasTexture(c);
    k.colorSpace = THREE.SRGBColorSpace;
    k.anisotropy = 16;
    return k;
  };
  return { map: t(a), emissive: t(b) };
}
const TW = 30, TH = 84, TD = 30;
function tower(): THREE.Group {
  const o = new THREE.Group();
  const face = (s: number, f: (u: number, v: number) => number): THREE.Material => {
    const { map, emissive } = facade(s, f);
    return new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.35, metalness: 0.1 });
  };
  const at = (u0: number, v0: number, r: number) => (u: number, v: number): number => 1.25 - Math.hypot((u - u0) * 0.9, (v - v0) * 1.9) / r;
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a3a48, roughness: 0.8 });
  const front = face(3, at(0.2, 0.6, 0.36)), side = face(5, at(0.95, 0.6, 0.42));
  const m = new THREE.Mesh(new THREE.BoxGeometry(TW, TH, TD), [dark, side, dark, dark, front, dark]);
  m.position.y = TH / 2;
  o.add(m);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(TW + 1.6, 2.4, TD + 1.6), dark);
  cap.position.y = TH + 1;
  o.add(cap);
  // The sign, along the top of the front, a couple of its letters gone
  const [c, g] = canvas(2048, 420);
  g.font = '270px "Impact"';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 26;
  g.strokeStyle = '#04141c';
  g.strokeText('RAVI-CALL SYSTEMS', 1024, 220, 1960);
  g.fillStyle = '#ffffff';
  g.fillText('RAVI-CALL SYSTEMS', 1024, 220, 1960);
  const st = new THREE.CanvasTexture(c);
  st.colorSpace = THREE.SRGBColorSpace;
  st.anisotropy = 16;
  const board = new THREE.Mesh(new THREE.BoxGeometry(TW + 2, 7.6, 0.8), new THREE.MeshStandardMaterial({ color: 0x0b5a68, roughness: 0.5 }));
  board.position.set(0, TH + 5.4, TD / 2 + 0.4);
  o.add(board);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(TW, 6.15), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false }));
  sign.position.set(0, TH + 5.4, TD / 2 + 0.95);
  o.add(sign);
  return o;
}

// ------------------------------------------------------------------ fire

/** A ball of burning petrol: white at the heart of it, black where it's rolled over and gone out. */
function blast(w: number, h: number, x: number, y: number, r: number, seed: number, o: { smoke?: number; sy?: number; lift?: number } = {}): HTMLCanvasElement {
  return glsl('blast', `
float h2(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.0-15.0)+10.0); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<6;i++){ s+=a*n2(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=0.5; } return s; }
float bw(vec2 p){ float s=0.0,a=0.55; for(int i=0;i<5;i++){ s+=a*(1.0-abs(2.0*n2(p)-1.0)); p=mat2(1.5,1.1,-1.1,1.5)*p+3.7; a*=0.46; } return s; }
uniform vec2 ctr; uniform float R, seed, smoke, sy, lift;
void main(){
  vec2 q = (vUv/px - ctr)/R; q.y /= sy;
  float r0 = length(q);
  vec2 w = vec2(fb(q*1.4+seed), fb(q*1.4+seed+9.0))-0.5;
  vec2 p = q + w*0.55;
  float n = bw(p*1.55+seed*1.7);            // the lumps of it
  float e = bw((p+vec2(-0.05,0.09))*1.55+seed*1.7);
  float f = fb(p*5.0+seed);
  // (its reach goes in with distance, so nothing comes away from it and hangs there)
  float d = r0 - (n-0.62)*mix(0.75,0.34,smoothstep(0.55,1.05,r0)) - (f-0.5)*0.12;
  float a = smoothstep(1.0,0.9,d);
  float heat = 1.24 - r0*1.42 + (n-0.6)*1.25 + (f-0.5)*0.4 + lift;
  float li = clamp(0.5+(n-e)*3.2,0.0,1.0);
  float hq = heat*7.0; hq = (floor(hq)+smoothstep(0.25,0.75,fract(hq)))/7.0; heat = mix(heat,hq,0.6);
  vec3 k = mix(vec3(0.06,0.05,0.075), vec3(0.34,0.2,0.18), li);
  k = mix(k, vec3(0.62,0.08,0.03), smoothstep(0.12,0.3,heat));
  k = mix(k, vec3(1.0,0.36,0.05), smoothstep(0.28,0.5,heat));
  k = mix(k, vec3(1.0,0.72,0.2), smoothstep(0.52,0.78,heat));
  k = mix(k, vec3(1.0,0.97,0.78), smoothstep(0.82,1.08,heat));
  k *= mix(0.78,1.12,li);
  a *= mix(1.0, smoothstep(0.05,0.3,heat), 1.0-smoke);
  k = clamp(k,0.0,1.0);
  gl_FragColor = vec4(k*a,a);
}`, { ctr: new THREE.Vector2(x, h - y), R: r, seed, smoke: o.smoke ?? 1, sy: o.sy ?? 1, lift: o.lift ?? 0 }, w, h);
}
/** Dark smoke going up off (x, y) and over to one side, its underneath lit. */
function plume(x: number, y: number, top: number, w0: number, w1: number, lean: number, seed: number): HTMLCanvasElement {
  return glsl('plume', `
float h2(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.0-15.0)+10.0); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float bw(vec2 p){ float s=0.0,a=0.55; for(int i=0;i<6;i++){ s+=a*(1.0-abs(2.0*n2(p)-1.0)); p=mat2(1.5,1.1,-1.1,1.5)*p+3.7; a*=0.47; } return s; }
uniform vec2 at; uniform float top, w0, w1, lean, seed; uniform vec3 lo, hi, hot;
void main(){
  vec2 P = vUv/px; float t = clamp((P.y-at.y)/(top-at.y),-0.2,1.3);
  float cx = at.x + lean*t*t; float ww = mix(w0,w1,pow(max(t,0.0),0.8));
  vec2 q = P/900.0+seed; float n = bw(q*1.5+vec2(0.0,-t)), e = bw((q+vec2(-0.03,0.05))*1.5+vec2(0.0,-t));
  float d = abs(P.x-cx)/ww - (n-0.6)*0.9;
  float a = smoothstep(1.0,0.86,d)*smoothstep(-0.12,0.06,t);
  float li = clamp(0.45+(n-e)*3.6,0.0,1.0); li = mix(li,floor(li*4.0+0.5)/4.0,0.5);
  vec3 k = mix(lo,hi,li);
  k = mix(k, hot*(0.5+li), smoothstep(0.55,0.0,t)*0.75);
  gl_FragColor = vec4(k*a,a);
}`, { at: new THREE.Vector2(x, H - y), top: H - top, w0, w1, lean, seed, lo: col(0x0a1822), hi: col(0x35525c), hot: col(0xc8481a) }, W, H);
}

// ------------------------------------------------------------------ what's come out of the windows

/** A sheet of A4, curling. */
function paper(seed: number): THREE.Mesh {
  const q = rng(seed), geo = new THREE.PlaneGeometry(0.21, 0.297, 12, 16);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  const a = 0.05 + q() * 0.07, b = q() * 6, k = 7 + q() * 7;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getY(i) * k + b) * a * 0.6 + p.getX(i) * p.getX(i) * 2.2 * (q() < 2 ? 1 : 0));
  geo.computeVertexNormals();
  const [c, g] = canvas(210, 297);
  g.fillStyle = '#f7f1e2';
  g.fillRect(0, 0, 210, 297);
  g.fillStyle = '#7a8a90';
  g.fillRect(20, 24, 90, 14);
  for (let i = 0; i < 15; i++) g.fillRect(20, 58 + i * 14, 110 + q() * 60, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.9 }));
}
/** A monitor without the keyboard it's modelled with, and what it said last. */
function screen(): THREE.Group {
  const m = deskMonitor();
  m.children[m.children.length - 1].removeFromParent();
  m.updateMatrixWorld(true);
  const hit = new THREE.Raycaster(V(0.03, 0.34, 2), V(0, 0, -1)).intersectObject(m, true)[0];
  const [c, g] = canvas(960, 560);
  g.fillStyle = '#5c0610';
  g.fillRect(0, 0, 960, 560);
  g.fillStyle = '#ffe9d8';
  g.textAlign = 'center';
  g.font = '190px "Impact"';
  g.fillText('CALL', 480, 255);
  g.fillText('ENDED', 480, 465);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(0.47, 0.27), new THREE.MeshBasicMaterial({ map: t }));
  p.position.set(0, 0.33, (hit?.point.z ?? 0.02) + 0.003);
  m.add(p);
  return m;
}
/** One thing off a desk, turning over in the air: `s` px to the metre, at (x, y). */
function flung(g: C2, o: THREE.Object3D, x: number, y: number, s: number, rot: [number, number, number], blur = 0, haze = 0): void {
  const box = new THREE.Box3().setFromObject(o), c = box.getCenter(V(0, 0, 0)), size = box.getSize(V(0, 0, 0)).length();
  const h = new THREE.Group(), i = new THREE.Group();
  o.position.sub(c);
  i.add(o);
  i.rotation.set(...rot);
  h.add(i);
  const n = Math.round(Math.min(1400, size * s * 1.25));
  const k = shoot([h], { w: n, h: n, at: V(0, 0, size * 3), to: V(0, 0, 0), fov: THREE.MathUtils.radToDeg(2 * Math.atan(0.625 / 3)), rig: { ...RIG, key: [0xffd0a0, 3.2, V(0.3, -0.4, 1)] }, reach: size, ink: { ...INK, brush: Math.max(3, n / 130), line: Math.max(1.3, n / 330), outline: Math.max(3, n / 110) } });
  if (haze) tint(k, [[0, `rgba(90,40,30,${haze})`], [1, `rgba(200,80,30,${haze})`]]);
  g.save();
  if (blur) g.filter = `blur(${blur}px)`;
  g.drawImage(k, x - n / 2, y - n / 2);
  g.restore();
}
/** Smoke dragged off something thrown, back the way it came. */
function streak(g: C2, x: number, y: number, x1: number, y1: number, w: number, seed: number): void {
  const q = rng(seed);
  g.save();
  g.filter = 'blur(7px)';
  for (let i = 0; i < 90; i++) {
    const t = i / 90, r = w * (0.25 + t), px = x + (x1 - x) * t + (q() - 0.5) * r, py = y + (y1 - y) * t + (q() - 0.5) * r - t * t * w;
    const k = g.createRadialGradient(px, py, 0, px, py, r);
    const a = 0.34 * (1 - t);
    k.addColorStop(0, t < 0.16 ? `rgba(255,160,60,${a * 1.5})` : `rgba(40,30,36,${a})`);
    k.addColorStop(1, 'rgba(40,30,36,0)');
    g.fillStyle = k;
    g.fillRect(px - r, py - r, r * 2, r * 2);
  }
  g.restore();
}
/** Smoke curling up off his cigar. */
function wisp(g: C2, x: number, y: number, h: number, seed: number): void {
  const q = rng(seed);
  g.save();
  g.globalCompositeOperation = 'screen';
  g.lineCap = 'round';
  for (let k = 0; k < 14; k++) {
    const p1 = q() * 6.28, amp = 0.05 + q() * 0.05, off = (q() - 0.5) * 0.12;
    let px = x, py = y;
    for (let i = 2; i <= 90; i += 2) {
      const t = i / 90, nx = x + h * (t * 0.22 + Math.sin(t * 7.5 + p1 * 0.25) * amp * t * 1.7 + off * t * t), ny = y - h * t;
      g.filter = `blur(${(2 + t * 16).toFixed(1)}px)`;
      g.strokeStyle = `rgba(236,236,226,${0.12 * Math.pow(1 - t, 1.2) * Math.min(1, t * 14)})`;
      g.lineWidth = 8 + t * 60;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(nx, ny);
      g.stroke();
      px = nx;
      py = ny;
    }
  }
  g.restore();
}

let who: Still | null = null;
export async function poster5(text = true): Promise<HTMLCanvasElement> {
  const [cv, g] = canvas(W, H);
  who ??= hero({ at: V(-0.2, 1.27, 0.2), aim: V(-0.03, 0.62, -0.78), up: V(0, 0.8, 0.6), elbow: V(-0.8, -1, 0) });

  // ---- the evening
  g.drawImage(sky(W, H, { c: [0x03202f, 0x0a5c6c, 0xff9a3c], hor: 0.24, sun: [0.52, 0.5], sunR: 0.02, sunC: [0xffc060, 0xff7a28], lit: 0xffa860, dark: 0x0c4250, cloud: 0.85, size: 2.1, seed: 33, glow: 0.2, over: 1 }), 0, 0);
  glow(g, 1500, 1750, 2000, 0xff7a20, 0.5);

  // ---- the building, and what's happened to it
  const BX = 1500;
  g.drawImage(plume(1330, 1500, -700, 330, 1000, -900, 4), 0, 0);
  const ts: Shot = { w: W, h: H, at: V(24, 2, 92), to: V(0, 50, 0), fov: 58, roll: 0.05, shift: [-0.1, 0.03], rig: { key: [0xffc890, 2.4, V(-0.8, 0.1, 1)], rimL: [0xff8030, 5, V(-1, 0, 0.2)], sky: [0x5aa0b0, 0x603020, 1.3], env: 0.5 }, focus: V(0, 45, 0), reach: 60, ink: { ...INK, brush: 4, line: 1.7, outline: 6 } };
  const tc = shoot([tower()], ts);
  g.drawImage(tint(tc, [[0, 'rgba(10,60,74,0.12)'], [0.5, 'rgba(255,110,40,0.16)'], [1, 'rgba(255,120,40,0.4)']]), 0, 0);
  const hole = spot(ts, V(-TW / 2, TH * 0.6, TD / 2));
  g.drawImage(blast(W, H, hole[0] - 300, hole[1] + 560, 690, 7.1, { lift: 0.05 }), 0, 0);
  g.drawImage(blast(W, H, hole[0] + 60, hole[1] + 40, 1010, 2.3, { lift: 0.14 }), 0, 0);
  g.drawImage(blast(W, H, hole[0] + 640, hole[1] + 560, 470, 11.4, { lift: 0.08 }), 0, 0);
  glow(g, hole[0], hole[1], 1500, 0xffa030, 0.6);
  void BX;

  // ---- in the air
  const vr: Rig = { key: [0xffc890, 3.4, V(0.5, -0.1, 1)], rimL: [0xff8a30, 8, V(-1, 0.2, -0.4)], rimR: [0xff9a40, 9, V(1, 0.1, -0.5)], sky: [0x6fb4c4, 0x7a3a1a, 1.2], env: 1 };
  const hs: Shot = { w: W, h: 1500, at: V(6.6, -3.2, -11.5), to: V(0, 1.7, 0.6), fov: 62, roll: 0.3, shift: [0.3, 0.12], rig: vr, reach: 8, ink: { ...INK, brush: 5, outline: 5, line: 1.7 } };
  const hc = shoot([chopper('#0d3a44', '#ffae2a')], hs);
  g.drawImage(hc, 0, 90);
  const lamp = spot(hs, V(0, 1.02, -2.6));
  glow(g, lamp[0], lamp[1] + 90, 190, 0xfff2cc, 0.95);

  palm(g, -120, 3500, 2500, 0.1, 5, '#061f2a', '#ff8a30');
  palm(g, 2850, 3500, 2350, -0.09, 6, '#061f2a', '#ff8a30');

  // Off the desks, out of the windows
  const from: [number, number] = [hole[0], hole[1]];
  const throwIt = (o: THREE.Object3D, x: number, y: number, s: number, r: [number, number, number], w: number, seed: number): void => {
    streak(g, x, y, x + (from[0] - x) * 0.42, y + (from[1] - y) * 0.42, w, seed);
    flung(g, o, x, y, s, r);
  };
  const seat = new THREE.MeshStandardMaterial({ color: 0x1f8f98, roughness: 0.7 });
  throwIt(officeChair(0.46, seat), 2290, 1290, 470, [0.35, 2.6, 0.55], 130, 4);
  throwIt(screen(), 330, 2060, 640, [0.25, 0.45, -0.35], 110, 6);
  throwIt(deskPhone(), 2390, 2130, 1000, [1.1, 0.5, 0.8], 80, 8);
  const pq = rng(12);
  const kept: [number, number, number][] = [[2290, 1290, 330], [300, 2080, 330], [2390, 2130, 300], [560, 650, 420]];
  const clear = (x: number, y: number): boolean => Math.hypot((x - 1280) / 900, (y - 1800) / 1120) > 1 && x > 150 && x < W - 150 && !(x > 930 && x < 2250 && y < 800) && kept.every(([a, b, r]) => Math.hypot(x - a, y - b) > r);
  for (let i = 0, n = 0; i < 400 && n < 24; i++) {
    const x = pq() * W, y = 420 + pq() * 2500, s = 320 + pq() * 520;
    if (!clear(x, y)) continue;
    flung(g, paper(i + 3), x, y, s, [pq() * 6, pq() * 6, pq() * 6], 0, 0.1 + pq() * 0.2);
    kept.push([x, y, s * 0.42]);
    n++;
  }

  // ---- him
  g.drawImage(mist(W, H, 0xff8a3a, { size: 3, seed: 3, amt: 0.3, low: 0.8, top: 0.5 }), 0, 0);
  const HX = 1290, HY = 1500, head = 600;
  const fr: Frame = { w: W, h: H, span: (0.26 / head) * H, x: HX / W - 0.5, y: 0.5 - HY / H, dist: 2.3, yaw: -20, pitch: -9, roll: 0.02, rig: RIG, ink: INK };
  const him = port(who, fr);
  fadeFoot(him, 3250, 3650);
  tint(him, [[0, 'rgba(255,150,60,0)'], [0.62, 'rgba(255,120,40,0.05)'], [0.76, 'rgba(120,40,20,0.35)'], [0.9, 'rgba(10,20,30,0.85)']]);
  g.drawImage(him, 0, 0);
  const [, shot] = shotOf(who, fr);
  const tip = spot(shot, who.tip!);
  glow(g, tip[0], tip[1], 90, 0xff5a10, 0.5);
  wisp(g, tip[0], tip[1] - 8, 760, 4);

  // ---- close to the lens
  flung(g, paper(71), 210, 2650, 2100, [0.9, 0.5, 0.5], 9);
  flung(g, paper(72), 2560, 2790, 1900, [-0.8, 0.6, -0.7], 11);
  g.fillStyle = grad(g, 0, 2750, 0, H, [[0, 'rgba(3,18,28,0)'], [0.35, 'rgba(3,18,28,0.82)'], [1, 'rgba(1,8,14,1)']]);
  g.fillRect(0, 2750, W, H - 2750);
  g.drawImage(mist(W, H, 0xe0561c, { size: 4.5, seed: 23, amt: 0.4, low: 0, top: 0.3 }), 0, 0);
  embers(g, W, H, 330, 5, [0xffc060, 0xff8a30, 0xffe8a0, 0xff6a20], { size: 6, from: 0.98, big: 0.05, clear: [[HX, HY, 420], [HX - 40, 2150, 300], [1250, 520, 260], [1600, 480, 260], [1900, 430, 260], ...[500, 900, 1300, 1700, 2100].flatMap((x): [number, number, number][] => [[x, 200, 230], [x, 3935, 230]])] });
  if (text) {
    title5(g);
    words(g);
  }
  return finish(cv, { bloom: 0.5, grain: 0.045, vig: 0.45, vigC: 0x010c14, ca: 0.0035, thresh: 0.78, contrast: 1.07, sat: 1.08 });
}

/** The same round letters as the crew poster, on fire. */
function title5(g: C2): void {
  const f = 'Bauhaus 93';
  const ws: Word[] = [
    { t: "ravi's", x: W / 2, y: 3236, s: 500, font: f, sx: 1.04 },
    { t: 'day off', x: W / 2, y: 3614, s: 590, font: f, sx: 1.05 }
  ];
  g.save();
  g.shadowColor = 'rgba(255,96,20,0.85)';
  g.shadowBlur = 190;
  lettering(g, ws, [[120, '#180806']], () => '#180806');
  g.restore();
  lettering(g, ws, [[120, '#180806'], [74, '#ffd27a'], [50, '#180806']], (w) => grad(g, 0, -w.s * 0.72, 0, w.s * 0.12, [[0, '#fffbe0'], [0.3, '#ffe07a'], [0.52, '#ff9a2c'], [0.53, '#c8200c'], [0.8, '#ff5a1c'], [1, '#ffd08a']]), (q, w) => {
    q.lineWidth = 7;
    q.strokeStyle = 'rgba(255,255,240,0.85)';
    q.strokeText(w.t, 0, 0);
  });
}
/** What's said at the top, and the small print. */
function words(g: C2): void {
  g.save();
  g.textAlign = 'center';
  const sp = (n: number): void => { (g as unknown as { letterSpacing: string }).letterSpacing = `${n}px`; };
  g.shadowColor = 'rgba(0,8,14,0.9)';
  g.shadowBlur = 30;
  g.fillStyle = '#fff4dc';
  g.font = '400 104px "Bahnschrift"';
  sp(20);
  g.fillText('YOUR CALL IS IMPORTANT TO HIM.', W / 2 + 10, 236, W - 300);
  g.shadowBlur = 0;
  // The block: tall thin capitals, the little words littler
  const line = (parts: [string, 0 | 1][], y: number, big: number): void => {
    const small = big * 0.52;
    const set = (k: 0 | 1): void => { g.font = `${k ? 600 : 400} ${k ? big : small}px "Bahnschrift"`; sp(k ? 3 : 2); };
    g.textAlign = 'left';
    const K = 0.5, gap = big * 0.52;
    let w = 0;
    for (const [t, k] of parts) { set(k); w += g.measureText(t).width + gap; }
    g.save();
    g.translate(W / 2 - (w - gap) * K / 2, y);
    g.scale(K, 1);
    g.fillStyle = 'rgba(255,232,204,0.82)';
    let x = 0;
    for (const [t, k] of parts) { set(k); g.fillText(t, x, 0); x += g.measureText(t).width + gap; }
    g.restore();
  };
  line([['RAVI-CALL SYSTEMS', 1], ['REGRETS TO ANNOUNCE', 0], ["RAVI'S DAY OFF", 1], ['STARRING', 0], ['RAVI', 1], ['WITH', 0], ['SANJAY', 1], ['MAHEER', 1], ['PRIYA', 1], ['THE GENERAL', 1], ['AND', 0], ['THE BOSS', 1], ['AS HIMSELF', 0]], 3884, 62);
  line([['ANNUAL LEAVE', 0], ['DENIED', 1], ['HOLD MUSIC', 0], ['CONTINUOUS', 1], ['CUSTOMER SATISFACTION', 0], ['PENDING', 1], ['THIS POSTER MAY BE RECORDED', 0], ['FOR TRAINING PURPOSES', 1]], 3950, 62);
  g.textAlign = 'center';
  g.fillStyle = '#ffb04a';
  g.font = '600 50px "Bahnschrift"';
  sp(22);
  g.fillText('COMING SOON', W / 2 + 11, 4018);
  g.restore();
}
Object.assign((window as unknown as { P: object }).P, { poster5 });
