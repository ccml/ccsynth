import { Injectable, inject, signal } from '@angular/core';
import type { MidiMessage } from '../midi/midi-message';
import {
  LOOPER_PADS,
  LooperPad,
  PadMapping,
  assignPad,
  padFor,
  padHit,
  parsePadMapping,
  triggerLabel,
  unassignPad,
} from './looper-pads';
import { LooperService } from './looper.service';

const STORAGE_KEY = 'ccsynth.looper-pads';

/** Description lisible d'un message MIDI (diagnostic de l'apprentissage). */
function describe(message: MidiMessage): string {
  switch (message.type) {
    case 'noteOn':
      return `Note On ${message.note} · canal ${message.channel}`;
    case 'noteOff':
      return `Note Off ${message.note} · canal ${message.channel}`;
    case 'controlChange':
      return `CC ${message.controller} = ${message.value} · canal ${message.channel}`;
    case 'programChange':
      return `Program Change ${message.program} · canal ${message.channel}`;
    case 'pitchBend':
      return `Pitch bend · canal ${message.channel}`;
  }
}

/**
 * Pads MIDI du looper : chaque commande (start/stop, overdub, retour au
 * début, effacement) peut être associée à une note ou un CC par
 * apprentissage. Actifs sur les deux écrans, quel que soit le routage des
 * entrées ; une note associée à un pad ne joue plus les synthés.
 */
@Injectable({ providedIn: 'root' })
export class LooperPadsService {
  private readonly looper = inject(LooperService);
  private readonly _mapping = signal<PadMapping>(this.load());
  private readonly _learning = signal<LooperPad | null>(null);
  private readonly _lastMessage = signal<string | null>(null);

  readonly mapping = this._mapping.asReadonly();
  /** Pad en attente d'une frappe sur le contrôleur. */
  readonly learning = this._learning.asReadonly();
  /** Dernier message MIDI reçu (affiché pour vérifier ce qu'envoie le contrôleur). */
  readonly lastMessage = this._lastMessage.asReadonly();

  label(pad: LooperPad): string | null {
    const trigger = this._mapping()[pad];
    return trigger ? triggerLabel(trigger) : null;
  }

  toggleLearn(pad: LooperPad): void {
    this._learning.update((current) => (current === pad ? null : pad));
  }

  cancelLearn(): void {
    this._learning.set(null);
  }

  unassign(pad: LooperPad): void {
    this.update(unassignPad(this._mapping(), pad));
  }

  /** Reçoit un message MIDI. Retourne true s'il a été consommé par le looper. */
  handleMidi(message: MidiMessage): boolean {
    this._lastMessage.set(describe(message));
    const hit = padHit(message);
    if (!hit) {
      return false;
    }
    const learning = this._learning();
    if (learning) {
      if (hit.press) {
        this.update(assignPad(this._mapping(), learning, hit.trigger));
        this._learning.set(null);
      }
      return true;
    }
    const pad = padFor(this._mapping(), hit.trigger);
    if (!pad) {
      return false;
    }
    if (hit.press) {
      this.looper.send(LOOPER_PADS.find((p) => p.id === pad)!.command);
    }
    return true;
  }

  private update(mapping: PadMapping): void {
    this._mapping.set(mapping);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mapping));
    } catch {
      /* stockage indisponible */
    }
  }

  private load(): PadMapping {
    try {
      return parsePadMapping(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
    } catch {
      return {};
    }
  }
}
