import { TestBed } from '@angular/core/testing';
import { SwUpdate, UnrecoverableStateEvent, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdateService } from './app-update.service';

class FakeSwUpdate {
  isEnabled = true;
  readonly versionUpdates = new Subject<VersionEvent>();
  readonly unrecoverable = new Subject<UnrecoverableStateEvent>();
  readonly checkForUpdate = vi.fn(async () => false);
  readonly activateUpdate = vi.fn(async () => true);
}

const version = { hash: 'h', appData: {} };

describe('AppUpdateService', () => {
  let sw: FakeSwUpdate;

  const create = () => {
    TestBed.configureTestingModule({ providers: [{ provide: SwUpdate, useValue: sw }] });
    return TestBed.inject(AppUpdateService);
  };

  beforeEach(() => {
    sw = new FakeSwUpdate();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('vérifie les mises à jour dès le lancement', () => {
    create();
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('revérifie quand l’onglet revient au premier plan', async () => {
    create();
    await Promise.resolve();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('signale une nouvelle version prête', () => {
    const service = create();
    expect(service.ready()).toBe(false);
    sw.versionUpdates.next({ type: 'VERSION_DETECTED', version });
    expect(service.ready()).toBe(false);
    sw.versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: version });
    expect(service.ready()).toBe(true);
  });

  it('signale un cache inutilisable', () => {
    const service = create();
    sw.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'test' });
    expect(service.broken()).toBe(true);
  });

  it('ne fait rien sans service worker (mode développement)', () => {
    sw.isEnabled = false;
    const service = create();
    expect(sw.checkForUpdate).not.toHaveBeenCalled();
    sw.versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: version });
    expect(service.ready()).toBe(false);
  });

  it('survit à une vérification impossible (hors ligne)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    sw.checkForUpdate.mockRejectedValueOnce(new Error('offline'));
    const service = create();
    await Promise.resolve();
    await Promise.resolve();
    expect(service.ready()).toBe(false);
    await service.check();
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(2);
  });
});
