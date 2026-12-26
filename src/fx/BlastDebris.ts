import * as THREE from 'three';

/**
 * BlastDebris — what a blast tears off and throws: strips of steel slat,
 * lumps of concrete and plaster, splinters of ceiling tile, loose paper.
 * Each kind is one instanced mesh, made with the level and drawn as nothing
 * until burst() is called, so going off costs no new programs and no stall.
 * Every piece flies, tumbles, knocks off the walls, floor and ceiling of the
 * box it's in, and comes to rest where it lands and stays there.
 */

interface Bit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  q: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  size: THREE.Vector3;
  drag: number;
  rest: boolean;
  delay: number;
}

interface Kind {
  mesh: THREE.InstancedMesh;
  bits: Bit[];
  bounce: number;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const R = Math.random;

export class BlastDebris {
  private kinds: Kind[] = [];
  private live = false;
  private m = new THREE.Matrix4();
  private dq = new THREE.Quaternion();

  constructor(scene: THREE.Scene, private room: THREE.Box3, private counts = { steel: 34, stone: 70, tile: 44, paper: 26 }, private lump = 1) {
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, n: number, bounce: number): void => {
      const mesh = new THREE.InstancedMesh(g, mat, n);
      mesh.frustumCulled = false;
      const none = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, none);
      scene.add(mesh);
      this.kinds.push({ mesh, bits: [], bounce });
    };
    const steel = new THREE.MeshStandardMaterial({ color: 0x4d4a47, roughness: 0.55, metalness: 0.6, side: THREE.DoubleSide });
    // A torn strip of slat: bent along its length, its ends ragged
    const strip = new THREE.PlaneGeometry(1, 0.16, 8, 1);
    const p = strip.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      p.setZ(i, 0.22 * x * x + (p.getY(i) > 0 ? 0.03 : 0));
      if (Math.abs(x) > 0.45) p.setY(i, p.getY(i) * (i % 2 ? 0.2 : 0.75));
    }
    strip.computeVertexNormals();
    add(strip, steel, counts.steel, 0.3);
    add(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshLambertMaterial({ color: 0x8c877e }), counts.stone, 0.32);
    add(new THREE.BoxGeometry(1, 0.05, 0.7), new THREE.MeshLambertMaterial({ color: 0xc9c6be }), counts.tile, 0.12);
    add(new THREE.PlaneGeometry(0.21, 0.29), new THREE.MeshLambertMaterial({ color: 0xe9e6dc, side: THREE.DoubleSide }), counts.paper, 0);
  }

  /** Off it goes, from `at`, mostly along `dir`, everything at once. `power` in metres a second; `wide` how much of a wall it comes off. */
  burst(at: THREE.Vector3, dir: THREE.Vector3, power = 11, wide = 2.2): void {
    this.live = true;
    const n = [this.counts.steel, this.counts.stone, this.counts.tile, this.counts.paper];
    const d = dir.clone().normalize();
    const across = Math.abs(d.z) > Math.abs(d.x); // (which way the wall runs)
    this.kinds.forEach((k, j) => {
      k.bits = Array.from({ length: n[j] }, () => {
        const v = power * (0.35 + R() * R() * 1.1) * (j === 3 ? 0.55 : 1);
        const vel = d.clone().multiplyScalar(v).add(V((R() - 0.5) * 3, (R() - 0.25) * 5, (R() - 0.5) * 5));
        const s = j === 0 ? V(0.14 + R() * 0.5, 0.6 + R() * 0.7, 0.5 + R() * 0.7) : j === 1 ? V(1, 0.6 + R() * 0.6, 0.8 + R() * 0.4).multiplyScalar((0.03 + R() * R() * 0.2) * this.lump) : j === 2 ? V(0.07 + R() * 0.24, 0.3, 0.07 + R() * 0.24) : V(1, 1, 1);
        return {
          pos: at.clone().add(V((R() - 0.5) * (across ? wide : 0.5), j === 2 ? 1.2 + R() * 0.4 : (R() - 0.5) * 1.9, (R() - 0.5) * (across ? 0.5 : wide))),
          vel,
          q: new THREE.Quaternion().random(),
          axis: V(R() - 0.5, R() - 0.5, R() - 0.5).normalize(),
          spin: (R() - 0.5) * (j === 3 ? 9 : 26),
          size: s,
          drag: j === 3 ? 1.9 : j === 2 ? 0.7 : 0.18,
          rest: false,
          delay: R() * 0.06
        };
      });
    });
  }

  update(dt: number): void {
    if (!this.live) return;
    const b = this.room;
    let any = false;
    for (const [j, k] of this.kinds.entries()) {
      k.bits.forEach((o, i) => {
        if (o.rest) return;
        any = true;
        if ((o.delay -= dt) > 0) return;
        const f = Math.exp(-o.drag * dt);
        o.vel.multiplyScalar(f);
        o.vel.y -= (j === 3 ? 2.2 : 11) * dt;
        o.pos.addScaledVector(o.vel, dt);
        o.q.premultiply(this.dq.setFromAxisAngle(o.axis, o.spin * dt));
        const r = j === 1 ? o.size.x * 0.4 : 0.02;
        if (o.pos.z < b.min.z + r || o.pos.z > b.max.z - r) {
          o.pos.z = THREE.MathUtils.clamp(o.pos.z, b.min.z + r, b.max.z - r);
          o.vel.z *= -0.35;
        }
        if (o.pos.y > b.max.y - r) {
          o.pos.y = b.max.y - r;
          o.vel.y *= -0.25;
        }
        if (o.pos.y < b.min.y + r) {
          o.pos.y = b.min.y + r;
          o.vel.y = Math.abs(o.vel.y) * k.bounce;
          o.vel.x *= 0.62;
          o.vel.z *= 0.62;
          o.spin *= 0.55;
          if (o.vel.lengthSq() < 0.5) {
            o.rest = true;
            // Flat things lie flat
            if (j !== 1) o.q.setFromEuler(new THREE.Euler(j === 2 ? 0 : -Math.PI / 2, 0, R() * 6.28));
            o.pos.y = b.min.y + (j === 1 ? r : 0.012 + R() * 0.01);
          }
        }
        k.mesh.setMatrixAt(i, this.m.compose(o.pos, o.q, o.size));
      });
      k.mesh.instanceMatrix.needsUpdate = true;
    }
    if (!any) this.live = false;
  }
}
