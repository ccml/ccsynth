// Imports unitaires pour permettre le tree-shaking de Babylon.js.
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { PointerEventTypes, type PointerInfoPre } from '@babylonjs/core/Events/pointerEvents';

import {
  PARAM_INDEX,
  ParamDescriptor,
  ParamKey,
  SECTIONS,
  SectionId,
  SynthPatch,
  paramsOfSection,
  toNormalized,
} from '../core/synth/synth-params';
import { KNOB_RADIUS, Knob, KnobMetadata, knobAngle } from './knob';
import { KeyMetadata, Keyboard3D, WHITE_KEY_DEPTH } from './keyboard-3d';
import { registerBabylonExtensions } from './babylon-setup';

export interface LearnState {
  readonly active: boolean;
  readonly target: ParamKey | null;
  readonly mapped: ReadonlySet<ParamKey>;
}

export interface StageCallbacks {
  onParamChange(key: ParamKey, normalized: number): void;
  onParamReset(key: ParamKey): void;
  /** Clic sur un potentiomètre en mode MIDI learn. */
  onLearnSelect(key: ParamKey): void;
  onNoteOn(note: number): void;
  onNoteOff(note: number): void;
  /** Premier geste utilisateur sur le canvas (démarrage audio). */
  onInteraction(): void;
}

// --- Géométrie (unités Babylon) -------------------------------------------
const CASE_W = 15.8;
const CASE_D = 7.2;
const CASE_H = 0.5;
const PANEL_W = 15;
const PANEL_D = PANEL_W / 4; // ratio identique à la texture 4096x1024
const PANEL_TILT = -0.3;
const COL_W = 0.76;
const SECTION_GAP = 0.22;
const ROW_Z = [0.6, -0.8];
const TITLE_Z = 1.45;
const LABEL_OFFSET = 0.45;
const KEYBOARD_Z = -2.12;
const STRIP_Z_BACK = 0.06;
const STRIP_Z_FRONT = KEYBOARD_Z + WHITE_KEY_DEPTH / 2;

const PANEL_TEX_W = 4096;
const PANEL_TEX_H = 1024;
const PX_PER_UNIT = PANEL_TEX_W / PANEL_W;

const FONT = '"Helvetica Neue", Arial, sans-serif';

const ACCENTS: Readonly<Record<SectionId, string>> = {
  vco1: '#ff8a3d',
  vco2: '#ff8a3d',
  vco3: '#ff8a3d',
  vcf: '#f5c542',
  fenv: '#4fd1c5',
  aenv: '#4fd1c5',
  lfo: '#b78cff',
  out: '#e8e8ec',
};

// --- Interaction ----------------------------------------------------------
const DRAG_SENSITIVITY = 0.005;
const FINE_DRAG_SENSITIVITY = 0.001;
const STEPPED_DRAG_SENSITIVITY = 0.012;
const CLICK_TOLERANCE_PX = 3;
const DOUBLE_CLICK_MS = 320;

interface SectionLayout {
  readonly id: SectionId;
  readonly title: string;
  readonly x: number;
  readonly width: number;
}

interface KnobLayout {
  readonly desc: ParamDescriptor;
  readonly x: number;
  readonly z: number;
  readonly accent: string;
}

interface KnobDrag {
  readonly key: ParamKey;
  readonly pointerId: number;
  lastY: number;
  travel: number;
  value: number;
}

/**
 * Scène Babylon.js du synthétiseur : boîtier, panneau de contrôle avec
 * potentiomètres manipulables, clavier 4 octaves, afficheur LCD et LED MIDI.
 * Classe indépendante d'Angular : le composant hôte la pilote via setPatch(),
 * setActiveNotes(), setDisplay() et pulseMidi().
 */
export class SynthStage {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly knobs = new Map<ParamKey, Knob>();
  private readonly keyboard: Keyboard3D;
  private readonly lcd: DynamicTexture;
  private readonly ledMaterial: StandardMaterial;
  private readonly resizeObserver: ResizeObserver;
  private panelNode!: TransformNode;

  private patch?: SynthPatch;
  private learning = false;
  private drag?: KnobDrag;
  /** pointerId -> note jouée à la souris / au doigt. */
  private readonly notePointers = new Map<number, number>();
  private lastKnobDown?: { key: ParamKey; time: number };
  private ledLevel = 0;
  private interacted = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: StageCallbacks,
  ) {
    registerBabylonExtensions();
    this.engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: false }, true);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.045, 0.05, 0.065, 1);

    this.camera = this.createCamera();
    const shadows = this.createLights();
    const glow = new GlowLayer('glow', this.scene, { mainTextureSamples: 4 });
    glow.intensity = 0.7;

    const casing = this.createCase();
    const panel = this.createPanel();
    this.keyboard = this.createKeyboard();
    this.lcd = this.createLcd(glow);
    this.ledMaterial = this.createLed();
    this.createBrandStrip();

    for (const mesh of [...casing, ...panel]) {
      mesh.receiveShadows = true;
    }
    for (const knob of this.knobs.values()) {
      knob.meshes.forEach((m) => shadows.addShadowCaster(m, false));
    }
    this.keyboard.meshes.forEach((m) => {
      shadows.addShadowCaster(m, false);
      m.receiveShadows = true;
    });

    this.scene.onPrePointerObservable.add((info) => this.onPointer(info));

    this.engine.runRenderLoop(() => {
      this.updateLed();
      this.scene.render();
    });
    this.resizeObserver = new ResizeObserver(() => this.engine.resize());
    this.resizeObserver.observe(canvas);

    this.setDisplay('CCSYNTH', 'READY');
  }

  // --- API publique ---------------------------------------------------------

  setPatch(patch: SynthPatch): void {
    this.patch = patch;
    for (const [key, knob] of this.knobs) {
      knob.setNormalized(toNormalized(knob.desc, patch[key]));
    }
  }

  setLearnState(state: LearnState): void {
    this.learning = state.active;
    for (const [key, knob] of this.knobs) {
      knob.setLearnState(
        !state.active
          ? 'off'
          : key === state.target
            ? 'target'
            : state.mapped.has(key)
              ? 'mapped'
              : 'free',
      );
    }
  }

  setActiveNotes(notes: ReadonlySet<number>): void {
    this.keyboard.setPressed(notes);
  }

  setDisplay(title: string, value: string): void {
    const ctx = this.lcd.getContext() as unknown as CanvasRenderingContext2D;
    const { width, height } = this.lcd.getSize();
    ctx.fillStyle = '#0b1a11';
    ctx.fillRect(0, 0, width, height);
    // Trame de pixels discrète.
    ctx.fillStyle = 'rgba(125, 255, 176, 0.04)';
    for (let y = 0; y < height; y += 6) {
      ctx.fillRect(0, y, width, 2);
    }
    ctx.fillStyle = '#7dffb0';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `bold 52px "Courier New", monospace`;
    ctx.fillText(title.toUpperCase(), 32, height * 0.3);
    ctx.font = `bold 84px "Courier New", monospace`;
    ctx.fillText(value, 32, height * 0.7);
    this.lcd.update();
  }

  pulseMidi(): void {
    this.ledLevel = 1;
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }

  // --- Construction de la scène ---------------------------------------------

  private createCamera(): ArcRotateCamera {
    const camera = new ArcRotateCamera(
      'camera',
      -Math.PI / 2,
      0.92,
      14,
      new Vector3(0, 0.6, -0.1),
      this.scene,
    );
    camera.lowerRadiusLimit = 7;
    camera.upperRadiusLimit = 26;
    camera.lowerBetaLimit = 0.25;
    camera.upperBetaLimit = 1.45;
    camera.lowerAlphaLimit = -Math.PI / 2 - 1.1;
    camera.upperAlphaLimit = -Math.PI / 2 + 1.1;
    camera.wheelPrecision = 40;
    camera.panningSensibility = 0;
    camera.minZ = 0.1;
    camera.attachControl(true);
    return camera;
  }

  private createLights(): ShadowGenerator {
    const hemi = new HemisphericLight('ambient', new Vector3(0.2, 1, -0.3), this.scene);
    hemi.intensity = 0.55;
    hemi.groundColor = new Color3(0.08, 0.08, 0.1);

    const sun = new DirectionalLight('key', new Vector3(-0.35, -1, 0.55), this.scene);
    sun.position = new Vector3(6, 14, -9);
    sun.intensity = 0.85;

    const shadows = new ShadowGenerator(2048, sun);
    shadows.usePercentageCloserFiltering = true;
    shadows.bias = 0.0015;
    shadows.darkness = 0.35;
    return shadows;
  }

  private material(
    name: string,
    diffuse: string,
    options: { specular?: number; emissive?: string; roughness?: number } = {},
  ) {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(diffuse);
    mat.specularColor = new Color3(1, 1, 1).scale(options.specular ?? 0.15);
    mat.specularPower = options.roughness ?? 48;
    if (options.emissive) {
      mat.emissiveColor = Color3.FromHexString(options.emissive);
    }
    return mat;
  }

  private createCase(): AbstractMesh[] {
    const body = CreateBox('case', { width: CASE_W, height: CASE_H, depth: CASE_D }, this.scene);
    body.position.y = CASE_H / 2;
    body.material = this.material('case', '#25262c', { specular: 0.25 });

    const wood = this.material('wood', '#5a321b', { specular: 0.2, roughness: 24 });
    const cheeks = [-1, 1].map((side) => {
      const cheek = CreateBox(
        `cheek:${side}`,
        { width: 0.4, height: 1.9, depth: CASE_D + 0.1 },
        this.scene,
      );
      cheek.position.set(side * (CASE_W / 2 + 0.2), 0.95, 0);
      cheek.material = wood;
      return cheek;
    });

    const floor = CreateGround('floor', { width: 60, height: 40 }, this.scene);
    floor.position.y = -0.001;
    floor.material = this.material('floor', '#121318', { specular: 0 });
    return [body, ...cheeks, floor];
  }

  private createPanel(): AbstractMesh[] {
    const node = new TransformNode('panel', this.scene);
    this.panelNode = node;
    node.position.set(0, 1.1, 1.8);
    node.rotation.x = PANEL_TILT;

    const housing = CreateBox(
      'panel:housing',
      { width: PANEL_W + 0.1, height: 1.4, depth: PANEL_D + 0.1 },
      this.scene,
    );
    housing.parent = node;
    housing.position.y = -0.71;
    housing.material = this.material('housing', '#1a1b20', { specular: 0.2 });
    housing.isPickable = false;

    const sections = this.computeSections();
    const layout = this.computeLayout(sections);
    const texture = new DynamicTexture(
      'panel:tex',
      { width: PANEL_TEX_W, height: PANEL_TEX_H },
      this.scene,
      true,
    );
    texture.anisotropicFilteringLevel = 8;
    this.drawPanel(texture, sections, layout);

    const face = CreateGround('panel:face', { width: PANEL_W, height: PANEL_D }, this.scene);
    face.parent = node;
    face.position.y = 0.001;
    const faceMat = this.material('panel:face', '#ffffff', { specular: 0.12 });
    faceMat.diffuseTexture = texture;
    face.material = faceMat;
    face.isPickable = false;

    const knobMaterials = {
      body: this.material('knob:body', '#1c1c20', { specular: 0.35, roughness: 64 }),
      cap: this.material('knob:cap', '#3a3c43', { specular: 0.6, roughness: 96 }),
      indicator: this.material('knob:indicator', '#ffffff', { emissive: '#f2f2f2', specular: 0 }),
      learnMapped: this.material('knob:learn:mapped', '#1f6b45', { emissive: '#3fcf86' }),
      learnTarget: this.material('knob:learn:target', '#6b4a10', { emissive: '#ffb02e' }),
    };
    const skirts = new Map<string, StandardMaterial>();
    for (const item of layout) {
      let skirt = skirts.get(item.accent);
      if (!skirt) {
        skirt = this.material(`skirt:${item.accent}`, item.accent, { specular: 0.3 });
        skirts.set(item.accent, skirt);
      }
      const knob = new Knob(this.scene, item.desc, node, item.x, item.z, {
        ...knobMaterials,
        skirt,
      });
      this.knobs.set(item.desc.key, knob);
    }
    return [housing, face];
  }

  private computeSections(): SectionLayout[] {
    const totalCols = SECTIONS.reduce((sum, s) => sum + s.columns, 0);
    let x = -(totalCols * COL_W + (SECTIONS.length - 1) * SECTION_GAP) / 2;
    return SECTIONS.map((section) => {
      const width = section.columns * COL_W;
      const layout = { id: section.id, title: section.title, x, width };
      x += width + SECTION_GAP;
      return layout;
    });
  }

  private computeLayout(sections: SectionLayout[]): KnobLayout[] {
    return sections.flatMap((section) => {
      const columns = SECTIONS.find((s) => s.id === section.id)!.columns;
      return paramsOfSection(section.id).map((desc, i) => ({
        desc,
        x: section.x + ((i % columns) + 0.5) * COL_W,
        z: ROW_Z[Math.floor(i / columns)],
        accent: ACCENTS[section.id],
      }));
    });
  }

  /** Emplacement de l'afficheur et de la LED : section OUTPUT, à côté du volume. */
  private outputArea(): { x: number; width: number; ledX: number } {
    const out = this.computeSections().find((s) => s.id === 'out')!;
    return { x: out.x + out.width / 2, width: out.width - 0.12, ledX: out.x + 2 * COL_W };
  }

  private drawPanel(
    texture: DynamicTexture,
    sections: SectionLayout[],
    layout: KnobLayout[],
  ): void {
    const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
    const px = (x: number) => (x + PANEL_W / 2) * PX_PER_UNIT;
    const py = (z: number) => (PANEL_D / 2 - z) * PX_PER_UNIT;

    const gradient = ctx.createLinearGradient(0, 0, 0, PANEL_TEX_H);
    gradient.addColorStop(0, '#202127');
    gradient.addColorStop(1, '#16171c');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, PANEL_TEX_W, PANEL_TEX_H);

    // Sections : titres, filets d'accent, séparateurs.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    sections.forEach(({ id, title, x, width }, index) => {
      const center = px(x + width / 2);
      const accent = ACCENTS[id];
      ctx.fillStyle = accent;
      ctx.font = `bold 50px ${FONT}`;
      ctx.fillText(title, center, py(TITLE_Z));
      ctx.fillRect(px(x + 0.08), py(TITLE_Z) + 38, (width - 0.16) * PX_PER_UNIT, 5);
      if (index > 0) {
        ctx.fillStyle = '#2e3038';
        ctx.fillRect(px(x - SECTION_GAP / 2) - 2, 40, 4, PANEL_TEX_H - 80);
      }
    });

    const { ledX } = this.outputArea();
    ctx.fillStyle = '#d9dae0';
    ctx.font = `bold 30px ${FONT}`;
    ctx.fillText('MIDI', px(ledX), py(ROW_Z[0] - LABEL_OFFSET));

    for (const { desc, x: kx, z: kz } of layout) {
      const cx = px(kx);
      const cy = py(kz);
      ctx.fillStyle = '#d9dae0';
      ctx.font = `bold 30px ${FONT}`;
      ctx.fillText(desc.label, cx, py(kz - LABEL_OFFSET));

      if (desc.kind === 'stepped') {
        const n = desc.options.length;
        ctx.font = `bold 24px ${FONT}`;
        ctx.fillStyle = '#a9abb5';
        desc.options.forEach((option, i) => {
          const a = knobAngle(n > 1 ? i / (n - 1) : 0);
          const r = KNOB_RADIUS * 1.62 * PX_PER_UNIT;
          ctx.fillText(option, cx + Math.sin(a) * r, cy - Math.cos(a) * r);
        });
      } else {
        ctx.strokeStyle = '#8c8e98';
        ctx.lineWidth = 4;
        for (let i = 0; i <= 10; i++) {
          const a = knobAngle(i / 10);
          const r1 = KNOB_RADIUS * 1.2 * PX_PER_UNIT;
          const r2 = KNOB_RADIUS * (i % 5 === 0 ? 1.45 : 1.35) * PX_PER_UNIT;
          ctx.beginPath();
          ctx.moveTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1);
          ctx.lineTo(cx + Math.sin(a) * r2, cy - Math.cos(a) * r2);
          ctx.stroke();
        }
      }
    }
    texture.update();
  }

  private createKeyboard(): Keyboard3D {
    const node = new TransformNode('keyboard', this.scene);
    node.position.set(0, CASE_H, KEYBOARD_Z);
    return new Keyboard3D(this.scene, node, PANEL_W - 0.2, {
      white: this.material('key:white', '#efece3', { specular: 0.35, roughness: 64 }),
      black: this.material('key:black', '#141416', { specular: 0.5, roughness: 96 }),
      whitePressed: this.material('key:white:on', '#ffd2b0', {
        emissive: '#ff7a2e',
        specular: 0.3,
      }),
      blackPressed: this.material('key:black:on', '#3a2316', {
        emissive: '#ff7a2e',
        specular: 0.3,
      }),
    });
  }

  private createLcd(glow: GlowLayer): DynamicTexture {
    const { x, width } = this.outputArea();
    const height = 0.62;
    const texture = new DynamicTexture(
      'lcd:tex',
      { width: 1024, height: Math.round((1024 * height) / width) },
      this.scene,
      true,
    );
    const screen = CreatePlane('lcd', { width, height }, this.scene);
    screen.parent = this.panelNode;
    screen.position.set(x, 0.045, ROW_Z[1] - 0.05);
    screen.rotation.x = Math.PI / 2;
    const mat = new StandardMaterial('lcd', this.scene);
    mat.diffuseTexture = texture;
    mat.emissiveTexture = texture;
    mat.disableLighting = true;
    screen.material = mat;
    screen.isPickable = false;
    glow.addExcludedMesh(screen);

    const bezel = CreateBox(
      'lcd:bezel',
      { width: width + 0.08, height: height + 0.08, depth: 0.04 },
      this.scene,
    );
    bezel.parent = screen;
    bezel.position.z = 0.021;
    bezel.material = this.material('bezel', '#0d0d10', { specular: 0.4 });
    bezel.isPickable = false;
    return texture;
  }

  private createLed(): StandardMaterial {
    const led = CreateSphere('midi:led', { diameter: 0.14, segments: 16 }, this.scene);
    led.parent = this.panelNode;
    led.position.set(this.outputArea().ledX, 0.03, ROW_Z[0]);
    const mat = this.material('midi:led', '#401010', { specular: 0.8 });
    led.material = mat;
    led.isPickable = false;
    return mat;
  }

  private createBrandStrip(): void {
    const depth = STRIP_Z_BACK - STRIP_Z_FRONT;
    const texW = 2048;
    const texH = Math.round((texW * depth) / PANEL_W);
    const texture = new DynamicTexture(
      'strip:tex',
      { width: texW, height: texH },
      this.scene,
      true,
    );
    const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#25262c';
    ctx.fillRect(0, 0, texW, texH);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff8a3d';
    ctx.font = `bold 58px ${FONT}`;
    ctx.fillText('CCSYNTH', texW - 60, texH * 0.42);
    ctx.fillStyle = '#8b8d96';
    ctx.font = `20px ${FONT}`;
    ctx.fillText('3-VCO ANALOG SYNTHESIZER', texW - 62, texH * 0.75);
    texture.update();

    const strip = CreateGround('strip', { width: PANEL_W, height: depth }, this.scene);
    strip.position.set(0, CASE_H + 0.002, (STRIP_Z_FRONT + STRIP_Z_BACK) / 2);
    const mat = this.material('strip', '#ffffff', { specular: 0.1 });
    mat.diffuseTexture = texture;
    strip.material = mat;
    strip.isPickable = false;
    strip.receiveShadows = true;
  }

  private updateLed(): void {
    const level = this.ledLevel;
    this.ledMaterial.emissiveColor.set(0.25 + level * 0.75, 0.04 + level * 0.12, 0.04);
    if (level > 0) {
      this.ledLevel = Math.max(0, level - this.engine.getDeltaTime() / 180);
    }
  }

  // --- Interaction ----------------------------------------------------------

  private onPointer(info: PointerInfoPre): void {
    const event = info.event as PointerEvent & WheelEvent;
    switch (info.type) {
      case PointerEventTypes.POINTERDOWN:
        this.notifyInteraction();
        if (this.pointerDown(event)) info.skipOnPointerObservable = true;
        break;
      case PointerEventTypes.POINTERMOVE:
        if (this.pointerMove(event)) info.skipOnPointerObservable = true;
        break;
      case PointerEventTypes.POINTERUP:
        if (this.pointerUp(event)) info.skipOnPointerObservable = true;
        break;
      case PointerEventTypes.POINTERWHEEL:
        if (this.wheel(event)) info.skipOnPointerObservable = true;
        break;
    }
  }

  private notifyInteraction(): void {
    if (!this.interacted) {
      this.interacted = true;
      this.callbacks.onInteraction();
    }
  }

  private pickAt(event: PointerEvent): { knob?: ParamKey; note?: number } {
    const pick = this.scene.pick(
      event.offsetX,
      event.offsetY,
      (m) => m.isPickable && m.metadata != null,
    );
    const metadata = pick?.pickedMesh?.metadata as Partial<KnobMetadata & KeyMetadata> | undefined;
    return { knob: metadata?.paramKey, note: metadata?.note };
  }

  private pointerDown(event: PointerEvent): boolean {
    if (event.button !== 0) {
      return false;
    }
    const target = this.pickAt(event);
    if (target.knob && this.learning) {
      this.callbacks.onLearnSelect(target.knob);
      return true;
    }
    if (target.knob && this.patch) {
      const key = target.knob;
      const now = performance.now();
      if (
        this.lastKnobDown?.key === key &&
        now - this.lastKnobDown.time < DOUBLE_CLICK_MS &&
        PARAM_INDEX[key].kind === 'continuous'
      ) {
        this.callbacks.onParamReset(key);
        this.lastKnobDown = undefined;
        return true;
      }
      this.lastKnobDown = { key, time: now };
      this.drag = {
        key,
        pointerId: event.pointerId,
        lastY: event.clientY,
        travel: 0,
        value: toNormalized(PARAM_INDEX[key], this.patch[key]),
      };
      this.capture(event);
      return true;
    }
    if (target.note !== undefined) {
      this.notePointers.set(event.pointerId, target.note);
      this.callbacks.onNoteOn(target.note);
      this.capture(event);
      return true;
    }
    return false;
  }

  private pointerMove(event: PointerEvent): boolean {
    const drag = this.drag;
    if (drag && drag.pointerId === event.pointerId) {
      const desc = PARAM_INDEX[drag.key];
      const dy = drag.lastY - event.clientY;
      drag.lastY = event.clientY;
      drag.travel += Math.abs(dy);
      const sensitivity =
        desc.kind === 'stepped'
          ? STEPPED_DRAG_SENSITIVITY
          : event.shiftKey
            ? FINE_DRAG_SENSITIVITY
            : DRAG_SENSITIVITY;
      drag.value = Math.min(1, Math.max(0, drag.value + dy * sensitivity));
      this.callbacks.onParamChange(drag.key, drag.value);
      return true;
    }
    const current = this.notePointers.get(event.pointerId);
    if (current !== undefined) {
      // Glissando : la note suit le pointeur.
      const target = this.pickAt(event);
      if (target.note !== undefined && target.note !== current) {
        this.callbacks.onNoteOff(current);
        this.notePointers.set(event.pointerId, target.note);
        this.callbacks.onNoteOn(target.note);
      }
      return true;
    }
    const hover = this.pickAt(event);
    this.canvas.style.cursor = hover.knob
      ? this.learning
        ? 'crosshair'
        : 'ns-resize'
      : hover.note !== undefined
        ? 'pointer'
        : 'grab';
    return false;
  }

  private pointerUp(event: PointerEvent): boolean {
    const drag = this.drag;
    if (drag && drag.pointerId === event.pointerId) {
      this.drag = undefined;
      const desc = PARAM_INDEX[drag.key];
      if (desc.kind === 'stepped' && drag.travel < CLICK_TOLERANCE_PX && this.patch) {
        // Clic simple sur un sélecteur : option suivante (cyclique).
        const next = (this.patch[drag.key] + 1) % desc.options.length;
        this.callbacks.onParamChange(drag.key, next / (desc.options.length - 1));
      }
      this.release(event);
      return true;
    }
    const note = this.notePointers.get(event.pointerId);
    if (note !== undefined) {
      this.notePointers.delete(event.pointerId);
      this.callbacks.onNoteOff(note);
      this.release(event);
      return true;
    }
    return false;
  }

  private wheel(event: WheelEvent): boolean {
    const target = this.pickAt(event as unknown as PointerEvent);
    if (!target.knob || !this.patch) {
      return false;
    }
    event.preventDefault();
    const desc = PARAM_INDEX[target.knob];
    const direction = event.deltaY < 0 ? 1 : -1;
    const step =
      desc.kind === 'stepped' ? 1 / (desc.options.length - 1) : event.shiftKey ? 0.005 : 0.025;
    const value = toNormalized(desc, this.patch[target.knob]) + direction * step;
    this.callbacks.onParamChange(target.knob, Math.min(1, Math.max(0, value)));
    return true;
  }

  private capture(event: PointerEvent): void {
    this.camera.detachControl();
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* pointeur déjà relâché */
    }
  }

  private release(event: PointerEvent): void {
    if (this.canvas.hasPointerCapture?.(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    if (!this.drag && this.notePointers.size === 0) {
      this.camera.attachControl(true);
    }
  }
}
