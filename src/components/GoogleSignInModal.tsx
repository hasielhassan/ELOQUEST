import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { loadGoogleIdentityServices } from '../core/cloud/GoogleGisClient';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

export const GoogleSignInModal: React.FC = () => {
  const {
    user,
    cloudConfig,
    googleSignInModalOpen,
    closeGoogleSignIn,
    completeGoogleSignIn,
  } = useApp();

  const es = user.locale === 'es';
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'verifying' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!googleSignInModalOpen) return;
    const clientId = cloudConfig?.googleClientId;
    if (!clientId) {
      setStatus('error');
      setErrorMsg(
        es
          ? 'GOOGLE_CLIENT_ID aún no está configurado en el servidor.'
          : 'GOOGLE_CLIENT_ID is not configured on this deployment yet.',
      );
      return;
    }

    let cancelled = false;
    setStatus('loading');
    setErrorMsg(null);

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
              setErrorMsg(es ? 'Google no devolvió un token válido.' : 'Google did not return a valid token.');
              return;
            }
            setStatus('verifying');
            void completeGoogleSignIn(response.credential).then((res) => {
              if (!res.ok) {
                setStatus('error');
                setErrorMsg(res.error ?? (es ? 'Error al verificar sesión.' : 'Verification failed.'));
              } else {
                closeGoogleSignIn();
              }
            });
          },
        });

        const container = buttonContainerRef.current;
        if (container) {
          container.innerHTML = '';
          gis.renderButton(container, {
            theme: user.appTheme === 'dark' ? 'filled_black' : 'outline',
            size: 'large',
            text: 'continue_with',
            shape: 'pill',
            width: 280,
            locale: user.locale,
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
  }, [
    closeGoogleSignIn,
    cloudConfig?.googleClientId,
    completeGoogleSignIn,
    es,
    googleSignInModalOpen,
    user.appTheme,
    user.locale,
  ]);

  return (
    <Modal
      open={googleSignInModalOpen}
      onClose={closeGoogleSignIn}
      title={es ? 'Iniciar sesión con Google (Opcional)' : 'Sign in with Google (Optional)'}
    >
      <div className="eq-stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          {es
            ? 'Reserva tu apodo con una insignia #ID única, sincroniza tu progreso en la Liga Global y activa partidas PvP verificadas.'
            : 'Reserve your display name with a unique #ID badge, sync to the Global League, and unlock server-verified PvP matches.'}
        </p>

        <div
          style={{
            minHeight: 52,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100%',
            padding: '8px 0',
          }}
        >
          {status === 'verifying' ? (
            <span className="eq-badge eq-badge--forest">
              {es ? 'Verificando firma criptográfica…' : 'Verifying cryptographic token…'}
            </span>
          ) : (
            <div ref={buttonContainerRef} />
          )}
        </div>

        {status === 'loading' && (
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {es ? 'Cargando botón oficial de Google…' : 'Loading official Google button…'}
          </p>
        )}

        {status === 'error' && errorMsg && (
          <p style={{ fontSize: '0.8rem', color: 'var(--eq-blunder)' }}>{errorMsg}</p>
        )}

        <div
          className="eq-card eq-card--subtle eq-row"
          style={{ padding: 12, gap: 10, textAlign: 'left', width: '100%' }}
        >
          <ShieldCheck size={18} color="var(--eq-best)" style={{ flexShrink: 0 }} />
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
