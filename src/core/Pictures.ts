/**
 * The photographs: what hangs on the walls, runs in the papers and plays on
 * the security desks. Nearly all of them are of this game's own people,
 * rooms and vehicles, taken in it; the landscapes were rendered for it. They
 * load with the models, before any level is built, so that whatever draws a
 * poster or a screen can put one straight on its canvas.
 */

const NAMES = [
  // Landscapes and places
  'dunes', 'peaks', 'coast', 'dusk', 'house', 'home', 'fin', 'launch', 'room_a', 'room_b',
  // The staff
  'together', 'newcar', 'thumbsup', 'upperfloor', 'month', 'phone', 'teamwork', 'hang', 'voip',
  // The company, and who it's after
  'todd', 'raid', 'raidtv', 'news', 'ravi', 'him', 'subject', 'chair_sky', 'chair_desk', 'chair_golf', 'chair_cigar',
  // Odds and ends pinned up
  'sandwich', 'stapler', 'strip_a1', 'strip_a2', 'strip_a3', 'strip_b1', 'strip_b2', 'strip_b3',
  // Billboards
  'ad_pump', 'ad_can', 'ad_headset', 'ad_lawyer', 'ad_doughnut', 'ad_jet', 'ad_scrap', 'ad_tie', 'ad_heli', 'ad_camera', 'ad_brake', 'ad_plaster',
  // Every security camera's view, on one sheet
  'cams'
] as const;
export type PictureName = (typeof NAMES)[number];

/** The cameras, in the order they're laid out on the sheet: seven to a row. */
const CAMS = [
  'floorA', 'floorB', 'hallA', 'hallB', 'lobby', 'recov', 'kitchen',
  'desks', 'lab', 'records', 'canteen', 'bay', 'jet1', 'jet2',
  'jet3', 'jet4', 's0', 's1', 's2', 's3', 's4'
] as const;
export type CamName = (typeof CAMS)[number];
const CAM_COLS = 7;
const CAM_ROWS = 3;

const got = new Map<PictureName, HTMLImageElement>();

/** Fetch the lot. One that won't come is only a blank frame: it never holds the game up. */
export function loadPictures(base: string): Promise<void> {
  return Promise.all(
    NAMES.map(async (n) => {
      // (a dropped connection gets another go or two)
      for (const wait of [0, 0.6, 2.5]) {
        if (wait) await new Promise((go) => window.setTimeout(go, wait * 1000));
        const im = new Image();
        im.src = `${base}img/art/${n}.jpg${wait ? `?${wait}` : ''}`;
        try {
          await im.decode();
          got.set(n, im);
          return;
        } catch {
          /* again, or left blank */
        }
      }
    })
  ).then(() => undefined);
}

export interface PictureFit {
  /** Which part of it to keep where it doesn't fit, 0..1 each way; the middle unless said. */
  cx?: number;
  cy?: number;
  /** Closer in than it takes to fill the frame. */
  zoom?: number;
}

function cover(g: CanvasRenderingContext2D, im: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, x: number, y: number, w: number, h: number, o: PictureFit): void {
  const k = Math.max(w / sw, h / sh) * (o.zoom ?? 1);
  const cw = w / k;
  const ch = h / k;
  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, sx + (sw - cw) * (o.cx ?? 0.5), sy + (sh - ch) * (o.cy ?? 0.5), cw, ch, x, y, w, h);
  g.restore();
}

/** What a frame holds if its picture never came: plain grey card. */
function blank(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, '#8b929a');
  gr.addColorStop(1, '#5c636b');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
}

/** Draw a photograph to fill a rectangle, cropped to it, never stretched. */
export function drawPicture(g: CanvasRenderingContext2D, name: PictureName, x: number, y: number, w: number, h: number, o: PictureFit = {}): void {
  const im = got.get(name);
  if (im) cover(g, im, 0, 0, im.naturalWidth, im.naturalHeight, x, y, w, h, o);
  else blank(g, x, y, w, h);
}

/**
 * An advert's board: a product shot at the left of it, as tall as the board,
 * and the paper it was photographed on carried across the rest.
 */
export function drawAdvert(g: CanvasRenderingContext2D, name: PictureName, w: number, h: number, shift = 0): void {
  const im = got.get(name);
  if (!im) return blank(g, 0, 0, w, h);
  const iw = im.naturalWidth;
  const ih = im.naturalHeight;
  g.drawImage(im, iw - 3, 0, 1, ih, 0, 0, w, h);
  g.save();
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, iw - 2, ih, shift, 0, (h * (iw - 2)) / ih, h);
  g.restore();
}

/** Draw what a security camera sees, to fill a rectangle. */
export function drawCam(g: CanvasRenderingContext2D, cam: CamName, x: number, y: number, w: number, h: number, o: PictureFit = {}): void {
  const im = got.get('cams');
  if (!im) return blank(g, x, y, w, h);
  const i = CAMS.indexOf(cam);
  const tw = im.naturalWidth / CAM_COLS;
  const th = im.naturalHeight / CAM_ROWS;
  // (a pixel in from its neighbours on the sheet)
  cover(g, im, (i % CAM_COLS) * tw + 1, Math.floor(i / CAM_COLS) * th + 1, tw - 2, th - 2, x, y, w, h, o);
}

/** The lines of a tube over a screen, and the glass darker towards its corners. */
export function drawTube(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, step = 3): void {
  g.fillStyle = 'rgba(0,0,0,0.14)';
  for (let k = 0; k < h; k += step) g.fillRect(x, y + k, w, 1);
  const gr = g.createRadialGradient(x + w / 2, y + h / 2, h * 0.35, x + w / 2, y + h / 2, w * 0.68);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
}

/** A line of print, made smaller if it has to be to fit the width it's given. `font` has the size as `$`. */
export function printFit(g: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, px: number, font: string): void {
  let s = px;
  g.font = font.replace('$', String(s));
  const wide = g.measureText(text).width;
  if (wide > room) {
    s = Math.max(6, Math.floor((px * room) / wide));
    g.font = font.replace('$', String(s));
  }
  g.fillText(text, x, y);
}
