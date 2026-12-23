import * as THREE from 'three';

/** The smoke off a cigar left in an ashtray: one ribbon, always side on, two strands winding round each other up out of it and spreading. */
export class CigarSmoke {
  readonly mesh: THREE.Mesh;
  private u = { uAt: { value: new THREE.Vector3() }, uT: { value: 0 }, uA: { value: 1 } };

  constructor(at: THREE.Vector3, tall = 0.85) {
    this.u.uAt.value.copy(at);
    const g = new THREE.PlaneGeometry(2, 1, 6, 36);
    g.translate(0, 0.5, 0);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        uniform vec3 uAt; uniform float uT; varying vec2 vP;
        void main() {
          float h = position.y;
          vP = vec2(position.x, h);
          vec3 c = uAt + vec3(0.0, h * ${tall.toFixed(2)}, 0.0);
          c.x += (sin(h * 5.0 - uT * 0.9) * 0.05 + sin(h * 11.0 - uT * 1.6) * 0.018) * h;
          c.z += (cos(h * 4.3 - uT * 0.7) * 0.05 - 0.05) * h;
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - uAt));
          c += side * position.x * mix(0.006, 0.12, pow(h, 0.8));
          gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.0);
        }`,
      fragmentShader: `
        uniform float uT; uniform float uA; varying vec2 vP;
        void main() {
          float h = vP.y;
          float w = mix(0.75, 0.3, smoothstep(0.0, 0.25, h)) + h * 0.25;
          float a = sin(h * 9.0 - uT * 1.25) * 0.55 * smoothstep(0.05, 0.4, h);
          float b = sin(h * 7.0 - uT * 1.05 + 2.4) * 0.5 * smoothstep(0.05, 0.4, h);
          float s = smoothstep(w, 0.0, abs(vP.x - a)) + 0.7 * smoothstep(w, 0.0, abs(vP.x - b));
          s *= smoothstep(1.0, 0.8, abs(vP.x));
          s *= smoothstep(0.0, 0.03, h) * pow(1.0 - h, 1.3);
          s *= 0.75 + 0.25 * sin(h * 23.0 - uT * 3.0);
          gl_FragColor = vec4(vec3(0.80, 0.78, 0.76), s * 0.34 * uA);
        }`
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** `k`: how much of it there is (none, once she's going down). */
  update(dt: number, k = 1): void {
    this.u.uT.value += dt;
    this.u.uA.value += (k - this.u.uA.value) * Math.min(1, dt * 1.5);
    this.mesh.visible = this.u.uA.value > 0.01;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
