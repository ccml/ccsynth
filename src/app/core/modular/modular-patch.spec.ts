import { describe, expect, it } from 'vitest';
import { MODULE_DEFS, MODULE_KINDS, MODULE_LAYOUTS, ROW_HEIGHT } from './modular-defs';
import {
  EMPTY_PATCH,
  ModularPatch,
  addModule,
  channelPairs,
  computeChannels,
  connect,
  createDefaultPatch,
  fits,
  moveModule,
  parsePatch,
  removeModule,
  setParam,
} from './modular-patch';

const withModules = (...kinds: Parameters<typeof addModule>[1][]) =>
  kinds.reduce<ModularPatch>((p, kind, i) => addModule(p, kind, `m${i}`).patch, EMPTY_PATCH);

describe('moduleLayout', () => {
  it('place potentiomètres, affichage et jacks sans chevauchement', () => {
    for (const kind of MODULE_KINDS) {
      const layout = MODULE_LAYOUTS[kind];
      const def = MODULE_DEFS[kind];
      const knobsBottom = Math.max(30, ...Object.values(layout.knobs).map((k) => k.y + 74));
      const contentBottom = layout.display ? layout.display.y + layout.display.height : knobsBottom;
      expect(contentBottom, kind).toBeLessThanOrEqual(layout.inputsTop);
      expect(layout.height, kind).toBeLessThan(ROW_HEIGHT);
      expect(Object.keys(layout.inputs)).toHaveLength(def.inputs.length);
      for (const p of [...Object.values(layout.inputs), ...Object.values(layout.outputs)]) {
        expect(p.x, kind).toBeGreaterThan(0);
        expect(p.x, kind).toBeLessThan(layout.width);
      }
    }
  });
});

describe('patch par défaut', () => {
  it('tient dans le rack sans chevauchement et garde tous ses câbles', () => {
    const patch = createDefaultPatch();
    for (const m of patch.modules) {
      expect(fits(patch, m.kind, m.x, m.row, m.id), m.id).toBe(true);
    }
    expect(patch.cables).toHaveLength(15);
  });

  it('survit à un aller-retour JSON', () => {
    const patch = createDefaultPatch();
    expect(parsePatch(JSON.parse(JSON.stringify(patch)))).toEqual(patch);
  });
});

describe('connect', () => {
  it('relie une sortie à une entrée et remplace le câble existant', () => {
    let patch = withModules('vco', 'vco', 'vca');
    patch = connect(patch, { module: 'm0', port: 'out' }, { module: 'm2', port: 'in' }, 'a');
    patch = connect(patch, { module: 'm1', port: 'out' }, { module: 'm2', port: 'in' }, 'b');
    expect(patch.cables.map((c) => c.id)).toEqual(['b']);
  });

  it('refuse les sens ou ports invalides', () => {
    const patch = withModules('vco', 'vca');
    expect(connect(patch, { module: 'm1', port: 'in' }, { module: 'm0', port: 'pitch' })).toBe(
      patch,
    );
    expect(connect(patch, { module: 'm0', port: 'out' }, { module: 'm1', port: 'nope' })).toBe(
      patch,
    );
  });

  it('retire les câbles d’un module supprimé', () => {
    let patch = withModules('vco', 'vca');
    patch = connect(patch, { module: 'm0', port: 'out' }, { module: 'm1', port: 'in' });
    expect(removeModule(patch, 'm0').cables).toEqual([]);
  });
});

describe('computeChannels', () => {
  it('propage la polyphonie du MIDI → CV et somme vers les modules mono', () => {
    let patch = withModules('midi', 'vco', 'vcf', 'delay', 'lfo');
    patch = setParam(patch, 'm0', 'voices', 3); // 4 voix
    patch = connect(patch, { module: 'm0', port: 'pitch' }, { module: 'm1', port: 'pitch' });
    patch = connect(patch, { module: 'm1', port: 'out' }, { module: 'm2', port: 'in' });
    patch = connect(patch, { module: 'm2', port: 'out' }, { module: 'm3', port: 'in' });
    patch = connect(patch, { module: 'm4', port: 'out' }, { module: 'm2', port: 'cv' });
    const channels = computeChannels(patch);
    expect([...channels.values()]).toEqual([4, 4, 4, 1, 1]);
  });

  it('converge sur une boucle de réinjection', () => {
    let patch = withModules('vco', 'vco');
    patch = connect(patch, { module: 'm0', port: 'out' }, { module: 'm1', port: 'fm' });
    patch = connect(patch, { module: 'm1', port: 'out' }, { module: 'm0', port: 'fm' });
    expect([...computeChannels(patch).values()]).toEqual([1, 1]);
  });
});

describe('channelPairs', () => {
  it('relie un pour un, duplique le mono et somme vers le mono', () => {
    expect(channelPairs(3, 3)).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
    expect(channelPairs(1, 3)).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    expect(channelPairs(3, 1)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
  });
});

describe('moveModule', () => {
  it('refuse une place occupée', () => {
    const patch = withModules('vco', 'vco');
    const [a, b] = patch.modules;
    expect(moveModule(patch, b.id, a.x, a.row)).toBe(patch);
    expect(moveModule(patch, b.id, 0, 2).modules[1]).toMatchObject({ x: 0, row: 2 });
  });
});

describe('parsePatch', () => {
  it('ignore les modules inconnus et borne les valeurs', () => {
    const patch = parsePatch({
      modules: [
        { id: 'a', kind: 'vca', x: 0, row: 0, params: { gain: 9 } },
        { id: 'b', kind: 'nope', x: 0, row: 0 },
      ],
      cables: [{ id: 'c', from: { module: 'b', port: 'out' }, to: { module: 'a', port: 'in' } }],
    });
    expect(patch?.modules).toHaveLength(1);
    expect(patch?.modules[0].params['gain']).toBe(1);
    expect(patch?.cables).toEqual([]);
    expect(parsePatch('x')).toBeNull();
  });
});
