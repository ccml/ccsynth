import {
  clampBeatsPerBar,
  clampBpm,
  formatBars,
  gridBeats,
  gridSamples,
  isLoopGrid,
  loopBars,
} from './looper-tempo';

describe('looper-tempo', () => {
  it('calcule la taille de la grille', () => {
    expect(gridBeats('free', 4)).toBe(0);
    expect(gridBeats('beat', 4)).toBe(1);
    expect(gridBeats('bar', 3)).toBe(3);
    expect(gridBeats('4bars', 4)).toBe(16);
    // Une mesure 4/4 à 120 BPM = 2 s.
    expect(gridSamples('bar', 120, 4, 48000)).toBe(96000);
    expect(gridSamples('free', 120, 4, 48000)).toBe(0);
  });

  it('donne la longueur en mesures quand elle tombe juste', () => {
    expect(loopBars(8 * 48000, 120, 4, 48000)).toBe(4);
    expect(loopBars(8 * 48000 + 100, 120, 4, 48000)).toBe(4);
    expect(loopBars(7.3 * 48000, 120, 4, 48000)).toBeNull();
    expect(loopBars(0, 120, 4, 48000)).toBeNull();
  });

  it('formate la longueur', () => {
    expect(formatBars(4, 4)).toBe('4 mes.');
    expect(formatBars(0.75, 4)).toBe('3 t.');
    expect(formatBars(null, 4)).toBeNull();
  });

  it('borne les réglages', () => {
    expect(clampBpm(10)).toBe(30);
    expect(clampBpm(400)).toBe(300);
    expect(clampBpm(Number.NaN)).toBe(120);
    expect(clampBeatsPerBar(9)).toBe(7);
    expect(isLoopGrid('bar')).toBe(true);
    expect(isLoopGrid('x')).toBe(false);
  });
});
