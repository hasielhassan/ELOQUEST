import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Clock,
  Layers,
  Moon,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
} from 'lucide-react';
import {
  computeLocalInsights,
  type GamePhaseKey,
  type PieceTypeKey,
  type TimeOfDayBucket,
} from '../core/analytics/InsightsEngine';
import { PIECE_UNICODE } from '../core/chess/pieces';
import type { StudyGameRecord } from '../core/cloud/LichessService';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import { idbGetAll } from '../core/storage/IndexedDbStore';
import type { GameRecord, Locale } from '../core/storage/types';

export interface InsightsDashboardProps {
  games: readonly GameRecord[];
  locale: Locale;
}

const PIECE_ORDER: readonly PieceTypeKey[] = ['p', 'n', 'b', 'r', 'q', 'k'];

const PIECE_LABEL_KEYS: Record<PieceTypeKey, TranslationKey> = {
  p: 'piecePawn',
  n: 'pieceKnight',
  b: 'pieceBishop',
  r: 'pieceRook',
  q: 'pieceQueen',
  k: 'pieceKing',
};

const PHASE_ORDER: readonly GamePhaseKey[] = ['opening', 'middlegame', 'endgame'];

const PHASE_LABEL_KEYS: Record<GamePhaseKey, TranslationKey> = {
  opening: 'insightsOpening',
  middlegame: 'insightsMiddlegame',
  endgame: 'insightsEndgame',
};

const TOD_LABEL_KEYS: Record<TimeOfDayBucket, TranslationKey> = {
  morning: 'insightsMorning',
  afternoon: 'insightsAfternoon',
  evening: 'insightsEvening',
  night: 'insightsNight',
};

function isGameRecord(item: unknown): item is GameRecord {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<GameRecord>;
  return (
    typeof candidate.id === 'string' &&
    (candidate.playerColor === 'w' || candidate.playerColor === 'b') &&
    typeof candidate.result === 'string'
  );
}

function isStudyGameRecord(item: unknown): item is StudyGameRecord {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<StudyGameRecord>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.white === 'string' &&
    typeof candidate.black === 'string' &&
    typeof candidate.pgn === 'string'
  );
}

function renderTimeOfDayIcon(bucket: TimeOfDayBucket): React.ReactNode {
  switch (bucket) {
    case 'morning':
      return <Sunrise size={16} color="var(--text-gold)" aria-hidden="true" />;
    case 'afternoon':
      return <Sun size={16} color="var(--text-accent)" aria-hidden="true" />;
    case 'evening':
      return <Sunset size={16} color="var(--text-coral)" aria-hidden="true" />;
    case 'night':
      return <Moon size={16} color="var(--text-secondary)" aria-hidden="true" />;
  }
}

export const InsightsDashboard: React.FC<InsightsDashboardProps> = ({ games, locale }) => {
  const [idbGameRecords, setIdbGameRecords] = useState<GameRecord[]>([]);
  const [idbStudyGames, setIdbStudyGames] = useState<StudyGameRecord[]>([]);

  useEffect(() => {
    let active = true;
    void idbGetAll<unknown>('games')
      .then((entries) => {
        if (!active || !Array.isArray(entries)) return;
        const extraGames: GameRecord[] = [];
        const extraStudies: StudyGameRecord[] = [];
        for (const entry of entries) {
          if (isGameRecord(entry)) {
            extraGames.push(entry);
          } else if (isStudyGameRecord(entry)) {
            extraStudies.push(entry);
          }
        }
        setIdbGameRecords(extraGames);
        setIdbStudyGames(extraStudies);
      })
      .catch(() => {
        // Ignore unavailable IndexedDB
      });
    return () => {
      active = false;
    };
  }, []);

  const mergedGames = useMemo<GameRecord[]>(() => {
    if (idbGameRecords.length === 0) return [...games];
    const seen = new Set(games.map((g) => g.id));
    const combined = [...games];
    for (const g of idbGameRecords) {
      if (!seen.has(g.id)) {
        seen.add(g.id);
        combined.push(g);
      }
    }
    return combined;
  }, [games, idbGameRecords]);

  const insights = useMemo(
    () => computeLocalInsights(mergedGames, idbStudyGames),
    [mergedGames, idbStudyGames],
  );

  const topOpenings = insights.openingBreakdown.slice(0, 6);

  return (
    <section
      className="eq-card eq-stack"
      aria-label={t(locale, 'insightsTitle')}
    >
      {/* Header */}
      <div className="eq-row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div className="eq-row" style={{ gap: 8 }}>
            <BarChart3 size={18} color="var(--text-accent)" aria-hidden="true" />
            <h2 style={{ fontSize: '1.12rem', margin: 0 }}>{t(locale, 'insightsTitle')}</h2>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {t(locale, 'insightsSubtitle')}
          </p>
        </div>

        <span
          className="eq-badge eq-badge--forest eq-mono"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {tf(locale, 'insightsAnalyzedBadge', {
            analyzed: insights.analyzedGames,
            total: insights.totalGames + insights.totalStudyGames,
          })}
        </span>
      </div>

      {insights.analyzedGames < 2 && (
        <div
          className="eq-card eq-card--subtle eq-row"
          role="status"
          style={{ padding: '10px 14px', gap: 10 }}
        >
          <Sparkles size={16} color="var(--text-gold)" aria-hidden="true" />
          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {t(locale, 'insightsEmptyHint')}
          </span>
        </div>
      )}

      <div className="eq-insights-grid">
        {/* 1. Top Openings */}
        <div className="eq-card eq-card--subtle eq-stack-sm">
          <div className="eq-row" style={{ gap: 8 }}>
            <BookOpen size={15} color="var(--text-accent)" aria-hidden="true" />
            <h3 style={{ fontSize: '0.94rem', margin: 0 }}>{t(locale, 'insightsTopOpenings')}</h3>
          </div>

          {topOpenings.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {t(locale, 'insightsNoData')}
            </p>
          ) : (
            <div className="eq-stack-sm" style={{ gap: 8 }}>
              {topOpenings.map((row) => {
                const decided = row.wins + row.draws + row.losses;
                const denom = decided > 0 ? decided : Math.max(1, row.games);
                const winPct = Math.round((row.wins / denom) * 100);
                const drawPct = Math.round((row.draws / denom) * 100);
                const lossPct = Math.max(0, 100 - winPct - drawPct);
                const displayName = locale === 'es' ? row.nameEs : row.name;
                return (
                  <div key={`${row.eco}-${row.name}`} className="eq-insights-opening-row">
                    <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <div className="eq-row" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                        <span className="eq-badge eq-badge--forest eq-mono" style={{ fontSize: '0.7rem' }}>
                          {row.eco}
                        </span>
                        <span
                          style={{
                            fontSize: '0.82rem',
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={displayName}
                        >
                          {displayName}
                        </span>
                      </div>
                      <div className="eq-row" style={{ gap: 8, flexShrink: 0 }}>
                        <span className="eq-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {tf(locale, 'explorerGamesCount', { count: row.games })}
                        </span>
                        <span
                          className="eq-mono"
                          style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-accent)' }}
                        >
                          {tf(locale, 'insightsWinRate', { pct: Math.round(row.winRatePct) })}
                        </span>
                      </div>
                    </div>
                    <div className="eq-wdl-bar" aria-hidden="true">
                      {winPct > 0 && (
                        <span className="eq-wdl-seg eq-wdl-seg--white" style={{ width: `${winPct}%` }} />
                      )}
                      {drawPct > 0 && (
                        <span className="eq-wdl-seg eq-wdl-seg--draw" style={{ width: `${drawPct}%` }} />
                      )}
                      {lossPct > 0 && (
                        <span className="eq-wdl-seg eq-wdl-seg--black" style={{ width: `${lossPct}%` }} />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Performance by Time of Day */}
        <div className="eq-card eq-card--subtle eq-stack-sm">
          <div className="eq-row" style={{ gap: 8 }}>
            <Clock size={15} color="var(--text-accent)" aria-hidden="true" />
            <h3 style={{ fontSize: '0.94rem', margin: 0 }}>{t(locale, 'insightsTimeOfDay')}</h3>
          </div>

          <div className="eq-insights-tod-grid">
            {insights.timeOfDayBreakdown.map((slot) => {
              const isBest = insights.bestTimeOfDay === slot.bucket && slot.games > 0;
              return (
                <div
                  key={slot.bucket}
                  className={`eq-insights-tod-card ${isBest ? 'eq-insights-tod-card--best' : ''}`}
                >
                  <div className="eq-row-between" style={{ gap: 6 }}>
                    <div className="eq-row" style={{ gap: 6 }}>
                      {renderTimeOfDayIcon(slot.bucket)}
                      <strong style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                        {t(locale, TOD_LABEL_KEYS[slot.bucket])}
                      </strong>
                    </div>
                    <span className="eq-mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {slot.hourRange}h
                    </span>
                  </div>
                  <div className="eq-row-between" style={{ gap: 6, marginTop: 6 }}>
                    <span className="eq-mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {tf(locale, 'explorerGamesCount', { count: slot.games })}
                    </span>
                    <span
                      className="eq-mono"
                      style={{
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        color: slot.games > 0 ? 'var(--text-accent)' : 'var(--text-muted)',
                      }}
                    >
                      {slot.games > 0
                        ? tf(locale, 'insightsScoreRate', { pct: Math.round(slot.scorePct) })
                        : '--'}
                    </span>
                  </div>
                  {isBest && (
                    <span
                      className="eq-badge eq-badge--gold"
                      style={{ alignSelf: 'flex-start', marginTop: 6, fontSize: '0.68rem' }}
                    >
                      {t(locale, 'insightsBestWindow')}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Phase Accuracy */}
        <div className="eq-card eq-card--subtle eq-stack-sm">
          <div className="eq-row" style={{ gap: 8 }}>
            <Layers size={15} color="var(--text-accent)" aria-hidden="true" />
            <h3 style={{ fontSize: '0.94rem', margin: 0 }}>{t(locale, 'insightsPhaseAccuracy')}</h3>
          </div>

          <div className="eq-stack-sm" style={{ gap: 10 }}>
            {PHASE_ORDER.map((phaseKey) => {
              const stat = insights.phaseAccuracy[phaseKey];
              const pct = stat.avgAccuracy !== null ? Math.round(stat.avgAccuracy) : null;
              return (
                <div key={phaseKey} className="eq-stack-sm" style={{ gap: 4 }}>
                  <div className="eq-row-between" style={{ gap: 8, fontSize: '0.82rem' }}>
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      {t(locale, PHASE_LABEL_KEYS[phaseKey])}
                    </span>
                    <div className="eq-row" style={{ gap: 8 }}>
                      <span className="eq-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {tf(locale, 'insightsMovesCount', { count: stat.moves })}
                      </span>
                      <span
                        className="eq-mono"
                        style={{
                          fontWeight: 700,
                          color: pct !== null ? 'var(--text-accent)' : 'var(--text-muted)',
                        }}
                      >
                        {pct !== null ? `${pct}%` : '--%'}
                      </span>
                    </div>
                  </div>
                  <div className="eq-progress-track">
                    <div
                      className="eq-progress-fill"
                      style={{ width: `${pct ?? 0}%` }}
                    />
                  </div>
                  {stat.blunders > 0 && (
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-danger)' }}>
                      {tf(locale, 'insightsBlundersCount', { count: stat.blunders })}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Per-Piece Accuracy & Blunder Breakdown (lowercase PIECE_UNICODE keys) */}
        <div className="eq-card eq-card--subtle eq-stack-sm">
          <div className="eq-row" style={{ gap: 8 }}>
            <span aria-hidden="true" style={{ fontSize: '1rem', color: 'var(--text-accent)' }}>
              {PIECE_UNICODE.n}
            </span>
            <h3 style={{ fontSize: '0.94rem', margin: 0 }}>{t(locale, 'insightsPieceAccuracy')}</h3>
          </div>

          <div className="eq-piece-stats">
            {PIECE_ORDER.map((pieceKey) => {
              const stat = insights.pieceAccuracy[pieceKey];
              const pct = stat.avgAccuracy !== null ? Math.round(stat.avgAccuracy) : null;
              return (
                <div key={pieceKey} className="eq-piece-stat-card">
                  <div className="eq-row" style={{ gap: 6 }}>
                    <span className="eq-piece-stat-glyph" aria-hidden="true">
                      {PIECE_UNICODE[pieceKey]}
                    </span>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {t(locale, PIECE_LABEL_KEYS[pieceKey])}
                    </span>
                  </div>
                  <div
                    className="eq-mono"
                    style={{
                      fontSize: '1.05rem',
                      fontWeight: 700,
                      color: pct !== null ? 'var(--text-accent)' : 'var(--text-muted)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {pct !== null ? `${pct}%` : '--%'}
                  </div>
                  <div className="eq-row-between" style={{ gap: 6, width: '100%' }}>
                    <span className="eq-mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {tf(locale, 'insightsMovesCount', { count: stat.moves })}
                    </span>
                    {stat.blunders > 0 && (
                      <span
                        className="eq-mono"
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          color: 'var(--text-danger)',
                        }}
                      >
                        {stat.blunders} ??
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
