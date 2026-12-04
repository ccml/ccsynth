/**
 * Modèle déclaratif des paramètres du synthétiseur.
 * Chaque paramètre est décrit une seule fois ici ; l'UI 3D, le moteur audio
 * et le mapping MIDI CC s'appuient tous sur ces descripteurs.
 */

export type VcoIndex = 1 | 2 | 3;
export type EnvStage = 'attack' | 'decay' | 'sustain' | 'release';

export type ParamKey =
  | `vco${VcoIndex}.${'wave' | 'octave' | 'detune' | 'level'}`
  | `vcf.${'cutoff' | 'resonance' | 'envAmount'}`
  | `fenv.${EnvStage}`
  | `aenv.${EnvStage}`
  | `lfo.${'wave' | 'rate' | 'depth' | 'dest'}`
  | 'out.volume';

export type SectionId = 'vco1' | 'vco2' | 'vco3' | 'vcf' | 'fenv' | 'aenv' | 'lfo' | 'out';

/** Valeurs brutes du patch. Les paramètres discrets stockent l'index de l'option. */
export type SynthPatch = Record<ParamKey, number>;

/** Potentiomètre générique (synthé analogique ou module du modulaire). */
export interface ContinuousSpec {
  readonly label: string;
  readonly kind: 'continuous';
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  /** 'exponential' exige min > 0 (fréquences, temps). */
  readonly curve: 'linear' | 'exponential';
  readonly unit?: string;
  readonly decimals: number;
}

/** Sélecteur à positions (index de l'option). */
export interface SteppedSpec {
  readonly label: string;
  readonly kind: 'stepped';
  readonly options: readonly string[];
  readonly defaultValue: number;
}

export type KnobSpec = ContinuousSpec | SteppedSpec;

interface ParamBase {
  readonly key: ParamKey;
  readonly section: SectionId;
}

export interface ContinuousParam extends ParamBase, ContinuousSpec {}

export interface SteppedParam extends ParamBase, SteppedSpec {}

export type ParamDescriptor = ContinuousParam | SteppedParam;

export const OSC_WAVEFORMS = ['sine', 'triangle', 'sawtooth', 'square'] as const;
export type OscWaveform = (typeof OSC_WAVEFORMS)[number];

/** Les 5 formes d'onde du LFO. 'ramp-down' est une dent de scie descendante (PeriodicWave). */
export const LFO_WAVEFORMS = ['sine', 'triangle', 'square', 'sawtooth', 'ramp-down'] as const;
export type LfoWaveform = (typeof LFO_WAVEFORMS)[number];

export const LFO_DESTINATIONS = ['pitch', 'filter', 'amp'] as const;
export type LfoDestination = (typeof LFO_DESTINATIONS)[number];

export const OCTAVE_SHIFTS = [-2, -1, 0, 1, 2] as const;

export const SECTIONS: readonly { id: SectionId; title: string; columns: number }[] = [
  { id: 'vco1', title: 'VCO 1', columns: 2 },
  { id: 'vco2', title: 'VCO 2', columns: 2 },
  { id: 'vco3', title: 'VCO 3', columns: 2 },
  { id: 'vcf', title: 'VCF', columns: 2 },
  { id: 'fenv', title: 'FILTER ENV', columns: 2 },
  { id: 'aenv', title: 'AMP ENV', columns: 2 },
  { id: 'lfo', title: 'LFO', columns: 2 },
  { id: 'out', title: 'OUTPUT', columns: 3 },
];

const vco = (
  n: VcoIndex,
  wave: number,
  octave: number,
  detune: number,
  level: number,
): ParamDescriptor[] => [
  {
    key: `vco${n}.wave`,
    label: 'WAVE',
    section: `vco${n}`,
    kind: 'stepped',
    options: ['SIN', 'TRI', 'SAW', 'SQR'],
    defaultValue: wave,
  },
  {
    key: `vco${n}.octave`,
    label: 'OCTAVE',
    section: `vco${n}`,
    kind: 'stepped',
    options: ['-2', '-1', '0', '+1', '+2'],
    defaultValue: octave,
  },
  {
    key: `vco${n}.detune`,
    label: 'DETUNE',
    section: `vco${n}`,
    kind: 'continuous',
    min: -50,
    max: 50,
    defaultValue: detune,
    curve: 'linear',
    unit: 'ct',
    decimals: 0,
  },
  {
    key: `vco${n}.level`,
    label: 'LEVEL',
    section: `vco${n}`,
    kind: 'continuous',
    min: 0,
    max: 1,
    defaultValue: level,
    curve: 'linear',
    decimals: 2,
  },
];

const env = (
  section: 'fenv' | 'aenv',
  a: number,
  d: number,
  s: number,
  r: number,
): ParamDescriptor[] => [
  {
    key: `${section}.attack`,
    label: 'ATTACK',
    section,
    kind: 'continuous',
    min: 0.001,
    max: 5,
    defaultValue: a,
    curve: 'exponential',
    unit: 's',
    decimals: 3,
  },
  {
    key: `${section}.decay`,
    label: 'DECAY',
    section,
    kind: 'continuous',
    min: 0.001,
    max: 5,
    defaultValue: d,
    curve: 'exponential',
    unit: 's',
    decimals: 3,
  },
  {
    key: `${section}.sustain`,
    label: 'SUSTAIN',
    section,
    kind: 'continuous',
    min: 0,
    max: 1,
    defaultValue: s,
    curve: 'linear',
    decimals: 2,
  },
  {
    key: `${section}.release`,
    label: 'RELEASE',
    section,
    kind: 'continuous',
    min: 0.001,
    max: 8,
    defaultValue: r,
    curve: 'exponential',
    unit: 's',
    decimals: 3,
  },
];

export const PARAMS: readonly ParamDescriptor[] = [
  ...vco(1, 2, 2, 0, 0.8),
  ...vco(2, 2, 2, 7, 0.6),
  ...vco(3, 3, 1, 0, 0.4),
  {
    key: 'vcf.cutoff',
    label: 'CUTOFF',
    section: 'vcf',
    kind: 'continuous',
    min: 20,
    max: 18000,
    defaultValue: 1800,
    curve: 'exponential',
    unit: 'Hz',
    decimals: 0,
  },
  {
    key: 'vcf.resonance',
    label: 'RESO',
    section: 'vcf',
    kind: 'continuous',
    min: 0.1,
    max: 25,
    defaultValue: 4,
    curve: 'exponential',
    decimals: 1,
  },
  {
    key: 'vcf.envAmount',
    label: 'ENV AMT',
    section: 'vcf',
    kind: 'continuous',
    min: 0,
    max: 1,
    defaultValue: 0.5,
    curve: 'linear',
    decimals: 2,
  },
  ...env('fenv', 0.01, 0.35, 0.3, 0.4),
  ...env('aenv', 0.005, 0.2, 0.8, 0.35),
  {
    key: 'lfo.wave',
    label: 'WAVE',
    section: 'lfo',
    kind: 'stepped',
    options: ['SIN', 'TRI', 'SQR', 'SAW', 'RMP'],
    defaultValue: 0,
  },
  {
    key: 'lfo.rate',
    label: 'RATE',
    section: 'lfo',
    kind: 'continuous',
    min: 0.05,
    max: 30,
    defaultValue: 5,
    curve: 'exponential',
    unit: 'Hz',
    decimals: 2,
  },
  {
    key: 'lfo.depth',
    label: 'DEPTH',
    section: 'lfo',
    kind: 'continuous',
    min: 0,
    max: 1,
    defaultValue: 0,
    curve: 'linear',
    decimals: 2,
  },
  {
    key: 'lfo.dest',
    label: 'DEST',
    section: 'lfo',
    kind: 'stepped',
    options: ['VCO', 'VCF', 'VCA'],
    defaultValue: 0,
  },
  {
    key: 'out.volume',
    label: 'VOLUME',
    section: 'out',
    kind: 'continuous',
    min: 0,
    max: 1,
    defaultValue: 0.7,
    curve: 'linear',
    decimals: 2,
  },
];

export const PARAM_INDEX: Readonly<Record<ParamKey, ParamDescriptor>> = Object.fromEntries(
  PARAMS.map((p) => [p.key, p]),
) as Record<ParamKey, ParamDescriptor>;

export function createDefaultPatch(): SynthPatch {
  return Object.fromEntries(PARAMS.map((p) => [p.key, p.defaultValue])) as SynthPatch;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function clampParam(desc: KnobSpec, value: number): number {
  if (desc.kind === 'stepped') {
    return clamp(Math.round(value), 0, desc.options.length - 1);
  }
  return clamp(value, desc.min, desc.max);
}

/** Valeur brute -> position normalisée [0..1] (position du potentiomètre). */
export function toNormalized(desc: KnobSpec, value: number): number {
  if (desc.kind === 'stepped') {
    return desc.options.length > 1 ? clampParam(desc, value) / (desc.options.length - 1) : 0;
  }
  const v = clampParam(desc, value);
  if (desc.curve === 'exponential') {
    return Math.log(v / desc.min) / Math.log(desc.max / desc.min);
  }
  return (v - desc.min) / (desc.max - desc.min);
}

/** Position normalisée [0..1] -> valeur brute. */
export function fromNormalized(desc: KnobSpec, normalized: number): number {
  const n = clamp(normalized, 0, 1);
  if (desc.kind === 'stepped') {
    return Math.round(n * (desc.options.length - 1));
  }
  if (desc.curve === 'exponential') {
    return desc.min * Math.pow(desc.max / desc.min, n);
  }
  return desc.min + n * (desc.max - desc.min);
}

export function formatParamValue(desc: KnobSpec, value: number): string {
  if (desc.kind === 'stepped') {
    return desc.options[clampParam(desc, value)];
  }
  if (desc.unit === 's' && value < 1) {
    return `${Math.round(value * 1000)} ms`;
  }
  if (desc.unit === 'Hz' && value >= 1000) {
    return `${(value / 1000).toFixed(2)} kHz`;
  }
  const text = value.toFixed(desc.decimals);
  return desc.unit ? `${text} ${desc.unit}` : text;
}

export function sectionTitle(id: SectionId): string {
  return SECTIONS.find((s) => s.id === id)?.title ?? id.toUpperCase();
}

export function paramsOfSection(id: SectionId): ParamDescriptor[] {
  return PARAMS.filter((p) => p.section === id);
}
