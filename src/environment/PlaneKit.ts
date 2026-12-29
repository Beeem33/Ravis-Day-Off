import { drawPicture } from '../core/Pictures';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from '../core/RoundedBoxGeometry';
import { LabKit, cutPrint, kitFinishes, packSheet, type Draw, type Finish, type KitSet, type PrintSheet } from './LabKit';
import * as C from './PlanePrints';

/**
 * PlaneKit — what the inside of the boss's plane is finished in, and how
 * it's lit.
 *
 * The same parts kit as the laboratory's and the gallery's (LabKit), with a
 * cabin of its own in the brass, and one sheet with every sign, screen,
 * picture and label aboard on it.
 *
 * The cabin has a real light to each room, for the people in it and the
 * failing bus to pull down. Everything else that lights it goes into the
 * surfaces themselves (inCabin):
 *   - what the lamps, strips and screens throw on what's near them, worked
 *     out once for each vertex, room by room (bakeCabin)
 *   - the alarm's red, the same way, there at nothing till it goes off
 *   - the sun in at the starboard windows, with everything it hits throwing
 *     a real shadow (CabinSun)
 *   - the flecks off the mirror ball, going slowly round the lounge
 */

export const cabin = {
  /** How much the cabin's electrics are giving: 1, or less when the bus is failing. */
  bus: { value: 1 },
  alarm: { value: 0 },
  sunMap: { value: null as THREE.Texture | null },
  sunMat: { value: new THREE.Matrix4() },
  sunPx: { value: new THREE.Vector2(1, 1) },
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunCol: { value: new THREE.Color(0, 0, 0) },
  /** The mirror ball: where, how bright, and how far round (z: what it lights is between these). */
  ball: { value: new THREE.Vector3() },
  ballCol: { value: new THREE.Color(0, 0, 0) },
  ballZ: { value: new THREE.Vector2(1, 0) },
  time: { value: 0 }
};

const VERT_HEAD = 'attribute vec3 bake;\nattribute float red;\nvarying vec3 vBake;\nvarying float vRed;\nvarying vec3 vCabP;\nvarying vec3 vCabN;\n';
const VERT_BODY = `#include <begin_vertex>
  vBake = bake;
  vRed = red;
  mat4 cabM = modelMatrix;
  #ifdef USE_INSTANCING
    cabM = modelMatrix * instanceMatrix;
  #endif
  vCabP = (cabM * vec4(position, 1.0)).xyz;
  vCabN = mat3(cabM) * normal;`;
const FRAG_HEAD = `
varying vec3 vBake; varying float vRed; varying vec3 vCabP; varying vec3 vCabN;
uniform float uBus; uniform float uAlarm; uniform float uCabT;
uniform sampler2D uSunMap; uniform mat4 uSunMat; uniform vec2 uSunPx; uniform vec3 uSunDir; uniform vec3 uSunCol;
uniform vec3 uBall; uniform vec3 uBallCol; uniform vec2 uBallZ;
float cabSun(vec3 p, vec3 n) {
  float nl = dot(n, uSunDir);
  if (nl <= 0.0 || uSunCol.r <= 0.0) return 0.0;
  vec3 s = (uSunMat * vec4(p + n * 0.02, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 0.0;
  // Three texels by three, the outside ones by how far in it is: an edge a couple of centimetres soft
  vec2 q = s.xy * uSunPx - 0.5;
  vec2 f = fract(q);
  vec2 b = (floor(q) + 0.5) / uSunPx;
  float on = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    float w = (i < 0 ? 1.0 - f.x : i > 0 ? f.x : 1.0) * (j < 0 ? 1.0 - f.y : j > 0 ? f.y : 1.0);
    on += w * step(s.z - 0.0012, texture2D(uSunMap, b + vec2(float(i), float(j)) / uSunPx).r);
  }
  return nl * on * 0.25;
}
float cabFleck(vec3 p, vec3 n) {
  if (p.z < uBallZ.x || p.z > uBallZ.y) return 0.0;
  vec3 q = p - uBall;
  float r2 = dot(q, q);
  vec3 d = q / sqrt(r2);
  float to = -dot(d, n);
  if (to <= 0.0) return 0.0;
  float e = asin(clamp(d.y, -1.0, 1.0)) * 8.5;
  float row = floor(e);
  float cols = max(3.0, floor(cos((row + 0.5) / 8.5) * 46.0));
  float a = (atan(d.z, d.x) / 6.2831853 + 0.5 + uCabT * 0.011 + row * 0.173) * cols;
  vec2 c = vec2(fract(a) - 0.5, fract(e) - 0.5);
  float h = fract(sin(dot(vec2(mod(floor(a), cols), row), vec2(12.99, 78.23))) * 43758.5);
  return smoothstep(0.17, 0.06, length(c)) * (0.35 + 0.65 * h) * to / (1.0 + r2 * 0.05);
}
`;
const FRAG_BODY = `#include <emissivemap_fragment>
  {
    vec3 cn = normalize(vCabN);
    totalEmissiveRadiance += diffuseColor.rgb * (vBake * uBus + vec3(1.0, 0.06, 0.035) * (vRed * uAlarm));
    totalEmissiveRadiance += (diffuseColor.rgb * 0.85 + 0.035) * uSunCol * cabSun(vCabP, cn);
    totalEmissiveRadiance += (diffuseColor.rgb * 0.8 + 0.05) * uBallCol * cabFleck(vCabP, cn);
  }`;

/** Lit by the cabin: over its own colour, what was worked out for it, the sun, the flecks. Its geometry needs `bakeCabin`. */
export function inCabin<T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(m: T): T {
  m.userData.takesGlow = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uBus: cabin.bus, uAlarm: cabin.alarm, uCabT: cabin.time,
      uSunMap: cabin.sunMap, uSunMat: cabin.sunMat, uSunPx: cabin.sunPx, uSunDir: cabin.sunDir, uSunCol: cabin.sunCol,
      uBall: cabin.ball, uBallCol: cabin.ballCol, uBallZ: cabin.ballZ
    });
    s.vertexShader = VERT_HEAD + s.vertexShader.replace('#include <begin_vertex>', VERT_BODY);
    s.fragmentShader = FRAG_HEAD + s.fragmentShader.replace('#include <emissivemap_fragment>', FRAG_BODY);
  };
  return m;
}

// ------------------------------------------------------------ reflections

let env: THREE.CanvasTexture | null = null;
/** What's in the brass and the marble: a dark, warm cabin, a line of light along each shoulder, the row of windows down one side. */
export function cabinReflection(): THREE.CanvasTexture {
  if (env) return env;
  const c = C.canvas(512, 256, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#8a7a62');
    sky.addColorStop(0.24, '#5e4c38');
    sky.addColorStop(0.3, '#ffe2b0');
    sky.addColorStop(0.335, '#7a6248');
    sky.addColorStop(0.5, '#4a3a2c');
    sky.addColorStop(0.58, '#2a1a10');
    sky.addColorStop(0.75, '#141218');
    sky.addColorStop(1, '#0b0d14');
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 256);
    // Doorways and panels, light and dark, so a thing with an upright side to it has edges to show
    for (const [x, w, y, h, c] of [[40, 34, 66, 92, '#d8c8a8'], [96, 26, 60, 110, '#120c08'], [150, 12, 60, 100, '#fff0d0'], [214, 46, 70, 96, '#17100b'], [286, 30, 64, 92, '#c8b088'], [336, 40, 60, 112, '#0e0a08'], [404, 16, 60, 100, '#fff2d8'], [452, 38, 66, 104, '#1a120c']] as const) {
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
    }
    for (let i = 0; i < 12; i++) {
      const x = i * 42.7 + 12;
      const gr = g.createRadialGradient(x, 118, 2, x, 118, 20);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.45, '#d8e8f8');
      gr.addColorStop(1, 'rgba(200,220,240,0)');
      g.fillStyle = gr;
      g.fillRect(x - 20, 92, 40, 52);
    }
    for (let i = 0; i < 9; i++) {
      const x = 28 + i * 57;
      const gr = g.createRadialGradient(x, 30, 1, x, 30, 13);
      gr.addColorStop(0, '#fff6e0');
      gr.addColorStop(1, 'rgba(255,226,170,0)');
      g.fillStyle = gr;
      g.fillRect(x - 13, 17, 26, 26);
    }
  });
  env = new THREE.CanvasTexture(c);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;
  return env;
}

// ----------------------------------------------------------------- prints

const pic = (fn: () => HTMLCanvasElement): Draw => (g, w, h) => g.drawImage(fn(), 0, 0, w, h);
const screen = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): [number, number, Draw] => [w, h, (g) => draw(g)];

const PRINTS = {
  // The big ones: timber, stone, light
  grain: [500, 500, pic(C.walnutCanvas)],
  slab: [500, 500, pic(C.marbleCanvas)],
  onyx: [1024, 256, pic(() => C.onyxCanvas())],
  stars: [512, 512, pic(C.starsCanvas)],
  overhead: [448, 640, pic(() => C.switchesCanvas(448, 640, 19))],
  sidePanel: [512, 128, pic(() => C.switchesCanvas(512, 128, 23))],
  mcp: [640, 64, pic(() => C.switchesCanvas(640, 64, 29))],
  oven: [256, 48, pic(C.ovenCanvas)],
  gauge: [64, 64, pic(C.gaugeCanvas)],
  // Signs
  crewOnly: [512, 128, pic(() => C.signCanvas(['CREW ONLY']))],
  flightDeck: [512, 128, pic(() => C.signCanvas(['FLIGHT DECK']))],
  knock: [384, 220, pic(() => C.fitSign(['FLIGHT CREW', 'ONLY'], '#f2f2ee', '#14213d', 384, 220))],
  occupied: [256, 96, pic(() => C.signCanvas(['OCCUPIED'], '#5a1010', '#fff', 256, 96))],
  parachutes: [256, 96, pic(() => C.signCanvas(['EMERGENCY', 'PARACHUTES'], '#8a1010', '#fff', 256, 96))],
  doNotOpen: [256, 128, pic(() => C.signCanvas(['DO NOT OPEN', 'IN FLIGHT'], '#d8d2c4', '#7a1010', 256, 128))],
  suite: [512, 128, pic(() => C.fitSign(['PRIVATE SUITE', 'DO NOT DISTURB']))],
  boardroomA: [512, 128, pic(() => C.fitSign(['THE BOARDROOM'], '#5a1420', '#f7e3b0'))],
  boardroomB: [512, 128, pic(() => C.fitSign(['THE BOARDROOM']))],
  guestRoom: [384, 110, pic(() => C.fitSign(['GUEST ROOM'], '#5a1420', '#f7e3b0', 384, 110))],
  chairmanPlate: [384, 108, pic(() => C.fitSign(['THE CHAIRMAN'], '#3a2a10', '#f2d68a', 384, 108))],
  exit: [256, 96, screen(256, 96, (g) => {
    g.fillStyle = '#0e7a34';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#f2fff4';
    g.font = 'bold 64px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('EXIT', 128, 52);
  })[2]],
  tips: [192, 108, pic(() => C.fitSign(['TIPS'], '#fdfbf4', '#1c2741', 192, 108))],
  hole1: [256, 160, pic(() => C.fitSign(['HOLE 1', 'PAR 3'], '#1a4a1c', '#f2e6c8', 256, 160))],
  flag18: [128, 84, pic(() => C.fitSign(['18'], '#c01818', '#ffffff', 128, 84))],
  noSmoking: [300, 204, pic(() => C.noticeCanvas('NO SMOKING', ['ON THIS AIRCRAFT'], { w: 300, h: 204, bg: '#f4f4f0', accent: '#c01818' }))],
  // His men's place cards
  yes1: [192, 72, pic(() => C.fitSign(['YES-MAN #1'], '#fdfbf4', '#1c2741', 192, 72))],
  yes2: [192, 72, pic(() => C.fitSign(['YES-MAN #2'], '#fdfbf4', '#1c2741', 192, 72))],
  yes3: [192, 72, pic(() => C.fitSign(['YES-MAN #3'], '#fdfbf4', '#1c2741', 192, 72))],
  yes4: [192, 72, pic(() => C.fitSign(['YES-MAN #4'], '#fdfbf4', '#1c2741', 192, 72))],
  yes5: [192, 72, pic(() => C.fitSign(['YES-MAN #5'], '#fdfbf4', '#1c2741', 192, 72))],
  yes6: [192, 72, pic(() => C.fitSign(['YES-MAN #6'], '#fdfbf4', '#1c2741', 192, 72))],
  yes7: [192, 72, pic(() => C.fitSign(['YES-MAN #7'], '#fdfbf4', '#1c2741', 192, 72))],
  yes8: [192, 72, pic(() => C.fitSign(['YES-MAN #8'], '#fdfbf4', '#1c2741', 192, 72))],
  yes9: [192, 72, pic(() => C.fitSign(['YES-MAN #9'], '#fdfbf4', '#1c2741', 192, 72))],
  yes10: [192, 72, pic(() => C.fitSign(['YES-MAN #10'], '#fdfbf4', '#1c2741', 192, 72))],
  yes11: [192, 72, pic(() => C.fitSign(['YES-MAN #11'], '#fdfbf4', '#1c2741', 192, 72))],
  yes12: [192, 72, pic(() => C.fitSign(['YES-MAN #12'], '#fdfbf4', '#1c2741', 192, 72))],
  // Notices
  emergency: [384, 512, pic(() => C.noticeCanvas('IN AN EMERGENCY', ['1. REMAIN SEATED', '2. OXYGEN FIRST', '3. EXITS FWD + AFT', '4. FOLLOW THE CREW'], { bg: '#f2f2ee', accent: '#b01818' }))],
  crewNotice: [384, 512, pic(() => C.noticeCanvas('CREW NOTICE', ['SECURE THE GALLEY', 'FOR TAKEOFF', 'AND LANDING', 'REPORT ALL FAULTS', 'TO THE CAPTAIN'], { bg: '#f2f2ee', accent: '#1c2741' }))],
  airworthy: [256, 320, pic(() => C.noticeCanvas('AIRWORTHINESS', ['CERTIFICATE', '', 'REG. N-41XB', 'VALID TO 2031'], { w: 256, h: 320, bg: '#fbf5e2' }))],
  registration: [256, 320, pic(() => C.noticeCanvas('REGISTRATION', ['N-41XB', '', 'OPERATOR:', 'DIAL CENTRAL', 'HOLDINGS'], { w: 256, h: 320, bg: '#fbf5e2' }))],
  pleaseNote: [384, 230, pic(() => C.noticeCanvas('PLEASE NOTE', ['NO SMOKING', 'IN THE LAVATORY', 'RETURN TO SEAT'], { w: 384, h: 230, bg: '#141414', fg: '#e8cf80', accent: '#c9a24a' }))],
  menu: [512, 238, pic(() => C.noticeCanvas('IN-FLIGHT MENU', ['Oscietra caviar, blinis', 'Lobster thermidor', 'Wagyu, pommes purée', 'Krug 2008'], { w: 512, h: 238, bg: '#14181e', fg: '#e8e2d0', accent: '#c9a24a' }))],
  route: [384, 192, pic(() => C.noticeCanvas('ROUTE', ['HQ — ISLA', '5,940 NM', 'FL410'], { w: 384, h: 192, bg: '#1c1208', fg: '#f2d68a', accent: '#c9a24a' }))],
  checklist: [200, 288, pic(() => C.noticeCanvas('CHECKLIST', ['NORMAL', 'PROCEDURES', '', 'EMERGENCY', 'PROCEDURES'], { w: 256, h: 368, bg: '#f2c81a', fg: '#1a1a1a', accent: '#1a1a1a' }))],
  birthday: [256, 176, pic(() => C.noticeCanvas('HAPPY BIRTHDAY', ['from', 'the crew'], { w: 256, h: 176, hand: true, accent: '#c0306a' }))],
  stickyA: [128, 128, pic(() => C.stickyCanvas(['ICE', 'restock', 'x2']))],
  stickyB: [128, 128, pic(() => C.stickyCanvas(['4C', 'no nuts']))],
  stickyC: [128, 128, pic(() => C.stickyCanvas(['Coffee', 'pot 2', '05:30']))],
  // Pictures
  chairman: [256, 320, pic(() => C.portraitCanvas('baby', 'THE CHAIRMAN'))],
  golf: [256, 320, pic(() => C.portraitCanvas('golf', 'ISLA OPEN'))],
  office: [256, 320, pic(() => C.portraitCanvas('nap', 'HEAD OFFICE'))],
  board: [256, 320, pic(() => C.portraitCanvas('board', 'THE BOARD'))],
  whiteboard: [512, 320, pic(C.whiteboardCanvas)],
  wanted: [256, 340, pic(C.wantedCanvas)],
  ambition: [320, 400, pic(C.ambitionCanvas)],
  dartboard: [256, 256, pic(C.dartboardCanvas)],
  raviPhoto: [128, 160, pic(C.raviPhotoCanvas)],
  magA: [168, 224, pic(() => C.magazineCanvas(0))],
  magB: [168, 224, pic(() => C.magazineCanvas(1))],
  magC: [168, 224, pic(() => C.magazineCanvas(2))],
  magD: [168, 224, pic(() => C.magazineCanvas(3))],
  labelA: [128, 96, pic(() => C.labelCanvas(0))],
  labelB: [128, 96, pic(() => C.labelCanvas(1))],
  labelC: [128, 96, pic(() => C.labelCanvas(2))],
  labelD: [128, 96, pic(() => C.labelCanvas(3))],
  dice: [64, 64, pic(C.diceCanvas)],
  // Screens
  cam0: [256, 160, pic(() => C.cctvCanvas(0))],
  cam1: [256, 160, pic(() => C.cctvCanvas(1))],
  cam2: [256, 160, pic(() => C.cctvCanvas(2))],
  cam3: [256, 160, pic(() => C.cctvCanvas(3))],
  chart: screen(512, 290, (g) => {
    g.fillStyle = '#0c1424';
    g.fillRect(0, 0, 512, 290);
    g.strokeStyle = 'rgba(140,160,200,0.18)';
    g.lineWidth = 1;
    for (let y = 80; y < 280; y += 32) {
      g.beginPath();
      g.moveTo(24, y);
      g.lineTo(492, y);
      g.stroke();
    }
    g.fillStyle = '#f2e6c8';
    g.font = 'bold 26px Arial';
    g.fillText('DIAL CENTRAL — Q3', 20, 40);
    const line = [[30, 90], [140, 120], [220, 110], [320, 190], [400, 230], [490, 275]];
    g.fillStyle = 'rgba(224,64,64,0.2)';
    g.beginPath();
    g.moveTo(30, 284);
    for (const [x, y] of line) g.lineTo(x, y);
    g.lineTo(490, 284);
    g.fill();
    g.strokeStyle = '#ff5048';
    g.lineWidth = 6;
    g.beginPath();
    line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }),
  news: screen(512, 290, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 290);
    gr.addColorStop(0, '#16305f');
    gr.addColorStop(1, '#234a8c');
    g.fillStyle = gr;
    g.fillRect(0, 0, 512, 290);
    drawPicture(g, 'chair_desk', 292, 20, 204, 200);
    g.strokeStyle = '#f7d774';
    g.lineWidth = 3;
    g.strokeRect(292, 20, 204, 200);
    g.fillStyle = '#f7d774';
    g.font = 'bold 31px Georgia';
    g.fillText('BUSINESS WEEKLY', 22, 50, 256);
    g.fillStyle = '#fff';
    g.font = 'bold 24px Georgia';
    g.fillText('MARKETS CLOSE', 22, 112);
    g.fillText('HIGHER ON', 22, 144);
    g.fillText('EXPANSION NEWS', 22, 176);
    g.fillStyle = '#b01c22';
    g.fillRect(0, 236, 512, 36);
    g.fillStyle = '#fff';
    g.font = 'bold 20px Arial';
    g.fillText('LIVE 06:12    CHAIRMAN "RELAXED" AHEAD OF ISLA TRIP', 14, 261, 484);
  }),
  laptop: screen(256, 160, (g) => {
    g.fillStyle = '#dfe6ee';
    g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#1c2741';
    g.fillRect(0, 0, 256, 16);
    g.fillStyle = '#ffffff';
    g.fillRect(12, 26, 150, 122);
    g.fillStyle = '#8a94a4';
    for (let y = 36; y < 140; y += 9) g.fillRect(20, y, 80 + ((y * 37) % 54), 3);
    g.fillStyle = '#2f9e6a';
    for (let i = 0; i < 5; i++) g.fillRect(176 + i * 14, 140 - 16 * ((i * 3) % 5) - 20, 9, 16 * ((i * 3) % 5) + 20);
  }),
  fms: screen(128, 160, (g) => {
    g.fillStyle = '#16181b';
    g.fillRect(0, 0, 128, 160);
    g.fillStyle = '#04120a';
    g.fillRect(16, 8, 96, 66);
    g.fillStyle = '#5effa0';
    g.font = 'bold 10px monospace';
    ['ACT RTE 1/3', 'HQ     ISLA', 'FL410  M.84', 'ETA    0640', '<INDEX EXEC>'].forEach((t, i) => g.fillText(t, 22, 22 + i * 12));
    for (let y = 0; y < 7; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = y === 6 && x > 5 ? '#c88a20' : '#4a4f56';
      g.fillRect(12 + x * 13.4, 82 + y * 10.6, 10.4, 7.6);
    }
  })
} satisfies Record<string, [number, number, Draw]>;

export type PlanePrint = keyof typeof PRINTS;
export type PK = LabKit<PlanePrint>;

let sheet: PrintSheet | null = null;
let set: KitSet<PlanePrint> | null = null;
/** The plane's eight finishes and its sheet of prints. */
export function planeSet(): KitSet<PlanePrint> {
  if (set) return set;
  sheet = packSheet(PRINTS as Record<string, [number, number, Draw]>, 2048, 3584);
  const mats = kitFinishes(cabinReflection(), sheet.tex);
  for (const f of ['matte', 'satin', 'metal', 'label'] as Finish[]) inCabin(mats[f] as THREE.MeshStandardMaterial);
  // Everything that shines aboard goes down with the bus
  const glow = mats.glow as THREE.MeshBasicMaterial;
  const was = glow.onBeforeCompile;
  glow.onBeforeCompile = (s, r) => {
    was.call(glow, s, r);
    s.uniforms.uBus = cabin.bus;
    s.fragmentShader = 'uniform float uBus;\n' + s.fragmentShader.replace('diffuseColor.rgb *= vOn;', 'diffuseColor.rgb *= vOn * (0.12 + 0.88 * uBus);');
  };
  glow.customProgramCacheKey = () => 'plane-glow';
  const satin = mats.satin as THREE.MeshStandardMaterial;
  satin.roughness = 0.46;
  satin.envMapIntensity = 0.5;
  const metal = mats.metal as THREE.MeshStandardMaterial;
  metal.roughness = 0.24;
  metal.metalness = 0.92;
  metal.envMapIntensity = 1.5;
  const label = mats.label as THREE.MeshStandardMaterial;
  label.roughness = 0.42;
  label.envMap = cabinReflection();
  label.envMapIntensity = 0.28;
  const glass = mats.glass as THREE.MeshStandardMaterial;
  glass.envMapIntensity = 1.3;
  glass.opacity = 0.3;
  const where = sheet.where;
  return (set = { mats, print: (g, name) => cutPrint(g, where.get(name)!) });
}

/** A kit to build one of the plane's things out of. */
export const pkit = (): PK => new LabKit<PlanePrint>(planeSet());

// ------------------------------------------------------------------ shapes

/** A stuffed thing: a box gone round at its edges (`n`: higher is squarer), its top crowned up by `crown`. */
export function plump(w: number, h: number, d: number, o: { n?: number; crown?: number; seg?: [number, number, number] } = {}): THREE.BufferGeometry {
  const n = o.n ?? 6;
  const crown = o.crown ?? 0;
  const [sx, sy, sz] = o.seg ?? [8, 4, 8];
  const box = new THREE.BoxGeometry(2, 2, 2, sx, sy, sz);
  box.deleteAttribute('uv');
  box.deleteAttribute('normal');
  const g = mergeVertices(box);
  const p = g.attributes.position as THREE.BufferAttribute;
  // (the grid crowded toward the edges, where it turns)
  const bias = (v: number): number => Math.sign(v) * Math.sin((Math.abs(v) * Math.PI) / 2) ** 0.9;
  for (let i = 0; i < p.count; i++) {
    const x = bias(p.getX(i));
    const y = bias(p.getY(i));
    const z = bias(p.getZ(i));
    const k = (Math.abs(x) ** n + Math.abs(y) ** n + Math.abs(z) ** n) ** (-1 / n);
    const X = x * k;
    const Z = z * k;
    const up = y > 0 ? 1 + crown * (1 - X * X) * (1 - Z * Z) : 1;
    p.setXYZ(i, (X * w) / 2, (y * k * up * h) / 2, (Z * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** A firm padded box: `r` its corners. */
export const soft = (w: number, h: number, d: number, r: number, seg = 3): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w * 0.49, h * 0.49, d * 0.49));

/** Deep-buttoned leather, w × h, facing +Z, standing `t` proud at its fullest: diamonds `cell` across, drawn in at every button. */
export function tufted(w: number, h: number, t: number, cell = 0.15): THREE.BufferGeometry {
  const nx = Math.max(4, Math.round((w / cell) * 7));
  const ny = Math.max(4, Math.round((h / cell) * 7));
  const g = new THREE.PlaneGeometry(w, h, nx, ny);
  const p = g.attributes.position as THREE.BufferAttribute;
  const cx = w / Math.max(1, Math.round(w / cell));
  const cy = h / Math.max(1, Math.round(h / (cell * 1.25)));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const a = x / cx + y / cy;
    const b = x / cx - y / cy;
    const puff = Math.min(1, Math.abs(Math.sin(Math.PI * a) * Math.sin(Math.PI * b))) ** 0.42;
    const edge = Math.min(1, Math.min(w / 2 - Math.abs(x), h / 2 - Math.abs(y)) / 0.045);
    p.setZ(i, t * Math.sqrt(Math.max(0, edge)) * (0.35 + 0.65 * puff));
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

/** Where tufted() has its buttons. */
export function buttons(w: number, h: number, cell = 0.15): [number, number][] {
  const cx = w / Math.max(1, Math.round(w / cell));
  const cy = h / Math.max(1, Math.round(h / (cell * 1.25)));
  const out: [number, number][] = [];
  for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) {
    const x = ((i + j) * cx) / 2;
    const y = ((i - j) * cy) / 2;
    if (Math.abs(x) < w / 2 - 0.05 && Math.abs(y) < h / 2 - 0.05) out.push([x, y]);
  }
  return out;
}

/**
 * A slab cut to a plan (x, z) and `h` thick from y = 0 up, its edges rounded
 * by `r`: tabletops, the shell of a tub chair.
 */
export function cutout(plan: THREE.Shape, h: number, r: number, seg = 14): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(plan, { depth: h - r * 2, bevelEnabled: r > 0, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 3, curveSegments: seg });
  g.translate(0, 0, r);
  // The plan's own up is away from the viewer: laid flat, that's −Z
  g.rotateX(-Math.PI / 2);
  g.clearGroups();
  return g;
}

/** Colours up a lampshade or down a wall-wash: `to` at the top, `from` at the bottom. */
export function fade(g: THREE.BufferGeometry, from: number, to: number): THREE.BufferGeometry {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const p = g.attributes.position as THREE.BufferAttribute;
  const a = new THREE.Color(from);
  const b = new THREE.Color(to);
  const c = new THREE.Color();
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    c.lerpColors(a, b, (p.getY(i) - min.y) / Math.max(1e-6, max.y - min.y));
    out.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

// ------------------------------------------------------------ thrown light

/** A room, for the light in it: what's outside the box doesn't get any. */
export interface CabinLamp {
  p: [number, number, number];
  c: [number, number, number];
  r: number;
  room: THREE.Box3;
  /** The alarm's, not the cabin's: only how bright. */
  red?: boolean;
  /** Let into the ceiling: down in a cone this wide (the cosine of its half-angle), not all round. */
  cone?: number;
}

/** The lamps, to ask what they come to anywhere aboard. */
export class CabinLight {
  // (it's a long thin place: for each half metre of it, the lamps that reach there)
  private readonly along = new Map<number, CabinLamp[]>();
  private static readonly NONE: CabinLamp[] = [];
  /** The last asked for: the cabin's light, and how much of the alarm's. */
  r = 0;
  g = 0;
  b = 0;
  red = 0;

  constructor(lamps: CabinLamp[]) {
    for (const l of lamps) for (let k = Math.floor((l.p[2] - l.r) * 2); k <= Math.floor((l.p[2] + l.r) * 2); k++) {
      const a = this.along.get(k);
      if (a) a.push(l);
      else this.along.set(k, [l]);
    }
  }

  /** On a surface at p facing n: into r, g, b, red. */
  at(p: THREE.Vector3, n: THREE.Vector3): this {
    let r = 0;
    let g = 0;
    let b = 0;
    let al = 0;
    for (const l of this.along.get(Math.floor(p.z * 2)) ?? CabinLight.NONE) {
      const dz = l.p[2] - p.z;
      if (dz > l.r || dz < -l.r) continue;
      const dx = l.p[0] - p.x;
      const dy = l.p[1] - p.y;
      const d2 = dx * dx + dy * dy + dz * dz;
      const r2 = l.r * l.r;
      if (d2 > r2 || !l.room.containsPoint(p)) continue;
      const facing = (dx * n.x + dy * n.y + dz * n.z) / Math.sqrt(d2 + 1e-5);
      if (facing < -0.1) continue;
      const f = 1 - d2 / r2;
      let k = (f * f * (facing * 0.9 + 0.1)) / (0.1 + d2);
      if (l.cone) {
        const c = Math.min(1, Math.max(0, (dy / Math.sqrt(d2 + 1e-5) - l.cone) / ((1 - l.cone) * 0.7)));
        k *= c * c * (3 - 2 * c);
      }
      if (l.red) al += l.c[0] * k;
      else {
        r += l.c[0] * k;
        g += l.c[1] * k;
        b += l.c[2] * k;
      }
    }
    this.r = Math.min(2.4, r);
    this.g = Math.min(2.4, g);
    this.b = Math.min(2.4, b);
    this.red = Math.min(2.4, al);
    return this;
  }
}

/** What the lamps throw on every vertex under `root` that takes it. The meshes must stand still, their geometry theirs alone. */
export function bakeCabin(root: THREE.Object3D, light: CabinLight): void {
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !m.material.userData.takesGlow || m.geometry.attributes.bake) return;
    const g = m.geometry;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    nm.getNormalMatrix(m.matrixWorld);
    const bake = new Float32Array(pos.count * 3);
    const red = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      light.at(p, n);
      bake[i * 3] = light.r;
      bake[i * 3 + 1] = light.g;
      bake[i * 3 + 2] = light.b;
      red[i] = light.red;
    }
    g.setAttribute('bake', new THREE.BufferAttribute(bake, 3));
    g.setAttribute('red', new THREE.BufferAttribute(red, 1));
  });
}
