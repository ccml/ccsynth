import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ComputerKeyboardService } from './core/input/computer-keyboard.service';
import { MidiInputService } from './core/midi/midi-input.service';
import { SynthEngine } from './core/synth/synth-engine.service';
import { SynthSceneComponent } from './scene/synth-scene.component';
import { ControlBarComponent } from './ui/control-bar.component';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SynthSceneComponent, ControlBarComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly engine = inject(SynthEngine);
  private readonly midi = inject(MidiInputService);

  constructor() {
    // Instancie l'écoute du clavier d'ordinateur dès le démarrage.
    inject(ComputerKeyboardService);
  }

  protected async powerOn(): Promise<void> {
    await Promise.all([this.engine.start(), this.midi.connect()]);
  }
}
