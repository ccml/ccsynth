import { Injectable, inject } from '@angular/core';
import { NotePerformer } from '../input/note-performer';
import { ModularEngine } from './modular-engine.service';

/** Jeu du synthé modulaire : notes et CC routés vers les modules MIDI → CV. */
@Injectable({ providedIn: 'root' })
export class ModularPerformanceService extends NotePerformer {
  protected readonly engine = inject(ModularEngine);
}
