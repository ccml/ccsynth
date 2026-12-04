import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FIRST_NOTE, LAST_NOTE, isBlackKey } from '../core/synth/keyboard-range';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

interface KeyLayout {
  readonly note: number;
  readonly black: boolean;
  /** Position et largeur en % de la largeur du clavier. */
  readonly left: number;
  readonly width: number;
  readonly name: string;
  /** Repère « C » sur les touches blanches. */
  readonly marker?: string;
}

function buildLayout(): KeyLayout[] {
  let whiteCount = 0;
  for (let n = FIRST_NOTE; n <= LAST_NOTE; n++) {
    if (!isBlackKey(n)) whiteCount++;
  }
  const whiteWidth = 100 / whiteCount;
  const keys: KeyLayout[] = [];
  let whiteIndex = 0;
  for (let note = FIRST_NOTE; note <= LAST_NOTE; note++) {
    const black = isBlackKey(note);
    const name = `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
    if (black) {
      const width = whiteWidth * 0.58;
      keys.push({ note, black, left: whiteIndex * whiteWidth - width / 2, width, name });
    } else {
      keys.push({
        note,
        black,
        left: whiteIndex * whiteWidth,
        width: whiteWidth,
        name,
        marker: note % 12 === 0 ? name : undefined,
      });
      whiteIndex++;
    }
  }
  // Les touches noires sont dessinées au-dessus des blanches.
  return [...keys.filter((k) => !k.black), ...keys.filter((k) => k.black)];
}

/**
 * Clavier 2D 4 octaves (C2–C6). Multi-touch et glissando : chaque pointeur
 * tient une note qui suit le doigt / la souris d'une touche à l'autre.
 */
@Component({
  selector: 'app-keyboard-2d',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="keys"
      role="group"
      aria-label="Clavier"
      (pointerdown)="onPointerDown($event)"
      (pointermove)="onPointerMove($event)"
      (pointerup)="onPointerUp($event)"
      (pointercancel)="onPointerUp($event)"
      (lostpointercapture)="onPointerUp($event)"
    >
      @for (key of keys; track key.note) {
        <div
          class="key"
          [class.black]="key.black"
          [class.white]="!key.black"
          [class.on]="activeNotes().has(key.note)"
          [style.left.%]="key.left"
          [style.width.%]="key.width"
          [attr.data-note]="key.note"
          [attr.aria-label]="key.name"
          [attr.aria-pressed]="activeNotes().has(key.note)"
          role="button"
        >
          @if (key.marker) {
            <span class="marker">{{ key.marker }}</span>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './keyboard-2d.component.scss',
})
export class Keyboard2dComponent {
  readonly activeNotes = input.required<ReadonlySet<number>>();
  readonly noteOn = output<number>();
  readonly noteOff = output<number>();

  protected readonly keys = buildLayout();
  /** pointerId -> note tenue. */
  private readonly pointers = new Map<number, number>();

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    const note = this.noteAt(event);
    if (note === undefined) {
      return;
    }
    event.preventDefault();
    // Capture : on continue de recevoir les événements hors des touches,
    // la note est retrouvée par elementFromPoint (glissando).
    capturePointer(event);
    this.pointers.set(event.pointerId, note);
    this.noteOn.emit(note);
  }

  protected onPointerMove(event: PointerEvent): void {
    const current = this.pointers.get(event.pointerId);
    if (current === undefined) {
      return;
    }
    const note = this.noteAt(event);
    if (note !== undefined && note !== current) {
      this.noteOff.emit(current);
      this.pointers.set(event.pointerId, note);
      this.noteOn.emit(note);
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    const note = this.pointers.get(event.pointerId);
    if (note !== undefined) {
      this.pointers.delete(event.pointerId);
      this.noteOff.emit(note);
    }
  }

  private noteAt(event: PointerEvent): number | undefined {
    const el = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-note]');
    return el ? Number(el.dataset['note']) : undefined;
  }
}

function capturePointer(event: PointerEvent): void {
  try {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  } catch {
    /* pointeur déjà relâché */
  }
}
