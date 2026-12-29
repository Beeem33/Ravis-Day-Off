import { drawPicture, printFit } from '../core/Pictures';
import * as THREE from 'three';
import { pottedPlant } from './Foliage';
import { binModel, cabinetModel, chairModel, cupboardModel, deskModel, fridgeModel, microwaveModel, monitorModel, phoneModel, pullStation, returnDeskModel, roundTable, stackChair, vanityModel } from './OfficeModels';
import { mfp, towerCase, waterCoolerDetailed } from './WorkstationProps';

/**
 * OfficeProps — shared set-dressing built from primitives, used by both
 * levels. Everything returns a THREE.Group positioned at its own origin on
 * the floor (y = 0 is the base), so callers just place and rotate it.
 *
 * These are decoration: no colliders and not registered as shoot targets
 * unless the caller does so itself.
 */

const lam = (color: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color });

// Materials are shared across every prop instance — these are the same few
// mass-produced objects repeated across an office, so one material each.
const MAT = {
  darkPlastic: lam(0x24272c),
  midPlastic: lam(0x3c4148),
  chrome: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.8 }),
  fabric: lam(0x2b3138),
  fabricAlt: lam(0x3a3340),
  paper: lam(0xe9e7dd),
  paperDim: lam(0xd8d5c8),
  steel: lam(0x8e959c),
  binGrey: lam(0x44494f)
};

/**
 * Office task chair: five-star castor base, gas cylinder, seat pan, and a
 * reclined back with armrests. Replaces the floating slab the levels used
 * to draw. `seatH` is the top of the seat cushion.
 */
export function officeChair(seatH = 0.46, fabric: THREE.Material = MAT.fabric): THREE.Group {
  return chairModel(seatH, fabric);
}

/** Round mesh-style waste bin with a bit of rubbish poking out. */
export function trashCan(): THREE.Group {
  return binModel();
}

let deadbullMat: THREE.MeshLambertMaterial | null = null;
const deadbullWraps = new Map<number, THREE.CanvasTexture>();

/**
 * The DEADBULL wrap, drawn at `scale` times the prop resolution.
 *
 * The cans on the desks are seen from across a room and 256x128 is plenty.
 * The one Ravi drinks fills a good part of the screen, so it asks for the
 * same art at 4x rather than art of its own — there is one Deadbull in this
 * world and it should be the same can wherever it turns up.
 */
export function deadbullWrap(scale = 1): THREE.CanvasTexture {
  const cached = deadbullWraps.get(scale);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 256 * scale;
  c.height = 128 * scale;
  const g = c.getContext('2d')!;
  // Everything below is authored against the original 256x128 sheet
  g.scale(scale, scale);
  // Silver body with a blue diagonal band, the energy-drink look
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#d9dde2');
  grad.addColorStop(0.5, '#f2f4f6');
  grad.addColorStop(1, '#b9bfc6');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#1a3f8f';
  g.beginPath();
  g.moveTo(0, 18);
  g.lineTo(256, 4);
  g.lineTo(256, 44);
  g.lineTo(0, 58);
  g.closePath();
  g.fill();
  g.fillStyle = '#12306e';
  g.fillRect(0, 96, 256, 32);

  // The bull: on its back, legs in the air, X for an eye
  const bull = (ox: number): void => {
    g.fillStyle = '#c62828';
    g.beginPath(); // body
    g.ellipse(ox + 34, 76, 22, 12, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath(); // head, tipped back
    g.ellipse(ox + 8, 70, 10, 8, -0.4, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#c62828';
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.beginPath(); // four legs straight up
    for (const lx of [22, 32, 42, 52]) {
      g.moveTo(ox + lx, 66);
      g.lineTo(ox + lx + (lx % 20 === 2 ? 4 : -3), 50);
    }
    g.stroke();
    g.beginPath(); // horns
    g.moveTo(ox + 2, 63);
    g.lineTo(ox - 4, 55);
    g.moveTo(ox + 12, 61);
    g.lineTo(ox + 10, 52);
    g.stroke();
    g.strokeStyle = '#f2f4f6'; // dead eye
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(ox + 5, 67);
    g.lineTo(ox + 11, 73);
    g.moveTo(ox + 11, 67);
    g.lineTo(ox + 5, 73);
    g.stroke();
    g.strokeStyle = '#c62828';
  };
  bull(20);
  bull(148);

  g.fillStyle = '#f2f4f6';
  g.font = 'bold 21px Impact, sans-serif';
  g.textAlign = 'center';
  g.fillText('DEADBULL', 64, 40);
  g.fillText('DEADBULL', 192, 38);
  g.fillStyle = '#9fb6e8';
  g.font = 'bold 9px monospace';
  g.fillText('IT GIVES YOU NOTHING', 64, 117);
  g.fillText('IT GIVES YOU NOTHING', 192, 117);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  deadbullWraps.set(scale, tex);
  return tex;
}

function deadbullTexture(): THREE.MeshLambertMaterial {
  if (!deadbullMat) deadbullMat = new THREE.MeshLambertMaterial({ map: deadbullWrap(1) });
  return deadbullMat;
}

/** A tall can of DEADBULL. Origin at the base. */
export function sodaCan(): THREE.Group {
  const g = new THREE.Group();
  const R = 0.05;
  const H = 0.19;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 18), deadbullTexture());
  body.position.y = H / 2 + 0.008;
  g.add(body);
  for (const [y, r] of [[0.004, R * 0.88], [H + 0.01, R * 0.86]] as const) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.016, 18), MAT.chrome);
    cap.position.y = y;
    g.add(cap);
  }
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.005, 0.018), MAT.chrome);
  tab.position.set(0.012, H + 0.021, 0);
  g.add(tab);
  return g;
}

// ------------------------------------------------------------------ reading

const bookMats = new Map<string, THREE.MeshLambertMaterial>();

/**
 * Cover texture for a paperback: a solid spine colour with the title set
 * across it. Cached per title, since the same books repeat around the floor.
 */
function bookCover(title: string, bg: string, ink: string, kicker: string): THREE.MeshLambertMaterial {
  const key = `${title}|${bg}`;
  const hit = bookMats.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 176;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 176);
  // A band and a rule, so it reads as a cover and not a coloured slab
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, 116, 128, 60);
  g.strokeStyle = ink;
  g.lineWidth = 2;
  g.strokeRect(7, 7, 114, 162);
  g.fillStyle = ink;
  g.font = 'bold 15px Georgia, serif';
  g.textAlign = 'center';
  const words = title.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 11) {
      lines.push(line.trim());
      line = w;
    } else line += ' ' + w;
  }
  lines.push(line.trim());
  lines.forEach((l, i) => g.fillText(l, 64, 46 + i * 19));
  g.font = 'italic 9px Georgia, serif';
  g.fillText(kicker, 64, 150);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshLambertMaterial({ map: tex });
  bookMats.set(key, m);
  return m;
}

/**
 * A paperback lying face-up. The cover is on the top face, the rest is
 * page-edge white, so it reads as a book from any angle.
 */
export function book(kind: 'persuade' | 'scamming' | 'comic'): THREE.Group {
  const g = new THREE.Group();
  const spec = {
    persuade: { t: 'HOW TO PERSUADE ANYONE', bg: '#1d3f6e', ink: '#f4e9c8', k: 'closing, every time' },
    scamming: { t: 'THE ART OF SCAMMING', bg: '#6e1d1d', ink: '#f0dfc0', k: 'a practical guide' },
    comic: { t: 'CAPTAIN VOIP', bg: '#d8a13a', ink: '#2a1a52', k: 'issue #12 · hold music!' }
  }[kind];
  const cover = kind === 'comic' ? comicCover() : bookCover(spec.t, spec.bg, spec.ink, spec.k);
  const pages = MAT.paper;
  const W = kind === 'comic' ? 0.17 : 0.14;
  const D = kind === 'comic' ? 0.26 : 0.21;
  const H = kind === 'comic' ? 0.012 : 0.035;
  // Cover on top (+Y), pages everywhere else
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [
    pages, pages, cover, pages, pages, pages
  ]);
  body.position.y = H / 2;
  g.add(body);
  return g;
}

/** A spill of coffee with the cup that made it lying alongside. */
export function spilledCoffee(): THREE.Group {
  const g = new THREE.Group();
  const stainMat = new THREE.MeshLambertMaterial({ color: 0x3b2317, transparent: true, opacity: 0.88 });
  // An irregular puddle: a few overlapping flattened discs
  for (let i = 0; i < 5; i++) {
    const r = 0.09 + Math.random() * 0.13;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 14), stainMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set((Math.random() - 0.5) * 0.22, 0.003 + i * 0.0008, (Math.random() - 0.5) * 0.22);
    disc.scale.set(1, 1 + Math.random() * 0.5, 1);
    g.add(disc);
  }
  // The cup, on its side
  const cupMat = new THREE.MeshLambertMaterial({ color: 0xe4e0d6 });
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.034, 0.1, 12, 1, true), cupMat);
  cup.material.side = THREE.DoubleSide;
  cup.rotation.z = Math.PI / 2;
  cup.rotation.y = Math.random() * Math.PI;
  cup.position.set(0.17, 0.042, -0.04);
  g.add(cup);
  const cupBase = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.008, 12), cupMat);
  cupBase.rotation.z = Math.PI / 2;
  cupBase.position.set(0.216, 0.042, -0.04);
  g.add(cupBase);
  return g;
}

const CHIP_W = 0.17;
const CHIP_H = 0.24;
const CHIP_D = 0.07;
let chipsMats: THREE.Material[] | null = null;

function chipsCanvas(px: number, py: number, draw: (g: CanvasRenderingContext2D) => void): THREE.MeshLambertMaterial {
  const S = 2;
  const c = document.createElement('canvas');
  c.width = px * S;
  c.height = py * S;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.scale(S, S);
  const grad = g.createLinearGradient(0, 0, 0, py);
  grad.addColorStop(0, '#f2a13a');
  grad.addColorStop(1, '#c85f1a');
  g.fillStyle = grad;
  g.fillRect(0, 0, px, py);
  draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = 4;
  return new THREE.MeshLambertMaterial({ map: tex });
}

/**
 * PRINTED CHIPS — the vending-machine snack.
 *
 * Each face gets its own material at its own aspect ratio. A single texture
 * across a BoxGeometry stretches badly, because every face takes the same
 * 0..1 UVs regardless of how differently shaped it is: the 0.07-deep sides
 * were squeezing the whole label into a strip.
 */
export function chipsBox(): THREE.Group {
  if (!chipsMats) {
    // Front: the printer, the crisp, the wordmark. Canvas matches the face.
    const front = chipsCanvas(170, 240, (g) => {
      g.fillStyle = '#4a4a52'; // extruder head
      g.fillRect(60, 26, 50, 26);
      g.beginPath();
      g.moveTo(72, 52);
      g.lineTo(98, 52);
      g.lineTo(90, 74);
      g.lineTo(80, 74);
      g.closePath();
      g.fill();
      g.fillStyle = '#f7dd8a'; // the crisp coming off it
      g.beginPath();
      g.ellipse(85, 108, 46, 28, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#c98a2a';
      g.lineWidth = 3;
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(85 + i * 16, 86);
        g.lineTo(85 + i * 16, 130);
        g.stroke();
      }
      g.fillStyle = '#2a1a10';
      g.textAlign = 'center';
      g.font = 'bold 27px Impact, sans-serif';
      g.fillText('PRINTED', 85, 174);
      g.fillText('CHIPS', 85, 200);
      g.font = 'bold 10px monospace';
      g.fillText('100% EXTRUDED', 85, 219);
      g.fillText('0% POTATO', 85, 232);
    });
    // Back: a nutrition-panel look rather than a mirrored wordmark
    const back = chipsCanvas(170, 240, (g) => {
      g.fillStyle = 'rgba(255,248,235,0.9)';
      g.fillRect(18, 30, 134, 180);
      g.fillStyle = '#2a1a10';
      g.textAlign = 'left';
      g.font = 'bold 13px monospace';
      g.fillText('NUTRITION', 26, 48);
      g.font = '10px monospace';
      const rows = ['Filament .... 41g', 'Salt ........ 2.1g', 'Resin ....... 0.4g', 'Potato ...... 0g', 'Regret ...... 88%'];
      rows.forEach((r, i) => g.fillText(r, 26, 70 + i * 18));
      g.strokeStyle = '#2a1a10';
      g.lineWidth = 1;
      for (let i = 0; i < rows.length; i++) {
        g.beginPath();
        g.moveTo(26, 75 + i * 18);
        g.lineTo(144, 75 + i * 18);
        g.stroke();
      }
      // Barcode
      g.fillStyle = '#111';
      for (let i = 0; i < 22; i++) g.fillRect(30 + i * 5, 168, 1 + (i % 3), 30);
    });
    // Narrow sides and the ends: a plain wrapper with a stripe, no text to squash
    const side = chipsCanvas(70, 240, (g) => {
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(0, 96, 70, 48);
      g.fillStyle = '#2a1a10';
      g.textAlign = 'center';
      g.font = 'bold 10px monospace';
      g.save();
      g.translate(35, 120);
      g.rotate(-Math.PI / 2);
      g.fillText('PRINTED CHIPS', 0, 4);
      g.restore();
    });
    const end = chipsCanvas(170, 70, (g) => {
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(0, 24, 170, 22);
    });
    // BoxGeometry face order: px nx py ny pz nz
    chipsMats = [side, side, end, end, front, back];
  }
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(CHIP_W, CHIP_H, CHIP_D), chipsMats);
  box.position.y = CHIP_H / 2;
  g.add(box);
  return g;
}

/** Broken masonry and twisted rebar, for the hole the truck came through. */
export function rubblePile(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const stone = [lam(0x8d8a80), lam(0x76736a), lam(0x9c988c)];
  for (let i = 0; i < 9; i++) {
    const s = (0.18 + Math.random() * 0.4) * scale;
    const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), stone[i % 3]);
    chunk.position.set((Math.random() - 0.5) * 1.6 * scale, s * 0.5, (Math.random() - 0.5) * 1.2 * scale);
    chunk.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    chunk.scale.y = 0.6 + Math.random() * 0.4;
    g.add(chunk);
  }
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8 + Math.random() * 0.7, 5), lam(0x6b4a35));
    bar.position.set((Math.random() - 0.5) * 1.4 * scale, 0.3 + Math.random() * 0.4, (Math.random() - 0.5) * 1.0 * scale);
    bar.rotation.set(Math.random() * 2, Math.random() * 2, 0.7 + Math.random());
    g.add(bar);
  }
  return g;
}

const artMats = new Map<string, THREE.MeshLambertMaterial>();

/**
 * Framed wall art. Motivational tat for the call floor, plus a few
 * landscapes — the sort of thing bought by the metre for an office.
 */
export function wallArt(
  kind:
    | 'together'
    | 'dial'
    | 'dunes'
    | 'coast'
    | 'peaks'
    | 'house'
    | 'newcar'
    | 'thumbsup'
    | 'ourhome'
    | 'upperfloor'
): THREE.Group {
  const W = kind === 'together' ? 1.7 : kind === 'dial' ? 1.0 : kind === 'newcar' ? 1.3 : kind === 'thumbsup' ? 1.0 : kind === 'ourhome' ? 1.2 : kind === 'upperfloor' ? 0.95 : 1.15;
  const H = kind === 'together' ? 1.05 : kind === 'dial' ? 1.3 : kind === 'newcar' ? 0.92 : kind === 'thumbsup' ? 1.15 : kind === 'ourhome' ? 0.86 : kind === 'upperfloor' ? 1.2 : 0.8;

  let mat = artMats.get(kind);
  if (!mat) {
    const px = Math.round(W * 380);
    const py = Math.round(H * 380);
    const c = document.createElement('canvas');
    c.width = px;
    c.height = py;
    const g = c.getContext('2d')!;

    const LOUD = 'bold $px Impact, "Arial Black", sans-serif';
    const band = (from: number, ground: string): void => {
      g.fillStyle = ground;
      g.fillRect(0, py * from, px, py * (1 - from));
    };
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (kind === 'together') {
      // The floor staff, hand in hand along a parapet
      drawPicture(g, 'together', 0, 0, px, py);
      const shade = g.createLinearGradient(0, 0, 0, py * 0.45);
      shade.addColorStop(0, 'rgba(10,18,34,0.72)');
      shade.addColorStop(1, 'rgba(10,18,34,0)');
      g.fillStyle = shade;
      g.fillRect(0, 0, px, py * 0.45);
      g.fillStyle = '#f7f4ea';
      g.shadowColor = 'rgba(0,0,0,0.55)';
      g.shadowBlur = py * 0.02;
      printFit(g, 'CALL TOGETHER,', px / 2, py * 0.12, px * 0.9, Math.round(py * 0.14), LOUD);
      printFit(g, 'FALL TOGETHER', px / 2, py * 0.27, px * 0.9, Math.round(py * 0.14), LOUD);
    } else if (kind === 'dial') {
      g.fillStyle = '#f6f1e2';
      g.fillRect(0, 0, px, py);
      drawPicture(g, 'phone', px * 0.05, py * 0.31, px * 0.9, py * 0.63);
      g.fillStyle = '#b8271f';
      g.fillRect(0, 0, px, py * 0.035);
      g.fillRect(0, py * 0.965, px, py * 0.035);
      printFit(g, 'DIAL LIKE', px / 2, py * 0.115, px * 0.9, Math.round(py * 0.11), LOUD);
      printFit(g, 'YOU MEAN IT!', px / 2, py * 0.23, px * 0.9, Math.round(py * 0.11), LOUD);
    } else if (kind === 'newcar') {
      // The staff snapshot: somebody beside the car the bonus bought
      g.fillStyle = '#f1ede3';
      g.fillRect(0, 0, px, py);
      drawPicture(g, 'newcar', px * 0.035, py * 0.05, px * 0.93, py * 0.77);
      g.fillStyle = '#2a2e35';
      printFit(g, 'TOP CLOSER — Q3', px / 2, py * 0.91, px * 0.9, Math.round(py * 0.1), LOUD);
    } else if (kind === 'thumbsup') {
      drawPicture(g, 'thumbsup', 0, 0, px, py * 0.85, { cx: 0.45 });
      band(0.85, '#1d232a');
      g.fillStyle = '#f2efe6';
      printFit(g, "ALL IN A DAY'S WORK", px / 2, py * 0.93, px * 0.92, Math.round(py * 0.09), LOUD);
    } else if (kind === 'upperfloor') {
      drawPicture(g, 'upperfloor', 0, 0, px, py * 0.88, { cy: 0.3 });
      band(0.88, '#1b2027');
      g.fillStyle = '#f2efe6';
      printFit(g, 'UPPER FLOOR EMPLOYEE', px / 2, py * 0.943, px * 0.92, Math.round(py * 0.066), LOUD);
    } else if (kind === 'ourhome') {
      // The building itself, on a good day
      drawPicture(g, 'home', 0, 0, px, py * 0.84, { cx: 0.35, cy: 0.35, zoom: 1.06 });
      band(0.84, '#f3eee0');
      g.fillStyle = '#1d232a';
      printFit(g, 'OUR BELOVED HOME', px / 2, py * 0.925, px * 0.92, Math.round(py * 0.1), 'bold $px Georgia, serif');
    } else {
      // Landscapes, and somebody's place in the suburbs: a print in a white mount
      const m = Math.round(py * 0.055);
      g.fillStyle = '#f2efe8';
      g.fillRect(0, 0, px, py);
      drawPicture(g, kind, m, m, px - m * 2, py - m * 2);
      g.strokeStyle = 'rgba(40,36,30,0.35)';
      g.lineWidth = 2;
      g.strokeRect(m - 1, m - 1, px - m * 2 + 2, py - m * 2 + 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    mat = new THREE.MeshLambertMaterial({ map: tex });
    artMats.set(kind, mat);
  }

  const g2 = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.09, H + 0.09, 0.05), lam(0x2b2118));
  g2.add(frame);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  pic.position.z = 0.028;
  g2.add(pic);
  return g2;
}

/**
 * Potted plant (see Foliage.pottedPlant): a tall rubber plant, a bushy
 * peace-lily in flower, or a half-dead one. Radius is roughly 0.24m for
 * 'tall' and 0.2m otherwise, so callers can size colliders.
 */
export function flowerPot(kind: 'tall' | 'bushy' | 'dying' = 'bushy'): THREE.Group {
  return pottedPlant(kind);
}

/**
 * Low waiting-area coffee table: glass top on a wooden frame, with a
 * magazine shelf underneath. 1.0 x 0.55 footprint, 0.42 tall.
 */
export function coffeeTable(): THREE.Group {
  const g = new THREE.Group();
  const W = 1.0;
  const D = 0.55;
  const H = 0.42;
  const wood = lam(0x6f5741);
  // Glass top, sat proud of the frame
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(W, 0.02, D),
    new THREE.MeshStandardMaterial({
      color: 0x9fb6c4, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.42
    })
  );
  top.position.y = H;
  g.add(top);
  // Frame rails round the edge of the glass
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.05, 0.05), wood);
    rail.position.set(0, H - 0.035, sz * (D / 2 - 0.025));
    g.add(rail);
  }
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, D - 0.1), wood);
    rail.position.set(sx * (W / 2 - 0.025), H - 0.035, 0);
    g.add(rail);
  }
  // Legs and a lower shelf
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, H - 0.06, 0.05), wood);
      leg.position.set(sx * (W / 2 - 0.05), (H - 0.06) / 2, sz * (D / 2 - 0.05));
      g.add(leg);
    }
  }
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(W - 0.16, 0.025, D - 0.16), wood);
  shelf.position.y = 0.13;
  g.add(shelf);
  // A couple of magazines fanned on the shelf
  for (let i = 0; i < 3; i++) {
    const mag = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.008, 0.17),
      lam([0xc4553f, 0x3f6ac4, 0xd8c14a][i])
    );
    mag.position.set(-0.18 + i * 0.13, 0.148 + i * 0.009, (i % 2) * 0.05 - 0.02);
    mag.rotation.y = (Math.random() - 0.5) * 0.5;
    g.add(mag);
  }
  return g;
}

/** Office laser printer on a stand: paper tray, output shelf, control panel. */
export function printer(): THREE.Group {
  return mfp();
}

/** Ceiling or wall air vent: louvred grille in a frame. */
export function vent(w = 0.6, h = 0.34): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), lam(0x9aa0a6));
  g.add(frame);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(w - 0.07, h - 0.07, 0.02), lam(0x14181c));
  inner.position.z = 0.012;
  g.add(inner);
  const slats = Math.max(3, Math.floor((h - 0.09) / 0.05));
  for (let i = 0; i < slats; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(w - 0.09, 0.022, 0.03), lam(0x8f959b));
    s.position.set(0, -(h - 0.09) / 2 + 0.025 + i * ((h - 0.09) / slats), 0.02);
    s.rotation.x = -0.5;
    g.add(s);
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 6), MAT.chrome);
      screw.rotation.x = Math.PI / 2;
      screw.position.set((sx * (w - 0.03)) / 2, (sy * (h - 0.03)) / 2, 0.022);
      g.add(screw);
    }
  }
  return g;
}

/** Wall fire alarm: red pull station with a white bar. Purely scenery. */
export function fireAlarm(): THREE.Group {
  return pullStation();
}

/** Breakroom table with four chairs round it. */
export function breakTable(): THREE.Group {
  const g = new THREE.Group();
  g.add(roundTable());
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const c = stackChair();
    c.position.set(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02);
    c.rotation.y = -a + Math.PI / 2;
    g.add(c);
  }
  return g;
}

const snackMats = new Map<string, THREE.Material[]>();

/**
 * Vending snacks. Same six-face treatment as the chips box — every face
 * gets a canvas at its own aspect so nothing stretches.
 */
export function snack(kind: 'nutbar' | 'gumdrops' | 'cakes' | 'jerky'): THREE.Group {
  const spec = {
    nutbar: { w: 0.055, h: 0.19, d: 0.03, bg: '#6b4423', ink: '#f2e2c0', name: 'NUT\nSLAB', sub: 'now with nuts' },
    gumdrops: { w: 0.11, h: 0.16, d: 0.05, bg: '#127a5c', ink: '#eafff4', name: 'GUM\nDROPS', sub: 'chew responsibly' },
    cakes: { w: 0.15, h: 0.1, d: 0.07, bg: '#c2185b', ink: '#ffe9f2', name: 'CUBE\nCAKES', sub: 'six per pack' },
    jerky: { w: 0.1, h: 0.17, d: 0.035, bg: '#5d2f18', ink: '#f7d9a8', name: 'DESK\nJERKY', sub: 'meat-adjacent' }
  }[kind];

  let mats = snackMats.get(kind);
  if (!mats) {
    const face = (px: number, py: number, big: boolean): THREE.MeshLambertMaterial => {
      const c = document.createElement('canvas');
      c.width = Math.max(24, Math.round(px));
      c.height = Math.max(24, Math.round(py));
      const g2 = c.getContext('2d')!;
      g2.fillStyle = spec.bg;
      g2.fillRect(0, 0, c.width, c.height);
      g2.fillStyle = 'rgba(255,255,255,0.14)';
      g2.fillRect(0, c.height * 0.62, c.width, c.height * 0.14);
      if (big) {
        g2.fillStyle = spec.ink;
        g2.textAlign = 'center';
        const lines = spec.name.split('\n');
        const size = Math.min(c.width / 4.4, c.height / 4.2);
        g2.font = `bold ${size.toFixed(0)}px Impact, sans-serif`;
        lines.forEach((l, i) => g2.fillText(l, c.width / 2, c.height * 0.34 + i * size * 1.05));
        g2.font = `${Math.max(6, size * 0.34).toFixed(0)}px monospace`;
        g2.fillText(spec.sub, c.width / 2, c.height * 0.85);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.anisotropy = 4;
      return new THREE.MeshLambertMaterial({ map: tex });
    };
    const K = 2400; // pixels per metre — the labels have to be legible in hand
    const side = face(spec.d * K, spec.h * K, false);
    const end = face(spec.w * K, spec.d * K, false);
    const front = face(spec.w * K, spec.h * K, true);
    mats = [side, side, end, end, front, front];
    snackMats.set(kind, mats);
  }
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(spec.w, spec.h, spec.d), mats);
  box.position.y = spec.h / 2;
  g.add(box);
  return g;
}

/**
 * Lateral file cabinet with real drawer fronts, recessed handles and a top
 * lip — the levels were drawing these as a single blank slab.
 * `w` x `d` footprint, `h` tall, split into `drawers` fronts facing -X — so
 * the bank runs along Z and yaw pi turns the drawers to face +X.
 */
export function fileCabinet(w = 0.6, h = 1.5, d = 2.4, drawers = 4): THREE.Group {
  return cabinetModel(w, h, d, drawers);
}

/**
 * A stack of paperwork that reads as paper: sheets fanned at slightly
 * different angles rather than one solid block, with a clip on top.
 */
export function paperStack(sheets = 7, spread = 0.06): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < sheets; i++) {
    const s = new THREE.Mesh(
      new THREE.BoxGeometry(0.21, 0.0018, 0.288),
      i % 3 === 0 ? MAT.paperDim : MAT.paper
    );
    s.position.set((Math.random() - 0.5) * spread, i * 0.0022, (Math.random() - 0.5) * spread);
    s.rotation.y = (Math.random() - 0.5) * 0.28;
    g.add(s);
  }
  if (Math.random() < 0.5) {
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.004, 0.05), MAT.chrome);
    clip.position.set(-0.07, sheets * 0.0022 + 0.002, -0.1);
    clip.rotation.y = 0.2;
    g.add(clip);
  }
  return g;
}
/** A few sheets scattered flat on the floor, as if swept off a desk. */
export function scatteredPaper(count = 5, radius = 0.8): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * radius;
    const s = new THREE.Mesh(
      new THREE.BoxGeometry(0.21, 0.0016, 0.288),
      Math.random() < 0.3 ? MAT.paperDim : MAT.paper
    );
    s.position.set(Math.cos(a) * r, 0.001 + i * 0.0018, Math.sin(a) * r);
    s.rotation.y = Math.random() * Math.PI;
    s.rotation.z = (Math.random() - 0.5) * 0.05; // a slight curl off the floor
    g.add(s);
  }
  return g;
}


/** The drinks the machines actually stock, and what their cans look like. */
const DRINKS: { name: string; sub: string; body: string; band: string; ink: string }[] = [
  { name: 'DEADBULL', sub: 'IT GIVES YOU NOTHING', body: '#dfe3e8', band: '#1a3f8f', ink: '#f2f4f6' },
  { name: 'DR PUH', sub: '23 MYSTERY FLAVOURS', body: '#7a1d18', band: '#4a0f0c', ink: '#f6e3c8' },
  { name: 'COK', sub: 'THE REAL-ISH THING', body: '#c1121f', band: '#8b0d16', ink: '#fdfdfd' },
  { name: 'BERRY BALLS', sub: 'SPHERICAL FRUIT SODA', body: '#6b2fa0', band: '#431c68', ink: '#f0e2ff' },
  { name: 'LEMN', sub: 'CITRUS ADJACENT', body: '#e0c534', band: '#a8901c', ink: '#3a3208' },
  { name: 'GRAY WATER', sub: 'STILL. VERY STILL.', body: '#9aa6ad', band: '#697680', ink: '#1c2226' }
];

let vendFrontMat: THREE.MeshStandardMaterial | null = null;

/** Front graphic: lit shelves of named product behind the glass. */
function vendingFront(): THREE.MeshStandardMaterial {
  if (vendFrontMat) return vendFrontMat;
  // Drawn at 2x and sampled with NearestFilter: readable up close, and the
  // hard edges give the labels a deliberate pixel-art look rather than a
  // smeared one.
  const S = 2;
  const px = 260 * S;
  const py = 420 * S;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = py;
  const x = c.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  x.scale(S, S);
  x.fillStyle = '#0e1a24';
  x.fillRect(0, 0, px, py);

  // Two shelves of cans up top, snacks in coils below
  const rows = 3;
  const perRow = 4;
  for (let r = 0; r < rows; r++) {
    const shelfY = 26 + r * 92;
    x.fillStyle = '#1d2a35';
    x.fillRect(6, shelfY + 74, px - 12, 6);
    for (let i = 0; i < perRow; i++) {
      const d = DRINKS[(r * perRow + i) % DRINKS.length];
      const cx = 20 + i * 58;
      // Can body
      x.fillStyle = d.body;
      x.fillRect(cx, shelfY, 40, 74);
      x.fillStyle = d.band;
      x.fillRect(cx, shelfY + 26, 40, 26);
      // Silver top and bottom
      x.fillStyle = '#c9ced4';
      x.fillRect(cx, shelfY, 40, 6);
      x.fillRect(cx, shelfY + 68, 40, 6);
      // Name down the can, rotated to fit
      x.save();
      x.translate(cx + 20, shelfY + 39);
      x.rotate(-Math.PI / 2);
      x.fillStyle = d.ink;
      x.textAlign = 'center';
      x.font = 'bold 15px Impact, Arial Black, sans-serif';
      x.fillText(d.name, 0, 5);
      x.restore();
      // Selection code under each slot
      x.fillStyle = '#7f8b95';
      x.font = 'bold 11px monospace';
      x.textAlign = 'center';
      x.fillText(`${String.fromCharCode(65 + r)}${i + 1}`, cx + 20, shelfY + 88);
    }
  }
  // Bottom row: snack bags on coils
  const snackY = 26 + rows * 92;
  x.fillStyle = '#1d2a35';
  x.fillRect(6, snackY + 62, px - 12, 6);
  const bagCols = ['#d2691e', '#6b4423', '#127a5c', '#c2185b'];
  for (let i = 0; i < 4; i++) {
    x.fillStyle = bagCols[i];
    x.fillRect(16 + i * 58, snackY + 6, 44, 54);
    x.fillStyle = 'rgba(255,255,255,0.22)';
    x.fillRect(16 + i * 58, snackY + 6, 44, 12);
    // Coil in front
    x.strokeStyle = '#5d666e';
    x.lineWidth = 2;
    x.beginPath();
    for (let t = 0; t < 8; t++) {
      x.moveTo(16 + i * 58, snackY + 12 + t * 6);
      x.lineTo(60 + i * 58, snackY + 15 + t * 6);
    }
    x.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  vendFrontMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0x2a3f55, emissiveIntensity: 0.65 });
  return vendFrontMat;
}

let vendSideMat: THREE.MeshLambertMaterial | null = null;

/** Branded flank for the machine cabinet. */
function vendingSide(): THREE.MeshLambertMaterial {
  if (vendSideMat) return vendSideMat;
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 840;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.scale(2, 2);
  const grad = g.createLinearGradient(0, 0, 0, 420);
  grad.addColorStop(0, '#243040');
  grad.addColorStop(1, '#161d27');
  g.fillStyle = grad;
  g.fillRect(0, 0, 200, 420);
  g.fillStyle = '#12306e';
  g.fillRect(0, 60, 200, 90);
  g.save();
  g.translate(100, 250);
  g.rotate(-Math.PI / 2);
  g.fillStyle = '#f0f3f6';
  g.textAlign = 'center';
  g.font = 'bold 34px Impact, Arial Black, sans-serif';
  g.fillText('REFRESH-O-MAT', 0, 0);
  g.font = 'bold 13px monospace';
  g.fillStyle = '#9fb6e8';
  g.fillText('COINS · CARD · REGRET', 0, 26);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = 4;
  vendSideMat = new THREE.MeshLambertMaterial({ map: tex });
  return vendSideMat;
}

/**
 * Drinks and snack machine: lit product window with named stock behind
 * glass, a keypad with real buttons, coin slot, card reader, coin return
 * and a delivery flap.
 */
/**
 * The product window's size and where it sits in the machine's own space,
 * so a level builder can stand a breakable pane exactly over it. Kept beside
 * the prop so the two cannot drift apart.
 */
export const VENDING_GLASS = { w: 0.64, h: 1.404, x: -0.15, y: 1.131, z: -0.404 } as const;

export function vendingMachine(): THREE.Group {
  const g = new THREE.Group();
  const W = 1.0;
  const D = 0.78;
  const H = 1.95;
  const side = vendingSide();
  const shell = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [
    side, side, lam(0x1a2029), lam(0x14181c), lam(0x1e2228), lam(0x1a2029)
  ]);
  shell.position.y = H / 2;
  g.add(shell);
  // Kick plate and levelling feet
  const kick = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, 0.09, D - 0.06), lam(0x0d1116));
  kick.position.y = 0.045;
  g.add(kick);

  // Lit product window on the front (-Z)
  const win = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.62, H * 0.7), vendingFront());
  win.position.set(-W * 0.15, H * 0.58, -D / 2 - 0.005);
  win.rotation.y = Math.PI;
  g.add(win);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 0.64, H * 0.72),
    new THREE.MeshStandardMaterial({ color: 0xbfd6e6, transparent: true, opacity: 0.14, roughness: 0.06 })
  );
  glass.position.set(-W * 0.15, H * 0.58, -D / 2 - 0.014);
  glass.rotation.y = Math.PI;
  g.add(glass);
  // A builder that wants this window to be breakable hides this pane and
  // stands a real one in its place — see VENDING_GLASS.
  g.userData.glassPane = glass;
  // Window surround
  for (const [fw, fh, fx, fy] of [
    [W * 0.68, 0.04, -W * 0.15, H * 0.58 + (H * 0.72) / 2],
    [W * 0.68, 0.04, -W * 0.15, H * 0.58 - (H * 0.72) / 2],
    [0.04, H * 0.76, -W * 0.15 - (W * 0.64) / 2, H * 0.58],
    [0.04, H * 0.76, -W * 0.15 + (W * 0.64) / 2, H * 0.58]
  ] as const) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.03), lam(0x2c3138));
    f.position.set(fx, fy, -D / 2 - 0.018);
    g.add(f);
  }

  // Control column: keypad, coin slot, card reader, coin return
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.72, 0.03), lam(0x2c3138));
  pad.position.set(W * 0.33, H * 0.66, -D / 2 - 0.014);
  g.add(pad);
  const codes = ['A', 'B', 'C', '1', '2', '3', '4', '5'];
  codes.forEach((_, i) => {
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.038, 0.014), lam(i < 3 ? 0xb8b23a : 0x9aa1a8));
    btn.position.set(W * 0.28 + (i % 2) * 0.09, H * 0.92 - Math.floor(i / 2) * 0.06, -D / 2 - 0.026);
    g.add(btn);
  });
  const readout = new THREE.Mesh(
    new THREE.BoxGeometry(0.17, 0.06, 0.012),
    new THREE.MeshStandardMaterial({ color: 0x0a1a10, emissive: 0x35ff6a, emissiveIntensity: 1.1 })
  );
  readout.position.set(W * 0.33, H * 0.53, -D / 2 - 0.024);
  g.add(readout);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.012), MAT.chrome);
  slot.position.set(W * 0.36, H * 0.44, -D / 2 - 0.024);
  g.add(slot);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.02), lam(0x1c2026));
  card.position.set(W * 0.31, H * 0.37, -D / 2 - 0.026);
  g.add(card);
  const coinReturn = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.02), lam(0x0d1116));
  coinReturn.position.set(W * 0.32, 0.5, -D / 2 - 0.022);
  g.add(coinReturn);

  // Delivery flap with a rubber lip
  const flap = new THREE.Mesh(new THREE.BoxGeometry(W * 0.58, 0.24, 0.03), lam(0x0d1116));
  flap.position.set(-W * 0.15, 0.3, -D / 2 - 0.016);
  g.add(flap);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.6, 0.03, 0.05), lam(0x25292f));
  lip.position.set(-W * 0.15, 0.43, -D / 2 - 0.02);
  g.add(lip);

  // Lit header
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.94, 0.22, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x12306e, emissive: 0x2b5fd0, emissiveIntensity: 0.9 })
  );
  strip.position.set(0, H - 0.16, -D / 2 - 0.014);
  g.add(strip);
  return g;
}

/** Countertop microwave: door with a window, handle, keypad, vents. */
export function microwave(): THREE.Group {
  return microwaveModel();
}

/** Stainless sink set into a run of counter: bowl, mixer tap, dirty plates. */
export function kitchenSink(): THREE.Group {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bdc2, roughness: 0.28, metalness: 0.85 });
  // Draining board and rim
  const rim = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.03, 0.52), steel);
  rim.position.y = 0.015;
  g.add(rim);
  // Bowl: four walls and a base, so it reads as recessed
  const bw = 0.44;
  const bd = 0.36;
  const bh = 0.17;
  for (const [w, d, x, z] of [
    [bw, 0.02, -0.16, -bd / 2], [bw, 0.02, -0.16, bd / 2],
    [0.02, bd, -0.16 - bw / 2, 0], [0.02, bd, -0.16 + bw / 2, 0]
  ] as const) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, bh, d), steel);
    wall.position.set(x, -bh / 2, z);
    g.add(wall);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.02, bd), steel);
  base.position.set(-0.16, -bh, 0);
  g.add(base);
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 12), lam(0x6e757b));
  drain.position.set(-0.16, -bh + 0.012, 0);
  g.add(drain);
  // Draining grooves on the right half
  for (let i = 0; i < 5; i++) {
    const groove = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.36), lam(0x9aa1a6));
    groove.position.set(0.16 + i * 0.05, 0.028, 0);
    g.add(groove);
  }
  // Mixer tap
  // NOTE: the tap is on -Z, so this whole prop faces +Z. Callers lining it up
  // with a counter have to turn it through 180 relative to the counter's own
  // facing, or the taps end up against the wall.
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.26, 10), steel);
  spout.position.set(-0.16, 0.14, -0.21);
  g.add(spout);
  const neck = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.017, 6, 12, Math.PI / 2), steel);
  neck.position.set(-0.16, 0.27, -0.12);
  neck.rotation.set(0, Math.PI / 2, 0);
  g.add(neck);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.02), steel);
  lever.position.set(-0.07, 0.24, -0.21);
  lever.rotation.z = 0.35;
  g.add(lever);
  // Somebody's washing up, left in the bowl
  const plateMat = lam(0xe8e6de);
  for (let i = 0; i < 3; i++) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.105, 0.014, 16), plateMat);
    plate.position.set(-0.16 + (Math.random() - 0.5) * 0.08, -bh + 0.03 + i * 0.018, (Math.random() - 0.5) * 0.08);
    plate.rotation.z = (Math.random() - 0.5) * 0.25;
    g.add(plate);
  }
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.09, 12), lam(0xb4463c));
  mug.position.set(-0.05, -bh + 0.07, 0.1);
  mug.rotation.z = 1.2;
  g.add(mug);
  return g;
}

/** A run of wall cupboards above a counter. */
export function wallCupboards(width = 1.8): THREE.Group {
  return cupboardModel(width);
}

// ---------------------------------------------------------------- washrooms

const ceramic = new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.22, metalness: 0.04 });

/**
 * Toilet, tank at the back. Built so local -Z is the wall side: place it with
 * the yaw of the wall it stands against and the pan faces out into the room.
 */
export function toilet(): THREE.Group {
  const g = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.18), ceramic);
  tank.position.set(0, 0.72, -0.1);
  g.add(tank);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.04, 0.21), ceramic);
  lid.position.set(0, 1.03, -0.1);
  g.add(lid);
  // Pedestal, narrowing towards the floor the way a real one does
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.42, 12), ceramic);
  foot.position.set(0, 0.21, 0.06);
  g.add(foot);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.2, 16), ceramic);
  bowl.position.set(0, 0.52, 0.08);
  g.add(bowl);
  // Seat ring, with the lid standing up behind it
  const seat = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.028, 8, 20), lam(0xe6e4de));
  seat.rotation.x = Math.PI / 2;
  seat.position.set(0, 0.63, 0.08);
  g.add(seat);
  const seatLid = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.035, 0.42), lam(0xe6e4de));
  seatLid.position.set(0, 0.85, -0.16);
  seatLid.rotation.x = -0.28;
  g.add(seatLid);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.02), MAT.chrome);
  handle.position.set(-0.17, 0.95, 0);
  g.add(handle);
  return g;
}

/** Roll on a wall bracket, mounted at its own origin. */
export function toiletPaper(spare = false): THREE.Group {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), MAT.chrome);
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 14), MAT.paper);
  roll.rotation.z = Math.PI / 2;
  g.add(roll);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.118, 8), lam(0xa78b63));
  core.rotation.z = Math.PI / 2;
  g.add(core);
  // The loose sheet hanging off it, which is most of what sells the shape
  const tail = new THREE.Mesh(
    new THREE.PlaneGeometry(0.1, 0.14),
    new THREE.MeshLambertMaterial({ color: 0xe9e7dd, side: THREE.DoubleSide })
  );
  tail.position.set(0, -0.11, 0.05);
  g.add(tail);
  if (spare) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 14), MAT.paper);
    s.rotation.z = Math.PI / 2;
    s.position.set(0, -0.21, 0);
    g.add(s);
  }
  return g;
}

/**
 * A run of washroom vanity: counter, recessed basins, taps. Local -Z is the
 * wall side.
 */
export function bathroomVanity(width = 1.6, basins = 2): THREE.Group {
  return vanityModel(width, basins);
}

/**
 * Wall mirror. There is no reflection — a real one needs a second render —
 * but a dark, near-smooth metal panel catches the agents' torches the way
 * glass does, and in an unlit washroom that is the whole effect.
 */
export function mirrorPanel(w = 1.5, h = 0.9): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.03), lam(0x9aa1a8));
  g.add(frame);
  // Metalness 0.95 with nothing in the scene to reflect gives a black slab —
  // a mirror-metal reflecting an empty environment reflects nothing. A pale,
  // mostly dielectric surface with a tight clearcoat highlight reads as glass
  // instead, and still catches the torches.
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      color: 0xb9c7cf,
      roughness: 0.08,
      metalness: 0.25,
      emissive: 0x2b3a44,
      emissiveIntensity: 0.5
    })
  );
  glass.position.z = 0.019;
  g.add(glass);
  return g;
}

// ------------------------------------------------------------- break rooms

/** Bottled water cooler: jug, body, two taps and a drip tray. */
export function waterCooler(): THREE.Group {
  return waterCoolerDetailed();
}

/** Kitchen fridge, door on +Z. */
export function fridge(): THREE.Group {
  return fridgeModel();
}

// ------------------------------------------------------------------ office

/** Plain office desk: top, modesty panel and a pedestal of drawers. */
export function officeDesk(w = 1.5): THREE.Group {
  return deskModel(w);
}

const signMats = new Map<string, THREE.MeshLambertMaterial>();

/**
 * The engraved plaque beside a door. Cached per label, because a floor has a
 * lot of doors and most of them say the same few things.
 */
export function roomSign(label: string, sub = ''): THREE.Group {
  const key = label + '|' + sub;
  let mat = signMats.get(key);
  if (!mat) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2c3138';
    g.fillRect(0, 0, 256, 96);
    g.strokeStyle = '#6f7780';
    g.lineWidth = 3;
    g.strokeRect(5, 5, 246, 86);
    g.fillStyle = '#e8e4d8';
    g.textAlign = 'center';
    g.font = 'bold 40px Arial, Helvetica, sans-serif';
    // (a long name is set narrower, not run off the plate)
    g.fillText(label, 128, sub ? 47 : 60, 230);
    if (sub) {
      g.font = '24px Arial, Helvetica, sans-serif';
      g.fillStyle = '#a9b0b8';
      g.fillText(sub, 128, 78, 230);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    mat = new THREE.MeshLambertMaterial({ map: tex });
    signMats.set(key, mat);
  }
  const g2 = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.012), lam(0x22262b));
  g2.add(plate);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.11), mat);
  face.position.z = 0.008;
  g2.add(face);
  return g2;
}

let comicMat: THREE.MeshLambertMaterial | null = null;

/**
 * The comic's cover: one of the staff in a cape and a mask, printed in flat
 * inks and dots, and the title over the top. A block of colour with a title
 * on it reads as a textbook; the figure is what makes it a comic at a
 * glance, which is all you ever get of a prop on a break-room table.
 */
function comicCover(): THREE.MeshLambertMaterial {
  if (comicMat) return comicMat;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 352;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  drawPicture(g, 'voip', 0, 0, 128, 176, { cy: 1 });
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Title, and the strapline in a banner along the bottom
  g.fillStyle = '#d3172c';
  g.fillRect(0, 0, 128, 31);
  g.fillStyle = '#ffe9a8';
  printFit(g, 'CAPTAIN VOIP', 64, 17, 118, 24, 'bold $px Impact, "Arial Black", sans-serif');
  g.fillStyle = '#16326a';
  g.fillRect(0, 158, 128, 18);
  g.fillStyle = '#ffffff';
  printFit(g, 'ISSUE #12 - HOLD MUSIC!', 64, 167.5, 120, 11, 'bold $px Arial, sans-serif');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  comicMat = new THREE.MeshLambertMaterial({ map: tex });
  return comicMat;
}

/** Desk monitor on a stand — dark, because nothing on this floor has power. */
export function deskMonitor(): THREE.Group {
  return monitorModel();
}

/**
 * The killswitch: a brushed-metal USB drive with a black end cap, a red
 * band and a lit LED, every record the company ever kept on it. Metal, so
 * it catches the light against a dark suit. Long axis along +X, the plug at +X.
 */
export function dataDrive(): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.3, metalness: 0.55 });
  const cap = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.4 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc0151c, roughness: 0.45, emissive: 0x3a0000, emissiveIntensity: 1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.25, metalness: 0.85 });
  const led = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 3 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.02, 0.009), shell));
  const end = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0204, 0.0094), cap);
  end.position.x = -0.027;
  g.add(end);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0206, 0.0096), red);
  band.position.x = -0.008;
  g.add(band);
  const plug = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.012, 0.0046), steel);
  plug.position.x = 0.039;
  g.add(plug);
  const dot = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.005, 0.0099), led);
  dot.position.set(0.014, 0.004, 0);
  g.add(dot);
  // A size up on a real one, so it reads from across a desk
  g.scale.setScalar(1.3);
  return g;
}

const plateMats = new Map<string, THREE.MeshLambertMaterial>();

/** The little angled wedge with somebody's name on it, for a desk. */
export function namePlate(name: string, role = ''): THREE.Group {
  let mat = plateMats.get(name);
  if (!mat) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1f242a';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#e8e2d2';
    g.textAlign = 'center';
    g.font = 'bold 30px Georgia, serif';
    g.fillText(name, 128, role ? 30 : 42);
    if (role) {
      g.fillStyle = '#9aa2ab';
      g.font = '18px Georgia, serif';
      g.fillText(role, 128, 52);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    mat = new THREE.MeshLambertMaterial({ map: tex });
    plateMats.set(name, mat);
  }
  const g2 = new THREE.Group();
  const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.075, 0.05), lam(0x2a2f35));
  wedge.position.set(0, 0.038, 0);
  wedge.rotation.x = -0.32;
  g2.add(wedge);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.06), mat);
  face.position.set(0, 0.04, 0.028);
  face.rotation.x = -0.32;
  g2.add(face);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, 0.07), lam(0x22262b));
  foot.position.y = 0.006;
  g2.add(foot);
  return g2;
}

/** Desk phone with a handset across the cradle. */
export function deskPhone(): THREE.Group {
  return phoneModel();
}

/** Tower unit, for under a desk. */
export function pcTower(): THREE.Group {
  return towerCase();
}

/** Interior width of one cubicle, and how far it projects from the wall. */
export const STALL_W = 1.02;
export const STALL_D = 1.34;

/**
 * A complete toilet cubicle, built in its own local space: back open to -Z
 * (that side goes against the wall), opening on +Z, pan inside.
 *
 * Built as one prop on purpose. The first version placed each partition, the
 * front return and the door by arithmetic in world space, and the door ended
 * up hinged so it swung into the neighbouring cubicle — the kind of mistake
 * that is invisible in the numbers and obvious the moment you stand in front
 * of it. Here the whole thing is assembled facing one way and rotated once.
 *
 * `ajar` is how far the door stands open, in radians.
 */
export function toiletStall(ajar = 0.5): THREE.Group {
  const g = new THREE.Group();
  const PANEL = new THREE.MeshLambertMaterial({ color: 0x9fadb4 });
  const DOOR = new THREE.MeshLambertMaterial({ color: 0xb0bcc1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.4, metalness: 0.7 });
  const H = 1.95; // panel height
  const GAP = 0.2; // and how far off the floor they sit
  const T = 0.045;
  const halfW = STALL_W / 2;

  // Side partitions, running back to front
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(T, H, STALL_D), PANEL);
    side.position.set(sx * (halfW + T / 2), GAP + H / 2, 0);
    g.add(side);
    // Foot at the bottom of each partition, like the real ones have
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, GAP, 6), trim);
    foot.position.set(sx * (halfW + T / 2), GAP / 2, -STALL_D / 2 + 0.12);
    g.add(foot);
    const foot2 = foot.clone();
    foot2.position.z = STALL_D / 2 - 0.12;
    g.add(foot2);
  }

  // Front: a short fixed return on the -X side, then the door across the rest
  const RETURN_W = 0.24;
  const ret = new THREE.Mesh(new THREE.BoxGeometry(RETURN_W, H, T), PANEL);
  ret.position.set(-halfW + RETURN_W / 2, GAP + H / 2, STALL_D / 2);
  g.add(ret);

  // Door, hinged at the inboard edge of that return so it swings clear of the
  // opening rather than across the cubicle beside it.
  const leafW = STALL_W - RETURN_W;
  const hinge = new THREE.Group();
  hinge.position.set(-halfW + RETURN_W, 0, STALL_D / 2);
  hinge.rotation.y = -ajar;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, H - 0.1, 0.035), DOOR);
  leaf.position.set(leafW / 2, GAP + (H - 0.1) / 2, 0);
  hinge.add(leaf);
  const knob = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.03), trim);
  knob.position.set(leafW - 0.08, 1.05, 0.03);
  hinge.add(knob);
  g.add(hinge);

  // The pan, back against the wall end
  const pan = toilet();
  pan.position.set(0, 0, -STALL_D / 2 + 0.44);
  g.add(pan);

  // Roll on the -X partition, within reach of the pan
  const tp = toiletPaper(false);
  tp.position.set(-halfW + 0.03, 0.76, -STALL_D / 2 + 0.72);
  tp.rotation.y = Math.PI / 2;
  g.add(tp);

  return g;
}

/**
 * A proper office desk: a main run with a return along one side, which is
 * what an office desk actually looks like and fills a room the way a lone
 * 1.5m slab does not. `side` is which way the return goes, +1 for right.
 */
export function deskWithReturn(w = 1.85, retLen = 1.15, side: 1 | -1 = 1): THREE.Group {
  return returnDeskModel(w, retLen, side);
}
