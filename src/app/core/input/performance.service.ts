import { Injectable, inject } from '@angular/core';
import { MidiMappingService } from '../midi/midi-mapping.service';
import { SynthEngine } from '../synth/synth-engine.service';
import { SynthPatchStore } from '../synth/synth-patch.store';
import { PRESETS } from '../synth/synth-presets';
import { NotePerformer } from './note-performer';

export type { NoteSource } from './note-performer';

/**
 * Jeu du synthé analogique : notes (MIDI routé, clavier PC, souris) et
 * CC MIDI, avec les associations MIDI learn et les Program Change.
 */
@Injectable({ providedIn: 'root' })
export class PerformanceService extends NotePerformer {
  protected readonly engine = inject(SynthEngine);
  private readonly store = inject(SynthPatchStore);
  private readonly mapping = inject(MidiMappingService);

  protected override handleControlChange(controller: number, value: number): void {
    // En mode learn, le knob tourné est associé au potentiomètre choisi.
    this.mapping.learn(controller);
    // Les associations (learn ou d'usine) priment sur les CC standards.
    const key = this.mapping.paramFor(controller);
    if (key) {
      this.store.setNormalized(key, value / 127);
      return;
    }
    super.handleControlChange(controller, value);
  }

  protected override handleProgramChange(program: number): void {
    // Program Change n -> n-ième preset (cyclique si le clavier envoie plus).
    this.store.loadPreset(PRESETS[program % PRESETS.length].id);
  }
}
