import React, { useId, useState } from 'react';
import type { Locale } from '../core/storage/types';

export interface EloChartProps {
  values: number[];
  height?: number;
  strokeColor?: string;
  locale?: Locale;
}

export const EloChart: React.FC<EloChartProps> = ({
  values,
  height = 128,
  strokeColor = 'var(--text-accent)',
  locale = 'en',
}) => {
  const es = locale === 'es';
  const rawId = useId().replace(/:/g, '');
  const gradId = `eq-elo-grad-${rawId}`;
  const titleId = `eq-elo-title-${rawId}`;
  const descId = `eq-elo-desc-${rawId}`;
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const width = 340;
  const padLeft = 42;
  const padRight = 16;
  const padTop = 24;
  const padBottom = 18;

  if (values.length === 0) {
    return (
      <div
        className="eq-empty-state"
        style={{ minHeight: height, padding: '16px 14px' }}
        role="status"
      >
        <span className="eq-empty-state-desc" style={{ fontSize: '0.82rem' }}>
          {es
            ? 'Juega una partida clasificada para graficar tu progreso ELO.'
            : 'Play a rated game to chart your ELO progression.'}
        </span>
      </div>
    );
  }

  if (values.length === 1) {
    const val = Math.round(values[0]);
    const cx = width / 2;
    const cy = height / 2 + 4;
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height, display: 'block' }}
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
      >
        <title id={titleId}>
          {es ? 'Progresión de calificación ELO' : 'ELO rating progression'}
        </title>
        <desc id={descId}>
          {es
            ? `Un registro de calificación actual: ${val} ELO.`
            : `Single rating entry recorded: ${val} ELO.`}
        </desc>
        <line
          x1={padLeft}
          y1={cy}
          x2={width - padRight}
          y2={cy}
          stroke="var(--border-subtle)"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />
        <text
          x={padLeft - 6}
          y={cy + 3}
          textAnchor="end"
          fill="var(--text-muted)"
          fontSize="10"
          fontFamily="var(--font-mono)"
        >
          {val}
        </text>
        <circle cx={cx} cy={cy} r="5.5" fill="var(--accent-coral)" />
        <text
          x={cx}
          y={cy - 14}
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize="11"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          ELO {val}
        </text>
      </svg>
    );
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const minVal = Math.floor(rawMin - 20);
  const maxVal = Math.ceil(rawMax + 20);
  const midVal = Math.round((minVal + maxVal) / 2);
  const range = Math.max(1, maxVal - minVal);
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const points = values.map((v, i) => {
    const x = padLeft + (i / (values.length - 1)) * plotW;
    const y = padTop + plotH - ((v - minVal) / range) * plotH;
    return { x, y, v: Math.round(v) };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');
  const baselineY = padTop + plotH;
  const area = `${padLeft},${baselineY} ${polyline} ${width - padRight},${baselineY}`;
  const latest = points[points.length - 1].v;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  const tooltipWidth = 78;
  const tooltipX = activePoint
    ? Math.max(padLeft, Math.min(width - padRight - tooltipWidth, activePoint.x - tooltipWidth / 2))
    : 0;
  const tooltipY = activePoint ? Math.max(2, activePoint.y - 26) : 0;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height, display: 'block', overflow: 'visible' }}
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
    >
      <title id={titleId}>
        {es ? 'Progresión de calificación ELO' : 'ELO rating progression'}
      </title>
      <desc id={descId}>
        {es
          ? `${values.length} puntos de ELO, mínimo ${Math.round(rawMin)}, máximo ${Math.round(rawMax)}, actual ${latest}.`
          : `${values.length} ELO data points, minimum ${Math.round(rawMin)}, maximum ${Math.round(rawMax)}, latest ${latest}.`}
      </desc>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent-coral)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--accent-coral)" stopOpacity="0.01" />
        </linearGradient>
      </defs>

      {/* Horizontal reference gridlines & Y-axis min/mid/max labels */}
      {[
        { label: maxVal, y: padTop },
        { label: midVal, y: padTop + plotH / 2 },
        { label: minVal, y: baselineY },
      ].map((tick, idx) => (
        <g key={idx}>
          <line
            x1={padLeft}
            y1={tick.y}
            x2={width - padRight}
            y2={tick.y}
            stroke="var(--border-subtle)"
            strokeWidth="1"
            strokeDasharray={idx === 1 ? '3 3' : undefined}
          />
          <text
            x={padLeft - 6}
            y={tick.y + 3}
            textAnchor="end"
            fill="var(--text-muted)"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
          >
            {tick.label}
          </text>
        </g>
      ))}

      <polygon points={area} fill={`url(#${gradId})`} />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />

      {points.map((p, idx) => {
        const isLast = idx === points.length - 1;
        const isActive = activeIdx === idx;
        return (
          <g
            key={idx}
            tabIndex={0}
            role="button"
            aria-label={`#${idx + 1}: ELO ${p.v}`}
            style={{ cursor: 'pointer', outline: 'none' }}
            onMouseEnter={() => setActiveIdx(idx)}
            onMouseLeave={() => setActiveIdx(null)}
            onFocus={() => setActiveIdx(idx)}
            onBlur={() => setActiveIdx(null)}
          >
            <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
            <circle
              cx={p.x}
              cy={p.y}
              r={isActive ? 5.5 : isLast ? 4.5 : 3}
              fill={isActive || isLast ? 'var(--accent-coral)' : strokeColor}
              stroke="var(--bg-surface)"
              strokeWidth={isActive ? 2 : 1.2}
            />
          </g>
        );
      })}

      {/* Interactive hover/focus tooltip */}
      {activePoint && activeIdx !== null && (
        <g pointerEvents="none">
          <rect
            x={tooltipX}
            y={tooltipY}
            width={tooltipWidth}
            height={20}
            rx={6}
            fill="var(--bg-hero-deep)"
          />
          <text
            x={tooltipX + tooltipWidth / 2}
            y={tooltipY + 13}
            textAnchor="middle"
            fill="var(--text-on-hero)"
            fontSize="10"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            {activePoint.v} · #{activeIdx + 1}
          </text>
        </g>
      )}
    </svg>
  );
};
