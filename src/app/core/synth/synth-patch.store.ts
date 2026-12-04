import { Injectable, computed, signal } from '@angular/core';
import {
  PARAM_INDEX,
  ParamKey,
  SynthPatch,
  clampParam,
  createDefaultPatch,
  PARAMS,
  fromNormalized,
} from './synth-params';
import { PRESET_INDEX, SynthPreset } from './synth-presets';

/** Source de vérité du patch courant (signals). */
@Injectable({ providedIn: 'root' })
export class SynthPatchStore {
  private readonly _patch = signal<SynthPatch>(createDefaultPatch());
  private readonly _lastTouched = signal<ParamKey | null>(null);
  private readonly _presetId = signal<string | null>(null);

  readonly patch = this._patch.asReadonly();
  /** Dernier paramètre modifié, pour l'afficheur. */
  readonly lastTouched = this._lastTouched.asReadonly();
  /** Dernier preset chargé (null après « Init patch »). */
  readonly preset = computed<SynthPreset | null>(() => {
    const id = this._presetId();
    return id ? (PRESET_INDEX[id] ?? null) : null;
  });
  /** Le patch courant s'écarte du preset chargé. */
  readonly modified = computed(() => {
    const preset = this.preset();
    const patch = this._patch();
    return preset ? PARAMS.some((p) => Math.abs(patch[p.key] - preset.patch[p.key]) > 1e-6) : false;
  });

  set(key: ParamKey, value: number): void {
    const next = clampParam(PARAM_INDEX[key], value);
    this._patch.update((p) => (p[key] === next ? p : { ...p, [key]: next }));
    this._lastTouched.set(key);
  }

  setNormalized(key: ParamKey, normalized: number): void {
    this.set(key, fromNormalized(PARAM_INDEX[key], normalized));
  }

  resetParam(key: ParamKey): void {
    this.set(key, PARAM_INDEX[key].defaultValue);
  }

  resetAll(): void {
    this._patch.set(createDefaultPatch());
    this._lastTouched.set(null);
    this._presetId.set(null);
  }

  loadPreset(id: string): void {
    const preset = PRESET_INDEX[id];
    if (!preset) {
      return;
    }
    const patch = { ...preset.patch };
    for (const desc of PARAMS) {
      patch[desc.key] = clampParam(desc, patch[desc.key]);
    }
    this._patch.set(patch);
    this._lastTouched.set(null);
    this._presetId.set(id);
  }
}
