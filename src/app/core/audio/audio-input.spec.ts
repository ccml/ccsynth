import {
  DEFAULT_INPUT_SETTINGS,
  autoLatency,
  inputCompensation,
  parseInputSettings,
} from './audio-input';

describe('audio-input', () => {
  it('additionne les latences connues', () => {
    expect(autoLatency({ base: 0.01, output: 0.02, input: 0.005 })).toBeCloseTo(0.035);
    expect(autoLatency({ base: 0.01, output: undefined, input: -1 })).toBeCloseTo(0.01);
  });

  it('ajoute le réglage manuel sans descendre sous zéro', () => {
    expect(inputCompensation({ base: 0.01, output: 0.02 }, 10)).toBeCloseTo(0.04);
    expect(inputCompensation({ base: 0.01 }, -50)).toBe(0);
  });

  it('relit des réglages en bornant les valeurs', () => {
    expect(parseInputSettings(null)).toEqual(DEFAULT_INPUT_SETTINGS);
    expect(
      parseInputSettings({ enabled: true, deviceId: 'abc', gain: 9, monitor: true, offsetMs: -500 }),
    ).toEqual({ enabled: true, deviceId: 'abc', gain: 4, monitor: true, offsetMs: -50 });
    expect(parseInputSettings({ deviceId: '', gain: 'x' })).toEqual(DEFAULT_INPUT_SETTINGS);
  });
});
