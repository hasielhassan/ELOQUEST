import React from 'react';
import {
  cpToWinPercent,
  formatEngineScore,
  scoreToWhiteCp,
} from '../core/chess/MoveClassifier';
import type { EngineScore, PieceColor } from '../core/storage/types';

export interface EvalBarProps {
  score: EngineScore;
  orientation?: PieceColor;
  variant: 'vertical' | 'horizontal';
}

const WHITE_BAND = '#f4f7f5';
const BLACK_BAND = '#222b27';
const INK_ON_LIGHT = '#18241e';
const INK_ON_DARK = '#f7faf8';

export const EvalBar: React.FC<EvalBarProps> = ({
  score,
  orientation = 'w',
  variant,
}) => {
  const whiteCp = scoreToWhiteCp(score);
  const whitePct = Math.max(4, Math.min(96, cpToWinPercent(whiteCp)));
  const blackPct = 100 - whitePct;
  const label = formatEngineScore(score);

  const isWhiteBottom = orientation === 'w';
  const primaryPct = isWhiteBottom ? whitePct : blackPct;
  const trackBg = isWhiteBottom ? BLACK_BAND : WHITE_BAND;
  const fillBg = isWhiteBottom ? WHITE_BAND : BLACK_BAND;

  if (variant === 'horizontal') {
    return (
      <div
        className="eq-eval-horizontal"
        role="meter"
        aria-label={`Stockfish evaluation ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(whitePct)}
        aria-valuetext={label}
      >
        <span
          className="eq-mono"
          style={{
            fontSize: '0.78rem',
            fontWeight: 700,
            minWidth: 50,
            padding: '3px 8px',
            borderRadius: 8,
            background: 'var(--bg-surface-subtle)',
            color: 'var(--text-primary)',
            textAlign: 'center',
          }}
        >
          {label}
        </span>
        <div
          className="eq-eval-horizontal-track"
          style={{ background: trackBg }}
        >
          <div
            className="eq-eval-horizontal-fill"
            style={{
              width: `${primaryPct}%`,
              background: fillBg,
            }}
          />
        </div>
      </div>
    );
  }

  // Place the numeric label on whichever side currently holds >= 50% of the bar
  // so it always sits cleanly inside the larger band with maximum contrast.
  const placeAtBottom = primaryPct >= 50;
  const bandBehindLabelIsLight = placeAtBottom ? isWhiteBottom : !isWhiteBottom;

  return (
    <div
      className="eq-eval-vertical"
      style={{ background: trackBg }}
      title={`Stockfish evaluation: ${label}`}
      role="meter"
      aria-label={`Stockfish evaluation ${label}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(whitePct)}
      aria-valuetext={label}
    >
      <div
        className="eq-eval-vertical-fill"
        style={{
          height: `${primaryPct}%`,
          background: fillBg,
        }}
      />
      <span
        className="eq-eval-vertical-label"
        style={{
          top: placeAtBottom ? undefined : 6,
          bottom: placeAtBottom ? 6 : undefined,
          color: bandBehindLabelIsLight ? INK_ON_LIGHT : INK_ON_DARK,
        }}
      >
        {label}
      </span>
    </div>
  );
};
