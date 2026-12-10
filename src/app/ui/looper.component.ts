import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LOOPER_PADS } from '../core/looper/looper-pads';
import { LooperPadsService } from '../core/looper/looper-pads.service';
import { LooperService } from '../core/looper/looper.service';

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
  protected readonly padDefs = LOOPER_PADS;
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
      return 'Terminer la boucle et la jouer';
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
    return this.looper.state() === 'empty' ? '—' : `${seconds.toFixed(1)} s`;
  });

  /** Fermeture du menu : un apprentissage en cours est abandonné. */
  protected onToggle(event: Event): void {
    if (!(event.target as HTMLDetailsElement).open) {
      this.pads.cancelLearn();
    }
  }

  protected setLevel(event: Event): void {
    this.looper.setLevel(Number((event.target as HTMLInputElement).value));
  }

  protected setFeedback(event: Event): void {
    this.looper.setFeedback(Number((event.target as HTMLInputElement).value));
  }
}
