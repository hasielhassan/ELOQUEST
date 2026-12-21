export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaState {
  canInstallNative: boolean;
  isInstalled: boolean;
  isIosSafari: boolean;
  isOnline: boolean;
  updateAvailable: boolean;
}

/**
 * Manages client-side PWA installability, standalone detection, offline status,
 * and service worker update notifications.
 */
class PwaManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private listeners = new Set<(state: PwaState) => void>();
  private applyUpdateFn: (() => Promise<void>) | null = null;
  private state: PwaState = {
    canInstallNative: false,
    isInstalled: false,
    isIosSafari: false,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    updateAvailable: false,
  };

  init(): void {
    if (typeof window === 'undefined') return;

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);

    this.state = {
      ...this.state,
      isInstalled: standalone,
      isIosSafari: isIos && isSafari && !standalone,
      isOnline: navigator.onLine,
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
    if (!this.deferredPrompt) return 'unavailable';
    await this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      this.deferredPrompt = null;
      this.update({ canInstallNative: false, isInstalled: true });
    }
    return outcome;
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
