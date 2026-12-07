import { Injectable, computed, signal } from '@angular/core';
import { ModuleKind } from './modular-defs';
import {
  EMPTY_PATCH,
  ModularPatch,
  PortRef,
  addModule,
  computeChannels,
  connect,
  createDefaultPatch,
  disconnect,
  moveModule,
  parsePatch,
  removeModule,
  resizeModule,
  setParam,
} from './modular-patch';
import { MODULAR_PRESET_INDEX } from './modular-presets';

const STORAGE_KEY = 'ccsynth.modular-patch';
const SAVE_DELAY_MS = 300;

/** Patch courant du synthé modulaire (signals, sauvegarde automatique). */
@Injectable({ providedIn: 'root' })
export class ModularPatchStore {
  private readonly _patch = signal<ModularPatch>(this.load());
  private saveTimer?: ReturnType<typeof setTimeout>;

  readonly patch = this._patch.asReadonly();
  readonly channels = computed(() => computeChannels(this._patch()));

  addModule(kind: ModuleKind): string {
    const { patch, id } = addModule(this._patch(), kind);
    this.update(patch);
    return id;
  }

  removeModule(id: string): void {
    this.update(removeModule(this._patch(), id));
  }

  /** Retourne false si la place est prise. */
  moveModule(id: string, x: number, row: number): boolean {
    const before = this._patch();
    const after = moveModule(before, id, x, row);
    this.update(after);
    return after !== before;
  }

  /** Largeur d'un module redimensionnable (undefined = par défaut). */
  resizeModule(id: string, width: number | undefined): void {
    this.update(resizeModule(this._patch(), id, width));
  }

  setParam(id: string, param: string, value: number): void {
    this.update(setParam(this._patch(), id, param, value));
  }

  connect(from: PortRef, to: PortRef): void {
    this.update(connect(this._patch(), from, to));
  }

  disconnect(cableId: string): void {
    this.update(disconnect(this._patch(), cableId));
  }

  loadDefault(): void {
    this.update(createDefaultPatch());
  }

  loadPreset(id: string): void {
    const preset = MODULAR_PRESET_INDEX[id];
    if (preset) {
      this.update(preset.patch);
    }
  }

  clear(): void {
    this.update(EMPTY_PATCH);
  }

  private update(patch: ModularPatch): void {
    if (patch === this._patch()) {
      return;
    }
    this._patch.set(patch);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this._patch()));
      } catch {
        /* stockage indisponible */
      }
    }, SAVE_DELAY_MS);
  }

  private load(): ModularPatch {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return (stored && parsePatch(JSON.parse(stored))) || createDefaultPatch();
    } catch {
      return createDefaultPatch();
    }
  }
}
