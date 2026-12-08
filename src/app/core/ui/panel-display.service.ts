import { Injectable, computed, inject } from '@angular/core';
import { MidiMappingService } from '../midi/midi-mapping.service';
import { ccForParam } from '../midi/midi-mapping';
import { SynthPatchStore } from '../synth/synth-patch.store';
import { PARAM_INDEX, formatParamValue, sectionTitle } from '../synth/synth-params';

export interface DisplayText {
  readonly title: string;
  readonly value: string;
}

/** Texte de l'afficheur LCD du synthé analogique. */
@Injectable({ providedIn: 'root' })
export class PanelDisplayService {
  private readonly store = inject(SynthPatchStore);
  private readonly mapping = inject(MidiMappingService);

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
}
