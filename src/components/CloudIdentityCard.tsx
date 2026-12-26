import React, { useState } from 'react';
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
import { t } from '../core/i18n/translations';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';
import type { LegalTab } from './LegalModal';

interface CloudIdentityCardProps {
  onOpenLegal: (tab: LegalTab) => void;
  onAfterSync?: () => void;
}

const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 20;

function isUnmodifiedLeftClick(e: React.MouseEvent<HTMLAnchorElement>): boolean {
  return !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);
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

  const locale = user.locale;
  const es = locale === 'es';
  const currentSavedName = cloudUser?.displayName ?? user.name;
  const [draftName, setDraftName] = useState<string | null>(null);
  const [savingName, setSavingName] = useState<boolean>(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  const nameInput = draftName ?? currentSavedName;

  const validateName = (value: string): string | null => {
    const trimmed = value.trim();
    if (trimmed.length < MIN_NAME_LENGTH || trimmed.length > MAX_NAME_LENGTH) {
      return es
        ? `El apodo debe tener entre ${MIN_NAME_LENGTH} y ${MAX_NAME_LENGTH} caracteres.`
        : `Display name must be between ${MIN_NAME_LENGTH} and ${MAX_NAME_LENGTH} characters.`;
    }
    return null;
  };

  const handleNameBlur = () => {
    setNameError(validateName(nameInput));
  };

  const handleSaveName = async () => {
    const validationErr = validateName(nameInput);
    if (validationErr) {
      setNameError(validationErr);
      return;
    }
    setNameError(null);
    setSavingName(true);
    try {
      const res = await updateCloudDisplayName(nameInput.trim());
      if (!res.ok) {
        setNameError(res.error ?? (es ? 'No se pudo guardar el nombre.' : 'Could not save name.'));
      } else {
        setDraftName(null);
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
    ? new Date(cloudUser.lastCheckinAt).toLocaleString(locale)
    : es
      ? 'Aún sin check-in'
      : 'Not checked in yet';

  const privacyHref = es ? '/es/privacy' : '/privacy';
  const termsHref = es ? '/es/terms' : '/terms';

  const handleLegalClick = (tab: LegalTab) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isUnmodifiedLeftClick(e)) return;
    e.preventDefault();
    onOpenLegal(tab);
  };

  const trimmedInput = nameInput.trim();
  const isNameUnchanged = trimmedInput === currentSavedName;

  return (
    <div className="eq-card eq-stack">
      <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="eq-row" style={{ gap: 8 }}>
          {cloudUser ? (
            <Cloud size={19} color="var(--eq-best)" aria-hidden="true" />
          ) : (
            <CloudOff size={19} color="var(--text-muted)" aria-hidden="true" />
          )}
          <h3 style={{ fontSize: '1.12rem' }}>{t(locale, 'profileCloudTitle')}</h3>
        </div>

        {cloudUser ? (
          <span className="eq-badge eq-badge--gold eq-mono">
            <UserCheck size={13} aria-hidden="true" />
            {cloudUser.displayName}#{cloudUser.tag}
          </span>
        ) : (
          <span className="eq-badge eq-badge--forest">
            {es ? 'Modo local sin conexión' : 'Local-first mode'}
          </span>
        )}
      </div>

      {/* Duplicate display name recommendation after registration or rename */}
      {cloudUser && (nameConflictSuggested || cloudUser.duplicateNameCount > 1) && (
        <div
          className="eq-card eq-card--subtle eq-row-between"
          style={{
            padding: '12px 14px',
            border: '1px solid var(--text-warning)',
            background: 'var(--bg-warning-subtle)',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div className="eq-row" style={{ gap: 10, flex: '1 1 220px' }}>
            <AlertTriangle
              size={18}
              color="var(--text-warning)"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            />
            <p style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
              {es
                ? `Otro jugador registrado ya usa "${cloudUser.displayName}". Tu insignia única #${cloudUser.tag} te diferencia en el ranking, o puedes actualizar tu apodo abajo cuando quieras.`
                : `Another registered player already uses "${cloudUser.displayName}". Your unique #${cloudUser.tag} badge distinguishes you on leaderboards, or you can update your display name below.`}
            </p>
          </div>
          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm"
            onClick={dismissNameConflict}
          >
            {t(locale, 'dismiss')}
          </button>
        </div>
      )}

      {/* Display Name Editor (works locally and syncs to cloud when signed in) */}
      <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 14 }}>
        <label
          htmlFor="eq-display-name-input"
          className="eq-display-kicker"
          style={{ display: 'block' }}
        >
          {cloudUser
            ? `${t(locale, 'profileDisplayNameLabel')} (#${cloudUser.tag})`
            : t(locale, 'profileDisplayNameLabel')}
        </label>
        <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            id="eq-display-name-input"
            type="text"
            className="eq-input"
            value={nameInput}
            maxLength={MAX_NAME_LENGTH}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? 'eq-display-name-error' : undefined}
            onChange={(e) => {
              const next = e.target.value;
              setDraftName(next);
              if (nameError && validateName(next) === null) {
                setNameError(null);
              }
            }}
            onBlur={handleNameBlur}
            placeholder={t(locale, 'onboardingNamePlaceholder')}
            style={{
              flex: '1 1 200px',
              minWidth: 0,
              padding: '9px 12px',
              fontWeight: 600,
            }}
          />
          <button
            type="button"
            className="eq-btn eq-btn--primary eq-btn--sm"
            disabled={savingName || isNameUnchanged || Boolean(validateName(nameInput))}
            onClick={() => void handleSaveName()}
          >
            {savingName
              ? es
                ? 'Guardando…'
                : 'Saving…'
              : t(locale, 'profileSaveName')}
          </button>
        </div>
        {nameError && (
          <p
            id="eq-display-name-error"
            role="alert"
            style={{ fontSize: '0.78rem', color: 'var(--text-danger)', fontWeight: 600 }}
          >
            {nameError}
          </p>
        )}
      </div>

      {/* Signed-in vs Guest Cloud Actions */}
      {cloudUser ? (
        <div className="eq-stack-sm">
          <div className="eq-grid-2" style={{ gap: 10 }}>
            <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
              <div className="eq-display-kicker">
                {es ? 'Elo PvP verificado' : 'Verified PvP Elo'}
              </div>
              <div
                className="eq-mono"
                style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 2 }}
              >
                {cloudUser.pvpElo}{' '}
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  (±{cloudUser.pvpRd})
                </span>
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                {cloudUser.pvpWins}
                {t(locale, 'profileWinShort')} · {cloudUser.pvpDraws}
                {t(locale, 'profileDrawShort')} · {cloudUser.pvpLosses}
                {t(locale, 'profileLossShort')}
              </div>
            </div>

            <div className="eq-card eq-card--subtle" style={{ padding: 12 }}>
              <div className="eq-display-kicker">{t(locale, 'weeklyLeague')}</div>
              <div
                className="eq-mono"
                style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 2 }}
              >
                {cloudUser.weeklyXp} XP
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 2 }}>
                {es ? 'Último check-in' : 'Last check-in'}: {lastSyncLabel}
              </div>
            </div>
          </div>

          {cloudSyncNote && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              <CheckCircle2
                size={13}
                aria-hidden="true"
                style={{ display: 'inline', marginRight: 4, verticalAlign: 'middle' }}
              />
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
              <RefreshCw size={14} aria-hidden="true" />
              {cloudSyncing
                ? es
                  ? 'Validando…'
                  : 'Checking in…'
                : t(locale, 'profileCloudCheckin')}
            </button>

            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={() => void logoutCloud()}
            >
              <LogOut size={14} aria-hidden="true" />
              {t(locale, 'profileCloudSignOut')}
            </button>

            <button
              type="button"
              className="eq-btn eq-btn--danger eq-btn--sm"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 size={14} aria-hidden="true" />
              {t(locale, 'profileCloudDelete')}
            </button>
          </div>
        </div>
      ) : (
        <div className="eq-stack-sm">
          <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'No necesitas cuenta para entrenar sin conexión. Si deseas reservar tu apodo con insignia #ID única, sincronizar tu progreso en la liga global y jugar partidas PvP clasificatorias, inicia sesión opcionalmente con Google.'
              : 'No account is required to train offline. Optionally sign in with Google to reserve your display name with a unique #ID badge, check in to the global league, and play server-verified PvP matches.'}
          </p>

          <div className="eq-row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--primary eq-btn--sm"
              disabled={cloudLoading || !pwa.isOnline || !cloudConfig?.googleAuthEnabled}
              onClick={() => startGoogleSignIn()}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              {t(locale, 'profileCloudSignIn')}
            </button>

            {!cloudLoading && (!pwa.isOnline || !cloudConfig?.googleAuthEnabled) && (
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {!pwa.isOnline
                  ? es
                    ? `${t(locale, 'offlineMode')}. Disponible cuando vuelvas a estar en línea.`
                    : `${t(locale, 'offlineMode')}. Available when you are back online.`
                  : es
                    ? 'El inicio de sesión con Google no está disponible en este momento.'
                    : 'Google Sign-In is currently unavailable.'}
              </span>
            )}
          </div>

          <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <ShieldCheck
              size={12}
              aria-hidden="true"
              style={{ display: 'inline', marginRight: 4, verticalAlign: 'middle' }}
            />
            {es
              ? 'Sin datos personales sensibles: nunca almacenamos tu correo electrónico ni tu nombre real (solo un hash criptográfico, tu apodo y tus estadísticas). Al registrarte aceptas la '
              : 'Zero sensitive PII: we never store your email or real name (only a one-way cryptographic hash, chosen nickname, and chess stats). By signing in you agree to our '}
            <a
              href={privacyHref}
              onClick={handleLegalClick('privacy')}
              style={{
                color: 'var(--text-accent)',
                textDecoration: 'underline',
                fontWeight: 600,
              }}
            >
              {t(locale, 'profilePrivacyPolicy')}
            </a>
            {es ? ' y los ' : ' and '}
            <a
              href={termsHref}
              onClick={handleLegalClick('terms')}
              style={{
                color: 'var(--text-accent)',
                textDecoration: 'underline',
                fontWeight: 600,
              }}
            >
              {t(locale, 'profileTermsOfService')}
            </a>
            .
          </p>
        </div>
      )}

      {/* 1-Click Cloud Account Deletion Confirmation Modal */}
      <Modal
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={t(locale, 'confirmDeleteCloudTitle')}
        closeLabel={t(locale, 'modalClose')}
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            {t(locale, 'confirmDeleteCloudBody')}
          </p>
          <div className="eq-row" style={{ gap: 10 }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline"
              style={{ flex: 1 }}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              {t(locale, 'cancel')}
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
                : t(locale, 'confirmDeleteCloudAction')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
