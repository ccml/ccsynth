import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { PerformanceService } from '../core/input/performance.service';
import { MidiInputService } from '../core/midi/midi-input.service';
import { MidiMappingService } from '../core/midi/midi-mapping.service';
import { SynthEngine } from '../core/synth/synth-engine.service';
import { SynthPatchStore } from '../core/synth/synth-patch.store';
import {
  ParamKey,
  SECTIONS,
  SectionId,
  paramsOfSection,
  toNormalized,
} from '../core/synth/synth-params';
import { PanelDisplayService } from '../core/ui/panel-display.service';
import { Keyboard2dComponent } from './keyboard-2d.component';
import { Knob2dComponent, Knob2dLearnState } from './knob-2d.component';

const POINTER_VELOCITY = 0.8;
const LED_PULSE_MS = 180;

const ACCENTS: Readonly<Record<SectionId, string>> = {
  vco1: '#ff8a3d',
  vco2: '#ff8a3d',
  vco3: '#ff8a3d',
  vcf: '#f5c542',
  fenv: '#4fd1c5',
  aenv: '#4fd1c5',
  lfo: '#b78cff',
  out: '#e8e8ec',
};

/**
 * Version 2D du synthétiseur (SVG + HTML, sans WebGL) : même panneau, mêmes
 * gestes et mêmes services que la scène 3D, en vue de face.
 */
@Component({
  selector: 'app-synth-panel-2d',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Knob2dComponent, Keyboard2dComponent],
  templateUrl: './synth-panel-2d.component.html',
  styleUrl: './synth-panel-2d.component.scss',
})
export class SynthPanel2dComponent {
  private readonly store = inject(SynthPatchStore);
  private readonly performance = inject(PerformanceService);
  private readonly engine = inject(SynthEngine);
  private readonly mapping = inject(MidiMappingService);
  protected readonly display = inject(PanelDisplayService).display;
  protected readonly activeNotes = this.performance.activeNotes;

  protected readonly sections = SECTIONS.map((section) => ({
    ...section,
    accent: ACCENTS[section.id],
    params: paramsOfSection(section.id),
  }));

  protected readonly normalized = computed(() => {
    const patch = this.store.patch();
    const result = {} as Record<ParamKey, number>;
    for (const section of this.sections) {
      for (const desc of section.params) {
        result[desc.key] = toNormalized(desc, patch[desc.key]);
      }
    }
    return result;
  });

  protected readonly learnStates = computed(() => {
    const learning = this.mapping.learning();
    const target = this.mapping.learnTarget();
    const mapped = this.mapping.mappedParams();
    return (key: ParamKey): Knob2dLearnState =>
      !learning ? 'off' : key === target ? 'target' : mapped.has(key) ? 'mapped' : 'free';
  });

  protected readonly ledOn = signal(false);

  constructor() {
    const midi = inject(MidiInputService);
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      if (midi.activity() > 0) {
        untracked(() => {
          this.ledOn.set(true);
          clearTimeout(timer);
          timer = setTimeout(() => this.ledOn.set(false), LED_PULSE_MS);
        });
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }

  protected setParam(key: ParamKey, normalized: number): void {
    void this.engine.start();
    this.store.setNormalized(key, normalized);
  }

  protected resetParam(key: ParamKey): void {
    this.store.resetParam(key);
  }

  protected learnSelect(key: ParamKey): void {
    this.mapping.selectTarget(key);
  }

  protected noteOn(note: number): void {
    void this.engine.start();
    this.performance.noteOn(note, POINTER_VELOCITY, 'pointer');
  }

  protected noteOff(note: number): void {
    this.performance.noteOff(note, 'pointer');
  }
}
