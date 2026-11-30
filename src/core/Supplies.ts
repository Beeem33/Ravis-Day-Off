import * as THREE from 'three';
import type { AudioManager } from './AudioManager';

/**
 * Deadbull, carried: the cans Ravi has on him, in every level.
 *
 * G drinks one (DrinkViewmodel.start asks here first), and only if he's got
 * one. Any armed man who goes down has a one-in-five chance of leaving a can
 * where he fell — a glowing ring round it like a dropped grenade — and
 * walking over it picks it up. There's no limit to how many he carries.
 *
 * Checkpoints: the count he had when he reached the last one is what he's
 * given back when he's put back there after dying. The engine tells this
 * module about every scene change and every frame; it watches the scene's
 * own checkpoint number, so no level has to say anything. The count is kept
 * in the browser between visits.
 */
const KEY = 'ravi.deadbull';
const DROP_CHANCE = 0.2;

interface Can {
  obj: THREE.Group;
  pos: THREE.Vector3;
  vy: number;
  floor: number;
  t: number;
}

/** What the engine's current scene has that this needs (CombatScene and the rest all have these). */
interface Host {
  scene?: THREE.Scene;
  player?: { position: THREE.Vector3; alive: boolean };
  checkpoint?: number;
}

export class Supplies {
  static deadbull = Supplies.load();
  /** The count at the last checkpoint (or the start of this scene). */
  private static saved = Supplies.deadbull;
  private static died = false;
  private static lastCp: number | null = null;
  private static frames = 0;
  private static cans: Can[] = [];
  private static host: Host | null = null;
  private static audio: AudioManager | null = null;
  private static el: HTMLElement | null = null;
  private static shown = -1;
  private static canMat: THREE.Material[] | null = null;
  private static ringMat: THREE.MeshBasicMaterial | null = null;

  static init(audio: AudioManager): void {
    Supplies.audio = audio;
    if (!document.getElementById('deadbull-css')) {
      const s = document.createElement('style');
      s.id = 'deadbull-css';
      s.textContent = `
        .hud-deadbull{position:absolute;right:24px;bottom:100px;display:flex;align-items:center;gap:8px;color:#e8f4ec;font-size:12px;letter-spacing:2px;text-shadow:0 1px 3px rgba(0,0,0,.9)}
        .hud-deadbull .can{width:9px;height:15px;border-radius:2px;background:linear-gradient(90deg,#8a8e94,#e8ecf0 45%,#9aa0a6);box-shadow:inset 0 4px 0 #c81a1a,inset 0 -3px 0 #c81a1a,0 1px 2px rgba(0,0,0,.8)}
        .hud-deadbull .n{font-size:18px;font-weight:bold}
        .hud-deadbull .k{opacity:.7}
        .hud-deadbull.empty .n{color:#ff5941}
        .hud-deadbull.got{animation:nade-got .9s ease-out}
        .hud-deadbull.none{animation:db-none .5s ease-out}
        @keyframes db-none{0%{color:#ff5941;transform:translateX(-4px)}30%{transform:translateX(4px)}60%{transform:translateX(-2px)}100%{color:#e8f4ec;transform:none}}`;
      document.head.appendChild(s);
    }
  }

  private static load(): number {
    try {
      const v = Number(localStorage.getItem(KEY));
      return Number.isFinite(v) && localStorage.getItem(KEY) !== null ? Math.max(0, Math.floor(v)) : 2;
    } catch {
      return 2;
    }
  }

  private static keep(): void {
    try {
      localStorage.setItem(KEY, String(Supplies.deadbull));
    } catch {
      /* not kept between visits: fine */
    }
  }

  /** A new scene: a restart after dying puts the count back to the checkpoint's; anything else starts a new checkpoint. */
  static onSceneChange(): void {
    for (const c of Supplies.cans) c.obj.removeFromParent();
    Supplies.cans.length = 0;
    if (Supplies.died) Supplies.deadbull = Supplies.saved;
    else Supplies.saved = Supplies.deadbull;
    Supplies.died = false;
    Supplies.lastCp = null;
    Supplies.frames = 0;
    Supplies.host = null;
    Supplies.el = null;
    Supplies.shown = -1;
    Supplies.keep();
  }

  /** One drunk, if he's got one: true if he has (and it's gone), false and a shake of the counter if not. */
  static tryDrink(): boolean {
    if (Supplies.deadbull <= 0) {
      Supplies.audio?.dryFire();
      if (Supplies.el) {
        Supplies.el.classList.remove('none');
        void Supplies.el.offsetWidth;
        Supplies.el.classList.add('none');
      }
      return false;
    }
    Supplies.deadbull--;
    Supplies.keep();
    return true;
  }

  /** A man down: maybe a can where he fell (not the unarmed, not those already dead when the level was built). */
  static enemyDied(at: THREE.Vector3, civilian: boolean): void {
    if (civilian || Supplies.frames < 30 || !Supplies.host?.scene) return;
    if (Math.random() < DROP_CHANCE) Supplies.drop(at);
  }

  /** Anything else that's killed (the cave's crawlers): the same chance. */
  static creatureDied(at: THREE.Vector3): void {
    if (Supplies.frames < 30 || !Supplies.host?.scene) return;
    // (cast from just under it: one that dies on the cave roof drops its can to the floor)
    if (Math.random() < DROP_CHANCE) Supplies.drop(at, at.y - 0.25);
  }

  /** A can on the floor at `at` (tossed up out of his pocket, then lying there with its ring). */
  static drop(at: THREE.Vector3, rayFrom = at.y + 0.4): void {
    const scene = Supplies.host?.scene;
    if (!scene) return;
    const obj = new THREE.Group();
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.122, 16), Supplies.materials());
    can.rotation.z = Math.PI / 2;
    can.position.y = 0.034;
    obj.add(can);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.25, 24), Supplies.ringMat!);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    ring.renderOrder = 3;
    obj.add(ring);
    const pos = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5));
    // Down to whatever's under it (he may have been sat on something, or up on a ledge)
    const floor = Supplies.groundBelow(scene, pos.clone().setY(rayFrom)) ?? at.y;
    obj.position.copy(pos).setY(Math.min(at.y, Math.max(floor, rayFrom)) + 0.6);
    scene.add(obj);
    Supplies.cans.push({ obj, pos, vy: 2.2, floor, t: Math.random() * 6 });
  }

  private static ray = new THREE.Raycaster();
  /** The height of the first upward-facing surface under `from` (the floor, a desk, a step), or null. */
  private static groundBelow(scene: THREE.Scene, from: THREE.Vector3): number | null {
    const r = Supplies.ray;
    r.set(from, new THREE.Vector3(0, -1, 0));
    r.far = 6;
    // (sprites in the scene need a camera to be raycast against at all)
    const cam = (Supplies.host?.player as { camera?: THREE.Camera } | undefined)?.camera;
    if (cam) r.camera = cam;
    let hits: THREE.Intersection[];
    try {
      hits = r.intersectObjects(scene.children, true);
    } catch {
      return null;
    }
    for (const h of hits) {
      if ((h.object as THREE.Sprite).isSprite) continue;
      const o = h.object as THREE.Mesh;
      if (!o.isMesh || (o as unknown as THREE.SkinnedMesh).isSkinnedMesh || !o.visible || o.userData.enemy) continue;
      const m = o.material as THREE.Material | undefined;
      if (m && !Array.isArray(m) && (m.transparent || (m as THREE.MeshBasicMaterial).visible === false)) continue;
      if (!h.face || h.face.normal.clone().transformDirection(o.matrixWorld).y < 0.6) continue;
      return h.point.y;
    }
    return null;
  }

  private static materials(): THREE.Material[] {
    if (Supplies.canMat) return Supplies.canMat;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0, '#b8bcc2');
    grd.addColorStop(0.5, '#eef1f4');
    grd.addColorStop(1, '#9ea4aa');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#c81a1a';
    g.fillRect(0, 0, 256, 22);
    g.fillRect(0, 106, 256, 22);
    g.fillStyle = '#1a1a1a';
    g.font = 'bold 34px Arial';
    g.fillText('DEADBULL', 40, 76);
    g.fillStyle = '#c81a1a';
    g.beginPath();
    g.arc(20, 64, 12, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25, metalness: 0.7, emissive: 0x220404 });
    const top = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.85 });
    Supplies.canMat = [side, top, top];
    Supplies.ringMat = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    return Supplies.canMat;
  }

  /** A frame: the checkpoint watched, the cans bobbing and picked up, the count on the HUD. */
  static update(dt: number, sceneObj: unknown): void {
    const h = sceneObj as Host;
    Supplies.host = h;
    Supplies.frames++;
    const cp = h.checkpoint;
    if (typeof cp === 'number') {
      if (Supplies.lastCp !== null && cp > Supplies.lastCp) Supplies.saved = Supplies.deadbull;
      Supplies.lastCp = cp;
    }
    const p = h.player;
    if (p && !p.alive) Supplies.died = true;
    for (let i = Supplies.cans.length - 1; i >= 0; i--) {
      const c = Supplies.cans[i];
      c.t += dt;
      if (c.vy !== 0 || c.obj.position.y > c.floor) {
        c.vy -= 12 * dt;
        c.obj.position.y = Math.max(c.floor, c.obj.position.y + c.vy * dt);
        if (c.obj.position.y <= c.floor) c.vy = 0;
      }
      c.obj.rotation.y = c.t * 1.4;
      const ring = c.obj.children[1] as THREE.Mesh;
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.25 * Math.sin(c.t * 4);
      if (p && p.alive && c.vy === 0) {
        const dx = p.position.x - c.obj.position.x;
        const dz = p.position.z - c.obj.position.z;
        if (dx * dx + dz * dz < 1.1 * 1.1 && Math.abs(p.position.y - c.obj.position.y) < 1.6) {
          c.obj.removeFromParent();
          Supplies.cans.splice(i, 1);
          Supplies.deadbull++;
          Supplies.keep();
          Supplies.audio?.itemGet();
          if (Supplies.el) {
            Supplies.el.classList.remove('got');
            void Supplies.el.offsetWidth;
            Supplies.el.classList.add('got');
          }
        }
      }
    }
    // The count, in the HUD (wherever the level's HUD is)
    if (!Supplies.el || !Supplies.el.isConnected) {
      const hud = document.getElementById('hud');
      if (hud && p) {
        const el = document.createElement('div');
        el.className = 'hud-deadbull';
        hud.appendChild(el);
        Supplies.el = el;
        Supplies.shown = -1;
      }
    }
    if (Supplies.el && Supplies.shown !== Supplies.deadbull) {
      Supplies.shown = Supplies.deadbull;
      Supplies.el.innerHTML = `<span class="can"></span><span class="n">${Supplies.deadbull}</span><span class="k">G DEADBULL</span>`;
      Supplies.el.classList.toggle('empty', Supplies.deadbull === 0);
    }
  }
}
