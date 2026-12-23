import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Level19Cabin — the fittings of the airliner Ravi comes in through the
 * windscreen of: its seats (cloth, the plastic of their backs with the tray
 * and the pocket, the armrests, the legs on their rails), the overhead bins
 * and what's under them, the window surrounds and their blinds, the carpet,
 * the galleys and the flight deck. Everything that repeats is one merged,
 * vertex-coloured geometry, drawn instanced.
 *
 * All of it in metres; a seat's origin is on the floor under the middle of
 * its cushion, facing −Z.
 */

export type Piece = THREE.BufferGeometry;

/** A geometry in one colour, turned and put in its place, ready to merge. */
export function piece(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Piece {
  const o = g.index ? g.toNonIndexed() : g;
  o.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  const n = o.getAttribute('position').count;
  const c = new THREE.Color(color);
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  o.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) o.deleteAttribute(k);
  return o;
}
export const merge = (p: Piece[]): Piece => mergeGeometries(p)!;

const rbox = (w: number, h: number, d: number, r: number, seg = 2): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const cyl = (r: number, h: number, seg = 10, r2 = r): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r2, h, seg);

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Painted plastic, metal and the rest: the colours are in the vertices. */
export const hardMat = (roughness = 0.55, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });

/** Seat cloth: a tight weave with a fleck in it. */
export function clothTexture(): THREE.Texture {
  const t = canvas(128, 128, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 2) {
      for (let x = 0; x < 128; x += 2) {
        const v = 205 + ((x + y) % 4 ? 18 : 0) + Math.random() * 30;
        g.fillStyle = Math.random() < 0.035 ? '#ffd9a8' : `rgb(${v},${v},${v})`;
        g.fillRect(x, y, 2, 2);
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

/** The carpet: cut pile, a broken stripe across it; `aisle` the runner down the middle. */
export function carpetTexture(aisle: boolean): THREE.Texture {
  const t = canvas(256, 256, (g) => {
    g.fillStyle = aisle ? '#3d4d73' : '#2b3854';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 15000; i++) {
      const l = Math.random();
      g.fillStyle = l < 0.5 ? `rgba(12,18,34,${0.1 + l * 0.35})` : `rgba(150,170,210,${(l - 0.5) * 0.3})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 2.5);
    }
    if (aisle) {
      // The airline's pattern: small offset lozenges
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          g.save();
          g.translate(32 + c * 64 + (r % 2) * 32, 32 + r * 64);
          g.rotate(Math.PI / 4);
          g.fillStyle = 'rgba(196,170,110,0.5)';
          g.fillRect(-5, -5, 10, 10);
          g.fillStyle = 'rgba(35,46,76,0.8)';
          g.fillRect(-2.5, -2.5, 5, 5);
          g.restore();
        }
      }
      // Worn paler down the middle, where everybody walks
      const w = g.createLinearGradient(0, 0, 256, 0);
      w.addColorStop(0, 'rgba(190,195,205,0)');
      w.addColorStop(0.5, 'rgba(190,195,205,0.1)');
      w.addColorStop(1, 'rgba(190,195,205,0)');
      g.fillStyle = w;
      g.fillRect(0, 0, 256, 256);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- the seats

/** How far his back leans off upright. */
const RECLINE = 0.1;
const SHELL = 0xb9b7b1;
const DARK = 0x24272d;
const METAL = 0x8f959c;

/** The cloth of one seat: cushion and its piping, the back with its side bolsters, the headrest and its wings. */
export function seatCloth(): Piece {
  const blue = 0x3a4c78;
  const deep = 0x263453;
  const p: Piece[] = [
    piece(rbox(0.425, 0.115, 0.47, 0.045), blue, 0, 0.425, -0.02),
    // (the front of the cushion rolls over)
    piece(rbox(0.42, 0.1, 0.09, 0.045), blue, 0, 0.405, -0.235),
    piece(box(0.4, 0.004, 0.006), deep, 0, 0.4835, -0.1),
    piece(box(0.4, 0.004, 0.006), deep, 0, 0.4835, 0.02)
  ];
  const back = (g: THREE.BufferGeometry, c: number, x: number, y: number, z: number, ry = 0): void => {
    // (placed up the back's own slope: y up it from the seat's hinge, z off its face)
    const o = piece(g, c, x, y, z, 0, ry);
    o.applyMatrix4(new THREE.Matrix4().makeRotationX(RECLINE));
    o.translate(0, 0.46, 0.185);
    p.push(o);
  };
  back(rbox(0.42, 0.6, 0.085, 0.04), blue, 0, 0.3, 0);
  for (const s of [-1, 1]) back(rbox(0.07, 0.5, 0.09, 0.034), blue, s * 0.17, 0.31, -0.022);
  for (const y of [0.16, 0.3, 0.44]) back(box(0.27, 0.005, 0.004), deep, 0, y, -0.0425);
  back(rbox(0.36, 0.19, 0.075, 0.035), blue, 0, 0.685, -0.012);
  for (const s of [-1, 1]) back(rbox(0.075, 0.17, 0.07, 0.03), blue, s * 0.165, 0.685, -0.035, s * 0.5);
  return merge(p);
}

/** Everything hard on one seat: the shell behind the cloth, the tray and its latch, the pocket and what's in it, the cloth over the headrest. */
export function seatHard(): Piece {
  const p: Piece[] = [piece(rbox(0.4, 0.05, 0.42, 0.02, 1), DARK, 0, 0.355, 0)];
  const back = (g: THREE.BufferGeometry, c: number, x: number, y: number, z: number, rz = 0): void => {
    const o = piece(g, c, x, y, z, 0, 0, rz);
    o.applyMatrix4(new THREE.Matrix4().makeRotationX(RECLINE));
    o.translate(0, 0.46, 0.185);
    p.push(o);
  };
  back(rbox(0.415, 0.7, 0.03, 0.014, 1), SHELL, 0, 0.36, 0.048);
  // The headrest's white cloth, over the top and down its front
  back(rbox(0.27, 0.15, 0.012, 0.005, 1), 0xf1f0ea, 0, 0.705, -0.052);
  back(rbox(0.27, 0.014, 0.085, 0.006, 1), 0xf1f0ea, 0, 0.785, -0.012);
  back(box(0.27, 0.007, 0.0135), 0x2f63a8, 0, 0.645, -0.052);
  // The screen's surround, the tray shut up under its catch
  back(rbox(0.27, 0.165, 0.018, 0.008, 1), DARK, 0, 0.6, 0.066);
  back(rbox(0.36, 0.22, 0.02, 0.009, 1), 0xd3d1ca, 0, 0.375, 0.07);
  back(box(0.33, 0.004, 0.003), 0x9a9892, 0, 0.28, 0.081);
  back(rbox(0.055, 0.022, 0.016, 0.007, 1), 0x55585e, 0, 0.497, 0.074);
  // The pocket: netting, with the safety card and a magazine stuck in it
  back(rbox(0.33, 0.17, 0.03, 0.012, 1), 0x2a2f3a, 0, 0.13, 0.076);
  back(box(0.14, 0.12, 0.004), 0xe9e4d6, -0.06, 0.2, 0.084, 0.05);
  back(box(0.13, 0.03, 0.005), 0xc8372d, -0.062, 0.245, 0.0845, 0.05);
  back(box(0.1, 0.1, 0.004), 0xf2f4f5, 0.085, 0.19, 0.083, -0.08);
  back(box(0.1, 0.02, 0.005), 0x2a77c0, 0.087, 0.23, 0.0835, -0.08);
  return merge(p);
}

/** Where a seat's screen is on it, and how it's turned (its face to +Z, to whoever's behind). */
export function seatScreenMatrix(): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeTranslation(0, 0.46, 0.185)
    .multiply(new THREE.Matrix4().makeRotationX(RECLINE))
    .multiply(new THREE.Matrix4().makeTranslation(0, 0.6, 0.0762));
}

/** What the screens are showing: the map, the plane on it, how high it is (no longer). */
export function screenTexture(): THREE.Texture {
  return canvas(256, 160, (g) => {
    const s = g.createLinearGradient(0, 0, 0, 160);
    s.addColorStop(0, '#0c2f55');
    s.addColorStop(1, '#14507c');
    g.fillStyle = s;
    g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#4f8a55';
    for (const [x, y, r] of [[38, 60, 26], [70, 82, 18], [205, 48, 30], [232, 74, 20], [176, 118, 11]]) {
      g.beginPath();
      g.ellipse(x, y, r, r * 0.62, 0.4, 0, 7);
      g.fill();
    }
    g.strokeStyle = '#ffd34a';
    g.lineWidth = 2.5;
    g.setLineDash([6, 4]);
    g.beginPath();
    g.moveTo(60, 74);
    g.quadraticCurveTo(128, 20, 206, 56);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(150, 36);
    g.lineTo(134, 28);
    g.lineTo(138, 37);
    g.lineTo(134, 46);
    g.fill();
    g.fillStyle = 'rgba(4,14,28,0.75)';
    g.fillRect(0, 130, 256, 30);
    g.fillStyle = '#dfefff';
    g.font = '600 13px sans-serif';
    g.fillText('ALTITUDE  11,200 ft', 10, 150);
    g.fillText('0:47 LEFT', 178, 150);
  });
}

/**
 * What three seats stand in: the armrests between them, the two beams, two
 * pairs of legs splayed onto the floor's rails. Origin at the middle seat.
 */
export function rowFrame(seatGap: number): Piece {
  const p: Piece[] = [];
  for (const k of [-1.5, -0.5, 0.5, 1.5]) {
    const x = k * seatGap;
    p.push(piece(rbox(0.046, 0.036, 0.36, 0.016, 1), 0x2e3440, x, 0.652, -0.03));
    p.push(piece(rbox(0.03, 0.24, 0.07, 0.012, 1), METAL, x, 0.54, 0.12));
    p.push(piece(cyl(0.007, 0.006, 8), 0xc9ccd0, x, 0.672, -0.17));
  }
  for (const z of [-0.13, 0.13]) p.push(piece(cyl(0.02, seatGap * 3, 8), METAL, 0, 0.315, z, 0, 0, Math.PI / 2));
  for (const x of [-0.42, 0.42]) {
    const leg = (z0: number, z1: number): void => {
      const h = 0.3;
      const len = Math.hypot(h, z1 - z0);
      p.push(piece(rbox(0.036, len, 0.022, 0.009, 1), METAL, x, h / 2 + 0.015, (z0 + z1) / 2, Math.atan2(z0 - z1, h)));
    };
    leg(-0.13, -0.19);
    leg(0.13, 0.22);
    p.push(piece(box(0.018, 0.014, 0.4), METAL, x, 0.13, 0.01, 0.12));
    p.push(piece(rbox(0.05, 0.022, 0.5, 0.008, 1), 0x4c5158, x, 0.011, 0.015));
  }
  return merge(p);
}

/** A lap belt drawn tight across somebody, its buckle in the middle. */
export function lapBelt(): Piece {
  const pts = [
    [-0.205, 0.5, 0.08],
    [-0.19, 0.58, -0.03],
    [-0.1, 0.615, -0.115],
    [0, 0.62, -0.13],
    [0.1, 0.615, -0.115],
    [0.19, 0.58, -0.03],
    [0.205, 0.5, 0.08]
  ].map((a) => new THREE.Vector3(...(a as [number, number, number])));
  const curve = new THREE.CatmullRomCurve3(pts);
  const N = 22;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const c = curve.getPoint(i / N);
    pos.push(c.x, c.y + 0.02, c.z + 0.008, c.x, c.y - 0.024, c.z - 0.006);
    uv.push(i / N, 1, i / N, 0);
    if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return merge([piece(g, 0x23262c), piece(rbox(0.062, 0.05, 0.016, 0.006, 1), 0xc4c8cc, 0, 0.618, -0.137, 0.25), piece(rbox(0.045, 0.03, 0.01, 0.004, 1), 0x7c828a, 0, 0.62, -0.146, 0.25)]);
}

/** A bag pushed under the seat in front; white, for its colour to come from the instance. */
export function cabinBag(): Piece {
  return merge([
    piece(rbox(0.3, 0.2, 0.24, 0.05), 0xffffff, 0, 0.105, 0),
    piece(rbox(0.22, 0.1, 0.03, 0.014, 1), 0xcccccc, 0, 0.09, 0.122),
    piece(new THREE.TorusGeometry(0.05, 0.008, 6, 12, Math.PI), 0x777777, 0, 0.198, 0)
  ]);
}

// ---------------------------------------------------------------- overhead

/** One bin, `len` long (down Z), on the +X side: its door bulging out over the aisle seat, the catch along the bottom of it. */
export function binSegment(len: number): Piece {
  const s = new THREE.Shape();
  s.moveTo(1.62, 0.985);
  s.lineTo(1.03, 0.985);
  s.bezierCurveTo(0.95, 0.985, 0.91, 1.02, 0.905, 1.09);
  s.bezierCurveTo(0.9, 1.22, 0.94, 1.36, 1.05, 1.47);
  s.lineTo(1.3, 1.47);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: len - 0.03, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -(len - 0.03) / 2);
  return merge([
    piece(g, 0xe4e1d9),
    // Behind the gap between it and the next
    piece(box(0.38, 0.4, len), 0x7e7b74, 1.21, 1.2, 0),
    piece(rbox(0.02, 0.036, 0.17, 0.008, 1), 0x6d7178, 0.903, 1.085, 0),
    piece(rbox(0.016, 0.018, 0.13, 0.007, 1), 0xc7cbd0, 0.894, 1.08, 0)
  ]);
}

/** Under the bin, over a row of three: the panel, a lamp and an air nozzle each, the hatch their masks came out of hanging open. */
export function servicePanel(s: number): Piece {
  const y = 0.968;
  const p: Piece[] = [piece(rbox(0.56, 0.018, 0.3, 0.007, 1), 0xcbc8c0, s * 1.27, y, -0.1), piece(rbox(0.3, 0.012, 0.1, 0.005, 1), 0x34373d, s * 1.2, y - 0.01, -0.19)];
  for (let i = 0; i < 3; i++) {
    const x = s * (1.09 + i * 0.18);
    p.push(piece(cyl(0.026, 0.02, 12, 0.03), 0x9da1a6, x, y - 0.014, -0.02));
    p.push(piece(cyl(0.012, 0.022, 8), 0x22252a, x, y - 0.018, -0.02));
    p.push(piece(cyl(0.022, 0.012, 12), 0xb4b7bb, x, y - 0.012, 0.045));
  }
  p.push(piece(rbox(0.3, 0.008, 0.1, 0.003, 1), 0xdcd9d1, s * 1.2, y - 0.055, -0.25, 1.15));
  return merge(p);
}

/** The signs and lamps on it that are lit (their own colours, unlit). */
export function serviceLights(s: number): Piece {
  const p: Piece[] = [];
  for (let i = 0; i < 3; i++) p.push(piece(new THREE.CircleGeometry(0.017, 12), 0xfff2cf, s * (1.09 + i * 0.18), 0.9495, 0.045, Math.PI / 2));
  return merge(p);
}

/** FASTEN SEAT BELT / NO SMOKING, lit. */
export function beltSignTexture(): THREE.Texture {
  return canvas(256, 64, (g) => {
    g.fillStyle = '#15171b';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#ffb43c';
    g.strokeStyle = '#ffb43c';
    g.font = '700 21px sans-serif';
    g.fillText('FASTEN', 20, 28);
    g.fillText('SEAT BELT', 20, 52);
    g.lineWidth = 5;
    g.beginPath();
    g.arc(198, 32, 21, 0, 7);
    g.stroke();
    g.fillRect(183, 29, 24, 6);
    g.beginPath();
    g.moveTo(184, 46);
    g.lineTo(212, 18);
    g.stroke();
  });
}

/** The vaulted panel over the aisle, `len` long: seams across it and a soft light up from the coves either side. */
export function ceilingPanel(r: number, half: number, len: number): { geo: THREE.BufferGeometry; map: THREE.Texture } {
  const a = Math.asin(half / r);
  const geo = new THREE.CylinderGeometry(r, r, len, 24, 1, true, -a, a * 2);
  // (a cylinder's seam angle is measured off +Z in XZ; laid over, that's up)
  geo.rotateX(-Math.PI / 2);
  const map = canvas(256, 128, (g) => {
    const l = g.createLinearGradient(0, 0, 256, 0);
    for (const [k, c] of [[0, '#ffffff'], [0.16, '#f2ece0'], [0.5, '#c9c4b9'], [0.84, '#f2ece0'], [1, '#ffffff']] as const) l.addColorStop(k, c);
    g.fillStyle = l;
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(90,86,78,0.7)';
    g.fillRect(0, 0, 256, 1.5);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, 1.5, 256, 1);
  });
  map.wrapT = THREE.RepeatWrapping;
  return { geo, map };
}

// ---------------------------------------------------------------- windows

const rounded = (hw: number, hh: number, r: number): THREE.Shape => {
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
};

/** A window's moulded surround, facing +Z into the cabin, its hole going back to the pane. */
export function windowSurround(): Piece {
  const outer = rounded(0.215, 0.285, 0.12);
  outer.holes.push(rounded(0.128, 0.182, 0.085));
  const g = new THREE.ExtrudeGeometry(outer, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelSegments: 3, curveSegments: 7 });
  const inner = rounded(0.146, 0.2, 0.09);
  inner.holes.push(rounded(0.118, 0.172, 0.08));
  const lip = new THREE.ExtrudeGeometry(inner, { depth: 0.012, bevelEnabled: false, curveSegments: 7 });
  return merge([piece(g, 0xe9e6de), piece(lip, 0xb5b2aa, 0, 0, -0.03)]);
}

/** Its blind: pulled down from the top by the instance's own height; the finger grip along the bottom edge. */
export function windowBlind(): Piece {
  return merge([piece(box(0.262, 0.372, 0.004), 0xd8d4ca, 0, 0, 0), piece(rbox(0.12, 0.014, 0.012, 0.005, 1), 0xf0ede6, 0, -0.17, 0.006)]);
}

// ---------------------------------------------------------------- galleys

/** The front of a galley, `w` × `h`, its bottom at 0, facing +Z: a row of trolleys, and lockers and ovens over them. */
export function galleyFront(w: number, h: number, counter: boolean): Piece {
  const p: Piece[] = [];
  const steel = 0xb3b7bc;
  const cream = 0xd6d2c8;
  const cols = Math.max(2, Math.round(w / 0.42));
  const cw = w / cols;
  const low = 0.92;
  for (let c = 0; c < cols; c++) {
    const x = -w / 2 + cw * (c + 0.5);
    // A trolley: two doors with a lip round them, the red-and-green brake pedals, its catch
    p.push(piece(rbox(cw - 0.025, low - 0.07, 0.03, 0.01, 1), steel, x, low / 2 + 0.02, 0.012));
    p.push(piece(rbox(cw - 0.09, low * 0.62, 0.014, 0.006, 1), 0x9da2a8, x, low / 2 + 0.03, 0.027));
    p.push(piece(rbox(cw - 0.14, 0.03, 0.02, 0.008, 1), 0x3b3f46, x, low - 0.1, 0.034));
    p.push(piece(box(0.035, 0.02, 0.03), 0xc23a30, x - 0.05, 0.065, 0.03), piece(box(0.035, 0.02, 0.03), 0x35a05a, x + 0.05, 0.065, 0.03));
    p.push(piece(rbox(0.03, 0.055, 0.016, 0.006, 1), 0xd98a2b, x, low + 0.005, 0.032));
  }
  let y = low + 0.05;
  if (counter) {
    // The worktop: coffee machines in the recess, their jugs under them
    p.push(piece(rbox(w, 0.035, 0.09, 0.012, 1), 0xcfd2d6, 0, low + 0.03, 0.03));
    p.push(piece(box(w - 0.04, 0.42, 0.004), 0x3a3e45, 0, low + 0.27, 0.003));
    for (const x of [-w * 0.3, -w * 0.3 + 0.24, w * 0.22]) {
      p.push(piece(rbox(0.19, 0.16, 0.08, 0.014, 1), 0x565b63, x, low + 0.38, 0.04));
      p.push(piece(cyl(0.055, 0.13, 14, 0.065), 0xd5d9dd, x, low + 0.13, 0.04), piece(rbox(0.018, 0.09, 0.03, 0.007, 1), 0x1f2227, x, low + 0.14, 0.115), piece(cyl(0.03, 0.02, 10), 0x1f2227, x, low + 0.205, 0.04));
      p.push(piece(box(0.02, 0.012, 0.004), 0xff7a2a, x + 0.06, low + 0.42, 0.082));
    }
    y = low + 0.5;
  }
  const rows = Math.max(1, Math.round((h - y) / 0.36));
  const rh = (h - y) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + cw * (c + 0.5);
      const yy = y + rh * (r + 0.5);
      const oven = counter && r === 0 && c % 3 === 1;
      p.push(piece(rbox(cw - 0.02, rh - 0.02, 0.024, 0.009, 1), oven ? 0x4a4f57 : cream, x, yy, 0.01));
      p.push(piece(rbox(0.075, 0.026, 0.014, 0.006, 1), oven ? 0xd2d6da : 0x8b9097, x, yy - rh * 0.3, 0.026));
      p.push(piece(box(0.05, 0.022, 0.002), 0xf6f4ee, x - cw * 0.27, yy + rh * 0.32, 0.0235));
    }
  }
  return merge(p);
}

/** The exit sign, lit. */
export function exitSignTexture(): THREE.Texture {
  return canvas(256, 96, (g) => {
    g.fillStyle = '#0f8f45';
    g.fillRect(0, 0, 256, 96);
    g.strokeStyle = '#d9ffe6';
    g.lineWidth = 5;
    g.strokeRect(6, 6, 244, 84);
    g.fillStyle = '#ffffff';
    g.font = '800 64px sans-serif';
    g.textAlign = 'center';
    g.fillText('EXIT', 128, 71);
  });
}

// ---------------------------------------------------------------- the flight deck

/** The four big displays, side by side on one canvas: attitude, map, engines, map. */
export function displayTexture(): THREE.Texture {
  return canvas(1024, 256, (g) => {
    g.fillStyle = '#05080b';
    g.fillRect(0, 0, 1024, 256);
    // Attitude
    const pfd = (x: number): void => {
      g.save();
      g.beginPath();
      g.rect(x + 56, 26, 144, 180);
      g.clip();
      g.translate(x + 128, 116);
      g.rotate(-0.1);
      g.fillStyle = '#2b86d1';
      g.fillRect(-200, -200, 400, 212);
      g.fillStyle = '#7a4a24';
      g.fillRect(-200, 12, 400, 260);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-200, 12);
      g.lineTo(200, 12);
      for (let i = -3; i < 4; i++) {
        g.moveTo(-(i % 2 ? 14 : 28), 12 + i * 22);
        g.lineTo(i % 2 ? 14 : 28, 12 + i * 22);
      }
      g.stroke();
      g.restore();
      g.fillStyle = '#ffd21f';
      g.fillRect(x + 78, 114, 34, 5);
      g.fillRect(x + 144, 114, 34, 5);
      g.fillRect(x + 125, 114, 6, 6);
      g.fillStyle = '#20272e';
      g.fillRect(x + 14, 26, 36, 180);
      g.fillRect(x + 206, 26, 38, 180);
      g.fillStyle = '#e8f2f6';
      g.font = '600 13px monospace';
      for (let i = 0; i < 8; i++) {
        g.fillText(String(340 - i * 20), x + 18, 42 + i * 23);
        g.fillText(String(124 - i * 2), x + 211, 42 + i * 23);
      }
      g.fillStyle = '#ff4a3a';
      g.font = '700 17px monospace';
      g.fillText('PULL UP', x + 92, 230);
    };
    const nd = (x: number): void => {
      g.strokeStyle = '#d8e4ea';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x + 128, 214, 150, Math.PI * 1.17, Math.PI * 1.83);
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI * (1.17 + (0.66 * i) / 12);
        g.moveTo(x + 128 + Math.cos(a) * 150, 214 + Math.sin(a) * 150);
        g.lineTo(x + 128 + Math.cos(a) * (i % 3 ? 143 : 136), 214 + Math.sin(a) * (i % 3 ? 143 : 136));
      }
      g.stroke();
      g.strokeStyle = '#d94fe0';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 128, 206);
      g.lineTo(x + 120, 140);
      g.lineTo(x + 164, 84);
      g.stroke();
      g.fillStyle = '#35c26a';
      g.fillRect(x + 74, 100, 26, 14);
      g.fillStyle = '#d8b13a';
      g.fillRect(x + 82, 104, 12, 8);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(x + 128, 194);
      g.lineTo(x + 118, 216);
      g.lineTo(x + 138, 216);
      g.fill();
    };
    pfd(0);
    nd(256);
    // Engines
    for (const [cx, k] of [[590, 0.9], [690, 0.86]] as const) {
      for (const cy of [66, 152]) {
        g.strokeStyle = '#5d6b75';
        g.lineWidth = 6;
        g.beginPath();
        g.arc(cx, cy, 32, Math.PI * 0.75, Math.PI * 2.1);
        g.stroke();
        g.strokeStyle = cy < 100 ? '#ff5340' : '#4fe08a';
        g.beginPath();
        g.arc(cx, cy, 32, Math.PI * 0.75, Math.PI * (0.75 + 1.35 * k));
        g.stroke();
        g.fillStyle = '#ffffff';
        g.font = '700 16px monospace';
        g.textAlign = 'center';
        g.fillText((k * 104).toFixed(1), cx, cy + 6);
        g.textAlign = 'left';
      }
    }
    g.fillStyle = '#ff4a3a';
    g.font = '700 17px monospace';
    g.fillText('WINDSHIELD', 552, 214);
    g.fillStyle = '#ffb43c';
    g.fillText('CABIN ALT', 552, 236);
    nd(768);
  });
}

/** The main panel and what's on it: hood, bezels, the row of the autopilot's knobs, the gear lever, gauges. Its origin the middle of its face, facing +Z. */
export function mainPanel(): Piece {
  const p: Piece[] = [
    piece(rbox(1.9, 0.5, 0.3, 0.03, 1), 0x3a3f46, 0, 0, -0.16),
    // The hood over it
    piece(rbox(1.9, 0.05, 0.42, 0.022, 1), 0x1c1e22, 0, 0.275, 0.0, 0.1),
    piece(rbox(0.9, 0.085, 0.06, 0.012, 1), 0x30343a, 0, 0.225, 0.045)
  ];
  for (const x of [-0.68, -0.33, 0.33, 0.68]) p.push(piece(rbox(0.33, 0.33, 0.03, 0.014, 1), 0x15171a, x, 0.01, 0.0));
  p.push(piece(rbox(0.24, 0.33, 0.026, 0.012, 1), 0x24282d, 0, 0.01, 0.0));
  for (let i = 0; i < 9; i++) p.push(piece(cyl(0.012, 0.03, 10), i % 3 ? 0xbfc3c8 : 0x1a1b1e, -0.38 + i * 0.095, 0.218, 0.085, Math.PI / 2));
  for (let i = 0; i < 5; i++) p.push(piece(box(0.05, 0.022, 0.004), 0x06251c, -0.33 + i * 0.165, 0.25, 0.077));
  for (let i = 0; i < 3; i++) p.push(piece(cyl(0.035, 0.012, 16), 0x0c0d0f, -0.06 + (i % 2) * 0.12, 0.11 - Math.floor(i / 2) * 0.09, 0.016, Math.PI / 2), piece(box(0.003, 0.026, 0.002), 0xf4f4f4, -0.06 + (i % 2) * 0.12, 0.12 - Math.floor(i / 2) * 0.09, 0.024));
  p.push(piece(cyl(0.008, 0.09, 8), 0x9a9ea3, 0.06, -0.04, 0.05, Math.PI / 2 - 0.4), piece(cyl(0.022, 0.016, 14), 0xf1f1ee, 0.06, -0.022, 0.093, 0, 0, Math.PI / 2));
  for (let r = 0; r < 2; r++) for (let i = 0; i < 16; i++) p.push(piece(box(0.012, 0.022, 0.018), i % 5 ? 0xb9bcc0 : 0xd8512f, -0.8 + i * 0.107, -0.19 - r * 0.035, 0.002));
  return merge(p);
}

/** Between the seats: the thrust levers, the flaps, the radios, the trim wheels. Origin on the floor, its front end −Z. */
export function pedestal(): Piece {
  const p: Piece[] = [piece(rbox(0.36, 0.5, 0.95, 0.03, 1), 0x3a3f46, 0, 0.25, 0), piece(rbox(0.32, 0.02, 0.9, 0.008, 1), 0x24282d, 0, 0.505, 0)];
  for (const x of [-0.05, 0.05]) {
    p.push(piece(rbox(0.03, 0.16, 0.022, 0.008, 1), 0xc6cacf, x, 0.58, -0.24, -0.35));
    p.push(piece(rbox(0.07, 0.035, 0.05, 0.014, 1), 0xf0efe9, x, 0.655, -0.268, -0.35));
  }
  p.push(piece(rbox(0.018, 0.12, 0.018, 0.007, 1), 0xc6cacf, 0.13, 0.56, -0.14, -0.2), piece(rbox(0.03, 0.03, 0.055, 0.01, 1), 0xf0efe9, 0.13, 0.62, -0.152));
  p.push(piece(rbox(0.018, 0.12, 0.018, 0.007, 1), 0xc6cacf, -0.13, 0.56, -0.18, 0.3), piece(rbox(0.026, 0.03, 0.05, 0.01, 1), 0xb03028, -0.13, 0.62, -0.16));
  for (const s of [-1, 1]) p.push(piece(cyl(0.13, 0.024, 22), 0x17181b, s * 0.185, 0.42, -0.2, 0, 0, Math.PI / 2), piece(cyl(0.133, 0.006, 22), 0xe9e9e4, s * 0.185, 0.42, -0.2, 0, 0, Math.PI / 2));
  for (let r = 0; r < 4; r++) {
    for (const x of [-0.08, 0.08]) {
      p.push(piece(rbox(0.145, 0.012, 0.09, 0.004, 1), 0x15171a, x, 0.516, 0.02 + r * 0.105));
      p.push(piece(box(0.07, 0.003, 0.022), 0xffa53a, x - 0.02, 0.5235, 0.0 + r * 0.105), piece(cyl(0.011, 0.02, 10), 0xc9ccd0, x + 0.05, 0.53, 0.035 + r * 0.105));
      for (let i = 0; i < 4; i++) p.push(piece(box(0.012, 0.006, 0.012), 0x8d9299, x - 0.055 + i * 0.022, 0.525, 0.04 + r * 0.105));
    }
  }
  return merge(p);
}

/** A control yoke on its column, off the floor in front of a pilot. */
export function yoke(): Piece {
  const c = 0x1f2125;
  const p: Piece[] = [piece(cyl(0.024, 0.62, 10), 0x4a4e55, 0, 0.31, -0.06, 0.18), piece(rbox(0.12, 0.09, 0.05, 0.02, 1), c, 0, 0.63, 0), piece(rbox(0.26, 0.032, 0.03, 0.013, 1), c, 0, 0.615, 0)];
  for (const s of [-1, 1]) p.push(piece(rbox(0.032, 0.15, 0.034, 0.015, 1), c, s * 0.14, 0.665, 0, 0, 0, -s * 0.16), piece(cyl(0.006, 0.01, 8), 0xc23a30, s * 0.15, 0.725, 0.018, Math.PI / 2));
  return merge(p);
}

/** Over their heads: rows and rows of switches, facing down. */
export function overheadPanel(): Piece {
  const p: Piece[] = [piece(rbox(0.86, 0.05, 0.9, 0.02, 1), 0x40454c, 0, 0, 0)];
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      const x = -0.315 + c * 0.21;
      const z = -0.33 + r * 0.22;
      p.push(piece(rbox(0.19, 0.012, 0.2, 0.005, 1), 0x2a2e33, x, -0.028, z));
      for (let i = 0; i < 6; i++) p.push(piece(cyl(0.004, 0.026, 6), 0xd6d9dc, x - 0.06 + (i % 3) * 0.06, -0.045, z - 0.05 + Math.floor(i / 3) * 0.065, 0.35));
      if ((r + c) % 2) p.push(piece(box(0.05, 0.004, 0.016), (r * c) % 3 ? 0x39d07a : 0xffa53a, x, -0.036, z + 0.075));
      else p.push(piece(cyl(0.014, 0.022, 10), 0x121316, x, -0.042, z + 0.07));
    }
  }
  return merge(p);
}

/** A pilot's seat: sheepskin on it, armrests, a headrest, its column on the rails. Origin on the floor, facing −Z. */
export function pilotSeat(): Piece {
  const skin = 0x6d5f4c;
  const p: Piece[] = [
    piece(rbox(0.36, 0.34, 0.36, 0.03, 1), 0x33373d, 0, 0.17, 0.02),
    piece(rbox(0.48, 0.12, 0.5, 0.05), skin, 0, 0.44, 0),
    piece(rbox(0.46, 0.66, 0.1, 0.05), skin, 0, 0.83, 0.28, 0.12),
    piece(rbox(0.44, 0.72, 0.04, 0.016, 1), 0x33373d, 0, 0.82, 0.345, 0.12),
    piece(rbox(0.26, 0.17, 0.08, 0.036), skin, 0, 1.25, 0.335, 0.12)
  ];
  for (const s of [-1, 1]) p.push(piece(rbox(0.05, 0.035, 0.32, 0.015, 1), 0x25282d, s * 0.265, 0.68, 0.08), piece(cyl(0.007, 0.16, 6), 0x9da1a6, s * 0.08, 1.16, 0.345), piece(rbox(0.04, 0.62, 0.012, 0.004, 1), 0x23262b, s * 0.12, 0.86, 0.225, 0.12));
  return merge(p);
}
