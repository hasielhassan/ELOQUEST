import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  EyeOff,
  FileText,
  Globe,
  Link2,
  LogOut,
  Microscope,
  RotateCcw,
  Scale,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  Upload,
  Volume2,
} from 'lucide-react';
import { CloudIdentityCard } from '../components/CloudIdentityCard';
import { EloChart } from '../components/EloChart';
import { InsightsDashboard } from '../components/InsightsDashboard';
import { LegalModal, type LegalTab } from '../components/LegalModal';
import { LocalModelsPanel } from '../components/LocalModelsPanel';
import { RadarChart } from '../components/RadarChart';
import {
  probeAvailableTiers,
  type TierAvailabilityStatus,
} from '../core/ai/CoachLlmService';
import { computeLocalInsights } from '../core/analytics/InsightsEngine';
import {
  DEFAULT_VOICE_RATE,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  webSpeechEngine,
} from '../core/audio/WebSpeechEngine';
import {
  cloudService,
  type CloudLeaderboardEntry,
} from '../core/cloud/CloudService';
import {
  buildLichessPkceAuthorizeUrl,
  disconnectLichessAccount,
  getLichessAuthStatus,
  type LichessAuthStatus,
} from '../core/cloud/LichessExplorerService';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import type {
  AppTheme,
  BoardThemeId,
  GameRecord,
  Locale,
  VoiceVerbosity,
} from '../core/storage/types';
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
  labelKey: TranslationKey;
  light: string;
  dark: string;
}> = [
  { id: 'forest', labelKey: 'boardThemeForest', light: '#eef2e6', dark: '#4b7360' },
  { id: 'walnut', labelKey: 'boardThemeWalnut', light: '#f0dfc8', dark: '#9c6b47' },
  { id: 'slate', labelKey: 'boardThemeSlate', light: '#e4e9ed', dark: '#5b7183' },
  { id: 'obsidian', labelKey: 'boardThemeObsidian', light: '#b9c4be', dark: '#25362f' },
];

function formatGameResult(result: GameRecord['result'], locale: Locale): string {
  if (locale === 'es') {
    if (result === 'win') return 'Victoria';
    if (result === 'loss') return 'Derrota';
    return 'Tablas';
  }
  if (result === 'win') return 'Win';
  if (result === 'loss') return 'Loss';
  return 'Draw';
}

export const ProfileSurface: React.FC = () => {
  const {
    user,
    cloudUser,
    engineStatus,
    pwa,
    navigate,
    openArenaWithIntent,
    setAppTheme,
    setBoardTheme,
    setLocale,
    toggleSound,
    setVoiceVerbosity,
    setVoiceRate,
    setBlindfoldMode,
    setCoachLlmEnabled,
    updateUser,
    resetOnboarding,
    resetAllData,
    exportBackup,
    importBackup,
    triggerPwaInstall,
    pushToast,
  } = useApp();

  const voiceVerbosityOptions: Array<{ value: VoiceVerbosity; labelKey: TranslationKey }> = [
    { value: 'off', labelKey: 'voiceOff' },
    { value: 'moves', labelKey: 'voiceMoves' },
    { value: 'coach', labelKey: 'voiceCoach' },
    { value: 'blindfold', labelKey: 'voiceBlindfold' },
  ];
  const currentVoiceVerbosity: VoiceVerbosity = user.voiceVerbosity ?? 'off';
  const currentVoiceRate = user.voiceRate ?? DEFAULT_VOICE_RATE;
  const speechSupported = webSpeechEngine.isSupported();

  const es = user.locale === 'es';
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');
  const [boardTab, setBoardTab] = useState<'weekly' | 'pvp'>('weekly');
  const [cloudEntries, setCloudEntries] = useState<CloudLeaderboardEntry[] | null>(null);
  const [cloudBoardWeek, setCloudBoardWeek] = useState<string>('');
  const [loadingBoard, setLoadingBoard] = useState<boolean>(false);
  const [coachTiers, setCoachTiers] = useState<TierAvailabilityStatus[]>([]);
  const [lichessAuth, setLichessAuth] = useState<LichessAuthStatus>(() =>
    getLichessAuthStatus(),
  );
  const [lichessBusy, setLichessBusy] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const localInsights = useMemo(
    () => computeLocalInsights(user.gameArchive),
    [user.gameArchive],
  );

  const radarSkills = useMemo(
    () =>
      localInsights.analyzedGames > 0
        ? {
            ...user.skills,
            openings: localInsights.derivedSkills.openings,
            endgames: localInsights.derivedSkills.endgames,
          }
        : user.skills,
    [
      localInsights.analyzedGames,
      localInsights.derivedSkills.endgames,
      localInsights.derivedSkills.openings,
      user.skills,
    ],
  );

  useEffect(() => {
    let active = true;
    void probeAvailableTiers()
      .then((tiers) => {
        if (active) setCoachTiers(tiers);
      })
      .catch(() => {
        // Fallback: Tier 0 deterministic is always available
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const syncAuth = () => setLichessAuth(getLichessAuthStatus());
    window.addEventListener('eloquest-lichess-auth-changed', syncAuth);
    window.addEventListener('storage', syncAuth);
    return () => {
      window.removeEventListener('eloquest-lichess-auth-changed', syncAuth);
      window.removeEventListener('storage', syncAuth);
    };
  }, []);

  const handleConnectLichess = useCallback(async () => {
    if (lichessBusy || typeof window === 'undefined') return;
    setLichessBusy(true);
    try {
      const redirectUri = `${window.location.origin}${window.location.pathname}`;
      const { url } = await buildLichessPkceAuthorizeUrl(redirectUri);
      window.location.assign(url);
    } catch {
      setLichessBusy(false);
    }
  }, [lichessBusy]);

  const handleDisconnectLichess = useCallback(async () => {
    if (lichessBusy) return;
    setLichessBusy(true);
    try {
      await disconnectLichessAccount();
      setLichessAuth(getLichessAuthStatus());
      window.dispatchEvent(new Event('eloquest-lichess-auth-changed'));
      pushToast(t(user.locale, 'explorerLichessDisconnected'), 'info');
    } finally {
      setLichessBusy(false);
    }
  }, [lichessBusy, pushToast, user.locale]);

  const tier1Status = coachTiers.find((tier) => tier.id === 'tier1-browser-ai');

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleLegalAnchorClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    tab: LegalTab,
  ) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      openLegal(tab);
    }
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
      label: es ? 'Primer ejercicio' : 'First drill',
      unlocked: user.completedPuzzles.length >= 1,
    },
    {
      label: 'Rush 3+',
      unlocked: user.puzzleRushBest >= 3,
    },
    {
      label: es ? 'Contra Stockfish' : 'Vs Stockfish',
      unlocked: user.gamesPlayed >= 1,
    },
    {
      label: es ? 'Nivel 2+' : 'Level 2+',
      unlocked: user.level >= 2,
    },
    {
      label: 'Elo 1000+',
      unlocked: user.elo >= 1000,
    },
    {
      label: es ? '3 módulos' : '3 modules',
      unlocked: user.completedNodes.length >= 3,
    },
  ];

  const themeOptions: Array<{ value: AppTheme; label: string }> = [
    { value: 'system', label: `${t(user.locale, 'themeSystem')} (Auto)` },
    { value: 'light', label: t(user.locale, 'themeLight') },
    { value: 'dark', label: t(user.locale, 'themeDark') },
  ];

  const engineStatusLabel =
    engineStatus === 'ready'
      ? t(user.locale, 'stockfishReady')
      : engineStatus === 'loading'
        ? t(user.locale, 'stockfishLoading')
        : engineStatus === 'error'
          ? t(user.locale, 'stockfishError')
          : t(user.locale, 'engineIdle');

  const offlineStatusLabel = !pwa.isOnline
    ? t(user.locale, 'offlineMode')
    : pwa.offlineReady
      ? t(user.locale, 'pwaOfflineActive')
      : t(user.locale, 'pwaOfflineUnavailable');

  const privacyHref = es ? '/es/privacy' : '/privacy';
  const termsHref = es ? '/es/terms' : '/terms';

  return (
    <div className="eq-stack-lg eq-animate-in">
      {/* Header */}
      <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="eq-display-kicker">{t(user.locale, 'masterChess')}</div>
          <h1 className="eq-display-hero" style={{ textTransform: 'none' }}>
            {t(user.locale, 'scoreTitle')}
          </h1>
        </div>
        <button
          type="button"
          className="eq-btn eq-btn--outline eq-btn--sm"
          onClick={resetOnboarding}
        >
          <RotateCcw size={14} aria-hidden="true" /> {t(user.locale, 'retakeDiagnostic')}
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
            onDark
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
              {getPlayerTier(user.elo, user.locale)} · {t(user.locale, 'levelShort')}{' '}
              {user.level} · Elo {user.elo}
              {isProvisionalRating(user.ratingDeviation, user.gamesPlayed)
                ? ` (±${user.ratingDeviation} · ${es ? 'Provisional' : 'Provisional'})`
                : ''}
            </p>
            {cloudUser && (
              <p style={{ fontSize: '0.76rem', color: 'var(--eq-gold-400)', fontWeight: 700, marginTop: 3 }}>
                {es
                  ? `PvP verificado: ${cloudUser.pvpElo} Elo (${cloudUser.pvpGames} partidas)`
                  : `Verified PvP: ${cloudUser.pvpElo} Elo (${cloudUser.pvpGames} games)`}
              </p>
            )}
            {typeof user.puzzleRating === 'number' && (
              <p style={{ fontSize: '0.74rem', color: 'var(--text-on-hero-muted)', opacity: 0.9, marginTop: 3 }}>
                {es
                  ? `Rating táctico de calibración: ${user.puzzleRating}`
                  : `Placement puzzle rating: ${user.puzzleRating}`}
              </p>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 10,
              width: '100%',
            }}
          >
            <div style={{ padding: 10, borderRadius: 14, background: 'rgba(255,255,255,0.1)', minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', opacity: 0.82, fontWeight: 700 }}>
                {es ? 'GANADAS' : 'WINS'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--eq-gold-400)' }}>
                {user.wins}
              </div>
            </div>
            <div style={{ padding: 10, borderRadius: 14, background: 'rgba(255,255,255,0.1)', minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', opacity: 0.82, fontWeight: 700 }}>
                {es ? 'TABLAS' : 'DRAWS'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                {user.draws}
              </div>
            </div>
            <div style={{ padding: 10, borderRadius: 14, background: 'rgba(255,255,255,0.1)', minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', opacity: 0.82, fontWeight: 700 }}>
                {es ? 'DERROTAS' : 'LOSSES'}
              </div>
              <div className="eq-mono" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                {user.losses}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Hybrid Local / Global Leaderboard (Weekly Academy XP + Verified PvP ELO) */}
        <div className="eq-col-7 eq-card eq-stack">
          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div className="eq-row" style={{ gap: 8 }}>
              <Trophy size={18} color="var(--text-gold)" aria-hidden="true" />
              <h2 style={{ fontSize: '1.08rem' }}>
                {boardTab === 'pvp'
                  ? es
                    ? 'Ranking PvP verificado'
                    : 'Verified PvP rankings'
                  : t(user.locale, 'weeklyLeague')}
              </h2>
            </div>

            <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <div
                role="tablist"
                aria-label={t(user.locale, 'leaderboard')}
                className="eq-row"
                style={{ gap: 6 }}
              >
                <button
                  id="profile-lb-tab-weekly"
                  type="button"
                  role="tab"
                  aria-selected={boardTab === 'weekly'}
                  aria-controls="profile-lb-panel"
                  className={`eq-pill ${boardTab === 'weekly' ? 'eq-pill--active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                  onClick={() => setBoardTab('weekly')}
                >
                  <Trophy size={12} aria-hidden="true" /> {es ? 'Semanal' : 'Weekly'}
                </button>
                <button
                  id="profile-lb-tab-pvp"
                  type="button"
                  role="tab"
                  aria-selected={boardTab === 'pvp'}
                  aria-controls="profile-lb-panel"
                  className={`eq-pill ${boardTab === 'pvp' ? 'eq-pill--active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                  onClick={() => setBoardTab('pvp')}
                >
                  <Swords size={12} aria-hidden="true" /> PvP
                </button>
              </div>
              <span className="eq-badge eq-badge--gold">
                {usingCloudBoard ? (
                  <>
                    <Cloud size={11} aria-hidden="true" /> Global
                    {cloudBoardWeek && boardTab === 'weekly' ? ` · ${cloudBoardWeek}` : ''}
                  </>
                ) : (
                  <>
                    <Globe size={11} aria-hidden="true" /> Local
                  </>
                )}
              </span>
            </div>
          </div>

          <div
            id="profile-lb-panel"
            role="tabpanel"
            aria-labelledby={
              boardTab === 'weekly' ? 'profile-lb-tab-weekly' : 'profile-lb-tab-pvp'
            }
            className="eq-stack"
          >
            {loadingBoard ? (
              <div
                className="eq-stack-sm"
                role="status"
                aria-label={es ? 'Cargando clasificación' : 'Loading leaderboard'}
              >
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="eq-row-between"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--bg-surface-subtle)',
                      gap: 12,
                    }}
                  >
                    <div className="eq-row" style={{ gap: 10, flex: 1 }}>
                      <span
                        className="eq-skeleton eq-skeleton--circle"
                        style={{ width: 28, height: 28, flexShrink: 0 }}
                      />
                      <span
                        className="eq-skeleton eq-skeleton--text"
                        style={{ maxWidth: 160 }}
                      />
                    </div>
                    <span
                      className="eq-skeleton eq-skeleton--text"
                      style={{ width: 64, flexShrink: 0 }}
                    />
                  </div>
                ))}
              </div>
            ) : displayRows.length === 0 ? (
              <div className="eq-empty-state">
                <div className="eq-empty-state-icon">
                  {boardTab === 'pvp' ? (
                    <Swords size={22} aria-hidden="true" />
                  ) : (
                    <Trophy size={22} aria-hidden="true" />
                  )}
                </div>
                <div className="eq-empty-state-title">
                  {boardTab === 'pvp'
                    ? es
                      ? 'Aún no hay partidas PvP verificadas'
                      : 'No verified PvP matches yet'
                    : es
                      ? 'Aún no hay registros esta semana'
                      : 'No weekly check-ins yet'}
                </div>
                <div className="eq-empty-state-desc">
                  {boardTab === 'pvp'
                    ? es
                      ? 'Crea una sala en vivo en la Arena para retar a un amigo y estrenar la clasificación.'
                      : 'Create a live match room in Arena to challenge a friend and claim #1.'
                    : es
                      ? 'Completa un módulo en la Academia o sincroniza tu progreso con Google debajo para abrir la liga.'
                      : 'Complete a module in Academy or sync your progress with Google below to open the league.'}
                </div>
                <div className="eq-empty-state-actions">
                  {boardTab === 'pvp' ? (
                    <button
                      type="button"
                      className="eq-btn eq-btn--primary eq-btn--sm"
                      onClick={() => openArenaWithIntent({ tab: 'online' })}
                    >
                      <Swords size={14} aria-hidden="true" />
                      {t(user.locale, 'homeChallengeFriend')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="eq-btn eq-btn--primary eq-btn--sm"
                      onClick={() => navigate('learn')}
                    >
                      {t(user.locale, 'continuePath')}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Podium */}
                {top3.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${top3.length}, minmax(0, 1fr))`,
                      gap: 8,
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
                            padding: isFirst ? '14px 6px' : '11px 6px',
                            borderRadius: 18,
                            minWidth: 0,
                            overflow: 'hidden',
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
                                width: isFirst ? 50 : 42,
                                height: isFirst ? 50 : 42,
                                borderRadius: '50%',
                                background: entry.isUser
                                  ? 'var(--accent-primary)'
                                  : 'var(--eq-forest-600)',
                                color: '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: isFirst ? '0.96rem' : '0.82rem',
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
                                color: 'var(--text-on-gold)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                border: '2px solid var(--bg-surface)',
                              }}
                            >
                              {rank}
                            </span>
                          </div>
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: '0.78rem',
                              textAlign: 'center',
                              maxWidth: '100%',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                              color: entry.isUser
                                ? 'var(--text-highlight-row)'
                                : 'var(--text-primary)',
                            }}
                          >
                            {entry.name}
                            {entry.tag && (
                              <span
                                className="eq-mono"
                                style={{ display: 'block', fontSize: '0.68rem', opacity: 0.78 }}
                              >
                                #{entry.tag}
                              </span>
                            )}
                          </div>
                          <span
                            className="eq-badge eq-badge--forest eq-mono"
                            style={{ maxWidth: '100%', fontSize: '0.68rem', padding: '3px 7px' }}
                          >
                            {boardTab === 'pvp' ? `${entry.rating} Elo` : `${entry.xp} XP`}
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
                        gap: 8,
                      }}
                    >
                      <div className="eq-row" style={{ gap: 10, minWidth: 0 }}>
                        <span
                          className="eq-mono"
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            background: 'var(--eq-gold-500)',
                            color: 'var(--text-on-gold)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          {idx + 4}
                        </span>
                        <span
                          style={{
                            fontWeight: entry.isUser ? 700 : 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {entry.name}
                          {entry.tag ? (
                            <span className="eq-mono" style={{ fontSize: '0.74rem', opacity: 0.75, marginLeft: 4 }}>
                              #{entry.tag}
                            </span>
                          ) : null}
                          {entry.isUser ? (es ? ' (Tú)' : ' (You)') : ''}
                        </span>
                      </div>
                      <span className="eq-mono" style={{ fontWeight: 700, flexShrink: 0 }}>
                        {boardTab === 'pvp' ? `${entry.rating} Elo` : `${entry.xp} XP`}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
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
          <h2 style={{ fontSize: '1.08rem', marginBottom: 12 }}>
            {t(user.locale, 'skillRadar')}
          </h2>
          <RadarChart skills={radarSkills} locale={user.locale} />
        </div>

        <div className="eq-col-6 eq-stack">
          <div className="eq-card">
            <div className="eq-row-between" style={{ marginBottom: 8 }}>
              <h2 style={{ fontSize: '1.08rem' }}>{t(user.locale, 'eloProgress')}</h2>
              <span className="eq-badge eq-badge--forest eq-mono">
                {user.elo} Elo
              </span>
            </div>
            <EloChart values={user.eloHistory} locale={user.locale} />
          </div>

          <div className="eq-card">
            <h2 style={{ fontSize: '1.08rem', marginBottom: 12 }}>
              {es ? 'Insignias desbloqueadas' : 'Achievements'}
            </h2>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))',
                gap: 8,
              }}
            >
              {achievements.map((a) => (
                <div
                  key={a.label}
                  className="eq-card eq-card--subtle"
                  style={{
                    padding: 12,
                    textAlign: 'center',
                    minWidth: 0,
                    opacity: a.unlocked ? 1 : 0.72,
                    border: a.unlocked
                      ? '1px solid var(--eq-gold-500)'
                      : '1px dashed var(--border-subtle)',
                    color: a.unlocked ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Award
                    size={22}
                    aria-hidden="true"
                    color={a.unlocked ? 'var(--text-gold)' : 'var(--text-muted)'}
                    style={{ margin: '0 auto 4px' }}
                  />
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, overflowWrap: 'anywhere' }}>
                    {a.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Client-First Local Chess Insights Dashboard */}
      <InsightsDashboard games={user.gameArchive} locale={user.locale} />

      {/* Recent Matches Archive (Re-open in Stockfish 19 Lab!) */}
      <div className="eq-card eq-stack">
        <div className="eq-row-between">
          <h2 style={{ fontSize: '1.12rem' }}>{t(user.locale, 'recentMatches')}</h2>
          <span className="eq-badge eq-badge--forest eq-mono">
            {user.gameArchive.length}
          </span>
        </div>

        {user.gameArchive.length === 0 ? (
          <div className="eq-empty-state">
            <div className="eq-empty-state-icon">
              <Swords size={22} aria-hidden="true" />
            </div>
            <div className="eq-empty-state-title">
              {t(user.locale, 'profileEmptyHistoryTitle')}
            </div>
            <div className="eq-empty-state-desc">
              {t(user.locale, 'profileEmptyHistoryBody')}
            </div>
            <div className="eq-empty-state-actions">
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--sm"
                onClick={() => openArenaWithIntent({ tab: 'setup' })}
              >
                <Swords size={14} aria-hidden="true" />
                {t(user.locale, 'profilePlayFirstGame')}
              </button>
            </div>
          </div>
        ) : (
          <div className="eq-stack-sm">
            {user.gameArchive.slice(0, 8).map((g) => (
              <div
                key={g.id}
                className="eq-card eq-card--subtle eq-row-between"
                style={{ padding: '12px 16px', flexWrap: 'wrap', gap: 10 }}
              >
                <div className="eq-row" style={{ gap: 12, minWidth: 0 }}>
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
                      flexShrink: 0,
                    }}
                  >
                    {formatGameResult(g.result, user.locale)}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', overflowWrap: 'anywhere' }}>
                      {g.opponentName} · {g.timeControlLabel}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {g.termination} · {g.movesCount}{' '}
                      {g.movesCount === 1
                        ? t(user.locale, 'plyLabel')
                        : t(user.locale, 'pliesLabel')}{' '}
                      · {g.accuracy}% {t(user.locale, 'accuracy')} ·{' '}
                      {new Date(g.playedAt).toLocaleDateString(user.locale)}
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
                  <Microscope size={14} aria-hidden="true" />
                  {t(user.locale, 'reviewGame')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* App Settings, PWA Status & Data Portability */}
      <div className="eq-card eq-stack">
        <h2 style={{ fontSize: '1.12rem' }}>{t(user.locale, 'settings')}</h2>

        <div className="eq-grid-2">
          {/* Appearance, Language, Board & Audio */}
          <div className="eq-card eq-card--subtle eq-stack-sm">
            <div className="eq-display-kicker">
              {t(user.locale, 'themeLabel')} & {t(user.locale, 'languageLabel')}
            </div>
            <div
              className="eq-row"
              style={{ gap: 8, flexWrap: 'wrap' }}
              role="group"
              aria-label={t(user.locale, 'themeLabel')}
            >
              {themeOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={user.appTheme === opt.value}
                  className={`eq-pill ${user.appTheme === opt.value ? 'eq-pill--active' : ''}`}
                  onClick={() => setAppTheme(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                className="eq-pill"
                aria-label={t(user.locale, 'switchLanguage')}
                onClick={() => setLocale(user.locale === 'en' ? 'es' : 'en')}
              >
                {user.locale === 'en' ? 'English (EN)' : 'Español (ES)'}
              </button>
            </div>

            <div className="eq-display-kicker" style={{ marginTop: 6 }}>
              {t(user.locale, 'boardThemeLabel')}
            </div>
            <div
              className="eq-row"
              style={{ gap: 8, flexWrap: 'wrap' }}
              role="group"
              aria-label={t(user.locale, 'boardThemeLabel')}
            >
              {BOARD_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  aria-pressed={user.boardTheme === sw.id}
                  className={`eq-pill ${user.boardTheme === sw.id ? 'eq-pill--forest' : ''}`}
                  style={{ padding: '6px 12px' }}
                  onClick={() => setBoardTheme(sw.id)}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 4,
                      background: `linear-gradient(135deg, ${sw.light} 50%, ${sw.dark} 50%)`,
                      border: '1px solid rgba(0,0,0,0.2)',
                    }}
                  />
                  {t(user.locale, sw.labelKey)}
                </button>
              ))}
            </div>

            <div className="eq-stack-sm" style={{ gap: 4, marginTop: 4 }}>
              <label className="eq-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={user.showCoordinates}
                  onChange={(e) =>
                    updateUser((prev) => ({
                      ...prev,
                      showCoordinates: e.target.checked,
                    }))
                  }
                />
                <span className="eq-switch-track" aria-hidden="true" />
                <span>{t(user.locale, 'profileShowCoordinates')} (a-h, 1-8)</span>
              </label>

              <label className="eq-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={user.soundEnabled}
                  onChange={() => toggleSound()}
                />
                <span className="eq-switch-track" aria-hidden="true" />
                <span>
                  {t(user.locale, 'soundLabel')} (
                  {user.soundEnabled ? t(user.locale, 'soundOn') : t(user.locale, 'soundOff')})
                </span>
              </label>
            </div>
          </div>

          {/* PWA & Engine Runtime Diagnostics */}
          <div className="eq-card eq-card--subtle eq-stack-sm">
            <div className="eq-display-kicker">
              {es ? 'Estado de la app y motor local' : 'PWA & local engine status'}
            </div>
            <div className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <Cpu
                size={16}
                color={engineStatus === 'error' ? 'var(--text-danger)' : 'var(--text-accent)'}
                aria-hidden="true"
              />
              <span>{engineStatusLabel}</span>
            </div>
            <div className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <ShieldCheck
                size={16}
                color={
                  pwa.offlineReady || !pwa.isOnline
                    ? 'var(--text-accent)'
                    : 'var(--text-muted)'
                }
                aria-hidden="true"
              />
              <span>{offlineStatusLabel}</span>
            </div>
            <div className="eq-row" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              {pwa.isInstalled ? (
                <>
                  <CheckCircle2 size={16} color="var(--text-accent)" aria-hidden="true" />
                  <span>{t(user.locale, 'installed')}</span>
                </>
              ) : (
                <button
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--sm"
                  onClick={() => void triggerPwaInstall()}
                >
                  <Smartphone size={15} aria-hidden="true" />
                  {t(user.locale, 'installApp')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Progressive Disclosure Drawers for Power-User & Advanced Settings */}
        <div className="eq-stack-sm" style={{ gap: 10 }}>
          {/* 1. Voice Coaching & Blindfold Mode */}
          <details className="eq-disclosure">
            <summary>
              <span className="eq-disclosure-summary-main">
                <Volume2 size={16} color="var(--text-accent)" aria-hidden="true" />
                <span>{t(user.locale, 'voiceSectionTitle')}</span>
              </span>
              <span className="eq-badge eq-badge--forest">
                {user.blindfoldMode
                  ? t(user.locale, 'blindfoldToggleOn')
                  : t(
                      user.locale,
                      voiceVerbosityOptions.find((o) => o.value === currentVoiceVerbosity)
                        ?.labelKey ?? 'voiceOff',
                    )}
              </span>
            </summary>
            <div className="eq-disclosure-body">
              <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', flex: '1 1 220px' }}>
                  {t(user.locale, 'voiceSectionDesc')}
                </p>
                {speechSupported && (
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    onClick={() => {
                      webSpeechEngine.unlock();
                      void webSpeechEngine.speak(t(user.locale, 'voiceTestPhrase'), {
                        locale: user.locale,
                        rate: currentVoiceRate,
                        force: true,
                        category: 'ui',
                      });
                    }}
                  >
                    <Volume2 size={14} aria-hidden="true" />
                    {t(user.locale, 'voiceTestBtn')}
                  </button>
                )}
              </div>

              {!speechSupported && (
                <div
                  role="status"
                  className="eq-card"
                  style={{
                    padding: 10,
                    fontSize: '0.8rem',
                    background: 'var(--bg-warning-subtle)',
                    color: 'var(--text-warning)',
                  }}
                >
                  {t(user.locale, 'voiceUnsupportedNote')}
                </div>
              )}

              <div className="eq-stack-sm" style={{ gap: 6 }}>
                <span className="eq-display-kicker">{t(user.locale, 'voiceVerbosityLabel')}</span>
                <div
                  className="eq-row"
                  style={{ gap: 8, flexWrap: 'wrap' }}
                  role="group"
                  aria-label={t(user.locale, 'voiceVerbosityLabel')}
                >
                  {voiceVerbosityOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={currentVoiceVerbosity === opt.value}
                      className={`eq-pill ${currentVoiceVerbosity === opt.value ? 'eq-pill--active' : ''}`}
                      onClick={() => setVoiceVerbosity(opt.value)}
                    >
                      {t(user.locale, opt.labelKey)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="eq-grid-2" style={{ alignItems: 'center' }}>
                <div className="eq-stack-sm" style={{ gap: 6 }}>
                  <div className="eq-row-between" style={{ fontSize: '0.82rem' }}>
                    <label htmlFor="profile-voice-rate-slider" style={{ fontWeight: 600 }}>
                      {t(user.locale, 'voiceRateLabel')}
                    </label>
                    <span className="eq-mono" style={{ fontWeight: 700, color: 'var(--text-accent)' }}>
                      {tf(user.locale, 'voiceRateValue', { rate: currentVoiceRate.toFixed(2) })}
                    </span>
                  </div>
                  <input
                    id="profile-voice-rate-slider"
                    type="range"
                    min={VOICE_RATE_MIN}
                    max={VOICE_RATE_MAX}
                    step={0.05}
                    value={currentVoiceRate}
                    onChange={(e) => setVoiceRate(Number.parseFloat(e.target.value))}
                    style={{ width: '100%', accentColor: 'var(--accent-primary)' }}
                  />
                </div>

                <div className="eq-stack-sm" style={{ gap: 4 }}>
                  <label className="eq-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={Boolean(user.blindfoldMode)}
                      onChange={(e) => setBlindfoldMode(e.target.checked)}
                    />
                    <span className="eq-switch-track" aria-hidden="true" />
                    <span className="eq-row" style={{ gap: 6 }}>
                      <EyeOff size={15} aria-hidden="true" />
                      <span>{t(user.locale, 'blindfoldModeLabel')}</span>
                    </span>
                  </label>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {t(user.locale, 'blindfoldModeDesc')}
                  </span>
                </div>
              </div>
            </div>
          </details>

          {/* 2. AI Coach Engine & Opt-In Local Neural Packs */}
          <details className="eq-disclosure">
            <summary>
              <span className="eq-disclosure-summary-main">
                <Sparkles size={16} color="var(--text-accent)" aria-hidden="true" />
                <span>{t(user.locale, 'profileAdvancedAiTitle')}</span>
              </span>
              <span
                className={`eq-badge ${tier1Status?.available ? 'eq-badge--gold' : 'eq-badge--forest'}`}
              >
                {tier1Status?.available
                  ? t(user.locale, 'coachTier1Badge')
                  : t(user.locale, 'coachTier0Badge')}
              </span>
            </summary>
            <div className="eq-disclosure-body">
              <div className="eq-card eq-stack-sm" style={{ gap: 10 }}>
                <div className="eq-display-kicker">{t(user.locale, 'coachEngineTitle')}</div>
                <div className="eq-stack-sm" style={{ gap: 6 }}>
                  <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap', fontSize: '0.82rem' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {t(user.locale, 'coachTier0Label')}
                    </strong>
                    <span style={{ color: 'var(--text-accent)', fontWeight: 600 }}>
                      {t(user.locale, 'coachTier0AlwaysReady')}
                    </span>
                  </div>
                  <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap', fontSize: '0.82rem' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {t(user.locale, 'coachTier1Label')}
                    </strong>
                    <span
                      style={{
                        color: tier1Status?.available ? 'var(--text-gold)' : 'var(--text-muted)',
                        fontWeight: 600,
                      }}
                    >
                      {tier1Status?.available
                        ? t(user.locale, 'coachTier1Available')
                        : t(user.locale, 'coachTier1Unavailable')}
                    </span>
                  </div>
                </div>

                <div className="eq-stack-sm" style={{ gap: 4 }}>
                  <label className="eq-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={user.coachLlmEnabled !== false}
                      onChange={(e) => setCoachLlmEnabled(e.target.checked)}
                    />
                    <span className="eq-switch-track" aria-hidden="true" />
                    <span>{t(user.locale, 'coachEnableLlmLabel')}</span>
                  </label>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {t(user.locale, 'coachEnableLlmDesc')}
                  </span>
                </div>
              </div>

              <LocalModelsPanel />
            </div>
          </details>

          {/* 3. Lichess Explorer Connection (PKCE) */}
          <details className="eq-disclosure">
            <summary>
              <span className="eq-disclosure-summary-main">
                <Globe size={16} color="var(--text-accent)" aria-hidden="true" />
                <span>{t(user.locale, 'explorerLichessSectionTitle')}</span>
              </span>
              <span
                className={`eq-badge ${lichessAuth.connected ? 'eq-badge--forest' : 'eq-badge--gold'}`}
              >
                {lichessAuth.connected
                  ? t(user.locale, 'explorerLichessConnected')
                  : t(user.locale, 'explorerLichessDisconnected')}
              </span>
            </summary>
            <div className="eq-disclosure-body">
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {t(user.locale, 'explorerLichessDesc')}
              </p>

              <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {lichessAuth.connected ? (
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    disabled={lichessBusy}
                    onClick={() => void handleDisconnectLichess()}
                  >
                    <LogOut size={14} aria-hidden="true" />
                    {t(user.locale, 'explorerDisconnectLichess')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="eq-btn eq-btn--coral eq-btn--sm"
                    disabled={lichessBusy || !pwa.isOnline}
                    onClick={() => void handleConnectLichess()}
                  >
                    <Link2 size={14} aria-hidden="true" />
                    {t(user.locale, 'explorerConnectLichess')}
                  </button>
                )}
                {!lichessAuth.connected && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {t(user.locale, 'explorerLichessStatusOff')}
                  </span>
                )}
              </div>
            </div>
          </details>

          {/* 4. Data Export / Import / Reset */}
          <details className="eq-disclosure">
            <summary>
              <span className="eq-disclosure-summary-main">
                <Download size={16} color="var(--text-accent)" aria-hidden="true" />
                <span>{t(user.locale, 'profileBackupDataTitle')}</span>
              </span>
            </summary>
            <div className="eq-disclosure-body">
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {t(user.locale, 'profileBackupDesc')}
              </p>
              <div className="eq-row" style={{ flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={handleDownloadBackup}
                >
                  <Download size={15} aria-hidden="true" /> {t(user.locale, 'exportBackup')}
                </button>

                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={15} aria-hidden="true" /> {t(user.locale, 'importBackup')}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="eq-sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={handleFileImport}
                />

                <button
                  type="button"
                  className="eq-btn eq-btn--danger eq-btn--sm"
                  onClick={() => setConfirmResetOpen(true)}
                >
                  <Trash2 size={15} aria-hidden="true" /> {t(user.locale, 'resetProgress')}
                </button>
              </div>
            </div>
          </details>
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
            <a
              href={privacyHref}
              className="eq-btn eq-btn--ghost eq-btn--sm"
              style={{ textDecoration: 'none' }}
              onClick={(e) => handleLegalAnchorClick(e, 'privacy')}
            >
              <ShieldCheck size={14} aria-hidden="true" /> {t(user.locale, 'profilePrivacyPolicy')}
            </a>
            <a
              href={termsHref}
              className="eq-btn eq-btn--ghost eq-btn--sm"
              style={{ textDecoration: 'none' }}
              onClick={(e) => handleLegalAnchorClick(e, 'terms')}
            >
              <FileText size={14} aria-hidden="true" /> {t(user.locale, 'profileTermsOfService')}
            </a>
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={() => openLegal('licenses')}
            >
              <Scale size={14} aria-hidden="true" /> {t(user.locale, 'profileOpenSourceLicenses')}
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
        title={t(user.locale, 'confirmResetTitle')}
        closeLabel={t(user.locale, 'modalClose')}
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            {t(user.locale, 'confirmResetBody')}
          </p>
          <div className="eq-row" style={{ gap: 10 }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline"
              style={{ flex: 1 }}
              onClick={() => setConfirmResetOpen(false)}
            >
              {t(user.locale, 'cancel')}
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
              {es ? 'Restablecer progreso' : 'Reset all progress'}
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
