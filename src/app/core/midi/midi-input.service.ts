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

/** Identifiant spécial : écoute toutes les entrées MIDI (omni). */
export const ALL_MIDI_INPUTS = '*';

/** Accès Web MIDI : énumération des claviers, hot-plug et décodage des messages. */
@Injectable({ providedIn: 'root' })
export class MidiInputService {
  private access?: MIDIAccess;
  private readonly messagesSubject = new Subject<MidiMessage>();

  private readonly _status = signal<MidiStatus>(
    typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator ? 'idle' : 'unsupported',
  );
  private readonly _inputs = signal<readonly MidiInputInfo[]>([]);
  private readonly _selectedInputId = signal<string>(ALL_MIDI_INPUTS);
  private readonly _activity = signal(0);

  readonly status = this._status.asReadonly();
  readonly inputs = this._inputs.asReadonly();
  readonly selectedInputId = this._selectedInputId.asReadonly();
  /** Compteur incrémenté à chaque message reçu (LED d'activité). */
  readonly activity = this._activity.asReadonly();
  readonly messages$: Observable<MidiMessage> = this.messagesSubject.asObservable();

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

  selectInput(id: string): void {
    this._selectedInputId.set(id);
    this.bindInputs();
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
    const selected = this._selectedInputId();
    if (selected !== ALL_MIDI_INPUTS && !inputs.some((i) => i.id === selected)) {
      this._selectedInputId.set(ALL_MIDI_INPUTS);
    }
    this.bindInputs();
  }

  private bindInputs(): void {
    if (!this.access) {
      return;
    }
    const selected = this._selectedInputId();
    for (const input of this.access.inputs.values()) {
      const listen = selected === ALL_MIDI_INPUTS || selected === input.id;
      input.onmidimessage = listen ? (event) => this.handle(event) : null;
    }
  }

  private handle(event: MIDIMessageEvent): void {
    const message = parseMidiMessage(event.data);
    if (message) {
      this._activity.update((n) => n + 1);
      this.messagesSubject.next(message);
    }
  }
}
