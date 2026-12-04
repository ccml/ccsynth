import { Injectable, computed, signal } from '@angular/core';
import { ParamKey } from '../synth/synth-params';
import {
  CcMapping,
  DEFAULT_CC_MAPPING,
  assignCc,
  isLearnableCc,
  parseCcMapping,
  unassignParam,
} from './midi-mapping';

const STORAGE_KEY = 'ccsynth.midi-mapping';

/**
 * Associations knobs du clavier MIDI -> potentiomètres du synthé, avec mode
 * « MIDI learn » : choisir un potentiomètre puis tourner un knob du clavier.
 * Persistées dans localStorage.
 */
@Injectable({ providedIn: 'root' })
export class MidiMappingService {
  private readonly _mapping = signal<CcMapping>(this.load());
  private readonly _learning = signal(false);
  private readonly _learnTarget = signal<ParamKey | null>(null);

  readonly mapping = this._mapping.asReadonly();
  readonly learning = this._learning.asReadonly();
  /** Potentiomètre en attente d'un knob MIDI. */
  readonly learnTarget = this._learnTarget.asReadonly();
  readonly mappedParams = computed(() => new Set(Object.values(this._mapping())));

  paramFor(controller: number): ParamKey | undefined {
    return this._mapping()[controller];
  }

  setLearning(on: boolean): void {
    this._learning.set(on);
    this._learnTarget.set(null);
  }

  toggleLearning(): void {
    this.setLearning(!this._learning());
  }

  selectTarget(key: ParamKey): void {
    if (this._learning()) {
      this._learnTarget.set(key);
    }
  }

  /** Reçoit un CC en mode learn. Retourne true si le message a été consommé. */
  learn(controller: number): boolean {
    const target = this._learnTarget();
    if (!this._learning() || !target || !isLearnableCc(controller)) {
      return false;
    }
    if (this._mapping()[controller] !== target) {
      this.update(assignCc(this._mapping(), controller, target));
    }
    return true;
  }

  clearTarget(): void {
    const target = this._learnTarget();
    if (target) {
      this.update(unassignParam(this._mapping(), target));
    }
  }

  clearAll(): void {
    this.update({});
  }

  restoreDefaults(): void {
    this.update(DEFAULT_CC_MAPPING);
  }

  private update(mapping: CcMapping): void {
    this._mapping.set(mapping);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mapping));
    } catch {
      /* stockage indisponible (navigation privée…) */
    }
  }

  private load(): CcMapping {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return (stored && parseCcMapping(JSON.parse(stored))) || DEFAULT_CC_MAPPING;
    } catch {
      return DEFAULT_CC_MAPPING;
    }
  }
}
