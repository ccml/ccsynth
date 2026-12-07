import { Injectable, effect, inject, signal } from '@angular/core';
import { AudioContextService } from '../audio/audio-context.service';
import { SynthPatchStore } from './synth-patch.store';
import { LFO_DESTINATIONS, LFO_WAVEFORMS, ParamKey, SynthPatch } from './synth-params';
import { GlobalGraph, Voice, applyLfoWaveform, createRampDownWave } from './voice';

/** Polyphonie : au-delà, la note la plus ancienne est volée. */
const MAX_VOICES = 16;
/** Excursion max du LFO sur la hauteur (cents). */
const LFO_PITCH_RANGE = 200;
/** Excursion max du LFO sur la coupure (cents). */
const LFO_FILTER_RANGE = 2400;
const PITCH_BEND_RANGE = 200;
/**
 * Atténuation du bus de voix pour garder de la marge en polyphonie (-6 dB) :
 * une voix seule sort au niveau d'une voix du modulaire à 3 dB près, les
 * accords sont tenus par le limiteur.
 */
const MIX_HEADROOM = 0.6;

/**
 * Moteur Web Audio : synthèse soustractive polyphonique, 3 VCO par voix,
 * VCF passe-bas, 2 enveloppes ADSR et un LFO global à 5 formes d'onde.
 */
@Injectable({ providedIn: 'root' })
export class SynthEngine {
  private readonly store = inject(SynthPatchStore);
  private readonly audio = inject(AudioContextService);

  private graph?: GlobalGraph;
  private appliedPatch?: SynthPatch;
  /** Voix tenues (ou maintenues par la pédale), indexées par note. */
  private readonly held = new Map<number, Voice>();
  private readonly releasing = new Set<Voice>();
  private readonly sustained = new Set<number>();
  private sustainPedal = false;
  private modWheel = 0;

  private readonly _running = signal(false);
  readonly running = this._running.asReadonly();

  constructor() {
    effect(() => {
      const patch = this.store.patch();
      if (this.graph) {
        this.applyPatch(patch);
      }
    });
  }

  /** Doit être appelé suite à un geste utilisateur (politique autoplay). */
  async start(): Promise<void> {
    const ctx = await this.audio.start();
    if (!this.graph) {
      this.graph = this.buildGraph(ctx, this.audio.analogBus!);
      this.applyPatch(this.store.patch(), true);
    }
    this._running.set(ctx.state === 'running');
  }

  noteOn(note: number, velocity: number): void {
    const graph = this.graph;
    if (!graph || graph.ctx.state !== 'running') {
      return;
    }
    const patch = this.store.patch();
    this.sustained.delete(note);
    const existing = this.held.get(note);
    if (existing) {
      this.releaseVoice(existing, patch, true);
    }
    if (this.held.size >= MAX_VOICES) {
      const oldest = [...this.held.values()].sort((a, b) => a.startedAt - b.startedAt)[0];
      this.releaseVoice(oldest, patch, true);
    }
    const voice = new Voice(graph, note, velocity, patch, (v) => this.releasing.delete(v));
    this.held.set(note, voice);
  }

  noteOff(note: number): void {
    if (this.sustainPedal) {
      if (this.held.has(note)) {
        this.sustained.add(note);
      }
      return;
    }
    const voice = this.held.get(note);
    if (voice) {
      this.releaseVoice(voice, this.store.patch());
    }
  }

  setSustain(down: boolean): void {
    this.sustainPedal = down;
    if (!down) {
      const patch = this.store.patch();
      for (const note of this.sustained) {
        const voice = this.held.get(note);
        if (voice) {
          this.releaseVoice(voice, patch);
        }
      }
      this.sustained.clear();
    }
  }

  /** @param value -1..1 */
  setPitchBend(value: number): void {
    if (this.graph) {
      this.graph.bend.offset.setTargetAtTime(
        value * PITCH_BEND_RANGE,
        this.graph.ctx.currentTime,
        0.005,
      );
    }
  }

  /** @param value 0..1, s'ajoute à la profondeur du LFO. */
  setModWheel(value: number): void {
    this.modWheel = value;
    if (this.graph) {
      this.updateLfoRouting(this.store.patch());
    }
  }

  allNotesOff(): void {
    const patch = this.store.patch();
    this.sustained.clear();
    for (const voice of [...this.held.values()]) {
      this.releaseVoice(voice, patch, true);
    }
  }

  private releaseVoice(voice: Voice, patch: SynthPatch, fast = false): void {
    if (this.held.get(voice.note) === voice) {
      this.held.delete(voice.note);
    }
    this.releasing.add(voice);
    voice.release(patch, fast);
  }

  private buildGraph(ctx: AudioContext, output: AudioNode): GlobalGraph {
    const mix = new GainNode(ctx, { gain: MIX_HEADROOM });
    const tremolo = new GainNode(ctx, { gain: 1 });
    const master = new GainNode(ctx, { gain: 0 });
    // Limiteur rapide : un accord de 16 voix ne doit pas dépasser 0 dBFS.
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: -6,
      knee: 3,
      ratio: 20,
      attack: 0,
      release: 0.15,
    });
    mix.connect(tremolo).connect(master).connect(limiter).connect(output);

    const lfo = new OscillatorNode(ctx, { frequency: 5 });
    const lfoToPitch = new GainNode(ctx, { gain: 0 });
    const lfoToFilter = new GainNode(ctx, { gain: 0 });
    const lfoToAmp = new GainNode(ctx, { gain: 0 });
    lfo.connect(lfoToPitch);
    lfo.connect(lfoToFilter);
    lfo.connect(lfoToAmp).connect(tremolo.gain);
    lfo.start();

    const bend = new ConstantSourceNode(ctx, { offset: 0 });
    bend.start();

    return {
      ctx,
      mix,
      tremolo,
      master,
      lfo,
      lfoToPitch,
      lfoToFilter,
      lfoToAmp,
      bend,
      rampDownWave: createRampDownWave(ctx),
    };
  }

  private applyPatch(patch: SynthPatch, force = false): void {
    const previous = this.appliedPatch;
    this.appliedPatch = patch;
    const changed = (Object.keys(patch) as ParamKey[]).filter(
      (k) => force || !previous || previous[k] !== patch[k],
    );
    if (changed.length === 0) {
      return;
    }
    const graph = this.graph!;
    const now = graph.ctx.currentTime;

    for (const key of changed) {
      switch (key) {
        case 'lfo.wave':
          applyLfoWaveform(graph.lfo, LFO_WAVEFORMS[patch['lfo.wave']], graph.rampDownWave);
          break;
        case 'lfo.rate':
          graph.lfo.frequency.setTargetAtTime(patch['lfo.rate'], now, 0.02);
          break;
        case 'lfo.depth':
        case 'lfo.dest':
          this.updateLfoRouting(patch);
          break;
        case 'out.volume':
          // Courbe quadratique : plus proche de la perception du volume.
          graph.master.gain.setTargetAtTime(patch['out.volume'] ** 2, now, 0.02);
          break;
        default:
          for (const voice of this.held.values()) {
            voice.update(key, patch);
          }
      }
    }
  }

  private updateLfoRouting(patch: SynthPatch): void {
    const graph = this.graph!;
    const now = graph.ctx.currentTime;
    const depth = Math.min(1, patch['lfo.depth'] + this.modWheel);
    const dest = LFO_DESTINATIONS[patch['lfo.dest']];
    const t = 0.02;
    graph.lfoToPitch.gain.setTargetAtTime(dest === 'pitch' ? depth * LFO_PITCH_RANGE : 0, now, t);
    graph.lfoToFilter.gain.setTargetAtTime(
      dest === 'filter' ? depth * LFO_FILTER_RANGE : 0,
      now,
      t,
    );
    // Trémolo : le gain oscille entre 1 - depth et 1.
    const ampDepth = dest === 'amp' ? depth / 2 : 0;
    graph.lfoToAmp.gain.setTargetAtTime(ampDepth, now, t);
    graph.tremolo.gain.setTargetAtTime(1 - ampDepth, now, t);
  }
}
