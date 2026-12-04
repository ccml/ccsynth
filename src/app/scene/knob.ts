import type { Scene } from '@babylonjs/core/scene';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { ParamDescriptor } from '../core/synth/synth-params';

/** Course angulaire du potentiomètre : 270°, de 7h à 5h. */
export const KNOB_SWEEP = (270 * Math.PI) / 180;
export const KNOB_RADIUS = 0.24;

export interface KnobMaterials {
  readonly body: Material;
  readonly cap: Material;
  readonly indicator: Material;
  readonly skirt: Material;
  /** Anneau MIDI learn : potentiomètre associé à un knob MIDI. */
  readonly learnMapped: Material;
  /** Anneau MIDI learn : potentiomètre en attente d'un knob MIDI. */
  readonly learnTarget: Material;
}

export type KnobLearnState = 'off' | 'free' | 'mapped' | 'target';

export interface KnobMetadata {
  readonly paramKey: ParamDescriptor['key'];
}

/** Angle (rotation Y, sens horaire vu de dessus) pour une position normalisée. */
export const knobAngle = (normalized: number) => -KNOB_SWEEP / 2 + normalized * KNOB_SWEEP;

export class Knob {
  readonly meshes: Mesh[];
  private readonly rotor: TransformNode;
  private readonly ring: Mesh;
  private learnState: KnobLearnState = 'off';
  private normalized = Number.NaN;

  constructor(
    scene: Scene,
    readonly desc: ParamDescriptor,
    parent: TransformNode,
    x: number,
    z: number,
    private readonly materials: KnobMaterials,
  ) {
    const name = `knob:${desc.key}`;
    const root = new TransformNode(name, scene);
    root.parent = parent;
    root.position.set(x, 0, z);

    const skirt = CreateCylinder(
      `${name}:skirt`,
      { diameter: KNOB_RADIUS * 2.25, height: 0.05, tessellation: 48 },
      scene,
    );
    skirt.parent = root;
    skirt.position.y = 0.025;
    skirt.material = materials.skirt;

    this.rotor = new TransformNode(`${name}:rotor`, scene);
    this.rotor.parent = root;
    this.rotor.position.y = 0.05;

    const bodyHeight = 0.26;
    const body = CreateCylinder(
      `${name}:body`,
      {
        diameterTop: KNOB_RADIUS * 1.72,
        diameterBottom: KNOB_RADIUS * 2,
        height: bodyHeight,
        tessellation: 48,
      },
      scene,
    );
    body.parent = this.rotor;
    body.position.y = bodyHeight / 2;
    body.material = materials.body;

    const cap = CreateCylinder(
      `${name}:cap`,
      { diameter: KNOB_RADIUS * 1.55, height: 0.02, tessellation: 48 },
      scene,
    );
    cap.parent = this.rotor;
    cap.position.y = bodyHeight + 0.01;
    cap.material = materials.cap;

    // Trait de repère : du centre au bord du capuchon, prolongé sur le flanc
    // pour rester lisible quelle que soit l'inclinaison de la caméra.
    const capRadius = KNOB_RADIUS * 0.775;
    const indicator = CreateBox(
      `${name}:indicator`,
      { width: 0.06, height: 0.02, depth: capRadius * 0.85 },
      scene,
    );
    indicator.parent = this.rotor;
    indicator.position.set(0, bodyHeight + 0.03, capRadius * 0.55);
    indicator.material = materials.indicator;

    // Le flanc est conique : on incline la barre pour qu'elle épouse la surface.
    const flankSlope = Math.atan((KNOB_RADIUS * 2 - KNOB_RADIUS * 1.72) / 2 / bodyHeight);
    const flank = CreateBox(
      `${name}:indicator:flank`,
      { width: 0.06, height: bodyHeight * 0.9, depth: 0.02 },
      scene,
    );
    flank.parent = this.rotor;
    flank.position.set(0, bodyHeight / 2, KNOB_RADIUS * 0.93 + 0.004);
    flank.rotation.x = flankSlope;
    flank.material = materials.indicator;

    this.ring = CreateTorus(
      `${name}:learn`,
      { diameter: KNOB_RADIUS * 2.7, thickness: 0.035, tessellation: 48 },
      scene,
    );
    this.ring.parent = root;
    this.ring.position.y = 0.02;
    this.ring.isPickable = false;
    this.ring.setEnabled(false);

    this.meshes = [skirt, body, cap, indicator, flank];
    const metadata: KnobMetadata = { paramKey: desc.key };
    for (const mesh of this.meshes) {
      mesh.metadata = metadata;
      mesh.isPickable = true;
    }
  }

  setLearnState(state: KnobLearnState): void {
    if (state === this.learnState) {
      return;
    }
    this.learnState = state;
    this.ring.setEnabled(state === 'mapped' || state === 'target');
    this.ring.material =
      state === 'target' ? this.materials.learnTarget : this.materials.learnMapped;
  }

  setNormalized(normalized: number): void {
    if (normalized !== this.normalized) {
      this.normalized = normalized;
      this.rotor.rotation.y = knobAngle(normalized);
    }
  }
}
