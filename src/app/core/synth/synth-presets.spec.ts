import { PARAMS, clampParam } from './synth-params';
import { PRESETS } from './synth-presets';

describe('synth-presets', () => {
  it('a des identifiants uniques', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  });

  it('définit chaque paramètre dans sa plage', () => {
    for (const preset of PRESETS) {
      for (const desc of PARAMS) {
        const value = preset.patch[desc.key];
        expect(value, `${preset.id} ${desc.key}`).toBeTypeOf('number');
        expect(clampParam(desc, value), `${preset.id} ${desc.key}`).toBe(value);
      }
      expect(Object.keys(preset.patch)).toHaveLength(PARAMS.length);
    }
  });
});
