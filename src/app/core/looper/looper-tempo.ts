/** Grille de quantisation de la première prise du looper. */
export type LoopGrid = 'free' | 'beat' | 'bar' | '2bars' | '4bars';

export const LOOP_GRIDS: readonly { readonly id: LoopGrid; readonly label: string }[] = [
  { id: 'free', label: 'Libre' },
  { id: 'beat', label: 'Temps' },
  { id: 'bar', label: 'Mesure' },
  { id: '2bars', label: '2 mesures' },
  { id: '4bars', label: '4 mesures' },
];

export const MIN_BPM = 30;
export const MAX_BPM = 300;
export const BEATS_PER_BAR = [2, 3, 4, 5, 6, 7] as const;

export const isLoopGrid = (value: unknown): value is LoopGrid =>
  LOOP_GRIDS.some((g) => g.id === value);

export const clampBpm = (bpm: number) =>
  Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(Number.isFinite(bpm) ? bpm : 120)));

export const clampBeatsPerBar = (beats: number) =>
  Math.min(7, Math.max(2, Math.round(Number.isFinite(beats) ? beats : 4)));

/** Nombre de temps d'une case de la grille (0 = libre). */
export function gridBeats(grid: LoopGrid, beatsPerBar: number): number {
  switch (grid) {
    case 'free':
      return 0;
    case 'beat':
      return 1;
    case 'bar':
      return beatsPerBar;
    case '2bars':
      return 2 * beatsPerBar;
    case '4bars':
      return 4 * beatsPerBar;
  }
}

/** Taille d'une case de la grille en échantillons (0 = libre). */
export function gridSamples(
  grid: LoopGrid,
  bpm: number,
  beatsPerBar: number,
  sampleRate: number,
): number {
  return Math.round((gridBeats(grid, beatsPerBar) * 60 * sampleRate) / bpm);
}

/**
 * Longueur d'une boucle en mesures, si elle tombe juste (à 1 % près) sur le
 * tempo donné ; null sinon (boucle libre, tempo changé depuis la prise…).
 */
export function loopBars(
  lengthSamples: number,
  bpm: number,
  beatsPerBar: number,
  sampleRate: number,
): number | null {
  if (lengthSamples <= 0) {
    return null;
  }
  const beats = (lengthSamples * bpm) / (60 * sampleRate);
  const rounded = Math.round(beats);
  if (rounded < 1 || Math.abs(beats - rounded) > 0.01 * rounded) {
    return null;
  }
  return rounded / beatsPerBar;
}

/** « 4 mes. », « 1 ½ mes. », « 3 t. » (temps) ou null si la longueur ne tombe pas juste. */
export function formatBars(bars: number | null, beatsPerBar: number): string | null {
  if (bars === null) {
    return null;
  }
  const beats = Math.round(bars * beatsPerBar);
  if (beats % beatsPerBar === 0) {
    return `${beats / beatsPerBar} mes.`;
  }
  return `${beats} t.`;
}
