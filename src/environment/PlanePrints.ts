import * as THREE from 'three';

/**
 * PlanePrints — everything on the boss's plane that's a picture: the cloths,
 * woods and stones, the signs and screens, and his portraits. All drawn on
 * canvases; PlaneKit packs the ones that are printed on things onto a sheet.
 */

// ================================================================ textures

export function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

export function tex(c: HTMLCanvasElement, rx = 1, ry = 1, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Seeded, so the plane comes out the same every time. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Deep navy cut pile, with a small gold lozenge woven into it and a finer one between. */
export function carpetCanvas(): HTMLCanvasElement {
  return canvas(512, 512, (g) => {
    const r = rng(7);
    g.fillStyle = '#1c2438';
    g.fillRect(0, 0, 512, 512);
    g.lineCap = 'round';
    const loz = (x: number, y: number, a: number, col: string, w: number): void => {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y - a);
      g.lineTo(x + a, y);
      g.lineTo(x, y + a);
      g.lineTo(x - a, y);
      g.closePath();
      g.stroke();
    };
    for (let x = 0; x <= 512; x += 128) {
      for (let y = 0; y <= 512; y += 128) {
        loz(x, y, 64, 'rgba(96,112,150,0.34)', 5);
        loz(x, y, 50, 'rgba(12,17,30,0.55)', 4);
        loz(x, y, 15, 'rgba(196,160,88,0.75)', 5);
        loz(x + 64, y + 64, 9, 'rgba(120,136,176,0.5)', 4);
      }
    }
    // The pile, lying this way and that
    for (let i = 0; i < 26000; i++) {
      const l = r();
      g.fillStyle = l < 0.5 ? `rgba(8,11,22,${0.12 + l * 0.4})` : `rgba(130,146,190,${(l - 0.5) * 0.26})`;
      g.fillRect(r() * 512, r() * 512, 1.4, 2.8);
    }
  });
}

/** Walnut veneer, two leaves of it matched down the middle: long dark grain running up, the figure opening out in the heart of it. */
export function walnutCanvas(): HTMLCanvasElement {
  return canvas(512, 512, (g) => {
    const r = rng(11);
    g.fillStyle = '#5a3720';
    g.fillRect(0, 0, 512, 512);
    const leaf = canvas(256, 512, (l) => {
      l.fillStyle = '#5a3720';
      l.fillRect(0, 0, 256, 512);
      // Broad bands of light and dark first, then the grain in them
      for (let i = 0; i < 26; i++) {
        const x = r() * 256;
        const w = 8 + r() * 34;
        const gr = l.createLinearGradient(x - w, 0, x + w, 0);
        const c = r() < 0.55 ? '34,18,9' : '134,86,50';
        gr.addColorStop(0, `rgba(${c},0)`);
        gr.addColorStop(0.5, `rgba(${c},${0.1 + r() * 0.16})`);
        gr.addColorStop(1, `rgba(${c},0)`);
        l.fillStyle = gr;
        l.fillRect(0, 0, 256, 512);
      }
      for (let i = 0; i < 230; i++) {
        const x0 = r() * 280 - 12;
        const swing = 26 * Math.exp(-(((x0 - 40) / 70) ** 2));
        const v = r();
        l.strokeStyle = v < 0.62 ? `rgba(28,14,6,${0.08 + r() * 0.2})` : `rgba(158,106,64,${0.05 + r() * 0.14})`;
        l.lineWidth = 0.5 + r() * 1.7;
        l.beginPath();
        // (once round a sine: the top meets the bottom)
        for (let y = 0; y <= 512; y += 16) {
          const a = (y / 512) * Math.PI * 2;
          const x = x0 + swing * Math.cos(a) + Math.sin(a * 2 + i * 0.05) * 3;
          if (y) l.lineTo(x, y);
          else l.moveTo(x, y);
        }
        l.stroke();
      }
      for (let i = 0; i < 1500; i++) {
        l.fillStyle = `rgba(24,12,5,${r() * 0.3})`;
        l.fillRect(r() * 256, r() * 512, 0.8, 3 + r() * 9);
      }
    });
    g.drawImage(leaf, 0, 0);
    g.save();
    g.translate(512, 0);
    g.scale(-1, 1);
    g.drawImage(leaf, 0, 0);
    g.restore();
  });
}

/** Cream leather: a soft mottle. */
export function leatherCanvas(): HTMLCanvasElement {
  return canvas(128, 128, (g) => {
    const r = rng(3);
    g.fillStyle = '#e8dcc4';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2600; i++) {
      const v = r() < 0.5 ? 'rgba(150,128,96,0.10)' : 'rgba(255,250,240,0.12)';
      g.fillStyle = v;
      const s = 1 + r() * 3;
      g.fillRect(r() * 128, r() * 128, s, s);
    }
  });
}

/** Calacatta: warm white, soft grey drifts through it and a few gold-brown veins, in one big slab with a fine joint round it. */
export function marbleCanvas(): HTMLCanvasElement {
  return canvas(512, 512, (g) => {
    const r = rng(5);
    g.fillStyle = '#e9e6de';
    g.fillRect(0, 0, 512, 512);
    const vein = (w: number, col: string, wander: number, blur: number): void => {
      g.save();
      g.filter = blur ? `blur(${blur}px)` : 'none';
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      let x = r() * 700 - 200;
      let y = -20;
      g.moveTo(x, y);
      while (y < 540) {
        x += 6 + (r() - 0.42) * wander;
        y += 10 + r() * 18;
        g.lineTo(x, y);
      }
      g.stroke();
      g.restore();
    };
    for (let i = 0; i < 9; i++) vein(16 + r() * 40, `rgba(150,150,154,${0.07 + r() * 0.09})`, 34, 9);
    for (let i = 0; i < 8; i++) vein(1.5 + r() * 3, `rgba(128,126,128,${0.16 + r() * 0.2})`, 30, 1.4);
    for (let i = 0; i < 5; i++) vein(0.8 + r() * 1.2, `rgba(158,128,86,${0.16 + r() * 0.2})`, 36, 0.6);
    g.strokeStyle = 'rgba(128,124,116,0.55)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 512, 512);
  });
}

/** The sidewall's lining: warm white cloth, faintly ribbed. */
export function liningCanvas(): HTMLCanvasElement {
  return canvas(128, 128, (g) => {
    const r = rng(9);
    g.fillStyle = '#e4d9c6';
    g.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 4) {
      g.fillStyle = 'rgba(168,152,124,0.1)';
      g.fillRect(x, 0, 1.4, 128);
      g.fillStyle = 'rgba(255,250,240,0.14)';
      g.fillRect(x + 2, 0, 1, 128);
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(170,156,132,${r() * 0.08})`;
      g.fillRect(r() * 128, r() * 128, 1.5, 3);
    }
  });
}

/** A sign, white on navy, or whatever's asked. */
export function signCanvas(lines: string[], bg = '#14213d', fg = '#f2e6c8', w = 512, h = 128): HTMLCanvasElement {
  return canvas(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a75a';
    g.lineWidth = 4;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = Math.floor((h - 30) / lines.length);
    g.font = `bold ${Math.floor(size * 0.72)}px Arial, Helvetica, sans-serif`;
    lines.forEach((l, i) => g.fillText(l, w / 2, 15 + size * (i + 0.5)));
  });
}

/** A grainy security-camera frame of the cabin, green-grey with a timestamp. */
export function cctvCanvas(n: number): HTMLCanvasElement {
  return canvas(256, 160, (g) => {
    const r = rng(20 + n);
    const grd = g.createLinearGradient(0, 0, 0, 160);
    grd.addColorStop(0, '#2c3a33');
    grd.addColorStop(1, '#121a16');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 160);
    // A corridor going away: the vanishing lines and a doorway
    g.strokeStyle = 'rgba(170,200,180,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 160);
    g.lineTo(108, 70);
    g.moveTo(256, 160);
    g.lineTo(148, 70);
    g.moveTo(0, 0);
    g.lineTo(108, 52);
    g.moveTo(256, 0);
    g.lineTo(148, 52);
    g.stroke();
    g.strokeRect(108, 52, 40, 18);
    if (n % 2 === 0) {
      // Somebody in it
      g.fillStyle = 'rgba(30,40,35,0.9)';
      g.fillRect(118 + r() * 30, 88, 14, 40);
      g.beginPath();
      g.arc(125 + r() * 30, 82, 7, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(200,230,210,${r() * 0.12})`;
      g.fillRect(r() * 256, r() * 160, 1, 1);
    }
    g.fillStyle = '#d8f0dc';
    g.font = 'bold 13px monospace';
    g.fillText(`CAM 0${n + 1}  ${['AFT GALLEY', 'SUITE', 'LOUNGE', 'FWD'][n % 4]}`, 8, 18);
    g.fillText('REC ●', 200, 18);
    g.fillText('41,000 FT  03:12:44', 8, 150);
  });
}

/** The cockpit's glass: attitude, the nav map, engine strips. */
export function displayCanvas(): HTMLCanvasElement {
  return canvas(512, 256, (g) => {
    g.fillStyle = '#05070b';
    g.fillRect(0, 0, 512, 256);
    const panel = (x: number, draw: () => void): void => {
      g.save();
      g.translate(x, 0);
      g.strokeStyle = '#2a3340';
      g.lineWidth = 3;
      g.strokeRect(4, 4, 120, 248);
      draw();
      g.restore();
    };
    for (let i = 0; i < 4; i++) {
      panel(i * 128, () => {
        if (i % 2 === 0) {
          // The attitude ball: sky over ground
          g.fillStyle = '#2f7fd9';
          g.fillRect(10, 30, 108, 90);
          g.fillStyle = '#8a5a2b';
          g.fillRect(10, 120, 108, 90);
          g.strokeStyle = '#fff';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(10, 120);
          g.lineTo(118, 120);
          g.stroke();
          g.strokeStyle = '#ffd400';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(34, 120);
          g.lineTo(54, 120);
          g.lineTo(64, 128);
          g.lineTo(74, 120);
          g.lineTo(94, 120);
          g.stroke();
          g.fillStyle = '#9ef';
          g.font = 'bold 14px monospace';
          g.fillText('FL410', 30, 232);
        } else {
          // The nav display: a magenta route on black
          g.strokeStyle = '#e040e0';
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(64, 220);
          g.lineTo(70, 150);
          g.lineTo(52, 90);
          g.lineTo(66, 30);
          g.stroke();
          g.strokeStyle = '#ddd';
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(64, 220, 90, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
          g.fillStyle = '#3f3';
          g.font = 'bold 13px monospace';
          g.fillText('ISLA', 70, 30);
          g.fillText('GS 488', 14, 24);
        }
      });
    }
  });
}

/**
 * A cloud deck's map, from above: soft white puffs with thin gaps of blue
 * between them, tileable (each puff drawn again wherever it crosses an edge).
 */
export function cloudCanvas(seed: number, density: number): HTMLCanvasElement {
  return canvas(512, 512, (g) => {
    const r = rng(seed);
    g.clearRect(0, 0, 512, 512);
    const puff = (x: number, y: number, rad: number, a: number): void => {
      for (const dx of [-512, 0, 512]) {
        for (const dy of [-512, 0, 512]) {
          const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
          gr.addColorStop(0, `rgba(255,255,255,${a})`);
          gr.addColorStop(0.55, `rgba(246,248,252,${a * 0.6})`);
          gr.addColorStop(1, 'rgba(240,244,250,0)');
          g.fillStyle = gr;
          g.beginPath();
          g.arc(x + dx, y + dy, rad, 0, Math.PI * 2);
          g.fill();
        }
      }
    };
    for (let i = 0; i < 140 * density; i++) {
      const x = r() * 512;
      const y = r() * 512;
      const n = 3 + Math.floor(r() * 5);
      for (let k = 0; k < n; k++) puff(x + (r() - 0.5) * 70, y + (r() - 0.5) * 40, 18 + r() * 46, 0.35 + r() * 0.35);
    }
  });
}

// ================================================================ the jokes

const HAND_FONT = '"Comic Sans MS", "Segoe Print", "Bradley Hand", cursive';

/** The boss as his portraits have him: the cap, the beard, a smile he's very pleased with. */
export function bossFace(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = '#d9a57c';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(x + s * r * 0.95, y + r * 0.05, r * 0.18, r * 0.26, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.ellipse(x, y, r, r * 1.12, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#4a2e1c';
  g.beginPath();
  g.ellipse(x, y + r * 0.42, r * 0.98, r * 0.72, 0, 0, Math.PI);
  g.fill();
  g.lineCap = 'round';
  g.strokeStyle = '#8a3026';
  g.lineWidth = r * 0.1;
  g.beginPath();
  g.arc(x + r * 0.1, y + r * 0.36, r * 0.3, 0.25, Math.PI - 0.7);
  g.stroke();
  g.fillStyle = '#1a1a1a';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(x + s * r * 0.36, y - r * 0.06, r * 0.08, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#3a2416';
  g.lineWidth = r * 0.1;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(x + s * r * 0.18, y - r * 0.25);
    g.lineTo(x + s * r * 0.55, y - r * (s > 0 ? 0.38 : 0.3));
    g.stroke();
  }
  g.strokeStyle = '#b07a55';
  g.lineWidth = r * 0.07;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x - r * 0.08, y + r * 0.2);
  g.lineTo(x + r * 0.06, y + r * 0.22);
  g.stroke();
  // The cap: crown, band, peak and its gold badge
  g.fillStyle = '#1c2741';
  g.beginPath();
  g.ellipse(x, y - r * 0.55, r * 1.02, r * 0.62, 0, Math.PI, Math.PI * 2);
  g.fill();
  g.fillRect(x - r * 1.02, y - r * 0.62, r * 2.04, r * 0.16);
  g.beginPath();
  g.ellipse(x + r * 0.2, y - r * 0.48, r * 0.95, r * 0.15, 0, 0, Math.PI);
  g.fill();
  g.fillStyle = '#c9a24a';
  g.fillRect(x - r * 0.15, y - r * 0.98, r * 0.3, r * 0.2);
}

/** A dark suit's shoulders, a white collar and a gold tie, under a face at (x, y) of size r. */
export function bossSuit(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = '#20232b';
  g.beginPath();
  g.ellipse(x, y + r * 2.6, r * 1.9, r * 1.5, 0, Math.PI, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f2f2ee';
  g.beginPath();
  g.moveTo(x - r * 0.45, y + r * 1.15);
  g.lineTo(x + r * 0.45, y + r * 1.15);
  g.lineTo(x, y + r * 1.9);
  g.fill();
  g.fillStyle = '#c9a24a';
  g.beginPath();
  g.moveTo(x - r * 0.12, y + r * 1.2);
  g.lineTo(x + r * 0.12, y + r * 1.2);
  g.lineTo(x + r * 0.16, y + r * 2.0);
  g.lineTo(x, y + r * 2.2);
  g.lineTo(x - r * 0.16, y + r * 2.0);
  g.fill();
}

/** Ravi, as a photo on somebody's wall: brown, short black hair, a worried look, his blue shirt. */
export function raviFace(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = '#7fa6d6';
  g.beginPath();
  g.ellipse(x, y + r * 2.5, r * 1.8, r * 1.4, 0, Math.PI, Math.PI * 2);
  g.fill();
  g.fillStyle = '#8a5c3b';
  g.fillRect(x - r * 0.3, y + r * 0.8, r * 0.6, r * 0.5);
  g.beginPath();
  g.ellipse(x, y, r * 0.9, r * 1.08, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#141010';
  g.beginPath();
  g.ellipse(x, y - r * 0.55, r * 0.92, r * 0.55, 0, Math.PI, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1a1a1a';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(x + s * r * 0.33, y - r * 0.02, r * 0.08, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#1a1210';
  g.lineWidth = r * 0.09;
  g.lineCap = 'round';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(x + s * r * 0.15, y - r * 0.3);
    g.lineTo(x + s * r * 0.5, y - r * 0.22);
    g.stroke();
  }
  g.strokeStyle = '#4a2a1a';
  g.beginPath();
  g.arc(x, y + r * 0.62, r * 0.22, Math.PI + 0.5, Math.PI * 2 - 0.5);
  g.stroke();
}

/** A gilt-framed portrait of the boss for the corridor, with its little brass caption. */
export function portraitCanvas(kind: 'baby' | 'golf' | 'board' | 'nap', caption: string): HTMLCanvasElement {
  return canvas(256, 320, (g) => {
    const bg: Record<typeof kind, [string, string]> = { baby: ['#bcd8f0', '#e8f2fb'], golf: ['#8fc4ef', '#4e9a3c'], board: ['#5a1420', '#2a0a10'], nap: ['#e9dcc0', '#c9b48e'] };
    const gr = g.createLinearGradient(0, 0, 0, 270);
    gr.addColorStop(0, bg[kind][0]);
    gr.addColorStop(1, bg[kind][1]);
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 270);
    if (kind === 'baby') {
      // Head and shoulders, formal
      bossSuit(g, 128, 130, 34);
      bossFace(g, 128, 130, 40);
    } else if (kind === 'golf') {
      // On the course, a club over his shoulder
      bossSuit(g, 120, 118, 30);
      bossFace(g, 120, 118, 30);
      g.strokeStyle = '#c9ccd2';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(150, 150);
      g.lineTo(196, 52);
      g.stroke();
    } else if (kind === 'board') {
      // At the head of the table
      g.fillStyle = '#3a2416';
      g.fillRect(0, 196, 256, 74);
      bossSuit(g, 128, 118, 30);
      bossFace(g, 128, 118, 32);
    } else {
      // At his desk
      g.fillStyle = '#5a3a20';
      g.fillRect(0, 190, 256, 80);
      bossSuit(g, 128, 122, 30);
      bossFace(g, 128, 122, 32);
    }
    g.fillStyle = '#e8d9a8';
    g.fillRect(0, 270, 256, 50);
    g.fillStyle = '#3a2a10';
    g.font = 'bold 17px Georgia';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const words = caption.split('|');
    words.forEach((w, i) => g.fillText(w, 128, 295 + (i - (words.length - 1) / 2) * 19));
  });
}

/** Paper with lines of print on it: a notice, a certificate, the rules. */
export function noticeCanvas(title: string, lines: string[], o: { w?: number; h?: number; bg?: string; fg?: string; accent?: string; hand?: boolean } = {}): HTMLCanvasElement {
  const w = o.w ?? 384;
  const h = o.h ?? 512;
  return canvas(w, h, (g) => {
    g.fillStyle = o.bg ?? '#f4ecd6';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = o.accent ?? '#9a7a30';
    g.lineWidth = 6;
    g.strokeRect(12, 12, w - 24, h - 24);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = o.accent ?? '#7a1a1a';
    g.font = `bold ${Math.round(w / 11)}px ${o.hand ? HAND_FONT : 'Georgia'}`;
    const at = Math.max(h * 0.14, w / 22 + 26);
    g.fillText(title, w / 2, at);
    g.fillStyle = o.fg ?? '#222';
    const size = Math.min(Math.round(w / 15), Math.floor((h * 0.74) / lines.length) - 6);
    g.font = `${o.hand ? '' : 'bold '}${size}px ${o.hand ? HAND_FONT : 'Arial, Helvetica, sans-serif'}`;
    const top = Math.max(h * 0.26, at + w / 22 + 4);
    const step = (h * 0.94 - top) / lines.length;
    lines.forEach((l, i) => g.fillText(l, w / 2, top + step * (i + 0.5)));
  });
}

/** The conference room's whiteboard: the plan, in marker. */
export function whiteboardCanvas(): HTMLCanvasElement {
  return canvas(512, 320, (g) => {
    g.fillStyle = '#f6f8f6';
    g.fillRect(0, 0, 512, 320);
    g.lineCap = 'round';
    g.fillStyle = '#1d3f9a';
    g.font = 'bold 34px ' + HAND_FONT;
    g.fillText('ISLA — ARRIVAL 06:40', 22, 48);
    g.fillStyle = '#222';
    g.font = '27px ' + HAND_FONT;
    g.fillText('1. Wheels down, fuel', 34, 98);
    g.fillText('2. Cars to the compound', 34, 140);
    g.fillText('3. Transfers by noon', 34, 182);
    g.fillText('4. Crew stays aboard', 34, 224);
    // A stick man with a knife, circled, and "HIM"
    g.strokeStyle = '#222';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(410, 120, 16, 0, Math.PI * 2);
    g.moveTo(410, 136);
    g.lineTo(410, 186);
    g.moveTo(410, 150);
    g.lineTo(384, 170);
    g.moveTo(410, 150);
    g.lineTo(440, 140);
    g.moveTo(410, 186);
    g.lineTo(392, 222);
    g.moveTo(410, 186);
    g.lineTo(428, 222);
    g.stroke();
    g.strokeStyle = '#d02020';
    g.beginPath();
    g.ellipse(410, 165, 58, 82, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#d02020';
    g.font = 'bold 30px ' + HAND_FONT;
    g.fillText('HIM', 382, 286);
  });
}

/** A wanted poster for Ravi: the reward is insulting. */
export function wantedCanvas(): HTMLCanvasElement {
  return canvas(256, 340, (g) => {
    g.fillStyle = '#e9d7a8';
    g.fillRect(0, 0, 256, 340);
    g.fillStyle = '#3a2410';
    g.textAlign = 'center';
    g.font = 'bold 50px Georgia';
    g.fillText('WANTED', 128, 58);
    g.fillStyle = '#bfd3ea';
    g.fillRect(48, 76, 160, 150);
    raviFace(g, 128, 140, 40);
    g.fillStyle = '#3a2410';
    g.font = 'bold 30px Georgia';
    g.fillText('RAVI', 128, 262);
    g.font = 'bold 17px Georgia';
    g.fillText('REWARD: $500,000', 128, 300);
  });
}

/** One of those posters: a big word, a picture, a line of wisdom. This one's a shark. */
export function ambitionCanvas(): HTMLCanvasElement {
  return canvas(320, 400, (g) => {
    g.fillStyle = '#060606';
    g.fillRect(0, 0, 320, 400);
    const gr = g.createLinearGradient(0, 30, 0, 270);
    gr.addColorStop(0, '#2e6ea8');
    gr.addColorStop(1, '#0a2846');
    g.fillStyle = gr;
    g.fillRect(30, 30, 260, 240);
    g.strokeStyle = '#d8d8d8';
    g.lineWidth = 2;
    g.strokeRect(30, 30, 260, 240);
    // The fin, and the little boat it's going for
    g.fillStyle = '#5a6874';
    g.beginPath();
    g.moveTo(120, 200);
    g.quadraticCurveTo(150, 120, 196, 106);
    g.quadraticCurveTo(180, 150, 200, 200);
    g.fill();
    g.fillStyle = '#c94a2a';
    g.fillRect(232, 186, 40, 10);
    g.fillStyle = '#ffffff';
    g.fillRect(250, 168, 3, 18);
    g.strokeStyle = '#9cc4e4';
    g.beginPath();
    g.moveTo(30, 200);
    g.lineTo(290, 200);
    g.stroke();
    g.fillStyle = '#f0f0f0';
    g.textAlign = 'center';
    g.font = '34px Georgia';
    g.fillText('A M B I T I O N', 160, 318);
  });
}

/** A dartboard's face. */
export function dartboardCanvas(): HTMLCanvasElement {
  return canvas(256, 256, (g) => {
    const c = 128;
    g.fillStyle = '#111';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * Math.PI * 2 - Math.PI / 20;
      const a1 = a0 + Math.PI / 10;
      for (const [r0, r1, cols] of [[0, 120, ['#151515', '#efe3c4']], [70, 78, ['#c02020', '#1a7a2a']], [112, 120, ['#c02020', '#1a7a2a']]] as [number, number, string[]][]) {
        g.fillStyle = cols[i % 2];
        g.beginPath();
        g.arc(c, c, r1, a0, a1);
        g.arc(c, c, r0, a1, a0, true);
        g.fill();
      }
    }
    g.fillStyle = '#1a7a2a';
    g.beginPath();
    g.arc(c, c, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c02020';
    g.beginPath();
    g.arc(c, c, 6, 0, Math.PI * 2);
    g.fill();
  });
}

/** Ravi's photo, pinned up for the darts, his name on it in red marker. */
export function raviPhotoCanvas(): HTMLCanvasElement {
  return canvas(128, 160, (g) => {
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, 128, 160);
    g.fillStyle = '#bcd0e6';
    g.fillRect(8, 8, 112, 112);
    raviFace(g, 64, 62, 26);
    g.fillStyle = '#d01818';
    g.font = 'bold 26px ' + HAND_FONT;
    g.textAlign = 'center';
    g.fillText('RAVI', 64, 148);
  });
}

/** A lit sign: glowing letters on nothing, for an additive plane. */
export function neonCanvas(lines: string[], color: string, w = 512, h = 128): HTMLCanvasElement {
  return canvas(w, h, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = Math.floor((h - 16) / lines.length);
    g.font = `bold ${Math.floor(size * 0.78)}px "Brush Script MT", "Segoe Script", ${HAND_FONT}`;
    for (const [blur, col] of [[24, color], [10, color], [0, '#fff4fb']] as [number, string][]) {
      g.shadowColor = color;
      g.shadowBlur = blur;
      g.fillStyle = col;
      lines.forEach((l, i) => g.fillText(l, w / 2, 8 + size * (i + 0.5)));
    }
  });
}

/** signCanvas, but the lettering shrinks to fit the width when the words are long. */
export function fitSign(lines: string[], bg = '#14213d', fg = '#f2e6c8', w = 512, h = 128): HTMLCanvasElement {
  return canvas(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a75a';
    g.lineWidth = 4;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = Math.floor((h - 30) / lines.length);
    const font = (px: number): string => `bold ${px}px Arial, Helvetica, sans-serif`;
    let px = Math.floor(size * 0.72);
    g.font = font(px);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if (widest > w - 36) px = Math.floor((px * (w - 36)) / widest);
    g.font = font(px);
    lines.forEach((l, i) => g.fillText(l, w / 2, 15 + size * (i + 0.5)));
  });
}

/** A yellow sticky note in biro. */
export function stickyCanvas(lines: string[]): HTMLCanvasElement {
  return canvas(128, 128, (g) => {
    g.fillStyle = '#f7e86a';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#e8d84a';
    g.fillRect(0, 0, 128, 14);
    g.fillStyle = '#1a2a6a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = Math.min(22, Math.floor(100 / lines.length) - 2);
    g.font = `${size}px ${HAND_FONT}`;
    lines.forEach((l, i) => g.fillText(l, 64, 22 + ((i + 0.5) * 100) / lines.length));
  });
}

/** Text round a mug: white china, one line in black. */
export function mugCanvas(text: string): HTMLCanvasElement {
  return canvas(256, 64, (g) => {
    g.fillStyle = '#fbfbf8';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#1a1a1a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 15px Arial';
    g.fillText(text, 64, 32);
    g.fillText(text, 192, 32);
  });
}

/** The pips on a die (the same three on every face, nobody's counting). */
export function diceCanvas(): HTMLCanvasElement {
  return canvas(64, 64, (g) => {
    g.fillStyle = '#f6f2ff';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#c01a6a';
    for (const [x, y] of [[16, 16], [32, 32], [48, 48]]) {
      g.beginPath();
      g.arc(x, y, 6, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** The onyx behind the bar, lit through: honey and amber in slow clouds, white seams, dimmer toward its edges. */
export function onyxCanvas(w = 1024, h = 256): HTMLCanvasElement {
  return canvas(w, h, (g) => {
    const r = rng(63);
    g.fillStyle = '#c46a1c';
    g.fillRect(0, 0, w, h);
    g.save();
    g.filter = 'blur(14px)';
    for (let i = 0; i < 60; i++) {
      g.fillStyle = ['rgba(255,190,96,0.3)', 'rgba(140,58,12,0.34)', 'rgba(255,222,150,0.24)', 'rgba(92,34,8,0.28)'][i % 4];
      g.beginPath();
      g.ellipse(r() * w, r() * h, 40 + r() * 130, 14 + r() * 34, (r() - 0.5) * 0.9, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = i % 3 ? `rgba(255,232,180,${0.12 + r() * 0.2})` : `rgba(88,32,8,${0.16 + r() * 0.2})`;
      g.lineWidth = 0.7 + r() * 2.4;
      g.beginPath();
      let x = -20;
      let y = r() * h;
      g.moveTo(x, y);
      while (x < w + 20) {
        x += 20 + r() * 30;
        y += (r() - 0.5) * 30;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    const v = g.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, 'rgba(40,14,2,0.5)');
    v.addColorStop(0.3, 'rgba(40,14,2,0.06)');
    v.addColorStop(0.62, 'rgba(40,14,2,0.04)');
    v.addColorStop(1, 'rgba(40,14,2,0.55)');
    g.fillStyle = v;
    g.fillRect(0, 0, w, h);
    for (const s of [0, 1]) {
      const e = g.createLinearGradient(s ? w : 0, 0, s ? w - 120 : 120, 0);
      e.addColorStop(0, 'rgba(30,10,2,0.6)');
      e.addColorStop(1, 'rgba(30,10,2,0)');
      g.fillStyle = e;
      g.fillRect(0, 0, w, h);
    }
  });
}

/** The lounge's ceiling: a night sky in fibre optics, on near-black blue. Tiles end to end. */
export function starsCanvas(): HTMLCanvasElement {
  return canvas(512, 512, (g) => {
    const r = rng(404);
    g.fillStyle = '#070b1a';
    g.fillRect(0, 0, 512, 512);
    g.save();
    g.filter = 'blur(26px)';
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? 'rgba(52,62,128,0.3)' : 'rgba(86,52,112,0.2)';
      g.beginPath();
      g.ellipse(120 + r() * 272, 150 + r() * 212, 40 + r() * 60, 16 + r() * 30, 0.6, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    for (let i = 0; i < 300; i++) {
      const b = r() ** 3;
      const x = 6 + r() * 500;
      const y = 6 + r() * 500;
      g.fillStyle = ['#ffffff', '#cfdcff', '#ffe9c8'][i % 3];
      g.globalAlpha = 0.45 + b * 0.55;
      g.beginPath();
      g.arc(x, y, 0.8 + b * 1.9, 0, Math.PI * 2);
      g.fill();
      if (b > 0.5) {
        g.globalAlpha = 0.16;
        g.beginPath();
        g.arc(x, y, 6, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  });
}

/** Banks of switches, guards and annunciators: the flight deck's overhead panel, and its side panels. */
export function switchesCanvas(w: number, h: number, seed: number): HTMLCanvasElement {
  return canvas(w, h, (g) => {
    const r = rng(seed);
    g.fillStyle = '#3c4148';
    g.fillRect(0, 0, w, h);
    const cols = Math.max(2, Math.round(w / 128));
    const rows = Math.max(2, Math.round(h / 96));
    for (let c = 0; c < cols; c++) {
      for (let q = 0; q < rows; q++) {
        const x = (c * w) / cols + 5;
        const y = (q * h) / rows + 5;
        const pw = w / cols - 10;
        const ph = h / rows - 10;
        g.fillStyle = '#4a5058';
        g.fillRect(x, y, pw, ph);
        g.strokeStyle = 'rgba(220,226,232,0.4)';
        g.lineWidth = 1;
        g.strokeRect(x + 3.5, y + 3.5, pw - 7, ph - 7);
        g.fillStyle = 'rgba(235,238,240,0.85)';
        g.font = 'bold 9px Arial';
        g.textAlign = 'center';
        g.fillText(['ELEC', 'HYD', 'FUEL', 'AIR', 'ANTI ICE', 'ENG', 'APU', 'CABIN', 'LIGHTS', 'OXY'][Math.floor(r() * 10)], x + pw / 2, y + 14);
        const kind = r();
        const n = 3 + Math.floor(r() * 2);
        for (let i = 0; i < n; i++) {
          const sx = x + ((i + 0.5) * pw) / n;
          const sy = y + ph * 0.6;
          if (kind < 0.45) {
            // Lit push-buttons: a green or amber legend in some
            g.fillStyle = '#15171a';
            g.fillRect(sx - 9, sy - 12, 18, 22);
            const lit = r();
            g.fillStyle = lit < 0.3 ? '#5fe08a' : lit < 0.4 ? '#ffb83a' : lit < 0.75 ? '#e8eef2' : '#30353a';
            g.fillRect(sx - 7, sy - 9, 14, 6);
            g.fillStyle = '#30353a';
            g.fillRect(sx - 7, sy, 14, 6);
          } else if (kind < 0.8) {
            // Toggles
            g.fillStyle = '#15171a';
            g.beginPath();
            g.arc(sx, sy, 7, 0, Math.PI * 2);
            g.fill();
            g.strokeStyle = '#d5dade';
            g.lineWidth = 4;
            g.beginPath();
            g.moveTo(sx, sy);
            g.lineTo(sx, sy + (r() < 0.7 ? -10 : 10));
            g.stroke();
          } else {
            // A rotary, its line up
            g.fillStyle = '#121416';
            g.beginPath();
            g.arc(sx, sy, 10, 0, Math.PI * 2);
            g.fill();
            g.strokeStyle = '#eef2f4';
            g.lineWidth = 2;
            const a = r() * 5;
            g.beginPath();
            g.moveTo(sx, sy);
            g.lineTo(sx + Math.sin(a) * 9, sy - Math.cos(a) * 9);
            g.stroke();
          }
        }
      }
    }
  });
}

/** An oven's controls: its little green display, its keys. */
export function ovenCanvas(): HTMLCanvasElement {
  return canvas(256, 48, (g) => {
    g.fillStyle = '#1d2024';
    g.fillRect(0, 0, 256, 48);
    g.fillStyle = '#06130c';
    g.fillRect(12, 9, 84, 30);
    g.fillStyle = '#6dffa8';
    g.font = 'bold 22px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('175°C', 54, 25);
    for (let i = 0; i < 5; i++) {
      g.fillStyle = '#4b5057';
      g.fillRect(112 + i * 27, 12, 20, 24);
      g.fillStyle = i === 1 ? '#6dffa8' : '#c4c9ce';
      g.fillRect(118 + i * 27, 17, 8, 4);
    }
  });
}

/** A gauge: white face, black figures, a needle. */
export function gaugeCanvas(): HTMLCanvasElement {
  return canvas(64, 64, (g) => {
    g.fillStyle = '#f4f2ea';
    g.beginPath();
    g.arc(32, 32, 31, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#1b1e21';
    g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) {
      const a = 2.4 + (i / 8) * 4.5;
      g.beginPath();
      g.moveTo(32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28);
      g.lineTo(32 + Math.cos(a) * 21, 32 + Math.sin(a) * 21);
      g.stroke();
    }
    g.strokeStyle = '#c02018';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(32, 32);
    g.lineTo(48, 16);
    g.stroke();
  });
}

/** Magazine covers: the business weeklies he's on the front of. */
export function magazineCanvas(n: number): HTMLCanvasElement {
  return canvas(168, 224, (g) => {
    const [bg, ink, name, line] = [
      ['#a81c20', '#ffffff', 'PROFIT', 'MAN OF THE YEAR'],
      ['#123a6b', '#f4d58a', 'JET SET', 'HIS OTHER PLANE'],
      ['#e6b93a', '#201a10', 'CIGAR', '50 TO SMOKE NOW'],
      ['#22262b', '#e9e4d8', 'BOSS', 'WHY HE SLEEPS WELL']
    ][n % 4];
    g.fillStyle = bg;
    g.fillRect(0, 0, 168, 224);
    bossSuit(g, 84, 116, 30);
    bossFace(g, 84, 116, 32);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.font = 'bold 40px Georgia';
    g.fillText(name, 84, 44);
    g.font = 'bold 14px Arial';
    g.fillText(line, 84, 212);
  });
}

/** Wine and spirit labels, four of them in a row to wrap round bottles. */
export function labelCanvas(n: number): HTMLCanvasElement {
  return canvas(128, 96, (g) => {
    const [bg, ink, a, b] = [
      ['#efe6cf', '#2a1a10', 'CHÂTEAU', 'du Patron'],
      ['#15181c', '#d8b25a', 'RESERVE', '30 YEARS'],
      ['#f4f1ea', '#7a1420', 'GRAND CRU', '1998'],
      ['#1c3a2a', '#e8dcae', 'OLD HQ', 'London Dry']
    ][n % 4];
    g.fillStyle = bg;
    g.fillRect(0, 0, 128, 96);
    g.strokeStyle = ink;
    g.lineWidth = 3;
    g.strokeRect(6, 6, 116, 84);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.font = 'bold 19px Georgia';
    g.fillText(a, 64, 44);
    g.font = 'italic 16px Georgia';
    g.fillText(b, 64, 68);
  });
}

/** The lounge's rug: midnight blue, fans in old gold laid over each other like scales. */
export function rugCanvas(): HTMLCanvasElement {
  return canvas(512, 512, (g) => {
    const r = rng(88);
    g.fillStyle = '#141b30';
    g.fillRect(0, 0, 512, 512);
    const R = 64;
    for (let row = 9; row >= -1; row--) {
      for (let c = -1; c <= 4; c++) {
        const x = c * R * 2 + (row % 2 ? R : 0);
        const y = row * R;
        g.fillStyle = row % 2 ? '#161e35' : '#121829';
        g.beginPath();
        g.arc(x, y + R, R, Math.PI, Math.PI * 2);
        g.fill();
        for (let i = 0; i < 4; i++) {
          g.strokeStyle = ['rgba(190,150,78,0.7)', 'rgba(74,92,140,0.45)', 'rgba(74,92,140,0.35)', 'rgba(190,150,78,0.45)'][i];
          g.lineWidth = i ? 2.2 : 3.4;
          g.beginPath();
          g.arc(x, y + R, R - 2 - i * 15, Math.PI, Math.PI * 2);
          g.stroke();
        }
      }
    }
    for (let i = 0; i < 24000; i++) {
      const l = r();
      g.fillStyle = l < 0.55 ? `rgba(6,8,18,${0.1 + l * 0.35})` : `rgba(140,154,196,${(l - 0.55) * 0.24})`;
      g.fillRect(r() * 512, r() * 512, 1.4, 2.6);
    }
  });
}
