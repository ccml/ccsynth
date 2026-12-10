import { Injectable, effect, inject, signal } from '@angular/core';
import { AudioContextService } from '../audio/audio-context.service';
import type { NoteEngine } from '../input/note-performer';
import { ModularPatch, channelPairs, computeChannels, findModule } from './modular-patch';
import { ModularPatchStore } from './modular-patch.store';
import { MidiRuntime, ModuleRuntime, RUNTIMES, RuntimeEnv, ScopeRuntime } from './modular-runtimes';

interface Wire {
  readonly from: AudioNode;
  readonly to: AudioNode;
}

/**
 * Moteur Web Audio du synthé modulaire : instancie un runtime par module
 * (un jeu de noeuds par voix) et réalise les câbles du patch. Les modules
 * dont la polyphonie change sont reconstruits ; les autres ne reçoivent que
 * leurs nouveaux réglages.
 */
@Injectable({ providedIn: 'root' })
export class ModularEngine implements NoteEngine {
  private readonly store = inject(ModularPatchStore);
  private readonly audio = inject(AudioContextService);

  private master?: GainNode;
  private readonly runtimes = new Map<string, ModuleRuntime>();
  private wires: Wire[] = [];
  private structure = '';
  private readonly _steps = signal<Readonly<Record<string, number>>>({});
  /** Pas courant de chaque séquenceur. */
  readonly steps = this._steps.asReadonly();
  private readonly _ready = signal(false);
  readonly ready = this._ready.asReadonly();

  constructor() {
    effect(() => {
      const patch = this.store.patch();
      if (this._ready()) {
        this.sync(patch);
      }
    });
  }

  /** Doit être appelé suite à un geste utilisateur (politique autoplay). */
  async start(): Promise<void> {
    const ctx = await this.audio.start();
    if (this.master || !this.audio.workletsReady()) {
      return;
    }
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: -6,
      knee: 6,
      ratio: 12,
      attack: 0.003,
      release: 0.15,
    });
    this.master = new GainNode(ctx, { gain: 1 });
    this.master.connect(limiter).connect(this.audio.mixBus!);
    this._ready.set(true);
  }

  analyser(moduleId: string): AnalyserNode | undefined {
    const runtime = this.runtimes.get(moduleId);
    return runtime instanceof ScopeRuntime ? runtime.analyser : undefined;
  }

  // --- Jeu (tous les modules MIDI → CV) --------------------------------------

  noteOn(note: number, velocity: number): void {
    this.midi().forEach((m) => m.noteOn(note, velocity));
  }

  noteOff(note: number): void {
    this.midi().forEach((m) => m.noteOff(note));
  }

  setPitchBend(value: number): void {
    this.midi().forEach((m) => m.setPitchBend(value));
  }

  setModWheel(value: number): void {
    this.midi().forEach((m) => m.setModWheel(value));
  }

  setSustain(down: boolean): void {
    this.midi().forEach((m) => m.setSustain(down));
  }

  allNotesOff(): void {
    this.midi().forEach((m) => m.allNotesOff());
  }

  private midi(): MidiRuntime[] {
    return [...this.runtimes.values()].filter((r): r is MidiRuntime => r instanceof MidiRuntime);
  }

  // --- Synchronisation patch -> graphe ---------------------------------------

  private sync(patch: ModularPatch): void {
    const ctx = this.audio.ctx!;
    const env: Omit<RuntimeEnv, 'onStep'> = {
      ctx,
      master: this.master!,
      analogBus: this.audio.analogBus!,
    };
    const channels = computeChannels(patch);

    // Modules retirés.
    for (const [id, runtime] of this.runtimes) {
      if (!findModule(patch, id)) {
        runtime.dispose();
        this.runtimes.delete(id);
      }
    }

    // Modules nouveaux ou dont la polyphonie a changé : (re)construits.
    let rebuilt = false;
    for (const module of patch.modules) {
      const count = channels.get(module.id) ?? 1;
      const existing = this.runtimes.get(module.id);
      if (existing && existing.channels === count) {
        existing.setParams({ ...module.params });
        continue;
      }
      existing?.dispose();
      const Runtime = RUNTIMES[module.kind];
      const onStep = (step: number) => this._steps.update((s) => ({ ...s, [module.id]: step }));
      this.runtimes.set(module.id, new Runtime({ ...env, onStep }, count, { ...module.params }));
      rebuilt = true;
    }

    // Câbles : refaits seulement si la structure a changé.
    const structure = JSON.stringify([
      patch.cables.map((c) => c.id),
      patch.modules.map((m) => [m.id, channels.get(m.id)]),
    ]);
    if (rebuilt || structure !== this.structure) {
      this.structure = structure;
      this.rewire(patch);
    }
  }

  private rewire(patch: ModularPatch): void {
    for (const { from, to } of this.wires) {
      try {
        from.disconnect(to);
      } catch {
        /* noeud déjà libéré avec son module */
      }
    }
    this.wires = [];
    const connected = new Map<string, Set<string>>();

    for (const cable of patch.cables) {
      const source = this.runtimes.get(cable.from.module);
      const dest = this.runtimes.get(cable.to.module);
      if (!source || !dest) {
        continue;
      }
      for (const [i, j] of channelPairs(source.channels, dest.channels)) {
        const from = source.output(cable.from.port, i);
        const to = dest.input(cable.to.port, j);
        if (from && to) {
          from.connect(to);
          this.wires.push({ from, to });
        }
      }
      const ports = connected.get(cable.to.module) ?? new Set<string>();
      ports.add(cable.to.port);
      connected.set(cable.to.module, ports);
    }

    for (const [id, runtime] of this.runtimes) {
      runtime.setConnectedInputs(connected.get(id) ?? new Set());
    }

    // Le synthé analogique ne sort directement que s'il n'est pas capté.
    const captured = patch.cables.some((c) => findModule(patch, c.from.module)?.kind === 'analog');
    this.audio.setAnalogDirect(!captured);
  }
}
