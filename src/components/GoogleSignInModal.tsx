import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ShieldCheck, Smartphone } from 'lucide-react';
import { loadGoogleIdentityServices } from '../core/cloud/GoogleGisClient';
import { t } from '../core/i18n/translations';
import type { Locale } from '../core/storage/types';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

function detectIosStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIpadOs =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  const isIos = /iPad|iPhone|iPod/.test(ua) || isIpadOs;
  if (!isIos) return false;

  const isStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
  return isStandalone;
}

interface GisButtonMountProps {
  clientId: string;
  locale: Locale;
  resolvedTheme: 'light' | 'dark';
  onSuccess: () => void;
  onComplete: (credential: string) => Promise<{ ok: boolean; error?: string }>;
}

const GisButtonMount: React.FC<GisButtonMountProps> = ({
  clientId,
  locale,
  resolvedTheme,
  onSuccess,
  onComplete,
}) => {
  const es = locale === 'es';
  const buttonWrapperRef = useRef<HTMLDivElement | null>(null);
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'verifying' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void loadGoogleIdentityServices()
      .then((gis) => {
        if (cancelled) return;
        gis.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          auto_select: false,
          callback: (response) => {
            if (!response.credential) {
              setStatus('error');
              setErrorMsg(
                es
                  ? 'Google no devolvió un token válido.'
                  : 'Google did not return a valid token.',
              );
              return;
            }
            setStatus('verifying');
            void onComplete(response.credential).then((res) => {
              if (!res.ok) {
                setStatus('error');
                setErrorMsg(
                  res.error ??
                    (es ? 'Error al verificar sesión.' : 'Verification failed.'),
                );
              } else {
                onSuccess();
              }
            });
          },
        });

        const container = buttonContainerRef.current;
        if (container) {
          const measuredWidth =
            buttonWrapperRef.current?.clientWidth ||
            (typeof window !== 'undefined' ? window.innerWidth - 72 : 280);
          const clampedWidth = Math.min(280, Math.max(200, Math.floor(measuredWidth)));
          container.innerHTML = '';
          gis.renderButton(container, {
            theme: resolvedTheme === 'dark' ? 'filled_black' : 'outline',
            size: 'large',
            text: 'continue_with',
            shape: 'pill',
            width: clampedWidth,
            locale,
          });
        }
        setStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : es
              ? 'No se pudo cargar Google Sign-In.'
              : 'Could not load Google Sign-In.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, es, locale, onComplete, onSuccess, resolvedTheme]);

  return (
    <>
      <div
        ref={buttonWrapperRef}
        style={{
          minHeight: 52,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          padding: '8px 0',
          overflow: 'hidden',
        }}
      >
        {status === 'verifying' ? (
          <span className="eq-badge eq-badge--forest" role="status" aria-live="polite">
            {es ? 'Verificando firma criptográfica…' : 'Verifying cryptographic token…'}
          </span>
        ) : (
          <div ref={buttonContainerRef} />
        )}
      </div>

      {status === 'loading' && (
        <p
          role="status"
          aria-live="polite"
          style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}
        >
          {es ? 'Cargando botón oficial de Google…' : 'Loading official Google button…'}
        </p>
      )}

      {status === 'error' && errorMsg && (
        <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--text-danger)' }}>
          {errorMsg}
        </p>
      )}
    </>
  );
};

export const GoogleSignInModal: React.FC = () => {
  const {
    user,
    resolvedTheme,
    cloudConfig,
    googleSignInModalOpen,
    closeGoogleSignIn,
    completeGoogleSignIn,
  } = useApp();

  const locale = user.locale;
  const es = locale === 'es';
  const isIosStandalone = useMemo(() => detectIosStandalonePwa(), []);
  const clientId = cloudConfig?.googleClientId;

  const handleOpenInSafari = () => {
    if (typeof window === 'undefined') return;
    window.open(window.location.href, '_blank', 'noopener,noreferrer');
  };

  return (
    <Modal
      open={googleSignInModalOpen}
      onClose={closeGoogleSignIn}
      title={`${t(locale, 'profileCloudSignIn')} (${es ? 'Opcional' : 'Optional'})`}
      closeLabel={t(locale, 'modalClose')}
    >
      <div className="eq-stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          {es
            ? 'Reserva tu apodo con una insignia #ID única, sincroniza tu progreso en la liga global y activa partidas PvP verificadas.'
            : 'Reserve your display name with a unique #ID badge, sync to the global leaderboard, and unlock server-verified PvP matches.'}
        </p>

        {isIosStandalone ? (
          <div
            className="eq-card eq-card--subtle eq-stack-sm"
            style={{
              padding: 14,
              width: '100%',
              textAlign: 'left',
              background: 'var(--bg-warning-subtle)',
              border: '1px solid var(--text-warning)',
            }}
          >
            <div className="eq-row" style={{ gap: 8, fontWeight: 700, fontSize: '0.86rem' }}>
              <Smartphone size={17} color="var(--text-warning)" aria-hidden="true" />
              <span>
                {es
                  ? 'Inicio de sesión desde la pantalla de inicio en iOS'
                  : 'Sign-in from iOS Home Screen app'}
              </span>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-primary)', lineHeight: 1.45 }}>
              {es
                ? 'iOS bloquea las ventanas emergentes de Google dentro de apps instaladas en la pantalla de inicio. Abre ELOQUEST en Safari para iniciar sesión con Google, o continúa entrenando sin conexión sin cuenta.'
                : 'iOS blocks Google sign-in popups inside Home Screen web apps. Open ELOQUEST in Safari to sign in with Google, or continue training offline with no account needed.'}
            </p>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--sm"
                style={{ flex: '1 1 160px' }}
                onClick={handleOpenInSafari}
              >
                <ExternalLink size={14} aria-hidden="true" />
                {es ? 'Abrir en Safari' : 'Open in Safari'}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--sm"
                onClick={closeGoogleSignIn}
              >
                {t(locale, 'cancel')}
              </button>
            </div>
          </div>
        ) : !clientId ? (
          <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--text-danger)' }}>
            {es
              ? 'El inicio de sesión con Google no está disponible en este momento.'
              : 'Google Sign-In is temporarily unavailable.'}
          </p>
        ) : (
          <GisButtonMount
            key={`${clientId}-${locale}-${resolvedTheme}`}
            clientId={clientId}
            locale={locale}
            resolvedTheme={resolvedTheme}
            onSuccess={closeGoogleSignIn}
            onComplete={completeGoogleSignIn}
          />
        )}

        <div
          className="eq-card eq-card--subtle eq-row"
          style={{ padding: 12, gap: 10, textAlign: 'left', width: '100%' }}
        >
          <ShieldCheck
            size={18}
            color="var(--eq-best)"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          />
          <p style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'Tu correo y nombre real se descartan inmediatamente en memoria en el servidor. Solo guardamos un hash HMAC-SHA256, tu apodo elegido y tus estadísticas de ajedrez.'
              : 'Your email and real name are discarded immediately in server memory. We store only a one-way HMAC-SHA256 hash, your chosen nickname, and your chess stats.'}
          </p>
        </div>
      </div>
    </Modal>
  );
};
