import { Injectable, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { MidiMessage, parseMidiMessage } from './midi-message';

export type MidiStatus = 'idle' | 'pending' | 'ready' | 'denied' | 'unsupported';

export interface MidiInputInfo {
  readonly id: string;
  readonly name: string;
  readonly manufacturer: string;
  readonly connected: boolean;
}

/** Message MIDI et entrée (clavier) qui l'a émis. */
export interface MidiEvent {
  readonly inputId: string;
  readonly message: MidiMessage;
}

/**
 * Accès Web MIDI : énumération des claviers, hot-plug et décodage des
 * messages. Toutes les entrées sont écoutées ; le routage vers un synthé
 * est décidé par MidiRoutingService.
 */
@Injectable({ providedIn: 'root' })
export class MidiInputService {
  private access?: MIDIAccess;
  private readonly eventsSubject = new Subject<MidiEvent>();

  private readonly _status = signal<MidiStatus>(
    typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator ? 'idle' : 'unsupported',
  );
  private readonly _inputs = signal<readonly MidiInputInfo[]>([]);
  private readonly _activity = signal(0);

  readonly status = this._status.asReadonly();
  readonly inputs = this._inputs.asReadonly();
  /** Compteur incrémenté à chaque message reçu (LED d'activité). */
  readonly activity = this._activity.asReadonly();
  readonly events$: Observable<MidiEvent> = this.eventsSubject.asObservable();

  async connect(): Promise<void> {
    if (this._status() === 'unsupported' || this._status() === 'pending') {
      return;
    }
    if (this.access) {
      this.refresh();
      return;
    }
    this._status.set('pending');
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.refresh();
      this._status.set('ready');
      this.refresh();
    } catch {
      this._status.set('denied');
    }
  }

  private refresh(): void {
    if (!this.access) {
      return;
    }
    const inputs = [...this.access.inputs.values()].map((input) => ({
      id: input.id,
      name: input.name ?? 'Entrée MIDI',
      manufacturer: input.manufacturer ?? '',
      connected: input.state === 'connected',
    }));
    this._inputs.set(inputs);
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (event) => this.handle(input.id, event);
    }
  }

  private handle(inputId: string, event: MIDIMessageEvent): void {
    const message = parseMidiMessage(event.data);
    if (message) {
      this._activity.update((n) => n + 1);
      this.eventsSubject.next({ inputId, message });
    }
  }
}
