import { describe, expect, it } from 'vitest';
import {
  MODULE_DEFS,
  MODULE_KINDS,
  MODULE_LAYOUTS,
  RACK_WIDTH,
  ROW_HEIGHT,
  SEQ_STEPS,
  layoutOf,
  visibleParams,
} from './modular-defs';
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
  resizeModule,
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

describe('pas muets du séquenceur', () => {
  it('sont actifs par défaut, y compris dans un ancien patch', () => {
    const patch = parsePatch({
      modules: [{ id: 's', kind: 'seq', x: 0, row: 0, params: { tempo: 90 } }],
      cables: [],
    });
    const params = patch!.modules[0].params;
    for (let i = 0; i < SEQ_STEPS; i++) {
      expect(params[`on${i}`]).toBe(1);
    }
    expect(params['tempo']).toBe(90);
  });

  it('se basculent et survivent à une sauvegarde', () => {
    const muted = setParam(withModules('seq'), 'm0', 'on2', 0);
    expect(muted.modules[0].params['on2']).toBe(0);
    const reloaded = parsePatch(JSON.parse(JSON.stringify(muted)));
    expect(reloaded!.modules[0].params['on2']).toBe(0);
    expect(reloaded!.modules[0].params['on3']).toBe(1);
  });

  it('n’ajoutent pas de potentiomètre en face avant', () => {
    const def = MODULE_DEFS.seq;
    expect(visibleParams(def)).toHaveLength(SEQ_STEPS + 3);
    expect(Object.keys(layoutOf('seq').knobs)).toHaveLength(SEQ_STEPS + 3);
  });
});

describe('resizeModule', () => {
  const scopeAt = (x: number, neighbour?: number): ModularPatch => {
    let patch = withModules('scope');
    patch = moveModule(patch, 'm0', x, 0);
    if (neighbour !== undefined) {
      const added = addModule(patch, 'vca', 'n');
      patch = moveModule(added.patch, 'n', neighbour, 0);
    }
    return patch;
  };
  const width = (patch: ModularPatch) => patch.modules.find((m) => m.id === 'm0')!.width;

  it('borne la largeur et l’aligne sur la grille', () => {
    expect(width(resizeModule(scopeAt(0), 'm0', 503))).toBe(500);
    expect(width(resizeModule(scopeAt(0), 'm0', 20))).toBe(MODULE_DEFS.scope.resizable!.min);
    expect(width(resizeModule(scopeAt(0), 'm0', 99999))).toBe(RACK_WIDTH);
  });

  it('s’arrête au module suivant et au bord du rack', () => {
    expect(width(resizeModule(scopeAt(0, 700), 'm0', 1000))).toBe(700);
    expect(width(resizeModule(scopeAt(1000), 'm0', 1000))).toBe(RACK_WIDTH - 1000);
  });

  it('revient à la largeur par défaut', () => {
    const wide = resizeModule(scopeAt(0), 'm0', 600);
    const reset = resizeModule(wide, 'm0', undefined);
    expect(width(reset)).toBeUndefined();
    expect('width' in reset.modules[0]).toBe(false);
  });

  it('ignore les modules à largeur fixe', () => {
    const patch = withModules('vca');
    expect(resizeModule(patch, 'm0', 400)).toBe(patch);
  });

  it('déplace les jacks avec la largeur', () => {
    const narrow = layoutOf('scope', 140).inputs['in'].x;
    const wide = layoutOf('scope', 800).inputs['in'].x;
    expect(wide).toBeGreaterThan(narrow);
    expect(layoutOf('scope', 800).width).toBe(800);
  });

  it('survit à une sauvegarde, et rétrécit si la place manque', () => {
    const wide = resizeModule(scopeAt(0), 'm0', 600);
    expect(parsePatch(JSON.parse(JSON.stringify(wide)))).toEqual(wide);
    const crowded = {
      modules: [
        { id: 'n', kind: 'vca', x: 500, row: 0, params: {} },
        { id: 'm0', kind: 'scope', x: 0, row: 0, params: {}, width: 900 },
      ],
      cables: [],
    };
    const parsed = parsePatch(crowded)!;
    expect(parsed.modules.find((m) => m.id === 'm0')).toMatchObject({ x: 0, row: 0 });
    expect(width(parsed)).toBeUndefined();
  });
});
