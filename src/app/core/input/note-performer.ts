import { signal } from '@angular/core';
import { CC, MidiMessage } from '../midi/midi-message';

/** Moteur de son pilotable au clavier (analogique ou modulaire). */
export interface NoteEngine {
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  setPitchBend(value: number): void;
  setModWheel(value: number): void;
  setSustain(down: boolean): void;
  allNotesOff(): void;
}

/**
 * Source d'une note : 'computer', 'pointer' ou 'midi:<id de l'entrée>'.
 * Une note tenue par plusieurs sources ne s'arrête qu'au dernier relâchement.
 */
export type NoteSource = string;

/** Agrège les sources de notes d'un synthé et pilote son moteur. */
export abstract class NotePerformer {
  protected abstract readonly engine: NoteEngine;

  /** Pour chaque note, les sources qui la tiennent. */
  private readonly holders = new Map<number, Set<NoteSource>>();
  private readonly _activeNotes = signal<ReadonlySet<number>>(new Set());
  readonly activeNotes = this._activeNotes.asReadonly();

  noteOn(note: number, velocity: number, source: NoteSource): void {
    if (note < 0 || note > 127) {
      return;
    }
    const sources = this.holders.get(note) ?? new Set<NoteSource>();
    sources.add(source);
    this.holders.set(note, sources);
    this.engine.noteOn(note, velocity);
    this.publish();
  }

  noteOff(note: number, source: NoteSource): void {
    const sources = this.holders.get(note);
    if (!sources?.delete(source)) {
      return;
    }
    if (sources.size === 0) {
      this.holders.delete(note);
      this.engine.noteOff(note);
    }
    this.publish();
  }

  /** Relâche toutes les notes tenues par une source (entrée re-routée…). */
  releaseSource(source: NoteSource): void {
    for (const [note, sources] of [...this.holders]) {
      if (sources.has(source)) {
        this.noteOff(note, source);
      }
    }
  }

  panic(): void {
    this.holders.clear();
    this.engine.setSustain(false);
    this.engine.allNotesOff();
    this.publish();
  }

  handleMidi(message: MidiMessage, source: NoteSource): void {
    switch (message.type) {
      case 'noteOn':
        this.noteOn(message.note, message.velocity, source);
        break;
      case 'noteOff':
        this.noteOff(message.note, source);
        break;
      case 'pitchBend':
        this.engine.setPitchBend(message.value);
        break;
      case 'controlChange':
        this.handleControlChange(message.controller, message.value);
        break;
      case 'programChange':
        this.handleProgramChange(message.program);
        break;
    }
  }

  protected handleControlChange(controller: number, value: number): void {
    switch (controller) {
      case CC.MOD_WHEEL:
        this.engine.setModWheel(value / 127);
        return;
      case CC.SUSTAIN:
        this.engine.setSustain(value >= 64);
        return;
      case CC.ALL_NOTES_OFF:
      case CC.ALL_SOUND_OFF:
        this.panic();
        return;
    }
  }

  protected handleProgramChange(_program: number): void {
    /* ignoré par défaut */
  }

  private publish(): void {
    this._activeNotes.set(new Set(this.holders.keys()));
  }
}
