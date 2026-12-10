/** Réglages de l'entrée audio externe (micro, carte son). */
export interface AudioInputSettings {
  /** Réactivée automatiquement à l'allumage. */
  readonly enabled: boolean;
  /** Périphérique choisi ; null = celui par défaut. */
  readonly deviceId: string | null;
  /** Gain d'entrée (linéaire, 0..4). */
  readonly gain: number;
  /** Écoute de l'entrée dans les haut-parleurs (risque de larsen avec un micro). */
  readonly monitor: boolean;
  /** Ajustement manuel de la compensation de latence (ms). */
  readonly offsetMs: number;
}

export const DEFAULT_INPUT_SETTINGS: AudioInputSettings = {
  enabled: false,
  deviceId: null,
  gain: 1,
  monitor: false,
  offsetMs: 0,
};

export const MAX_INPUT_GAIN = 4;
export const MIN_OFFSET_MS = -50;
export const MAX_OFFSET_MS = 150;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Relit des réglages sérialisés en remplaçant les valeurs invalides. */
export function parseInputSettings(raw: unknown): AudioInputSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof AudioInputSettings, unknown>>;
  const num = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return {
    enabled: r.enabled === true,
    deviceId: typeof r.deviceId === 'string' && r.deviceId !== '' ? r.deviceId : null,
    gain: clamp(num(r.gain, DEFAULT_INPUT_SETTINGS.gain), 0, MAX_INPUT_GAIN),
    monitor: r.monitor === true,
    offsetMs: clamp(num(r.offsetMs, 0), MIN_OFFSET_MS, MAX_OFFSET_MS),
  };
}

/**
 * Retard de l'entrée externe dans la boucle (s) : on joue en écoutant la
 * boucle (latence de sortie), puis le son met encore la latence d'entrée à
 * arriver. Les valeurs inconnues (0 / undefined) sont ignorées ; le
 * réglage manuel s'ajoute, sans descendre sous zéro.
 */
export function inputCompensation(
  latencies: { readonly base?: number; readonly output?: number; readonly input?: number },
  offsetMs: number,
): number {
  const auto = autoLatency(latencies);
  return Math.max(0, auto + offsetMs / 1000);
}

/** Part automatique de la compensation (s). */
export function autoLatency(latencies: {
  readonly base?: number;
  readonly output?: number;
  readonly input?: number;
}): number {
  const safe = (value?: number) => (typeof value === 'number' && value > 0 ? value : 0);
  return safe(latencies.base) + safe(latencies.output) + safe(latencies.input);
}
