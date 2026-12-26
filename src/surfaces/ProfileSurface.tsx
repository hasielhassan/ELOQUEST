import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  FileText,
  Globe,
  Microscope,
  RotateCcw,
  Scale,
  ShieldCheck,
  Smartphone,
  Swords,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { CloudIdentityCard } from '../components/CloudIdentityCard';
import { EloChart } from '../components/EloChart';
import { LegalModal, type LegalTab } from '../components/LegalModal';
import { RadarChart } from '../components/RadarChart';
import {
  cloudService,
  type CloudLeaderboardEntry,
} from '../core/cloud/CloudService';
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
    cloudUser,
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
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');
  const [boardTab, setBoardTab] = useState<'weekly' | 'pvp'>('weekly');
  const [cloudEntries, setCloudEntries] = useState<CloudLeaderboardEntry[] | null>(null);
  const [cloudBoardWeek, setCloudBoardWeek] = useState<string>('');
  const [loadingBoard, setLoadingBoard] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const loadLeaderboard = useCallback(
    async (kind: 'weekly' | 'pvp') => {
      if (!pwa.isOnline) {
        setCloudEntries(null);
        return;
      }
      setLoadingBoard(true);
      try {
        const res = await cloudService.fetchLeaderboard(kind);
        if (res) {
          setCloudEntries(res.entries);
          setCloudBoardWeek(res.weekKey);
        } else {
          setCloudEntries(null);
        }
      } finally {
        setLoadingBoard(false);
      }
    },
    [pwa.isOnline],
  );

  useEffect(() => {
    void loadLeaderboard(boardTab);
  }, [boardTab, loadLeaderboard]);

  const avgAccuracy =
    user.accuracyHistory.length > 0
      ? Math.round(
          user.accuracyHistory.reduce((a, b) => a + b, 0) /
            user.accuracyHistory.length,
        )
      : 78;

  const localLeaderboard = buildWeeklyLeaderboard(user.name, user.elo, user.xp);
  const usingCloudBoard = cloudEntries !== null;

  interface DisplayRankRow {
    id: string;
    name: string;
    tag?: string;
    rating: number;
    xp: number;
    initials: string;
    isUser: boolean;
    verified?: boolean;
    games?: number;
  }

  const displayRows: DisplayRankRow[] = usingCloudBoard
    ? cloudEntries.map((entry) => {
        const initials =
          entry.displayName
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('') || 'EQ';
        return {
          id: entry.id || `${entry.tag}-${entry.rank}`,
          name: entry.displayName,
          tag: entry.tag,
          rating: entry.rating,
          xp: entry.xp,
          initials,
          isUser:
            entry.isCurrentUser ||
            (cloudUser != null && entry.tag === cloudUser.tag),
          verified: entry.verified,
          games: entry.games,
        };
      })
    : localLeaderboard.map((e) => ({
        id: e.id,
        name: e.name,
        rating: e.rating,
        xp: e.xp,
        initials: e.initials,
        isUser: Boolean(e.isUser),
      }));

  const top3 = [displayRows[1], displayRows[0], displayRows[2]].filter(Boolean); // Podium order: 2nd, 1st, 3rd
  const rest = displayRows.slice(3, 12);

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
    if (file.size > 1024 * 1024) {
      pushToast(
        es
          ? 'El archivo de respaldo supera el límite de 1 MB'
          : 'Backup file exceeds the 1 MB size limit',
        'error',
      );
      e.target.value = '';
      return;
    }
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

      {/* Top Row: Score Ring Hero + Weekly League Podium */}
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
            <h2 style={{ fontSize: '1.45rem' }}>
              {user.name}
              {cloudUser && (
                <span
                  className="eq-mono"
                  style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    marginLeft: 6,
                    color: 'var(--eq-gold-400)',
                  }}
                >
                  #{cloudUser.tag}
                </span>
              )}
            </h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-on-hero-muted)', marginTop: 2 }}>
              {getPlayerTier(user.elo, user.locale)} · LVL {user.level} · ELO {user.elo}
              {isProvisionalRating(user.ratingDeviation, user.gamesPlayed)
                ? ` (±${user.ratingDeviation} · ${es ? 'Provisional' : 'Provisional'})`
                : ''}
            </p>
            {cloudUser && (
              <p style={{ fontSize: '0.76rem', color: 'var(--eq-gold-400)', fontWeight: 700, marginTop: 3 }}>
                {es
                  ? `PvP Verificado: ${cloudUser.pvpElo} ELO (${cloudUser.pvpGames} partidas)`
                  : `Verified PvP: ${cloudUser.pvpElo} ELO (${cloudUser.pvpGames} games)`}
              </p>
            )}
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

        {/* Right: Hybrid Local / Global Leaderboard (Weekly Academy XP + Verified PvP ELO) */}
        <div className="eq-col-7 eq-card eq-stack">
          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div className="eq-row" style={{ gap: 8 }}>
              <Trophy size={18} color="var(--eq-gold-600)" />
              <h3 style={{ fontSize: '1.08rem' }}>
                {boardTab === 'pvp'
                  ? es
                    ? 'Ranking PvP Verificado'
                    : 'Verified PvP Rankings'
                  : t(user.locale, 'weeklyLeague')}
              </h3>
            </div>

            <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`eq-pill ${boardTab === 'weekly' ? 'eq-pill--active' : ''}`}
                style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                onClick={() => setBoardTab('weekly')}
              >
                <Trophy size={12} /> {es ? 'Semanal' : 'Weekly'}
              </button>
              <button
                type="button"
                className={`eq-pill ${boardTab === 'pvp' ? 'eq-pill--active' : ''}`}
                style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                onClick={() => setBoardTab('pvp')}
              >
                <Swords size={12} /> PvP
              </button>
              <span className="eq-badge eq-badge--gold">
                {usingCloudBoard ? (
                  <>
                    <Cloud size={11} /> {es ? 'Global' : 'Global'}
                    {cloudBoardWeek && boardTab === 'weekly' ? ` · ${cloudBoardWeek}` : ''}
                  </>
                ) : (
                  <>
                    <Globe size={11} /> {es ? 'Local' : 'Local'}
                  </>
                )}
              </span>
            </div>
          </div>

          {loadingBoard ? (
            <div
              className="eq-card eq-card--subtle"
              style={{ textAlign: 'center', padding: 24, fontSize: '0.84rem', color: 'var(--text-muted)' }}
            >
              {es ? 'Cargando clasificación…' : 'Loading leaderboard…'}
            </div>
          ) : displayRows.length === 0 ? (
            <div
              className="eq-card eq-card--subtle eq-stack-sm"
              style={{ textAlign: 'center', padding: 24, alignItems: 'center' }}
            >
              <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                {boardTab === 'pvp'
                  ? es
                    ? 'Aún no hay partidas PvP clasificatorias registradas. ¡Invita a un amigo en Arena → Online Amigo para inaugurar el ranking!'
                    : 'No verified PvP matches recorded yet. Invite a friend in Arena → Online Friend to claim #1!'
                  : es
                    ? 'Aún no hay check-ins esta semana. Inicia sesión con Google y sincroniza tu progreso para aparecer primero.'
                    : 'No weekly check-ins yet this week. Sign in with Google below and check in to take #1!'}
              </p>
            </div>
          ) : (
            <>
              {/* Podium */}
              {top3.length > 0 && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${top3.length}, 1fr)`,
                    gap: 10,
                    alignItems: 'end',
                    paddingTop: 10,
                  }}
                >
                  {top3.map((entry, idx) => {
                    const rank =
                      top3.length === 3
                        ? idx === 0
                          ? 2
                          : idx === 1
                            ? 1
                            : 3
                        : idx + 1;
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
                          transform: isFirst && top3.length === 3 ? 'translateY(-6px)' : undefined,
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
                          {entry.tag && (
                            <span
                              className="eq-mono"
                              style={{ display: 'block', fontSize: '0.68rem', opacity: 0.72 }}
                            >
                              #{entry.tag}
                            </span>
                          )}
                        </div>
                        <span className="eq-badge eq-badge--forest eq-mono">
                          {boardTab === 'pvp' ? `${entry.rating} ELO` : `${entry.xp} XP`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Ranks 4+ */}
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
                        {entry.name}
                        {entry.tag ? (
                          <span className="eq-mono" style={{ fontSize: '0.74rem', opacity: 0.7, marginLeft: 4 }}>
                            #{entry.tag}
                          </span>
                        ) : null}{' '}
                        {entry.isUser ? (es ? '(Tú)' : '(You)') : ''}
                      </span>
                    </div>
                    <span className="eq-mono" style={{ fontWeight: 700 }}>
                      {boardTab === 'pvp' ? `${entry.rating} ELO` : `${entry.xp} XP`}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Optional Cloud Identity & Check-in Section */}
      <CloudIdentityCard
        onOpenLegal={openLegal}
        onAfterSync={() => void loadLeaderboard(boardTab)}
      />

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

        {/* Legal, Privacy & Open-Source Attributions (Stockfish 19 GPLv3) */}
        <div
          className="eq-row-between"
          style={{
            paddingTop: 14,
            borderTop: '1px solid var(--border-subtle)',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={() => openLegal('privacy')}
            >
              <ShieldCheck size={14} /> {es ? 'Política de Privacidad' : 'Privacy Policy'}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={() => openLegal('terms')}
            >
              <FileText size={14} /> {es ? 'Términos de Servicio' : 'Terms of Service'}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={() => openLegal('licenses')}
            >
              <Scale size={14} /> {es ? 'Licencias (Stockfish GPLv3)' : 'Licenses (Stockfish GPLv3)'}
            </button>
          </div>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {es ? 'Cero trackers · Tipografías locales' : 'Zero trackers · Self-hosted fonts'}
          </span>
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

      <LegalModal
        open={legalOpen}
        initialTab={legalTab}
        locale={user.locale}
        onClose={() => setLegalOpen(false)}
      />
    </div>
  );
};
