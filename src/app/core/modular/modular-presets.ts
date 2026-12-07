import { ModuleKind, RACK_WIDTH, SEQ_STEPS, SNAP, defaultParams } from './modular-defs';
import { EMPTY_PATCH, ModularPatch, connect, moduleWidth } from './modular-patch';

/*
 * Presets du synthé modulaire.
 *
 * Rappel des index des paramètres discrets :
 *   MIDI voices : nombre de voix - 1
 *   VCO wave    : 0 SIN, 1 TRI, 2 SAW, 3 SQR
 *   VCO octave  : 0 = -3, 1 = -2, 2 = -1, 3 = 0, 4 = +1, 5 = +2, 6 = +3
 *   VCF type    : 0 LP, 1 HP, 2 BP
 *   LFO wave    : 0 SIN, 1 TRI, 2 SQR, 3 SAW
 *   NOISE color : 0 WHITE, 1 PINK
 *   SEQ length  : nombre de pas - 1 ; le tempo compte deux pas par temps
 *
 * Échelles utiles : FM AMT 1 = ±2 octaves pour un signal de ±1 ;
 * CV AMT du VCF 1 = ±5 octaves.
 */

export interface ModularPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly patch: ModularPatch;
}

type ModuleSpec = readonly [id: string, kind: ModuleKind, params?: Record<string, number>];

/** Valeurs des pas du séquenceur, en demi-tons. */
const steps = (values: readonly number[]): Record<string, number> =>
  Object.fromEntries(values.slice(0, SEQ_STEPS).map((v, i) => [`step${i}`, v]));

/**
 * Construit un patch : modules posés de gauche à droite (retour à la ligne
 * en fin de rangée), câbles notés « module.port>module.port ». Les
 * identifiants sont préfixés par celui du preset pour que le moteur
 * reconstruise les modules d'un preset à l'autre.
 */
function build(prefix: string, modules: readonly ModuleSpec[], wires: readonly string[]): ModularPatch {
  const id = (local: string) => `${prefix}.${local}`;
  let patch: ModularPatch = EMPTY_PATCH;
  let x = 0;
  let row = 0;
  for (const [local, kind, params] of modules) {
    const width = moduleWidth(kind);
    if (x + width > RACK_WIDTH) {
      x = 0;
      row++;
    }
    const module = { id: id(local), kind, x, row, params: { ...defaultParams(kind), ...params } };
    patch = { ...patch, modules: [...patch.modules, module] };
    x += width + SNAP;
  }
  wires.forEach((wire, i) => {
    const [from, to] = wire.split('>').map((end) => {
      const [module, port] = end.split('.');
      return { module: id(module), port };
    });
    patch = connect(patch, from, to, id(`c${i}`));
  });
  return patch;
}

const preset = (
  id: string,
  name: string,
  description: string,
  modules: readonly ModuleSpec[],
  wires: readonly string[],
): ModularPreset => ({ id, name, description, patch: build(id, modules, wires) });

export const MODULAR_PRESETS: readonly ModularPreset[] = [
  // --- Les bases -------------------------------------------------------------
  preset(
    'init',
    'Init Poly',
    'Le patch minimal : VCO → VCF → VCA, une ADSR sur le filtre et le volume.',
    [
      ['midi', 'midi'],
      ['vco', 'vco', { wave: 2 }],
      ['adsr', 'adsr', { attack: 0.005, decay: 0.3, sustain: 0.7, release: 0.3 }],
      ['vcf', 'vcf', { cutoff: 1200, resonance: 2, cvAmount: 0.5 }],
      ['vca', 'vca'],
      ['out', 'output'],
    ],
    [
      'midi.pitch>vco.pitch',
      'midi.gate>adsr.gate',
      'vco.out>vcf.in',
      'adsr.env>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>out.left',
    ],
  ),
  preset(
    'pluck',
    'Pluck',
    'Son pincé : enveloppe sans sustain, filtre qui suit le clavier, écho et réverbération.',
    [
      ['midi', 'midi'],
      ['vco', 'vco', { wave: 2 }],
      ['adsr', 'adsr', { attack: 0.001, decay: 0.25, sustain: 0, release: 0.3 }],
      ['vcf', 'vcf', { cutoff: 400, resonance: 6, cvAmount: 0.7 }],
      ['vca', 'vca'],
      ['delay', 'delay', { time: 0.3, feedback: 0.3, mix: 0.2 }],
      ['reverb', 'reverb', { size: 2, mix: 0.2 }],
      ['out', 'output'],
    ],
    [
      'midi.pitch>vco.pitch',
      'midi.pitch>vcf.pitch',
      'midi.gate>adsr.gate',
      'vco.out>vcf.in',
      'adsr.env>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>delay.in',
      'delay.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),

  // --- Polyphoniques ---------------------------------------------------------
  preset(
    'pad',
    'Fat Pad',
    'Deux dents de scie désaccordées, filtre balayé par un LFO lent, attaque douce, grande réverbération.',
    [
      ['midi', 'midi', { voices: 7 }],
      ['vco1', 'vco', { wave: 2, fine: -7 }],
      ['vco2', 'vco', { wave: 2, fine: 7 }],
      ['mix', 'mixer', { level1: 0.6, level2: 0.6 }],
      ['vcf', 'vcf', { cutoff: 700, resonance: 2, cvAmount: 0.3 }],
      ['adsr', 'adsr', { attack: 1.5, decay: 1, sustain: 0.8, release: 2.5 }],
      ['vca', 'vca'],
      ['lfo', 'lfo', { wave: 1, rate: 0.2 }],
      ['reverb', 'reverb', { size: 4.5, mix: 0.4 }],
      ['out', 'output'],
    ],
    [
      'midi.pitch>vco1.pitch',
      'midi.pitch>vco2.pitch',
      'midi.gate>adsr.gate',
      'vco1.out>mix.in1',
      'vco2.out>mix.in2',
      'mix.out>vcf.in',
      'lfo.out>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),
  preset(
    'strings',
    'Strings',
    'Ensemble de cordes : deux VCO à l’octave avec vibrato, filtre qui suit le clavier.',
    [
      ['midi', 'midi', { voices: 7 }],
      ['vco1', 'vco', { wave: 2, fine: -5, fm: 0.015 }],
      ['vco2', 'vco', { wave: 2, octave: 2, fine: 5, fm: 0.015 }],
      ['lfo', 'lfo', { wave: 0, rate: 5.5 }],
      ['mix', 'mixer', { level1: 0.6, level2: 0.5 }],
      ['vcf', 'vcf', { cutoff: 2500, resonance: 1, cvAmount: 0 }],
      ['adsr', 'adsr', { attack: 0.4, decay: 0.5, sustain: 0.85, release: 1.2 }],
      ['vca', 'vca'],
      ['reverb', 'reverb', { size: 3.5, mix: 0.35 }],
      ['out', 'output'],
    ],
    [
      'midi.pitch>vco1.pitch',
      'midi.pitch>vco2.pitch',
      'midi.pitch>vcf.pitch',
      'midi.gate>adsr.gate',
      'lfo.out>vco1.fm',
      'lfo.out>vco2.fm',
      'vco1.out>mix.in1',
      'vco2.out>mix.in2',
      'mix.out>vcf.in',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),
  preset(
    'bell',
    'FM Bell',
    'Cloche FM : un VCO sinus module la fréquence d’un autre ; l’indice de modulation décroît avec sa propre enveloppe.',
    [
      ['midi', 'midi'],
      ['mod', 'vco', { wave: 0, octave: 4, fine: 40 }],
      ['modEnv', 'adsr', { attack: 0.001, decay: 1.2, sustain: 0, release: 1.5 }],
      ['modVca', 'vca'],
      ['car', 'vco', { wave: 0, fm: 0.35 }],
      ['ampEnv', 'adsr', { attack: 0.001, decay: 2.5, sustain: 0, release: 2.5 }],
      ['vca', 'vca'],
      ['reverb', 'reverb', { size: 3.5, mix: 0.35 }],
      ['out', 'output'],
    ],
    [
      'midi.pitch>mod.pitch',
      'midi.pitch>car.pitch',
      'midi.gate>modEnv.gate',
      'midi.gate>ampEnv.gate',
      'mod.out>modVca.in',
      'modEnv.env>modVca.cv',
      'modVca.out>car.fm',
      'car.out>vca.in',
      'ampEnv.env>vca.cv',
      'vca.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),

  // --- Mono / lead -----------------------------------------------------------
  preset(
    'lead',
    'Mono Lead',
    'Lead monophonique : dent de scie et carré à l’octave, vibrato, filtre résonant, écho.',
    [
      ['midi', 'midi', { voices: 0, bend: 2 }],
      ['vco1', 'vco', { wave: 2, fm: 0.012 }],
      ['vco2', 'vco', { wave: 3, octave: 4, fine: 5, fm: 0.012 }],
      ['lfo', 'lfo', { wave: 0, rate: 5.5 }],
      ['mix', 'mixer', { level1: 0.7, level2: 0.4 }],
      ['vcf', 'vcf', { cutoff: 900, resonance: 8, cvAmount: 0.5 }],
      ['adsr', 'adsr', { attack: 0.01, decay: 0.4, sustain: 0.6, release: 0.3 }],
      ['vca', 'vca'],
      ['delay', 'delay', { time: 0.375, feedback: 0.4, mix: 0.3 }],
      ['out', 'output'],
    ],
    [
      'midi.pitch>vco1.pitch',
      'midi.pitch>vco2.pitch',
      'midi.pitch>vcf.pitch',
      'midi.gate>adsr.gate',
      'lfo.out>vco1.fm',
      'lfo.out>vco2.fm',
      'vco1.out>mix.in1',
      'vco2.out>mix.in2',
      'mix.out>vcf.in',
      'adsr.env>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>delay.in',
      'delay.out>out.left',
    ],
  ),
  preset(
    'sub',
    'Sub Bass',
    'Basse monophonique : carré une octave et sinus deux octaves sous le clavier, filtre fermé.',
    [
      ['midi', 'midi', { voices: 0 }],
      ['vco1', 'vco', { wave: 3, octave: 1 }],
      ['vco2', 'vco', { wave: 0, octave: 0 }],
      ['mix', 'mixer', { level1: 0.5, level2: 0.9 }],
      ['vcf', 'vcf', { cutoff: 300, resonance: 3, cvAmount: 0.35 }],
      ['adsr', 'adsr', { attack: 0.003, decay: 0.25, sustain: 0.6, release: 0.12 }],
      ['vca', 'vca'],
      ['out', 'output'],
    ],
    [
      'midi.pitch>vco1.pitch',
      'midi.pitch>vco2.pitch',
      'midi.gate>adsr.gate',
      'vco1.out>mix.in1',
      'vco2.out>mix.in2',
      'mix.out>vcf.in',
      'adsr.env>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>out.left',
    ],
  ),

  // --- Séquencés -------------------------------------------------------------
  preset(
    'acid',
    'Acid Line',
    'Ligne acide en doubles croches à 125 bpm : filtre très résonant claqué par une enveloppe courte.',
    [
      ['seq', 'seq', { ...steps([0, 0, 12, 0, 3, 0, 10, 7]), tempo: 250, gate: 0.35 }],
      ['vco', 'vco', { wave: 2, octave: 1 }],
      ['vcf', 'vcf', { cutoff: 250, resonance: 18, cvAmount: 0.6 }],
      ['adsr', 'adsr', { attack: 0.001, decay: 0.18, sustain: 0, release: 0.1 }],
      ['vca', 'vca'],
      ['delay', 'delay', { time: 0.36, feedback: 0.35, mix: 0.25 }],
      ['out', 'output'],
    ],
    [
      'seq.pitch>vco.pitch',
      'seq.gate>adsr.gate',
      'vco.out>vcf.in',
      'adsr.env>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>delay.in',
      'delay.out>out.left',
    ],
  ),
  preset(
    'berlin',
    'Berlin School',
    'Arpège hypnotique en doubles croches, filtre balayé très lentement, long écho.',
    [
      ['seq', 'seq', { ...steps([0, 7, 12, 10, 12, 7, 3, 7]), tempo: 220, gate: 0.5 }],
      ['vco1', 'vco', { wave: 3, octave: 2 }],
      ['vco2', 'vco', { wave: 2, fine: 6 }],
      ['mix', 'mixer', { level1: 0.6, level2: 0.5 }],
      ['lfo', 'lfo', { wave: 0, rate: 0.07 }],
      ['vcf', 'vcf', { cutoff: 500, resonance: 6, cvAmount: 0.45 }],
      ['adsr', 'adsr', { attack: 0.002, decay: 0.2, sustain: 0.3, release: 0.2 }],
      ['vca', 'vca'],
      ['delay', 'delay', { time: 0.41, feedback: 0.6, mix: 0.35 }],
      ['reverb', 'reverb', { size: 3, mix: 0.3 }],
      ['out', 'output'],
    ],
    [
      'seq.pitch>vco1.pitch',
      'seq.pitch>vco2.pitch',
      'seq.gate>adsr.gate',
      'vco1.out>mix.in1',
      'vco2.out>mix.in2',
      'mix.out>vcf.in',
      'lfo.out>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>delay.in',
      'delay.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),
  preset(
    'drums',
    'Drum Kit',
    'Grosse caisse et toms joués par le séquenceur (noires à 120 bpm), charleston en croches sur un LFO carré.',
    [
      ['seq', 'seq', { ...steps([0, 0, 0, 7, 0, 0, 5, 12]), tempo: 60, gate: 0.2 }],
      ['kick', 'vco', { wave: 0, octave: 1, fm: 0.5 }],
      ['kickEnv', 'adsr', { attack: 0.001, decay: 0.18, sustain: 0, release: 0.15 }],
      ['kickVca', 'vca'],
      ['lfo', 'lfo', { wave: 2, rate: 4 }],
      ['noise', 'noise', { color: 0, level: 0.8 }],
      ['hpf', 'vcf', { type: 1, cutoff: 7000, resonance: 1.5, cvAmount: 0 }],
      ['hatEnv', 'adsr', { attack: 0.001, decay: 0.04, sustain: 0, release: 0.04 }],
      ['hatVca', 'vca'],
      ['mix', 'mixer', { level1: 0.9, level2: 0.35 }],
      ['out', 'output'],
    ],
    [
      'seq.pitch>kick.pitch',
      'seq.gate>kickEnv.gate',
      'kickEnv.env>kick.fm',
      'kick.out>kickVca.in',
      'kickEnv.env>kickVca.cv',
      'lfo.out>hatEnv.gate',
      'noise.out>hpf.in',
      'hpf.out>hatVca.in',
      'hatEnv.env>hatVca.cv',
      'kickVca.out>mix.in1',
      'hatVca.out>mix.in2',
      'mix.out>out.left',
    ],
  ),

  // --- Aléatoire / ambient ---------------------------------------------------
  preset(
    'bleeps',
    'Random Bleeps',
    'Ordinateur des années 70 : un S&H tire une hauteur et une couleur de filtre au hasard à chaque coup de LFO.',
    [
      ['lfo', 'lfo', { wave: 2, rate: 6 }],
      ['sh', 'sh', { level: 0.6 }],
      ['vco', 'vco', { wave: 2 }],
      ['vcf', 'vcf', { cutoff: 1200, resonance: 12, cvAmount: 0.4 }],
      ['adsr', 'adsr', { attack: 0.001, decay: 0.1, sustain: 0, release: 0.08 }],
      ['vca', 'vca'],
      ['delay', 'delay', { time: 0.25, feedback: 0.5, mix: 0.35 }],
      ['reverb', 'reverb', { size: 2.5, mix: 0.3 }],
      ['out', 'output'],
    ],
    [
      'lfo.out>sh.trig',
      'lfo.out>adsr.gate',
      'sh.out>vco.pitch',
      'sh.out>vcf.cv',
      'vco.out>vcf.in',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>delay.in',
      'delay.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),
  preset(
    'ocean',
    'Ocean',
    'Vagues et vent : bruit rose dans un passe-bande balayé, volume qui respire, très grande réverbération.',
    [
      ['noise', 'noise', { color: 1, level: 0.8 }],
      ['vcf', 'vcf', { type: 2, cutoff: 600, resonance: 3, cvAmount: 0.5 }],
      ['lfo1', 'lfo', { wave: 0, rate: 0.08 }],
      ['vca', 'vca', { gain: 0.3, cvAmount: 0.5 }],
      ['lfo2', 'lfo', { wave: 1, rate: 0.13 }],
      ['reverb', 'reverb', { size: 5.5, mix: 0.5 }],
      ['out', 'output'],
    ],
    [
      'noise.out>vcf.in',
      'lfo1.out>vcf.cv',
      'vcf.out>vca.in',
      'lfo2.uni>vca.cv',
      'vca.out>reverb.in',
      'reverb.out>out.left',
    ],
  ),

  // --- Utilitaires -----------------------------------------------------------
  preset(
    'fx',
    'FX Rack',
    'Effets pour le synthé analogique : jouez-le (onglet Analogique ou routage MIDI), il passe par l’écho et la réverbération.',
    [
      ['analog', 'analog'],
      ['delay', 'delay', { time: 0.33, feedback: 0.35, mix: 0.25 }],
      ['reverb', 'reverb', { size: 2.5, mix: 0.3 }],
      ['scope', 'scope'],
      ['out', 'output'],
    ],
    ['analog.out>delay.in', 'delay.out>reverb.in', 'reverb.out>out.left', 'analog.out>scope.in'],
  ),
  preset(
    'scope',
    'Scope Lab',
    'Pour voir le son : trois oscilloscopes sur l’oscillateur, le filtre balayé par un LFO et l’enveloppe.',
    [
      ['midi', 'midi'],
      ['vco', 'vco', { wave: 2 }],
      ['lfo', 'lfo', { wave: 0, rate: 0.5 }],
      ['vcf', 'vcf', { cutoff: 800, resonance: 8, cvAmount: 0.4 }],
      ['adsr', 'adsr', { attack: 0.05, decay: 0.3, sustain: 0.6, release: 0.5 }],
      ['vca', 'vca'],
      ['out', 'output'],
      ['scopeVco', 'scope'],
      ['scopeVcf', 'scope'],
      ['scopeEnv', 'scope'],
    ],
    [
      'midi.pitch>vco.pitch',
      'midi.gate>adsr.gate',
      'vco.out>vcf.in',
      'lfo.out>vcf.cv',
      'vcf.out>vca.in',
      'adsr.env>vca.cv',
      'vca.out>out.left',
      'vco.out>scopeVco.in',
      'vcf.out>scopeVcf.in',
      'adsr.env>scopeEnv.in',
    ],
  ),
];

export const MODULAR_PRESET_INDEX: Readonly<Record<string, ModularPreset>> = Object.fromEntries(
  MODULAR_PRESETS.map((p) => [p.id, p]),
);

