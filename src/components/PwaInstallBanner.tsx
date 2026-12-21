import React, { useState } from 'react';
import { Download, RefreshCw, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { pwaManager } from '../core/pwa/PwaManager';
import { t } from '../core/i18n/translations';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

export const PwaInstallBanner: React.FC = () => {
  const { user, pwa, triggerPwaInstall, installGuideOpen, setInstallGuideOpen } =
    useApp();
  const [dismissed, setDismissed] = useState(false);
  const es = user.locale === 'es';

  return (
    <>
      {/* Update Available Banner */}
      {pwa.updateAvailable && (
        <div
          className="eq-pwa-banner eq-animate-in"
          style={{
            background: 'linear-gradient(135deg, var(--eq-coral-600), var(--eq-coral-500))',
          }}
        >
          <div className="eq-row">
            <RefreshCw size={18} />
            <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
              {t(user.locale, 'updateReady')} —{' '}
              {es
                ? 'Hay una nueva versión de ELOQUEST lista.'
                : 'A fresh version of ELOQUEST is ready.'}
            </span>
          </div>
          <button
            type="button"
            className="eq-btn eq-btn--sm"
            style={{ background: '#ffffff', color: '#1a2c24' }}
            onClick={() => void pwaManager.applyUpdate()}
          >
            {t(user.locale, 'updateNow')}
          </button>
        </div>
      )}

      {/* Offline Status Pill */}
      {!pwa.isOnline && (
        <div
          className="eq-card eq-card--subtle eq-row"
          style={{ padding: '10px 16px', marginBottom: 16 }}
        >
          <WifiOff size={16} color="var(--eq-inaccuracy)" />
          <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
            {t(user.locale, 'offlineMode')} —{' '}
            {es
              ? 'Stockfish 19 y todos tus drills siguen activos localmente.'
              : 'Stockfish 19 and all drills remain fully functional offline.'}
          </span>
        </div>
      )}

      {/* Installable PWA Banner (directly from the website!) */}
      {!pwa.isInstalled && !dismissed && (
        <div className="eq-pwa-banner eq-animate-in">
          <div className="eq-row" style={{ gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: 'rgba(255,255,255,0.14)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Smartphone size={20} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                {es
                  ? 'Instala ELOQUEST como App nativa'
                  : 'Install ELOQUEST as a Native App'}
              </div>
              <div style={{ fontSize: '0.78rem', opacity: 0.84 }}>
                {es
                  ? 'Juega contra Stockfish 19 100% sin conexión y a pantalla completa.'
                  : 'Play Stockfish 19 & train tactics 100% offline in fullscreen.'}
              </div>
            </div>
          </div>

          <div className="eq-row" style={{ gap: 8 }}>
            <button
              type="button"
              id="pwa-banner-install-btn"
              className="eq-btn eq-btn--coral eq-btn--sm"
              onClick={() => void triggerPwaInstall()}
            >
              <Download size={15} />
              {t(user.locale, 'installApp')}
            </button>
            <button
              type="button"
              aria-label="Dismiss install banner"
              onClick={() => setDismissed(true)}
              style={{
                color: 'rgba(255,255,255,0.75)',
                padding: 6,
                borderRadius: '50%',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Guided Install Modal (for iOS Safari or when browser prompt is unavailable) */}
      <Modal
        open={installGuideOpen}
        onClose={() => setInstallGuideOpen(false)}
        title={es ? 'Instalar ELOQUEST PWA' : 'Install ELOQUEST App'}
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'ELOQUEST es una Progressive Web App 100% local con Stockfish 19 integrado. Puedes instalarla directamente en tu dispositivo:'
              : 'ELOQUEST is a 100% client-side Progressive Web App with built-in Stockfish 19. Install it directly from your browser:'}
          </p>

          <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
              {pwa.isIosSafari ? 'iOS Safari (iPhone / iPad)' : 'Chrome / Edge / Brave / Android'}
            </div>
            {pwa.isIosSafari ? (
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
                  {es ? 'Toca el botón Compartir ' : 'Tap the Share icon '}
                  <Share size={13} style={{ display: 'inline', verticalAlign: 'middle' }} />
                  {es ? ' en la barra inferior de Safari.' : ' in Safari’s toolbar.'}
                </li>
                <li>
                  {es
                    ? 'Selecciona "Añadir a pantalla de inicio".'
                    : 'Tap "Add to Home Screen".'}
                </li>
                <li>
                  {es ? 'Pulsa "Añadir" para abrir en modo app.' : 'Tap "Add" to launch in standalone mode.'}
                </li>
              </ol>
            ) : (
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
                  {es
                    ? 'Haz clic en el icono de instalación (⊕ o pantalla con flecha) en la barra de direcciones.'
                    : 'Click the Install App icon in your browser’s address bar (or open the browser menu ⋮).'}
                </li>
                <li>
                  {es
                    ? 'Elige "Instalar ELOQUEST" para usarla offline como app nativa.'
                    : 'Choose "Install ELOQUEST" to run fullscreen & offline.'}
                </li>
              </ol>
            )}
          </div>

          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--full"
            onClick={() => setInstallGuideOpen(false)}
          >
            {es ? 'Entendido' : 'Got it'}
          </button>
        </div>
      </Modal>
    </>
  );
};
