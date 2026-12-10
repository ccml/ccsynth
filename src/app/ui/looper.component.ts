import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AudioInputService } from '../core/audio/audio-input.service';
import { LOOPER_PADS } from '../core/looper/looper-pads';
import { LooperPadsService } from '../core/looper/looper-pads.service';
import { BEATS_PER_BAR, LOOP_GRIDS, MAX_BPM, MIN_BPM, isLoopGrid } from '../core/looper/looper-tempo';
import { LooperService } from '../core/looper/looper.service';
import { ModularPatchStore } from '../core/modular/modular-patch.store';

/**
 * Barre du looper global : REC lance / termine un enregistrement, + COUCHE
 * prépare une nouvelle couche que le REC suivant enregistre par-dessus,
 * ▶ / ■ joue ou arrête la boucle.
 */
@Component({
  selector: 'app-looper',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './looper.component.html',
  styleUrl: './looper.component.scss',
  host: { '(window:keydown.escape)': 'pads.cancelLearn()' },
})
export class LooperComponent {
  protected readonly looper = inject(LooperService);
  protected readonly pads = inject(LooperPadsService);
  protected readonly input = inject(AudioInputService);
  /** Libellé de l'état de l'entrée audio. */
  protected readonly inputStatus = computed(() => {
    switch (this.input.status()) {
      case 'on':
        return 'Active';
      case 'pending':
        return 'Demande d’accès…';
      case 'denied':
        return 'Micro refusé : vérifier l’autorisation Micro de Chrome dans les réglages Android, puis celle du site (cadenas)';
      case 'blocked':
        return 'Micro interdit par le serveur (en-tête Permissions-Policy)';
      case 'unsupported':
        return 'Non disponible (HTTPS requis)';
      case 'error':
        return 'Périphérique indisponible';
      case 'off':
        return 'Coupée';
    }
  });
  /** Gain d'entrée en dB, pour l'affichage. */
  protected readonly gainDb = computed(() => {
    const gain = this.input.settings().gain;
    return gain <= 0 ? '−∞' : `${(20 * Math.log10(gain)).toFixed(1)} dB`;
  });
  protected readonly padDefs = LOOPER_PADS;
  protected readonly grids = LOOP_GRIDS;
  protected readonly beatChoices = BEATS_PER_BAR;
  protected readonly minBpm = MIN_BPM;
  protected readonly maxBpm = MAX_BPM;
  private readonly modular = inject(ModularPatchStore);
  /** Tempo du premier séquenceur du rack modulaire, s'il y en a un. */
  protected readonly seqTempo = computed(() => {
    const seq = this.modular.patch().modules.find((m) => m.kind === 'seq');
    return seq ? Math.round(seq.params['tempo']) : null;
  });
  protected readonly recording = computed(() => {
    const state = this.looper.state();
    return state === 'recording' || state === 'overdubbing';
  });
  protected readonly playing = computed(() => {
    const state = this.looper.state();
    return state === 'playing' || state === 'overdubbing';
  });
  protected readonly canArm = computed(() => {
    const state = this.looper.state();
    return state === 'playing' || state === 'stopped';
  });
  protected readonly recTitle = computed(() => {
    const state = this.looper.state();
    if (state === 'recording') {
      return this.looper.finishing()
        ? 'Fin de la prise à la fin de la mesure…'
        : 'Terminer la boucle et la jouer';
    }
    if (state === 'overdubbing') {
      return 'Terminer la couche';
    }
    if (state === 'empty') {
      return 'Enregistrer une boucle';
    }
    return this.looper.armed()
      ? 'Enregistrer la nouvelle couche'
      : 'Effacer la boucle et en enregistrer une nouvelle';
  });
  protected readonly time = computed(() => {
    const seconds = this.looper.seconds();
    if (this.looper.state() === 'empty') {
      return '—';
    }
    return this.looper.barsLabel() ?? `${seconds.toFixed(1)} s`;
  });

  /** Fermeture du menu : un apprentissage en cours est abandonné. */
  protected onToggle(event: Event): void {
    if (!(event.target as HTMLDetailsElement).open) {
      this.pads.cancelLearn();
    }
  }

  protected setBpm(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.looper.setBpm(Number(input.value));
    input.value = String(this.looper.bpm());
  }

  protected nudgeBpm(delta: number): void {
    this.looper.setBpm(this.looper.bpm() + delta);
  }

  protected setGrid(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (isLoopGrid(value)) {
      this.looper.setGrid(value);
    }
  }

  protected setBeatsPerBar(event: Event): void {
    this.looper.setBeatsPerBar(Number((event.target as HTMLSelectElement).value));
  }

  protected selectDevice(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    void this.input.selectDevice(value || null);
  }

  protected setInputGain(event: Event): void {
    this.input.setGain(Number((event.target as HTMLInputElement).value));
  }

  protected setMonitor(event: Event): void {
    this.input.setMonitor((event.target as HTMLInputElement).checked);
  }

  protected setOffset(event: Event): void {
    this.input.setOffset(Number((event.target as HTMLInputElement).value));
  }

  protected setLevel(event: Event): void {
    this.looper.setLevel(Number((event.target as HTMLInputElement).value));
  }

  protected setFeedback(event: Event): void {
    this.looper.setFeedback(Number((event.target as HTMLInputElement).value));
  }
}
