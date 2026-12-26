import * as THREE from 'three';

/**
 * What the player's camera does on top of what each level asks of it, the
 * same in every level:
 *
 *  - the field of view from the settings (an offset on the level's own 74°,
 *    so a sight's zoom still zooms),
 *  - a little wider while he's sprinting, eased in and out,
 *  - the guns' shake: each shot adds "trauma" (a pistol a little, the
 *    shotguns a lot, the Uzis a touch per round), and the camera turns by a
 *    smooth noise scaled by trauma squared — so a single shot is a nudge and
 *    a stream builds into a judder — plus a small kick up that eases back.
 *
 * It's all applied for the length of the render and then taken off again:
 * the camera the game aims and raycasts from never moves, so none of this
 * touches where a bullet goes.
 */
export type ShakeKind = 'pistol' | 'rifle' | 'shotgun' | 'quad' | 'uzi';

// (the shotguns a step up from where they were: a 12 gauge should be felt — same quick settle, so it never wanders)
const TRAUMA: Record<ShakeKind, number> = { pistol: 0.2, rifle: 0.12, shotgun: 0.62, quad: 0.68, uzi: 0.07 };
const KICK: Record<ShakeKind, number> = { pistol: 0.01, rifle: 0.006, shotgun: 0.036, quad: 0.04, uzi: 0.0035 };
/** The base the levels' own fields of view are written against. */
const BASE_FOV = 74;
/** How much wider, at a full sprint. */
const RUN_FOV = 5;

interface Tracked {
  sprinting: boolean;
  currentSpeed: number;
  alive: boolean;
}

export class CameraFX {
  /** The player's chosen field of view (degrees, vertical). */
  static fov = BASE_FOV;
  /** Thrown wider still, by a blow of melee V3's (deg). */
  static widen = 0;
  /** Set for the length of one draw: a lens in front of the camera, taking its final field of view and changing its projection. */
  static lens: ((cam: THREE.PerspectiveCamera) => void) | null = null;
  private static players = new WeakMap<THREE.Camera, Tracked>();
  private static trauma = 0;
  private static kickTarget = 0;
  private static kickNow = 0;
  private static run = 0;
  private static t = 0;
  private static last = 0;
  private static q = new THREE.Quaternion();
  private static e = new THREE.Euler(0, 0, 0, 'YXZ');
  private static saved = new THREE.Quaternion();

  /** A player's camera: the one these effects go on. */
  static track(camera: THREE.Camera, player: Tracked): void {
    CameraFX.players.set(camera, player);
  }

  /** A shot of his. */
  static kick(kind: ShakeKind): void {
    CameraFX.trauma = Math.min(kind === 'uzi' ? 0.42 : 1, CameraFX.trauma + TRAUMA[kind]);
    CameraFX.kickTarget = Math.min(0.06, CameraFX.kickTarget + KICK[kind]);
  }

  /** A blow, his or landing on him: `k` 0..1. */
  static jolt(k: number): void {
    CameraFX.trauma = Math.min(1, CameraFX.trauma + k * 0.55);
  }

  /** Wrap the renderer once: every render through a tracked camera gets the effects. */
  static install(renderer: THREE.WebGLRenderer): void {
    const r = renderer as THREE.WebGLRenderer & { __camFx?: boolean };
    if (r.__camFx) return;
    r.__camFx = true;
    const render = renderer.render.bind(renderer);
    renderer.render = (scene: THREE.Object3D, camera: THREE.Camera): void => {
      const cam = camera as THREE.PerspectiveCamera;
      const p = CameraFX.players.get(camera);
      if (!p || !cam.isPerspectiveCamera) {
        render(scene, camera);
        return;
      }
      CameraFX.step(p);
      const fov0 = cam.fov;
      // (a long lens in a cutscene stays as long as it was written: tighter than 20°, the rest fades out)
      const tight = Math.min(1, fov0 / 20) ** 2;
      const extra = (CameraFX.fov - BASE_FOV) + RUN_FOV * CameraFX.run + CameraFX.widen;
      cam.fov = THREE.MathUtils.clamp(fov0 + extra * tight, Math.min(20, fov0), 140);
      cam.updateProjectionMatrix();
      CameraFX.saved.copy(cam.quaternion);
      const s = CameraFX.trauma * CameraFX.trauma;
      if (s > 1e-5 || CameraFX.kickNow > 1e-5) {
        const t = CameraFX.t;
        // Smooth noise: two incommensurate sines on each axis, slow enough to read as weight, not buzz
        const nx = Math.sin(t * 13.1) * 0.6 + Math.sin(t * 21.7 + 1.3) * 0.4;
        const ny = Math.sin(t * 11.3 + 2.1) * 0.6 + Math.sin(t * 19.9 + 0.4) * 0.4;
        const nz = Math.sin(t * 9.7 + 4.2) * 0.6 + Math.sin(t * 17.3 + 2.8) * 0.4;
        CameraFX.e.set(s * 0.03 * nx + CameraFX.kickNow, s * 0.022 * ny, s * 0.016 * nz);
        cam.quaternion.multiply(CameraFX.q.setFromEuler(CameraFX.e));
      }
      cam.updateMatrixWorld(true);
      CameraFX.lens?.(cam);
      render(scene, camera);
      cam.quaternion.copy(CameraFX.saved);
      cam.fov = fov0;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
    };
  }

  /** On a frame: trauma down, the kick eased back, the sprint's widening eased in or out. */
  private static step(p: Tracked): void {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - (CameraFX.last || now)));
    CameraFX.last = now;
    if (dt <= 0) return;
    CameraFX.t += dt;
    CameraFX.trauma = Math.max(0, CameraFX.trauma - dt * 1.9);
    CameraFX.kickTarget *= Math.exp(-dt * 9);
    CameraFX.kickNow += (CameraFX.kickTarget - CameraFX.kickNow) * Math.min(1, dt * 22);
    const want = p.alive && p.sprinting && p.currentSpeed > 3 ? 1 : 0;
    CameraFX.run += (want - CameraFX.run) * Math.min(1, dt * (want ? 4 : 5));
  }
}
