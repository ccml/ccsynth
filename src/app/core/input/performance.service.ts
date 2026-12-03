import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CC, MidiMessage } from '../midi/midi-message';
import { MidiInputService } from '../midi/midi-input.service';
import { SynthEngine } from '../synth/synth-engine.service';
import { SynthPatchStore } from '../synth/synth-patch.store';
import { MidiMappingService } from '../midi/midi-mapping.service';
import { PRESETS } from '../synth/synth-presets';

export type NoteSource = 'midi' | 'computer' | 'pointer';

/**
 * Point d'entrée unique du jeu : agrège les sources de notes (MIDI, clavier
 * d'ordinateur, souris sur le clavier 3D) et pilote le moteur audio.
 */
@Injectable({ providedIn: 'root' })
export class PerformanceService {
  private readonly engine = inject(SynthEngine);
  private readonly store = inject(SynthPatchStore);
  private readonly mapping = inject(MidiMappingService);

  /** Pour chaque note, les sources qui la tiennent. */
  private readonly holders = new Map<number, Set<NoteSource>>();
  private readonly _activeNotes = signal<ReadonlySet<number>>(new Set());
  readonly activeNotes = this._activeNotes.asReadonly();

  constructor() {
    inject(MidiInputService)
      .messages$.pipe(takeUntilDestroyed())
      .subscribe((message) => this.handleMidi(message));
  }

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

  panic(): void {
    this.holders.clear();
    this.engine.setSustain(false);
    this.engine.allNotesOff();
    this.publish();
  }

  private handleMidi(message: MidiMessage): void {
    switch (message.type) {
      case 'noteOn':
        this.noteOn(message.note, message.velocity, 'midi');
        break;
      case 'noteOff':
        this.noteOff(message.note, 'midi');
        break;
      case 'pitchBend':
        this.engine.setPitchBend(message.value);
        break;
      case 'controlChange':
        this.handleControlChange(message.controller, message.value);
        break;
      case 'programChange': {
        // Program Change n -> n-ième preset (cyclique si le clavier envoie plus).
        const preset = PRESETS[message.program % PRESETS.length];
        this.store.loadPreset(preset.id);
        break;
      }
    }
  }

  private handleControlChange(controller: number, value: number): void {
    // En mode learn, le knob tourné est associé au potentiomètre choisi.
    this.mapping.learn(controller);
    // Les associations (learn ou d'usine) priment sur les CC standards.
    const key = this.mapping.paramFor(controller);
    if (key) {
      this.store.setNormalized(key, value / 127);
      return;
    }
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

  private publish(): void {
    this._activeNotes.set(new Set(this.holders.keys()));
  }
}
