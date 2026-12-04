import { Injectable, signal } from '@angular/core';

/** Processeurs AudioWorklet du synthé modulaire (servis depuis public/). */
const WORKLET_URL = 'worklets/modular-processors.js';

/**
 * AudioContext unique partagé par les deux synthés. Le synthé analogique
 * sort dans `analogBus` ; ce bus va directement aux haut-parleurs, sauf
 * quand le synthé modulaire le capte (module « Analog In » câblé).
 */
@Injectable({ providedIn: 'root' })
export class AudioContextService {
  private context?: AudioContext;
  private bus?: GainNode;
  private starting?: Promise<AudioContext>;
  private analogDirect = true;

  private readonly _running = signal(false);
  readonly running = this._running.asReadonly();
  /** Les processeurs AudioWorklet sont chargés (modules ADSR, S&H, séquenceur). */
  private readonly _workletsReady = signal(false);
  readonly workletsReady = this._workletsReady.asReadonly();

  /** Contexte déjà créé (undefined avant le premier geste utilisateur). */
  get ctx(): AudioContext | undefined {
    return this.context;
  }

  /** Sortie du synthé analogique. */
  get analogBus(): GainNode | undefined {
    return this.bus;
  }

  /** Doit être appelé suite à un geste utilisateur (politique autoplay). */
  start(): Promise<AudioContext> {
    this.starting ??= this.create();
    return this.starting.then(async (ctx) => {
      if (ctx.state !== 'running') {
        await ctx.resume();
      }
      this._running.set(ctx.state === 'running');
      return ctx;
    });
  }

  /** Le synthé analogique sort-il directement sur les haut-parleurs ? */
  setAnalogDirect(direct: boolean): void {
    this.analogDirect = direct;
    const bus = this.bus;
    if (!bus || !this.context) {
      return;
    }
    try {
      bus.disconnect(this.context.destination);
    } catch {
      /* pas connecté */
    }
    if (direct) {
      bus.connect(this.context.destination);
    }
  }

  private async create(): Promise<AudioContext> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.context = ctx;
    this.bus = new GainNode(ctx, { gain: 1 });
    this.setAnalogDirect(this.analogDirect);
    try {
      await ctx.audioWorklet.addModule(WORKLET_URL);
      this._workletsReady.set(true);
    } catch (error) {
      console.error('Chargement des AudioWorklets impossible', error);
    }
    return ctx;
  }
}
