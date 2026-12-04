import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ComputerKeyboardService } from '../core/input/computer-keyboard.service';
import { PerformanceService } from '../core/input/performance.service';
import { ALL_MIDI_INPUTS, MidiInputService } from '../core/midi/midi-input.service';
import { MidiMappingService } from '../core/midi/midi-mapping.service';
import { SynthPatchStore } from '../core/synth/synth-patch.store';
import { PRESETS } from '../core/synth/synth-presets';
import { PanelDisplayService } from '../core/ui/panel-display.service';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

@Component({
  selector: 'app-control-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './control-bar.component.html',
  styleUrl: './control-bar.component.scss',
  host: { '(window:keydown.escape)': 'mapping.setLearning(false)' },
})
export class ControlBarComponent {
  protected readonly midi = inject(MidiInputService);
  protected readonly keyboard = inject(ComputerKeyboardService);
  protected readonly mapping = inject(MidiMappingService);
  private readonly performance = inject(PerformanceService);
  protected readonly store = inject(SynthPatchStore);
  protected readonly panel = inject(PanelDisplayService);
  protected readonly presets = PRESETS;
  protected readonly allInputs = ALL_MIDI_INPUTS;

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
        return count === 0 ? 'Aucun clavier détecté' : `${count} entrée${count > 1 ? 's' : ''} MIDI`;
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

  protected selectInput(event: Event): void {
    this.midi.selectInput((event.target as HTMLSelectElement).value);
  }

  protected panic(): void {
    this.performance.panic();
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
