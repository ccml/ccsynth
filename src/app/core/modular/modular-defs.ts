import type { ContinuousSpec, KnobSpec, SteppedSpec } from '../synth/synth-params';

/**
 * Catalogue des modules du synthé modulaire.
 *
 * Conventions de signal (toutes des signaux audio Web Audio) :
 * - audio : -1..1 ;
 * - pitch (V/oct) : 1.0 = une octave, 0 = do central (C4) ;
 * - gate : 0 ou 1 (front montant au-dessus de 0.5) ;
 * - cv : modulation, en général -1..1 ou 0..1.
 */
export type ModuleKind =
  | 'midi'
  | 'vco'
  | 'noise'
  | 'vcf'
  | 'vca'
  | 'adsr'
  | 'lfo'
  | 'mixer'
  | 'delay'
  | 'reverb'
  | 'seq'
  | 'sh'
  | 'scope'
  | 'analog'
  | 'output';

export type PortKind = 'audio' | 'pitch' | 'gate' | 'cv';

/**
 * Polyphonie d'un module :
 * - 'voices' : fixée par le module (MIDI → CV, potentiomètre VOICES) ;
 * - 'follow' : autant de canaux que ses entrées (VCO, VCF, VCA…) ;
 * - 'mono'   : un seul canal, les entrées polyphoniques sont sommées.
 */
export type Polyphony = 'voices' | 'follow' | 'mono';

export interface PortDef {
  readonly id: string;
  readonly label: string;
  readonly kind: PortKind;
}

export type ModuleParamDef = KnobSpec & {
  readonly id: string;
  /** Réglage sans potentiomètre en face avant (piloté par un autre contrôle). */
  readonly hidden?: boolean;
};

/** Réglages affichés en potentiomètres sur la face avant. */
export const visibleParams = (def: ModuleDef): readonly ModuleParamDef[] =>
  def.params.filter((p) => !p.hidden);

export interface ModuleDef {
  readonly kind: ModuleKind;
  readonly title: string;
  readonly description: string;
  readonly accent: string;
  readonly polyphony: Polyphony;
  /** Colonnes de potentiomètres sur la face avant. */
  readonly columns: number;
  readonly params: readonly ModuleParamDef[];
  readonly inputs: readonly PortDef[];
  readonly outputs: readonly PortDef[];
  /** Zone d'affichage (oscilloscope, pas du séquenceur), en pixels de haut. */
  readonly display?: number;
  /** Largeur par défaut de la face avant (pixels), pour un grand affichage. */
  readonly width?: number;
  /** Largeur réglable à la souris, entre ces bornes (pixels). */
  readonly resizable?: { readonly min: number; readonly max: number };
}

export const MAX_VOICES = 8;

const knob = (
  id: string,
  label: string,
  min: number,
  max: number,
  defaultValue: number,
  options: Partial<Pick<ContinuousSpec, 'curve' | 'unit' | 'decimals'>> = {},
): ModuleParamDef => ({
  id,
  label,
  kind: 'continuous',
  min,
  max,
  defaultValue,
  curve: options.curve ?? 'linear',
  unit: options.unit,
  decimals: options.decimals ?? 2,
});

const selector = (
  id: string,
  label: string,
  options: SteppedSpec['options'],
  defaultValue = 0,
): ModuleParamDef => ({ id, label, kind: 'stepped', options, defaultValue });

const time = (id: string, label: string, max: number, defaultValue: number) =>
  knob(id, label, 0.001, max, defaultValue, { curve: 'exponential', unit: 's', decimals: 3 });

const port = (id: string, label: string, kind: PortKind): PortDef => ({ id, label, kind });

// Rack : hauteur d'une rangée, largeur, pas de la grille (pixels).
export const ROW_HEIGHT = 420;
export const RACK_WIDTH = 1440;
export const SNAP = 10;

export const SEQ_STEPS = 8;

const DEFS: readonly ModuleDef[] = [
  {
    kind: 'midi',
    title: 'MIDI → CV',
    description: 'Notes du clavier en hauteur, gate et vélocité, une voix par canal',
    accent: '#e8e8ec',
    polyphony: 'voices',
    columns: 1,
    params: [
      selector('voices', 'VOICES', ['1', '2', '3', '4', '5', '6', '7', '8'], 5),
      knob('bend', 'BEND', 0, 12, 2, { unit: 'st', decimals: 0 }),
    ],
    inputs: [],
    outputs: [
      port('pitch', 'V/OCT', 'pitch'),
      port('gate', 'GATE', 'gate'),
      port('velocity', 'VEL', 'cv'),
      port('mod', 'MOD', 'cv'),
    ],
  },
  {
    kind: 'vco',
    title: 'VCO',
    description: 'Oscillateur commandé en tension',
    accent: '#ff8a3d',
    polyphony: 'follow',
    columns: 2,
    params: [
      selector('wave', 'WAVE', ['SIN', 'TRI', 'SAW', 'SQR'], 2),
      selector('octave', 'OCTAVE', ['-3', '-2', '-1', '0', '+1', '+2', '+3'], 3),
      knob('fine', 'FINE', -100, 100, 0, { unit: 'ct', decimals: 0 }),
      knob('fm', 'FM AMT', 0, 1, 0.1),
    ],
    inputs: [port('pitch', 'V/OCT', 'pitch'), port('fm', 'FM', 'cv')],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'noise',
    title: 'NOISE',
    description: 'Bruit blanc ou rose',
    accent: '#ff8a3d',
    polyphony: 'mono',
    columns: 1,
    params: [selector('color', 'COLOR', ['WHITE', 'PINK']), knob('level', 'LEVEL', 0, 1, 0.5)],
    inputs: [],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'vcf',
    title: 'VCF',
    description: 'Filtre passe-bas, passe-haut ou passe-bande',
    accent: '#f5c542',
    polyphony: 'follow',
    columns: 2,
    params: [
      selector('type', 'TYPE', ['LP', 'HP', 'BP']),
      knob('cutoff', 'CUTOFF', 20, 18000, 800, { curve: 'exponential', unit: 'Hz', decimals: 0 }),
      knob('resonance', 'RESO', 0.1, 25, 4, { curve: 'exponential', decimals: 1 }),
      knob('cvAmount', 'CV AMT', -1, 1, 0.6),
    ],
    inputs: [port('in', 'IN', 'audio'), port('cv', 'CV', 'cv'), port('pitch', 'KEY', 'pitch')],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'vca',
    title: 'VCA',
    description: 'Amplificateur commandé en tension',
    accent: '#f5c542',
    polyphony: 'follow',
    columns: 1,
    params: [knob('gain', 'GAIN', 0, 1, 0), knob('cvAmount', 'CV AMT', 0, 1, 1)],
    inputs: [port('in', 'IN', 'audio'), port('cv', 'CV', 'cv')],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'adsr',
    title: 'ADSR',
    description: 'Enveloppe déclenchée par un gate',
    accent: '#4fd1c5',
    polyphony: 'follow',
    columns: 2,
    params: [
      time('attack', 'ATTACK', 5, 0.01),
      time('decay', 'DECAY', 5, 0.3),
      knob('sustain', 'SUSTAIN', 0, 1, 0.5),
      time('release', 'RELEASE', 8, 0.4),
    ],
    inputs: [port('gate', 'GATE', 'gate')],
    outputs: [port('env', 'ENV', 'cv')],
  },
  {
    kind: 'lfo',
    title: 'LFO',
    description: 'Oscillateur basse fréquence',
    accent: '#b78cff',
    polyphony: 'mono',
    columns: 1,
    params: [
      selector('wave', 'WAVE', ['SIN', 'TRI', 'SQR', 'SAW']),
      knob('rate', 'RATE', 0.05, 30, 4, { curve: 'exponential', unit: 'Hz', decimals: 2 }),
      knob('level', 'LEVEL', 0, 1, 1),
    ],
    inputs: [],
    outputs: [port('out', 'BI', 'cv'), port('uni', 'UNI', 'cv')],
  },
  {
    kind: 'mixer',
    title: 'MIXER',
    description: 'Mélangeur 4 voies',
    accent: '#e8e8ec',
    polyphony: 'follow',
    columns: 3,
    params: [
      knob('level1', 'IN 1', 0, 1, 0.8),
      knob('level2', 'IN 2', 0, 1, 0.8),
      knob('level3', 'IN 3', 0, 1, 0.8),
      knob('level4', 'IN 4', 0, 1, 0.8),
      knob('master', 'MASTER', 0, 1, 0.8),
    ],
    inputs: [
      port('in1', '1', 'audio'),
      port('in2', '2', 'audio'),
      port('in3', '3', 'audio'),
      port('in4', '4', 'audio'),
    ],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'delay',
    title: 'DELAY',
    description: 'Écho avec réinjection',
    accent: '#4fd1c5',
    polyphony: 'mono',
    columns: 1,
    params: [
      knob('time', 'TIME', 0.01, 2, 0.35, { curve: 'exponential', unit: 's', decimals: 3 }),
      knob('feedback', 'FEEDBACK', 0, 0.95, 0.35),
      knob('mix', 'MIX', 0, 1, 0.3),
    ],
    inputs: [port('in', 'IN', 'audio')],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'reverb',
    title: 'REVERB',
    description: 'Réverbération à convolution',
    accent: '#4fd1c5',
    polyphony: 'mono',
    columns: 1,
    params: [
      knob('size', 'SIZE', 0.3, 6, 2.2, { curve: 'exponential', unit: 's', decimals: 2 }),
      knob('mix', 'MIX', 0, 1, 0.25),
    ],
    inputs: [port('in', 'IN', 'audio')],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'seq',
    title: 'SEQUENCER',
    description: 'Séquenceur 8 pas (horloge interne ou externe)',
    accent: '#b78cff',
    polyphony: 'mono',
    columns: 4,
    display: 26,
    params: [
      ...Array.from({ length: SEQ_STEPS }, (_, i) =>
        knob(`step${i}`, `STEP ${i + 1}`, -12, 12, [0, 3, 7, 12, 10, 7, 3, 5][i], {
          unit: 'st',
          decimals: 0,
        }),
      ),
      knob('tempo', 'TEMPO', 30, 300, 120, { unit: 'bpm', decimals: 0 }),
      knob('gate', 'GATE', 0.05, 0.95, 0.5),
      selector('length', 'LENGTH', ['1', '2', '3', '4', '5', '6', '7', '8'], 7),
      // Pas actifs / muets : basculés en touchant la LED du pas.
      ...Array.from({ length: SEQ_STEPS }, (_, i) => ({
        ...selector(`on${i}`, `PAS ${i + 1}`, ['OFF', 'ON'], 1),
        hidden: true,
      })),
    ],
    inputs: [port('clock', 'CLOCK', 'gate'), port('reset', 'RESET', 'gate')],
    outputs: [port('pitch', 'V/OCT', 'pitch'), port('gate', 'GATE', 'gate')],
  },
  {
    kind: 'sh',
    title: 'S & H',
    description: 'Échantillonneur-bloqueur (bruit interne si IN est libre)',
    accent: '#b78cff',
    polyphony: 'mono',
    columns: 1,
    params: [knob('level', 'LEVEL', 0, 1, 1)],
    inputs: [port('in', 'IN', 'cv'), port('trig', 'TRIG', 'gate')],
    outputs: [port('out', 'OUT', 'cv')],
  },
  {
    kind: 'scope',
    title: 'SCOPE',
    description: 'Oscilloscope',
    accent: '#7dffb0',
    polyphony: 'mono',
    columns: 2,
    display: 200,
    width: 300,
    resizable: { min: 140, max: RACK_WIDTH },
    params: [
      knob('time', 'TIME', 0.002, 0.5, 0.02, { curve: 'exponential', unit: 's', decimals: 3 }),
      knob('scale', 'SCALE', 0.25, 8, 1, { curve: 'exponential', decimals: 2 }),
    ],
    inputs: [port('in', 'IN', 'audio')],
    outputs: [],
  },
  {
    kind: 'analog',
    title: 'ANALOG IN',
    description: 'Sortie du synthé analogique (câblée : elle ne sort plus directement)',
    accent: '#ff8a3d',
    polyphony: 'mono',
    columns: 1,
    params: [knob('level', 'LEVEL', 0, 1, 1)],
    inputs: [],
    outputs: [port('out', 'OUT', 'audio')],
  },
  {
    kind: 'output',
    title: 'OUTPUT',
    description: 'Sortie stéréo (R libre : L sur les deux côtés)',
    accent: '#e8e8ec',
    polyphony: 'mono',
    columns: 1,
    params: [knob('volume', 'VOLUME', 0, 1, 0.7)],
    inputs: [port('left', 'L', 'audio'), port('right', 'R', 'audio')],
    outputs: [],
  },
];

export const MODULE_DEFS: Readonly<Record<ModuleKind, ModuleDef>> = Object.fromEntries(
  DEFS.map((def) => [def.kind, def]),
) as Record<ModuleKind, ModuleDef>;

export const MODULE_KINDS: readonly ModuleKind[] = DEFS.map((def) => def.kind);

export const isModuleKind = (value: unknown): value is ModuleKind =>
  typeof value === 'string' && value in MODULE_DEFS;

export function defaultParams(kind: ModuleKind): Record<string, number> {
  return Object.fromEntries(MODULE_DEFS[kind].params.map((p) => [p.id, p.defaultValue]));
}

export const PORT_COLORS: Readonly<Record<PortKind, string>> = {
  audio: '#ff8a3d',
  pitch: '#b78cff',
  gate: '#f5c542',
  cv: '#4fd1c5',
};

// --- Géométrie de la face avant (pixels) -----------------------------------

const HEADER = 30;
const KNOB_CELL_W = 60;
const KNOB_CELL_H = 74;
const JACK_CELL = 46;
const PADDING = 10;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface ModuleLayout {
  readonly width: number;
  readonly height: number;
  /** Centre du potentiomètre (coin haut-gauche de la cellule pour l'HTML). */
  readonly knobs: Readonly<Record<string, Point>>;
  readonly display?: { readonly y: number; readonly height: number };
  readonly inputs: Readonly<Record<string, Point>>;
  readonly outputs: Readonly<Record<string, Point>>;
  /** Haut des zones d'entrées et de sorties (bandeaux de couleur). */
  readonly inputsTop: number;
  readonly outputsTop: number;
}

/**
 * Disposition de la face avant : potentiomètres en grille en haut, zone
 * d'affichage éventuelle, puis entrées et sorties en bas. Les positions
 * des jacks servent à la fois au rendu HTML et au tracé des câbles.
 */
export function moduleLayout(def: ModuleDef, customWidth?: number): ModuleLayout {
  const portCount = Math.max(def.inputs.length, def.outputs.length, 1);
  const jacksPerRow = Math.min(portCount, Math.max(2, def.columns + Math.floor(def.columns / 2)));
  const innerWidth = Math.max(def.columns * KNOB_CELL_W, jacksPerRow * JACK_CELL);
  const natural = Math.max(def.width ?? 0, Math.ceil((innerWidth + PADDING * 2) / SNAP) * SNAP);
  const width = def.resizable && customWidth !== undefined ? clampWidth(def, customWidth) : natural;
  const left = (width - def.columns * KNOB_CELL_W) / 2;

  const knobs: Record<string, Point> = {};
  visibleParams(def).forEach((p, i) => {
    knobs[p.id] = {
      x: left + (i % def.columns) * KNOB_CELL_W,
      y: HEADER + Math.floor(i / def.columns) * KNOB_CELL_H,
    };
  });

  const placeJacks = (ports: readonly PortDef[], bottom: number) => {
    const rows = Math.ceil(ports.length / jacksPerRow);
    const top = bottom - rows * JACK_CELL - 12;
    const result: Record<string, Point> = {};
    ports.forEach((p, i) => {
      const row = Math.floor(i / jacksPerRow);
      const inRow = Math.min(jacksPerRow, ports.length - row * jacksPerRow);
      const rowLeft = (width - inRow * JACK_CELL) / 2;
      result[p.id] = {
        x: rowLeft + ((i % jacksPerRow) + 0.5) * JACK_CELL,
        y: top + 12 + row * JACK_CELL + 14,
      };
    });
    return { top: ports.length ? top : bottom, result };
  };

  const height = ROW_HEIGHT - 10;
  const outputs = placeJacks(def.outputs, height - 6);
  const inputs = placeJacks(def.inputs, outputs.top - 4);
  const knobRows = Math.ceil(visibleParams(def).length / def.columns);
  const display = def.display
    ? { y: HEADER + knobRows * KNOB_CELL_H + 4, height: def.display }
    : undefined;

  return {
    width,
    height,
    knobs,
    display,
    inputs: inputs.result,
    outputs: outputs.result,
    inputsTop: inputs.top,
    outputsTop: outputs.top,
  };
}

export const MODULE_LAYOUTS: Readonly<Record<ModuleKind, ModuleLayout>> = Object.fromEntries(
  DEFS.map((def) => [def.kind, moduleLayout(def)]),
) as Record<ModuleKind, ModuleLayout>;

/** Largeur permise pour un module redimensionnable (multiple de SNAP). */
export function clampWidth(def: ModuleDef, width: number): number {
  const { min, max } = def.resizable ?? { min: width, max: width };
  return Math.min(max, Math.max(min, Math.round(width / SNAP) * SNAP));
}

const customLayouts = new Map<string, ModuleLayout>();

/** Disposition d'un module, à sa largeur propre s'il est redimensionnable. */
export function layoutOf(kind: ModuleKind, width?: number): ModuleLayout {
  const def = MODULE_DEFS[kind];
  if (!def.resizable || width === undefined) {
    return MODULE_LAYOUTS[kind];
  }
  const key = `${kind}:${clampWidth(def, width)}`;
  let layout = customLayouts.get(key);
  if (!layout) {
    layout = moduleLayout(def, width);
    customLayouts.set(key, layout);
  }
  return layout;
}
