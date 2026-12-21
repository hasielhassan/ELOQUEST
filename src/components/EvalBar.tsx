import React from 'react';
import {
  cpToWinPercent,
  formatEngineScore,
  scoreToWhiteCp,
} from '../core/chess/MoveClassifier';
import type { EngineScore, PieceColor } from '../core/storage/types';

interface EvalBarProps {
  score: EngineScore;
  orientation?: PieceColor;
  variant: 'vertical' | 'horizontal';
}

export const EvalBar: React.FC<EvalBarProps> = ({
  score,
  orientation = 'w',
  variant,
}) => {
  const whiteCp = scoreToWhiteCp(score);
  const whitePct = Math.max(4, Math.min(96, cpToWinPercent(whiteCp)));
  const label = formatEngineScore(score);
  const displayPct = orientation === 'w' ? whitePct : 100 - whitePct;

  if (variant === 'horizontal') {
    return (
      <div className="eq-eval-horizontal">
        <span
          className="eq-mono"
          style={{
            fontSize: '0.78rem',
            fontWeight: 700,
            minWidth: 48,
            padding: '3px 8px',
            borderRadius: 8,
            background: 'var(--bg-surface-subtle)',
            textAlign: 'center',
          }}
        >
          {label}
        </span>
        <div className="eq-eval-horizontal-track">
          <div
            className="eq-eval-horizontal-fill"
            style={{ width: `${whitePct}%` }}
          />
        </div>
      </div>
    );
  }

  const labelOnLight = displayPct > 55;

  return (
    <div
      className="eq-eval-vertical"
      title={`Stockfish evaluation: ${label}`}
      aria-label={`Stockfish evaluation ${label}`}
    >
      <div
        className="eq-eval-vertical-fill"
        style={{
          height: `${displayPct}%`,
          background: orientation === 'w' ? '#f5f7f4' : '#222b27',
        }}
      />
      <span
        className="eq-eval-vertical-label"
        style={{
          top: labelOnLight ? undefined : 6,
          bottom: labelOnLight ? 6 : undefined,
          color: labelOnLight ? '#18241e' : '#f5f7f4',
        }}
      >
        {label}
      </span>
    </div>
  );
};
