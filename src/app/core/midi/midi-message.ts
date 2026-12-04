export type MidiMessage =
  | {
      readonly type: 'noteOn';
      readonly channel: number;
      readonly note: number;
      readonly velocity: number;
    }
  | { readonly type: 'noteOff'; readonly channel: number; readonly note: number }
  | {
      readonly type: 'controlChange';
      readonly channel: number;
      readonly controller: number;
      readonly value: number;
    }
  | { readonly type: 'programChange'; readonly channel: number; readonly program: number }
  /** value normalisée dans [-1, 1]. */
  | { readonly type: 'pitchBend'; readonly channel: number; readonly value: number };

export const CC = {
  MOD_WHEEL: 1,
  VOLUME: 7,
  SUSTAIN: 64,
  RESONANCE: 71,
  CUTOFF: 74,
  ALL_SOUND_OFF: 120,
  ALL_NOTES_OFF: 123,
} as const;

/** Décode un message MIDI brut (canal voix uniquement). Retourne null pour le reste. */
export function parseMidiMessage(data: ArrayLike<number> | null | undefined): MidiMessage | null {
  if (!data || data.length < 2) {
    return null;
  }
  const status = data[0] & 0xf0;
  const channel = (data[0] & 0x0f) + 1;
  const d1 = data[1] & 0x7f;
  const d2 = (data[2] ?? 0) & 0x7f;

  switch (status) {
    case 0x90:
      // Note On vélocité 0 = Note Off (running status des claviers).
      return d2 === 0
        ? { type: 'noteOff', channel, note: d1 }
        : { type: 'noteOn', channel, note: d1, velocity: d2 / 127 };
    case 0x80:
      return { type: 'noteOff', channel, note: d1 };
    case 0xb0:
      return { type: 'controlChange', channel, controller: d1, value: d2 };
    case 0xc0:
      return { type: 'programChange', channel, program: d1 };
    case 0xe0: {
      const raw = (d2 << 7) | d1; // 0..16383, centre 8192
      return {
        type: 'pitchBend',
        channel,
        value: raw >= 8192 ? (raw - 8192) / 8191 : (raw - 8192) / 8192,
      };
    }
    default:
      return null;
  }
}
