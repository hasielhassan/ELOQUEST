export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaState {
  canInstallNative: boolean;
  isInstalled: boolean;
  isIosSafari: boolean;
  isIosNonSafari: boolean;
  isOnline: boolean;
  offlineReady: boolean;
  updateAvailable: boolean;
}

/**
 * Manages client-side PWA installability, standalone detection, offline precache status,
 * and service worker update notifications.
 */
class PwaManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private listeners = new Set<(state: PwaState) => void>();
  private applyUpdateFn: (() => Promise<void>) | null = null;
  private initialized = false;
  private state: PwaState = {
    canInstallNative: false,
    isInstalled: false,
    isIosSafari: false,
    isIosNonSafari: false,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    offlineReady: false,
    updateAvailable: false,
  };

  init(): void {
    if (typeof window === 'undefined' || this.initialized) return;
    this.initialized = true;

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    const ua = window.navigator.userAgent;
    const isIpadOs =
      window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
    const isIos = /iPad|iPhone|iPod/.test(ua) || isIpadOs;
    const isIosNonSafari = isIos && /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    const isSafari =
      /Safari/.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);

    const hasActiveSw =
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      Boolean(navigator.serviceWorker.controller);

    this.state = {
      ...this.state,
      isInstalled: standalone,
      isIosSafari: isIos && isSafari && !standalone,
      isIosNonSafari: isIosNonSafari && !standalone,
      isOnline: navigator.onLine,
      offlineReady: this.state.offlineReady || hasActiveSw,
    };

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.update({ canInstallNative: true });
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.update({ isInstalled: true, canInstallNative: false });
    });

    window.addEventListener('online', () => this.update({ isOnline: true }));
    window.addEventListener('offline', () => this.update({ isOnline: false }));

    this.emit();
  }

  markOfflineReady(): void {
    this.update({ offlineReady: true });
  }

  registerUpdateHandler(fn: () => Promise<void>): void {
    this.applyUpdateFn = fn;
    this.update({ updateAvailable: true });
  }

  async applyUpdate(): Promise<void> {
    if (this.applyUpdateFn) {
      await this.applyUpdateFn();
    } else {
      window.location.reload();
    }
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const promptEvent = this.deferredPrompt;
    if (!promptEvent) return 'unavailable';
    // BeforeInstallPromptEvent can only be prompted once; clear immediately regardless of outcome
    this.deferredPrompt = null;
    this.update({ canInstallNative: false });

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        this.update({ isInstalled: true });
      }
      return outcome;
    } catch {
      return 'dismissed';
    }
  }

  getState(): PwaState {
    return this.state;
  }

  subscribe(listener: (state: PwaState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private update(patch: Partial<PwaState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach((l) => l(this.state));
  }
}

export const pwaManager = new PwaManager();
