import React from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
} from 'lucide-react';
import type { AnalyzedMoveRecord, Locale } from '../core/storage/types';
import { t } from '../core/i18n/translations';

interface MoveHistoryPanelProps {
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
      <div className="eq-row-between" style={{ marginBottom: 10 }}>
        <span className="eq-display-kicker">
          {locale === 'es' ? 'Notación SAN' : 'Move Notation (SAN)'}
        </span>
        <div className="eq-row" style={{ gap: 6 }}>
          {onCopyFen && (
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={onCopyFen}
              style={{ padding: '4px 8px' }}
            >
              <Copy size={12} /> {t(locale, 'copyFen')}
            </button>
          )}
          {onCopyPgn && (
            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={onCopyPgn}
              style={{ padding: '4px 8px' }}
            >
              <Copy size={12} /> {t(locale, 'copyPgn')}
            </button>
          )}
        </div>
      </div>

      {/* Navigation bar */}
      <div
        className="eq-row"
        style={{
          justifyContent: 'center',
          gap: 6,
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
          aria-label="First move"
        >
          <ChevronFirst size={16} />
        </button>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly <= 0}
          onClick={() => onSelectPly(Math.max(0, activePly - 1))}
          aria-label="Previous move"
        >
          <ChevronLeft size={16} />
        </button>
        <span
          className="eq-mono"
          style={{
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
            minWidth: 56,
            textAlign: 'center',
          }}
        >
          {activePly} / {moves.length}
        </span>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly >= moves.length}
          onClick={() => onSelectPly(Math.min(moves.length, activePly + 1))}
          aria-label="Next move"
        >
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="eq-icon-circle eq-icon-circle--sm"
          disabled={activePly >= moves.length}
          onClick={() => onSelectPly(moves.length)}
          aria-label="Last move"
        >
          <ChevronLast size={16} />
        </button>
      </div>

      <div
        style={{
          maxHeight: 170,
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
            {locale === 'es'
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
                fontSize: '0.82rem',
              }}
            >
              <span
                className="eq-mono"
                style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}
              >
                {pair.moveNumber}.
              </span>
              {[pair.white, pair.black].map((m, idx) =>
                m ? (
                  <button
                    key={`${pair.moveNumber}-${idx}`}
                    type="button"
                    className="eq-mono"
                    onClick={() => onSelectPly(m.ply)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '5px 8px',
                      borderRadius: 8,
                      fontWeight: 600,
                      textAlign: 'left',
                      background:
                        activePly === m.ply
                          ? 'var(--eq-forest-700)'
                          : 'var(--bg-surface-subtle)',
                      color:
                        activePly === m.ply
                          ? '#ffffff'
                          : 'var(--text-primary)',
                    }}
                  >
                    <span>{m.san}</span>
                    {m.classification && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 800,
                          color:
                            activePly === m.ply
                              ? '#ffffff'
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
