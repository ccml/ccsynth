import { describe, expect, it } from 'vitest';
import { MODULE_DEFS, RACK_WIDTH } from './modular-defs';
import { computeChannels, fits, hasPort, moduleWidth, parsePatch } from './modular-patch';
import { MODULAR_PRESETS } from './modular-presets';
import { clampParam } from '../synth/synth-params';

describe('modular-presets', () => {
  it('a des identifiants uniques', () => {
    expect(new Set(MODULAR_PRESETS.map((p) => p.id)).size).toBe(MODULAR_PRESETS.length);
  });

  for (const preset of MODULAR_PRESETS) {
    describe(preset.id, () => {
      const { modules, cables } = preset.patch;

      it('place ses modules dans le rack sans chevauchement', () => {
        for (const m of modules) {
          expect(m.x + moduleWidth(m.kind), m.id).toBeLessThanOrEqual(RACK_WIDTH);
          expect(fits(preset.patch, m.kind, m.x, m.row, m.id), m.id).toBe(true);
        }
      });

      it('règle des paramètres existants, dans leur plage', () => {
        for (const m of modules) {
          const specs = MODULE_DEFS[m.kind].params;
          expect(Object.keys(m.params).sort(), m.id).toEqual(specs.map((s) => s.id).sort());
          for (const spec of specs) {
            expect(clampParam(spec, m.params[spec.id]), `${m.id}.${spec.id}`).toBe(
              m.params[spec.id],
            );
          }
        }
      });

      it('câble des ports existants, une seule fois par entrée', () => {
        expect(cables.length).toBeGreaterThan(0);
        for (const c of cables) {
          expect(hasPort(preset.patch, c.from, 'out'), `${c.from.module}.${c.from.port}`).toBe(true);
          expect(hasPort(preset.patch, c.to, 'in'), `${c.to.module}.${c.to.port}`).toBe(true);
        }
        const inputs = cables.map((c) => `${c.to.module}.${c.to.port}`);
        expect(new Set(inputs).size).toBe(inputs.length);
      });

      it('aboutit à la sortie', () => {
        expect(modules.filter((m) => m.kind === 'output')).toHaveLength(1);
        const out = modules.find((m) => m.kind === 'output')!;
        expect(cables.some((c) => c.to.module === out.id)).toBe(true);
      });

      it('survit à une sauvegarde', () => {
        expect(parsePatch(JSON.parse(JSON.stringify(preset.patch)))).toEqual(preset.patch);
      });

      it('a une polyphonie cohérente', () => {
        const channels = computeChannels(preset.patch);
        for (const m of modules) {
          expect(channels.get(m.id), m.id).toBeGreaterThanOrEqual(1);
        }
      });
    });
  }
});
