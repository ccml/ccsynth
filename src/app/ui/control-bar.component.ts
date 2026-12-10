import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ComputerKeyboardService } from '../core/input/computer-keyboard.service';
import { PerformanceService } from '../core/input/performance.service';
import { MidiInputService } from '../core/midi/midi-input.service';
import { MidiMappingService } from '../core/midi/midi-mapping.service';
import { MIDI_ROUTES, isMidiRoute } from '../core/midi/midi-routing';
import { MidiRoutingService } from '../core/midi/midi-routing.service';
import { MODULE_DEFS, MODULE_KINDS, isModuleKind } from '../core/modular/modular-defs';
import { ModularPatchStore } from '../core/modular/modular-patch.store';
import { MODULAR_PRESETS } from '../core/modular/modular-presets';
import { ModularPerformanceService } from '../core/modular/modular-performance.service';
import { SynthId, WorkspaceService } from '../core/workspace/workspace.service';
import { SynthPatchStore } from '../core/synth/synth-patch.store';
import { PRESETS } from '../core/synth/synth-presets';
import { LooperComponent } from './looper.component';
import { version } from '../../../package.json';

const COLLAPSED_KEY = 'ccsynth.toolbar.collapsed';

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

@Component({
  selector: 'app-control-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './control-bar.component.html',
  styleUrl: './control-bar.component.scss',
  imports: [LooperComponent],
  host: { '(window:keydown.escape)': 'mapping.setLearning(false)' },
})
export class ControlBarComponent {
  protected readonly midi = inject(MidiInputService);
  protected readonly keyboard = inject(ComputerKeyboardService);
  protected readonly mapping = inject(MidiMappingService);
  private readonly performance = inject(PerformanceService);
  protected readonly store = inject(SynthPatchStore);
  protected readonly presets = PRESETS;
  protected readonly workspace = inject(WorkspaceService);
  protected readonly routing = inject(MidiRoutingService);
  protected readonly modular = inject(ModularPatchStore);
  private readonly modularPerformance = inject(ModularPerformanceService);
  protected readonly routes = MIDI_ROUTES;
  /** Version du projet (package.json). */
  protected readonly version = version;
  protected readonly modularPresets = MODULAR_PRESETS;
  protected readonly moduleDefs = MODULE_KINDS.map((kind) => MODULE_DEFS[kind]);
  /** Barre repliée : seuls le choix du synthé et Panic restent visibles (mémorisé). */
  protected readonly collapsed = signal(loadCollapsed());

  protected toggleCollapsed(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      /* stockage indisponible */
    }
  }

  protected readonly statusLabel = computed(() => {
    switch (this.midi.status()) {
      case 'unsupported':
        return 'Web MIDI non supporté par ce navigateur';
      case 'denied':
        return 'Accès MIDI refusé';
      case 'pending':
        return 'Demande d’accès MIDI…';
      case 'idle':
        return 'MIDI inactif';
      case 'ready': {
        const count = this.midi.inputs().filter((i) => i.connected).length;
        return count === 0
          ? 'Aucun clavier détecté'
          : `${count} entrée${count > 1 ? 's' : ''} MIDI`;
      }
    }
  });

  protected readonly octaveRange = computed(() => {
    const octave = this.keyboard.octave();
    return `${NOTE_NAMES[0]}${octave} – ${NOTE_NAMES[0]}${octave + 2}`;
  });

  protected connectMidi(): void {
    void this.midi.connect();
  }

  protected show(screen: SynthId): void {
    this.mapping.setLearning(false);
    this.workspace.show(screen);
  }

  protected setRoute(inputId: string, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (isMidiRoute(value)) {
      this.routing.setRoute(inputId, value);
    }
  }

  protected addModule(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (isModuleKind(select.value)) {
      this.modular.addModule(select.value);
    }
    select.value = '';
    select.blur();
  }

  protected loadModularPreset(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.modularPerformance.panic();
    this.modular.loadPreset(select.value);
    select.value = '';
    // Rend le focus à la page : les touches du clavier PC rejouent des notes.
    select.blur();
  }

  protected panic(): void {
    this.performance.panic();
    this.modularPerformance.panic();
  }

  protected selectPreset(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.loadPreset(select.value);
    // Rend le focus à la page : les touches du clavier PC rejouent des notes.
    select.blur();
  }

  protected resetPatch(): void {
    this.store.resetAll();
  }
}
