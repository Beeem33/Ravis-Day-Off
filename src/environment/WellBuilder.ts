import * as THREE from 'three';
import { Kit } from './WorkstationProps';
import { foldRig } from './mergeStatic';
import { WellCrowd } from './WellCrowd';
import { troupe, wellBike, type FleetMats } from './WellFleet';

/**
 * WellBuilder — the Maut ka Kuan: a Well of Death at a mela, late in the
 * afternoon, built big enough to race cars round. A drum forty metres across
 * and sixteen high of old red-brown planks, bolted up in panels, row on row,
 * the daylight coming through every gap between them; its foot curving up off
 * a packed-dirt floor (the apron the riders get their speed up on before they
 * take the wall). Round the top a gallery packed with people hanging over the
 * rail, tube lights in triangles on the boards behind them, and over it all a
 * patched canvas tent with a hole in the middle of it that the sun comes in
 * by. In the middle of the floor, inside a ring of painted tyres, the rest of
 * the troupe. Two gates at the foot of the wall, opposite each other (+Z
 * and −Z), each with its tunnel out under the gallery: the way in, and the
 * way out.
 *
 * The drivable surface is a profile swept round the axis: the floor, the
 * curve up off it, and the wall. A point on it is (θ round the axis, v the
 * distance along the profile from where the floor starts to curve up);
 * `prof(v)` gives its radius and height and their rates along v, and
 * `frame` the surface's axes there: t round (θ increasing), w up the
 * profile, n out of the surface (into the well), with t × n = w.
 */

export const R = 20;
export const RF = 2.5;
export const H = 16;
/** The length of the curve up off the floor. */
export const VF = (Math.PI * RF) / 2;
/** v at the rim, and as high as a car can get (the cable strung under the gallery). */
export const V_RIM = VF + (H - RF);
export const V_TOP = V_RIM - 2.3;
/** The floor's inner edge (the ring of tyres in the middle). */
export const V_MIN = -8;
/** The gate: half its width (radians) and how far up the profile it goes. */
export const GATE_HALF = 0.115;
/** The gates' angles round the drum: the boss's (+Z), and Ravi's, across from it. */
export const GATES = [0, Math.PI];
export const GATE_V = VF + 1.0;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The profile at v: radius, height, and dr/dv, dy/dv (a unit vector: v is arc length). */
export function prof(v: number): { r: number; y: number; dr: number; dy: number } {
  if (v < 0) return { r: R - RF + v, y: 0, dr: 1, dy: 0 };
  if (v < VF) {
    const a = v / RF;
    return { r: R - RF + RF * Math.sin(a), y: RF * (1 - Math.cos(a)), dr: Math.cos(a), dy: Math.sin(a) };
  }
  return { r: R, y: RF + (v - VF), dr: 0, dy: 1 };
}

export interface Frame {
  p: THREE.Vector3;
  t: THREE.Vector3;
  w: THREE.Vector3;
  n: THREE.Vector3;
  r: number;
  dr: number;
  dy: number;
}

export function makeFrame(): Frame {
  return { p: new THREE.Vector3(), t: new THREE.Vector3(), w: new THREE.Vector3(), n: new THREE.Vector3(), r: 0, dr: 0, dy: 0 };
}

/** The surface's axes at (θ, v). */
export function frame(theta: number, v: number, out: Frame): Frame {
  const pr = prof(v);
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  out.p.set(pr.r * s, pr.y, pr.r * c);
  out.t.set(c, 0, -s);
  out.w.set(pr.dr * s, pr.dy, pr.dr * c);
  out.n.crossVectors(out.w, out.t);
  out.r = pr.r;
  out.dr = pr.dr;
  out.dy = pr.dy;
  return out;
}

// ------------------------------------------------------------- textures

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** How much of the wall one sheet of planks covers: this many round the drum, and as many metres up. */
const SHEETS = 14;

/**
 * A sheet of the wall, nine metres square: five rows of short planks between
 * the battens they're bolted to, no two rows' joints in line, the wood gone
 * dark red-brown with age and rubber. With it, the same sheet's gaps, where
 * the daylight comes through (black but for those), and its relief.
 */
function wallTextures(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const S = 2048;
  const [c, g] = canvas(S, S);
  const [cg, gg] = canvas(S / 2, S / 2);
  const [cb, gb] = canvas(S / 2, S / 2);
  gg.fillStyle = '#000';
  gg.fillRect(0, 0, S / 2, S / 2);
  gb.fillStyle = '#808080';
  gb.fillRect(0, 0, S / 2, S / 2);
  gg.scale(0.5, 0.5);
  gb.scale(0.5, 0.5);
  const rows = 5;
  const rh = S / rows;
  const n = 48;
  const pw = S / n;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // (a panel is eight planks; now and then one's been replaced with newer wood)
    for (let i = 0; i < n; i++) {
      const panel = Math.floor((i + r * 3) / 8);
      const tone = 0.72 + (((panel * 37 + r * 53) % 10) / 10) * 0.5;
      const newer = Math.random() < 0.045;
      const b = (newer ? 1.45 : 0.82 + Math.random() * 0.36) * tone;
      const x0 = i * pw;
      g.fillStyle = `rgb(${Math.min(255, 140 * b)},${Math.min(255, 82 * b)},${Math.min(255, 58 * b)})`;
      g.fillRect(x0, y0, pw, rh);
      const lift = 118 + Math.random() * 34;
      gb.fillStyle = `rgb(${lift},${lift},${lift})`;
      gb.fillRect(x0 + 2, y0 + 3, pw - 4, rh - 6);
      // The grain, and the grey of the weather in it
      for (let k = 0; k < 11; k++) {
        const x = x0 + Math.random() * pw;
        const dark = Math.random() < 0.72;
        g.strokeStyle = dark ? `rgba(38,18,10,${0.1 + Math.random() * 0.2})` : `rgba(196,160,130,${0.05 + Math.random() * 0.12})`;
        g.lineWidth = 1 + Math.random() * 1.8;
        g.beginPath();
        g.moveTo(x, y0);
        g.bezierCurveTo(x + (Math.random() - 0.5) * 7, y0 + rh * 0.3, x + (Math.random() - 0.5) * 7, y0 + rh * 0.7, x + (Math.random() - 0.5) * 5, y0 + rh);
        g.stroke();
      }
      if (Math.random() < 0.5) {
        g.fillStyle = 'rgba(40,18,9,0.55)';
        g.beginPath();
        g.ellipse(x0 + pw * (0.3 + Math.random() * 0.4), y0 + Math.random() * rh, 3 + Math.random() * 4, 6 + Math.random() * 8, 0, 0, Math.PI * 2);
        g.fill();
      }
      // The gap to the next, and here and there the day through it
      g.fillStyle = 'rgba(14,6,3,0.92)';
      g.fillRect(x0 + pw - 3, y0, 3, rh);
      const slits = Math.random() < 0.17 ? 1 : 0;
      for (let k = 0; k < slits; k++) {
        const h = 50 + Math.random() * 270;
        const y = y0 + 14 + Math.random() * (rh - h - 28);
        const w = 3 + Math.random() * 5;
        const a = 0.5 + Math.random() * 0.5;
        // (tapering to nothing at each end)
        gg.fillStyle = `rgba(255,236,205,${a})`;
        gg.beginPath();
        gg.moveTo(x0 + pw - 1.5, y);
        gg.quadraticCurveTo(x0 + pw - 1.5 + w, y + h * 0.5, x0 + pw - 1.5, y + h);
        gg.quadraticCurveTo(x0 + pw - 1.5 - w, y + h * 0.5, x0 + pw - 1.5, y);
        gg.fill();
        // and its light catching the plank's edge
        const gr = g.createLinearGradient(x0 + pw - 16, 0, x0 + pw + 12, 0);
        gr.addColorStop(0, 'rgba(255,190,130,0)');
        gr.addColorStop(0.55, `rgba(255,200,140,${a * 0.35})`);
        gr.addColorStop(1, 'rgba(255,190,130,0)');
        g.fillStyle = gr;
        g.fillRect(x0 + pw - 16, y, 28, h);
      }
    }
    // The joint between the rows: dark, the batten's bolts either side of it
    g.fillStyle = 'rgba(30,14,8,0.42)';
    g.fillRect(0, y0 - 26, S, 52);
    g.fillStyle = 'rgba(10,4,2,0.95)';
    g.fillRect(0, y0 - 4, S, 9);
    gb.fillStyle = '#202020';
    gb.fillRect(0, y0 - 3, S, 6);
    for (let i = 0; i < n; i++) {
      for (const dy of [16, rh - 16]) {
        const x = i * pw + pw * 0.5 + (Math.random() - 0.5) * 6;
        g.fillStyle = 'rgba(20,14,12,0.95)';
        g.beginPath();
        g.arc(x, y0 + dy, 4.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(190,170,150,0.35)';
        g.fillRect(x - 2, y0 + dy - 3, 2, 2);
        gb.fillStyle = '#d8d8d8';
        gb.beginPath();
        gb.arc(x, y0 + dy, 4.2, 0, Math.PI * 2);
        gb.fill();
      }
    }
  }
  // The rubber: thin dark streaks round the wall where the wheels run, and long scrapes to bare wood
  // (each let run off one side and in at the other, so the sheets join)
  for (let k = 0; k < 110; k++) {
    const y = Math.random() * S;
    const bare = Math.random() < 0.12;
    g.strokeStyle = bare ? `rgba(214,170,130,${0.1 + Math.random() * 0.16})` : `rgba(10,7,6,${0.06 + Math.random() * 0.16})`;
    g.lineWidth = bare ? 1 + Math.random() * 3 : 3 + Math.random() * 14;
    const m1 = (Math.random() - 0.5) * 60;
    const m2 = (Math.random() - 0.5) * 60;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(S * 0.3, y + m1, S * 0.7, y + m2, S, y);
    g.stroke();
  }
  const map = tex(c);
  const glow = tex(cg);
  const bump = tex(cb);
  bump.colorSpace = THREE.NoColorSpace;
  map.anisotropy = 16;
  return { map, glow, bump };
}

/** The floor: packed red earth, damp in patches; where they race, wheel-scored round and round. */
function floorTexture(scored: boolean): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = canvas(S, S);
  g.fillStyle = '#7d5a40';
  g.fillRect(0, 0, S, S);
  // (everything that runs over an edge is drawn again coming in at the other)
  const wrap = (x: number, y: number, r: number, f: (x: number, y: number) => void): void => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (x + dx > -r && x + dx < S + r && y + dy > -r && y + dy < S + r) f(x + dx, y + dy);
  };
  for (let k = 0; k < 60; k++) {
    const r = 50 + Math.random() * 130;
    const dark = Math.random() < 0.55;
    wrap(Math.random() * S, Math.random() * S, r, (x, y) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const a = 0.16;
      gr.addColorStop(0, dark ? `rgba(58,36,24,${a})` : `rgba(176,136,100,${a})`);
      gr.addColorStop(1, dark ? 'rgba(58,36,24,0)' : 'rgba(176,136,100,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  for (let k = 0; k < 9000; k++) {
    const b = 50 + Math.random() * 100;
    g.fillStyle = `rgba(${b + 34},${b + 6},${b - 14},0.4)`;
    g.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let k = 0; k < (scored ? 70 : 0); k++) {
    g.strokeStyle = `rgba(34,20,13,${0.06 + Math.random() * 0.16})`;
    g.lineWidth = 3 + Math.random() * 12;
    const y = Math.random() * S;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(S * 0.3, y + (Math.random() - 0.5) * 50, S * 0.7, y + (Math.random() - 0.5) * 50, S, y);
    g.stroke();
  }
  return tex(c);
}

/** One gore of the tent: sun-bleached canvas, its seams, its patches, the dirt run down it. */
function tentTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  // (red, cream, blue, cream: every colour gone pale with the sun through it)
  ['#c9604a', '#ecd9b4', '#7f9db0', '#ecd9b4'].forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(i * 128, 0, 128, 512);
    g.fillStyle = 'rgba(70,40,24,0.45)';
    g.fillRect(i * 128, 0, 4, 512);
    g.fillStyle = 'rgba(255,244,220,0.35)';
    g.fillRect(i * 128 + 5, 0, 2, 512);
  });
  for (let k = 0; k < 12; k++) {
    const x = Math.random() * 460;
    const y = Math.random() * 460;
    g.fillStyle = ['rgba(120,84,60,0.35)', 'rgba(240,226,196,0.5)', 'rgba(90,110,90,0.35)'][k % 3];
    g.fillRect(x, y, 26 + Math.random() * 40, 22 + Math.random() * 34);
  }
  for (let k = 0; k < 60; k++) {
    const x = Math.random() * 512;
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, 'rgba(84,54,34,0)');
    gr.addColorStop(1, `rgba(84,54,34,${0.08 + Math.random() * 0.2})`);
    g.fillStyle = gr;
    g.fillRect(x, Math.random() * 250, 4 + Math.random() * 22, 512);
  }
  return tex(c);
}

/** The boards over the crowd's heads: tube lights on them in triangles, and what the tubes light of the paint behind. */
function tubeTextures(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const [c, g] = canvas(1024, 128);
  const [cg, gg] = canvas(1024, 128);
  g.fillStyle = '#4c2417';
  g.fillRect(0, 0, 1024, 128);
  gg.fillStyle = '#000';
  gg.fillRect(0, 0, 1024, 128);
  for (let i = 0; i < 8; i++) {
    const x = i * 128;
    g.fillStyle = ['#7d2a20', '#24506e', '#80601f', '#2c5a40'][i % 4];
    g.beginPath();
    g.moveTo(x + 6, 122);
    g.lineTo(x + 64, 8);
    g.lineTo(x + 122, 122);
    g.fill();
    const tint = ['255,250,236', '255,214,150', '214,240,255', '255,236,200'][(i * 3) % 4];
    for (const [w, a] of [[22, 0.1], [13, 0.2], [5, 1]] as const) {
      gg.strokeStyle = `rgba(${tint},${a})`;
      gg.lineWidth = w;
      gg.lineCap = 'round';
      for (const [x0, y0, x1, y1] of [[14, 112, 58, 22], [70, 22, 114, 112], [24, 116, 104, 116]]) {
        gg.beginPath();
        gg.moveTo(x + x0, y0);
        gg.lineTo(x + x1, y1);
        gg.stroke();
      }
    }
  }
  return { map: tex(c), glow: tex(cg) };
}

/** A banner: bright paint, big letters. */
function bannerTexture(lines: string[], bg: string, fg: string, border: string): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 256);
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = border;
  g.lineWidth = 16;
  g.strokeRect(10, 10, 1004, 236);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (lines.length === 1) {
    g.font = 'bold 132px Impact, "Arial Black", sans-serif';
    g.fillText(lines[0], 512, 134, 960);
  } else {
    g.font = 'bold 96px Impact, "Arial Black", sans-serif';
    g.fillText(lines[0], 512, 86, 960);
    g.font = 'bold 64px "Nirmala UI", Mangal, Impact, sans-serif';
    g.fillText(lines[1], 512, 190, 960);
  }
  return tex(c, false);
}

// ------------------------------------------------------------- the build

export interface Well {
  group: THREE.Group;
  /** The gate's doors, at the foot of the wall: opened (0..1). */
  setGate(i: number, k: number): void;
  /** The crowd, the bulbs, the wheel: once a frame. `near` is the angle round the drum they're all watching, `k` how loudly (0..1). */
  update(dt: number, near?: number, k?: number): void;
}

/** Where the sun is: low in the west, in through the hole in the top of the tent and across onto the wall. */
const SUN = new THREE.Vector3(-0.433, 0.643, -0.632).normalize();
/** The hole, and how high it is; where the canvas comes down to. */
const HOLE = 7.2;
const HOLE_Y = H + 9;
const EAVE = R + 4.8;
const EAVE_Y = H + 4.6;

/** How much of the sun a point gets, down through the hole. */
function sunAt(p: THREE.Vector3): number {
  const t = (HOLE_Y - p.y) / SUN.y;
  return 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x + SUN.x * t, p.z + SUN.z * t), HOLE - 1.1, HOLE + 0.5);
}

/** The light in there, on the wall and the floor: dim at the foot, brighter up by the daylight, and the sun where it falls. */
function shade(p: THREE.Vector3, out: THREE.Color): THREE.Color {
  const k = 0.66 + 0.4 * THREE.MathUtils.smoothstep(p.y, 0, H);
  const s = sunAt(p);
  return out.setRGB(k + 1.75 * s, k * 0.985 + 1.42 * s, k * 0.96 + 0.95 * s);
}

/** A sweep of the profile round the axis, θ0..θ1, v0..v1 (`lit`: with the light in there on it, as its colours). */
function sweep(th0: number, th1: number, v0: number, v1: number, segT: number, segV: number, tile: number, mat: THREE.Material, lit = false): THREE.Mesh {
  const col: number[] = [];
  const c = new THREE.Color();
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const f = makeFrame();
  for (let j = 0; j <= segV; j++) {
    const v = v0 + ((v1 - v0) * j) / segV;
    for (let i = 0; i <= segT; i++) {
      const th = th0 + ((th1 - th0) * i) / segT;
      frame(th, v, f);
      pos.push(f.p.x, f.p.y, f.p.z);
      nor.push(f.n.x, f.n.y, f.n.z);
      uv.push((th * R) / tile, v / tile);
      if (lit) col.push(...shade(f.p, c).toArray());
    }
  }
  const row = segT + 1;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segT; i++) {
      const a = j * row + i;
      // (wound to face into the well, the way its normals do)
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (lit) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat);
  return m;
}

export function buildWell(scene: THREE.Scene, mats: FleetMats): Well {
  const group = new THREE.Group();
  scene.add(group);

  // ---- the day: a hot, hazy afternoon at the mela
  // (and the dust they've raised in there, hanging in the light)
  scene.background = new THREE.Color(0xcfd8d6);
  scene.fog = new THREE.Fog(0xd0b694, 8, 170);
  {
    // The sky: deep blue overhead, paling to dusty haze at the horizon
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(470, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(0x7fb0dc) }, mid: { value: new THREE.Color(0xc6dbe6) }, low: { value: new THREE.Color(0xeee2cc) } },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'uniform vec3 top, mid, low; varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.75, h)) : mix(low, mid, smoothstep(-0.05, 0.12, h)); gl_FragColor = vec4(c, 1.0); }'
      })
    );
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    scene.add(sky);
    // A few soft clouds
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const cg = cv.getContext('2d')!;
    for (let k = 0; k < 14; k++) {
      const x = 22 + Math.random() * 84;
      const y = 50 + Math.random() * 30;
      const r = 14 + Math.random() * 18;
      const gr = cg.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      cg.fillStyle = gr;
      cg.fillRect(0, 0, 128, 128);
    }
    const ctex = new THREE.CanvasTexture(cv);
    ctex.colorSpace = THREE.SRGBColorSpace;
    const cmat = new THREE.MeshBasicMaterial({ map: ctex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 });
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + Math.random() * 0.4;
      const d = 300 + Math.random() * 80;
      const c = new THREE.Mesh(new THREE.PlaneGeometry(140 + Math.random() * 80, 60), cmat);
      c.position.set(Math.sin(a) * d, 80 + Math.random() * 70, Math.cos(a) * d);
      c.lookAt(0, c.position.y * 0.6, 0);
      c.renderOrder = -1;
      scene.add(c);
    }
  }
  // Under the canvas: what comes through it, warm, from all over; what comes back up off the earth; and a lean to it from the sun's side
  scene.add(new THREE.HemisphereLight(0xfff0dc, 0x9a6248, 2.5));
  const sun = new THREE.DirectionalLight(0xfff0d4, 1.5);
  sun.position.copy(SUN).multiplyScalar(100);
  scene.add(sun);
  // (and some of it back off the wall it falls on)
  const bounce = new THREE.DirectionalLight(0xffc890, 0.55);
  bounce.position.set(-40, 24, -60);
  scene.add(bounce);

  // ---- the drum: planks; the gate's doors in it at the foot of the wall, +Z
  const planks = wallTextures();
  const wallMat = new THREE.MeshStandardMaterial({ map: planks.map, bumpMap: planks.bump, bumpScale: 1.6, emissiveMap: planks.glow, emissive: 0xffe6c0, emissiveIntensity: 1.7, roughness: 0.78, side: THREE.DoubleSide, vertexColors: true });
  const TILE = (Math.PI * 2 * R) / SHEETS;
  group.add(sweep(GATE_HALF, Math.PI - GATE_HALF, 0, GATE_V, 120, 12, TILE, wallMat, true));
  group.add(sweep(Math.PI + GATE_HALF, Math.PI * 2 - GATE_HALF, 0, GATE_V, 120, 12, TILE, wallMat, true));
  group.add(sweep(0, Math.PI * 2, GATE_V, V_RIM, 256, 28, TILE, wallMat, true));
  const doorMat = new THREE.MeshStandardMaterial({ map: planks.map, color: 0xb8765a, roughness: 0.8, side: THREE.DoubleSide });
  // Iron straps across the doors
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5, metalness: 0.7 });
  const doors = GATES.map((a) => {
    const door = sweep(a - GATE_HALF, a + GATE_HALF, 0, GATE_V, 16, 12, TILE, doorMat);
    group.add(door);
    for (const v of [0.8, 2.4, GATE_V - 0.4]) {
      const s = sweep(a - GATE_HALF, a + GATE_HALF, v, v + 0.16, 12, 1, 2, iron);
      s.position.copy(frame(a, v, makeFrame()).n).multiplyScalar(0.02);
      door.add(s);
    }
    return door;
  });
  // Painted bands round the wall: red and white near the top (the line not to cross), yellow at the foot
  const band = (v: number, h: number, color: number): void => {
    const m = sweep(0, Math.PI * 2, v, v + h, 256, 1, 6, new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    group.add(m);
  };
  band(V_TOP + 0.9, 0.35, 0x9c2a1e);
  band(V_TOP + 1.25, 0.25, 0xd9cdb4);
  band(V_TOP + 1.5, 0.35, 0x9c2a1e);
  band(GATE_V + 0.05, 0.12, 0xb98a2c);

  // ---- the floor: packed earth, all the way in
  const FT = (Math.PI * 2 * R) / 22;
  const floorTex = floorTexture(true);
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 });
  const dirtMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1, vertexColors: true });
  /** Inside this is the troupe's: a ring of old tyres round it, sunk in the dirt, painted. */
  const MID = R - RF + V_MIN - 1.05;
  group.add(sweep(0, Math.PI * 2, MID - (R - RF) - 0.1, 0, 128, 14, FT, dirtMat, true));
  {
    const g = new THREE.RingGeometry(0.001, MID, 64, 10);
    g.rotateX(-Math.PI / 2);
    const P = g.attributes.position;
    const U = g.attributes.uv as THREE.BufferAttribute;
    const C = new Float32Array(P.count * 3);
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      U.setXY(i, p.x / FT, p.z / FT);
      shade(p, c).toArray(C, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: floorTexture(false), roughness: 1, vertexColors: true })));
    const n = Math.round((Math.PI * 2 * MID) / 0.68);
    const tyres = new THREE.InstancedMesh(new THREE.TorusGeometry(0.255, 0.092, 8, 20), new THREE.MeshStandardMaterial({ roughness: 0.85 }), n);
    const m = new THREE.Matrix4();
    const e = new THREE.Euler();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      m.makeRotationFromEuler(e.set((Math.random() - 0.5) * 0.16, a + (Math.random() - 0.5) * 0.12, 0, 'YXZ')).setPosition(Math.sin(a) * MID, 0.07 + Math.random() * 0.05, Math.cos(a) * MID);
      tyres.setMatrixAt(i, m);
      tyres.setColorAt(i, c.setHex(i % 2 ? 0xd9d0bc : 0xa8291d).multiplyScalar(0.8 + Math.random() * 0.25));
    }
    tyres.frustumCulled = false;
    group.add(tyres);
    // The rest of the troupe, waiting their turn, yelling at the ones on the wall
    group.add(
      new THREE.Mesh(
        troupe([
          { x: 1.3, z: 2.6, yaw: 0.4, shirt: 0xc23b2a, hair: 'SidePart', act: 'up' },
          { x: -2.4, z: 1.2, yaw: 2.2, shirt: 0xd8cfb8, hair: 'SidePart', act: 'fist' },
          { x: -3.3, z: -2.0, yaw: -1.9, shirt: 0x2f5d86, hair: null, act: 'arms' },
          { x: 2.9, z: -2.3, yaw: 3.4, shirt: 0xd9a032, hair: 'SidePart', act: 'wide' },
          { x: 0.2, z: -4.1, yaw: 0.2, shirt: 0x3d6b4a, hair: 'SidePart', act: 'arms' }
        ]),
        mats.people
      )
    );
    for (const [x, z, yaw, color] of [[3.9, 0.7, 0.9, 0x20242c], [-4.6, 0.3, -0.5, 0x8c1f1a]] as const) {
      const b = wellBike({ color, shirt: 0xffffff, hair: null, act: 'parked' }, mats).g;
      b.position.set(x, 0, z);
      // (over on its stand)
      b.rotation.set(0, yaw, 0.13);
      group.add(b);
    }
  }

  // ---- the gates' tunnels, out under the gallery (each built on +Z and turned round to its gate)
  const tunnelMat = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.9, side: THREE.BackSide });
  for (const a of GATES) {
    const tg = new THREE.Group();
    tg.rotation.y = a;
    group.add(tg);
    const len = 18;
    // (open at the drum end: its −Z face, the last of the box's six, not drawn — from in the tunnel the drum shows through)
    const tun = new THREE.Mesh(new THREE.BoxGeometry(GATE_HALF * R * 2 + 0.1, GATE_V - VF + RF + 0.6, len), [tunnelMat, tunnelMat, tunnelMat, tunnelMat, tunnelMat, new THREE.MeshBasicMaterial({ visible: false })]);
    tun.position.set(0, (GATE_V - VF + RF + 0.6) / 2 - 0.01, R - 0.6 + len / 2);
    tg.add(tun);
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd890 }));
      b.position.set(0, 3.3, R + 1 + k * 4);
      tg.add(b);
      if (k === 0) {
        const l = new THREE.PointLight(0xffc070, 6, 12, 1.5);
        l.position.copy(b.position).add(V(0, -0.3, 2));
        tg.add(l);
      }
    }
    // Its floor, in from where the drum's own floor stops
    const tf = new THREE.Mesh(new THREE.PlaneGeometry(GATE_HALF * R * 2 + 0.1, len + RF + 1), floorMat);
    tf.rotation.x = -Math.PI / 2;
    tf.position.set(0, 0.005, R - RF - 0.5 + (len + RF + 1) / 2);
    tg.add(tf);
  }

  // ---- the gallery round the top: the walkway, the rail, the outer wall, the roof posts
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a4428, roughness: 0.85 });
  {
    const walk = new THREE.Mesh(new THREE.RingGeometry(R, R + 4.2, 96, 1), wood);
    walk.rotation.x = -Math.PI / 2;
    walk.position.y = H;
    (walk.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    group.add(walk);
    // The outer wall: whole above the tunnels; below, the two of them come out through it
    const outerMat = new THREE.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 0.9, side: THREE.DoubleSide });
    const TUN_H = GATE_V - VF + RF + 0.6;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(R + 4.2, R + 4.2, H + 1.2 - TUN_H, 96, 1, true), outerMat);
    upper.position.y = TUN_H + (H + 1.2 - TUN_H) / 2;
    group.add(upper);
    const gap = 0.12;
    for (const a0 of GATES) {
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(R + 4.2, R + 4.2, TUN_H, 48, 1, true, a0 + gap, Math.PI - 2 * gap), outerMat);
      lower.position.y = TUN_H / 2;
      group.add(lower);
    }
    // The rail: a top rail and posts
    const rail = new THREE.Mesh(new THREE.TorusGeometry(R + 0.15, 0.06, 6, 128), new THREE.MeshStandardMaterial({ color: 0xd9a23a, roughness: 0.4, metalness: 0.5 }));
    rail.rotation.x = Math.PI / 2;
    rail.position.y = H + 1.05;
    group.add(rail);
    const postG = new THREE.CylinderGeometry(0.04, 0.04, 1.05, 6);
    const posts = new THREE.InstancedMesh(postG, rail.material as THREE.Material, 96);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      m4.makeTranslation(Math.sin(a) * (R + 0.15), H + 0.52, Math.cos(a) * (R + 0.15));
      posts.setMatrixAt(i, m4);
    }
    group.add(posts);
    // The cable under the gallery the cars mustn't go over
    const cable = new THREE.Mesh(new THREE.TorusGeometry(R - 0.12, 0.035, 5, 160), iron);
    cable.rotation.x = Math.PI / 2;
    cable.position.y = prof(V_TOP).y + 1.6;
    group.add(cable);
  }

  // ---- what holds it all up: the staging under the gallery's lip, bunting, speakers, a stand for whoever's calling it
  {
    const k = new Kit();
    const steel = new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.55, metalness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.75 });
    // Tie bolts round the wall's top, between the bands, a plate to each; and the clamps the cable runs through
    const plate = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.03), steel, 96);
    const nut = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 6).rotateX(Math.PI / 2), black, 96);
    const clamp = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.12, 0.2), steel, 48);
    const m4 = new THREE.Matrix4();
    const cy = prof(V_TOP).y + 1.6;
    for (let i = 0; i < 96; i++) {
      const a = ((i + 0.5) / 96) * Math.PI * 2;
      m4.makeRotationY(a).setPosition(Math.sin(a) * (R - 0.04), H - 0.42, Math.cos(a) * (R - 0.04));
      plate.setMatrixAt(i, m4);
      m4.setPosition(Math.sin(a) * (R - 0.08), H - 0.42, Math.cos(a) * (R - 0.08));
      nut.setMatrixAt(i, m4);
      if (i % 2) continue;
      m4.setPosition(Math.sin(a) * (R - 0.08), cy, Math.cos(a) * (R - 0.08));
      clamp.setMatrixAt(i / 2, m4);
    }
    for (const im of [plate, nut, clamp]) {
      im.frustumCulled = false;
      group.add(im);
    }
    // Horn speakers in pairs on the gallery's posts, turned down into the drum
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const g = new Kit();
      for (const s of [-1, 1]) {
        g.add(new THREE.CylinderGeometry(0.34, 0.07, 0.6, 18, 1, true).rotateX(-Math.PI / 2 - 0.5), new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }), s * 0.42, 0, -0.45, 0, s * 0.35, 0);
        g.cyl(0.1, 0.1, 0.24, black, s * 0.33, 0.17, -0.1, Math.PI / 2 - 0.5, 0, 0, 12);
      }
      g.box(0.9, 0.06, 0.06, steel, 0, 0.1, -0.05);
      const o = g.build();
      o.position.set(Math.sin(a) * (R + 3.0), H + 3.35, Math.cos(a) * (R + 3.0));
      o.rotation.y = a;
      group.add(o);
    }
    // Bunting: pennants on strings up under the canvas, from over the crowd in to the ring
    const cols = [0xb8362a, 0xd9b03a, 0x3d6a94, 0x4b7d54, 0xe6dcc4];
    const LINES = 12;
    const PER = 20;
    const flags = new THREE.InstancedMesh(new THREE.ConeGeometry(0.2, 0.46, 3).scale(1, -1, 0.08), new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), LINES * PER);
    const c = new THREE.Color();
    for (let i = 0; i < LINES; i++) {
      const a = ((i + 0.5) / LINES) * Math.PI * 2;
      for (let j = 0; j < PER; j++) {
        const u = (j + 0.5) / PER;
        const rr = THREE.MathUtils.lerp(EAVE - 0.6, HOLE, u);
        m4.makeRotationY(a + Math.PI / 2).setPosition(Math.sin(a) * rr, THREE.MathUtils.lerp(EAVE_Y - 0.2, HOLE_Y - 0.2, u) - Math.sin(u * Math.PI) * 2.0, Math.cos(a) * rr);
        flags.setMatrixAt(i * PER + j, m4);
        flags.setColorAt(i * PER + j, c.setHex(cols[(i + j) % cols.length]));
      }
    }
    flags.frustumCulled = false;
    group.add(flags);
    // In the middle, about their feet: the caller's crate with his microphone, tyres, a jerry can, a drum and the tools
    const timber = new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.9 });
    k.box(0.7, 0.5, 0.7, timber, 1.9, 0.25, 1.2, 0, 0.3, 0);
    for (const y of [0.07, 0.25, 0.43]) k.box(0.72, 0.02, 0.72, wood, 1.9, y, 1.2, 0, 0.3, 0);
    k.cyl(0.014, 0.014, 1.5, black, 1.05, 0.76, 2.2, 0, 0, 0, 8);
    k.cyl(0.15, 0.17, 0.03, black, 1.05, 0.015, 2.2, 0, 0, 0, 16);
    k.cyl(0.028, 0.02, 0.16, black, 1.07, 1.53, 2.24, -0.9, 0, 0.3, 10);
    const rubber = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.95 });
    for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.27, 0.1, 10, 26), rubber, -1.6 + (i % 2) * 0.04, 0.1 + i * 0.19, -0.6, Math.PI / 2);
    k.add(new THREE.TorusGeometry(0.27, 0.1, 10, 26), rubber, -1.05, 0.35, -0.25, -0.25, 0.7, 0);
    for (const [x, z, color] of [[-0.3, -1.2, 0x2a5a86], [0.45, -1.4, 0xa8372a]] as const) {
      k.cyl(0.29, 0.29, 0.86, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.3 }), x, 0.43, z, 0, 0, 0, 22);
      for (const y of [0.01, 0.3, 0.57, 0.86]) k.add(new THREE.TorusGeometry(0.292, 0.012, 6, 26), steel, x, y, z, Math.PI / 2);
    }
    k.round(0.34, 0.42, 0.16, 0.03, new THREE.MeshStandardMaterial({ color: 0xa8201a, roughness: 0.5 }), 3.4, 0.21, 1.6, 0, 0.5, 0);
    k.box(0.2, 0.03, 0.03, steel, 3.4, 0.45, 1.6, 0, 0.5, 0);
    k.round(0.5, 0.2, 0.24, 0.02, new THREE.MeshStandardMaterial({ color: 0xc8261c, roughness: 0.45, metalness: 0.3 }), -3.9, 0.1, 1.1, 0, -0.4, 0);
    k.cyl(0.012, 0.012, 0.36, steel, -3.9, 0.24, 1.1, 0, -0.4, Math.PI / 2, 8);
    group.add(k.build());
  }

  // ---- over it all: the tent, and the boards of lights under its edge
  const canvasMat = new THREE.MeshBasicMaterial({ map: tentTexture(), color: 0xfff0da, side: THREE.DoubleSide });
  {
    const GORES = 24;
    const seg = GORES * 4;
    const rows = 10;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const u = j / rows;
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const rr = THREE.MathUtils.lerp(EAVE, HOLE, u);
        // (hung from its ropes, sagging between them, and in from the edge)
        const belly = Math.sin(6 * a) ** 2 * Math.sin((0.15 + 0.75 * u) * Math.PI) * 0.55 + Math.sin(u * Math.PI) * 0.5;
        pos.push(Math.sin(a) * rr, THREE.MathUtils.lerp(EAVE_Y, HOLE_Y, u) - belly, Math.cos(a) * rr);
        uv.push((i / seg) * (GORES / 4), u);
        // The side the sun's on, bright with it
        const k = 0.74 + 0.4 * Math.max(0, (Math.sin(a) * SUN.x + Math.cos(a) * SUN.z) / 0.763) + 0.16 * u - 0.1 * Math.sin(6 * a) ** 2;
        col.push(k, k * 0.97, k * 0.92);
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * (seg + 1) + i;
        idx.push(a, a + 1, a + seg + 1, a + 1, a + seg + 2, a + seg + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    canvasMat.vertexColors = true;
    group.add(new THREE.Mesh(g, canvasMat));
    const rope = new THREE.MeshStandardMaterial({ color: 0x8c7452, roughness: 0.95 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(HOLE, 0.11, 8, 72), new THREE.MeshStandardMaterial({ color: 0x4c3a2c, roughness: 0.7 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = HOLE_Y;
    group.add(ring);
    const k = new Kit();
    const pole = new THREE.MeshStandardMaterial({ color: 0x5d4026, roughness: 0.9 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const out = V(Math.sin(a), 0, Math.cos(a));
      k.cyl(0.085, 0.11, EAVE_Y - H, pole, out.x * (R + 4.3), H + (EAVE_Y - H) / 2, out.z * (R + 4.3), 0, 0, 0, 10);
      const A = out.clone().multiplyScalar(EAVE).setY(EAVE_Y);
      const B = out.clone().multiplyScalar(HOLE).setY(HOLE_Y);
      const M = A.clone().lerp(B, 0.5).add(V(0, -0.56, 0));
      k.add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(A, M.multiplyScalar(2).sub(A.clone().add(B).multiplyScalar(0.5)), B), 10, 0.035, 5), rope);
    }
    // (two ropes across the hole, holding the ring open)
    for (const a of [0.3, 0.3 + Math.PI / 2]) k.add(new THREE.CylinderGeometry(0.025, 0.025, HOLE * 2, 5).rotateZ(Math.PI / 2), rope, 0, HOLE_Y, 0, 0, a, 0);
    group.add(k.build());
    // The skirt round its edge
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(EAVE, EAVE + 0.1, 0.7, 96, 1, true), new THREE.MeshBasicMaterial({ color: 0x8e3428, side: THREE.DoubleSide }));
    skirt.position.y = EAVE_Y - 0.34;
    group.add(skirt);
    const tubes = tubeTextures();
    tubes.map.repeat.set(9, 1);
    tubes.glow.repeat.set(9, 1);
    const boards = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 3.85, R + 3.85, 1.75, 96, 1, true),
      new THREE.MeshStandardMaterial({ map: tubes.map, emissiveMap: tubes.glow, emissive: 0xffffff, emissiveIntensity: 2.2, roughness: 0.8, side: THREE.DoubleSide })
    );
    boards.position.y = H + 3.1;
    group.add(boards);
  }

  // ---- banners on the rail, facing in
  const banners: [string[], string, string, string][] = [
    [['MAUT KA KUAN', 'मौत का कुआँ'], '#c8261c', '#ffe9a8', '#f2c419'],
    [['WELL OF DEATH'], '#151515', '#f2c419', '#c8261c'],
    [['RACE DAY', 'आज की रेस'], '#1d5fb0', '#ffffff', '#f2c419'],
    [['₹10 ENTRY'], '#f2c419', '#151515', '#151515'],
    [['DEATH WELL DAREDEVILS'], '#2b7a3c', '#fff3c4', '#f2c419'],
    [['MCCARLS', 'NOW IN NAGPUR'], '#d21f1f', '#ffd300', '#ffd300']
  ];
  banners.forEach(([lines, bg, fg, border], i) => {
    const a = (i / banners.length) * Math.PI * 2 + 0.5;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), new THREE.MeshStandardMaterial({ map: bannerTexture(lines, bg, fg, border), roughness: 0.8, emissive: 0xffffff, emissiveIntensity: 0.04, emissiveMap: null }));
    b.position.set(Math.sin(a) * (R + 0.05), H + 0.25, Math.cos(a) * (R + 0.05));
    b.lookAt(0, H + 0.25, 0);
    group.add(b);
  });

  // ---- the crowd: packed along the rail, three deep, hanging over it
  const crowd = new WellCrowd(R, H, 620);
  group.add(crowd.mesh);

  // ---- bulbs: round the rail, and up the tent's ropes
  const bulbCols = [0xff5a3c, 0xffc850, 0x7fd48a, 0x9fd8f4, 0xff7aa8, 0xfff2d8, 0xffa040];
  const bulbs: THREE.Vector3[] = [];
  const col = new THREE.Color();
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    bulbs.push(V(Math.sin(a) * (R + 0.15), H + 1.18, Math.cos(a) * (R + 0.15)));
  }
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6, metalness: 0.4 });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    for (let i = 1; i < 26; i++) {
      const u = i / 26;
      const rr = THREE.MathUtils.lerp(EAVE, HOLE, u);
      bulbs.push(V(Math.sin(a) * rr, THREE.MathUtils.lerp(EAVE_Y, HOLE_Y, u) - Math.sin(u * Math.PI) * 0.56 - 0.12, Math.cos(a) * rr));
    }
  }
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 6, 5), new THREE.MeshBasicMaterial({ fog: false }), bulbs.length);
  bulbs.forEach((p, i) => {
    bulbMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
    bulbMesh.setColorAt(i, col.setHex(bulbCols[i % bulbCols.length]));
  });
  bulbMesh.frustumCulled = false;
  group.add(bulbMesh);

  // ---- out past the top: the fair — a Ferris wheel, and bulbs on poles round the ground
  const wheel = new THREE.Group();
  {
    const WR = 24;
    wheel.position.set(-70, WR + 6, -62);
    wheel.rotation.y = 0.7;
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.5, metalness: 0.6 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(WR, 0.25, 6, 64), steel);
    wheel.add(rim);
    const spinning = new THREE.Group();
    spinning.name = 'spin';
    wheel.add(spinning);
    spinning.add(rim);
    const wb: THREE.Vector3[] = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, WR, 5), steel);
      sp.position.set(Math.cos(a) * WR * 0.5, Math.sin(a) * WR * 0.5, 0);
      sp.rotation.z = a - Math.PI / 2;
      spinning.add(sp);
      for (let j = 1; j <= 6; j++) wb.push(V(Math.cos(a) * (WR * j) / 6, Math.sin(a) * (WR * j) / 6, 0.3));
    }
    for (let k = 0; k < 96; k++) {
      const a = (k / 96) * Math.PI * 2;
      wb.push(V(Math.cos(a) * WR, Math.sin(a) * WR, 0.3));
    }
    const wbm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 6, 5), new THREE.MeshBasicMaterial({ fog: false }), wb.length);
    wb.forEach((p, i) => {
      wbm.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
      wbm.setColorAt(i, col.setHex(bulbCols[(i * 3) % bulbCols.length]));
    });
    spinning.add(wbm);
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, WR + 8, 6), steel);
      leg.position.set(s * 6, -(WR + 6) / 2 + 1, 0);
      leg.rotation.z = s * 0.24;
      wheel.add(leg);
    }
    group.add(wheel);
  }
  {
    const pb: THREE.Vector3[] = [];
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * Math.PI * 2 + 0.2;
      const d = 34 + (k % 3) * 9;
      const top = V(Math.sin(a) * d, 13 + (k % 4) * 2.5, Math.cos(a) * d);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, top.y, 6), postMat);
      pole.position.set(top.x, top.y / 2, top.z);
      group.add(pole);
      for (let j = 0; j < 14; j++) {
        const b = (j / 14) * Math.PI * 2;
        pb.push(top.clone().add(V(Math.cos(b) * 1.4, -Math.abs(Math.sin(b * 0.5)) * 2.5 - 0.3, Math.sin(b) * 1.4)));
      }
    }
    const pbm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 6, 5), new THREE.MeshBasicMaterial({ fog: false }), pb.length);
    pb.forEach((p, i) => {
      pbm.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
      pbm.setColorAt(i, col.setHex(bulbCols[(i * 5) % bulbCols.length]));
    });
    pbm.frustumCulled = false;
    group.add(pbm);
    // The ground out there
    const ground = new THREE.Mesh(new THREE.RingGeometry(R + 4, 400, 64, 1), new THREE.MeshStandardMaterial({ color: 0xa08a68, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    group.add(ground);
  }

  // ---- everything that never moves, a mesh to a material
  const spin = wheel.getObjectByName('spin') as THREE.Object3D;
  foldRig([group, spin, ...doors]);

  // ---- the sun, in through the hole: a shaft of it across to the wall, and the dust going round in it
  const uT = { value: 0 };
  {
    const L = (HOLE_Y - 1) / SUN.y;
    const g = new THREE.CylinderGeometry(HOLE - 0.4, HOLE - 0.4, 1, 48, 1, true);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const down = P.getY(i) < 0 ? L : 0;
      P.setXYZ(i, P.getX(i) - SUN.x * down, HOLE_Y - SUN.y * down, P.getZ(i) - SUN.z * down);
    }
    const shaft = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uS: { value: SUN.clone() } },
        vertexShader: 'varying vec3 vP; varying vec3 vC; varying float vD; void main(){ vP = position; vD = uv.y; vC = vec3(position.x, 0.0, position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uS; varying vec3 vP; varying vec3 vC; varying float vD;
          void main(){
            // (out from the shaft's own axis there; edge on, there's nothing of it)
            float t = (${HOLE_Y.toFixed(1)} - vP.y) / uS.y;
            vec3 n = normalize(vec3(vP.x + uS.x * t, 0.0, vP.z + uS.z * t));
            n = normalize(n - uS * dot(n, uS));
            vec3 v = cameraPosition - vP; float d = length(v); v /= d;
            v = normalize(v - uS * dot(v, uS));
            float e = abs(dot(n, v));
            gl_FragColor = vec4(vec3(1.0, 0.82, 0.56) * 0.13 * e * e * smoothstep(0.0, 0.35, vD) * smoothstep(1.0, 8.0, d), 1.0);
          }`
      })
    );
    shaft.frustumCulled = false;
    shaft.renderOrder = 4;
    group.add(shaft);
    const n = 900;
    const at = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.29;
      const r = Math.sqrt(Math.random()) * (R - 1);
      at.set([Math.sin(a) * r, 0.5 + Math.random() * (H + 4), Math.cos(a) * r, Math.random() * 6.29], i * 4);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    dg.setAttribute('aAt', new THREE.BufferAttribute(at, 4));
    const motes = new THREE.Points(
      dg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uT, uS: { value: SUN.clone() } },
        vertexShader: `uniform float uT; uniform vec3 uS; attribute vec4 aAt; varying float vA;
          void main(){
            // (drawn round after the cars, slowly)
            float a = uT * 0.09 + 0.4 * sin(uT * 0.11 + aAt.w);
            vec3 p = vec3(aAt.x * cos(a) + aAt.z * sin(a), aAt.y + 0.5 * sin(uT * 0.3 + aAt.w * 3.0), aAt.z * cos(a) - aAt.x * sin(a));
            float t = (${HOLE_Y.toFixed(1)} - p.y) / uS.y;
            float sun = 1.0 - smoothstep(${(HOLE - 1).toFixed(1)}, ${(HOLE + 0.4).toFixed(1)}, length(p.xz + uS.xz * t));
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vA = (0.1 + 0.7 * sun) * smoothstep(0.4, 2.0, -mv.z);
            gl_PointSize = clamp(26.0 / max(0.5, -mv.z), 1.0, 5.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: 'varying float vA; void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard; gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * vA * (1.0 - d) * 0.6, 1.0); }'
      })
    );
    motes.frustumCulled = false;
    motes.renderOrder = 5;
    group.add(motes);
  }

  // ---- running it
  let t = 0;
  let chase = -1;
  const update = (dt: number, near = 0, k = 0): void => {
    t += dt;
    uT.value = t;
    spin.rotation.z += dt * 0.08;
    crowd.update(t, near, k);
    // The bulbs chasing round
    const step = Math.floor(t * 6);
    if (step === chase) return;
    chase = step;
    for (let i = 0; i < 160; i++) bulbMesh.setColorAt(i, col.setHex(bulbCols[(i + step) % bulbCols.length]));
    if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
  };

  const setGate = (i: number, k: number): void => {
    // Out, back into its tunnel, and away
    const door = doors[i];
    const a = GATES[i];
    door.visible = k < 0.98;
    door.position.set(Math.sin(a) * k * 2.5, -k * 0.2, Math.cos(a) * k * 2.5);
  };

  return { group, setGate, update };
}
