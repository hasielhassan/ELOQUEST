import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Database, RefreshCw, WifiOff } from 'lucide-react';
import {
  countPiecesInFen,
  querySyzygyTablebase,
  type SyzygyTablebaseResult,
  type TablebaseMove,
} from '../core/cloud/LichessService';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import type { Locale } from '../core/storage/types';

export interface SyzygyTablebaseCardProps {
  fen: string;
  locale: Locale;
  isOnline: boolean;
  onPlayMove?: (uci: string) => void;
}

function getCategoryMeta(category: string): {
  labelKey: TranslationKey;
  color: string;
  bg: string;
} {
  switch (category) {
    case 'win':
      return {
        labelKey: 'syzygyOutcomeWin',
        color: 'var(--text-accent)',
        bg: 'var(--bg-forest-subtle)',
      };
    case 'cursed-win':
    case 'maybe-win':
      return {
        labelKey: 'syzygyOutcomeCursedWin',
        color: 'var(--text-gold)',
        bg: 'var(--bg-gold-subtle)',
      };
    case 'loss':
      return {
        labelKey: 'syzygyOutcomeLoss',
        color: 'var(--text-danger)',
        bg: 'var(--bg-danger-subtle)',
      };
    case 'blessed-loss':
    case 'maybe-loss':
      return {
        labelKey: 'syzygyOutcomeBlessedLoss',
        color: 'var(--text-warning)',
        bg: 'var(--bg-warning-subtle)',
      };
    default:
      return {
        labelKey: 'syzygyOutcomeDraw',
        color: 'var(--text-secondary)',
        bg: 'var(--bg-surface-subtle)',
      };
  }
}

/**
 * Invert move category for display: Lichess Syzygy returns each move's `category`
 * from the OPPONENT'S perspective after that move is played (so a move with
 * `category: 'loss'` means the opponent loses = winning move for the mover!).
 */
function invertMoverCategory(opponentCategory: string): string {
  switch (opponentCategory) {
    case 'loss':
      return 'win';
    case 'blessed-loss':
      return 'cursed-win';
    case 'win':
      return 'loss';
    case 'cursed-win':
      return 'blessed-loss';
    case 'maybe-loss':
      return 'maybe-win';
    case 'maybe-win':
      return 'maybe-loss';
    default:
      return 'draw';
  }
}

export const SyzygyTablebaseCard: React.FC<SyzygyTablebaseCardProps> = ({
  fen,
  locale,
  isOnline,
  onPlayMove,
}) => {
  const pieceCount = countPiecesInFen(fen);
  const eligible = pieceCount >= 2 && pieceCount <= 7;

  const [autoQuery, setAutoQuery] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<SyzygyTablebaseResult | null>(null);
  const [queriedFen, setQueriedFen] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);

  const runLookup = useCallback(
    async (targetFen: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setOfflineNotice(false);
      try {
        const res = await querySyzygyTablebase(targetFen, controller.signal);
        if (controller.signal.aborted) return;
        setQueriedFen(targetFen);
        if (!res) {
          setResult(null);
          setOfflineNotice(true);
        } else {
          setResult(res);
          setOfflineNotice(false);
        }
      } catch {
        if (controller.signal.aborted) return;
        setResult(null);
        setOfflineNotice(true);
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [],
  );

  // Trigger lookup when FEN changes ONLY if user opted into autoQuery
  useEffect(() => {
    abortRef.current?.abort();
    if (!eligible || !autoQuery) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let active = true;

    void querySyzygyTablebase(fen, controller.signal)
      .then((res) => {
        if (!active || controller.signal.aborted) return;
        setQueriedFen(fen);
        setResult(res);
        setOfflineNotice(!res);
        setLoading(false);
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setQueriedFen(fen);
        setResult(null);
        setOfflineNotice(true);
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [fen, eligible, autoQuery]);

  if (!eligible) return null;

  const displayedResult = queriedFen === fen ? result : null;
  const displayedOfflineNotice = queriedFen === fen ? offlineNotice : false;
  const isBusy = loading || (autoQuery && queriedFen !== fen);

  const renderMoveMetric = (move: TablebaseMove): string | null => {
    if (move.checkmate) return t(locale, 'syzygyCheckmate');
    if (move.stalemate) return t(locale, 'syzygyStalemate');
    if (move.dtm !== null) {
      return tf(locale, 'syzygyDtmLabel', { value: Math.abs(move.dtm) });
    }
    if (move.dtz !== null) {
      return tf(locale, 'syzygyDtzLabel', { value: Math.abs(move.dtz) });
    }
    return null;
  };

  const posMeta = displayedResult ? getCategoryMeta(displayedResult.category) : null;

  return (
    <div className="eq-tablebase-card eq-stack-sm" role="region" aria-label={t(locale, 'syzygyTitle')}>
      <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Database size={16} color="var(--text-accent)" aria-hidden="true" />
          <span className="eq-display-kicker" style={{ color: 'var(--text-accent)' }}>
            {t(locale, 'syzygyTitle')}
          </span>
          <span className="eq-badge eq-badge--gold eq-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {tf(locale, 'syzygyPiecesBadge', { count: pieceCount })}
          </span>
        </div>

        <label className="eq-switch" style={{ fontSize: '0.78rem' }}>
          <input
            type="checkbox"
            checked={autoQuery}
            onChange={(e) => setAutoQuery(e.target.checked)}
          />
          <span className="eq-switch-track" aria-hidden="true" />
          <span>{t(locale, 'syzygyAutoQueryLabel')}</span>
        </label>
      </div>

      <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="eq-btn eq-btn--outline eq-btn--sm"
          disabled={isBusy}
          onClick={() => void runLookup(fen)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {t(locale, 'syzygyQueryBtn')}
        </button>

        {!isOnline && !displayedResult && (
          <span className="eq-row" style={{ gap: 5, fontSize: '0.78rem', color: 'var(--text-warning)' }}>
            <WifiOff size={13} aria-hidden="true" />
            {t(locale, 'syzygyOfflineFallback')}
          </span>
        )}
      </div>

      {isBusy && (
        <div role="status" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {t(locale, 'syzygyLoading')}
        </div>
      )}

      {!isBusy && displayedOfflineNotice && (
        <div
          role="status"
          className="eq-card eq-card--subtle eq-row"
          style={{
            padding: 10,
            gap: 8,
            fontSize: '0.8rem',
            background: 'var(--bg-warning-subtle)',
            color: 'var(--text-warning)',
          }}
        >
          <WifiOff size={14} aria-hidden="true" />
          <span>{t(locale, 'syzygyOfflineFallback')}</span>
        </div>
      )}

      {!isBusy && displayedResult && posMeta && (
        <div className="eq-stack-sm" style={{ gap: 8 }} aria-live="polite">
          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span
              className="eq-badge"
              style={{ background: posMeta.bg, color: posMeta.color, fontWeight: 700 }}
            >
              {displayedResult.checkmate
                ? t(locale, 'syzygyCheckmate')
                : displayedResult.stalemate
                  ? t(locale, 'syzygyStalemate')
                  : t(locale, posMeta.labelKey)}
            </span>
            {displayedResult.dtz !== null && (
              <span className="eq-badge eq-badge--forest eq-mono">
                {tf(locale, 'syzygyDtzLabel', { value: Math.abs(displayedResult.dtz) })}
              </span>
            )}
            {displayedResult.dtm !== null && (
              <span className="eq-badge eq-badge--gold eq-mono">
                {tf(locale, 'syzygyDtmLabel', { value: Math.abs(displayedResult.dtm) })}
              </span>
            )}
          </div>

          {displayedResult.moves.length > 0 ? (
            <div className="eq-stack-sm" style={{ gap: 6 }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {t(locale, 'syzygyTopMoves')} · {t(locale, 'syzygyPlayMoveHint')}
              </div>
              <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {displayedResult.moves.slice(0, 8).map((move) => {
                  const moverMeta = getCategoryMeta(invertMoverCategory(move.category));
                  const metric = renderMoveMetric(move);
                  return (
                    <button
                      key={move.uci}
                      type="button"
                      className="eq-tablebase-move-btn"
                      onClick={() => onPlayMove?.(move.uci)}
                    >
                      <strong className="eq-mono">{move.san}</strong>
                      <span
                        className="eq-tablebase-move-tag"
                        style={{ background: moverMeta.bg, color: moverMeta.color }}
                      >
                        {t(locale, moverMeta.labelKey)}
                      </span>
                      {metric && (
                        <span className="eq-mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {metric}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              {t(locale, 'syzygyNoMoves')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
