import { Injectable, computed, inject, signal } from '@angular/core';
import { LooperService } from '../looper/looper.service';
import {
  AudioInputSettings,
  MAX_INPUT_GAIN,
  MAX_OFFSET_MS,
  MIN_OFFSET_MS,
  autoLatency,
  inputCompensation,
  parseInputSettings,
} from './audio-input';
import { AudioContextService } from './audio-context.service';

export type AudioInputStatus = 'off' | 'pending' | 'on' | 'denied' | 'unsupported' | 'error';

export interface AudioInputDevice {
  readonly id: string;
  readonly label: string;
}

const STORAGE_KEY = 'ccsynth.audio-input';
/** Période du vu-mètre (ms). */
const METER_MS = 50;
/** Durée d'affichage de la saturation (ms). */
const CLIP_HOLD_MS = 1000;

interface Chain {
  readonly stream: MediaStream;
  readonly source: MediaStreamAudioSourceNode;
  readonly gain: GainNode;
  readonly monitor: GainNode;
  readonly analyser: AnalyserNode;
  readonly meter: ReturnType<typeof setInterval>;
}

/**
 * Entrée audio externe (micro, carte son USB) enregistrée par le looper.
 * Les traitements « visio » du navigateur (annulation d'écho, réduction de
 * bruit, gain automatique) sont coupés ; l'entrée n'est envoyée aux
 * haut-parleurs que si l'écoute est activée (larsen avec un micro).
 */
@Injectable({ providedIn: 'root' })
export class AudioInputService {
  private readonly audio = inject(AudioContextService);
  private readonly looper = inject(LooperService);
  private chain?: Chain;
  private clipUntil = 0;
  private inputLatency = 0;

  private readonly _status = signal<AudioInputStatus>(
    typeof navigator !== 'undefined' && 'getUserMedia' in (navigator.mediaDevices ?? {})
      ? 'off'
      : 'unsupported',
  );
  private readonly _devices = signal<readonly AudioInputDevice[]>([]);
  private readonly _settings = signal<AudioInputSettings>(this.load());
  private readonly _level = signal(0);
  private readonly _clip = signal(false);
  private readonly _autoMs = signal<number | null>(null);

  readonly status = this._status.asReadonly();
  readonly devices = this._devices.asReadonly();
  readonly settings = this._settings.asReadonly();
  /** Crête du signal d'entrée (0..1), après le gain. */
  readonly level = this._level.asReadonly();
  /** Saturation récente. */
  readonly clip = this._clip.asReadonly();
  /** Part automatique de la compensation (ms), connue une fois l'entrée active. */
  readonly autoMs = this._autoMs.asReadonly();
  readonly on = computed(() => this._status() === 'on');
  readonly maxGain = MAX_INPUT_GAIN;
  readonly minOffset = MIN_OFFSET_MS;
  readonly maxOffset = MAX_OFFSET_MS;

  constructor() {
    navigator.mediaDevices?.addEventListener?.('devicechange', () => void this.refreshDevices());
  }

  /** À l'allumage : réactive l'entrée si elle l'était à la dernière session. */
  async restore(): Promise<void> {
    if (this._settings().enabled) {
      await this.enable();
    }
  }

  async toggle(): Promise<void> {
    if (this.chain || this._status() === 'pending') {
      this.disable();
    } else {
      await this.enable();
    }
  }

  async enable(): Promise<void> {
    if (this._status() === 'unsupported' || this._status() === 'pending' || this.chain) {
      return;
    }
    const ctx = await this.audio.start();
    const bus = this.audio.externalBus;
    const output = this.audio.outputBus;
    if (!bus || !output) {
      return;
    }
    this._status.set('pending');
    const { deviceId } = this._settings();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          // Traitements pensés pour la voix en visio : ils abîment un instrument.
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: 2 },
        },
      });
    } catch (error) {
      const name = (error as DOMException)?.name;
      if (name === 'OverconstrainedError' && deviceId) {
        // Périphérique débranché : on repart sur celui par défaut.
        this._status.set('off');
        this.update({ deviceId: null });
        return this.enable();
      }
      this._status.set(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error');
      return;
    }

    const settings = this._settings();
    const source = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
    const gain = new GainNode(ctx, { gain: settings.gain });
    const monitor = new GainNode(ctx, { gain: settings.monitor ? 1 : 0 });
    const analyser = new AnalyserNode(ctx, { fftSize: 1024 });
    source.connect(gain);
    gain.connect(bus);
    gain.connect(analyser);
    gain.connect(monitor).connect(output);
    const meter = setInterval(() => this.measure(), METER_MS);
    this.chain = { stream, source, gain, monitor, analyser, meter };

    const track = stream.getAudioTracks()[0];
    const trackLatency = (track?.getSettings() as MediaTrackSettings & { latency?: number })?.latency;
    this.inputLatency = typeof trackLatency === 'number' ? trackLatency : 0;
    track?.addEventListener('ended', () => this.disable(false));
    this.applyLatency();

    this._status.set('on');
    this.update({ enabled: true });
    await this.refreshDevices();
  }

  /** @param remember false si l'entrée s'est coupée d'elle-même (périphérique débranché). */
  disable(remember = true): void {
    const chain = this.chain;
    this.chain = undefined;
    if (chain) {
      clearInterval(chain.meter);
      chain.stream.getTracks().forEach((t) => t.stop());
      chain.source.disconnect();
      chain.gain.disconnect();
      chain.monitor.disconnect();
    }
    this._level.set(0);
    this._clip.set(false);
    if (this._status() !== 'unsupported') {
      this._status.set('off');
    }
    if (remember) {
      this.update({ enabled: false });
    }
  }

  async selectDevice(deviceId: string | null): Promise<void> {
    this.update({ deviceId });
    if (this.chain) {
      this.disable(false);
      await this.enable();
    }
  }

  setGain(gain: number): void {
    const value = Math.min(MAX_INPUT_GAIN, Math.max(0, gain));
    this.update({ gain: value });
    this.ramp(this.chain?.gain, value);
  }

  setMonitor(monitor: boolean): void {
    this.update({ monitor });
    this.ramp(this.chain?.monitor, monitor ? 1 : 0);
  }

  setOffset(offsetMs: number): void {
    this.update({ offsetMs: Math.min(MAX_OFFSET_MS, Math.max(MIN_OFFSET_MS, Math.round(offsetMs))) });
    this.applyLatency();
  }

  /** Total de la compensation appliquée (ms). */
  readonly totalMs = computed(() => {
    const auto = this._autoMs();
    return auto === null ? null : Math.max(0, Math.round(auto + this._settings().offsetMs));
  });

  private applyLatency(): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.chain) {
      return;
    }
    const latencies = {
      base: ctx.baseLatency,
      output: ctx.outputLatency,
      input: this.inputLatency,
    };
    this._autoMs.set(Math.round(autoLatency(latencies) * 1000));
    this.looper.setInputLatency(inputCompensation(latencies, this._settings().offsetMs));
  }

  private measure(): void {
    const analyser = this.chain?.analyser;
    if (!analyser) {
      return;
    }
    const data = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const x of data) {
      peak = Math.max(peak, Math.abs(x));
    }
    // Retombée douce de l'affichage.
    this._level.set(Math.max(peak, this._level() * 0.8));
    const now = performance.now();
    if (peak >= 0.99) {
      this.clipUntil = now + CLIP_HOLD_MS;
    }
    this._clip.set(now < this.clipUntil);
    // La latence de sortie peut changer (casque branché…) : on la réévalue.
    this.applyLatency();
  }

  private async refreshDevices(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    let n = 0;
    this._devices.set(
      all
        .filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== '')
        .map((d) => ({ id: d.deviceId, label: d.label || `Entrée ${++n}` })),
    );
  }

  private ramp(node: GainNode | undefined, value: number): void {
    if (node) {
      node.gain.setTargetAtTime(value, node.context.currentTime, 0.02);
    }
  }

  private update(change: Partial<AudioInputSettings>): void {
    const next = { ...this._settings(), ...change };
    this._settings.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
  }

  private load(): AudioInputSettings {
    try {
      return parseInputSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
    } catch {
      return parseInputSettings(null);
    }
  }
}
