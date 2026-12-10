import { Injectable, computed, inject, signal } from '@angular/core';
import { AudioContextService } from '../audio/audio-context.service';
import {
  LoopGrid,
  clampBeatsPerBar,
  clampBpm,
  formatBars,
  gridSamples,
  isLoopGrid,
  loopBars,
} from './looper-tempo';

export type LooperState = 'empty' | 'recording' | 'playing' | 'overdubbing' | 'stopped';
export type LooperCommand = 'recStop' | 'arm' | 'playStop' | 'restart' | 'undo' | 'clear';

interface LooperReport {
  readonly state: LooperState;
  readonly position: number;
  readonly length: number;
  readonly capacity: number;
  readonly canUndo: boolean;
  readonly layers: number;
  readonly armed: boolean;
  readonly finishing: boolean;
}

/** Durée maximale d'une boucle (s). */
const MAX_SECONDS = 60;
const STORAGE_KEY = 'ccsynth.looper';

interface LooperSettings {
  readonly level: number;
  readonly feedback: number;
  /** Tempo de la grille (BPM). */
  readonly bpm: number;
  readonly beatsPerBar: number;
  readonly grid: LoopGrid;
}

const DEFAULT_SETTINGS: LooperSettings = {
  level: 1,
  feedback: 1,
  bpm: 120,
  beatsPerBar: 4,
  grid: 'beat',
};

function loadSettings(): LooperSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<LooperSettings>;
    return {
      level: typeof raw.level === 'number' ? raw.level : DEFAULT_SETTINGS.level,
      feedback: typeof raw.feedback === 'number' ? raw.feedback : DEFAULT_SETTINGS.feedback,
      bpm: typeof raw.bpm === 'number' ? clampBpm(raw.bpm) : DEFAULT_SETTINGS.bpm,
      beatsPerBar:
        typeof raw.beatsPerBar === 'number'
          ? clampBeatsPerBar(raw.beatsPerBar)
          : DEFAULT_SETTINGS.beatsPerBar,
      grid: isLoopGrid(raw.grid) ? raw.grid : DEFAULT_SETTINGS.grid,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const EMPTY: LooperReport = {
  state: 'empty',
  position: 0,
  length: 0,
  capacity: 1,
  canUndo: false,
  layers: 0,
  armed: false,
  finishing: false,
};

/**
 * Looper global : boucle la somme des deux synthés (voir AudioContextService).
 * Le traitement audio vit dans l'AudioWorklet `looper` ; ce service relaie
 * les commandes et expose l'état sous forme de signaux.
 */
@Injectable({ providedIn: 'root' })
export class LooperService {
  private readonly audio = inject(AudioContextService);
  private node?: AudioWorkletNode;
  private sampleRate = 48000;

  private readonly report = signal<LooperReport>(EMPTY);
  private readonly settings = signal<LooperSettings>(loadSettings());

  readonly ready = signal(false);
  readonly state = computed(() => this.report().state);
  readonly canUndo = computed(() => this.report().canUndo);
  /** Couches empilées (boucle de base comprise). */
  readonly layers = computed(() => this.report().layers);
  /** Nouvelle couche préparée, en attente de REC. */
  readonly armed = computed(() => this.report().armed);
  readonly level = computed(() => this.settings().level);
  readonly feedback = computed(() => this.settings().feedback);
  readonly bpm = computed(() => this.settings().bpm);
  readonly beatsPerBar = computed(() => this.settings().beatsPerBar);
  readonly grid = computed(() => this.settings().grid);
  /** Fin de première prise demandée, en attente de la fin de la grille. */
  readonly finishing = computed(() => this.report().finishing);
  /** Longueur en mesures (« 4 mes. ») si la boucle tombe juste sur le tempo. */
  readonly barsLabel = computed(() => {
    const { bpm, beatsPerBar, grid } = this.settings();
    const r = this.report();
    if (grid === 'free' || r.state === 'recording') {
      return null;
    }
    return formatBars(loopBars(r.length, bpm, beatsPerBar, this.sampleRate), beatsPerBar);
  });
  /** Avancement dans la boucle (0..1) ; en enregistrement, remplissage de la mémoire. */
  readonly progress = computed(() => {
    const r = this.report();
    if (r.state === 'recording') {
      return r.length / r.capacity;
    }
    return r.length > 0 ? r.position / r.length : 0;
  });
  /** Longueur de la boucle (s). */
  readonly seconds = computed(() => this.report().length / this.sampleRate);

  /** Doit être appelé après le démarrage de l'audio (geste utilisateur). */
  async start(): Promise<void> {
    const ctx = await this.audio.start();
    if (this.node || !this.audio.workletsReady()) {
      return;
    }
    this.sampleRate = ctx.sampleRate;
    const { level, feedback } = this.settings();
    this.node = new AudioWorkletNode(ctx, 'looper', {
      // 0 : synthés ; 1 : entrée audio externe (compensée en latence).
      numberOfInputs: 2,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      parameterData: { level, feedback },
      processorOptions: { maxSeconds: MAX_SECONDS },
    });
    this.node.port.onmessage = (event: MessageEvent<LooperReport>) => this.report.set(event.data);
    this.sendGrid();
    this.audio.mixBus!.connect(this.node, 0, 0);
    this.audio.externalBus!.connect(this.node, 0, 1);
    this.node.connect(this.audio.outputBus!);
    this.ready.set(true);
  }

  send(type: LooperCommand): void {
    this.node?.port.postMessage({ type });
  }

  setLevel(level: number): void {
    this.update({ level });
  }

  setFeedback(feedback: number): void {
    this.update({ feedback });
  }

  /** Retard de l'entrée externe à compenser (s). */
  setInputLatency(seconds: number): void {
    this.node?.port.postMessage({
      type: 'inputLatency',
      samples: Math.max(0, Math.round(seconds * this.sampleRate)),
    });
  }

  setBpm(bpm: number): void {
    this.update({ bpm: clampBpm(bpm) });
  }

  setBeatsPerBar(beatsPerBar: number): void {
    this.update({ beatsPerBar: clampBeatsPerBar(beatsPerBar) });
  }

  setGrid(grid: LoopGrid): void {
    this.update({ grid });
  }

  /** Transmet la grille au worklet (elle s'applique à la prochaine première prise). */
  private sendGrid(): void {
    const { grid, bpm, beatsPerBar } = this.settings();
    this.node?.port.postMessage({
      type: 'grid',
      samples: gridSamples(grid, bpm, beatsPerBar, this.sampleRate),
    });
  }

  private update(change: Partial<LooperSettings>): void {
    const next = { ...this.settings(), ...change };
    this.settings.set(next);
    if (this.node) {
      const now = this.node.context.currentTime;
      this.node.parameters.get('level')!.setTargetAtTime(next.level, now, 0.02);
      this.node.parameters.get('feedback')!.setValueAtTime(next.feedback, now);
      this.sendGrid();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
  }
}
