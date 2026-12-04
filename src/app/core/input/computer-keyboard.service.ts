import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';
import { ModularPerformanceService } from '../modular/modular-performance.service';
import { SynthId, WorkspaceService } from '../workspace/workspace.service';
import { NotePerformer } from './note-performer';
import { PerformanceService } from './performance.service';

/**
 * Disposition "tracker" basée sur event.code (position physique) :
 * fonctionne à l'identique en AZERTY et en QWERTY.
 * Rangée du bas = octave courante, rangée du haut = octave suivante.
 */
const KEY_OFFSETS: Readonly<Record<string, number>> = {
  KeyZ: 0,
  KeyS: 1,
  KeyX: 2,
  KeyD: 3,
  KeyC: 4,
  KeyV: 5,
  KeyG: 6,
  KeyB: 7,
  KeyH: 8,
  KeyN: 9,
  KeyJ: 10,
  KeyM: 11,
  Comma: 12,
  KeyQ: 12,
  Digit2: 13,
  KeyW: 14,
  Digit3: 15,
  KeyE: 16,
  KeyR: 17,
  Digit5: 18,
  KeyT: 19,
  Digit6: 20,
  KeyY: 21,
  Digit7: 22,
  KeyU: 23,
  KeyI: 24,
};

const MIN_OCTAVE = 0;
const MAX_OCTAVE = 8;
const VELOCITY = 0.8;

@Injectable({ providedIn: 'root' })
export class ComputerKeyboardService {
  private readonly workspace = inject(WorkspaceService);
  private readonly performers: Readonly<Record<SynthId, NotePerformer>> = {
    analog: inject(PerformanceService),
    modular: inject(ModularPerformanceService),
  };
  /** Touche -> note jouée et synthé qui la joue (celui de l'écran affiché). */
  private readonly pressed = new Map<string, { note: number; target: NotePerformer }>();
  private readonly _octave = signal(3);
  /** Octave de la rangée du bas (3 => la touche Z/W joue C3 = MIDI 48). */
  readonly octave = this._octave.asReadonly();

  constructor() {
    const doc = inject(DOCUMENT);
    const win = doc.defaultView;
    if (!win) {
      return;
    }
    const down = (e: KeyboardEvent) => this.onKeyDown(e);
    const up = (e: KeyboardEvent) => this.onKeyUp(e);
    const blur = () => this.releaseAll();
    win.addEventListener('keydown', down);
    win.addEventListener('keyup', up);
    win.addEventListener('blur', blur);
    inject(DestroyRef).onDestroy(() => {
      win.removeEventListener('keydown', down);
      win.removeEventListener('keyup', up);
      win.removeEventListener('blur', blur);
    });
  }

  shiftOctave(delta: number): void {
    this.releaseAll();
    this._octave.update((o) => Math.min(MAX_OCTAVE, Math.max(MIN_OCTAVE, o + delta)));
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.isEditable(e.target) || e.metaKey || e.ctrlKey || e.altKey) {
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
      if (!e.repeat) {
        this.shiftOctave(e.code === 'ArrowLeft' ? -1 : 1);
      }
      return;
    }
    const offset = KEY_OFFSETS[e.code];
    if (offset === undefined) {
      return;
    }
    e.preventDefault();
    if (e.repeat || this.pressed.has(e.code)) {
      return;
    }
    const note = (this._octave() + 1) * 12 + offset;
    const target = this.performers[this.workspace.screen()];
    this.pressed.set(e.code, { note, target });
    target.noteOn(note, VELOCITY, 'computer');
  }

  private onKeyUp(e: KeyboardEvent): void {
    const held = this.pressed.get(e.code);
    if (held) {
      this.pressed.delete(e.code);
      held.target.noteOff(held.note, 'computer');
    }
  }

  private releaseAll(): void {
    for (const { note, target } of this.pressed.values()) {
      target.noteOff(note, 'computer');
    }
    this.pressed.clear();
  }

  private isEditable(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))
    );
  }
}
