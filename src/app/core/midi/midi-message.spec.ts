import { parseMidiMessage } from './midi-message';

describe('parseMidiMessage', () => {
  it('décode un Note On', () => {
    expect(parseMidiMessage([0x91, 60, 127])).toEqual({
      type: 'noteOn',
      channel: 2,
      note: 60,
      velocity: 1,
    });
  });

  it('traite Note On vélocité 0 comme Note Off', () => {
    expect(parseMidiMessage([0x90, 64, 0])).toEqual({ type: 'noteOff', channel: 1, note: 64 });
  });

  it('décode un Control Change', () => {
    expect(parseMidiMessage([0xb0, 1, 100])).toEqual({
      type: 'controlChange',
      channel: 1,
      controller: 1,
      value: 100,
    });
  });

  it('décode un Program Change (2 octets)', () => {
    expect(parseMidiMessage([0xc0, 5])).toEqual({ type: 'programChange', channel: 1, program: 5 });
  });

  it('normalise le pitch bend dans [-1, 1]', () => {
    expect(parseMidiMessage([0xe0, 0x00, 0x40])).toMatchObject({ type: 'pitchBend', value: 0 });
    expect(parseMidiMessage([0xe0, 0x7f, 0x7f])).toMatchObject({ value: 1 });
    expect(parseMidiMessage([0xe0, 0x00, 0x00])).toMatchObject({ value: -1 });
  });

  it('ignore les messages système et incomplets', () => {
    expect(parseMidiMessage([0xf8])).toBeNull();
    expect(parseMidiMessage([0xfe, 0])).toBeNull();
    expect(parseMidiMessage(null)).toBeNull();
  });
});
