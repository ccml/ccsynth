import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  MODULE_DEFS,
  ModuleParamDef,
  PORT_COLORS,
  PortDef,
  Point,
  SEQ_STEPS,
  layoutOf,
  visibleParams,
} from '../core/modular/modular-defs';
import type { ModuleInstance } from '../core/modular/modular-patch';
import { fromNormalized, toNormalized } from '../core/synth/synth-params';
import { Knob2dComponent } from '../flat/knob-2d.component';
import { ScopeDisplayComponent } from './scope-display.component';

/** Face avant d'un module : potentiomètres, affichage, jacks. */
@Component({
  selector: 'app-modular-module',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Knob2dComponent, ScopeDisplayComponent],
  templateUrl: './modular-module.component.html',
  styleUrl: './modular-module.component.scss',
  host: {
    '[style.left.px]': 'position().x',
    '[style.top.px]': 'position().y',
    '[style.width.px]': 'layout().width',
    '[style.height.px]': 'layout().height',
    '[style.--accent]': 'def().accent',
    '[class.moving]': 'moving()',
    '[class.resizing]': 'width() !== undefined',
    '[attr.data-module]': 'module().id',
  },
})
export class ModularModuleComponent {
  readonly module = input.required<ModuleInstance>();
  readonly position = input.required<Point>();
  readonly channels = input(1);
  /** Ports câblés : 'in:<port>' ou 'out:<port>'. */
  readonly connected = input<ReadonlySet<string>>(new Set());
  readonly step = input<number | undefined>(undefined);
  readonly moving = input(false);
  /** Largeur affichée pendant un redimensionnement. */
  readonly width = input<number | undefined>(undefined);

  readonly paramChange = output<{ param: string; value: number }>();
  readonly remove = output<void>();

  protected readonly def = computed(() => MODULE_DEFS[this.module().kind]);
  /** Potentiomètres de la face avant (sans les réglages cachés). */
  protected readonly knobs = computed(() => visibleParams(this.def()));
  protected readonly layout = computed(() =>
    layoutOf(this.module().kind, this.width() ?? this.module().width),
  );
  protected readonly steps = Array.from({ length: SEQ_STEPS }, (_, i) => i);
  protected readonly seqLength = computed(() => (this.module().params['length'] ?? 7) + 1);
  /** Tempo de l'horloge interne du séquenceur, en BPM entiers. */
  protected readonly tempo = computed(() => Math.round(this.module().params['tempo'] ?? 120));
  /** Une horloge câblée sur CLOCK remplace le tempo interne. */
  protected readonly externalClock = computed(() => this.connected().has('in:clock'));

  /** Pas actif (joue) ou muet (avance sans GATE). */
  protected stepEnabled(index: number): boolean {
    return (this.module().params[`on${index}`] ?? 1) >= 0.5;
  }

  protected toggleStep(index: number): void {
    this.paramChange.emit({ param: `on${index}`, value: this.stepEnabled(index) ? 0 : 1 });
  }

  protected normalized(param: ModuleParamDef): number {
    return toNormalized(param, this.module().params[param.id]);
  }

  protected setParam(param: ModuleParamDef, normalized: number): void {
    this.paramChange.emit({ param: param.id, value: fromNormalized(param, normalized) });
  }

  protected resetParam(param: ModuleParamDef): void {
    this.paramChange.emit({ param: param.id, value: param.defaultValue });
  }

  protected jack(port: PortDef, direction: 'in' | 'out'): Point {
    return (direction === 'in' ? this.layout().inputs : this.layout().outputs)[port.id];
  }

  protected color(port: PortDef): string {
    return PORT_COLORS[port.kind];
  }
}
