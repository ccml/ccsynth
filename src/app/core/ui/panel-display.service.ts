import { Injectable, computed, inject, signal } from '@angular/core';
import { MidiMappingService } from '../midi/midi-mapping.service';
import { ccForParam } from '../midi/midi-mapping';
import { SynthPatchStore } from '../synth/synth-patch.store';
import { PARAM_INDEX, formatParamValue, sectionTitle } from '../synth/synth-params';

export interface DisplayText {
  readonly title: string;
  readonly value: string;
}

export type ViewMode = '2d' | '3d';

const VIEW_STORAGE_KEY = 'ccsynth.view';

/** Le navigateur sait-il créer un contexte WebGL ? */
export function supportsWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/**
 * État partagé par les deux rendus (2D et 3D) : texte de l'afficheur LCD et
 * mode de vue courant (persisté, 2D forcé sans WebGL).
 */
@Injectable({ providedIn: 'root' })
export class PanelDisplayService {
  private readonly store = inject(SynthPatchStore);
  private readonly mapping = inject(MidiMappingService);

  readonly webGl = supportsWebGl();
  private readonly _view = signal<ViewMode>(this.loadView());
  readonly view = this._view.asReadonly();

  /** Texte de l'afficheur : MIDI learn, dernier paramètre touché ou preset. */
  readonly display = computed<DisplayText>(() => {
    if (this.mapping.learning()) {
      const target = this.mapping.learnTarget();
      if (!target) {
        return { title: 'MIDI LEARN', value: 'CHOISIR' };
      }
      const desc = PARAM_INDEX[target];
      const cc = ccForParam(this.mapping.mapping(), target);
      return {
        title: `${sectionTitle(desc.section)} ${desc.label}`,
        value: cc === undefined ? 'TOURNER KNOB' : `CC ${cc}`,
      };
    }
    const key = this.store.lastTouched();
    if (key) {
      const desc = PARAM_INDEX[key];
      return {
        title: `${sectionTitle(desc.section)} ${desc.label}`,
        value: formatParamValue(desc, this.store.patch()[key]),
      };
    }
    const preset = this.store.preset();
    return preset
      ? { title: 'PRESET', value: preset.name.toUpperCase() }
      : { title: 'CCSYNTH', value: 'READY' };
  });

  setView(view: ViewMode): void {
    const next = this.webGl ? view : '2d';
    this._view.set(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      /* stockage indisponible */
    }
  }

  toggleView(): void {
    this.setView(this._view() === '3d' ? '2d' : '3d');
  }

  private loadView(): ViewMode {
    if (!this.webGl) {
      return '2d';
    }
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY) === '2d' ? '2d' : '3d';
    } catch {
      return '3d';
    }
  }
}
