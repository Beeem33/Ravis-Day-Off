import * as THREE from 'three';
import { KIND_GLOW } from '../entities/AlienCreatures';

/**
 * A pool of the alien acid on the ground: a ragged-edged disc of glowing
 * green, its surface churning, bubbles rising and popping in it. Fade it in
 * and out with `uFade`, run it with `uT`.
 */
let puddleShader: { vertexShader: string; fragmentShader: string } | null = null;
export function puddleMaterial(seed: number, color = KIND_GLOW.acid): THREE.ShaderMaterial {
  puddleShader ??= {
    vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      uniform float uT; uniform float uFade; uniform float uSeed; uniform vec3 uCol;
      varying vec2 vUv; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p);
        float a = atan(p.y, p.x);
        float edge = 0.78 + 0.18 * n(vec2(a * 2.5 + uSeed, uSeed * 3.0));
        if (r > edge) discard;
        float b = n(vW.xz * 3.5 + vec2(uT * 0.5, -uT * 0.3));
        vec3 c = mix(uCol * 0.35, uCol * 1.5, b);
        vec2 cell = floor(vW.xz * 3.0); vec2 f = fract(vW.xz * 3.0) - 0.5;
        float rr = h(cell + uSeed); float life = fract(uT * (0.6 + rr) + rr * 7.0);
        c += vec3(0.9, 1.0, 0.7) * smoothstep(0.07, 0.0, abs(length(f) - life * 0.42)) * step(0.55, rr) * (1.0 - life);
        c = mix(c, uCol * 0.2, smoothstep(edge - 0.06, edge, r) * 0.6);
        gl_FragColor = vec4(c, smoothstep(edge, edge - 0.1, r) * 0.9 * uFade);
      }`
  };
  return new THREE.ShaderMaterial({
    ...puddleShader,
    uniforms: { uT: { value: 0 }, uFade: { value: 0 }, uSeed: { value: seed }, uCol: { value: new THREE.Color(color) } },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4
  });
}
