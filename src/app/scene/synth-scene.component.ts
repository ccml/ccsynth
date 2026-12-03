import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MidiInputService } from '../core/midi/midi-input.service';
import { MidiMappingService } from '../core/midi/midi-mapping.service';
import { ccForParam } from '../core/midi/midi-mapping';
import { PerformanceService } from '../core/input/performance.service';
import { SynthEngine } from '../core/synth/synth-engine.service';
import { SynthPatchStore } from '../core/synth/synth-patch.store';
import { PARAM_INDEX, formatParamValue, sectionTitle } from '../core/synth/synth-params';
import { SynthStage } from './synth-stage';

const POINTER_VELOCITY = 0.8;

/** Hôte Angular de la scène Babylon.js (chargé en différé via @defer). */
@Component({
  selector: 'app-synth-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas class="scene" aria-label="Synthétiseur 3D" touch-action="none"></canvas>`,
  styles: `
    :host { display: block; width: 100%; height: 100%; }
    .scene { display: block; width: 100%; height: 100%; outline: none; touch-action: none; }
  `,
})
export class SynthSceneComponent {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly store = inject(SynthPatchStore);
  private readonly performance = inject(PerformanceService);
  private readonly engine = inject(SynthEngine);
  private readonly midi = inject(MidiInputService);
  private readonly mapping = inject(MidiMappingService);
  private readonly stage = signal<SynthStage | undefined>(undefined);

  constructor() {
    afterNextRender(() => {
      this.stage.set(
        new SynthStage(this.canvas().nativeElement, {
          onParamChange: (key, normalized) => this.store.setNormalized(key, normalized),
          onParamReset: (key) => this.store.resetParam(key),
          onLearnSelect: (key) => this.mapping.selectTarget(key),
          onNoteOn: (note) => this.performance.noteOn(note, POINTER_VELOCITY, 'pointer'),
          onNoteOff: (note) => this.performance.noteOff(note, 'pointer'),
          onInteraction: () => void this.engine.start(),
        }),
      );
    });

    effect(() => this.stage()?.setPatch(this.store.patch()));
    effect(() => this.stage()?.setActiveNotes(this.performance.activeNotes()));
    effect(() =>
      this.stage()?.setLearnState({
        active: this.mapping.learning(),
        target: this.mapping.learnTarget(),
        mapped: this.mapping.mappedParams(),
      }),
    );
    effect(() => {
      const stage = this.stage();
      if (!stage) {
        return;
      }
      if (this.mapping.learning()) {
        const target = this.mapping.learnTarget();
        if (!target) {
          stage.setDisplay('MIDI LEARN', 'CHOISIR');
          return;
        }
        const desc = PARAM_INDEX[target];
        const cc = ccForParam(this.mapping.mapping(), target);
        stage.setDisplay(`${sectionTitle(desc.section)} ${desc.label}`, cc === undefined ? 'TOURNER KNOB' : `CC ${cc}`);
        return;
      }
      const key = this.store.lastTouched();
      if (!key) {
        const preset = this.store.preset();
        if (preset) {
          stage.setDisplay('PRESET', preset.name.toUpperCase());
        }
        return;
      }
      const desc = PARAM_INDEX[key];
      const value = this.store.patch()[key];
      stage.setDisplay(`${sectionTitle(desc.section)} ${desc.label}`, formatParamValue(desc, value));
    });
    effect(() => {
      const stage = this.stage();
      if (this.midi.activity() > 0) {
        untracked(() => stage?.pulseMidi());
      }
    });

    inject(DestroyRef).onDestroy(() => this.stage()?.dispose());
  }
}
