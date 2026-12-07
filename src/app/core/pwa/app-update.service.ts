import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

/**
 * Mises à jour de l'application installée (service worker Angular).
 *
 * Au lancement, et chaque fois que l'onglet ou la PWA revient au premier
 * plan, on demande au service worker de comparer sa version à celle du
 * serveur. Une nouvelle version est téléchargée en arrière-plan puis
 * signalée : l'utilisateur choisit quand recharger, pour ne pas couper le
 * son en plein jeu.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);

  private readonly _ready = signal(false);
  /** Une nouvelle version est téléchargée et prête à être activée. */
  readonly ready = this._ready.asReadonly();

  private readonly _broken = signal(false);
  /** Le cache du service worker est inutilisable : il faut recharger. */
  readonly broken = this._broken.asReadonly();

  private checking = false;

  constructor() {
    if (!this.updates.isEnabled) {
      return;
    }
    const versions = this.updates.versionUpdates.subscribe((event) => {
      switch (event.type) {
        case 'VERSION_READY':
          this._ready.set(true);
          break;
        case 'VERSION_INSTALLATION_FAILED':
          console.warn('Nouvelle version : installation impossible', event.error);
          break;
      }
    });
    const unrecoverable = this.updates.unrecoverable.subscribe(() => this._broken.set(true));

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void this.check();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    inject(DestroyRef).onDestroy(() => {
      versions.unsubscribe();
      unrecoverable.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    });

    void this.check();
  }

  /** Demande au service worker s'il existe une version plus récente. */
  async check(): Promise<void> {
    if (!this.updates.isEnabled || this.checking || this._ready()) {
      return;
    }
    this.checking = true;
    try {
      await this.updates.checkForUpdate();
    } catch (error) {
      // Hors ligne, ou serveur injoignable : on réessaiera au prochain retour.
      console.warn('Vérification de mise à jour impossible', error);
    } finally {
      this.checking = false;
    }
  }

  /** Active la nouvelle version et recharge la page. */
  async apply(): Promise<void> {
    try {
      if (this._ready()) {
        await this.updates.activateUpdate();
      }
    } finally {
      document.location.reload();
    }
  }
}
