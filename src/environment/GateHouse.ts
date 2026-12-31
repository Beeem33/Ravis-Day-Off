import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIR, ownAir } from './AlienAir';
import type { Collider } from './OfficeLevelBuilder';
import { makeCanvas } from './Level8Builder';
import { ball, cone, cyl, hoop, pipe } from './PackProps';
import { quickRay } from './QuickRay';
import { DAIS, GATE, SUN, TRAIL, archY, surfaceY } from './SinkholeWorld';

/**
 * GateHouse — the way home: a ribbed shed on the plain past the sinkhole, a
 * ring stood up on a dais in it, lamps along the trail to its door. The doors
 * run back and the ring comes up by themselves as he gets near.
 *
 * All of it that stands still is two meshes, the outside and the inside, with
 * the one picture between them. Every light in it that never moves is worked
 * out when it's built, corner by corner, and what stands in the way of it
 * too; so there isn't a lamp in there to be paid for as it's drawn. No two
 * faces lie in the one place: things stand clear of each other or run right
 * into each other, so nothing flickers.
 *
 * Its own frame: x in through the door toward the ring, z across, from the
 * middle of its floor.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const { hx: HX, hz: HZ } = GATE;
/** The doorway: half its width, its height. */
const DW = 1.7;
const DH = 3.3;
/** The walls' faces: how far out and in they are at the door's end. */
const OUT = -HX - 0.25;
const IN = -HX + 0.2;
const F = DAIS.floor;
/** The ring: its middle's height, how far across the way through it is. */
export const RING_Y = F + DAIS.h + 1.78;
export const RING_R = 1.55;

// ================================================================ the picture

const S = 512;
const N = 4;
enum T {
  Plain,
  Wall,
  Vent,
  Plate,
  Hazard,
  Name,
  Map,
  Wave,
  Text,
  Rack,
  Crate,
  Hull,
  Leaf,
  Earth,
  Dials,
  Warn
}

function picture(): THREE.CanvasTexture {
  const c = makeCanvas(S * N, S * N);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  let seed = 5;
  const R = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const tile = (t: T, draw: () => void): void => {
    g.save();
    g.beginPath();
    g.rect((t % N) * S, Math.floor(t / N) * S, S, S);
    g.clip();
    g.translate((t % N) * S, Math.floor(t / N) * S);
    draw();
    g.restore();
  };
  const fill = (s: string, x = 0, y = 0, w = S, h = S): void => {
    g.fillStyle = s;
    g.fillRect(x, y, w, h);
  };
  /** A pressed plate: a light top edge, a dark bottom one. */
  const plate = (x: number, y: number, w: number, h: number, v: number, tint = [0, 3, 6]): void => {
    fill(`rgb(${v + tint[0]},${v + tint[1]},${v + tint[2]})`, x, y, w, h);
    fill('rgba(255,255,255,0.16)', x, y, w, 3);
    fill('rgba(0,0,0,0.34)', x, y + h - 4, w, 4);
    fill('rgba(0,0,0,0.18)', x + w - 3, y, 3, h);
  };
  const rivets = (x: number, y: number, w: number, h: number, n: number): void => {
    for (let i = 0; i < n; i++)
      for (const yy of [y, y + h]) {
        const xx = x + (w * i) / (n - 1);
        g.fillStyle = 'rgba(0,0,0,0.4)';
        g.beginPath();
        g.arc(xx + 1, yy + 2, 4.6, 0, 7);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.beginPath();
        g.arc(xx, yy, 3.6, 0, 7);
        g.fill();
      }
  };
  /** Dirt: run down from the seams, and rubbed in along the bottom. */
  const grime = (n: number, rgb: string, k: number): void => {
    for (let i = 0; i < n; i++) {
      const x = R() * S;
      const y = R() * S * 0.8;
      const l = 30 + R() * 170;
      const gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, `rgba(${rgb},${k * (0.3 + R() * 0.7)})`);
      gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr;
      g.fillRect(x, y, 2 + R() * 10, l);
    }
  };
  tile(T.Plain, () => fill('#fff'));
  tile(T.Wall, () => {
    fill('#5c6064');
    plate(7, 7, S - 14, S - 14, 196);
    rivets(30, 30, S - 60, S - 60, 6);
    fill('rgba(0,0,0,0.2)', 60, S * 0.62, S - 120, 3);
    fill('rgba(255,255,255,0.2)', 60, S * 0.62 + 3, S - 120, 2);
    grime(14, '60,56,48', 0.22);
  });
  tile(T.Vent, () => {
    fill('#5c6064');
    plate(7, 7, S - 14, S - 14, 190);
    rivets(30, 30, S - 60, S - 60, 6);
    fill('#2a2e32', 90, 130, S - 180, 236);
    for (let i = 0; i < 9; i++) {
      fill('#8e959a', 98, 140 + i * 25, S - 196, 11);
      fill('#15181a', 98, 151 + i * 25, S - 196, 9);
    }
    grime(16, '50,46,40', 0.3);
  });
  tile(T.Plate, () => {
    fill('#3b4045');
    plate(6, 6, S - 12, S - 12, 86, [0, 4, 8]);
    // Raised studs, turned one way and the other
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 12; j++) {
        g.save();
        g.translate(28 + i * 41.5, 28 + j * 41.5);
        g.rotate((i + j) % 2 ? 0.78 : -0.78);
        fill('rgba(0,0,0,0.3)', -11, -1, 23, 8);
        fill('rgba(190,205,215,0.42)', -12, -4, 23, 6);
        g.restore();
      }
    for (let i = 0; i < 60; i++) fill(`rgba(${R() < 0.5 ? '20,18,16' : '150,150,150'},${R() * 0.12})`, R() * S, R() * S, 20 + R() * 120, 1 + R() * 3);
  });
  tile(T.Hazard, () => {
    fill('#e0b020');
    g.fillStyle = '#1b1b1d';
    for (let i = -8; i < 16; i += 2) {
      g.beginPath();
      g.moveTo(i * 64, S);
      g.lineTo(i * 64 + 64, S);
      g.lineTo(i * 64 + 64 + S, 0);
      g.lineTo(i * 64 + S, 0);
      g.fill();
    }
    for (let i = 0; i < 260; i++) fill(`rgba(60,56,52,${R() * 0.5})`, R() * S, R() * S, 2 + R() * 22, 1 + R() * 5);
  });
  tile(T.Name, () => {
    fill('#0c1418');
    g.strokeStyle = '#9fe8ff';
    g.lineWidth = 6;
    g.strokeRect(14, 14, S - 28, 228);
    g.fillStyle = '#e8fbff';
    g.textAlign = 'center';
    g.font = 'bold 118px Arial';
    g.fillText('K09-B', S / 2, 134);
    g.font = 'bold 52px Arial';
    g.fillStyle = '#ffc860';
    g.fillText('RETURN GATE', S / 2, 208);
    // (the lower half: what's stencilled on its side)
    fill('#fff', 0, 256, S, 256);
    g.fillStyle = '#2c3338';
    g.font = 'bold 40px Arial';
    g.fillText('CALAMITY COMPANY', S / 2, 350);
    g.font = 'bold 25px Arial';
    g.fillText('EXTRATERRESTRIAL WEAPONRY BRANCH', S / 2, 392);
    fill('#2c3338', 60, 412, S - 120, 6);
    g.font = 'bold 30px Arial';
    g.fillText('SITE K09-B', S / 2, 456);
  });
  const screen = (): void => {
    fill('#04110d');
    g.strokeStyle = 'rgba(90,255,190,0.12)';
    g.lineWidth = 2;
    for (let i = 0; i <= 16; i++) {
      g.beginPath();
      g.moveTo(i * 32, 0);
      g.lineTo(i * 32, S);
      g.moveTo(0, i * 32);
      g.lineTo(S, i * 32);
      g.stroke();
    }
  };
  tile(T.Map, () => {
    screen();
    g.strokeStyle = '#5affc0';
    g.lineWidth = 4;
    for (const r of [60, 110, 160]) {
      g.beginPath();
      g.ellipse(S / 2, 280, r, r * (r === 160 ? 1 : 0.42), r * 0.01, 0, 7);
      g.stroke();
    }
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7;
      g.fillStyle = i === 3 ? '#ffd060' : '#5affc0';
      g.beginPath();
      g.arc(S / 2 + Math.cos(a) * 110, 280 + Math.sin(a) * 46, i === 3 ? 13 : 7, 0, 7);
      g.fill();
    }
    g.fillStyle = '#c8ffe8';
    g.textAlign = 'left';
    g.font = 'bold 40px monospace';
    g.fillText('K09-B > EARTH', 24, 54);
    g.font = '24px monospace';
    g.fillText('CALL CENTRE SUB-LEVEL B', 24, 88);
    g.fillStyle = '#ffd060';
    g.fillText('LINE OPEN', 24, 486);
  });
  tile(T.Wave, () => {
    screen();
    [['#5affc0', 130, 9], ['#ffd060', 256, 23], ['#7ab8ff', 384, 5]].forEach(([col, y, f]) => {
      g.strokeStyle = col as string;
      g.lineWidth = 5;
      g.beginPath();
      for (let x = 0; x <= S; x += 4) g.lineTo(x, (y as number) + Math.sin(x * 0.01 * (f as number)) * 34 * Math.sin((x / S) * Math.PI) + (R() - 0.5) * 5);
      g.stroke();
    });
    g.fillStyle = '#c8ffe8';
    g.font = 'bold 28px monospace';
    g.textAlign = 'left';
    g.fillText('RING FIELD', 20, 40);
    g.fillText('PHASE   LOAD   DRIFT', 20, 492);
  });
  tile(T.Text, () => {
    screen();
    g.font = '25px monospace';
    g.textAlign = 'left';
    ['CREW ON SITE ....... 0', 'CREW SIGNED OUT .... 0', 'LAST CROSSING ... D-41', '', 'DOOR ............ AUTO', 'RING ........... READY', 'SEAL ............... OK', '', 'SPECIMENS HELD .... 17', 'SPECIMENS FOUND .... 9'].forEach((l, i) => {
      g.fillStyle = i > 7 ? '#ff7a5a' : '#8affd0';
      g.fillText(l, 26, 62 + i * 44);
    });
  });
  tile(T.Rack, () => {
    fill('#20252a');
    plate(8, 8, S - 16, S - 16, 62, [0, 4, 9]);
    for (let j = 0; j < 4; j++) {
      fill('#14181b', 40, 36 + j * 92, S - 80, 76);
      for (let i = 0; i < 9; i++) {
        fill('#3c444b', 54 + i * 46, 46 + j * 92, 34, 56);
        fill(R() < 0.25 ? '#ffb040' : R() < 0.5 ? '#50ff90' : '#2c5a48', 64 + i * 46, 54 + j * 92, 14, 9);
        fill('#0c0e10', 60 + i * 46, 72 + j * 92, 22, 22);
      }
    }
    fill('#ffc400', 60, 424, 92, 56);
    g.fillStyle = '#111';
    g.beginPath();
    for (const [x, y] of [[112, 428], [90, 456], [104, 456], [96, 476], [124, 446], [109, 446]]) g.lineTo(x, y);
    g.fill();
    for (let i = 0; i < 7; i++) fill('#0e1113', 190, 424 + i * 9, 260, 4);
  });
  tile(T.Crate, () => {
    fill('#23303c');
    plate(10, 10, S - 20, S - 20, 78, [-18, 2, 26]);
    plate(48, 48, S - 96, S - 96, 92, [-20, 2, 28]);
    for (const [x, y] of [[20, 20], [S - 66, 20], [20, S - 66], [S - 66, S - 66]]) plate(x, y, 46, 46, 118);
    g.fillStyle = '#e4e0d0';
    g.textAlign = 'center';
    g.font = 'bold 96px Arial';
    g.fillText('E.W.B.', S / 2, 236);
    g.font = 'bold 34px Arial';
    g.fillText('SPECIMEN', S / 2, 292);
    g.fillText('KEEP SHUT', S / 2, 334);
    fill('#e4e0d0', 120, 360, S - 240, 6);
    grime(12, '20,24,28', 0.4);
  });
  tile(T.Hull, () => {
    fill('#23282c');
    // Ribbed sheet
    for (let i = 0; i < 16; i++) {
      const gr = g.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
      gr.addColorStop(0, '#5a6469');
      gr.addColorStop(0.35, '#98a3a8');
      gr.addColorStop(0.7, '#6b757a');
      gr.addColorStop(1, '#3d4549');
      g.fillStyle = gr;
      g.fillRect(i * 32, 0, 32, S);
    }
    fill('rgba(0,0,0,0.45)', 0, S - 7, S, 7);
    fill('rgba(255,255,255,0.18)', 0, 0, S, 4);
    grime(46, '118,58,26', 0.5);
    grime(18, '30,34,30', 0.4);
  });
  tile(T.Leaf, () => {
    fill('#2a3036');
    plate(8, 8, S - 16, S - 16, 112, [-4, 4, 10]);
    plate(44, 40, S - 88, 180, 128, [-4, 4, 10]);
    plate(44, 300, S - 88, 172, 104, [-4, 4, 10]);
    rivets(26, 24, S - 52, S - 48, 7);
    g.save();
    g.beginPath();
    g.rect(8, 236, S - 16, 48);
    g.clip();
    fill('#d8aa20', 0, 236, S, 48);
    g.fillStyle = '#17181a';
    for (let i = -2; i < 14; i++) {
      g.beginPath();
      g.moveTo(i * 48, 284);
      g.lineTo(i * 48 + 24, 284);
      g.lineTo(i * 48 + 72, 236);
      g.lineTo(i * 48 + 48, 236);
      g.fill();
    }
    g.restore();
    grime(20, '40,34,28', 0.35);
  });
  tile(T.Earth, () => {
    fill('#10202c');
    g.strokeStyle = '#a8e4ff';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(S / 2, 200, 130, 0, 7);
    g.stroke();
    g.lineWidth = 4;
    for (const w of [46, 96]) {
      g.beginPath();
      g.ellipse(S / 2, 200, w, 130, 0, 0, 7);
      g.stroke();
    }
    for (const y of [-64, 0, 64]) {
      const w = Math.sqrt(130 * 130 - y * y);
      g.beginPath();
      g.moveTo(S / 2 - w, 200 + y);
      g.lineTo(S / 2 + w, 200 + y);
      g.stroke();
    }
    g.fillStyle = '#e4f8ff';
    g.textAlign = 'center';
    g.font = 'bold 92px Arial';
    g.fillText('EARTH', S / 2, 440);
  });
  tile(T.Dials, () => {
    fill('#1b2024');
    plate(8, 8, S - 16, S - 16, 70, [0, 4, 8]);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 3; i++) {
        const [x, y] = [100 + i * 156, 126 + j * 160];
        g.fillStyle = '#ece6d2';
        g.beginPath();
        g.arc(x, y, 58, 0, 7);
        g.fill();
        g.strokeStyle = '#111';
        g.lineWidth = 9;
        g.stroke();
        g.lineWidth = 4;
        for (let k = 0; k < 9; k++) {
          const a = 2.4 + k * 0.58;
          g.beginPath();
          g.moveTo(x + Math.cos(a) * 40, y + Math.sin(a) * 40);
          g.lineTo(x + Math.cos(a) * 50, y + Math.sin(a) * 50);
          g.stroke();
        }
        const a = 2.6 + R() * 3.4;
        g.strokeStyle = '#c02818';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * 42, y + Math.sin(a) * 42);
        g.stroke();
      }
    for (let i = 0; i < 8; i++) fill(['#c83020', '#d8a020', '#3a9a50', '#4a5258'][i % 4], 48 + i * 54, 408, 36, 50);
  });
  tile(T.Warn, () => {
    fill('#e8c030');
    g.strokeStyle = '#141414';
    g.lineWidth = 16;
    g.strokeRect(20, 20, S - 40, S - 40);
    g.fillStyle = '#141414';
    g.beginPath();
    g.moveTo(S / 2, 70);
    g.lineTo(S / 2 + 120, 270);
    g.lineTo(S / 2 - 120, 270);
    g.fill();
    g.fillStyle = '#e8c030';
    g.font = 'bold 150px Arial';
    g.textAlign = 'center';
    g.fillText('!', S / 2, 252);
    g.fillStyle = '#141414';
    g.font = 'bold 46px Arial';
    g.fillText('RING FIELD', S / 2, 346);
    g.fillText('WALK, DO NOT', S / 2, 404);
    g.fillText('RUN', S / 2, 460);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** What a corner's got besides its place: see \`Look\`. */
interface Look {
  c?: number;
  /** How rough, how metal. */
  r?: number;
  m?: number;
  /** How much it glows, and how: steady (none given), or one of the ways in \`BLINK\` (plus its own place in it, 0..1). */
  lum?: number;
  blink?: number;
  tile?: T;
  /** A box's faces with pictures on: +x, −x, +y, −y, +z, −z. */
  faces?: Partial<Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', T>>;
  /** The part of the tile that's wanted (0..1, from its top left). */
  crop?: [number, number, number, number];
  rot?: [number, number, number];
}
const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'] as const;
/** Lights run along toward the ring; a slow red blink; a rack's lamps; up with the ring's own power. */
const RUN = 0;
const RED = 2;
const LED = 4;
const POWER = 6;

/** Everything of the one mesh, corner by corner. */
class Lot {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  aux: number[] = [];
  idx: number[] = [];

  add(g: THREE.BufferGeometry, x: number, y: number, z: number, l: Look = {}): void {
    const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(l.rot ?? [0, 0, 0]))), V(1, 1, 1));
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const P = g.getAttribute('position');
    const Q = g.getAttribute('normal');
    const U = g.getAttribute('uv');
    const c = new THREE.Color(l.c ?? 0xffffff);
    const b = this.pos.length / 3;
    const v = V(0, 0, 0);
    const box = l.faces && P.count % 6 === 0 ? P.count / 6 : 0;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(Q, i).applyMatrix3(nm).normalize();
      this.nrm.push(v.x, v.y, v.z);
      const t = box ? l.faces![FACES[Math.floor(i / box)]] : l.tile;
      // (a box's plain faces keep its colour; its pictures are their own)
      if (box && t !== undefined) this.col.push(1, 1, 1);
      else this.col.push(c.r, c.g, c.b);
      this.uv.push(...Lot.at(t ?? T.Plain, U ? U.getX(i) : 0.5, U ? U.getY(i) : 0.5, l.crop));
      this.aux.push(l.lum ?? 0, l.blink ?? -1, l.r ?? 0.6, l.m ?? 0);
    }
    const I = g.index;
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i++) this.idx.push(b + (I ? I.getX(i) : i));
    g.dispose();
  }
  /** Where (u, v) of a tile is on the picture: kept in off its edges, so it doesn't bleed into the next. */
  static at(t: T, u: number, v: number, crop: [number, number, number, number] = [0, 0, 1, 1]): [number, number] {
    const e = 5 / S;
    if (t === T.Plain) (u = 0.5), (v = 0.5);
    const a = e + (crop[0] + (crop[2] - crop[0]) * u) * (1 - 2 * e);
    const b = e + (crop[1] + (crop[3] - crop[1]) * (1 - v)) * (1 - 2 * e);
    return [((t % N) + a) / N, 1 - (Math.floor(t / N) + b) / N];
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, l: Look = {}): void {
    this.add(new THREE.BoxGeometry(w, h, d), x, y, z, l);
  }
}

// ================================================================ its light

interface Lamp {
  p: THREE.Vector3;
  c: [number, number, number];
  k: number;
  /** How quickly it falls off. */
  q: number;
  /** It's the ring's: only there when that's up. */
  ring?: boolean;
}

export interface GateUniforms {
  uT: { value: number };
  /** How far up the ring is. */
  uPower: { value: number };
}

/** What all of it's drawn with. */
function paint(map: THREE.Texture, u: GateUniforms): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uBakeK: AIR.uBakeK });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 bake; attribute vec3 bakeDir; attribute vec4 aux; varying vec4 vBake; varying vec3 vBakeDir; varying vec4 vAux; varying vec3 vWP; varying vec3 vWN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvBake = bake; vBakeDir = bakeDir; vAux = aux; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = mat3(modelMatrix) * objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      // (none of the lights from off in the sky: the moon's laid on it already, and a roof stops it)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)/, '#if 0'))
      .replace('#include <common>', '#include <common>\nuniform float uT; uniform float uPower; varying vec4 vBake; varying vec3 vBakeDir; varying vec4 vAux; varying vec3 vWP; varying vec3 vWN;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= length(vBakeDir) * 0.75;')
      .replace(
        '#include <emissivemap_fragment>',
        `{
          vec3 n = normalize(vWN);
          vec3 v = normalize(cameraPosition - vWP);
          vec3 lit = vBake.rgb + vec3(0.42, 0.86, 1.15) * vBake.a * uPower;
          float gl = 1.0 - vAux.z;
          float sp = pow(max(dot(reflect(-v, n), normalize(vBakeDir + vec3(1e-4))), 0.0), mix(3.0, 42.0, gl * gl));
          float fr = pow(1.0 - max(dot(n, v), 0.0), 4.0);
          vec3 tint = mix(vec3(0.05), diffuseColor.rgb, vAux.w);
          totalEmissiveRadiance += diffuseColor.rgb * lit * (1.0 - 0.4 * vAux.w) + lit * (tint * sp * gl * 5.0 + (0.03 + 0.2 * vAux.w) * fr * gl);
          float how = vAux.y;
          float b = 1.0;
          if (how >= ${POWER}.0 - 0.01) b = 0.12 + 1.1 * uPower;
          else if (how >= ${LED}.0 - 0.01) b = 0.25 + step(0.42, fract(sin(floor(uT * 2.3 + (how - ${LED}.0) * 37.0) * 12.9898 + (how - ${LED}.0) * 78.233) * 43758.5453));
          else if (how >= ${RED}.0 - 0.01) b = 0.06 + 1.5 * smoothstep(0.86, 0.9, fract(uT * 0.42 + how));
          else if (how >= -0.01) b = 0.3 + 1.5 * pow(max(0.0, 1.0 - fract(uT * 0.6 - how) * 2.6), 2.0);
          totalEmissiveRadiance += diffuseColor.rgb * vAux.x * b;
        }`
      );
  };
  m.customProgramCacheKey = () => 'gatehouse1';
  ownAir(m);
  return m;
}

// ================================================================ it

export interface Gate {
  /** Out of doors, and what's only to be seen with the doors open. */
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  /** The leaves run back this far (0..1), the ring up this far (0..1); by the clock. */
  update(t: number, dt: number, open: number, power: number): void;
  /** The light at a point in it (for him, and his arms). False: he isn't in it. */
  lightAt(p: THREE.Vector3, out: THREE.Color, dir: THREE.Vector3, power: number): boolean;
  /** The marker lamps out along the trail, and the ones over the door: what they shine on the ground. */
  spill: { p: THREE.Vector3; c: number; r: number; k: number }[];
  dispose(): void;
}

export function buildGateHouse(): Gate {
  const map = picture();
  const u: GateUniforms = { uT: { value: 0 }, uPower: { value: 0 } };
  const mat = paint(map, u);
  const O = new Lot();
  const I = new Lot();
  const spill: Gate['spill'] = [];
  const colliders: Collider[] = [];
  /** What's in the way of its light (and, if it's \`hard\`, of him), in its own frame. */
  const shade: THREE.Box3[] = [];
  const block = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hard = true, dark = true): Collider => {
    const b = new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1));
    if (dark) shade.push(b);
    const c = { box: b.clone().translate(V(GATE.x, GATE.y, GATE.z)) } as Collider;
    if (hard) colliders.push(c);
    return c;
  };
  const IRON: Look = { c: 0x343a40, r: 0.45, m: 0.75 };
  const STEEL: Look = { c: 0x9aa4aa, r: 0.32, m: 0.9 };
  const BLACK: Look = { c: 0x14171a, r: 0.55, m: 0.2 };
  const COPPER: Look = { c: 0xc06a34, r: 0.28, m: 0.95 };
  const YELLOW: Look = { c: 0xd8a81c, r: 0.5, m: 0.1 };
  const GREY: Look = { c: 0x666e74, r: 0.55, m: 0.4 };
  const DARKBLUE: Look = { c: 0x26364a, r: 0.5, m: 0.35 };
  const CONCRETE: Look = { c: 0x6c6a70, r: 0.95 };

  // ---- The shell: an arch run back from the door, its skin outside and in, ribs either side of it
  /** Round the arch from one side of the floor to the other, \`o\` further out than its inside. */
  const A = 6.1;
  const ring = (n: number, o: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i <= 2; i++) out.push([-A - o, (1.5 * i) / 3]);
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (1 - i / n);
      out.push([Math.cos(a) * (A + o), 1.5 + Math.sin(a) * (4.1 + o)]);
    }
    for (let i = 2; i >= 0; i--) out.push([A + o, (1.5 * i) / 3]);
    return out;
  };
  const quads = (lot: Lot, l: Look, q: { p: THREE.Vector3[]; n: THREE.Vector3[]; t: T; crop?: [number, number, number, number] }[]): void => {
    for (const { p, n, t, crop } of q) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.flatMap((v) => [v.x, v.y, v.z]), 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(n.flatMap((v) => [v.x, v.y, v.z]), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      const f = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
      g.setIndex(f.dot(n[0]) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      lot.add(g, 0, 0, 0, { ...l, tile: t, crop });
    }
  };
  const skin = (lot: Lot, o: number, x0: number, x1: number, nx: number, way: 1 | -1, l: Look, tile: (i: number, j: number) => { t: T; crop?: [number, number, number, number] }): void => {
    const R = ring(16, o);
    const N2 = R.map((_, i) => {
      const a = R[Math.max(0, i - 1)];
      const b = R[Math.min(R.length - 1, i + 1)];
      return V(0, -(b[0] - a[0]), b[1] - a[1]).normalize().multiplyScalar(-way);
    });
    const q: Parameters<typeof quads>[2] = [];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j + 1 < R.length; j++) {
        const a = x0 + ((x1 - x0) * i) / nx;
        const b = x0 + ((x1 - x0) * (i + 1)) / nx;
        q.push({ p: [V(a, R[j][1], R[j][0]), V(b, R[j][1], R[j][0]), V(b, R[j + 1][1], R[j + 1][0]), V(a, R[j + 1][1], R[j + 1][0])], n: [N2[j], N2[j], N2[j + 1], N2[j + 1]], ...tile(i, j) });
      }
    quads(lot, l, q);
  };
  skin(O, 0.24, OUT, HX + 0.25, 11, 1, { c: 0xaab4bc, r: 0.55, m: 0.4 }, (i, j) => ({ t: T.Hull, crop: [((i * 2) % 4) / 4, (j % 2) / 2, ((i * 2) % 4) / 4 + 0.5, (j % 2) / 2 + 0.5] }));
  skin(I, 0, IN, HX, 10, -1, { r: 0.6, m: 0.1, c: 0x8d979f }, (i, j) => ({ t: (i * 5 + j * 3) % 11 === 4 && j > 2 && j < 17 ? T.Vent : T.Wall }));
  /** A band of metal bent round the arch, square in section. */
  const rib = (lot: Lot, x: number, o0: number, o1: number, w: number, l: Look): void => {
    const a = ring(16, o0);
    const b = ring(16, o1);
    const q: Parameters<typeof quads>[2] = [];
    for (let j = 0; j + 1 < a.length; j++) {
      const [a0, a1, b0, b1] = [a[j], a[j + 1], b[j], b[j + 1]];
      const up = V(0, a1[0] - a0[0], -(a1[1] - a0[1])).normalize().multiplyScalar(o1 > o0 ? 1 : -1);
      const at = (p: [number, number], s: number): THREE.Vector3 => V(x + (s * w) / 2, p[1], p[0]);
      q.push({ p: [at(b0, -1), at(b0, 1), at(b1, 1), at(b1, -1)], n: [up, up, up, up], t: T.Plain });
      for (const s of [-1, 1]) q.push({ p: [at(a0, s), at(b0, s), at(b1, s), at(a1, s)], n: [0, 1, 2, 3].map(() => V(s, 0, 0)), t: T.Plain });
    }
    quads(lot, l, q);
  };
  for (let i = 0; i < 9; i++) rib(O, -7.9 + i * 1.98, 0.2, 0.42, 0.16, { c: 0x4a5258, r: 0.5, m: 0.6 });
  for (let i = 0; i < 8; i++) rib(I, -7.0 + i * 2, 0.04, -0.16, 0.14, { c: 0x4d565d, r: 0.42, m: 0.6 });
  /** An end wall, filling the arch at \`x\`, facing \`way\` along x; a doorway cut in it, if it's to have one. */
  const end = (lot: Lot, x: number, way: 1 | -1, o: number, door: boolean, l: Look, tile: T): void => {
    const q: Parameters<typeof quads>[2] = [];
    const n = [0, 1, 2, 3].map(() => V(way, 0, 0));
    // (its corners just where the skin's are, so there's no gap between them)
    const arc = ring(16, o).slice(3, -3);
    const zs = [...arc.map((p) => p[0]), -DW, DW].sort((a, b) => a - b);
    const y = (z: number): number => {
      const k = Math.min(arc.length - 2, Math.max(0, arc.findIndex((p) => p[0] >= z - 1e-6) - 1));
      const [a, b] = [arc[k], arc[k + 1]];
      return a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0]);
    };
    for (let i = 0; i + 1 < zs.length; i++) {
      const [z0, z1] = [zs[i], zs[i + 1]];
      const from = door && Math.abs(z0 + z1) / 2 < DW ? DH : 0;
      const rows = from ? 1 : 3;
      for (let j = 0; j < rows; j++) {
        const at = (z: number, k: number): THREE.Vector3 => V(x, from + (y(z) - from) * k, z);
        const s = (z: number): number => ((z + 8) / 2.4) % 1;
        const u0 = s(z0);
        const u1 = u0 + (z1 - z0) / 2.4;
        q.push({ p: [at(z0, j / rows), at(z1, j / rows), at(z1, (j + 1) / rows), at(z0, (j + 1) / rows)], n, t: tile, crop: [Math.min(u0, 1 - (z1 - z0) / 2.4), 1 - (j + 1) / rows, Math.min(1, u1), 1 - j / rows] });
      }
    }
    quads(lot, l, q);
  };
  end(O, OUT, -1, 0.24, true, { c: 0xaab4bc, r: 0.55, m: 0.4 }, T.Hull);
  end(O, HX + 0.25, 1, 0.24, false, { c: 0xaab4bc, r: 0.55, m: 0.4 }, T.Hull);
  end(I, IN, 1, 0, true, { r: 0.6, m: 0.1, c: 0x828c94 }, T.Wall);
  end(I, HX, -1, 0, false, { r: 0.6, m: 0.1, c: 0x78828a }, T.Wall);
  // (what stops him, and the light)
  for (const s of [-1, 1]) {
    block(OUT, 0, s > 0 ? DW : -HZ - 0.4, IN, 7, s > 0 ? HZ + 0.4 : -DW);
    block(-HX, 0, s > 0 ? A - 0.06 : -A - 0.5, HX, 1.9, s > 0 ? A + 0.5 : -A + 0.06, true, false);
  }
  block(OUT, DH, -DW, IN, 7, DW);
  block(HX - 0.02, 0, -HZ, HX + 0.5, 7, HZ);

  // ---- What it stands on, and the way up to the door
  O.box(17.6, 1.5, 13.7, 0.1, -0.69, 0, CONCRETE);
  {
    const g = new THREE.BufferGeometry();
    const w = 2.2;
    const [a, b] = [-10.4, -8.42];
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, 0, -w, a, 0, w, b, F + 0.006, w, b, F + 0.006, -w, a, 0, w, a, -0.6, w, b, -0.6, w, b, F + 0.006, w, a, 0, -w, b, F + 0.006, -w, b, -0.6, -w, a, -0.6, -w], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 2));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
    g.computeVertexNormals();
    O.add(g, 0, 0, 0, { tile: T.Plate, c: 0xb0b4b8, r: 0.6, m: 0.5 });
  }
  for (const s of [-1, 1]) O.box(1.75, 0.16, 0.12, -9.52, 0.02 + F / 2, s * 2.27, { ...YELLOW, rot: [0, 0, 0.075] });

  // ---- The doorway: a heavy frame, right through the wall
  const deep = IN - OUT + 0.5;
  const mid = (IN + OUT) / 2;
  // (half of it the outside's, half the inside's)
  const halves = [[O, mid - deep / 4], [I, mid + deep / 4]] as const;
  for (const s of [-1, 1]) {
    for (const [lot, x] of halves) lot.box(deep / 2, DH + 0.5, 0.42, x, (DH + 0.5) / 2 - 0.02, s * (DW + 0.2), IRON);
    O.box(0.05, DH - 0.2, 0.26, OUT - 0.262, DH / 2, s * (DW + 0.2), { faces: { nx: T.Hazard }, crop: [0, 0, 0.12, 1], ...YELLOW });
    I.box(0.05, DH - 0.2, 0.26, IN + 0.262, DH / 2, s * (DW + 0.2), { faces: { px: T.Hazard }, crop: [0, 0, 0.12, 1], ...YELLOW });
  }
  for (const [lot, x] of halves) {
    lot.box(deep / 2 + 0.01, 0.5, DW * 2 + 0.86, x, DH + 0.25, 0, IRON);
    lot.box(deep / 2 - 0.02, 0.07, DW * 2, x, F - 0.012, 0, { ...STEEL, r: 0.5 });
  }
  // Its name, lit
  O.box(0.16, 0.92, 2.7, OUT - 0.16, DH + 1.06, 0, { ...BLACK, faces: { nx: T.Name }, crop: [0, 0, 1, 0.5], lum: 0.9 });
  O.box(0.34, 0.07, 3.0, OUT - 0.24, DH + 1.6, 0, IRON);
  // Lamps either side of it, looking down at the step
  for (const s of [-1, 1]) {
    const z = s * 2.55;
    O.add(pipe(new THREE.CatmullRomCurve3([V(OUT - 0.02, 3.95, z), V(OUT - 0.4, 4.05, z), V(OUT - 0.62, 3.86, z)]), 10, 0.035, 8), 0, 0, 0, IRON);
    O.add(cone(0.24, 0.26, 20, 1, true), OUT - 0.66, 3.74, z, { ...IRON, rot: [0, 0, -0.25] });
    O.add(ball(0.13, 16, 10), OUT - 0.68, 3.64, z, { c: 0xffc070, lum: 1.8 });
    spill.push({ p: V(GATE.x + OUT - 1.0, GATE.y + 3.2, GATE.z + z), c: 0xffb468, r: 8.5, k: 2.1 });
  }
  O.add(cyl(0.11, 0.13, 0.12, 16), OUT - 0.1, DH + 1.78, 0, IRON);
  O.add(ball(0.1, 14, 8), OUT - 0.1, DH + 1.88, 0, { c: 0xff3a18, lum: 2.2, blink: RED + 0.1 });
  // Its owner's name, down the side the moon's on; the number on the other
  {
    const g = new THREE.PlaneGeometry(3.4, 1.4, 1, 1);
    O.add(g, 1.9, 0.92, -A - 0.445, { tile: T.Name, crop: [0, 0.55, 1, 0.95], c: 0xb8c0c4, r: 0.7, rot: [0, Math.PI, 0] });
    O.box(3.6, 0.05, 0.22, 1.9, 1.67, -A - 0.36, IRON);
    O.box(3.6, 0.05, 0.22, 1.9, 0.17, -A - 0.36, IRON);
    for (const x of [0.12, 3.68]) O.box(0.05, 1.5, 0.22, x, 0.92, -A - 0.36, IRON);
  }

  // ---- On its roof: a dish, a mast and its wires, a vent
  {
    const dish: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) dish.push(new THREE.Vector2(0.03 + (i / 10) * 1.25, 0.42 * (i / 10) ** 2));
    const lathe = (inside: boolean): THREE.BufferGeometry => {
      const g = new THREE.LatheGeometry(inside ? dish.map((p) => new THREE.Vector2(p.x, p.y + 0.035)) : dish, 30);
      if (inside) {
        const ix = g.index!.array.slice();
        for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];
        g.setIndex(new THREE.BufferAttribute(ix, 1));
        const nn = g.getAttribute('normal') as THREE.BufferAttribute;
        for (let i = 0; i < nn.count; i++) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i));
      }
      return g;
    };
    const tilt: [number, number, number] = [-0.6, 0, 0.35];
    O.add(cyl(0.09, 0.14, 1.2, 14), 4.6, 6.2, -1.2, IRON);
    O.add(lathe(false), 4.6, 6.85, -1.25, { c: 0x9ea8b0, r: 0.5, m: 0.4, rot: tilt });
    O.add(lathe(true), 4.6, 6.85, -1.25, { c: 0xb8c2ca, r: 0.45, m: 0.4, rot: tilt });
    O.add(cyl(0.02, 0.03, 0.9, 8), 4.44, 7.28, -1.53, { ...STEEL, rot: tilt });
    O.add(ball(0.07, 10, 8), 4.29, 7.67, -1.79, IRON);
    O.add(cyl(0.045, 0.09, 6.4, 10), -5.2, 8.5, 2.2, IRON);
    for (let i = 0; i < 5; i++) O.box(0.03, 0.03, 0.9 - i * 0.14, -5.2, 8.4 + i * 0.7, 2.2, STEEL);
    O.add(ball(0.09, 12, 8), -5.2, 11.75, 2.2, { c: 0xff2a14, lum: 3, blink: RED + 0.55 });
    for (const [x, z] of [[-7.7, 4.4], [-7.7, -0.8], [-2.2, 3.4]]) {
      const a = V(-5.2, 10.6, 2.2);
      const b = V(x, archY(z, A + 0.24, 4.34) + 0.02, z);
      O.add(pipe(new THREE.LineCurve3(a, b) as unknown as THREE.Curve<THREE.Vector3>, 1, 0.012, 4), 0, 0, 0, STEEL);
    }
    O.add(cyl(0.42, 0.42, 0.7, 22), 0.4, 6.05, 0.6, GREY);
    O.add(cyl(0.56, 0.5, 0.16, 22), 0.4, 6.46, 0.6, IRON);
  }

  // ---- Along the side of it the moon's on: its generator, its tanks, pipes in through the wall
  {
    const z = -8.1;
    O.box(2.5, 0.35, 1.5, -4.6, -0.05, z, CONCRETE);
    O.box(2.2, 1.35, 1.2, -4.6, 0.78, z, { c: 0x47604a, r: 0.55, m: 0.3, faces: { nz: T.Vent, nx: T.Dials } });
    O.box(2.3, 0.09, 1.3, -4.6, 1.5, z, IRON);
    O.add(cyl(0.09, 0.09, 1.0, 12), -5.3, 1.98, z + 0.2, { c: 0x6a4028, r: 0.8, m: 0.4 });
    O.add(cyl(0.12, 0.12, 0.12, 12), -5.3, 2.5, z + 0.2, IRON);
    for (let i = 0; i < 2; i++) {
      const x = -0.7 + i * 0.02;
      const y = 0.72;
      const zz = -7.7 - i * 1.25;
      O.add(cyl(0.52, 0.52, 3.2, 26), x, y, zz, { c: 0xb9c0c4, r: 0.4, m: 0.45, rot: [0, 0, Math.PI / 2] });
      for (const s of [-1, 1]) O.add(ball(0.52, 26, 10, 0, Math.PI * 2, 0, Math.PI / 2), x + s * 1.6, y, zz, { c: 0xb9c0c4, r: 0.4, m: 0.45, rot: [0, 0, -s * (Math.PI / 2)] });
      for (const s of [-0.95, 0.95]) {
        O.box(0.2, 0.7, 0.86, x + s, 0.08, zz, IRON);
        O.add(hoop(0.535, 0.025, 6, 30), x + s, y, zz, { ...YELLOW, rot: [0, Math.PI / 2, 0] });
      }
      O.add(pipe(new THREE.CatmullRomCurve3([V(x + 0.6, y + 0.45, zz), V(x + 0.6, y + 0.95, zz), V(x + 0.62, y + 1.1, zz + 0.5), V(x + 0.66, 1.75, -5.9)]), 14, 0.05, 8), 0, 0, 0, { c: 0x8a4a28, r: 0.6, m: 0.5 });
    }
    // Drums, and a drum of cable
    for (const [x, zz, c] of [[2.9, -7.6, 0x8a3a20], [3.55, -7.75, 0x2e5a74], [3.2, -8.3, 0x8a3a20]] as const) {
      O.add(cyl(0.29, 0.29, 0.88, 22), x, 0.34, zz, { c, r: 0.55, m: 0.35 });
      for (const y of [0.05, 0.34, 0.63]) O.add(hoop(0.292, 0.016, 5, 22), x, y, zz, { c, r: 0.5, m: 0.4, rot: [Math.PI / 2, 0, 0] });
    }
    for (const s of [-1, 1]) O.add(cyl(0.62, 0.62, 0.07, 24), 5.6 + s * 0.4, 0.5, -7.9, { c: 0x7a5a38, r: 0.85, rot: [0, 0, Math.PI / 2] });
    O.add(cyl(0.4, 0.4, 0.74, 20), 5.6, 0.5, -7.9, { ...BLACK, r: 0.7, rot: [0, 0, Math.PI / 2] });
  }
  // By the door: crates nobody's taken in
  const crate = (lot: Lot, x: number, y: number, z: number, s: number, turn: number, solid = true): void => {
    lot.box(s, s * 0.8, s, x, y + s * 0.4, z, { ...DARKBLUE, faces: { px: T.Crate, nx: T.Crate, pz: T.Crate, nz: T.Crate }, rot: [0, turn, 0] });
    lot.box(s * 1.04, 0.045, s * 1.04, x, y + s * 0.8, z, { ...IRON, rot: [0, turn, 0] });
    if (solid) block(x - s * 0.56, y - 0.3, z - s * 0.56, x + s * 0.56, y + s * 0.82, z + s * 0.56);
  };
  crate(O, -9.35, -0.02, 3.55, 1.0, 0.12, false);
  crate(O, -9.3, -0.02, 4.75, 0.9, -0.3, false);
  crate(O, -9.38, 0.8, 3.6, 0.7, 0.5, false);

  // ---- Out along the trail: posts, a lamp on each, lit one after another toward the door
  {
    const c = new THREE.CatmullRomCurve3(TRAIL.map(([x, z]) => V(x, 0, z)));
    const L = c.getLength();
    const n = 10;
    for (let i = 0; i < n; i++) {
      const q = c.getPointAt((2.5 + (i / (n - 1)) * (L - 17.5)) / L);
      const t = c.getTangentAt((2.5 + (i / (n - 1)) * (L - 17.5)) / L);
      const s = i % 2 ? 1 : -1;
      const x = q.x - t.z * s * 2.7;
      const z = q.z + t.x * s * 2.7;
      const y = surfaceY(x, z);
      const [lx, ly, lz] = [x - GATE.x, y - GATE.y, z - GATE.z];
      const lean = Math.sin(i * 7.3) * 0.07;
      O.add(cyl(0.16, 0.2, 0.14, 12), lx, ly + 0.02, lz, IRON);
      O.add(cyl(0.032, 0.04, 1.1, 10), lx, ly + 0.55, lz, { ...YELLOW, rot: [lean, 0, lean] });
      O.add(cyl(0.075, 0.075, 0.17, 14), lx + -lean * 1.1, ly + 1.14, lz + lean * 1.1, { c: 0xff8418, lum: 1.5, blink: RUN + (i / n) * 0.98 });
      O.add(cyl(0.1, 0.1, 0.04, 14), lx + -lean * 1.2, ly + 1.245, lz + lean * 1.2, IRON);
      spill.push({ p: V(x, y + 1.3, z), c: 0xff9a38, r: 6.5, k: 1.35 });
    }
  }

  // ================================================================ inside

  // ---- The floor, in plates; two lines of lamps let into it, running in to the ring
  {
    const q: Parameters<typeof quads>[2] = [];
    const nx = 14;
    const nz = 12;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const [x0, x1] = [IN + ((HX - IN) * i) / nx, IN + ((HX - IN) * (i + 1)) / nx];
        const [z0, z1] = [-A + (A * 2 * j) / nz, -A + (A * 2 * (j + 1)) / nz];
        q.push({ p: [V(x0, F, z1), V(x1, F, z1), V(x1, F, z0), V(x0, F, z0)], n: [0, 1, 2, 3].map(() => V(0, 1, 0)), t: T.Plate });
      }
    quads(I, { r: 0.5, m: 0.4, c: 0xc4ccd4 }, q);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) I.box(0.5, 0.05, 0.09, -7.1 + i * 0.86, F + 0.002, s * 1.42, { c: 0x7ae4ff, lum: 1.9, blink: RUN + (i / 8) * 0.98 });
  // Its skirting; stringers along the arch; trays of cable down both sides
  for (const s of [-1, 1]) {
    I.box(HX * 2 - 0.3, 0.24, 0.1, 0.1, F + 0.11, s * (A - 0.03), { c: 0x2c3238, r: 0.6, m: 0.3 });
    const T2 = (lz: number, off: number): number => archY(lz, A, 4.1) - off;
    I.box(HX * 2 - 0.3, 0.05, 0.34, 0.1, 2.62, s * 5.55, GREY);
    I.box(HX * 2 - 0.3, 0.12, 0.03, 0.1, 2.68, s * 5.37, GREY);
    for (const [dz, r, c] of [[0, 0.045, 0x1a1c1e], [0.09, 0.032, 0x7a2018], [-0.085, 0.036, 0x1c3a5a]] as const) I.add(cyl(r, r, HX * 2 - 0.4, 8), 0.1, 2.66 + r, s * (5.55 + dz), { c, r: 0.5, rot: [0, 0, Math.PI / 2] });
    // The lamps: long ones, up either side
    for (let i = 0; i < 5; i++) {
      const x = -5.9 + i * 2.95;
      const z = s * 3.55;
      const y = T2(3.55, 0.36);
      I.box(2.2, 0.11, 0.3, x, y, z, { c: 0xe0e4e6, r: 0.5, rot: [s * 0.52, 0, 0] });
      I.box(2.08, 0.05, 0.18, x, y - 0.052, z - s * 0.03, { c: 0xe8f6ff, lum: 2.4, rot: [s * 0.52, 0, 0] });
      for (const dx of [-0.8, 0.8]) I.add(cyl(0.014, 0.014, 0.4, 6), x + dx, y + 0.2, z + s * 0.02, IRON);
    }
  }
  // A beam down the middle of the roof, a hoist on it
  I.box(HX * 2 - 0.3, 0.05, 0.24, 0.1, 5.3, 0, YELLOW);
  I.box(HX * 2 - 0.3, 0.22, 0.05, 0.1, 5.4, 0, YELLOW);
  I.box(0.6, 0.3, 0.4, -1.4, 5.08, 0, IRON);
  I.add(cyl(0.016, 0.016, 1.1, 6), -1.4, 4.4, 0, STEEL);
  I.add(hoop(0.1, 0.026, 6, 18, 4.4), -1.4, 3.77, 0, { ...STEEL, rot: [0, 0, 2.5] });

  // ---- The dais: steps cut in it, its edge lit; a ramp up the front
  const D = DAIS;
  const DY = F + D.h;
  {
    const c = V(D.x, 0, 0);
    I.add(cyl(D.r - 0.06, D.r, D.h + 0.05, 48), c.x, F + D.h / 2 - 0.025, 0, { c: 0x4c545c, r: 0.5, m: 0.55 });
    // (round its top: a ring of warning paint, cut from the picture strip by strip; and a line of light under the lip)
    const q: Parameters<typeof quads>[2] = [];
    const n = 36;
    for (let i = 0; i < n; i++) {
      const p = (k: number, r: number): THREE.Vector3 => V(c.x + Math.cos((k / n) * Math.PI * 2) * r, DY + 0.012, Math.sin((k / n) * Math.PI * 2) * r);
      const s = (i % 4) / 4;
      q.push({ p: [p(i, D.r - 0.09), p(i + 1, D.r - 0.09), p(i + 1, D.r - 0.36), p(i, D.r - 0.36)], n: [0, 1, 2, 3].map(() => V(0, 1, 0)), t: T.Hazard, crop: [s, 0, s + 0.25, 0.22] });
    }
    quads(I, { r: 0.6 }, q);
    I.add(new THREE.CylinderGeometry(D.r + 0.012, D.r + 0.012, 0.035, 48, 1, true), c.x, F + D.h - 0.07, 0, { c: 0x8af0ff, lum: 2.2, blink: POWER });
    block(D.x - D.r, 0, -D.r * 0.8, D.x + D.r, DY - 0.02, D.r * 0.8, false);
    // The ramp
    const foot = D.x - D.r + 0.12;
    const w = 1.25;
    const g = new THREE.BufferGeometry();
    const [a, b] = [foot - 1.5, foot + 0.02];
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, F + 0.012, -w, a, F + 0.012, w, b, DY + 0.018, w, b, DY + 0.018, -w, a, F + 0.012, w, a, F - 0.05, w, b, F - 0.05, w, b, DY + 0.018, w, a, F + 0.012, -w, b, DY + 0.018, -w, b, F - 0.05, -w, a, F - 0.05, -w], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 2));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
    g.computeVertexNormals();
    I.add(g, 0, 0, 0, { tile: T.Plate, c: 0xc4ccd4, r: 0.5, m: 0.4 });
    for (const s of [-1, 1]) I.box(1.56, 0.07, 0.07, foot - 0.74, F + D.h / 2 + 0.05, s * (w + 0.03), { ...YELLOW, rot: [0, 0, Math.atan2(D.h, 1.52)] });
  }

  // ---- The ring, stood up on it: iron, wound with copper, clamped every twelfth of the way round
  {
    const turn: [number, number, number] = [0, Math.PI / 2, 0];
    I.add(hoop(1.88, 0.19, 14, 72), D.x, RING_Y, 0, { c: 0x3c444c, r: 0.35, m: 0.85, rot: turn });
    I.add(hoop(1.665, 0.05, 8, 72), D.x, RING_Y, 0, { c: 0xa8f4ff, lum: 2.6, blink: POWER, rot: turn });
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + Math.PI / 12;
      const at = (r: number, da = 0): [number, number, number] => [D.x, RING_Y + Math.sin(a + da) * r, Math.cos(a + da) * r];
      const rot: [number, number, number] = [-a, 0, 0];
      I.box(0.56, 0.3, 0.52, ...at(1.92), { ...GREY, rot });
      I.box(0.62, 0.16, 0.12, ...at(1.94), { ...YELLOW, rot });
      I.box(0.07, 0.1, 0.1, D.x - 0.3, RING_Y + Math.sin(a) * 1.92, Math.cos(a) * 1.92, { c: 0x9af0ff, lum: 2.4, blink: POWER, rot });
      // Windings between the clamps
      for (let j = 0; j < 5; j++) {
        const da = 0.13 + j * 0.065;
        const g = hoop(0.215, 0.026, 6, 16);
        g.rotateX(Math.PI / 2);
        g.applyMatrix4(new THREE.Matrix4().makeRotationX(-(a + da)));
        I.add(g, ...at(1.88, da), COPPER);
      }
    }
    // What holds it: a cradle, a strut either side, two more up to the roof
    I.box(1.05, 0.42, 1.9, D.x, DY - 0.05, 0, IRON);
    for (const s of [-1, 1]) {
      I.box(0.5, 1.75, 0.24, D.x, DY + 0.85, s * 2.15, { ...IRON, rot: [s * -0.09, 0, 0] });
      I.box(0.2, 1.8, 0.16, D.x, 4.62, s * 1.6, { ...IRON, rot: [s * 0.36, 0, 0] });
      block(D.x - 0.35, 0, s > 0 ? 1.36 : -2.4, D.x + 0.35, 3.4, s > 0 ? 2.4 : -1.36, true, false);
    }
    block(D.x + 0.75, 0, -1.4, D.x + 1.1, 3, 1.4, true, false);
    // Cables off it, thick as his arm, down over the edge and away to the racks and the coils
    const cable = (p: [number, number, number][], r: number, c: number): void => I.add(pipe(new THREE.CatmullRomCurve3(p.map((q) => V(...q))), 30, r, 10), 0, 0, 0, { c, r: 0.45, m: 0.1 });
    for (const s of [-1, 1]) {
      cable([[D.x + 0.1, DY + 0.35, s * 2.0], [D.x - 0.1, DY + 0.12, s * 2.3], [D.x - 0.2, F + 0.12, s * 2.75], [D.x - 0.7, F + 0.1, s * 3.6], [D.x - 1.2, F + 0.1, s * 4.6]], 0.085, 0x17191c);
      cable([[D.x + 0.25, DY + 0.5, s * 1.9], [D.x + 0.4, DY + 0.14, s * 2.2], [D.x + 0.6, F + 0.1, s * 2.7], [D.x + 1.5, F + 0.08, s * 3.0], [D.x + 2.6, F + 0.35, s * 2.9]], 0.07, 0x6a1c14);
      cable([[D.x + 0.15, 4.0, s * 0.75], [D.x + 0.5, 4.5, s * 1.1], [D.x + 1.6, 4.55, s * 1.9], [D.x + 2.9, 3.9, s * 2.9]], 0.06, 0x17191c);
    }
  }

  // ---- Behind it: coils the height of the room, a board of lamps, where it goes
  for (const z of [-4.1, -2.9, 2.9, 4.1]) {
    const x = 6.75;
    const tall = z > -3.5 && z < 3.5 ? 3.5 : 2.7;
    I.add(cyl(0.34, 0.38, 0.3, 24), x, F + 0.14, z, IRON);
    I.add(cyl(0.15, 0.15, tall, 18), x, F + 0.2 + tall / 2, z, { c: 0xb8b0a0, r: 0.35 });
    for (let k = 0; k < tall / 0.16 - 2; k++) I.add(hoop(0.2, 0.034, 6, 20), x, F + 0.42 + k * 0.16, z, { ...COPPER, rot: [Math.PI / 2, 0, 0] });
    I.add(ball(0.25, 24, 14), x, F + tall + 0.3, z, STEEL);
    I.add(hoop(0.3, 0.022, 6, 24), x, F + tall + 0.08, z, { c: 0x9af0ff, lum: 2.4, blink: POWER, rot: [Math.PI / 2, 0, 0] });
    block(x - 0.38, 0, z - 0.38, x + 0.38, tall, z + 0.38);
  }
  I.box(0.12, 1.5, 1.5, HX - 0.1, 3.7, 0, { ...IRON, faces: { nx: T.Earth }, lum: 0.75 });
  for (const s of [-1, 1]) I.box(0.1, 0.7, 0.7, HX - 0.09, 3.3, s * 1.6, { ...IRON, faces: { nx: T.Warn } });

  // ---- On his left as he comes in: the desk it's run from
  {
    const z = -4.55;
    I.box(3.6, 0.72, 0.85, -2.2, F + 0.36, z, { c: 0x3b444c, r: 0.5, m: 0.35 });
    for (const x of [-3.4, -2.2, -1.0]) {
      I.box(1.06, 0.5, 0.03, x, F + 0.36, z + 0.432, { c: 0x4d5962, r: 0.45, m: 0.3 });
      I.box(0.3, 0.028, 0.03, x, F + 0.52, z + 0.462, STEEL);
    }
    I.box(3.76, 0.06, 1.0, -2.2, F + 0.75, z, { c: 0x23292e, r: 0.4, m: 0.2 });
    I.box(3.5, 0.05, 0.42, -2.2, F + 0.84, z + 0.2, { c: 0x59636b, r: 0.45, m: 0.3, rot: [0.28, 0, 0] });
    for (let i = 0; i < 3; i++) {
      const x = -3.4 + i * 1.2;
      const s: [number, number, number] = [-0.1, i === 0 ? 0.22 : i === 2 ? -0.22 : 0, 0];
      I.box(0.09, 0.3, 0.09, x, F + 0.92, z - 0.18, IRON);
      I.box(1.02, 0.66, 0.07, x, F + 1.36, z - 0.18, { ...BLACK, rot: s });
      const f = new THREE.PlaneGeometry(0.94, 0.58);
      f.translate(0, 0, 0.043);
      I.add(f, x, F + 1.36, z - 0.18, { tile: [T.Map, T.Wave, T.Text][i], lum: 1.25, rot: s });
      // Keys, in rows, and a few lamps among them
      for (let j = 0; j < 9; j++)
        for (let k = 0; k < 3; k++) {
          const hot = (j * 7 + k * 3 + i) % 8 === 0;
          I.box(0.052, 0.03, 0.05, x - 0.3 + j * 0.075, F + 0.9 - k * 0.026, z + 0.1 + k * 0.09, { ...(hot ? { c: [0xff5a3a, 0x5affa0, 0xffc040][(i + j) % 3], lum: 1.4, blink: LED + ((i * 9 + j) % 10) / 10 } : { c: 0xaeb6ba, r: 0.6 }), rot: [0.28, 0, 0] });
        }
    }
    block(-4.1, 0, z - 0.5, -0.3, F + 0.8, z + 0.5);
    // A chair, pushed back and turned; a mug; a clipboard
    I.add(cyl(0.035, 0.035, 0.4, 10), -1.7, F + 0.24, -3.35, STEEL);
    for (let k = 0; k < 5; k++) I.box(0.32, 0.035, 0.05, -1.7 + Math.cos(k * 1.257) * 0.15, F + 0.06, -3.35 + Math.sin(k * 1.257) * 0.15, { ...IRON, rot: [0, -k * 1.257, 0] });
    I.box(0.48, 0.08, 0.46, -1.7, F + 0.47, -3.35, { c: 0x2a2e36, r: 0.85, rot: [0, 0.7, 0] });
    I.box(0.44, 0.56, 0.07, -1.55, F + 0.86, -3.17, { c: 0x2a2e36, r: 0.85, rot: [-0.12, 0.7, 0] });
    I.add(cyl(0.042, 0.038, 0.1, 16), -0.62, F + 0.83, z + 0.3, { c: 0xd8d2c0, r: 0.4 });
    I.box(0.22, 0.014, 0.3, -3.95, F + 0.79, z + 0.3, { c: 0x8a6a40, r: 0.8, rot: [0, 0.3, 0] });
    I.box(0.18, 0.006, 0.25, -3.95, F + 0.802, z + 0.3, { c: 0xe4e2da, r: 0.9, rot: [0, 0.3, 0] });
  }
  // ---- Along the same side, past it: bottles of coolant, their gauges
  for (let i = 0; i < 4; i++) {
    const x = 1.1 + i * 0.62;
    I.add(cyl(0.25, 0.25, 1.5, 24), x, F + 0.8, -5.05, { c: 0x4a7a9a, r: 0.35, m: 0.4 });
    I.add(ball(0.25, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), x, F + 1.55, -5.05, { c: 0x4a7a9a, r: 0.35, m: 0.4 });
    I.add(cyl(0.05, 0.06, 0.16, 12), x, F + 1.86, -5.05, STEEL);
    I.add(cyl(0.07, 0.07, 0.03, 16), x, F + 1.8, -4.93, { c: 0xe8e4d4, r: 0.4, rot: [Math.PI / 2, 0, 0] });
  }
  I.box(2.6, 0.06, 0.06, 2.03, F + 1.1, -4.76, YELLOW);
  I.box(2.6, 0.08, 0.7, 2.03, F + 0.03, -5.05, IRON);
  I.add(pipe(new THREE.CatmullRomCurve3([V(1.1, F + 1.95, -5.05), V(1.2, F + 2.15, -5.05), V(2.9, F + 2.15, -5.05), V(3.3, F + 2.0, -5.1), V(3.4, F + 0.4, -5.2)]), 26, 0.035, 8), 0, 0, 0, COPPER);
  block(0.75, 0, -5.4, 3.35, F + 1.9, -4.72);

  // ---- On his right: racks, their lamps going, and what's stacked by the door
  for (let i = 0; i < 5; i++) {
    const x = -2.6 + i * 1.0;
    const z = 4.95;
    I.box(0.94, 2.1, 0.75, x, F + 1.05, z, { c: 0x30373e, r: 0.45, m: 0.4, faces: { nz: i === 3 ? T.Dials : T.Rack } });
    I.box(0.98, 0.07, 0.79, x, F + 2.12, z, IRON);
    for (let k = 0; k < 6; k++) I.box(0.028, 0.028, 0.02, x - 0.3 + k * 0.12, F + 1.98, z - 0.382, { c: [0x5affa0, 0x5affa0, 0xffc040, 0xff5a3a][(i + k) % 4], lum: 2.2, blink: LED + ((i * 6 + k) % 11) / 11 });
    I.add(pipe(new THREE.CatmullRomCurve3([V(x, F + 2.1, z + 0.1), V(x, F + 2.35, z + 0.15), V(x + 0.1, 2.72, 5.5)]), 10, 0.05, 8), 0, 0, 0, BLACK);
  }
  block(-3.1, 0, 4.55, 1.9, F + 2.15, 5.4);
  crate(I, -5.1, F, 4.6, 1.05, 0.08);
  crate(I, -6.3, F, 4.4, 0.95, -0.14);
  crate(I, -5.2, F + 0.86, 4.65, 0.75, 0.4, false);
  crate(I, -6.5, F, -4.6, 1.0, 0.2);
  // Lockers, by the desk
  for (let i = 0; i < 3; i++) {
    const x = -5.25 + i * 0.52 - 0.35;
    I.box(0.5, 1.95, 0.5, x, F + 0.98, -5.2, { c: 0x6f7c74, r: 0.55, m: 0.3 });
    I.box(0.44, 1.8, 0.03, x, F + 0.98, -4.94, { c: 0x7e8c84, r: 0.5, m: 0.3 });
    for (let k = 0; k < 4; k++) I.box(0.26, 0.018, 0.02, x, F + 1.55 + k * 0.05, -4.917, BLACK);
    I.box(0.03, 0.14, 0.03, x + 0.16, F + 1.0, -4.912, STEEL);
  }
  block(-5.9, 0, -5.5, -4.3, F + 2, -4.93);
  // An extinguisher, a box for the first aid
  I.add(cyl(0.075, 0.075, 0.42, 18), IN + 0.12, 1.25, 2.75, { c: 0xb01c14, r: 0.35 });
  I.add(cyl(0.025, 0.03, 0.1, 10), IN + 0.12, 1.5, 2.75, BLACK);
  I.box(0.14, 0.34, 0.44, IN + 0.08, 1.6, -2.75, { c: 0xe4e6e4, r: 0.5 });
  I.box(0.02, 0.18, 0.06, IN + 0.158, 1.6, -2.75, { c: 0xc02018, r: 0.5 });
  I.box(0.024, 0.06, 0.18, IN + 0.158, 1.6, -2.75, { c: 0xc02018, r: 0.5 });

  // ================================================================ the leaves of its door

  const leaves = [-1, 1].map((s) => {
    const L = new Lot();
    L.box(0.15, DH - F + 0.03, DW, 0, (DH - F + 0.03) / 2, 0, { ...IRON, faces: { nx: T.Leaf, px: T.Leaf } });
    L.box(0.19, DH - F, 0.07, 0, (DH - F) / 2 + 0.012, -s * (DW / 2 - 0.022), YELLOW);
    L.box(0.17, 0.2, 0.62, 0, 2.35, 0, { c: 0x9fe4ff, lum: 0.8 });
    return L;
  });

  // ================================================================ its light laid on it

  const lamps: Lamp[] = [];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) lamps.push({ p: V(-5.9 + i * 2.95, archY(3.55, A, 4.1) - 0.62, s * 3.4), c: [0.86, 0.93, 1.02], k: 0.78, q: 0.24 });
  lamps.push({ p: V(-2.2, F + 1.4, -3.95), c: [0.35, 1, 0.75], k: 0.34, q: 0.6 });
  for (const y of [-0.95, 0, 0.95]) for (const s of [-1, 1]) lamps.push({ p: V(D.x + s * 0.12, RING_Y + y, 0), c: [1, 1, 1], k: 1.15, q: 0.12, ring: true });
  const outside: Lamp[] = [-1, 1].map((s) => ({ p: V(OUT - 0.85, 3.45, s * 2.55), c: [1.05, 0.72, 0.4] as [number, number, number], k: 2.6, q: 0.32 }));
  /** Is there anything between \`p\` and \`q\`. */
  const blocked = (p: THREE.Vector3, d: THREE.Vector3, far: number): boolean => {
    for (const b of shade) {
      let t0 = 0;
      let t1 = far;
      for (const a of ['x', 'y', 'z'] as const) {
        const i = 1 / (d[a] || 1e-9);
        const u0 = (b.min[a] - p[a]) * i;
        const u1 = (b.max[a] - p[a]) * i;
        t0 = Math.max(t0, Math.min(u0, u1));
        t1 = Math.min(t1, Math.max(u0, u1));
        if (t0 > t1) break;
      }
      if (t0 <= t1 && t0 > 0.02) return true;
    }
    return false;
  };
  const RAYS = [[0.35, 0.75, 0], [-0.35, 0.75, 0.2], [0, 0.6, 0.8], [0.1, 0.6, -0.8], [0.9, 0.45, 0.3], [-0.9, 0.45, -0.3]].map((r) => V(r[0], r[1], r[2]).normalize());
  const lay = (lot: Lot, indoors: boolean, at = V(0, 0, 0)): THREE.BufferGeometry => {
    const n = lot.pos.length / 3;
    const bake = new Float32Array(n * 4);
    const from = new Float32Array(n * 3);
    const p = V(0, 0, 0);
    const m = V(0, 0, 0);
    const d = V(0, 0, 0);
    const w = V(0, 0, 0);
    const e = V(0, 0, 0);
    const near = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      // (a corner shared by faces all looking the one way: worked out once)
      const key = `${lot.pos.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 200))},${lot.nrm.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 20))}`;
      const had = near.get(key);
      if (had !== undefined) {
        for (let k = 0; k < 4; k++) bake[i * 4 + k] = bake[had * 4 + k];
        for (let k = 0; k < 3; k++) from[i * 3 + k] = from[had * 3 + k];
        continue;
      }
      near.set(key, i);
      m.fromArray(lot.nrm, i * 3);
      p.fromArray(lot.pos, i * 3).add(at).addScaledVector(m, 0.03);
      w.set(0, 0.001, 0);
      for (const l of indoors ? lamps : outside) {
        d.subVectors(l.p, p);
        const d2 = d.lengthSq();
        const dist = Math.sqrt(d2);
        d.multiplyScalar(1 / dist);
        const f = (l.k * Math.max(0, (m.dot(d) + 0.18) / 1.18)) / (1 + d2 * l.q);
        if (f < 0.004 || blocked(p, d, dist - 0.15)) continue;
        if (l.ring) bake[i * 4 + 3] += f;
        else for (let k = 0; k < 3; k++) bake[i * 4 + k] += l.c[k] * f;
        w.addScaledVector(d, f);
      }
      if (!indoors) {
        // The moon, and the night all round
        const s = m.dot(SUN);
        if (s > 0 && !blocked(p, SUN, 30)) {
          for (let k = 0; k < 3; k++) bake[i * 4 + k] += [0.62, 0.8, 1.15][k] * s * 0.95;
          w.addScaledVector(SUN, s);
        }
        const g = 0.55 + 0.45 * m.y;
        for (let k = 0; k < 3; k++) bake[i * 4 + k] += [0.1, 0.12, 0.24][k] * g;
      } else for (let k = 0; k < 3; k++) bake[i * 4 + k] += [0.05, 0.06, 0.08][k];
      // How shut in it is: darker in the corners
      let open = 0;
      e.set(Math.abs(m.y) > 0.7 ? 1 : 0, Math.abs(m.y) > 0.7 ? 0 : 1, 0).cross(m).normalize();
      const o = V(0, 0, 0).crossVectors(m, e);
      for (const r of RAYS) {
        d.set(0, 0, 0).addScaledVector(e, r.x).addScaledVector(m, r.y).addScaledVector(o, r.z);
        if (!blocked(p, d, 0.9) && p.y + d.y * 0.7 > (indoors ? F : -0.05)) open++;
      }
      const ao = 0.38 + (0.62 * open) / RAYS.length;
      for (let k = 0; k < 4; k++) bake[i * 4 + k] *= ao;
      w.normalize().multiplyScalar(ao);
      w.toArray(from, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lot.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(lot.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(lot.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(lot.uv, 2));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(lot.aux, 4));
    g.setAttribute('bake', new THREE.BufferAttribute(bake, 4));
    g.setAttribute('bakeDir', new THREE.BufferAttribute(from, 3));
    g.setIndex(lot.idx);
    g.computeBoundingSphere();
    return g;
  };
  const group = new THREE.Group();
  group.position.set(GATE.x, GATE.y, GATE.z);
  const shell = new THREE.Mesh(lay(O, false), mat);
  const inside = new THREE.Mesh(lay(I, true), mat);
  group.add(shell, inside);
  const doors = leaves.map((l, i) => {
    const at = V(-HX - 0.02, F, (i ? 1 : -1) * (DW / 2));
    // (lit as the outside is, on both its sides: it's gone into the wall before he's in to see the back of it)
    const m = new THREE.Mesh(lay(l, false, at), mat);
    m.position.copy(at);
    group.add(m);
    return m;
  });
  const shut = [block(-HX - 0.12, 0, -DW, -HX + 0.1, DH, DW, true, false)];

  // ---- What's in the ring: a sheet of light, turning in on itself; the glow of it in the air; the lamps' over the door
  const disc = new THREE.ShaderMaterial({
    uniforms: { ...u, uFog: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float uT; uniform float uPower; varying vec2 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        float r = length(vP) / ${(RING_R + 0.1).toFixed(2)};
        if (r > 1.0) discard;
        float a = atan(vP.y, vP.x);
        // It opens from the middle out as it comes up
        float open = smoothstep(uPower * 1.25, uPower * 1.25 - 0.3, r) * step(0.01, uPower);
        vec2 q = vec2(cos(a + r * 3.4 - uT * 0.55), sin(a + r * 3.4 - uT * 0.55)) * r;
        float c = n(q * 4.0 + uT * 0.3) * 0.6 + n(q * 9.0 - uT * 0.45) * 0.4;
        float rays = pow(n(vec2(a * 5.0 + r * 2.0, r * 2.0 - uT * 1.4)), 2.0);
        vec3 col = mix(vec3(0.05, 0.32, 0.62), vec3(0.3, 0.86, 1.0), c);
        col = mix(col, vec3(0.92, 1.0, 1.0), smoothstep(0.62, 0.0, r + (c - 0.5) * 0.35) * 0.85 + rays * 0.35);
        col += vec3(0.4, 0.9, 1.0) * smoothstep(0.82, 1.0, r) * (0.5 + 0.5 * rays);
        gl_FragColor = vec4(col, open * (0.95 + 0.05 * c));
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const sheet = new THREE.Mesh(new THREE.CircleGeometry(RING_R + 0.1, 48), disc);
  sheet.rotation.y = -Math.PI / 2;
  sheet.position.set(DAIS.x, RING_Y, 0);
  sheet.renderOrder = 3;
  group.add(sheet);
  /** Light standing in the air: cards that fade off to nothing at their edges. \`kind\`: 0 there always, 1 the ring's, 2 out through the open door. */
  const cards: THREE.BufferGeometry[] = [];
  const card = (w: number, h: number, p: THREE.Vector3, rot: [number, number, number], c: number, k: number, kind: number): void => {
    const g = new THREE.PlaneGeometry(w, h);
    g.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(1, 1, 1)));
    const col = new THREE.Color(c).multiplyScalar(k);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => [col.r, col.g, col.b]).flat(), 3));
    g.setAttribute('kind', new THREE.Float32BufferAttribute([kind, kind, kind, kind], 1));
    g.deleteAttribute('normal');
    cards.push(g);
  };
  card(6.6, 6.6, V(DAIS.x - 0.32, RING_Y, 0), [0, -Math.PI / 2, 0], 0x3ab8ff, 0.42, 1);
  for (const s of [-1, 1]) card(1.5, 1.5, V(OUT - 0.95, 3.6, s * 2.55), [0, -Math.PI / 2, 0], 0xffb060, 0.7, 0);
  card(7.5, 6.5, V(OUT - 0.55, 1.75, 0), [0, -Math.PI / 2, 0], 0x7ad4ff, 0.24, 2);
  const uOpen = { value: 0 };
  const haze = new THREE.Mesh(
    mergeGeometries(cards, false)!,
    new THREE.ShaderMaterial({
      uniforms: { uPower: u.uPower, uOpen },
      vertexShader: 'attribute vec3 color; attribute float kind; uniform float uPower; uniform float uOpen; varying vec2 vQ; varying vec3 vC; void main(){ vQ = uv * 2.0 - 1.0; vC = color * (kind > 1.5 ? uOpen * (0.4 + 0.6 * uPower) : kind > 0.5 ? uPower : 1.0); vec4 p = modelViewMatrix * vec4(position, 1.0); vC *= smoothstep(0.4, 3.0, -p.z); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec2 vQ; varying vec3 vC; void main(){ float r = 1.0 - min(1.0, dot(vQ, vQ)); gl_FragColor = vec4(vC * r * r * r, 1.0); }',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  haze.renderOrder = 4;
  group.add(haze);
  group.updateMatrixWorld(true);

  // What's shot at: the two of them as they stand
  const hit = [shell, inside].map((m) => {
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const h = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: false }));
    quickRay(h);
    return h;
  });

  const L = V(0, 0, 0);
  const local = V(0, 0, 0);
  return {
    group,
    colliders,
    shootables: [...hit, ...doors],
    spill,
    update(t, _dt, open, power) {
      u.uT.value = t;
      u.uPower.value = power * (0.94 + 0.06 * Math.sin(t * 9) * Math.sin(t * 2.3));
      uOpen.value = open;
      doors.forEach((d, i) => (d.position.z = (i ? 1 : -1) * (DW / 2 + (DW + 0.06) * open)));
      shut[0].disabled = open > 0.55;
      inside.visible = open > 0.005;
      sheet.visible = inside.visible && power > 0.005;
    },
    lightAt(p, out, dir, power) {
      local.set(p.x - GATE.x, p.y - GATE.y, p.z - GATE.z);
      if (local.x < OUT - 0.5 || local.x > HX || Math.abs(local.z) > HZ || local.y > 7) return false;
      out.setRGB(0.12, 0.14, 0.17);
      dir.set(0, 0.2, 0);
      for (const l of lamps) {
        L.subVectors(l.p, local);
        const d2 = L.lengthSq();
        const f = (l.k * 0.75 * (l.ring ? power : 1)) / (1 + d2 * l.q);
        out.r += (l.ring ? 0.42 : l.c[0]) * f;
        out.g += (l.ring ? 0.86 : l.c[1]) * f;
        out.b += (l.ring ? 1.15 : l.c[2]) * f;
        dir.addScaledVector(L, f / Math.sqrt(d2 + 0.01));
      }
      return true;
    },
    dispose() {
      map.dispose();
      for (const m of [shell, inside, ...doors, ...hit, sheet, haze]) m.geometry.dispose();
    }
  };
}
