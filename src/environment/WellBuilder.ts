import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit } from './WorkstationProps';

/**
 * WellBuilder — the Maut ka Kuan: a Well of Death at a mela by day, built
 * big enough to race cars round. A drum of vertical wooden planks seventeen
 * metres across the middle and fourteen high, its foot curving up off a
 * packed-dirt floor (the apron the riders get their speed up on before they
 * take the wall); round the top a wooden gallery packed with people leaning
 * over the rail, strings of bulbs slung across the open top, the banners,
 * and past them the fair — a lit Ferris wheel, the stalls' bulbs on poles,
 * the sky. Two gates at the foot of the wall, opposite each other (+Z
 * and −Z), each with its tunnel out
 * under the gallery: the way in, and the way out.
 *
 * The drivable surface is a profile swept round the axis: the floor, the
 * curve up off it, and the wall. A point on it is (θ round the axis, v the
 * distance along the profile from where the floor starts to curve up);
 * `prof(v)` gives its radius and height and their rates along v, and
 * `frame` the surface's axes there: t round (θ increasing), w up the
 * profile, n out of the surface (into the well), with t × n = w.
 */

export const R = 17;
export const RF = 2.5;
export const H = 14;
/** The length of the curve up off the floor. */
export const VF = (Math.PI * RF) / 2;
/** v at the rim, and as high as a car can get (the cable strung under the gallery). */
export const V_RIM = VF + (H - RF);
export const V_TOP = V_RIM - 2.3;
/** The floor's inner edge (the platform in the middle). */
export const V_MIN = -6;
/** The gate: half its width (radians) and how far up the profile it goes. */
export const GATE_HALF = 0.13;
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

/** Six metres square of the wall: vertical planks, the nail lines across them, the scuffs and the rubber of a thousand laps. */
function wallTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 1024);
  const n = 32;
  const pw = 1024 / n;
  for (let i = 0; i < n; i++) {
    const b = 120 + Math.random() * 50;
    g.fillStyle = `rgb(${b + 30},${b - 5},${b - 45})`;
    g.fillRect(i * pw, 0, pw, 1024);
    // The grain down it
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = `rgba(60,35,15,${0.08 + Math.random() * 0.12})`;
      g.lineWidth = 1 + Math.random() * 1.5;
      const x = i * pw + Math.random() * pw;
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + (Math.random() - 0.5) * 6, 340, x + (Math.random() - 0.5) * 6, 680, x + (Math.random() - 0.5) * 4, 1024);
      g.stroke();
    }
    // A knot or two
    for (let k = 0; k < 2; k++) {
      g.fillStyle = 'rgba(70,40,18,0.5)';
      g.beginPath();
      g.ellipse(i * pw + pw / 2 + (Math.random() - 0.5) * pw * 0.5, Math.random() * 1024, 3 + Math.random() * 3, 6 + Math.random() * 6, 0, 0, Math.PI * 2);
      g.fill();
    }
    // The gap to the next one
    g.fillStyle = 'rgba(25,14,6,0.85)';
    g.fillRect(i * pw + pw - 2, 0, 2, 1024);
  }
  // Nail lines across, every metre and a half
  for (let y = 64; y < 1024; y += 256) {
    g.fillStyle = 'rgba(40,24,10,0.55)';
    g.fillRect(0, y, 1024, 5);
    for (let i = 0; i < n; i++) {
      g.fillStyle = 'rgba(30,30,32,0.9)';
      g.fillRect(i * pw + 6, y - 2, 3, 3);
      g.fillRect(i * pw + pw - 10, y + 4, 3, 3);
    }
  }
  // The rubber: dark streaks round the wall where the wheels run
  for (let k = 0; k < 60; k++) {
    const y = Math.random() * 1024;
    g.strokeStyle = `rgba(15,12,10,${0.06 + Math.random() * 0.14})`;
    g.lineWidth = 2 + Math.random() * 9;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(300, y + (Math.random() - 0.5) * 30, 700, y + (Math.random() - 0.5) * 30, 1024, y);
    g.stroke();
  }
  return tex(c);
}

/** The floor: packed earth, wheel-scored round and round. */
function floorTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#6b5236';
  g.fillRect(0, 0, 512, 512);
  for (let k = 0; k < 4000; k++) {
    const b = 70 + Math.random() * 60;
    g.fillStyle = `rgba(${b + 30},${b + 10},${b - 15},0.35)`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let k = 0; k < 40; k++) {
    g.strokeStyle = `rgba(30,20,12,${0.08 + Math.random() * 0.15})`;
    g.lineWidth = 3 + Math.random() * 8;
    const y = Math.random() * 512;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y + (Math.random() - 0.5) * 20);
    g.stroke();
  }
  return tex(c);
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
  /** The crowd, the bulbs, the wheel: once a frame. */
  update(dt: number): void;
}

/** A sweep of the profile round the axis, θ0..θ1, v0..v1. */
function sweep(th0: number, th1: number, v0: number, v1: number, segT: number, segV: number, tile: number, mat: THREE.Material): THREE.Mesh {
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
    }
  }
  const row = segT + 1;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segT; i++) {
      const a = j * row + i;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat);
  return m;
}

export function buildWell(scene: THREE.Scene): Well {
  const group = new THREE.Group();
  scene.add(group);

  // ---- the day: a hot, hazy afternoon at the mela
  scene.background = new THREE.Color(0x9cc8ec);
  scene.fog = new THREE.Fog(0xd6e2e6, 90, 380);
  {
    // The sky: deep blue overhead, paling to dusty haze at the horizon
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(470, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(0x3f86d6) }, mid: { value: new THREE.Color(0x9cc8ec) }, low: { value: new THREE.Color(0xe4e6dc) } },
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
  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x8a6a48, 1.35));
  scene.add(new THREE.AmbientLight(0xfff0da, 0.3));
  // The sun, high and a little round to the west
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(-60, 120, 40);
  scene.add(sun);
  // (and some of it back off the sunlit side of the wall into the shaded side)
  const bounce = new THREE.DirectionalLight(0xffd9a8, 0.5);
  bounce.position.set(60, 20, -40);
  scene.add(bounce);

  // ---- the drum: planks; the gate's doors in it at the foot of the wall, +Z
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.85, side: THREE.DoubleSide });
  const TILE = (Math.PI * 2 * R) / 18;
  group.add(sweep(GATE_HALF, Math.PI - GATE_HALF, 0, GATE_V, 120, 12, TILE, wallMat));
  group.add(sweep(Math.PI + GATE_HALF, Math.PI * 2 - GATE_HALF, 0, GATE_V, 120, 12, TILE, wallMat));
  group.add(sweep(0, Math.PI * 2, GATE_V, V_RIM, 256, 24, TILE, wallMat));
  const doorTex = wallTexture();
  const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, color: 0x9a5a3a, roughness: 0.8, side: THREE.DoubleSide });
  // Iron straps across the doors
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5, metalness: 0.7 });
  const doors = GATES.map((a) => {
    const door = sweep(a - GATE_HALF, a + GATE_HALF, 0, GATE_V, 16, 12, 2, doorMat);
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
  band(V_TOP + 0.9, 0.35, 0xc8261c);
  band(V_TOP + 1.25, 0.25, 0xf2efe6);
  band(V_TOP + 1.5, 0.35, 0xc8261c);
  band(GATE_V + 0.05, 0.18, 0xf0c020);

  // ---- the floor, and the platform in the middle
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 1 });
  const ring = sweep(0, Math.PI * 2, -9.2, 0, 128, 6, 5, floorMat);
  group.add(ring);
  {
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(R + V_MIN - RF - 1.0, R + V_MIN - RF - 0.8, 0.45, 48), new THREE.MeshStandardMaterial({ color: 0x8f2a1e, roughness: 0.7 }));
    plat.position.y = 0.22;
    group.add(plat);
    const top = new THREE.Mesh(new THREE.CircleGeometry(R + V_MIN - RF - 1.0, 48), new THREE.MeshStandardMaterial({ color: 0x9c8460, roughness: 0.95 }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.451;
    group.add(top);
    // A pole in the middle with the marigolds wound round it and the flags off the top
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 9, 12), new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.6 }));
    pole.position.y = 4.95;
    group.add(pole);
    const mari = new THREE.MeshStandardMaterial({ color: 0xff9a10, roughness: 0.8, emissive: 0x301000 });
    for (let k = 0; k < 40; k++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), mari);
      const a = k * 0.9;
      b.position.set(Math.cos(a) * 0.24, 0.8 + k * 0.2, Math.sin(a) * 0.24);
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
      o.position.set(Math.sin(a) * (R + 3.6), H + 4.6, Math.cos(a) * (R + 3.6));
      o.rotation.y = a;
      group.add(o);
    }
    // Bunting: pennants from post to post, over the crowd's heads
    const cols = [0xc8261c, 0xf2c419, 0x1d5fb0, 0x2b7a3c, 0xffffff];
    const flags = new THREE.InstancedMesh(new THREE.ConeGeometry(0.2, 0.46, 3).scale(1, -1, 0.08), new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), 6 * 22);
    const c = new THREE.Color();
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 22; j++) {
        const u = (j + 0.5) / 22;
        const a = ((i + u) / 6) * Math.PI * 2;
        const rr = (R + 3.6) * (1 - 0.13 * Math.sin(u * Math.PI));
        m4.makeRotationY(a).setPosition(Math.sin(a) * rr, H + 3.6 - Math.sin(u * Math.PI) * 0.75, Math.cos(a) * rr);
        flags.setMatrixAt(i * 22 + j, m4);
        flags.setColorAt(i * 22 + j, c.setHex(cols[(i + j) % cols.length]));
      }
    }
    flags.frustumCulled = false;
    group.add(flags);
    // On the platform: the rail round its edge, the caller's crate with his microphone,
    // tyres, a jerry can, a drum and the tools; ropes staying the pole
    const pr = R + V_MIN - RF - 1.3;
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      k.cyl(0.028, 0.028, 0.72, steel, Math.sin(a) * pr, 0.81, Math.cos(a) * pr, 0, 0, 0, 8);
      k.add(new THREE.SphereGeometry(0.05, 8, 6), steel, Math.sin(a) * pr, 1.18, Math.cos(a) * pr);
    }
    for (const y of [0.82, 1.12]) k.add(new THREE.TorusGeometry(pr, 0.02, 6, 64), new THREE.MeshStandardMaterial({ color: 0xc8261c, roughness: 0.7 }), 0, y, 0, Math.PI / 2);
    const timber = new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.9 });
    k.box(0.7, 0.5, 0.7, timber, 1.7, 0.7, 0.6, 0, 0.3, 0);
    for (const y of [0.52, 0.7, 0.88]) k.box(0.72, 0.02, 0.72, wood, 1.7, y, 0.6, 0, 0.3, 0);
    k.cyl(0.014, 0.014, 1.5, black, 1.15, 1.2, 0.7, 0, 0, 0, 8);
    k.cyl(0.15, 0.17, 0.03, black, 1.15, 0.465, 0.7, 0, 0, 0, 16);
    k.cyl(0.028, 0.02, 0.16, black, 1.13, 1.96, 0.68, 0.9, 0, 0.3, 10);
    const rubber = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.95 });
    for (let i = 0; i < 3; i++) k.add(new THREE.TorusGeometry(0.27, 0.1, 10, 26), rubber, -1.6, 0.55 + i * 0.19, 0.9, Math.PI / 2);
    k.add(new THREE.TorusGeometry(0.27, 0.1, 10, 26), rubber, -1.05, 0.8, 1.25, -0.25, 0.7, 0);
    k.cyl(0.29, 0.29, 0.86, new THREE.MeshStandardMaterial({ color: 0x1d5fb0, roughness: 0.5, metalness: 0.3 }), -0.9, 0.88, -1.5, 0, 0, 0, 22);
    for (const y of [0.46, 0.75, 1.02, 1.31]) k.add(new THREE.TorusGeometry(0.292, 0.012, 6, 26), steel, -0.9, y, -1.5, Math.PI / 2);
    k.round(0.34, 0.42, 0.16, 0.03, new THREE.MeshStandardMaterial({ color: 0xa8201a, roughness: 0.5 }), 0.4, 0.66, -1.7, 0, 0.5, 0);
    k.box(0.2, 0.03, 0.03, steel, 0.4, 0.9, -1.7, 0, 0.5, 0);
    k.round(0.5, 0.2, 0.24, 0.02, new THREE.MeshStandardMaterial({ color: 0xc8261c, roughness: 0.45, metalness: 0.3 }), 1.4, 0.55, -1.1, 0, -0.4, 0);
    k.cyl(0.012, 0.012, 0.36, steel, 1.4, 0.69, -1.1, 0, -0.4, Math.PI / 2, 8);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const rope = new THREE.TubeGeometry(new THREE.LineCurve3(V(Math.sin(a) * 0.18, 7.6, Math.cos(a) * 0.18), V(Math.sin(a) * pr * 0.96, 0.5, Math.cos(a) * pr * 0.96)), 1, 0.018, 5);
      k.add(rope, timber);
      k.box(0.12, 0.08, 0.12, steel, Math.sin(a) * pr * 0.96, 0.49, Math.cos(a) * pr * 0.96, 0, a, 0);
    }
    k.cyl(0.42, 0.5, 0.16, steel, 0, 0.53, 0, 0, 0, 0, 20);
    for (let i = 0; i < 8; i++) k.cyl(0.03, 0.03, 0.06, black, Math.sin(i * 0.785) * 0.36, 0.63, Math.cos(i * 0.785) * 0.36, 0, 0, 0, 6);
    k.add(new THREE.SphereGeometry(0.26, 16, 12), new THREE.MeshStandardMaterial({ color: 0xd9a23a, roughness: 0.35, metalness: 0.6 }), 0, 9.6, 0);
    group.add(k.build());
    // Its frill of painted panels round the platform's side
    const pan = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.3, 0.03), new THREE.MeshStandardMaterial({ roughness: 0.7 }), 40);
    for (let i = 0; i < 40; i++) {
      const a = ((i + 0.5) / 40) * Math.PI * 2;
      const rr = R + V_MIN - RF - 0.87;
      m4.makeRotationY(a).setPosition(Math.sin(a) * rr, 0.22, Math.cos(a) * rr);
      pan.setMatrixAt(i, m4);
      pan.setColorAt(i, c.setHex(i % 2 ? 0xf2c419 : 0xf2efe6));
    }
    pan.frustumCulled = false;
    group.add(pan);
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

  // ---- the crowd: packed along the rail, two and three deep, cheering
  const N = 330;
  const shirts = [0xd12f2f, 0xf2c419, 0x2e86c1, 0xffffff, 0x27ae60, 0xe67e22, 0x8e44ad, 0xf8a5c2, 0x1abc9c, 0xc0392b, 0x34495e, 0xf5f0e1];
  const skins = [0x8d5524, 0xa86b3c, 0x6f4422, 0xc58c5c, 0x5a3a22];
  // (torso: shoulders into waist, and a neck; legs: two, apart, with shoes; arms: elbow and fist)
  const join = (...g: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(g.map((x) => (x.index ? x.toNonIndexed() : x)), false)!;
  const bodyG = join(
    new THREE.CylinderGeometry(0.2, 0.165, 0.56, 10).scale(1.12, 1, 0.7).translate(0, 1.0, 0),
    new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.2, 0.75, 0.72).translate(0, 1.27, 0)
  );
  const legG = join(
    ...[-1, 1].flatMap((s) => [
      new THREE.CylinderGeometry(0.092, 0.066, 0.74, 7).translate(s * 0.1, 0.4, 0),
      new THREE.BoxGeometry(0.1, 0.07, 0.25).translate(s * 0.1, 0.035, 0.04)
    ])
  );
  const headG = join(
    new THREE.SphereGeometry(0.118, 12, 9).scale(0.9, 1.14, 1).translate(0, 1.6, 0),
    new THREE.CylinderGeometry(0.05, 0.06, 0.14, 8).translate(0, 1.44, 0)
  );
  const armG = join(
    new THREE.CylinderGeometry(0.043, 0.055, 0.32, 7).translate(0, 0.15, 0),
    new THREE.CylinderGeometry(0.034, 0.042, 0.28, 7).translate(0, 0.42, 0.02),
    new THREE.SphereGeometry(0.05, 7, 5).translate(0, 0.59, 0.03)
  );
  const hairG = new THREE.SphereGeometry(0.126, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.92, 1.12, 1.02).rotateX(-0.42).translate(0, 1.615, -0.012);
  const body = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ roughness: 0.9 }), N);
  const legs = new THREE.InstancedMesh(legG, new THREE.MeshStandardMaterial({ color: 0x2b2d3a, roughness: 0.9 }), N);
  const heads = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ roughness: 0.8 }), N);
  const hair = new THREE.InstancedMesh(hairG, new THREE.MeshStandardMaterial({ roughness: 0.85 }), N);
  const hairs = [0x14100d, 0x1b1511, 0x2a1c12, 0x3a3a3c, 0x120e0c, 0xc8261c, 0xf2efe6];
  const arms = new THREE.InstancedMesh(armG, new THREE.MeshStandardMaterial({ roughness: 0.9 }), N * 2);
  const people: { a: number; r: number; ph: number; rate: number; hype: number; s: number }[] = [];
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const row = i % 3;
    const a = (i / N) * Math.PI * 2 + (Math.random() - 0.5) * 0.02;
    // (none stood in front of the gate's banners? they stand anywhere: it's a crowd)
    people.push({ a, r: R + 0.55 + row * 0.75 + Math.random() * 0.2, ph: Math.random() * 10, rate: 5 + Math.random() * 4, hype: Math.random(), s: 0.92 + Math.random() * 0.16 });
    col.setHex(shirts[i % shirts.length]);
    body.setColorAt(i, col);
    arms.setColorAt(i * 2, col);
    arms.setColorAt(i * 2 + 1, col);
    col.setHex(skins[(i * 7) % skins.length]);
    heads.setColorAt(i, col);
    hair.setColorAt(i, col.setHex(hairs[(i * 5) % hairs.length]));
  }
  for (const im of [body, legs, heads, hair, arms]) {
    im.frustumCulled = false;
    group.add(im);
  }

  // ---- bulbs: round the rail, and in strings across the open top from the gallery's posts
  const bulbCols = [0xff3b30, 0xffcc00, 0x34c759, 0x5ac8fa, 0xff2d92, 0xffffff, 0xff9500];
  const bulbs: THREE.Vector3[] = [];
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    bulbs.push(V(Math.sin(a) * (R + 0.15), H + 1.18, Math.cos(a) * (R + 0.15)));
  }
  // The strings: from tall posts on the gallery, across the top in a sag
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6, metalness: 0.4 });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 8, 8), postMat);
    pole.position.set(Math.sin(a) * (R + 3.6), H + 4, Math.cos(a) * (R + 3.6));
    group.add(pole);
  }
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2;
    const a1 = a0 + Math.PI * (k % 2 ? 0.66 : 1);
    const A = V(Math.sin(a0) * (R + 3.6), H + 7.8, Math.cos(a0) * (R + 3.6));
    const B = V(Math.sin(a1) * (R + 3.6), H + 7.8, Math.cos(a1) * (R + 3.6));
    const n = 44;
    for (let i = 1; i < n; i++) {
      const u = i / n;
      const p = A.clone().lerp(B, u);
      p.y -= Math.sin(u * Math.PI) * 4.2;
      bulbs.push(p);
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
    const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 32), new THREE.MeshStandardMaterial({ color: 0xa08a68, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    group.add(ground);
  }

  // ---- running it
  let t = 0;
  let gate = 0;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = V(1, 1, 1);
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const update = (dt: number): void => {
    t += dt;
    (wheel.getObjectByName('spin') as THREE.Object3D).rotation.z += dt * 0.08;
    people.forEach((p, i) => {
      // Up on their toes and down, arms going, harder when it's close
      const jump = Math.max(0, Math.sin(t * p.rate + p.ph)) * 0.12 * p.hype;
      const lean = 0.15 + 0.1 * Math.sin(t * 0.7 + p.ph);
      const x = Math.sin(p.a) * p.r;
      const z = Math.cos(p.a) * p.r;
      // Facing the middle, leaning in over the rail
      const yaw = p.a + Math.PI;
      e.set(-lean * (p.r < R + 1 ? 1 : 0.4), yaw, 0, 'YXZ');
      q.setFromEuler(e);
      sc.setScalar(p.s);
      pos.set(x, H + jump, z);
      m4.compose(pos, q, sc);
      body.setMatrixAt(i, m4);
      legs.setMatrixAt(i, m4);
      heads.setMatrixAt(i, m4);
      hair.setMatrixAt(i, m4);
      for (const s of [-1, 1]) {
        // (from straight up: waving high over their heads, or down at their sides and now and then a fist up)
        const up = p.hype > 0.35 ? 0.35 + Math.sin(t * p.rate * 1.3 + p.ph + s) * 0.3 : Math.PI - 0.25 - Math.max(0, Math.sin(t * 2 + p.ph)) * 1.5;
        e.set(-lean, yaw, -s * up, 'YXZ');
        q.setFromEuler(e);
        const sh = V(s * 0.26 * p.s, 1.32 * p.s, 0).applyQuaternion(q).add(pos);
        m4.compose(sh, q, one);
        arms.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m4);
      }
    });
    for (const im of [body, legs, heads, hair, arms]) im.instanceMatrix.needsUpdate = true;
    void one;
    // The bulbs chasing round
    const k = Math.floor(t * 6);
    for (let i = 0; i < 160; i++) bulbMesh.setColorAt(i, col.setHex(bulbCols[(i + k) % bulbCols.length]));
    if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
  };

  const setGate = (i: number, k: number): void => {
    gate = k;
    // Out, back into its tunnel, and away
    const door = doors[i];
    const a = GATES[i];
    door.visible = gate < 0.98;
    door.position.set(Math.sin(a) * gate * 2.5, -gate * 0.2, Math.cos(a) * gate * 2.5);
  };

  return { group, setGate, update };
}
