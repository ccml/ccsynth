import type { SynthId } from '../workspace/workspace.service';

/**
 * Destination d'une entrée MIDI. « active » suit l'écran affiché : le
 * clavier joue le synthé que l'on voit.
 */
export type MidiRoute = 'active' | 'analog' | 'modular' | 'both' | 'off';

export const MIDI_ROUTES: readonly { id: MidiRoute; label: string }[] = [
  { id: 'active', label: 'Écran affiché' },
  { id: 'analog', label: 'Analogique' },
  { id: 'modular', label: 'Modulaire' },
  { id: 'both', label: 'Les deux' },
  { id: 'off', label: 'Ignorée' },
];

const ROUTE_IDS = new Set<string>(MIDI_ROUTES.map((r) => r.id));

export const isMidiRoute = (value: unknown): value is MidiRoute =>
  typeof value === 'string' && ROUTE_IDS.has(value);

/** Synthés qui reçoivent les messages d'une entrée. */
export function routeTargets(route: MidiRoute, screen: SynthId): readonly SynthId[] {
  switch (route) {
    case 'active':
      return [screen];
    case 'both':
      return ['analog', 'modular'];
    case 'off':
      return [];
    default:
      return [route];
  }
}

/** Relit des routes persistées en ignorant les valeurs invalides. */
export function parseRoutes(raw: unknown): Record<string, MidiRoute> {
  const routes: Record<string, MidiRoute> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [id, route] of Object.entries(raw)) {
      if (isMidiRoute(route)) {
        routes[id] = route;
      }
    }
  }
  return routes;
}
