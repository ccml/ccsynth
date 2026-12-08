/**
 * Processeurs AudioWorklet du synthé modulaire : enveloppe ADSR,
 * échantillonneur-bloqueur et séquenceur 8 pas. Les gates sont des signaux
 * audio (front montant au-dessus de 0.5) : n'importe quelle sortie peut
 * déclencher une enveloppe ou faire avancer le séquenceur.
 */

const THRESHOLD = 0.5;

/**
 * Les entrées passent par des noeuds toujours branchés : le thread principal
 * indique donc lui-même quelles entrées sont réellement câblées.
 */
const listenConnections = (processor) => {
  processor.connected = new Set();
  processor.port.onmessage = (event) => {
    processor.connected = new Set(event.data.connected);
  };
};

/** Coefficient d'approche exponentielle : ~99 % de la cible en `seconds`. */
const coefficient = (seconds) => Math.exp(-4.6 / Math.max(1, seconds * sampleRate));

class AdsrProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'attack',
        defaultValue: 0.01,
        minValue: 0.001,
        maxValue: 10,
        automationRate: 'k-rate',
      },
      { name: 'decay', defaultValue: 0.3, minValue: 0.001, maxValue: 10, automationRate: 'k-rate' },
      { name: 'sustain', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      {
        name: 'release',
        defaultValue: 0.4,
        minValue: 0.001,
        maxValue: 20,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.stage = 'idle';
    this.level = 0;
    this.gate = false;
  }

  process(inputs, outputs, parameters) {
    const gateIn = inputs[0][0];
    const out = outputs[0][0];
    const attackStep = 1 / Math.max(1, parameters.attack[0] * sampleRate);
    const decayCoef = coefficient(parameters.decay[0]);
    const releaseCoef = coefficient(parameters.release[0]);
    const sustain = parameters.sustain[0];

    for (let i = 0; i < out.length; i++) {
      const high = gateIn ? gateIn[i] > THRESHOLD : false;
      if (high && !this.gate) {
        this.stage = 'attack';
      } else if (!high && this.gate) {
        this.stage = 'release';
      }
      this.gate = high;

      switch (this.stage) {
        case 'attack':
          this.level += attackStep;
          if (this.level >= 1) {
            this.level = 1;
            this.stage = 'decay';
          }
          break;
        case 'decay':
          this.level = sustain + (this.level - sustain) * decayCoef;
          break;
        case 'release':
          this.level *= releaseCoef;
          if (this.level < 1e-5) {
            this.level = 0;
            this.stage = 'idle';
          }
          break;
      }
      out[i] = this.level;
    }
    return true;
  }
}

class SampleHoldProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.value = 0;
    this.trig = false;
    listenConnections(this);
  }

  process(inputs, outputs) {
    const source = this.connected.has('in') ? inputs[0][0] : undefined;
    const trig = inputs[1][0];
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      const high = trig ? trig[i] > THRESHOLD : false;
      if (high && !this.trig) {
        // Entrée libre : bruit interne (valeurs aléatoires -1..1).
        this.value = source ? source[i] : Math.random() * 2 - 1;
      }
      this.trig = high;
      out[i] = this.value;
    }
    return true;
  }
}

const STEPS = 8;

class SequencerProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const steps = Array.from({ length: STEPS }, (_, i) => ({
      name: `step${i}`,
      defaultValue: 0,
      minValue: -24,
      maxValue: 24,
      automationRate: 'k-rate',
    }));
    // Pas actif (1) ou muet (0) : un pas muet avance sans envoyer de GATE.
    const enabled = Array.from({ length: STEPS }, (_, i) => ({
      name: `on${i}`,
      defaultValue: 1,
      minValue: 0,
      maxValue: 1,
      automationRate: 'k-rate',
    }));
    return [
      ...steps,
      ...enabled,
      { name: 'tempo', defaultValue: 120, minValue: 1, maxValue: 600, automationRate: 'k-rate' },
      { name: 'gate', defaultValue: 0.5, minValue: 0.01, maxValue: 0.99, automationRate: 'k-rate' },
      { name: 'length', defaultValue: 8, minValue: 1, maxValue: STEPS, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.step = -1;
    this.phase = 1;
    this.clock = false;
    this.reset = false;
    listenConnections(this);
  }

  /**
   * Signale le pas au thread principal avec son instant audio exact
   * (`currentTime` du bloc + position de l'échantillon), pour que la LED
   * s'allume quand le pas sort des haut-parleurs et non quand il est calculé.
   */
  notify(sample) {
    this.port.postMessage({ step: this.step, time: currentTime + sample / sampleRate });
  }

  advance(length, sample) {
    this.step = (this.step + 1) % length;
    this.notify(sample);
  }

  process(inputs, outputs, parameters) {
    const clockIn = this.connected.has('clock') ? inputs[0][0] : undefined;
    const resetIn = inputs[1][0];
    const pitchOut = outputs[0][0];
    const gateOut = outputs[1][0];
    const length = Math.round(parameters.length[0]);
    const gateLength = parameters.gate[0];
    // Pas de croche : deux pas par temps.
    const increment = ((parameters.tempo[0] / 60) * 2) / sampleRate;

    for (let i = 0; i < pitchOut.length; i++) {
      const resetHigh = resetIn ? resetIn[i] > THRESHOLD : false;
      if (resetHigh && !this.reset) {
        this.step = -1;
        this.phase = 1;
      }
      this.reset = resetHigh;

      let gate;
      if (clockIn) {
        // Horloge externe : chaque front montant avance d'un pas.
        const high = clockIn[i] > THRESHOLD;
        if (high && !this.clock) {
          this.advance(length, i);
        }
        this.clock = high;
        gate = high;
      } else {
        this.phase += increment;
        if (this.phase >= 1) {
          this.phase -= Math.floor(this.phase);
          this.advance(length, i);
        }
        gate = this.phase < gateLength;
      }
      if (this.step >= length) {
        this.step = 0;
        this.notify(i);
      }
      const semitones = this.step < 0 ? 0 : Math.round(parameters[`step${this.step}`][0]);
      pitchOut[i] = semitones / 12;
      const active = this.step >= 0 && parameters[`on${this.step}`][0] >= 0.5;
      gateOut[i] = gate && active ? 1 : 0;
    }
    return true;
  }
}

registerProcessor('modular-adsr', AdsrProcessor);
registerProcessor('modular-sample-hold', SampleHoldProcessor);
registerProcessor('modular-sequencer', SequencerProcessor);
