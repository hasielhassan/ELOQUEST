import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { LegalTab } from './LegalModal';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

interface CloudIdentityCardProps {
  onOpenLegal: (tab: LegalTab) => void;
  onAfterSync?: () => void;
}

export const CloudIdentityCard: React.FC<CloudIdentityCardProps> = ({
  onOpenLegal,
  onAfterSync,
}) => {
  const {
    user,
    pwa,
    cloudConfig,
    cloudUser,
    cloudLoading,
    cloudSyncing,
    cloudSyncNote,
    nameConflictSuggested,
    dismissNameConflict,
    startGoogleSignIn,
    updateCloudDisplayName,
    syncCloudCheckin,
    logoutCloud,
    deleteCloudAccount,
  } = useApp();

  const es = user.locale === 'es';
  const [nameInput, setNameInput] = useState<string>(cloudUser?.displayName ?? user.name);
  const [savingName, setSavingName] = useState<boolean>(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  useEffect(() => {
    setNameInput(cloudUser?.displayName ?? user.name);
  }, [cloudUser?.displayName, user.name]);

  const handleSaveName = async () => {
    setNameError(null);
    setSavingName(true);
    try {
      const res = await updateCloudDisplayName(nameInput);
      if (!res.ok) {
        setNameError(res.error ?? 'Error');
      } else {
        onAfterSync?.();
      }
    } finally {
      setSavingName(false);
    }
  };

  const handleCheckin = async () => {
    const ok = await syncCloudCheckin(false);
    if (ok) onAfterSync?.();
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const ok = await deleteCloudAccount();
      if (ok) {
        setConfirmDeleteOpen(false);
        onAfterSync?.();
      }
    } finally {
      setDeleting(false);
    }
  };

  const lastSyncLabel = cloudUser?.lastCheckinAt
    ? new Date(cloudUser.lastCheckinAt).toLocaleString()
    : es
      ? 'Aún sin check-in'
      : 'Not checked in yet';

  return (
    <div className="eq-card eq-stack">
      <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="eq-row" style={{ gap: 8 }}>
          {cloudUser ? (
            <Cloud size={19} color="var(--eq-best)" />
          ) : (
            <CloudOff size={19} color="var(--text-muted)" />
          )}
          <h3 style={{ fontSize: '1.12rem' }}>
            {es ? 'Identidad en la Nube (Opcional)' : 'Cloud Identity (Optional)'}
          </h3>
        </div>

        {cloudUser ? (
          <span className="eq-badge eq-badge--gold eq-mono">
            <UserCheck size={13} />
            {cloudUser.displayName}#{cloudUser.tag}
          </span>
        ) : (
          <span className="eq-badge eq-badge--forest">
            {es ? 'Modo 100% Local' : '100% Local Mode'}
          </span>
        )}
      </div>

      {/* Duplicate display name recommendation after registration or rename */}
      {cloudUser && (nameConflictSuggested || cloudUser.duplicateNameCount > 1) && (
        <div
          className="eq-card eq-card--subtle eq-row-between"
          style={{
            padding: '12px 14px',
            border: '1px solid var(--eq-gold-500)',
            background: 'var(--eq-gold-100)',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div className="eq-row" style={{ gap: 10, flex: 1 }}>
            <AlertTriangle size={18} color="#8a6500" style={{ flexShrink: 0 }} />
            <p style={{ fontSize: '0.8rem', color: '#1a2c24' }}>
              {es
                ? `Otro jugador registrado ya usa "${cloudUser.displayName}". Tu insignia única #${cloudUser.tag} te diferencia en el ranking — o puedes actualizar tu apodo abajo cuando quieras.`
                : `Another registered player already uses "${cloudUser.displayName}". Your unique #${cloudUser.tag} badge distinguishes you on leaderboards — or you can update your display name below.`}
            </p>
          </div>
          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm"
            onClick={dismissNameConflict}
          >
            {es ? 'Entendido' : 'Got it'}
          </button>
        </div>
      )}

      {/* Display Name Editor (works locally AND syncs to cloud when signed in) */}
      <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 14 }}>
        <label
          htmlFor="eq-display-name-input"
          className="eq-display-kicker"
          style={{ display: 'block' }}
        >
          {cloudUser
            ? es
              ? `Apodo Público (acompañado por #${cloudUser.tag})`
              : `Public Display Name (paired with #${cloudUser.tag})`
            : es
              ? 'Nombre de Jugador Local'
              : 'Local Player Name'}
        </label>
        <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            id="eq-display-name-input"
            type="text"
            value={nameInput}
            maxLength={24}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={es ? 'Tu apodo (no tu nombre real)' : 'Nickname (avoid real name)'}
            style={{
              flex: '1 1 200px',
              padding: '9px 12px',
              borderRadius: 12,
              border: '1.25px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.88rem',
              fontWeight: 600,
            }}
          />
          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--sm"
            disabled={savingName || nameInput.trim() === (cloudUser?.displayName ?? user.name)}
            onClick={() => void handleSaveName()}
          >
            {savingName
              ? es
                ? 'Guardando…'
                : 'Saving…'
              : es
                ? 'Guardar Apodo'
                : 'Save Name'}
          </button>
        </div>
        {nameError && (
          <p style={{ fontSize: '0.76rem', color: 'var(--eq-blunder)' }}>{nameError}</p>
        )}
      </div>

      {/* Signed-in vs Guest Cloud Actions */}
      {cloudUser ? (
        <div className="eq-stack-sm">
          <div
            className="eq-grid-2"
            style={{ gap: 10 }}
          >
            <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
              <div className="eq-display-kicker">
                {es ? 'ELO PvP Verificado' : 'Verified PvP ELO'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: 2 }}>
                {cloudUser.pvpElo}{' '}
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  (±{cloudUser.pvpRd})
                </span>
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                {cloudUser.pvpWins}W · {cloudUser.pvpDraws}D · {cloudUser.pvpLosses}L
              </div>
            </div>

            <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
              <div className="eq-display-kicker">
                {es ? 'Liga Semanal Cloud' : 'Cloud Weekly League'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: 2 }}>
                {cloudUser.weeklyXp} XP
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 2 }}>
                {es ? 'Último check-in' : 'Last check-in'}: {lastSyncLabel}
              </div>
            </div>
          </div>

          {cloudSyncNote && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              <CheckCircle2 size={13} style={{ display: 'inline', marginRight: 4 }} />
              {cloudSyncNote}
            </div>
          )}

          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--primary eq-btn--sm"
              disabled={cloudSyncing || !pwa.isOnline}
              onClick={() => void handleCheckin()}
            >
              <RefreshCw size={14} />
              {cloudSyncing
                ? es
                  ? 'Validando…'
                  : 'Checking in…'
                : es
                  ? 'Sincronizar Check-in'
                  : 'Sync Weekly Check-In'}
            </button>

            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={() => void logoutCloud()}
            >
              <LogOut size={14} />
              {es ? 'Cerrar Sesión Cloud' : 'Sign Out'}
            </button>

            <button
              type="button"
              className="eq-btn eq-btn--danger eq-btn--sm"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 size={14} />
              {es ? 'Eliminar Cuenta Cloud' : 'Delete Cloud Account'}
            </button>
          </div>
        </div>
      ) : (
        <div className="eq-stack-sm">
          <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'No necesitas cuenta para entrenar offline. Si deseas reservar tu apodo con insignia #ID única, sincronizar tu progreso en la Liga Global y jugar partidas PvP clasificatorias, inicia sesión opcionalmente con Google.'
              : 'No account is ever required to train offline. Optionally sign in with Google to reserve your display name with a unique #ID badge, check in to the Global League, and play server-verified PvP matches.'}
          </p>

          <div className="eq-row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--primary eq-btn--sm"
              disabled={cloudLoading || !pwa.isOnline || !cloudConfig?.googleAuthEnabled}
              onClick={() => startGoogleSignIn('profile')}
            >
              <ShieldCheck size={15} />
              {es ? 'Continuar con Google (Opcional)' : 'Continue with Google (Optional)'}
            </button>

            {!cloudLoading && (!pwa.isOnline || !cloudConfig?.googleAuthEnabled) && (
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {!pwa.isOnline
                  ? es
                    ? 'Sin conexión — disponible cuando vuelvas a estar online.'
                    : 'Offline — available when back online.'
                  : es
                    ? 'Configura GOOGLE_CLIENT_ID y secrets en Cloudflare Workers para activar el inicio de sesión.'
                    : 'Configure GOOGLE_CLIENT_ID & Worker secrets in Cloudflare to enable Google Sign-In.'}
              </span>
            )}
          </div>

          <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <ShieldCheck size={12} style={{ display: 'inline', marginRight: 4 }} />
            {es
              ? 'Cero PII sensible: nunca almacenamos tu correo electrónico ni tu nombre real (solo un hash criptográfico + apodo + estadísticas). Al registrarte aceptas la '
              : 'Zero sensitive PII: we never store your email or real name (only a one-way cryptographic hash, chosen nickname, and chess stats). By signing in you agree to our '}
            <button
              type="button"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--accent-primary)',
                textDecoration: 'underline',
                cursor: 'pointer',
                fontSize: 'inherit',
              }}
              onClick={() => onOpenLegal('privacy')}
            >
              {es ? 'Política de Privacidad' : 'Privacy Policy'}
            </button>
            {es ? ' y los ' : ' and '}
            <button
              type="button"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--accent-primary)',
                textDecoration: 'underline',
                cursor: 'pointer',
                fontSize: 'inherit',
              }}
              onClick={() => onOpenLegal('terms')}
            >
              {es ? 'Términos de Servicio' : 'Terms of Service'}
            </button>
            .
          </p>
        </div>
      )}

      {/* 1-Click Cloud Account Deletion Confirmation Modal */}
      <Modal
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={es ? '¿Eliminar tu cuenta en la nube?' : 'Delete your cloud account?'}
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'Esta acción borra inmediatamente tu perfil público, tu insignia #ID, tu ranking global y el hash de tu inicio de sesión con Google de Cloudflare D1. Tu progreso guardado localmente en este dispositivo NO se borrará.'
              : 'This immediately and permanently erases your public profile, #ID badge, leaderboard rank, and hashed Google sign-in link from Cloudflare D1. Your local progress stored on this device will NOT be erased.'}
          </p>
          <div className="eq-row" style={{ gap: 10 }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline"
              style={{ flex: 1 }}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              {es ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--danger"
              style={{ flex: 1 }}
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting
                ? es
                  ? 'Eliminando…'
                  : 'Deleting…'
                : es
                  ? 'Sí, Eliminar de la Nube'
                  : 'Yes, Delete Cloud Account'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
