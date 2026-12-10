import { isLearnableCc } from '../midi/midi-mapping';
import type { MidiMessage } from '../midi/midi-message';
import type { LooperCommand } from './looper.service';

/** Pads MIDI assignables aux commandes du looper. */
export type LooperPad = 'play' | 'rec' | 'record' | 'undo' | 'restart';

export interface LooperPadDef {
  readonly id: LooperPad;
  readonly label: string;
  readonly description: string;
  readonly command: LooperCommand;
}

export const LOOPER_PADS: readonly LooperPadDef[] = [
  {
    id: 'rec',
    label: 'Rec / Stop',
    description:
      'Lance puis termine l’enregistrement : première boucle, ou couche préparée par « Ajouter une couche »',
    command: 'recStop',
  },
  {
    id: 'record',
    label: 'Ajouter une couche',
    description: 'Prépare une nouvelle couche ; Rec / Stop lance puis termine son enregistrement',
    command: 'arm',
  },
  {
    id: 'play',
    label: 'Play / Stop',
    description: 'Joue ou arrête la boucle (n’enregistre jamais)',
    command: 'playStop',
  },
  {
    id: 'restart',
    label: 'Repartir du début',
    description: 'Relance la boucle depuis son début',
    command: 'restart',
  },
  {
    id: 'undo',
    label: 'Supprimer la couche',
    description: 'Supprime la dernière couche de la pile ; sur la boucle de base, efface tout',
    command: 'undo',
  },
];

const RENAMED_PADS: Readonly<Record<string, LooperPad>> = { clear: 'undo', toggle: 'play' };

const PAD_IDS = new Set<string>(LOOPER_PADS.map((p) => p.id));

/** Déclencheur MIDI d'un pad : « cc:20 » (Control Change) ou « note:36 » (tous canaux). */
export type PadTrigger = `cc:${number}` | `note:${number}`;

/** Pad -> déclencheur MIDI. */
export type PadMapping = Readonly<Partial<Record<LooperPad, PadTrigger>>>;

/** Message MIDI d'un pad : son déclencheur et s'il s'agit d'un appui. */
export interface PadHit {
  readonly trigger: PadTrigger;
  readonly press: boolean;
}

/**
 * Lit un message MIDI comme une frappe de pad. Les pads en mode note
 * envoient Note On / Note Off ; en mode CC (momentané) 127 à l'appui et 0
 * au relâchement. Seul l'appui déclenche une commande.
 */
export function padHit(message: MidiMessage): PadHit | null {
  switch (message.type) {
    case 'noteOn':
      return { trigger: `note:${message.note}`, press: true };
    case 'noteOff':
      return { trigger: `note:${message.note}`, press: false };
    case 'controlChange':
      return isLearnableCc(message.controller)
        ? { trigger: `cc:${message.controller}`, press: message.value > 0 }
        : null;
    default:
      return null;
  }
}

/** Libellé court : « CC 20 », « Note C2 ». */
export function triggerLabel(trigger: PadTrigger): string {
  const [kind, value] = trigger.split(':');
  const n = Number(value);
  return kind === 'cc' ? `CC ${n}` : `Note ${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Assigne un déclencheur à un pad ; un déclencheur ne commande qu'un seul pad. */
export function assignPad(mapping: PadMapping, pad: LooperPad, trigger: PadTrigger): PadMapping {
  const next: Partial<Record<LooperPad, PadTrigger>> = {};
  for (const [id, t] of Object.entries(mapping) as [LooperPad, PadTrigger][]) {
    if (t !== trigger) {
      next[id] = t;
    }
  }
  next[pad] = trigger;
  return next;
}

export function unassignPad(mapping: PadMapping, pad: LooperPad): PadMapping {
  const { [pad]: _removed, ...rest } = mapping;
  return rest;
}

export function padFor(mapping: PadMapping, trigger: PadTrigger): LooperPad | undefined {
  return (Object.entries(mapping) as [LooperPad, PadTrigger][]).find(([, t]) => t === trigger)?.[0];
}

function parseTrigger(raw: unknown): PadTrigger | null {
  // Ancien format : numéro de CC seul.
  if (typeof raw === 'number') {
    return isLearnableCc(raw) ? `cc:${raw}` : null;
  }
  const match = typeof raw === 'string' ? /^(cc|note):(\d+)$/.exec(raw) : null;
  if (!match) {
    return null;
  }
  const n = Number(match[2]);
  if (match[1] === 'cc') {
    return isLearnableCc(n) ? `cc:${n}` : null;
  }
  return n <= 127 ? `note:${n}` : null;
}

/** Relit une association sérialisée en ignorant les entrées invalides. */
export function parsePadMapping(raw: unknown): PadMapping {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  let mapping: PadMapping = {};
  for (const [key, value] of Object.entries(raw)) {
    // Anciens pads : « Effacer » → « Supprimer la couche », « Start / Stop » → « Play / Stop ».
    const pad = RENAMED_PADS[key] ?? key;
    const trigger = parseTrigger(value);
    if (PAD_IDS.has(pad) && trigger) {
      mapping = assignPad(mapping, pad as LooperPad, trigger);
    }
  }
  return mapping;
}
