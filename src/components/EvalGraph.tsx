import React, { useId, useMemo, useRef } from 'react';
import { cpToWinPercent } from '../core/chess/MoveClassifier';
import { t, tf } from '../core/i18n/translations';
import type { Locale, MoveQuality } from '../core/storage/types';

export interface EvalGraphPoint {
  ply: number;
  evalWhiteCp: number;
  san?: string;
  scoreDisplay?: string;
  quality?: MoveQuality;
  isTurningPoint?: boolean;
}

export interface EvalGraphProps {
  points: EvalGraphPoint[];
  activePly: number;
  locale: Locale;
  onSelectPly: (ply: number) => void;
  startEvalWhiteCp?: number;
}

const VIEW_W = 480;
const VIEW_H = 112;
const PAD_X = 12;
const PAD_Y = 10;
const MAX_CP = 1000;

function markerColorForPoint(point: EvalGraphPoint): string | null {
  if (point.quality === 'blunder') return 'var(--text-danger)';
  if (point.quality === 'mistake' || point.quality === 'miss') return 'var(--text-coral)';
  if (point.quality === 'inaccuracy') return 'var(--text-warning)';
  if (point.quality === 'brilliant') return 'var(--text-accent)';
  if (point.quality === 'great') return 'var(--text-gold)';
  if (point.isTurningPoint) return 'var(--text-warning)';
  return null;
}

function formatMoveTag(ply: number, san?: string): string {
  const moveNum = Math.ceil(ply / 2);
  const sep = ply % 2 === 1 ? '.' : '…';
  return san ? `${moveNum}${sep}${san}` : `#${ply}`;
}

export const EvalGraph: React.FC<EvalGraphProps> = ({
  points,
  activePly,
  locale,
  onSelectPly,
  startEvalWhiteCp = 20,
}) => {
  const uid = useId().replace(/:/g, '');
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const series = useMemo<EvalGraphPoint[]>(
    () => [
      {
        ply: 0,
        evalWhiteCp: startEvalWhiteCp,
        scoreDisplay: '0.0',
      },
      ...points,
    ],
    [points, startEvalWhiteCp],
  );

  const plotW = VIEW_W - PAD_X * 2;
  const plotH = VIEW_H - PAD_Y * 2;
  const midY = PAD_Y + plotH / 2;

  const coords = useMemo(() => {
    const denom = Math.max(1, series.length - 1);
    return series.map((pt, idx) => {
      const clampedCp = Math.max(-MAX_CP, Math.min(MAX_CP, pt.evalWhiteCp));
      const winPct = cpToWinPercent(clampedCp);
      const x = PAD_X + (idx / denom) * plotW;
      const y = PAD_Y + ((100 - winPct) / 100) * plotH;
      return { pt, x, y };
    });
  }, [series, plotW, plotH]);

  const linePath = useMemo(() => {
    if (coords.length === 0) return '';
    return coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
  }, [coords]);

  const areaPath = useMemo(() => {
    if (coords.length < 2) return '';
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${linePath} L${last.x.toFixed(1)},${midY.toFixed(1)} L${first.x.toFixed(1)},${midY.toFixed(1)} Z`;
  }, [coords, linePath, midY]);

  const clampedActiveIdx = Math.max(0, Math.min(coords.length - 1, activePly));
  const activeCoord = coords[clampedActiveIdx];

  const keyMarkers = useMemo(() => {
    return coords
      .filter((c) => c.pt.ply > 0 && markerColorForPoint(c.pt) !== null)
      .map((c) => ({
        ...c,
        color: markerColorForPoint(c.pt)!,
      }));
  }, [coords]);

  const notableStops = useMemo(() => {
    const important = keyMarkers.filter(
      (m) =>
        m.pt.isTurningPoint ||
        m.pt.quality === 'blunder' ||
        m.pt.quality === 'brilliant' ||
        m.pt.quality === 'great' ||
        m.pt.quality === 'miss',
    );
    return important.slice(0, 8);
  }, [keyMarkers]);

  const selectFromClientX = (clientX: number) => {
    const el = canvasRef.current;
    if (!el || coords.length <= 1) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (coords.length - 1));
    onSelectPly(coords[idx].pt.ply);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const maxPly = points.length;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectPly(Math.max(0, activePly - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectPly(Math.min(maxPly, activePly + 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSelectPly(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSelectPly(maxPly);
    }
  };

  if (points.length === 0) {
    return null;
  }

  const activeScoreLabel =
    activeCoord?.pt.ply === 0
      ? t(locale, 'arenaReviewStartPos')
      : `${formatMoveTag(activeCoord.pt.ply, activeCoord.pt.san)} (${activeCoord.pt.scoreDisplay ?? '0.0'})`;

  return (
    <div className="eq-eval-graph">
      <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="eq-display-kicker">{t(locale, 'arenaEvalLabel')}</span>
        <span
          className="eq-mono"
          style={{
            fontSize: '0.78rem',
            fontWeight: 700,
            color: 'var(--text-accent)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {activeScoreLabel}
        </span>
      </div>

      <div
        ref={canvasRef}
        className="eq-eval-graph-canvas"
        role="slider"
        tabIndex={0}
        aria-label={tf(locale, 'arenaReviewEvalGraphLabel', { count: points.length })}
        aria-valuemin={0}
        aria-valuemax={points.length}
        aria-valuenow={activePly}
        aria-valuetext={activeScoreLabel}
        onKeyDown={handleKeyDown}
        onClick={(e) => selectFromClientX(e.clientX)}
      >
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          className="eq-eval-graph-svg"
          role="img"
          aria-label={tf(locale, 'arenaReviewEvalGraphLabel', { count: points.length })}
        >
          <defs>
            <clipPath id={`eq-eval-white-${uid}`}>
              <rect x={PAD_X} y={PAD_Y} width={plotW} height={plotH / 2} />
            </clipPath>
            <clipPath id={`eq-eval-black-${uid}`}>
              <rect x={PAD_X} y={midY} width={plotW} height={plotH / 2} />
            </clipPath>
          </defs>

          {/* Midline (0.0 equal evaluation) */}
          <line
            x1={PAD_X}
            y1={midY}
            x2={VIEW_W - PAD_X}
            y2={midY}
            stroke="var(--border-subtle)"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />

          {/* White advantage fill (above midline) */}
          {areaPath && (
            <path
              d={areaPath}
              fill="var(--text-accent)"
              fillOpacity="0.22"
              clipPath={`url(#eq-eval-white-${uid})`}
            />
          )}

          {/* Black advantage fill (below midline) */}
          {areaPath && (
            <path
              d={areaPath}
              fill="var(--text-secondary)"
              fillOpacity="0.26"
              clipPath={`url(#eq-eval-black-${uid})`}
            />
          )}

          {/* Main evaluation curve */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--text-primary)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Active ply vertical guide */}
          {activeCoord && (
            <line
              x1={activeCoord.x}
              y1={PAD_Y}
              x2={activeCoord.x}
              y2={VIEW_H - PAD_Y}
              stroke="var(--accent-coral)"
              strokeWidth="1.75"
              strokeDasharray="3 2"
            />
          )}

          {/* Turning point & quality markers */}
          {keyMarkers.map((m) => (
            <circle
              key={`marker-${m.pt.ply}`}
              cx={m.x}
              cy={m.y}
              r={m.pt.ply === activePly ? 5 : 3.5}
              fill={m.color}
              stroke="var(--bg-surface)"
              strokeWidth="1.5"
              className="eq-eval-graph-dot"
            />
          ))}

          {/* Active ply dot */}
          {activeCoord && (
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r={5}
              fill="var(--accent-coral)"
              stroke="var(--bg-surface)"
              strokeWidth="2"
              className="eq-eval-graph-dot"
            />
          )}
        </svg>
      </div>

      {/* Accessible quick-jump stops for critical plies */}
      {notableStops.length > 0 && (
        <div
          className="eq-eval-graph-stops"
          role="group"
          aria-label={t(locale, 'arenaReviewTurningPoints')}
        >
          {notableStops.map((m) => {
            const isSelected = activePly === m.pt.ply;
            const moveLabel = formatMoveTag(m.pt.ply, m.pt.san);
            return (
              <button
                key={`stop-${m.pt.ply}`}
                type="button"
                className={`eq-eval-graph-stop ${isSelected ? 'eq-eval-graph-stop--active' : ''}`}
                aria-current={isSelected ? 'step' : undefined}
                aria-label={tf(locale, 'arenaReviewJumpToPly', {
                  ply: m.pt.ply,
                  san: m.pt.san ?? '',
                  score: m.pt.scoreDisplay ?? '0.0',
                })}
                onClick={() => onSelectPly(m.pt.ply)}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: isSelected ? 'var(--text-on-coral)' : m.color,
                    flexShrink: 0,
                  }}
                />
                <span>{moveLabel}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
