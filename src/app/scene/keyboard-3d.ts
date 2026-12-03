import type { Scene } from '@babylonjs/core/scene';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';

/** Clavier 4 octaves : C2 (36) à C6 (84). */
export const FIRST_NOTE = 36;
export const LAST_NOTE = 84;
export const WHITE_KEY_DEPTH = 2.2;

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const PRESS_DEPTH = 0.05;
const PRESS_TILT = 0.035;

export const isBlackKey = (note: number) => BLACK_PITCH_CLASSES.has(note % 12);

export interface KeyMaterials {
  readonly white: Material;
  readonly black: Material;
  readonly whitePressed: Material;
  readonly blackPressed: Material;
}

export interface KeyMetadata {
  readonly note: number;
}

interface KeyState {
  readonly mesh: Mesh;
  readonly black: boolean;
  readonly baseY: number;
}

export class Keyboard3D {
  readonly meshes: Mesh[] = [];
  private readonly keys = new Map<number, KeyState>();
  private readonly pressed = new Set<number>();

  constructor(scene: Scene, parent: TransformNode, width: number, private readonly materials: KeyMaterials) {
    let whiteCount = 0;
    for (let n = FIRST_NOTE; n <= LAST_NOTE; n++) {
      if (!isBlackKey(n)) whiteCount++;
    }
    const keyWidth = width / whiteCount;
    const x0 = -width / 2;
    let whiteIndex = 0;

    for (let note = FIRST_NOTE; note <= LAST_NOTE; note++) {
      const black = isBlackKey(note);
      let mesh: Mesh;
      if (black) {
        const depth = WHITE_KEY_DEPTH * 0.6;
        mesh = CreateBox(`key:${note}`, { width: keyWidth * 0.58, height: 0.26, depth }, scene);
        mesh.position.set(x0 + whiteIndex * keyWidth, 0.25, WHITE_KEY_DEPTH / 2 - depth / 2);
        mesh.material = materials.black;
      } else {
        mesh = CreateBox(`key:${note}`, { width: keyWidth * 0.94, height: 0.24, depth: WHITE_KEY_DEPTH }, scene);
        mesh.position.set(x0 + (whiteIndex + 0.5) * keyWidth, 0.12, 0);
        mesh.material = materials.white;
        whiteIndex++;
      }
      mesh.parent = parent;
      const metadata: KeyMetadata = { note };
      mesh.metadata = metadata;
      mesh.isPickable = true;
      this.meshes.push(mesh);
      this.keys.set(note, { mesh, black, baseY: mesh.position.y });
    }
  }

  setPressed(notes: ReadonlySet<number>): void {
    for (const [note, key] of this.keys) {
      const on = notes.has(note);
      if (on === this.pressed.has(note)) {
        continue;
      }
      if (on) {
        this.pressed.add(note);
      } else {
        this.pressed.delete(note);
      }
      key.mesh.position.y = key.baseY - (on ? PRESS_DEPTH : 0);
      key.mesh.rotation.x = on ? -PRESS_TILT : 0;
      key.mesh.material = key.black
        ? on ? this.materials.blackPressed : this.materials.black
        : on ? this.materials.whitePressed : this.materials.white;
    }
  }
}
