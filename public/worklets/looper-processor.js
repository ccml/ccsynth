/**
 * Looper stéréo façon pédale. Il capte la somme des synthés (signal sec) et
 * ne renvoie que la boucle : le jeu en direct passe à côté, il n'est donc
 * jamais doublé.
 *
 * Deux entrées :
 *   0 : les synthés, captés à l'instant où ils sont produits (aucun retard) ;
 *   1 : l'entrée audio externe (micro, carte son). Elle arrive en retard de
 *       l'aller-retour carte son (sortie + entrée) : elle est écrite
 *       `extDelay` échantillons plus tôt dans la boucle pour rester calée.
 *
 * États : empty → recording → playing ⇄ overdubbing, stopped.
 * Commandes (port.postMessage({ type })) :
 *   recStop : lance / termine un enregistrement. Boucle vide : première prise.
 *             Couche préparée (arm) : enregistre cette couche par-dessus.
 *             Sinon, sur une boucle existante : l'efface et recommence.
 *   arm     : prépare (ou annule) une nouvelle couche, sans enregistrer
 *   playStop: joue ⇄ arrêt (une prise en cours est fermée puis jouée)
 *   restart : repart du début de la boucle (relance si arrêtée, ré-enregistre si en prise)
 *   undo    : retire la couche du dessus de la pile (plusieurs niveaux) ;
 *             sur la boucle de base, efface tout (retour à zéro)
 *   clear
 *   { type: 'inputLatency', samples } : compensation de l'entrée externe
 *   { type: 'grid', samples } : grille de quantisation de la première prise
 *             (0 = libre). La longueur est arrondie au multiple le plus proche :
 *             en avance, la prise continue jusqu'à la fin de la grille ; en
 *             retard, l'excédent est rogné et la boucle repart en mesure.
 * Le processeur renvoie son état ~30 fois par seconde.
 */

/** Fondu enchaîné à la jointure de la boucle (s). */
const SEAM_SECONDS = 0.008;
/** Fondu de sortie à l'arrêt / au départ (s). */
const RAMP_SECONDS = 0.005;
/** Mémoire des couches annulables, en multiple de la durée maximale. */
const HISTORY_FACTOR = 2;
/** Nombre maximal de couches annulables. */
const MAX_UNDO = 32;
/** Période des rapports d'état (s). */
const REPORT_SECONDS = 1 / 30;

class LooperProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'level', defaultValue: 1, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      // Part de l'ancienne couche conservée à chaque overdub.
      { name: 'feedback', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    const seconds = options?.processorOptions?.maxSeconds ?? 60;
    this.capacity = Math.floor(seconds * sampleRate);
    this.buffers = [new Float32Array(this.capacity), new Float32Array(this.capacity)];
    // Historique : instantanés de la boucle avant chaque couche, rangés dans
    // des emplacements d'une réserve allouée une fois pour toutes (pas
    // d'allocation pendant le jeu). Plus la boucle est courte, plus il y a
    // d'emplacements, donc de niveaux d'annulation.
    this.history = [
      new Float32Array(this.capacity * HISTORY_FACTOR),
      new Float32Array(this.capacity * HISTORY_FACTOR),
    ];
    /** Emplacements occupés, de la plus ancienne couche à la plus récente. */
    this.undoStack = [];
    this.nextSlot = 0;
    this.seam = Math.max(1, Math.floor(SEAM_SECONDS * sampleRate));
    this.rampStep = 1 / Math.max(1, RAMP_SECONDS * sampleRate);
    this.reportEvery = Math.floor(REPORT_SECONDS * sampleRate);
    this.sinceReport = 0;

    this.state = 'empty';
    this.length = 0;
    this.position = 0;
    /** Échantillons restants du fondu de jointure après l'enregistrement initial. */
    this.closing = 0;
    /** Gain de sortie lissé (anti-clic) et sa cible. */
    this.amp = 0;
    /** Nouvelle couche préparée : le prochain REC l'enregistre par-dessus. */
    this.armed = false;

    /** Grille de quantisation de la première prise (échantillons ; 0 = libre). */
    this.gridSamples = 0;
    /** Fin de prise demandée en avance : on enregistre jusqu'à cette longueur. */
    this.closeAt = 0;
    /** Compensation de l'entrée externe (échantillons). */
    this.extDelay = 0;
    /** Échantillons externes encore attendus après la fin d'une prise ou d'une couche. */
    this.extTail = 0;

    this.port.onmessage = (event) => {
      const data = event.data;
      if (data.type === 'grid') {
        this.gridSamples = Math.max(0, Math.floor(data.samples) || 0);
        this.report();
      } else if (data.type === 'inputLatency') {
        this.extDelay = Math.max(0, Math.floor(data.samples) || 0);
      } else {
        this.command(data.type);
      }
    };
  }

  command(type) {
    switch (type) {
      case 'playStop':
        if (this.state === 'recording') {
          this.closeLoop();
        } else if (this.state === 'stopped') {
          this.play();
        } else if (this.state === 'playing' || this.state === 'overdubbing') {
          this.state = 'stopped';
          this.extTail = 0;
        }
        break;
      case 'arm':
        // Prépare (ou annule) une nouvelle couche : REC lancera son enregistrement.
        if (this.state === 'playing' || this.state === 'stopped') {
          this.armed = !this.armed;
        }
        break;
      case 'recStop':
        if (this.state === 'recording') {
          this.closeLoop();
        } else if (this.state === 'overdubbing') {
          // Fin de la nouvelle couche : elle est gardée.
          this.endOverdub();
        } else if (this.armed) {
          if (this.state === 'stopped') {
            this.play();
          }
          this.startOverdub();
        } else {
          // Pas de couche préparée : la boucle est effacée, nouvelle prise.
          this.startRecording();
        }
        break;
      case 'restart':
        if (this.state === 'recording') {
          this.startRecording();
        } else if (this.state !== 'empty') {
          this.position = 0;
          this.closing = 0;
          this.amp = 0;
          if (this.state === 'stopped') {
            this.state = 'playing';
          }
        }
        break;
      case 'undo':
        if (this.undoStack.length > 0) {
          if (this.state === 'overdubbing') {
            this.state = 'playing';
          }
          this.restoreLayer();
        } else if (this.state !== 'empty') {
          // Plus que la boucle de base (ou première prise en cours) : on
          // revient à zéro.
          this.command('clear');
          return;
        }
        break;
      case 'clear':
        this.state = 'empty';
        this.length = 0;
        this.position = 0;
        this.closing = 0;
        this.closeAt = 0;
        this.extTail = 0;
        this.resetHistory();
        break;
    }
    if (this.state === 'empty' || this.state === 'recording' || this.state === 'overdubbing') {
      this.armed = false;
    }
    this.report();
  }

  startRecording() {
    this.resetHistory();
    this.closeAt = 0;
    this.extTail = 0;
    this.buffers[0].fill(0);
    this.buffers[1].fill(0);
    this.length = 0;
    this.position = 0;
    this.state = 'recording';
  }

  /** Fin de la première prise : la boucle repart au début, jointure fondue. */
  closeLoop() {
    const grid = this.gridSamples;
    if (grid <= 0) {
      this.finishTake(this.position);
      return;
    }
    // Longueur arrondie au multiple de la grille le plus proche (au moins un).
    let units = Math.max(1, Math.round(this.position / grid));
    while (units > 1 && units * grid > this.capacity) {
      units--;
    }
    const target = Math.min(units * grid, this.capacity);
    if (target > this.position) {
      // Frappe en avance : la prise continue jusqu'à la fin de la grille.
      this.closeAt = target;
      return;
    }
    // Frappe en retard : l'excédent déjà enregistré devient le début du tour suivant.
    this.finishTake(target);
  }

  /**
   * Fixe la longueur de la boucle et la fait jouer. Les échantillons déjà
   * enregistrés au-delà (frappe en retard) sont fondus dans le début de la
   * boucle et la lecture reprend à la bonne place, pour rester en mesure.
   */
  finishTake(length) {
    const [bufL, bufR] = this.buffers;
    this.length = Math.max(1, length);
    const excess = Math.max(0, this.position - this.length);
    const blended = Math.min(excess, this.seam, this.length);
    for (let i = 0; i < blended; i++) {
      const t = i / this.seam;
      bufL[i] = bufL[i] * t + bufL[this.length + i] * (1 - t);
      bufR[i] = bufR[i] * t + bufR[this.length + i] * (1 - t);
    }
    this.position = excess % this.length;
    // Le reste du fondu se fait en direct, avec le jeu qui continue.
    this.closing = excess < this.seam ? Math.min(this.seam - excess, this.length - this.position) : 0;
    this.closeAt = 0;
    this.amp = 1;
    this.state = 'playing';
    // L'entrée externe, en retard, finit d'arriver pendant le début de la lecture.
    this.extTail = this.extDelay;
  }

  /** Fin d'une couche : l'entrée externe en retard continue d'arriver un instant. */
  endOverdub() {
    this.state = 'playing';
    this.extTail = this.extDelay;
  }

  startOverdub() {
    // Instantané de la boucle avant la nouvelle couche.
    const slots = this.slotCount();
    if (slots > 0) {
      if (this.undoStack.length >= slots) {
        // Réserve pleine : la plus ancienne couche n'est plus annulable.
        this.undoStack.shift();
      }
      const slot = this.nextSlot;
      this.nextSlot = (slot + 1) % slots;
      const offset = slot * this.length;
      for (let c = 0; c < 2; c++) {
        this.history[c].set(this.buffers[c].subarray(0, this.length), offset);
      }
      this.undoStack.push(slot);
    }
    this.state = 'overdubbing';
  }

  play() {
    this.position = 0;
    this.amp = 0;
    this.state = 'playing';
  }

  /** Emplacements disponibles pour la longueur de boucle actuelle. */
  slotCount() {
    if (this.length <= 0) {
      return 0;
    }
    return Math.min(MAX_UNDO, Math.floor(this.history[0].length / this.length));
  }

  /** Retire la couche du dessus : la boucle reprend son état d'avant. */
  restoreLayer() {
    const slot = this.undoStack.pop();
    const offset = slot * this.length;
    for (let c = 0; c < 2; c++) {
      this.buffers[c].set(this.history[c].subarray(offset, offset + this.length));
    }
    // L'emplacement libéré resservira à la prochaine couche.
    this.nextSlot = slot;
    this.extTail = 0;
  }

  resetHistory() {
    this.undoStack = [];
    this.nextSlot = 0;
  }

  report() {
    this.sinceReport = 0;
    this.port.postMessage({
      state: this.state,
      position: this.position,
      length: this.state === 'recording' ? this.position : this.length,
      capacity: this.capacity,
      canUndo: this.undoStack.length > 0,
      /** Couches dans la pile (la boucle de base comprise). */
      layers: this.length > 0 && this.state !== 'recording' ? this.undoStack.length + 1 : 0,
      armed: this.armed,
      /** Fin de prise demandée, en attente de la fin de la grille. */
      finishing: this.closeAt > 0,
    });
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const ext = inputs[1] ?? [];
    const output = outputs[0];
    const inL = input[0];
    const inR = input[1] ?? input[0];
    const extL = ext[0];
    const extR = ext[1] ?? ext[0];
    const delay = this.extDelay;
    const outL = output[0];
    const outR = output[1] ?? output[0];
    const frames = outL.length;
    const level = parameters.level[0];
    const feedback = parameters.feedback[0];
    const [bufL, bufR] = this.buffers;
    const active = this.state === 'playing' || this.state === 'overdubbing';

    for (let i = 0; i < frames; i++) {
      const xL = inL ? inL[i] : 0;
      const xR = inR ? inR[i] : 0;

      const eL = extL ? extL[i] : 0;
      const eR = extR ? extR[i] : 0;

      if (this.state === 'recording') {
        bufL[this.position] = xL;
        bufR[this.position] = xR;
        // Entrée externe : écrite plus tôt pour compenser son retard.
        const e = this.position - delay;
        if (e >= 0) {
          bufL[e] += eL;
          bufR[e] += eR;
        }
        outL[i] = 0;
        outR[i] = 0;
        this.position++;
        if (this.closeAt > 0 && this.position >= this.closeAt) {
          this.finishTake(this.closeAt);
          this.report();
        } else if (this.position >= this.capacity) {
          this.closeLoop();
          this.report();
        }
        continue;
      }

      if (this.state === 'empty') {
        outL[i] = 0;
        outR[i] = 0;
        continue;
      }

      // Lecture (avec fondu de sortie à l'arrêt).
      this.amp += active ? Math.min(this.rampStep, 1 - this.amp) : -Math.min(this.rampStep, this.amp);
      if (!active && this.amp <= 0) {
        outL[i] = 0;
        outR[i] = 0;
        continue;
      }
      const p = this.position;
      let oldL = bufL[p];
      let oldR = bufR[p];
      const gain = this.amp * level;

      if (this.closing > 0) {
        // Jointure : la fin de la prise (jouée en direct) se fond dans le début.
        const t = 1 - this.closing / this.seam;
        oldL *= t;
        oldR *= t;
        bufL[p] = oldL + xL * (1 - t);
        bufR[p] = oldR + xR * (1 - t);
        this.closing--;
      } else if (this.state === 'overdubbing') {
        bufL[p] = oldL * feedback + xL;
        bufR[p] = oldR * feedback + xR;
      }

      // Entrée externe : même couche, écrite `delay` échantillons plus tôt.
      if (active && (this.state === 'overdubbing' || this.extTail > 0)) {
        let e = (p - delay) % this.length;
        if (e < 0) {
          e += this.length;
        }
        bufL[e] += eL;
        bufR[e] += eR;
        if (this.state !== 'overdubbing') {
          this.extTail--;
        }
      }

      // Seule l'ancienne couche sort : la nouvelle s'entend déjà en direct.
      outL[i] = oldL * gain;
      outR[i] = oldR * gain;
      this.position = p + 1 >= this.length ? 0 : p + 1;
    }

    this.sinceReport += frames;
    if (this.sinceReport >= this.reportEvery) {
      this.report();
    }
    return true;
  }
}

registerProcessor('looper', LooperProcessor);
