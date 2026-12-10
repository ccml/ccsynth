import { Injectable, signal } from '@angular/core';

/** Processeurs AudioWorklet du synthé modulaire (servis depuis public/). */
const WORKLET_URLS = ['worklets/modular-processors.js', 'worklets/looper-processor.js'];

/**
 * AudioContext unique partagé par les deux synthés. Le synthé analogique
 * sort dans `analogBus` ; ce bus va directement au bus de mixage, sauf
 * quand le synthé modulaire le capte (module « Analog In » câblé).
 *
 * Routage final :
 *   analogBus ─┐
 *              ├─► mixBus ──► outputBus ─► limiteur ─► haut-parleurs
 *   modulaire ─┘      └─► looper ─┘
 *   entrée audio ─► externalBus ─┘ (enregistrée par le looper, jamais
 *                                    envoyée directement aux haut-parleurs)
 */
@Injectable({ providedIn: 'root' })
export class AudioContextService {
  private context?: AudioContext;
  private bus?: GainNode;
  private mix?: GainNode;
  private output?: GainNode;
  private external?: GainNode;
  private starting?: Promise<AudioContext>;
  private analogDirect = true;

  private readonly _running = signal(false);
  readonly running = this._running.asReadonly();
  /** Les processeurs AudioWorklet sont chargés (modules ADSR, S&H, séquenceur, looper). */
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

  /** Somme des deux synthés (signal sec, capté par le looper). */
  get mixBus(): GainNode | undefined {
    return this.mix;
  }

  /** Entrée de la sortie générale (limiteur puis haut-parleurs). */
  get outputBus(): GainNode | undefined {
    return this.output;
  }

  /** Entrée audio externe (micro, carte son), destinée au looper. */
  get externalBus(): GainNode | undefined {
    return this.external;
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
    if (!bus || !this.mix) {
      return;
    }
    try {
      bus.disconnect(this.mix);
    } catch {
      /* pas connecté */
    }
    if (direct) {
      bus.connect(this.mix);
    }
  }

  private async create(): Promise<AudioContext> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.context = ctx;
    // Limiteur général : boucle + jeu en direct ne doivent pas saturer.
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: -3,
      knee: 3,
      ratio: 20,
      attack: 0.002,
      release: 0.15,
    });
    this.output = new GainNode(ctx, { gain: 1 });
    this.output.connect(limiter).connect(ctx.destination);
    this.mix = new GainNode(ctx, { gain: 1 });
    this.mix.connect(this.output);
    this.external = new GainNode(ctx, { gain: 1 });
    this.bus = new GainNode(ctx, { gain: 1 });
    this.setAnalogDirect(this.analogDirect);
    try {
      await Promise.all(WORKLET_URLS.map((url) => ctx.audioWorklet.addModule(url)));
      this._workletsReady.set(true);
    } catch (error) {
      console.error('Chargement des AudioWorklets impossible', error);
    }
    return ctx;
  }
}
