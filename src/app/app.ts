import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AudioInputService } from './core/audio/audio-input.service';
import { AudioContextService } from './core/audio/audio-context.service';
import { AppUpdateService } from './core/pwa/app-update.service';
import { ComputerKeyboardService } from './core/input/computer-keyboard.service';
import { LooperService } from './core/looper/looper.service';
import { MidiInputService } from './core/midi/midi-input.service';
import { MidiRoutingService } from './core/midi/midi-routing.service';
import { ModularEngine } from './core/modular/modular-engine.service';
import { SynthEngine } from './core/synth/synth-engine.service';
import { WorkspaceService } from './core/workspace/workspace.service';
import { SynthPanel2dComponent } from './flat/synth-panel-2d.component';
import { ModularScreenComponent } from './modular/modular-screen.component';
import { ControlBarComponent } from './ui/control-bar.component';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SynthPanel2dComponent, ModularScreenComponent, ControlBarComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly audio = inject(AudioContextService);
  protected readonly workspace = inject(WorkspaceService);
  /** Vérifie dès le lancement si une nouvelle version est disponible. */
  protected readonly update = inject(AppUpdateService);
  private readonly engine = inject(SynthEngine);
  private readonly modular = inject(ModularEngine);
  private readonly midi = inject(MidiInputService);
  private readonly looper = inject(LooperService);
  private readonly audioInput = inject(AudioInputService);

  constructor() {
    // Écoute du clavier d'ordinateur et aiguillage MIDI dès le démarrage.
    inject(ComputerKeyboardService);
    inject(MidiRoutingService);
  }

  protected async powerOn(): Promise<void> {
    await Promise.all([this.engine.start(), this.midi.connect()]);
    await Promise.all([this.modular.start(), this.looper.start()]);
    // Entrée audio : réactivée si elle l'était (l'accès micro est déjà accordé).
    void this.audioInput.restore();
  }
}
