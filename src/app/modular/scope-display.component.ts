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

const WINDOW = 1024;

/** Écran de l'oscilloscope : forme d'onde déclenchée sur front montant. */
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
  readonly scale = input(1);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly engine = inject(ModularEngine);

  constructor() {
    let frame = 0;
    const samples = new Float32Array(2048);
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
        analyser.getFloatTimeDomainData(samples);
        // Déclenchement : premier passage par zéro en montant.
        let start = 0;
        for (let i = 1; i < samples.length - WINDOW; i++) {
          if (samples[i - 1] < 0 && samples[i] >= 0) {
            start = i;
            break;
          }
        }
        const gain = (height / 2) * 0.9 * this.scale();
        ctx.strokeStyle = '#7dffb0';
        ctx.lineWidth = 1.5 * ratio;
        ctx.beginPath();
        for (let i = 0; i < WINDOW; i++) {
          const x = (i / (WINDOW - 1)) * width;
          const y = height / 2 - Math.max(-1.1, Math.min(1.1, samples[start + i])) * gain;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      draw();
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(frame));
  }
}
