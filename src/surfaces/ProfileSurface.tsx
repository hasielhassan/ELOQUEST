import React, { useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Cpu,
  Download,
  Microscope,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { EloChart } from '../components/EloChart';
import { RadarChart } from '../components/RadarChart';
import { t } from '../core/i18n/translations';
import type { BoardThemeId } from '../core/storage/types';
import {
  getPlayerTier,
  isProvisionalRating,
} from '../core/training/RatingEngine';
import { Modal } from '../design-system/components/Modal';
import { ProgressRing } from '../design-system/components/ProgressRing';
import { buildWeeklyLeaderboard } from '../data/league';
import { useApp } from '../state/AppContext';

const BOARD_SWATCHES: Array<{
  id: BoardThemeId;
  label: string;
  light: string;
  dark: string;
}> = [
  { id: 'forest', label: 'Forest', light: '#eef2e6', dark: '#4b7360' },
  { id: 'walnut', label: 'Walnut', light: '#f0dfc8', dark: '#9c6b47' },
  { id: 'slate', label: 'Slate', light: '#e4e9ed', dark: '#5b7183' },
  { id: 'obsidian', label: 'Obsidian', light: '#b9c4be', dark: '#25362f' },
];

export const ProfileSurface: React.FC = () => {
  const {
    user,
    engineStatus,
    pwa,
    openArenaWithIntent,
    setAppTheme,
    setBoardTheme,
    setLocale,
    updateUser,
    resetOnboarding,
    resetAllData,
    exportBackup,
    importBackup,
    triggerPwaInstall,
    pushToast,
  } = useApp();

  const es = user.locale === 'es';
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const avgAccuracy =
    user.accuracyHistory.length > 0
      ? Math.round(
          user.accuracyHistory.reduce((a, b) => a + b, 0) /
            user.accuracyHistory.length,
        )
      : 78;

  const leaderboard = buildWeeklyLeaderboard(user.name, user.elo, user.xp);
  const top3 = [leaderboard[1], leaderboard[0], leaderboard[2]].filter(Boolean); // Podium order: 2nd, 1st, 3rd
  const rest = leaderboard.slice(3);

  const handleDownloadBackup = () => {
    const json = exportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eloquest-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(es ? 'Respaldo descargado' : 'Backup downloaded', 'xp');
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ok = importBackup(String(reader.result || ''));
      if (!ok) {
        pushToast(es ? 'Archivo de respaldo inválido' : 'Invalid backup file', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const achievements = [
    {
      label: es ? 'Primer Drill' : 'First Drill',
      unlocked: user.completedPuzzles.length >= 1,
    },
    {
      label: 'Rush 3+',
      unlocked: user.puzzleRushBest >= 3,
    },
    {
      label: 'Vs Stockfish',
      unlocked: user.gamesPlayed >= 1,
    },
    {
      label: es ? 'Nivel 2+' : 'Level 2+',
      unlocked: user.level >= 2,
    },
    {
      label: 'ELO 1000+',
      unlocked: user.elo >= 1000,
    },
    {
      label: es ? '3 Módulos' : '3 Modules',
      unlocked: user.completedNodes.length >= 3,
    },
  ];

  return (
    <div className="eq-stack-lg eq-animate-in">
      {/* Header */}
      <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="eq-display-kicker">{t(user.locale, 'masterChess')}</div>
          <h1 className="eq-display-hero">{t(user.locale, 'scoreTitle')}</h1>
        </div>
        <button
          type="button"
          className="eq-btn eq-btn--outline eq-btn--sm"
          onClick={resetOnboarding}
        >
          <RotateCcw size={14} /> {t(user.locale, 'retakeDiagnostic')}
        </button>
      </div>

      {/* Top Row: Score Ring Hero + Weekly League Podium (Directly inspired by Visual Reference 1!) */}
      <div className="eq-grid-12">
        {/* Left: Circular Score Ring + Record */}
        <div
          className="eq-col-5 eq-card eq-card--forest"
          style={{
            padding: 26,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 16,
          }}
        >
          <ProgressRing
            percent={avgAccuracy}
            label={t(user.locale, 'accuracy')}
            accentColor="var(--eq-gold-500)"
          />
          <div>
            <h2 style={{ fontSize: '1.45rem' }}>{user.name}</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-on-hero-muted)', marginTop: 2 }}>
              {getPlayerTier(user.elo, user.locale)} · LVL {user.level} · ELO {user.elo}
              {isProvisionalRating(user.ratingDeviation, user.gamesPlayed)
                ? ` (±${user.ratingDeviation} · ${es ? 'Provisional' : 'Provisional'})`
                : ''}
            </p>
            {typeof user.puzzleRating === 'number' && (
              <p style={{ fontSize: '0.74rem', color: 'var(--text-on-hero-muted)', opacity: 0.85, marginTop: 3 }}>
                {es
                  ? `Rating táctico de calibración: ${user.puzzleRating}`
                  : `Placement puzzle rating: ${user.puzzleRating}`}
              </p>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
              width: '100%',
            }}
          >
            <div style={{ padding: 10, borderRadius: 14, background: 'rgba(255,255,255,0.1)' }}>
              <div style={{ fontSize: '0.68rem', opacity: 0.78, fontWeight: 700 }}>
                {es ? 'GANADAS' : 'WINS'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--eq-gold-400)' }}>
                {user.wins}
              </div>
            </div>
            <div style={{ padding: 10, borderRadius: 14, background: 'rgba(255,255,255,0.1)' }}>
              <div style={{ fontSize: '0.68rem', opacity: 0.78, fontWeight: 700 }}>
                {es ? 'TABLAS' : 'DRAWS'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                {user.draws}
              </div>
            </div>
            <div style={{ padding: 10, borderRadius: 14, background: 'rgba(255,255,255,0.1)' }}>
              <div style={{ fontSize: '0.68rem', opacity: 0.78, fontWeight: 700 }}>
                {es ? 'DERROTAS' : 'LOSSES'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                {user.losses}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Top-3 Podium & League List (Visual Reference 1) */}
        <div className="eq-col-7 eq-card eq-stack">
          <div className="eq-row-between">
            <div className="eq-row" style={{ gap: 8 }}>
              <Trophy size={18} color="var(--eq-gold-600)" />
              <h3 style={{ fontSize: '1.08rem' }}>{t(user.locale, 'weeklyLeague')}</h3>
            </div>
            <span className="eq-badge eq-badge--gold">Top 7</span>
          </div>

          {/* Podium */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
              alignItems: 'end',
              paddingTop: 10,
            }}
          >
            {top3.map((entry, idx) => {
              const rank = idx === 0 ? 2 : idx === 1 ? 1 : 3;
              const isFirst = rank === 1;
              return (
                <div
                  key={entry.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                    padding: isFirst ? '16px 8px' : '12px 8px',
                    borderRadius: 18,
                    background: entry.isUser
                      ? 'var(--bg-highlight-row)'
                      : 'var(--bg-surface-subtle)',
                    border: isFirst
                      ? '1.5px solid var(--eq-gold-500)'
                      : '1px solid transparent',
                    transform: isFirst ? 'translateY(-6px)' : undefined,
                  }}
                >
                  <div style={{ position: 'relative' }}>
                    <div
                      style={{
                        width: isFirst ? 54 : 44,
                        height: isFirst ? 54 : 44,
                        borderRadius: '50%',
                        background: entry.isUser
                          ? 'var(--eq-forest-700)'
                          : 'var(--eq-forest-600)',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: isFirst ? '1rem' : '0.84rem',
                      }}
                    >
                      {entry.initials}
                    </div>
                    <span
                      className="eq-mono"
                      style={{
                        position: 'absolute',
                        bottom: -3,
                        right: -4,
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: 'var(--eq-gold-500)',
                        color: '#1a2c24',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        border: '2px solid var(--bg-surface)',
                      }}
                    >
                      {rank}
                    </span>
                  </div>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      textAlign: 'center',
                      color: entry.isUser
                        ? 'var(--text-highlight-row)'
                        : 'var(--text-primary)',
                    }}
                  >
                    {entry.name}
                  </div>
                  <span className="eq-badge eq-badge--forest eq-mono">
                    {entry.xp} XP
                  </span>
                </div>
              );
            })}
          </div>

          {/* Ranks 4..7 */}
          <div className="eq-stack-sm" style={{ gap: 6 }}>
            {rest.map((entry, idx) => (
              <div
                key={entry.id}
                className="eq-row-between"
                style={{
                  padding: '9px 12px',
                  borderRadius: 12,
                  background: entry.isUser
                    ? 'var(--bg-highlight-row)'
                    : 'var(--bg-surface-subtle)',
                  fontSize: '0.84rem',
                  color: entry.isUser
                    ? 'var(--text-highlight-row)'
                    : 'var(--text-primary)',
                }}
              >
                <div className="eq-row" style={{ gap: 10 }}>
                  <span
                    className="eq-mono"
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      background: 'var(--eq-gold-500)',
                      color: '#1a2c24',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                    }}
                  >
                    {idx + 4}
                  </span>
                  <span style={{ fontWeight: entry.isUser ? 800 : 600 }}>
                    {entry.name} {entry.isUser ? (es ? '(Tú)' : '(You)') : ''}
                  </span>
                </div>
                <span className="eq-mono" style={{ fontWeight: 700 }}>
                  {entry.xp} XP
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Analytics Row: Skill Radar + ELO Progression + Achievements */}
      <div className="eq-grid-12">
        <div className="eq-col-6 eq-card">
          <h3 style={{ fontSize: '1.08rem', marginBottom: 12 }}>
            {t(user.locale, 'skillRadar')}
          </h3>
          <RadarChart skills={user.skills} locale={user.locale} />
        </div>

        <div className="eq-col-6 eq-stack">
          <div className="eq-card">
            <div className="eq-row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ fontSize: '1.08rem' }}>{t(user.locale, 'eloProgress')}</h3>
              <span className="eq-badge eq-badge--forest eq-mono">
                {user.elo} ELO
              </span>
            </div>
            <EloChart values={user.eloHistory} />
          </div>

          <div className="eq-card">
            <h3 style={{ fontSize: '1.08rem', marginBottom: 12 }}>
              {es ? 'Insignias Desbloqueadas' : 'Achievements'}
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {achievements.map((a) => (
                <div
                  key={a.label}
                  className="eq-card eq-card--subtle"
                  style={{
                    padding: 12,
                    textAlign: 'center',
                    opacity: a.unlocked ? 1 : 0.45,
                    border: a.unlocked
                      ? '1px solid var(--eq-gold-500)'
                      : '1px solid transparent',
                  }}
                >
                  <Award
                    size={22}
                    color={a.unlocked ? 'var(--eq-gold-600)' : 'var(--text-muted)'}
                    style={{ margin: '0 auto 4px' }}
                  />
                  <div style={{ fontSize: '0.74rem', fontWeight: 700 }}>{a.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Matches Archive (Re-open in Stockfish 19 Lab!) */}
      <div className="eq-card eq-stack">
        <div className="eq-row-between">
          <h3 style={{ fontSize: '1.12rem' }}>{t(user.locale, 'recentMatches')}</h3>
          <span className="eq-badge eq-badge--forest eq-mono">
            {user.gameArchive.length}
          </span>
        </div>

        {user.gameArchive.length === 0 ? (
          <div
            className="eq-card eq-card--subtle"
            style={{ textAlign: 'center', padding: 24, fontSize: '0.88rem', color: 'var(--text-secondary)' }}
          >
            {es
              ? 'Juega tu primera partida en Arena IA para guardarla y analizarla aquí con Stockfish 19.'
              : 'Play your first match in Arena to archive and review it here with Stockfish 19.'}
          </div>
        ) : (
          <div className="eq-stack-sm">
            {user.gameArchive.slice(0, 8).map((g) => (
              <div
                key={g.id}
                className="eq-card eq-card--subtle eq-row-between"
                style={{ padding: '12px 16px', flexWrap: 'wrap', gap: 10 }}
              >
                <div className="eq-row" style={{ gap: 12 }}>
                  <span
                    className="eq-badge"
                    style={{
                      background:
                        g.result === 'win'
                          ? 'var(--eq-best)'
                          : g.result === 'loss'
                            ? 'var(--eq-blunder)'
                            : 'var(--text-muted)',
                      color: '#ffffff',
                      textTransform: 'uppercase',
                    }}
                  >
                    {g.result}
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      {g.opponentName} · {g.timeControlLabel}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {g.termination} · {g.movesCount} plies · {g.accuracy}%{' '}
                      {t(user.locale, 'accuracy')} ·{' '}
                      {new Date(g.playedAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() =>
                    openArenaWithIntent({ tab: 'analysis', pgn: g.pgn })
                  }
                >
                  <Microscope size={14} />
                  {t(user.locale, 'reviewGame')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* App Settings, PWA Status & Data Portability */}
      <div className="eq-card eq-stack">
        <h3 style={{ fontSize: '1.12rem' }}>{t(user.locale, 'settings')}</h3>

        <div className="eq-grid-2">
          {/* Appearance & Language */}
          <div className="eq-card eq-card--subtle eq-stack-sm">
            <div className="eq-display-kicker">
              {es ? 'Apariencia e Idioma' : 'Appearance & Language'}
            </div>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`eq-pill ${user.appTheme === 'light' ? 'eq-pill--active' : ''}`}
                onClick={() => setAppTheme('light')}
              >
                {es ? 'Editorial Claro' : 'Editorial Light'}
              </button>
              <button
                type="button"
                className={`eq-pill ${user.appTheme === 'dark' ? 'eq-pill--active' : ''}`}
                onClick={() => setAppTheme('dark')}
              >
                {es ? 'Obsidian Oscuro' : 'Obsidian Dark'}
              </button>
              <button
                type="button"
                className="eq-pill"
                onClick={() => setLocale(user.locale === 'en' ? 'es' : 'en')}
              >
                {user.locale === 'en' ? 'English (EN)' : 'Español (ES)'}
              </button>
            </div>

            <div className="eq-display-kicker" style={{ marginTop: 6 }}>
              {es ? 'Color del Tablero' : 'Board Theme'}
            </div>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {BOARD_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  className={`eq-pill ${user.boardTheme === sw.id ? 'eq-pill--forest' : ''}`}
                  style={{ padding: '6px 12px' }}
                  onClick={() => setBoardTheme(sw.id)}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 4,
                      background: `linear-gradient(135deg, ${sw.light} 50%, ${sw.dark} 50%)`,
                      border: '1px solid rgba(0,0,0,0.2)',
                    }}
                  />
                  {sw.label}
                </button>
              ))}
            </div>

            <label className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600, marginTop: 4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={user.showCoordinates}
                onChange={(e) =>
                  updateUser((prev) => ({
                    ...prev,
                    showCoordinates: e.target.checked,
                  }))
                }
              />
              {es ? 'Mostrar coordenadas (a-h, 1-8)' : 'Show board coordinates (a-h, 1-8)'}
            </label>
          </div>

          {/* PWA & Engine Runtime Diagnostics */}
          <div className="eq-card eq-card--subtle eq-stack-sm">
            <div className="eq-display-kicker">
              {es ? 'Estado App & Motor Local' : 'PWA & Local Engine Status'}
            </div>
            <div className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <Cpu size={16} color="var(--eq-best)" />
              Stockfish 19 WASM: {engineStatus.toUpperCase()}
            </div>
            <div className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <ShieldCheck size={16} color="var(--eq-best)" />
              {pwa.isOnline
                ? es
                  ? 'Conectado · Caché offline activa'
                  : 'Online · Offline precache active'
                : t(user.locale, 'offlineMode')}
            </div>
            <div className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              {pwa.isInstalled ? (
                <>
                  <CheckCircle2 size={16} color="var(--eq-best)" />
                  {t(user.locale, 'installed')}
                </>
              ) : (
                <button
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--sm"
                  onClick={() => void triggerPwaInstall()}
                >
                  <Smartphone size={15} />
                  {t(user.locale, 'installApp')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Data Export / Import / Reset */}
        <div className="eq-row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm"
            onClick={handleDownloadBackup}
          >
            <Download size={15} /> {t(user.locale, 'exportBackup')}
          </button>

          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> {t(user.locale, 'importBackup')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="eq-sr-only"
            onChange={handleFileImport}
          />

          <button
            type="button"
            className="eq-btn eq-btn--danger eq-btn--sm"
            onClick={() => setConfirmResetOpen(true)}
          >
            <Trash2 size={15} /> {t(user.locale, 'resetProgress')}
          </button>
        </div>
      </div>

      {/* Confirm Reset Modal */}
      <Modal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title={es ? '¿Reiniciar todo el progreso?' : 'Reset all local progress?'}
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'Esto borrará tu historial de partidas, ELO, tarjetas SRS y logros guardados en este dispositivo. Exporta un respaldo antes si quieres conservarlos.'
              : 'This clears your local game archive, ELO history, SM-2 cards, and badges on this device. Export a backup first if you want to keep them.'}
          </p>
          <div className="eq-row" style={{ gap: 10 }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline"
              style={{ flex: 1 }}
              onClick={() => setConfirmResetOpen(false)}
            >
              {es ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--danger"
              style={{ flex: 1 }}
              onClick={() => {
                resetAllData();
                setConfirmResetOpen(false);
              }}
            >
              {es ? 'Sí, Reiniciar' : 'Yes, Reset'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
