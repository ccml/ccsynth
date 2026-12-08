import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  DestroyRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  MODULE_DEFS,
  PORT_COLORS,
  Point,
  RACK_WIDTH,
  ROW_HEIGHT,
  layoutOf,
} from '../core/modular/modular-defs';
import { ModularEngine } from '../core/modular/modular-engine.service';
import {
  ModuleInstance,
  PortRef,
  findModule,
  rackRows,
  resizeModule,
  snap,
} from '../core/modular/modular-patch';
import { ModularPatchStore } from '../core/modular/modular-patch.store';
import { ModularPerformanceService } from '../core/modular/modular-performance.service';
import { Keyboard2dComponent } from '../flat/keyboard-2d.component';
import { ModularModuleComponent } from './modular-module.component';

const POINTER_VELOCITY = 0.8;

/** Paliers de zoom du rack (1 = taille réelle). */
const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1] as const;
const ZOOM_KEY = 'ccsynth.modular.zoom';

type ZoomMode = 'fit' | number;

function loadZoomMode(): ZoomMode {
  try {
    const value = Number(localStorage.getItem(ZOOM_KEY));
    return ZOOM_STEPS.includes(value as (typeof ZOOM_STEPS)[number]) ? value : 'fit';
  } catch {
    return 'fit';
  }
}

type Direction = 'in' | 'out';

interface JackRef extends PortRef {
  readonly direction: Direction;
}

type Drag =
  | {
      readonly type: 'cable';
      readonly pointerId: number;
      /** Extrémité fixe du câble en cours. */
      readonly anchor: JackRef;
      readonly color: string;
      readonly pointer: Point;
    }
  | {
      readonly type: 'move';
      readonly pointerId: number;
      readonly module: string;
      readonly offset: Point;
      readonly pointer: Point;
    }
  | {
      readonly type: 'resize';
      readonly pointerId: number;
      readonly module: string;
      /** Bord droit initial moins la position du pointeur au départ. */
      readonly offset: number;
      readonly pointer: Point;
    };

interface CableView {
  readonly id: string;
  readonly path: string;
  readonly color: string;
  readonly from: Point;
  readonly to: Point;
}

/** Courbe de câble qui pend sous l'effet de la gravité. */
export function cablePath(a: Point, b: Point): string {
  const sag = Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) * 0.35) + 24;
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + sag}, ${b.x} ${b.y + sag}, ${b.x} ${b.y}`;
}

/** Écran du synthé modulaire : rack de modules, câbles et clavier. */
@Component({
  selector: 'app-modular-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModularModuleComponent, Keyboard2dComponent],
  templateUrl: './modular-screen.component.html',
  styleUrl: './modular-screen.component.scss',
})
export class ModularScreenComponent {
  protected readonly store = inject(ModularPatchStore);
  protected readonly engine = inject(ModularEngine);
  private readonly performance = inject(ModularPerformanceService);
  private readonly rack = viewChild.required<ElementRef<HTMLElement>>('rack');
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  protected readonly minZoom = ZOOM_STEPS[0];
  protected readonly maxZoom = ZOOM_STEPS[ZOOM_STEPS.length - 1];
  /** 'fit' : le rack s'ajuste à la largeur disponible ; sinon zoom fixe. */
  protected readonly zoomMode = signal<ZoomMode>(loadZoomMode());
  private readonly availableWidth = signal(RACK_WIDTH);
  protected readonly zoom = computed(() => {
    const mode = this.zoomMode();
    if (mode !== 'fit') {
      return mode;
    }
    const fit = this.availableWidth() / RACK_WIDTH;
    return Math.min(this.maxZoom, Math.max(this.minZoom, fit));
  });
  protected readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.scroller().nativeElement;
      const observer = new ResizeObserver(() => this.availableWidth.set(el.clientWidth));
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected zoomBy(direction: 1 | -1): void {
    const current = this.zoom();
    const next =
      direction > 0
        ? ZOOM_STEPS.find((z) => z > current + 0.001)
        : [...ZOOM_STEPS].reverse().find((z) => z < current - 0.001);
    this.setZoomMode(next ?? (direction > 0 ? this.maxZoom : this.minZoom));
  }

  protected setZoomMode(mode: ZoomMode): void {
    this.zoomMode.set(mode);
    try {
      if (mode === 'fit') {
        localStorage.removeItem(ZOOM_KEY);
      } else {
        localStorage.setItem(ZOOM_KEY, String(mode));
      }
    } catch {
      /* stockage indisponible */
    }
  }

  protected readonly activeNotes = this.performance.activeNotes;
  protected readonly rackWidth = RACK_WIDTH;
  protected readonly rowHeight = ROW_HEIGHT;
  protected readonly drag = signal<Drag | undefined>(undefined);

  protected readonly rows = computed(() => {
    const drag = this.drag();
    // Pendant un déplacement, une rangée libre de plus sous le pointeur.
    const extra = drag?.type === 'move' ? Math.floor(drag.pointer.y / ROW_HEIGHT) + 1 : 0;
    return Math.max(rackRows(this.store.patch()), extra, 2);
  });

  protected readonly rowIndexes = computed(() => Array.from({ length: this.rows() }, (_, i) => i));

  /** Ports câblés de chaque module ('in:port' / 'out:port'). */
  protected readonly connected = computed(() => {
    const result = new Map<string, Set<string>>();
    const add = (module: string, key: string) => {
      const set = result.get(module) ?? new Set<string>();
      set.add(key);
      result.set(module, set);
    };
    for (const c of this.store.patch().cables) {
      add(c.from.module, `out:${c.from.port}`);
      add(c.to.module, `in:${c.to.port}`);
    }
    return result;
  });

  protected readonly noPorts: ReadonlySet<string> = new Set();

  protected readonly cables = computed<CableView[]>(() => {
    const patch = this.store.patch();
    const views: CableView[] = [];
    for (const cable of patch.cables) {
      const from = this.jackPoint({ ...cable.from, direction: 'out' });
      const to = this.jackPoint({ ...cable.to, direction: 'in' });
      const source = findModule(patch, cable.from.module);
      const port = source && MODULE_DEFS[source.kind].outputs.find((p) => p.id === cable.from.port);
      if (from && to && port) {
        views.push({
          id: cable.id,
          path: cablePath(from, to),
          color: PORT_COLORS[port.kind],
          from,
          to,
        });
      }
    }
    return views;
  });

  /** Câble en cours de tracé. */
  protected readonly pending = computed(() => {
    const drag = this.drag();
    if (drag?.type !== 'cable') {
      return undefined;
    }
    const anchor = this.jackPoint(drag.anchor);
    if (!anchor) {
      return undefined;
    }
    const path =
      drag.anchor.direction === 'out'
        ? cablePath(anchor, drag.pointer)
        : cablePath(drag.pointer, anchor);
    return { path, color: drag.color, end: drag.pointer };
  });

  /** Largeur demandée pendant un redimensionnement (sinon undefined). */
  private readonly resizeTarget = computed(() => {
    const drag = this.drag();
    if (drag?.type !== 'resize') {
      return undefined;
    }
    const patch = this.store.patch();
    const module = findModule(patch, drag.module);
    if (!module) {
      return undefined;
    }
    const requested = drag.pointer.x + drag.offset - module.x;
    const resized = findModule(resizeModule(patch, module.id, requested), module.id)!;
    return { module: module.id, requested, width: layoutOf(resized.kind, resized.width).width };
  });

  /** Largeur affichée d'un module en cours de redimensionnement. */
  resizeWidth(module: ModuleInstance): number | undefined {
    const target = this.resizeTarget();
    return target?.module === module.id ? target.width : undefined;
  }

  position(module: ModuleInstance): Point {
    const drag = this.drag();
    if (drag?.type === 'move' && drag.module === module.id) {
      return {
        x: Math.max(
          0,
          Math.min(
            RACK_WIDTH - layoutOf(module.kind, module.width).width,
            drag.pointer.x - drag.offset.x,
          ),
        ),
        y: Math.max(0, drag.pointer.y - drag.offset.y),
      };
    }
    return { x: module.x, y: module.row * ROW_HEIGHT };
  }

  protected setParam(module: string, change: { param: string; value: number }): void {
    this.store.setParam(module, change.param, change.value);
  }

  protected noteOn(note: number): void {
    void this.engine.start();
    this.performance.noteOn(note, POINTER_VELOCITY, 'pointer');
  }

  protected noteOff(note: number): void {
    this.performance.noteOff(note, 'pointer');
  }

  // --- Gestes sur le rack ----------------------------------------------------

  protected onPointerDown(event: PointerEvent): void {
    void this.engine.start();
    if (event.button !== 0 || this.drag()) {
      return;
    }
    const target = event.target as Element;
    const jack = this.jackAt(target);
    const pointer = this.rackPoint(event);
    if (jack) {
      event.preventDefault();
      this.startCable(event, jack, pointer);
      return;
    }
    const resizeId = target.closest('[data-resize]')?.closest<HTMLElement>('[data-module]')
      ?.dataset['module'];
    const resized = resizeId && findModule(this.store.patch(), resizeId);
    if (resized) {
      event.preventDefault();
      this.capture(event);
      const right = resized.x + layoutOf(resized.kind, resized.width).width;
      this.drag.set({
        type: 'resize',
        pointerId: event.pointerId,
        module: resized.id,
        offset: right - pointer.x,
        pointer,
      });
      return;
    }
    const handle = target.closest('[data-handle]');
    const moduleId = handle?.closest<HTMLElement>('[data-module]')?.dataset['module'];
    const module = moduleId && findModule(this.store.patch(), moduleId);
    if (module) {
      event.preventDefault();
      const origin = this.position(module);
      this.capture(event);
      this.drag.set({
        type: 'move',
        pointerId: event.pointerId,
        module: module.id,
        offset: { x: pointer.x - origin.x, y: pointer.y - origin.y },
        pointer,
      });
    }
  }

  protected onPointerMove(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    this.drag.set({ ...drag, pointer: this.rackPoint(event) });
    this.highlightTarget(event);
  }

  protected onPointerUp(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    this.highlightTarget(undefined);
    if (drag.type === 'cable') {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const jack = hit && this.jackAt(hit);
      if (jack && jack.direction !== drag.anchor.direction) {
        const [from, to] = jack.direction === 'in' ? [drag.anchor, jack] : [jack, drag.anchor];
        this.store.connect(
          { module: from.module, port: from.port },
          { module: to.module, port: to.port },
        );
      }
    } else if (drag.type === 'resize') {
      const target = this.resizeTarget();
      if (target) {
        this.store.resizeModule(target.module, target.requested);
      }
    } else {
      const module = findModule(this.store.patch(), drag.module);
      if (module) {
        const p = this.position(module);
        this.store.moveModule(module.id, snap(p.x), Math.max(0, Math.round(p.y / ROW_HEIGHT)));
      }
    }
    this.drag.set(undefined);
  }

  /** Double-clic sur la poignée : largeur par défaut. */
  protected onDoubleClick(event: MouseEvent): void {
    const target = event.target as Element;
    const id = target.closest('[data-resize]')?.closest<HTMLElement>('[data-module]')?.dataset[
      'module'
    ];
    if (id) {
      this.store.resizeModule(id, undefined);
    }
  }

  protected onPointerCancel(): void {
    this.highlightTarget(undefined);
    this.drag.set(undefined);
  }

  private startCable(event: PointerEvent, jack: JackRef, pointer: Point): void {
    const patch = this.store.patch();
    let anchor = jack;
    if (jack.direction === 'in') {
      // Entrée déjà câblée : on décroche le câble pour le déplacer.
      const existing = patch.cables.find(
        (c) => c.to.module === jack.module && c.to.port === jack.port,
      );
      if (existing) {
        this.store.disconnect(existing.id);
        anchor = { ...existing.from, direction: 'out' };
      }
    }
    const module = findModule(patch, anchor.module)!;
    const def = MODULE_DEFS[module.kind];
    const port = (anchor.direction === 'out' ? def.outputs : def.inputs).find(
      (p) => p.id === anchor.port,
    )!;
    this.capture(event);
    this.drag.set({
      type: 'cable',
      pointerId: event.pointerId,
      anchor,
      color: PORT_COLORS[port.kind],
      pointer,
    });
  }

  private lastTarget?: Element;

  /** Surligne le jack visé pendant le tracé d'un câble. */
  private highlightTarget(event: PointerEvent | undefined): void {
    this.lastTarget?.classList.remove('target');
    this.lastTarget = undefined;
    const drag = this.drag();
    if (!event || drag?.type !== 'cable') {
      return;
    }
    const el = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-jack]');
    const jack = el && this.jackAt(el);
    if (el && jack && jack.direction !== drag.anchor.direction) {
      el.classList.add('target');
      this.lastTarget = el;
    }
  }

  private jackAt(target: Element): JackRef | undefined {
    const jack = target.closest<HTMLElement>('[data-jack]');
    const module = jack?.closest<HTMLElement>('[data-module]')?.dataset['module'];
    const port = jack?.dataset['port'];
    const direction = jack?.dataset['direction'];
    if (!module || !port || (direction !== 'in' && direction !== 'out')) {
      return undefined;
    }
    return { module, port, direction };
  }

  private jackPoint(ref: JackRef): Point | undefined {
    const module = findModule(this.store.patch(), ref.module);
    if (!module) {
      return undefined;
    }
    const layout = layoutOf(module.kind, this.resizeWidth(module) ?? module.width);
    const jack = (ref.direction === 'in' ? layout.inputs : layout.outputs)[ref.port];
    if (!jack) {
      return undefined;
    }
    const origin = this.position(module);
    // Centre du trou du jack (le libellé est dessous).
    return { x: origin.x + jack.x, y: origin.y + jack.y - 4 };
  }

  private rackPoint(event: PointerEvent): Point {
    // Le rack est mis à l'échelle (transform) : on revient en coordonnées du rack.
    const rect = this.rack().nativeElement.getBoundingClientRect();
    const zoom = this.zoom();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
  }

  private capture(event: PointerEvent): void {
    try {
      this.rack().nativeElement.setPointerCapture(event.pointerId);
    } catch {
      /* pointeur déjà relâché */
    }
  }
}
