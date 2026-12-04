import {
  DEFAULT_CC_MAPPING,
  assignCc,
  ccForParam,
  isLearnableCc,
  parseCcMapping,
  unassignParam,
} from './midi-mapping';

describe('midi-mapping', () => {
  it('assigne un CC à un paramètre', () => {
    expect(assignCc({}, 21, 'lfo.rate')).toEqual({ 21: 'lfo.rate' });
  });

  it("retire l'ancien CC d'un paramètre réassigné", () => {
    const mapping = assignCc(DEFAULT_CC_MAPPING, 22, 'vcf.cutoff');
    expect(ccForParam(mapping, 'vcf.cutoff')).toBe(22);
    expect(mapping[74]).toBeUndefined();
  });

  it('remplace le paramètre piloté par un CC déjà utilisé', () => {
    const mapping = assignCc(DEFAULT_CC_MAPPING, 74, 'aenv.attack');
    expect(mapping[74]).toBe('aenv.attack');
    expect(ccForParam(mapping, 'vcf.cutoff')).toBeUndefined();
  });

  it('désassigne un paramètre', () => {
    expect(unassignParam(DEFAULT_CC_MAPPING, 'out.volume')[7]).toBeUndefined();
  });

  it('refuse les CC de mode de canal', () => {
    expect(isLearnableCc(119)).toBe(true);
    expect(isLearnableCc(120)).toBe(false);
    expect(isLearnableCc(123)).toBe(false);
  });

  it('relit un mapping sérialisé en ignorant les entrées invalides', () => {
    expect(
      parseCcMapping({ 21: 'lfo.rate', 123: 'vcf.cutoff', 30: 'nope', x: 'vcf.cutoff' }),
    ).toEqual({ 21: 'lfo.rate' });
    expect(parseCcMapping([1, 2])).toBeNull();
    expect(parseCcMapping('x')).toBeNull();
  });
});
