import React, { useEffect, useRef } from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Swords,
} from 'lucide-react';
import type {
  AnalyzedMoveRecord,
  Locale,
  MoveQuality,
} from '../core/storage/types';
import { t, type TranslationKey } from '../core/i18n/translations';

export interface MoveHistoryPanelProps {
  moves: AnalyzedMoveRecord[];
  activePly: number; // 0 = startpos, 1..moves.length = after ply N
  locale: Locale;
  onSelectPly: (ply: number) => void;
  onCopyPgn?: () => void;
  onCopyFen?: () => void;
  onBranchFromPly?: (ply: number) => void;
}

const QUALITY_META: Record<
  MoveQuality,
  { color: string; bg: string; labelKey: TranslationKey }
> = {
  book: {
    color: 'var(--text-gold)',
    bg: 'var(--bg-gold-subtle)',
    labelKey: 'moveQualityBook',
  },
  brilliant: {
    color: 'var(--text-accent)',
    bg: 'var(--bg-forest-subtle)',
    labelKey: 'moveQualityBrilliant',
  },
  great: {
    color: 'var(--text-gold)',
    bg: 'var(--bg-gold-subtle)',
    labelKey: 'moveQualityGreat',
  },
  best: {
    color: 'var(--text-accent)',
    bg: 'var(--bg-forest-subtle)',
    labelKey: 'moveQualityBest',
  },
  good: {
    color: 'var(--text-secondary)',
    bg: 'var(--bg-surface-subtle)',
    labelKey: 'moveQualityGood',
  },
  inaccuracy: {
    color: 'var(--text-warning)',
    bg: 'var(--bg-warning-subtle)',
    labelKey: 'moveQualityInaccuracy',
  },
  mistake: {
    color: 'var(--text-coral)',
    bg: 'var(--bg-coral-subtle)',
    labelKey: 'moveQualityMistake',
  },
  miss: {
    color: 'var(--text-coral)',
    bg: 'var(--bg-coral-subtle)',
    labelKey: 'moveQualityMiss',
  },
  blunder: {
    color: 'var(--text-danger)',
    bg: 'var(--bg-danger-subtle)',
    labelKey: 'moveQualityBlunder',
  },
};

export const MoveHistoryPanel: React.FC<MoveHistoryPanelProps> = ({
  moves,
  activePly,
  locale,
  onSelectPly,
  onCopyPgn,
  onCopyFen,
  onBranchFromPly,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  const activePlyRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = prefersReduced ? 'auto' : 'smooth';

    // Scroll only the move-history list container, never the page viewport.
    if (activePly === 0) {
      if (container.scrollTop > 0) {
        if (typeof container.scrollTo === 'function') {
          container.scrollTo({ top: 0, behavior });
        } else {
          container.scrollTop = 0;
        }
      }
      return;
    }

    const btn = activePlyRef.current;
    if (!btn) return;

    const containerRect = container.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const offsetTop = btnRect.top - containerRect.top + container.scrollTop;
    const offsetBottom = offsetTop + btnRect.height;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;

    let targetScrollTop: number | null = null;
    if (offsetTop < viewTop) {
      targetScrollTop = offsetTop;
    } else if (offsetBottom > viewBottom) {
      targetScrollTop = offsetBottom - container.clientHeight;
    }

    if (targetScrollTop === null) return;

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: targetScrollTop, behavior });
    } else {
      container.scrollTop = targetScrollTop;
    }
  }, [activePly, moves.length]);

  const pairs: Array<{
    moveNumber: number;
    white?: AnalyzedMoveRecord;
    black?: AnalyzedMoveRecord;
  }> = [];

  for (let i = 0; i < moves.length; i += 2) {
    pairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  return (
    <div className="eq-card" style={{ padding: 16 }}>
      <div className="eq-row-between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <span className="eq-display-kicker">
          {t(locale, 'moveHistoryNotationTitle')}
        </span>
        <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {onCopyFen && (
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={onCopyFen}
            >
              <Copy size={13} aria-hidden="true" /> {t(locale, 'copyFen')}
            </button>
          )}
          {onCopyPgn && (
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={onCopyPgn}
            >
              <Copy size={13} aria-hidden="true" /> {t(locale, 'copyPgn')}
            </button>
          )}
        </div>
      </div>

      {/* Navigation bar */}
      <div
        className="eq-row"
        style={{
          justifyContent: 'center',
          gap: 8,
          marginBottom: 10,
          paddingBottom: 10,
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly <= 0}
          onClick={() => onSelectPly(0)}
          aria-label={t(locale, 'moveHistoryFirstMove')}
        >
          <ChevronFirst size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly <= 0}
          onClick={() => onSelectPly(Math.max(0, activePly - 1))}
          aria-label={t(locale, 'moveHistoryPrevMove')}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <span
          className="eq-mono"
          style={{
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
            minWidth: 56,
            textAlign: 'center',
            fontVariantNumeric: 'tabular-nums',
          }}
          aria-live="polite"
        >
          {activePly} / {moves.length}
        </span>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly >= moves.length}
          onClick={() => onSelectPly(Math.min(moves.length, activePly + 1))}
          aria-label={t(locale, 'moveHistoryNextMove')}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly >= moves.length}
          onClick={() => onSelectPly(moves.length)}
          aria-label={t(locale, 'moveHistoryLastMove')}
        >
          <ChevronLast size={16} aria-hidden="true" />
        </button>
      </div>

      <div
        ref={listRef}
        style={{
          maxHeight: 196,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        {pairs.length === 0 ? (
          <p
            style={{
              fontSize: '0.82rem',
              color: 'var(--text-muted)',
              textAlign: 'center',
              padding: '12px 0',
            }}
          >
            {t(locale, 'moveHistoryEmpty')}
          </p>
        ) : (
          pairs.map((pair) => (
            <div
              key={pair.moveNumber}
              style={{
                display: 'grid',
                gridTemplateColumns: '34px 1fr 1fr',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.84rem',
              }}
            >
              <span
                className="eq-mono"
                style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}
              >
                {pair.moveNumber}.
              </span>
              {[pair.white, pair.black].map((m, idx) =>
                m ? (
                  <button
                    key={`${pair.moveNumber}-${idx}`}
                    ref={activePly === m.ply ? activePlyRef : undefined}
                    type="button"
                    className={`eq-mono eq-move-ply-btn ${
                      activePly === m.ply ? 'eq-move-ply-btn--active' : ''
                    }`}
                    aria-current={activePly === m.ply ? 'step' : undefined}
                    onClick={() => onSelectPly(m.ply)}
                  >
                    <span>{m.san}</span>
                    {m.classification && (() => {
                      const qMeta = QUALITY_META[m.classification.quality];
                      const qLabel = t(locale, qMeta.labelKey);
                      const isActive = activePly === m.ply;
                      return (
                        <span
                          title={qLabel}
                          aria-label={qLabel}
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 6,
                            background: isActive ? 'rgba(255, 255, 255, 0.16)' : qMeta.bg,
                            color: isActive ? 'var(--text-on-hero)' : qMeta.color,
                            lineHeight: 1.35,
                          }}
                        >
                          {m.classification.symbol}
                        </span>
                      );
                    })()}
                  </button>
                ) : (
                  <span key={`${pair.moveNumber}-empty-${idx}`} />
                ),
              )}
            </div>
          ))
        )}
      </div>

      {onBranchFromPly && (
        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            className="eq-btn eq-btn--outline eq-btn--sm eq-btn--full"
            onClick={() => onBranchFromPly(activePly)}
          >
            <Swords size={14} aria-hidden="true" />
            {t(locale, 'branchPracticeFromHere')}
          </button>
        </div>
      )}
    </div>
  );
};

