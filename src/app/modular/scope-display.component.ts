import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { ModularEngine } from '../core/modular/modular-engine.service';


/**
 * Écran de l'oscilloscope : TIME secondes de signal, déclenchées sur le
 * dernier front montant qui laisse une fenêtre complète (sinon défilement).
 */
@Component({
  selector: 'app-scope-display',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas aria-label="Oscilloscope"></canvas>`,
  styles: `
    :host {
      display: block;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
      background: #0b1a11;
      border: 3px solid #0d0d10;
      border-radius: 4px;
      box-sizing: border-box;
    }
  `,
})
export class ScopeDisplayComponent {
  readonly moduleId = input.required<string>();
  /** Durée affichée (secondes). */
  readonly time = input(0.02);
  readonly scale = input(1);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly engine = inject(ModularEngine);

  constructor() {
    let frame = 0;
    let samples = new Float32Array(0);
    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      const ctx = canvas.getContext('2d');
      const draw = () => {
        frame = requestAnimationFrame(draw);
        if (!ctx) {
          return;
        }
        const ratio = devicePixelRatio || 1;
        const width = Math.round(canvas.clientWidth * ratio);
        const height = Math.round(canvas.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.strokeStyle = 'rgba(125, 255, 176, 0.12)';
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();

        const analyser = this.engine.analyser(this.moduleId());
        if (!analyser) {
          return;
        }
        if (samples.length !== analyser.fftSize) {
          samples = new Float32Array(analyser.fftSize);
        }
        analyser.getFloatTimeDomainData(samples);
        const count = Math.max(
          2,
          Math.min(samples.length, Math.round(this.time() * analyser.context.sampleRate)),
        );
        // Déclenchement : front montant le plus récent qui laisse `count`
        // échantillons ; à défaut, les derniers échantillons (défilement).
        let start = samples.length - count;
        for (let i = samples.length - count; i > 0; i--) {
          if (samples[i - 1] < 0 && samples[i] >= 0) {
            start = i;
            break;
          }
        }
        const gain = (height / 2) * 0.9 * this.scale();
        const y = (v: number) => height / 2 - Math.max(-1.1, Math.min(1.1, v)) * gain;
        ctx.strokeStyle = '#7dffb0';
        ctx.lineWidth = 1.5 * ratio;
        ctx.beginPath();
        if (count <= width * 2) {
          for (let i = 0; i < count; i++) {
            const x = (i / (count - 1)) * width;
            if (i === 0) ctx.moveTo(x, y(samples[start + i]));
            else ctx.lineTo(x, y(samples[start + i]));
          }
        } else {
          // Plus d'échantillons que de pixels : un trait min → max par colonne.
          for (let x = 0; x < width; x++) {
            const from = start + Math.floor((x * count) / width);
            const to = start + Math.floor(((x + 1) * count) / width);
            let min = Infinity;
            let max = -Infinity;
            for (let i = from; i < to; i++) {
              min = Math.min(min, samples[i]);
              max = Math.max(max, samples[i]);
            }
            if (x === 0) ctx.moveTo(x, y(max));
            else ctx.lineTo(x, y(max));
            ctx.lineTo(x, y(min));
          }
        }
        ctx.stroke();
      };
      draw();
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(frame));
  }
}
