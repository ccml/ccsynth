import { SynthPatch } from './synth-params';

export interface SynthPreset {
  readonly id: string;
  readonly name: string;
  readonly patch: SynthPatch;
}

/*
 * Rappel des index des paramètres discrets :
 *   VCO wave   : 0 SIN, 1 TRI, 2 SAW, 3 SQR
 *   VCO octave : 0 = -2, 1 = -1, 2 = 0, 3 = +1, 4 = +2
 *   LFO wave   : 0 SIN, 1 TRI, 2 SQR, 3 SAW, 4 RMP
 *   LFO dest   : 0 VCO, 1 VCF, 2 VCA
 */

/** Patch neutre : une dent de scie, filtre ouvert, pas de LFO. */
const BASE: SynthPatch = {
  'vco1.wave': 2, 'vco1.octave': 2, 'vco1.detune': 0, 'vco1.level': 0.8,
  'vco2.wave': 2, 'vco2.octave': 2, 'vco2.detune': 0, 'vco2.level': 0,
  'vco3.wave': 2, 'vco3.octave': 2, 'vco3.detune': 0, 'vco3.level': 0,
  'vcf.cutoff': 8000, 'vcf.resonance': 0.7, 'vcf.envAmount': 0,
  'fenv.attack': 0.005, 'fenv.decay': 0.3, 'fenv.sustain': 0.5, 'fenv.release': 0.3,
  'aenv.attack': 0.005, 'aenv.decay': 0.3, 'aenv.sustain': 0.8, 'aenv.release': 0.3,
  'lfo.wave': 0, 'lfo.rate': 5, 'lfo.depth': 0, 'lfo.dest': 0,
  'out.volume': 0.7,
};

const preset = (id: string, name: string, patch: Partial<SynthPatch>): SynthPreset => ({
  id,
  name,
  patch: { ...BASE, ...patch },
});

export const PRESETS: readonly SynthPreset[] = [
  preset('epiano', 'Piano électrique', {
    'vco1.wave': 1, 'vco1.level': 0.8,
    'vco2.wave': 0, 'vco2.octave': 3, 'vco2.detune': 3, 'vco2.level': 0.35,
    'vco3.wave': 0, 'vco3.octave': 4, 'vco3.level': 0.1,
    'vcf.cutoff': 1400, 'vcf.resonance': 0.8, 'vcf.envAmount': 0.45,
    'fenv.attack': 0.001, 'fenv.decay': 0.8, 'fenv.sustain': 0.1, 'fenv.release': 0.4,
    'aenv.attack': 0.002, 'aenv.decay': 1.6, 'aenv.sustain': 0.15, 'aenv.release': 0.45,
    'lfo.wave': 0, 'lfo.rate': 4.5, 'lfo.depth': 0.12, 'lfo.dest': 2,
  }),
  preset('organ', 'Orgue', {
    'vco1.wave': 0, 'vco1.level': 0.7,
    'vco2.wave': 0, 'vco2.octave': 3, 'vco2.level': 0.5,
    'vco3.wave': 0, 'vco3.octave': 1, 'vco3.level': 0.45,
    'vcf.cutoff': 9000, 'vcf.resonance': 0.5,
    'aenv.attack': 0.004, 'aenv.decay': 0.1, 'aenv.sustain': 1, 'aenv.release': 0.06,
    'lfo.wave': 0, 'lfo.rate': 6.5, 'lfo.depth': 0.18, 'lfo.dest': 2,
    'out.volume': 0.6,
  }),
  preset('guitar', 'Guitare pincée', {
    'vco1.wave': 2, 'vco1.level': 0.75,
    'vco2.wave': 3, 'vco2.detune': 6, 'vco2.level': 0.35,
    'vcf.cutoff': 550, 'vcf.resonance': 2, 'vcf.envAmount': 0.55,
    'fenv.attack': 0.001, 'fenv.decay': 0.25, 'fenv.sustain': 0.1, 'fenv.release': 0.2,
    'aenv.attack': 0.001, 'aenv.decay': 1.4, 'aenv.sustain': 0.12, 'aenv.release': 0.25,
  }),
  preset('bass', 'Basse synthé', {
    'vco1.wave': 2, 'vco1.octave': 1, 'vco1.level': 0.8,
    'vco2.wave': 3, 'vco2.octave': 0, 'vco2.level': 0.6,
    'vcf.cutoff': 280, 'vcf.resonance': 5, 'vcf.envAmount': 0.55,
    'fenv.attack': 0.001, 'fenv.decay': 0.22, 'fenv.sustain': 0, 'fenv.release': 0.1,
    'aenv.attack': 0.002, 'aenv.decay': 0.3, 'aenv.sustain': 0.75, 'aenv.release': 0.08,
  }),
  preset('acid', 'Basse acide', {
    'vco1.wave': 2, 'vco1.octave': 1, 'vco1.level': 0.85,
    'vcf.cutoff': 220, 'vcf.resonance': 18, 'vcf.envAmount': 0.7,
    'fenv.attack': 0.001, 'fenv.decay': 0.18, 'fenv.sustain': 0, 'fenv.release': 0.08,
    'aenv.attack': 0.001, 'aenv.decay': 0.2, 'aenv.sustain': 1, 'aenv.release': 0.05,
    'out.volume': 0.6,
  }),
  preset('lead', 'Lead synthé', {
    'vco1.wave': 2, 'vco1.level': 0.7,
    'vco2.wave': 2, 'vco2.detune': 9, 'vco2.level': 0.6,
    'vco3.wave': 3, 'vco3.octave': 3, 'vco3.level': 0.25,
    'vcf.cutoff': 2400, 'vcf.resonance': 5, 'vcf.envAmount': 0.35,
    'fenv.attack': 0.005, 'fenv.decay': 0.3, 'fenv.sustain': 0.4, 'fenv.release': 0.25,
    'aenv.attack': 0.01, 'aenv.decay': 0.2, 'aenv.sustain': 0.85, 'aenv.release': 0.25,
    'lfo.wave': 0, 'lfo.rate': 5.5, 'lfo.depth': 0.04, 'lfo.dest': 0,
    'out.volume': 0.6,
  }),
  preset('strings', 'Cordes', {
    'vco1.wave': 2, 'vco1.detune': -7, 'vco1.level': 0.6,
    'vco2.wave': 2, 'vco2.detune': 7, 'vco2.level': 0.6,
    'vco3.wave': 2, 'vco3.octave': 3, 'vco3.detune': 3, 'vco3.level': 0.25,
    'vcf.cutoff': 2200, 'vcf.resonance': 1, 'vcf.envAmount': 0.15,
    'fenv.attack': 0.4, 'fenv.decay': 0.8, 'fenv.sustain': 0.7, 'fenv.release': 0.9,
    'aenv.attack': 0.35, 'aenv.decay': 0.5, 'aenv.sustain': 0.9, 'aenv.release': 0.9,
    'lfo.wave': 0, 'lfo.rate': 5, 'lfo.depth': 0.02, 'lfo.dest': 0,
    'out.volume': 0.6,
  }),
  preset('pad', 'Nappe', {
    'vco1.wave': 2, 'vco1.detune': -9, 'vco1.level': 0.55,
    'vco2.wave': 2, 'vco2.detune': 9, 'vco2.level': 0.55,
    'vco3.wave': 1, 'vco3.octave': 1, 'vco3.level': 0.4,
    'vcf.cutoff': 800, 'vcf.resonance': 2, 'vcf.envAmount': 0.3,
    'fenv.attack': 1.5, 'fenv.decay': 2, 'fenv.sustain': 0.6, 'fenv.release': 2,
    'aenv.attack': 1.2, 'aenv.decay': 1, 'aenv.sustain': 0.85, 'aenv.release': 2.5,
    'lfo.wave': 1, 'lfo.rate': 0.3, 'lfo.depth': 0.15, 'lfo.dest': 1,
    'out.volume': 0.6,
  }),
  preset('brass', 'Cuivres', {
    'vco1.wave': 2, 'vco1.level': 0.7,
    'vco2.wave': 2, 'vco2.detune': 5, 'vco2.level': 0.6,
    'vcf.cutoff': 500, 'vcf.resonance': 1.5, 'vcf.envAmount': 0.65,
    'fenv.attack': 0.08, 'fenv.decay': 0.4, 'fenv.sustain': 0.45, 'fenv.release': 0.3,
    'aenv.attack': 0.04, 'aenv.decay': 0.2, 'aenv.sustain': 0.9, 'aenv.release': 0.2,
  }),
  preset('flute', 'Flûte', {
    'vco1.wave': 1, 'vco1.level': 0.8,
    'vco2.wave': 0, 'vco2.octave': 3, 'vco2.level': 0.15,
    'vcf.cutoff': 3000, 'vcf.resonance': 0.7, 'vcf.envAmount': 0.1,
    'aenv.attack': 0.08, 'aenv.decay': 0.1, 'aenv.sustain': 0.9, 'aenv.release': 0.2,
    'lfo.wave': 0, 'lfo.rate': 5, 'lfo.depth': 0.025, 'lfo.dest': 0,
  }),
  preset('bell', 'Cloche', {
    'vco1.wave': 0, 'vco1.level': 0.7,
    'vco2.wave': 0, 'vco2.octave': 4, 'vco2.detune': 14, 'vco2.level': 0.35,
    'vco3.wave': 1, 'vco3.octave': 3, 'vco3.detune': -31, 'vco3.level': 0.2,
    'vcf.cutoff': 6000, 'vcf.resonance': 0.7,
    'aenv.attack': 0.001, 'aenv.decay': 3, 'aenv.sustain': 0, 'aenv.release': 3,
  }),
];

export const PRESET_INDEX: Readonly<Record<string, SynthPreset>> = Object.fromEntries(PRESETS.map((p) => [p.id, p]));
