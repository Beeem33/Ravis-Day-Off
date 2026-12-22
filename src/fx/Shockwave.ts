import * as THREE from 'three';

const N = 4;

interface Wave {
  on: boolean;
  at: THREE.Vector3;
  r: number;
  max: number;
  wall: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  flat: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
}

/**
 * Shockwaves — rings going out along the ground from where something very
 * heavy came down: a low curtain of thrown dirt lit from under, with a bright
 * line at its foot. To be jumped. `onPass` is told the radius each front has
 * just gone from and to.
 */
export class Shockwaves {
  private readonly waves: Wave[] = [];
  private readonly tex: THREE.CanvasTexture;
  onPass: ((at: THREE.Vector3, from: number, to: number) => void) | null = null;

  constructor(
    private scene: THREE.Scene,
    private speed: number
  ) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 64;
    const g = c.getContext('2d')!;
    // Alpha up the curtain: solid at the foot, torn into tongues at the top
    for (let x = 0; x < 512; x += 2) {
      const h = 22 + 14 * Math.sin((x / 512) * Math.PI * 22) + 10 * Math.sin((x / 512) * Math.PI * 58 + 1) + Math.random() * 14;
      const grd = g.createLinearGradient(0, 64, 0, 64 - h);
      grd.addColorStop(0, 'rgba(255,240,205,1)');
      grd.addColorStop(0.25, 'rgba(255,170,80,0.85)');
      grd.addColorStop(1, 'rgba(150,100,70,0)');
      g.fillStyle = grd;
      g.fillRect(x, 64 - h, 2, h);
    }
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.wrapS = THREE.RepeatWrapping;
    this.tex.repeat.set(3, 1);
    for (let i = 0; i < N; i++) {
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 72, 1, true).translate(0, 0.5, 0),
        new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false })
      );
      const flat = new THREE.Mesh(
        new THREE.RingGeometry(0.955, 1, 72).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      );
      for (const m of [wall, flat]) {
        m.visible = false;
        m.frustumCulled = false;
        m.renderOrder = 3;
        scene.add(m);
      }
      this.waves.push({ on: false, at: new THREE.Vector3(), r: 0, max: 0, wall, flat });
    }
  }

  send(at: THREE.Vector3, max: number): void {
    const w = this.waves.find((v) => !v.on) ?? this.waves[0];
    w.on = true;
    w.at.copy(at);
    w.r = 1.2;
    w.max = max;
  }

  update(dt: number): void {
    for (const w of this.waves) {
      if (!w.on) continue;
      const from = w.r;
      w.r += this.speed * dt;
      this.onPass?.(w.at, from, w.r);
      if (w.r >= w.max) {
        w.on = w.wall.visible = w.flat.visible = false;
        continue;
      }
      const k = 1 - w.r / w.max;
      const h = 0.55 + 0.75 * k;
      w.wall.visible = w.flat.visible = true;
      w.wall.position.set(w.at.x, 0.03, w.at.z);
      w.wall.scale.set(w.r, h, w.r);
      w.wall.rotation.y = w.r * 0.05;
      w.wall.material.opacity = Math.min(1, 0.35 + k);
      w.flat.position.set(w.at.x, 0.07, w.at.z);
      w.flat.scale.setScalar(w.r);
      w.flat.material.opacity = Math.min(0.9, 0.3 + k * 0.8);
    }
  }

  clear(): void {
    for (const w of this.waves) w.on = w.wall.visible = w.flat.visible = false;
  }

  dispose(): void {
    for (const w of this.waves) {
      for (const m of [w.wall, w.flat]) {
        this.scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
    }
    this.tex.dispose();
  }
}
