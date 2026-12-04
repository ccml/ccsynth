import { LfoWaveform, OSC_WAVEFORMS, OCTAVE_SHIFTS, SynthPatch, VcoIndex } from './synth-params';

/** Noeuds globaux partagés par toutes les voix. */
export interface GlobalGraph {
  readonly ctx: AudioContext;
  /** Somme des voix. */
  readonly mix: GainNode;
  /** Modulation d'amplitude (LFO -> VCA). */
  readonly tremolo: GainNode;
  readonly master: GainNode;
  readonly lfo: OscillatorNode;
  /** Sortie LFO en cents vers la hauteur des oscillateurs. */
  readonly lfoToPitch: GainNode;
  /** Sortie LFO en cents vers la fréquence de coupure. */
  readonly lfoToFilter: GainNode;
  readonly lfoToAmp: GainNode;
  /** Pitch bend en cents. */
  readonly bend: ConstantSourceNode;
  readonly rampDownWave: PeriodicWave;
}

const VCOS: readonly VcoIndex[] = [1, 2, 3];
/** Excursion max de l'enveloppe de filtre, en octaves au-dessus de la coupure. */
const FILTER_ENV_OCTAVES = 5;
const MAX_CUTOFF = 20000;
const MIN_TIME_CONSTANT = 0.001;

export const midiToFrequency = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

export function holdParam(param: AudioParam, time: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(time);
  } else {
    const current = param.value;
    param.cancelScheduledValues(time);
    param.setValueAtTime(current, time);
  }
}

export function createRampDownWave(ctx: BaseAudioContext): PeriodicWave {
  const harmonics = 64;
  const real = new Float32Array(harmonics);
  const imag = new Float32Array(harmonics);
  for (let n = 1; n < harmonics; n++) {
    // Série de Fourier d'une dent de scie montante, inversée.
    imag[n] = -((n % 2 === 1 ? 1 : -1) * 2) / (Math.PI * n);
  }
  return ctx.createPeriodicWave(real, imag);
}

export function applyLfoWaveform(
  osc: OscillatorNode,
  wave: LfoWaveform,
  rampDown: PeriodicWave,
): void {
  if (wave === 'ramp-down') {
    osc.setPeriodicWave(rampDown);
  } else {
    osc.type = wave;
  }
}

/** Une voix de polyphonie : 3 VCO -> mixeur -> VCF (lowpass) -> VCA. */
export class Voice {
  readonly startedAt: number;
  released = false;

  private readonly oscs: OscillatorNode[] = [];
  private readonly oscLevels: GainNode[] = [];
  private readonly filter: BiquadFilterNode;
  private readonly vca: GainNode;
  private readonly baseFrequency: number;

  constructor(
    private readonly graph: GlobalGraph,
    readonly note: number,
    private readonly velocity: number,
    patch: SynthPatch,
    private readonly onEnded: (voice: Voice) => void,
  ) {
    const { ctx } = graph;
    const now = ctx.currentTime;
    this.startedAt = now;
    this.baseFrequency = midiToFrequency(note);

    this.filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: patch['vcf.resonance'] });
    this.vca = new GainNode(ctx, { gain: 0 });
    this.filter.connect(this.vca).connect(graph.mix);
    graph.lfoToFilter.connect(this.filter.detune);

    for (const n of VCOS) {
      const osc = new OscillatorNode(ctx, {
        type: OSC_WAVEFORMS[patch[`vco${n}.wave`]],
        frequency: this.frequencyFor(patch[`vco${n}.octave`]),
        detune: patch[`vco${n}.detune`],
      });
      const level = new GainNode(ctx, { gain: patch[`vco${n}.level`] });
      graph.lfoToPitch.connect(osc.detune);
      graph.bend.connect(osc.detune);
      osc.connect(level).connect(this.filter);
      osc.start(now);
      this.oscs.push(osc);
      this.oscLevels.push(level);
    }
    this.oscs[0].onended = () => this.dispose();

    this.triggerEnvelopes(patch, now);
  }

  private frequencyFor(octaveIndex: number): number {
    return this.baseFrequency * Math.pow(2, OCTAVE_SHIFTS[octaveIndex] ?? 0);
  }

  private filterRange(patch: SynthPatch) {
    const base = patch['vcf.cutoff'];
    const peak = Math.min(
      MAX_CUTOFF,
      base * Math.pow(2, patch['vcf.envAmount'] * FILTER_ENV_OCTAVES),
    );
    return { base, peak, sustain: base + (peak - base) * patch['fenv.sustain'] };
  }

  private triggerEnvelopes(patch: SynthPatch, now: number): void {
    const peakGain = 0.25 + 0.75 * this.velocity;
    const a = patch['aenv.attack'];
    const d = Math.max(MIN_TIME_CONSTANT, patch['aenv.decay'] / 3);
    const amp = this.vca.gain;
    amp.setValueAtTime(0, now);
    amp.linearRampToValueAtTime(peakGain, now + a);
    amp.setTargetAtTime(peakGain * patch['aenv.sustain'], now + a, d);

    const { base, peak, sustain } = this.filterRange(patch);
    const fa = patch['fenv.attack'];
    const fd = Math.max(MIN_TIME_CONSTANT, patch['fenv.decay'] / 3);
    const freq = this.filter.frequency;
    freq.setValueAtTime(base, now);
    freq.linearRampToValueAtTime(peak, now + fa);
    freq.setTargetAtTime(sustain, now + fa, fd);
  }

  release(patch: SynthPatch, fast = false): void {
    if (this.released) {
      return;
    }
    this.released = true;
    const now = this.graph.ctx.currentTime;
    const ampRelease = fast ? 0.01 : patch['aenv.release'];
    const filterRelease = fast ? 0.01 : patch['fenv.release'];

    holdParam(this.vca.gain, now);
    this.vca.gain.setTargetAtTime(0, now, Math.max(MIN_TIME_CONSTANT, ampRelease / 3));
    holdParam(this.filter.frequency, now);
    this.filter.frequency.setTargetAtTime(
      patch['vcf.cutoff'],
      now,
      Math.max(MIN_TIME_CONSTANT, filterRelease / 3),
    );

    // ~5 constantes de temps : le signal est sous -60 dB.
    const stopAt = now + (ampRelease / 3) * 5 + 0.05;
    for (const osc of this.oscs) {
      osc.stop(stopAt);
    }
  }

  /** Mise à jour à chaud d'un paramètre pendant que la note est tenue. */
  update(key: keyof SynthPatch, patch: SynthPatch): void {
    const now = this.graph.ctx.currentTime;
    const smooth = 0.01;
    const vcoMatch = /^vco([123])\.(\w+)$/.exec(key);
    if (vcoMatch) {
      const i = Number(vcoMatch[1]) - 1;
      const n = (i + 1) as VcoIndex;
      switch (vcoMatch[2]) {
        case 'wave':
          this.oscs[i].type = OSC_WAVEFORMS[patch[`vco${n}.wave`]];
          break;
        case 'octave':
          this.oscs[i].frequency.setTargetAtTime(
            this.frequencyFor(patch[`vco${n}.octave`]),
            now,
            smooth,
          );
          break;
        case 'detune':
          this.oscs[i].detune.setTargetAtTime(patch[`vco${n}.detune`], now, smooth);
          break;
        case 'level':
          this.oscLevels[i].gain.setTargetAtTime(patch[`vco${n}.level`], now, smooth);
          break;
      }
      return;
    }
    switch (key) {
      case 'vcf.resonance':
        this.filter.Q.setTargetAtTime(patch['vcf.resonance'], now, smooth);
        break;
      case 'vcf.cutoff':
      case 'vcf.envAmount':
      case 'fenv.sustain':
        if (!this.released) {
          holdParam(this.filter.frequency, now);
          this.filter.frequency.setTargetAtTime(this.filterRange(patch).sustain, now, 0.02);
        }
        break;
    }
  }

  private dispose(): void {
    for (const osc of this.oscs) {
      osc.disconnect();
      this.graph.lfoToPitch.disconnect(osc.detune);
      this.graph.bend.disconnect(osc.detune);
    }
    this.graph.lfoToFilter.disconnect(this.filter.detune);
    this.vca.disconnect();
    this.onEnded(this);
  }
}
