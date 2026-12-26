import React, { useEffect, useRef } from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
} from 'lucide-react';
import type { AnalyzedMoveRecord, Locale } from '../core/storage/types';
import { t } from '../core/i18n/translations';

export interface MoveHistoryPanelProps {
  moves: AnalyzedMoveRecord[];
  activePly: number; // 0 = startpos, 1..moves.length = after ply N
  locale: Locale;
  onSelectPly: (ply: number) => void;
  onCopyPgn?: () => void;
  onCopyFen?: () => void;
}

export const MoveHistoryPanel: React.FC<MoveHistoryPanelProps> = ({
  moves,
  activePly,
  locale,
  onSelectPly,
  onCopyPgn,
  onCopyFen,
}) => {
  const es = locale === 'es';
  const activePlyRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const btn = activePlyRef.current;
    if (!btn || typeof btn.scrollIntoView !== 'function') return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    btn.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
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
          {es ? 'Notación SAN' : 'Move Notation (SAN)'}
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
          aria-label={es ? 'Primera jugada' : 'First move'}
        >
          <ChevronFirst size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly <= 0}
          onClick={() => onSelectPly(Math.max(0, activePly - 1))}
          aria-label={es ? 'Jugada anterior' : 'Previous move'}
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
          aria-label={es ? 'Siguiente jugada' : 'Next move'}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly >= moves.length}
          onClick={() => onSelectPly(moves.length)}
          aria-label={es ? 'Última jugada' : 'Last move'}
        >
          <ChevronLast size={16} aria-hidden="true" />
        </button>
      </div>

      <div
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
            {es
              ? 'Juega tu primera jugada para ver el historial SAN.'
              : 'Play your first move to start recording SAN history.'}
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
                    {m.classification && (
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          color:
                            activePly === m.ply
                              ? 'var(--text-on-hero)'
                              : m.classification.color,
                        }}
                      >
                        {m.classification.symbol}
                      </span>
                    )}
                  </button>
                ) : (
                  <span key={`${pair.moveNumber}-empty-${idx}`} />
                ),
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
