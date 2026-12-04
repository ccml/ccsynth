import { PARAM_INDEX, ParamKey } from '../synth/synth-params';
import { CC } from './midi-message';

/** Associations CC MIDI -> paramètre du patch (numéro de CC, tous canaux). */
export type CcMapping = Readonly<Record<number, ParamKey>>;

/** Associations d'usine, modifiables par MIDI learn. */
export const DEFAULT_CC_MAPPING: CcMapping = {
  [CC.VOLUME]: 'out.volume',
  [CC.RESONANCE]: 'vcf.resonance',
  [CC.CUTOFF]: 'vcf.cutoff',
};

/** Les CC 120..127 sont des messages de mode de canal : jamais assignables. */
export const isLearnableCc = (controller: number) =>
  Number.isInteger(controller) && controller >= 0 && controller < 120;

/**
 * Assigne un CC à un paramètre. Un CC pilote un seul paramètre et un
 * paramètre n'est piloté que par un seul CC : les anciennes associations
 * en conflit sont retirées.
 */
export function assignCc(mapping: CcMapping, controller: number, key: ParamKey): CcMapping {
  const next: Record<number, ParamKey> = {};
  for (const [cc, param] of Object.entries(mapping)) {
    if (param !== key) {
      next[Number(cc)] = param;
    }
  }
  next[controller] = key;
  return next;
}

export function unassignParam(mapping: CcMapping, key: ParamKey): CcMapping {
  return Object.fromEntries(
    Object.entries(mapping).filter(([, param]) => param !== key),
  ) as CcMapping;
}

export function ccForParam(mapping: CcMapping, key: ParamKey): number | undefined {
  const entry = Object.entries(mapping).find(([, param]) => param === key);
  return entry ? Number(entry[0]) : undefined;
}

/** Relit une association sérialisée en ignorant les entrées invalides. */
export function parseCcMapping(raw: unknown): CcMapping | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  let mapping: CcMapping = {};
  for (const [cc, key] of Object.entries(raw)) {
    const controller = Number(cc);
    if (isLearnableCc(controller) && typeof key === 'string' && key in PARAM_INDEX) {
      mapping = assignCc(mapping, controller, key as ParamKey);
    }
  }
  return mapping;
}
