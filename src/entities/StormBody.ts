import * as THREE from 'three';
import { HitmanVisual, type HandGoal, type HitmanDrive } from './HitmanVisual';
import type { StormFigure } from './StormFigure';

/**
 * One of the game's own people (the same modelled man as everybody in it),
 * doing what a StormFigure's joints are doing: scaled to its size, dressed
 * for the street, and with a face that can scream.
 */
export interface StormDress {
  /** His height against the model's (1.745 m), and his head's against that. */
  scale: number;
  head: number;
  skin: number;
  hair: number;
  /** A style of the model's hair. */
  style: string;
  top: number;
  legs: number;
  shoes: number;
  /** How broad for his height. */
  girth: number;
}

export class StormBody {
  readonly visual: HitmanVisual;
  private drive: HitmanDrive;
  private head: THREE.Object3D;
  private feet: THREE.Object3D[];
  private own: THREE.Material[] = [];

  constructor(private readonly fig: StormFigure, private readonly d: StormDress) {
    const look = HitmanVisual.lookFor(1, 'staff');
    this.visual = new HitmanVisual({ ...look, skin: d.skin, hairColor: d.hair, hair: d.style, shirt: d.top });
    const model = this.visual.model;
    model.scale.set(d.scale * d.girth, d.scale, d.scale * d.girth);
    fig.root.add(model);
    const mine = new Map<string, THREE.Material>();
    const dye = (m: THREE.Material): THREE.Material => {
      const hex = m.name === 'HM_Chinos' ? d.legs : m.name === 'HM_Shoe' ? d.shoes : null;
      if (hex === null) return m;
      let c = mine.get(m.name);
      if (!c) {
        c = m.clone();
        (c as THREE.MeshStandardMaterial).color.setHex(hex);
        mine.set(m.name, c);
        this.own.push(c);
      }
      return c;
    };
    model.traverse((o) => {
      if (o.name === 'HitmanCap') o.visible = false;
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // (always in the picture when he's shown: he's thrown further than his bounds go)
      m.frustumCulled = false;
      m.material = Array.isArray(m.material) ? m.material.map(dye) : dye(m.material);
    });
    this.head = model.getObjectByName('Head')!;
    this.head.scale.setScalar(d.head);
    this.feet = ['Foot_L', 'Foot_R'].map((n) => model.getObjectByName(n)!);
    const j = fig.j;
    const goal = (): HandGoal => ({ w: 0, at: new THREE.Vector3(), thumb: null, palm: null, curl: 0.2 });
    this.drive = {
      pelvis: j.hips, torso: j.torso, head: j.head, armL: j.armL, armR: j.armR, foreL: j.foreL, foreR: j.foreR,
      legL: j.thighL, legR: j.thighR, shinL: j.shinL, shinR: j.shinR, kneel: 0, handL: goal(), handR: goal()
    };
  }

  /**
   * After the figure's joints are set (and its matrices worked out): the body
   * onto them. `grip` is how far each hand is held to where the figure's is,
   * and shut; `afoot` stands him on the ground on whichever foot's down.
   */
  update(grip: [number, number], curl: [number, number], mouth: number, afoot = false): void {
    if (!this.fig.root.visible) return;
    const { drive, visual } = this;
    visual.model.position.y = 0;
    visual.model.updateWorldMatrix(true, false);
    for (const [k, sd] of [[0, 'L'], [1, 'R']] as const) {
      const h = k ? drive.handR : drive.handL;
      h.w = grip[k];
      h.curl = curl[k];
      this.fig.jointWorld(`hand${sd}`, h.at);
    }
    drive.plantL = drive.plantR = 0;
    visual.sync(drive);
    if (afoot) {
      visual.model.updateMatrixWorld(true);
      const low = Math.min(...this.feet.map((f) => f.matrixWorld.elements[13]));
      visual.model.position.y = HitmanVisual.restOf('Foot_L').modelP.y * this.d.scale - low + this.fig.root.position.y;
    }
    visual.setScream(mouth);
  }

  dispose(): void {
    for (const m of this.own) m.dispose();
  }
}
