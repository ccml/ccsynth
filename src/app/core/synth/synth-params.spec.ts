import {
  PARAMS,
  PARAM_INDEX,
  createDefaultPatch,
  formatParamValue,
  fromNormalized,
  toNormalized,
} from './synth-params';

describe('synth-params', () => {
  it('a un descripteur unique par clé', () => {
    expect(new Set(PARAMS.map((p) => p.key)).size).toBe(PARAMS.length);
  });

  it('expose 3 VCO et 5 formes d’onde LFO', () => {
    expect(PARAMS.filter((p) => p.key.endsWith('.wave') && p.key.startsWith('vco'))).toHaveLength(
      3,
    );
    const lfoWave = PARAM_INDEX['lfo.wave'];
    expect(lfoWave.kind === 'stepped' && lfoWave.options.length).toBe(5);
  });

  it('fait un aller-retour normalisé sans perte', () => {
    const patch = createDefaultPatch();
    for (const desc of PARAMS) {
      const value = patch[desc.key];
      expect(fromNormalized(desc, toNormalized(desc, value))).toBeCloseTo(value, 6);
    }
  });

  it('applique une courbe exponentielle sur la coupure', () => {
    const cutoff = PARAM_INDEX['vcf.cutoff'];
    expect(fromNormalized(cutoff, 0)).toBeCloseTo(20);
    expect(fromNormalized(cutoff, 1)).toBeCloseTo(18000);
    expect(fromNormalized(cutoff, 0.5)).toBeCloseTo(Math.sqrt(20 * 18000));
  });

  it('formate les valeurs pour l’afficheur', () => {
    expect(formatParamValue(PARAM_INDEX['aenv.attack'], 0.25)).toBe('250 ms');
    expect(formatParamValue(PARAM_INDEX['vcf.cutoff'], 2500)).toBe('2.50 kHz');
    expect(formatParamValue(PARAM_INDEX['lfo.wave'], 4)).toBe('RMP');
  });
});
