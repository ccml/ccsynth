import {
  assignPad,
  padFor,
  padHit,
  parsePadMapping,
  triggerLabel,
  unassignPad,
} from './looper-pads';

describe('looper-pads', () => {
  it('assigne un déclencheur à un pad', () => {
    expect(assignPad({}, 'play', 'note:36')).toEqual({ play: 'note:36' });
  });

  it('un déclencheur ne commande qu’un seul pad', () => {
    const mapping = assignPad({ play: 'cc:20', undo: 'cc:21' }, 'record', 'cc:20');
    expect(mapping).toEqual({ undo: 'cc:21', record: 'cc:20' });
    expect(padFor(mapping, 'cc:20')).toBe('record');
  });

  it('distingue la note et le CC de même numéro', () => {
    const mapping = assignPad({ play: 'cc:36' }, 'undo', 'note:36');
    expect(padFor(mapping, 'cc:36')).toBe('play');
    expect(padFor(mapping, 'note:36')).toBe('undo');
  });

  it('désassigne un pad', () => {
    expect(unassignPad({ play: 'cc:20', undo: 'cc:21' }, 'play')).toEqual({ undo: 'cc:21' });
  });

  it('lit les frappes en mode note et en mode CC', () => {
    expect(padHit({ type: 'noteOn', channel: 10, note: 36, velocity: 0.8 })).toEqual({
      trigger: 'note:36',
      press: true,
    });
    expect(padHit({ type: 'noteOff', channel: 10, note: 36 })).toEqual({
      trigger: 'note:36',
      press: false,
    });
    expect(padHit({ type: 'controlChange', channel: 1, controller: 20, value: 127 })).toEqual({
      trigger: 'cc:20',
      press: true,
    });
    expect(padHit({ type: 'controlChange', channel: 1, controller: 20, value: 0 })?.press).toBe(
      false,
    );
    expect(padHit({ type: 'controlChange', channel: 1, controller: 123, value: 0 })).toBeNull();
    expect(padHit({ type: 'pitchBend', channel: 1, value: 0 })).toBeNull();
  });

  it('affiche un libellé lisible', () => {
    expect(triggerLabel('cc:20')).toBe('CC 20');
    expect(triggerLabel('note:36')).toBe('Note C2');
  });

  it('relit une association sérialisée (ancien format inclus) en ignorant les entrées invalides', () => {
    expect(
      parsePadMapping({ play: 20, undo: 'cc:123', record: 'x', nope: 'cc:5', restart: 'note:40' }),
    ).toEqual({ play: 'cc:20', restart: 'note:40' });
    // Anciens pads renommés.
    expect(parsePadMapping({ clear: 'note:39', toggle: 'note:36' })).toEqual({
      undo: 'note:39',
      play: 'note:36',
    });
    expect(parsePadMapping([1])).toEqual({});
    expect(parsePadMapping(null)).toEqual({});
  });
});
