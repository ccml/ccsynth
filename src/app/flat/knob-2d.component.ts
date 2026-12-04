import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { KnobSpec, formatParamValue, fromNormalized } from '../core/synth/synth-params';

/** Course angulaire : 270°, de 7h à 5h (identique au rendu 3D). */
const SWEEP_DEG = 270;
const START_DEG = -SWEEP_DEG / 2;

const DRAG_SENSITIVITY = 0.005;
const FINE_DRAG_SENSITIVITY = 0.001;
const STEPPED_DRAG_SENSITIVITY = 0.012;
const CLICK_TOLERANCE_PX = 3;
const KEY_STEP = 0.025;
const FINE_KEY_STEP = 0.005;

const R_TRACK = 30;
const R_BODY = 22;
const R_LABELS = 41;

export type Knob2dLearnState = 'off' | 'free' | 'mapped' | 'target';

/** Point sur un cercle centré en (0,0), angle en degrés depuis midi (sens horaire). */
const polar = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
};

const arc = (from: number, to: number, r: number) => {
  const p0 = polar(from, r);
  const p1 = polar(to, r);
  const large = to - from > 180 ? 1 : 0;
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
};

interface Drag {
  readonly pointerId: number;
  lastY: number;
  travel: number;
  value: number;
}

/**
 * Potentiomètre 2D (SVG). Mêmes gestes que la version 3D : glisser
 * verticalement (Maj = fin), molette, double-clic = défaut, clic sur un
 * sélecteur = option suivante. Accessible au clavier (rôle slider).
 */
@Component({
  selector: 'app-knob-2d',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.sm]': "size() === 'sm'" },
  template: `
    <svg
      viewBox="-50 -50 100 100"
      class="knob"
      [class.learn-free]="learnState() === 'free'"
      [class.learn-mapped]="learnState() === 'mapped'"
      [class.learn-target]="learnState() === 'target'"
      [style.--accent]="accent()"
      role="slider"
      tabindex="0"
      [attr.aria-label]="ariaLabel()"
      aria-valuemin="0"
      aria-valuemax="100"
      [attr.aria-valuenow]="valueNow()"
      [attr.aria-valuetext]="valueText()"
      (pointerdown)="onPointerDown($event)"
      (pointermove)="onPointerMove($event)"
      (pointerup)="onPointerUp($event)"
      (pointercancel)="onPointerUp($event)"
      (wheel)="onWheel($event)"
      (dblclick)="onDoubleClick()"
      (keydown)="onKeyDown($event)"
    >
      <circle class="learn" r="46" />
      @if (stepped()) {
        @for (label of stepLabels(); track $index) {
          <text class="step" [class.current]="label.current" [attr.x]="label.x" [attr.y]="label.y">
            {{ label.text }}
          </text>
        }
      } @else {
        <path class="track" [attr.d]="trackPath" />
        <path class="fill" [attr.d]="fillPath()" />
      }
      <g [attr.transform]="'rotate(' + angle() + ')'">
        <circle class="skirt" [attr.r]="bodyRadius + 3" />
        <circle class="body" [attr.r]="bodyRadius" />
        <line
          class="indicator"
          x1="0"
          [attr.y1]="-bodyRadius * 0.25"
          x2="0"
          [attr.y2]="-bodyRadius + 1"
        />
      </g>
    </svg>
    <span class="label">{{ desc().label }}</span>
  `,
  styleUrl: './knob-2d.component.scss',
})
export class Knob2dComponent {
  readonly desc = input.required<KnobSpec>();
  /** 'sm' : potentiomètre compact des modules du synthé modulaire. */
  readonly size = input<'md' | 'sm'>('md');
  /** Position normalisée [0..1]. */
  readonly normalized = input.required<number>();
  readonly accent = input('#ff8a3d');
  readonly learnState = input<Knob2dLearnState>('off');
  readonly sectionTitle = input('');

  readonly valueChange = output<number>();
  readonly reset = output<void>();
  readonly learnSelect = output<void>();

  protected readonly bodyRadius = R_BODY;
  protected readonly trackPath = arc(START_DEG, START_DEG + SWEEP_DEG, R_TRACK);

  protected readonly stepped = computed(() => this.desc().kind === 'stepped');
  protected readonly angle = computed(() => START_DEG + this.normalized() * SWEEP_DEG);
  protected readonly fillPath = computed(() => {
    const desc = this.desc();
    // Paramètres bipolaires (désaccord) : l'arc part du centre.
    const origin = desc.kind === 'continuous' && desc.min < 0 && desc.max > 0 ? 0 : START_DEG;
    const end = this.angle();
    return end >= origin ? arc(origin, end, R_TRACK) : arc(end, origin, R_TRACK);
  });
  protected readonly stepLabels = computed(() => {
    const desc = this.desc();
    if (desc.kind !== 'stepped') {
      return [];
    }
    const n = desc.options.length;
    const current = Math.round(this.normalized() * (n - 1));
    return desc.options.map((text, i) => {
      const p = polar(START_DEG + (n > 1 ? i / (n - 1) : 0) * SWEEP_DEG, R_LABELS);
      return { text, x: p.x.toFixed(1), y: p.y.toFixed(1), current: i === current };
    });
  });
  protected readonly valueNow = computed(() => Math.round(this.normalized() * 100));
  protected readonly valueText = computed(() =>
    formatParamValue(this.desc(), fromNormalized(this.desc(), this.normalized())),
  );
  protected readonly ariaLabel = computed(() =>
    `${this.sectionTitle()} ${this.desc().label}`.trim(),
  );

  private drag?: Drag;

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as SVGElement).focus();
    if (this.learnState() !== 'off') {
      this.learnSelect.emit();
      return;
    }
    this.drag = {
      pointerId: event.pointerId,
      lastY: event.clientY,
      travel: 0,
      value: this.normalized(),
    };
    capturePointer(event);
  }

  protected onPointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dy = drag.lastY - event.clientY;
    drag.lastY = event.clientY;
    drag.travel += Math.abs(dy);
    const sensitivity = this.stepped()
      ? STEPPED_DRAG_SENSITIVITY
      : event.shiftKey
        ? FINE_DRAG_SENSITIVITY
        : DRAG_SENSITIVITY;
    drag.value = Math.min(1, Math.max(0, drag.value + dy * sensitivity));
    this.valueChange.emit(drag.value);
  }

  protected onPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    this.drag = undefined;
    const desc = this.desc();
    if (desc.kind === 'stepped' && drag.travel < CLICK_TOLERANCE_PX && event.type === 'pointerup') {
      // Clic simple sur un sélecteur : option suivante (cyclique).
      const n = desc.options.length;
      const next = (Math.round(this.normalized() * (n - 1)) + 1) % n;
      this.valueChange.emit(next / (n - 1));
    }
  }

  protected onDoubleClick(): void {
    if (this.learnState() === 'off' && !this.stepped()) {
      this.reset.emit();
    }
  }

  protected onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.nudge(event.deltaY < 0 ? 1 : -1, event.shiftKey);
  }

  protected onKeyDown(event: KeyboardEvent): void {
    // Gauche/droite restent réservées au changement d'octave du clavier PC.
    switch (event.key) {
      case 'ArrowUp':
      case 'PageUp':
        this.nudge(event.key === 'PageUp' ? 4 : 1, event.shiftKey);
        break;
      case 'ArrowDown':
      case 'PageDown':
        this.nudge(event.key === 'PageDown' ? -4 : -1, event.shiftKey);
        break;
      case 'Home':
        this.valueChange.emit(0);
        break;
      case 'End':
        this.valueChange.emit(1);
        break;
      case 'Enter':
      case ' ':
        if (this.learnState() !== 'off') {
          this.learnSelect.emit();
        } else if (!this.stepped()) {
          this.reset.emit();
        } else {
          this.nudge(1, false, true);
        }
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private nudge(direction: number, fine: boolean, wrap = false): void {
    const desc = this.desc();
    let value: number;
    if (desc.kind === 'stepped') {
      const n = desc.options.length;
      const index = Math.round(this.normalized() * (n - 1)) + Math.sign(direction);
      value = (wrap ? (index + n) % n : Math.min(n - 1, Math.max(0, index))) / (n - 1);
    } else {
      value = Math.min(
        1,
        Math.max(0, this.normalized() + direction * (fine ? FINE_KEY_STEP : KEY_STEP)),
      );
    }
    this.valueChange.emit(value);
  }
}

function capturePointer(event: PointerEvent): void {
  try {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  } catch {
    /* pointeur déjà relâché */
  }
}
