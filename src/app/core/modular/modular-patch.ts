import {
  MAX_VOICES,
  MODULE_DEFS,
  ModuleKind,
  Point,
  RACK_WIDTH,
  ROW_HEIGHT,
  SNAP,
  clampWidth,
  defaultParams,
  isModuleKind,
  layoutOf,
} from './modular-defs';
import { clampParam } from '../synth/synth-params';

/** Un module posé dans le rack. */
export interface ModuleInstance {
  readonly id: string;
  readonly kind: ModuleKind;
  /** Position horizontale (pixels, multiple de SNAP) et rangée du rack. */
  readonly x: number;
  readonly row: number;
  readonly params: Readonly<Record<string, number>>;
  /** Largeur choisie (modules redimensionnables) ; absente = largeur par défaut. */
  readonly width?: number;
}

export interface PortRef {
  readonly module: string;
  readonly port: string;
}

/** Câble : d'une sortie vers une entrée. Une entrée ne reçoit qu'un câble. */
export interface Cable {
  readonly id: string;
  readonly from: PortRef;
  readonly to: PortRef;
}

export interface ModularPatch {
  readonly modules: readonly ModuleInstance[];
  readonly cables: readonly Cable[];
}

export const EMPTY_PATCH: ModularPatch = { modules: [], cables: [] };

let counter = 0;
export const newId = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

// --- Lecture ----------------------------------------------------------------

export const findModule = (patch: ModularPatch, id: string) =>
  patch.modules.find((m) => m.id === id);

export const moduleWidth = (kind: ModuleKind, width?: number) => layoutOf(kind, width).width;

/** Le port existe-t-il sur ce module, dans ce sens ? */
export function hasPort(patch: ModularPatch, ref: PortRef, direction: 'in' | 'out'): boolean {
  const module = findModule(patch, ref.module);
  if (!module) {
    return false;
  }
  const def = MODULE_DEFS[module.kind];
  return (direction === 'in' ? def.inputs : def.outputs).some((p) => p.id === ref.port);
}

/** Position absolue d'un jack dans le rack. */
export function jackPosition(
  module: ModuleInstance,
  port: string,
  direction: 'in' | 'out',
): Point | undefined {
  const layout = layoutOf(module.kind, module.width);
  const p = (direction === 'in' ? layout.inputs : layout.outputs)[port];
  return p && { x: module.x + p.x, y: module.row * ROW_HEIGHT + p.y };
}

/**
 * Nombre de canaux (voix) de chaque module : MIDI → CV impose le sien,
 * les modules 'follow' prennent le maximum de leurs entrées, les modules
 * 'mono' restent à 1. Les boucles de réinjection convergent (borné à 8).
 */
export function computeChannels(patch: ModularPatch): Map<string, number> {
  const channels = new Map<string, number>();
  for (const m of patch.modules) {
    const def = MODULE_DEFS[m.kind];
    channels.set(
      m.id,
      def.polyphony === 'voices'
        ? Math.min(MAX_VOICES, Math.round(m.params['voices'] ?? 0) + 1)
        : 1,
    );
  }
  const follow = patch.modules.filter((m) => MODULE_DEFS[m.kind].polyphony === 'follow');
  for (let pass = 0, changed = true; changed && pass <= patch.modules.length; pass++) {
    changed = false;
    for (const m of follow) {
      let count = 1;
      for (const c of patch.cables) {
        if (c.to.module === m.id) {
          count = Math.max(count, channels.get(c.from.module) ?? 1);
        }
      }
      if (count !== channels.get(m.id)) {
        channels.set(m.id, count);
        changed = true;
      }
    }
  }
  return channels;
}

/**
 * Correspondance des canaux d'un câble [source, destination] :
 * même nombre -> un pour un ; source mono -> copiée sur chaque canal ;
 * destination mono -> somme de tous les canaux.
 */
export function channelPairs(source: number, dest: number): [number, number][] {
  if (dest === 1) {
    return Array.from({ length: source }, (_, i) => [i, 0]);
  }
  return Array.from({ length: dest }, (_, i) => [i % source, i]);
}

// --- Placement --------------------------------------------------------------

function spans(patch: ModularPatch, row: number, exclude?: string): [number, number][] {
  return patch.modules
    .filter((m) => m.row === row && m.id !== exclude)
    .map((m) => [m.x, m.x + moduleWidth(m.kind, m.width)]);
}

/** La place est-elle libre et dans le rack ? */
export function fits(
  patch: ModularPatch,
  kind: ModuleKind,
  x: number,
  row: number,
  exclude?: string,
  customWidth?: number,
): boolean {
  const width = moduleWidth(kind, customWidth);
  if (x < 0 || row < 0 || x + width > RACK_WIDTH) {
    return false;
  }
  return spans(patch, row, exclude).every(([a, b]) => x + width <= a || x >= b);
}

/** Première place libre, rangée par rangée, de gauche à droite. */
export function firstFreeSlot(patch: ModularPatch, kind: ModuleKind): { x: number; row: number } {
  for (let row = 0; ; row++) {
    for (let x = 0; x + moduleWidth(kind) <= RACK_WIDTH; x += SNAP) {
      if (fits(patch, kind, x, row)) {
        return { x, row };
      }
    }
  }
}

export const snap = (x: number) => Math.round(x / SNAP) * SNAP;

/** Nombre de rangées affichées : celles occupées, plus une libre. */
export const rackRows = (patch: ModularPatch) =>
  patch.modules.reduce((max, m) => Math.max(max, m.row + 1), 0) + 1;

// --- Modifications (immuables) ----------------------------------------------

export function addModule(
  patch: ModularPatch,
  kind: ModuleKind,
  id = newId('m'),
): { patch: ModularPatch; id: string } {
  const slot = firstFreeSlot(patch, kind);
  const module: ModuleInstance = { id, kind, ...slot, params: defaultParams(kind) };
  return { patch: { ...patch, modules: [...patch.modules, module] }, id };
}

export function removeModule(patch: ModularPatch, id: string): ModularPatch {
  return {
    modules: patch.modules.filter((m) => m.id !== id),
    cables: patch.cables.filter((c) => c.from.module !== id && c.to.module !== id),
  };
}

/** Déplace un module si la place est libre ; sinon le patch est inchangé. */
export function moveModule(patch: ModularPatch, id: string, x: number, row: number): ModularPatch {
  const module = findModule(patch, id);
  const sx = snap(x);
  if (
    !module ||
    (module.x === sx && module.row === row) ||
    !fits(patch, module.kind, sx, row, id, module.width)
  ) {
    return patch;
  }
  return {
    ...patch,
    modules: patch.modules.map((m) => (m.id === id ? { ...m, x: sx, row } : m)),
  };
}

/**
 * Change la largeur d'un module redimensionnable (undefined = par défaut),
 * bornée par sa définition et par le module suivant de la rangée.
 */
export function resizeModule(
  patch: ModularPatch,
  id: string,
  width: number | undefined,
): ModularPatch {
  const module = findModule(patch, id);
  const def = module && MODULE_DEFS[module.kind];
  if (!module || !def?.resizable) {
    return patch;
  }
  let next = width === undefined ? undefined : clampWidth(def, width);
  const room =
    Math.min(
      RACK_WIDTH,
      ...spans(patch, module.row, id)
        .map(([a]) => a)
        .filter((a) => a >= module.x + SNAP),
    ) - module.x;
  if (moduleWidth(module.kind, next) > room) {
    next = room >= def.resizable.min ? clampWidth(def, Math.floor(room / SNAP) * SNAP) : module.width;
  }
  if (next === module.width) {
    return patch;
  }
  return {
    ...patch,
    modules: patch.modules.map((m) => {
      if (m.id !== id) {
        return m;
      }
      const { width: _, ...rest } = m;
      return next === undefined ? rest : { ...rest, width: next };
    }),
  };
}

export function setParam(
  patch: ModularPatch,
  id: string,
  param: string,
  value: number,
): ModularPatch {
  const module = findModule(patch, id);
  const spec = module && MODULE_DEFS[module.kind].params.find((p) => p.id === param);
  if (!module || !spec) {
    return patch;
  }
  const next = clampParam(spec, value);
  if (module.params[param] === next) {
    return patch;
  }
  return {
    ...patch,
    modules: patch.modules.map((m) =>
      m.id === id ? { ...m, params: { ...m.params, [param]: next } } : m,
    ),
  };
}

/** Branche une sortie sur une entrée (remplace le câble déjà sur l'entrée). */
export function connect(
  patch: ModularPatch,
  from: PortRef,
  to: PortRef,
  id = newId('c'),
): ModularPatch {
  if (!hasPort(patch, from, 'out') || !hasPort(patch, to, 'in')) {
    return patch;
  }
  const existing = patch.cables.find((c) => c.to.module === to.module && c.to.port === to.port);
  if (existing && existing.from.module === from.module && existing.from.port === from.port) {
    return patch;
  }
  return {
    ...patch,
    cables: [...patch.cables.filter((c) => c !== existing), { id, from, to }],
  };
}

export function disconnect(patch: ModularPatch, cableId: string): ModularPatch {
  return { ...patch, cables: patch.cables.filter((c) => c.id !== cableId) };
}

// --- Persistance ------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Relit un patch sauvegardé : modules, ports et valeurs invalides ignorés. */
export function parsePatch(raw: unknown): ModularPatch | null {
  if (!isRecord(raw) || !Array.isArray(raw['modules']) || !Array.isArray(raw['cables'])) {
    return null;
  }
  let patch: ModularPatch = EMPTY_PATCH;
  for (const m of raw['modules']) {
    if (!isRecord(m) || typeof m['id'] !== 'string' || !isModuleKind(m['kind'])) {
      continue;
    }
    const kind = m['kind'];
    const params = defaultParams(kind);
    const stored = isRecord(m['params']) ? m['params'] : {};
    for (const spec of MODULE_DEFS[kind].params) {
      const v = stored[spec.id];
      if (typeof v === 'number' && Number.isFinite(v)) {
        params[spec.id] = clampParam(spec, v);
      }
    }
    const x = typeof m['x'] === 'number' ? snap(m['x']) : -1;
    const row = typeof m['row'] === 'number' ? Math.max(0, Math.floor(m['row'])) : -1;
    const def = MODULE_DEFS[kind];
    const width =
      def.resizable && typeof m['width'] === 'number' && Number.isFinite(m['width'])
        ? clampWidth(def, m['width'])
        : undefined;
    let slot = fits(patch, kind, x, row, undefined, width) ? { x, row } : undefined;
    // Trop large pour sa place : on essaie la largeur par défaut avant de le déplacer.
    const keep = slot ? width : undefined;
    slot ??= fits(patch, kind, x, row) ? { x, row } : firstFreeSlot(patch, kind);
    const module: ModuleInstance = {
      id: m['id'],
      kind,
      ...slot,
      params,
      ...(keep !== undefined && { width: keep }),
    };
    if (!findModule(patch, module.id)) {
      patch = { ...patch, modules: [...patch.modules, module] };
    }
  }
  for (const c of raw['cables']) {
    if (!isRecord(c) || typeof c['id'] !== 'string' || !isRecord(c['from']) || !isRecord(c['to'])) {
      continue;
    }
    const from = { module: String(c['from']['module']), port: String(c['from']['port']) };
    const to = { module: String(c['to']['module']), port: String(c['to']['port']) };
    patch = connect(patch, from, to, c['id']);
  }
  return patch;
}

// --- Patch de démarrage -----------------------------------------------------

/**
 * Patch par défaut : deux VCO polyphoniques, filtre et VCA pilotés par une
 * ADSR, vibrato par LFO, delay, réverbération, oscilloscope. ANALOG IN est
 * posé mais non câblé : le synthé analogique sort directement.
 */
export function createDefaultPatch(): ModularPatch {
  const rows: [string, ModuleKind, Record<string, number>?][][] = [
    [
      ['midi', 'midi'],
      ['vco1', 'vco', { wave: 2, fm: 0.02 }],
      ['vco2', 'vco', { wave: 3, octave: 2, fine: 7, fm: 0.02 }],
      ['mix', 'mixer', { level1: 0.7, level2: 0.5 }],
      ['adsr', 'adsr', { attack: 0.01, decay: 0.4, sustain: 0.4, release: 0.5 }],
      ['vcf', 'vcf', { cutoff: 600, resonance: 5, cvAmount: 0.55 }],
      ['vca', 'vca'],
      ['lfo', 'lfo', { rate: 5.5, level: 1 }],
    ],
    [
      ['delay', 'delay'],
      ['reverb', 'reverb'],
      ['scope', 'scope'],
      ['out', 'output'],
      ['analog', 'analog'],
    ],
  ];
  let patch: ModularPatch = EMPTY_PATCH;
  rows.forEach((modules, row) => {
    let x = 0;
    for (const [id, kind, params] of modules) {
      const module = { id, kind, x, row, params: { ...defaultParams(kind), ...params } };
      patch = { ...patch, modules: [...patch.modules, module] };
      x += moduleWidth(kind) + SNAP;
    }
  });
  const wires: [string, string, string, string][] = [
    ['midi', 'pitch', 'vco1', 'pitch'],
    ['midi', 'pitch', 'vco2', 'pitch'],
    ['midi', 'gate', 'adsr', 'gate'],
    ['lfo', 'out', 'vco1', 'fm'],
    ['lfo', 'out', 'vco2', 'fm'],
    ['vco1', 'out', 'mix', 'in1'],
    ['vco2', 'out', 'mix', 'in2'],
    ['mix', 'out', 'vcf', 'in'],
    ['adsr', 'env', 'vcf', 'cv'],
    ['vcf', 'out', 'vca', 'in'],
    ['adsr', 'env', 'vca', 'cv'],
    ['vca', 'out', 'delay', 'in'],
    ['delay', 'out', 'reverb', 'in'],
    ['reverb', 'out', 'out', 'left'],
    ['vca', 'out', 'scope', 'in'],
  ];
  wires.forEach(([fm, fp, tm, tp], i) => {
    patch = connect(patch, { module: fm, port: fp }, { module: tm, port: tp }, `c${i}`);
  });
  return patch;
}
