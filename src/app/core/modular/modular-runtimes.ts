import { ModuleKind, SEQ_STEPS } from './modular-defs';

/** Do central : V/oct = 0. */
const C4 = 261.6256;
const SMOOTH = 0.01;
const OSC_TYPES: readonly OscillatorType[] = ['sine', 'triangle', 'sawtooth', 'square'];
const LFO_TYPES: readonly OscillatorType[] = ['sine', 'triangle', 'square', 'sawtooth'];
const FILTER_TYPES: readonly BiquadFilterType[] = ['lowpass', 'highpass', 'bandpass'];
/** Excursion du CV de filtre à CV AMT = 1 (cents). */
const FILTER_CV_RANGE = 6000;
/** Excursion de la modulation de fréquence à FM AMT = 1 (cents). */
const FM_RANGE = 2400;
const RETRIGGER_GAP = 0.003;
/**
 * Gain d'ANALOG IN à LEVEL = 1 (+6 dB) : compense le VOLUME de l'OUTPUT par
 * défaut (0,7² ≈ -6 dB), le synthé analogique ayant déjà son propre volume.
 * Câblé tout droit vers la sortie, il garde ainsi le niveau qu'il a en direct.
 */
const ANALOG_IN_GAIN = 2;

/** Contexte fourni par le moteur à chaque module. */
export interface RuntimeEnv {
  readonly ctx: AudioContext;
  /** Bus de sortie du modulaire (limiteur puis haut-parleurs). */
  readonly master: AudioNode;
  /** Sortie du synthé analogique. */
  readonly analogBus: AudioNode;
  /** Pas courant d'un séquenceur. */
  onStep(step: number): void;
}

/** Instance audio d'un module : un jeu de noeuds par canal (voix). */
export abstract class ModuleRuntime {
  private readonly owned: AudioNode[] = [];
  protected readonly inputs = new Map<string, AudioNode[]>();
  protected readonly outputs = new Map<string, AudioNode[]>();

  constructor(
    protected readonly env: RuntimeEnv,
    readonly channels: number,
    protected params: Record<string, number>,
  ) {}

  input(port: string, channel: number): AudioNode | undefined {
    return this.inputs.get(port)?.[channel];
  }

  output(port: string, channel: number): AudioNode | undefined {
    return this.outputs.get(port)?.[channel];
  }

  setParams(params: Record<string, number>): void {
    const previous = this.params;
    this.params = params;
    for (const key of Object.keys(params)) {
      if (params[key] !== previous[key]) {
        this.applyParam(key, params[key]);
      }
    }
  }

  /** Entrées câblées (pour les modules qui en dépendent). */
  setConnectedInputs(_ports: ReadonlySet<string>): void {
    /* rien par défaut */
  }

  dispose(): void {
    for (const node of this.owned) {
      if (node instanceof AudioScheduledSourceNode) {
        try {
          node.stop();
        } catch {
          /* déjà arrêté */
        }
      }
      node.disconnect();
    }
    this.owned.length = 0;
  }

  protected abstract applyParam(key: string, value: number): void;

  protected get ctx(): AudioContext {
    return this.env.ctx;
  }

  protected own<T extends AudioNode>(node: T): T {
    this.owned.push(node);
    if (node instanceof AudioScheduledSourceNode) {
      node.start();
    }
    return node;
  }

  /** Noeud d'entrée mono (somme les câbles qui y arrivent). */
  protected monoGain(gain = 1): GainNode {
    return this.own(
      new GainNode(this.ctx, { gain, channelCount: 1, channelCountMode: 'explicit' }),
    );
  }

  protected perChannel<T extends AudioNode>(create: (channel: number) => T): T[] {
    return Array.from({ length: this.channels }, (_, i) => create(i));
  }

  protected ramp(param: AudioParam, value: number): void {
    param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH);
  }
}

// --- MIDI → CV --------------------------------------------------------------

interface VoiceSlot {
  note: number | null;
  since: number;
  sustained: boolean;
}

export class MidiRuntime extends ModuleRuntime {
  private readonly pitch: ConstantSourceNode[];
  private readonly gate: ConstantSourceNode[];
  private readonly velocity: ConstantSourceNode[];
  private readonly bend: ConstantSourceNode;
  private readonly mod: ConstantSourceNode;
  private readonly slots: VoiceSlot[];
  /** Notes tenues dans l'ordre (mode mono : retour à la note précédente). */
  private readonly stack: number[] = [];
  private sustain = false;
  private bendValue = 0;
  private clock = 0;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    const constant = (offset = 0) => this.own(new ConstantSourceNode(this.ctx, { offset }));
    this.bend = constant();
    this.mod = constant();
    this.pitch = this.perChannel(() => constant());
    this.gate = this.perChannel(() => constant());
    this.velocity = this.perChannel(() => constant());
    const pitchOut = this.perChannel((i) => {
      const sum = this.monoGain();
      this.pitch[i].connect(sum);
      this.bend.connect(sum);
      return sum;
    });
    this.slots = Array.from({ length: channels }, () => ({
      note: null,
      since: 0,
      sustained: false,
    }));
    this.outputs.set('pitch', pitchOut);
    this.outputs.set('gate', this.gate);
    this.outputs.set('velocity', this.velocity);
    this.outputs.set(
      'mod',
      this.perChannel(() => this.mod),
    );
  }

  noteOn(note: number, velocity: number): void {
    const held = this.stack.indexOf(note);
    if (held >= 0) {
      this.stack.splice(held, 1);
    }
    this.stack.push(note);
    let index = this.slots.findIndex((s) => s.note === note);
    if (index < 0) {
      index = this.pickSlot();
    }
    this.play(index, note, velocity, true);
  }

  noteOff(note: number): void {
    const at = this.stack.indexOf(note);
    if (at >= 0) {
      this.stack.splice(at, 1);
    }
    const index = this.slots.findIndex((s) => s.note === note);
    if (index < 0) {
      return;
    }
    // Mono : legato vers la dernière note encore tenue.
    if (this.channels === 1 && this.stack.length > 0) {
      this.play(0, this.stack[this.stack.length - 1], null, false);
      return;
    }
    if (this.sustain) {
      this.slots[index].sustained = true;
      return;
    }
    this.release(index);
  }

  setSustain(down: boolean): void {
    this.sustain = down;
    if (!down) {
      this.slots.forEach((slot, i) => slot.sustained && this.release(i));
    }
  }

  /** @param value -1..1 */
  setPitchBend(value: number): void {
    this.bendValue = value;
    this.ramp(this.bend.offset, (value * (this.params['bend'] ?? 2)) / 12);
  }

  setModWheel(value: number): void {
    this.ramp(this.mod.offset, value);
  }

  allNotesOff(): void {
    this.stack.length = 0;
    this.slots.forEach((_, i) => this.release(i));
  }

  protected applyParam(key: string): void {
    if (key === 'bend') {
      this.setPitchBend(this.bendValue);
    }
  }

  private pickSlot(): number {
    const free = this.slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.note === null)
      .sort((a, b) => a.s.since - b.s.since);
    if (free.length) {
      return free[0].i;
    }
    // Vol de voix : la plus ancienne.
    return this.slots.reduce(
      (oldest, s, i) => (s.since < this.slots[oldest].since ? i : oldest),
      0,
    );
  }

  private play(index: number, note: number, velocity: number | null, retrigger: boolean): void {
    const now = this.ctx.currentTime;
    const slot = this.slots[index];
    const wasPlaying = slot.note !== null;
    slot.note = note;
    slot.since = ++this.clock;
    slot.sustained = false;
    this.pitch[index].offset.setValueAtTime((note - 60) / 12, now);
    if (velocity !== null) {
      this.velocity[index].offset.setValueAtTime(velocity, now);
    }
    if (retrigger) {
      const gate = this.gate[index].offset;
      gate.cancelScheduledValues(now);
      if (wasPlaying) {
        // Front descendant puis montant : l'enveloppe redémarre.
        gate.setValueAtTime(0, now);
        gate.setValueAtTime(1, now + RETRIGGER_GAP);
      } else {
        gate.setValueAtTime(1, now);
      }
    }
  }

  private release(index: number): void {
    const slot = this.slots[index];
    if (slot.note === null) {
      return;
    }
    slot.note = null;
    slot.sustained = false;
    slot.since = ++this.clock;
    const now = this.ctx.currentTime;
    this.gate[index].offset.cancelScheduledValues(now);
    this.gate[index].offset.setValueAtTime(0, now + RETRIGGER_GAP);
  }
}

// --- Sources ----------------------------------------------------------------

class VcoRuntime extends ModuleRuntime {
  private readonly oscs: OscillatorNode[];
  private readonly fm: GainNode[];

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.oscs = this.perChannel(() =>
      this.own(
        new OscillatorNode(this.ctx, {
          type: OSC_TYPES[params['wave']],
          frequency: this.frequency(),
        }),
      ),
    );
    this.oscs.forEach((osc) => (osc.detune.value = params['fine']));
    const pitch = this.perChannel((i) => {
      const input = this.monoGain(1200);
      input.connect(this.oscs[i].detune);
      return input;
    });
    this.fm = this.perChannel((i) => {
      const input = this.monoGain(params['fm'] * FM_RANGE);
      input.connect(this.oscs[i].detune);
      return input;
    });
    this.inputs.set('pitch', pitch);
    this.inputs.set('fm', this.fm);
    this.outputs.set('out', this.oscs);
  }

  private frequency(): number {
    return C4 * 2 ** (this.params['octave'] - 3);
  }

  protected applyParam(key: string, value: number): void {
    for (let i = 0; i < this.channels; i++) {
      switch (key) {
        case 'wave':
          this.oscs[i].type = OSC_TYPES[value];
          break;
        case 'octave':
          this.ramp(this.oscs[i].frequency, this.frequency());
          break;
        case 'fine':
          this.ramp(this.oscs[i].detune, value);
          break;
        case 'fm':
          this.ramp(this.fm[i].gain, value * FM_RANGE);
          break;
      }
    }
  }
}

function noiseBuffer(ctx: BaseAudioContext, pink: boolean): AudioBuffer {
  const length = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Filtre de Paul Kellet pour le bruit rose.
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (!pink) {
      data[i] = white;
      continue;
    }
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return buffer;
}

class NoiseRuntime extends ModuleRuntime {
  private readonly white: GainNode;
  private readonly pink: GainNode;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    const out = this.monoGain();
    this.white = this.monoGain();
    this.pink = this.monoGain();
    for (const [gain, pink] of [
      [this.white, false],
      [this.pink, true],
    ] as const) {
      const source = this.own(
        new AudioBufferSourceNode(this.ctx, { buffer: noiseBuffer(this.ctx, pink), loop: true }),
      );
      source.connect(gain).connect(out);
    }
    this.update();
    this.outputs.set('out', [out]);
  }

  private update(): void {
    const level = this.params['level'];
    const pink = this.params['color'] === 1;
    this.ramp(this.white.gain, pink ? 0 : level);
    this.ramp(this.pink.gain, pink ? level : 0);
  }

  protected applyParam(): void {
    this.update();
  }
}

class LfoRuntime extends ModuleRuntime {
  private readonly osc: OscillatorNode;
  private readonly bi: GainNode;
  private readonly uni: GainNode;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.osc = this.own(
      new OscillatorNode(this.ctx, { type: LFO_TYPES[params['wave']], frequency: params['rate'] }),
    );
    this.bi = this.monoGain(params['level']);
    this.uni = this.monoGain(params['level']);
    this.osc.connect(this.bi);
    // Unipolaire : (osc + 1) / 2.
    const half = this.monoGain(0.5);
    const offset = this.own(new ConstantSourceNode(this.ctx, { offset: 0.5 }));
    this.osc.connect(half).connect(this.uni);
    offset.connect(this.uni);
    this.outputs.set('out', [this.bi]);
    this.outputs.set('uni', [this.uni]);
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'wave':
        this.osc.type = LFO_TYPES[value];
        break;
      case 'rate':
        this.ramp(this.osc.frequency, value);
        break;
      case 'level':
        this.ramp(this.bi.gain, value);
        this.ramp(this.uni.gain, value);
        break;
    }
  }
}

class AnalogInRuntime extends ModuleRuntime {
  private readonly out: GainNode;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.out = this.own(new GainNode(this.ctx, { gain: params['level'] * ANALOG_IN_GAIN }));
    env.analogBus.connect(this.out);
    this.outputs.set('out', [this.out]);
  }

  override dispose(): void {
    this.env.analogBus.disconnect(this.out);
    super.dispose();
  }

  protected applyParam(_key: string, value: number): void {
    this.ramp(this.out.gain, value * ANALOG_IN_GAIN);
  }
}

// --- Traitement -------------------------------------------------------------

class VcfRuntime extends ModuleRuntime {
  private readonly filters: BiquadFilterNode[];
  private readonly cv: GainNode[];

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.filters = this.perChannel(() =>
      this.own(
        new BiquadFilterNode(this.ctx, {
          type: FILTER_TYPES[params['type']],
          frequency: params['cutoff'],
          Q: params['resonance'],
        }),
      ),
    );
    const input = this.perChannel((i) => {
      const node = this.monoGain();
      node.connect(this.filters[i]);
      return node;
    });
    this.cv = this.perChannel((i) => {
      const node = this.monoGain(params['cvAmount'] * FILTER_CV_RANGE);
      node.connect(this.filters[i].detune);
      return node;
    });
    const key = this.perChannel((i) => {
      const node = this.monoGain(1200);
      node.connect(this.filters[i].detune);
      return node;
    });
    this.inputs.set('in', input);
    this.inputs.set('cv', this.cv);
    this.inputs.set('pitch', key);
    this.outputs.set('out', this.filters);
  }

  protected applyParam(key: string, value: number): void {
    for (let i = 0; i < this.channels; i++) {
      const filter = this.filters[i];
      switch (key) {
        case 'type':
          filter.type = FILTER_TYPES[value];
          break;
        case 'cutoff':
          this.ramp(filter.frequency, value);
          break;
        case 'resonance':
          this.ramp(filter.Q, value);
          break;
        case 'cvAmount':
          this.ramp(this.cv[i].gain, value * FILTER_CV_RANGE);
          break;
      }
    }
  }
}

class VcaRuntime extends ModuleRuntime {
  private readonly amps: GainNode[];
  private readonly cv: GainNode[];

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.amps = this.perChannel(() => this.monoGain(params['gain']));
    this.cv = this.perChannel((i) => {
      const node = this.monoGain(params['cvAmount']);
      node.connect(this.amps[i].gain);
      return node;
    });
    this.inputs.set('in', this.amps);
    this.inputs.set('cv', this.cv);
    this.outputs.set('out', this.amps);
  }

  protected applyParam(key: string, value: number): void {
    for (let i = 0; i < this.channels; i++) {
      this.ramp(key === 'gain' ? this.amps[i].gain : this.cv[i].gain, value);
    }
  }
}

class MixerRuntime extends ModuleRuntime {
  private readonly levels: GainNode[][];
  private readonly sums: GainNode[];

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.sums = this.perChannel(() => this.monoGain(params['master']));
    this.levels = [1, 2, 3, 4].map((n) => {
      const gains = this.perChannel((i) => {
        const gain = this.monoGain(params[`level${n}`]);
        gain.connect(this.sums[i]);
        return gain;
      });
      this.inputs.set(`in${n}`, gains);
      return gains;
    });
    this.outputs.set('out', this.sums);
  }

  protected applyParam(key: string, value: number): void {
    const gains = key === 'master' ? this.sums : this.levels[Number(key.slice(5)) - 1];
    gains?.forEach((g) => this.ramp(g.gain, value));
  }
}

class WorkletRuntime extends ModuleRuntime {
  protected readonly nodes: AudioWorkletNode[];

  constructor(
    env: RuntimeEnv,
    channels: number,
    params: Record<string, number>,
    processor: string,
    shape: { inputs: string[]; outputs: string[] },
  ) {
    super(env, channels, params);
    this.nodes = this.perChannel(() =>
      this.own(
        new AudioWorkletNode(this.ctx, processor, {
          numberOfInputs: shape.inputs.length,
          numberOfOutputs: shape.outputs.length,
          outputChannelCount: shape.outputs.map(() => 1),
          channelCount: 1,
          channelCountMode: 'explicit',
        }),
      ),
    );
    shape.inputs.forEach((port, index) =>
      this.inputs.set(
        port,
        this.nodes.map((node) => {
          const input = this.monoGain();
          input.connect(node, 0, index);
          return input;
        }),
      ),
    );
    shape.outputs.forEach((port, index) =>
      this.outputs.set(
        port,
        this.nodes.map((node) => {
          const output = this.monoGain();
          node.connect(output, index);
          return output;
        }),
      ),
    );
    // Chrome ne calcule un AudioWorkletNode que s'il mène à la sortie : un
    // puits silencieux le fait tourner même non câblé (pas du séquenceur,
    // enveloppe qui continue sa phase de release…).
    const sink = this.monoGain(0);
    sink.connect(env.master);
    this.nodes.forEach((node) => node.connect(sink, 0));
    for (const [key, value] of Object.entries(params)) {
      this.applyParam(key, value);
    }
  }

  protected applyParam(key: string, value: number): void {
    for (const node of this.nodes) {
      const param = node.parameters.get(key);
      if (param) {
        param.setValueAtTime(this.workletValue(key, value), this.ctx.currentTime);
      }
    }
  }

  protected workletValue(_key: string, value: number): number {
    return value;
  }

  override setConnectedInputs(ports: ReadonlySet<string>): void {
    for (const node of this.nodes) {
      node.port.postMessage({ connected: [...ports] });
    }
  }
}

class SequencerRuntime extends WorkletRuntime {
  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params, 'modular-sequencer', {
      inputs: ['clock', 'reset'],
      outputs: ['pitch', 'gate'],
    });
    this.nodes[0].port.onmessage = (event: MessageEvent<{ step: number; time: number }>) =>
      this.schedule(event.data.step, event.data.time);
  }

  private readonly pending = new Set<ReturnType<typeof setTimeout>>();

  /**
   * Le worklet calcule le son en avance sur ce qui sort des haut-parleurs
   * (latence de sortie : souvent 100-300 ms sur Android, plus en Bluetooth).
   * La LED attend donc l'instant où le pas est réellement entendu.
   */
  private schedule(step: number, time: number): void {
    const ctx = this.env.ctx;
    const stamp = ctx.getOutputTimestamp?.();
    let delayMs: number;
    if (stamp?.contextTime && stamp.performanceTime) {
      delayMs = (time - stamp.contextTime) * 1000 + (stamp.performanceTime - performance.now());
    } else {
      delayMs = (time - ctx.currentTime + ctx.baseLatency + (ctx.outputLatency || 0)) * 1000;
    }
    if (delayMs <= 1) {
      this.env.onStep(step);
      return;
    }
    const id = setTimeout(() => {
      this.pending.delete(id);
      this.env.onStep(step);
    }, delayMs);
    this.pending.add(id);
  }

  protected override workletValue(key: string, value: number): number {
    // LENGTH est un sélecteur : index 0 = 1 pas.
    return key === 'length' ? value + 1 : value;
  }

  override dispose(): void {
    this.nodes[0].port.onmessage = null;
    for (const id of this.pending) {
      clearTimeout(id);
    }
    this.pending.clear();
    super.dispose();
  }
}

class SampleHoldRuntime extends WorkletRuntime {
  private readonly level: GainNode;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params, 'modular-sample-hold', {
      inputs: ['in', 'trig'],
      outputs: ['held'],
    });
    this.level = this.monoGain(params['level']);
    this.output('held', 0)!.connect(this.level);
    this.outputs.set('out', [this.level]);
  }

  protected override applyParam(key: string, value: number): void {
    if (key === 'level' && this.level) {
      this.ramp(this.level.gain, value);
    }
  }
}

class DelayRuntime extends ModuleRuntime {
  private readonly delay: DelayNode;
  private readonly feedback: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    const input = this.monoGain();
    const out = this.monoGain();
    this.delay = this.own(
      new DelayNode(this.ctx, { maxDelayTime: 2.5, delayTime: params['time'] }),
    );
    this.feedback = this.monoGain(params['feedback']);
    this.dry = this.monoGain(1 - params['mix']);
    this.wet = this.monoGain(params['mix']);
    input.connect(this.dry).connect(out);
    input.connect(this.delay).connect(this.wet).connect(out);
    this.delay.connect(this.feedback).connect(this.delay);
    this.inputs.set('in', [input]);
    this.outputs.set('out', [out]);
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'time':
        this.delay.delayTime.setTargetAtTime(value, this.ctx.currentTime, 0.05);
        break;
      case 'feedback':
        this.ramp(this.feedback.gain, value);
        break;
      case 'mix':
        this.ramp(this.dry.gain, 1 - value);
        this.ramp(this.wet.gain, value);
        break;
    }
  }
}

function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.round(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
  }
  return buffer;
}

class ReverbRuntime extends ModuleRuntime {
  private readonly convolver: ConvolverNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    const input = this.monoGain();
    const out = this.own(new GainNode(this.ctx));
    this.convolver = this.own(
      new ConvolverNode(this.ctx, { buffer: impulse(this.ctx, params['size']) }),
    );
    this.dry = this.monoGain(1 - params['mix']);
    this.wet = this.own(new GainNode(this.ctx, { gain: params['mix'] }));
    input.connect(this.dry).connect(out);
    input.connect(this.convolver).connect(this.wet).connect(out);
    this.inputs.set('in', [input]);
    this.outputs.set('out', [out]);
  }

  protected applyParam(key: string, value: number): void {
    if (key === 'mix') {
      this.ramp(this.dry.gain, 1 - value);
      this.ramp(this.wet.gain, value);
      return;
    }
    // Recalcul de la réponse impulsionnelle, une fois le geste terminé.
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.convolver.buffer = impulse(this.ctx, value)), 150);
  }

  override dispose(): void {
    clearTimeout(this.timer);
    super.dispose();
  }
}

class AdsrRuntime extends WorkletRuntime {
  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params, 'modular-adsr', { inputs: ['gate'], outputs: ['env'] });
  }
}

// --- Sorties ----------------------------------------------------------------

export class ScopeRuntime extends ModuleRuntime {
  readonly analyser: AnalyserNode;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.analyser = this.own(
      new AnalyserNode(this.ctx, {
        // Tampon maximal : TIME va jusqu'à 0,5 s (0,68 s à 48 kHz).
        fftSize: 32768,
        channelCount: 1,
        channelCountMode: 'explicit',
      }),
    );
    // Gain nul vers la sortie : garantit que l'analyseur est bien calculé.
    this.analyser.connect(this.monoGain(0)).connect(env.master);
    this.inputs.set('in', [this.analyser]);
  }

  protected applyParam(): void {
    /* TIME et SCALE n'agissent que sur l'affichage */
  }
}

class OutputRuntime extends ModuleRuntime {
  private readonly left: GainNode;
  private readonly merger: ChannelMergerNode;
  private readonly volume: GainNode;
  private mirrored = false;

  constructor(env: RuntimeEnv, channels: number, params: Record<string, number>) {
    super(env, channels, params);
    this.left = this.monoGain();
    const right = this.monoGain();
    this.merger = this.own(new ChannelMergerNode(this.ctx, { numberOfInputs: 2 }));
    this.volume = this.own(new GainNode(this.ctx, { gain: params['volume'] ** 2 }));
    this.left.connect(this.merger, 0, 0);
    right.connect(this.merger, 0, 1);
    this.merger.connect(this.volume).connect(env.master);
    this.inputs.set('left', [this.left]);
    this.inputs.set('right', [right]);
    this.setConnectedInputs(new Set());
  }

  override setConnectedInputs(ports: ReadonlySet<string>): void {
    // R libre : L est envoyé des deux côtés.
    const mirror = !ports.has('right');
    if (mirror !== this.mirrored) {
      this.mirrored = mirror;
      if (mirror) {
        this.left.connect(this.merger, 0, 1);
      } else {
        this.left.disconnect(this.merger, 0, 1);
      }
    }
  }

  protected applyParam(_key: string, value: number): void {
    this.ramp(this.volume.gain, value ** 2);
  }
}

type RuntimeFactory = new (
  env: RuntimeEnv,
  channels: number,
  params: Record<string, number>,
) => ModuleRuntime;

export const RUNTIMES: Readonly<Record<ModuleKind, RuntimeFactory>> = {
  midi: MidiRuntime,
  vco: VcoRuntime,
  noise: NoiseRuntime,
  vcf: VcfRuntime,
  vca: VcaRuntime,
  adsr: AdsrRuntime,
  lfo: LfoRuntime,
  mixer: MixerRuntime,
  delay: DelayRuntime,
  reverb: ReverbRuntime,
  seq: SequencerRuntime,
  sh: SampleHoldRuntime,
  scope: ScopeRuntime,
  analog: AnalogInRuntime,
  output: OutputRuntime,
};

/** Nombre de pas du séquenceur (réexport pour l'UI). */
export { SEQ_STEPS };
