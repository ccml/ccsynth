import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AudioContextService } from './core/audio/audio-context.service';
import { AppUpdateService } from './core/pwa/app-update.service';
import { ComputerKeyboardService } from './core/input/computer-keyboard.service';
import { MidiInputService } from './core/midi/midi-input.service';
import { MidiRoutingService } from './core/midi/midi-routing.service';
import { ModularEngine } from './core/modular/modular-engine.service';
import { SynthEngine } from './core/synth/synth-engine.service';
import { PanelDisplayService } from './core/ui/panel-display.service';
import { WorkspaceService } from './core/workspace/workspace.service';
import { SynthPanel2dComponent } from './flat/synth-panel-2d.component';
import { ModularScreenComponent } from './modular/modular-screen.component';
import { SynthSceneComponent } from './scene/synth-scene.component';
import { ControlBarComponent } from './ui/control-bar.component';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SynthSceneComponent,
    SynthPanel2dComponent,
    ModularScreenComponent,
    ControlBarComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly audio = inject(AudioContextService);
  protected readonly view = inject(PanelDisplayService);
  protected readonly workspace = inject(WorkspaceService);
  /** Vérifie dès le lancement si une nouvelle version est disponible. */
  protected readonly update = inject(AppUpdateService);
  private readonly engine = inject(SynthEngine);
  private readonly modular = inject(ModularEngine);
  private readonly midi = inject(MidiInputService);

  /** Mise en page en flux (2D et modulaire) plutôt que plein écran (3D). */
  protected readonly flat = computed(
    () => this.workspace.screen() === 'modular' || this.view.view() === '2d',
  );

  constructor() {
    // Écoute du clavier d'ordinateur et aiguillage MIDI dès le démarrage.
    inject(ComputerKeyboardService);
    inject(MidiRoutingService);
  }

  protected async powerOn(): Promise<void> {
    await Promise.all([this.engine.start(), this.midi.connect()]);
    await this.modular.start();
  }
}
