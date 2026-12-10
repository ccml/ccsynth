import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LooperPadsService } from '../looper/looper-pads.service';
import { NotePerformer } from '../input/note-performer';
import { PerformanceService } from '../input/performance.service';
import { ModularPerformanceService } from '../modular/modular-performance.service';
import { SynthId, WorkspaceService } from '../workspace/workspace.service';
import { MidiEvent, MidiInputService } from './midi-input.service';
import { MidiRoute, parseRoutes, routeTargets } from './midi-routing';

const STORAGE_KEY = 'ccsynth.midi-routes';

/**
 * Aiguille chaque entrée MIDI vers le synthé analogique, le modulaire, les
 * deux ou aucun. Les routes sont persistées par identifiant d'entrée.
 */
@Injectable({ providedIn: 'root' })
export class MidiRoutingService {
  private readonly workspace = inject(WorkspaceService);
  private readonly performers: Readonly<Record<SynthId, NotePerformer>> = {
    analog: inject(PerformanceService),
    modular: inject(ModularPerformanceService),
  };

  private readonly pads = inject(LooperPadsService);

  private readonly _routes = signal<Record<string, MidiRoute>>(this.load());
  readonly routes = this._routes.asReadonly();
  /** Synthés qui ont reçu chaque note tenue, pour y envoyer le Note Off. */
  private readonly held = new Map<string, readonly SynthId[]>();

  constructor() {
    inject(MidiInputService)
      .events$.pipe(takeUntilDestroyed())
      .subscribe((event) => this.dispatch(event));
  }

  routeOf(inputId: string): MidiRoute {
    return this._routes()[inputId] ?? 'active';
  }

  setRoute(inputId: string, route: MidiRoute): void {
    // Les notes tenues par cette entrée ne doivent pas rester bloquées.
    const source = `midi:${inputId}`;
    for (const performer of Object.values(this.performers)) {
      performer.releaseSource(source);
    }
    for (const key of [...this.held.keys()]) {
      if (key.startsWith(`${inputId}\u0000`)) {
        this.held.delete(key);
      }
    }
    this._routes.update((routes) => ({ ...routes, [inputId]: route }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._routes()));
    } catch {
      /* stockage indisponible */
    }
  }

  private dispatch({ inputId, message }: MidiEvent): void {
    // Pads du looper : prioritaires, quel que soit l'écran ou la route. Le
    // Note Off d'une note jouée avant son association passe quand même.
    const heldBefore =
      message.type === 'noteOff' && this.held.has(`${inputId}\u0000${message.note}`);
    if (this.pads.handleMidi(message) && !heldBefore) {
      return;
    }
    const source = `midi:${inputId}`;
    let targets = routeTargets(this.routeOf(inputId), this.workspace.screen());
    if (message.type === 'noteOn' || message.type === 'noteOff') {
      const key = `${inputId}\u0000${message.note}`;
      if (message.type === 'noteOn') {
        this.held.set(key, targets);
      } else {
        // Le Note Off suit la note, même si l'écran a changé entre-temps.
        targets = this.held.get(key) ?? targets;
        this.held.delete(key);
      }
    }
    for (const target of targets) {
      this.performers[target].handleMidi(message, source);
    }
  }

  private load(): Record<string, MidiRoute> {
    try {
      return parseRoutes(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
    } catch {
      return {};
    }
  }
}
