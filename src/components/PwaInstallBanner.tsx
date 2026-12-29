import React, { useState } from 'react';
import { Download, RefreshCw, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { t } from '../core/i18n/translations';
import { pwaManager } from '../core/pwa/PwaManager';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

const DISMISS_STORAGE_KEY = 'eloquest_pwa_install_dismissed_until';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function isInstallPromoDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function persistInstallPromoDismissal(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DISMISS_STORAGE_KEY,
      String(Date.now() + DISMISS_COOLDOWN_MS),
    );
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

interface PwaInstallBannerProps {
  showInstallPromo?: boolean;
}

export const PwaInstallBanner: React.FC<PwaInstallBannerProps> = ({
  showInstallPromo = true,
}) => {
  const { user, pwa, triggerPwaInstall, installGuideOpen, setInstallGuideOpen } =
    useApp();
  const [dismissed, setDismissed] = useState<boolean>(() => isInstallPromoDismissed());

  const locale = user.locale;
  const es = locale === 'es';

  const handleDismissInstallPromo = () => {
    persistInstallPromoDismissal();
    setDismissed(true);
  };

  const canShowInstallPromo =
    showInstallPromo && user.onboarded && !pwa.isInstalled && !dismissed;

  const isIosGuide = pwa.isIosSafari || pwa.isIosNonSafari;

  return (
    <>
      {/* Update Available Banner */}
      {pwa.updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="eq-pwa-banner eq-animate-in"
          style={{
            background: 'linear-gradient(135deg, var(--bg-hero), var(--bg-hero-deep))',
            border: '1px solid var(--border-on-hero)',
          }}
        >
          <div className="eq-row" style={{ gap: 10, minWidth: 0, flex: '1 1 220px' }}>
            <RefreshCw size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
              {t(locale, 'updateReady')}. {t(locale, 'pwaUpdateBanner')}
            </span>
          </div>
          <button
            type="button"
            className="eq-btn eq-btn--coral eq-btn--sm"
            onClick={() => void pwaManager.applyUpdate()}
          >
            {t(locale, 'updateNow')}
          </button>
        </div>
      )}

      {/* Offline Status Pill */}
      {!pwa.isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="eq-card eq-card--subtle eq-row"
          style={{
            padding: '10px 16px',
            marginBottom: 16,
            border: '1px solid var(--border-subtle)',
          }}
        >
          <WifiOff
            size={16}
            color="var(--text-warning)"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          />
          <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            {t(locale, 'offlineMode')}.{' '}
            {pwa.offlineReady
              ? t(locale, 'pwaOfflineActive')
              : t(locale, 'pwaOfflineUnavailable')}
          </span>
        </div>
      )}

      {/* Dismissible Installable PWA Banner (7-day localStorage cooldown) */}
      {canShowInstallPromo && (
        <div className="eq-pwa-banner eq-animate-in">
          <div className="eq-row" style={{ gap: 12, minWidth: 0, flex: '1 1 240px' }}>
            <div
              aria-hidden="true"
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                background: 'var(--bg-forest-subtle)',
                color: 'var(--text-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Smartphone size={19} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                {t(locale, 'pwaInstallTitle')}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {t(locale, 'pwaInstallBody')}
              </div>
            </div>
          </div>

          <div className="eq-row" style={{ gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              id="pwa-banner-install-btn"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={() => void triggerPwaInstall()}
            >
              <Download size={15} aria-hidden="true" />
              {t(locale, 'pwaInstallAction')}
            </button>
            <button
              type="button"
              aria-label={t(locale, 'dismiss')}
              onClick={handleDismissInstallPromo}
              style={{
                color: 'var(--text-muted)',
                minWidth: 44,
                minHeight: 44,
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Guided Install Modal (iOS Safari, iOS non-Safari, or Desktop/Firefox) */}
      <Modal
        open={installGuideOpen}
        onClose={() => setInstallGuideOpen(false)}
        title={isIosGuide ? t(locale, 'pwaIosSafariTitle') : t(locale, 'pwaInstallTitle')}
        closeLabel={t(locale, 'modalClose')}
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'ELOQUEST funciona sin conexión con Stockfish 19 integrado y sincronización opcional en la nube cuando vuelves a conectarte.'
              : 'ELOQUEST is an offline-first chess academy with built-in Stockfish 19 and optional cloud sync when you are online.'}
          </p>

          {pwa.isIosNonSafari && (
            <div
              className="eq-card eq-card--subtle"
              style={{
                padding: 12,
                background: 'var(--bg-warning-subtle)',
                border: '1px solid var(--text-warning)',
                fontSize: '0.84rem',
                color: 'var(--text-primary)',
                fontWeight: 600,
              }}
            >
              {t(locale, 'pwaIosOtherBrowserNote')}
            </div>
          )}

          <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
              {isIosGuide
                ? 'Safari (iPhone / iPad)'
                : es
                  ? 'Navegadores de escritorio y Android'
                  : 'Desktop & Android browsers'}
            </div>

            {isIosGuide ? (
              <ol
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  fontSize: '0.84rem',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <li>
                  {t(locale, 'pwaIosSafariStep1')}{' '}
                  <Share
                    size={13}
                    aria-hidden="true"
                    style={{ display: 'inline', verticalAlign: 'middle' }}
                  />
                </li>
                <li>{t(locale, 'pwaIosSafariStep2')}</li>
                <li>{t(locale, 'pwaIosSafariStep3')}</li>
              </ol>
            ) : (
              <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {t(locale, 'pwaDesktopGuide')}
              </p>
            )}
          </div>

          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--full"
            onClick={() => setInstallGuideOpen(false)}
          >
            {t(locale, 'dismiss')}
          </button>
        </div>
      </Modal>
    </>
  );
};
