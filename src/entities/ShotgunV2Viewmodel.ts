import * as THREE from 'three';
import { withShotgun } from './GunModels';
import type { FPSPlayer } from './FPSPlayer';
import { FirstPersonArms } from './RaviVisual';
import { GRIP_L, GRIP_R } from './ShotgunViewmodel';

/**
 * Shotgun Prototype V2 — the testing range's own 12 gauge, and nowhere
 * else. It is the pump gun cut down and beefed up: the same modelled
 * shotgun squashed a fifth shorter and let out a sixth fatter, with a
 * vented heat shield, a muzzle brake, a side saddle of red shells, a thick
 * recoil pad and a hazard-striped prototype plate bolted on. Ravi holds it
 * tucked in closer, it kicks harder, and its pump goes in a blink.
 *
 * A copy of ShotgunViewmodel's workings rather than a subclass: the pump
 * gun (and the quad-barrel it turns into) are left exactly as they are.
 */
export class ShotgunV2Viewmodel {
  readonly root = new THREE.Group();
  private gun = new THREE.Group();
  private model = new THREE.Group();
  private pump = new THREE.Group();
  private forend = new THREE.Group();
  private muzzle = new THREE.Object3D();
  private port = new THREE.Object3D();
  private flashSprite: THREE.Sprite;
  private flashHalo: THREE.Sprite;
  private flashLight: THREE.PointLight;
  private flashCam: THREE.Camera;

  /** The pump gun's 0.9455, then shorter along the barrel and fatter across it. */
  private static readonly SCALE = 0.9455;
  private static readonly LEN = 0.8;
  private static readonly TALL = 1.15;
  private static readonly WIDE = 1.2;
  private static readonly MODEL_Y = 0.0038;
  private static readonly MODEL_Z = 0.09;
  /** The pump stroke in the model's own units (it is scaled with the model: 76 mm here). */
  private static readonly PUMP_TRAVEL = 0.095 / 0.9455;
  /** Where the pump sits, at rest, and how far its stroke goes in gun metres. */
  private static readonly PUMP_Z = 0.09 + (-0.2 - 0.09) * 0.8;
  private static readonly STROKE = 0.095 * 0.8;

  private swayX = 0;
  private swayY = 0;
  private recoil = 0;
  private flashTimer = 0;
  private static readonly KICK = 1.05;

  // Tucked in closer to him than the pump gun (0.2, −0.24, −0.46)
  private basePos = new THREE.Vector3(0.165, -0.215, -0.37);
  private aimPos = new THREE.Vector3(0, -0.087, -0.27);
  private sprintPos = new THREE.Vector3(0.07, -0.28, -0.33);
  private sprintRot = new THREE.Euler(-0.45, 0.75, 0.55);

  aimBlend = 0;
  /** 1 = stowed out of frame, 0 = in hand. */
  stow = 1;
  private sprintBlend = 0;

  // ---- Pump: a fraction of the pump gun's 0.14 + 0.48
  static readonly PUMP_DELAY = 0.05;
  static readonly PUMP_TIME = 0.2;
  private pumpT = Infinity;
  onPumpEvent: ((e: 'back' | 'eject' | 'forward') => void) | null = null;
  private pumpFired = new Set<string>();

  // ---- Shell-by-shell reload, quicker hands than the pump gun's 0.55
  private supportHand!: THREE.Mesh;
  private loadingShell!: THREE.Mesh;
  private arms!: FirstPersonArms;
  reloading = false;
  private reloadT = 0;
  private shellsToLoad = 0;
  private shellsDone = 0;
  static readonly SHELL_TIME = 0.38;
  onReloadEvent: ((e: 'shellIn' | 'done') => void) | null = null;

  startReload(count: number): boolean {
    if (this.reloading || count <= 0) return false;
    this.reloading = true;
    this.reloadT = 0;
    this.shellsToLoad = count;
    this.shellsDone = 0;
    return true;
  }

  cancelReload(): void {
    if (!this.reloading) return;
    this.shellsToLoad = Math.min(this.shellsToLoad, this.shellsDone + 1);
  }

  constructor(camera: THREE.PerspectiveCamera) {
    camera.add(this.root);
    this.root.position.copy(this.basePos);
    this.root.add(this.gun);
    const V2 = ShotgunV2Viewmodel;
    // gun-local point of the pump gun → where it lands on this one
    const at = (x: number, y: number, z: number): THREE.Vector3 =>
      new THREE.Vector3(x * V2.WIDE, V2.MODEL_Y + (y - V2.MODEL_Y) * V2.TALL, V2.MODEL_Z + (z - V2.MODEL_Z) * V2.LEN);

    // The model: +X muzzle, so its X is the length, Z the width
    this.model.rotation.y = Math.PI / 2;
    this.model.scale.set(V2.SCALE * V2.LEN, V2.SCALE * V2.TALL, V2.SCALE * V2.WIDE);
    this.model.position.set(0, V2.MODEL_Y, V2.MODEL_Z);
    this.gun.add(this.model);
    this.model.add(this.forend);

    this.port.position.copy(at(0.021, 0.026, 0.026));
    this.gun.add(this.port);

    this.pump.position.set(0, at(0, -0.004, 0).y, V2.PUMP_Z);
    this.gun.add(this.pump);

    const skin = new THREE.MeshStandardMaterial({ color: 0x8a5c3b, roughness: 0.85 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x4d6f9c, roughness: 0.9 });
    const gripHand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 0.08), skin);
    gripHand.position.copy(at(0, -0.038, 0.228));
    gripHand.position.x = 0;
    gripHand.rotation.x = 0.15;
    this.gun.add(gripHand);
    this.supportHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.062, 0.075), skin);
    this.supportHand.position.set(0, -0.012, 0.01);
    this.pump.add(this.supportHand);
    this.loadingShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0105, 0.0105, 0.06, 10),
      new THREE.MeshStandardMaterial({ color: 0xb32222, roughness: 0.6 })
    );
    const brass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0115, 0.0115, 0.014, 10),
      new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35 })
    );
    brass.position.y = -0.033;
    this.loadingShell.add(brass);
    this.loadingShell.visible = false;
    this.supportHand.add(this.loadingShell);
    this.arms = new FirstPersonArms(this.root, camera).set('r', gripHand, GRIP_R).set('l', this.supportHand, GRIP_L);
    this.arms.replaces(skin, sleeve);

    this.buildBulk(at);

    // The muzzle: out past the brake
    this.muzzle.position.set(0, at(0, 0.042, 0).y, at(0, 0, -0.509).z - 0.05);
    this.gun.add(this.muzzle);
    const flashTex = ShotgunV2Viewmodel.makeFlashTexture();
    this.flashSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    );
    this.flashSprite.visible = false;
    this.muzzle.add(this.flashSprite);
    this.flashHalo = new THREE.Sprite((this.flashSprite.material as THREE.SpriteMaterial).clone());
    this.flashHalo.material.opacity = 0.6;
    this.flashHalo.position.z = -0.03;
    this.flashHalo.visible = false;
    this.muzzle.add(this.flashHalo);
    this.flashLight = new THREE.PointLight(0xffb45e, 0, 7, 1.8);
    camera.add(this.flashLight);
    this.flashCam = camera;

    withShotgun((glb) => {
      glb.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = false;
          m.receiveShadow = false;
          m.frustumCulled = false;
        }
      });
      this.model.add(glb);
      this.model.updateWorldMatrix(true, true);
      for (const name of ['Forend', 'ForendCap', 'ActionBarL', 'ActionBarR']) {
        const part = glb.getObjectByName(name);
        if (part) this.forend.attach(part);
      }
    });
  }

  /** The prototype's add-ons, in gun-local metres. */
  private buildBulk(at: (x: number, y: number, z: number) => THREE.Vector3): void {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2d32, metalness: 0.75, roughness: 0.42 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111214, metalness: 0.4, roughness: 0.7 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.95 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb32222, roughness: 0.55 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35 });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      b.frustumCulled = false;
      this.gun.add(b);
      return b;
    };
    const barrelY = at(0, 0.042, 0).y;
    const zFront = at(0, 0, -0.509).z;
    const zRecv = at(0, 0, 0.0).z;

    // Heat shield over the barrel: a vented sleeve from the receiver to the brake
    const shieldLen = zRecv - zFront - 0.06;
    const shieldZ = (zRecv + zFront) / 2 - 0.03;
    box(0.036, 0.014, shieldLen, metal, 0, barrelY + 0.018, shieldZ);
    box(0.006, 0.02, shieldLen, metal, -0.02, barrelY + 0.01, shieldZ);
    box(0.006, 0.02, shieldLen, metal, 0.02, barrelY + 0.01, shieldZ);
    for (let i = 0; i < 6; i++) {
      const z = zFront + 0.05 + (i / 5) * (shieldLen - 0.08);
      box(0.012, 0.008, 0.022, dark, -0.0235, barrelY + 0.012, z);
      box(0.024, 0.004, 0.018, dark, 0, barrelY + 0.026, z);
    }
    // A post on the shield to aim by
    box(0.006, 0.01, 0.008, new THREE.MeshBasicMaterial({ color: 0xffd23a }), 0, barrelY + 0.03, zFront + 0.035);

    // Muzzle brake: a fat block with ports out of either side
    const brakeZ = zFront - 0.025;
    box(0.05, 0.046, 0.055, metal, 0, barrelY - 0.002, brakeZ);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) box(0.004, 0.03, 0.009, dark, s * 0.0255, barrelY - 0.002, brakeZ - 0.018 + i * 0.018);
    }

    // Side saddle on the receiver's left flank: four red shells, brass up
    // (low on the flank, its brass below the receiver's top, so it's out of the way down the sights)
    const saddleY = at(0, -0.004, 0).y;
    box(0.007, 0.044, 0.098, metal, -0.034, saddleY, zRecv + 0.012);
    for (let i = 0; i < 4; i++) {
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.0098, 0.0098, 0.046, 10), red);
      sh.position.set(-0.044, saddleY - 0.004, zRecv - 0.022 + i * 0.023);
      sh.frustumCulled = false;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0106, 0.0106, 0.011, 10), brass);
      b.position.y = 0.027;
      sh.add(b);
      this.gun.add(sh);
    }

    // A thick recoil pad on the butt
    const buttZ = at(0, 0, 0.455).z;
    box(0.05, 0.14, 0.045, rubber, 0, at(0, -0.02, 0).y - 0.04, buttZ + 0.012);

    // The prototype plate: hazard stripes and its name, on the stock's left face
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#d8b23a';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#111';
    for (let x = -64; x < 256; x += 32) {
      g.beginPath();
      g.moveTo(x, 64);
      g.lineTo(x + 16, 64);
      g.lineTo(x + 32, 44);
      g.lineTo(x + 16, 44);
      g.fill();
    }
    g.font = 'bold 30px monospace';
    g.textAlign = 'center';
    g.fillText('PROTO V2', 128, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.0275), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    plate.rotation.y = -Math.PI / 2;
    plate.position.set(-0.031, at(0, 0.015, 0).y, zRecv + 0.14);
    plate.frustumCulled = false;
    this.gun.add(plate);
    // And a stripe round the forend's front end
    const band = box(0.052, 0.046, 0.012, new THREE.MeshStandardMaterial({ color: 0xd8b23a, roughness: 0.6 }), 0, 0, -0.045);
    band.removeFromParent();
    this.pump.add(band);
  }

  /** Bigger and brighter than the pump gun's star. */
  private static makeFlashTexture(): THREE.Texture {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const mid = S / 2;
    const haze = g.createRadialGradient(mid, mid, 2, mid, mid, mid);
    haze.addColorStop(0, 'rgba(255,240,200,1)');
    haze.addColorStop(0.25, 'rgba(255,190,80,0.75)');
    haze.addColorStop(0.6, 'rgba(230,120,26,0.3)');
    haze.addColorStop(1, 'rgba(150,60,10,0)');
    g.fillStyle = haze;
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'lighter';
    // (the brake throws it out sideways: two long petals left and right)
    for (let i = 0; i < 9; i++) {
      const side = i < 2;
      const a = side ? i * Math.PI : (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      const len = mid * (side ? 1 : 0.5 + Math.random() * 0.4);
      const wide = side ? 0.16 : 0.12 + Math.random() * 0.12;
      const grad = g.createLinearGradient(mid, mid, mid + Math.cos(a) * len, mid + Math.sin(a) * len);
      grad.addColorStop(0, 'rgba(255,245,215,0.95)');
      grad.addColorStop(0.45, 'rgba(255,178,66,0.5)');
      grad.addColorStop(1, 'rgba(255,120,20,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(mid + Math.cos(a - wide) * mid * 0.16, mid + Math.sin(a - wide) * mid * 0.16);
      g.lineTo(mid + Math.cos(a) * len, mid + Math.sin(a) * len);
      g.lineTo(mid + Math.cos(a + wide) * mid * 0.16, mid + Math.sin(a + wide) * mid * 0.16);
      g.closePath();
      g.fill();
    }
    const core = g.createRadialGradient(mid, mid, 0, mid, mid, mid * 0.22);
    core.addColorStop(0, 'rgba(255,255,248,1)');
    core.addColorStop(1, 'rgba(255,214,140,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, S, S);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  rack(): void {
    this.pumpT = 0;
    this.pumpFired.clear();
  }

  muzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.muzzle.getWorldPosition(out);
  }

  ejectedShellPose(): { position: THREE.Vector3; direction: THREE.Vector3 } {
    this.port.updateWorldMatrix(true, false);
    const position = this.port.getWorldPosition(new THREE.Vector3());
    const gunQ = this.gun.getWorldQuaternion(new THREE.Quaternion());
    const direction = new THREE.Vector3(1, 0.8, 0.3).applyQuaternion(gunQ).normalize();
    return { position, direction };
  }

  get pumping(): boolean {
    return this.pumpT < ShotgunV2Viewmodel.PUMP_DELAY + ShotgunV2Viewmodel.PUMP_TIME;
  }

  fire(): void {
    this.recoil = 1;
    this.flashTimer = 0.085;
    this.flashSprite.visible = true;
    this.flashHalo.visible = true;
    const spin = Math.random() * Math.PI * 2;
    this.flashSprite.material.rotation = spin * 0.2;
    this.flashHalo.material.rotation = -spin * 0.6 + Math.random();
    const size = 0.62 + Math.random() * 0.14;
    this.flashSprite.scale.setScalar(size);
    this.flashHalo.scale.setScalar(size * 1.6);
    this.flashLight.intensity = 13;
    this.root.updateMatrixWorld(true);
    this.flashCam.worldToLocal(this.muzzle.getWorldPosition(this.flashLight.position));
    this.pumpT = 0;
    this.pumpFired.clear();
  }

  private pumpEvent(name: 'back' | 'eject' | 'forward'): void {
    if (this.pumpFired.has(name)) return;
    this.pumpFired.add(name);
    this.onPumpEvent?.(name);
  }

  private updatePump(dt: number): [number, number] {
    if (this.pumpT === Infinity) return [0, 0];
    this.pumpT += dt;
    const t = this.pumpT - ShotgunV2Viewmodel.PUMP_DELAY;
    if (t < 0) return [0, 0];
    const T = ShotgunV2Viewmodel.PUMP_TIME;
    if (t >= T) {
      // (a long frame can step clean over the end of the stroke: nothing is skipped)
      this.pumpEvent('back');
      this.pumpEvent('eject');
      this.pumpEvent('forward');
      this.pumpT = Infinity;
      return [0, 0];
    }
    const ease = (x: number): number => x * x * (3 - 2 * x);
    const k = t / T;
    let slide: number;
    if (k < 0.4) {
      slide = ease(k / 0.4);
      if (k > 0.05) this.pumpEvent('back');
    } else if (k < 0.5) {
      slide = 1;
      this.pumpEvent('back');
      this.pumpEvent('eject');
    } else {
      slide = 1 - ease((k - 0.5) / 0.5);
      this.pumpEvent('eject');
      if (k > 0.85) this.pumpEvent('forward');
    }
    const pitch = 0.06 * Math.sin(Math.min(1, k / 0.9) * Math.PI);
    return [slide, pitch];
  }

  private updateReload(dt: number): [number, number, number, number, number, number] {
    if (!this.reloading) {
      this.supportHand.position.set(0, -0.012, 0.01);
      this.loadingShell.visible = false;
      return [0, 0, 0, 0, 0, 0];
    }
    this.reloadT += dt;
    const ease = (x: number): number => x * x * (3 - 2 * x);
    const c01 = (x: number): number => Math.min(1, Math.max(0, x));
    const S = ShotgunV2Viewmodel.SHELL_TIME;
    const idx = Math.floor(this.reloadT / S);
    const totalWanted = this.shellsToLoad;
    while (this.shellsDone < Math.min(idx, totalWanted)) {
      this.shellsDone++;
      this.loadingShell.visible = false;
      this.loadingShell.scale.setScalar(1);
      this.onReloadEvent?.('shellIn');
    }
    if (idx >= totalWanted && this.shellsDone >= totalWanted) {
      const outK = ease(c01((this.reloadT - totalWanted * S) / 0.15));
      this.supportHand.position.set(0, -0.012, 0.01);
      this.loadingShell.visible = false;
      const inBlend = 1 - outK;
      if (outK >= 1) {
        this.reloading = false;
        this.onReloadEvent?.('done');
      }
      return [0.35 * inBlend, 0.12 * inBlend, -0.55 * inBlend, 0.04 * inBlend, 0.02 * inBlend, 0.08 * inBlend];
    }
    const inBlend = ease(c01(this.reloadT / 0.14));
    const rot: [number, number, number] = [0.35 * inBlend, 0.12 * inBlend, -0.55 * inBlend];
    const pos: [number, number, number] = [0.04 * inBlend, 0.02 * inBlend, 0.08 * inBlend];
    const k = c01((this.reloadT - idx * S) / S);
    const below = new THREE.Vector3(-0.12, -0.3, 0.14);
    const atPort = new THREE.Vector3(-0.015, -0.08, 0.19);
    if (k < 0.35) {
      const j = ease(k / 0.35);
      this.supportHand.position.lerpVectors(below, atPort, j);
      this.loadingShell.visible = true;
      this.loadingShell.position.set(0, 0.01, 0.05);
      this.loadingShell.rotation.set(Math.PI / 2 - 0.3, 0, 0);
    } else if (k < 0.6) {
      const j = ease((k - 0.35) / 0.25);
      this.supportHand.position.copy(atPort).add(new THREE.Vector3(0, 0.015 * j, -0.02 * j));
      this.loadingShell.position.set(0, 0.01, 0.05 - 0.05 * j);
      this.loadingShell.scale.setScalar(1 - 0.6 * j);
      if (j > 0.9 && this.shellsDone === idx) {
        this.shellsDone++;
        this.loadingShell.visible = false;
        this.loadingShell.scale.setScalar(1);
        this.onReloadEvent?.('shellIn');
      }
    } else {
      const j = ease((k - 0.6) / 0.4);
      this.supportHand.position.lerpVectors(atPort, below, j);
      this.loadingShell.visible = false;
    }
    return [...rot, ...pos];
  }

  update(dt: number, player: FPSPlayer, mouseDX: number, mouseDY: number, aiming: boolean): void {
    const V2 = ShotgunV2Viewmodel;
    const sprinting = player.sprinting && player.currentSpeed > 4.5;
    const [rlX, rlY, rlZ, rlPosX, rlPosY, rlPosZ] = this.updateReload(dt);
    const [pumpSlide, pumpPitch] = this.updatePump(dt);
    this.aimBlend += ((aiming && !sprinting && !this.reloading ? 1 : 0) - this.aimBlend) * Math.min(1, dt * 12);
    this.sprintBlend += ((sprinting ? 1 : 0) - this.sprintBlend) * Math.min(1, dt * 8);
    const a = this.aimBlend;
    const sp = this.sprintBlend;

    const swayScale = 1 - 0.75 * a;
    this.swayX += (-mouseDX * 0.0001 * swayScale - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (mouseDY * 0.0001 * swayScale - this.swayY) * Math.min(1, dt * 10);

    const { phase, amount } = player.bob;
    const bobScale = (1 - 0.7 * a) * (1 + 1.6 * sp);
    const bobX = Math.sin(phase) * 0.012 * amount * bobScale;
    const bobY = -Math.abs(Math.sin(phase)) * 0.012 * amount * bobScale - (player.crouching ? 0.02 : 0) * (1 - a);
    const sprintSwayX = Math.sin(phase) * 0.035 * sp;
    const sprintSwayY = Math.sin(phase * 2) * 0.018 * sp;
    const sprintRoll = -Math.sin(phase) * 0.08 * sp;

    // A heavier slam than the pump gun's, and back faster for the next one
    this.recoil = Math.max(0, this.recoil - dt * 6);
    const r = this.recoil * this.recoil * (1 - 0.3 * a) * V2.KICK;

    const px = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.basePos.x, this.aimPos.x, a), this.sprintPos.x, sp);
    const py = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.basePos.y, this.aimPos.y, a), this.sprintPos.y, sp);
    const pz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.basePos.z, this.aimPos.z, a), this.sprintPos.z, sp);
    this.root.position.set(
      px + this.swayX + bobX + sprintSwayX + rlPosX,
      py + this.swayY + bobY + sprintSwayY + r * 0.04 + rlPosY,
      pz + r * 0.12 + rlPosZ
    );
    this.root.rotation.set(
      r * 0.42 + this.swayY * 3 + this.sprintRot.x * sp + rlX + pumpPitch,
      this.swayX * 3 + this.sprintRot.y * sp + rlY,
      this.swayX * 1.5 + this.sprintRot.z * sp + sprintRoll + rlZ - r * 0.06
    );
    this.pump.position.z = V2.PUMP_Z + pumpSlide * V2.STROKE;
    this.forend.position.x = -V2.PUMP_TRAVEL * pumpSlide;

    if (this.stow > 0.0001) {
      const s = this.stow;
      this.root.position.y -= s * 0.55;
      this.root.position.z += s * 0.14;
      this.root.rotation.x -= s * 1.1;
    }
    this.root.visible = this.stow < 0.995;
    this.arms.update();

    if (this.flashTimer > 0) {
      this.root.updateMatrixWorld(true);
      this.flashCam.worldToLocal(this.muzzle.getWorldPosition(this.flashLight.position));
      this.flashTimer -= dt;
      this.flashLight.intensity *= 0.6;
      this.flashHalo.scale.multiplyScalar(0.82);
      this.flashHalo.material.opacity *= 0.7;
      if (this.flashTimer <= 0) {
        this.flashHalo.visible = false;
        this.flashHalo.material.opacity = 0.6;
        this.flashSprite.visible = false;
        this.flashLight.intensity = 0;
      }
    }
  }
}
