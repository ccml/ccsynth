import { describe, expect, it } from 'vitest';
import { parseRoutes, routeTargets } from './midi-routing';

describe('routeTargets', () => {
  it('suit l’écran affiché', () => {
    expect(routeTargets('active', 'analog')).toEqual(['analog']);
    expect(routeTargets('active', 'modular')).toEqual(['modular']);
  });

  it('route vers un synthé fixe, les deux ou aucun', () => {
    expect(routeTargets('modular', 'analog')).toEqual(['modular']);
    expect(routeTargets('both', 'analog')).toEqual(['analog', 'modular']);
    expect(routeTargets('off', 'analog')).toEqual([]);
  });
});

describe('parseRoutes', () => {
  it('ignore les valeurs invalides', () => {
    expect(parseRoutes({ a: 'modular', b: 'nope', c: 3 })).toEqual({ a: 'modular' });
    expect(parseRoutes(null)).toEqual({});
    expect(parseRoutes(['x'])).toEqual({});
  });
});
