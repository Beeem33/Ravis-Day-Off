import * as THREE from 'three';

/**
 * The pump gun's moving parts, in the model's own metres: the bolt and its
 * extractor, drawn back with the pump and run home with it; and the shell
 * lifter, on its pin at the back, tipped up by a shell going in past it and
 * as the bolt comes forward over the next one.
 */
export function gunWorks(glb: THREE.Object3D): (slide: number, lift: number) => void {
  const bolt = ['Bolt', 'Extractor'].map((n) => glb.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
  const from = bolt.map((o) => o.position.x);
  const lifter = glb.getObjectByName('ShellLifter');
  const pin = new THREE.Group();
  if (lifter?.parent) {
    pin.position.set(0.014, -0.012, 0);
    lifter.parent.add(pin);
    for (const n of ['ShellLifter', 'LifterFace']) {
      const o = glb.getObjectByName(n);
      if (!o) continue;
      o.position.sub(pin.position);
      pin.add(o);
    }
  }
  return (slide, lift) => {
    bolt.forEach((o, i) => (o.position.x = from[i] - 0.085 * slide));
    pin.rotation.z = 0.3 * Math.max(lift, Math.sin(Math.min(1, slide) * Math.PI) * 0.8);
  };
}
